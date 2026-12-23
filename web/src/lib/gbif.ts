import type {
  ActiveSpeciesProfile,
  FloraRecord,
  LocalityPoint,
  OccurrencePoint,
  OccurrenceSourceMode,
} from '../types/models';
import { SPECIES_CATALOG, matchEnvelope } from './speciesConfig';

const GBIF_API = 'https://api.gbif.org/v1';

interface ReferenceCentroid {
  name: string;
  lat: number;
  lon: number;
  radiusKm: number;
  kind?: 'institution' | 'centroid';
}

// Respaldo mínimo si reference_centroids.json aún no se ha cargado
const FALLBACK_REFERENCE_POINTS: ReferenceCentroid[] = [
  { name: 'GBIF HQ (Copenhagen)', lat: 55.7024, lon: 12.5597, radiusKm: 1.5, kind: 'institution' },
  { name: 'Royal Botanic Gardens Kew', lat: 51.4787, lon: -0.2956, radiusKm: 1.5, kind: 'institution' },
  { name: 'MNHN / Herbario SGO (Santiago)', lat: -33.4422, lon: -70.6819, radiusKm: 1.2, kind: 'institution' },
  { name: 'Herbario CONC (UdeC)', lat: -36.8286, lon: -73.0358, radiusKm: 0.6, kind: 'institution' },
  { name: 'Centroid Chile (CL)', lat: -35.6751, lon: -71.543, radiusKm: 1.5, kind: 'centroid' },
  { name: 'Centroid Argentina (AR)', lat: -38.4161, lon: -63.6167, radiusKm: 1.5, kind: 'centroid' },
];

let cachedReferenceCentroids: ReferenceCentroid[] | null = null;

async function getReferenceCentroids(): Promise<ReferenceCentroid[]> {
  if (cachedReferenceCentroids) return cachedReferenceCentroids;
  try {
    const base = typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL ? import.meta.env.BASE_URL : '/';
    const res = await fetch(`${base}data/reference_centroids.json`);
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        cachedReferenceCentroids = data;
        return data;
      }
    }
  } catch {
    // Fallback offline silencioso
  }
  cachedReferenceCentroids = FALLBACK_REFERENCE_POINTS;
  return cachedReferenceCentroids;
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 6371.0088 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function medianNum(arr: number[]): number {
  if (arr.length === 0) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m] : 0.5 * (s[m - 1] + s[m]);
}

export interface GbifTaxonSuggestion {
  key: number;
  canonicalName: string;
  scientificName: string;
  family?: string;
  rank?: string;
  kingdom?: string;
}

export interface GbifTaxonResolution {
  usageKey: number;
  scientificName: string;
  canonicalName: string;
  family?: string;
  rank?: string;
  matchType?: string;
  confidence?: number;
}

export async function suggestGbifSpecies(query: string): Promise<GbifTaxonSuggestion[]> {
  const q = query.trim();
  if (q.length < 3) return [];
  const res = await fetch(`${GBIF_API}/species/suggest?q=${encodeURIComponent(q)}&limit=8`);
  if (!res.ok) return [];
  const arr = await res.json();
  if (!Array.isArray(arr)) return [];
  const seen = new Set<string>();
  const out: GbifTaxonSuggestion[] = [];
  for (const item of arr) {
    const key = Number(item.key ?? item.usageKey);
    const canonical = String(item.canonicalName ?? item.scientificName ?? '').trim();
    if (!key || !canonical || seen.has(canonical.toLowerCase())) continue;
    seen.add(canonical.toLowerCase());
    out.push({
      key,
      canonicalName: canonical,
      scientificName: String(item.scientificName ?? canonical),
      family: item.family ? String(item.family) : undefined,
      rank: item.rank ? String(item.rank) : undefined,
      kingdom: item.kingdom ? String(item.kingdom) : undefined,
    });
  }
  return out;
}

export async function resolveGbifTaxon(scientificName: string): Promise<GbifTaxonResolution> {
  const res = await fetch(`${GBIF_API}/species/match?name=${encodeURIComponent(scientificName.trim())}`);
  if (!res.ok) throw new Error(`Error GBIF Backbone (${res.status})`);
  const data = await res.json();
  const usageKey = Number(data.usageKey);
  if (!usageKey) {
    throw new Error(`No se encontró usageKey en GBIF Backbone para "${scientificName}".`);
  }
  return {
    usageKey,
    scientificName: String(data.scientificName ?? scientificName),
    canonicalName: String(data.canonicalName ?? data.species ?? scientificName),
    family: data.family ? String(data.family) : undefined,
    rank: data.rank ? String(data.rank) : undefined,
    matchType: data.matchType ? String(data.matchType) : undefined,
    confidence: typeof data.confidence === 'number' ? data.confidence : undefined,
  };
}

export interface GbifCurationOptions {
  sourceMode?: OccurrenceSourceMode;
  countries?: string[];
  yearMin?: number | null;
  yearMax?: number | null;
  maxPerQuery?: number;
  applyPresetEnvelopes?: boolean;
  dropMissingUncertainty?: boolean;
  filterOutliers?: boolean;
}

export interface GbifCurationReport {
  scientificName: string;
  taxonKey: number;
  queriedAtIso: string;
  sourceMode: OccurrenceSourceMode;
  countries: string[];
  queryUrls: string[];
  rawDownloaded: number;
  apiTotal: number;
  truncatedByCap: boolean;
  droppedFossil: number;
  droppedCultivated: number;
  droppedZeroEqual: number;
  droppedInstitutions: number;
  droppedUncertainty: number;
  droppedMissingUncertainty: number;
  droppedEnvelope: number;
  flaggedOutliers: number;
  droppedOutliers: number;
  validNoUncertainty: number;
  finalUniqueCount: number;
  occurrences: OccurrencePoint[];
}

export async function fetchAndCurateSpeciesGbif(
  profile: ActiveSpeciesProfile,
  csvLocalities: LocalityPoint[],
  includeCsvInUicn: boolean,
  maxUncertaintyM: number,
  onStatus?: (msg: string) => void,
  options: GbifCurationOptions = {}
): Promise<GbifCurationReport> {
  const sourceMode: OccurrenceSourceMode = options.sourceMode ?? 'GBIF_PLUS_CSV';
  const dropMissingUncertainty = Boolean(options.dropMissingUncertainty);
  const filterOutliers = Boolean(options.filterOutliers);
  const applyPresetEnvelopes =
    options.applyPresetEnvelopes !== undefined
      ? options.applyPresetEnvelopes
      : Boolean(profile.isPreset && profile.useEnvelopes);
  const maxPerQuery = Math.max(300, Math.min(10000, Math.round(options.maxPerQuery ?? 3000)));
  const queriedAtIso = new Date().toISOString();

  // Modo estricto offline (0 peticiones a api.gbif.org)
  if (sourceMode === 'CSV_ONLY') {
    let droppedZeroEqual = 0;
    const seen = new Set<string>();
    const unique: OccurrencePoint[] = [];
    for (const loc of csvLocalities) {
      if (
        !Number.isFinite(loc.lat) ||
        !Number.isFinite(loc.lon) ||
        Math.abs(loc.lat) < 1e-6 ||
        Math.abs(loc.lon) < 1e-6
      ) {
        droppedZeroEqual++;
        continue;
      }
      const key = `${loc.lat.toFixed(4)}_${loc.lon.toFixed(4)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const sub =
        profile.isPreset && profile.presetKey && applyPresetEnvelopes
          ? matchEnvelope(profile.presetKey, loc.lat, loc.lon) ??
            SPECIES_CATALOG[profile.presetKey].envolventes[0]?.nombre ??
            'CSV local'
          : loc.referencia || 'CSV local';
      unique.push({
        lon: loc.lon,
        lat: loc.lat,
        source: 'CSV',
        subpoblacion: sub,
      });
    }
    return {
      scientificName: profile.scientificName,
      taxonKey: 0,
      queriedAtIso,
      sourceMode: 'CSV_ONLY',
      countries: [],
      queryUrls: [],
      rawDownloaded: csvLocalities.length,
      apiTotal: csvLocalities.length,
      truncatedByCap: false,
      droppedFossil: 0,
      droppedCultivated: 0,
      droppedZeroEqual,
      droppedInstitutions: 0,
      droppedUncertainty: 0,
      droppedMissingUncertainty: 0,
      droppedEnvelope: 0,
      flaggedOutliers: 0,
      droppedOutliers: 0,
      validNoUncertainty: unique.length,
      finalUniqueCount: unique.length,
      occurrences: unique,
    };
  }

  const countries = (options.countries ?? profile.countries)
    .map((c) => c.trim().toUpperCase())
    .filter((c) => /^[A-Z]{2}$/.test(c));

  onStatus?.(`Resolviendo taxonomía GBIF Backbone (${profile.scientificName})...`);
  const resolved = await resolveGbifTaxon(profile.scientificName);
  const taxonKey = resolved.usageKey;
  const referencePoints = await getReferenceCentroids();

  const yearMin = options.yearMin && Number.isFinite(options.yearMin) ? Math.round(options.yearMin) : null;
  const yearMax = options.yearMax && Number.isFinite(options.yearMax) ? Math.round(options.yearMax) : null;
  const yearParam =
    yearMin && yearMax
      ? `&year=${Math.min(yearMin, yearMax)},${Math.max(yearMin, yearMax)}`
      : yearMin
        ? `&year=${yearMin},${new Date().getFullYear()}`
        : yearMax
          ? `&year=1800,${yearMax}`
          : '';

  // Descargar ocurrencias por país o globalmente (si countries está vacío)
  let raw: any[] = [];
  let apiTotal = 0;
  const queryUrls: string[] = [];
  const targets: (string | null)[] = countries.length > 0 ? countries : [null];

  for (const country of targets) {
    let offset = 0;
    const limit = 300;
    const countryParam = country ? `&country=${country}` : '';
    const baseQ = `${GBIF_API}/occurrence/search?taxonKey=${taxonKey}${countryParam}${yearParam}&hasCoordinate=true&hasGeospatialIssue=false&occurrenceStatus=PRESENT`;
    queryUrls.push(baseQ);
    while (offset < maxPerQuery) {
      const url = `${baseQ}&limit=${limit}&offset=${offset}`;
      const res = await fetch(url);
      if (!res.ok) break;
      const data = await res.json();
      if (offset === 0) apiTotal += Number(data.count ?? 0);
      const batch = Array.isArray(data.results) ? data.results : [];
      raw = raw.concat(batch);
      if (data.endOfRecords || batch.length < limit) break;
      offset += limit;
      onStatus?.(`Descargando GBIF (${country ?? 'Global'}): ${raw.length} registros...`);
    }
  }

  let droppedFossil = 0;
  let droppedCultivated = 0;
  let droppedZeroEqual = 0;
  let droppedInstitutions = 0;
  let droppedUncertainty = 0;
  let droppedMissingUncertainty = 0;
  let droppedEnvelope = 0;
  let validNoUncertainty = 0;

  const curatedGbif: OccurrencePoint[] = [];

  for (const r of raw) {
    const lat = Number(r.decimalLatitude);
    const lon = Number(r.decimalLongitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

    // Prueba CoordinateCleaner #1: coordenadas cero o lat == lon
    if (Math.abs(lat) < 1e-6 || Math.abs(lon) < 1e-6 || Math.abs(Math.abs(lat) - Math.abs(lon)) < 1e-5) {
      droppedZeroEqual++;
      continue;
    }

    const bor = String(r.basisOfRecord ?? '').toUpperCase();
    if (bor === 'FOSSIL_SPECIMEN') {
      droppedFossil++;
      continue;
    }
    const est = String(r.establishmentMeans ?? '').toUpperCase();
    const deg = String(r.degreeOfEstablishment ?? '').toUpperCase();
    if (
      bor === 'LIVING_SPECIMEN' ||
      est.includes('INTRODUCED') ||
      est.includes('MANAGED') ||
      deg.includes('CULTIVATED') ||
      deg.includes('CAPTIVE')
    ) {
      droppedCultivated++;
      continue;
    }

    const unc =
      r.coordinateUncertaintyInMeters !== undefined && r.coordinateUncertaintyInMeters !== null
        ? Number(r.coordinateUncertaintyInMeters)
        : NaN;

    // Prueba CoordinateCleaner #2: instituciones, herbarios y centroides de países globales
    const nearInst = referencePoints.some((inst) => {
      if (Math.abs(lat - inst.lat) > 0.1 || Math.abs(lon - inst.lon) > 0.15) return false;
      const d = haversineKm(lat, lon, inst.lat, inst.lon);
      if (d > inst.radiusKm) return false;
      if (inst.kind === 'centroid' || inst.name.startsWith('Centroide') || inst.name.startsWith('Centroid')) {
        return !Number.isFinite(unc) || unc > 5000;
      }
      return true;
    });
    if (nearInst) {
      droppedInstitutions++;
      continue;
    }

    if (Number.isFinite(unc)) {
      if (unc > maxUncertaintyM) {
        droppedUncertainty++;
        continue;
      }
    } else if (dropMissingUncertainty) {
      droppedMissingUncertainty++;
      continue;
    } else {
      validNoUncertainty++;
    }

    let sub = String(r.stateProvince || r.countryCode || 'Global');
    if (profile.isPreset && profile.presetKey && applyPresetEnvelopes) {
      const matched = matchEnvelope(profile.presetKey, lat, lon);
      if (!matched) {
        droppedEnvelope++;
        continue;
      }
      sub = matched;
    }

    curatedGbif.push({
      lon,
      lat,
      source: 'GBIF',
      uncertaintyM: Number.isFinite(unc) ? unc : undefined,
      year: r.year ? Number(r.year) : undefined,
      subpoblacion: sub,
    });
  }

  // Prueba CoordinateCleaner #3: outliers geográficos (vecino más cercano > mediana + 5*MAD y > 100 km)
  let flaggedOutliers = 0;
  let droppedOutliers = 0;
  const outlierMask = new Array<boolean>(curatedGbif.length).fill(false);
  if (curatedGbif.length >= 10) {
    const nnDists = curatedGbif.map((p, i) => {
      let best = Infinity;
      for (let j = 0; j < curatedGbif.length; j++) {
        if (i === j) continue;
        const d = haversineKm(p.lat, p.lon, curatedGbif[j].lat, curatedGbif[j].lon);
        if (d < best) best = d;
      }
      return best;
    });
    const med = medianNum(nnDists);
    const mad = medianNum(nnDists.map((d) => Math.abs(d - med))) * 1.4826;
    const cutoff = Math.max(100, med + 5 * Math.max(mad, 5));
    for (let i = 0; i < curatedGbif.length; i++) {
      if (nnDists[i] > cutoff) {
        outlierMask[i] = true;
        flaggedOutliers++;
      }
    }
  }

  const curated: OccurrencePoint[] = [];
  for (let i = 0; i < curatedGbif.length; i++) {
    if (filterOutliers && outlierMask[i]) {
      droppedOutliers++;
      continue;
    }
    curated.push(curatedGbif[i]);
  }

  if (sourceMode === 'GBIF_PLUS_CSV' && includeCsvInUicn) {
    for (const loc of csvLocalities) {
      const sub =
        profile.isPreset && profile.presetKey
          ? matchEnvelope(profile.presetKey, loc.lat, loc.lon) ??
            SPECIES_CATALOG[profile.presetKey].envolventes[0]?.nombre ??
            'Distribución nativa'
          : loc.referencia || 'CSV local';
      curated.push({
        lon: loc.lon,
        lat: loc.lat,
        source: 'CSV',
        subpoblacion: sub,
      });
    }
  }

  // Deduplicación espacial a 4 decimales (~11 m)
  const seen = new Set<string>();
  const unique: OccurrencePoint[] = [];
  for (const pt of curated) {
    const key = `${pt.lat.toFixed(4)}_${pt.lon.toFixed(4)}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(pt);
    }
  }

  return {
    scientificName: resolved.scientificName,
    taxonKey,
    queriedAtIso,
    sourceMode,
    countries,
    queryUrls,
    rawDownloaded: raw.length,
    apiTotal,
    truncatedByCap: apiTotal > raw.length,
    droppedFossil,
    droppedCultivated,
    droppedZeroEqual,
    droppedInstitutions,
    droppedUncertainty,
    droppedMissingUncertainty,
    droppedEnvelope,
    flaggedOutliers,
    droppedOutliers,
    validNoUncertainty,
    finalUniqueCount: unique.length,
    occurrences: unique,
  };
}

/**
 * Descarga flora vascular acompañante (Tracheophyta, phylumKey=7707728) alrededor del encuadre de localidades.
 */
export async function fetchCompanionFloraGbif(
  localities: LocalityPoint[],
  maxRecords: number = 1500,
  onStatus?: (msg: string) => void
): Promise<FloraRecord[]> {
  if (localities.length === 0) return [];
  const clusters: { minLon: number; maxLon: number; minLat: number; maxLat: number }[] = [];
  const pad = 0.09; // ~10 km

  for (const l of localities) {
    let merged = false;
    for (const c of clusters) {
      if (l.lon >= c.minLon - 0.35 && l.lon <= c.maxLon + 0.35 && l.lat >= c.minLat - 0.35 && l.lat <= c.maxLat + 0.35) {
        c.minLon = Math.min(c.minLon, l.lon - pad);
        c.maxLon = Math.max(c.maxLon, l.lon + pad);
        c.minLat = Math.min(c.minLat, l.lat - pad);
        c.maxLat = Math.max(c.maxLat, l.lat + pad);
        merged = true;
        break;
      }
    }
    if (!merged) {
      clusters.push({
        minLon: l.lon - pad,
        maxLon: l.lon + pad,
        minLat: l.lat - pad,
        maxLat: l.lat + pad,
      });
    }
  }

  // Limitar a máximo 10 parches si el usuario carga cientos de puntos de GBIF sin localidades muestreadas
  const activeClusters = clusters.slice(0, 10);
  const perClusterMax = Math.max(150, Math.floor(maxRecords / activeClusters.length));
  const records: FloraRecord[] = [];
  const seen = new Set<string>();

  for (let ci = 0; ci < activeClusters.length; ci++) {
    const c = activeClusters[ci];
    const minLon = Math.max(-180, c.minLon);
    const maxLon = Math.min(180, c.maxLon);
    const minLat = Math.max(-90, c.minLat);
    const maxLat = Math.min(90, c.maxLat);
    const wkt = `POLYGON((${minLon.toFixed(3)} ${minLat.toFixed(3)},${maxLon.toFixed(3)} ${minLat.toFixed(3)},${maxLon.toFixed(3)} ${maxLat.toFixed(3)},${minLon.toFixed(3)} ${maxLat.toFixed(3)},${minLon.toFixed(3)} ${minLat.toFixed(3)}))`;
    let offset = 0;
    const limit = 300;
    let countCl = 0;

    onStatus?.(`Consultando flora vascular GBIF (parche ${ci + 1}/${activeClusters.length})...`);
    while (countCl < perClusterMax) {
      const url = `${GBIF_API}/occurrence/search?phylumKey=7707728&hasCoordinate=true&hasGeospatialIssue=false&occurrenceStatus=PRESENT&geometry=${encodeURIComponent(wkt)}&limit=${limit}&offset=${offset}`;
      const res = await fetch(url);
      if (!res.ok) break;
      const data = await res.json();
      const batch = Array.isArray(data.results) ? data.results : [];
      for (const r of batch) {
        const sp = r.species ? String(r.species).trim() : '';
        const lat = Number(r.decimalLatitude);
        const lon = Number(r.decimalLongitude);
        if (!sp || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        const evDate = r.eventDate
          ? String(r.eventDate).slice(0, 10)
          : r.year
            ? String(r.year)
            : undefined;
        const k = `${sp}_${evDate ?? ''}_${lat.toFixed(3)}_${lon.toFixed(3)}`;
        if (seen.has(k)) continue;
        seen.add(k);
        records.push({ lon, lat, species: sp, event_date: evDate });
        countCl++;
        if (countCl >= perClusterMax) break;
      }
      if (data.endOfRecords || batch.length < limit) break;
      offset += limit;
    }
  }

  return records;
}
