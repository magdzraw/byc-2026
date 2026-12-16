import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Download,
  Dna,
  Flame,
  Globe,
  Map as MapIcon,
  Play,
  SlidersHorizontal,
  Upload,
} from 'lucide-react';
import type {
  BiodiversityResult,
  ConsensusResult,
  EooAooResult,
  EvaluationScale,
  LocalityPoint,
  MapBiomasCommunalDataset,
  MapBiomasDiagnostic,
  OccurrencePoint,
  SpeciesKey,
} from './types/models';
import { SPECIES_CATALOG } from './lib/speciesConfig';
import { fetchAndCurateSpeciesGbif, fetchCompanionFloraGbif, type GbifCurationReport } from './lib/gbif';
import { parseCustomCoordinatesCsv } from './lib/parsers';
import { computeBiodiversityWasm, computeEooAooWasm } from './lib/workerPool';
import { runMapBiomasDiagnostic } from './lib/mapbiomasCog';
import { buildQgisGeoPackage } from './lib/gpkgExport';
import { downloadBlob, downloadCsv } from './lib/exportUtils';
import { InteractiveMap } from './components/InteractiveMap';
import { BayesianPanel } from './components/BayesianPanel';
import { FigureMapBiomas12A } from './components/figures/FigureMapBiomas12A';
import { FigureMapBiomas12B } from './components/figures/FigureMapBiomas12B';
import { FigureMapBiomas12C } from './components/figures/FigureMapBiomas12C';

type TabKey = 'map' | 'uicn' | 'genetics' | 'mapbiomas' | 'methods';

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('map');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [openSection, setOpenSection] = useState<'spatial' | 'mapbiomas' | 'localities' | null>('spatial');

  // Parámetros del análisis
  const [species, setSpecies] = useState<SpeciesKey>('Lleuque');
  const [scale, setScale] = useState<EvaluationScale>('RCE_CHILE');
  const [includeCsvInUicn, setIncludeCsvInUicn] = useState(true);
  const [maxUncertaintyM, setMaxUncertaintyM] = useState(2000);
  const [aooSteps, setAooSteps] = useState(10);
  const [hexRadiusM, setHexRadiusM] = useState(2500);
  const [bufferRadiusM, setBufferRadiusM] = useState(7500);
  const [maxFloraRecords, setMaxFloraRecords] = useState(900);
  const [useCog30m, setUseCog30m] = useState(true);
  const [customLulcFile, setCustomLulcFile] = useState<File | null>(null);
  const [customFuegoFile, setCustomFuegoFile] = useState<File | null>(null);
  const [customLocalities, setCustomLocalities] = useState<LocalityPoint[] | null>(null);

  // Datos base cargados una sola vez desde /data/
  const [baseLoaded, setBaseLoaded] = useState(false);
  const [coordsCatalog, setCoordsCatalog] = useState<Record<string, LocalityPoint[]>>({});
  const [regionesGeo, setRegionesGeo] = useState<any>(null);
  const [comunasGeo, setComunasGeo] = useState<any>(null);
  const [tierraEooText, setTierraEooText] = useState<string | null>(null);
  const [argentinaGeo, setArgentinaGeo] = useState<any>(null);
  const [mbCommunal, setMbCommunal] = useState<MapBiomasCommunalDataset | null>(null);

  // Resultados activos
  const [statusMsg, setStatusMsg] = useState('Cargando cartografía base de Chile...');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [gbifReport, setGbifReport] = useState<GbifCurationReport | null>(null);
  const [occurrences, setOccurrences] = useState<OccurrencePoint[]>([]);
  const [eooAoo, setEooAoo] = useState<EooAooResult | null>(null);
  const [biodiversity, setBiodiversity] = useState<BiodiversityResult | null>(null);
  const [consensus, setConsensus] = useState<ConsensusResult | null>(null);
  const [mapbiomas, setMapbiomas] = useState<MapBiomasDiagnostic | null>(null);
  const [exportingGpkg, setExportingGpkg] = useState(false);

  const activeLocalities = customLocalities ?? coordsCatalog[species] ?? [];
  const meta = SPECIES_CATALOG[species];

  // 1. Cargar datos base estáticos de Chile una única vez
  useEffect(() => {
    const base = import.meta.env.BASE_URL;
    Promise.all([
      fetch(`${base}data/coordenadas.json`).then((r) => r.json()),
      fetch(`${base}data/chile_regiones.geojson`).then((r) => r.json()),
      fetch(`${base}data/chile_comunas.geojson`).then((r) => r.json()),
      fetch(`${base}data/chile_tierra_eoo.geojson`).then((r) => r.text()),
      fetch(`${base}data/mapbiomas_col2_comunal.json`).then((r) => r.json()),
      fetch(`${base}data/argentina_contexto.geojson`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ])
      .then(([coords, reg, com, tierraTxt, mbCom, arg]) => {
        setCoordsCatalog(coords);
        setRegionesGeo(reg);
        setComunasGeo(com);
        setTierraEooText(tierraTxt);
        setMbCommunal(mbCom);
        setArgentinaGeo(arg);
        setBaseLoaded(true);
        setStatusMsg('Motor Rust/WASM y cartografía base listos.');
      })
      .catch((err) => {
        setErrorMsg(`Error cargando datos base: ${err?.message ?? err}`);
      });
  }, []);

  // 2. Pipeline completo (GBIF + EOO/AOO WASM + Flora Hexagonal WASM + MapBiomas 30 m COG WASM)
  const runFullPipeline = useCallback(
    async (spOverride?: SpeciesKey, locsOverride?: LocalityPoint[], consOverride?: ConsensusResult | null) => {
      const sp = spOverride ?? species;
      const locs = locsOverride ?? customLocalities ?? coordsCatalog[sp] ?? [];
      if (!comunasGeo || !mbCommunal || locs.length === 0) return;

      setBusy(true);
      setErrorMsg(null);
      try {
        // Paso A: GBIF + curaduría + EOO/AOO en Rust/WASM
        const report = await fetchAndCurateSpeciesGbif(
          sp,
          scale,
          locs,
          includeCsvInUicn,
          maxUncertaintyM,
          setStatusMsg
        );
        setGbifReport(report);
        setOccurrences(report.occurrences);

        setStatusMsg('Calculando EOO terrestre (LAEA) y AOO optimizado en Rust/WASM...');
        const maskStr = scale === 'RCE_CHILE' ? tierraEooText : null;
        const eooRes = await computeEooAooWasm(
          report.occurrences.map((o) => ({ lon: o.lon, lat: o.lat })),
          maskStr,
          aooSteps,
          SPECIES_CATALOG[sp].aooLitGridM ?? 0
        );
        setEooAoo(eooRes);

        // Paso B: Flora vascular acompañante + malla hexagonal Chao-Jost
        const floraRecs = await fetchCompanionFloraGbif(locs, maxFloraRecords, setStatusMsg);
        setStatusMsg(`Calculando malla hexagonal de diversidad (${floraRecs.length} registros) en Rust/WASM...`);
        const bioRes = await computeBiodiversityWasm(
          locs.map((l) => ({ lon: l.lon, lat: l.lat })),
          floraRecs,
          hexRadiusM,
          bufferRadiusM,
          15
        );
        setBiodiversity(bioRes);

        // Paso C: Diagnóstico MapBiomas Chile Col. 2.0 + COG 30 m + Fuego Col. 1
        const mbRes = await runMapBiomasDiagnostic({
          species: sp,
          localities: locs,
          comunasGeo,
          communalData: mbCommunal,
          cogBaseUrl: `${import.meta.env.BASE_URL}cog`,
          useCog30m,
          customLulcFile,
          customFuegoFile,
          consensus: consOverride !== undefined ? consOverride : consensus,
          bufferRadiusM,
          onStatus: setStatusMsg,
        });
        setMapbiomas(mbRes);
        setStatusMsg(
          `Análisis completo: ${sp} (${mbRes.modo}${mbRes.fuego_disponible ? ' + Fuego Col. 1' : ''}).`
        );
      } catch (e: any) {
        setErrorMsg(e?.message ?? String(e));
        setStatusMsg('Error durante el análisis.');
      } finally {
        setBusy(false);
      }
    },
    [
      species,
      scale,
      includeCsvInUicn,
      maxUncertaintyM,
      aooSteps,
      hexRadiusM,
      bufferRadiusM,
      maxFloraRecords,
      useCog30m,
      customLulcFile,
      customFuegoFile,
      customLocalities,
      coordsCatalog,
      comunasGeo,
      mbCommunal,
      tierraEooText,
      consensus,
    ]
  );

  // Ejecutar análisis inicial automático al cargar datos base
  useEffect(() => {
    if (baseLoaded && !mapbiomas && !busy && (coordsCatalog[species]?.length ?? 0) > 0) {
      runFullPipeline(species, coordsCatalog[species]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseLoaded]);

  // Al actualizar el consenso bayesiano, reintegrar exposición por unidad genética (Moritz 1994) en MapBiomas
  const handleConsensusUpdate = async (newCons: ConsensusResult | null) => {
    setConsensus(newCons);
    if (mapbiomas && comunasGeo && mbCommunal && activeLocalities.length > 0) {
      const updated = await runMapBiomasDiagnostic({
        species,
        localities: activeLocalities,
        comunasGeo,
        communalData: mbCommunal,
        cogBaseUrl: `${import.meta.env.BASE_URL}cog`,
        useCog30m,
        customLulcFile,
        customFuegoFile,
        consensus: newCons,
        bufferRadiusM,
        onStatus: setStatusMsg,
      });
      setMapbiomas(updated);
    }
  };

  const handleExportGpkg = async () => {
    setExportingGpkg(true);
    try {
      const bytes = await buildQgisGeoPackage({
        species,
        localities: activeLocalities,
        occurrences,
        eooAoo,
        biodiversity,
        consensus,
        mapbiomas,
        bufferRadiusM,
      });
      const suf = scale === 'RCE_CHILE' ? 'rce_cl' : 'uicn_global';
      downloadBlob(
        new Blob([bytes.buffer as ArrayBuffer], { type: 'application/geopackage+sqlite3' }),
        `analisis_completo_${species.toLowerCase()}_${suf}.gpkg`
      );
    } catch (e: any) {
      setErrorMsg(`Error generando GeoPackage: ${e?.message ?? e}`);
    } finally {
      setExportingGpkg(false);
    }
  };

  const handleCustomCsv = async (ev: React.ChangeEvent<HTMLInputElement>) => {
    const f = ev.target.files?.[0];
    if (!f) return;
    try {
      const txt = await f.text();
      const pts = parseCustomCoordinatesCsv(txt);
      setCustomLocalities(pts);
      setErrorMsg(null);
    } catch (e: any) {
      setErrorMsg(e?.message ?? String(e));
    } finally {
      ev.target.value = '';
    }
  };

  return (
    <div className="h-screen flex flex-col bg-[#f3f5f4] text-[#14221e] overflow-hidden">
      {/* Barra superior plana — Atlas Cartográfico */}
      <header className="shrink-0 z-30 bg-white border-b border-[#d5ddd9] px-4 h-12 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={() => setSidebarOpen((s) => !s)}
            className="p-1.5 rounded-[3px] border border-[#c3cec9] text-[#4a5d57] hover:bg-[#f3f5f4] shrink-0"
            title="Mostrar u ocultar parámetros"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
          </button>
          <div className="flex items-center gap-2.5 min-w-0">
            <h1 className="text-[13.5px] font-semibold tracking-tight text-[#14221e] shrink-0">
              BYC-2026
            </h1>
            <span className="hidden sm:inline text-[#c3cec9]">|</span>
            <span className="hidden sm:inline text-xs text-[#546660] truncate">
              Conservación y Genética del Paisaje
            </span>
          </div>
        </div>

        {/* Navegación horizontal con subrayado cartográfico */}
        <nav className="hidden lg:flex items-center gap-5 h-full">
          {[
            { id: 'map' as TabKey, label: 'Mapa', icon: MapIcon },
            { id: 'uicn' as TabKey, label: 'UICN y Flora', icon: Globe },
            { id: 'genetics' as TabKey, label: 'Genética Bayesiana', icon: Dna },
            { id: 'mapbiomas' as TabKey, label: 'MapBiomas', icon: Flame },
            { id: 'methods' as TabKey, label: 'Metodología', icon: BookOpen },
          ].map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setActiveTab(t.id)}
                className={`h-full inline-flex items-center text-[12.5px] border-b-2 transition-colors ${
                  active
                    ? 'border-[#265c4b] text-[#14221e] font-semibold'
                    : 'border-transparent text-[#546660] hover:text-[#14221e]'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          <span
            className="hidden 2xl:inline-block text-[11px] font-mono text-[#546660] max-w-[200px] truncate"
            title={statusMsg}
          >
            {statusMsg}
          </span>
          <button
            onClick={handleExportGpkg}
            disabled={exportingGpkg || !eooAoo}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#265c4b] rounded-[3px] hover:bg-[#1e4a3c] disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            {exportingGpkg ? 'Generando...' : 'Exportar GeoPackage'}
          </button>
        </div>
      </header>

      {/* Navegación móvil/tablet */}
      <div className="lg:hidden shrink-0 bg-white border-b border-[#d5ddd9] px-3 py-1.5 flex overflow-x-auto gap-1.5">
        {[
          { id: 'map' as TabKey, label: 'Mapa' },
          { id: 'uicn' as TabKey, label: 'UICN y Flora' },
          { id: 'genetics' as TabKey, label: 'Genética' },
          { id: 'mapbiomas' as TabKey, label: 'MapBiomas' },
          { id: 'methods' as TabKey, label: 'Metodología' },
        ].map((t) => {
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id)}
              className={`px-2.5 py-1 text-xs font-medium rounded-[3px] shrink-0 ${
                active ? 'bg-[#265c4b] text-white' : 'text-[#4a5d57] bg-[#f3f5f4]'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Panel lateral izquierdo en piedra clara (#f3f5f4) con divisores de 1 px */}
        {sidebarOpen && (
          <aside className="w-60 shrink-0 bg-[#f3f5f4] border-r border-[#d5ddd9] flex flex-col min-h-0">
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
              <div>
                <label className="block text-[11.5px] font-medium text-[#4a5d57] mb-1.5">
                  Especie focal
                </label>
                <select
                  value={species}
                  onChange={(e) => {
                    const sp = e.target.value as SpeciesKey;
                    setSpecies(sp);
                    setCustomLocalities(null);
                    setConsensus(null);
                    runFullPipeline(sp, coordsCatalog[sp], null);
                  }}
                  className="w-full px-2.5 py-1.5 text-xs font-medium border border-[#c3cec9] rounded-[2px] bg-white text-[#14221e]"
                >
                  {(Object.keys(SPECIES_CATALOG) as SpeciesKey[]).map((k) => (
                    <option key={k} value={k}>
                      {SPECIES_CATALOG[k].nombreComun} ({SPECIES_CATALOG[k].nombreCientifico})
                    </option>
                  ))}
                </select>
                <div className="mt-1.5 text-[11.5px] text-[#546660] italic">
                  {meta.nombreCientifico}
                </div>
              </div>

              <div>
                <div className="text-[11.5px] font-medium text-[#4a5d57] mb-1.5">Escala de evaluación</div>
                <div className="grid grid-cols-2 border border-[#c3cec9] rounded-[2px] overflow-hidden">
                  {(['RCE_CHILE', 'UICN_GLOBAL'] as EvaluationScale[]).map((sc) => (
                    <button
                      key={sc}
                      onClick={() => setScale(sc)}
                      className={`px-2 py-1.5 text-[11.5px] font-medium ${
                        scale === sc
                          ? 'bg-[#265c4b] text-white'
                          : 'bg-white text-[#4a5d57] hover:bg-[#e9eeec]'
                      }`}
                    >
                      {sc === 'RCE_CHILE' ? 'RCE Chile' : 'UICN Global'}
                    </button>
                  ))}
                </div>
              </div>

              {/* Sección 1: Parámetros espaciales */}
              <div className="border-t border-[#d5ddd9] pt-3">
                <button
                  onClick={() => setOpenSection(openSection === 'spatial' ? null : 'spatial')}
                  className="w-full flex items-center justify-between text-left"
                >
                  <span className="text-xs font-semibold text-[#14221e]">Parámetros espaciales</span>
                  {openSection === 'spatial' ? (
                    <ChevronDown className="w-3.5 h-3.5 text-[#546660]" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-[#546660]" />
                  )}
                </button>
                {openSection !== 'spatial' && (
                  <div className="mt-1.5 space-y-1 text-[11.5px]">
                    <div className="flex justify-between py-1 border-b border-[#dfe6e2]">
                      <span className="text-[#546660]">Buffer paisaje</span>
                      <span className="font-mono text-[#14221e]">{bufferRadiusM.toLocaleString('es-CL')} m</span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-[#dfe6e2]">
                      <span className="text-[#546660]">Radio hexágono</span>
                      <span className="font-mono text-[#14221e]">{hexRadiusM.toLocaleString('es-CL')} m</span>
                    </div>
                  </div>
                )}
                {openSection === 'spatial' && (
                  <div className="mt-2.5 space-y-2 text-xs">
                    <label className="flex items-center justify-between">
                      <span className="text-[#4a5d57]">Incertidumbre máx. (m)</span>
                      <input
                        type="number" min={100} max={20000} step={500} value={maxUncertaintyM}
                        onChange={(e) => setMaxUncertaintyM(Number(e.target.value))}
                        className="w-18 px-1.5 py-1 border border-[#c3cec9] rounded-[2px] bg-white font-mono text-right text-[11px]"
                      />
                    </label>
                    <label className="flex items-center justify-between">
                      <span className="text-[#4a5d57]">Pasos grilla AOO</span>
                      <input
                        type="number" min={1} max={20} value={aooSteps}
                        onChange={(e) => setAooSteps(Number(e.target.value))}
                        className="w-18 px-1.5 py-1 border border-[#c3cec9] rounded-[2px] bg-white font-mono text-right text-[11px]"
                      />
                    </label>
                    <label className="flex items-center justify-between">
                      <span className="text-[#4a5d57]">Buffer paisaje (m)</span>
                      <input
                        type="number" min={1000} max={20000} step={500} value={bufferRadiusM}
                        onChange={(e) => setBufferRadiusM(Number(e.target.value))}
                        className="w-18 px-1.5 py-1 border border-[#c3cec9] rounded-[2px] bg-white font-mono text-right text-[11px]"
                      />
                    </label>
                    <label className="flex items-center justify-between">
                      <span className="text-[#4a5d57]">Radio hexágono (m)</span>
                      <input
                        type="number" min={1000} max={10000} step={500} value={hexRadiusM}
                        onChange={(e) => setHexRadiusM(Number(e.target.value))}
                        className="w-18 px-1.5 py-1 border border-[#c3cec9] rounded-[2px] bg-white font-mono text-right text-[11px]"
                      />
                    </label>
                    <label className="flex items-center justify-between">
                      <span className="text-[#4a5d57]">Tope flora GBIF</span>
                      <input
                        type="number" min={150} max={6000} step={150} value={maxFloraRecords}
                        onChange={(e) => setMaxFloraRecords(Number(e.target.value))}
                        className="w-18 px-1.5 py-1 border border-[#c3cec9] rounded-[2px] bg-white font-mono text-right text-[11px]"
                      />
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer pt-1">
                      <input
                        type="checkbox" checked={includeCsvInUicn}
                        onChange={(e) => setIncludeCsvInUicn(e.target.checked)}
                        className="rounded-[2px] border-[#c3cec9] text-[#265c4b]"
                      />
                      <span className="text-[11.5px] text-[#4a5d57]">Incluir CSV en EOO/AOO</span>
                    </label>
                  </div>
                )}
              </div>

              {/* Sección 2: MapBiomas 30 m */}
              <div className="border-t border-[#d5ddd9] pt-3">
                <button
                  onClick={() => setOpenSection(openSection === 'mapbiomas' ? null : 'mapbiomas')}
                  className="w-full flex items-center justify-between text-left"
                >
                  <div>
                    <div className="text-xs font-semibold text-[#14221e]">MapBiomas 30 m</div>
                    <div className="text-[11px] text-[#265c4b] font-medium mt-0.5">
                      {useCog30m ? '30 m + Fuego Col. 1' : 'Estadística comunal'}
                    </div>
                  </div>
                  {openSection === 'mapbiomas' ? (
                    <ChevronDown className="w-3.5 h-3.5 text-[#546660]" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-[#546660]" />
                  )}
                </button>
                {openSection === 'mapbiomas' && (
                  <div className="mt-2.5 space-y-2 text-xs">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox" checked={useCog30m}
                        onChange={(e) => setUseCog30m(e.target.checked)}
                        className="rounded-[2px] border-[#c3cec9] text-[#265c4b]"
                      />
                      <span className="text-[11.5px] text-[#4a5d57]">Usar COG 30 m y Fuego</span>
                    </label>
                    <label className="block text-[11px] text-[#546660]">
                      <span>GeoTIFF LULC local (.tif)</span>
                      <input
                        type="file" accept=".tif,.tiff"
                        onChange={(e) => setCustomLulcFile(e.target.files?.[0] ?? null)}
                        className="mt-1 block w-full text-[10.5px] text-[#4a5d57] file:mr-2 file:py-0.5 file:px-2 file:rounded-[2px] file:border file:border-[#c3cec9] file:bg-white"
                      />
                    </label>
                    <label className="block text-[11px] text-[#546660]">
                      <span>GeoTIFF Fuego local (.tif)</span>
                      <input
                        type="file" accept=".tif,.tiff"
                        onChange={(e) => setCustomFuegoFile(e.target.files?.[0] ?? null)}
                        className="mt-1 block w-full text-[10.5px] text-[#4a5d57] file:mr-2 file:py-0.5 file:px-2 file:rounded-[2px] file:border file:border-[#c3cec9] file:bg-white"
                      />
                    </label>
                  </div>
                )}
              </div>

              {/* Sección 3: Localidades */}
              <div className="border-t border-[#d5ddd9] pt-3">
                <button
                  onClick={() => setOpenSection(openSection === 'localities' ? null : 'localities')}
                  className="w-full flex items-center justify-between text-left"
                >
                  <div>
                    <div className="text-xs font-semibold text-[#14221e]">Localidades propias</div>
                    <div className="text-[11px] text-[#546660] mt-0.5">
                      {customLocalities
                        ? `CSV propio (${customLocalities.length} sitios)`
                        : `${activeLocalities.length} localidades cargadas`}
                    </div>
                  </div>
                  {openSection === 'localities' ? (
                    <ChevronDown className="w-3.5 h-3.5 text-[#546660]" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-[#546660]" />
                  )}
                </button>
                {openSection === 'localities' && (
                  <div className="mt-2.5 space-y-2 text-xs">
                    <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 w-full justify-center text-[11.5px] font-medium text-[#14221e] bg-white border border-[#c3cec9] rounded-[2px] hover:bg-[#e9eeec] cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      Cargar CSV de localidades
                      <input type="file" accept=".csv,.txt" onChange={handleCustomCsv} className="hidden" />
                    </label>
                    {customLocalities && (
                      <button
                        onClick={() => setCustomLocalities(null)}
                        className="w-full text-[11px] text-[#546660] hover:text-[#14221e] underline"
                      >
                        Restaurar localidades del curso
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="p-4 border-t border-[#d5ddd9] bg-[#f3f5f4]">
              <button
                onClick={() => runFullPipeline()}
                disabled={busy || !baseLoaded}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#265c4b] rounded-[3px] hover:bg-[#1e4a3c] disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                {busy ? 'Procesando...' : 'Ejecutar análisis'}
              </button>
            </div>
          </aside>
        )}

        {/* Área principal */}
        <main className="flex-1 min-w-0 flex flex-col min-h-0 overflow-hidden">
          {errorMsg && (
            <div className="shrink-0 mx-4 mt-3 px-4 py-2 bg-[#faf3f2] border-l-2 border-[#a63429] text-xs text-[#5c1d17]">
              {errorMsg}
            </div>
          )}

          {/* ================= PESTAÑA 1: MAPA + LEYENDA CARTOGRÁFICA DERECHA ================= */}
          {activeTab === 'map' && (
            <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
              <div className="flex-1 min-w-0 min-h-[420px] relative">
                <InteractiveMap
                  localities={activeLocalities}
                  occurrences={occurrences}
                  eooAoo={eooAoo}
                  biodiversity={biodiversity}
                  consensus={consensus}
                  mapbiomas={mapbiomas}
                  bufferRadiusM={bufferRadiusM}
                  className="w-full h-full"
                />
              </div>

              {/* Inspector derecho tipo leyenda cartográfica (sin cajas anidadas) */}
              <aside className="w-full lg:w-80 xl:w-[330px] shrink-0 bg-white border-t lg:border-t-0 lg:border-l border-[#d5ddd9] flex flex-col min-h-0">
                <div className="flex-1 overflow-y-auto px-5 py-4">
                  <div className="pb-3 border-b border-[#14221e]">
                    <div className="flex items-baseline justify-between gap-2">
                      <h2 className="text-[17px] font-semibold tracking-tight text-[#14221e]">
                        {meta.nombreComun}
                      </h2>
                      <span className="text-[11px] font-medium text-[#4a5d57]">
                        {meta.estadoRce}
                      </span>
                    </div>
                    <div className="text-[12.5px] italic text-[#546660] mt-0.5">
                      {meta.nombreCientifico}
                    </div>
                  </div>

                  {/* Filas clave-valor tabulares limpias */}
                  <dl className="divide-y divide-[#e5ece8]">
                    <div className="py-2.5 flex items-baseline justify-between gap-3">
                      <div>
                        <dt className="text-xs text-[#546660]">Extensión de presencia (EOO)</dt>
                        <dd className="text-[11px] text-[#73857e]">
                          {eooAoo?.b1_category.split('(')[0] ?? 'Pendiente'}
                        </dd>
                      </div>
                      <dd className="text-sm font-semibold font-mono text-[#14221e] tabular-nums shrink-0">
                        {eooAoo ? `${eooAoo.eoo_terrestrial_km2.toLocaleString('es-CL', { maximumFractionDigits: 1 })} km²` : '—'}
                      </dd>
                    </div>

                    <div className="py-2.5 flex items-baseline justify-between gap-3">
                      <div>
                        <dt className="text-xs text-[#546660]">Área de ocupación (AOO 2×2)</dt>
                        <dd className="text-[11px] text-[#73857e] font-mono">
                          {eooAoo ? `${eooAoo.aoo_2km_cells} celdas mín.` : 'Pendiente'}
                        </dd>
                      </div>
                      <dd className="text-sm font-semibold font-mono text-[#14221e] tabular-nums shrink-0">
                        {eooAoo ? `${eooAoo.aoo_2km_km2.toFixed(0)} km²` : '—'}
                      </dd>
                    </div>

                    <div className="py-2.5 flex items-baseline justify-between gap-3">
                      <div>
                        <dt className="text-xs text-[#546660]">Tasa bosque nativo (Puyravaud)</dt>
                        <dd className="text-[11px] text-[#73857e] font-mono">
                          {mapbiomas ? `ΔBN ${mapbiomas.delta_bn_sp >= 0 ? '+' : ''}${mapbiomas.delta_bn_sp.toFixed(1)}% (1999–2024)` : 'Pendiente'}
                        </dd>
                      </div>
                      <dd
                        className={`text-sm font-semibold font-mono tabular-nums shrink-0 ${
                          (mapbiomas?.r_bn_sp ?? 0) < 0 ? 'text-[#a63429]' : 'text-[#265c4b]'
                        }`}
                      >
                        {mapbiomas && mapbiomas.r_bn_sp !== null
                          ? `${mapbiomas.r_bn_sp >= 0 ? '+' : ''}${mapbiomas.r_bn_sp.toFixed(2)} %/a`
                          : '—'}
                      </dd>
                    </div>

                    <div className="py-2.5 flex items-baseline justify-between gap-3">
                      <div>
                        <dt className="text-xs text-[#546660]">Sitios bajo umbral 30% BN</dt>
                        <dd className="text-[11px] text-[#73857e]">
                          Andrén (1994){mapbiomas?.fuego_disponible ? ', Fuego Col. 1' : ''}
                        </dd>
                      </div>
                      <dd className="text-sm font-semibold font-mono text-[#14221e] tabular-nums shrink-0">
                        {mapbiomas ? `${mapbiomas.n_loc_bajo_umbral30} / ${mapbiomas.localidades.length}` : '—'}
                      </dd>
                    </div>

                    <div className="py-2.5 flex items-baseline justify-between gap-3">
                      <div>
                        <dt className="text-xs text-[#546660]">Flora acompañante (Shannon H’)</dt>
                        <dd className="text-[11px] text-[#73857e]">
                          {biodiversity
                            ? `${biodiversity.total_species} especies, C = ${biodiversity.mean_coverage.toFixed(2)}`
                            : 'Pendiente'}
                        </dd>
                      </div>
                      <dd className="text-sm font-semibold font-mono text-[#265c4b] tabular-nums shrink-0">
                        {biodiversity ? biodiversity.mean_shannon.toFixed(3) : '—'}
                      </dd>
                    </div>
                  </dl>

                  {/* Bloque editorial sobrio de Subcriterio B(b)(iii) */}
                  {mapbiomas && (
                    <div className="mt-4 px-3 py-2.5 bg-[#faf3f2] border-l-2 border-[#a63429] text-[11.5px] leading-relaxed text-[#5c1d17]">
                      <div className="font-semibold text-[#14221e] mb-0.5">
                        Subcriterio UICN/RCE B(b)(iii)
                      </div>
                      <p>{mapbiomas.subcriterio_b_b_iii}</p>
                      <div className="mt-2 pt-1.5 border-t border-[#ebd8d5] text-[10.5px] font-mono text-[#7a3630]">
                        Comunas ({mapbiomas.comunas_analizadas.length}): {mapbiomas.comunas_analizadas.join(', ')}
                      </div>
                    </div>
                  )}
                </div>

                {/* Pie limpio del inspector */}
                <div className="px-5 py-3 border-t border-[#e5ece8] flex items-center justify-between gap-2 text-xs">
                  <span className="text-[#546660] truncate">
                    {consensus
                      ? `Genética: K = ${consensus.k} (CLUMPP ${consensus.clumpp_similarity.toFixed(3)})`
                      : 'Estructura genética: sin correr'}
                  </span>
                  <button
                    onClick={() => setActiveTab('genetics')}
                    className="text-[#265c4b] font-semibold hover:underline shrink-0"
                  >
                    Abrir módulo
                  </button>
                </div>
              </aside>
            </div>
          )}

          {/* Contenedor con scroll para las demás pestañas */}
          {activeTab !== 'map' && (
            <div className="flex-1 overflow-y-auto p-5 space-y-5 bg-[#f3f5f4]">

          {/* ================= PESTAÑA 2: UICN / RCE Y FLORA ================= */}
          {activeTab === 'uicn' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2 text-xs">
                  <h3 className="text-sm font-semibold text-slate-900">Curaduría GBIF y Métricas Criterio B</h3>
                  {gbifReport && eooAoo ? (
                    <dl className="grid grid-cols-2 gap-y-1.5 font-mono text-[11.5px]">
                      <dt className="text-slate-500 font-sans">Taxón GBIF Backbone</dt>
                      <dd className="text-right font-sans italic">{gbifReport.scientificName} (#{gbifReport.taxonKey})</dd>
                      <dt className="text-slate-500 font-sans">Registros brutos / únicos</dt>
                      <dd className="text-right">{gbifReport.rawDownloaded} / {gbifReport.finalUniqueCount}</dd>
                      <dt className="text-slate-500 font-sans">Descartados (incert. / envolvente)</dt>
                      <dd className="text-right">{gbifReport.droppedUncertainty} / {gbifReport.droppedEnvelope}</dd>
                      <dt className="text-slate-500 font-sans">EOO MCP bruto</dt>
                      <dd className="text-right">{eooAoo.eoo_raw_km2.toLocaleString('es-CL')} km²</dd>
                      <dt className="text-slate-500 font-sans">EOO terrestre oficial (LAEA)</dt>
                      <dd className="text-right font-bold text-slate-900">{eooAoo.eoo_terrestrial_km2.toLocaleString('es-CL')} km²</dd>
                      <dt className="text-slate-500 font-sans">AOO 2×2 km (óptimo vs 0,0)</dt>
                      <dd className="text-right font-bold text-slate-900">{eooAoo.aoo_2km_km2} km² ({eooAoo.aoo_2km_cells} vs {eooAoo.aoo_2km_fixed_cells})</dd>
                      {eooAoo.aoo_lit_km2 !== null && (
                        <>
                          <dt className="text-slate-500 font-sans">AOO complementario 1×1 km</dt>
                          <dd className="text-right">{eooAoo.aoo_lit_km2} km² ({eooAoo.aoo_lit_cells} celdas)</dd>
                        </>
                      )}
                    </dl>
                  ) : (
                    <p className="text-slate-500">Ejecuta el análisis para ver el reporte.</p>
                  )}
                  <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-600">{meta.referenciaLit}</div>
                </div>

                <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-slate-900">Diversidad de Flora Vascular Acompañante</h3>
                    {biodiversity && (
                      <button
                        onClick={() =>
                          downloadCsv(
                            biodiversity.cells.map(({ ring_wgs84, ...rest }) => rest),
                            `biodiversidad_hexagonos_${species.toLowerCase()}.csv`
                          )
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 text-xs border border-slate-300 rounded hover:bg-slate-50"
                      >
                        <Download className="w-3.5 h-3.5" /> CSV
                      </button>
                    )}
                  </div>
                  {biodiversity ? (
                    <dl className="grid grid-cols-2 gap-y-1.5 font-mono text-[11.5px]">
                      <dt className="text-slate-500 font-sans">Hexágonos totales / con datos / confiables (N≥15)</dt>
                      <dd className="text-right">{biodiversity.total_hexagons} / {biodiversity.hexagons_with_data} / {biodiversity.hexagons_reliable}</dd>
                      <dt className="text-slate-500 font-sans">Registros / Especies vasculares</dt>
                      <dd className="text-right">{biodiversity.total_records} / {biodiversity.total_species}</dd>
                      <dt className="text-slate-500 font-sans">Shannon (H’) promedio (confiables)</dt>
                      <dd className="text-right font-bold">{biodiversity.mean_shannon.toFixed(3)}</dd>
                      <dt className="text-slate-500 font-sans">Equitabilidad de Pielou (J’)</dt>
                      <dd className="text-right">{biodiversity.mean_pielou.toFixed(3)}</dd>
                      <dt className="text-slate-500 font-sans">Diversidad de Simpson (1 − D)</dt>
                      <dd className="text-right">{biodiversity.mean_simpson.toFixed(3)}</dd>
                      <dt className="text-slate-500 font-sans">Cobertura muestral Chao–Jost (C)</dt>
                      <dd className="text-right">{biodiversity.mean_coverage.toFixed(3)}</dd>
                    </dl>
                  ) : (
                    <p className="text-slate-500">Sin datos de flora aún.</p>
                  )}
                </div>
              </div>

              {biodiversity && biodiversity.cells.some((c) => c.n_registros > 0) && (
                <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                  <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-800">
                    Top hexágonos de flora acompañante (ordenados por esfuerzo muestral N)
                  </div>
                  <div className="overflow-x-auto max-h-80">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                          <th className="px-3 py-2">Hex ID</th>
                          <th className="px-3 py-2 text-right">N</th>
                          <th className="px-3 py-2 text-right">Riqueza S</th>
                          <th className="px-3 py-2 text-right">Shannon H’</th>
                          <th className="px-3 py-2 text-right">Pielou J’</th>
                          <th className="px-3 py-2 text-right">Simpson 1−D</th>
                          <th className="px-3 py-2 text-right">Cobertura C</th>
                          <th className="px-3 py-2">Especie dominante</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                        {[...biodiversity.cells]
                          .filter((c) => c.n_registros > 0)
                          .sort((a, b) => b.n_registros - a.n_registros)
                          .slice(0, 25)
                          .map((c) => (
                            <tr key={c.hex_id} className="hover:bg-slate-50">
                              <td className="px-3 py-1.5">HEX-{c.hex_id}</td>
                              <td className="px-3 py-1.5 text-right">{c.n_registros}</td>
                              <td className="px-3 py-1.5 text-right">{c.riqueza_s}</td>
                              <td className="px-3 py-1.5 text-right">{c.shannon_h.toFixed(3)}</td>
                              <td className="px-3 py-1.5 text-right">{c.pielou_j.toFixed(3)}</td>
                              <td className="px-3 py-1.5 text-right">{c.simpson_1_d.toFixed(3)}</td>
                              <td className="px-3 py-1.5 text-right">{c.cobertura_c.toFixed(3)}</td>
                              <td className="px-3 py-1.5 font-sans italic text-slate-700">{c.sp_dominante}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ================= PESTAÑA 3: GENETICA BAYESIANA ================= */}
          {activeTab === 'genetics' && (
            <BayesianPanel
              species={species}
              localities={activeLocalities}
              eooAoo={eooAoo}
              regionesGeo={regionesGeo}
              argentinaGeo={argentinaGeo}
              consensus={consensus}
              onConsensusChange={handleConsensusUpdate}
            />
          )}

          {/* ================= PESTAÑA 4: AMENAZAS MAPBIOMAS ================= */}
          {activeTab === 'mapbiomas' && mapbiomas && (
            <div className="space-y-5">
              {/* Tabla de localidades con indicadores bibliográficos */}
              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-slate-50 border-b border-slate-200">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Indicadores Ecológicos MapBiomas Chile ({mapbiomas.anio_inicio}–{mapbiomas.anio_fin}) — {species}
                    </h3>
                    <p className="text-xs text-slate-500">
                      Modo: <span className="font-mono">{mapbiomas.modo}</span> · Bosque nativo total: {mapbiomas.bn_tot_ini_ha.toLocaleString('es-CL')} → {mapbiomas.bn_tot_fin_ha.toLocaleString('es-CL')} ha ({mapbiomas.delta_bn_sp >= 0 ? '+' : ''}{mapbiomas.delta_bn_sp.toFixed(1)}%)
                    </p>
                  </div>
                  <button
                    onClick={() =>
                      downloadCsv(
                        mapbiomas.localidades.map(({ q_values, ...rest }) => rest),
                        `resumen_amenazas_mapbiomas_${species.toLowerCase()}.csv`
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
                  >
                    <Download className="w-3.5 h-3.5" /> CSV Localidades
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                        <th className="px-3 py-2">Código</th>
                        <th className="px-3 py-2">Comuna</th>
                        <th className="px-3 py-2 text-right">BN {mapbiomas.anio_fin} (%)</th>
                        <th className="px-3 py-2">Umbral 30%</th>
                        <th className="px-3 py-2 text-right">Tasa r (%/año)</th>
                        <th className="px-3 py-2 text-right">Plantac. (%)</th>
                        <th className="px-3 py-2 text-right">BN→PF (%)</th>
                        {mapbiomas.fuego_disponible && (
                          <>
                            <th className="px-3 py-2 text-right">Quemado (%)</th>
                            <th className="px-3 py-2 text-right">Recurr. máx.</th>
                            <th className="px-3 py-2 text-right">Últ. año</th>
                          </>
                        )}
                        {consensus && <th className="px-3 py-2">Clúster</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {[...mapbiomas.localidades]
                        .sort((a, b) => (a.tasa_puyravaud_r ?? 0) - (b.tasa_puyravaud_r ?? 0))
                        .map((r) => (
                          <tr key={r.codigo} className="hover:bg-slate-50">
                            <td className="px-3 py-1.5 font-sans font-semibold text-slate-900">{r.codigo}</td>
                            <td className="px-3 py-1.5 font-sans text-slate-700">{r.comuna}</td>
                            <td className="px-3 py-1.5 text-right">{r.pct_bn_fin.toFixed(1)}%</td>
                            <td className="px-3 py-1.5 font-sans">
                              <span className={`px-1.5 py-0.5 rounded text-[11px] font-medium ${r.pct_bn_fin < 30 ? 'bg-red-50 text-red-700 border border-red-200' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'}`}>
                                {r.umbral_30_bn}
                              </span>
                            </td>
                            <td className={`px-3 py-1.5 text-right font-semibold ${(r.tasa_puyravaud_r ?? 0) < 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                              {r.tasa_puyravaud_r !== null ? `${r.tasa_puyravaud_r >= 0 ? '+' : ''}${r.tasa_puyravaud_r.toFixed(2)}` : 's/d'}
                            </td>
                            <td className="px-3 py-1.5 text-right">{r.pct_pf_fin.toFixed(1)}%</td>
                            <td className="px-3 py-1.5 text-right">{r.pct_reemplazo_pf.toFixed(1)}%</td>
                            {mapbiomas.fuego_disponible && (
                              <>
                                <td className="px-3 py-1.5 text-right">{r.fuego_pct_quemado !== null ? `${r.fuego_pct_quemado.toFixed(1)}%` : '—'}</td>
                                <td className="px-3 py-1.5 text-right">{r.fuego_freq_max ?? '—'}</td>
                                <td className="px-3 py-1.5 text-right">{r.fuego_ultimo_anio ?? '—'}</td>
                              </>
                            )}
                            {consensus && <td className="px-3 py-1.5 font-semibold">{r.cluster_dom ?? '—'}</td>}
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Figuras editoriales 12A, 12B y Mapa Estático 12C */}
              <FigureMapBiomas12A species={species} diagnostic={mapbiomas} />
              <FigureMapBiomas12B species={species} diagnostic={mapbiomas} />
              <FigureMapBiomas12C
                species={species}
                diagnostic={mapbiomas}
                eooAoo={eooAoo}
                regionesGeo={regionesGeo}
                argentinaGeo={argentinaGeo}
                bufferRadiusM={bufferRadiusM}
              />
            </div>
          )}

          {/* ================= PESTAÑA 5: METODOLOGIA Y REFERENCIAS ================= */}
          {activeTab === 'methods' && (
            <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5 max-w-4xl text-sm text-slate-700 leading-relaxed">
              <div>
                <h2 className="text-base font-bold text-slate-900">Marco Metodológico y Arquitectura</h2>
                <p className="mt-1 text-xs text-slate-600">
                  Esta aplicación ejecuta el 100 % del procesamiento científico de manera local en el navegador mediante un motor compilado en <strong>Rust/WebAssembly</strong> (<code>byc-core</code>) y <em>Web Workers</em> paralelos. Los archivos subidos por los estudiantes (coordenadas, planillas GenAlEx, GeoTIFF) nunca salen del equipo del usuario.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="p-3.5 rounded border border-slate-200 bg-slate-50/70 space-y-1.5">
                  <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                    <Activity className="w-3.5 h-3.5 text-[#0f766e]" /> Indicadores UICN / RCE y Biodiversidad
                  </div>
                  <p><strong>EOO (B1):</strong> Polígono mínimo convexo calculado en proyección Lambert Azimuthal Equal-Area (LAEA) centrada en la especie y recortado al territorio terrestre chileno (GADM v4.1).</p>
                  <p><strong>AOO (B2):</strong> Grilla optimizada de 2×2 km (desplazamiento iterativo del origen) y escala fina complementaria de 1×1 km para planes RECOGE de <em>Ruil</em> y <em>Queule</em>.</p>
                  <p><strong>Flora acompañante:</strong> Índices de Shannon (H’), Pielou (J’), Simpson (1−D) y cobertura muestral de Chao &amp; Jost (2012) en malla hexagonal.</p>
                </div>

                <div className="p-3.5 rounded border border-slate-200 bg-slate-50/70 space-y-1.5">
                  <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                    <Dna className="w-3.5 h-3.5 text-[#0f766e]" /> Inferencia Bayesiana Poblacional
                  </div>
                  <p><strong>Muestreador de Gibbs (Admixture):</strong> Implementación nativa en Rust de Pritchard et al. (2000) y el modelo de frecuencias alélicas correlacionadas de Falush et al. (2003) con actualización marginal Dirichlet-Multinomial de <em>F<sub>k</sub></em>.</p>
                  <p><strong>Selección de K y consenso:</strong> Método ΔK de Evanno et al. (2005) y alineación óptima de réplicas mediante algoritmo Húngaro (tipo CLUMPP), ordenado geográficamente de Norte a Sur.</p>
                </div>
              </div>

              <div className="space-y-1.5 text-xs">
                <h3 className="text-sm font-semibold text-slate-900">Referencias Bibliográficas</h3>
                <ul className="list-disc pl-5 space-y-1 text-slate-600">
                  <li><strong>Andrén, H. (1994).</strong> Effects of habitat fragmentation on birds and mammals in landscapes with different proportions of suitable habitat. <em>Oikos</em>, 71(3), 355–366.</li>
                  <li><strong>Bowman, D. M. J. S. et al. (2019).</strong> Human–environmental drivers and impacts of the globally extreme 2017 Chilean fires. <em>Ambio</em>, 48(4), 350–362.</li>
                  <li><strong>Chao, A., &amp; Jost, L. (2012).</strong> Coverage-based rarefaction and extrapolation: standardizing samples by completeness rather than size. <em>Ecology</em>, 93(12), 2533–2547.</li>
                  <li><strong>Echeverría, C. et al. (2006).</strong> Rapid deforestation and fragmentation of Chilean Temperate Forests. <em>Biological Conservation</em>, 130(4), 481–494.</li>
                  <li><strong>Evanno, G., Regnaut, S., &amp; Goudet, J. (2005).</strong> Detecting the number of clusters of individuals using the software STRUCTURE. <em>Molecular Ecology</em>, 14(8), 2611–2620.</li>
                  <li><strong>Fahrig, L. (2003).</strong> Effects of habitat fragmentation on biodiversity. <em>Annu. Rev. Ecol. Evol. Syst.</em>, 34, 487–515.</li>
                  <li><strong>Falush, D., Stephens, M., &amp; Pritchard, J. K. (2003).</strong> Inference of population structure using multilocus genotype data: linked loci and correlated allele frequencies. <em>Genetics</em>, 164(4), 1567–1587.</li>
                  <li><strong>Heilmayr, R., Echeverría, C., &amp; Lambin, É. F. (2020).</strong> Impacts of Chilean forest subsidies on forest cover, carbon and biodiversity. <em>Nature Sustainability</em>, 3, 701–709.</li>
                  <li><strong>IUCN Standards and Petitions Committee (2024).</strong> <em>Guidelines for Using the IUCN Red List Categories and Criteria</em>. Version 16.</li>
                  <li><strong>MapBiomas Chile (2026).</strong> Colección 2.0 de Cobertura y Uso del Suelo (1999–2024) y Colección 1.0 de MapBiomas Fuego Chile (2013–2025). Licencia CC BY 4.0.</li>
                  <li><strong>Miranda, A. et al. (2017).</strong> Native forest loss in the Chilean biodiversity hotspot: revealing the evidence. <em>Regional Environmental Change</em>, 17, 285–297.</li>
                  <li><strong>Moritz, C. (1994).</strong> Defining &lsquo;Evolutionarily Significant Units&rsquo; for conservation. <em>Trends in Ecology &amp; Evolution</em>, 9(10), 373–375.</li>
                  <li><strong>Pereira, A. G. et al. (2022).</strong> Patterns of genetic diversity and structure of a threatened palm species (<em>Euterpe edulis</em>). <em>Heredity</em>, 129, 161–168.</li>
                  <li><strong>Pritchard, J. K., Stephens, M., &amp; Donnelly, P. (2000).</strong> Inference of population structure using multilocus genotype data. <em>Genetics</em>, 155(2), 945–959.</li>
                  <li><strong>Puyravaud, J.-P. (2003).</strong> Standardizing the calculation of the annual rate of deforestation. <em>Forest Ecology and Management</em>, 177(1–3), 593–596.</li>
                </ul>
              </div>

              <div className="pt-3 border-t border-slate-200 text-xs text-slate-500">
                Desarrollado para la asignatura <strong>Biodiversidad y Conservación Biológica (2026)</strong>, Facultad de Ciencias Forestales, Universidad de Concepción. Profesor titular: Dr. Rodrigo Hasbún Zaror · Ayudantía y desarrollo de herramientas: Mauricio Aguirre-Díaz.
              </div>
            </div>
          )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
