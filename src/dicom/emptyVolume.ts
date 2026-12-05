import type { VolumeData } from '../types/dicom';

/**
 * Volumen vacío usado únicamente como marcador interno mientras no hay un
 * estudio DICOM cargado. No contiene datos de paciente ni anatomía sintética.
 */
export function createEmptyVolume(): VolumeData {
  return {
    id: 'sin-estudio',
    nx: 1,
    ny: 1,
    nz: 1,
    spx: 1,
    spy: 1,
    spz: 1,
    data: new Float32Array(1),
    huMin: 0,
    huMax: 0,
    meta: {
      patient: '',
      patientId: '',
      study: '',
      studyDate: '',
      series: '',
      modality: '',
      institution: '',
      manufacturer: '',
      kvp: '',
      tubeCurrent: '',
      defaultWW: 350,
      defaultWL: 50
    },
    tags: []
  };
}
