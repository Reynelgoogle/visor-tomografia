import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Command, HelpCircle, Search, X } from 'lucide-react';
import { FEATURE_CATALOG, type FeatureGuideItem } from '../data/featureCatalog';

export interface PaletteCommand {
  id: string;
  label: string;
  category: string;
  shortcut?: string;
  disabled?: boolean;
  description?: string;
  useCase?: string;
  keywords?: string;
  onRun: () => void;
}

interface CommandPaletteModalProps {
  open: boolean;
  commands: PaletteCommand[];
  onClose: () => void;
  onOpenHelpFeature?: (featureId: string | null, query?: string) => void;
}

function normalizeSearch(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

interface SearchResultItem {
  id: string;
  label: string;
  category: string;
  shortcut?: string;
  disabled?: boolean;
  description?: string;
  useCase?: string;
  where?: string;
  keywords?: string;
  hasHelpEntry: boolean;
  onRun?: () => void;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  open,
  commands,
  onClose,
  onOpenHelpFeature
}) => {
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setSelectedIdx(0);
    window.setTimeout(() => inputRef.current?.focus(), 20);
  }, [open]);

  const unifiedList = useMemo<SearchResultItem[]>(() => {
    const byId = new Map<string, FeatureGuideItem>();
    for (const f of FEATURE_CATALOG) byId.set(f.id, f);

    const cmdById = new Map<string, PaletteCommand>();
    for (const c of commands) cmdById.set(c.id, c);

    const out: SearchResultItem[] = [];
    const seen = new Set<string>();

    for (const c of commands) {
      seen.add(c.id);
      const guide = byId.get(c.id);
      out.push({
        id: c.id,
        label: c.label,
        category: c.category,
        shortcut: c.shortcut ?? guide?.shortcut,
        disabled: c.disabled,
        description: c.description ?? guide?.summary,
        useCase: c.useCase ?? guide?.useCase,
        where: guide?.where,
        keywords: `${c.keywords ?? ''} ${guide?.keywords ?? ''}`.trim(),
        hasHelpEntry: Boolean(guide),
        onRun: c.onRun
      });
    }

    for (const f of FEATURE_CATALOG) {
      if (seen.has(f.id)) continue;
      const cmd = cmdById.get(f.id);
      out.push({
        id: f.id,
        label: f.title,
        category: f.category,
        shortcut: f.shortcut,
        disabled: cmd?.disabled,
        description: f.summary,
        useCase: f.useCase,
        where: f.where,
        keywords: f.keywords,
        hasHelpEntry: true,
        onRun: cmd?.onRun
      });
    }
    return out;
  }, [commands]);

  const filtered = useMemo(() => {
    const q = normalizeSearch(query.trim());
    const matched = !q
      ? unifiedList
      : unifiedList.filter((c) => {
          const hay = normalizeSearch(
            `${c.label} ${c.category} ${c.description ?? ''} ${c.useCase ?? ''} ${c.where ?? ''} ${c.keywords ?? ''}`
          );
          return q.split(/\s+/).every((tok) => hay.includes(tok));
        });
    // Sort enabled commands before disabled ones so actionable items are selected first
    return [...matched].sort((a, b) => Number(Boolean(a.disabled)) - Number(Boolean(b.disabled)));
  }, [unifiedList, query]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  if (!open) return null;

  const execute = (item?: SearchResultItem) => {
    if (!item) return;
    if (item.disabled || !item.onRun) {
      if (onOpenHelpFeature) {
        onClose();
        onOpenHelpFeature(item.hasHelpEntry ? item.id : null, item.hasHelpEntry ? '' : query);
      }
      return;
    }
    onClose();
    item.onRun();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/35 px-4 pt-16"
      role="dialog"
      aria-modal="true"
      aria-label="Buscar función o comando"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-xl border border-[#C8C2B4] bg-[#FBFAF6] text-[#191C24] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-[#DEDAD0] bg-[#F5F2EB] px-3.5 py-2.5">
          <Search className="h-4 w-4 text-[#24406F] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIdx((i) => Math.min(filtered.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                execute(filtered[selectedIdx]);
              }
            }}
            placeholder="Busca cualquier función o necesidad (ej. cobb, calcio, hueso, fusion, ventanas, pdf, lupa)…"
            className="flex-1 bg-transparent text-[13px] text-[#191C24] placeholder:text-[#7A7E88] focus:outline-none"
          />
          {onOpenHelpFeature && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenHelpFeature(null, query);
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#D2CCBE] bg-[#FBFAF6] text-[11px] font-medium text-[#24406F] hover:border-[#24406F] shrink-0"
              title="Abrir guía completa explicando todas las funciones"
            >
              <BookOpen className="w-3 h-3" />
              <span className="hidden sm:inline">Guía completa</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-[#6A6E78] hover:bg-[#E7E3D9]"
            aria-label="Cerrar buscador"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <ul className="max-h-[420px] overflow-y-auto divide-y divide-[#EAE6DC]" role="listbox">
          {filtered.length === 0 ? (
            <li className="px-4 py-7 text-center text-xs text-[#6A6E78] space-y-2">
              <div>No se encontraron funciones para "{query}".</div>
              {onOpenHelpFeature && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenHelpFeature(null, '');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#24406F] text-white text-xs font-medium"
                >
                  <BookOpen className="w-3 h-3" />
                  Explorar toda la guía de funciones
                </button>
              )}
            </li>
          ) : (
            filtered.map((cmd, idx) => {
              const active = idx === selectedIdx;
              const previewText = cmd.useCase || cmd.description;
              return (
                <li key={cmd.id} role="option" aria-selected={active}>
                  <div
                    onMouseEnter={() => setSelectedIdx(idx)}
                    className={`flex items-start justify-between gap-2 px-3.5 py-2.5 transition-colors ${
                      active ? 'bg-[#24406F] text-white' : 'text-[#191C24] hover:bg-[#EFECE4]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => execute(cmd)}
                      className="flex-1 text-left min-w-0"
                    >
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <Command className="h-3 w-3 opacity-65 shrink-0" />
                        <span className="font-semibold">{cmd.label}</span>
                        <span
                          className={`text-[10.5px] ${active ? 'text-white/80' : 'text-[#6A6E78]'}`}
                        >
                          · {cmd.category}
                        </span>
                        {cmd.disabled && (
                          <span
                            className={`px-1.5 py-0.2 rounded text-[10px] font-medium ${
                              active
                                ? 'bg-white/20 text-white'
                                : 'bg-[#EAE6DC] text-[#8A5A12]'
                            }`}
                          >
                            Requiere estudio
                          </span>
                        )}
                      </div>
                      {previewText && (
                        <p
                          className={`mt-1 text-[11px] leading-snug line-clamp-2 ${
                            active ? 'text-white/90' : 'text-[#555963]'
                          }`}
                        >
                          {previewText}
                        </p>
                      )}
                      {cmd.where && (
                        <div
                          className={`mt-0.5 text-[10.5px] ${
                            active ? 'text-white/75' : 'text-[#7A7E88]'
                          }`}
                        >
                          Ubicación: {cmd.where}
                        </div>
                      )}
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                      {onOpenHelpFeature && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onClose();
                            onOpenHelpFeature(cmd.hasHelpEntry ? cmd.id : null, cmd.hasHelpEntry ? '' : cmd.label);
                          }}
                          title="Ver explicación detallada de esta función"
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10.5px] font-medium transition-colors ${
                            active
                              ? 'border-white/35 bg-white/15 text-white hover:bg-white/25'
                              : 'border-[#D2CCBE] bg-[#F6F3EC] text-[#24406F] hover:border-[#24406F]'
                          }`}
                        >
                          <HelpCircle className="w-3 h-3" />
                          <span className="hidden sm:inline">¿Para qué sirve?</span>
                        </button>
                      )}
                      {cmd.shortcut && (
                        <kbd
                          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                            active
                              ? 'border-white/30 bg-white/15 text-white'
                              : 'border-[#D2CCBE] bg-[#F6F3EC] text-[#3A3D45]'
                          }`}
                        >
                          {cmd.shortcut}
                        </kbd>
                      )}
                    </div>
                  </div>
                </li>
              );
            })
          )}
        </ul>

        <div className="flex items-center justify-between gap-2 border-t border-[#DEDAD0] bg-[#F5F2EB] px-3.5 py-2 text-[11px] text-[#555963]">
          <span>
            Enter: ejecutar función (o abrir su guía si requiere estudio) · ↑/↓ navegar
          </span>
          <span>{filtered.length} resultados</span>
        </div>
      </div>
    </div>
  );
};
