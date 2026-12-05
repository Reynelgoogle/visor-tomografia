import type { AppLanguage } from '../types/dicom';

const LANG_KEY = 'visor_tomo_lang_v1';

export const TRANSLATIONS = {
  es: {
    appName: 'Visor de Tomografía',
    'app.noStudy': 'Sin estudio DICOM cargado',
    'welcome.title': 'Abre un estudio DICOM para comenzar',
    'welcome.subtitle':
      'Arrastra aquí archivos DICOM, una carpeta con DICOMDIR o un paquete .zip. También puedes abrir un estudio desde tu biblioteca local o PACS.',
    'welcome.openFiles': 'Abrir archivos DICOM',
    'welcome.openFolder': 'Abrir carpeta',
    'welcome.openLibrary': 'Biblioteca local',
    'welcome.connectPacs': 'Conectar PACS',
    'welcome.restoreSession': 'Restaurar sesión anterior',
    'welcome.localNotice':
      'Procesamiento 100% local. Los archivos no se suben a ningún servidor.',
    'menu.file': 'Archivo',
    'menu.view': 'Vista',
    'menu.tools': 'Herramientas',
    'menu.clinical': 'Clínica',
    'menu.options': 'Opciones',
    'menu.help': 'Ayuda',
    'action.openFiles': 'Abrir archivos DICOM / ZIP',
    'action.openFolder': 'Abrir carpeta / DICOMDIR',
    'action.openLibrary': 'Biblioteca local',
    'action.saveLibrary': 'Guardar en biblioteca',
    'action.restoreSession': 'Restaurar sesión anterior',
    'action.clearSession': 'Descartar sesión',
    'action.commandPalette': 'Paleta de comandos',
    'action.fusion': 'Fusión 2D / Registro rígido 3D',
    'action.advanced3d': 'Herramientas 3D (CPR / Hueso / OBJ)',
    'action.aiQuant': 'IA y cuantificación determinista',
    'action.exportReport': 'Informe estructurado y exportación DICOM',
    'action.pacs': 'Conectar PACS / DICOMweb / Worklist',
    'action.lockSession': 'Bloquear sesión',
    'action.onboarding': 'Guía rápida de inicio',
    'action.options': 'Preferencias y seguridad',
    'empty.title': 'Sin estudio DICOM cargado',
    'empty.subtitle': 'Carga archivos DICOM reales, una carpeta con DICOMDIR, un archivo ZIP o abre un estudio guardado en tu biblioteca local.',
    'empty.privacy': '100% procesamiento local. Sin estudios de demostración embebidos.',
    'lock.title': 'Sesión bloqueada',
    'lock.subtitle': 'La información del paciente y las imágenes están ocultas por seguridad.',
    'lock.unlock': 'Desbloquear',
    'lock.passwordPlaceholder': 'Contraseña de la bóveda AES-GCM',
    'lock.wrongPassword': 'Contraseña incorrecta.',
    'ai.disclaimer': 'Apoyo a la decisión cuantitativa, no diagnóstico autónomo. Requiere revisión humana.',
    'common.close': 'Cerrar',
    'common.cancel': 'Cancelar',
    'common.save': 'Guardar',
    'common.delete': 'Eliminar',
    'common.search': 'Buscar…'
  },
  en: {
    appName: 'Tomography Viewer',
    'app.noStudy': 'No DICOM study loaded',
    'welcome.title': 'Open a DICOM study to begin',
    'welcome.subtitle':
      'Drag and drop DICOM files, a folder with DICOMDIR, or a .zip archive here. You can also open a study from your local library or PACS.',
    'welcome.openFiles': 'Open DICOM files',
    'welcome.openFolder': 'Open folder',
    'welcome.openLibrary': 'Local library',
    'welcome.connectPacs': 'Connect PACS',
    'welcome.restoreSession': 'Restore previous session',
    'welcome.localNotice':
      '100% local processing. Files are never uploaded to any external server.',
    'menu.file': 'File',
    'menu.view': 'View',
    'menu.tools': 'Tools',
    'menu.clinical': 'Clinical',
    'menu.options': 'Options',
    'menu.help': 'Help',
    'action.openFiles': 'Open DICOM / ZIP files',
    'action.openFolder': 'Open folder / DICOMDIR',
    'action.openLibrary': 'Local study library',
    'action.saveLibrary': 'Save to library',
    'action.restoreSession': 'Restore previous session',
    'action.clearSession': 'Dismiss session',
    'action.commandPalette': 'Command palette',
    'action.fusion': '2D Fusion / 3D Rigid Registration',
    'action.advanced3d': 'Advanced 3D (CPR / Bone / OBJ)',
    'action.aiQuant': 'AI & deterministic quantification',
    'action.exportReport': 'Structured report & DICOM export',
    'action.pacs': 'Connect PACS / DICOMweb / Worklist',
    'action.lockSession': 'Lock session',
    'action.onboarding': 'Quick start guide',
    'action.options': 'Preferences & security',
    'empty.title': 'No DICOM study loaded',
    'empty.subtitle': 'Load real DICOM files, a folder with DICOMDIR, a ZIP archive, or open a study saved in your local library.',
    'empty.privacy': '100% local processing. No embedded demo or synthetic studies.',
    'lock.title': 'Session locked',
    'lock.subtitle': 'Patient information and medical images are hidden for privacy.',
    'lock.unlock': 'Unlock',
    'lock.passwordPlaceholder': 'AES-GCM vault password',
    'lock.wrongPassword': 'Incorrect password.',
    'ai.disclaimer': 'Quantitative decision support, not autonomous diagnosis. Requires human review.',
    'common.close': 'Close',
    'common.cancel': 'Cancel',
    'common.save': 'Save',
    'common.delete': 'Delete',
    'common.search': 'Search…'
  }
} as const;

export type TranslationKey = keyof typeof TRANSLATIONS.es;

export function t(lang: AppLanguage, key: TranslationKey): string {
  return TRANSLATIONS[lang]?.[key] ?? TRANSLATIONS.es[key] ?? key;
}

export function loadAppLanguage(): AppLanguage {
  try {
    const raw = globalThis.localStorage?.getItem(LANG_KEY);
    return raw === 'en' ? 'en' : 'es';
  } catch {
    return 'es';
  }
}

export function saveAppLanguage(lang: AppLanguage): void {
  try {
    globalThis.localStorage?.setItem(LANG_KEY, lang);
  } catch {
    // ignore
  }
}
