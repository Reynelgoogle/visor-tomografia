import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Command, Search, X } from 'lucide-react';

export interface PaletteCommand {
  id: string;
  label: string;
  category: string;
  shortcut?: string;
  disabled?: boolean;
  onRun: () => void;
}

interface CommandPaletteModalProps {
  open: boolean;
  commands: PaletteCommand[];
  onClose: () => void;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  open,
  commands,
  onClose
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

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = commands.filter((c) => !c.disabled);
    if (!q) return list;
    return list.filter(
      (c) => c.label.toLowerCase().includes(q) || c.category.toLowerCase().includes(q)
    );
  }, [commands, query]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  if (!open) return null;

  const execute = (cmd?: PaletteCommand) => {
    if (!cmd || cmd.disabled) return;
    onClose();
    cmd.onRun();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/35 px-4 pt-20"
      role="dialog"
      aria-modal="true"
      aria-label="Paleta de comandos"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-lg border border-[#D2CCBE] bg-[#FBFAF6] text-[#191C24] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-[#DEDAD0] bg-[#F5F2EB] px-3 py-2.5">
          <Search className="h-4 w-4 text-[#24406F]" />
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
            placeholder="Escribe un comando (ej. biblioteca, fusión, CPR, informe, ventana, idioma)…"
            className="flex-1 bg-transparent text-xs text-[#191C24] placeholder:text-[#8A8C92] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-[#6A6E78] hover:bg-[#E7E3D9]"
            aria-label="Cerrar paleta"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <ul className="max-h-80 overflow-y-auto py-1" role="listbox">
          {filtered.length === 0 ? (
            <li className="px-4 py-6 text-center text-xs text-[#6A6E78]">
              Sin comandos coincidentes.
            </li>
          ) : (
            filtered.map((cmd, idx) => (
              <li key={cmd.id} role="option" aria-selected={idx === selectedIdx}>
                <button
                  type="button"
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onClick={() => execute(cmd)}
                  className={`flex w-full items-center justify-between px-3.5 py-2 text-left text-xs ${
                    idx === selectedIdx ? 'bg-[#24406F] text-white' : 'text-[#191C24] hover:bg-[#EFECE4]'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Command className="h-3 w-3 opacity-60" />
                    <span className="font-medium">{cmd.label}</span>
                    <span
                      className={`text-[10.5px] ${
                        idx === selectedIdx ? 'text-white/75' : 'text-[#6A6E78]'
                      }`}
                    >
                      · {cmd.category}
                    </span>
                  </span>
                  {cmd.shortcut && (
                    <kbd
                      className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                        idx === selectedIdx
                          ? 'border-white/30 bg-white/15 text-white'
                          : 'border-[#D2CCBE] bg-[#F6F3EC] text-[#3A3D45]'
                      }`}
                    >
                      {cmd.shortcut}
                    </kbd>
                  )}
                </button>
              </li>
            ))
          )}
        </ul>
      </div>
    </div>
  );
};
