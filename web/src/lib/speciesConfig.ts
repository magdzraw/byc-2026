import type { ActiveSpeciesProfile, EvaluationScale, PresetSpeciesKey, SpeciesKey } from '../types/models';

export interface SubpopEnvelope {
  nombre: string;
  latMin: number;
  latMax: number;
  lonMin: number;
  lonMax: number;
}

export interface SpeciesMeta {
  key: SpeciesKey;
  nombreComun: string;
  nombreCientifico: string;
  familia: string;
  estadoRce: string;
  transandina: boolean;
  aooLitGridM: number | null;
  referenciaLit: string;
  envolventes: SubpopEnvelope[];
}

export const CLUSTER_PALETTE = [
  '#4B0055', // K1: Púrpura oscuro
  '#1B7837', // K2: Verde bosque
  '#D95F02', // K3: Naranjo quemado
  '#2166AC', // K4: Azul profundo
  '#E6AB02', // K5: Mostaza / dorado
  '#B2182B', // K6: Carmesí
  '#01665E', // K7: Verde petróleo
  '#7570B3', // K8: Lavanda oscuro
  '#A65628', // K9: Terracota
  '#666666', // K10: Gris grafito
];

export const MAPBIOMAS_COLORS = {
  bn: '#1F8D49',
  pf: '#7A5900',
  mat: '#B59F60',
  agro: '#D47BA8',
  infra: '#C93B2B',
  otras: '#5B9A9C',
} as const;

export const MAPBIOMAS_LABELS: Record<keyof typeof MAPBIOMAS_COLORS, string> = {
  bn: 'Bosque Nativo',
  pf: 'Plantaciones Forestales',
  mat: 'Matorral',
  agro: 'Agricultura y Pasturas',
  infra: 'Infraestructura / S.Veg.',
  otras: 'Otras Naturales y Agua',
};

export const SPECIES_CATALOG: Record<SpeciesKey, SpeciesMeta> = {
  Lleuque: {
    key: 'Lleuque',
    nombreComun: 'Lleuque',
    nombreCientifico: 'Prumnopitys andina',
    familia: 'Podocarpaceae',
    estadoRce: 'VU (RCE-MMA)',
    transandina: true,
    aooLitGridM: null,
    referenciaLit: 'Fichas RCE-MMA / UICN: EOO nacional reportado ~36.962 km², AOO estándar en 2×2 km; RCE = VU.',
    envolventes: [
      { nombre: 'Costa / Cordillera de Nahuelbuta', latMin: -38.15, latMax: -37.55, lonMin: -73.25, lonMax: -72.75 },
      { nombre: 'Andes / Maule - Araucanía', latMin: -39.3, latMax: -35.4, lonMin: -72.0, lonMax: -70.75 },
    ],
  },
  Ruil: {
    key: 'Ruil',
    nombreComun: 'Ruil',
    nombreCientifico: 'Nothofagus alessandrii',
    familia: 'Nothofagaceae',
    estadoRce: 'EN (D.S. 42/2020)',
    transandina: false,
    aooLitGridM: 1000,
    referenciaLit: 'Plan RECOGE Ruil (D.S. 42/2020 MMA; Bustamante & Castor, 1998): distribución restringida en Maule (~352 ha en fragmentos de 1–60 ha); RCE = EN.',
    envolventes: [
      { nombre: 'Cordillera de la Costa, Maule', latMin: -36.05, latMax: -34.95, lonMin: -72.8, lonMax: -71.85 },
    ],
  },
  Queule: {
    key: 'Queule',
    nombreComun: 'Queule',
    nombreCientifico: 'Gomortega keule',
    familia: 'Gomortegaceae',
    estadoRce: 'EN (D.S. 151/2007)',
    transandina: false,
    aooLitGridM: 1000,
    referenciaLit: 'Plan RECOGE Queule (MMA-FAO-GEF, 2022, pp. 6–7): EOO = 4.392,5 km², AOO (1×1 km) = 86 km²; RCE = EN.',
    envolventes: [
      { nombre: 'Cordillera de la Costa, Maule - Biobío', latMin: -37.85, latMax: -35.7, lonMin: -73.5, lonMax: -72.3 },
    ],
  },
  Alerce: {
    key: 'Alerce',
    nombreComun: 'Alerce',
    nombreCientifico: 'Fitzroya cupressoides',
    familia: 'Cupressaceae',
    estadoRce: 'EN (RCE / UICN)',
    transandina: true,
    aooLitGridM: null,
    referenciaLit: 'RCE-MMA / Lara et al. / UICN: poblaciones en Costa, Depresión Intermedia (Lahuen Ñadi) y Andes; AOO estándar 2×2 km.',
    envolventes: [
      { nombre: 'Costa / Cordillera Pelada - Chiloé', latMin: -43.2, latMax: -39.8, lonMin: -74.35, lonMax: -73.15 },
      { nombre: 'Depresión Intermedia (Llanquihue)', latMin: -41.75, latMax: -41.0, lonMin: -73.15, lonMax: -72.75 },
      { nombre: 'Andes / Los Lagos - Palena (- Chubut)', latMin: -43.6, latMax: -40.65, lonMin: -72.75, lonMax: -71.15 },
    ],
  },
  Araucaria: {
    key: 'Araucaria',
    nombreComun: 'Araucaria',
    nombreCientifico: 'Araucaria araucana',
    familia: 'Araucariaceae',
    estadoRce: 'EN (RCE / UICN)',
    transandina: true,
    aooLitGridM: null,
    referenciaLit: 'RCE-MMA / CONAF / UICN: poblaciones disyuntas Costa (Nahuelbuta) y Andes; AOO estándar 2×2 km.',
    envolventes: [
      { nombre: 'Costa / Cordillera de Nahuelbuta', latMin: -38.65, latMax: -37.5, lonMin: -73.45, lonMax: -72.85 },
      { nombre: 'Andes / Biobío - Los Ríos (- Neuquén)', latMin: -40.35, latMax: -37.25, lonMin: -72.15, lonMax: -70.5 },
    ],
  },
};

export function matchEnvelope(species: SpeciesKey, lat: number, lon: number): string | null {
  const meta = SPECIES_CATALOG[species];
  for (const env of meta.envolventes) {
    if (lat >= env.latMin && lat <= env.latMax && lon >= env.lonMin && lon <= env.lonMax) {
      return env.nombre;
    }
  }
  return null;
}

export function presetToProfile(key: PresetSpeciesKey, scale: EvaluationScale): ActiveSpeciesProfile {
  const meta = SPECIES_CATALOG[key];
  return {
    id: key,
    isPreset: true,
    presetKey: key,
    commonName: meta.nombreComun,
    scientificName: meta.nombreCientifico,
    family: meta.familia,
    statusLabel: meta.estadoRce,
    countries: scale === 'RCE_CHILE' ? ['CL'] : ['CL', 'AR'],
    aooLitGridM: meta.aooLitGridM,
    defaultLegendProfileId: 'mapbiomas_chile_col2',
    referenceNote: meta.referenciaLit,
    useEnvelopes: true,
  };
}

export function slugifySpecies(name: string): string {
  return (
    name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'species'
  );
}

export function puyravaudColor(r: number | null): string {
  if (r === null || Number.isNaN(r)) return '#64748b';
  if (r < -1.0) return '#B2182B';
  if (r < -0.2) return '#EF8A62';
  if (r < 0.0) return '#D99B78';
  return '#2D8653';
}
