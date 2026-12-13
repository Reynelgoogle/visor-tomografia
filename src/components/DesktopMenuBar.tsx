import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, Check, ChevronRight, Scan, Search } from 'lucide-react';

export type MenuEntry =
  | { type: 'separator' }
  | { type: 'label'; label: string }
  | {
      type: 'item';
      id: string;
      label: string;
      shortcut?: string;
      checked?: boolean;
      radio?: boolean;
      disabled?: boolean;
      danger?: boolean;
      onSelect: () => void;
    }
  | {
      type: 'submenu';
      id: string;
      label: string;
      disabled?: boolean;
      items: MenuEntry[];
    };

export interface TopMenuGroup {
  id: string;
  label: string;
  items: MenuEntry[];
}

interface DesktopMenuBarProps {
  menus: TopMenuGroup[];
  studyLabel: string;
  onQuickOpenCredits: () => void;
  onOpenSearch?: () => void;
  onOpenHelpCatalog?: () => void;
}

const MenuDropdownList: React.FC<{
  entries: MenuEntry[];
  onCloseAll: () => void;
  alignRight?: boolean;
}> = ({ entries, onCloseAll, alignRight = false }) => {
  const [openSubId, setOpenSubId] = useState<string | null>(null);

  return (
    <div
      role="menu"
      className={`min-w-[238px] max-w-[300px] py-1 bg-[#F5F2EB] border border-[#D2CCBE]/85 rounded-md shadow-[0_14px_34px_rgba(33,30,26,0.16)] text-[14px] text-[#2A2D35] ${
        alignRight ? 'right-0' : 'left-0'
      }`}
    >
      {entries.map((entry, idx) => {
        if (entry.type === 'separator') {
          return <div key={`sep-${idx}`} className="my-1 border-t border-[#DEDAD0]/95" role="separator" />;
        }
        if (entry.type === 'label') {
          return (
            <div
              key={`lbl-${idx}`}
              className="px-3 pt-1.5 pb-0.5 text-[12px] font-semibold uppercase tracking-wider text-[#8A8C92]"
            >
              {entry.label}
            </div>
          );
        }
        if (entry.type === 'submenu') {
          const isOpen = openSubId === entry.id && !entry.disabled;
          return (
            <div
              key={entry.id}
              className="relative"
              onMouseEnter={() => {
                if (!entry.disabled) setOpenSubId(entry.id);
              }}
              onMouseLeave={() => {
                setOpenSubId((cur) => (cur === entry.id ? null : cur));
              }}
            >
              <button
                type="button"
                role="menuitem"
                aria-haspopup="menu"
                aria-expanded={isOpen}
                disabled={entry.disabled}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!entry.disabled) setOpenSubId((cur) => (cur === entry.id ? null : entry.id));
                }}
                className={`w-full flex items-center gap-2 px-2.5 py-1.5 text-left transition-colors ${
                  entry.disabled
                    ? 'text-[#A19F97] cursor-default'
                    : isOpen
                    ? 'bg-[#24406F]/18 text-[#5E77A0]'
                    : 'hover:bg-[#24406F]/15 hover:text-[#111318]'
                }`}
              >
                <span className="w-3.5 shrink-0" aria-hidden="true" />
                <span className="flex-1 truncate">{entry.label}</span>
                <ChevronRight className="w-3.5 h-3.5 text-[#8A8C92] shrink-0" />
              </button>

              {isOpen && (
                <div
                  className={`absolute top-0 z-[70] ${
                    alignRight ? 'right-full pr-0.5' : 'left-full pl-0.5'
                  }`}
                >
                  <MenuDropdownList entries={entry.items} onCloseAll={onCloseAll} alignRight={alignRight} />
                </div>
              )}
            </div>
          );
        }

        return (
          <button
            key={entry.id}
            type="button"
            role="menuitem"
            disabled={entry.disabled}
            onMouseEnter={() => setOpenSubId(null)}
            onClick={() => {
              if (entry.disabled) return;
              onCloseAll();
              entry.onSelect();
            }}
            className={`w-full flex items-center gap-2 px-2.5 py-1.5 text-left transition-colors ${
              entry.disabled
                ? 'text-[#A19F97] cursor-default'
                : entry.danger
                ? 'text-[#A33A3A] hover:bg-[#B44343]/20 hover:text-[#A33A3A]'
                : 'hover:bg-[#24406F]/18 hover:text-[#111318]'
            }`}
          >
            <span className="w-3.5 h-3.5 flex items-center justify-center shrink-0" aria-hidden="true">
              {entry.checked &&
                (entry.radio ? (
                  <span className="w-1.5 h-1.5 rounded-full bg-[#2E4F80]" />
                ) : (
                  <Check className="w-3.5 h-3.5 text-[#2E4F80]" />
                ))}
            </span>
            <span className="flex-1 truncate">{entry.label}</span>
            {entry.shortcut && (
              <span className="ml-4 font-mono text-[12.5px] text-[#8A8C92] shrink-0">
                {entry.shortcut}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};

const DesktopMenuBarInner: React.FC<DesktopMenuBarProps> = ({
  menus,
  studyLabel,
  onQuickOpenCredits,
  onOpenSearch,
  onOpenHelpCatalog
}) => {
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const barRef = useRef<HTMLDivElement>(null);

  const closeAll = useCallback(() => setOpenMenuId(null), []);

  useEffect(() => {
    if (!openMenuId) return;

    const handlePointerDown = (ev: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(ev.target as Node)) {
        setOpenMenuId(null);
      }
    };
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        setOpenMenuId(null);
        return;
      }
      if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') {
        const idx = menus.findIndex((m) => m.id === openMenuId);
        if (idx === -1) return;
        const delta = ev.key === 'ArrowRight' ? 1 : -1;
        const nextIdx = (idx + delta + menus.length) % menus.length;
        setOpenMenuId(menus[nextIdx].id);
      }
    };
    const handleBlur = () => setOpenMenuId(null);

    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('blur', handleBlur);
    };
  }, [openMenuId, menus]);

  return (
    <div
      ref={barRef}
      role="menubar"
      aria-label="Menú principal de la aplicación"
      className="h-[30px] flex items-center gap-0.5 px-2 bg-[#F1F0EA] border-b border-[#DEDAD0]/95 shrink-0 relative z-40"
    >
      {/* Compact native application mark */}
      <button
        type="button"
        onClick={onQuickOpenCredits}
        title="Acerca de Visor de Tomografía"
        className="inline-flex items-center gap-1.5 pl-1 pr-2.5 mr-1 h-[22px] rounded text-[17px] font-normal tracking-tight font-serif text-[#2A2D35] hover:bg-[#E4E0D5]/70 border-r border-[#DEDAD0]/90 transition-colors shrink-0"
      >
        <Scan className="w-3.5 h-3.5 text-[#2E4F80]" />
        <span className="hidden sm:inline whitespace-nowrap">Visor MPR · 3D</span>
      </button>

      {/* Native Windows-style top-level menu buttons */}
      <div className="flex items-center gap-0.5 overflow-x-auto no-scrollbar sm:overflow-visible">
        {menus.map((menu, index) => {
          const isOpen = openMenuId === menu.id;
          const alignRight = index >= menus.length - 2;
          return (
            <div
              key={menu.id}
              className="relative"
              onMouseEnter={() => {
                if (openMenuId !== null && openMenuId !== menu.id) {
                  setOpenMenuId(menu.id);
                }
              }}
            >
              <button
                type="button"
                role="menuitem"
                aria-haspopup="menu"
                aria-expanded={isOpen}
                onClick={() => setOpenMenuId((cur) => (cur === menu.id ? null : menu.id))}
                className={`px-2.5 h-[22px] rounded text-[14px] font-normal leading-none transition-colors whitespace-nowrap ${
                  isOpen
                    ? 'bg-[#E4E0D5] text-[#111318]'
                    : 'text-[#3A3D45] hover:bg-[#E4E0D5]/75 hover:text-[#111318]'
                }`}
              >
                {menu.label}
              </button>

              {isOpen && (
                <div
                  className={`absolute top-full mt-0.5 z-[60] ${
                    alignRight ? 'right-0' : 'left-0'
                  }`}
                >
                  <MenuDropdownList
                    entries={menu.items}
                    onCloseAll={closeAll}
                    alignRight={alignRight}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Right-aligned quick discovery + active study title */}
      <div className="flex items-center gap-1.5 ml-auto pl-2 shrink-0">
        {onOpenSearch && (
          <button
            type="button"
            onClick={onOpenSearch}
            title="Buscar cualquier función y para qué sirve (Ctrl+K)"
            className="inline-flex items-center gap-1.5 px-2 h-[22px] rounded border border-[#D2CCBE]/85 bg-[#FBFAF6] hover:bg-[#E7E3D9] text-[12px] text-[#2A2D35] transition-colors whitespace-nowrap"
          >
            <Search className="w-3 h-3 text-[#24406F]" />
            <span className="hidden sm:inline">Buscar función</span>
            <kbd className="hidden md:inline font-mono text-[10.5px] text-[#6A6E78]">Ctrl+K</kbd>
          </button>
        )}
        {onOpenHelpCatalog && (
          <button
            type="button"
            onClick={onOpenHelpCatalog}
            title="Diccionario completo de funciones: qué hace y para qué se usa cada una (Shift+F1)"
            className="inline-flex items-center gap-1.5 px-2 h-[22px] rounded border border-[#24406F]/30 bg-[#24406F]/10 hover:bg-[#24406F]/18 text-[12px] font-medium text-[#24406F] transition-colors whitespace-nowrap"
          >
            <BookOpen className="w-3 h-3" />
            <span className="hidden sm:inline">Guía funciones</span>
          </button>
        )}
        <div className="hidden lg:flex items-center pl-1.5 text-[13px] text-[#8A8C92] truncate max-w-[290px]">
          <span className="truncate">{studyLabel}</span>
        </div>
      </div>
    </div>
  );
};

export const DesktopMenuBar = memo(DesktopMenuBarInner);
