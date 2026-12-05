import React, { useMemo, useState } from 'react';
import { Search, ShieldCheck, X } from 'lucide-react';
import type { DicomTagEntry, StudyMeta } from '../types/dicom';
import { describeTransferSyntax, getDisplayMeta, getDisplayTags } from '../dicom/dicomGeometry';

interface DicomTagsModalProps {
  open: boolean;
  meta: StudyMeta;
  tags: DicomTagEntry[];
  anonymize?: boolean;
  onToggleAnonymize?: () => void;
  onClose: () => void;
}

export const DicomTagsModal: React.FC<DicomTagsModalProps> = ({
  open,
  meta,
  tags,
  anonymize = false,
  onToggleAnonymize,
  onClose
}) => {
  const [query, setQuery] = useState('');

  const displayMeta = useMemo(() => getDisplayMeta(meta, anonymize), [meta, anonymize]);
  const displayTags = useMemo(() => getDisplayTags(tags, anonymize), [tags, anonymize]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return displayTags;
    return displayTags.filter(
      (t) =>
        t.tag.toLowerCase().includes(q) ||
        t.name.toLowerCase().includes(q) ||
        t.value.toLowerCase().includes(q)
    );
  }, [displayTags, query]);

  if (!open) return null;

  const tsDesc = displayMeta.transferSyntax ? describeTransferSyntax(displayMeta.transferSyntax) : '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Inspector de metadatos DICOM"
    >
      <div
        className="w-full max-w-3xl max-h-[82vh] flex flex-col bg-[#FBFAF6] border border-[#D2CCBE]/80 rounded-lg overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-[#DEDAD0]">
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold text-[#191C24] truncate">
              Metadatos DICOM · {displayMeta.patient}
              {anonymize && (
                <span className="ml-2 text-[12.5px] font-medium text-[#0F7A5A] font-mono">
                  [PHI anonimizado]
                </span>
              )}
            </h2>
            <p className="text-sm text-[#6A6E78] mt-0.5 truncate">
              {displayMeta.study} · {displayMeta.series} · {displayTags.length} etiquetas
              {tsDesc ? ` · ${tsDesc}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onToggleAnonymize && (
              <button
                type="button"
                onClick={onToggleAnonymize}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[13px] font-medium border transition-colors ${
                  anonymize
                    ? 'bg-[#0E8A63]/15 border-[#0E8A63]/50 text-[#0F7A5A]'
                    : 'bg-[#F6F3EC] border-[#D2CCBE] text-[#3A3D45] hover:text-white'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                {anonymize ? 'Anonimizado' : 'Anonimizar PHI'}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-md text-[#6A6E78] hover:text-[#191C24] hover:bg-[#E4E0D5] transition-colors"
              aria-label="Cerrar inspector DICOM"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="px-5 py-3 border-b border-[#DEDAD0]/80 bg-[#F8F5EF]">
          <div className="relative">
            <Search className="w-4 h-4 text-[#8A8C92] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filtrar por etiqueta, nombre o valor (ej. 0028, PixelSpacing, KVP)…"
              className="w-full pl-9 pr-3 py-2 text-sm bg-[#F6F3EC] border border-[#D2CCBE]/80 rounded-md text-[#191C24] placeholder:text-[#A19F97] focus:outline-none focus:border-[#24406F]"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto thin-scroll">
          <table className="w-full text-left border-collapse text-sm">
            <thead className="sticky top-0 bg-[#F4F1EA] border-b border-[#DEDAD0] text-[13px] text-[#6A6E78]">
              <tr>
                <th className="py-2.5 px-4 font-medium w-28">Tag</th>
                <th className="py-2.5 px-2 font-medium w-14">VR</th>
                <th className="py-2.5 px-3 font-medium w-52">Atributo</th>
                <th className="py-2.5 px-4 font-medium">Valor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DEDAD0]/60">
              {filtered.map((t) => (
                <tr key={t.tag} className="hover:bg-[#E4E0D5]/35">
                  <td className="py-2 px-4 font-mono text-[#2E4F80] whitespace-nowrap">{t.tag}</td>
                  <td className="py-2 px-2 font-mono text-[#6A6E78]">{t.vr}</td>
                  <td className="py-2 px-3 text-[#2A2D35] font-medium">{t.name}</td>
                  <td className="py-2 px-4 font-mono text-[#3A3D45] break-all">{t.value}</td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-[#8A8C92]">
                    Sin coincidencias para «{query}».
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
