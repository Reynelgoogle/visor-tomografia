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
        className="w-full max-w-4xl max-h-[88vh] flex flex-col bg-[#FBFAF6] border border-[#D2CCBE]/85 rounded-lg overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-[#DEDAD0] bg-[#F8F5EF] shrink-0">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-[#2E4F80]" />
            <h2 className="text-[15px] font-semibold text-[#191C24]">
              Conectividad DICOMweb (QIDO-RS / WADO-RS / STOW-RS)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-[#6A6E78] hover:text-[#191C24] hover:bg-[#E4E0D5]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto thin-scroll p-5 space-y-4 text-sm">
          <div className="flex items-start gap-2 rounded border border-[#D2CCBE] bg-[#F8F5EF] px-3 py-2 text-[13px] text-[#3A3D45]">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#9A6A1E]" />
            <span>
              Cliente HTTP DICOMweb real (compatible con Orthanc, dcm4chee, Google Cloud Healthcare API).
              El servidor debe habilitar <strong>CORS</strong>. Los tokens Bearer permanecen <strong>solo en memoria</strong>{' '}
              y nunca se guardan en <span className="font-mono">localStorage</span>. DICOM DIMSE binario
              (C-FIND/C-MOVE/C-STORE sobre TCP) requiere proxy o backend nativo.
            </span>
          </div>

          {/* Saved server profiles + Add new */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-5 space-y-2 rounded border border-[#DEDAD0] bg-[#F8F5EF] p-3">
              <div className="font-semibold text-[#2A2D35]">Servidores guardados</div>
              {servers.length === 0 ? (
                <p className="text-[13px] text-[#8A8C92]">Sin perfiles guardados.</p>
              ) : (
                <div className="space-y-1">
                  {servers.map((s) => (
                    <div
                      key={s.id}
                      className={`flex items-center gap-1.5 px-2 py-1.5 rounded border ${
                        activeId === s.id
                          ? 'bg-[#24406F]/15 border-[#24406F]/60 text-[#5E77A0]'
                          : 'border-[#DEDAD0] bg-[#F0EDE5]/60 text-[#3A3D45]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveId(s.id)}
                        className="flex-1 min-w-0 text-left"
                      >
                        <div className="font-medium truncate">{s.name}</div>
                        <div className="font-mono text-[11.5px] text-[#6A6E78] truncate">{s.baseUrl}</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteServer(s.id)}
                        className="text-[#8A8C92] hover:text-[#B44343] p-1"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-2 border-t border-[#DEDAD0] space-y-1.5">
                <div className="text-[12.5px] font-semibold text-[#6A6E78]">Nuevo servidor</div>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Nombre (ej. Orthanc local)"
                  className="w-full px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] text-[#191C24]"
                />
                <input
                  type="url"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder="https://servidor/dicom-web"
                  className="w-full px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] font-mono text-[13px] text-[#191C24]"
                />
                <div className="grid grid-cols-3 gap-1">
                  <input type="text" value={qidoPath} onChange={(e) => setQidoPath(e.target.value)} placeholder="QIDO sub" className="px-1.5 py-1 rounded bg-[#F3F0E8] border border-[#DEDAD0] text-[12px] text-[#2A2D35]" />
                  <input type="text" value={wadoPath} onChange={(e) => setWadoPath(e.target.value)} placeholder="WADO sub" className="px-1.5 py-1 rounded bg-[#F3F0E8] border border-[#DEDAD0] text-[12px] text-[#2A2D35]" />
                  <input type="text" value={stowPath} onChange={(e) => setStowPath(e.target.value)} placeholder="STOW sub" className="px-1.5 py-1 rounded bg-[#F3F0E8] border border-[#DEDAD0] text-[12px] text-[#2A2D35]" />
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={authType}
                    onChange={(e) => setAuthType(e.target.value as 'none' | 'bearer')}
                    className="flex-1 px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] text-[13px] text-[#2A2D35]"
                  >
                    <option value="none">Sin autenticación</option>
                    <option value="bearer">Bearer Token (en memoria)</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleSaveServer}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#E4E0D5] hover:bg-[#D8D2C6] border border-[#C4BDAF] text-[#191C24]"
                  >
                    <Plus className="w-3 h-3" /> Guardar
                  </button>
                </div>
              </div>

              {(activeServer?.authType === 'bearer' || authType === 'bearer') && (
                <label className="block space-y-0.5 pt-1">
                  <span className="text-[12px] text-[#8A5A12]">Token Bearer (sesión actual)</span>
                  <input
                    type="password"
                    value={bearerToken}
                    onChange={(e) => setBearerToken(e.target.value)}
                    placeholder="No se guarda en disco"
                    className="w-full px-2 py-1 rounded bg-[#F3F0E8] border border-[#A9662A]/40 font-mono text-[13px] text-[#191C24]"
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
                  className="px-2 py-1.5 rounded bg-[#F3F0E8] border border-[#D2CCBE] text-[#191C24]"
                />
                <input
                  type="text"
                  value={filterId}
                  onChange={(e) => setFilterId(e.target.value)}
                  placeholder="Patient ID"
                  className="px-2 py-1.5 rounded bg-[#F3F0E8] border border-[#D2CCBE] text-[#191C24]"
                />
                <input
                  type="text"
                  value={filterMod}
                  onChange={(e) => setFilterMod(e.target.value)}
                  placeholder="Mod. (CT)"
                  className="px-2 py-1.5 rounded bg-[#F3F0E8] border border-[#D2CCBE] font-mono text-[#191C24]"
                />
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={handleSearch}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded bg-[#24406F] hover:bg-[#2E4F80] text-[#F7F4EC] font-semibold disabled:opacity-50"
                >
                  <Search className="w-3.5 h-3.5" /> Buscar
                </button>
              </div>

              {busy && (
                <div className="font-mono text-[13px] text-[#3F5F8F]">{busy}</div>
              )}
              {error && (
                <div className="rounded border border-[#C0504D]/40 bg-[#F7E6E4]/30 px-3 py-2 text-[13px] text-[#A33A3A]">
                  {error}
                </div>
              )}

              {studies.length > 0 && (
                <div className="space-y-1 max-h-48 overflow-y-auto thin-scroll border border-[#DEDAD0] rounded p-1.5 bg-[#F8F5EF]">
                  {studies.map((st) => (
                    <button
                      key={st.studyInstanceUid}
                      type="button"
                      onClick={() => handleOpenStudy(st.studyInstanceUid)}
                      className={`w-full text-left px-2.5 py-1.5 rounded border transition-colors ${
                        selectedStudyUid === st.studyInstanceUid
                          ? 'bg-[#24406F]/15 border-[#24406F]/60'
                          : 'border-transparent hover:bg-[#E4E0D5]/60'
                      }`}
                    >
                      <div className="flex justify-between gap-2 text-[#191C24] font-medium">
                        <span className="truncate">{st.patientName} ({st.patientId})</span>
                        <span className="font-mono text-[12px] text-[#6A6E78] shrink-0">{st.studyDate}</span>
                      </div>
                      <div className="font-mono text-[12px] text-[#6A6E78] truncate">
                        {st.studyDescription} · {st.modalities} · {st.numberOfSeries} series
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {series.length > 0 && (
                <div className="space-y-1 max-h-44 overflow-y-auto thin-scroll border border-[#DEDAD0] rounded p-1.5 bg-[#F8F5EF]">
                  <div className="px-2 py-0.5 text-[12px] font-semibold uppercase tracking-wider text-[#6A6E78]">
                    Series del estudio
                  </div>
                  {series.map((s) => (
                    <div
                      key={s.seriesInstanceUid}
                      className="flex items-center justify-between gap-2 px-2 py-1.5 rounded bg-[#F0EDE5]/60 border border-[#DEDAD0]"
                    >
                      <div className="min-w-0">
                        <div className="text-[#191C24] font-medium truncate">
                          #{s.seriesNumber} {s.seriesDescription}
                        </div>
                        <div className="font-mono text-[12px] text-[#6A6E78]">
                          {s.modality} · {s.numberOfInstances} instancias
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={Boolean(busy)}
                        onClick={() => handleDownloadSeries(s)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#0E8A63]/20 border border-[#0E8A63]/60 text-[#0F7A5A] hover:bg-[#0E8A63]/30 text-[13px] shrink-0"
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
