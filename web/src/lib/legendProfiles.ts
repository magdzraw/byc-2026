/**
 * Perfiles de leyenda configurables para análisis ráster global en Rust/WASM.
 * Cada perfil categórico compila a una LUT de 256 bytes (Uint8Array) que mapea códigos de píxel
 * a los 7 grupos canónicos de `byc-core/src/mapbiomas.rs`:
 *   0 = Hábitat / Bosque nativo
 *   1 = Plantaciones forestales / silvicultura
 *   2 = Matorral / vegetación secundaria / pastizal natural
 *   3 = Agricultura y pasturas
 *   4 = Infraestructura / urbano / suelo sin vegetación
 *   5 = Otras coberturas naturales (humedales, nieve, afloramientos)
 *   6 = Agua (válida en LULC, excluida de fuego terrestre)
 *   255 = NoData (inválida)
 */

export type LegendProfileId =
  | 'mapbiomas_chile_col2'
  | 'mapbiomas_latam'
  | 'esa_worldcover_10m'
  | 'hansen_gfc_30m'
  | 'custom_lut';

export type LegendProfileKind = 'categorical_lut' | 'hansen_gfc';

export interface CategoricalClassGroups {
  native: number[];
  plantation: number[];
  shrub: number[];
  agro: number[];
  infra: number[];
  otherNatural: number[];
  water: number[];
  nodata: number[];
}

export interface LegendProfile {
  id: LegendProfileId;
  kind: LegendProfileKind;
  nameEs: string;
  nameEn: string;
  descriptionEs: string;
  descriptionEn: string;
  defaultYears: number[];
  /** Solo para perfiles categóricos */
  groups?: CategoricalClassGroups;
  /** Solo para Hansen Global Forest Change (treecover2000 + lossyear) */
  canopyThresholdPct?: number;
  hansenEndYearOffset?: number;
}

export const GRP_NATIVE = 0;
export const GRP_PLANTATION = 1;
export const GRP_SHRUB = 2;
export const GRP_AGRO = 3;
export const GRP_INFRA = 4;
export const GRP_OTHER_NAT = 5;
export const GRP_WATER = 6;
export const GRP_NODATA = 255;

export const LEGEND_PROFILES: Record<LegendProfileId, LegendProfile> = {
  mapbiomas_chile_col2: {
    id: 'mapbiomas_chile_col2',
    kind: 'categorical_lut',
    nameEs: 'MapBiomas Chile Col. 2.0 (30 m)',
    nameEn: 'MapBiomas Chile Col. 2.0 (30 m)',
    descriptionEs: 'Bosque nativo {3, 59, 60, 67}, plantaciones {9}, matorral {66}, agro {14, 15, 18}, infraestructura {22–25, 61}, agua {33}.',
    descriptionEn: 'Native forest {3, 59, 60, 67}, plantations {9}, shrubland {66}, agriculture {14, 15, 18}, urban/bare {22–25, 61}, water {33}.',
    defaultYears: [1999, 2005, 2010, 2015, 2020, 2024],
    groups: {
      native: [3, 59, 60, 67],
      plantation: [9],
      shrub: [66],
      agro: [14, 15, 18],
      infra: [22, 23, 24, 25, 61],
      otherNatural: [10, 11, 12, 26, 29, 34, 63],
      water: [33],
      nodata: [0, 27],
    },
  },
  mapbiomas_latam: {
    id: 'mapbiomas_latam',
    kind: 'categorical_lut',
    nameEs: 'Red MapBiomas LatAm / Brasil (30 m)',
    nameEn: 'MapBiomas Network LatAm / Brazil (30 m)',
    descriptionEs: 'Brasil, Amazonía, Bosque Atlántico, Chaco, Pampa, Bolivia, Perú, Colombia, Ecuador y Uruguay (leyenda armonizada).',
    descriptionEn: 'Brazil, Amazonia, Atlantic Forest, Chaco, Pampa, Bolivia, Peru, Colombia, Ecuador and Uruguay harmonized legend.',
    defaultYears: [1985, 1995, 2005, 2015, 2023],
    groups: {
      native: [3, 4, 5, 6, 49],
      plantation: [9],
      shrub: [11, 12, 29, 32, 50],
      agro: [14, 15, 18, 19, 20, 21, 35, 36, 39, 40, 41, 46, 47, 48, 62],
      infra: [22, 23, 24, 25, 30],
      otherNatural: [10, 13, 34],
      water: [26, 31, 33],
      nodata: [0, 27],
    },
  },
  esa_worldcover_10m: {
    id: 'esa_worldcover_10m',
    kind: 'categorical_lut',
    nameEs: 'ESA WorldCover (10 m global)',
    nameEn: 'ESA WorldCover (10 m global)',
    descriptionEs: 'Cobertura global 10 m: bosque/manglar {10, 95}, matorral/pastizal {20, 30}, cultivos {40}, urbano/desnudo {50, 60}, agua {80}.',
    descriptionEn: 'Global 10 m cover: tree/mangrove {10, 95}, shrub/grassland {20, 30}, cropland {40}, built-up/bare {50, 60}, water {80}.',
    defaultYears: [2020, 2021],
    groups: {
      native: [10, 95],
      plantation: [],
      shrub: [20, 30],
      agro: [40],
      infra: [50, 60],
      otherNatural: [70, 90, 100],
      water: [80],
      nodata: [0],
    },
  },
  hansen_gfc_30m: {
    id: 'hansen_gfc_30m',
    kind: 'hansen_gfc',
    nameEs: 'Hansen Global Forest Change (30 m global)',
    nameEn: 'Hansen Global Forest Change (30 m global)',
    descriptionEs: 'GeoTIFF de 2 bandas: banda 1 = treecover2000 (0–100 %) y banda 2 = lossyear (0 = sin pérdida, 1–24 = 2001–2024).',
    descriptionEn: '2-band GeoTIFF: band 1 = treecover2000 (0–100%) and band 2 = lossyear (0 = no loss, 1–24 = 2001–2024).',
    defaultYears: Array.from({ length: 25 }, (_, i) => 2000 + i),
    canopyThresholdPct: 30,
    hansenEndYearOffset: 24,
  },
  custom_lut: {
    id: 'custom_lut',
    kind: 'categorical_lut',
    nameEs: 'GeoTIFF categórico personalizado',
    nameEn: 'Custom categorical GeoTIFF',
    descriptionEs: 'Define libremente qué códigos de píxel (0–255) corresponden a hábitat nativo, plantaciones, agro, urbano, agua y NoData.',
    descriptionEn: 'Map arbitrary pixel values (0–255) to native habitat, plantations, cropland, urban, water and NoData.',
    defaultYears: [2000, 2024],
    groups: {
      native: [1, 3],
      plantation: [2, 9],
      shrub: [4],
      agro: [5, 14, 15],
      infra: [6, 24],
      otherNatural: [7],
      water: [8, 33],
      nodata: [0, 255],
    },
  },
};

/**
 * Compila un objeto CategoricalClassGroups a una tabla LUT de 256 bytes consumida directamente por Rust/WASM.
 * Cualquier código no listado explícitamente (salvo 0) se clasifica como Otras Coberturas Naturales (5),
 * garantizando equivalencia exacta bit a bit con `default_chile_col2_lut()` en MapBiomas Chile.
 */
export function buildLegendLut(groups: CategoricalClassGroups): Uint8Array {
  const lut = new Uint8Array(256);
  lut.fill(GRP_OTHER_NAT);
  const assign = (codes: number[], grp: number) => {
    for (const raw of codes) {
      const c = Math.round(raw);
      if (Number.isFinite(c) && c >= 0 && c <= 255) {
        lut[c] = grp;
      }
    }
  };
  assign(groups.otherNatural, GRP_OTHER_NAT);
  assign(groups.water, GRP_WATER);
  assign(groups.infra, GRP_INFRA);
  assign(groups.agro, GRP_AGRO);
  assign(groups.shrub, GRP_SHRUB);
  assign(groups.plantation, GRP_PLANTATION);
  assign(groups.native, GRP_NATIVE);
  assign(groups.nodata, GRP_NODATA);
  return lut;
}

export function getProfileLut(profile: LegendProfile): Uint8Array {
  const base = profile.groups ?? LEGEND_PROFILES.mapbiomas_chile_col2.groups!;
  return buildLegendLut(base);
}

/** Parsea una lista de códigos separados por coma/espacio (ej. "3, 59, 60, 67") a enteros únicos [0..255]. */
export function parseCodeList(text: string): number[] {
  const out: number[] = [];
  const seen = new Set<number>();
  for (const tok of text.split(/[\s,;]+/)) {
    if (!tok.trim()) continue;
    const v = Number(tok.trim());
    if (Number.isInteger(v) && v >= 0 && v <= 255 && !seen.has(v)) {
      seen.add(v);
      out.push(v);
    }
  }
  return out;
}

/** Parsea una lista de años (ej. "1999, 2005, 2010, 2024") para GeoTIFFs multibanda locales. */
export function parseYearsList(text: string): number[] {
  return text
    .split(/[\s,;]+/)
    .map((s) => Number(s.trim()))
    .filter((v) => Number.isInteger(v) && v >= 1900 && v <= 2100);
}
