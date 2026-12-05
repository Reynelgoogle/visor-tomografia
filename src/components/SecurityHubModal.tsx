import React, { useMemo, useState } from 'react';
import {
  Activity,
  Download,
  Globe,
  Keyboard,
  LayoutGrid,
  Lock,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  X
} from 'lucide-react';
import type {
  AnonymizationProfile,
  AppLanguage,
  AuditLogEntry,
  HangingProtocolRule,
  LayoutMode,
  LocalRole,
  SecuritySettings,
  ShortcutActionId,
  ShortcutMap
} from '../types/dicom';
import {
  ANONYMIZATION_PROFILE_INFO,
  disableVaultEncryption,
  exportAuditLogCsv,
  exportAuditLogJson,
  ROLE_LABELS,
  saveSecuritySettings,
  setupVaultPassword
} from '../utils/securityCrypto';
import {
  DEFAULT_HANGING_PROTOCOLS,
  saveHangingProtocols,
  saveHangingProtocolsAutoApply
} from '../utils/hangingProtocols';
import {
  DEFAULT_SHORTCUTS,
  findShortcutConflicts,
  formatKeyboardEventCombo,
  saveShortcuts,
  SHORTCUT_LABELS
} from '../utils/shortcuts';
import { clearPerfMetrics, getPerfSummary } from '../utils/perfMonitor';
import { volumeMemoryCache } from '../utils/volumeLruCache';
import { TRANSFER_SYNTAX_MATRIX } from '../dicom/dicomCodecs';
import { isDicomWorkerSupported } from '../workers/workerClient';
import { formatBytesCompact } from '../utils/studyLibraryDb';

export type SecurityHubTab = 'security' | 'hanging' | 'shortcuts' | 'diagnostics';

interface SecurityHubModalProps {
  open: boolean;
  initialTab?: SecurityHubTab;
  lang: AppLanguage;
  onChangeLang: (lang: AppLanguage) => void;
  highContrast: boolean;
  onToggleHighContrast: () => void;
  security: SecuritySettings;
  onChangeSecurity: (next: SecuritySettings) => void;
  onLockNow: () => void;
  hangingRules: HangingProtocolRule[];
  onChangeHangingRules: (next: HangingProtocolRule[]) => void;
  hpAutoApply: boolean;
  onChangeHpAutoApply: (enabled: boolean) => void;
  shortcuts: ShortcutMap;
  onChangeShortcuts: (next: ShortcutMap) => void;
  auditLog: AuditLogEntry[];
  onAudit: (action: string, detail: string) => void;
  onClose: () => void;
}

function downloadStr(text: string, filename: string, mime: string) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export const SecurityHubModal: React.FC<SecurityHubModalProps> = ({
  open,
  initialTab = 'security',
  lang,
  onChangeLang,
  highContrast,
  onToggleHighContrast,
  security,
  onChangeSecurity,
  onLockNow,
  hangingRules,
  onChangeHangingRules,
  hpAutoApply,
  onChangeHpAutoApply,
  shortcuts,
  onChangeShortcuts,
  auditLog,
  onAudit,
  onClose
}) => {
  const [tab, setTab] = useState<SecurityHubTab>(initialTab);
  const [pwd, setPwd] = useState('');
  const [pwd2, setPwd2] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Custom hanging protocol quick add
  const [hpName, setHpName] = useState('');
  const [hpMod, setHpMod] = useState('CT');
  const [hpPat, setHpPat] = useState('');
  const [hpLayout, setHpLayout] = useState<LayoutMode>('mprStrip');

  // Shortcut recording
  const [recordingKey, setRecordingKey] = useState<ShortcutActionId | null>(null);

  const conflicts = useMemo(() => findShortcutConflicts(shortcuts), [shortcuts]);
  const perfRows = useMemo(() => (open ? getPerfSummary() : []), [open]);
  const lruStats = volumeMemoryCache.stats();

  if (!open) return null;

  const isAdmin = security.role === 'admin';

  const handleEnableVault = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    if (pwd.length < 6) {
      setErr('Usa al menos 6 caracteres para la contraseña de la bóveda.');
      return;
    }
    if (pwd !== pwd2) {
      setErr('Las contraseñas no coinciden.');
      return;
    }
    setBusy(true);
    try {
      const next = await setupVaultPassword(security, pwd);
      onChangeSecurity(next);
      setPwd('');
      setPwd2('');
      onAudit('VAULT_ENABLED', 'Cifrado en reposo AES-GCM 256-bit (PBKDF2-SHA256) activado');
      setMsg('Bóveda AES-GCM activada y desbloqueada en memoria para los nuevos estudios guardados.');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'No se pudo activar el cifrado.');
    } finally {
      setBusy(false);
    }
  };

  const handleDisableVault = () => {
    const next = disableVaultEncryption(security);
    onChangeSecurity(next);
    onAudit('VAULT_DISABLED', 'Cifrado de bóveda desactivado');
    setMsg('Cifrado desactivado (los estudios previamente cifrados no podrán abrirse sin su clave).');
  };

  const updateSec = (patch: Partial<SecuritySettings>) => {
    const next = { ...security, ...patch };
    saveSecuritySettings(next);
    onChangeSecurity(next);
  };

  const handleAddHp = (e: React.FormEvent) => {
    e.preventDefault();
    if (!hpName.trim()) return;
    const rule: HangingProtocolRule = {
      id: `hp-custom-${Date.now()}`,
      name: hpName.trim().slice(0, 48),
      enabled: true,
      priority: 12,
      modality: hpMod.trim().toUpperCase(),
      studyDescPattern: hpPat.trim(),
      minSeriesCount: 1,
      layout: hpLayout,
      colormap: 'gray',
      showLeftPanel: true,
      showRightPanel: false
    };
    const next = [...hangingRules, rule].sort((a, b) => a.priority - b.priority);
    saveHangingProtocols(next);
    onChangeHangingRules(next);
    setHpName('');
    setHpPat('');
    setMsg(`Hanging Protocol "${rule.name}" creado.`);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Seguridad, Hanging Protocols, Atajos y Diagnóstico"
    >
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-[#D2CCBE] bg-[#FBFAF6] text-[#191C24] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#DEDAD0] bg-[#F5F2EB] px-4 py-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#24406F]" />
            <div>
              <h2 className="text-sm font-semibold">
                {lang === 'en'
                  ? 'Security, Hanging Protocols, Shortcuts & Diagnostics'
                  : 'Seguridad, Hanging Protocols, Atajos y Diagnóstico'}
              </h2>
              <p className="text-[11px] text-[#6A6E78]">
                AES-GCM · Roles locales · Anonimización · i18n (ES/EN) · Rendimiento real
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-[#6A6E78] hover:bg-[#E7E3D9]"
            aria-label="Cerrar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap border-b border-[#DEDAD0] bg-[#F6F3EC] px-4 text-xs">
          {(
            [
              ['security', lang === 'en' ? 'Security & Language' : 'Seguridad e Idioma', Lock],
              ['hanging', 'Hanging Protocols', LayoutGrid],
              ['shortcuts', lang === 'en' ? 'Shortcuts' : 'Atajos', Keyboard],
              ['diagnostics', lang === 'en' ? 'Perf & Codecs' : 'Rendimiento y Codecs', Activity]
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                setMsg(null);
                setErr(null);
              }}
              className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 font-medium ${
                tab === id
                  ? 'border-[#24406F] text-[#24406F]'
                  : 'border-transparent text-[#6A6E78] hover:text-[#191C24]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        {err && <div className="border-b border-red-200 bg-red-50 px-4 py-1.5 text-xs text-red-800">{err}</div>}
        {msg && (
          <div className="border-b border-emerald-200 bg-emerald-50 px-4 py-1.5 text-xs text-emerald-900">
            {msg}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4 text-xs space-y-4">
          {tab === 'security' && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {/* Vault Encryption */}
              <div className="rounded border border-[#DEDAD0] bg-[#F6F3EC] p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-[#24406F]">Cifrado en reposo (AES-GCM 256)</h3>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                      security.encryptionEnabled
                        ? 'bg-emerald-100 text-emerald-900'
                        : 'bg-[#E5E1D7] text-[#3A3D45]'
                    }`}
                  >
                    {security.encryptionEnabled ? 'ACTIVO' : 'Inactivo'}
                  </span>
                </div>
                <p className="text-[11px] text-[#6A6E78]">
                  Deriva la clave con PBKDF2-SHA256 (250.000 iteraciones) y la mantiene exclusivamente en memoria. Nunca guarda tu contraseña en disco.
                </p>
                {security.encryptionEnabled ? (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onLockNow();
                      }}
                      className="inline-flex items-center gap-1 rounded bg-[#24406F] px-2.5 py-1.5 text-[11px] text-white"
                    >
                      <Lock className="h-3 w-3" /> Bloquear ahora
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={handleDisableVault}
                        className="rounded border border-red-300 bg-white px-2.5 py-1.5 text-[11px] text-red-700"
                      >
                        Desactivar cifrado
                      </button>
                    )}
                  </div>
                ) : (
                  <form onSubmit={(e) => void handleEnableVault(e)} className="space-y-1.5">
                    <input
                      type="password"
                      value={pwd}
                      onChange={(e) => setPwd(e.target.value)}
                      placeholder="Nueva contraseña (mín. 6 caracteres)"
                      className="w-full rounded border border-[#D2CCBE] bg-white px-2 py-1 text-xs"
                    />
                    <input
                      type="password"
                      value={pwd2}
                      onChange={(e) => setPwd2(e.target.value)}
                      placeholder="Confirmar contraseña"
                      className="w-full rounded border border-[#D2CCBE] bg-white px-2 py-1 text-xs"
                    />
                    <button
                      type="submit"
                      disabled={busy || !isAdmin}
                      className="rounded bg-[#24406F] px-3 py-1.5 text-[11px] font-medium text-white disabled:opacity-40"
                    >
                      {busy ? 'Derivando clave…' : 'Activar bóveda cifrada'}
                    </button>
                  </form>
                )}

                <div className="border-t border-[#DEDAD0] pt-2.5 flex items-center justify-between">
                  <label htmlFor="autolock-sel" className="text-[11px] font-medium">
                    Bloqueo por inactividad:
                  </label>
                  <select
                    id="autolock-sel"
                    value={security.autoLockMinutes}
                    onChange={(e) => updateSec({ autoLockMinutes: Number(e.target.value) })}
                    className="rounded border border-[#D2CCBE] bg-white px-2 py-1 text-[11px]"
                  >
                    <option value={0}>Desactivado</option>
                    <option value={5}>5 minutos</option>
                    <option value={10}>10 minutos</option>
                    <option value={15}>15 minutos</option>
                    <option value={30}>30 minutos</option>
                    <option value={60}>60 minutos</option>
                  </select>
                </div>
              </div>

              {/* Roles & Anonymization & Language */}
              <div className="space-y-3">
                <div className="rounded border border-[#DEDAD0] bg-[#F6F3EC] p-3 space-y-2">
                  <h3 className="font-semibold text-[#24406F]">Rol local y anonimización</h3>
                  <label className="block text-[11px]">
                    <span className="font-medium">Rol local activo:</span>
                    <select
                      value={security.role}
                      onChange={(e) => {
                        const r = e.target.value as LocalRole;
                        updateSec({ role: r });
                        onAudit('ROLE_CHANGE', `Rol local cambiado a ${r}`);
                      }}
                      className="mt-0.5 w-full rounded border border-[#D2CCBE] bg-white px-2 py-1 text-xs"
                    >
                      {(['viewer', 'reporter', 'admin'] as const).map((r) => (
                        <option key={r} value={r}>
                          {lang === 'en' ? ROLE_LABELS[r].en : ROLE_LABELS[r].es}
                        </option>
                      ))}
                    </select>
                    <p className="mt-0.5 text-[10.5px] text-[#6A6E78]">
                      {lang === 'en' ? ROLE_LABELS[security.role].descEn : ROLE_LABELS[security.role].descEs}
                    </p>
                  </label>

                  <label className="block text-[11px]">
                    <span className="font-medium">Perfil de anonimización:</span>
                    <select
                      value={security.anonymizationProfile}
                      onChange={(e) =>
                        updateSec({ anonymizationProfile: e.target.value as AnonymizationProfile })
                      }
                      className="mt-0.5 w-full rounded border border-[#D2CCBE] bg-white px-2 py-1 text-xs"
                    >
                      {(['standard', 'strict', 'research'] as const).map((p) => (
                        <option key={p} value={p}>
                          {lang === 'en'
                            ? ANONYMIZATION_PROFILE_INFO[p].labelEn
                            : ANONYMIZATION_PROFILE_INFO[p].labelEs}
                        </option>
                      ))}
                    </select>
                    <p className="mt-0.5 text-[10.5px] text-[#6A6E78]">
                      {lang === 'en'
                        ? ANONYMIZATION_PROFILE_INFO[security.anonymizationProfile].descEn
                        : ANONYMIZATION_PROFILE_INFO[security.anonymizationProfile].descEs}
                    </p>
                  </label>
                </div>

                <div className="rounded border border-[#DEDAD0] bg-[#F6F3EC] p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[#24406F]">
                      <Globe className="h-3.5 w-3.5" /> Idioma y accesibilidad
                    </span>
                    <select
                      value={lang}
                      onChange={(e) => onChangeLang(e.target.value as AppLanguage)}
                      className="rounded border border-[#D2CCBE] bg-white px-2 py-1 text-xs"
                    >
                      <option value="es">Español (ES)</option>
                      <option value="en">English (EN)</option>
                    </select>
                  </div>
                  <label className="inline-flex items-center gap-2 text-[11px]">
                    <input type="checkbox" checked={highContrast} onChange={onToggleHighContrast} />
                    Modo alto contraste en bordes y controles
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5 border-t border-[#DEDAD0] pt-2">
                    <span className="text-[11px] font-medium">Auditoría ({auditLog.length}):</span>
                    <button
                      type="button"
                      onClick={() =>
                        downloadStr(exportAuditLogCsv(auditLog), 'auditoria_visor_dicom.csv', 'text/csv')
                      }
                      className="inline-flex items-center gap-1 rounded border border-[#D2CCBE] bg-white px-2 py-0.5 text-[11px]"
                    >
                      <Download className="h-3 w-3" /> CSV
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadStr(
                          exportAuditLogJson(auditLog),
                          'auditoria_visor_dicom.json',
                          'application/json'
                        )
                      }
                      className="inline-flex items-center gap-1 rounded border border-[#D2CCBE] bg-white px-2 py-0.5 text-[11px]"
                    >
                      <Download className="h-3 w-3" /> JSON
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'hanging' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#DEDAD0] bg-[#F6F3EC] p-2.5">
                <label className="inline-flex items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    checked={hpAutoApply}
                    onChange={(e) => {
                      saveHangingProtocolsAutoApply(e.target.checked);
                      onChangeHpAutoApply(e.target.checked);
                    }}
                  />
                  Aplicar Hanging Protocol automáticamente al abrir un estudio
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const def = DEFAULT_HANGING_PROTOCOLS.map((r) => ({ ...r }));
                    saveHangingProtocols(def);
                    onChangeHangingRules(def);
                    setMsg('Reglas restablecidas.');
                  }}
                  className="inline-flex items-center gap-1 rounded border border-[#D2CCBE] bg-white px-2 py-1 text-[11px]"
                >
                  <RotateCcw className="h-3 w-3" /> Restaurar predefinidos
                </button>
              </div>

              <div className="divide-y divide-[#DEDAD0] rounded border border-[#DEDAD0] bg-white">
                {hangingRules.map((r) => (
                  <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                    <label className="inline-flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={r.enabled}
                        onChange={(e) => {
                          const next = hangingRules.map((x) =>
                            x.id === r.id ? { ...x, enabled: e.target.checked } : x
                          );
                          saveHangingProtocols(next);
                          onChangeHangingRules(next);
                        }}
                      />
                      <div>
                        <span className="font-medium">{r.name}</span>
                        <div className="font-mono text-[10px] text-[#6A6E78]">
                          Mod: {r.modality || 'cualquiera'} · Patrón: /{r.studyDescPattern || '.*'}/ · Layout: {r.layout}
                          {r.ww ? ` · WW ${r.ww}/WL ${r.wl}` : ''}
                        </div>
                      </div>
                    </label>
                    {!r.builtIn && (
                      <button
                        type="button"
                        onClick={() => {
                          const next = hangingRules.filter((x) => x.id !== r.id);
                          saveHangingProtocols(next);
                          onChangeHangingRules(next);
                        }}
                        className="p-1 text-[#6A6E78] hover:text-red-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <form onSubmit={handleAddHp} className="flex flex-wrap items-center gap-2 rounded border border-[#DEDAD0] bg-[#F6F3EC] p-2.5">
                <input
                  type="text"
                  value={hpName}
                  onChange={(e) => setHpName(e.target.value)}
                  placeholder="Nombre regla (ej. RM Próstata)"
                  className="flex-1 min-w-[140px] rounded border border-[#D2CCBE] bg-white px-2 py-1 text-[11px]"
                />
                <input
                  type="text"
                  value={hpMod}
                  onChange={(e) => setHpMod(e.target.value)}
                  placeholder="Mod (CT/MR)"
                  className="w-20 rounded border border-[#D2CCBE] bg-white px-2 py-1 text-[11px]"
                />
                <input
                  type="text"
                  value={hpPat}
                  onChange={(e) => setHpPat(e.target.value)}
                  placeholder="Regex descripción"
                  className="w-40 rounded border border-[#D2CCBE] bg-white px-2 py-1 font-mono text-[11px]"
                />
                <select
                  value={hpLayout}
                  onChange={(e) => setHpLayout(e.target.value as LayoutMode)}
                  className="rounded border border-[#D2CCBE] bg-white px-2 py-1 text-[11px]"
                >
                  <option value="mprStrip">MPR 3 vistas</option>
                  <option value="quad">Quad (MPR + 3D)</option>
                  <option value="compare">Comparar</option>
                  <option value="fusion">Fusión 2D/3D</option>
                  <option value="axial">Axial</option>
                </select>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 rounded bg-[#24406F] px-2.5 py-1 text-[11px] text-white"
                >
                  <Plus className="h-3 w-3" /> Añadir regla
                </button>
              </form>
            </div>
          )}

          {tab === 'shortcuts' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-[11px] text-[#6A6E78]">
                  Haz clic en un atajo y presiona la nueva combinación de teclas.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    saveShortcuts({ ...DEFAULT_SHORTCUTS });
                    onChangeShortcuts({ ...DEFAULT_SHORTCUTS });
                    setRecordingKey(null);
                  }}
                  className="inline-flex items-center gap-1 rounded border border-[#D2CCBE] bg-white px-2 py-1 text-[11px]"
                >
                  <RotateCcw className="h-3 w-3" /> Restablecer
                </button>
              </div>
              {conflicts.length > 0 && (
                <div className="rounded border border-amber-300 bg-amber-50 px-3 py-1.5 text-[11px] text-amber-900">
                  Conflictos detectados: {conflicts.map((c) => c[2]).join(', ')}
                </div>
              )}
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {(Object.keys(DEFAULT_SHORTCUTS) as ShortcutActionId[]).map((id) => (
                  <div
                    key={id}
                    className="flex items-center justify-between rounded border border-[#DEDAD0] bg-[#F6F3EC] px-2.5 py-1.5 text-[11px]"
                  >
                    <span>{lang === 'en' ? SHORTCUT_LABELS[id].en : SHORTCUT_LABELS[id].es}</span>
                    <button
                      type="button"
                      onClick={() => setRecordingKey(id)}
                      onKeyDown={(e) => {
                        if (recordingKey !== id) return;
                        e.preventDefault();
                        const combo = formatKeyboardEventCombo(e.nativeEvent);
                        if (!combo) return;
                        const next = { ...shortcuts, [id]: combo };
                        saveShortcuts(next);
                        onChangeShortcuts(next);
                        setRecordingKey(null);
                      }}
                      className={`rounded border px-2 py-0.5 font-mono text-[10.5px] ${
                        recordingKey === id
                          ? 'border-[#24406F] bg-[#24406F] text-white'
                          : 'border-[#D2CCBE] bg-white text-[#191C24]'
                      }`}
                    >
                      {recordingKey === id ? 'Pulsa tecla…' : shortcuts[id]}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'diagnostics' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#DEDAD0] bg-[#F6F3EC] p-2.5 text-[11px]">
                <span>
                  Caché LRU RAM: <strong>{formatBytesCompact(lruStats.totalBytes)}</strong> /{' '}
                  {formatBytesCompact(lruStats.maxBytes)} ({lruStats.count} vol.) · Web Worker:{' '}
                  <strong>{isDicomWorkerSupported() ? 'Disponible' : 'Hilo principal'}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    clearPerfMetrics();
                    setMsg('Métricas limpiadas.');
                  }}
                  className="rounded border border-[#D2CCBE] bg-white px-2 py-0.5 text-[10.5px]"
                >
                  Limpiar métricas
                </button>
              </div>

              <div>
                <h3 className="mb-1.5 font-semibold text-[#24406F]">Tiempos reales medidos (sin PHI)</h3>
                {perfRows.length === 0 ? (
                  <p className="rounded border border-[#DEDAD0] bg-[#F6F3EC] p-3 text-[11px] text-[#6A6E78]">
                    Aún no hay operaciones cronometradas en esta sesión. Carga un estudio DICOM o ejecuta un registro/cuantificación.
                  </p>
                ) : (
                  <table className="w-full border-collapse rounded border border-[#DEDAD0] bg-white text-[11px]">
                    <thead>
                      <tr className="border-b border-[#DEDAD0] bg-[#F5F2EB] text-left">
                        <th className="px-2 py-1.5">Operación</th>
                        <th className="px-2 py-1.5">n</th>
                        <th className="px-2 py-1.5">Último</th>
                        <th className="px-2 py-1.5">Media</th>
                        <th className="px-2 py-1.5">P95</th>
                      </tr>
                    </thead>
                    <tbody>
                      {perfRows.map((r) => (
                        <tr key={r.kind} className="border-b border-[#DEDAD0] last:border-0 font-mono">
                          <td className="px-2 py-1 font-sans">{r.label}</td>
                          <td className="px-2 py-1">{r.count}</td>
                          <td className="px-2 py-1">{r.lastMs} ms</td>
                          <td className="px-2 py-1">{r.avgMs} ms</td>
                          <td className={`px-2 py-1 ${r.overBudget ? 'text-amber-700 font-semibold' : ''}`}>
                            {r.p95Ms} ms
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              <div>
                <h3 className="mb-1.5 font-semibold text-[#24406F]">Matriz de Transfer Syntaxes DICOM</h3>
                <div className="max-h-48 overflow-y-auto rounded border border-[#DEDAD0] bg-white">
                  <table className="w-full border-collapse text-[10.5px]">
                    <tbody>
                      {TRANSFER_SYNTAX_MATRIX.map((ts) => (
                        <tr key={ts.uid} className="border-b border-[#DEDAD0] last:border-0">
                          <td className="px-2 py-1 font-mono text-[#6A6E78]">{ts.uid}</td>
                          <td className="px-2 py-1 font-medium">{ts.name}</td>
                          <td className="px-2 py-1">
                            <span
                              className={`rounded px-1.5 py-0.5 text-[9.5px] ${
                                ts.support === 'native'
                                  ? 'bg-emerald-100 text-emerald-900'
                                  : ts.support === 'browser-8bit'
                                    ? 'bg-amber-100 text-amber-900'
                                    : 'bg-[#E7E3D9] text-[#3A3D45]'
                              }`}
                            >
                              {ts.support === 'native'
                                ? 'Nativo'
                                : ts.support === 'browser-8bit'
                                  ? 'Navegador 8-bit'
                                  : 'Hook WASM'}
                            </span>
                          </td>
                          <td className="px-2 py-1 text-[#6A6E78]">{ts.notes}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
