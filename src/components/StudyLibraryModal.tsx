import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Database,
  FolderOpen,
  HardDrive,
  Lock,
  Plus,
  Save,
  Search,
  Star,
  Tag,
  Trash2,
  X
} from 'lucide-react';
import type { AnonymizationProfile, LibraryStudyRecord, LocalRole } from '../types/dicom';
import { applyAnonymizationProfile, getRolePermissions } from '../utils/securityCrypto';
import {
  clearLibraryCache,
  estimateLibraryStorage,
  formatBytesCompact,
  getLibraryMaxMb,
  listLibraryStudies,
  type LibraryStorageEstimate,
  secureDeleteStudy,
  setLibraryMaxMb,
  toggleStudyFavorite,
  updateStudyTags
} from '../utils/studyLibraryDb';

interface StudyLibraryModalProps {
  open: boolean;
  hasActiveStudy: boolean;
  anonymize: boolean;
  anonymizationProfile: AnonymizationProfile;
  role: LocalRole;
  vaultLocked: boolean;
  onClose: () => void;
  onOpenStudy: (studyUid: string) => Promise<void>;
  onSaveCurrentStudy: () => Promise<void>;
  onAudit?: (action: string, detail: string) => void;
  onRequestUnlock?: () => void;
}

export const StudyLibraryModal: React.FC<StudyLibraryModalProps> = ({
  open,
  hasActiveStudy,
  anonymize,
  anonymizationProfile,
  role,
  vaultLocked,
  onClose,
  onOpenStudy,
  onSaveCurrentStudy,
  onAudit,
  onRequestUnlock
}) => {
  const [studies, setStudies] = useState<LibraryStudyRecord[]>([]);
  const [estimate, setEstimate] = useState<LibraryStorageEstimate | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [savingCurrent, setSavingCurrent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [modality, setModality] = useState('ALL');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [selectedTag, setSelectedTag] = useState('');
  const [editingTagUid, setEditingTagUid] = useState<string | null>(null);
  const [newTagInput, setNewTagInput] = useState('');
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [confirmDeleteUid, setConfirmDeleteUid] = useState<string | null>(null);
  const [maxMb, setMaxMb] = useState<number>(() => getLibraryMaxMb());

  const perms = useMemo(() => getRolePermissions(role), [role]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [rows, est] = await Promise.all([
        listLibraryStudies(),
        estimateLibraryStorage()
      ]);
      setStudies(rows);
      setEstimate(est);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cargar la biblioteca local.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setConfirmClearAll(false);
    setConfirmDeleteUid(null);
    setInfo(null);
    void refresh();
  }, [open, refresh]);

  const allModalities = useMemo(() => {
    const s = new Set<string>();
    for (const st of studies) st.modalities.forEach((m) => s.add(m));
    return ['ALL', ...Array.from(s).sort()];
  }, [studies]);

  const allTags = useMemo(() => {
    const s = new Set<string>();
    for (const st of studies) st.tags.forEach((t) => s.add(t));
    return Array.from(s).sort();
  }, [studies]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return studies.filter((st) => {
      if (favoritesOnly && !st.favorite) return false;
      if (modality !== 'ALL' && !st.modalities.includes(modality)) return false;
      if (selectedTag && !st.tags.includes(selectedTag)) return false;
      if (!q) return true;
      const shownName = anonymize ? 'anonimizado' : st.patientName.toLowerCase();
      return (
        shownName.includes(q) ||
        st.patientId.toLowerCase().includes(q) ||
        st.studyDesc.toLowerCase().includes(q) ||
        st.studyDate.toLowerCase().includes(q) ||
        st.modalities.some((m) => m.toLowerCase().includes(q)) ||
        st.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [studies, search, favoritesOnly, modality, selectedTag, anonymize]);

  if (!open) return null;

  const usagePct =
    estimate && estimate.maxLimitBytes > 0
      ? Math.min(100, Math.round((estimate.libraryBytes / estimate.maxLimitBytes) * 100))
      : 0;

  const handleSaveCurrent = async () => {
    setSavingCurrent(true);
    setError(null);
    setInfo(null);
    try {
      await onSaveCurrentStudy();
      setInfo('Estudio actual guardado en la biblioteca local.');
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error al guardar estudio.');
    } finally {
      setSavingCurrent(false);
    }
  };

  const handleOpen = async (st: LibraryStudyRecord) => {
    if (st.encrypted && vaultLocked) {
      onRequestUnlock?.();
      return;
    }
    setBusyUid(st.studyUid);
    setError(null);
    try {
      await onOpenStudy(st.studyUid);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo abrir el estudio.');
    } finally {
      setBusyUid(null);
    }
  };

  const handleDelete = async (studyUid: string) => {
    if (!perms.canDeleteLibrary) return;
    setBusyUid(studyUid);
    setError(null);
    try {
      await secureDeleteStudy(studyUid);
      setConfirmDeleteUid(null);
      onAudit?.('LIBRARY_DELETE', `Estudio eliminado de forma segura (UID …${studyUid.slice(-8)})`);
      setInfo('Estudio eliminado de la biblioteca local.');
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error al eliminar estudio.');
    } finally {
      setBusyUid(null);
    }
  };

  const handleClearAll = async () => {
    if (!perms.canDeleteLibrary) return;
    setLoading(true);
    setError(null);
    try {
      await clearLibraryCache();
      setConfirmClearAll(false);
      onAudit?.('LIBRARY_CLEAR', 'Caché completa de biblioteca local borrada');
      setInfo('Biblioteca y caché local limpiadas.');
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error al limpiar biblioteca.');
    } finally {
      setLoading(false);
    }
  };

  const handleToggleFav = async (uid: string) => {
    await toggleStudyFavorite(uid);
    await refresh();
  };

  const handleAddTag = async (st: LibraryStudyRecord) => {
    const clean = newTagInput.trim();
    if (!clean) return;
    await updateStudyTags(st.studyUid, [...st.tags, clean]);
    setNewTagInput('');
    setEditingTagUid(null);
    await refresh();
  };

  const handleRemoveTag = async (st: LibraryStudyRecord, tag: string) => {
    await updateStudyTags(
      st.studyUid,
      st.tags.filter((t) => t !== tag)
    );
    await refresh();
  };

  const handleLimitChange = (val: number) => {
    setMaxMb(val);
    setLibraryMaxMb(val);
    void refresh();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Biblioteca local de estudios DICOM"
    >
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-[#D2CCBE] bg-[#FBFAF6] text-[#191C24] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#DEDAD0] bg-[#F5F2EB] px-4 py-3">
          <div className="flex items-center gap-2.5">
            <Database className="h-4.5 w-4.5 text-[#24406F]" />
            <div>
              <h2 className="text-sm font-semibold text-[#191C24]">Biblioteca local de estudios</h2>
              <p className="text-[11px] text-[#6A6E78]">
                Almacenamiento offline (IndexedDB{estimate?.opfsAvailable ? ' + OPFS >32 MB' : ''}) · Sin estudios de demostración embebidos
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {hasActiveStudy && (
              <button
                type="button"
                onClick={handleSaveCurrent}
                disabled={savingCurrent}
                className="flex items-center gap-1.5 rounded bg-[#24406F] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#2E4F80] disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                {savingCurrent ? 'Guardando…' : 'Guardar estudio actual'}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded p-1 text-[#6A6E78] hover:bg-[#E7E3D9] hover:text-[#191C24]"
              aria-label="Cerrar"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Storage bar & Filters */}
        <div className="space-y-2.5 border-b border-[#DEDAD0] bg-[#F6F3EC] px-4 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3 text-[11px]">
            <div className="flex items-center gap-2">
              <HardDrive className="h-3.5 w-3.5 text-[#24406F]" />
              <span className="font-medium text-[#191C24]">
                {formatBytesCompact(estimate?.libraryBytes ?? 0)} / {maxMb} MB ({usagePct}%)
              </span>
              <span className="text-[#6A6E78]">
                · {estimate?.studyCount ?? 0} estudio(s), {estimate?.seriesCount ?? 0} serie(s)
              </span>
            </div>
            <div className="flex items-center gap-2">
              <label className="text-[#6A6E78]" htmlFor="lib-limit-select">
                Límite:
              </label>
              <select
                id="lib-limit-select"
                value={maxMb}
                onChange={(e) => handleLimitChange(Number(e.target.value))}
                className="rounded border border-[#D2CCBE] bg-[#FBFAF6] px-1.5 py-0.5 text-[11px] text-[#191C24]"
              >
                <option value={512}>512 MB</option>
                <option value={1024}>1 GB</option>
                <option value={2048}>2 GB</option>
                <option value={4096}>4 GB</option>
                <option value={8192}>8 GB</option>
              </select>
              {perms.canDeleteLibrary && studies.length > 0 && (
                confirmClearAll ? (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={handleClearAll}
                      className="rounded bg-red-700 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-red-800"
                    >
                      Confirmar borrado
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(false)}
                      className="rounded border border-[#D2CCBE] bg-[#FBFAF6] px-2 py-0.5 text-[11px]"
                    >
                      Cancelar
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(true)}
                    className="rounded border border-[#D2CCBE] bg-[#FBFAF6] px-2 py-0.5 text-[11px] text-red-700 hover:bg-red-50"
                  >
                    Vaciar caché
                  </button>
                )
              )}
            </div>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#DEDAD0]">
            <div
              className={`h-full transition-all ${usagePct > 85 ? 'bg-amber-600' : 'bg-[#24406F]'}`}
              style={{ width: `${usagePct}%` }}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#6A6E78]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por paciente, ID, estudio, fecha, modalidad o etiqueta…"
                className="w-full rounded border border-[#D2CCBE] bg-[#FBFAF6] py-1.5 pl-8 pr-2.5 text-xs text-[#191C24] placeholder:text-[#8A8C92] focus:border-[#24406F] focus:outline-none"
              />
            </div>
            <select
              value={modality}
              onChange={(e) => setModality(e.target.value)}
              aria-label="Filtrar por modalidad"
              className="rounded border border-[#D2CCBE] bg-[#FBFAF6] px-2 py-1.5 text-xs text-[#191C24]"
            >
              {allModalities.map((m) => (
                <option key={m} value={m}>
                  {m === 'ALL' ? 'Todas las modalidades' : m}
                </option>
              ))}
            </select>
            {allTags.length > 0 && (
              <select
                value={selectedTag}
                onChange={(e) => setSelectedTag(e.target.value)}
                aria-label="Filtrar por etiqueta"
                className="rounded border border-[#D2CCBE] bg-[#FBFAF6] px-2 py-1.5 text-xs text-[#191C24]"
              >
                <option value="">Todas las etiquetas</option>
                {allTags.map((t) => (
                  <option key={t} value={t}>
                    #{t}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={() => setFavoritesOnly((v) => !v)}
              className={`flex items-center gap-1 rounded border px-2.5 py-1.5 text-xs ${
                favoritesOnly
                  ? 'border-[#24406F] bg-[#24406F] text-white'
                  : 'border-[#D2CCBE] bg-[#FBFAF6] text-[#3A3D45] hover:bg-[#EFECE4]'
              }`}
            >
              <Star className="h-3.5 w-3.5" />
              Favoritos
            </button>
          </div>
        </div>

        {/* Alerts */}
        {error && (
          <div className="border-b border-red-200 bg-red-50 px-4 py-2 text-xs text-red-800">{error}</div>
        )}
        {info && (
          <div className="border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-xs text-emerald-900">
            {info}
          </div>
        )}

        {/* List */}
        <div className="flex-1 overflow-y-auto p-4">
          {loading ? (
            <div className="py-12 text-center text-xs text-[#6A6E78]">Cargando biblioteca local…</div>
          ) : filtered.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#D2CCBE] bg-[#F6F3EC] px-6 py-12 text-center">
              <Database className="mx-auto mb-2 h-7 w-7 text-[#8A8C92]" />
              <p className="text-sm font-medium text-[#191C24]">
                {studies.length === 0
                  ? 'La biblioteca local está vacía'
                  : 'No hay estudios que coincidan con el filtro'}
              </p>
              <p className="mt-1 text-xs text-[#6A6E78]">
                {studies.length === 0
                  ? 'Importa un estudio DICOM real y pulsa "Guardar estudio actual" (o activa el guardado automático en Opciones).'
                  : 'Prueba limpiar la búsqueda o cambiar la modalidad.'}
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filtered.map((st) => {
                const displayMeta = applyAnonymizationProfile(
                  {
                    patient: st.patientName,
                    patientId: st.patientId,
                    study: st.studyDesc,
                    studyDate: st.studyDate,
                    series: '',
                    modality: st.modalities[0] || 'CT',
                    institution: '',
                    manufacturer: '',
                    kvp: '',
                    tubeCurrent: '',
                    studyInstanceUid: st.studyUid
                  },
                  anonymize,
                  anonymizationProfile
                );
                const isBusy = busyUid === st.studyUid;
                return (
                  <div
                    key={st.studyUid}
                    className="flex flex-wrap items-center gap-3 rounded-md border border-[#DEDAD0] bg-[#F6F3EC] p-2.5 transition-colors hover:border-[#2E4F80]/50"
                  >
                    {/* Thumbnail */}
                    <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded border border-[#D2CCBE] bg-black">
                      {st.thumbnailDataUrl && !(st.encrypted && vaultLocked) ? (
                        <img
                          src={st.thumbnailDataUrl}
                          alt="Vista previa axial"
                          className="h-full w-full object-contain"
                        />
                      ) : st.encrypted ? (
                        <Lock className="h-5 w-5 text-amber-300" />
                      ) : (
                        <span className="text-[10px] text-neutral-400">DICOM</span>
                      )}
                    </div>

                    {/* Metadata */}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleToggleFav(st.studyUid)}
                          title={st.favorite ? 'Quitar de favoritos' : 'Marcar favorito'}
                          className={st.favorite ? 'text-amber-600' : 'text-[#8A8C92] hover:text-amber-600'}
                        >
                          <Star className="h-3.5 w-3.5" fill={st.favorite ? 'currentColor' : 'none'} />
                        </button>
                        <span className="truncate text-xs font-semibold text-[#191C24]">
                          {displayMeta.patient}
                        </span>
                        <span className="text-[11px] text-[#6A6E78]">({displayMeta.patientId})</span>
                        {st.encrypted && (
                          <span className="inline-flex items-center gap-0.5 rounded border border-amber-300 bg-amber-50 px-1.5 py-0.2 text-[10px] text-amber-800">
                            <Lock className="h-2.5 w-2.5" /> AES-GCM
                          </span>
                        )}
                      </div>
                      <p className="truncate text-xs text-[#3A3D45]">{displayMeta.study}</p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[10.5px] text-[#6A6E78]">
                        <span>{displayMeta.studyDate}</span>
                        <span>· {st.modalities.join(', ')}</span>
                        <span>· {st.seriesCount} serie(s)</span>
                        <span>· {st.totalSlices} cortes</span>
                        <span>· {formatBytesCompact(st.sizeBytes)}</span>
                      </div>
                      {/* Tags */}
                      <div className="mt-1.5 flex flex-wrap items-center gap-1">
                        {st.tags.map((tg) => (
                          <span
                            key={tg}
                            className="inline-flex items-center gap-1 rounded border border-[#D2CCBE] bg-[#FBFAF6] px-1.5 py-0.5 text-[10px] text-[#24406F]"
                          >
                            <Tag className="h-2.5 w-2.5" />
                            {tg}
                            <button
                              type="button"
                              onClick={() => handleRemoveTag(st, tg)}
                              className="text-[#8A8C92] hover:text-red-700"
                              aria-label={`Quitar etiqueta ${tg}`}
                            >
                              ×
                            </button>
                          </span>
                        ))}
                        {editingTagUid === st.studyUid ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              void handleAddTag(st);
                            }}
                            className="inline-flex items-center gap-1"
                          >
                            <input
                              type="text"
                              value={newTagInput}
                              onChange={(e) => setNewTagInput(e.target.value)}
                              placeholder="etiqueta"
                              autoFocus
                              maxLength={24}
                              className="w-24 rounded border border-[#24406F] bg-[#FBFAF6] px-1.5 py-0.5 text-[10px]"
                            />
                            <button
                              type="submit"
                              className="rounded bg-[#24406F] px-1.5 py-0.5 text-[10px] text-white"
                            >
                              OK
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingTagUid(null);
                                setNewTagInput('');
                              }}
                              className="text-[10px] text-[#6A6E78]"
                            >
                              ×
                            </button>
                          </form>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTagUid(st.studyUid);
                              setNewTagInput('');
                            }}
                            className="inline-flex items-center gap-0.5 rounded border border-dashed border-[#D2CCBE] px-1.5 py-0.5 text-[10px] text-[#6A6E78] hover:border-[#24406F] hover:text-[#24406F]"
                          >
                            <Plus className="h-2.5 w-2.5" /> Etiqueta
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleOpen(st)}
                        disabled={isBusy}
                        className="flex items-center gap-1 rounded bg-[#24406F] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#2E4F80] disabled:opacity-50"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                        {isBusy ? 'Abriendo…' : st.encrypted && vaultLocked ? 'Desbloquear' : 'Abrir'}
                      </button>
                      {perms.canDeleteLibrary && (
                        confirmDeleteUid === st.studyUid ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleDelete(st.studyUid)}
                              className="rounded bg-red-700 px-2 py-1.5 text-[11px] text-white"
                            >
                              Borrar
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteUid(null)}
                              className="rounded border border-[#D2CCBE] bg-[#FBFAF6] px-2 py-1.5 text-[11px]"
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteUid(st.studyUid)}
                            title="Borrado seguro del estudio"
                            className="rounded border border-[#D2CCBE] bg-[#FBFAF6] p-1.5 text-[#6A6E78] hover:border-red-300 hover:bg-red-50 hover:text-red-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
