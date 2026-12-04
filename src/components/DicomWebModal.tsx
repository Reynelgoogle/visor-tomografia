import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Globe,
  Plus,
  Search,
  Trash2,
  X
} from 'lucide-react';
import type { DicomWebServerConfig } from '../types/dicom';
import {
  loadDicomWebServers,
  retrieveWadoSeriesFiles,
  saveDicomWebServers,
  searchQidoSeries,
  searchQidoStudies,
  validateDicomWebUrl,
  type QidoSeriesResult,
  type QidoStudyResult
} from '../utils/dicomWebClient';

interface DicomWebModalProps {
  open: boolean;
  onImportFiles: (files: File[], sourceLabel: string) => void;
  onAudit: (action: string, detail: string) => void;
  onClose: () => void;
}

export const DicomWebModal: React.FC<DicomWebModalProps> = ({
  open,
  onImportFiles,
  onAudit,
  onClose
}) => {
  const [servers, setServers] = useState<DicomWebServerConfig[]>(() => loadDicomWebServers());
  const [activeId, setActiveId] = useState<string>(() => loadDicomWebServers()[0]?.id ?? '');
  const [name, setName] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [qidoPath, setQidoPath] = useState('');
  const [wadoPath, setWadoPath] = useState('');
  const [stowPath, setStowPath] = useState('');
  const [authType, setAuthType] = useState<'none' | 'bearer'>('none');
  const [bearerToken, setBearerToken] = useState('');

  const [filterName, setFilterName] = useState('');
  const [filterId, setFilterId] = useState('');
  const [filterMod, setFilterMod] = useState('CT');
  const [studies, setStudies] = useState<QidoStudyResult[]>([]);
  const [selectedStudyUid, setSelectedStudyUid] = useState<string | null>(null);
  const [series, setSeries] = useState<QidoSeriesResult[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  if (!open) return null;

  const activeServer = servers.find((s) => s.id === activeId);
  const currentConfig: DicomWebServerConfig | null = activeServer
    ? { ...activeServer, bearerToken: activeServer.authType === 'bearer' ? bearerToken : undefined }
    : baseUrl.trim()
      ? {
          id: 'adhoc',
          name: name.trim() || 'Servidor DICOMweb',
          baseUrl: baseUrl.trim(),
          qidoPath: qidoPath.trim(),
          wadoPath: wadoPath.trim(),
          stowPath: stowPath.trim(),
          authType,
          bearerToken: authType === 'bearer' ? bearerToken : undefined
        }
      : null;

  const handleSaveServer = () => {
    setError(null);
    const check = validateDicomWebUrl(baseUrl);
    if (!check.ok) {
      setError(check.error);
      return;
    }
    const item: DicomWebServerConfig = {
      id: `${Date.now()}`,
      name: name.trim() || new URL(check.url).host,
      baseUrl: check.url,
      qidoPath: qidoPath.trim(),
      wadoPath: wadoPath.trim(),
      stowPath: stowPath.trim(),
      authType
    };
    const next = [...servers, item];
    setServers(next);
    saveDicomWebServers(next);
    setActiveId(item.id);
    setName('');
    setBaseUrl('');
    onAudit('DICOMWEB_ADD_SERVER', `${item.name} (${item.baseUrl})`);
  };

  const handleDeleteServer = (id: string) => {
    const next = servers.filter((s) => s.id !== id);
    setServers(next);
    saveDicomWebServers(next);
    if (activeId === id) setActiveId(next[0]?.id ?? '');
  };

  const handleSearch = async () => {
    if (!currentConfig) {
      setError('Configura o selecciona un servidor DICOMweb primero.');
      return;
    }
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setError(null);
    setBusy('Consultando QIDO-RS…');
    setStudies([]);
    setSeries([]);
    setSelectedStudyUid(null);
    try {
      const res = await searchQidoStudies(
        currentConfig,
        { patientName: filterName, patientId: filterId, modality: filterMod },
        ac.signal
      );
      setStudies(res);
      if (res.length === 0) setError('QIDO-RS respondió correctamente sin estudios coincidentes.');
      onAudit('DICOMWEB_QIDO', `${currentConfig.name}: ${res.length} estudios`);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setError(
          err instanceof Error
            ? `${err.message} (verifica CORS, TLS y credenciales del servidor)`
            : 'Error al consultar QIDO-RS.'
        );
      }
    } finally {
      setBusy(null);
    }
  };

  const handleOpenStudy = async (studyUid: string) => {
    if (!currentConfig) return;
    setSelectedStudyUid(studyUid);
    setSeries([]);
    setError(null);
    setBusy('Listando series…');
    try {
      const res = await searchQidoSeries(currentConfig, studyUid);
      setSeries(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error listando series QIDO-RS.');
    } finally {
      setBusy(null);
    }
  };

  const handleDownloadSeries = async (s: QidoSeriesResult) => {
    if (!currentConfig || !selectedStudyUid) return;
    setError(null);
    setBusy(`Descargando serie #${s.seriesNumber} vía WADO-RS…`);
    try {
      const files = await retrieveWadoSeriesFiles(
        currentConfig,
        selectedStudyUid,
        s.seriesInstanceUid
      );
      if (files.length === 0) {
        setError('WADO-RS no devolvió instancias DICOM válidas.');
        return;
      }
      onAudit('DICOMWEB_WADO', `${currentConfig.name}: ${files.length} instancias`);
      onImportFiles(files, `DICOMweb (${currentConfig.name})`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error descargando instancias WADO-RS.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Cliente DICOMweb PACS"
    >
      <div
        className="w-full max-w-4xl max-h-[88vh] flex flex-col bg-[#0E1118] border border-slate-700/85 rounded-lg overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-slate-800 bg-[#0A0D13] shrink-0">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-cyan-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              Conectividad DICOMweb (QIDO-RS / WADO-RS / STOW-RS)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto thin-scroll p-5 space-y-4 text-xs">
          <div className="flex items-start gap-2 rounded border border-slate-700 bg-[#0A0D14] px-3 py-2 text-[11px] text-slate-300">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-400" />
            <span>
              Cliente HTTP DICOMweb real (compatible con Orthanc, dcm4chee, Google Cloud Healthcare API).
              El servidor debe habilitar <strong>CORS</strong>. Los tokens Bearer permanecen <strong>solo en memoria</strong>{' '}
              y nunca se guardan en <span className="font-mono">localStorage</span>. DICOM DIMSE binario
              (C-FIND/C-MOVE/C-STORE sobre TCP) requiere proxy o backend nativo.
            </span>
          </div>

          {/* Saved server profiles + Add new */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-5 space-y-2 rounded border border-slate-800 bg-[#0A0D14] p-3">
              <div className="font-semibold text-slate-200">Servidores guardados</div>
              {servers.length === 0 ? (
                <p className="text-[11px] text-slate-500">Sin perfiles guardados.</p>
              ) : (
                <div className="space-y-1">
                  {servers.map((s) => (
                    <div
                      key={s.id}
                      className={`flex items-center gap-1.5 px-2 py-1.5 rounded border ${
                        activeId === s.id
                          ? 'bg-cyan-500/15 border-cyan-500/60 text-cyan-200'
                          : 'border-slate-800 bg-slate-900/60 text-slate-300'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveId(s.id)}
                        className="flex-1 min-w-0 text-left"
                      >
                        <div className="font-medium truncate">{s.name}</div>
                        <div className="font-mono text-[9.5px] text-slate-400 truncate">{s.baseUrl}</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteServer(s.id)}
                        className="text-slate-500 hover:text-rose-400 p-1"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-2 border-t border-slate-800 space-y-1.5">
                <div className="text-[10.5px] font-semibold text-slate-400">Nuevo servidor</div>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Nombre (ej. Orthanc local)"
                  className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-700 text-slate-100"
                />
                <input
                  type="url"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder="https://servidor/dicom-web"
                  className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-700 font-mono text-[11px] text-slate-100"
                />
                <div className="grid grid-cols-3 gap-1">
                  <input type="text" value={qidoPath} onChange={(e) => setQidoPath(e.target.value)} placeholder="QIDO sub" className="px-1.5 py-1 rounded bg-slate-950 border border-slate-800 text-[10px] text-slate-200" />
                  <input type="text" value={wadoPath} onChange={(e) => setWadoPath(e.target.value)} placeholder="WADO sub" className="px-1.5 py-1 rounded bg-slate-950 border border-slate-800 text-[10px] text-slate-200" />
                  <input type="text" value={stowPath} onChange={(e) => setStowPath(e.target.value)} placeholder="STOW sub" className="px-1.5 py-1 rounded bg-slate-950 border border-slate-800 text-[10px] text-slate-200" />
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={authType}
                    onChange={(e) => setAuthType(e.target.value as 'none' | 'bearer')}
                    className="flex-1 px-2 py-1 rounded bg-slate-950 border border-slate-700 text-[11px] text-slate-200"
                  >
                    <option value="none">Sin autenticación</option>
                    <option value="bearer">Bearer Token (en memoria)</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleSaveServer}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100"
                  >
                    <Plus className="w-3 h-3" /> Guardar
                  </button>
                </div>
              </div>

              {(activeServer?.authType === 'bearer' || authType === 'bearer') && (
                <label className="block space-y-0.5 pt-1">
                  <span className="text-[10px] text-amber-300">Token Bearer (sesión actual)</span>
                  <input
                    type="password"
                    value={bearerToken}
                    onChange={(e) => setBearerToken(e.target.value)}
                    placeholder="No se guarda en disco"
                    className="w-full px-2 py-1 rounded bg-slate-950 border border-amber-500/40 font-mono text-[11px] text-slate-100"
                  />
                </label>
              )}
            </div>

            {/* Right: QIDO search & WADO retrieve */}
            <div className="md:col-span-7 space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                <input
                  type="text"
                  value={filterName}
                  onChange={(e) => setFilterName(e.target.value)}
                  placeholder="Paciente"
                  className="px-2 py-1.5 rounded bg-slate-950 border border-slate-700 text-slate-100"
                />
                <input
                  type="text"
                  value={filterId}
                  onChange={(e) => setFilterId(e.target.value)}
                  placeholder="Patient ID"
                  className="px-2 py-1.5 rounded bg-slate-950 border border-slate-700 text-slate-100"
                />
                <input
                  type="text"
                  value={filterMod}
                  onChange={(e) => setFilterMod(e.target.value)}
                  placeholder="Mod. (CT)"
                  className="px-2 py-1.5 rounded bg-slate-950 border border-slate-700 font-mono text-slate-100"
                />
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={handleSearch}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold disabled:opacity-50"
                >
                  <Search className="w-3.5 h-3.5" /> Buscar
                </button>
              </div>

              {busy && (
                <div className="font-mono text-[11px] text-cyan-300">{busy}</div>
              )}
              {error && (
                <div className="rounded border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-[11px] text-rose-200">
                  {error}
                </div>
              )}

              {studies.length > 0 && (
                <div className="space-y-1 max-h-48 overflow-y-auto thin-scroll border border-slate-800 rounded p-1.5 bg-[#0A0D14]">
                  {studies.map((st) => (
                    <button
                      key={st.studyInstanceUid}
                      type="button"
                      onClick={() => handleOpenStudy(st.studyInstanceUid)}
                      className={`w-full text-left px-2.5 py-1.5 rounded border transition-colors ${
                        selectedStudyUid === st.studyInstanceUid
                          ? 'bg-cyan-500/15 border-cyan-500/60'
                          : 'border-transparent hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="flex justify-between gap-2 text-slate-100 font-medium">
                        <span className="truncate">{st.patientName} ({st.patientId})</span>
                        <span className="font-mono text-[10px] text-slate-400 shrink-0">{st.studyDate}</span>
                      </div>
                      <div className="font-mono text-[10px] text-slate-400 truncate">
                        {st.studyDescription} · {st.modalities} · {st.numberOfSeries} series
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {series.length > 0 && (
                <div className="space-y-1 max-h-44 overflow-y-auto thin-scroll border border-slate-800 rounded p-1.5 bg-[#0A0D14]">
                  <div className="px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Series del estudio
                  </div>
                  {series.map((s) => (
                    <div
                      key={s.seriesInstanceUid}
                      className="flex items-center justify-between gap-2 px-2 py-1.5 rounded bg-slate-900/60 border border-slate-800"
                    >
                      <div className="min-w-0">
                        <div className="text-slate-100 font-medium truncate">
                          #{s.seriesNumber} {s.seriesDescription}
                        </div>
                        <div className="font-mono text-[10px] text-slate-400">
                          {s.modality} · {s.numberOfInstances} instancias
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={Boolean(busy)}
                        onClick={() => handleDownloadSeries(s)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-500/20 border border-emerald-500/60 text-emerald-200 hover:bg-emerald-500/30 text-[11px] shrink-0"
                      >
                        <Download className="w-3 h-3" /> Abrir
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
