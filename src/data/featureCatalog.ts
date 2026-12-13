export type FeatureCategory =
  | 'Carga y PACS'
  | 'MPR y Ventana'
  | 'Mediciones 2D'
  | '3D y Segmentación'
  | 'Clínica e IA'
  | 'Ventanas'
  | 'Exportación y Seguridad';

export interface FeatureGuideItem {
  id: string;
  title: string;
  category: FeatureCategory;
  where: string;
  shortcut?: string;
  requiresStudy?: boolean;
  summary: string;
  useCase: string;
  howTo: string;
  keywords: string;
}

export const FEATURE_CATEGORIES: FeatureCategory[] = [
  'Carga y PACS',
  'MPR y Ventana',
  'Mediciones 2D',
  '3D y Segmentación',
  'Clínica e IA',
  'Ventanas',
  'Exportación y Seguridad'
];

export const FEATURE_CATALOG: FeatureGuideItem[] = [
  // ======= 1. CARGA Y PACS =======
  {
    id: 'open-files',
    title: 'Abrir archivos DICOM o paquete ZIP',
    category: 'Carga y PACS',
    where: 'Archivo → Abrir archivos DICOM / ZIP…',
    shortcut: 'Ctrl+O',
    summary: 'Carga uno o varios cortes .dcm sueltos o un archivo .zip comprimido directamente desde tu equipo.',
    useCase:
      'Úsalo cuando tengas archivos DICOM sueltos de un paciente o un estudio comprimido en .zip descargado de un portal médico. Si ya tienes un estudio abierto, abre el nuevo en otra pestaña sin cerrar el actual.',
    howTo: 'Pulsa Ctrl+O (o arrastra los archivos/ZIP encima del visor) y selecciona los ficheros.',
    keywords: 'abrir cargar dcm zip archivos importar estudio arrastrar'
  },
  {
    id: 'open-folder',
    title: 'Abrir carpeta DICOM / DICOMDIR',
    category: 'Carga y PACS',
    where: 'Archivo → Abrir carpeta DICOM / DICOMDIR…',
    shortcut: 'Ctrl+Shift+O',
    summary: 'Escanea una carpeta completa (incluyendo subcarpetas e índice DICOMDIR) y agrupa las series automáticamente.',
    useCase:
      'Ideal para CDs/DVDs hospitalarios o carpetas con múltiples series (sin contraste, arterial, venoso, localizador) para cargarlas ordenadas por serie y paciente.',
    howTo: 'Elige la carpeta raíz del estudio; el visor reconstruirá cada serie por posición física.',
    keywords: 'carpeta cd dvd dicomdir multiples series directorio'
  },
  {
    id: 'open-library',
    title: 'Biblioteca local de estudios',
    category: 'Carga y PACS',
    where: 'Archivo → Biblioteca local de estudios…',
    shortcut: 'Ctrl+L',
    summary: 'Almacena y gestiona estudios guardados en tu equipo (IndexedDB / OPFS) para reabrirlos al instante sin buscar los archivos otra vez.',
    useCase:
      'Útil para mantener casos frecuentes, favoritos, búsquedas rápidas por paciente/modalidad y restaurar la última sesión con un clic. Admite cifrado local AES-GCM.',
    howTo: 'Primero guarda un estudio con "Guardar estudio actual en biblioteca" y ábrelo luego desde Ctrl+L.',
    keywords: 'biblioteca historial guardar estudios favoritos base datos local'
  },
  {
    id: 'save-library',
    title: 'Guardar estudio actual en biblioteca',
    category: 'Carga y PACS',
    where: 'Archivo → Guardar estudio actual en biblioteca',
    requiresStudy: true,
    summary: 'Guarda todas las series del estudio activo en la biblioteca local persistente.',
    useCase:
      'Evita volver a seleccionar carpetas pesadas cada vez que abras la app o quieras comparar este estudio más adelante.',
    howTo: 'Con el estudio cargado, haz clic en Archivo → Guardar estudio actual en biblioteca.',
    keywords: 'guardar persistir biblioteca almacenar estudio local'
  },
  {
    id: 'open-pacs',
    title: 'Conectar PACS DIMSE, DICOMweb y Worklist (MWL)',
    category: 'Carga y PACS',
    where: 'Archivo → Conectar PACS / DICOMweb / Worklist…',
    summary: 'Consulta y descarga estudios desde servidores hospitalarios DICOMweb (QIDO/WADO/STOW) o PACS clásico DIMSE (en la app de escritorio Tauri).',
    useCase:
      'Permite buscar pacientes en el PACS del hospital (C-FIND / QIDO), traer las imágenes al visor (C-MOVE / WADO), enviar capturas (C-STORE / STOW) o consultar la lista de trabajo (MWL).',
    howTo: 'Configura la URL o AE Title/Puerto de tu servidor, prueba la conexión (C-ECHO) y busca por paciente o fecha.',
    keywords: 'pacs servidor hospital dimse dicomweb qido wado stow worklist c-echo c-find c-move'
  },
  {
    id: 'import-companions-cmd',
    title: 'Importar acompañantes DICOM (SEG, SR, RTSTRUCT, GSPS, KOS)',
    category: 'Carga y PACS',
    where: 'Archivo → Importar DICOM SEG / SR / RTSTRUCT / GSPS / KOS…',
    requiresStudy: true,
    summary: 'Lee objetos clínicos DICOM complementarios asociados al volumen cargado.',
    useCase:
      'Sirve para superponer máscaras externas de segmentación (SEG), contornos de radioterapia (RTSTRUCT), informes estructurados (SR), estados de ventana/anotaciones (GSPS) o selección de imágenes clave (KOS).',
    howTo: 'Carga primero la TC/RM base y selecciona o arrastra el archivo acompañante .dcm.',
    keywords: 'importar seg sr rtstruct gsps kos radioterapia contornos informe'
  },
  {
    id: 'dicomizer-cmd',
    title: 'Dicomizer (PNG / JPEG / PDF → DICOM) y XML',
    category: 'Carga y PACS',
    where: 'Archivo → Dicomizer (PNG/JPEG/PDF → DICOM) y XML…',
    summary: 'Convierte fotografías clínicas, escaneos o documentos PDF en archivos DICOM válidos y exporta/importa anotaciones XML.',
    useCase:
      'Úsalo cuando necesites integrar una foto clínica o un informe externo PDF dentro de un flujo DICOM compatible con PACS, o respaldar mediciones en XML.',
    howTo: 'Selecciona la imagen o PDF, completa paciente/modalidad y descarga el archivo .dcm generado.',
    keywords: 'dicomizer convertir png jpg pdf a dicom xml anotaciones'
  },

  // ======= 2. MPR Y VENTANA W/L =======
  {
    id: 'tool-explore',
    title: 'Explorar / Cursor MPR sincronizado',
    category: 'MPR y Ventana',
    where: 'Barra superior → Explorar · Menú Herramientas',
    shortcut: 'Q',
    requiresStudy: true,
    summary: 'Navega por los cortes y sincroniza las líneas de referencia entre Axial, Coronal y Sagital al hacer clic o arrastrar.',
    useCase:
      'Es la herramienta principal para localizar una lesión en un plano y ver instantáneamente exactamente en qué punto cae en los otros dos planos anatómicos.',
    howTo: 'Haz clic o arrastra sobre cualquier corte 2D para mover el cursor 3D; usa la rueda del ratón para avanzar corte a corte.',
    keywords: 'explorar cursor mpr navegar cortes axial coronal sagital sincronizar'
  },
  {
    id: 'tool-window',
    title: 'Ventana y Nivel (WW / WL)',
    category: 'MPR y Ventana',
    where: 'Barra superior → Ventana · Menú Herramientas (o clic derecho y arrastrar)',
    shortcut: 'W',
    requiresStudy: true,
    summary: 'Ajusta el ancho de ventana (contraste) y el nivel (brillo en Unidades Hounsfield).',
    useCase:
      'Fundamental en tomografía para distinguir tejidos con distinta densidad: pulmón, partes blandas/abdomen, hueso, cerebro o vasos con contraste.',
    howTo: 'Arrastra horizontalmente para cambiar el contraste (WW) y verticalmente para el brillo (WL), o usa clic derecho en cualquier herramienta.',
    keywords: 'ventana brillo contraste ww wl hounsfield hu niveles'
  },
  {
    id: 'window-presets',
    title: 'Presets de ventana HU (Pulmón, Hueso, Abdomen, Cerebro, Angio)',
    category: 'MPR y Ventana',
    where: 'Imagen → Ventana HU preestablecida · Panel izquierdo',
    requiresStudy: true,
    summary: 'Aplica con un clic combinaciones estándar de WW/WL calibradas por tejido anatómico.',
    useCase:
      'Ahorra tiempo al pasar rápidamente de evaluar parénquima pulmonar (-600 WL / 1500 WW) a ventana ósea, mediastino, hígado o cerebro sin ajustar a mano.',
    howTo: 'Selecciona el preset desde el panel izquierdo, menú Imagen o teclas rápidas en Opciones.',
    keywords: 'presets ventana pulmon hueso cerebro abdomen mediastino angio hu'
  },
  {
    id: 'auto-window',
    title: 'Ventana automática (Auto HU)',
    category: 'MPR y Ventana',
    where: 'Imagen → Ventana automática (Auto HU)',
    shortcut: 'A',
    requiresStudy: true,
    summary: 'Calcula automáticamente el mejor contraste y brillo según el histograma real del corte visible.',
    useCase:
      'Muy útil cuando un estudio viene sin ventana por defecto o aparece completamente blanco/negro (común en RM, PET o archivos antiguos).',
    howTo: 'Pulsa la tecla A o ve a Imagen → Ventana automática.',
    keywords: 'auto ventana brillo automatico contraste histograma corregir imagen oscura blanca'
  },
  {
    id: 'invert-gray',
    title: 'Invertir escala de grises',
    category: 'MPR y Ventana',
    where: 'Imagen → Invertir escala de grises',
    shortcut: 'I',
    requiresStudy: true,
    summary: 'Invierte blanco por negro en las vistas 2D (estilo placa radiográfica negativa).',
    useCase:
      'Ayuda a detectar microcalcificaciones, fisuras sutiles, neumotórax o lesiones óseas finas al cambiar la percepción visual del contraste.',
    howTo: 'Pulsa I o activa Invertir en el menú Imagen / panel izquierdo.',
    keywords: 'invertir negativo escala grises blanco negro radiografia'
  },
  {
    id: 'mpr-proj',
    title: 'Proyecciones MPR: Fino, MIP, MinIP y Promedio (Avg)',
    category: 'MPR y Ventana',
    where: 'Imagen → Proyección MPR (Slab) · Panel izquierdo',
    requiresStudy: true,
    summary: 'Combina un espesor de cortes (Slab mm) mostrando el corte fino, el valor máximo (MIP), el mínimo (MinIP) o el promedio (Avg).',
    useCase:
      '• MIP: resalta arterias con contraste, calcificaciones y nódulos pulmonares.\n• MinIP: resalta vía aérea, enfisema y atrapamiento aéreo.\n• Avg: suaviza ruido en cortes gruesos simulando reconstrucciones convencionales.',
    howTo: 'Elige MIP/MinIP/Avg en el panel izquierdo y aumenta el grosor Slab (mm) para abarcar más cortes.',
    keywords: 'mip minip avg proyeccion slab grosor arterias vasos enfisema nodulos'
  },
  {
    id: 'oblique-mpr',
    title: 'MPR Oblicuo (inclinación multiplanar)',
    category: 'MPR y Ventana',
    where: 'Panel izquierdo → Inclinación oblicua · Imagen → Restablecer oblicua',
    requiresStudy: true,
    summary: 'Inclina los planos de corte coronal/sagital en dos ángulos para alinear estructuras que no son rectas respecto al eje del paciente.',
    useCase:
      'Indispensable para alinear discos intervertebrales, cuello femoral, válvulas cardíacas o trayectos vasculares oblicuos en su plano real.',
    howTo: 'Ajusta los deslizadores de ángulo oblicuo en el panel izquierdo y restablécelos a 0° cuando termines.',
    keywords: 'oblicuo angulado inclinacion mpr columna disco vascular'
  },
  {
    id: 'lut-2d',
    title: 'Mapas de color 2D (LUT: Hot, Viridis, PET, Cardiac, Inferno)',
    category: 'MPR y Ventana',
    where: 'Imagen → Mapa de color 2D (LUT) · Panel izquierdo',
    requiresStudy: true,
    summary: 'Aplica paletas de pseudocolor sobre la escala de intensidades 2D.',
    useCase:
      'Ideal para estudios PET/SPECT, perfusión, mapas metabólicos o resaltar diferencias sutiles de atenuación difíciles de ver en gris puro.',
    howTo: 'Selecciona una paleta en Imagen → Mapa de color 2D o vuelve a Gris estándar.',
    keywords: 'color lut mapa pseudocolor pet hot viridis inferno'
  },
  {
    id: 'tool-pan',
    title: 'Desplazar imagen (Pan)',
    category: 'MPR y Ventana',
    where: 'Barra superior → Mover · Menú Herramientas',
    shortcut: 'D',
    requiresStudy: true,
    summary: 'Mueve el encuadre de la imagen dentro del visor sin cambiar el corte.',
    useCase:
      'Úsalo tras hacer zoom para centrar exactamente el órgano o lesión que estás inspeccionando.',
    howTo: 'Pulsa D y arrastra con clic izquierdo (o usa el botón central del ratón en cualquier momento).',
    keywords: 'mover pan desplazar encuadre centrar'
  },
  {
    id: 'tool-zoom',
    title: 'Zoom y transformación 2D (Rotar 90° / Voltear H-V)',
    category: 'MPR y Ventana',
    where: 'Barra superior → Zoom · Cabecera de cada vista · Menú Imagen',
    shortcut: 'Z / T / H / V',
    requiresStudy: true,
    summary: 'Amplía o reduce la imagen y permite rotar 90° o voltear horizontal/verticalmente la vista activa.',
    useCase:
      'Para revisar detalles anatómicos pequeños o corregir la orientación visual de una serie.',
    howTo: 'Usa Ctrl+rueda o la tecla Z + arrastrar para zoom; teclas T, H, V para rotar y voltear.',
    keywords: 'zoom ampliar rotar voltear espejo orientacion'
  },
  {
    id: 'toggle-cine',
    title: 'Reproducción Cine automática de cortes',
    category: 'MPR y Ventana',
    where: 'Ver → Reproducir Cine · Panel izquierdo',
    shortcut: 'Espacio',
    requiresStudy: true,
    summary: 'Recorre los cortes del volumen de forma continua y configurable en FPS.',
    useCase:
      'Permite revisar rápidamente toda una serie torácica o abdominal buscando anomalías o siguiendo un vaso de principio a fin sin mover la rueda.',
    howTo: 'Pulsa Espacio para iniciar o pausar; ajusta la velocidad FPS en el panel izquierdo.',
    keywords: 'cine video play reproducir cortes automatico fps'
  },

  // ======= 3. MEDICIONES 2D =======
  {
    id: 'tool-measure',
    title: 'Regla (Distancia lineal en mm)',
    category: 'Mediciones 2D',
    where: 'Barra superior → Regla · Menú Herramientas',
    shortcut: 'M',
    requiresStudy: true,
    summary: 'Mide distancias físicas exactas en milímetros usando el espaciado DICOM del corte.',
    useCase:
      'Para medir diámetros de lesiones, cálculos renales, grosor cortical, calibres vasculares o tamaño de órganos.',
    howTo: 'Pulsa M, haz clic y arrastra entre los dos extremos que deseas medir.',
    keywords: 'regla medir distancia milimetros mm diametro longitud'
  },
  {
    id: 'tool-angle',
    title: 'Ángulo clínico (3 puntos)',
    category: 'Mediciones 2D',
    where: 'Barra superior → Ángulo · Menú Herramientas',
    shortcut: 'G',
    requiresStudy: true,
    summary: 'Calcula el ángulo en grados definido por dos segmentos con un vértice común.',
    useCase:
      'Útil en ortopedia y traumatología (ej. ángulo acetabular, cifosis, alineación articular o desviaciones angulares).',
    howTo: 'Pulsa G y marca 3 puntos consecutivos: extremo 1, vértice y extremo 2.',
    keywords: 'angulo grados ortopedia articulacion 3 puntos'
  },
  {
    id: 'tool-cobb',
    title: 'Ángulo de Cobb (4 puntos / 2 líneas)',
    category: 'Mediciones 2D',
    where: 'Barra superior → Especiales → Ángulo de Cobb',
    requiresStudy: true,
    summary: 'Mide el ángulo entre dos líneas independientes que no se cruzan dentro de la imagen.',
    useCase:
      'Específicamente diseñado para cuantificar escoliosis o cifosis en columna vertebral trazando el platillo superior de la vértebra límite craneal y el inferior de la caudal.',
    howTo: 'Actívala en Especiales, traza la primera línea (2 clics) y luego la segunda línea (2 clics).',
    keywords: 'cobb escoliosis columna vertebras cifosis ortopedia 4 puntos'
  },
  {
    id: 'tool-recist',
    title: 'RECIST 1.1 bidimensional perpendicular',
    category: 'Mediciones 2D',
    where: 'Barra superior → Especiales → RECIST',
    requiresStudy: true,
    summary: 'Traza el diámetro mayor de una lesión y calcula automáticamente el diámetro corto perpendicular.',
    useCase:
      'Seguimiento oncológico estandarizado de tumores y ganglios linfáticos (criterios RECIST 1.1 / OMS) comparando tamaño longitudinal y transversal.',
    howTo: 'Dibuja primero el eje largo de la lesión y luego ajusta la anchura perpendicular.',
    keywords: 'recist oncologia tumor ganglio seguimiento bidimensional eje largo corto'
  },
  {
    id: 'tool-roi-e',
    title: 'ROI (Elíptica, Rectangular, Circular y Poligonal) + Histograma',
    category: 'Mediciones 2D',
    where: 'Barra superior → ROI · Menú Herramientas',
    shortcut: 'O / U',
    requiresStudy: true,
    summary: 'Delimitación de área para calcular área en mm², perímetro, media HU, desviación estándar, mínimo, máximo e histograma.',
    useCase:
      'Imprescindible para caracterizar masas o colecciones: distinguir quiste simple (~0-20 HU) de lesión sólida o grasa negativa (-50 HU), medir esteatosis hepática o necrosis.',
    howTo: 'Elige Elip, Rect, Círc o Políg en la sub-barra y dibuja sobre la región de interés.',
    keywords: 'roi area densidad media hu desviacion estandar histograma quiste masa grasa'
  },
  {
    id: 'tool-probe',
    title: 'Sonda HU puntual',
    category: 'Mediciones 2D',
    where: 'Barra superior → Sonda · Menú Herramientas',
    shortcut: 'P',
    requiresStudy: true,
    summary: 'Fija marcadores puntuales con el valor exacto en Unidades Hounsfield (o SUV en PET) de un píxel.',
    useCase:
      'Para documentar puntos concretos de atenuación (ej. confirmar cálculo cálcico >400 HU, grasa, aire o líquido) sin dibujar un área completa.',
    howTo: 'Pulsa P y haz clic sobre el punto que deseas muestrear y etiquetar.',
    keywords: 'sonda hu punto pixel densidad hounsfield suv'
  },
  {
    id: 'tool-annotate',
    title: 'Anotaciones clínicas (Flecha, Texto, Marcador)',
    category: 'Mediciones 2D',
    where: 'Barra superior → Anotar · Menú Herramientas → Anotaciones clínicas',
    requiresStudy: true,
    summary: 'Inserta flechas señalando hallazgos, notas de texto o marcadores puntuales sobre los cortes.',
    useCase:
      'Ideal para señalar hallazgos clave antes de capturar imágenes para informe, sesión clínica o exportación DICOM/PDF.',
    howTo: 'Selecciona Flecha, Texto o Punto en la sub-barra y haz clic/arrastra sobre el corte.',
    keywords: 'anotar flecha texto etiqueta nota marcador señalar hallazgo'
  },
  {
    id: 'tool-magnifier',
    title: 'Lupa circular interactiva',
    category: 'Mediciones 2D',
    where: 'Barra superior → Especiales → Lupa circular',
    requiresStudy: true,
    summary: 'Muestra una lente de aumento (2× a 4×) bajo el cursor con retícula y lectura instantánea de HU/SUV.',
    useCase:
      'Para inspeccionar detalles milimétricos (microfracturas, disecciones intimal, calcificaciones finas o bordes tumorales) sin perder el contexto general de todo el corte.',
    howTo: 'Activa Lupa en Especiales, elige el aumento (2×–4×) y mueve el ratón sobre la imagen.',
    keywords: 'lupa aumento zoom local detalle reticulo microfractura'
  },
  {
    id: 'tool-shutter',
    title: 'Shutter PHI (ocultar texto quemado en píxeles)',
    category: 'Mediciones 2D',
    where: 'Barra superior → Especiales → Ocultar PHI (Shutter)',
    requiresStudy: true,
    summary: 'Dibuja cajas negras opacas sobre zonas de la imagen (en el corte actual o en toda la serie) para tapar datos grabados en los píxeles.',
    useCase:
      'Indispensable en radiografías digitalizadas, ecografías o capturas secundarias donde el nombre del paciente está "quemado" dentro de la imagen y necesitas anonimizarlo antes de exportar.',
    howTo: 'Activa Shutter PHI y arrastra un rectángulo sobre el texto quemado que quieras ocultar.',
    keywords: 'shutter ocultar phi texto quemado anonimizar tapar nombre privacidad'
  },
  {
    id: 'tool-calibrate',
    title: 'Calibración espacial manual (mm)',
    category: 'Mediciones 2D',
    where: 'Barra superior → Especiales → Calibrar escala',
    requiresStudy: true,
    summary: 'Recalibra la escala milímetro/píxel a partir de una referencia física conocida dibujada sobre la imagen.',
    useCase:
      'Útil cuando abres imágenes JPEG/PNG convertidas o DICOM sin PixelSpacing fiable pero que incluyen una regla impresa en pantalla.',
    howTo: 'Traza una línea sobre una distancia conocida (ej. la barra de 50 mm impresa) e introduce su valor real en mm.',
    keywords: 'calibrar escala pixel spacing regla conocida mm corregir medidas'
  },
  {
    id: 'copy-last-measure',
    title: 'Copiar y pegar mediciones entre cortes',
    category: 'Mediciones 2D',
    where: 'Edición → Copiar última regla / ROI · Pegar medición en corte activo',
    shortcut: 'Alt+C / Alt+V',
    requiresStudy: true,
    summary: 'Duplica la última regla o ROI en la misma posición sobre otro corte o serie.',
    useCase:
      'Ideal para medir exactamente la misma región anatómica en fase basal, arterial y venosa o comparar el mismo ROI en varios niveles.',
    howTo: 'Pulsa Alt+C tras crear una ROI/regla, cambia de corte y pulsa Alt+V.',
    keywords: 'copiar pegar medicion roi regla comparar fases cortes'
  },

  // ======= 4. 3D Y SEGMENTACIÓN =======
  {
    id: 'toggle-3d',
    title: 'Motor 3D volumétrico WebGL2 (bajo demanda)',
    category: '3D y Segmentación',
    where: 'Vista 3D → Activar/Apagar motor 3D · Distribuciones 2×2 + 3D / Solo 3D',
    shortcut: 'Ctrl+3',
    requiresStudy: true,
    summary: 'Enciende o apaga la reconstrucción tridimensional por GPU en tiempo real.',
    useCase:
      'Te permite visualizar la anatomía completa en 3D cuando la necesitas y apagar el motor cuando solo lees cortes 2D para ahorrar batería y memoria GPU.',
    howTo: 'Pulsa Ctrl+3 o elige el diseño 2×2 + 3D en la barra superior.',
    keywords: '3d volumetrico webgl gpu encender apagar reconstruccion'
  },
  {
    id: 'mode-3d',
    title: 'Modos 3D: VR sombreado, MIP, MinIP, AvgIP, Rayos X (DRR) e Iso-Superficie',
    category: '3D y Segmentación',
    where: 'Vista 3D → Modo de reconstrucción · Panel derecho',
    requiresStudy: true,
    summary: 'Cambia el algoritmo de renderizado volumétrico 3D según la estructura de interés.',
    useCase:
      '• VR: volumen realista con sombras y color.\n• MIP 3D: angiografía y hueso.\n• DRR: simula una radiografía convencional proyectada.\n• Iso-Superficie: muestra superficies sólidas nítidas por umbral HU.',
    howTo: 'Activa el 3D y cambia el modo en el menú Vista 3D o panel derecho.',
    keywords: 'vr mip minip drr rayos x isosuperficie modos 3d renderizado'
  },
  {
    id: 'preset-3d',
    title: 'Presets de tejidos 3D (Hueso, Angio, Vísceras, Pulmón, Vía aérea)',
    category: '3D y Segmentación',
    where: 'Vista 3D → Tejidos · Panel derecho',
    requiresStudy: true,
    summary: 'Aplica funciones de transferencia optimizadas para mostrar solo el tejido deseado en 3D.',
    useCase:
      'Con un clic pasas de ver el esqueleto (Hueso) a resaltar vasos con contraste (Angio), bronquios/tráquea (Vía aérea) o parénquima (Pulmón/Vísceras).',
    howTo: 'Elige el tejido en el panel derecho y ajusta Umbral/Opacidad si necesitas afinar.',
    keywords: 'tejidos 3d hueso angio visceras pulmon via aerea transparencia'
  },
  {
    id: 't3d-erase',
    title: 'Tijera 3D (Lazo: Cortar dentro / Dejar dentro)',
    category: '3D y Segmentación',
    where: 'Vista 3D → Tijera 3D · Cabecera del visor 3D',
    requiresStudy: true,
    summary: 'Dibuja un lazo a mano alzada sobre el 3D para eliminar todo lo que queda dentro o conservar solo esa zona.',
    useCase:
      'Muy útil para recortar costillas, hombro, mandíbula o artefactos que tapan un aneurisma o fractura compleja. Todo recorte se deshace con Ctrl+Z.',
    howTo: 'Elige "Cortar dentro" o "Dejar dentro" en la barra 3D y rodea la zona con el ratón.',
    keywords: 'tijera 3d lazo cortar recortar esculpir hueso deshacer ctrl+z'
  },
  {
    id: 't3d-table',
    title: 'Quitar mesa del tomógrafo',
    category: '3D y Segmentación',
    where: 'Vista 3D → Quitar mesa del tomógrafo · Cabecera 3D',
    requiresStudy: true,
    summary: 'Detecta y elimina automáticamente el tablero posterior de la camilla del escáner en la vista 3D.',
    useCase:
      'Limpia instantáneamente la reconstrucción 3D para que la mesa del tomógrafo no estorbe al rotar por detrás del paciente.',
    howTo: 'Haz clic en el botón "Quitar mesa" en la cabecera del visor 3D o menú Vista 3D.',
    keywords: 'quitar mesa camilla tomografo limpiar 3d'
  },
  {
    id: 'tool-segment',
    title: 'Aislar órgano / vaso (Segmentación 3D por clic) + Pincel/Borrador 2D',
    category: '3D y Segmentación',
    where: 'Barra superior → Aislar · Herramientas → Pincel/Borrador · Panel derecho',
    shortcut: 'S',
    requiresStudy: true,
    summary: 'Crea segmentos 3D coloreados haciendo clic sobre un tejido (crecimiento de regiones por HU) y permite retocarlos con pincel/borrador.',
    useCase:
      'Sirve para calcular el volumen real en ml de un órgano, tumor, hematoma o riñón, aislarlo en 3D o apagar la capa de hueso para ver solo vasos.',
    howTo: 'Pulsa S, elige el tipo de tejido en el panel derecho, haz clic dentro del órgano en un corte 2D y usa el icono del ojo para mostrar/ocultar.',
    keywords: 'segmentar aislar organo vaso volumen ml pincel borrador mascara hueso'
  },
  {
    id: 'clip-box-3d',
    title: 'Recorte cúbico (Clip Box) y Corte por plano MPR en 3D',
    category: '3D y Segmentación',
    where: 'Panel derecho → Recorte 3D · Cabecera 3D',
    requiresStudy: true,
    summary: 'Corta el volumen 3D por caras (X/Y/Z) o directamente siguiendo los planos Axial, Coronal, Sagital u Octante.',
    useCase:
      'Permite abrir el volumen 3D como un "corte anatómico" y mirar el interior del cráneo, tórax o pelvis conservando contexto tridimensional.',
    howTo: 'Activa el corte MPR desde la cabecera 3D o ajusta los sliders del Clip Box en el panel derecho.',
    keywords: 'clip box recorte plano octante interior 3d cortar'
  },

  // ======= 5. CLÍNICA E IA LOCAL =======
  {
    id: 'layout-compare',
    title: 'Comparación de estudios (Previo vs Actual) y tabla de deltas',
    category: 'Clínica e IA',
    where: 'Clínica → Comparación de estudios…',
    requiresStudy: true,
    summary: 'Muestra dos series lado a lado con navegación sincronizada y registro de cambios de tamaño (mm / ml).',
    useCase:
      'Para evaluar evolución temporal entre un estudio previo y el actual (crecimiento o respuesta de nódulos, derrames o masas).',
    howTo: 'Usa Clínica → Añadir estudio previo para comparar y activa la vista Comparación.',
    keywords: 'comparar previo actual seguimiento delta evolucion lado a lado'
  },
  {
    id: 'layout-fusion',
    title: 'Fusión y Registro rígido 3D (CT / MR / PET)',
    category: 'Clínica e IA',
    where: 'Clínica → Fusión y registro rígido 3D…',
    requiresStudy: true,
    summary: 'Superpone dos series con ajuste manual (traslación/rotación 6-DOF) o alineación automática (LPS y optimización NCC), modo diferencia y parpadeo.',
    useCase:
      'Imprescindible para combinar anatomía TC con actividad metabólica PET o secuencias RM (T1/T2/DWI) en un mismo plano.',
    howTo: 'Carga un estudio multiserie, abre Fusión, elige la serie móvil y ajusta opacidad o ejecuta Auto-Alinear.',
    keywords: 'fusion pet ct mr registro rigido superponer alinear ncc lps'
  },
  {
    id: 'adv-3d',
    title: 'Herramientas 3D avanzadas: CPR/Centerline, Quitar hueso Angio y Malla OBJ',
    category: 'Clínica e IA',
    where: 'Clínica → Herramientas 3D avanzadas…',
    requiresStudy: true,
    summary: 'Reconstrucción planar curva vascular (CPR), análisis de luz y porcentaje de estenosis, sustracción ósea para angio-TC y exportación de malla 3D (.obj / .stl).',
    useCase:
      '• CPR: endereza vasos curvos (aorta, carótida, coronarias) y calcula estenosis %.\n• Quitar hueso Angio: suprime vértebras y cráneo para ver arterias limpias.\n• Malla OBJ: exporta modelos 3D para impresión 3D o planificación quirúrgica.',
    howTo: 'Abre Clínica → Herramientas 3D avanzadas, marca puntos semilla en el vaso para CPR o genera la malla del segmento.',
    keywords: 'cpr centerline vascular estenosis aorta angio quitar hueso malla obj stl impresion 3d'
  },
  {
    id: 'ai-quant',
    title: 'Cuantificación local determinista: Score Agatston y Radiómica 3D',
    category: 'Clínica e IA',
    where: 'Clínica → Cuantificación e IA determinista…',
    requiresStudy: true,
    summary: 'Calcula localmente el Score de calcio coronario/vascular Agatston (>130 HU) y estadísticas radiómicas de primer orden (percentiles, asimetría, curtosis, entropía).',
    useCase:
      'Apoyo cuantitativo reproducible y 100% local (sin enviar datos a la nube) para cuantificar carga cálcica o textura de un segmento.',
    howTo: 'Abre el módulo, ajusta el umbral (130 HU por defecto para Agatston) o selecciona un segmento para Radiómica.',
    keywords: 'ia cuantificacion agatston calcio coronario radiomica entropia estadistica'
  },
  {
    id: 'petsuv-cmd',
    title: 'Calculadora PET SUV (SUVbw con decaimiento)',
    category: 'Clínica e IA',
    where: 'Herramientas → Calculadora PET SUV…',
    requiresStudy: true,
    summary: 'Lee parámetros radiofarmacéuticos DICOM (peso, dosis inyectada, vida media, tiempos) o permite ajustarlos para convertir valores a SUVbw.',
    useCase:
      'Indispensable en estudios PET/TC para valorar la avidez metabólica real de una lesión (SUVmáx / SUVmedio).',
    howTo: 'Abre Herramientas → Calculadora PET SUV para verificar o corregir peso del paciente y dosis inyectada.',
    keywords: 'pet suv suvbw medicina nuclear decaimiento dosis radiofarmaco'
  },
  {
    id: 'kos-cmd',
    title: 'Imágenes clave (Key Object Selection / KOS)',
    category: 'Clínica e IA',
    where: 'Herramientas → Imágenes clave (DICOM KOS)…',
    requiresStudy: true,
    summary: 'Marca cortes y ventanas concretas como "imágenes clave" con nota clínica para revisarlas o exportarlas en conjunto.',
    useCase:
      'Permite reunir rápidamente los 3–5 cortes representativos de un estudio largo para presentarlos en comité o exportarlos como KOS.',
    howTo: 'Sitúate en el corte deseado, pulsa la estrella o abre Imágenes clave para añadir notas.',
    keywords: 'kos imagenes clave marcadores favoritos presentacion'
  },
  {
    id: 'cine4d-cmd',
    title: 'Reproducción 4D / Multifase sincronizada',
    category: 'Clínica e IA',
    where: 'Herramientas → Cine 4D / Multifase sincronizado…',
    requiresStudy: true,
    summary: 'Alterna en bucle temporal entre múltiples fases/series cargadas manteniendo la misma posición espacial.',
    useCase:
      'Útil en estudios dinámicos trifásicos hepáticos/renales o cardíacos para observar cómo entra y lava el contraste a través del tiempo.',
    howTo: 'Carga un estudio con 2 o más series/fases y abre Cine 4D para controlar la velocidad.',
    keywords: '4d multifase dinamico contraste lavado fases hepatico cardiaco'
  },

  // ======= 6. VENTANAS Y MULTIMONITOR =======
  {
    id: 'new-study-win-cmd',
    title: 'Múltiples estudios en pestañas, mosaico 1×2, 2×2 o ventanas flotantes',
    category: 'Ventanas',
    where: 'Barra de estudios superior · Menú Ventanas',
    summary: 'Mantén varios estudios abiertos a la vez y organízalos como pestañas, cuadrícula lado a lado (1×2 / 2×2) o subventanas flotantes MDI.',
    useCase:
      'Para trabajar con varios pacientes a la vez o comparar directamente hasta 4 estudios dentro de la misma pantalla con scroll sincronizado opcional.',
    howTo: 'Abre otro estudio normalmente o desde "+ Nuevo estudio", y cambia el modo (Pestaña, 1×2, 2×2, Ventanas) arriba a la derecha.',
    keywords: 'multiples estudios pestanas mosaico 1x2 2x2 flotantes mdi comparar sync'
  },
  {
    id: 'win-detach-view',
    title: 'Sacar vista o estudio fuera de la app (Multi-monitor)',
    category: 'Ventanas',
    where: 'Icono ↗ en cabecera de cada vista · Barra superior → Sacar · Menú Ventanas',
    requiresStudy: true,
    summary: 'Abre cualquier plano (Axial, Coronal, Sagital, 3D) o estudio en una ventana independiente fuera de la ventana principal, sincronizada en vivo.',
    useCase:
      'Pensado para estaciones con 2 o más monitores: puedes dejar el 3D o el corte Axial en una pantalla grande y las demás vistas/controles en otra. Desde la barra "Externas (N)" puedes traer cualquiera al frente.',
    howTo: 'Pulsa el icono ↗ en la cabecera de la vista deseada o en Menú Ventanas → Sacar vista.',
    keywords: 'sacar vista ventana independiente externa multimonitor desacoplar popup'
  },
  {
    id: 'fullscreen',
    title: 'Pantalla completa (ventana principal o vista individual)',
    category: 'Ventanas',
    where: 'Icono Pantalla completa en cada vista · Menú Ver / Ventanas',
    shortcut: 'F11',
    summary: 'Lleva toda la app, el área de trabajo o una sola vista/estudio a pantalla completa sin distracciones.',
    useCase:
      'Maximiza el detalle diagnóstico aprovechando el 100% del monitor sobre un único corte o reconstrucción 3D.',
    howTo: 'Pulsa F11 para pantalla completa general o el botón de pantalla completa en la cabecera de la vista (Esc para salir).',
    keywords: 'pantalla completa fullscreen maximizar f11 esc detalle'
  },
  {
    id: 'toggle-focus',
    title: 'Modo visor protagonista (ocultar paneles laterales)',
    category: 'Ventanas',
    where: 'Ver → Modo visor protagonista · Botones laterales',
    shortcut: 'F',
    summary: 'Oculta simultáneamente el panel izquierdo y derecho dejando todo el espacio a las imágenes dentro de la ventana.',
    useCase:
      'Ideal en pantallas portátiles cuando ya configuraste la ventana y quieres el máximo espacio para leer cortes.',
    howTo: 'Pulsa F (o Ctrl+B / Ctrl+J para ocultar cada panel por separado).',
    keywords: 'ocultar paneles foco protagonista espacio pantalla portatil ctrl+b ctrl+j'
  },

  // ======= 7. EXPORTACIÓN Y SEGURIDAD =======
  {
    id: 'export-report',
    title: 'Informe estructurado PDF y exportación clínica (SEG, SR, RTSTRUCT, GSPS, SC)',
    category: 'Exportación y Seguridad',
    where: 'Archivo → Exportar informe… · Clínica → Informe estructurado',
    shortcut: 'Ctrl+E',
    requiresStudy: true,
    summary: 'Redacta un informe radiológico con plantillas e inserción automática de mediciones, capturas y exportación a PDF, DICOM estándar, Vídeo WebM, CSV y JSON.',
    useCase:
      'Genera entregables clínicos completos listos para el paciente o para archivar en otro sistema compatible con DICOM.',
    howTo: 'Pulsa Ctrl+E, redacta o elige plantilla en Informe, captura vistas si deseas y exporta en el formato elegido.',
    keywords: 'exportar informe pdf dicom seg sr rtstruct gsps sc video csv json reporte'
  },
  {
    id: 'save-png',
    title: 'Guardar PNG instantáneo de la vista activa',
    category: 'Exportación y Seguridad',
    where: 'Archivo → Guardar PNG de vista activa',
    shortcut: 'Ctrl+S',
    requiresStudy: true,
    summary: 'Descarga una imagen PNG limpia de alta resolución de la vista 2D o 3D seleccionada.',
    useCase:
      'Rápido para insertar una imagen puntual en una presentación clínica o historia electrónica.',
    howTo: 'Haz clic sobre la vista deseada y pulsa Ctrl+S.',
    keywords: 'png captura imagen foto guardar descarga rapida'
  },
  {
    id: 'export-zip-dicomdir',
    title: 'Exportar estudio completo (.zip + DICOMDIR anonimizado)',
    category: 'Exportación y Seguridad',
    where: 'Archivo → Exportar estudio completo (.zip + DICOMDIR)…',
    requiresStudy: true,
    summary: 'Empaqueta todas las series en un archivo .zip con directorio DICOMDIR estándar y anonimización opcional de etiquetas de paciente.',
    useCase:
      'Perfecto para entregar estudios por correo/USB a otro colega o para casos docentes/investigación sin exponer datos identificativos.',
    howTo: 'Abre Archivo → Exportar estudio completo, marca las opciones de anonimización y genera el ZIP.',
    keywords: 'zip dicomdir exportar estudio completo compartir usb docente anonimizado'
  },
  {
    id: 'dicom-tags',
    title: 'Inspector de metadatos DICOM',
    category: 'Exportación y Seguridad',
    where: 'Archivo → Metadatos DICOM…',
    shortcut: 'Ctrl+I',
    requiresStudy: true,
    summary: 'Muestra la tabla completa de etiquetas DICOM (Tag, VR, nombre y valor) con buscador.',
    useCase:
      'Para verificar parámetros técnicos reales de adquisición: kVp, mAs, grosor de corte, fabricante, fecha/hora, UIDs o Transfer Syntax.',
    howTo: 'Pulsa Ctrl+I y escribe cualquier palabra clave (ej. "Slice", "kVp", "Patient").',
    keywords: 'metadatos tags dicom cabecera tecnica kvp mas slice thickness uid'
  },
  {
    id: 'clinic-anon',
    title: 'Anonimizar datos del paciente en pantalla (PHI)',
    category: 'Exportación y Seguridad',
    where: 'Clínica → Anonimizar datos del paciente (PHI)',
    summary: 'Oculta en la interfaz el nombre, ID y datos identificativos del paciente.',
    useCase:
      'Úsalo al compartir pantalla en sesiones docentes, capturas o demostraciones para proteger la privacidad del paciente.',
    howTo: 'Actívalo desde el menú Clínica; puedes combinarlo con la herramienta Shutter PHI si la imagen trae texto quemado.',
    keywords: 'anonimizar phi ocultar nombre paciente privacidad docencia'
  },
  {
    id: 'lock-now',
    title: 'Bloquear sesión (ocultar pantalla clínica)',
    category: 'Exportación y Seguridad',
    where: 'Archivo → Bloquear sesión · Opciones → Seguridad',
    requiresStudy: true,
    summary: 'Cubre inmediatamente el visor con pantalla de bloqueo por inactividad o botón manual sin cerrar el estudio.',
    useCase:
      'Protege la confidencialidad del estudio si te levantas de tu estación de trabajo.',
    howTo: 'Activa el bloqueo manual en Archivo o configura los minutos de auto-bloqueo en Seguridad.',
    keywords: 'bloquear sesion pantalla bloqueo privacidad inactividad'
  },
  {
    id: 'security-hub',
    title: 'Centro de Seguridad (cifrado AES-GCM, roles e idioma ES/EN)',
    category: 'Exportación y Seguridad',
    where: 'Opciones → Seguridad, cifrado, roles e idioma…',
    summary: 'Configura bóveda cifrada AES-GCM 256 para la biblioteca local, perfiles de rol local (Visor/Informador/Admin) y cambio rápido de idioma Español/Inglés.',
    useCase:
      'Refuerza el cumplimiento de privacidad local cuando varios usuarios comparten la PC.',
    howTo: 'Abre Opciones → Seguridad y activa la contraseña de bóveda si deseas cifrar estudios guardados.',
    keywords: 'seguridad cifrado aes password rol admin idioma ingles espanol'
  },
  {
    id: 'hanging-protocols',
    title: 'Hanging Protocols automáticos',
    category: 'Exportación y Seguridad',
    where: 'Opciones → Hanging Protocols automáticos…',
    summary: 'Reglas automáticas que eligen distribución (MPR, 3D, Fusión), ventana HU y mapa de color al abrir un estudio según su modalidad o descripción.',
    useCase:
      'Por ejemplo, abrir automáticamente todo "Angio-TC" con 3D en preset Angio o los estudios de "Tórax" en ventana Pulmón sin tocar nada.',
    howTo: 'Crea o edita reglas por modalidad/texto en Opciones → Hanging Protocols.',
    keywords: 'hanging protocols reglas automatico abrir estudio distribucion ventana'
  },
  {
    id: 'shortcuts-cfg',
    title: 'Configurar atajos de teclado y opciones visuales',
    category: 'Exportación y Seguridad',
    where: 'Opciones → Preferencias / Configurar atajos de teclado…',
    shortcut: 'Ctrl+,',
    summary: 'Personaliza teclas rápidas, presets W/L propios, DPI del monitor, overlays y límites de rendimiento 3D.',
    useCase:
      'Adapta el visor a tus costumbres de trabajo de estación PACS habitual.',
    howTo: 'Pulsa Ctrl+, para abrir Preferencias o accede a Configuración de atajos en Opciones.',
    keywords: 'atajos teclado configurar preferencias dpi rendimiento presets'
  },
  {
    id: 'diag-perf',
    title: 'Métricas de rendimiento y matriz de códecs DICOM',
    category: 'Exportación y Seguridad',
    where: 'Opciones → Métricas de rendimiento y matriz de códecs…',
    summary: 'Muestra los tiempos reales de carga/reconstrucción/3D y qué Transfer Syntaxes (JPEG 2000, JPEG-LS, RLE, etc.) están soportadas.',
    useCase:
      'Diagnóstico técnico para comprobar compatibilidad cuando un estudio comprimido tarda más o usa un códec concreto.',
    howTo: 'Abre Opciones → Métricas de rendimiento y códecs.',
    keywords: 'diagnostico rendimiento tiempos codecs jpeg 2000 jpeg-ls transfer syntax'
  }
];
