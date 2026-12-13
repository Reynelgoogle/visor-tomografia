import React, { useState } from 'react';
import { BookOpen, Box, FolderOpen, Layers, Ruler, X } from 'lucide-react';
import type { AppLanguage } from '../types/dicom';

const ONBOARDING_DISMISSED_KEY = 'visor_tomo_onboarding_seen_v1';

export function isOnboardingDismissed(): boolean {
  try {
    return globalThis.localStorage?.getItem(ONBOARDING_DISMISSED_KEY) === '1';
  } catch {
    return true;
  }
}

export function setOnboardingDismissed(dismissed: boolean): void {
  try {
    globalThis.localStorage?.setItem(ONBOARDING_DISMISSED_KEY, dismissed ? '1' : '0');
  } catch {
    // ignore
  }
}

interface OnboardingModalProps {
  open: boolean;
  lang: AppLanguage;
  onClose: () => void;
  onOpenFiles: () => void;
  onOpenLibrary: () => void;
  onOpenFullCatalog?: () => void;
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  open,
  lang,
  onClose,
  onOpenFiles,
  onOpenLibrary,
  onOpenFullCatalog
}) => {
  const [dontShow, setDontShow] = useState(true);
  if (!open) return null;

  const finish = (action?: () => void) => {
    if (dontShow) setOnboardingDismissed(true);
    onClose();
    action?.();
  };

  const steps =
    lang === 'en'
      ? [
          {
            icon: FolderOpen,
            title: '1. Load real DICOM data',
            desc: 'Drop individual .dcm files, a full folder (with DICOMDIR), a ZIP archive, or connect to DICOMweb / Tauri PACS.'
          },
          {
            icon: Layers,
            title: '2. MPR, Fusion & Hanging Protocols',
            desc: 'Scroll axial/coronal/sagittal views, switch MIP/MinIP/Avg, fuse two series (rigid 3D NCC), and apply rules automatically.'
          },
          {
            icon: Ruler,
            title: '3. Quantify & Export Interoperably',
            desc: 'Measure distance, angle, ROI+histogram, 3D distances, CPR/stenosis, and export PDF, DICOM SEG, SR, RTSTRUCT, GSPS, CSV/JSON.'
          },
          {
            icon: Box,
            title: '4. Fast Keyboard & Privacy Controls',
            desc: 'Press Ctrl+K for the command palette. Configure optional AES-GCM encrypted local library, auto-lock, and anonymization profiles.'
          }
        ]
      : [
          {
            icon: FolderOpen,
            title: '1. Carga estudios DICOM reales',
            desc: 'Arrastra archivos .dcm, una carpeta completa (incluyendo DICOMDIR), un ZIP o conéctate a DICOMweb / PACS nativo Tauri.'
          },
          {
            icon: Layers,
            title: '2. MPR, Fusión y Hanging Protocols',
            desc: 'Navega axial/coronal/sagital, activa MIP/MinIP/Avg, fusiona dos series (registro rígido 3D NCC) y aplica diseños automáticos.'
          },
          {
            icon: Ruler,
            title: '3. Mide y exporta de forma interoperable',
            desc: 'Regla, ángulo, ROI con histograma, mediciones 3D, CPR/estenosis y exportación PDF, DICOM SEG, SR, RTSTRUCT, GSPS, CSV y JSON.'
          },
          {
            icon: Box,
            title: '4. Atajos rápidos y privacidad local',
            desc: 'Pulsa Ctrl+K para la paleta de comandos. Activa cifrado AES-GCM, bloqueo por inactividad y perfiles de anonimización en Opciones.'
          }
        ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Guía rápida"
    >
      <div className="w-full max-w-2xl overflow-hidden rounded-lg border border-[#D2CCBE] bg-[#FBFAF6] text-[#191C24] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#DEDAD0] bg-[#F5F2EB] px-4 py-3">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-[#24406F]" />
            <h2 className="text-sm font-semibold">
              {lang === 'en' ? 'Quick Start Guide' : 'Guía rápida del Visor de Tomografía'}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => finish()}
            className="rounded p-1 text-[#6A6E78] hover:bg-[#E7E3D9]"
            aria-label="Cerrar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
          {steps.map((s) => {
            const Icon = s.icon;
            return (
              <div key={s.title} className="rounded-md border border-[#DEDAD0] bg-[#F6F3EC] p-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#24406F]">
                  <Icon className="h-4 w-4" />
                  {s.title}
                </div>
                <p className="mt-1 text-[11.5px] leading-relaxed text-[#3A3D45]">{s.desc}</p>
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DEDAD0] bg-[#F5F2EB] px-4 py-3 text-xs">
          <label className="inline-flex items-center gap-1.5 text-[11px] text-[#3A3D45]">
            <input
              type="checkbox"
              checked={dontShow}
              onChange={(e) => setDontShow(e.target.checked)}
            />
            {lang === 'en' ? 'Do not show again on startup' : 'No volver a mostrar al iniciar'}
          </label>
          <div className="flex flex-wrap items-center gap-2">
            {onOpenFullCatalog && (
              <button
                type="button"
                onClick={() => finish(onOpenFullCatalog)}
                className="rounded border border-[#24406F]/35 bg-[#24406F]/10 px-3 py-1.5 text-xs font-medium text-[#24406F] hover:bg-[#24406F]/18"
              >
                {lang === 'en' ? 'All functions & uses' : 'Todas las funciones y para qué sirven'}
              </button>
            )}
            <button
              type="button"
              onClick={() => finish(onOpenLibrary)}
              className="rounded border border-[#D2CCBE] bg-[#FBFAF6] px-3 py-1.5 text-xs hover:bg-[#EAE5DA]"
            >
              {lang === 'en' ? 'Local library' : 'Biblioteca local'}
            </button>
            <button
              type="button"
              onClick={() => finish(onOpenFiles)}
              className="rounded bg-[#24406F] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#2E4F80]"
            >
              {lang === 'en' ? 'Open DICOM…' : 'Abrir DICOM…'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
