import type { ConsensusResult, EooAooResult, LocalityPoint } from '../types/models';
import { CLUSTER_PALETTE } from './speciesConfig';

export interface IdwAncestryOptions {
  enabled: boolean;
  radiusKm: number;
  power: number;
  clipToEoo: boolean;
  gridSize?: number;
}

export interface IdwSurfaceResult {
  bounds: [number, number, number, number]; // [xmin, ymin, xmax, ymax] WGS84
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  radiusKm: number;
  power: number;
  k: number;
  validPixels: number;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function pointInRing(lon: number, lat: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-15) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

interface PolyWithBbox {
  rings: number[][][];
  xmin: number;
  ymin: number;
  xmax: number;
  ymax: number;
}

function preparePolys(polys: number[][][][]): PolyWithBbox[] {
  const out: PolyWithBbox[] = [];
  for (const poly of polys) {
    const outer = poly[0];
    if (!outer || outer.length < 3) continue;
    let xmin = Infinity, ymin = Infinity, xmax = -Infinity, ymax = -Infinity;
    for (const pt of outer) {
      if (pt[0] < xmin) xmin = pt[0];
      if (pt[0] > xmax) xmax = pt[0];
      if (pt[1] < ymin) ymin = pt[1];
      if (pt[1] > ymax) ymax = pt[1];
    }
    out.push({ rings: poly, xmin, ymin, xmax, ymax });
  }
  return out;
}

function pointInAnyPoly(lon: number, lat: number, polys: PolyWithBbox[]): boolean {
  for (const p of polys) {
    if (lon < p.xmin || lon > p.xmax || lat < p.ymin || lat > p.ymax) continue;
    if (!pointInRing(lon, lat, p.rings[0])) continue;
    let inHole = false;
    for (let h = 1; h < p.rings.length; h++) {
      if (pointInRing(lon, lat, p.rings[h])) {
        inHole = true;
        break;
      }
    }
    if (!inHole) return true;
  }
  return false;
}

/**
 * Calcula una superficie exploratoria RGBA de ancestría interpolada por IDW (tipo tess3r)
 * con distancias métricas corregidas por latitud, doble enmascaramiento (EOO terrestre + radio máximo)
 * y opacidad modulada por certeza normalizada (Q_max - 1/K) / (1 - 1/K).
 */
export function computeIdwAncestrySurface(
  consensus: ConsensusResult | null,
  localities: LocalityPoint[],
  eooAoo: EooAooResult | null,
  options: IdwAncestryOptions
): IdwSurfaceResult | null {
  if (!options.enabled || !consensus || consensus.populations.length === 0 || localities.length === 0) {
    return null;
  }

  const K = consensus.k;
  const byCode = new Map(localities.map((l) => [l.codigo.trim().toUpperCase(), l]));
  const isGeneric = consensus.populations.every((p) => /^P\d+$/i.test(p.pop_name));
  const allowPositional = isGeneric && consensus.populations.length === localities.length;

  const sites: { lon: number; lat: number; q: number[] }[] = [];
  consensus.populations.forEach((p, idx) => {
    const loc = byCode.get(p.pop_name.trim().toUpperCase()) ?? (allowPositional ? localities[idx] : undefined);
    if (loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lon)) {
      sites.push({ lon: loc.lon, lat: loc.lat, q: p.q });
    }
  });
  if (sites.length === 0) return null;

  const radiusKm = Math.max(5, Math.min(500, options.radiusKm));
  const radiusM = radiusKm * 1000;
  const power = Math.max(0.5, Math.min(6.0, options.power));
  const gridSize = Math.max(80, Math.min(360, Math.round(options.gridSize ?? 240)));

  // Bounding box: unión de buffers de sitios, opcionalmente intersectada con la caja del EOO terrestre
  let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
  for (const s of sites) {
    const cosL = Math.max(0.15, Math.cos((s.lat * Math.PI) / 180));
    const dLat = radiusM / 111_320;
    const dLon = radiusM / (111_320 * cosL);
    if (s.lon - dLon < minLon) minLon = s.lon - dLon;
    if (s.lon + dLon > maxLon) maxLon = s.lon + dLon;
    if (s.lat - dLat < minLat) minLat = s.lat - dLat;
    if (s.lat + dLat > maxLat) maxLat = s.lat + dLat;
  }

  const eooPolys =
    options.clipToEoo && eooAoo && eooAoo.eoo_terrestrial_polys.length > 0
      ? preparePolys(eooAoo.eoo_terrestrial_polys)
      : [];

  if (eooPolys.length > 0) {
    let eMinLon = Infinity, eMaxLon = -Infinity, eMinLat = Infinity, eMaxLat = -Infinity;
    for (const p of eooPolys) {
      if (p.xmin < eMinLon) eMinLon = p.xmin;
      if (p.xmax > eMaxLon) eMaxLon = p.xmax;
      if (p.ymin < eMinLat) eMinLat = p.ymin;
      if (p.ymax > eMaxLat) eMaxLat = p.ymax;
    }
    const interMinLon = Math.max(minLon, eMinLon);
    const interMaxLon = Math.min(maxLon, eMaxLon);
    const interMinLat = Math.max(minLat, eMinLat);
    const interMaxLat = Math.min(maxLat, eMaxLat);
    if (interMaxLon > interMinLon && interMaxLat > interMinLat) {
      minLon = interMinLon;
      maxLon = interMaxLon;
      minLat = interMinLat;
      maxLat = interMaxLat;
    }
  }

  minLon = Math.max(-180, minLon);
  maxLon = Math.min(180, maxLon);
  minLat = Math.max(-85, minLat);
  maxLat = Math.min(85, maxLat);
  if (maxLon <= minLon || maxLat <= minLat) return null;

  // Mantener proporción de píxel aproximadamente cuadrada en metros
  const midLat = 0.5 * (minLat + maxLat);
  const cosMid = Math.max(0.15, Math.cos((midLat * Math.PI) / 180));
  const spanX = (maxLon - minLon) * cosMid;
  const spanY = maxLat - minLat;
  let width: number;
  let height: number;
  if (spanY >= spanX) {
    height = gridSize;
    width = Math.max(48, Math.round(gridSize * (spanX / Math.max(1e-6, spanY))));
  } else {
    width = gridSize;
    height = Math.max(48, Math.round(gridSize * (spanY / Math.max(1e-6, spanX))));
  }

  const paletteRgb = Array.from({ length: K }, (_, c) => hexToRgb(CLUSTER_PALETTE[c % CLUSTER_PALETTE.length]));
  const qInterp = new Float64Array(K);
  const dLonStep = (maxLon - minLon) / width;
  const dLatStep = (maxLat - minLat) / height;

  const evaluateGrid = (useEooMask: boolean) => {
    const rgba = new Uint8ClampedArray(width * height * 4);
    let validPixels = 0;

    for (let row = 0; row < height; row++) {
      const lat = maxLat - (row + 0.5) * dLatStep;
      const cosRow = Math.max(0.15, Math.cos((lat * Math.PI) / 180));
      const rowOff = row * width;

      for (let col = 0; col < width; col++) {
        const lon = minLon + (col + 0.5) * dLonStep;

        // 1. Comprobar máscara de radio máximo y acumular pesos IDW en una sola pasada
        let minDist = Infinity;
        let wSum = 0;
        qInterp.fill(0);

        for (let sIdx = 0; sIdx < sites.length; sIdx++) {
          const s = sites[sIdx];
          const dx = (lon - s.lon) * 111_320 * cosRow;
          const dy = (lat - s.lat) * 111_320;
          const dist = Math.hypot(dx, dy);
          if (dist < minDist) minDist = dist;
          const w = 1.0 / Math.pow(dist + 250.0, power);
          wSum += w;
          const sq = s.q;
          for (let c = 0; c < K; c++) {
            qInterp[c] += w * (sq[c] ?? 0);
          }
        }

        if (minDist > radiusM) continue;
        if (useEooMask && !pointInAnyPoly(lon, lat, eooPolys)) continue;

        let bestC = 0;
        let qMax = -1;
        const invW = 1.0 / Math.max(wSum, 1e-18);
        for (let c = 0; c < K; c++) {
          const v = qInterp[c] * invW;
          if (v > qMax) {
            qMax = v;
            bestC = c;
          }
        }

        // Certeza normalizada [0, 1] -> opacidad [0.16, 0.64] (equivalente a notebook BYC)
        const certeza =
          K > 1 ? Math.max(0, Math.min(1, (qMax - 1 / K) / Math.max(1 - 1 / K, 1e-6))) : 1;
        const alpha = Math.round((0.16 + 0.48 * certeza) * 255);
        const [r, g, b] = paletteRgb[bestC];
        const o = (rowOff + col) * 4;
        rgba[o] = r;
        rgba[o + 1] = g;
        rgba[o + 2] = b;
        rgba[o + 3] = alpha;
        validPixels++;
      }
    }

    return { rgba, validPixels };
  };

  let res = evaluateGrid(eooPolys.length > 0);
  // Respaldo automático si el EOO es nulo/degenerado y dejó 0 píxeles válidos
  if (res.validPixels === 0 && eooPolys.length > 0) {
    res = evaluateGrid(false);
  }
  if (res.validPixels === 0) return null;

  return {
    bounds: [minLon, minLat, maxLon, maxLat],
    width,
    height,
    rgba: res.rgba,
    radiusKm,
    power,
    k: K,
    validPixels: res.validPixels,
  };
}
