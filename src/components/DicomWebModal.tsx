import React, { useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Calendar,
  Download,
  Globe,
  Plus,
  Search,
  Server,
  Trash2,
  X
} from 'lucide-react';
import type {
  DicomWebServerConfig,
  LocalRole,
  PacsDimseServerConfig,
  WorklistItem
} from '../types/dicom';
import {
  loadDicomWebServers,
  retrieveWadoSeriesFiles,
  saveDicomWebServers,
  searchDicomWebWorklist,
  searchQidoSeries,
  searchQidoStudies,
  testDicomWebConnection,
  validateDicomWebUrl,
  type QidoSeriesResult,
  type QidoStudyResult
} from '../utils/dicomWebClient';
import {
  getPacsTransport,
  isTauriDesktopRuntime,
  loadDimseServers,
  saveDimseServers,
  validateDimseConfig,
  type PacsFindStudyResult
} from '../utils/pacsNativeBridge';
import { getRolePermissions } from '../utils/securityCrypto';

interface DicomWebModalProps {
  open: boolean;
  role?: LocalRole;
  onImportFiles: (files: File[], sourceLabel: string) => void;
  onAudit: (action: string, detail: string) => void;
  onClose: () => void;
}

type PacsTab = 'dicomweb' | 'dimse' | 'worklist';

export const DicomWebModal: React.FC<DicomWebModalProps> = ({
  open,
  role = 'admin',
  onImportFiles,
  onAudit,
  onClose
}) => {
  const perms = getRolePermissions(role);
  const isTauri = isTauriDesktopRuntime();
  const [tab, setTab] = useState<PacsTab>('dicomweb');

  // DICOMweb state
  const [servers, setServers] = useState<DicomWebServerConfig[]>(() => loadDicomWebServers());
  const [activeId, setActiveId] = useState<string>(() => loadDicomWebServers()[0]?.id ?? '');
  const [name, setName] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [qidoPath, setQidoPath] = useState('');
  const [wadoPath, setWadoPath] = useState('');
  const [stowPath, setStowPath] = useState('');
  const [authType, setAuthType] = useState<'none' | 'bearer'>('none');
  const [bearerToken, setBearerToken] = useState('');
  const [timeoutSec, setTimeoutSec] = useState(20);
  const [retries, setRetries] = useState(1);

  const [qName, setQName] = useState('');
  const [qId, setQId] = useState('');
  const [qMod, setQMod] = useState('');
  const [qDate, setQDate] = useState('');
  const [qAcc, setQAcc] = useState('');
  const [studies, setStudies] = useState<QidoStudyResult[]>([]);
  const [expandedStudy, setExpandedStudy] = useState<string | null>(null);
  const [seriesByStudy, setSeriesByStudy] = useState<Record<string, QidoSeriesResult[]>>({});

  // Classic DIMSE (Tauri) state
  const [dimseServers, setDimseServers] = useState<PacsDimseServerConfig[]>(() => loadDimseServers());
  const [dimseActiveId, setDimseActiveId] = useState<string>(() => loadDimseServers()[0]?.id ?? '');
  const [dName, setDName] = useState('');
  const [dHost, setDHost] = useState('127.0.0.1');
  const [dPort, setDPort] = useState(4242);
  const [dCalledAe, setDCalledAe] = useState('ORTHANC');
  const [dCallingAe, setDCallingAe] = useState('VISORMPR');
  const [dMovePort, setDMovePort] = useState(11112);
  const [dimseResults, setDimseResults] = useState<PacsFindStudyResult[]>([]);

  // Worklist state
  const [wlSource, setWlSource] = useState<'ups-rs' | 'dimse-mwl'>('ups-rs');
  const [wlName, setWlName] = useState('');
  const [wlMod, setWlMod] = useState('CT');
  const [wlDate, setWlDate] = useState('');
  const [worklist, setWorklist] = useState<WorklistItem[]>([]);

  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  if (!open) return null;

  const activeServer = servers.find((s) => s.id === activeId) ?? null;
  const activeDimse = dimseServers.find((s) => s.id === dimseActiveId) ?? null;

  const withToken = (s: DicomWebServerConfig): DicomWebServerConfig => ({
    ...s,
    bearerToken: bearerToken || s.bearerToken
  });

  const handleAddServer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!perms.canManagePacs) {
      setError('Tu rol local no permite modificar servidores PACS.');
      return;
    }
    const v = validateDicomWebUrl(baseUrl);
    if (!v.ok) {
      setError(v.error);
      return;
    }
    const item: DicomWebServerConfig = {
      id: `dw-${Date.now()}`,
      name: (name.trim() || 'Servidor DICOMweb').slice(0, 60),
      baseUrl: v.url,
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
    setError(null);
    setStatus(`Servidor "${item.name}" guardado (el token Bearer nunca se guarda en localStorage).`);
  };

  const handleDeleteServer = (id: string) => {
    if (!perms.canManagePacs) return;
    const next = servers.filter((s) => s.id !== id);
    setServers(next);
    saveDicomWebServers(next);
    if (activeId === id) setActiveId(next[0]?.id ?? '');
  };

  const handleTestDicomWeb = async () => {
    if (!activeServer) return;
    setBusy(true);
    setError(null);
    setStatus(null);
    const res = await testDicomWebConnection(withToken(activeServer), { timeoutMs: timeoutSec * 1000 });
    setBusy(false);
    if (res.ok) {
      setStatus(res.message);
      onAudit('DICOMWEB_PING_OK', `${activeServer.name} (${res.latencyMs} ms)`);
    } else {
      setError(res.message);
    }
  };

  const handleSearchQido = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!activeServer) {
      setError('Selecciona o añade un servidor DICOMweb primero.');
      return;
    }
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const list = await searchQidoStudies(
        withToken(activeServer),
        {
          patientName: qName,
          patientId: qId,
          modality: qMod,
          studyDate: qDate,
          accessionNumber: qAcc,
          limit: 30
        },
        ctrl.signal,
        { timeoutMs: timeoutSec * 1000, retries }
      );
      setStudies(list);
      setExpandedStudy(null);
      setStatus(`${list.length} estudio(s) encontrados en ${activeServer.name}.`);
      onAudit('QIDO_SEARCH', `${activeServer.name}: ${list.length} resultados`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error consultando QIDO-RS.');
    } finally {
      setBusy(false);
    }
  };

  const handleExpandStudy = async (studyUid: string) => {
    if (!activeServer) return;
    if (expandedStudy === studyUid) {
      setExpandedStudy(null);
      return;
    }
    setExpandedStudy(studyUid);
    if (seriesByStudy[studyUid]) return;
    try {
      const list = await searchQidoSeries(withToken(activeServer), studyUid);
      setSeriesByStudy((p) => ({ ...p, [studyUid]: list }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron listar series.');
    }
  };

  const handleDownloadSeries = async (studyUid: string, seriesUid: string, desc: string) => {
    if (!activeServer) return;
    setBusy(true);
    setError(null);
    setStatus(`Descargando "${desc}" por WADO-RS…`);
    try {
      const files = await retrieveWadoSeriesFiles(withToken(activeServer), studyUid, seriesUid);
      if (files.length === 0) throw new Error('WADO-RS no devolvió instancias DICOM.');
      onAudit('WADO_RETRIEVE', `${activeServer.name}: ${files.length} archivos`);
      onImportFiles(files, `DICOMweb · ${activeServer.name}`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error descargando por WADO-RS.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddDimse = (e: React.FormEvent) => {
    e.preventDefault();
    if (!perms.canManagePacs) {
      setError('Tu rol local no permite modificar servidores PACS.');
      return;
    }
    const cfg: PacsDimseServerConfig = {
      id: `dm-${Date.now()}`,
      name: (dName.trim() || `${dCalledAe}@${dHost}`).slice(0, 60),
      host: dHost.trim(),
      port: Number(dPort),
      calledAeTitle: dCalledAe.trim().toUpperCase(),
      callingAeTitle: dCallingAe.trim().toUpperCase(),
      localMovePort: Number(dMovePort) || 11112,
      tlsEnabled: false,
      timeoutSec: 12
    };
    const v = validateDimseConfig(cfg);
    if (!v.ok) {
      setError(v.error);
      return;
    }
    const next = [...dimseServers, cfg];
    setDimseServers(next);
    saveDimseServers(next);
    setDimseActiveId(cfg.id);
    setDName('');
    setError(null);
    setStatus(`Nodo DIMSE "${cfg.name}" guardado.`);
  };

  const handleDimseEcho = async () => {
    if (!activeDimse) return;
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const res = await getPacsTransport().cEcho(activeDimse);
      if (res.ok) {
        setStatus(res.message);
        onAudit('DIMSE_CECHO_OK', `${activeDimse.calledAeTitle} (${res.latencyMs} ms)`);
      } else {
        setError(res.message);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error en C-ECHO.');
    } finally {
      setBusy(false);
    }
  };

  const handleDimseFind = async () => {
    if (!activeDimse) return;
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const rows = await getPacsTransport().cFind(activeDimse, {
        patientName: qName,
        patientId: qId,
        modality: qMod,
        studyDate: qDate,
        accessionNumber: qAcc
      });
      setDimseResults(rows);
      setStatus(`${rows.length} estudio(s) devueltos por C-FIND.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error en C-FIND.');
    } finally {
      setBusy(false);
    }
  };

  const handleSearchWorklist = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      if (wlSource === 'ups-rs') {
        if (!activeServer) throw new Error('Configura y selecciona un servidor DICOMweb primero.');
        const rows = await searchDicomWebWorklist(withToken(activeServer), {
          patientName: wlName,
          modality: wlMod,
          scheduledDate: wlDate
        });
        setWorklist(rows);
        setStatus(`${rows.length} cita(s) en Worklist UPS-RS.`);
      } else {
        if (!activeDimse) throw new Error('Configura y selecciona un nodo DIMSE primero.');
        const rows = await getPacsTransport().mwlFind(activeDimse, {
          patientName: wlName,
          modality: wlMod,
          scheduledDate: wlDate
        });
        setWorklist(rows);
        setStatus(`${rows.length} cita(s) en Modality Worklist DIMSE.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error consultando Worklist.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Conectividad PACS, DICOMweb y Worklist"
    >
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-[#D2CCBE] bg-[#FBFAF6] text-[#191C24] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#DEDAD0] bg-[#F5F2EB] px-4 py-3">
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-[#24406F]" />
            <div>
              <h2 className="text-sm font-semibold">Conectividad PACS · DICOMweb · Worklist</h2>
              <p className="text-[11px] text-[#6A6E78]">
                QIDO-RS / WADO-RS / STOW-RS · DIMSE clásico en Tauri · Lista de trabajo (MWL / UPS-RS)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-[#6A6E78] hover:bg-[#E7E3D9]"
            aria-label="Cerrar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-[#DEDAD0] bg-[#F6F3EC] px-4 text-xs">
          {(
            [
              ['dicomweb', 'DICOMweb (HTTP/HTTPS)', Globe],
              ['dimse', `PACS clásico DIMSE ${isTauri ? '(Tauri)' : '(solo escritorio)'}`, Server],
              ['worklist', 'Worklist (MWL / UPS-RS)', Calendar]
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                setError(null);
                setStatus(null);
              }}
              className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 font-medium ${
                tab === id
                  ? 'border-[#24406F] text-[#24406F]'
                  : 'border-transparent text-[#6A6E78] hover:text-[#191C24]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        {error && (
          <div className="flex items-center gap-1.5 border-b border-red-200 bg-red-50 px-4 py-2 text-xs text-red-800">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            {error}
          </div>
        )}
        {status && (
          <div className="border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-xs text-emerald-900">
            {status}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4 text-xs space-y-4">
          {tab === 'dicomweb' && (
            <>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {/* Saved servers */}
                <div className="rounded border border-[#DEDAD0] bg-[#F6F3EC] p-3 space-y-2">
                  <p className="font-semibold text-[#24406F]">Servidores guardados</p>
                  {servers.length === 0 ? (
                    <p className="text-[11px] text-[#6A6E78]">Ninguno aún. Añade un endpoint DICOMweb (ej. Orthanc / dcm4chee).</p>
                  ) : (
                    <div className="space-y-1">
                      {servers.map((s) => (
                        <div
                          key={s.id}
                          className={`flex items-center justify-between rounded border px-2 py-1.5 ${
                            activeId === s.id
                              ? 'border-[#24406F] bg-[#EEF2F7]'
                              : 'border-[#DEDAD0] bg-white'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setActiveId(s.id)}
                            className="min-w-0 flex-1 text-left"
                          >
                            <div className="truncate font-medium">{s.name}</div>
                            <div className="truncate font-mono text-[10px] text-[#6A6E78]">{s.baseUrl}</div>
                          </button>
                          {perms.canManagePacs && (
                            <button
                              type="button"
                              onClick={() => handleDeleteServer(s.id)}
                              className="p-1 text-[#6A6E78] hover:text-red-700"
                              aria-label="Eliminar servidor"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {activeServer && (
                    <div className="space-y-1.5 border-t border-[#DEDAD0] pt-2">
                      {activeServer.authType === 'bearer' && (
                        <input
                          type="password"
                          value={bearerToken}
                          onChange={(e) => setBearerToken(e.target.value)}
                          placeholder="Bearer token (solo en memoria)"
                          className="w-full rounded border border-[#D2CCBE] bg-white px-2 py-1 text-[11px]"
                        />
                      )}
                      <div className="flex items-center gap-2 text-[11px]">
                        <label className="flex items-center gap-1">
                          Timeout (s):
                          <input
                            type="number"
                            min={3}
                            max={120}
                            value={timeoutSec}
                            onChange={(e) => setTimeoutSec(Number(e.target.value) || 20)}
                            className="w-14 rounded border border-[#D2CCBE] bg-white px-1 py-0.5 font-mono"
                          />
                        </label>
                        <label className="flex items-center gap-1">
                          Reintentos:
                          <input
                            type="number"
                            min={0}
                            max={3}
                            value={retries}
                            onChange={(e) => setRetries(Number(e.target.value) || 0)}
                            className="w-12 rounded border border-[#D2CCBE] bg-white px-1 py-0.5 font-mono"
                          />
                        </label>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleTestDicomWeb()}
                          className="ml-auto inline-flex items-center gap-1 rounded border border-[#24406F] bg-white px-2 py-1 text-[11px] text-[#24406F] hover:bg-[#EEF2F7]"
                        >
                          <Activity className="h-3 w-3" /> Probar conexión
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Add form */}
                <form onSubmit={handleAddServer} className="rounded border border-[#DEDAD0] bg-[#F6F3EC] p-3 space-y-1.5">
                  <p className="font-semibold text-[#24406F]">Nuevo servidor DICOMweb</p>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Nombre (ej. Orthanc local)"
                    className="w-full rounded border border-[#D2CCBE] bg-white px-2 py-1 text-[11px]"
                  />
                  <input
                    type="url"
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    placeholder="https://pacs.ejemplo.org/dicom-web"
                    required
                    className="w-full rounded border border-[#D2CCBE] bg-white px-2 py-1 font-mono text-[11px]"
                  />
                  <div className="grid grid-cols-3 gap-1.5">
                    <input
                      type="text"
                      value={qidoPath}
                      onChange={(e) => setQidoPath(e.target.value)}
                      placeholder="QIDO subpath"
                      className="rounded border border-[#D2CCBE] bg-white px-1.5 py-1 text-[10.5px]"
                    />
                    <input
                      type="text"
                      value={wadoPath}
                      onChange={(e) => setWadoPath(e.target.value)}
                      placeholder="WADO subpath"
                      className="rounded border border-[#D2CCBE] bg-white px-1.5 py-1 text-[10.5px]"
                    />
                    <input
                      type="text"
                      value={stowPath}
                      onChange={(e) => setStowPath(e.target.value)}
                      placeholder="STOW subpath"
                      className="rounded border border-[#D2CCBE] bg-white px-1.5 py-1 text-[10.5px]"
                    />
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <select
                      value={authType}
                      onChange={(e) => setAuthType(e.target.value as 'none' | 'bearer')}
                      className="rounded border border-[#D2CCBE] bg-white px-2 py-1 text-[11px]"
                    >
                      <option value="none">Sin autenticación</option>
                      <option value="bearer">Bearer Token (en memoria)</option>
                    </select>
                    <button
                      type="submit"
                      disabled={!perms.canManagePacs}
                      className="inline-flex items-center gap-1 rounded bg-[#24406F] px-2.5 py-1 text-[11px] text-white disabled:opacity-40"
                    >
                      <Plus className="h-3 w-3" /> Añadir
                    </button>
                  </div>
                </form>
              </div>

              {/* QIDO search */}
              <form
                onSubmit={(e) => void handleSearchQido(e)}
                className="flex flex-wrap items-center gap-1.5 rounded border border-[#DEDAD0] bg-[#F6F3EC] p-2.5"
              >
                <input
                  type="text"
                  value={qName}
                  onChange={(e) => setQName(e.target.value)}
                  placeholder="Paciente"
                  className="flex-1 min-w-[110px] rounded border border-[#D2CCBE] bg-white px-2 py-1 text-[11px]"
                />
                <input
                  type="text"
                  value={qId}
                  onChange={(e) => setQId(e.target.value)}
                  placeholder="ID Paciente"
                  className="w-28 rounded border border-[#D2CCBE] bg-white px-2 py-1 text-[11px]"
                />
                <input
                  type="text"
                  value={qMod}
                  onChange={(e) => setQMod(e.target.value)}
                  placeholder="Mod (CT)"
                  className="w-20 rounded border border-[#D2CCBE] bg-white px-2 py-1 text-[11px]"
                />
                <input
                  type="text"
                  value={qDate}
                  onChange={(e) => setQDate(e.target.value)}
                  placeholder="Fecha YYYYMMDD"
                  className="w-32 rounded border border-[#D2CCBE] bg-white px-2 py-1 font-mono text-[11px]"
                />
                <input
                  type="text"
                  value={qAcc}
                  onChange={(e) => setQAcc(e.target.value)}
                  placeholder="Accession #"
                  className="w-28 rounded border border-[#D2CCBE] bg-white px-2 py-1 text-[11px]"
                />
                <button
                  type="submit"
                  disabled={busy || !activeServer}
                  className="inline-flex items-center gap-1 rounded bg-[#24406F] px-3 py-1 text-[11px] font-medium text-white disabled:opacity-40"
                >
                  <Search className="h-3 w-3" /> {busy ? 'Buscando…' : 'Buscar QIDO-RS'}
                </button>
              </form>

              {studies.length > 0 && (
                <div className="divide-y divide-[#DEDAD0] rounded border border-[#DEDAD0] bg-white">
                  {studies.map((st) => (
                    <div key={st.studyInstanceUid} className="p-2.5">
                      <button
                        type="button"
                        onClick={() => void handleExpandStudy(st.studyInstanceUid)}
                        className="flex w-full items-center justify-between text-left"
                      >
                        <div>
                          <span className="font-semibold">{st.patientName}</span>{' '}
                          <span className="text-[#6A6E78]">({st.patientId})</span> — {st.studyDescription}
                        </div>
                        <span className="font-mono text-[10.5px] text-[#6A6E78]">
                          {st.studyDate} · {st.modalities} · {st.numberOfSeries} ser
                        </span>
                      </button>
                      {expandedStudy === st.studyInstanceUid && (
                        <div className="mt-2 space-y-1 border-t border-[#DEDAD0] pt-2">
                          {(seriesByStudy[st.studyInstanceUid] ?? []).map((sr) => (
                            <div
                              key={sr.seriesInstanceUid}
                              className="flex items-center justify-between rounded bg-[#F6F3EC] px-2.5 py-1.5 text-[11px]"
                            >
                              <span>
                                #{sr.seriesNumber} [{sr.modality}] {sr.seriesDescription} ({sr.numberOfInstances} inst.)
                              </span>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void handleDownloadSeries(st.studyInstanceUid, sr.seriesInstanceUid, sr.seriesDescription)
                                }
                                className="inline-flex items-center gap-1 rounded bg-[#24406F] px-2 py-0.5 text-white"
                              >
                                <Download className="h-3 w-3" /> Abrir WADO-RS
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {tab === 'dimse' && (
            <div className="space-y-3">
              {!isTauri && (
                <div className="rounded border border-amber-300 bg-amber-50 p-3 text-[11px] text-amber-950">
                  <strong>Ejecución en navegador web:</strong> Los sockets TCP directos (DIMSE <code>C-ECHO</code>/<code>C-FIND</code>/<code>C-MOVE</code>/<code>C-STORE</code>) solo están disponibles en el binario de escritorio <strong>Tauri</strong>. Puedes guardar la configuración aquí o usar la pestaña <strong>DICOMweb</strong> en web.
                </div>
              )}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="rounded border border-[#DEDAD0] bg-[#F6F3EC] p-3 space-y-2">
                  <p className="font-semibold text-[#24406F]">Nodos DIMSE (AET / Host / Puerto)</p>
                  {dimseServers.length === 0 ? (
                    <p className="text-[11px] text-[#6A6E78]">Sin nodos DIMSE configurados.</p>
                  ) : (
                    dimseServers.map((d) => (
                      <div
                        key={d.id}
                        className={`flex items-center justify-between rounded border px-2 py-1.5 ${
                          dimseActiveId === d.id ? 'border-[#24406F] bg-[#EEF2F7]' : 'border-[#DEDAD0] bg-white'
                        }`}
                      >
                        <button type="button" onClick={() => setDimseActiveId(d.id)} className="text-left">
                          <div className="font-medium">{d.name}</div>
                          <div className="font-mono text-[10px] text-[#6A6E78]">
                            {d.callingAeTitle} → {d.calledAeTitle}@{d.host}:{d.port}
                          </div>
                        </button>
                        {perms.canManagePacs && (
                          <button
                            type="button"
                            onClick={() => {
                              const next = dimseServers.filter((x) => x.id !== d.id);
                              setDimseServers(next);
                              saveDimseServers(next);
                            }}
                            className="p-1 text-[#6A6E78] hover:text-red-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))
                  )}
                  {activeDimse && (
                    <div className="flex flex-wrap gap-1.5 border-t border-[#DEDAD0] pt-2">
                      <button
                        type="button"
                        disabled={busy || !isTauri}
                        onClick={() => void handleDimseEcho()}
                        className="rounded bg-[#24406F] px-2.5 py-1 text-[11px] text-white disabled:opacity-40"
                      >
                        C-ECHO (probar)
                      </button>
                      <button
                        type="button"
                        disabled={busy || !isTauri}
                        onClick={() => void handleDimseFind()}
                        className="rounded border border-[#24406F] bg-white px-2.5 py-1 text-[11px] text-[#24406F] disabled:opacity-40"
                      >
                        C-FIND estudios
                      </button>
                    </div>
                  )}
                </div>

                <form onSubmit={handleAddDimse} className="rounded border border-[#DEDAD0] bg-[#F6F3EC] p-3 space-y-1.5">
                  <p className="font-semibold text-[#24406F]">Añadir nodo PACS DIMSE</p>
                  <input
                    type="text"
                    value={dName}
                    onChange={(e) => setDName(e.target.value)}
                    placeholder="Nombre (ej. Orthanc hospital)"
                    className="w-full rounded border border-[#D2CCBE] bg-white px-2 py-1 text-[11px]"
                  />
                  <div className="grid grid-cols-3 gap-1.5">
                    <input
                      type="text"
                      value={dHost}
                      onChange={(e) => setDHost(e.target.value)}
                      placeholder="Host / IP"
                      className="col-span-2 rounded border border-[#D2CCBE] bg-white px-2 py-1 font-mono text-[11px]"
                    />
                    <input
                      type="number"
                      value={dPort}
                      onChange={(e) => setDPort(Number(e.target.value))}
                      placeholder="4242"
                      className="rounded border border-[#D2CCBE] bg-white px-2 py-1 font-mono text-[11px]"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <input
                      type="text"
                      value={dCalledAe}
                      onChange={(e) => setDCalledAe(e.target.value)}
                      placeholder="Called AET"
                      maxLength={16}
                      className="rounded border border-[#D2CCBE] bg-white px-2 py-1 font-mono text-[11px]"
                    />
                    <input
                      type="text"
                      value={dCallingAe}
                      onChange={(e) => setDCallingAe(e.target.value)}
                      placeholder="Calling AET"
                      maxLength={16}
                      className="rounded border border-[#D2CCBE] bg-white px-2 py-1 font-mono text-[11px]"
                    />
                    <input
                      type="number"
                      value={dMovePort}
                      onChange={(e) => setDMovePort(Number(e.target.value))}
                      placeholder="Move port"
                      className="rounded border border-[#D2CCBE] bg-white px-2 py-1 font-mono text-[11px]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={!perms.canManagePacs}
                    className="inline-flex items-center gap-1 rounded bg-[#24406F] px-2.5 py-1 text-[11px] text-white disabled:opacity-40"
                  >
                    <Plus className="h-3 w-3" /> Guardar nodo
                  </button>
                </form>
              </div>

              {dimseResults.length > 0 && (
                <div className="rounded border border-[#DEDAD0] bg-white p-2 text-[11px]">
                  {dimseResults.map((r) => (
                    <div key={r.studyInstanceUid} className="border-b border-[#DEDAD0] py-1 last:border-0">
                      <strong>{r.patientName}</strong> ({r.patientId}) · {r.studyDate} · {r.modality} · {r.studyDescription}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'worklist' && (
            <div className="space-y-3">
              <form
                onSubmit={(e) => void handleSearchWorklist(e)}
                className="flex flex-wrap items-center gap-2 rounded border border-[#DEDAD0] bg-[#F6F3EC] p-2.5"
              >
                <select
                  value={wlSource}
                  onChange={(e) => setWlSource(e.target.value as 'ups-rs' | 'dimse-mwl')}
                  className="rounded border border-[#D2CCBE] bg-white px-2 py-1 text-[11px]"
                >
                  <option value="ups-rs">DICOMweb UPS-RS (/workitems)</option>
                  <option value="dimse-mwl">DIMSE MWL (Tauri)</option>
                </select>
                <input
                  type="text"
                  value={wlName}
                  onChange={(e) => setWlName(e.target.value)}
                  placeholder="Paciente"
                  className="flex-1 min-w-[120px] rounded border border-[#D2CCBE] bg-white px-2 py-1 text-[11px]"
                />
                <input
                  type="text"
                  value={wlMod}
                  onChange={(e) => setWlMod(e.target.value)}
                  placeholder="Modalidad"
                  className="w-20 rounded border border-[#D2CCBE] bg-white px-2 py-1 text-[11px]"
                />
                <input
                  type="date"
                  value={wlDate}
                  onChange={(e) => setWlDate(e.target.value)}
                  className="rounded border border-[#D2CCBE] bg-white px-2 py-1 text-[11px]"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-1 rounded bg-[#24406F] px-3 py-1 text-[11px] text-white"
                >
                  <Search className="h-3 w-3" /> Consultar Worklist
                </button>
              </form>

              {worklist.length === 0 ? (
                <p className="py-6 text-center text-[11px] text-[#6A6E78]">
                  Consulta tu servidor DICOMweb (UPS-RS) o nodo MWL Tauri para ver procedimientos programados.
                </p>
              ) : (
                <div className="divide-y divide-[#DEDAD0] rounded border border-[#DEDAD0] bg-white text-[11px]">
                  {worklist.map((w) => (
                    <div key={w.id} className="flex items-center justify-between gap-2 px-3 py-2">
                      <div>
                        <span className="font-semibold">{w.patientName}</span> ({w.patientId}) · Acc #{w.accessionNumber}
                        <div className="text-[#6A6E78]">
                          [{w.modality}] {w.procedureDescription} · Estación: {w.stationAeTitle}
                        </div>
                      </div>
                      <span className="font-mono text-[10.5px] text-[#24406F]">
                        {w.scheduledDate} {w.scheduledTime}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
