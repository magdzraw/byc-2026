import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Play, Square, Upload, Zap } from 'lucide-react';
import type {
  ConsensusResult,
  EooAooResult,
  GeneticDiversitySummary,
  GenotypeInput,
  LocalityPoint,
  McmcRunResult,
  SpeciesKey,
} from '../types/models';
import { CLUSTER_PALETTE } from '../lib/speciesConfig';
import { parseGenAlExWorkbook, parseStructureInputText, parseStructureResultsZip } from '../lib/parsers';
import {
  computeEvannoConsensusWasm,
  computeGeneticDiversityWasm,
  runFastEmWasm,
  runParallelBayesianGrid,
} from '../lib/workerPool';
import { downloadCsv } from '../lib/exportUtils';
import { FigureGeneticStructure } from './figures/FigureGeneticStructure';

interface Props {
  species: SpeciesKey;
  localities: LocalityPoint[];
  eooAoo: EooAooResult | null;
  regionesGeo: any;
  argentinaGeo: any;
  consensus: ConsensusResult | null;
  onConsensusChange: (c: ConsensusResult | null) => void;
}

export const BayesianPanel: React.FC<Props> = ({
  species,
  localities,
  eooAoo,
  regionesGeo,
  argentinaGeo,
  consensus,
  onConsensusChange,
}) => {
  const [genotype, setGenotype] = useState<GenotypeInput | null>(null);
  const [sourceLabel, setSourceLabel] = useState<string>('');
  const [diversity, setDiversity] = useState<GeneticDiversitySummary | null>(null);
  const [runs, setRuns] = useState<McmcRunResult[]>([]);
  const [popNames, setPopNames] = useState<string[]>([]);
  const [popIndices, setPopIndices] = useState<number[]>([]);
  const [selectedK, setSelectedK] = useState<number>(0);

  // Parámetros MCMC
  const [kMin, setKMin] = useState<number>(1);
  const [kMax, setKMax] = useState<number>(6);
  const [nReps, setNReps] = useState<number>(3);
  const [burnin, setBurnin] = useState<number>(2000);
  const [mcmcReps, setMcmcReps] = useState<number>(3000);
  const [correlatedFreqs, setCorrelatedFreqs] = useState<boolean>(true);
  const [fastEmK, setFastEmK] = useState<number>(4);

  const [running, setRunning] = useState<boolean>(false);
  const [progress, setProgress] = useState<{ completed: number; total: number; workers: number; elapsedS: number } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showFstMatrix, setShowFstMatrix] = useState<boolean>(false);
  const [mismatchWarn, setMismatchWarn] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Al cambiar la especie seleccionada, limpiar el estado genético previo para no mezclar poblaciones
  useEffect(() => {
    abortRef.current?.abort();
    setRunning(false);
    setGenotype(null);
    setSourceLabel('');
    setDiversity(null);
    setRuns([]);
    setPopNames([]);
    setPopIndices([]);
    setSelectedK(0);
    setProgress(null);
    setErrorMsg(null);
    setMismatchWarn(null);
  }, [species]);

  const getPopLats = (pNames: string[]) => {
    const byCode = new Map(localities.map((l) => [l.codigo.toUpperCase(), l.lat]));
    return pNames.map((n, i) => byCode.get(n.toUpperCase()) ?? localities[i]?.lat ?? -37 - i * 0.1);
  };

  const applyGenotype = async (ds: GenotypeInput, label: string) => {
    setErrorMsg(null);
    const validCodes = new Set(localities.map((l) => l.codigo.toUpperCase()));
    const unmatched = ds.pop_names.filter((p) => !validCodes.has(p.toUpperCase()));
    if (unmatched.length > 0) {
      setMismatchWarn(
        `Aviso: ${unmatched.length} de ${ds.pop_names.length} poblaciones del archivo (${unmatched.slice(0, 5).join(', ')}${unmatched.length > 5 ? ', ...' : ''}) no coinciden con las localidades de ${species}. Verifica que el archivo corresponda a la especie seleccionada o carga tu CSV de localidades.`
      );
    } else {
      setMismatchWarn(null);
    }
    setGenotype(ds);
    setSourceLabel(label);
    setPopNames(ds.pop_names);
    setPopIndices(ds.pop_indices);
    setRuns([]);
    onConsensusChange(null);
    const div = await computeGeneticDiversityWasm(ds);
    setDiversity(div);
  };

  const handleLoadExample = async () => {
    try {
      setErrorMsg(null);
      const fname = `genalex_${species.toLowerCase()}.xlsx`;
      const res = await fetch(`${import.meta.env.BASE_URL}data/ejemplos/${fname}`);
      if (!res.ok) throw new Error(`No se encontró ${fname} en /data/ejemplos/.`);
      const buf = await res.arrayBuffer();
      const ds = parseGenAlExWorkbook(buf);
      await applyGenotype(
        ds,
        `Datos del curso ${species} (${ds.marker_type}, ${ds.sample_ids.length} ind., ${ds.locus_names.length} loci)`
      );
    } catch (e: any) {
      setErrorMsg(e?.message ?? String(e));
    }
  };

  const handleFileUpload = async (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    const lname = file.name.toLowerCase();
    try {
      const buf = await file.arrayBuffer();
      if (lname.endsWith('.xlsx') || lname.endsWith('.xls')) {
        const ds = parseGenAlExWorkbook(buf);
        await applyGenotype(ds, `${file.name} (GenAlEx)`);
      } else if (lname.endsWith('.zip')) {
        const parsed = parseStructureResultsZip(buf);
        const pNames = Array.from({ length: parsed.nPops }, (_, i) => localities[i]?.codigo ?? `P${i + 1}`);
        setGenotype(null);
        setDiversity(null);
        setSourceLabel(`${file.name} (Salidas STRUCTURE 2.3.x, ${parsed.runs.length} corridas)`);
        setRuns(parsed.runs);
        setPopNames(pNames);
        setPopIndices(parsed.popIndices);
        const cons = await computeEvannoConsensusWasm(parsed.runs, pNames, parsed.popIndices, getPopLats(pNames), 0);
        setSelectedK(cons.k);
        onConsensusChange(cons);
      } else {
        const txt = new TextDecoder('utf-8').decode(buf);
        const fallback = localities.map((l) => l.codigo);
        const ds = parseStructureInputText(txt, fallback);
        await applyGenotype(ds, `${file.name} (Entrada STRUCTURE)`);
      }
    } catch (e: any) {
      setErrorMsg(e?.message ?? String(e));
    } finally {
      ev.target.value = '';
    }
  };

  const handleRunFastEm = async () => {
    if (!genotype) return;
    setErrorMsg(null);
    setRunning(true);
    try {
      const emRuns: McmcRunResult[] = [];
      for (let k = Math.max(1, kMin); k <= Math.max(kMin + 1, kMax); k++) {
        const r = await runFastEmWasm(genotype, k, 120, 42 + k * 97);
        emRuns.push(r);
      }
      setRuns(emRuns);
      const targetK = Math.min(kMax, Math.max(kMin, fastEmK));
      const cons = await computeEvannoConsensusWasm(emRuns, popNames, popIndices, getPopLats(popNames), targetK);
      setSelectedK(cons.k);
      onConsensusChange(cons);
    } catch (e: any) {
      setErrorMsg(e?.message ?? String(e));
    } finally {
      setRunning(false);
    }
  };

  const handleRunMcmc = async () => {
    if (!genotype) return;
    setErrorMsg(null);
    setRunning(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const t0 = performance.now();

    try {
      const allRuns = await runParallelBayesianGrid(
        genotype,
        {
          kMin,
          kMax: Math.max(kMin, kMax),
          nReps,
          burnin,
          mcmcReps,
          correlatedFreqs,
          alphaInit: 1.0,
          lambda: 1.0,
        },
        (p) => {
          setProgress({
            completed: p.completed,
            total: p.total,
            workers: p.workersUsed,
            elapsedS: Math.round((performance.now() - t0) / 100) / 10,
          });
        },
        ctrl.signal
      );
      setRuns(allRuns);
      const cons = await computeEvannoConsensusWasm(allRuns, popNames, popIndices, getPopLats(popNames), 0);
      setSelectedK(cons.k);
      onConsensusChange(cons);
    } catch (e: any) {
      if (!ctrl.signal.aborted) setErrorMsg(e?.message ?? String(e));
    } finally {
      setRunning(false);
      abortRef.current = null;
    }
  };

  const handleChangeActiveK = async (newK: number) => {
    setSelectedK(newK);
    if (runs.length === 0) return;
    const cons = await computeEvannoConsensusWasm(runs, popNames, popIndices, getPopLats(popNames), newK);
    onConsensusChange(cons);
  };

  const availableKs = useMemo(() => {
    const s = new Set(runs.map((r) => r.k));
    return Array.from(s).sort((a, b) => a - b);
  }, [runs]);

  const bestTrace = useMemo(() => {
    const activeRuns = runs.filter((r) => r.k === (consensus?.k ?? selectedK) && r.trace.length > 2);
    if (activeRuns.length === 0) return null;
    activeRuns.sort((a, b) => b.est_ln_prob_data - a.est_ln_prob_data);
    return activeRuns[0].trace;
  }, [runs, consensus, selectedK]);

  return (
    <div className="space-y-5">
      {/* Cabecera de carga de datos moleculares */}
      <div className="bg-white dark:bg-[#14181A] border border-[#D5DDD9] dark:border-white/[0.09] rounded-2xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-medium text-[#14221E] dark:text-[#F3F6F5]">
              Motor Bayesiano de Estructura Poblacional (Rust / WebAssembly)
            </h2>
            <p className="text-xs text-[#546660] dark:text-[#8F9C98] mt-1 max-w-3xl leading-relaxed">
              Ejecuta el modelo de mezcla bayesiano con frecuencias alélicas correlacionadas o independientes (Pritchard et al., 2000; Falush et al., 2003) directamente en el navegador mediante <em>Web Workers</em> paralelos. Acepta planillas Excel de <strong>GenAlEx (.xlsx)</strong> (SSR y SNP-GBS), archivos de entrada <strong>STRUCTURE (.txt / .str)</strong> o <code>Results.zip</code> ya corridos.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleLoadExample}
              disabled={running}
              className="px-3.5 py-2 text-xs font-medium text-[#1E6B47] dark:text-[#6EE7B7] bg-[#1E6B47]/10 dark:bg-[#1E6B47]/25 border border-[#1E6B47]/30 rounded-xl hover:bg-[#1E6B47]/20 disabled:opacity-50"
            >
              Cargar datos del curso ({species})
            </button>
            <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#1E6B47] rounded-xl hover:bg-[#165337] cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              Subir .xlsx / .str / .zip
              <input type="file" accept=".xlsx,.xls,.txt,.str,.zip" onChange={handleFileUpload} className="hidden" />
            </label>
          </div>
        </div>

        {sourceLabel && (
          <div className="mt-3.5 px-3.5 py-2.5 bg-[#F2F4F3] dark:bg-white/[0.04] border border-[#D5DDD9] dark:border-white/[0.08] rounded-xl text-xs flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-[#14221E] dark:text-[#F3F6F5]">Archivo activo: <span className="font-mono text-[#1E6B47] dark:text-[#6EE7B7]">{sourceLabel}</span></span>
            {diversity && (
              <span className="font-mono text-[11px] text-[#546660] dark:text-[#8F9C98] tabular-nums">
                {diversity.n_ind} ind · {diversity.n_loci} loci ({diversity.marker_type}) · {diversity.n_pops} poblaciones · Faltantes: {diversity.missing_pct.toFixed(1)}%
              </span>
            )}
          </div>
        )}

        {mismatchWarn && (
          <div className="mt-3 px-3.5 py-2 bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700/60 rounded-xl text-xs text-amber-900 dark:text-amber-200">
            {mismatchWarn}
          </div>
        )}

        {errorMsg && (
          <div className="mt-3 px-3.5 py-2 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800/60 rounded-xl text-xs text-red-700 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        {/* Controles del algoritmo bayesiano */}
        {genotype && (
          <div className="mt-4 pt-4 border-t border-[#E5ECE8] dark:border-white/[0.08] space-y-3.5">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
              <label className="block">
                <span className="text-[#546660] dark:text-[#8F9C98] font-medium">K mínimo</span>
                <input
                  type="number" min={1} max={10} value={kMin}
                  onChange={(e) => setKMin(Math.max(1, Number(e.target.value)))}
                  className="mt-1 w-full px-2.5 py-1.5 border border-[#C3CEC9] dark:border-white/15 bg-white dark:bg-[#0A0D0E] text-[#14221E] dark:text-[#F3F6F5] rounded-lg font-mono text-xs"
                />
              </label>
              <label className="block">
                <span className="text-[#546660] dark:text-[#8F9C98] font-medium">K máximo</span>
                <input
                  type="number" min={2} max={10} value={kMax}
                  onChange={(e) => setKMax(Math.max(kMin, Math.min(10, Number(e.target.value))))}
                  className="mt-1 w-full px-2.5 py-1.5 border border-[#C3CEC9] dark:border-white/15 bg-white dark:bg-[#0A0D0E] text-[#14221E] dark:text-[#F3F6F5] rounded-lg font-mono text-xs"
                />
              </label>
              <label className="block">
                <span className="text-[#546660] dark:text-[#8F9C98] font-medium">Réplicas / K</span>
                <input
                  type="number" min={1} max={10} value={nReps}
                  onChange={(e) => setNReps(Math.max(1, Math.min(10, Number(e.target.value))))}
                  className="mt-1 w-full px-2.5 py-1.5 border border-[#C3CEC9] dark:border-white/15 bg-white dark:bg-[#0A0D0E] text-[#14221E] dark:text-[#F3F6F5] rounded-lg font-mono text-xs"
                />
              </label>
              <label className="block">
                <span className="text-[#546660] dark:text-[#8F9C98] font-medium">Burn-in MCMC</span>
                <input
                  type="number" min={500} max={20000} step={500} value={burnin}
                  onChange={(e) => setBurnin(Math.max(200, Number(e.target.value)))}
                  className="mt-1 w-full px-2.5 py-1.5 border border-[#C3CEC9] dark:border-white/15 bg-white dark:bg-[#0A0D0E] text-[#14221E] dark:text-[#F3F6F5] rounded-lg font-mono text-xs"
                />
              </label>
              <label className="block">
                <span className="text-[#546660] dark:text-[#8F9C98] font-medium">Iteraciones MCMC</span>
                <input
                  type="number" min={500} max={30000} step={500} value={mcmcReps}
                  onChange={(e) => setMcmcReps(Math.max(200, Number(e.target.value)))}
                  className="mt-1 w-full px-2.5 py-1.5 border border-[#C3CEC9] dark:border-white/15 bg-white dark:bg-[#0A0D0E] text-[#14221E] dark:text-[#F3F6F5] rounded-lg font-mono text-xs"
                />
              </label>
              <label className="block">
                <span className="text-[#546660] dark:text-[#8F9C98] font-medium">Modelo alélico</span>
                <select
                  value={correlatedFreqs ? 'corr' : 'indep'}
                  onChange={(e) => setCorrelatedFreqs(e.target.value === 'corr')}
                  className="mt-1 w-full px-2.5 py-1.5 border border-[#C3CEC9] dark:border-white/15 bg-white dark:bg-[#0A0D0E] text-[#14221E] dark:text-[#F3F6F5] rounded-lg text-xs"
                >
                  <option value="corr">Correlacionado (Falush 2003)</option>
                  <option value="indep">Independiente (Pritchard 2000)</option>
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                onClick={handleRunMcmc}
                disabled={running}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#1E6B47] rounded-xl hover:bg-[#165337] disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                Ejecutar MCMC Bayesiano ({(kMax - kMin + 1) * nReps} corridas en paralelo)
              </button>

              <div className="inline-flex items-center gap-1.5">
                <button
                  onClick={handleRunFastEm}
                  disabled={running}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#14221E] dark:text-[#F3F6F5] bg-white dark:bg-white/[0.06] border border-[#C3CEC9] dark:border-white/15 rounded-xl hover:bg-black/5 dark:hover:bg-white/12 disabled:opacity-50"
                >
                  <Zap className="w-3.5 h-3.5 text-[#F97316]" />
                  Vista rápida EM (K = {fastEmK})
                </button>
                <input
                  type="number" min={2} max={10} value={fastEmK}
                  onChange={(e) => setFastEmK(Math.max(2, Math.min(10, Number(e.target.value))))}
                  className="w-14 px-2 py-1.5 border border-[#C3CEC9] dark:border-white/15 bg-white dark:bg-[#0A0D0E] text-[#14221E] dark:text-[#F3F6F5] rounded-lg font-mono text-xs"
                  title="Valor de K para vista rápida EM"
                />
              </div>

              {running && (
                <button
                  onClick={() => abortRef.current?.abort()}
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800/60 rounded-xl hover:bg-red-100"
                >
                  <Square className="w-3 h-3" /> Cancelar
                </button>
              )}
            </div>

            {progress && (running || progress.completed > 0) && (
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] font-mono text-[#546660] dark:text-[#8F9C98]">
                  <span>
                    {running ? 'Muestreando cadenas MCMC en Rust/WASM...' : 'Corrida MCMC completada'} ({progress.completed}/{progress.total} corridas · {progress.workers} Web Workers)
                  </span>
                  <span>{progress.elapsedS.toFixed(1)} s</span>
                </div>
                <div className="w-full h-2 bg-black/10 dark:bg-white/10 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#1E6B47] dark:bg-[#34D399] transition-all duration-200"
                    style={{ width: `${(progress.completed / Math.max(1, progress.total)) * 100}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Tabla de diversidad genética tipo GenAlEx */}
      {diversity && (
        <div className="bg-white dark:bg-[#14181A] border border-[#D5DDD9] dark:border-white/[0.09] rounded-2xl overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-[#F2F4F3] dark:bg-white/[0.03] border-b border-[#D5DDD9] dark:border-white/[0.08]">
            <div>
              <h3 className="text-sm font-medium text-[#14221E] dark:text-[#F3F6F5]">Diversidad Genética Poblacional (Estándar GenAlEx)</h3>
              <p className="text-xs text-[#546660] dark:text-[#8F9C98] font-mono">
                Media Na = {diversity.mean_na.toFixed(2)} · Ne = {diversity.mean_ne.toFixed(2)} · Ho = {diversity.mean_ho.toFixed(3)} · He = {diversity.mean_he.toFixed(3)} · Fis = {diversity.mean_fis.toFixed(3)} · Fst global = {diversity.global_fst.toFixed(3)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowFstMatrix((v) => !v)}
                className="px-2.5 py-1.5 text-xs font-medium text-[#14221E] dark:text-[#F3F6F5] bg-white dark:bg-white/[0.06] border border-[#C3CEC9] dark:border-white/15 rounded-lg hover:bg-black/5 dark:hover:bg-white/12"
              >
                {showFstMatrix ? 'Ocultar matriz Fst' : 'Ver matriz Fst pareado'}
              </button>
              <button
                onClick={() => downloadCsv(diversity.populations as any, `diversidad_genetica_${species.toLowerCase()}.csv`)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#14221E] dark:text-[#F3F6F5] bg-white dark:bg-white/[0.06] border border-[#C3CEC9] dark:border-white/15 rounded-lg hover:bg-black/5 dark:hover:bg-white/12"
              >
                <Download className="w-3.5 h-3.5" /> CSV
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-[#F8FAF9] dark:bg-white/[0.02] border-b border-[#E5ECE8] dark:border-white/[0.07] text-[#546660] dark:text-[#8F9C98] font-medium">
                  <th className="px-3 py-2">Población</th>
                  <th className="px-3 py-2 text-right">N</th>
                  <th className="px-3 py-2 text-right">Na</th>
                  <th className="px-3 py-2 text-right">Ne</th>
                  <th className="px-3 py-2 text-right">Ho</th>
                  <th className="px-3 py-2 text-right">He</th>
                  <th className="px-3 py-2 text-right">uHe</th>
                  <th className="px-3 py-2 text-right">Fis</th>
                  <th className="px-3 py-2 text-right">Alelos privados</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5ECE8] dark:divide-white/[0.06] font-mono tabular-nums text-[#14221E] dark:text-[#DCE4E1]">
                {diversity.populations.map((p) => (
                  <tr key={p.pop_name} className="hover:bg-black/[0.02] dark:hover:bg-white/[0.03]">
                    <td className="px-3 py-1.5 font-sans font-semibold text-[#14221E] dark:text-white">{p.pop_name}</td>
                    <td className="px-3 py-1.5 text-right">{p.n_ind}</td>
                    <td className="px-3 py-1.5 text-right">{p.na.toFixed(2)}</td>
                    <td className="px-3 py-1.5 text-right">{p.ne.toFixed(2)}</td>
                    <td className="px-3 py-1.5 text-right">{p.ho.toFixed(3)}</td>
                    <td className="px-3 py-1.5 text-right">{p.he.toFixed(3)}</td>
                    <td className="px-3 py-1.5 text-right">{p.uhe.toFixed(3)}</td>
                    <td className="px-3 py-1.5 text-right">{p.fis.toFixed(3)}</td>
                    <td className="px-3 py-1.5 text-right">{p.private_alleles}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {showFstMatrix && (
            <div className="p-3 border-t border-[#E5ECE8] dark:border-white/[0.08] overflow-x-auto bg-[#F8FAF9] dark:bg-white/[0.02]">
              <div className="text-xs font-medium text-[#14221E] dark:text-[#F3F6F5] mb-2">Matriz de diferenciación genética pareada (Fst)</div>
              <table className="text-[11px] font-mono border-collapse">
                <thead>
                  <tr>
                    <th className="p-1 text-left">Pop</th>
                    {diversity.populations.map((p) => (
                      <th key={p.pop_name} className="p-1 text-right font-semibold">{p.pop_name}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {diversity.populations.map((p, i) => (
                    <tr key={p.pop_name}>
                      <td className="p-1 font-semibold">{p.pop_name}</td>
                      {diversity.pairwise_fst[i].map((v, j) => (
                        <td
                          key={j}
                          className="p-1 text-right"
                          style={{
                            backgroundColor: i === j ? 'rgba(143,156,152,0.14)' : `rgba(30, 107, 71, ${Math.min(0.75, v * 1.5)})`,
                            color: v > 0.25 ? '#ffffff' : undefined,
                          }}
                        >
                          {i === j ? '—' : v.toFixed(3)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Resultados del agrupamiento bayesiano + Evanno + Figura Compuesta */}
      {consensus && (
        <>
          <div className="bg-white dark:bg-[#14181A] border border-[#D5DDD9] dark:border-white/[0.09] rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-medium text-[#14221E] dark:text-[#F3F6F5]">
                  Consenso Bayesiano (K = {consensus.k}) y Diagnóstico de Evanno
                </h3>
                <p className="text-xs text-[#546660] dark:text-[#8F9C98] font-mono">
                  K sugerido (Evanno ΔK): K = {consensus.suggested_k} · Réplicas alineadas (CLUMPP): {consensus.n_reps_used} · Similitud media: {consensus.clumpp_similarity.toFixed(4)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-[#546660] dark:text-[#8F9C98]">K activo:</span>
                {availableKs.map((kv) => (
                  <button
                    key={kv}
                    onClick={() => handleChangeActiveK(kv)}
                    className={`px-2.5 py-1 text-xs font-mono rounded-lg border ${
                      consensus.k === kv
                        ? 'bg-[#1E6B47] text-white border-[#1E6B47]'
                        : 'bg-white dark:bg-white/[0.06] text-[#14221E] dark:text-[#E2EAE7] border-[#C3CEC9] dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/12'
                    }`}
                  >
                    K={kv}{kv === consensus.suggested_k ? ' *' : ''}
                  </button>
                ))}
                <button
                  onClick={() => {
                    const rows = consensus.populations.map((p) => {
                      const base: Record<string, unknown> = {
                        Poblacion: p.pop_name,
                        n_ind: p.n_ind,
                        Cluster_dom: `K${p.cluster_dom}`,
                        Q_max: p.q_max,
                        Entropia_Hq: p.entropy_q,
                        Estado: p.estado_mezcla,
                      };
                      p.q.forEach((v, idx) => { base[`K${idx + 1}`] = v; });
                      return base;
                    });
                    downloadCsv(rows, `ancestria_poblaciones_${species.toLowerCase()}_K${consensus.k}.csv`);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#14221E] dark:text-[#F3F6F5] bg-white dark:bg-white/[0.06] border border-[#C3CEC9] dark:border-white/15 rounded-lg hover:bg-black/5 dark:hover:bg-white/12"
                >
                  <Download className="w-3.5 h-3.5" /> CSV Q
                </button>
              </div>
            </div>

            {/* Traza de convergencia MCMC */}
            {bestTrace && (
              <div className="border border-[#E5ECE8] dark:border-white/[0.08] rounded-xl p-3 bg-[#F8FAF9] dark:bg-white/[0.03]">
                <div className="text-[11px] font-medium text-[#546660] dark:text-[#8F9C98] mb-1">
                  Traza de convergencia log-verosimilitud ln P(D | Q, P), mejor réplica (K = {consensus.k})
                </div>
                <svg viewBox="0 0 700 105" className="w-full h-24">
                  {(() => {
                    const xs = bestTrace.map((t) => t[0]);
                    const ys = bestTrace.map((t) => t[1]);
                    const x0 = Math.min(...xs), x1 = Math.max(...xs);
                    const y0 = Math.min(...ys), y1 = Math.max(...ys);
                    const px = (x: number) => 55 + ((x - x0) / Math.max(1, x1 - x0)) * 630;
                    const py = (y: number) => 85 - ((y - y0) / Math.max(1, y1 - y0)) * 72;
                    return (
                      <>
                        <line x1={55} y1={13} x2={55} y2={85} stroke="#94a3b8" strokeWidth={0.8} />
                        <line x1={55} y1={85} x2={685} y2={85} stroke="#94a3b8" strokeWidth={0.8} />
                        <polyline
                          fill="none"
                          stroke="#34D399"
                          strokeWidth={1.8}
                          points={bestTrace.map(([x, y]) => `${px(x).toFixed(1)},${py(y).toFixed(1)}`).join(' ')}
                        />
                        <text x={50} y={18} textAnchor="end" fontSize={9} fill="#8F9C98">{y1.toFixed(0)}</text>
                        <text x={50} y={85} textAnchor="end" fontSize={9} fill="#8F9C98">{y0.toFixed(0)}</text>
                        <text x={370} y={100} textAnchor="middle" fontSize={9} fill="#8F9C98">Iteración ({x0} → {x1})</text>
                      </>
                    );
                  })()}
                </svg>
              </div>
            )}

            {/* Tabla de Q poblacional */}
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-[#F8FAF9] dark:bg-white/[0.02] border-b border-[#E5ECE8] dark:border-white/[0.07] text-[#546660] dark:text-[#8F9C98] font-medium">
                    <th className="px-3 py-2">Localidad</th>
                    <th className="px-3 py-2 text-right">n</th>
                    {Array.from({ length: consensus.k }, (_, i) => (
                      <th key={i} className="px-3 py-2 text-right">
                        <span className="inline-flex items-center gap-1">
                          <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ backgroundColor: CLUSTER_PALETTE[i] }} />
                          K{i + 1}
                        </span>
                      </th>
                    ))}
                    <th className="px-3 py-2 text-right">Q_max</th>
                    <th className="px-3 py-2 text-right">Entropía H_Q</th>
                    <th className="px-3 py-2">Clasificación</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5ECE8] dark:divide-white/[0.06] font-mono tabular-nums text-[#14221E] dark:text-[#DCE4E1]">
                  {consensus.populations.map((p) => (
                    <tr key={p.pop_name} className="hover:bg-black/[0.02] dark:hover:bg-white/[0.03]">
                      <td className="px-3 py-1.5 font-sans font-semibold text-[#14221E] dark:text-white">{p.pop_name}</td>
                      <td className="px-3 py-1.5 text-right">{p.n_ind}</td>
                      {p.q.map((v, cIdx) => (
                        <td key={cIdx} className={`px-3 py-1.5 text-right ${cIdx + 1 === p.cluster_dom ? 'font-bold text-[#14221E] dark:text-white' : 'text-[#64746E] dark:text-[#8F9C98]'}`}>
                          {v.toFixed(3)}
                        </td>
                      ))}
                      <td className="px-3 py-1.5 text-right">{p.q_max.toFixed(3)}</td>
                      <td className="px-3 py-1.5 text-right">{p.entropy_q.toFixed(3)}</td>
                      <td className="px-3 py-1.5 font-sans">
                        <span className={`px-2 py-0.5 rounded-md text-[11px] font-medium ${p.q_max >= 0.8 ? 'bg-[#1E6B47]/15 text-[#1E6B47] dark:text-[#6EE7B7]' : 'bg-[#EA580C]/15 text-[#EA580C] dark:text-[#FDBA74]'}`}>
                          {p.estado_mezcla}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Figura Compuesta A + B + C — SIEMPRE en blanco académico de publicación */}
          <div className="academic-figure-frame rounded-2xl overflow-hidden shadow-sm">
            <FigureGeneticStructure
              species={species}
              consensus={consensus}
              popIndices={popIndices}
              localities={localities}
              eooAoo={eooAoo}
              regionesGeo={regionesGeo}
              argentinaGeo={argentinaGeo}
            />
          </div>
        </>
      )}
    </div>
  );
};
