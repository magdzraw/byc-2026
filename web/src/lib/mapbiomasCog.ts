import { fromUrl, fromBlob } from 'geotiff';
import type { GeoTIFF } from 'geotiff';
import type {
  ClusterExposureRow,
  ConsensusResult,
  LocalityPoint,
  LocalityThreatRow,
  MapBiomasCommunalDataset,
  MapBiomasDiagnostic,
  SpeciesKey,
} from '../types/models';
import { CLUSTER_PALETTE, MAPBIOMAS_COLORS } from './speciesConfig';
import { analyzeBufferRasterWasm, renderMapBiomasRgbaWasm } from './workerPool';

export interface CogManifestEntry {
  lulc: string;
  lulc_mb: number;
  fuego: string | null;
  fuego_mb: number;
  anios: number[];
  bounds: [number, number, number, number];
  width: number;
  height: number;
}

export interface RegionalManifest {
  file: string;
  size_mb: number;
  scale_m: number;
  bounds: [number, number, number, number];
  width: number;
  height: number;
  bands: string[];
  regions: { id: number; gadm_name: string; label: string }[];
  species_regions: Record<string, number[]>;
}

/**
 * Carga las capas regionales completas (Fuego Col. 1, Pérdida BN 1999–2024, Plantaciones 2024,
 * Presión Agro/Urbana 2024 y Cobertura 2024) desde el COG regional centro-sur recortado exactamente
 * a los límites administrativos de las regiones de la especie (o las 6 regiones completas).
 */
export async function loadRegionalThreatLayers(
  cogBaseUrl: string,
  species: SpeciesKey,
  scope: 'species_regions' | 'all_centro_sur' = 'species_regions'
): Promise<NonNullable<MapBiomasDiagnostic['raster_preview']> | null> {
  try {
    const manRes = await fetch(`${cogBaseUrl}/regional_manifest.json`);
    if (!manRes.ok) return null;
    const man: RegionalManifest = await manRes.json();

    const allowedIds = new Set<number>(
      scope === 'all_centro_sur'
        ? man.regions.map((r) => r.id)
        : man.species_regions[species.toLowerCase()] ?? man.regions.map((r) => r.id)
    );
    const regionesCubiertas = man.regions.filter((r) => allowedIds.has(r.id)).map((r) => r.label);

    const tiff = await fromUrl(`${cogBaseUrl}/${man.file}`);
    const img0 = await tiff.getImage(0);
    const [rx0, ry0, rx1, ry1] = img0.getBoundingBox();
    const rW = img0.getWidth();
    const rH = img0.getHeight();

    // Resolución de visualización nítida (~1200 px en eje mayor) usando overviews COG vía HTTP Range
    const maxDim = scope === 'all_centro_sur' ? 1280 : 1200;
    const sc = Math.min(1, maxDim / Math.max(rW, rH));
    const pw = Math.max(128, Math.round(rW * sc));
    const ph = Math.max(128, Math.round(rH * sc));

    // Bandas: 0=fuego_freq, 2=amenaza_lulc, 3=lulc_2024, 4=region_id
    const ras = (await tiff.readRasters({
      samples: [0, 2, 3, 4],
      width: pw,
      height: ph,
      interleave: false,
    })) as Uint8Array[];

    const bFuego = ras[0];
    const bAmen = ras[1];
    const bLulc24 = ras[2];
    const bReg = ras[3];

    // Encontrar sub-ventana exacta (en píxeles de la vista previa) que contiene las regiones activas
    let minCol = pw, maxCol = -1, minRow = ph, maxRow = -1;
    for (let r = 0; r < ph; r++) {
      const off = r * pw;
      for (let c = 0; c < pw; c++) {
        if (allowedIds.has(bReg[off + c])) {
          if (c < minCol) minCol = c;
          if (c > maxCol) maxCol = c;
          if (r < minRow) minRow = r;
          if (r > maxRow) maxRow = r;
        }
      }
    }
    if (maxCol < minCol || maxRow < minRow) return null;

    // Añadir 2 px de margen limpio
    minCol = Math.max(0, minCol - 2);
    maxCol = Math.min(pw - 1, maxCol + 2);
    minRow = Math.max(0, minRow - 2);
    maxRow = Math.min(ph - 1, maxRow + 2);
    const cw = maxCol - minCol + 1;
    const ch = maxRow - minRow + 1;
    const nPix = cw * ch;

    const dx = (rx1 - rx0) / pw;
    const dy = (ry1 - ry0) / ph;
    const cropBounds: [number, number, number, number] = [
      rx0 + minCol * dx,
      ry1 - (maxRow + 1) * dy,
      rx0 + (maxCol + 1) * dx,
      ry1 - minRow * dy,
    ];

    const fuegoRgba = new Uint8ClampedArray(nPix * 4);
    const lossRgba = new Uint8ClampedArray(nPix * 4);
    const pfRgba = new Uint8ClampedArray(nPix * 4);
    const agroUrbRgba = new Uint8ClampedArray(nPix * 4);
    const lulcRgba = new Uint8ClampedArray(nPix * 4);
    const amenCompRgba = new Uint8ClampedArray(nPix * 4);

    let tieneLoss = false;
    let tieneFuego = false;

    for (let rr = 0; rr < ch; rr++) {
      const srcRowOff = (minRow + rr) * pw;
      const dstRowOff = rr * cw;
      for (let cc = 0; cc < cw; cc++) {
        const sIdx = srcRowOff + (minCol + cc);
        const rid = bReg[sIdx];
        if (!allowedIds.has(rid)) continue;

        const o = (dstRowOff + cc) * 4;
        const fq = bFuego[sIdx];
        const am = bAmen[sIdx];
        const cls = bLulc24[sIdx];

        // 1. Capa independiente: Incendios MapBiomas Fuego Col. 1 (2013-2025)
        if (fq > 0) {
          tieneFuego = true;
          if (fq >= 3) {
            fuegoRgba[o] = 153; fuegoRgba[o + 1] = 0; fuegoRgba[o + 2] = 36; fuegoRgba[o + 3] = 250;
          } else if (fq === 2) {
            fuegoRgba[o] = 220; fuegoRgba[o + 1] = 30; fuegoRgba[o + 2] = 38; fuegoRgba[o + 3] = 242;
          } else {
            fuegoRgba[o] = 255; fuegoRgba[o + 1] = 82; fuegoRgba[o + 2] = 28; fuegoRgba[o + 3] = 228;
          }
        }

        // 2. Capa independiente: Pérdida de Bosque Nativo (1999-2024)
        if (am === 1) {
          tieneLoss = true;
          // BN -> Plantaciones (ámbar intenso)
          lossRgba[o] = 245; lossRgba[o + 1] = 158; lossRgba[o + 2] = 11; lossRgba[o + 3] = 230;
        } else if (am === 2) {
          tieneLoss = true;
          // BN -> Matorral / Agro / Urbano (amarillo dorado)
          lossRgba[o] = 251; lossRgba[o + 1] = 191; lossRgba[o + 2] = 36; lossRgba[o + 3] = 205;
        }

        // 3. Capa independiente: Plantaciones Forestales (2024, clase 9)
        if (cls === 9) {
          pfRgba[o] = 168; pfRgba[o + 1] = 85; pfRgba[o + 2] = 247; pfRgba[o + 3] = 148;
        }

        // 4. Capa independiente: Presión Agropecuaria / Urbana (2024)
        if (am === 4) {
          agroUrbRgba[o] = 226; agroUrbRgba[o + 1] = 160; agroUrbRgba[o + 2] = 190; agroUrbRgba[o + 3] = 135;
        }

        // 5. Capa completa LULC 2024 (paleta editorial MapBiomas)
        if (cls === 3 || cls === 59 || cls === 60 || cls === 67) {
          lulcRgba[o] = 46; lulcRgba[o + 1] = 133; lulcRgba[o + 2] = 85; lulcRgba[o + 3] = 215;
        } else if (cls === 9) {
          lulcRgba[o] = 158; lulcRgba[o + 1] = 123; lulcRgba[o + 2] = 66; lulcRgba[o + 3] = 205;
        } else if (cls === 66) {
          lulcRgba[o] = 212; lulcRgba[o + 1] = 200; lulcRgba[o + 2] = 163; lulcRgba[o + 3] = 175;
        } else if (cls === 14 || cls === 15 || cls === 18) {
          lulcRgba[o] = 229; lulcRgba[o + 1] = 197; lulcRgba[o + 2] = 213; lulcRgba[o + 3] = 175;
        } else if (cls === 22 || cls === 23 || cls === 24 || cls === 25 || cls === 61) {
          lulcRgba[o] = 209; lulcRgba[o + 1] = 102; lulcRgba[o + 2] = 88; lulcRgba[o + 3] = 205;
        } else if (cls === 33) {
          lulcRgba[o] = 140; lulcRgba[o + 1] = 185; lulcRgba[o + 2] = 212; lulcRgba[o + 3] = 175;
        } else if (cls !== 0 && cls !== 27) {
          lulcRgba[o] = 185; lulcRgba[o + 1] = 206; lulcRgba[o + 2] = 210; lulcRgba[o + 3] = 155;
        }

        // 6. Compuesto editorial para Mapa Estático 12C (BN persistente + Pérdida BN + Fuego)
        if (am === 5) {
          amenCompRgba[o] = 196; amenCompRgba[o + 1] = 222; amenCompRgba[o + 2] = 199; amenCompRgba[o + 3] = 195;
        }
        if (am === 1 || am === 2) {
          amenCompRgba[o] = 217; amenCompRgba[o + 1] = 140; amenCompRgba[o + 2] = 33; amenCompRgba[o + 3] = 235;
        }
        if (fq >= 2) {
          amenCompRgba[o] = 127; amenCompRgba[o + 1] = 0; amenCompRgba[o + 2] = 13; amenCompRgba[o + 3] = 245;
        } else if (fq === 1) {
          amenCompRgba[o] = 217; amenCompRgba[o + 1] = 72; amenCompRgba[o + 2] = 38; amenCompRgba[o + 3] = 228;
        }
      }
    }

    return {
      bounds: cropBounds,
      width: cw,
      height: ch,
      lulc_rgba: lulcRgba,
      amenazas_rgba: amenCompRgba,
      fuego_rgba: fuegoRgba,
      loss_rgba: lossRgba,
      plantaciones_rgba: pfRgba,
      agro_urb_rgba: agroUrbRgba,
      regional_scope: scope,
      regiones_cubiertas: regionesCubiertas,
      tiene_loss: tieneLoss,
      tiene_fuego: tieneFuego,
    };
  } catch (err) {
    console.warn('COG regional no disponible, usando vista de especie:', err);
    return null;
  }
}

// Punto-en-polígono ray-casting rápido en WGS84 para asignar comuna chilena a cada localidad
function pointInRing(lon: number, lat: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    const intersect = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-15) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInGeoJsonFeature(lon: number, lat: number, feat: any): boolean {
  const geom = feat?.geometry;
  if (!geom) return false;
  if (geom.type === 'Polygon') {
    if (!pointInRing(lon, lat, geom.coordinates[0])) return false;
    for (let h = 1; h < geom.coordinates.length; h++) {
      if (pointInRing(lon, lat, geom.coordinates[h])) return false;
    }
    return true;
  }
  if (geom.type === 'MultiPolygon') {
    for (const poly of geom.coordinates) {
      if (pointInRing(lon, lat, poly[0])) {
        let inHole = false;
        for (let h = 1; h < poly.length; h++) {
          if (pointInRing(lon, lat, poly[h])) {
            inHole = true;
            break;
          }
        }
        if (!inHole) return true;
      }
    }
  }
  return false;
}

function featureCentroidApprox(feat: any): [number, number] {
  const geom = feat?.geometry;
  const ring = geom?.type === 'Polygon' ? geom.coordinates[0] : geom?.coordinates?.[0]?.[0];
  if (!ring || ring.length === 0) return [-72, -37];
  let sx = 0, sy = 0;
  for (const pt of ring) {
    sx += pt[0];
    sy += pt[1];
  }
  return [sx / ring.length, sy / ring.length];
}

function matchComunaForPoint(lon: number, lat: number, comunasGeo: any): { comKey: string; comuna: string; region: string } {
  const feats = comunasGeo?.features ?? [];
  for (const f of feats) {
    if (pointInGeoJsonFeature(lon, lat, f)) {
      return {
        comKey: String(f.properties.com_key ?? ''),
        comuna: String(f.properties.mb_comuna ?? f.properties.NAME_3 ?? ''),
        region: String(f.properties.NAME_1 ?? ''),
      };
    }
  }
  // Respaldo nearest para sitios costeros o fronterizos
  let best = feats[0];
  let bestD = Infinity;
  for (const f of feats) {
    const [cx, cy] = featureCentroidApprox(f);
    const d = (lon - cx) ** 2 + (lat - cy) ** 2;
    if (d < bestD) {
      bestD = d;
      best = f;
    }
  }
  return {
    comKey: String(best?.properties?.com_key ?? ''),
    comuna: String(best?.properties?.mb_comuna ?? best?.properties?.NAME_3 ?? 'Desconocida'),
    region: String(best?.properties?.NAME_1 ?? ''),
  };
}

function puyravaudJs(a1: number, a2: number, dt: number): number | null {
  if (dt <= 0 || a1 <= 0 || a2 <= 0) return null;
  return Math.round(((1 / dt) * Math.log(a2 / a1) * 100) * 1000) / 1000;
}

export async function runMapBiomasDiagnostic(params: {
  species: SpeciesKey;
  localities: LocalityPoint[];
  comunasGeo: any;
  communalData: MapBiomasCommunalDataset;
  cogBaseUrl: string;
  useCog30m: boolean;
  customLulcFile?: File | null;
  customFuegoFile?: File | null;
  consensus?: ConsensusResult | null;
  bufferRadiusM?: number;
  onStatus?: (msg: string) => void;
}): Promise<MapBiomasDiagnostic> {
  const {
    species,
    localities,
    comunasGeo,
    communalData,
    cogBaseUrl,
    useCog30m,
    customLulcFile,
    customFuegoFile,
    consensus,
    bufferRadiusM = 7500,
    onStatus,
  } = params;

  const aniosCom = communalData.anios;
  const a1Com = aniosCom[0];
  const a2Com = aniosCom[aniosCom.length - 1];
  const dtCom = Math.max(1, a2Com - a1Com);

  // 1. Base comunal oficial (siempre disponible y respaldo automático de borde <10% ráster)
  onStatus?.('Emparejando localidades con comunas GADM v4.1 y estadísticas MapBiomas Col. 2.0...');
  const locRows: LocalityThreatRow[] = [];
  const usedComKeys = new Set<string>();

  for (const loc of localities) {
    const cm = matchComunaForPoint(loc.lon, loc.lat, comunasGeo);
    const entry = communalData.comunas[cm.comKey];
    usedComKeys.add(cm.comKey);

    const nA = aniosCom.length;
    const idx0 = 0;
    const idx1 = nA - 1;
    const bn1 = entry?.series.bn[idx0] ?? 0;
    const bn2 = entry?.series.bn[idx1] ?? 0;
    const pf1 = entry?.series.pf[idx0] ?? 0;
    const pf2 = entry?.series.pf[idx1] ?? 0;
    const mat2 = entry?.series.mat[idx1] ?? 0;
    const agro2 = entry?.series.agro[idx1] ?? 0;
    const infra2 = entry?.series.infra[idx1] ?? 0;
    const otras2 = entry?.series.otras[idx1] ?? 0;
    const tot1 = Math.max(1, bn1 + pf1 + (entry?.series.mat[idx0] ?? 0) + (entry?.series.agro[idx0] ?? 0) + (entry?.series.infra[idx0] ?? 0) + (entry?.series.otras[idx0] ?? 0));
    const tot2 = Math.max(1, bn2 + pf2 + mat2 + agro2 + infra2 + otras2);

    const deltaBn = bn1 > 0 ? Math.round(((bn2 - bn1) / bn1) * 10000) / 100 : 0;
    const tr = entry?.trans_bn ?? { pf: 0, mat: 0, agro: 0, infra: 0, otras: 0 };
    const bruta = tr.pf + tr.mat + tr.agro + tr.infra + tr.otras;
    const pctReemPf = bruta > 0 ? Math.round((tr.pf / bruta) * 1000) / 10 : 0;
    const vecs: [string, number][] = [
      ['Plantaciones Forestales', tr.pf],
      ['Matorral / Degradación', tr.mat],
      ['Agricultura / Pasturas', tr.agro],
      ['Infraestructura / S.Veg.', tr.infra],
    ];
    vecs.sort((a, b) => b[1] - a[1]);
    const pctBn2 = Math.round((bn2 / tot2) * 10000) / 100;

    locRows.push({
      id: loc.id,
      codigo: loc.codigo,
      referencia: loc.referencia,
      lat: loc.lat,
      lon: loc.lon,
      com_key: cm.comKey,
      comuna: entry?.comuna ?? cm.comuna,
      region: entry?.region ?? cm.region,
      escala_lulc: `Comunal MapBiomas Col.2 (${a1Com}-${a2Com})`,
      area_eval_ha: Math.round(tot2 * 10) / 10,
      bn_ini_ha: Math.round(bn1 * 10) / 10,
      bn_fin_ha: Math.round(bn2 * 10) / 10,
      pct_bn_ini: Math.round((bn1 / tot1) * 10000) / 100,
      pct_bn_fin: pctBn2,
      delta_bn_pct: deltaBn,
      perdida_bn_pct: Math.max(0, -deltaBn),
      tasa_puyravaud_r: puyravaudJs(bn1, bn2, dtCom),
      pct_pf_ini: Math.round((pf1 / tot1) * 10000) / 100,
      pct_pf_fin: Math.round((pf2 / tot2) * 10000) / 100,
      pct_matorral_fin: Math.round((mat2 / tot2) * 10000) / 100,
      pct_agro_fin: Math.round((agro2 / tot2) * 10000) / 100,
      pct_infra_fin: Math.round((infra2 / tot2) * 10000) / 100,
      pct_otras_fin: Math.round((otras2 / tot2) * 10000) / 100,
      pct_reemplazo_pf: pctReemPf,
      umbral_30_bn: pctBn2 < 30 ? '< 30 %' : '≥ 30 %',
      vector_perdida_dom: bruta > 0 ? vecs[0][0] : 'Estable',
      fuego_pct_quemado: null,
      fuego_ha_quemada: null,
      fuego_freq_max: null,
      fuego_ultimo_anio: null,
    });
  }

  // Serie comunal agregada (respaldo)
  let serieAnios = [...aniosCom];
  const serieCom = {
    bn: Array(aniosCom.length).fill(0),
    pf: Array(aniosCom.length).fill(0),
    mat: Array(aniosCom.length).fill(0),
    agro: Array(aniosCom.length).fill(0),
    infra: Array(aniosCom.length).fill(0),
    otras: Array(aniosCom.length).fill(0),
  };
  const trAggCom = { pf: 0, mat: 0, agro: 0, infra: 0, otras: 0 };
  for (const ck of usedComKeys) {
    const e = communalData.comunas[ck];
    if (!e) continue;
    for (let i = 0; i < aniosCom.length; i++) {
      serieCom.bn[i] += e.series.bn[i] ?? 0;
      serieCom.pf[i] += e.series.pf[i] ?? 0;
      serieCom.mat[i] += e.series.mat[i] ?? 0;
      serieCom.agro[i] += e.series.agro[i] ?? 0;
      serieCom.infra[i] += e.series.infra[i] ?? 0;
      serieCom.otras[i] += e.series.otras[i] ?? 0;
    }
    trAggCom.pf += e.trans_bn.pf;
    trAggCom.mat += e.trans_bn.mat;
    trAggCom.agro += e.trans_bn.agro;
    trAggCom.infra += e.trans_bn.infra;
    trAggCom.otras += e.trans_bn.otras;
  }

  let modo: 'RASTER_30M' | 'COMUNAL_COL2' = 'COMUNAL_COL2';
  let fuegoDisponible = false;
  let serieHa = serieCom;
  let trResumen = [
    { destino: 'Plantaciones Forestales', ha: trAggCom.pf, color: MAPBIOMAS_COLORS.pf },
    { destino: 'Matorral', ha: trAggCom.mat, color: MAPBIOMAS_COLORS.mat },
    { destino: 'Agricultura y Pasturas', ha: trAggCom.agro, color: MAPBIOMAS_COLORS.agro },
    { destino: 'Infraestructura / S.Veg.', ha: trAggCom.infra, color: MAPBIOMAS_COLORS.infra },
    { destino: 'Otras Naturales y Agua', ha: trAggCom.otras, color: MAPBIOMAS_COLORS.otras },
  ];
  let rasterPreview: MapBiomasDiagnostic['raster_preview'] = undefined;

  // 2. Modo Ráster 30 m vía Cloud Optimized GeoTIFF (HTTP Range Requests) o GeoTIFF local
  if (useCog30m || customLulcFile) {
    try {
      let tiffLulc: GeoTIFF | null = null;
      let tiffFuego: GeoTIFF | null = null;
      let cogAnios: number[] = [1999, 2005, 2010, 2015, 2020, 2024];

      if (customLulcFile) {
        onStatus?.(`Abriendo GeoTIFF LULC local (${customLulcFile.name})...`);
        tiffLulc = await fromBlob(customLulcFile);
        if (customFuegoFile) {
          tiffFuego = await fromBlob(customFuegoFile);
        }
      } else {
        const manRes = await fetch(`${cogBaseUrl}/manifest.json`);
        if (manRes.ok) {
          const manifest: Record<string, CogManifestEntry> = await manRes.json();
          const entry = manifest[species.toLowerCase()];
          if (entry) {
            cogAnios = entry.anios;
            onStatus?.(`Conectando COG MapBiomas 30 m (${entry.lulc_mb} MB vía HTTP Range)...`);
            tiffLulc = await fromUrl(`${cogBaseUrl}/${entry.lulc}`);
            if (entry.fuego) {
              tiffFuego = await fromUrl(`${cogBaseUrl}/${entry.fuego}`);
            }
          }
        }
      }

      if (tiffLulc) {
        const imgL0 = await tiffLulc.getImage(0);
        const nBands = imgL0.getSamplesPerPixel();
        const [rx0, ry0, rx1, ry1] = imgL0.getBoundingBox();
        const rWidth = imgL0.getWidth();
        const rHeight = imgL0.getHeight();
        const resX = (rx1 - rx0) / rWidth;
        const resY = (ry1 - ry0) / rHeight;

        const imgF0 = tiffFuego ? await tiffFuego.getImage(0) : null;
        const aniosUsed = cogAnios.length === nBands ? cogAnios : Array.from({ length: nBands }, (_, i) => (i === 0 ? 1999 : 2024));
        const dtR = Math.max(1, aniosUsed[aniosUsed.length - 1] - aniosUsed[0]);

        const serieR = {
          bn: Array(nBands).fill(0),
          pf: Array(nBands).fill(0),
          mat: Array(nBands).fill(0),
          agro: Array(nBands).fill(0),
          infra: Array(nBands).fill(0),
          otras: Array(nBands).fill(0),
        };
        const trR = [0, 0, 0, 0, 0];
        let anyValidBuffer = false;

        // Extraer ventana exacta 30 m alrededor de cada localidad (radio = bufferRadiusM)
        for (let i = 0; i < locRows.length; i++) {
          const row = locRows[i];
          onStatus?.(`Extrayendo píxeles 30 m en buffer ${bufferRadiusM / 1000} km (${i + 1}/${locRows.length}: ${row.codigo})...`);
          const dLat = (bufferRadiusM * 1.08) / 111_320;
          const dLon = (bufferRadiusM * 1.08) / (111_320 * Math.cos((row.lat * Math.PI) / 180));
          const bx0 = Math.max(rx0, row.lon - dLon);
          const by0 = Math.max(ry0, row.lat - dLat);
          const bx1 = Math.min(rx1, row.lon + dLon);
          const by1 = Math.min(ry1, row.lat + dLat);
          if (bx1 <= bx0 || by1 <= by0) continue;

          const col0 = Math.max(0, Math.floor((bx0 - rx0) / resX));
          const col1 = Math.min(rWidth, Math.ceil((bx1 - rx0) / resX));
          const row0 = Math.max(0, Math.floor((ry1 - by1) / resY));
          const row1 = Math.min(rHeight, Math.ceil((ry1 - by0) / resY));
          const ww = col1 - col0;
          const wh = row1 - row0;
          if (ww <= 0 || wh <= 0) continue;

          const winXmin = rx0 + col0 * resX;
          const winXmax = rx0 + col1 * resX;
          const winYmax = ry1 - row0 * resY;
          const winYmin = ry1 - row1 * resY;

          const rasL = (await imgL0.readRasters({ window: [col0, row0, col1, row1], interleave: false })) as Uint8Array[];
          const flatL = new Uint8Array(nBands * ww * wh);
          for (let b = 0; b < nBands; b++) {
            flatL.set(rasL[b], b * ww * wh);
          }

          let flatF: Uint8Array | undefined = undefined;
          if (imgF0) {
            const rasF = (await imgF0.readRasters({ window: [col0, row0, col1, row1], interleave: false })) as Uint8Array[];
            const nf = Math.min(3, rasF.length);
            flatF = new Uint8Array(nf * ww * wh);
            for (let b = 0; b < nf; b++) {
              flatF.set(rasF[b], b * ww * wh);
            }
          }

          const stats = await analyzeBufferRasterWasm({
            lulcBands: flatL,
            nBands,
            fuegoBands: flatF,
            width: ww,
            height: wh,
            winXmin,
            winYmin,
            winXmax,
            winYmax,
            centerLon: row.lon,
            centerLat: row.lat,
            radiusM: bufferRadiusM,
            dtYears: dtR,
          });

          if (stats.valid) {
            anyValidBuffer = true;
            const bLast = nBands - 1;
            const p0 = stats.pct_by_band[0];
            const p1 = stats.pct_by_band[bLast];
            const h0 = stats.ha_by_band[0];
            const h1 = stats.ha_by_band[bLast];

            row.escala_lulc = `Ráster 30 m (${aniosUsed[0]}-${aniosUsed[bLast]})`;
            row.area_eval_ha = stats.area_mapeada_ha;
            row.bn_ini_ha = h0[0];
            row.bn_fin_ha = h1[0];
            row.pct_bn_ini = p0[0];
            row.pct_bn_fin = p1[0];
            row.delta_bn_pct = stats.delta_bn_pct;
            row.perdida_bn_pct = Math.max(0, -stats.delta_bn_pct);
            row.tasa_puyravaud_r = stats.tasa_puyravaud_r;
            row.pct_pf_ini = p0[1];
            row.pct_pf_fin = p1[1];
            row.pct_matorral_fin = p1[2];
            row.pct_agro_fin = p1[3];
            row.pct_infra_fin = p1[4];
            row.pct_otras_fin = p1[5];
            row.pct_reemplazo_pf = stats.pct_reemplazo_pf;
            row.umbral_30_bn = stats.umbral_30_bn;

            const vecs: [string, number][] = [
              ['Plantaciones Forestales', stats.tr_bn_to_ha[0]],
              ['Matorral / Degradación', stats.tr_bn_to_ha[1]],
              ['Agricultura / Pasturas', stats.tr_bn_to_ha[2]],
              ['Infraestructura / S.Veg.', stats.tr_bn_to_ha[3]],
            ];
            vecs.sort((a, b) => b[1] - a[1]);
            row.vector_perdida_dom = vecs[0][1] > 0 ? vecs[0][0] : 'Estable';

            if (stats.fuego_pct_quemado !== null) {
              fuegoDisponible = true;
              row.fuego_pct_quemado = stats.fuego_pct_quemado;
              row.fuego_ha_quemada = stats.fuego_ha_quemada;
              row.fuego_freq_max = stats.fuego_freq_max;
              row.fuego_ultimo_anio = stats.fuego_ultimo_anio;
            }

            for (let b = 0; b < nBands; b++) {
              serieR.bn[b] += stats.ha_by_band[b][0];
              serieR.pf[b] += stats.ha_by_band[b][1];
              serieR.mat[b] += stats.ha_by_band[b][2];
              serieR.agro[b] += stats.ha_by_band[b][3];
              serieR.infra[b] += stats.ha_by_band[b][4];
              serieR.otras[b] += stats.ha_by_band[b][5];
            }
            for (let g = 0; g < 5; g++) {
              trR[g] += stats.tr_bn_to_ha[g];
            }
          }
        }

        if (anyValidBuffer) {
          modo = 'RASTER_30M';
          serieAnios = aniosUsed;
          serieHa = serieR;
          trResumen = [
            { destino: 'Plantaciones Forestales', ha: Math.round(trR[0]), color: MAPBIOMAS_COLORS.pf },
            { destino: 'Matorral', ha: Math.round(trR[1]), color: MAPBIOMAS_COLORS.mat },
            { destino: 'Agricultura y Pasturas', ha: Math.round(trR[2]), color: MAPBIOMAS_COLORS.agro },
            { destino: 'Infraestructura / S.Veg.', ha: Math.round(trR[3]), color: MAPBIOMAS_COLORS.infra },
            { destino: 'Otras Naturales y Agua', ha: Math.round(trR[4]), color: MAPBIOMAS_COLORS.otras },
          ];
        }

        // 3. Cargar capas cartográficas regionales completas (sin recortes rectangulares parciales),
        //    con respaldo automático al overview del COG 30 m de la especie o GeoTIFF local
        onStatus?.('Generando capas regionales de Fuego Col. 1 y amenazas MapBiomas...');
        const regionalPreview = !customLulcFile
          ? await loadRegionalThreatLayers(cogBaseUrl, species, 'species_regions')
          : null;

        if (regionalPreview) {
          rasterPreview = regionalPreview;
        } else {
          const maxDim = 960;
          const scale = Math.min(1, maxDim / Math.max(rWidth, rHeight));
          const pw = Math.max(64, Math.round(rWidth * scale));
          const ph = Math.max(64, Math.round(rHeight * scale));

          const ovL = (await tiffLulc.readRasters({
            samples: nBands >= 2 ? [0, nBands - 1] : [0],
            width: pw,
            height: ph,
            interleave: false,
          })) as Uint8Array[];
          const lulcIni = ovL[0];
          const lulcFin = nBands >= 2 ? ovL[1] : ovL[0];

          let fuegoFreqOv: Uint8Array | undefined = undefined;
          if (tiffFuego) {
            const ovF = (await tiffFuego.readRasters({
              samples: [0],
              width: pw,
              height: ph,
              interleave: false,
            })) as Uint8Array[];
            fuegoFreqOv = ovF[0];
          }

          const rgbaLulc = await renderMapBiomasRgbaWasm(lulcIni, lulcFin, undefined, 0);
          const rgbaAmen = await renderMapBiomasRgbaWasm(lulcIni, lulcFin, fuegoFreqOv, 1);

          // Construir también capas separadas de fuego y pérdida desde el COG de la especie
          const fuegoSep = new Uint8ClampedArray(lulcFin.length * 4);
          const lossSep = new Uint8ClampedArray(lulcFin.length * 4);
          const pfSep = new Uint8ClampedArray(lulcFin.length * 4);
          let tieneLoss = false;
          let tieneFuego = false;

          for (let idx = 0; idx < lulcFin.length; idx++) {
            const ci = lulcIni[idx];
            const cf = lulcFin[idx];
            const o = idx * 4;
            const isBnIni = ci === 3 || ci === 59 || ci === 60 || ci === 67;
            const isBnFin = cf === 3 || cf === 59 || cf === 60 || cf === 67;
            if (isBnIni && cf !== 0 && cf !== 27 && !isBnFin) {
              tieneLoss = true;
              lossSep[o] = 245; lossSep[o + 1] = 158; lossSep[o + 2] = 11; lossSep[o + 3] = 228;
            }
            if (cf === 9) {
              pfSep[o] = 168; pfSep[o + 1] = 85; pfSep[o + 2] = 247; pfSep[o + 3] = 148;
            }
            if (fuegoFreqOv && fuegoFreqOv[idx] > 0 && cf !== 0 && cf !== 27 && cf !== 33) {
              tieneFuego = true;
              const fq = fuegoFreqOv[idx];
              if (fq >= 2) {
                fuegoSep[o] = 220; fuegoSep[o + 1] = 30; fuegoSep[o + 2] = 38; fuegoSep[o + 3] = 245;
              } else {
                fuegoSep[o] = 255; fuegoSep[o + 1] = 82; fuegoSep[o + 2] = 28; fuegoSep[o + 3] = 228;
              }
            }
          }

          rasterPreview = {
            bounds: [rx0, ry0, rx1, ry1],
            width: pw,
            height: ph,
            lulc_rgba: new Uint8ClampedArray(rgbaLulc.buffer, rgbaLulc.byteOffset, rgbaLulc.byteLength),
            amenazas_rgba: new Uint8ClampedArray(rgbaAmen.buffer, rgbaAmen.byteOffset, rgbaAmen.byteLength),
            fuego_rgba: fuegoSep,
            loss_rgba: lossSep,
            plantaciones_rgba: pfSep,
            regional_scope: 'species_bbox',
            tiene_loss: tieneLoss,
            tiene_fuego: tieneFuego,
          };
        }
      }
    } catch (err) {
      console.warn('COG 30 m no disponible; usando estadísticas comunales Col. 2.0:', err);
    }
  }

  trResumen.sort((a, b) => b.ha - a.ha);

  // 4. Integrar estructura genética (Moritz, 1994) si el módulo bayesiano está listo
  const clustersExposure: ClusterExposureRow[] = [];
  if (consensus && consensus.populations.length > 0) {
    const popByCode = new Map(consensus.populations.map((p) => [p.pop_name.trim().toUpperCase(), p]));
    for (let i = 0; i < locRows.length; i++) {
      const row = locRows[i];
      const match = popByCode.get(row.codigo.trim().toUpperCase()) ?? consensus.populations[i];
      if (match) {
        row.cluster_dom = `K${match.cluster_dom}`;
        row.q_max = match.q_max;
        row.estado_mezcla = match.estado_mezcla;
        row.q_values = match.q;
      }
    }

    for (let c = 0; c < consensus.k; c++) {
      let wSum = 0;
      let rSum = 0;
      let bnSum = 0;
      let pfSum = 0;
      let fSum = 0;
      let fWSum = 0;
      const domLocs: string[] = [];

      for (const row of locRows) {
        const qk = row.q_values?.[c] ?? 0;
        if (qk <= 0) continue;
        wSum += qk;
        rSum += qk * (row.tasa_puyravaud_r ?? 0);
        bnSum += qk * row.pct_bn_fin;
        pfSum += qk * row.pct_pf_fin;
        if (row.fuego_pct_quemado !== null) {
          fSum += qk * row.fuego_pct_quemado;
          fWSum += qk;
        }
        if (row.cluster_dom === `K${c + 1}`) {
          domLocs.push(row.codigo);
        }
      }

      if (wSum > 0) {
        clustersExposure.push({
          cluster: `K${c + 1}`,
          color: CLUSTER_PALETTE[c % CLUSTER_PALETTE.length],
          localidades_dom: domLocs.join(', ') || '—',
          n_localidades_dom: domLocs.length,
          peso_ancestria: Math.round(wSum * 100) / 100,
          tasa_r_bn_pond: Math.round((rSum / wSum) * 1000) / 1000,
          pct_bn_2024_pond: Math.round((bnSum / wSum) * 10) / 10,
          pct_plantaciones_pond: Math.round((pfSum / wSum) * 10) / 10,
          fuego_pct_quemado_pond: fWSum > 0 ? Math.round((fSum / fWSum) * 10) / 10 : null,
        });
      }
    }
    clustersExposure.sort((a, b) => a.tasa_r_bn_pond - b.tasa_r_bn_pond);
  }

  // 5. Consolidado de la especie
  const bnTotIni = serieHa.bn[0] ?? 0;
  const bnTotFin = serieHa.bn[serieHa.bn.length - 1] ?? 0;
  const pfTotIni = serieHa.pf[0] ?? 0;
  const pfTotFin = serieHa.pf[serieHa.pf.length - 1] ?? 0;
  const dtSp = Math.max(1, serieAnios[serieAnios.length - 1] - serieAnios[0]);
  const deltaBnSp = bnTotIni > 0 ? Math.round(((bnTotFin - bnTotIni) / bnTotIni) * 1000) / 10 : 0;
  const rBnSp = puyravaudJs(bnTotIni, bnTotFin, dtSp);
  const nPerdida = locRows.filter((r) => r.perdida_bn_pct > 1.0).length;
  const nBajo30 = locRows.filter((r) => r.pct_bn_fin < 30.0).length;
  const subcriterio =
    (rBnSp !== null && rBnSp < -0.2) || nPerdida >= Math.ceil(locRows.length / 2)
      ? 'EVIDENCIA CUANTITATIVA DE DISMINUCIÓN CONTINUA DEL HÁBITAT — Subcriterio B(b)(iii) RESPALDADO'
      : 'Pérdida neta moderada o estable — evaluar fragmentación local';

  const comunasUniq = Array.from(new Set(locRows.map((r) => r.comuna))).sort();

  return {
    modo,
    fuego_disponible: fuegoDisponible,
    anio_inicio: serieAnios[0],
    anio_fin: serieAnios[serieAnios.length - 1],
    comunas_analizadas: comunasUniq,
    bn_tot_ini_ha: Math.round(bnTotIni),
    bn_tot_fin_ha: Math.round(bnTotFin),
    delta_bn_sp: deltaBnSp,
    r_bn_sp: rBnSp,
    pf_tot_ini_ha: Math.round(pfTotIni),
    pf_tot_fin_ha: Math.round(pfTotFin),
    n_loc_perdida_bn: nPerdida,
    n_loc_bajo_umbral30: nBajo30,
    subcriterio_b_b_iii: subcriterio,
    serie_anios: serieAnios,
    serie_ha: serieHa,
    transiciones_bn: trResumen,
    localidades: locRows,
    clusters_exposure: clustersExposure,
    raster_preview: rasterPreview,
  };
}
