import * as XLSX from 'xlsx';
import { unzipSync, strFromU8 } from 'fflate';
import type { GenotypeInput, LocalityPoint, McmcRunResult } from '../types/models';

/**
 * Parsea planillas Excel en formato estándar GenAlEx (diploides SSR o SNP-GBS).
 * Esquema verificado con los 5 datasets del curso:
 *   Fila 0: [n_loci, n_samples, n_pops, n_pop1, n_pop2, ...]
 *   Fila 1: [marker_type ('SSR'|'SNP'), null, species_title, pop1_code, pop2_code, ...]
 *   Fila 2: ['Sample', 'Pop', 'loc-1', null, 'loc-2', null, ...]
 *   Filas 3+: [sample_id, pop_code, a1_l1, a2_l1, a1_l2, a2_l2, ...]
 */
export function parseGenAlExWorkbook(buffer: ArrayBuffer): GenotypeInput {
  const wb = XLSX.read(buffer, { type: 'array' });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) throw new Error('El libro Excel no contiene hojas.');
  const ws = wb.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json<(string | number | null | undefined)[]>(ws, {
    header: 1,
    defval: null,
    blankrows: false,
  });

  if (rows.length < 4) {
    throw new Error('Formato GenAlEx inválido: se esperan al menos 4 filas (encabezados + datos).');
  }

  const r0 = rows[0];
  const r1 = rows[1];
  const r2 = rows[2];

  const nLociDecl = Number(r0[0]);
  const nLoci = Number.isFinite(nLociDecl) && nLociDecl > 0
    ? Math.floor(nLociDecl)
    : Math.max(1, Math.floor((r2.length - 2) / 2));

  const markerType = String(r1[0] ?? 'SSR').trim() || 'SSR';

  // Extraer nombres de loci desde fila 2 (columnas 2, 4, 6, ...)
  const locusNames: string[] = [];
  for (let l = 0; l < nLoci; l++) {
    const raw = r2[2 + l * 2];
    locusNames.push(raw !== null && raw !== undefined && String(raw).trim() !== ''
      ? String(raw).trim()
      : `loc-${l + 1}`);
  }

  // Orden oficial de poblaciones desde fila 1 (columnas 3..) si están declaradas
  const declaredPops: string[] = [];
  const nPopsDecl = Number(r0[2]);
  if (Number.isFinite(nPopsDecl) && nPopsDecl > 0) {
    for (let p = 0; p < nPopsDecl; p++) {
      const pn = r1[3 + p];
      if (pn !== null && pn !== undefined && String(pn).trim() !== '') {
        declaredPops.push(String(pn).trim());
      }
    }
  }

  const popMap = new Map<string, number>();
  const popNames: string[] = [];
  for (const dp of declaredPops) {
    if (!popMap.has(dp)) {
      popMap.set(dp, popNames.length);
      popNames.push(dp);
    }
  }

  const sampleIds: string[] = [];
  const popIndices: number[] = [];
  const alleles: number[] = [];

  for (let r = 3; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.length < 4) continue;
    const sid = row[0];
    const popRaw = row[1];
    if (sid === null || sid === undefined || String(sid).trim() === '') continue;
    if (popRaw === null || popRaw === undefined || String(popRaw).trim() === '') continue;

    const popCode = String(popRaw).trim();
    if (!popMap.has(popCode)) {
      popMap.set(popCode, popNames.length);
      popNames.push(popCode);
    }
    const pIdx = popMap.get(popCode)!;

    sampleIds.push(String(sid).trim());
    popIndices.push(pIdx);

    for (let l = 0; l < nLoci; l++) {
      const v1 = Number(row[2 + l * 2]);
      const v2 = Number(row[2 + l * 2 + 1]);
      alleles.push(Number.isFinite(v1) && v1 > 0 ? Math.round(v1) : -9);
      alleles.push(Number.isFinite(v2) && v2 > 0 ? Math.round(v2) : -9);
    }
  }

  if (sampleIds.length === 0) {
    throw new Error('No se encontraron individuos válidos en la planilla GenAlEx.');
  }

  return {
    marker_type: markerType,
    locus_names: locusNames,
    sample_ids: sampleIds,
    pop_names: popNames,
    pop_indices: popIndices,
    alleles,
    ploidy: 2,
  };
}

/**
 * Parsea planillas CSV en formato estándar GenAlEx (mismo esquema de 3 filas de encabezado que .xlsx).
 */
export function parseGenAlExCsv(text: string): GenotypeInput {
  const rawLines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (rawLines.length < 4) {
    throw new Error('Formato GenAlEx CSV inválido: se esperan al menos 4 filas.');
  }
  const sep = rawLines[2].includes(';') && !rawLines[2].includes(',') ? ';' : ',';
  const rows = rawLines.map((ln) =>
    ln.split(sep).map((cell) => {
      const cleaned = cell.replace(/^"|"$/g, '').trim();
      return cleaned === '' ? null : cleaned;
    })
  );

  const r0 = rows[0];
  const r1 = rows[1];
  const r2 = rows[2];

  const nLociDecl = Number(r0[0]);
  const nLoci = Number.isFinite(nLociDecl) && nLociDecl > 0
    ? Math.floor(nLociDecl)
    : Math.max(1, Math.floor((r2.length - 2) / 2));
  const markerType = String(r1[0] ?? 'SSR').trim() || 'SSR';

  const locusNames: string[] = [];
  for (let l = 0; l < nLoci; l++) {
    const raw = r2[2 + l * 2];
    locusNames.push(raw !== null && raw !== undefined && String(raw).trim() !== '' ? String(raw).trim() : `loc-${l + 1}`);
  }

  const popMap = new Map<string, number>();
  const popNames: string[] = [];
  const nPopsDecl = Number(r0[2]);
  if (Number.isFinite(nPopsDecl) && nPopsDecl > 0) {
    for (let p = 0; p < nPopsDecl; p++) {
      const pn = r1[3 + p];
      if (pn !== null && pn !== undefined && String(pn).trim() !== '') {
        const s = String(pn).trim();
        if (!popMap.has(s)) {
          popMap.set(s, popNames.length);
          popNames.push(s);
        }
      }
    }
  }

  const sampleIds: string[] = [];
  const popIndices: number[] = [];
  const alleles: number[] = [];

  for (let r = 3; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.length < 4) continue;
    const sid = row[0];
    const popRaw = row[1];
    if (!sid || !popRaw) continue;
    const popCode = String(popRaw).trim();
    if (!popMap.has(popCode)) {
      popMap.set(popCode, popNames.length);
      popNames.push(popCode);
    }
    sampleIds.push(String(sid).trim());
    popIndices.push(popMap.get(popCode)!);
    for (let l = 0; l < nLoci; l++) {
      const v1 = Number(row[2 + l * 2]);
      const v2 = Number(row[2 + l * 2 + 1]);
      // En estándar GenAlEx, 0 o <=0 indica dato faltante
      alleles.push(Number.isFinite(v1) && v1 > 0 ? Math.round(v1) : -9);
      alleles.push(Number.isFinite(v2) && v2 > 0 ? Math.round(v2) : -9);
    }
  }

  if (sampleIds.length === 0) {
    throw new Error('No se encontraron individuos válidos en el CSV de GenAlEx.');
  }
  return {
    marker_type: markerType,
    locus_names: locusNames,
    sample_ids: sampleIds,
    pop_names: popNames,
    pop_indices: popIndices,
    alleles,
    ploidy: 2,
  };
}

/**
 * Parsea un archivo de genotipos en formato STRUCTURE (project_data / *.str / *.txt):
 *   Soporta tanto formato de 1 línea por individuo (2*L columnas) como 2 líneas por individuo.
 *   CORRECCION METODOLOGICA: preserva alelos codificados como 0 (estándar en SNPs bialélicos 0/1);
 *   únicamente valores negativos (p. ej. -9) o iguales a missingCode se tratan como datos faltantes.
 */
export function parseStructureInputText(
  text: string,
  fallbackPopNames?: string[],
  missingCode: number = -9
): GenotypeInput {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));
  if (lines.length < 2) {
    throw new Error('Archivo de entrada STRUCTURE demasiado corto.');
  }

  const firstTokens = lines[0].split(/\s+/);
  const secondTokens = lines[1].split(/\s+/);

  // Detectar si primera línea es encabezado de loci (tokens no numéricos o menos tokens que datos)
  const hasHeader = firstTokens.some((t) => Number.isNaN(Number(t))) || firstTokens.length < secondTokens.length;
  const dataLines = hasHeader ? lines.slice(1) : lines;

  // Determinar columnas iniciales (ID, Pop, [PopFlag]) comparando contra longitud de encabezado
  const nDataCols = secondTokens.length;
  let nLoci: number;
  let ploidyPerRow: number;
  let prefixCols: number;

  if (hasHeader && firstTokens.length * 2 + 1 <= nDataCols && firstTokens.length * 2 + 4 >= nDataCols) {
    nLoci = firstTokens.length;
    ploidyPerRow = 2;
    prefixCols = nDataCols - nLoci * 2;
  } else if (hasHeader && firstTokens.length + 1 <= nDataCols && firstTokens.length + 4 >= nDataCols) {
    nLoci = firstTokens.length;
    ploidyPerRow = 1;
    prefixCols = nDataCols - nLoci;
  } else {
    // Inferir formato 1 línea por individuo con 2 columnas prefijo (ID, Pop)
    prefixCols = 2;
    ploidyPerRow = 2;
    nLoci = Math.floor((nDataCols - prefixCols) / 2);
  }

  const locusNames = hasHeader
    ? firstTokens.slice(0, nLoci)
    : Array.from({ length: nLoci }, (_, i) => `loc-${i + 1}`);

  const popMap = new Map<string, number>();
  const popNames: string[] = [];
  const sampleIds: string[] = [];
  const popIndices: number[] = [];
  const alleles: number[] = [];
  const validAlleleSet = new Set<number>();

  const parseAllele = (tok: string): number => {
    const v = Number(tok);
    if (!Number.isFinite(v)) return -9;
    const iv = Math.round(v);
    if (iv === missingCode || iv < 0) return -9;
    validAlleleSet.add(iv);
    return iv;
  };

  const resolvePopName = (raw: string): string => {
    const num = Number(raw);
    if (fallbackPopNames && Number.isInteger(num) && num >= 1 && num <= fallbackPopNames.length) {
      return fallbackPopNames[num - 1];
    }
    return raw;
  };

  if (ploidyPerRow === 2) {
    for (const ln of dataLines) {
      const toks = ln.split(/\s+/);
      if (toks.length < prefixCols + nLoci * 2) continue;
      const sid = toks[0];
      const popLabel = prefixCols >= 2 ? resolvePopName(toks[1]) : 'P1';
      if (!popMap.has(popLabel)) {
        popMap.set(popLabel, popNames.length);
        popNames.push(popLabel);
      }
      sampleIds.push(sid);
      popIndices.push(popMap.get(popLabel)!);
      for (let i = 0; i < nLoci * 2; i++) {
        alleles.push(parseAllele(toks[prefixCols + i]));
      }
    }
  } else {
    // Formato 2 filas por individuo
    for (let r = 0; r + 1 < dataLines.length; r += 2) {
      const t1 = dataLines[r].split(/\s+/);
      const t2 = dataLines[r + 1].split(/\s+/);
      if (t1.length < prefixCols + nLoci || t2.length < prefixCols + nLoci) continue;
      const sid = t1[0];
      const popLabel = prefixCols >= 2 ? resolvePopName(t1[1]) : 'P1';
      if (!popMap.has(popLabel)) {
        popMap.set(popLabel, popNames.length);
        popNames.push(popLabel);
      }
      sampleIds.push(sid);
      popIndices.push(popMap.get(popLabel)!);
      for (let l = 0; l < nLoci; l++) {
        alleles.push(parseAllele(t1[prefixCols + l]));
        alleles.push(parseAllele(t2[prefixCols + l]));
      }
    }
  }

  if (sampleIds.length === 0) {
    throw new Error('No se pudieron leer individuos válidos en el archivo STRUCTURE.');
  }

  // Detectar si los alelos corresponden a SNPs bialélicos (0/1 o 1/2/3/4) vs SSR (tamaños en pb)
  const maxAllele = validAlleleSet.size > 0 ? Math.max(...validAlleleSet) : 0;
  const markerType = validAlleleSet.size <= 4 && maxAllele <= 4 ? 'SNP (STRUCTURE)' : 'SSR (STRUCTURE)';

  return {
    marker_type: markerType,
    locus_names: locusNames,
    sample_ids: sampleIds,
    pop_names: popNames,
    pop_indices: popIndices,
    alleles,
    ploidy: 2,
  };
}

/**
 * Parsea un archivo estándar Genepop (.gen / .genepop) diploide (alelos de 2 o 3 dígitos; 00/000 = faltante).
 */
export function parseGenepopText(text: string): GenotypeInput {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0);
  if (lines.length < 4) {
    throw new Error('Archivo Genepop demasiado corto.');
  }

  // Línea 0 es título; las líneas hasta el primer "POP" son nombres de loci (1 por línea o separados por coma)
  const locusNames: string[] = [];
  let idx = 1;
  while (idx < lines.length && !/^pop\b/i.test(lines[idx])) {
    const parts = lines[idx].split(',').map((s) => s.trim()).filter(Boolean);
    locusNames.push(...parts);
    idx++;
  }
  if (locusNames.length === 0 || idx >= lines.length) {
    throw new Error('Formato Genepop inválido: no se encontraron encabezados de loci o bloque POP.');
  }

  const nLoci = locusNames.length;
  const sampleIds: string[] = [];
  const popNames: string[] = [];
  const popIndices: number[] = [];
  const alleles: number[] = [];
  let curPop = -1;

  for (; idx < lines.length; idx++) {
    const ln = lines[idx];
    if (/^pop\b/i.test(ln)) {
      curPop++;
      const label = ln.replace(/^pop\s*/i, '').trim() || `P${curPop + 1}`;
      popNames.push(label);
      continue;
    }
    const commaPos = ln.indexOf(',');
    if (commaPos < 0 || curPop < 0) continue;
    const sid = ln.slice(0, commaPos).trim() || `ind_${sampleIds.length + 1}`;
    const genoToks = ln.slice(commaPos + 1).trim().split(/\s+/).filter(Boolean);
    if (genoToks.length < nLoci) continue;

    sampleIds.push(sid);
    popIndices.push(curPop);

    for (let l = 0; l < nLoci; l++) {
      const tok = genoToks[l];
      const half = tok.length === 6 ? 3 : tok.length === 4 ? 2 : Math.floor(tok.length / 2);
      if (half < 2 || tok.length !== half * 2) {
        alleles.push(-9, -9);
        continue;
      }
      const a1 = parseInt(tok.slice(0, half), 10);
      const a2 = parseInt(tok.slice(half), 10);
      alleles.push(Number.isFinite(a1) && a1 > 0 ? a1 : -9);
      alleles.push(Number.isFinite(a2) && a2 > 0 ? a2 : -9);
    }
  }

  if (sampleIds.length === 0) {
    throw new Error('No se encontraron genotipos válidos en el archivo Genepop.');
  }

  return {
    marker_type: 'SSR / Genepop',
    locus_names: locusNames,
    sample_ids: sampleIds,
    pop_names: popNames,
    pop_indices: popIndices,
    alleles,
    ploidy: 2,
  };
}

/**
 * Parsea un archivo VCF estándar (.vcf) de SNPs diploides (GT 0/0, 0|1, 1/1; ./. = faltante).
 * Infiera el código de población a partir del prefijo del ID de muestra (p. ej. "POP_01" o "POP-01")
 * o utiliza un único grupo si los nombres no comparten prefijos.
 */
export function parseVcfText(text: string): GenotypeInput {
  const lines = text.split(/\r?\n/);
  let sampleIds: string[] = [];
  const locusNames: string[] = [];
  // matriz temporal loci x individuos x 2
  const locusRows: number[][] = [];

  for (const rawLn of lines) {
    const ln = rawLn.trim();
    if (!ln || ln.startsWith('##')) continue;
    if (ln.startsWith('#CHROM')) {
      const cols = ln.split('\t');
      if (cols.length < 10) throw new Error('Encabezado #CHROM del VCF sin columnas de muestras.');
      sampleIds = cols.slice(9).map((s) => s.trim());
      continue;
    }
    if (sampleIds.length === 0) continue;
    const cols = ln.split('\t');
    if (cols.length < 9 + sampleIds.length) continue;

    const chrom = cols[0];
    const pos = cols[1];
    const vid = cols[2] && cols[2] !== '.' ? cols[2] : `${chrom}:${pos}`;
    const fmt = cols[8].split(':');
    const gtIdx = fmt.indexOf('GT');
    if (gtIdx < 0) continue;

    const rowAlleles: number[] = new Array(sampleIds.length * 2).fill(-9);
    for (let i = 0; i < sampleIds.length; i++) {
      const fields = cols[9 + i].split(':');
      const gt = fields[gtIdx] ?? './.';
      const parts = gt.split(/[\/|]/);
      if (parts.length >= 2) {
        const a1 = parts[0] === '.' ? -9 : parseInt(parts[0], 10);
        const a2 = parts[1] === '.' ? -9 : parseInt(parts[1], 10);
        rowAlleles[i * 2] = Number.isFinite(a1) && a1 >= 0 ? a1 : -9;
        rowAlleles[i * 2 + 1] = Number.isFinite(a2) && a2 >= 0 ? a2 : -9;
      }
    }
    locusNames.push(vid);
    locusRows.push(rowAlleles);
  }

  if (sampleIds.length === 0 || locusNames.length === 0) {
    throw new Error('No se encontraron variantes SNP válidas con campo GT en el archivo VCF.');
  }

  // Inferir poblaciones por prefijo antes de "_" o "-" si produce grupos con repetición
  const rawPrefixes = sampleIds.map((s) => {
    const m = s.match(/^([A-Za-z0-9]+)[_-]/);
    return m ? m[1] : 'P1';
  });
  const uniquePref = new Set(rawPrefixes);
  const usePrefixes = uniquePref.size > 1 && uniquePref.size < sampleIds.length;
  const popMap = new Map<string, number>();
  const popNames: string[] = [];
  const popIndices: number[] = [];

  for (let i = 0; i < sampleIds.length; i++) {
    const pn = usePrefixes ? rawPrefixes[i] : 'P1';
    if (!popMap.has(pn)) {
      popMap.set(pn, popNames.length);
      popNames.push(pn);
    }
    popIndices.push(popMap.get(pn)!);
  }

  // Transponer a plano [ind * nLoci * 2 + loc * 2 + a]
  const nLoci = locusNames.length;
  const alleles = new Array<number>(sampleIds.length * nLoci * 2);
  for (let i = 0; i < sampleIds.length; i++) {
    for (let l = 0; l < nLoci; l++) {
      const dst = (i * nLoci + l) * 2;
      alleles[dst] = locusRows[l][i * 2];
      alleles[dst + 1] = locusRows[l][i * 2 + 1];
    }
  }

  return {
    marker_type: 'SNP (VCF)',
    locus_names: locusNames,
    sample_ids: sampleIds,
    pop_names: popNames,
    pop_indices: popIndices,
    alleles,
    ploidy: 2,
  };
}

/**
 * Parsea un archivo de salida crudo `*_f` de STRUCTURE 2.3.x (retrocompatibilidad con Results.zip).
 */
export function parseStructureOutputFile(text: string, replicateId: number): {
  run: McmcRunResult;
  popIndices: number[];
  nPops: number;
} | null {
  const mK = text.match(/^\s*(\d+)\s+populations assumed/m);
  const mLnpd = text.match(/Estimated Ln Prob of Data\s*=\s*([-\d.]+)/);
  if (!mK || !mLnpd) return null;

  const k = parseInt(mK[1], 10);
  const lnpd = parseFloat(mLnpd[1]);
  const mMean = text.match(/Mean value of ln likelihood\s*=\s*([-\d.]+)/);
  const mVar = text.match(/Variance of ln likelihood\s*=\s*([-\d.]+)/);
  const mAlpha = text.match(/Mean value of alpha\s*=\s*([-\d.]+)/);

  const lines = text.split(/\r?\n/);

  // 1. Q poblacional
  const popRows: { popId: number; q: number[] }[] = [];
  let inPop = false;
  for (const ln of lines) {
    if (ln.includes('Given') && ln.includes('Inferred Clusters')) {
      inPop = true;
      continue;
    }
    if (inPop) {
      if (ln.trim().startsWith('---')) {
        if (popRows.length > 0) break;
        continue;
      }
      const m = ln.match(/^\s*(\d+)\s*:\s*(.+)$/);
      if (m) {
        const nums = (m[2].match(/[-+]?\d*\.\d+|\d+/g) ?? []).map(Number);
        if (nums.length >= k) {
          popRows.push({ popId: parseInt(m[1], 10), q: nums.slice(0, k) });
        }
      }
    }
  }

  // 2. Q individual
  const qInd: number[] = [];
  const popIndices: number[] = [];
  let inInd = false;
  for (const ln of lines) {
    if (ln.includes('Inferred ancestry of individuals:')) {
      inInd = true;
      continue;
    }
    if (inInd) {
      if (ln.includes(':') && /\(\d+\)/.test(ln)) {
        const [left, right] = ln.split(':', 2);
        const lToks = left.trim().split(/\s+/);
        const qNums = (right.match(/[-+]?\d*\.\d+|\d+/g) ?? []).map(Number);
        if (lToks.length >= 4 && qNums.length >= k) {
          const pId = parseInt(lToks[3], 10);
          popIndices.push(Math.max(0, pId - 1));
          for (let c = 0; c < k; c++) qInd.push(qNums[c]);
        }
      } else if (qInd.length > 0 && (ln.trim() === '' || ln.includes('Estimated Allele Frequencies'))) {
        break;
      }
    }
  }

  if (popRows.length === 0 || qInd.length === 0) return null;

  popRows.sort((a, b) => a.popId - b.popId);
  const qPop: number[] = [];
  for (const pr of popRows) {
    for (const v of pr.q) qPop.push(v);
  }

  return {
    run: {
      k,
      replicate_id: replicateId,
      est_ln_prob_data: lnpd,
      mean_ln_like: mMean ? parseFloat(mMean[1]) : lnpd,
      var_ln_like: mVar ? parseFloat(mVar[1]) : 0,
      alpha_mean: mAlpha ? parseFloat(mAlpha[1]) : 1,
      f_means: Array(k).fill(0),
      q_ind: qInd,
      q_pop: qPop,
      trace: [],
    },
    popIndices,
    nPops: popRows.length,
  };
}

/**
 * Descomprime y parsea un `Results*.zip` completo de STRUCTURE 2.3.x en el navegador.
 */
export function parseStructureResultsZip(buffer: ArrayBuffer): {
  runs: McmcRunResult[];
  popIndices: number[];
  nPops: number;
} {
  const entries = unzipSync(new Uint8Array(buffer));
  const runs: McmcRunResult[] = [];
  let popIndices: number[] = [];
  let nPops = 0;
  let repIdx = 1;

  for (const [name, data] of Object.entries(entries)) {
    const base = name.split('/').pop() ?? '';
    if (!base || name.includes('__MACOSX') || name.endsWith('/')) continue;
    if (base.endsWith('_f') || base.includes('_run_')) {
      const parsed = parseStructureOutputFile(strFromU8(data), repIdx);
      if (parsed) {
        runs.push(parsed.run);
        if (popIndices.length === 0) {
          popIndices = parsed.popIndices;
          nPops = parsed.nPops;
        }
        repIdx++;
      }
    }
  }

  if (runs.length === 0) {
    throw new Error('No se encontraron archivos de corrida *_f válidos dentro del .zip.');
  }
  return { runs, popIndices, nPops };
}

function splitDelimitedLine(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === sep && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

/**
 * Parsea un CSV/TSV de localidades u ocurrencias (formato curso: Especie, Codigo, Referencia, Lat, Lon;
 * y estándar Darwin Core / GBIF: decimalLatitude, decimalLongitude, locality, gbifID, etc.).
 */
export function parseCustomCoordinatesCsv(text: string): LocalityPoint[] {
  const cleaned = text.replace(/^\uFEFF/, '');
  const lines = cleaned.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) throw new Error('El CSV de coordenadas debe tener encabezado y al menos una fila.');

  const first = lines[0];
  const tabCount = (first.match(/\t/g) ?? []).length;
  const semiCount = (first.match(/;/g) ?? []).length;
  const commaCount = (first.match(/,/g) ?? []).length;
  const sep = tabCount >= semiCount && tabCount >= commaCount && tabCount > 0 ? '\t' : semiCount > commaCount ? ';' : ',';

  const hdr = splitDelimitedLine(first, sep).map((h) => h.replace(/^"|"$/g, '').trim().toLowerCase());

  const idxLat = hdr.findIndex((h) =>
    ['lat', 'latitude', 'decimallatitude', 'decimal_latitude', 'latitud', 'y'].includes(h)
  );
  const idxLon = hdr.findIndex((h) =>
    ['lon', 'long', 'lng', 'longitude', 'decimallongitude', 'decimal_longitude', 'longitud', 'x'].includes(h)
  );
  const idxCod = hdr.findIndex((h) =>
    ['codigo', 'código', 'code', 'cod', 'pop', 'site', 'id', 'catalognumber', 'gbifid', 'occurrenceid'].includes(h)
  );
  const idxRef = hdr.findIndex((h) =>
    ['referencia', 'localidad', 'locality', 'verbatimlocality', 'nombre', 'sitio', 'stateprovince', 'municipality', 'county', 'countrycode'].includes(h)
  );

  if (idxLat < 0 || idxLon < 0) {
    throw new Error('El CSV debe incluir columnas de latitud/longitud (Lat/Lon o decimalLatitude/decimalLongitude).');
  }

  const pts: LocalityPoint[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = splitDelimitedLine(lines[i], sep);
    const lat = parseFloat((cols[idxLat] ?? '').replace(',', '.'));
    const lon = parseFloat((cols[idxLon] ?? '').replace(',', '.'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) continue;
    const rawCod = idxCod >= 0 && cols[idxCod] ? cols[idxCod] : `L${pts.length + 1}`;
    const cod = rawCod.length > 18 ? rawCod.slice(0, 18) : rawCod;
    const ref = idxRef >= 0 && cols[idxRef] ? cols[idxRef] : cod;
    pts.push({ id: pts.length + 1, codigo: cod, referencia: ref, lat, lon });
  }
  return pts;
}

export const parseOccurrencesCsv = parseCustomCoordinatesCsv;
