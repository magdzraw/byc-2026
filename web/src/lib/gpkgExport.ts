import type {
  BiodiversityResult,
  ConsensusResult,
  EooAooResult,
  LocalityPoint,
  MapBiomasDiagnostic,
  OccurrencePoint,
} from '../types/models';
import { projectUtmWasm } from './workerPool';

/** Genera definición WKT oficial EPSG:326xx (UTM Norte) o EPSG:327xx (UTM Sur) para cualquier zona mundial 1..60. */
function buildUtmCrs(zone: number, isSouth: boolean): { epsg: number; name: string; wkt: string } {
  const z = Math.max(1, Math.min(60, Math.round(zone)));
  const epsg = (isSouth ? 32700 : 32600) + z;
  const hem = isSouth ? 'S' : 'N';
  const centralMeridian = z * 6 - 183;
  const falseNorthing = isSouth ? 10000000 : 0;
  const name = `WGS 84 / UTM zone ${z}${hem}`;
  const wkt = `PROJCS["${name}",GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["latitude_of_origin",0],PARAMETER["central_meridian",${centralMeridian}],PARAMETER["scale_factor",0.9996],PARAMETER["false_easting",500000],PARAMETER["false_northing",${falseNorthing}],UNIT["metre",1],AUTHORITY["EPSG","${epsg}"]]`;
  return { epsg, name, wkt };
}

function makeGpkgHeader(srsId: number): Uint8Array {
  // OGC GeoPackage Binary Header (8 bytes sin envelope: 'GP', version=0, flags=0x01 little-endian, srs_id int32)
  const buf = new ArrayBuffer(8);
  const dv = new DataView(buf);
  dv.setUint8(0, 0x47); // 'G'
  dv.setUint8(1, 0x50); // 'P'
  dv.setUint8(2, 0x00); // version 0
  dv.setUint8(3, 0x01); // flags: standard, no envelope, little-endian
  dv.setInt32(4, srsId, true);
  return new Uint8Array(buf);
}

function encodeGpkgPoint(srsId: number, x: number, y: number): Uint8Array {
  const hdr = makeGpkgHeader(srsId);
  const wkb = new ArrayBuffer(21);
  const dv = new DataView(wkb);
  dv.setUint8(0, 1); // little-endian
  dv.setUint32(1, 1, true); // WKB Point
  dv.setFloat64(5, x, true);
  dv.setFloat64(13, y, true);
  const out = new Uint8Array(hdr.length + wkb.byteLength);
  out.set(hdr, 0);
  out.set(new Uint8Array(wkb), hdr.length);
  return out;
}

function encodeGpkgPolygon(srsId: number, rings: [number, number][][]): Uint8Array {
  const hdr = makeGpkgHeader(srsId);
  let wkbLen = 1 + 4 + 4; // endian + type + numRings
  for (const r of rings) {
    wkbLen += 4 + r.length * 16;
  }
  const wkb = new ArrayBuffer(wkbLen);
  const dv = new DataView(wkb);
  let off = 0;
  dv.setUint8(off, 1); off += 1;
  dv.setUint32(off, 3, true); off += 4; // WKB Polygon
  dv.setUint32(off, rings.length, true); off += 4;
  for (const r of rings) {
    dv.setUint32(off, r.length, true); off += 4;
    for (const [x, y] of r) {
      dv.setFloat64(off, x, true); off += 8;
      dv.setFloat64(off, y, true); off += 8;
    }
  }
  const out = new Uint8Array(hdr.length + wkbLen);
  out.set(hdr, 0);
  out.set(new Uint8Array(wkb), hdr.length);
  return out;
}

function makeCircleRingUtm(cx: number, cy: number, radiusM: number, segments = 48): [number, number][] {
  const ring: [number, number][] = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    ring.push([cx + radiusM * Math.cos(a), cy + radiusM * Math.sin(a)]);
  }
  return ring;
}

async function projectRingsToUtm(ringsWgs: number[][][], zone: number, isSouth: boolean): Promise<[number, number][][]> {
  const result: [number, number][][] = [];
  for (const r of ringsWgs) {
    const flat = new Float64Array(r.length * 2);
    for (let i = 0; i < r.length; i++) {
      flat[i * 2] = r[i][0];
      flat[i * 2 + 1] = r[i][1];
    }
    const utm = await projectUtmWasm(flat, zone, isSouth);
    const outR: [number, number][] = [];
    for (let i = 0; i < r.length; i++) {
      outR.push([utm[i * 2], utm[i * 2 + 1]]);
    }
    if (outR.length >= 3) {
      const first = outR[0];
      const last = outR[outR.length - 1];
      if (first[0] !== last[0] || first[1] !== last[1]) outR.push([first[0], first[1]]);
    }
    result.push(outR);
  }
  return result;
}

/**
 * Construye un archivo OGC GeoPackage 1.2 (.gpkg) 100 % válido para QGIS en el navegador
 * proyectado automáticamente a la zona UTM WGS84 correspondiente (EPSG:326xx Norte o EPSG:327xx Sur).
 */
export async function buildQgisGeoPackage(params: {
  species: string;
  localities: LocalityPoint[];
  occurrences: OccurrencePoint[];
  eooAoo: EooAooResult | null;
  biodiversity: BiodiversityResult | null;
  consensus: ConsensusResult | null;
  mapbiomas: MapBiomasDiagnostic | null;
  bufferRadiusM?: number;
  legendProfileId?: string;
  sourceMode?: string;
}): Promise<Uint8Array> {
  const {
    species,
    localities,
    occurrences,
    eooAoo,
    biodiversity,
    consensus,
    mapbiomas,
    bufferRadiusM = 7500,
    legendProfileId,
    sourceMode,
  } = params;

  const meanLon = localities.length
    ? localities.reduce((s, l) => s + l.lon, 0) / localities.length
    : eooAoo?.lon0 ?? -72.0;
  const meanLat = localities.length
    ? localities.reduce((s, l) => s + l.lat, 0) / localities.length
    : eooAoo?.lat0 ?? -37.0;
  const zone = Math.max(1, Math.min(60, Math.floor((meanLon + 180) / 6) + 1));
  const isSouth = meanLat < 0;
  const utmInfo = buildUtmCrs(zone, isSouth);
  const srsId = utmInfo.epsg;

  const sqlMod: any = await import('sql.js');
  const initSqlJs = typeof sqlMod.default === 'function' ? sqlMod.default : sqlMod;
  const SQL = await initSqlJs({
    locateFile: (file: string) => `${import.meta.env.BASE_URL}sqljs/${file}`,
  });
  const db = new SQL.Database();

  // Application ID y User Version oficiales de OGC GeoPackage 1.2
  db.run('PRAGMA application_id = 1196444487;'); // 'GPKG'
  db.run('PRAGMA user_version = 10200;');

  // Tablas de metadatos OGC GeoPackage
  db.run(`
    CREATE TABLE gpkg_spatial_ref_sys (
      srs_name TEXT NOT NULL,
      srs_id INTEGER NOT NULL PRIMARY KEY,
      organization TEXT NOT NULL,
      organization_coordsys_id INTEGER NOT NULL,
      definition TEXT NOT NULL,
      description TEXT
    );
    CREATE TABLE gpkg_contents (
      table_name TEXT NOT NULL PRIMARY KEY,
      data_type TEXT NOT NULL,
      identifier TEXT UNIQUE,
      description TEXT DEFAULT '',
      last_change DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      min_x DOUBLE, min_y DOUBLE, max_x DOUBLE, max_y DOUBLE,
      srs_id INTEGER
    );
    CREATE TABLE gpkg_geometry_columns (
      table_name TEXT NOT NULL,
      column_name TEXT NOT NULL,
      geometry_type_name TEXT NOT NULL,
      srs_id INTEGER NOT NULL,
      z TINYINT NOT NULL,
      m TINYINT NOT NULL,
      CONSTRAINT pk_geom_cols PRIMARY KEY (table_name, column_name)
    );
  `);

  db.run(
    `INSERT INTO gpkg_spatial_ref_sys VALUES
      ('Undefined cartesian SRS', -1, 'NONE', -1, 'undefined', NULL),
      ('Undefined geographic SRS', 0, 'NONE', 0, 'undefined', NULL),
      ('WGS 84 geodetic', 4326, 'EPSG', 4326, 'GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]]', NULL),
      (?, ?, 'EPSG', ?, ?, 'Global WGS84 UTM projection for QGIS');`,
    [utmInfo.name, srsId, srsId, utmInfo.wkt]
  );

  const registerLayer = (table: string, geomType: string, desc: string, bbox: [number, number, number, number]) => {
    db.run(
      `INSERT INTO gpkg_contents (table_name, data_type, identifier, description, min_x, min_y, max_x, max_y, srs_id)
       VALUES (?, 'features', ?, ?, ?, ?, ?, ?, ?);`,
      [table, table, desc, bbox[0], bbox[1], bbox[2], bbox[3], srsId]
    );
    db.run(
      `INSERT INTO gpkg_geometry_columns VALUES (?, 'geom', ?, ?, 0, 0);`,
      [table, geomType, srsId]
    );
  };

  // 1. Localidades de referencia
  if (localities.length > 0) {
    db.run(`CREATE TABLE localidades_referencia (fid INTEGER PRIMARY KEY AUTOINCREMENT, geom BLOB, especie TEXT, codigo TEXT, referencia TEXT, lat DOUBLE, lon DOUBLE);`);
    const flat = new Float64Array(localities.length * 2);
    localities.forEach((l, i) => { flat[i * 2] = l.lon; flat[i * 2 + 1] = l.lat; });
    const utm = await projectUtmWasm(flat, zone, isSouth);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const stmt = db.prepare(`INSERT INTO localidades_referencia (geom, especie, codigo, referencia, lat, lon) VALUES (?, ?, ?, ?, ?, ?);`);
    localities.forEach((l, i) => {
      const x = utm[i * 2], y = utm[i * 2 + 1];
      minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
      stmt.run([encodeGpkgPoint(srsId, x, y), species, l.codigo, l.referencia, l.lat, l.lon]);
    });
    stmt.free();
    registerLayer('localidades_referencia', 'POINT', 'Localidades de muestreo', [minX, minY, maxX, maxY]);
  }

  // 2. Ocurrencias depuradas (GBIF + CSV)
  if (occurrences.length > 0) {
    db.run(`CREATE TABLE ocurrencias_curadas (fid INTEGER PRIMARY KEY AUTOINCREMENT, geom BLOB, fuente TEXT, subpoblacion TEXT, lat DOUBLE, lon DOUBLE);`);
    const flat = new Float64Array(occurrences.length * 2);
    occurrences.forEach((o, i) => { flat[i * 2] = o.lon; flat[i * 2 + 1] = o.lat; });
    const utm = await projectUtmWasm(flat, zone, isSouth);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const stmt = db.prepare(`INSERT INTO ocurrencias_curadas (geom, fuente, subpoblacion, lat, lon) VALUES (?, ?, ?, ?, ?);`);
    occurrences.forEach((o, i) => {
      const x = utm[i * 2], y = utm[i * 2 + 1];
      minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
      stmt.run([encodeGpkgPoint(srsId, x, y), o.source, o.subpoblacion, o.lat, o.lon]);
    });
    stmt.free();
    registerLayer('ocurrencias_curadas', 'POINT', 'Ocurrencias GBIF + CSV depuradas', [minX, minY, maxX, maxY]);
  }

  // 3. EOO Oficial terrestre y métricas UICN v16
  if (eooAoo && eooAoo.eoo_terrestrial_polys.length > 0) {
    db.run(`CREATE TABLE eoo_oficial (fid INTEGER PRIMARY KEY AUTOINCREMENT, geom BLOB, especie TEXT, eoo_km2 DOUBLE, eoo_iucn_mcp_km2 DOUBLE, n_localidades_est INTEGER, n_subpoblaciones INTEGER, categoria_b1 TEXT, criterio_b_prelim TEXT);`);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const stmt = db.prepare(`INSERT INTO eoo_oficial (geom, especie, eoo_km2, eoo_iucn_mcp_km2, n_localidades_est, n_subpoblaciones, categoria_b1, criterio_b_prelim) VALUES (?, ?, ?, ?, ?, ?, ?, ?);`);
    for (const poly of eooAoo.eoo_terrestrial_polys) {
      const rings = await projectRingsToUtm(poly, zone, isSouth);
      for (const r of rings) {
        for (const [x, y] of r) {
          minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
        }
      }
      stmt.run([
        encodeGpkgPolygon(srsId, rings),
        species,
        eooAoo.eoo_terrestrial_km2,
        eooAoo.eoo_iucn_km2,
        eooAoo.n_locations_est,
        eooAoo.n_subpopulations_est,
        eooAoo.b1_category,
        eooAoo.criterion_b_preliminary,
      ]);
    }
    stmt.free();
    registerLayer('eoo_oficial', 'POLYGON', 'EOO terrestre oficial y diagnóstico UICN v16 (Criterio B)', [minX, minY, maxX, maxY]);
  }

  // 4. Celdas AOO 2x2 km
  if (eooAoo && eooAoo.aoo_2km_squares.length > 0) {
    db.run(`CREATE TABLE aoo_uicn_2km (fid INTEGER PRIMARY KEY AUTOINCREMENT, geom BLOB, celda_id INTEGER, area_km2 DOUBLE);`);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const stmt = db.prepare(`INSERT INTO aoo_uicn_2km (geom, celda_id, area_km2) VALUES (?, ?, ?);`);
    for (let i = 0; i < eooAoo.aoo_2km_squares.length; i++) {
      const rings = await projectRingsToUtm([eooAoo.aoo_2km_squares[i]], zone, isSouth);
      for (const [x, y] of rings[0]) {
        minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
      }
      stmt.run([encodeGpkgPolygon(srsId, rings), i + 1, 4.0]);
    }
    stmt.free();
    registerLayer('aoo_uicn_2km', 'POLYGON', 'Grilla AOO optimizada 2x2 km (Criterio B2)', [minX, minY, maxX, maxY]);
  }

  // 5. Malla hexagonal de biodiversidad (incluye números de Hill q1 y q2)
  if (biodiversity && biodiversity.cells.length > 0) {
    db.run(`CREATE TABLE biodiversidad_hexagonos (fid INTEGER PRIMARY KEY AUTOINCREMENT, geom BLOB, hex_id INTEGER, n_registros INTEGER, riqueza_s INTEGER, shannon_h DOUBLE, hill_q1 DOUBLE, hill_q2 DOUBLE, pielou_j DOUBLE, simpson_1_d DOUBLE, cobertura_c DOUBLE, sp_dominante TEXT);`);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const stmt = db.prepare(`INSERT INTO biodiversidad_hexagonos (geom, hex_id, n_registros, riqueza_s, shannon_h, hill_q1, hill_q2, pielou_j, simpson_1_d, cobertura_c, sp_dominante) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`);
    for (const c of biodiversity.cells) {
      const rings = await projectRingsToUtm([c.ring_wgs84], zone, isSouth);
      for (const [x, y] of rings[0]) {
        minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
      }
      stmt.run([encodeGpkgPolygon(srsId, rings), c.hex_id, c.n_registros, c.riqueza_s, c.shannon_h, c.hill_q1, c.hill_q2, c.pielou_j, c.simpson_1_d, c.cobertura_c, c.sp_dominante]);
    }
    stmt.free();
    registerLayer('biodiversidad_hexagonos', 'POLYGON', 'Malla hexagonal de flora vascular acompañante', [minX, minY, maxX, maxY]);
  }

  // 6. Estructura genética por población
  if (consensus && consensus.populations.length > 0 && localities.length > 0) {
    const kColsSql = Array.from({ length: consensus.k }, (_, i) => `K${i + 1} DOUBLE`).join(', ');
    db.run(`CREATE TABLE estructura_genetica_q (fid INTEGER PRIMARY KEY AUTOINCREMENT, geom BLOB, codigo TEXT, n_ind INTEGER, cluster_dom TEXT, q_max DOUBLE, entropia_q DOUBLE, estado_mezcla TEXT, ${kColsSql});`);
    const placeholders = Array.from({ length: consensus.k }, () => '?').join(', ');
    const stmt = db.prepare(`INSERT INTO estructura_genetica_q (geom, codigo, n_ind, cluster_dom, q_max, entropia_q, estado_mezcla, ${Array.from({ length: consensus.k }, (_, i) => `K${i + 1}`).join(', ')}) VALUES (?, ?, ?, ?, ?, ?, ?, ${placeholders});`);
    const locMap = new Map(localities.map((l) => [l.codigo.toUpperCase(), l]));
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < consensus.populations.length; i++) {
      const pop = consensus.populations[i];
      const loc = locMap.get(pop.pop_name.toUpperCase()) ?? localities[i];
      if (!loc) continue;
      const utm = await projectUtmWasm(new Float64Array([loc.lon, loc.lat]), zone, isSouth);
      const x = utm[0], y = utm[1];
      minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
      stmt.run([encodeGpkgPoint(srsId, x, y), pop.pop_name, pop.n_ind, `K${pop.cluster_dom}`, pop.q_max, pop.entropy_q, pop.estado_mezcla, ...pop.q]);
    }
    stmt.free();
    registerLayer('estructura_genetica_q', 'POINT', `Ancestría bayesiana consensuada (K=${consensus.k}, Modo Mayor ${consensus.major_mode_reps}/${consensus.total_reps_for_k})`, [minX, minY, maxX, maxY]);
  }

  // 7. Buffers de amenazas MapBiomas
  if (mapbiomas && mapbiomas.localidades.length > 0) {
    db.run(`CREATE TABLE mapbiomas_amenazas_localidades (fid INTEGER PRIMARY KEY AUTOINCREMENT, geom BLOB, codigo TEXT, comuna TEXT, escala_lulc TEXT, pct_bn_2024 DOUBLE, tasa_r_puyravaud DOUBLE, pct_plantaciones DOUBLE, pct_reemplazo_pf DOUBLE, umbral_30_bn TEXT, fuego_pct_quemado DOUBLE, fuego_freq_max INTEGER, fuego_ultimo_anio INTEGER, cluster_dom TEXT);`);
    const stmt = db.prepare(`INSERT INTO mapbiomas_amenazas_localidades (geom, codigo, comuna, escala_lulc, pct_bn_2024, tasa_r_puyravaud, pct_plantaciones, pct_reemplazo_pf, umbral_30_bn, fuego_pct_quemado, fuego_freq_max, fuego_ultimo_anio, cluster_dom) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const r of mapbiomas.localidades) {
      const utm = await projectUtmWasm(new Float64Array([r.lon, r.lat]), zone, isSouth);
      const ring = makeCircleRingUtm(utm[0], utm[1], bufferRadiusM, 48);
      for (const [x, y] of ring) {
        minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
      }
      stmt.run([
        encodeGpkgPolygon(srsId, [ring]),
        r.codigo,
        r.comuna,
        r.escala_lulc,
        r.pct_bn_fin,
        r.tasa_puyravaud_r,
        r.pct_pf_fin,
        r.pct_reemplazo_pf,
        r.umbral_30_bn,
        r.fuego_pct_quemado,
        r.fuego_freq_max,
        r.fuego_ultimo_anio,
        r.cluster_dom ?? null,
      ]);
    }
    stmt.free();
    registerLayer('mapbiomas_amenazas_localidades', 'POLYGON', `Buffers ${bufferRadiusM / 1000} km con indicadores MapBiomas`, [minX, minY, maxX, maxY]);
  }

  // 8. Tabla de proveniencia y metadatos reproducibles (OGC attributes)
  db.run(`CREATE TABLE byc_provenance_metadata (id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL, value TEXT NOT NULL);`);
  const metaRows: [string, string][] = [
    ['software', 'BYC-2026 Conservation & Landscape Genetics Platform (Rust/WASM)'],
    ['exported_at_iso', new Date().toISOString()],
    ['species', String(species)],
    ['crs_epsg', `EPSG:${srsId} (${utmInfo.name})`],
    ['buffer_radius_m', String(bufferRadiusM)],
    ['iucn_eoo_mcp_km2', eooAoo ? String(eooAoo.eoo_iucn_km2) : 'NA'],
    ['iucn_aoo_2km_km2', eooAoo ? String(eooAoo.aoo_2km_km2) : 'NA'],
    ['iucn_locations_est', eooAoo ? String(eooAoo.n_locations_est) : 'NA'],
    ['iucn_criterion_b_prelim', eooAoo?.criterion_b_preliminary ?? 'NA'],
    ['genetics_k_active', consensus ? String(consensus.k) : 'NA'],
    ['genetics_rhat', consensus?.rhat_active_k ? String(consensus.rhat_active_k) : 'NA'],
    ['genetics_modes', consensus ? `${consensus.major_mode_reps}/${consensus.total_reps_for_k} (${consensus.n_modes} modos)` : 'NA'],
    ['mapbiomas_mode', mapbiomas?.modo ?? 'NA'],
    ['legend_profile_id', legendProfileId ?? mapbiomas?.legend_profile_id ?? 'NA'],
    ['occurrence_source_mode', sourceMode ?? 'GBIF_PLUS_CSV'],
  ];
  const mStmt = db.prepare(`INSERT INTO byc_provenance_metadata (key, value) VALUES (?, ?);`);
  for (const [k, v] of metaRows) mStmt.run([k, v]);
  mStmt.free();
  db.run(
    `INSERT INTO gpkg_contents (table_name, data_type, identifier, description) VALUES ('byc_provenance_metadata', 'attributes', 'byc_provenance_metadata', 'Metadatos de reproducibilidad y proveniencia del análisis');`
  );

  const data = db.export();
  db.close();
  return data;
}
