import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

export type Locale = 'es' | 'en';

export interface TranslationDict {
  appTitle: string;
  brandSubtitle: string;
  navMap: string;
  navUicn: string;
  navGenetics: string;
  navThreats: string;
  navMethods: string;
  navHome: string;
  newGlobalSpeciesTooltip: string;
  toggleToLight: string;
  toggleToDark: string;
  paramsAndData: string;
  exportGpkg: string;
  generatingGpkg: string;
  backToMap: string;
  lightShort: string;
  darkShort: string;
  // Species panel & search
  searchPlaceholder: string;
  speciesBadge: string;
  siteBadge: string;
  presetGroupLabel: string;
  customSpeciesOption: string;
  customSpeciesModalTitle: string;
  customSpeciesModalSub: string;
  scientificNameLabel: string;
  scientificNamePlaceholder: string;
  commonNameLabel: string;
  commonNamePlaceholder: string;
  sourceModeLabel: string;
  sourceModeGbifCsv: string;
  sourceModeGbifOnly: string;
  sourceModeCsvOnly: string;
  countriesFilterLabel: string;
  countriesPlaceholder: string;
  yearRangeLabel: string;
  maxRecordsLabel: string;
  applyCustomSpecies: string;
  cancel: string;
  overviewBrandTitle: string;
  overviewBrandTitleGlobal: string;
  overviewDiagnostic: string;
  summaryPill: string;
  rceChileLabel: string;
  iucnGlobalLabel: string;
  eooTerrestrial: string;
  eooIucnMcp: string;
  nativeRateR: string;
  sitesBelow30: string;
  ofLocalities: string;
  pending: string;
  aooLabel: string;
  floraLabel: string;
  updateAnalysis: string;
  processingWasm: string;
  // Parameters popover
  paramsSub: string;
  normativeScale: string;
  spatialGridGbif: string;
  maxUncertainty: string;
  aooGridSteps: string;
  landscapeBuffer: string;
  hexRadius: string;
  maxFloraGbif: string;
  includeCsvInUicn: string;
  dropMissingUnc: string;
  filterOutliersMad: string;
  applyPresetEnvelopes: string;
  queryCompanionFlora: string;
  rasterAndThreatsSection: string;
  legendProfileLabel: string;
  editCustomLegend: string;
  useCog30m: string;
  localLulcTif: string;
  localFireTif: string;
  externalCogUrl: string;
  externalCogHint: string;
  rasterYearsLabel: string;
  hansenCanopyLabel: string;
  customLocalitiesSection: string;
  uploadCustomCsv: string;
  csvLoaded: string;
  restoreCourseLocs: string;
  applyAndRun: string;
  // Map controls
  zoomIn: string;
  zoomOut: string;
  fitExtent: string;
  layersAndBasemap: string;
  basemapLabel: string;
  basemapDark: string;
  basemapTopo: string;
  basemapLight: string;
  basemapSat: string;
  regionalScopeLabel: string;
  scopeSpeciesRegions: string;
  scopeCentroSur: string;
  threatsLayersTitle: string;
  layerFire: string;
  layerLossBn: string;
  layerPlantations: string;
  layerAgroUrb: string;
  layerFullLulc: string;
  iucnLayersTitle: string;
  layerEoo: string;
  layerAoo: string;
  layerBuffers: string;
  layerOccurrences: string;
  layerBiodiversity: string;
  layerLocalities: string;
  layerAncestry: string;
  layerIdwAncestry: string;
  below30Short: string;
  above30Short: string;
  activeSite: string;
  // Locality detail card
  nativeForest: string;
  plantations: string;
  annualRateR: string;
  actions: string;
  viewThreats: string;
  openGenetics: string;
  exportThreatsCsv: string;
  landscapeProfile: string;
  bayesianAncestry: string;
  tabUse: string;
  tabGen: string;
  dominantCluster: string;
  individualsEntropy: string;
  burnedArea: string;
  replacementBnPf: string;
  coordinatesLabel: string;
  mainDriver: string;
  fireRecurrence: string;
  noFireRecord: string;
  events: string;
  subcriterionB: string;
  supported: string;
  evaluated: string;
  siteCounter: string;
  noDataShort: string;
  // Headers secondary views
  tabTitleUicn: string;
  tabTitleGenetics: string;
  tabTitleThreats: string;
  tabTitleMethods: string;
  // UICN & Flora tab
  gbifCardTitle: string;
  manifestJsonBtn: string;
  bibtexBtn: string;
  truncationWarn: string;
  gbifTaxon: string;
  rawVsFinal: string;
  cleaningBreakdown: string;
  noUncVsOutliers: string;
  eooOfficialIucn: string;
  eooRegionalTerr: string;
  aooOptVsFixed: string;
  locationsVsSubpops: string;
  prelimCriterionB: string;
  aooComplementary1km: string;
  floraCardTitle: string;
  hexTotals: string;
  recordsDedupSpecies: string;
  hillEffective: string;
  shannonPielou: string;
  simpsonDiv: string;
  chaoJostCov: string;
  floraNote: string;
  topHexTitle: string;
  // Genetics tab
  bayesianTitle: string;
  bayesianDesc: string;
  loadCourseData: string;
  uploadGenetics: string;
  activeFile: string;
  missingLabel: string;
  kMin: string;
  kMax: string;
  repsPerK: string;
  burnin: string;
  mcmcIters: string;
  alleleModel: string;
  modelCorr: string;
  modelIndep: string;
  locpriorLabel: string;
  runMcmcBtn: string;
  fastEmBtn: string;
  cancelRun: string;
  diversityTitle: string;
  showFstMatrix: string;
  hideFstMatrix: string;
  fstMatrixTitle: string;
  populationCol: string;
  privateAllelesCol: string;
  hweSigCol: string;
  consensusTitle: string;
  activeK: string;
  puechmailleTitle: string;
  convergenceModesTitle: string;
  traceTitle: string;
  evannoTableTitle: string;
  k2ConundrumTitle: string;
  k2ConundrumDesc: string;
  switchToPuechmaille: string;
  idwToggleLabel: string;
  idwRadiusLabel: string;
  idwPowerLabel: string;
  idwClipEooLabel: string;
  idwCautionNote: string;
  classificationCol: string;
  pureState: string;
  admixedState: string;
  // Threats tab
  threatsTitle: string;
  noRasterTitle: string;
  noRasterDesc: string;
  openParamsBtn: string;
  // Figures
  figGenTitle: string;
  figGenSub: string;
  figGenPanelA: string;
  figGenPanelB: string;
  figGenPanelC: string;
  figGenMeanLn: string;
  figGenDeltaK: string;
  figGenKAxis: string;
  figGenQAxis: string;
  fig12ATitle: string;
  fig12APanelA: string;
  fig12APanelB: string;
  fig12APanelC: string;
  fig12BTitle: string;
  fig12CTitle: string;
  // Land cover group labels (6 canonical)
  grpBn: string;
  grpPf: string;
  grpMat: string;
  grpAgro: string;
  grpInfra: string;
  grpOtras: string;
}

const ES: TranslationDict = {
  appTitle: 'BYC-2026 | Plataforma de Conservación Espacial y Genética del Paisaje',
  brandSubtitle: 'UICN v16 · Biodiversidad · Genética Bayesiana · Cobertura Satelital',
  navMap: 'Mapa geoespacial',
  navUicn: 'UICN y Flora',
  navGenetics: 'Genética Bayesiana (WASM)',
  navThreats: 'Amenazas y Cobertura',
  navMethods: 'Metodología y Referencias',
  navHome: 'Inicio (Mapa interactivo)',
  newGlobalSpeciesTooltip: 'Buscar o cargar cualquier especie global (GBIF / CSV)',
  toggleToLight: 'Cambiar a modo claro',
  toggleToDark: 'Cambiar a modo oscuro',
  paramsAndData: 'Parámetros espaciales y archivos',
  exportGpkg: 'Exportar .gpkg',
  generatingGpkg: 'Generando...',
  backToMap: 'Volver al mapa',
  lightShort: 'Claro',
  darkShort: 'Oscuro',
  searchPlaceholder: 'Buscar especies, localidades o regiones...',
  speciesBadge: 'Especie',
  siteBadge: 'Sitio',
  presetGroupLabel: 'Casos de estudio (Chile)',
  customSpeciesOption: '+ Otra especie (GBIF / CSV global)...',
  customSpeciesModalTitle: 'Analizar cualquier especie (GBIF / CSV global)',
  customSpeciesModalSub: 'Resuelve cualquier taxón mediante GBIF Backbone o ejecuta en modo estrictamente offline desde tu propio CSV.',
  scientificNameLabel: 'Nombre científico (GBIF Backbone)',
  scientificNamePlaceholder: 'Ej. Euterpe edulis, Ambystoma bishopi, Abies cilicica...',
  commonNameLabel: 'Nombre común / etiqueta (opcional)',
  commonNamePlaceholder: 'Ej. Palma juçara',
  sourceModeLabel: 'Fuente de ocurrencias',
  sourceModeGbifCsv: 'GBIF + CSV local',
  sourceModeGbifOnly: 'Solo GBIF',
  sourceModeCsvOnly: 'Solo CSV local (estricto offline, 0 peticiones)',
  countriesFilterLabel: 'Filtro de países ISO-2 (vacío = Global)',
  countriesPlaceholder: 'Vacío = Global (ej. BR, US, ES, CL,AR)',
  yearRangeLabel: 'Rango de años GBIF (opcional)',
  maxRecordsLabel: 'Tope registros por consulta GBIF',
  applyCustomSpecies: 'Cargar y analizar especie',
  cancel: 'Cancelar',
  overviewBrandTitle: 'Biodiversidad Chile',
  overviewBrandTitleGlobal: 'Conservación Global',
  overviewDiagnostic: 'Diagnóstico',
  summaryPill: 'Resumen',
  rceChileLabel: 'RCE Chile (MMA)',
  iucnGlobalLabel: 'UICN Global',
  eooTerrestrial: 'EOO terrestre',
  eooIucnMcp: 'EOO UICN (MCP)',
  nativeRateR: 'Tasa hábt. (r)',
  sitesBelow30: 'Sitios bajo umbral 30 %',
  ofLocalities: 'de {n} localidades',
  pending: 'pendiente',
  aooLabel: 'AOO 2×2 km',
  floraLabel: 'Flora (H’)',
  updateAnalysis: 'Actualizar análisis',
  processingWasm: 'Procesando en Rust/WASM...',
  paramsSub: 'Configuración espacial Rust/WASM',
  normativeScale: 'Escala normativa',
  spatialGridGbif: 'Malla espacial y GBIF',
  maxUncertainty: 'Incertidumbre máx. (m)',
  aooGridSteps: 'Pasos grilla AOO',
  landscapeBuffer: 'Buffer paisaje (m)',
  hexRadius: 'Radio hexágono (m)',
  maxFloraGbif: 'Tope flora GBIF',
  includeCsvInUicn: 'Incluir localidades CSV en EOO/AOO',
  dropMissingUnc: 'Descartar GBIF sin incertidumbre',
  filterOutliersMad: 'Filtrar outliers geográficos (5×MAD)',
  applyPresetEnvelopes: 'Aplicar envolventes nativas (presets Chile)',
  queryCompanionFlora: 'Consultar flora vascular acompañante (GBIF)',
  rasterAndThreatsSection: 'Cobertura del suelo y amenazas (COG / GeoTIFF)',
  legendProfileLabel: 'Perfil de leyenda satelital',
  editCustomLegend: 'Editar códigos de clase (LUT)',
  useCog30m: 'Usar COG 30 m precargado (presets Chile)',
  localLulcTif: 'GeoTIFF LULC o Hansen local (.tif, EPSG:4326)',
  localFireTif: 'GeoTIFF Fuego local opcional (.tif)',
  externalCogUrl: 'URL externa de COG (.tif con CORS, opcional)',
  externalCogHint: 'Requiere servidor con CORS habilitado; si falla, sube el archivo .tif local.',
  rasterYearsLabel: 'Años de las bandas (separados por coma)',
  hansenCanopyLabel: 'Umbral dosel Hansen 2000 (%)',
  customLocalitiesSection: 'Localidades u ocurrencias propias (CSV)',
  uploadCustomCsv: 'Cargar CSV de coordenadas',
  csvLoaded: 'CSV cargado ({n} sitios)',
  restoreCourseLocs: 'Restaurar localidades del curso',
  applyAndRun: 'Aplicar y ejecutar análisis',
  zoomIn: 'Acercar',
  zoomOut: 'Alejar',
  fitExtent: 'Centrar extensión de la especie',
  layersAndBasemap: 'Capas y mapa base',
  basemapLabel: 'Mapa base',
  basemapDark: 'Oscuro',
  basemapTopo: 'Topo',
  basemapLight: 'Claro',
  basemapSat: 'Satélite',
  regionalScopeLabel: 'Cobertura regional de amenazas',
  scopeSpeciesRegions: 'Regiones especie',
  scopeCentroSur: 'Centro-Sur (6 reg.)',
  threatsLayersTitle: 'Amenazas satelitales (ráster)',
  layerFire: 'Incendios (frecuencia)',
  layerLossBn: 'Pérdida de bosque / hábitat nativo',
  layerPlantations: 'Plantaciones forestales',
  layerAgroUrb: 'Presión agro / urbana',
  layerFullLulc: 'Cobertura completa final',
  iucnLayersTitle: 'Capas UICN / Biodiversidad',
  layerEoo: 'Contorno EOO (B1)',
  layerAoo: 'Celdas AOO 2×2 km (B2)',
  layerBuffers: 'Buffers paisaje (tasa r)',
  layerOccurrences: 'Ocurrencias GBIF + CSV',
  layerBiodiversity: 'Hexágonos flora (Shannon)',
  layerLocalities: 'Localidades de muestreo',
  layerAncestry: 'Ancestría genética',
  layerIdwAncestry: 'Interpolación IDW ancestría (exploratoria)',
  below30Short: 'Bajo 30 %',
  above30Short: 'Sobre 30 %',
  activeSite: 'Sitio activo',
  nativeForest: 'Hábitat nativo',
  plantations: 'Plantaciones',
  annualRateR: 'Tasa anual r',
  actions: 'Acciones',
  viewThreats: 'Ver análisis de amenazas',
  openGenetics: 'Abrir módulo Genética',
  exportThreatsCsv: 'Exportar CSV amenazas',
  landscapeProfile: 'Perfil del Paisaje',
  bayesianAncestry: 'Ancestría Bayesiana',
  tabUse: 'Uso',
  tabGen: 'Gen',
  dominantCluster: 'Clúster dominante',
  individualsEntropy: 'Individuos / Entropía H',
  burnedArea: 'Área quemada',
  replacementBnPf: 'Reemplazo a plantaciones',
  coordinatesLabel: 'Coordenadas',
  mainDriver: 'Vector principal',
  fireRecurrence: 'Recurrencia fuego',
  noFireRecord: 'Sin registro',
  events: 'eventos',
  subcriterionB: 'Subcriterio B(b)(iii)',
  supported: 'Respaldado',
  evaluated: 'Evaluado',
  siteCounter: 'Sitio',
  noDataShort: 's/d',
  tabTitleUicn: 'Evaluación UICN v16 y Flora Vascular',
  tabTitleGenetics: 'Inferencia Bayesiana y Estructura Genética',
  tabTitleThreats: 'Amenazas de Uso del Suelo, Cobertura y Fuego',
  tabTitleMethods: 'Marco Metodológico, Reproducibilidad (FAIR) y Referencias',
  gbifCardTitle: 'Curaduría GBIF (CoordinateCleaner) y Criterio B (UICN v16)',
  manifestJsonBtn: 'Manifiesto JSON',
  bibtexBtn: 'Citas BibTeX (.bib)',
  truncationWarn: 'Aviso de truncamiento GBIF: la API reporta {total} registros y se descargaron {raw}.',
  gbifTaxon: 'Taxón GBIF Backbone',
  rawVsFinal: 'Registros brutos / únicos finales',
  cleaningBreakdown: 'Limpieza (ceros / inst. / incert. / env.)',
  noUncVsOutliers: 'Sin incert. retenidos / Outliers MAD',
  eooOfficialIucn: 'EOO oficial UICN v16 (MCP sin recorte)',
  eooRegionalTerr: 'EOO terrestre recortado (LAEA)',
  aooOptVsFixed: 'AOO 2×2 km (óptimo vs origen 0,0)',
  locationsVsSubpops: 'Localidades est. (10×10 km) / Subpob. (MST)',
  prelimCriterionB: 'Evaluación preliminar Criterio B',
  aooComplementary1km: 'AOO complementario 1×1 km',
  floraCardTitle: 'Completitud de Inventario y Diversidad Registrada (GBIF)',
  hexTotals: 'Hexágonos totales / datos / confiables (N≥15)',
  recordsDedupSpecies: 'Registros deduplicados / Especies (q=0)',
  hillEffective: 'Números de Hill efectivos (q=1 / q=2)',
  shannonPielou: 'Shannon (H’) / Pielou (J’)',
  simpsonDiv: 'Diversidad de Simpson (1 − D)',
  chaoJostCov: 'Cobertura muestral Chao–Jost (C)',
  floraNote: 'Los registros GBIF se deduplican por especie y fecha dentro de cada hexágono para mitigar sesgos de esfuerzo oportunista; interpretar junto con la cobertura muestral C de Chao & Jost (2012).',
  topHexTitle: 'Top hexágonos de flora acompañante (ordenados por esfuerzo muestral N)',
  bayesianTitle: 'Motor Bayesiano de Estructura Poblacional (Rust / WebAssembly)',
  bayesianDesc: 'Ejecuta el modelo de mezcla bayesiano con frecuencias alélicas correlacionadas o independientes (Pritchard et al., 2000; Falush et al., 2003) y prior geográfico opcional LOCPRIOR (Hubisz et al., 2009) directamente en el navegador mediante Web Workers paralelos. Acepta GenAlEx (.xlsx/.csv), STRUCTURE (.str/.txt, SSR y SNPs 0/1), Genepop (.gen), VCF (.vcf) y Results.zip.',
  loadCourseData: 'Cargar datos del curso',
  uploadGenetics: 'Subir .xlsx / .csv / .str / .gen / .vcf / .zip',
  activeFile: 'Archivo activo',
  missingLabel: 'Faltantes',
  kMin: 'K mínimo',
  kMax: 'K máximo',
  repsPerK: 'Réplicas / K',
  burnin: 'Burn-in MCMC',
  mcmcIters: 'Iteraciones MCMC',
  alleleModel: 'Modelo alélico',
  modelCorr: 'Correlacionado (Falush 2003)',
  modelIndep: 'Independiente (Pritchard 2000)',
  locpriorLabel: 'Usar modelo LOCPRIOR (Hubisz et al., 2009; estructura débil)',
  runMcmcBtn: 'Ejecutar MCMC Bayesiano',
  fastEmBtn: 'Vista rápida EM',
  cancelRun: 'Cancelar',
  diversityTitle: 'Diversidad Genética Poblacional (Weir & Cockerham, Rarefacción Ar y HWE)',
  showFstMatrix: 'Ver matriz Fst pareado',
  hideFstMatrix: 'Ocultar matriz Fst',
  fstMatrixTitle: 'Matriz de diferenciación genética pareada',
  populationCol: 'Población',
  privateAllelesCol: 'Priv.',
  hweSigCol: 'HWE sig.',
  consensusTitle: 'Consenso Bayesiano, Selección de K y Convergencia MCMC',
  activeK: 'K activo:',
  puechmailleTitle: 'Estimadores supervisados de Puechmaille (2016) y prueba K = 1',
  convergenceModesTitle: 'Convergencia MCMC (Gelman-Rubin / ESS) y Multimodalidad',
  traceTitle: 'Traza de convergencia log-verosimilitud ln P(D | Q, P), mejor réplica',
  evannoTableTitle: 'Tabla numérica de Evanno (2005) y Pritchard P(K|D) por valor de K',
  k2ConundrumTitle: 'Efecto jerárquico K = 2 en Evanno ΔK (Janes et al., 2017)',
  k2ConundrumDesc: 'Evanno ΔK tiende a señalar la división jerárquica más profunda (K = 2) cuando el salto inicial de LnP(D) es grande y estable. Los estimadores supervisados de Puechmaille (2016) detectan subestructura más fina en K = {kp}.',
  switchToPuechmaille: 'Inspeccionar K = {kp} (Puechmaille)',
  idwToggleLabel: 'Superficie exploratoria IDW de ancestría (tipo tess3r)',
  idwRadiusLabel: 'Radio máx. (km)',
  idwPowerLabel: 'Potencia IDW (p)',
  idwClipEooLabel: 'Recortar al EOO terrestre',
  idwCautionNote: 'Vista exploratoria con doble enmascaramiento (EOO terrestre y radio muestreado) y opacidad modulada por certeza (Qmax − 1/K)/(1 − 1/K). Los diagramas de torta discretos siguen siendo la representación principal recomendada, ya que IDW asume continuidad isotrópica.',
  classificationCol: 'Clasificación',
  pureState: 'Pura',
  admixedState: 'Mezcla / transición',
  threatsTitle: 'Indicadores Ecológicos de Cobertura y Amenazas',
  noRasterTitle: 'Sin capa satelital cargada para esta región',
  noRasterDesc: 'Esta especie está fuera de la cobertura precargada de MapBiomas Chile. Puedes continuar usando UICN v16, biodiversidad y genética bayesiana, o subir un GeoTIFF local (MapBiomas LatAm/Brasil, Hansen GFC 30 m, ESA WorldCover o ráster propio en EPSG:4326) desde Parámetros.',
  openParamsBtn: 'Abrir Parámetros y cargar GeoTIFF',
  figGenTitle: 'Figura Compuesta de Estructura Genética',
  figGenSub: 'Diseño multipanel (a: distribución y ancestría por localidad; b: Evanno ΔK y LnP(D); c: ancestría individual Norte a Sur).',
  figGenPanelA: 'Estructura genética espacial y contorno EOO',
  figGenPanelB: 'Selección de K (Evanno et al., 2005)',
  figGenPanelC: 'Ancestría individual (Norte a Sur)',
  figGenMeanLn: 'Media LnP(D) ± DE',
  figGenDeltaK: 'ΔK de Evanno',
  figGenKAxis: 'Número de grupos (K)',
  figGenQAxis: 'Proporción de ancestría (Q)',
  fig12ATitle: 'Figura 12A. Composición del Paisaje, Trayectoria y Transiciones',
  fig12APanelA: 'Composición del paisaje (Norte a Sur)',
  fig12APanelB: 'Trayectoria histórica (miles de ha)',
  fig12APanelC: 'Destino de la pérdida de hábitat nativo',
  fig12BTitle: 'Figura 12B. Vulnerabilidad del Paisaje y Exposición por Unidad Genética',
  fig12CTitle: 'Figura 12C. Mapa Cartográfico de Cobertura, EOO y Amenazas',
  grpBn: 'Bosque Nativo',
  grpPf: 'Plantaciones Forestales',
  grpMat: 'Matorral / Pérdida',
  grpAgro: 'Agricultura y Pasturas',
  grpInfra: 'Infraestructura / S.Veg.',
  grpOtras: 'Otras Naturales y Agua',
};

const EN: TranslationDict = {
  appTitle: 'BYC-2026 | Spatial Conservation & Landscape Genetics Platform',
  brandSubtitle: 'IUCN v16 · Biodiversity · Bayesian Genetics · Land-Cover Threats',
  navMap: 'Geospatial map',
  navUicn: 'IUCN & Flora',
  navGenetics: 'Bayesian Genetics (WASM)',
  navThreats: 'Land-Cover & Threats',
  navMethods: 'Methods & References',
  navHome: 'Home (Interactive map)',
  newGlobalSpeciesTooltip: 'Search or load any global species (GBIF / CSV)',
  toggleToLight: 'Switch to light mode',
  toggleToDark: 'Switch to dark mode',
  paramsAndData: 'Spatial parameters & data',
  exportGpkg: 'Export .gpkg',
  generatingGpkg: 'Building...',
  backToMap: 'Back to map',
  lightShort: 'Light',
  darkShort: 'Dark',
  searchPlaceholder: 'Search species, localities or regions...',
  speciesBadge: 'Species',
  siteBadge: 'Site',
  presetGroupLabel: 'Curated case studies (Chile)',
  customSpeciesOption: '+ Any species (GBIF / Global CSV)...',
  customSpeciesModalTitle: 'Analyze any species (GBIF / Global CSV)',
  customSpeciesModalSub: 'Resolve any taxon via GBIF Backbone or run strictly offline from your own CSV file.',
  scientificNameLabel: 'Scientific name (GBIF Backbone)',
  scientificNamePlaceholder: 'e.g. Euterpe edulis, Ambystoma bishopi, Abies cilicica...',
  commonNameLabel: 'Common name / label (optional)',
  commonNamePlaceholder: 'e.g. Juçara palm',
  sourceModeLabel: 'Occurrence data source',
  sourceModeGbifCsv: 'GBIF + local CSV',
  sourceModeGbifOnly: 'GBIF only',
  sourceModeCsvOnly: 'Local CSV only (strict offline, 0 requests)',
  countriesFilterLabel: 'ISO-2 country filter (empty = Global)',
  countriesPlaceholder: 'Empty = Global (e.g. BR, US, ES, CL,AR)',
  yearRangeLabel: 'GBIF year range (optional)',
  maxRecordsLabel: 'Max records per GBIF query',
  applyCustomSpecies: 'Load & analyze species',
  cancel: 'Cancel',
  overviewBrandTitle: 'Chile Biodiversity',
  overviewBrandTitleGlobal: 'Global Conservation',
  overviewDiagnostic: 'Assessment',
  summaryPill: 'Summary',
  rceChileLabel: 'RCE Chile (MMA)',
  iucnGlobalLabel: 'IUCN Global',
  eooTerrestrial: 'Terrestrial EOO',
  eooIucnMcp: 'IUCN EOO (MCP)',
  nativeRateR: 'Habitat rate (r)',
  sitesBelow30: 'Sites below 30% threshold',
  ofLocalities: 'of {n} localities',
  pending: 'pending',
  aooLabel: 'AOO 2×2 km',
  floraLabel: 'Flora (H’)',
  updateAnalysis: 'Refresh analysis',
  processingWasm: 'Running Rust/WASM...',
  paramsSub: 'Rust/WASM spatial configuration',
  normativeScale: 'Assessment scale',
  spatialGridGbif: 'Spatial grid & GBIF',
  maxUncertainty: 'Max uncertainty (m)',
  aooGridSteps: 'AOO grid shift steps',
  landscapeBuffer: 'Landscape buffer (m)',
  hexRadius: 'Hexagon radius (m)',
  maxFloraGbif: 'Companion flora cap',
  includeCsvInUicn: 'Include CSV sites in EOO/AOO',
  dropMissingUnc: 'Drop GBIF records without uncertainty',
  filterOutliersMad: 'Filter geographic outliers (5×MAD)',
  applyPresetEnvelopes: 'Apply native envelopes (Chile presets)',
  queryCompanionFlora: 'Query companion vascular flora (GBIF)',
  rasterAndThreatsSection: 'Land cover & threats (COG / GeoTIFF)',
  legendProfileLabel: 'Satellite legend profile',
  editCustomLegend: 'Edit class codes (LUT)',
  useCog30m: 'Use preloaded 30 m COG (Chile presets)',
  localLulcTif: 'Local LULC or Hansen GeoTIFF (.tif, EPSG:4326)',
  localFireTif: 'Optional local Fire GeoTIFF (.tif)',
  externalCogUrl: 'External COG URL (.tif with CORS, optional)',
  externalCogHint: 'Requires CORS-enabled host; otherwise upload a local .tif file.',
  rasterYearsLabel: 'Band years (comma-separated)',
  hansenCanopyLabel: 'Hansen 2000 canopy threshold (%)',
  customLocalitiesSection: 'Custom localities / occurrences (CSV)',
  uploadCustomCsv: 'Upload coordinates CSV',
  csvLoaded: 'CSV loaded ({n} sites)',
  restoreCourseLocs: 'Restore preset localities',
  applyAndRun: 'Apply & run analysis',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  fitExtent: 'Fit species extent',
  layersAndBasemap: 'Layers & basemap',
  basemapLabel: 'Basemap',
  basemapDark: 'Dark',
  basemapTopo: 'Topo',
  basemapLight: 'Light',
  basemapSat: 'Satellite',
  regionalScopeLabel: 'Regional threat coverage',
  scopeSpeciesRegions: 'Species regions',
  scopeCentroSur: 'South-Central (6 reg.)',
  threatsLayersTitle: 'Satellite threats (raster)',
  layerFire: 'Wildfires (frequency)',
  layerLossBn: 'Native forest / habitat loss',
  layerPlantations: 'Forest plantations',
  layerAgroUrb: 'Cropland / urban pressure',
  layerFullLulc: 'Full latest land cover',
  iucnLayersTitle: 'IUCN / Biodiversity layers',
  layerEoo: 'EOO boundary (B1)',
  layerAoo: 'AOO 2×2 km cells (B2)',
  layerBuffers: 'Landscape buffers (rate r)',
  layerOccurrences: 'GBIF + CSV occurrences',
  layerBiodiversity: 'Flora hexagons (Shannon)',
  layerLocalities: 'Sampling localities',
  layerAncestry: 'Genetic ancestry',
  layerIdwAncestry: 'IDW ancestry surface (exploratory)',
  below30Short: 'Below 30%',
  above30Short: 'Above 30%',
  activeSite: 'Active site',
  nativeForest: 'Native habitat',
  plantations: 'Plantations',
  annualRateR: 'Annual rate r',
  actions: 'Actions',
  viewThreats: 'View land-cover threats',
  openGenetics: 'Open Genetics module',
  exportThreatsCsv: 'Export threats CSV',
  landscapeProfile: 'Landscape Profile',
  bayesianAncestry: 'Bayesian Ancestry',
  tabUse: 'Land',
  tabGen: 'Gen',
  dominantCluster: 'Dominant cluster',
  individualsEntropy: 'Individuals / Entropy H',
  burnedArea: 'Burned area',
  replacementBnPf: 'Replacement by plantations',
  coordinatesLabel: 'Coordinates',
  mainDriver: 'Main driver',
  fireRecurrence: 'Fire recurrence',
  noFireRecord: 'None recorded',
  events: 'events',
  subcriterionB: 'Subcriterion B(b)(iii)',
  supported: 'Supported',
  evaluated: 'Evaluated',
  siteCounter: 'Site',
  noDataShort: 'n/a',
  tabTitleUicn: 'IUCN v16 Assessment & Vascular Flora',
  tabTitleGenetics: 'Bayesian Inference & Genetic Structure',
  tabTitleThreats: 'Land-Cover Change, Habitat & Fire Threats',
  tabTitleMethods: 'Methods, Reproducibility (FAIR) & References',
  gbifCardTitle: 'GBIF Curation (CoordinateCleaner) & Criterion B (IUCN v16)',
  manifestJsonBtn: 'JSON Manifest',
  bibtexBtn: 'BibTeX (.bib)',
  truncationWarn: 'GBIF truncation notice: API reports {total} records and {raw} were downloaded.',
  gbifTaxon: 'GBIF Backbone taxon',
  rawVsFinal: 'Raw downloaded / final unique',
  cleaningBreakdown: 'Cleaning (zero / inst. / unc. / env.)',
  noUncVsOutliers: 'No-unc. kept / MAD outliers',
  eooOfficialIucn: 'Official IUCN v16 EOO (unclipped MCP)',
  eooRegionalTerr: 'Clipped terrestrial EOO (LAEA)',
  aooOptVsFixed: 'AOO 2×2 km (optimized vs 0,0 origin)',
  locationsVsSubpops: 'Est. locations (10×10 km) / Subpops (MST)',
  prelimCriterionB: 'Preliminary Criterion B assessment',
  aooComplementary1km: 'Complementary 1×1 km AOO',
  floraCardTitle: 'Inventory Completeness & Recorded Diversity (GBIF)',
  hexTotals: 'Total hexagons / with data / reliable (N≥15)',
  recordsDedupSpecies: 'Deduplicated records / Species (q=0)',
  hillEffective: 'Effective Hill numbers (q=1 / q=2)',
  shannonPielou: 'Shannon (H’) / Pielou (J’)',
  simpsonDiv: 'Simpson diversity (1 − D)',
  chaoJostCov: 'Chao–Jost sample coverage (C)',
  floraNote: 'GBIF records are deduplicated per species and date within each hexagon to reduce opportunistic sampling bursts; interpret alongside Chao & Jost (2012) sample coverage C.',
  topHexTitle: 'Top companion-flora hexagons (sorted by sampling effort N)',
  bayesianTitle: 'Bayesian Population Structure Engine (Rust / WebAssembly)',
  bayesianDesc: 'Runs the Bayesian admixture model with correlated or independent allele frequencies (Pritchard et al., 2000; Falush et al., 2003) and optional LOCPRIOR (Hubisz et al., 2009) locally in the browser using parallel Web Workers. Supports GenAlEx (.xlsx/.csv), STRUCTURE (.str/.txt, SSR & 0/1 SNPs), Genepop (.gen), VCF (.vcf), and Results.zip.',
  loadCourseData: 'Load course dataset',
  uploadGenetics: 'Upload .xlsx / .csv / .str / .gen / .vcf / .zip',
  activeFile: 'Active file',
  missingLabel: 'Missing',
  kMin: 'Min K',
  kMax: 'Max K',
  repsPerK: 'Replicates / K',
  burnin: 'MCMC Burn-in',
  mcmcIters: 'MCMC Iterations',
  alleleModel: 'Allele model',
  modelCorr: 'Correlated (Falush 2003)',
  modelIndep: 'Independent (Pritchard 2000)',
  locpriorLabel: 'Enable LOCPRIOR model (Hubisz et al., 2009; weak structure)',
  runMcmcBtn: 'Run Bayesian MCMC',
  fastEmBtn: 'Fast EM preview',
  cancelRun: 'Cancel',
  diversityTitle: 'Population Genetic Diversity (Weir & Cockerham, Rarefied Ar & HWE)',
  showFstMatrix: 'Show pairwise Fst matrix',
  hideFstMatrix: 'Hide Fst matrix',
  fstMatrixTitle: 'Pairwise genetic differentiation matrix',
  populationCol: 'Population',
  privateAllelesCol: 'Priv.',
  hweSigCol: 'HWE sig.',
  consensusTitle: 'Bayesian Consensus, K Selection & MCMC Convergence',
  activeK: 'Active K:',
  puechmailleTitle: 'Puechmaille (2016) supervised estimators & K = 1 test',
  convergenceModesTitle: 'MCMC Convergence (Gelman-Rubin / ESS) & Multimodality',
  traceTitle: 'Log-likelihood convergence trace ln P(D | Q, P), top replicate',
  evannoTableTitle: 'Evanno (2005) & Pritchard P(K|D) numerical summary across K',
  k2ConundrumTitle: 'Hierarchical K = 2 bias in Evanno ΔK (Janes et al., 2017)',
  k2ConundrumDesc: 'Evanno ΔK often highlights the uppermost hierarchical split (K = 2) when the initial LnP(D) gain is large and low-variance. Puechmaille (2016) supervised estimators detect finer substructure at K = {kp}.',
  switchToPuechmaille: 'Inspect K = {kp} (Puechmaille)',
  idwToggleLabel: 'Exploratory IDW ancestry surface (tess3r-style)',
  idwRadiusLabel: 'Max radius (km)',
  idwPowerLabel: 'IDW power (p)',
  idwClipEooLabel: 'Clip to terrestrial EOO',
  idwCautionNote: 'Exploratory surface with double masking (terrestrial EOO and sampling radius) and certainty-modulated opacity (Qmax − 1/K)/(1 − 1/K). Discrete locality pie charts remain the primary recommended representation since IDW assumes isotropic continuity.',
  classificationCol: 'Status',
  pureState: 'Pure',
  admixedState: 'Admixed / transition',
  threatsTitle: 'Ecological Land-Cover & Threat Indicators',
  noRasterTitle: 'No satellite raster loaded for this region',
  noRasterDesc: 'This species lies outside the preloaded MapBiomas Chile coverage. You can continue using IUCN v16, biodiversity and Bayesian genetics, or upload a local GeoTIFF (MapBiomas LatAm/Brazil, Hansen GFC 30 m, ESA WorldCover or custom EPSG:4326 raster) in Parameters.',
  openParamsBtn: 'Open Parameters & upload GeoTIFF',
  figGenTitle: 'Composite Genetic Structure Figure',
  figGenSub: 'Multipanel layout (a: geographic ancestry; b: Evanno ΔK & LnP(D); c: individual ancestry North to South).',
  figGenPanelA: 'Spatial genetic structure & EOO boundary',
  figGenPanelB: 'Optimal K selection (Evanno et al., 2005)',
  figGenPanelC: 'Individual ancestry (North to South)',
  figGenMeanLn: 'Mean LnP(D) ± SD',
  figGenDeltaK: 'Evanno ΔK',
  figGenKAxis: 'Number of clusters (K)',
  figGenQAxis: 'Ancestry proportion (Q)',
  fig12ATitle: 'Figure 12A. Landscape Composition, Trajectory & Transitions',
  fig12APanelA: 'Landscape composition (North to South)',
  fig12APanelB: 'Historical trajectory (thousand ha)',
  fig12APanelC: 'Fate of native habitat loss',
  fig12BTitle: 'Figure 12B. Landscape Vulnerability & Genetic Cluster Exposure',
  fig12CTitle: 'Figure 12C. Static Land-Cover, EOO & Threat Map',
  grpBn: 'Native Habitat / Forest',
  grpPf: 'Forest Plantations',
  grpMat: 'Shrubland / Loss',
  grpAgro: 'Cropland & Pasture',
  grpInfra: 'Urban / Bare Ground',
  grpOtras: 'Other Natural & Water',
};

export const DICTIONARIES: Record<Locale, TranslationDict> = { es: ES, en: EN };

interface I18nCtxValue {
  locale: Locale;
  setLocale: (loc: Locale) => void;
  toggleLocale: () => void;
  t: TranslationDict;
  numLocale: string;
}

const I18nContext = createContext<I18nCtxValue>({
  locale: 'es',
  setLocale: () => {},
  toggleLocale: () => {},
  t: ES,
  numLocale: 'es-CL',
});

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [locale, setLocaleState] = useState<Locale>(() => {
    if (typeof window === 'undefined') return 'es';
    const saved = window.localStorage.getItem('byc_locale');
    if (saved === 'en' || saved === 'es') return saved;
    const navLang = (navigator.language || 'es').toLowerCase();
    return navLang.startsWith('es') ? 'es' : 'en';
  });

  const setLocale = (loc: Locale) => {
    setLocaleState(loc);
    try {
      window.localStorage.setItem('byc_locale', loc);
    } catch {}
  };

  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = DICTIONARIES[locale].appTitle;
  }, [locale]);

  const value = useMemo<I18nCtxValue>(
    () => ({
      locale,
      setLocale,
      toggleLocale: () => setLocale(locale === 'es' ? 'en' : 'es'),
      t: DICTIONARIES[locale],
      numLocale: locale === 'es' ? 'es-CL' : 'en-US',
    }),
    [locale]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nCtxValue {
  return useContext(I18nContext);
}

/** Formatea diagnósticos neutros de criterio B en ES o EN. */
export function formatCriterionBPrelim(
  cat: string | undefined,
  code: string | undefined,
  nLoc: number,
  locale: Locale,
  fallback: string
): string {
  if (!cat || cat === 'NONE') return locale === 'es' ? 'Sin registros' : 'No records';
  if (locale === 'es') return fallback;
  if (cat === 'CR' || cat === 'EN' || cat === 'VU') {
    return `Preliminary ${cat} (${code}; ~${nLoc} loc., confirm subcriteria b/c)`;
  }
  if (cat === 'NT') {
    return `NT / potential B (${nLoc} est. locations > 10; verify fragmentation & b)`;
  }
  return `Preliminary LC (above B1/B2 thresholds; ~${nLoc} est. locations)`;
}

/** Formatea diagnóstico K=1 neutro en ES o EN. */
export function formatK1Diagnostic(
  k1Code: string | undefined,
  pK1: number | undefined,
  med05: number,
  med06: number,
  locale: Locale,
  fallback: string
): string {
  if (locale === 'es' || !k1Code) return fallback;
  const pStr = pK1 !== undefined ? pK1.toFixed(3) : 'n/a';
  if (k1Code === 'PANMIXIA') {
    return `Panmixia supported (K=1): P(K=1|D)=${pStr}, MedMedK(0.6)=${med06} (MedMedK(0.5)=${med05}). Evanno ΔK cannot evaluate K=1; rely on ln P(D) and Puechmaille.`;
  }
  if (k1Code === 'STRUCTURE') {
    return `Population structure supported over K=1: P(K=1|D)=${pStr}, MedMedK(0.5)=${med05}, MedMedK(0.6)=${med06}.`;
  }
  return `K=1 was not tested in the grid; MedMedK(0.5)=${med05}, MedMedK(0.6)=${med06}. Include K=1 to rule out panmixia.`;
}
