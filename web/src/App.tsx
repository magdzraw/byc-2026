import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Download,
  Dna,
  Map as MapIcon,
  Moon,
  Play,
  Search,
  Sun,
  Upload,
  X,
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
import { loadRegionalThreatLayers, runMapBiomasDiagnostic } from './lib/mapbiomasCog';
import { buildQgisGeoPackage } from './lib/gpkgExport';
import { downloadBlob, downloadCsv } from './lib/exportUtils';
import { InteractiveMap } from './components/InteractiveMap';
import { FloatingIconRail, type TabKey } from './components/FloatingIconRail';
import { SpeciesOverviewPanel } from './components/SpeciesOverviewPanel';
import { LocalityDetailCard } from './components/LocalityDetailCard';
import { BayesianPanel } from './components/BayesianPanel';
import { FigureMapBiomas12A } from './components/figures/FigureMapBiomas12A';
import { FigureMapBiomas12B } from './components/figures/FigureMapBiomas12B';
import { FigureMapBiomas12C } from './components/figures/FigureMapBiomas12C';

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('map');
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    if (typeof window === 'undefined') return 'dark';
    const saved = window.localStorage.getItem('byc2026_theme');
    return saved === 'light' ? 'light' : 'dark';
  });

  // Paneles flotantes
  const [leftPanelOpen, setLeftPanelOpen] = useState(true);
  const [rightPanelOpen, setRightPanelOpen] = useState(true);
  const [paramsOpen, setParamsOpen] = useState(false);

  // Buscador rápido
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);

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
  const [regionalScope, setRegionalScope] = useState<'species_regions' | 'all_centro_sur'>('species_regions');

  // Archivos personalizados opcionales
  const [customLocalities, setCustomLocalities] = useState<LocalityPoint[] | null>(null);
  const [customLulcFile, setCustomLulcFile] = useState<File | null>(null);
  const [customFuegoFile, setCustomFuegoFile] = useState<File | null>(null);

  // Datos base precargados
  const [coordsCatalog, setCoordsCatalog] = useState<Record<string, LocalityPoint[]>>({});
  const [regionesGeo, setRegionesGeo] = useState<any>(null);
  const [comunasGeo, setComunasGeo] = useState<any>(null);
  const [argentinaGeo, setArgentinaGeo] = useState<any>(null);
  const [tierraEooText, setTierraEooText] = useState<string | null>(null);
  const [mbCommunal, setMbCommunal] = useState<MapBiomasCommunalDataset | null>(null);
  const [baseLoaded, setBaseLoaded] = useState(false);

  // Resultados del pipeline científico
  const [gbifReport, setGbifReport] = useState<GbifCurationReport | null>(null);
  const [occurrences, setOccurrences] = useState<OccurrencePoint[]>([]);
  const [eooAoo, setEooAoo] = useState<EooAooResult | null>(null);
  const [biodiversity, setBiodiversity] = useState<BiodiversityResult | null>(null);
  const [mapbiomas, setMapbiomas] = useState<MapBiomasDiagnostic | null>(null);
  const [consensus, setConsensus] = useState<ConsensusResult | null>(null);

  // Localidad en foco (sincronizada entre mapa, buscador y tarjeta esmeralda)
  const [selectedLocIndex, setSelectedLocIndex] = useState<number>(0);

  // Estado UI
  const [statusMsg, setStatusMsg] = useState<string>('Cargando cartografía base de Chile...');
  const [busy, setBusy] = useState(false);
  const [exportingGpkg, setExportingGpkg] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeLocalities = customLocalities ?? coordsCatalog[species] ?? [];
  const meta = SPECIES_CATALOG[species];

  // Sincronizar clase .dark en <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      window.localStorage.setItem('byc2026_theme', theme);
    } catch {}
  }, [theme]);

  // Ajustar índice si cambia el listado de localidades
  useEffect(() => {
    if (activeLocalities.length > 0 && selectedLocIndex >= activeLocalities.length) {
      setSelectedLocIndex(0);
    }
  }, [activeLocalities.length, selectedLocIndex]);

  const selectedLocalityCode = activeLocalities[selectedLocIndex]?.codigo ?? null;

  const handleSelectLocalityByCode = useCallback(
    (code: string) => {
      const idx = activeLocalities.findIndex((l) => l.codigo.toUpperCase() === code.toUpperCase());
      if (idx >= 0) setSelectedLocIndex(idx);
    },
    [activeLocalities]
  );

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
    async (
      spOverride?: SpeciesKey,
      locsOverride?: LocalityPoint[],
      consOverride?: ConsensusResult | null,
      scaleOverride?: EvaluationScale
    ) => {
      const sp = spOverride ?? species;
      const sc = scaleOverride ?? scale;
      const locs = locsOverride ?? customLocalities ?? coordsCatalog[sp] ?? [];
      if (!comunasGeo || !mbCommunal || locs.length === 0) return;

      setBusy(true);
      setErrorMsg(null);
      try {
        const report = await fetchAndCurateSpeciesGbif(
          sp,
          sc,
          locs,
          includeCsvInUicn,
          maxUncertaintyM,
          setStatusMsg
        );
        setGbifReport(report);
        setOccurrences(report.occurrences);

        setStatusMsg('Calculando EOO terrestre (LAEA) y AOO optimizado en Rust/WASM...');
        const maskStr = sc === 'RCE_CHILE' ? tierraEooText : null;
        const eooRes = await computeEooAooWasm(
          report.occurrences.map((o) => ({ lon: o.lon, lat: o.lat })),
          maskStr,
          aooSteps,
          SPECIES_CATALOG[sp].aooLitGridM ?? 0
        );
        setEooAoo(eooRes);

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

  const handleSpeciesSwitch = (sp: SpeciesKey) => {
    setSpecies(sp);
    setCustomLocalities(null);
    setConsensus(null);
    setSelectedLocIndex(0);
    runFullPipeline(sp, coordsCatalog[sp], null);
  };

  const handleRegionalScopeChange = async (newScope: 'species_regions' | 'all_centro_sur') => {
    setRegionalScope(newScope);
    if (!mapbiomas) return;
    const updatedPreview = await loadRegionalThreatLayers(`${import.meta.env.BASE_URL}cog`, species, newScope);
    if (updatedPreview) {
      setMapbiomas((prev) => (prev ? { ...prev, raster_preview: updatedPreview } : prev));
    }
  };

  const handleScaleSwitch = (sc: EvaluationScale) => {
    setScale(sc);
    runFullPipeline(species, activeLocalities, consensus, sc);
  };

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

  const handleExportThreatCsv = () => {
    if (!mapbiomas) return;
    downloadCsv(
      mapbiomas.localidades.map(({ q_values, ...rest }) => rest),
      `resumen_amenazas_mapbiomas_${species.toLowerCase()}.csv`
    );
  };

  const handleCustomCsv = async (ev: React.ChangeEvent<HTMLInputElement>) => {
    const f = ev.target.files?.[0];
    if (!f) return;
    try {
      const txt = await f.text();
      const pts = parseCustomCoordinatesCsv(txt);
      setCustomLocalities(pts);
      setSelectedLocIndex(0);
      setErrorMsg(null);
    } catch (e: any) {
      setErrorMsg(e?.message ?? String(e));
    } finally {
      ev.target.value = '';
    }
  };

  // Resultados del buscador pill flotante (especies + localidades + comunas)
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const items: { kind: 'species' | 'locality'; title: string; subtitle: string; key: string }[] = [];

    (Object.keys(SPECIES_CATALOG) as SpeciesKey[]).forEach((k) => {
      const m = SPECIES_CATALOG[k];
      if (
        m.nombreComun.toLowerCase().includes(q) ||
        m.nombreCientifico.toLowerCase().includes(q) ||
        m.familia.toLowerCase().includes(q)
      ) {
        items.push({ kind: 'species', title: m.nombreComun, subtitle: m.nombreCientifico, key: k });
      }
    });

    activeLocalities.forEach((loc) => {
      const threat = mapbiomas?.localidades.find((l) => l.codigo.toUpperCase() === loc.codigo.toUpperCase());
      if (
        loc.codigo.toLowerCase().includes(q) ||
        loc.referencia.toLowerCase().includes(q) ||
        (threat?.comuna.toLowerCase().includes(q) ?? false)
      ) {
        items.push({
          kind: 'locality',
          title: `${loc.codigo} — ${loc.referencia}`,
          subtitle: threat ? `${threat.comuna}, ${threat.region}` : `${loc.lat.toFixed(2)}°, ${loc.lon.toFixed(2)}°`,
          key: loc.codigo,
        });
      }
    });

    return items.slice(0, 7);
  }, [searchQuery, activeLocalities, mapbiomas]);

  return (
    <div className="h-screen w-screen overflow-hidden bg-[#F2F4F3] dark:bg-[#0A0D0E] text-[#14221E] dark:text-[#F3F6F5] relative">
      {/* Navegación vertical flotante (Icon Rail — presente en todas las vistas) */}
      <FloatingIconRail
        activeTab={activeTab}
        onTabChange={setActiveTab}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        paramsOpen={paramsOpen}
        onToggleParams={() => setParamsOpen((p) => !p)}
        onExportGpkg={handleExportGpkg}
        exportDisabled={!eooAoo}
        exportingGpkg={exportingGpkg}
      />

      {/* Popover flotante de Parámetros espaciales, MapBiomas COG y archivos locales */}
      {paramsOpen && (
        <div className="fixed left-[68px] bottom-4 z-50 w-80 max-h-[82vh] overflow-y-auto rounded-[22px] p-4 glass-panel border border-[#D5DDD9] dark:border-white/[0.12] text-xs space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-black/10 dark:border-white/10">
            <div>
              <div className="text-sm font-medium text-[#14221E] dark:text-[#F3F6F5]">Parámetros y datos</div>
              <div className="text-[11px] text-[#546660] dark:text-[#8F9C98]">Configuración espacial Rust/WASM</div>
            </div>
            <button
              onClick={() => setParamsOpen(false)}
              className="w-6 h-6 rounded-lg flex items-center justify-center bg-black/5 dark:bg-white/10 hover:bg-black/10 dark:hover:bg-white/15"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-2.5">
            <div className="text-[11px] font-medium text-[#546660] dark:text-[#8F9C98]">Escala normativa</div>
            <div className="grid grid-cols-2 gap-1.5">
              {(['RCE_CHILE', 'UICN_GLOBAL'] as EvaluationScale[]).map((sc) => (
                <button
                  key={sc}
                  onClick={() => setScale(sc)}
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-medium border transition-colors ${
                    scale === sc
                      ? 'bg-[#1E6B47] text-white border-[#1E6B47]'
                      : 'bg-black/[0.03] dark:bg-white/[0.05] text-[#14221E] dark:text-[#D5DFDC] border-black/10 dark:border-white/10'
                  }`}
                >
                  {sc === 'RCE_CHILE' ? 'RCE Chile' : 'UICN Global'}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-black/10 dark:border-white/10">
            <div className="text-[11px] font-medium text-[#546660] dark:text-[#8F9C98]">Malla espacial y GBIF</div>
            {[
              { label: 'Incertidumbre máx. (m)', val: maxUncertaintyM, set: setMaxUncertaintyM, min: 100, max: 20000, step: 500 },
              { label: 'Pasos grilla AOO', val: aooSteps, set: setAooSteps, min: 1, max: 20, step: 1 },
              { label: 'Buffer paisaje (m)', val: bufferRadiusM, set: setBufferRadiusM, min: 1000, max: 20000, step: 500 },
              { label: 'Radio hexágono (m)', val: hexRadiusM, set: setHexRadiusM, min: 1000, max: 10000, step: 500 },
              { label: 'Tope flora GBIF', val: maxFloraRecords, set: setMaxFloraRecords, min: 150, max: 6000, step: 150 },
            ].map((f) => (
              <label key={f.label} className="flex items-center justify-between gap-2">
                <span className="text-[#14221E] dark:text-[#D5DFDC]">{f.label}</span>
                <input
                  type="number"
                  min={f.min}
                  max={f.max}
                  step={f.step}
                  value={f.val}
                  onChange={(e) => f.set(Number(e.target.value))}
                  className="w-20 px-2 py-1 rounded-lg bg-white dark:bg-[#0A0D0E] border border-[#C3CEC9] dark:border-white/15 font-mono text-right text-[11px]"
                />
              </label>
            ))}
            <label className="flex items-center gap-2 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={includeCsvInUicn}
                onChange={(e) => setIncludeCsvInUicn(e.target.checked)}
                className="rounded accent-[#EA580C]"
              />
              <span>Incluir localidades CSV en EOO/AOO</span>
            </label>
          </div>

          <div className="space-y-2 pt-2 border-t border-black/10 dark:border-white/10">
            <div className="text-[11px] font-medium text-[#546660] dark:text-[#8F9C98]">MapBiomas 30 m (COG) y ráster local</div>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={useCog30m}
                onChange={(e) => setUseCog30m(e.target.checked)}
                className="rounded accent-[#1E6B47]"
              />
              <span>Usar COG 30 m + Fuego Col. 1</span>
            </label>
            <label className="block text-[11px] text-[#546660] dark:text-[#8F9C98]">
              <span>GeoTIFF LULC local (.tif)</span>
              <input
                type="file"
                accept=".tif,.tiff"
                onChange={(e) => setCustomLulcFile(e.target.files?.[0] ?? null)}
                className="mt-1 block w-full text-[10.5px] file:mr-2 file:py-1 file:px-2 file:rounded-lg file:border-0 file:bg-black/10 dark:file:bg-white/10 file:text-current"
              />
            </label>
            <label className="block text-[11px] text-[#546660] dark:text-[#8F9C98]">
              <span>GeoTIFF Fuego local (.tif)</span>
              <input
                type="file"
                accept=".tif,.tiff"
                onChange={(e) => setCustomFuegoFile(e.target.files?.[0] ?? null)}
                className="mt-1 block w-full text-[10.5px] file:mr-2 file:py-1 file:px-2 file:rounded-lg file:border-0 file:bg-black/10 dark:file:bg-white/10 file:text-current"
              />
            </label>
          </div>

          <div className="space-y-2 pt-2 border-t border-black/10 dark:border-white/10">
            <div className="text-[11px] font-medium text-[#546660] dark:text-[#8F9C98]">Localidades propias (CSV)</div>
            <label className="inline-flex items-center gap-1.5 px-3 py-2 w-full justify-center text-xs font-medium bg-black/[0.04] dark:bg-white/[0.07] border border-black/10 dark:border-white/12 rounded-xl hover:bg-black/10 dark:hover:bg-white/12 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              {customLocalities ? `CSV cargado (${customLocalities.length} sitios)` : 'Cargar CSV de localidades'}
              <input type="file" accept=".csv,.txt" onChange={handleCustomCsv} className="hidden" />
            </label>
            {customLocalities && (
              <button
                onClick={() => setCustomLocalities(null)}
                className="w-full text-[11px] text-[#546660] dark:text-[#8F9C98] underline"
              >
                Restaurar localidades del curso
              </button>
            )}
          </div>

          <button
            onClick={() => {
              setParamsOpen(false);
              runFullPipeline();
            }}
            disabled={busy || !baseLoaded}
            className="w-full py-2 px-3 rounded-xl text-xs font-medium text-white bg-[#1E6B47] hover:bg-[#165337] flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5" />
            {busy ? 'Procesando...' : 'Aplicar y ejecutar análisis'}
          </button>
        </div>
      )}

      {/* ================= VISTA 1: MAPA FULL-BLEED + PANELES FLOTANTES ================= */}
      {activeTab === 'map' && (
        <div className="w-full h-full relative">
          {/* Canvas geoespacial a pantalla completa */}
          <InteractiveMap
            localities={activeLocalities}
            occurrences={occurrences}
            eooAoo={eooAoo}
            biodiversity={biodiversity}
            consensus={consensus}
            mapbiomas={mapbiomas}
            regionesGeo={regionesGeo}
            bufferRadiusM={bufferRadiusM}
            theme={theme}
            regionalScope={regionalScope}
            onRegionalScopeChange={handleRegionalScopeChange}
            selectedLocalityCode={selectedLocalityCode}
            onSelectLocality={handleSelectLocalityByCode}
            onOpenLocalityDetail={() => setRightPanelOpen(true)}
            rightPanelOpen={rightPanelOpen}
            className="w-full h-full"
          />

          {/* Buscador pill flotante superior izquierdo (inspiración Captura 1 y 4) */}
          <div className="fixed left-[68px] top-3.5 z-30 w-[268px] sm:w-[308px]">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#546660] dark:text-[#8F9C98] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar especies, localidades, comunas..."
                className="w-full pl-9 pr-8 py-2 rounded-full text-xs glass-panel border border-[#D5DDD9] dark:border-white/[0.10] text-[#14221E] dark:text-[#F3F6F5] placeholder:text-[#64746E] dark:placeholder:text-[#7E8C88] focus:outline-none focus:border-[#EA580C]/70"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64746E] dark:text-[#8F9C98] hover:text-current"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {searchFocused && searchResults.length > 0 && (
              <div className="mt-1.5 rounded-2xl p-1.5 glass-panel border border-[#D5DDD9] dark:border-white/[0.12] shadow-2xl space-y-0.5">
                {searchResults.map((item) => (
                  <button
                    key={`${item.kind}-${item.key}`}
                    onMouseDown={() => {
                      if (item.kind === 'species') {
                        handleSpeciesSwitch(item.key as SpeciesKey);
                      } else {
                        handleSelectLocalityByCode(item.key);
                        setRightPanelOpen(true);
                      }
                      setSearchQuery('');
                    }}
                    className="w-full px-3 py-2 rounded-xl hover:bg-black/[0.05] dark:hover:bg-white/[0.08] flex items-center justify-between text-left"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#14221E] dark:text-[#F3F6F5] truncate">{item.title}</div>
                      <div className="text-[10.5px] text-[#546660] dark:text-[#8F9C98] truncate">{item.subtitle}</div>
                    </div>
                    <span className="text-[9.5px] font-mono px-1.5 py-0.5 rounded bg-black/[0.05] dark:bg-white/[0.08] text-[#546660] dark:text-[#98A6A1] shrink-0">
                      {item.kind === 'species' ? 'Especie' : 'Sitio'}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Banner flotante de estado / error mientras calcula */}
          {(busy || errorMsg) && (
            <div
              className={`fixed left-1/2 -translate-x-1/2 top-12 z-30 px-4 py-1.5 rounded-full text-[11px] font-mono border backdrop-blur-md ${
                errorMsg
                  ? 'bg-red-950/90 text-red-200 border-red-700/60'
                  : 'glass-panel border-[#D5DDD9] dark:border-white/15 text-[#14221E] dark:text-[#F3F6F5]'
              }`}
            >
              {errorMsg ?? statusMsg}
            </div>
          )}

          {/* Panel analítico izquierdo "Operational Clarity" */}
          <SpeciesOverviewPanel
            species={species}
            onSpeciesChange={handleSpeciesSwitch}
            scale={scale}
            onScaleChange={handleScaleSwitch}
            eooAoo={eooAoo}
            biodiversity={biodiversity}
            mapbiomas={mapbiomas}
            consensus={consensus}
            busy={busy}
            onRunAnalysis={() => runFullPipeline()}
            onOpenTab={(t) => setActiveTab(t)}
            open={leftPanelOpen}
            onToggleOpen={() => setLeftPanelOpen((o) => !o)}
          />

          {/* Panel inspector derecho "Emerald Locality Card" */}
          <LocalityDetailCard
            localities={activeLocalities}
            selectedIndex={selectedLocIndex}
            onSelectIndex={setSelectedLocIndex}
            mapbiomas={mapbiomas}
            consensus={consensus}
            bufferRadiusM={bufferRadiusM}
            rceStatus={meta.estadoRce}
            open={rightPanelOpen}
            onToggleOpen={() => setRightPanelOpen((o) => !o)}
            onOpenTab={(t) => setActiveTab(t)}
            onExportGpkg={handleExportGpkg}
            onExportCsv={handleExportThreatCsv}
          />
        </div>
      )}

      {/* ================= VISTAS SECUNDARIAS (UICN, GENÉTICA, MAPBIOMAS, METODOLOGÍA) ================= */}
      {activeTab !== 'map' && (
        <div className="h-full w-full overflow-y-auto pl-[70px] pr-5 py-5">
          <div className="max-w-[1340px] mx-auto space-y-5">
            {/* Barra superior limpia para vistas analíticas */}
            <header className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#D5DDD9] dark:border-white/[0.09]">
              <div>
                <div className="text-xl font-light tracking-tight text-[#14221E] dark:text-[#F3F6F5]">
                  {activeTab === 'uicn' && 'Evaluación UICN / RCE y Flora Vascular'}
                  {activeTab === 'genetics' && 'Inferencia Bayesiana y Estructura Genética'}
                  {activeTab === 'mapbiomas' && 'Amenazas MapBiomas Chile 30 m y Fuego'}
                  {activeTab === 'methods' && 'Marco Metodológico y Referencias'}
                </div>
                <div className="text-xs text-[#546660] dark:text-[#8F9C98] mt-0.5">
                  {meta.nombreComun} (<span className="italic">{meta.nombreCientifico}</span>) · {meta.estadoRce} · {statusMsg}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Cambiar especie focal"
                  value={species}
                  onChange={(e) => handleSpeciesSwitch(e.target.value as SpeciesKey)}
                  className="px-3 py-1.5 text-xs font-medium rounded-xl bg-white dark:bg-[#14181A] border border-[#C3CEC9] dark:border-white/15 text-[#14221E] dark:text-[#F3F6F5]"
                >
                  {(Object.keys(SPECIES_CATALOG) as SpeciesKey[]).map((k) => (
                    <option key={k} value={k}>
                      {SPECIES_CATALOG[k].nombreComun}
                    </option>
                  ))}
                </select>

                <button
                  onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-xl bg-white dark:bg-[#14181A] border border-[#C3CEC9] dark:border-white/15 text-[#14221E] dark:text-[#F3F6F5] hover:bg-black/5 dark:hover:bg-white/10"
                >
                  {theme === 'dark' ? <Sun className="w-3.5 h-3.5 text-[#FDBA74]" /> : <Moon className="w-3.5 h-3.5" />}
                  {theme === 'dark' ? 'Claro' : 'Oscuro'}
                </button>

                <button
                  onClick={() => setActiveTab('map')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-xl bg-white dark:bg-[#14181A] border border-[#C3CEC9] dark:border-white/15 text-[#14221E] dark:text-[#F3F6F5] hover:bg-black/5 dark:hover:bg-white/10"
                >
                  <MapIcon className="w-3.5 h-3.5 text-[#EA580C]" />
                  Volver al mapa
                </button>

                <button
                  onClick={handleExportGpkg}
                  disabled={exportingGpkg || !eooAoo}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#1E6B47] rounded-xl hover:bg-[#165337] disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  {exportingGpkg ? 'Generando...' : 'Exportar .gpkg'}
                </button>
              </div>
            </header>

            {errorMsg && (
              <div className="px-4 py-2.5 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800/60 text-xs text-red-700 dark:text-red-300">
                {errorMsg}
              </div>
            )}

            {/* ================= PESTAÑA 2: UICN / RCE Y FLORA ================= */}
            {activeTab === 'uicn' && (
              <div className="space-y-5">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="bg-white dark:bg-[#14181A] border border-[#D5DDD9] dark:border-white/[0.09] rounded-2xl p-5 space-y-2.5 text-xs">
                    <h3 className="text-sm font-medium text-[#14221E] dark:text-[#F3F6F5]">Curaduría GBIF y Métricas Criterio B</h3>
                    {gbifReport && eooAoo ? (
                      <dl className="grid grid-cols-2 gap-y-2 font-mono text-[11.5px] text-[#14221E] dark:text-[#DCE4E1]">
                        <dt className="text-[#546660] dark:text-[#8F9C98] font-sans">Taxón GBIF Backbone</dt>
                        <dd className="text-right font-sans italic">{gbifReport.scientificName} (#{gbifReport.taxonKey})</dd>
                        <dt className="text-[#546660] dark:text-[#8F9C98] font-sans">Registros brutos / únicos</dt>
                        <dd className="text-right">{gbifReport.rawDownloaded} / {gbifReport.finalUniqueCount}</dd>
                        <dt className="text-[#546660] dark:text-[#8F9C98] font-sans">Descartados (incert. / envolvente)</dt>
                        <dd className="text-right">{gbifReport.droppedUncertainty} / {gbifReport.droppedEnvelope}</dd>
                        <dt className="text-[#546660] dark:text-[#8F9C98] font-sans">EOO MCP bruto</dt>
                        <dd className="text-right">{eooAoo.eoo_raw_km2.toLocaleString('es-CL')} km²</dd>
                        <dt className="text-[#546660] dark:text-[#8F9C98] font-sans">EOO terrestre oficial (LAEA)</dt>
                        <dd className="text-right font-semibold text-[#14221E] dark:text-white">{eooAoo.eoo_terrestrial_km2.toLocaleString('es-CL')} km²</dd>
                        <dt className="text-[#546660] dark:text-[#8F9C98] font-sans">AOO 2×2 km (óptimo vs 0,0)</dt>
                        <dd className="text-right font-semibold text-[#14221E] dark:text-white">{eooAoo.aoo_2km_km2} km² ({eooAoo.aoo_2km_cells} vs {eooAoo.aoo_2km_fixed_cells})</dd>
                        {eooAoo.aoo_lit_km2 !== null && (
                          <>
                            <dt className="text-[#546660] dark:text-[#8F9C98] font-sans">AOO complementario 1×1 km</dt>
                            <dd className="text-right">{eooAoo.aoo_lit_km2} km² ({eooAoo.aoo_lit_cells} celdas)</dd>
                          </>
                        )}
                      </dl>
                    ) : (
                      <p className="text-[#546660] dark:text-[#8F9C98]">Ejecuta el análisis para ver el reporte.</p>
                    )}
                    <div className="pt-2.5 border-t border-[#E5ECE8] dark:border-white/[0.08] text-[11px] text-[#546660] dark:text-[#8F9C98]">
                      {meta.referenciaLit}
                    </div>
                  </div>

                  <div className="bg-white dark:bg-[#14181A] border border-[#D5DDD9] dark:border-white/[0.09] rounded-2xl p-5 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-medium text-[#14221E] dark:text-[#F3F6F5]">Diversidad de Flora Vascular Acompañante</h3>
                      {biodiversity && (
                        <button
                          onClick={() =>
                            downloadCsv(
                              biodiversity.cells.map(({ ring_wgs84, ...rest }) => rest),
                              `biodiversidad_hexagonos_${species.toLowerCase()}.csv`
                            )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs border border-[#C3CEC9] dark:border-white/15 rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
                        >
                          <Download className="w-3.5 h-3.5" /> CSV
                        </button>
                      )}
                    </div>
                    {biodiversity ? (
                      <dl className="grid grid-cols-2 gap-y-2 font-mono text-[11.5px] text-[#14221E] dark:text-[#DCE4E1]">
                        <dt className="text-[#546660] dark:text-[#8F9C98] font-sans">Hexágonos totales / datos / confiables (N≥15)</dt>
                        <dd className="text-right">{biodiversity.total_hexagons} / {biodiversity.hexagons_with_data} / {biodiversity.hexagons_reliable}</dd>
                        <dt className="text-[#546660] dark:text-[#8F9C98] font-sans">Registros / Especies vasculares</dt>
                        <dd className="text-right">{biodiversity.total_records} / {biodiversity.total_species}</dd>
                        <dt className="text-[#546660] dark:text-[#8F9C98] font-sans">Shannon (H’) promedio (confiables)</dt>
                        <dd className="text-right font-semibold text-[#1E6B47] dark:text-[#6EE7B7]">{biodiversity.mean_shannon.toFixed(3)}</dd>
                        <dt className="text-[#546660] dark:text-[#8F9C98] font-sans">Equitabilidad de Pielou (J’)</dt>
                        <dd className="text-right">{biodiversity.mean_pielou.toFixed(3)}</dd>
                        <dt className="text-[#546660] dark:text-[#8F9C98] font-sans">Diversidad de Simpson (1 − D)</dt>
                        <dd className="text-right">{biodiversity.mean_simpson.toFixed(3)}</dd>
                        <dt className="text-[#546660] dark:text-[#8F9C98] font-sans">Cobertura muestral Chao–Jost (C)</dt>
                        <dd className="text-right">{biodiversity.mean_coverage.toFixed(3)}</dd>
                      </dl>
                    ) : (
                      <p className="text-[#546660] dark:text-[#8F9C98]">Sin datos de flora aún.</p>
                    )}
                  </div>
                </div>

                {biodiversity && biodiversity.cells.some((c) => c.n_registros > 0) && (
                  <div className="bg-white dark:bg-[#14181A] border border-[#D5DDD9] dark:border-white/[0.09] rounded-2xl overflow-hidden">
                    <div className="px-4 py-3 bg-[#F2F4F3] dark:bg-white/[0.03] border-b border-[#D5DDD9] dark:border-white/[0.08] text-xs font-medium text-[#14221E] dark:text-[#F3F6F5]">
                      Top hexágonos de flora acompañante (ordenados por esfuerzo muestral N)
                    </div>
                    <div className="overflow-x-auto max-h-80">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead>
                          <tr className="bg-[#F8FAF9] dark:bg-white/[0.02] border-b border-[#E5ECE8] dark:border-white/[0.07] text-[#546660] dark:text-[#8F9C98] font-medium">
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
                        <tbody className="divide-y divide-[#E5ECE8] dark:divide-white/[0.06] font-mono tabular-nums text-[#14221E] dark:text-[#DCE4E1]">
                          {[...biodiversity.cells]
                            .filter((c) => c.n_registros > 0)
                            .sort((a, b) => b.n_registros - a.n_registros)
                            .slice(0, 25)
                            .map((c) => (
                              <tr key={c.hex_id} className="hover:bg-black/[0.02] dark:hover:bg-white/[0.03]">
                                <td className="px-3 py-1.5">HEX-{c.hex_id}</td>
                                <td className="px-3 py-1.5 text-right">{c.n_registros}</td>
                                <td className="px-3 py-1.5 text-right">{c.riqueza_s}</td>
                                <td className="px-3 py-1.5 text-right">{c.shannon_h.toFixed(3)}</td>
                                <td className="px-3 py-1.5 text-right">{c.pielou_j.toFixed(3)}</td>
                                <td className="px-3 py-1.5 text-right">{c.simpson_1_d.toFixed(3)}</td>
                                <td className="px-3 py-1.5 text-right">{c.cobertura_c.toFixed(3)}</td>
                                <td className="px-3 py-1.5 font-sans italic text-[#546660] dark:text-[#98A6A1]">{c.sp_dominante}</td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ================= PESTAÑA 3: GENÉTICA BAYESIANA ================= */}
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
                <div className="bg-white dark:bg-[#14181A] border border-[#D5DDD9] dark:border-white/[0.09] rounded-2xl overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-[#F2F4F3] dark:bg-white/[0.03] border-b border-[#D5DDD9] dark:border-white/[0.08]">
                    <div>
                      <h3 className="text-sm font-medium text-[#14221E] dark:text-[#F3F6F5]">
                        Indicadores Ecológicos MapBiomas Chile ({mapbiomas.anio_inicio}–{mapbiomas.anio_fin}) — {species}
                      </h3>
                      <p className="text-xs text-[#546660] dark:text-[#8F9C98]">
                        Modo: <span className="font-mono">{mapbiomas.modo}</span> · Bosque nativo total: {mapbiomas.bn_tot_ini_ha.toLocaleString('es-CL')} → {mapbiomas.bn_tot_fin_ha.toLocaleString('es-CL')} ha ({mapbiomas.delta_bn_sp >= 0 ? '+' : ''}{mapbiomas.delta_bn_sp.toFixed(1)}%)
                      </p>
                    </div>
                    <button
                      onClick={handleExportThreatCsv}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#14221E] dark:text-[#F3F6F5] bg-white dark:bg-white/[0.06] border border-[#C3CEC9] dark:border-white/15 rounded-lg hover:bg-black/5 dark:hover:bg-white/12"
                    >
                      <Download className="w-3.5 h-3.5" /> CSV Localidades
                    </button>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead>
                        <tr className="bg-[#F8FAF9] dark:bg-white/[0.02] border-b border-[#E5ECE8] dark:border-white/[0.07] text-[#546660] dark:text-[#8F9C98] font-medium">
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
                      <tbody className="divide-y divide-[#E5ECE8] dark:divide-white/[0.06] font-mono tabular-nums text-[#14221E] dark:text-[#DCE4E1]">
                        {[...mapbiomas.localidades]
                          .sort((a, b) => (a.tasa_puyravaud_r ?? 0) - (b.tasa_puyravaud_r ?? 0))
                          .map((r) => (
                            <tr
                              key={r.codigo}
                              onClick={() => {
                                handleSelectLocalityByCode(r.codigo);
                                setActiveTab('map');
                                setRightPanelOpen(true);
                              }}
                              title="Clic para enfocar en el mapa"
                              className="hover:bg-black/[0.03] dark:hover:bg-white/[0.04] cursor-pointer"
                            >
                              <td className="px-3 py-1.5 font-sans font-semibold text-[#14221E] dark:text-white">{r.codigo}</td>
                              <td className="px-3 py-1.5 font-sans text-[#546660] dark:text-[#98A6A1]">{r.comuna}</td>
                              <td className="px-3 py-1.5 text-right">{r.pct_bn_fin.toFixed(1)}%</td>
                              <td className="px-3 py-1.5 font-sans">
                                <span className={`px-1.5 py-0.5 rounded-md text-[11px] font-medium ${r.pct_bn_fin < 30 ? 'bg-[#EA580C]/15 text-[#EA580C] dark:text-[#FB923C]' : 'bg-[#1E6B47]/15 text-[#1E6B47] dark:text-[#6EE7B7]'}`}>
                                  {r.umbral_30_bn}
                                </span>
                              </td>
                              <td className={`px-3 py-1.5 text-right font-semibold ${(r.tasa_puyravaud_r ?? 0) < 0 ? 'text-[#EA580C] dark:text-[#FB923C]' : 'text-[#1E6B47] dark:text-[#6EE7B7]'}`}>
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

                {/* Figuras editoriales 12A, 12B y Mapa Estático 12C — SIEMPRE en blanco académico */}
                <div className="academic-figure-frame rounded-2xl overflow-hidden shadow-sm">
                  <FigureMapBiomas12A species={species} diagnostic={mapbiomas} />
                </div>
                <div className="academic-figure-frame rounded-2xl overflow-hidden shadow-sm">
                  <FigureMapBiomas12B species={species} diagnostic={mapbiomas} />
                </div>
                <div className="academic-figure-frame rounded-2xl overflow-hidden shadow-sm">
                  <FigureMapBiomas12C
                    species={species}
                    diagnostic={mapbiomas}
                    eooAoo={eooAoo}
                    regionesGeo={regionesGeo}
                    argentinaGeo={argentinaGeo}
                    bufferRadiusM={bufferRadiusM}
                  />
                </div>
              </div>
            )}

            {/* ================= PESTAÑA 5: METODOLOGÍA Y REFERENCIAS ================= */}
            {activeTab === 'methods' && (
              <div className="bg-white dark:bg-[#14181A] border border-[#D5DDD9] dark:border-white/[0.09] rounded-2xl p-6 space-y-5 max-w-4xl text-sm text-[#14221E] dark:text-[#DCE4E1] leading-relaxed">
                <div>
                  <h2 className="text-base font-medium text-[#14221E] dark:text-white">Marco Metodológico y Arquitectura</h2>
                  <p className="mt-1.5 text-xs text-[#546660] dark:text-[#8F9C98]">
                    Esta aplicación ejecuta el 100 % del procesamiento científico de manera local en el navegador mediante un motor compilado en <strong>Rust/WebAssembly</strong> (<code>byc-core</code>) y <em>Web Workers</em> paralelos. Los archivos subidos por los estudiantes (coordenadas, planillas GenAlEx, GeoTIFF) nunca salen del equipo del usuario.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="p-4 rounded-xl border border-[#E5ECE8] dark:border-white/[0.08] bg-[#F8FAF9] dark:bg-white/[0.03] space-y-1.5">
                    <div className="font-semibold text-[#14221E] dark:text-white flex items-center gap-1.5">
                      <Activity className="w-3.5 h-3.5 text-[#1E6B47] dark:text-[#6EE7B7]" /> Indicadores UICN / RCE y Biodiversidad
                    </div>
                    <p><strong>EOO (B1):</strong> Polígono mínimo convexo calculado en proyección Lambert Azimuthal Equal-Area (LAEA) centrada en la especie y recortado al territorio terrestre chileno (GADM v4.1).</p>
                    <p><strong>AOO (B2):</strong> Grilla optimizada de 2×2 km (desplazamiento iterativo del origen) y escala fina complementaria de 1×1 km para planes RECOGE de <em>Ruil</em> y <em>Queule</em>.</p>
                    <p><strong>Flora acompañante:</strong> Índices de Shannon (H’), Pielou (J’), Simpson (1−D) y cobertura muestral de Chao &amp; Jost (2012) en malla hexagonal.</p>
                  </div>

                  <div className="p-4 rounded-xl border border-[#E5ECE8] dark:border-white/[0.08] bg-[#F8FAF9] dark:bg-white/[0.03] space-y-1.5">
                    <div className="font-semibold text-[#14221E] dark:text-white flex items-center gap-1.5">
                      <Dna className="w-3.5 h-3.5 text-[#1E6B47] dark:text-[#6EE7B7]" /> Inferencia Bayesiana Poblacional
                    </div>
                    <p><strong>Muestreador de Gibbs (Admixture):</strong> Implementación nativa en Rust de Pritchard et al. (2000) y el modelo de frecuencias alélicas correlacionadas de Falush et al. (2003) con actualización marginal Dirichlet-Multinomial de <em>F<sub>k</sub></em>.</p>
                    <p><strong>Selección de K y consenso:</strong> Método ΔK de Evanno et al. (2005) y alineación óptima de réplicas mediante algoritmo Húngaro (tipo CLUMPP), ordenado geográficamente de Norte a Sur.</p>
                  </div>
                </div>

                <div className="space-y-1.5 text-xs">
                  <h3 className="text-sm font-medium text-[#14221E] dark:text-white">Referencias Bibliográficas</h3>
                  <ul className="list-disc pl-5 space-y-1 text-[#546660] dark:text-[#8F9C98]">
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

                <div className="pt-3 border-t border-[#E5ECE8] dark:border-white/[0.08] text-xs text-[#546660] dark:text-[#8F9C98]">
                  Desarrollado para la asignatura <strong>Biodiversidad y Conservación Biológica (2026)</strong>, Facultad de Ciencias Forestales, Universidad de Concepción. Profesor titular: Dr. Rodrigo Hasbún Zaror · Ayudantía y desarrollo de herramientas: Mauricio Aguirre-Díaz.
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
