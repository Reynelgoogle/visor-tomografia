import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  Compass,
  FolderOpen,
  HelpCircle,
  Search,
  Sparkles,
  X
} from 'lucide-react';
import {
  FEATURE_CATALOG,
  FEATURE_CATEGORIES,
  type FeatureCategory,
  type FeatureGuideItem
} from '../data/featureCatalog';

export interface FeatureActionEntry {
  disabled?: boolean;
  onRun: () => void;
}

interface HelpCatalogModalProps {
  open: boolean;
  hasStudy: boolean;
  initialQuery?: string;
  initialFeatureId?: string | null;
  actions: Record<string, FeatureActionEntry>;
  onClose: () => void;
  onOpenCommandSearch?: () => void;
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export const HelpCatalogModal: React.FC<HelpCatalogModalProps> = ({
  open,
  hasStudy,
  initialQuery = '',
  initialFeatureId = null,
  actions,
  onClose,
  onOpenCommandSearch
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [category, setCategory] = useState<'Todas' | FeatureCategory>('Todas');
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(initialFeatureId);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const cardRefs = useRef<Record<string, HTMLElement | null>>({});

  useEffect(() => {
    if (!open) return;
    setQuery(initialQuery);
    setSelectedId(initialFeatureId);
    if (initialFeatureId) {
      setCategory('Todas');
      setOnlyAvailable(false);
    }
    window.setTimeout(() => {
      searchInputRef.current?.focus();
      if (initialFeatureId && cardRefs.current[initialFeatureId]) {
        cardRefs.current[initialFeatureId]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 30);
  }, [open, initialQuery, initialFeatureId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const filtered = useMemo(() => {
    const q = normalizeText(query.trim());
    return FEATURE_CATALOG.filter((item) => {
      if (category !== 'Todas' && item.category !== category) return false;
      if (onlyAvailable && item.requiresStudy && !hasStudy) return false;
      if (!q) return true;
      const haystack = normalizeText(
        `${item.title} ${item.category} ${item.summary} ${item.useCase} ${item.howTo} ${item.where} ${item.keywords} ${item.shortcut ?? ''}`
      );
      return q.split(/\s+/).every((token) => haystack.includes(token));
    });
  }, [query, category, onlyAvailable, hasStudy]);

  const countsByCategory = useMemo(() => {
    const counts = new Map<FeatureCategory, number>();
    for (const cat of FEATURE_CATEGORIES) counts.set(cat, 0);
    for (const item of FEATURE_CATALOG) {
      counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
    }
    return counts;
  }, []);

  if (!open) return null;

  const quickExamples = ['Cobb', 'RECIST', 'MIP', 'Hueso', 'Shutter PHI', 'Fusión', 'Agatston', 'Ventanas', 'PDF'];

  const handleRunFeature = (item: FeatureGuideItem) => {
    const act = actions[item.id];
    if (!act || act.disabled) return;
    onClose();
    act.onRun();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Guía completa de funciones del visor"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[88vh] flex flex-col overflow-hidden rounded-xl border border-[#C8C2B4] bg-[#FBFAF6] text-[#191C24] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DEDAD0] bg-[#F3F0E8] px-4 py-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#24406F] text-[#FBFAF6] flex items-center justify-center shrink-0">
              <BookOpen className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-[15px] font-bold text-[#191C24] leading-tight">
                Guía completa de funciones — ¿Para qué sirve cada herramienta?
              </h2>
              <p className="text-[12px] text-[#555963]">
                {FEATURE_CATALOG.length} funciones explicadas con su uso clínico específico, ubicación y acceso directo.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {onOpenCommandSearch && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenCommandSearch();
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#C8C2B4] bg-[#FBFAF6] text-xs font-medium text-[#24406F] hover:border-[#24406F]"
              >
                <Search className="w-3.5 h-3.5" />
                <span>Buscador rápido (Ctrl+K)</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-md p-1.5 text-[#555963] hover:bg-[#E4DFD3] hover:text-[#191C24]"
              aria-label="Cerrar guía de funciones"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Search & Filters */}
        <div className="border-b border-[#DEDAD0] bg-[#F7F4EC] px-4 py-3 space-y-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[240px]">
              <Search className="w-4 h-4 text-[#24406F] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar función, síntoma o uso (ej: escoliosis, hueso, calcio, tapar nombre, multimonitor, PDF)…"
                className="w-full pl-9 pr-8 py-2 rounded-md border border-[#C8C2B4] bg-[#FBFAF6] text-[13px] text-[#191C24] placeholder:text-[#7A7E88] focus:outline-none focus:border-[#24406F]"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-[#6A6E78] hover:text-[#191C24]"
                  aria-label="Limpiar búsqueda"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <label className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-md border border-[#DEDAD0] bg-[#FBFAF6] text-xs text-[#3A3D45] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={onlyAvailable}
                onChange={(e) => setOnlyAvailable(e.target.checked)}
              />
              <span>Solo disponibles ahora</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
            <span className="text-[#6A6E78] mr-1">Ejemplos:</span>
            {quickExamples.map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => setQuery(ex)}
                className="px-2 py-0.5 rounded border border-[#D8D3C6] bg-[#FBFAF6] text-[#24406F] hover:border-[#24406F] hover:bg-[#EAE6DC]/60 transition-colors"
              >
                {ex}
              </button>
            ))}
          </div>

          {/* Category filter bar */}
          <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => setCategory('Todas')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap border transition-colors ${
                category === 'Todas'
                  ? 'bg-[#24406F] text-[#FBFAF6] border-[#24406F]'
                  : 'bg-[#FBFAF6] text-[#3A3D45] border-[#DEDAD0] hover:border-[#24406F]'
              }`}
            >
              Todas ({FEATURE_CATALOG.length})
            </button>
            {FEATURE_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap border transition-colors ${
                  category === cat
                    ? 'bg-[#24406F] text-[#FBFAF6] border-[#24406F]'
                    : 'bg-[#FBFAF6] text-[#3A3D45] border-[#DEDAD0] hover:border-[#24406F]'
                }`}
              >
                {cat} ({countsByCategory.get(cat) ?? 0})
              </button>
            ))}
          </div>
        </div>

        {/* Body list */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3 bg-[#F1F0EA]/65">
          {!hasStudy && (
            <div className="flex items-center gap-2 rounded-lg border border-[#D4CFC2] bg-[#F7F4EC] px-3 py-2 text-xs text-[#3A3D45]">
              <FolderOpen className="w-4 h-4 text-[#24406F] shrink-0" />
              <span>
                Todavía no hay un estudio cargado: puedes consultar todas las funciones aquí y, en las que requieran volumen DICOM, cargar un estudio primero para probarlas.
              </span>
            </div>
          )}

          {filtered.length === 0 ? (
            <div className="rounded-lg border border-[#DEDAD0] bg-[#FBFAF6] p-8 text-center space-y-2">
              <HelpCircle className="w-8 h-8 text-[#8A8C92] mx-auto" />
              <div className="text-sm font-semibold text-[#191C24]">
                No se encontraron funciones para "{query}"
              </div>
              <p className="text-xs text-[#6A6E78]">
                Prueba con otra palabra (ej. "regla", "hueso", "cortar", "pdf", "ventana", "pacs") o cambia de categoría.
              </p>
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setCategory('Todas');
                  setOnlyAvailable(false);
                }}
                className="mt-2 px-3 py-1.5 rounded bg-[#24406F] text-white text-xs font-medium"
              >
                Mostrar todas las funciones
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {filtered.map((item) => {
                const action = actions[item.id];
                const isSelected = selectedId === item.id;
                const needsStudyNotice = Boolean(item.requiresStudy && !hasStudy);
                return (
                  <article
                    key={item.id}
                    ref={(el) => {
                      cardRefs.current[item.id] = el;
                    }}
                    className={`rounded-lg border bg-[#FBFAF6] p-3.5 flex flex-col justify-between gap-2.5 transition-shadow ${
                      isSelected
                        ? 'border-[#24406F] ring-2 ring-[#24406F]/25 shadow-md'
                        : 'border-[#DEDAD0] hover:border-[#C2BBA9]'
                    }`}
                  >
                    <div className="space-y-2">
                      {/* Title + badges */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-1 min-w-0">
                          <span className="inline-block px-1.5 py-0.5 rounded bg-[#EAE6DC] text-[#24406F] text-[10.5px] font-semibold">
                            {item.category}
                          </span>
                          <h3 className="text-[13.5px] font-bold text-[#191C24] leading-snug">
                            {item.title}
                          </h3>
                        </div>
                        {item.shortcut && (
                          <kbd className="px-1.5 py-0.5 rounded border border-[#D2CCBE] bg-[#F5F2EB] font-mono text-[11px] font-semibold text-[#24406F] shrink-0">
                            {item.shortcut}
                          </kbd>
                        )}
                      </div>

                      {/* Qué hace */}
                      <p className="text-[12px] text-[#3A3D45] leading-relaxed">
                        <span className="font-semibold text-[#191C24]">Qué hace: </span>
                        {item.summary}
                      </p>

                      {/* Para qué se usa específicamente */}
                      <div className="rounded-md border border-[#24406F]/20 bg-[#24406F]/[0.05] px-2.5 py-2 text-[12px] text-[#191C24] leading-relaxed whitespace-pre-line">
                        <div className="flex items-center gap-1 font-semibold text-[#24406F] mb-0.5 text-[11.5px]">
                          <Sparkles className="w-3.5 h-3.5 shrink-0" />
                          ¿Para qué se usa específicamente?
                        </div>
                        {item.useCase}
                      </div>

                      {/* Cómo usar / Dónde está */}
                      <div className="text-[11.5px] text-[#555963] space-y-0.5">
                        <div className="flex items-start gap-1.5">
                          <Compass className="w-3.5 h-3.5 text-[#6A6E78] mt-0.5 shrink-0" />
                          <span>
                            <strong className="text-[#2A2D35]">Dónde está:</strong> {item.where}
                          </span>
                        </div>
                        <div>
                          <strong className="text-[#2A2D35]">Cómo usarla:</strong> {item.howTo}
                        </div>
                      </div>
                    </div>

                    {/* Footer action */}
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#EAE6DC]">
                      {needsStudyNotice ? (
                        <span className="text-[11px] font-medium text-[#8A5A12]">
                          Requiere abrir un estudio DICOM primero
                        </span>
                      ) : (
                        <span className="text-[11px] text-[#0E8A63] font-medium">
                          {action ? 'Disponible ahora' : 'Consulta desde su menú/barra'}
                        </span>
                      )}

                      {action && (
                        <button
                          type="button"
                          disabled={Boolean(action.disabled)}
                          onClick={() => handleRunFeature(item)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                            action.disabled
                              ? 'bg-[#EAE6DC] text-[#8A8C92] cursor-not-allowed'
                              : 'bg-[#24406F] text-white hover:bg-[#2E4F80]'
                          }`}
                        >
                          <span>Ir / Usar ahora</span>
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-[#DEDAD0] bg-[#F3F0E8] px-4 py-2.5 text-xs text-[#555963] shrink-0">
          <span>
            Mostrando <strong className="text-[#191C24]">{filtered.length}</strong> de{' '}
            <strong className="text-[#191C24]">{FEATURE_CATALOG.length}</strong> funciones documentadas
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded border border-[#C8C2B4] bg-[#FBFAF6] text-[#191C24] font-medium hover:bg-[#EAE5DA]"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};
