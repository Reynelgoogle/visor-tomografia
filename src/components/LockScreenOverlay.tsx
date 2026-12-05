import React, { useState } from 'react';
import { Lock, LogOut, ShieldCheck } from 'lucide-react';
import type { AppLanguage, SecuritySettings } from '../types/dicom';
import { t } from '../i18n/translations';
import { unlockVaultWithPassword } from '../utils/securityCrypto';

interface LockScreenOverlayProps {
  open: boolean;
  lang: AppLanguage;
  security: SecuritySettings;
  reason?: 'idle' | 'manual' | 'vault';
  onUnlock: () => void;
  onCloseSessionAndClear: () => void;
}

export const LockScreenOverlay: React.FC<LockScreenOverlayProps> = ({
  open,
  lang,
  security,
  reason = 'manual',
  onUnlock,
  onCloseSessionAndClear
}) => {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const requiresPassword = Boolean(security.encryptionEnabled && security.vaultVerifierB64);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!requiresPassword) {
      onUnlock();
      return;
    }
    setBusy(true);
    try {
      const ok = await unlockVaultWithPassword(security, password);
      if (!ok) {
        setError(t(lang, 'lock.wrongPassword'));
      } else {
        setPassword('');
        onUnlock();
      }
    } catch {
      setError(t(lang, 'lock.wrongPassword'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-[#F1F0EA] p-6 text-[#191C24]"
      role="dialog"
      aria-modal="true"
      aria-label={t(lang, 'lock.title')}
    >
      <div className="w-full max-w-sm rounded-lg border border-[#D2CCBE] bg-[#FBFAF6] p-6 shadow-xl space-y-4">
        <div className="flex flex-col items-center text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-[#D2CCBE] bg-[#F5F2EB] text-[#24406F]">
            <Lock className="h-5 w-5" />
          </div>
          <h2 className="text-base font-semibold">{t(lang, 'lock.title')}</h2>
          <p className="mt-1 text-xs text-[#6A6E78]">{t(lang, 'lock.subtitle')}</p>
          {reason === 'idle' && (
            <p className="mt-1.5 text-[11px] text-amber-800">
              {lang === 'en'
                ? 'Locked automatically after inactivity timeout.'
                : 'Bloqueo automático por inactividad.'}
            </p>
          )}
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
          {requiresPassword && (
            <div>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t(lang, 'lock.passwordPlaceholder')}
                autoFocus
                className="w-full rounded border border-[#D2CCBE] bg-white px-3 py-2 text-xs focus:border-[#24406F] focus:outline-none"
              />
            </div>
          )}
          {error && <p className="text-xs text-red-700">{error}</p>}
          <button
            type="submit"
            disabled={busy || (requiresPassword && password.length === 0)}
            className="flex w-full items-center justify-center gap-1.5 rounded bg-[#24406F] px-4 py-2 text-xs font-medium text-white hover:bg-[#2E4F80] disabled:opacity-50"
          >
            <ShieldCheck className="h-4 w-4" />
            {busy ? '…' : t(lang, 'lock.unlock')}
          </button>
        </form>

        <div className="border-t border-[#DEDAD0] pt-3 text-center">
          <button
            type="button"
            onClick={onCloseSessionAndClear}
            className="inline-flex items-center gap-1 text-[11px] text-[#6A6E78] hover:text-red-700"
          >
            <LogOut className="h-3.5 w-3.5" />
            {lang === 'en'
              ? 'Close active study from memory (logout)'
              : 'Cerrar estudio activo de memoria (salir)'}
          </button>
        </div>
      </div>
    </div>
  );
};
