/**
 * Suite ligera de verificación de parsers moleculares (Node.js 22+ con strip-types o esbuild/tsx).
 * Verifica la corrección crítica de alelos SNP 0/1 en STRUCTURE, GenAlEx CSV, Genepop y VCF.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const parsersTs = fs.readFileSync(path.resolve(__dirname, '../src/lib/parsers.ts'), 'utf8');

// Usar el compilador TypeScript local (ya instalado en devDependencies) para evaluar parsers.ts en memoria
const ts = await import('typescript');
const transpiled = ts.default.transpileModule(parsersTs, {
  compilerOptions: {
    module: ts.default.ModuleKind.ESNext,
    target: ts.default.ScriptTarget.ES2022,
  },
}).outputText;

const tmpMjs = path.resolve(__dirname, '.tmp_parsers_test.mjs');
fs.writeFileSync(tmpMjs, transpiled, 'utf8');

try {
  const mod = await import(`file://${tmpMjs.replace(/\\/g, '/')}`);

  // 1. Verificar corrección crítica SNP 0/1 en STRUCTURE (0 NO debe convertirse en -9)
  const strSnp = [
    'snp1 snp2 snp3',
    'ind1 P1 0 0 0 1 -9 -9',
    'ind2 P1 0 1 1 1 0 0',
    'ind3 P2 1 1 0 0 1 0',
  ].join('\n');
  const resStr = mod.parseStructureInputText(strSnp);
  assert.equal(resStr.sample_ids.length, 3);
  assert.equal(resStr.locus_names.length, 3);
  assert.deepEqual(resStr.alleles.slice(0, 6), [0, 0, 0, 1, -9, -9], 'Alelos 0 en STRUCTURE SNP deben preservarse');
  assert.equal(resStr.marker_type, 'SNP (STRUCTURE)');

  // 2. Verificar formato GenAlEx CSV (0 SÍ es dato faltante según estándar GenAlEx)
  const genalexCsv = [
    '2,2,2,1,1',
    'SSR,,TestSp,PopA,PopB',
    'Sample,Pop,L1,,L2,',
    's1,PopA,120,124,0,0',
    's2,PopB,124,124,200,202',
  ].join('\n');
  const resCsv = mod.parseGenAlExCsv(genalexCsv);
  assert.deepEqual(resCsv.pop_names, ['PopA', 'PopB']);
  assert.deepEqual(resCsv.alleles, [120, 124, -9, -9, 124, 124, 200, 202]);

  // 3. Verificar formato Genepop 3-dígitos (000 = faltante)
  const genepopTxt = [
    'Test Genepop Dataset',
    'Loc1',
    'Loc2',
    'POP Norte',
    'N1 , 102104 000000',
    'N2 , 102102 200204',
    'POP Sur',
    'S1 , 104104 204204',
  ].join('\n');
  const resGen = mod.parseGenepopText(genepopTxt);
  assert.equal(resGen.sample_ids.length, 3);
  assert.deepEqual(resGen.pop_names, ['Norte', 'Sur']);
  assert.deepEqual(resGen.alleles.slice(0, 4), [102, 104, -9, -9]);

  // 4. Verificar formato VCF SNP (0/0, 0|1, 1/1, ./.)
  const vcfTxt = [
    '##fileformat=VCFv4.2',
    '#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\tNA_01\tNA_02\tSA_01\tSA_02',
    'chr1\t100\trs1\tA\tG\t.\tPASS\t.\tGT:DP\t0/0:30\t0|1:25\t1/1:20\t./.:0',
    'chr1\t200\t.\tC\tT\t.\tPASS\t.\tGT\t0/1\t0/0\t1/1\t1/0',
  ].join('\n');
  const resVcf = mod.parseVcfText(vcfTxt);
  assert.equal(resVcf.marker_type, 'SNP (VCF)');
  assert.deepEqual(resVcf.pop_names, ['NA', 'SA']);
  assert.deepEqual(resVcf.locus_names, ['rs1', 'chr1:200']);
  // ind 0 (NA_01): rs1=0/0, chr1:200=0/1; ind 3 (SA_02): rs1=./. (-9,-9), chr1:200=1/0
  assert.deepEqual(resVcf.alleles.slice(0, 4), [0, 0, 0, 1]);
  assert.deepEqual(resVcf.alleles.slice(12, 16), [-9, -9, 1, 0]);

  // 5. Verificar compactación de poblaciones fantasma en GenAlEx CSV (fila 1 difiere de col B, caso Manilkara zapota)
  const genalexPhantom = [
    '2,2,2,1,1',
    'SSR,,Manilkara,ChawakBut,LaMilpa',
    'Sample,Pop,Mz03,,Mz42,',
    'B004,CH,201,203,153,153',
    'B005,LM,203,203,153,155',
  ].join('\n');
  const resPhantom = mod.parseGenAlExCsv(genalexPhantom);
  assert.deepEqual(resPhantom.pop_names, ['CH', 'LM'], 'No deben crearse poblaciones vacías cuando fila 1 difiere de columna B');
  assert.deepEqual(resPhantom.pop_indices, [0, 1]);

  // 6. Verificar planilla Excel tabular diploide de 1 fila con columnas vacías al final (caso Euterpe edulis / WB_micros.xls)
  const XLSX = (await import('xlsx')).default;
  const wsTab = XLSX.utils.aoa_to_sheet([
    ['ID', 'EE5', '', 'EE8', '', '', '', '', ''],
    [225, 121, 121, 97, 107, '', '', '', ''],
    [226, 103, 0, 107, 127, '', '', '', ''],
  ]);
  const wbTab = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wbTab, wsTab, 'Planilha1');
  const bufTab = XLSX.write(wbTab, { type: 'array', bookType: 'xlsx' });
  const resTab = mod.parseGenAlExWorkbook(bufTab);
  assert.equal(resTab.sample_ids.length, 2);
  assert.deepEqual(resTab.locus_names, ['EE5', 'EE8']);
  assert.deepEqual(resTab.pop_names, ['Pop1']);
  assert.deepEqual(resTab.alleles, [121, 121, 97, 107, 103, -9, 107, 127]);

  console.log('OK: Todos los tests de parsers (STRUCTURE SNP 0/1, GenAlEx CSV/phantom/tabular, Genepop, VCF) pasaron.');
} finally {
  if (fs.existsSync(tmpMjs)) fs.unlinkSync(tmpMjs);
}
