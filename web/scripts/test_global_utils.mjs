/**
 * Suite de verificación de desacoplamiento global (Node.js 22+ + TypeScript local):
 *  - buildLegendLut / LEGEND_PROFILES / parseCodeList / parseYearsList
 *  - parseCustomCoordinatesCsv (formato curso Chile + Darwin Core GBIF + TSV + citas + validación de rango)
 *  - formatLonTick / formatLatTick en los 4 cuadrantes (NE, NW, SE, SW, 0°) y ambos idiomas (es/en)
 *  - Validación de capas globales Natural Earth y reference_centroids.json
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const tmpFiles = [];

async function loadTsModule(relPath) {
  const abs = path.resolve(__dirname, relPath);
  const src = fs.readFileSync(abs, 'utf8');
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const tmpPath = path.resolve(__dirname, `.tmp_global_${path.basename(abs, '.ts')}.mjs`);
  fs.writeFileSync(tmpPath, transpiled, 'utf8');
  tmpFiles.push(tmpPath);
  return import(`file://${tmpPath.replace(/\\/g, '/')}`);
}

try {
  const legendMod = await loadTsModule('../src/lib/legendProfiles.ts');
  const exportMod = await loadTsModule('../src/lib/exportUtils.ts');
  const parsersMod = await loadTsModule('../src/lib/parsers.ts');
  const speciesMod = await loadTsModule('../src/lib/speciesConfig.ts');
  // Cargar idwAncestry resolviendo su import local de speciesConfig
  const idwSrc = fs
    .readFileSync(path.resolve(__dirname, '../src/lib/idwAncestry.ts'), 'utf8')
    .replace("from './speciesConfig'", `from './.tmp_global_speciesConfig.mjs'`);
  const idwOut = ts.transpileModule(idwSrc, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const idwTmp = path.resolve(__dirname, '.tmp_global_idwAncestry.mjs');
  fs.writeFileSync(idwTmp, idwOut, 'utf8');
  tmpFiles.push(idwTmp);
  const idwMod = await import(`file://${idwTmp.replace(/\\/g, '/')}`);
  void speciesMod;

  // 1. Perfiles de leyenda LUT 256 bytes
  const lutChile = legendMod.getProfileLut(legendMod.LEGEND_PROFILES.mapbiomas_chile_col2);
  assert.equal(lutChile.length, 256);
  assert.equal(lutChile[3], legendMod.GRP_NATIVE);
  assert.equal(lutChile[59], legendMod.GRP_NATIVE);
  assert.equal(lutChile[9], legendMod.GRP_PLANTATION);
  assert.equal(lutChile[66], legendMod.GRP_SHRUB);
  assert.equal(lutChile[14], legendMod.GRP_AGRO);
  assert.equal(lutChile[24], legendMod.GRP_INFRA);
  assert.equal(lutChile[33], legendMod.GRP_WATER);
  assert.equal(lutChile[0], legendMod.GRP_NODATA);
  assert.equal(lutChile[27], legendMod.GRP_NODATA);

  const lutEsa = legendMod.getProfileLut(legendMod.LEGEND_PROFILES.esa_worldcover_10m);
  assert.equal(lutEsa[10], legendMod.GRP_NATIVE);
  assert.equal(lutEsa[95], legendMod.GRP_NATIVE);
  assert.equal(lutEsa[40], legendMod.GRP_AGRO);
  assert.equal(lutEsa[50], legendMod.GRP_INFRA);
  assert.equal(lutEsa[80], legendMod.GRP_WATER);

  assert.deepEqual(legendMod.parseCodeList('3, 59; 60 3 999 -1'), [3, 59, 60]);
  assert.deepEqual(legendMod.parseYearsList('1999, 2005, 2024, 1200'), [1999, 2005, 2024]);

  // 2. Formateo de coordenadas en los 4 hemisferios (ES y EN)
  assert.equal(exportMod.formatLonTick(-72.5, 'es'), '72.5°O');
  assert.equal(exportMod.formatLonTick(-72.5, 'en'), '72.5°W');
  assert.equal(exportMod.formatLonTick(139.7, 'es'), '139.7°E');
  assert.equal(exportMod.formatLonTick(139.7, 'en'), '139.7°E');
  assert.equal(exportMod.formatLonTick(0.0, 'en'), '0.0°');
  assert.equal(exportMod.formatLatTick(-36.8), '36.8°S');
  assert.equal(exportMod.formatLatTick(40.4), '40.4°N');
  assert.equal(exportMod.formatLatTick(0.0), '0.0°');

  // 2b. Reproyección vertical EPSG:4326 -> Web Mercator (EPSG:3857) en latitudes australes (Chile -44 a -34)
  const hMerc = 100;
  const srcRgba = new Uint8ClampedArray(1 * hMerc * 4);
  for (let r = 0; r < hMerc; r++) {
    srcRgba[r * 4] = r; // codificar fila origen en canal R
    srcRgba[r * 4 + 3] = 255;
  }
  const projRgbaS = exportMod.reprojectRgba4326ToMercator(srcRgba, 1, hMerc, -44.0, -34.0);
  // En hemisferio sur, el tramo austral se estira en Mercator: la mitad visual (fila 50) cae en ~-39.21° (srcRow > 50).
  assert.ok(projRgbaS[50 * 4] > 50 && projRgbaS[50 * 4] <= 54, `Fila 50 Mercator sur debe mapear a srcRow>50 (obtenido ${projRgbaS[50 * 4]})`);
  assert.equal(projRgbaS[0], 0, 'Borde norte debe mantenerse alineado');
  assert.equal(projRgbaS[(hMerc - 1) * 4], hMerc - 1, 'Borde sur debe mantenerse alineado');
  const projRgbaN = exportMod.reprojectRgba4326ToMercator(srcRgba, 1, hMerc, 34.0, 44.0);
  // En hemisferio norte, el tramo boreal se estira en Mercator: la mitad visual (fila 50) cae en ~39.21° (srcRow < 50).
  assert.ok(projRgbaN[50 * 4] < 50 && projRgbaN[50 * 4] >= 46, `Fila 50 Mercator norte debe mapear a srcRow<50 (obtenido ${projRgbaN[50 * 4]})`);

  // 3. Parser flexible de coordenadas (curso Chile + Darwin Core GBIF + TSV + validación)
  const courseCsv = [
    'Especie,Codigo,Referencia,Lat,Lon',
    'Lleuque,TOL,Tolhuaca,-38.221,-71.732',
    'Lleuque,NAH,Nahuelbuta,-37.821,-73.012',
  ].join('\n');
  const ptsCourse = parsersMod.parseCustomCoordinatesCsv(courseCsv);
  assert.equal(ptsCourse.length, 2);
  assert.equal(ptsCourse[0].codigo, 'TOL');
  assert.equal(ptsCourse[0].referencia, 'Tolhuaca');

  const dwcCsv = [
    'gbifID,scientificName,decimalLatitude,decimalLongitude,locality,countryCode',
    '1001,Euterpe edulis,-23.4512,-45.1234,"Serra do Mar, SP",BR',
    '1002,Euterpe edulis,95.0000,-45.0000,"Out of bounds",BR',
    '1003,Euterpe edulis,-25.1000,-48.9000,"Guaraqueçaba",BR',
  ].join('\n');
  const ptsDwc = parsersMod.parseCustomCoordinatesCsv(dwcCsv);
  assert.equal(ptsDwc.length, 2, 'Fila con lat=95 debe descartarse');
  assert.equal(ptsDwc[0].referencia, 'Serra do Mar, SP');
  assert.equal(ptsDwc[1].codigo, '1003');

  const tsvGlobal = [
    'site\tlatitude\tlongitude\tlocality',
    'JPN1\t35.6762\t139.6503\tTokyo',
    'ESP1\t40.4168\t-3.7038\tMadrid',
  ].join('\n');
  const ptsTsv = parsersMod.parseCustomCoordinatesCsv(tsvGlobal);
  assert.equal(ptsTsv.length, 2);
  assert.equal(ptsTsv[0].lon, 139.6503);
  assert.equal(ptsTsv[1].codigo, 'ESP1');

  // 4. Verificación de activos globales Natural Earth generados en web/public/data/
  const dataDir = path.resolve(__dirname, '../public/data');
  const landPath = path.join(dataDir, 'world_land_50m.geojson');
  const ctryPath = path.join(dataDir, 'world_countries_110m.geojson');
  const refPath = path.join(dataDir, 'reference_centroids.json');

  assert.ok(fs.existsSync(landPath), 'world_land_50m.geojson debe existir');
  assert.ok(fs.existsSync(ctryPath), 'world_countries_110m.geojson debe existir');
  assert.ok(fs.existsSync(refPath), 'reference_centroids.json debe existir');

  assert.ok(fs.statSync(landPath).size <= 650 * 1024, 'world_land_50m.geojson excede 650 KB');
  assert.ok(fs.statSync(ctryPath).size <= 220 * 1024, 'world_countries_110m.geojson excede 220 KB');

  const landJson = JSON.parse(fs.readFileSync(landPath, 'utf8'));
  const ctryJson = JSON.parse(fs.readFileSync(ctryPath, 'utf8'));
  const refJson = JSON.parse(fs.readFileSync(refPath, 'utf8'));

  assert.equal(landJson.type, 'FeatureCollection');
  assert.ok(landJson.features.length > 100);
  assert.equal(ctryJson.type, 'FeatureCollection');
  assert.ok(ctryJson.features.length > 150);
  assert.ok(Array.isArray(refJson) && refJson.length > 150);

  // 5. Verificación de interpolación IDW con doble enmascaramiento (EOO + radio) y certeza Qmax
  const mockConsensus = {
    k: 2,
    populations: [
      { pop_index: 0, pop_name: 'N1', n_ind: 20, q: [0.98, 0.02], cluster_dom: 1, q_max: 0.98, entropy_q: 0.1, estado_mezcla: 'Pura' },
      { pop_index: 1, pop_name: 'S1', n_ind: 20, q: [0.04, 0.96], cluster_dom: 2, q_max: 0.96, entropy_q: 0.15, estado_mezcla: 'Pura' },
    ],
  };
  const mockLocs = [
    { id: 1, codigo: 'N1', referencia: 'Norte', lat: -36.0, lon: -72.0 },
    { id: 2, codigo: 'S1', referencia: 'Sur', lat: -38.0, lon: -72.0 },
  ];
  const mockEoo = {
    eoo_terrestrial_polys: [
      [[[-72.8, -38.5], [-71.2, -38.5], [-71.2, -35.5], [-72.8, -35.5], [-72.8, -38.5]]],
    ],
  };
  const idwDisabled = idwMod.computeIdwAncestrySurface(mockConsensus, mockLocs, mockEoo, {
    enabled: false,
    radiusKm: 60,
    power: 2.0,
    clipToEoo: true,
  });
  assert.equal(idwDisabled, null, 'IDW apagado debe retornar null');

  const idwSurf = idwMod.computeIdwAncestrySurface(mockConsensus, mockLocs, mockEoo, {
    enabled: true,
    radiusKm: 60,
    power: 2.0,
    clipToEoo: true,
    gridSize: 100,
  });
  assert.ok(idwSurf && idwSurf.validPixels > 100, 'IDW activo debe producir píxeles válidos');
  // Al norte (fila superior, cerca de N1) debe dominar K1 (#4B0055 -> R=75, G=0, B=85) con alta opacidad;
  // en la franja media (-37.0°, > 100 km de N1 y S1, fuera del radio de 60 km) el alfa debe ser 0!
  const midRow = Math.floor(idwSurf.height / 2);
  const midCol = Math.floor(idwSurf.width / 2);
  assert.equal(idwSurf.rgba[(midRow * idwSurf.width + midCol) * 4 + 3], 0, 'Píxel a >60 km de toda localidad debe quedar enmascarado (alpha=0)');
  const topCol = Math.floor(idwSurf.width / 2);
  let foundNorthK1 = false;
  for (let r = 0; r < Math.floor(idwSurf.height * 0.35); r++) {
    const o = (r * idwSurf.width + topCol) * 4;
    if (idwSurf.rgba[o + 3] > 120 && idwSurf.rgba[o] === 75 && idwSurf.rgba[o + 2] === 85) {
      foundNorthK1 = true;
      break;
    }
  }
  assert.ok(foundNorthK1, 'Núcleo norte N1 debe interpolarse al color K1 (#4B0055) con alta certeza');

  console.log(
    `OK: Tests globales pasaron (LUT 256B, 4 hemisferios ES/EN, Mercator, IDW, Darwin Core/TSV, Natural Earth: land=${(fs.statSync(landPath).size / 1024).toFixed(1)} KB, countries=${(fs.statSync(ctryPath).size / 1024).toFixed(1)} KB, centroids=${refJson.length}).`
  );
} finally {
  for (const f of tmpFiles) {
    if (fs.existsSync(f)) fs.unlinkSync(f);
  }
}
