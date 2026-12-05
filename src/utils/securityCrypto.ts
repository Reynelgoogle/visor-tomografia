import type {
  AnonymizationProfile,
  AuditLogEntry,
  DicomTagEntry,
  LocalRole,
  SecuritySettings,
  StudyMeta
} from '../types/dicom';

const SECURITY_SETTINGS_KEY = 'visor_tomo_security_v1';
const VERIFIER_PLAINTEXT = 'VISOR_TOMO_VAULT_VERIFIED_V1';
export const DEFAULT_PBKDF2_ITERATIONS = 250_000;

export const DEFAULT_SECURITY_SETTINGS: SecuritySettings = {
  encryptionEnabled: false,
  autoLockMinutes: 0,
  role: 'admin',
  anonymizationProfile: 'standard',
  optInErrorLog: false,
  loggedOut: false
};

/* ======================== Base64 helpers ======================== */

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const sub = bytes.subarray(i, Math.min(i + chunk, bytes.length));
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function getSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('WebCrypto AES-GCM no está disponible en este entorno (se requiere contexto seguro).');
  }
  return subtle;
}

/* ======================== In-memory Vault Key ======================== */

let activeVaultKey: CryptoKey | null = null;

export function getActiveVaultKey(): CryptoKey | null {
  return activeVaultKey;
}

export function setActiveVaultKey(key: CryptoKey | null): void {
  activeVaultKey = key;
}

export function clearActiveVaultKey(): void {
  activeVaultKey = null;
}

export function isVaultUnlocked(settings: SecuritySettings): boolean {
  if (!settings.encryptionEnabled) return true;
  return activeVaultKey !== null;
}

/* ======================== Settings Persistence ======================== */

export function loadSecuritySettings(): SecuritySettings {
  try {
    const raw = globalThis.localStorage?.getItem(SECURITY_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SECURITY_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<SecuritySettings>;
    const role: LocalRole =
      parsed.role === 'viewer' || parsed.role === 'reporter' || parsed.role === 'admin'
        ? parsed.role
        : 'admin';
    const profile: AnonymizationProfile =
      parsed.anonymizationProfile === 'strict' || parsed.anonymizationProfile === 'research'
        ? parsed.anonymizationProfile
        : 'standard';
    return {
      encryptionEnabled: Boolean(parsed.encryptionEnabled && parsed.vaultSaltB64 && parsed.vaultVerifierB64),
      autoLockMinutes:
        typeof parsed.autoLockMinutes === 'number' && Number.isFinite(parsed.autoLockMinutes)
          ? Math.max(0, Math.min(240, Math.round(parsed.autoLockMinutes)))
          : 0,
      role,
      anonymizationProfile: profile,
      optInErrorLog: Boolean(parsed.optInErrorLog),
      vaultSaltB64: typeof parsed.vaultSaltB64 === 'string' ? parsed.vaultSaltB64 : undefined,
      vaultVerifierB64: typeof parsed.vaultVerifierB64 === 'string' ? parsed.vaultVerifierB64 : undefined,
      vaultIterations:
        typeof parsed.vaultIterations === 'number' && parsed.vaultIterations >= 100_000
          ? parsed.vaultIterations
          : DEFAULT_PBKDF2_ITERATIONS,
      lastLockedAt: typeof parsed.lastLockedAt === 'string' ? parsed.lastLockedAt : undefined,
      loggedOut: Boolean(parsed.loggedOut)
    };
  } catch {
    return { ...DEFAULT_SECURITY_SETTINGS };
  }
}

export function saveSecuritySettings(settings: SecuritySettings): void {
  try {
    globalThis.localStorage?.setItem(SECURITY_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore restricted storage
  }
}

/* ======================== PBKDF2 + AES-GCM ======================== */

export async function deriveAesKeyFromPassword(
  password: string,
  salt: Uint8Array,
  iterations = DEFAULT_PBKDF2_ITERATIONS
): Promise<CryptoKey> {
  if (!password || password.length < 6) {
    throw new Error('La contraseña debe tener al menos 6 caracteres.');
  }
  const subtle = getSubtle();
  const enc = new TextEncoder().encode(password);
  const baseKey = await subtle.importKey('raw', enc, 'PBKDF2', false, ['deriveKey']);
  const saltCopy = new Uint8Array(salt.byteLength);
  saltCopy.set(salt);
  const key = await subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltCopy,
      iterations,
      hash: 'SHA-256'
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
  // Zero transient password bytes
  enc.fill(0);
  return key;
}

export async function encryptBytes(
  plain: Uint8Array,
  key: CryptoKey
): Promise<{ iv: Uint8Array; ciphertext: Uint8Array }> {
  const subtle = getSubtle();
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const plainCopy = new Uint8Array(plain.byteLength);
  plainCopy.set(plain);
  const buf = await subtle.encrypt({ name: 'AES-GCM', iv }, key, plainCopy);
  return { iv, ciphertext: new Uint8Array(buf) };
}

export async function decryptBytes(
  ciphertext: Uint8Array,
  iv: Uint8Array,
  key: CryptoKey
): Promise<Uint8Array> {
  const subtle = getSubtle();
  const ivCopy = new Uint8Array(iv.byteLength);
  ivCopy.set(iv);
  const ctCopy = new Uint8Array(ciphertext.byteLength);
  ctCopy.set(ciphertext);
  const buf = await subtle.decrypt({ name: 'AES-GCM', iv: ivCopy }, key, ctCopy);
  return new Uint8Array(buf);
}

export async function encryptJson<T>(value: T, key: CryptoKey): Promise<string> {
  const raw = new TextEncoder().encode(JSON.stringify(value));
  const { iv, ciphertext } = await encryptBytes(raw, key);
  const packed = new Uint8Array(iv.length + ciphertext.length);
  packed.set(iv, 0);
  packed.set(ciphertext, iv.length);
  return bytesToBase64(packed);
}

export async function decryptJson<T>(packedB64: string, key: CryptoKey): Promise<T> {
  const packed = base64ToBytes(packedB64);
  if (packed.length <= 12) throw new Error('Payload cifrado inválido.');
  const iv = packed.subarray(0, 12);
  const ciphertext = packed.subarray(12);
  const plain = await decryptBytes(ciphertext, iv, key);
  return JSON.parse(new TextDecoder().decode(plain)) as T;
}

/**
 * Configures a brand new encrypted vault password, returns updated settings (no plaintext password stored),
 * and caches the derived CryptoKey strictly in memory.
 */
export async function setupVaultPassword(
  current: SecuritySettings,
  password: string,
  iterations = DEFAULT_PBKDF2_ITERATIONS
): Promise<SecuritySettings> {
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveAesKeyFromPassword(password, salt, iterations);
  const verifierPacked = await encryptJson({ tag: VERIFIER_PLAINTEXT }, key);
  setActiveVaultKey(key);
  const next: SecuritySettings = {
    ...current,
    encryptionEnabled: true,
    vaultSaltB64: bytesToBase64(salt),
    vaultVerifierB64: verifierPacked,
    vaultIterations: iterations,
    loggedOut: false
  };
  saveSecuritySettings(next);
  return next;
}

export async function unlockVaultWithPassword(
  settings: SecuritySettings,
  password: string
): Promise<boolean> {
  if (!settings.encryptionEnabled || !settings.vaultSaltB64 || !settings.vaultVerifierB64) {
    return true;
  }
  try {
    const salt = base64ToBytes(settings.vaultSaltB64);
    const key = await deriveAesKeyFromPassword(
      password,
      salt,
      settings.vaultIterations ?? DEFAULT_PBKDF2_ITERATIONS
    );
    const decoded = await decryptJson<{ tag?: string }>(settings.vaultVerifierB64, key);
    if (decoded.tag !== VERIFIER_PLAINTEXT) return false;
    setActiveVaultKey(key);
    return true;
  } catch {
    return false;
  }
}

export function disableVaultEncryption(current: SecuritySettings): SecuritySettings {
  clearActiveVaultKey();
  const next: SecuritySettings = {
    ...current,
    encryptionEnabled: false,
    vaultSaltB64: undefined,
    vaultVerifierB64: undefined,
    vaultIterations: undefined
  };
  saveSecuritySettings(next);
  return next;
}

/* ======================== Role Permissions Matrix ======================== */

export interface RolePermissions {
  canViewStudies: boolean;
  canMeasureAndAnnotate: boolean;
  canEditReports: boolean;
  canSignReports: boolean;
  canExportDicom: boolean;
  canDeleteLibrary: boolean;
  canManageSecurity: boolean;
  canManagePacs: boolean;
  canSendStow: boolean;
}

export function getRolePermissions(role: LocalRole): RolePermissions {
  if (role === 'viewer') {
    return {
      canViewStudies: true,
      canMeasureAndAnnotate: true,
      canEditReports: false,
      canSignReports: false,
      canExportDicom: false,
      canDeleteLibrary: false,
      canManageSecurity: false,
      canManagePacs: false,
      canSendStow: false
    };
  }
  if (role === 'reporter') {
    return {
      canViewStudies: true,
      canMeasureAndAnnotate: true,
      canEditReports: true,
      canSignReports: true,
      canExportDicom: true,
      canDeleteLibrary: false,
      canManageSecurity: false,
      canManagePacs: false,
      canSendStow: true
    };
  }
  return {
    canViewStudies: true,
    canMeasureAndAnnotate: true,
    canEditReports: true,
    canSignReports: true,
    canExportDicom: true,
    canDeleteLibrary: true,
    canManageSecurity: true,
    canManagePacs: true,
    canSendStow: true
  };
}

export const ROLE_LABELS: Record<LocalRole, { es: string; en: string; descEs: string; descEn: string }> = {
  viewer: {
    es: 'Lector (solo revisión)',
    en: 'Viewer (read-only)',
    descEs: 'Visualiza estudios y mide localmente. No borra biblioteca ni firma/envía a PACS.',
    descEn: 'Views studies and performs local measurements. Cannot delete library or sign/send to PACS.'
  },
  reporter: {
    es: 'Informador clínico',
    en: 'Clinical Reporter',
    descEs: 'Edita/firma informes, exporta DICOM (SEG/SR/RTSTRUCT/GSPS) y envía por STOW-RS.',
    descEn: 'Edits/signs reports, exports DICOM objects and sends via STOW-RS.'
  },
  admin: {
    es: 'Administrador local',
    en: 'Local Administrator',
    descEs: 'Control total: biblioteca, cifrado, bloqueo, roles, PACS y auditoría.',
    descEn: 'Full control: library deletion, vault encryption, auto-lock, roles, PACS and audit.'
  }
};

/* ======================== Anonymization Profiles ======================== */

function shortDeterministicHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

export function deterministicAnonUid(rawUid: string | undefined, prefix = '2.25.9001'): string {
  const base = rawUid || 'empty';
  let h1 = 2166136261;
  let h2 = 0x811c9dc5 ^ 0x5bd1e995;
  for (let i = 0; i < base.length; i++) {
    const c = base.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 2246822519) >>> 0;
  }
  return `${prefix}.${h1}.${h2}`;
}

export const ANONYMIZATION_PROFILE_INFO: Record<
  AnonymizationProfile,
  { labelEs: string; labelEn: string; descEs: string; descEn: string }
> = {
  standard: {
    labelEs: 'Estándar (básico)',
    labelEn: 'Standard (basic)',
    descEs: 'Oculta nombre, ID paciente e institución; conserva año/fecha de estudio y UIDs técnicos.',
    descEn: 'Hides patient name, ID and institution; preserves study date and technical UIDs.'
  },
  strict: {
    labelEs: 'Estricto (PS3.15)',
    labelEn: 'Strict (PS3.15)',
    descEs: 'Elimina nombre, ID, institución, equipo, fechas/horas exactas y re-hashea UIDs de estudio/serie.',
    descEn: 'Strips name, ID, institution, device, exact dates/times and hashes study/series UIDs.'
  },
  research: {
    labelEs: 'Investigación (seudonimizado)',
    labelEn: 'Research (pseudonymized)',
    descEs: 'Asigna código seudónimo estable (SUBJ-XXXXXXXX), conserva solo el año y modalidad/parámetros físicos.',
    descEn: 'Assigns stable pseudonym (SUBJ-XXXXXXXX), keeps year only and physical acquisition parameters.'
  }
};

export function applyAnonymizationProfile(
  meta: StudyMeta,
  enabled: boolean,
  profile: AnonymizationProfile = 'standard'
): StudyMeta {
  if (!enabled) return meta;
  const seed = `${meta.patientId || ''}|${meta.patient || ''}|${meta.studyInstanceUid || ''}`;
  const code = shortDeterministicHash(seed);
  const yearOnly = (meta.studyDate || '').match(/(\d{4})/)?.[1] || '0000';

  if (profile === 'strict') {
    return {
      ...meta,
      patient: 'ANONIMIZADO',
      patientId: `ANON-${code.slice(0, 6)}`,
      institution: 'REMOVED',
      manufacturer: 'REMOVED',
      manufacturerModel: '',
      studyDate: '1900-01-01',
      studyTime: '00:00:00',
      acquisitionTime: '00:00:00',
      study: `${meta.modality || 'CT'} STUDY (ANON)`,
      studyInstanceUid: deterministicAnonUid(meta.studyInstanceUid, '2.25.9101'),
      seriesInstanceUid: deterministicAnonUid(meta.seriesInstanceUid, '2.25.9102'),
      frameOfReferenceUid: meta.frameOfReferenceUid
        ? deterministicAnonUid(meta.frameOfReferenceUid, '2.25.9103')
        : undefined,
      sopInstanceUidFirst: meta.sopInstanceUidFirst
        ? deterministicAnonUid(meta.sopInstanceUidFirst, '2.25.9104')
        : undefined
    };
  }

  if (profile === 'research') {
    return {
      ...meta,
      patient: `SUBJ-${code}`,
      patientId: `RID-${code}`,
      institution: 'RESEARCH-SITE',
      studyDate: `${yearOnly}-01-01`,
      studyTime: '',
      acquisitionTime: '',
      studyInstanceUid: deterministicAnonUid(meta.studyInstanceUid, '2.25.9201'),
      seriesInstanceUid: deterministicAnonUid(meta.seriesInstanceUid, '2.25.9202'),
      frameOfReferenceUid: meta.frameOfReferenceUid
        ? deterministicAnonUid(meta.frameOfReferenceUid, '2.25.9203')
        : undefined
    };
  }

  // standard
  return {
    ...meta,
    patient: 'Paciente anonimizado',
    patientId: `ID-${code.slice(0, 6)}`,
    institution: 'Oculta'
  };
}

const PHI_TAG_PREFIXES = new Set([
  '(0010,0010)',
  '(0010,0020)',
  '(0010,0030)',
  '(0010,0032)',
  '(0010,0040)',
  '(0010,1000)',
  '(0010,1001)',
  '(0010,1040)',
  '(0010,2154)',
  '(0008,0080)',
  '(0008,0081)',
  '(0008,0090)',
  '(0008,1040)',
  '(0008,1050)',
  '(0008,1070)',
  '(0008,0050)'
]);

function normalizeDicomTag(raw: string): string {
  const clean = raw.replace(/[^0-9a-fA-F]/g, '').toUpperCase();
  if (clean.length === 8) {
    return `(${clean.slice(0, 4)},${clean.slice(4, 8)})`;
  }
  return raw.trim().toUpperCase();
}

export function filterDicomTagsForProfile(
  tags: DicomTagEntry[],
  anonymize: boolean,
  profile: AnonymizationProfile
): DicomTagEntry[] {
  if (!anonymize) return tags;
  return tags.map((t) => {
    const upper = normalizeDicomTag(t.tag);
    if (PHI_TAG_PREFIXES.has(upper)) {
      return { ...t, value: profile === 'strict' ? '[ELIMINADO]' : '[ANONIMIZADO]' };
    }
    if (profile === 'strict' && (upper === '(0008,0020)' || upper === '(0008,0030)' || upper === '(0008,0032)')) {
      return { ...t, value: '[ELIMINADO]' };
    }
    return t;
  });
}

/* ======================== Audit & Error Export (Zero PHI) ======================== */

function csvEscape(v: string): string {
  const safe = v.replace(/\r?\n/g, ' ');
  if (/[",]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
  return safe;
}

export function sanitizeAuditText(text: string): string {
  return text
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[EMAIL]')
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .slice(0, 220);
}

export function exportAuditLogCsv(entries: AuditLogEntry[]): string {
  const header = 'id,timestamp,action,detail';
  const rows = entries.map(
    (e) => `${csvEscape(e.id)},${csvEscape(e.timestamp)},${csvEscape(e.action)},${csvEscape(sanitizeAuditText(e.detail))}`
  );
  return [header, ...rows].join('\n');
}

export function exportAuditLogJson(entries: AuditLogEntry[]): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      schema: 'visor-tomo-audit-v1',
      phiFreeNotice: 'Registro técnico local sin datos clínicos ni credenciales.',
      count: entries.length,
      entries: entries.map((e) => ({ ...e, detail: sanitizeAuditText(e.detail) }))
    },
    null,
    2
  );
}
