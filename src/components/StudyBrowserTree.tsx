import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Columns2,
  Folder,
  Layers,
  User
} from 'lucide-react';
import type { LoadedSeries } from '../types/dicom';
import { groupSeriesHierarchy } from '../dicom/dicomGeometry';

interface StudyBrowserTreeProps {
  seriesList: LoadedSeries[];
  activeSeriesUid: string;
  compareSeriesUid: string | null;
  anonymize: boolean;
  onSelectSeries: (uid: string) => void;
  onSelectCompare: (uid: string) => void;
}

function maskPatientName(name: string, id: string, anonymize: boolean): { name: string; id: string } {
  if (!anonymize) return { name, id };
  let h = 2166136261;
  const key = `${id}|${name}`;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const code = (h >>> 0).toString(16).toUpperCase().padStart(8, '0');
  return { name: `ANON-${code.slice(0, 6)}`, id: `ID-${code}` };
}

export const StudyBrowserTree: React.FC<StudyBrowserTreeProps> = ({
  seriesList,
  activeSeriesUid,
  compareSeriesUid,
  anonymize,
  onSelectSeries,
  onSelectCompare
}) => {
  const tree = useMemo(() => groupSeriesHierarchy(seriesList), [seriesList]);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  if (seriesList.length === 0) return null;

  const toggle = (key: string) =>
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));

  return (
    <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
      {tree.map((patient) => {
        const pKey = `p:${patient.patientKey}`;
        const pOpen = !collapsed[pKey];
        const disp = maskPatientName(patient.patientName, patient.patientId, anonymize);

        return (
          <div key={patient.patientKey} className="rounded border border-[#DEDAD0]/90 bg-[#F7F4EE]">
            <button
              type="button"
              onClick={() => toggle(pKey)}
              className="w-full flex items-center gap-1.5 px-2 py-1.5 text-left hover:bg-[#E4E0D5]/50 transition-colors"
            >
              {pOpen ? (
                <ChevronDown className="w-3 h-3 text-[#8A8C92] shrink-0" />
              ) : (
                <ChevronRight className="w-3 h-3 text-[#8A8C92] shrink-0" />
              )}
              <User className="w-3 h-3 text-[#2E4F80] shrink-0" />
              <span className="text-[13px] font-semibold text-[#2A2D35] truncate flex-1">
                {disp.name}
              </span>
              <span className="font-mono text-[11.5px] text-[#8A8C92] shrink-0">
                {disp.id}
              </span>
            </button>

            {pOpen && (
              <div className="border-t border-[#DEDAD0]/70 pl-2 pr-1 py-1 space-y-1">
                {patient.studies.map((study) => {
                  const sKey = `s:${study.studyUid}`;
                  const sOpen = !collapsed[sKey];
                  const dateLabel =
                    anonymize && study.studyDate.length >= 4
                      ? `${study.studyDate.slice(0, 4)}-XX-XX`
                      : study.studyDate;

                  return (
                    <div key={study.studyUid} className="space-y-0.5">
                      <button
                        type="button"
                        onClick={() => toggle(sKey)}
                        className="w-full flex items-center gap-1 px-1.5 py-1 rounded text-left hover:bg-[#E4E0D5]/40 transition-colors"
                      >
                        {sOpen ? (
                          <ChevronDown className="w-2.5 h-2.5 text-[#8A8C92] shrink-0" />
                        ) : (
                          <ChevronRight className="w-2.5 h-2.5 text-[#8A8C92] shrink-0" />
                        )}
                        <Folder className="w-3 h-3 text-[#9A6A1E]/80 shrink-0" />
                        <div className="min-w-0 flex-1">
                          <div className="text-[12.5px] font-medium text-[#3A3D45] truncate">
                            {study.studyDesc}
                          </div>
                          <div className="flex items-center gap-1.5 font-mono text-[11.5px] text-[#8A8C92]">
                            <span>{dateLabel}</span>
                            <span>·</span>
                            <span>{study.modalities.join('/')}</span>
                            {study.isMultiphase && (
                              <>
                                <span>·</span>
                                <span className="text-[#9A6A1E] font-semibold">Multifase</span>
                              </>
                            )}
                          </div>
                        </div>
                      </button>

                      {sOpen && (
                        <div className="pl-3 space-y-1">
                          {study.series.map((s) => {
                            const isActive = s.seriesUid === activeSeriesUid;
                            const isCompare = s.seriesUid === compareSeriesUid;
                            return (
                              <div
                                key={s.seriesUid}
                                className={`flex items-start gap-1 rounded border transition-colors ${
                                  isActive
                                    ? 'bg-[#24406F]/12 border-[#24406F]/60'
                                    : 'bg-[#F0EDE5]/50 border-[#DEDAD0]/80 hover:border-[#D2CCBE]'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => onSelectSeries(s.seriesUid)}
                                  className="flex-1 min-w-0 text-left px-2 py-1.5"
                                >
                                  <div className="flex items-center gap-1 text-[12.5px] font-medium text-[#191C24]">
                                    <Layers className="w-2.5 h-2.5 text-[#8A8C92] shrink-0" />
                                    <span className="truncate">
                                      #{s.seriesNumber} {s.seriesDesc}
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-x-1.5 text-[11.5px] font-mono text-[#6A6E78] mt-0.5">
                                    <span>{s.modality}</span>
                                    <span>·</span>
                                    <span>{s.sliceCount} img</span>
                                    {s.phaseLabel && s.phaseLabel !== 'Estándar' && (
                                      <>
                                        <span>·</span>
                                        <span className="text-[#3F5F8F]">{s.phaseLabel}</span>
                                      </>
                                    )}
                                    {s.irregularSpacing && (
                                      <span
                                        title="Espaciado Z irregular detectado"
                                        className="inline-flex items-center gap-0.5 text-[#9A6A1E]"
                                      >
                                        <AlertTriangle className="w-2.5 h-2.5" />
                                        ΔZ
                                      </span>
                                    )}
                                  </div>
                                  {(s.manufacturerModel || s.duplicateCount > 0) && (
                                    <div className="text-[11px] text-[#8A8C92] truncate">
                                      {s.manufacturerModel || s.manufacturer}
                                      {s.duplicateCount > 0 ? ` · ${s.duplicateCount} dup. omit.` : ''}
                                    </div>
                                  )}
                                </button>
                                {seriesList.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onSelectCompare(s.seriesUid);
                                    }}
                                    title="Abrir en comparación lado a lado (Serie B)"
                                    className={`m-1 p-1 rounded border transition-colors shrink-0 ${
                                      isCompare
                                        ? 'border-[#9A6A1E]/70 text-[#8A5A12] bg-[#A9662A]/15'
                                        : 'border-[#DEDAD0] text-[#8A8C92] hover:text-[#8A5A12] hover:border-[#C4BDAF]'
                                    }`}
                                  >
                                    <Columns2 className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
