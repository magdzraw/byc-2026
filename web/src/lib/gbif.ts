import type { EvaluationScale, FloraRecord, LocalityPoint, OccurrencePoint, SpeciesKey } from '../types/models';
import { SPECIES_CATALOG, matchEnvelope } from './speciesConfig';

const GBIF_API = 'https://api.gbif.org/v1';

export interface GbifCurationReport {
  scientificName: string;
  taxonKey: number;
  rawDownloaded: number;
  apiTotal: number;
  droppedFossil: number;
  droppedCultivated: number;
  droppedUncertainty: number;
  droppedEnvelope: number;
  validNoUncertainty: number;
  finalUniqueCount: number;
  occurrences: OccurrencePoint[];
}

export async function fetchAndCurateSpeciesGbif(
  species: SpeciesKey,
  scale: EvaluationScale,
  csvLocalities: LocalityPoint[],
  includeCsvInUicn: boolean,
  maxUncertaintyM: number,
  onStatus?: (msg: string) => void
): Promise<GbifCurationReport> {
  const meta = SPECIES_CATALOG[species];
  const countries = scale === 'RCE_CHILE' ? ['CL'] : ['CL', 'AR'];

  onStatus?.(`Resolviendo taxonomía GBIF Backbone (${meta.nombreCientifico})...`);
  const matchRes = await fetch(
    `${GBIF_API}/species/match?name=${encodeURIComponent(meta.nombreCientifico)}`
  );
  if (!matchRes.ok) throw new Error(`Error GBIF Backbone (${matchRes.status})`);
  const matchJson = await matchRes.json();
  const taxonKey: number = matchJson.usageKey;
  if (!taxonKey) throw new Error(`No se encontró usageKey en GBIF para ${meta.nombreCientifico}`);

  // Descargar ocurrencias por país con paginación (lote de 300)
  let raw: any[] = [];
  let apiTotal = 0;

  for (const country of countries) {
    let offset = 0;
    const limit = 300;
    while (offset < 3000) {
      const url = `${GBIF_API}/occurrence/search?taxonKey=${taxonKey}&country=${country}&hasCoordinate=true&hasGeospatialIssue=false&occurrenceStatus=PRESENT&limit=${limit}&offset=${offset}`;
      const res = await fetch(url);
      if (!res.ok) break;
      const data = await res.json();
      if (offset === 0) apiTotal += Number(data.count ?? 0);
      const batch = Array.isArray(data.results) ? data.results : [];
      raw = raw.concat(batch);
      if (data.endOfRecords || batch.length < limit) break;
      offset += limit;
      onStatus?.(`Descargando GBIF (${country}): ${raw.length} registros...`);
    }
  }

  let droppedFossil = 0;
  let droppedCultivated = 0;
  let droppedUncertainty = 0;
  let droppedEnvelope = 0;
  let validNoUncertainty = 0;

  const curated: OccurrencePoint[] = [];

  for (const r of raw) {
    const lat = Number(r.decimalLatitude);
    const lon = Number(r.decimalLongitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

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

    const unc = r.coordinateUncertaintyInMeters !== undefined && r.coordinateUncertaintyInMeters !== null
      ? Number(r.coordinateUncertaintyInMeters)
      : NaN;
    if (Number.isFinite(unc)) {
      if (unc > maxUncertaintyM) {
        droppedUncertainty++;
        continue;
      }
    } else {
      validNoUncertainty++;
    }

    const sub = matchEnvelope(species, lat, lon);
    if (!sub) {
      droppedEnvelope++;
      continue;
    }

    curated.push({
      lon,
      lat,
      source: 'GBIF',
      uncertaintyM: Number.isFinite(unc) ? unc : undefined,
      year: r.year ? Number(r.year) : undefined,
      subpoblacion: sub,
    });
  }

  if (includeCsvInUicn) {
    for (const loc of csvLocalities) {
      const sub = matchEnvelope(species, loc.lat, loc.lon) ?? meta.envolventes[0]?.nombre ?? 'Distribución nativa';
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
    scientificName: matchJson.scientificName ?? meta.nombreCientifico,
    taxonKey,
    rawDownloaded: raw.length,
    apiTotal,
    droppedFossil,
    droppedCultivated,
    droppedUncertainty,
    droppedEnvelope,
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
  // Agrupar localidades en sub-cajas compactas (cluster simple por proximidad ~0.4 deg) para evitar bboxes gigantes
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

  const perClusterMax = Math.max(150, Math.floor(maxRecords / clusters.length));
  const records: FloraRecord[] = [];
  const seen = new Set<string>();

  for (let ci = 0; ci < clusters.length; ci++) {
    const c = clusters[ci];
    const wkt = `POLYGON((${c.minLon.toFixed(3)} ${c.minLat.toFixed(3)},${c.maxLon.toFixed(3)} ${c.minLat.toFixed(3)},${c.maxLon.toFixed(3)} ${c.maxLat.toFixed(3)},${c.minLon.toFixed(3)} ${c.maxLat.toFixed(3)},${c.minLon.toFixed(3)} ${c.minLat.toFixed(3)}))`;
    let offset = 0;
    const limit = 300;
    let countCl = 0;

    onStatus?.(`Consultando flora vascular GBIF (parche ${ci + 1}/${clusters.length})...`);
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
        const k = `${sp}_${lat.toFixed(4)}_${lon.toFixed(4)}`;
        if (seen.has(k)) continue;
        seen.add(k);
        records.push({ lon, lat, species: sp });
        countCl++;
        if (countCl >= perClusterMax) break;
      }
      if (data.endOfRecords || batch.length < limit) break;
      offset += limit;
    }
  }

  return records;
}
