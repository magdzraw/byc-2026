import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Download,
  Dna,
  Globe,
  Layers,
  Map as MapIcon,
  Moon,
  Play,
  Search,
  SlidersHorizontal,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import type {
  ActiveSpeciesProfile,
  BiodiversityResult,
  ConsensusResult,
  EooAooResult,
  EvaluationScale,
  GeneticDiversitySummary,
  LocalityPoint,
  MapBiomasCommunalDataset,
  MapBiomasDiagnostic,
  OccurrencePoint,
  OccurrenceSourceMode,
  PresetSpeciesKey,
} from './types/models';
import { SPECIES_CATALOG, presetToProfile, slugifySpecies } from './lib/speciesConfig';
import {
  LEGEND_PROFILES,
  parseYearsList,
  type LegendProfile,
  type LegendProfileId,
} from './lib/legendProfiles';
import { fetchAndCurateSpeciesGbif, fetchCompanionFloraGbif, type GbifCurationReport } from './lib/gbif';
import { parseCustomCoordinatesCsv } from './lib/parsers';
import { computeBiodiversityWasm, computeEooAooWasm } from './lib/workerPool';
import {
  attachConsensusToDiagnostic,
  isPointInChileBbox,
  loadRegionalThreatLayers,
  runMapBiomasDiagnostic,
} from './lib/mapbiomasCog';
import { buildQgisGeoPackage } from './lib/gpkgExport';
import { downloadBlob, downloadCsv } from './lib/exportUtils';
import { computeIdwAncestrySurface, type IdwAncestryOptions } from './lib/idwAncestry';
import { downloadReproducibilityBibtex, downloadReproducibilityJson } from './lib/reproducibility';
import { formatCriterionBPrelim, useI18n } from './lib/i18n';
import { InteractiveMap } from './components/InteractiveMap';
import { FloatingIconRail, type TabKey } from './components/FloatingIconRail';
import { SpeciesOverviewPanel } from './components/SpeciesOverviewPanel';
import { LocalityDetailCard } from './components/LocalityDetailCard';
import { BayesianPanel } from './components/BayesianPanel';
import { CustomSpeciesModal } from './components/CustomSpeciesModal';
import { LegendProfileEditor } from './components/LegendProfileEditor';
import { FigureMapBiomas12A } from './components/figures/FigureMapBiomas12A';
import { FigureMapBiomas12B } from './components/figures/FigureMapBiomas12B';
import { FigureMapBiomas12C } from './components/figures/FigureMapBiomas12C';

/** Selecciona hasta maxCount sitios representativos bien espaciados desde ocurrencias GBIF cuando no hay CSV propio. */
function deriveFocalLocalitiesFromOccurrences(occs: OccurrencePoint[], maxCount = 12): LocalityPoint[] {
  if (occs.length === 0) return [];
  const sorted = [...occs].sort((a, b) => b.lat - a.lat || a.lon - b.lon);
  const picked: OccurrencePoint[] = [];
  if (sorted.length <= maxCount) {
    picked.push(...sorted);
  } else {
    const step = (sorted.length - 1) / (maxCount - 1);
    for (let i = 0; i < maxCount; i++) {
      picked.push(sorted[Math.round(i * step)]);
    }
  }
  return picked.map((o, idx) => ({
    id: idx + 1,
    codigo: `S${idx + 1}`,
    referencia: o.subpoblacion || `Site ${idx + 1}`,
    lat: o.lat,
    lon: o.lon,
  }));
}

export default function App() {
  const { locale, toggleLocale, t, numLocale } = useI18n();
  const [activeTab, setActiveTab] = useState<TabKey>('map');
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    if (typeof window === 'undefined') return 'dark';
    const saved = window.localStorage.getItem('byc2026_theme');
    return saved === 'light' ? 'light' : 'dark';
  });

  // Paneles y modales
  const [leftPanelOpen, setLeftPanelOpen] = useState(true);
  const [rightPanelOpen, setRightPanelOpen] = useState(true);
  const [paramsOpen, setParamsOpen] = useState(false);
  const [customSpeciesOpen, setCustomSpeciesOpen] = useState(false);
  const [legendEditorOpen, setLegendEditorOpen] = useState(false);

  // Buscador rápido
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);

  // Perfil de especie activo (preset Chile o especie global arbitraria)
  const [scale, setScale] = useState<EvaluationScale>('RCE_CHILE');
  const [speciesProfile, setSpeciesProfile] = useState<ActiveSpeciesProfile>(() =>
    presetToProfile('Lleuque', 'RCE_CHILE')
  );

  // Parámetros del análisis espacial, GBIF y ráster
  const [sourceMode, setSourceMode] = useState<OccurrenceSourceMode>('GBIF_PLUS_CSV');
  const [yearMin, setYearMin] = useState<number | null>(null);
  const [yearMax, setYearMax] = useState<number | null>(null);
  const [maxPerQuery, setMaxPerQuery] = useState<number>(3000);
  const [applyPresetEnvelopes, setApplyPresetEnvelopes] = useState<boolean>(true);
  const [queryCompanionFlora, setQueryCompanionFlora] = useState<boolean>(true);
  const [includeCsvInUicn, setIncludeCsvInUicn] = useState(true);
  const [dropMissingUncertainty, setDropMissingUncertainty] = useState(false);
  const [filterOutliers, setFilterOutliers] = useState(false);
  const [maxUncertaintyM, setMaxUncertaintyM] = useState(2000);
  const [aooSteps, setAooSteps] = useState(10);
  const [hexRadiusM, setHexRadiusM] = useState(2500);
  const [bufferRadiusM, setBufferRadiusM] = useState(7500);
  const [maxFloraRecords, setMaxFloraRecords] = useState(900);
  const [useCog30m, setUseCog30m] = useState(true);
  const [regionalScope, setRegionalScope] = useState<'species_regions' | 'all_centro_sur'>('species_regions');

  // Perfil de leyenda satelital configurable
  const [legendProfile, setLegendProfile] = useState<LegendProfile>(LEGEND_PROFILES.mapbiomas_chile_col2);
  const [customRasterYearsText, setCustomRasterYearsText] = useState<string>('1999, 2005, 2010, 2015, 2020, 2024');
  const [externalCogUrl, setExternalCogUrl] = useState<string>('');
  const [hansenCanopyThresholdPct, setHansenCanopyThresholdPct] = useState<number>(30);

  // Archivos personalizados opcionales
  const [customLocalities, setCustomLocalities] = useState<LocalityPoint[] | null>(null);
  const [derivedLocalities, setDerivedLocalities] = useState<LocalityPoint[]>([]);
  const [customLulcFile, setCustomLulcFile] = useState<File | null>(null);
  const [customFuegoFile, setCustomFuegoFile] = useState<File | null>(null);

  // Datos base precargados (Chile) + capas globales lazy (Natural Earth)
  const [coordsCatalog, setCoordsCatalog] = useState<Record<string, LocalityPoint[]>>({});
  const [regionesGeo, setRegionesGeo] = useState<any>(null);
  const [comunasGeo, setComunasGeo] = useState<any>(null);
  const [argentinaGeo, setArgentinaGeo] = useState<any>(null);
  const [tierraEooText, setTierraEooText] = useState<string | null>(null);
  const [mbCommunal, setMbCommunal] = useState<MapBiomasCommunalDataset | null>(null);
  const [baseLoaded, setBaseLoaded] = useState(false);

  const [worldLandText, setWorldLandText] = useState<string | null>(null);
  const [worldCountriesGeo, setWorldCountriesGeo] = useState<any>(null);
  const worldLoadPromiseRef = useRef<Promise<{ landText: string | null; countriesGeo: any }> | null>(null);

  // Resultados del pipeline científico
  const [gbifReport, setGbifReport] = useState<GbifCurationReport | null>(null);
  const [occurrences, setOccurrences] = useState<OccurrencePoint[]>([]);
  const [eooAoo, setEooAoo] = useState<EooAooResult | null>(null);
  const [biodiversity, setBiodiversity] = useState<BiodiversityResult | null>(null);
  const [mapbiomas, setMapbiomas] = useState<MapBiomasDiagnostic | null>(null);
  const [diversity, setDiversity] = useState<GeneticDiversitySummary | null>(null);
  const [consensus, setConsensus] = useState<ConsensusResult | null>(null);
  const [idwOptions, setIdwOptions] = useState<IdwAncestryOptions>({
    enabled: false,
    radiusKm: 60,
    power: 2.0,
    clipToEoo: true,
  });

  const [selectedLocIndex, setSelectedLocIndex] = useState<number>(0);
  const [statusMsg, setStatusMsg] = useState<string>(
    locale === 'es' ? 'Cargando cartografía base...' : 'Loading base cartography...'
  );
  const [busy, setBusy] = useState(false);
  const [exportingGpkg, setExportingGpkg] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeLocalities = useMemo(() => {
    if (customLocalities && customLocalities.length > 0) return customLocalities;
    if (speciesProfile.isPreset && speciesProfile.presetKey) {
      return coordsCatalog[speciesProfile.presetKey] ?? [];
    }
    return derivedLocalities;
  }, [customLocalities, speciesProfile, coordsCatalog, derivedLocalities]);

  const isChileContext = useMemo(() => {
    if (speciesProfile.isPreset) return true;
    const pts = activeLocalities.length > 0 ? activeLocalities : occurrences;
    if (pts.length === 0) return false;
    return pts.every((p) => isPointInChileBbox(p.lon, p.lat));
  }, [speciesProfile, activeLocalities, occurrences]);

  const speciesSlug = useMemo(() => slugifySpecies(speciesProfile.commonName), [speciesProfile.commonName]);

  const idwSurface = useMemo(
    () => computeIdwAncestrySurface(consensus, activeLocalities, eooAoo, idwOptions),
    [consensus, activeLocalities, eooAoo, idwOptions]
  );

  // Sincronizar .dark en <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      window.localStorage.setItem('byc2026_theme', theme);
    } catch {}
  }, [theme]);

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

  // Carga perezosa de máscaras globales Natural Earth (solo cuando se necesitan fuera de RCE Chile)
  const ensureWorldMasksLoaded = useCallback(async () => {
    if (worldLandText && worldCountriesGeo) {
      return { landText: worldLandText, countriesGeo: worldCountriesGeo };
    }
    if (!worldLoadPromiseRef.current) {
      const base = import.meta.env.BASE_URL;
      worldLoadPromiseRef.current = Promise.all([
        fetch(`${base}data/world_land_50m.geojson`).then((r) => (r.ok ? r.text() : null)).catch(() => null),
        fetch(`${base}data/world_countries_110m.geojson`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]).then(([landText, countriesGeo]) => {
        if (landText) setWorldLandText(landText);
        if (countriesGeo) setWorldCountriesGeo(countriesGeo);
        return { landText, countriesGeo };
      });
    }
    return worldLoadPromiseRef.current;
  }, [worldLandText, worldCountriesGeo]);

  // 1. Cargar datos base iniciales (Chile presets)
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
        setStatusMsg(locale === 'es' ? 'Motor Rust/WASM y cartografía base listos.' : 'Rust/WASM engine and base cartography ready.');
      })
      .catch((err) => {
        setErrorMsg(`Error cargando datos base: ${err?.message ?? err}`);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 2. Pipeline científico completo (global y retrocompatible con los 5 presets de Chile)
  const runFullPipeline = useCallback(
    async (overrides?: {
      profile?: ActiveSpeciesProfile;
      locs?: LocalityPoint[] | null;
      consensus?: ConsensusResult | null;
      scale?: EvaluationScale;
      sourceMode?: OccurrenceSourceMode;
      yearMin?: number | null;
      yearMax?: number | null;
      maxPerQuery?: number;
      applyPresetEnvelopes?: boolean;
      legendProfile?: LegendProfile;
    }) => {
      const prof = overrides?.profile ?? speciesProfile;
      const sc = overrides?.scale ?? scale;
      const sMode = overrides?.sourceMode ?? sourceMode;
      const yMin = overrides?.yearMin !== undefined ? overrides.yearMin : yearMin;
      const yMax = overrides?.yearMax !== undefined ? overrides.yearMax : yearMax;
      const maxQ = overrides?.maxPerQuery ?? maxPerQuery;
      const useEnv =
        overrides?.applyPresetEnvelopes !== undefined
          ? overrides.applyPresetEnvelopes
          : prof.isPreset
            ? applyPresetEnvelopes
            : false;
      const legProf = overrides?.legendProfile ?? legendProfile;
      const csvLocs =
        overrides?.locs !== undefined
          ? overrides.locs ?? []
          : customLocalities ?? (prof.isPreset && prof.presetKey ? coordsCatalog[prof.presetKey] ?? [] : []);

      if (sMode === 'CSV_ONLY' && csvLocs.length === 0) {
        setErrorMsg(
          locale === 'es'
            ? 'Modo Solo CSV activo sin archivo cargado. Sube un CSV de coordenadas desde Parámetros.'
            : 'CSV-only mode is active with no file loaded. Upload a coordinates CSV from Parameters.'
        );
        return;
      }

      setBusy(true);
      setErrorMsg(null);
      try {
        const countriesArg = prof.isPreset
          ? sc === 'RCE_CHILE'
            ? ['CL']
            : ['CL', 'AR']
          : prof.countries;

        const report = await fetchAndCurateSpeciesGbif(
          prof,
          csvLocs,
          includeCsvInUicn,
          maxUncertaintyM,
          setStatusMsg,
          {
            sourceMode: sMode,
            countries: countriesArg,
            yearMin: yMin,
            yearMax: yMax,
            maxPerQuery: maxQ,
            applyPresetEnvelopes: useEnv,
            dropMissingUncertainty,
            filterOutliers,
          }
        );
        setGbifReport(report);
        setOccurrences(report.occurrences);

        // Localidades de enfoque: usar CSV/preset si existen, o derivar hasta 12 sitios espaciados desde GBIF
        let focalLocs = csvLocs;
        if (focalLocs.length === 0 && report.occurrences.length > 0) {
          focalLocs = deriveFocalLocalitiesFromOccurrences(report.occurrences, 12);
          setDerivedLocalities(focalLocs);
        } else if (csvLocs.length > 0) {
          setDerivedLocalities([]);
        }

        // Selección de máscara terrestre (Chile GADM para RCE Chile, Natural Earth 1:50m para especies globales / UICN Global)
        let maskStr: string | null = null;
        if (prof.isPreset && sc === 'RCE_CHILE') {
          maskStr = tierraEooText;
        } else {
          setStatusMsg(
            locale === 'es'
              ? 'Cargando máscara terrestre global Natural Earth (1:50m)...'
              : 'Loading global Natural Earth (1:50m) land mask...'
          );
          const world = await ensureWorldMasksLoaded();
          maskStr = world.landText;
        }

        setStatusMsg(
          locale === 'es'
            ? 'Calculando EOO terrestre (LAEA) y AOO optimizado en Rust/WASM...'
            : 'Computing equal-area LAEA EOO and optimized AOO in Rust/WASM...'
        );
        const eooRes = await computeEooAooWasm(
          report.occurrences.map((o) => ({ lon: o.lon, lat: o.lat })),
          maskStr,
          aooSteps,
          prof.aooLitGridM ?? 0
        );
        setEooAoo(eooRes);

        // Flora acompañante (se omite en CSV_ONLY estricto o si el usuario la desactiva)
        if (sMode !== 'CSV_ONLY' && queryCompanionFlora && focalLocs.length > 0) {
          const floraRecs = await fetchCompanionFloraGbif(focalLocs, maxFloraRecords, setStatusMsg);
          setStatusMsg(
            locale === 'es'
              ? `Calculando malla hexagonal de diversidad (${floraRecs.length} registros) en Rust/WASM...`
              : `Computing hexagonal diversity grid (${floraRecs.length} records) in Rust/WASM...`
          );
          const bioRes = await computeBiodiversityWasm(
            focalLocs.map((l) => ({ lon: l.lon, lat: l.lat })),
            floraRecs,
            hexRadiusM,
            bufferRadiusM,
            15
          );
          setBiodiversity(bioRes);
        } else {
          setBiodiversity(null);
        }

        // Diagnóstico satelital de cobertura y amenazas (LUT 256 bytes / Hansen GFC / MapBiomas Chile)
        const parsedYears = parseYearsList(customRasterYearsText);
        const mbRes = await runMapBiomasDiagnostic({
          profile: prof,
          localities: focalLocs,
          comunasGeo,
          communalData: mbCommunal,
          cogBaseUrl: `${import.meta.env.BASE_URL}cog`,
          useCog30m,
          legendProfile: legProf,
          customRasterYears: parsedYears.length >= 2 ? parsedYears : undefined,
          externalCogUrl: externalCogUrl.trim() || undefined,
          hansenCanopyThresholdPct,
          customLulcFile,
          customFuegoFile,
          consensus: overrides?.consensus !== undefined ? overrides.consensus : consensus,
          bufferRadiusM,
          onStatus: setStatusMsg,
        });
        setMapbiomas(mbRes);
        setStatusMsg(
          locale === 'es'
            ? `Análisis completo: ${prof.commonName} (${mbRes.modo}${mbRes.fuego_disponible ? ' + Fuego' : ''}).`
            : `Analysis complete: ${prof.commonName} (${mbRes.modo}${mbRes.fuego_disponible ? ' + Fire' : ''}).`
        );
      } catch (e: any) {
        setErrorMsg(e?.message ?? String(e));
        setStatusMsg(locale === 'es' ? 'Error durante el análisis.' : 'Error during analysis.');
      } finally {
        setBusy(false);
      }
    },
    [
      speciesProfile,
      scale,
      sourceMode,
      yearMin,
      yearMax,
      maxPerQuery,
      applyPresetEnvelopes,
      queryCompanionFlora,
      legendProfile,
      includeCsvInUicn,
      dropMissingUncertainty,
      filterOutliers,
      maxUncertaintyM,
      aooSteps,
      hexRadiusM,
      bufferRadiusM,
      maxFloraRecords,
      useCog30m,
      customRasterYearsText,
      externalCogUrl,
      hansenCanopyThresholdPct,
      customLulcFile,
      customFuegoFile,
      customLocalities,
      coordsCatalog,
      comunasGeo,
      mbCommunal,
      tierraEooText,
      consensus,
      ensureWorldMasksLoaded,
      locale,
    ]
  );

  // Ejecutar análisis inicial automático al cargar datos base
  useEffect(() => {
    if (baseLoaded && !mapbiomas && !busy && speciesProfile.presetKey && (coordsCatalog[speciesProfile.presetKey]?.length ?? 0) > 0) {
      runFullPipeline({
        profile: speciesProfile,
        locs: coordsCatalog[speciesProfile.presetKey],
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseLoaded]);

  const handlePresetSwitch = (sp: PresetSpeciesKey) => {
    const nextProf = presetToProfile(sp, scale);
    setSpeciesProfile(nextProf);
    setSourceMode('GBIF_PLUS_CSV');
    setApplyPresetEnvelopes(true);
    setLegendProfile(LEGEND_PROFILES.mapbiomas_chile_col2);
    setCustomRasterYearsText('1999, 2005, 2010, 2015, 2020, 2024');
    setCustomLocalities(null);
    setDerivedLocalities([]);
    setConsensus(null);
    setSelectedLocIndex(0);
    runFullPipeline({
      profile: nextProf,
      locs: coordsCatalog[sp] ?? [],
      consensus: null,
      sourceMode: 'GBIF_PLUS_CSV',
      applyPresetEnvelopes: true,
      legendProfile: LEGEND_PROFILES.mapbiomas_chile_col2,
    });
  };

  const handleApplyCustomSpecies = (cfg: {
    profile: ActiveSpeciesProfile;
    sourceMode: OccurrenceSourceMode;
    yearMin: number | null;
    yearMax: number | null;
    maxPerQuery: number;
    csvLocalities?: LocalityPoint[];
    csvFileName?: string;
  }) => {
    const nextLeg = LEGEND_PROFILES[cfg.profile.defaultLegendProfileId] ?? LEGEND_PROFILES.hansen_gfc_30m;
    setSpeciesProfile(cfg.profile);
    setScale('UICN_GLOBAL');
    setSourceMode(cfg.sourceMode);
    setYearMin(cfg.yearMin);
    setYearMax(cfg.yearMax);
    setMaxPerQuery(cfg.maxPerQuery);
    setApplyPresetEnvelopes(false);
    setLegendProfile(nextLeg);
    setCustomRasterYearsText(nextLeg.defaultYears.slice(0, 6).join(', '));
    setCustomLocalities(cfg.csvLocalities ?? null);
    setDerivedLocalities([]);
    setConsensus(null);
    setSelectedLocIndex(0);
    runFullPipeline({
      profile: cfg.profile,
      scale: 'UICN_GLOBAL',
      sourceMode: cfg.sourceMode,
      yearMin: cfg.yearMin,
      yearMax: cfg.yearMax,
      maxPerQuery: cfg.maxPerQuery,
      applyPresetEnvelopes: false,
      legendProfile: nextLeg,
      locs: cfg.csvLocalities ?? [],
      consensus: null,
    });
  };

  const handleRegionalScopeChange = async (newScope: 'species_regions' | 'all_centro_sur') => {
    setRegionalScope(newScope);
    if (!mapbiomas || !speciesProfile.isPreset || !speciesProfile.presetKey) return;
    const updatedPreview = await loadRegionalThreatLayers(
      `${import.meta.env.BASE_URL}cog`,
      speciesProfile.presetKey,
      newScope
    );
    if (updatedPreview) {
      setMapbiomas((prev) => (prev ? { ...prev, raster_preview: updatedPreview } : prev));
    }
  };

  const handleScaleSwitch = (sc: EvaluationScale) => {
    setScale(sc);
    const updatedProf =
      speciesProfile.isPreset && speciesProfile.presetKey
        ? presetToProfile(speciesProfile.presetKey, sc)
        : speciesProfile;
    setSpeciesProfile(updatedProf);
    runFullPipeline({ profile: updatedProf, scale: sc });
  };

  const handleConsensusUpdate = useCallback((newCons: ConsensusResult | null) => {
    setConsensus(newCons);
    setMapbiomas((prev) => (prev ? attachConsensusToDiagnostic(prev, newCons) : prev));
  }, []);

  const handleExportGpkg = async () => {
    setExportingGpkg(true);
    try {
      const bytes = await buildQgisGeoPackage({
        species: speciesProfile.commonName,
        localities: activeLocalities,
        occurrences,
        eooAoo,
        biodiversity,
        consensus,
        mapbiomas,
        bufferRadiusM,
        legendProfileId: legendProfile.id,
        sourceMode,
      });
      const suf = scale === 'RCE_CHILE' && speciesProfile.isPreset ? 'rce_cl' : 'uicn_global';
      downloadBlob(
        new Blob([bytes.buffer as ArrayBuffer], { type: 'application/geopackage+sqlite3' }),
        `analisis_completo_${speciesSlug}_${suf}.gpkg`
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
      `resumen_amenazas_${speciesSlug}.csv`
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

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const items: { kind: 'species' | 'locality'; title: string; subtitle: string; key: string }[] = [];

    (Object.keys(SPECIES_CATALOG) as PresetSpeciesKey[]).forEach((k) => {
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
          title: `${loc.codigo}: ${loc.referencia}`,
          subtitle: threat?.comuna ? `${threat.comuna}${threat.region ? `, ${threat.region}` : ''}` : `${loc.lat.toFixed(2)}°, ${loc.lon.toFixed(2)}°`,
          key: loc.codigo,
        });
      }
    });

    return items.slice(0, 7);
  }, [searchQuery, activeLocalities, mapbiomas]);

  const manifestPayload = () => ({
    species: speciesProfile.commonName,
    scientificName: speciesProfile.scientificName,
    scale,
    uiLocale: locale,
    parameters: {
      sourceMode,
      countries: speciesProfile.countries,
      legendProfileId: legendProfile.id,
      maxUncertaintyM,
      dropMissingUncertainty,
      filterOutliers,
      includeCsvInUicn,
      aooSteps,
      hexRadiusM,
      bufferRadiusM,
      maxFloraRecords,
      useCog30m,
      idwEnabled: idwOptions.enabled,
      idwRadiusKm: idwOptions.radiusKm,
      idwPower: idwOptions.power,
      idwClipToEoo: idwOptions.clipToEoo,
    },
    gbifReport,
    eooAoo,
    biodiversity,
    mapbiomas,
    diversity,
    consensus,
  });

  return (
    <div className="h-screen w-screen overflow-hidden bg-[#F2F4F3] dark:bg-[#0A0D0E] text-[#14221E] dark:text-[#F3F6F5] relative">
      {/* Navegación vertical flotante */}
      <FloatingIconRail
        activeTab={activeTab}
        onTabChange={setActiveTab}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        paramsOpen={paramsOpen}
        onToggleParams={() => setParamsOpen((p) => !p)}
        onOpenCustomSpecies={() => setCustomSpeciesOpen(true)}
        isCustomSpecies={!speciesProfile.isPreset}
        onExportGpkg={handleExportGpkg}
        exportDisabled={!eooAoo}
        exportingGpkg={exportingGpkg}
      />

      {/* Modales globales */}
      <CustomSpeciesModal
        open={customSpeciesOpen}
        onClose={() => setCustomSpeciesOpen(false)}
        onApply={handleApplyCustomSpecies}
      />
      <LegendProfileEditor
        open={legendEditorOpen}
        onClose={() => setLegendEditorOpen(false)}
        activeProfile={legendProfile}
        onApplyProfile={(prof) => {
          setLegendProfile(prof);
          if (prof.canopyThresholdPct) setHansenCanopyThresholdPct(prof.canopyThresholdPct);
          setCustomRasterYearsText(prof.defaultYears.slice(0, 8).join(', '));
        }}
      />

      {/* Popover flotante de Parámetros espaciales, perfiles de leyenda y archivos locales */}
      {paramsOpen && (
        <div className="fixed left-[68px] bottom-4 z-50 w-80 max-h-[85vh] overflow-y-auto rounded-[22px] p-4 glass-panel border border-[#D5DDD9] dark:border-white/[0.12] text-xs space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-black/10 dark:border-white/10">
            <div>
              <div className="text-sm font-medium text-[#14221E] dark:text-[#F3F6F5]">{t.paramsAndData}</div>
              <div className="text-[11px] text-[#546660] dark:text-[#8F9C98]">{t.paramsSub}</div>
            </div>
            <button
              onClick={() => setParamsOpen(false)}
              className="w-6 h-6 rounded-lg flex items-center justify-center bg-black/5 dark:bg-white/10 hover:bg-black/10 dark:hover:bg-white/15"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-[#546660] dark:text-[#8F9C98]">{t.normativeScale}</span>
              <button
                type="button"
                onClick={() => {
                  setParamsOpen(false);
                  setCustomSpeciesOpen(true);
                }}
                className="text-[10.5px] font-medium text-[#1E6B47] dark:text-[#6EE7B7] hover:underline flex items-center gap-1"
              >
                <Globe className="w-3 h-3" />
                {locale === 'es' ? 'Otra especie...' : 'Any species...'}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {(['RCE_CHILE', 'UICN_GLOBAL'] as EvaluationScale[]).map((sc) => (
                <button
                  key={sc}
                  disabled={!speciesProfile.isPreset && sc === 'RCE_CHILE'}
                  onClick={() => setScale(sc)}
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-medium border transition-colors disabled:opacity-35 ${
                    scale === sc
                      ? 'bg-[#1E6B47] text-white border-[#1E6B47]'
                      : 'bg-black/[0.03] dark:bg-white/[0.05] text-[#14221E] dark:text-[#D5DFDC] border-black/10 dark:border-white/10'
                  }`}
                >
                  {sc === 'RCE_CHILE' ? t.rceChileLabel : t.iucnGlobalLabel}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-1 pt-1">
              {(
                [
                  ['GBIF_PLUS_CSV', 'GBIF+CSV'],
                  ['GBIF', 'GBIF'],
                  ['CSV_ONLY', 'CSV offline'],
                ] as [OccurrenceSourceMode, string][]
              ).map(([m, lbl]) => (
                <button
                  key={m}
                  onClick={() => setSourceMode(m)}
                  className={`py-1 px-1.5 rounded-lg text-[10.5px] border ${
                    sourceMode === m
                      ? 'bg-[#EA580C] text-white border-[#EA580C] font-medium'
                      : 'bg-black/[0.03] dark:bg-white/[0.05] border-black/10 dark:border-white/10'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-black/10 dark:border-white/10">
            <div className="text-[11px] font-medium text-[#546660] dark:text-[#8F9C98]">{t.spatialGridGbif}</div>
            {[
              { label: t.maxUncertainty, val: maxUncertaintyM, set: setMaxUncertaintyM, min: 100, max: 20000, step: 500 },
              { label: t.aooGridSteps, val: aooSteps, set: setAooSteps, min: 1, max: 20, step: 1 },
              { label: t.landscapeBuffer, val: bufferRadiusM, set: setBufferRadiusM, min: 1000, max: 20000, step: 500 },
              { label: t.hexRadius, val: hexRadiusM, set: setHexRadiusM, min: 1000, max: 10000, step: 500 },
              { label: t.maxFloraGbif, val: maxFloraRecords, set: setMaxFloraRecords, min: 150, max: 6000, step: 150 },
              { label: t.maxRecordsLabel, val: maxPerQuery, set: setMaxPerQuery, min: 300, max: 10000, step: 300 },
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
              <span>{t.includeCsvInUicn}</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={dropMissingUncertainty}
                onChange={(e) => setDropMissingUncertainty(e.target.checked)}
                className="rounded accent-[#EA580C]"
              />
              <span>{t.dropMissingUnc}</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={filterOutliers}
                onChange={(e) => setFilterOutliers(e.target.checked)}
                className="rounded accent-[#EA580C]"
              />
              <span>{t.filterOutliersMad}</span>
            </label>
            {speciesProfile.isPreset && (
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyPresetEnvelopes}
                  onChange={(e) => setApplyPresetEnvelopes(e.target.checked)}
                  className="rounded accent-[#EA580C]"
                />
                <span>{t.applyPresetEnvelopes}</span>
              </label>
            )}
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={queryCompanionFlora}
                onChange={(e) => setQueryCompanionFlora(e.target.checked)}
                className="rounded accent-[#1E6B47]"
              />
              <span>{t.queryCompanionFlora}</span>
            </label>
          </div>

          <div className="space-y-2 pt-2 border-t border-black/10 dark:border-white/10">
            <div className="text-[11px] font-medium text-[#546660] dark:text-[#8F9C98]">
              {t.rasterAndThreatsSection}
            </div>
            <div className="space-y-1">
              <select
                value={legendProfile.id}
                onChange={(e) => {
                  const next = LEGEND_PROFILES[e.target.value as LegendProfileId];
                  setLegendProfile(next);
                  setCustomRasterYearsText(next.defaultYears.slice(0, 8).join(', '));
                }}
                className="w-full px-2 py-1.5 rounded-lg text-[11px] bg-white dark:bg-[#0A0D0E] border border-[#C3CEC9] dark:border-white/15"
              >
                {(Object.values(LEGEND_PROFILES) as LegendProfile[]).map((p) => (
                  <option key={p.id} value={p.id}>
                    {locale === 'es' ? p.nameEs : p.nameEn}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setLegendEditorOpen(true)}
                className="w-full py-1 px-2 rounded-lg text-[11px] font-medium bg-black/[0.04] dark:bg-white/[0.07] hover:bg-black/10 dark:hover:bg-white/12 flex items-center justify-center gap-1.5"
              >
                <Layers className="w-3 h-3 text-[#1E6B47] dark:text-[#6EE7B7]" />
                {t.editCustomLegend}
              </button>
            </div>

            {legendProfile.kind === 'hansen_gfc' ? (
              <label className="flex items-center justify-between gap-2">
                <span>{t.hansenCanopyLabel}</span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={hansenCanopyThresholdPct}
                  onChange={(e) => setHansenCanopyThresholdPct(Number(e.target.value) || 30)}
                  className="w-16 px-2 py-1 rounded-lg bg-white dark:bg-[#0A0D0E] border border-[#C3CEC9] dark:border-white/15 font-mono text-right text-[11px]"
                />
              </label>
            ) : (
              <label className="block text-[11px] text-[#546660] dark:text-[#8F9C98]">
                <span>{t.rasterYearsLabel}</span>
                <input
                  type="text"
                  value={customRasterYearsText}
                  onChange={(e) => setCustomRasterYearsText(e.target.value)}
                  className="mt-1 w-full px-2 py-1 rounded-lg bg-white dark:bg-[#0A0D0E] border border-[#C3CEC9] dark:border-white/15 font-mono text-[10.5px] text-[#14221E] dark:text-[#F3F6F5]"
                />
              </label>
            )}

            {speciesProfile.isPreset && (
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useCog30m}
                  onChange={(e) => setUseCog30m(e.target.checked)}
                  className="rounded accent-[#1E6B47]"
                />
                <span>{t.useCog30m}</span>
              </label>
            )}

            <label className="block text-[11px] text-[#546660] dark:text-[#8F9C98]">
              <span>{t.localLulcTif}</span>
              <input
                type="file"
                accept=".tif,.tiff"
                onChange={(e) => setCustomLulcFile(e.target.files?.[0] ?? null)}
                className="mt-1 block w-full text-[10.5px] file:mr-2 file:py-1 file:px-2 file:rounded-lg file:border-0 file:bg-black/10 dark:file:bg-white/10 file:text-current"
              />
            </label>
            <label className="block text-[11px] text-[#546660] dark:text-[#8F9C98]">
              <span>{t.localFireTif}</span>
              <input
                type="file"
                accept=".tif,.tiff"
                onChange={(e) => setCustomFuegoFile(e.target.files?.[0] ?? null)}
                className="mt-1 block w-full text-[10.5px] file:mr-2 file:py-1 file:px-2 file:rounded-lg file:border-0 file:bg-black/10 dark:file:bg-white/10 file:text-current"
              />
            </label>
            <label className="block text-[11px] text-[#546660] dark:text-[#8F9C98]">
              <span>{t.externalCogUrl}</span>
              <input
                type="url"
                value={externalCogUrl}
                onChange={(e) => setExternalCogUrl(e.target.value)}
                placeholder="https://.../raster_cog.tif"
                className="mt-1 w-full px-2 py-1 rounded-lg bg-white dark:bg-[#0A0D0E] border border-[#C3CEC9] dark:border-white/15 font-mono text-[10.5px] text-[#14221E] dark:text-[#F3F6F5]"
              />
              <span className="text-[10px] opacity-80 block mt-0.5">{t.externalCogHint}</span>
            </label>
          </div>

          <div className="space-y-2 pt-2 border-t border-black/10 dark:border-white/10">
            <div className="text-[11px] font-medium text-[#546660] dark:text-[#8F9C98]">
              {t.customLocalitiesSection}
            </div>
            <label className="inline-flex items-center gap-1.5 px-3 py-2 w-full justify-center text-xs font-medium bg-black/[0.04] dark:bg-white/[0.07] border border-black/10 dark:border-white/12 rounded-xl hover:bg-black/10 dark:hover:bg-white/12 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              {customLocalities
                ? t.csvLoaded.replace('{n}', String(customLocalities.length))
                : t.uploadCustomCsv}
              <input type="file" accept=".csv,.tsv,.txt" onChange={handleCustomCsv} className="hidden" />
            </label>
            {customLocalities && speciesProfile.isPreset && (
              <button
                onClick={() => setCustomLocalities(null)}
                className="w-full text-[11px] text-[#546660] dark:text-[#8F9C98] underline"
              >
                {t.restoreCourseLocs}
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
            {busy ? t.processingWasm : t.applyAndRun}
          </button>
        </div>
      )}

      {/* ================= VISTA 1: MAPA FULL-BLEED + PANELES FLOTANTES ================= */}
      {activeTab === 'map' && (
        <div className="w-full h-full relative">
          <InteractiveMap
            localities={activeLocalities}
            occurrences={occurrences}
            eooAoo={eooAoo}
            biodiversity={biodiversity}
            consensus={consensus}
            idwSurface={idwSurface}
            idwEnabled={idwOptions.enabled}
            onToggleIdw={() => setIdwOptions((prev) => ({ ...prev, enabled: !prev.enabled }))}
            mapbiomas={mapbiomas}
            regionesGeo={regionesGeo}
            isChileContext={isChileContext}
            bufferRadiusM={bufferRadiusM}
            theme={theme}
            regionalScope={regionalScope}
            onRegionalScopeChange={speciesProfile.isPreset ? handleRegionalScopeChange : undefined}
            selectedLocalityCode={selectedLocalityCode}
            onSelectLocality={handleSelectLocalityByCode}
            onOpenLocalityDetail={() => setRightPanelOpen(true)}
            rightPanelOpen={rightPanelOpen}
            className="w-full h-full"
          />

          {/* Buscador pill flotante + botón rápido de especie global */}
          <div className="fixed left-[68px] top-3.5 z-30 w-[296px] sm:w-[356px]">
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1 min-w-0">
                <Search className="w-3.5 h-3.5 text-[#546660] dark:text-[#8F9C98] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onFocus={() => setSearchFocused(true)}
                  onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t.searchPlaceholder}
                  className="w-full pl-9 pr-7 py-2 rounded-full text-xs glass-panel border border-[#D5DDD9] dark:border-white/[0.10] text-[#14221E] dark:text-[#F3F6F5] placeholder:text-[#64746E] dark:placeholder:text-[#7E8C88] focus:outline-none focus:border-[#EA580C]/70"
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
              <button
                onClick={() => setCustomSpeciesOpen(true)}
                title={t.newGlobalSpeciesTooltip}
                aria-label={t.newGlobalSpeciesTooltip}
                className="shrink-0 h-[34px] px-2.5 rounded-full glass-panel border border-[#1E6B47]/40 text-[#1E6B47] dark:text-[#6EE7B7] hover:bg-[#1E6B47] hover:text-white transition-colors inline-flex items-center gap-1 text-[11px] font-medium"
              >
                <Globe className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">+</span>
              </button>
            </div>

            {searchFocused && searchResults.length > 0 && (
              <div className="mt-1.5 rounded-2xl p-1.5 glass-panel border border-[#D5DDD9] dark:border-white/[0.12] shadow-2xl space-y-0.5">
                {searchResults.map((item) => (
                  <button
                    key={`${item.kind}-${item.key}`}
                    onMouseDown={() => {
                      if (item.kind === 'species') {
                        handlePresetSwitch(item.key as PresetSpeciesKey);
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
                      {item.kind === 'species' ? t.speciesBadge : t.siteBadge}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Banner flotante de estado / error */}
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

          {/* Panel analítico izquierdo */}
          <SpeciesOverviewPanel
            profile={speciesProfile}
            onSelectPreset={handlePresetSwitch}
            onOpenCustomSpecies={() => setCustomSpeciesOpen(true)}
            scale={scale}
            onScaleChange={handleScaleSwitch}
            eooAoo={eooAoo}
            biodiversity={biodiversity}
            mapbiomas={mapbiomas}
            consensus={consensus}
            busy={busy}
            onRunAnalysis={() => runFullPipeline()}
            onOpenTab={(tab) => setActiveTab(tab)}
            open={leftPanelOpen}
            onToggleOpen={() => setLeftPanelOpen((o) => !o)}
          />

          {/* Panel inspector derecho */}
          <LocalityDetailCard
            localities={activeLocalities}
            selectedIndex={selectedLocIndex}
            onSelectIndex={setSelectedLocIndex}
            mapbiomas={mapbiomas}
            consensus={consensus}
            bufferRadiusM={bufferRadiusM}
            rceStatus={speciesProfile.statusLabel}
            open={rightPanelOpen}
            onToggleOpen={() => setRightPanelOpen((o) => !o)}
            onOpenTab={(tab) => setActiveTab(tab)}
            onExportGpkg={handleExportGpkg}
            onExportCsv={handleExportThreatCsv}
          />
        </div>
      )}

      {/* ================= VISTAS SECUNDARIAS (se mantiene montada la vista de Genética para no perder popIndices/corridas al ir al mapa) ================= */}
      <div className={activeTab !== 'map' ? 'h-full w-full overflow-y-auto pl-[70px] pr-5 py-5' : 'hidden'}>
          <div className="max-w-[1340px] mx-auto space-y-5">
            <header className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#D5DDD9] dark:border-white/[0.09]">
              <div>
                <div className="text-xl font-light tracking-tight text-[#14221E] dark:text-[#F3F6F5]">
                  {activeTab === 'uicn' && t.tabTitleUicn}
                  {activeTab === 'genetics' && t.tabTitleGenetics}
                  {activeTab === 'mapbiomas' && t.tabTitleThreats}
                  {activeTab === 'methods' && t.tabTitleMethods}
                </div>
                <div className="text-xs text-[#546660] dark:text-[#8F9C98] mt-0.5">
                  {speciesProfile.commonName} (<span className="italic">{speciesProfile.scientificName}</span>) · {speciesProfile.statusLabel} · {statusMsg}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label={t.speciesBadge}
                  value={speciesProfile.isPreset && speciesProfile.presetKey ? speciesProfile.presetKey : '__ACTIVE_CUSTOM__'}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === '__CUSTOM__') setCustomSpeciesOpen(true);
                    else if (v !== '__ACTIVE_CUSTOM__') handlePresetSwitch(v as PresetSpeciesKey);
                  }}
                  className="px-3 py-1.5 text-xs font-medium rounded-xl bg-white dark:bg-[#14181A] border border-[#C3CEC9] dark:border-white/15 text-[#14221E] dark:text-[#F3F6F5]"
                >
                  {!speciesProfile.isPreset && (
                    <option value="__ACTIVE_CUSTOM__">{speciesProfile.commonName}</option>
                  )}
                  <optgroup label={t.presetGroupLabel}>
                    {(Object.keys(SPECIES_CATALOG) as PresetSpeciesKey[]).map((k) => (
                      <option key={k} value={k}>
                        {SPECIES_CATALOG[k].nombreComun}
                      </option>
                    ))}
                  </optgroup>
                  <option value="__CUSTOM__">{t.customSpeciesOption}</option>
                </select>

                <button
                  onClick={() => setCustomSpeciesOpen(true)}
                  title={t.newGlobalSpeciesTooltip}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-xl bg-[#1E6B47]/10 dark:bg-[#1E6B47]/25 border border-[#1E6B47]/35 text-[#1E6B47] dark:text-[#6EE7B7] hover:bg-[#1E6B47] hover:text-white transition-colors"
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>{locale === 'es' ? '+ Global' : '+ Global'}</span>
                </button>

                <button
                  onClick={toggleLocale}
                  className="px-2.5 py-1.5 text-xs font-mono font-semibold rounded-xl bg-white dark:bg-[#14181A] border border-[#C3CEC9] dark:border-white/15 text-[#14221E] dark:text-[#F3F6F5] hover:bg-black/5 dark:hover:bg-white/10"
                >
                  {locale === 'es' ? 'ES / EN' : 'EN / ES'}
                </button>

                <button
                  onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-xl bg-white dark:bg-[#14181A] border border-[#C3CEC9] dark:border-white/15 text-[#14221E] dark:text-[#F3F6F5] hover:bg-black/5 dark:hover:bg-white/10"
                >
                  {theme === 'dark' ? <Sun className="w-3.5 h-3.5 text-[#FDBA74]" /> : <Moon className="w-3.5 h-3.5" />}
                  {theme === 'dark' ? t.lightShort : t.darkShort}
                </button>

                <button
                  onClick={() => setActiveTab('map')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-xl bg-white dark:bg-[#14181A] border border-[#C3CEC9] dark:border-white/15 text-[#14221E] dark:text-[#F3F6F5] hover:bg-black/5 dark:hover:bg-white/10"
                >
                  <MapIcon className="w-3.5 h-3.5 text-[#EA580C]" />
                  {t.backToMap}
                </button>

                <button
                  onClick={handleExportGpkg}
                  disabled={exportingGpkg || !eooAoo}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#1E6B47] rounded-xl hover:bg-[#165337] disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  {exportingGpkg ? t.generatingGpkg : t.exportGpkg}
                </button>
              </div>
            </header>

            {errorMsg && (
              <div className="px-4 py-2.5 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800/60 text-xs text-red-700 dark:text-red-300">
                {errorMsg}
              </div>
            )}

            {/* ================= PESTAÑA 2: UICN Y FLORA ================= */}
            {activeTab === 'uicn' && (
              <div className="space-y-5">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="bg-white dark:bg-[#14181A] border border-[#D5DDD9] dark:border-white/[0.09] rounded-2xl p-5 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-medium text-[#14221E] dark:text-[#F3F6F5]">{t.gbifCardTitle}</h3>
                      {eooAoo && (
                        <button
                          onClick={() => downloadReproducibilityJson(manifestPayload())}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] border border-[#C3CEC9] dark:border-white/15 rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
                        >
                          <Download className="w-3 h-3" /> {t.manifestJsonBtn}
                        </button>
                      )}
                    </div>
                    {gbifReport && eooAoo ? (
                      <>
                        {gbifReport.truncatedByCap && (
                          <div className="px-2.5 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700/60 text-[11px] text-amber-900 dark:text-amber-200">
                            {t.truncationWarn
                              .replace('{total}', gbifReport.apiTotal.toLocaleString(numLocale))
                              .replace('{raw}', gbifReport.rawDownloaded.toLocaleString(numLocale))}
                          </div>
                        )}
                        <dl className="grid grid-cols-2 gap-y-2 font-mono text-[11.5px] text-[#14221E] dark:text-[#DCE4E1]">
                          <dt className="text-[#546660] dark:text-[#8F9C98] font-sans">{t.gbifTaxon}</dt>
                          <dd className="text-right font-sans italic">
                            {gbifReport.scientificName} {gbifReport.taxonKey > 0 ? `(#${gbifReport.taxonKey})` : '(CSV offline)'}
                          </dd>
                          <dt className="text-[#546660] dark:text-[#8F9C98] font-sans">{t.rawVsFinal}</dt>
                          <dd className="text-right">{gbifReport.rawDownloaded} / {gbifReport.finalUniqueCount}</dd>
                          <dt className="text-[#546660] dark:text-[#8F9C98] font-sans">{t.cleaningBreakdown}</dt>
                          <dd className="text-right">
                            {gbifReport.droppedZeroEqual} / {gbifReport.droppedInstitutions} / {gbifReport.droppedUncertainty + gbifReport.droppedMissingUncertainty} / {gbifReport.droppedEnvelope}
                          </dd>
                          <dt className="text-[#546660] dark:text-[#8F9C98] font-sans">{t.noUncVsOutliers}</dt>
                          <dd className="text-right">
                            {gbifReport.validNoUncertainty} / {gbifReport.flaggedOutliers} ({gbifReport.droppedOutliers} filt.)
                          </dd>
                          <dt className="text-[#546660] dark:text-[#8F9C98] font-sans">{t.eooOfficialIucn}</dt>
                          <dd className="text-right font-semibold text-[#14221E] dark:text-white">
                            {eooAoo.eoo_iucn_km2.toLocaleString(numLocale)} km²{eooAoo.eoo_adjusted_to_aoo ? ' (=AOO)' : ''}
                          </dd>
                          <dt className="text-[#546660] dark:text-[#8F9C98] font-sans">{t.eooRegionalTerr}</dt>
                          <dd className="text-right">{eooAoo.eoo_terrestrial_km2.toLocaleString(numLocale)} km²</dd>
                          <dt className="text-[#546660] dark:text-[#8F9C98] font-sans">{t.aooOptVsFixed}</dt>
                          <dd className="text-right font-semibold text-[#14221E] dark:text-white">
                            {eooAoo.aoo_2km_km2} km² ({eooAoo.aoo_2km_cells} vs {eooAoo.aoo_2km_fixed_cells})
                          </dd>
                          <dt className="text-[#546660] dark:text-[#8F9C98] font-sans">{t.locationsVsSubpops}</dt>
                          <dd className="text-right">
                            {eooAoo.n_locations_est} loc. / {eooAoo.n_subpopulations_est} subpob. (r={eooAoo.rapoport_radius_km} km)
                          </dd>
                          <dt className="text-[#546660] dark:text-[#8F9C98] font-sans">{t.prelimCriterionB}</dt>
                          <dd className="text-right font-sans font-semibold text-[#EA580C] dark:text-[#FB923C]">
                            {formatCriterionBPrelim(
                              eooAoo.criterion_b_cat,
                              eooAoo.criterion_b_code,
                              eooAoo.n_locations_est,
                              locale,
                              eooAoo.criterion_b_preliminary
                            )}
                          </dd>
                          {eooAoo.aoo_lit_km2 !== null && (
                            <>
                              <dt className="text-[#546660] dark:text-[#8F9C98] font-sans">{t.aooComplementary1km}</dt>
                              <dd className="text-right">{eooAoo.aoo_lit_km2} km² ({eooAoo.aoo_lit_cells})</dd>
                            </>
                          )}
                        </dl>
                      </>
                    ) : (
                      <p className="text-[#546660] dark:text-[#8F9C98]">{t.pending}</p>
                    )}
                    <div className="pt-2.5 border-t border-[#E5ECE8] dark:border-white/[0.08] text-[11px] text-[#546660] dark:text-[#8F9C98]">
                      {speciesProfile.referenceNote}
                    </div>
                  </div>

                  <div className="bg-white dark:bg-[#14181A] border border-[#D5DDD9] dark:border-white/[0.09] rounded-2xl p-5 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-medium text-[#14221E] dark:text-[#F3F6F5]">{t.floraCardTitle}</h3>
                      {biodiversity && (
                        <button
                          onClick={() =>
                            downloadCsv(
                              biodiversity.cells.map(({ ring_wgs84, ...rest }) => rest),
                              `biodiversidad_hexagonos_${speciesSlug}.csv`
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
                        <dt className="text-[#546660] dark:text-[#8F9C98] font-sans">{t.hexTotals}</dt>
                        <dd className="text-right">
                          {biodiversity.total_hexagons} / {biodiversity.hexagons_with_data} / {biodiversity.hexagons_reliable}
                        </dd>
                        <dt className="text-[#546660] dark:text-[#8F9C98] font-sans">{t.recordsDedupSpecies}</dt>
                        <dd className="text-right">
                          {biodiversity.total_records} (−{biodiversity.dedup_records_removed} dup.) / {biodiversity.total_species}
                        </dd>
                        <dt className="text-[#546660] dark:text-[#8F9C98] font-sans">{t.hillEffective}</dt>
                        <dd className="text-right font-semibold text-[#1E6B47] dark:text-[#6EE7B7]">
                          {biodiversity.mean_hill_q1.toFixed(2)} / {biodiversity.mean_hill_q2.toFixed(2)} spp.
                        </dd>
                        <dt className="text-[#546660] dark:text-[#8F9C98] font-sans">{t.shannonPielou}</dt>
                        <dd className="text-right">
                          {biodiversity.mean_shannon.toFixed(3)} / {biodiversity.mean_pielou.toFixed(3)}
                        </dd>
                        <dt className="text-[#546660] dark:text-[#8F9C98] font-sans">{t.simpsonDiv}</dt>
                        <dd className="text-right">{biodiversity.mean_simpson.toFixed(3)}</dd>
                        <dt className="text-[#546660] dark:text-[#8F9C98] font-sans">{t.chaoJostCov}</dt>
                        <dd className="text-right">{biodiversity.mean_coverage.toFixed(3)}</dd>
                      </dl>
                    ) : (
                      <p className="text-[#546660] dark:text-[#8F9C98]">
                        {sourceMode === 'CSV_ONLY'
                          ? locale === 'es'
                            ? 'Omitido en modo estricto offline (Solo CSV).'
                            : 'Skipped in strict offline mode (CSV only).'
                          : t.pending}
                      </p>
                    )}
                    <div className="pt-2 border-t border-[#E5ECE8] dark:border-white/[0.08] text-[11px] text-[#546660] dark:text-[#8F9C98]">
                      {t.floraNote}
                    </div>
                  </div>
                </div>

                {biodiversity && biodiversity.cells.some((c) => c.n_registros > 0) && (
                  <div className="bg-white dark:bg-[#14181A] border border-[#D5DDD9] dark:border-white/[0.09] rounded-2xl overflow-hidden">
                    <div className="px-4 py-3 bg-[#F2F4F3] dark:bg-white/[0.03] border-b border-[#D5DDD9] dark:border-white/[0.08] text-xs font-medium text-[#14221E] dark:text-[#F3F6F5]">
                      {t.topHexTitle}
                    </div>
                    <div className="overflow-x-auto max-h-80">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead>
                          <tr className="bg-[#F8FAF9] dark:bg-white/[0.02] border-b border-[#E5ECE8] dark:border-white/[0.07] text-[#546660] dark:text-[#8F9C98] font-medium">
                            <th className="px-3 py-2">Hex ID</th>
                            <th className="px-3 py-2 text-right">N</th>
                            <th className="px-3 py-2 text-right">S</th>
                            <th className="px-3 py-2 text-right">H’</th>
                            <th className="px-3 py-2 text-right">q=1</th>
                            <th className="px-3 py-2 text-right">J’</th>
                            <th className="px-3 py-2 text-right">1−D</th>
                            <th className="px-3 py-2 text-right">C</th>
                            <th className="px-3 py-2">{locale === 'es' ? 'Especie dominante' : 'Dominant species'}</th>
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
                                <td className="px-3 py-1.5 text-right">{c.hill_q1.toFixed(2)}</td>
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

            {/* ================= PESTAÑA 3: GENÉTICA BAYESIANA (montada persistentemente para conservar runs/popIndices/diversidad al volver del mapa) ================= */}
            <div className={activeTab === 'genetics' ? '' : 'hidden'}>
              <BayesianPanel
                profile={speciesProfile}
                localities={activeLocalities}
                eooAoo={eooAoo}
                regionesGeo={regionesGeo}
                argentinaGeo={argentinaGeo}
                worldCountriesGeo={worldCountriesGeo}
                isChileContext={isChileContext}
                consensus={consensus}
                idwOptions={idwOptions}
                onIdwOptionsChange={setIdwOptions}
                idwSurface={idwSurface}
                onConsensusChange={handleConsensusUpdate}
                onDiversityChange={setDiversity}
              />
            </div>

            {/* ================= PESTAÑA 4: AMENAZAS Y COBERTURA SATELITAL ================= */}
            {activeTab === 'mapbiomas' && mapbiomas && (
              <div className="space-y-5">
                {mapbiomas.crs_warning && (
                  <div className="px-4 py-3 rounded-2xl bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700/60 text-xs text-amber-900 dark:text-amber-200">
                    {mapbiomas.crs_warning}
                  </div>
                )}

                {mapbiomas.modo === 'SIN_DATOS' ? (
                  <div className="bg-white dark:bg-[#14181A] border border-[#D5DDD9] dark:border-white/[0.09] rounded-2xl p-8 text-center max-w-2xl mx-auto space-y-4">
                    <div className="w-12 h-12 rounded-2xl bg-[#1E6B47]/12 text-[#1E6B47] dark:text-[#6EE7B7] flex items-center justify-center mx-auto">
                      <Layers className="w-6 h-6" />
                    </div>
                    <h3 className="text-base font-medium text-[#14221E] dark:text-[#F3F6F5]">
                      {t.noRasterTitle}
                    </h3>
                    <p className="text-xs text-[#546660] dark:text-[#8F9C98] leading-relaxed">
                      {t.noRasterDesc}
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                      <button
                        onClick={() => setParamsOpen(true)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#1E6B47] rounded-xl hover:bg-[#165337]"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        {t.openParamsBtn}
                      </button>
                      <button
                        onClick={() => setLegendEditorOpen(true)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-black/[0.04] dark:bg-white/[0.07] border border-black/10 dark:border-white/12 rounded-xl hover:bg-black/10 dark:hover:bg-white/12"
                      >
                        <Layers className="w-3.5 h-3.5" />
                        {t.editCustomLegend}
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="bg-white dark:bg-[#14181A] border border-[#D5DDD9] dark:border-white/[0.09] rounded-2xl overflow-hidden">
                      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-[#F2F4F3] dark:bg-white/[0.03] border-b border-[#D5DDD9] dark:border-white/[0.08]">
                        <div>
                          <h3 className="text-sm font-medium text-[#14221E] dark:text-[#F3F6F5]">
                            {t.threatsTitle} ({mapbiomas.anio_inicio}–{mapbiomas.anio_fin}): {speciesProfile.commonName}
                          </h3>
                          <p className="text-xs text-[#546660] dark:text-[#8F9C98]">
                            {mapbiomas.raster_source_label ?? mapbiomas.modo} · {t.nativeForest}: {mapbiomas.bn_tot_ini_ha.toLocaleString(numLocale)} → {mapbiomas.bn_tot_fin_ha.toLocaleString(numLocale)} ha ({mapbiomas.delta_bn_sp >= 0 ? '+' : ''}{mapbiomas.delta_bn_sp.toFixed(1)}%)
                          </p>
                        </div>
                        <button
                          onClick={handleExportThreatCsv}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#14221E] dark:text-[#F3F6F5] bg-white dark:bg-white/[0.06] border border-[#C3CEC9] dark:border-white/15 rounded-lg hover:bg-black/5 dark:hover:bg-white/12"
                        >
                          <Download className="w-3.5 h-3.5" /> CSV
                        </button>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left border-collapse">
                          <thead>
                            <tr className="bg-[#F8FAF9] dark:bg-white/[0.02] border-b border-[#E5ECE8] dark:border-white/[0.07] text-[#546660] dark:text-[#8F9C98] font-medium">
                              <th className="px-3 py-2">{locale === 'es' ? 'Código' : 'Code'}</th>
                              <th className="px-3 py-2">{locale === 'es' ? 'Zona / Comuna' : 'Area / Site'}</th>
                              <th className="px-3 py-2 text-right">{t.nativeForest} (%)</th>
                              <th className="px-3 py-2">30%</th>
                              <th className="px-3 py-2 text-right">{t.annualRateR}</th>
                              <th className="px-3 py-2 text-right">{t.plantations} (%)</th>
                              <th className="px-3 py-2 text-right">→ PF (%)</th>
                              {mapbiomas.fuego_disponible && (
                                <>
                                  <th className="px-3 py-2 text-right">{t.burnedArea} (%)</th>
                                  <th className="px-3 py-2 text-right">{locale === 'es' ? 'Recurr.' : 'Freq.'}</th>
                                  <th className="px-3 py-2 text-right">{locale === 'es' ? 'Últ. año' : 'Last yr'}</th>
                                </>
                              )}
                              {consensus && <th className="px-3 py-2">K</th>}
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
                                    {r.tasa_puyravaud_r !== null ? `${r.tasa_puyravaud_r >= 0 ? '+' : ''}${r.tasa_puyravaud_r.toFixed(2)}` : t.noDataShort}
                                  </td>
                                  <td className="px-3 py-1.5 text-right">{r.pct_pf_fin.toFixed(1)}%</td>
                                  <td className="px-3 py-1.5 text-right">{r.pct_reemplazo_pf.toFixed(1)}%</td>
                                  {mapbiomas.fuego_disponible && (
                                    <>
                                      <td className="px-3 py-1.5 text-right">{r.fuego_pct_quemado !== null ? `${r.fuego_pct_quemado.toFixed(1)}%` : t.noDataShort}</td>
                                      <td className="px-3 py-1.5 text-right">{r.fuego_freq_max ?? t.noDataShort}</td>
                                      <td className="px-3 py-1.5 text-right">{r.fuego_ultimo_anio ?? t.noDataShort}</td>
                                    </>
                                  )}
                                  {consensus && <td className="px-3 py-1.5 font-semibold">{r.cluster_dom ?? t.noDataShort}</td>}
                                </tr>
                              ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    <div className="academic-figure-frame rounded-2xl overflow-hidden shadow-sm">
                      <FigureMapBiomas12A
                        speciesLabel={speciesProfile.commonName}
                        speciesSlug={speciesSlug}
                        diagnostic={mapbiomas}
                      />
                    </div>
                    <div className="academic-figure-frame rounded-2xl overflow-hidden shadow-sm">
                      <FigureMapBiomas12B
                        speciesLabel={speciesProfile.commonName}
                        speciesSlug={speciesSlug}
                        diagnostic={mapbiomas}
                      />
                    </div>
                    <div className="academic-figure-frame rounded-2xl overflow-hidden shadow-sm">
                      <FigureMapBiomas12C
                        speciesLabel={speciesProfile.commonName}
                        speciesSlug={speciesSlug}
                        diagnostic={mapbiomas}
                        eooAoo={eooAoo}
                        regionesGeo={regionesGeo}
                        argentinaGeo={argentinaGeo}
                        worldCountriesGeo={worldCountriesGeo}
                        isChileContext={isChileContext}
                        bufferRadiusM={bufferRadiusM}
                      />
                    </div>
                  </>
                )}
              </div>
            )}

            {/* ================= PESTAÑA 5: METODOLOGÍA Y REFERENCIAS ================= */}
            {activeTab === 'methods' && (
              <div className="bg-white dark:bg-[#14181A] border border-[#D5DDD9] dark:border-white/[0.09] rounded-2xl p-6 space-y-5 max-w-4xl text-sm text-[#14221E] dark:text-[#DCE4E1] leading-relaxed">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-medium text-[#14221E] dark:text-white">{t.tabTitleMethods}</h2>
                    <p className="mt-1.5 text-xs text-[#546660] dark:text-[#8F9C98]">
                      {locale === 'es'
                        ? 'Esta plataforma ejecuta el 100 % del procesamiento científico de manera local en el navegador mediante un motor compilado en Rust/WebAssembly (byc-core) y Web Workers paralelos. Soporta cualquier taxón mundial vía GBIF Backbone o CSV offline, máscaras terrestres globales Natural Earth y perfiles ráster configurables (MapBiomas Chile y LatAm, Hansen GFC 30 m, ESA WorldCover 10 m y LUT personalizada).'
                        : 'This platform runs 100% of scientific processing locally in the browser using a Rust/WebAssembly engine (byc-core) and parallel Web Workers. It supports any global taxon via GBIF Backbone or strict offline CSV, global Natural Earth land clipping, and configurable satellite legend profiles (MapBiomas Chile & LatAm, Hansen GFC 30 m, ESA WorldCover 10 m, and custom 256-byte LUTs).'}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 shrink-0">
                    <button
                      onClick={() => downloadReproducibilityJson(manifestPayload())}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#1E6B47] rounded-xl hover:bg-[#165337]"
                    >
                      <Download className="w-3.5 h-3.5" /> {t.manifestJsonBtn}
                    </button>
                    <button
                      onClick={() =>
                        downloadReproducibilityBibtex(
                          speciesProfile.commonName,
                          Boolean(consensus || diversity),
                          Boolean(mapbiomas && mapbiomas.modo !== 'SIN_DATOS'),
                          legendProfile.id
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#14221E] dark:text-[#F3F6F5] bg-white dark:bg-white/[0.06] border border-[#C3CEC9] dark:border-white/15 rounded-xl hover:bg-black/5 dark:hover:bg-white/12"
                    >
                      <Download className="w-3.5 h-3.5" /> {t.bibtexBtn}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="p-4 rounded-xl border border-[#E5ECE8] dark:border-white/[0.08] bg-[#F8FAF9] dark:bg-white/[0.03] space-y-1.5">
                    <div className="font-semibold text-[#14221E] dark:text-white flex items-center gap-1.5">
                      <Activity className="w-3.5 h-3.5 text-[#1E6B47] dark:text-[#6EE7B7]" />
                      {locale === 'es' ? 'Criterio B (UICN v16), Biodiversidad y Cobertura Global' : 'IUCN v16 Criterion B, Biodiversity & Global Land Cover'}
                    </div>
                    <p>
                      <strong>EOO &amp; AOO (B1/B2):</strong>{' '}
                      {locale === 'es'
                        ? 'Polígono mínimo convexo (MCP) oficial UICN v16 (con regla EOO ≥ AOO), recorte terrestre en proyección LAEA centrada en el taxón (GADM Chile o Natural Earth 1:50m global), grilla AOO 2×2 km optimizada y estimación de localidades (10×10 km) y subpoblaciones (MST / Rapoport).'
                        : 'Official IUCN v16 unclipped MCP (enforcing EOO ≥ AOO), taxon-centered LAEA terrestrial clipping (Chile GADM or global Natural Earth 1:50m), origin-optimized 2×2 km AOO grid, and estimated locations (10×10 km) and subpopulations (MST / Rapoport).'}
                    </p>
                    <p>
                      <strong>{locale === 'es' ? 'Ráster global:' : 'Global rasters:'}</strong>{' '}
                      {locale === 'es'
                        ? 'Tabla LUT de 256 bytes en Rust/WASM (MapBiomas Chile/LatAm, ESA WorldCover 10 m, personalizado) y pipeline continuo Hansen Global Forest Change (treecover2000 + lossyear).'
                        : 'Configurable 256-byte LUT engine in Rust/WASM (MapBiomas Chile/LatAm, ESA WorldCover 10 m, custom) plus continuous Hansen Global Forest Change (treecover2000 + lossyear).'}
                    </p>
                  </div>

                  <div className="p-4 rounded-xl border border-[#E5ECE8] dark:border-white/[0.08] bg-[#F8FAF9] dark:bg-white/[0.03] space-y-1.5">
                    <div className="font-semibold text-[#14221E] dark:text-white flex items-center gap-1.5">
                      <Dna className="w-3.5 h-3.5 text-[#1E6B47] dark:text-[#6EE7B7]" />
                      {locale === 'es' ? 'Inferencia Bayesiana Poblacional' : 'Bayesian Population Genetics'}
                    </div>
                    <p>
                      <strong>Gibbs Sampler (Admixture):</strong>{' '}
                      {locale === 'es'
                        ? 'Implementación nativa en Rust de Pritchard et al. (2000), Falush et al. (2003) y LOCPRIOR (Hubisz et al., 2009), con Fst insesgado de Weir & Cockerham (1984), rarefacción Ar y pruebas HWE.'
                        : 'Native Rust implementation of Pritchard et al. (2000), Falush et al. (2003), and LOCPRIOR (Hubisz et al., 2009), paired with Weir & Cockerham (1984) unbiased Fst, rarefied Ar, and HWE diagnostics.'}
                    </p>
                    <p>
                      <strong>{locale === 'es' ? 'Selección de K y convergencia:' : 'K selection & convergence:'}</strong>{' '}
                      {locale === 'es'
                        ? 'Evanno ΔK (2005), estimadores supervisados de Puechmaille (2016) con diagnóstico explícito de K = 1, Gelman-Rubin R-hat, ESS y detección de multimodalidad tipo pong (Behr et al., 2016).'
                        : 'Evanno ΔK (2005), Puechmaille (2016) supervised estimators with explicit K = 1 testing, Gelman-Rubin R-hat, ESS, and pong-style multimodality clustering (Behr et al., 2016).'}
                    </p>
                  </div>
                </div>

                <div className="space-y-1.5 text-xs">
                  <h3 className="text-sm font-medium text-[#14221E] dark:text-white">
                    {locale === 'es' ? 'Referencias Bibliográficas' : 'Key References'}
                  </h3>
                  <ul className="list-disc pl-5 space-y-1 text-[#546660] dark:text-[#8F9C98]">
                    <li><strong>Andrén, H. (1994).</strong> Effects of habitat fragmentation on birds and mammals in landscapes with different proportions of suitable habitat. <em>Oikos</em>, 71(3), 355–366.</li>
                    <li><strong>Behr, A. A. et al. (2016).</strong> pong: fast analysis and visualization of latent clusters in population genetic data. <em>Bioinformatics</em>, 32(18), 2817–2823.</li>
                    <li><strong>Chao, A., &amp; Jost, L. (2012).</strong> Coverage-based rarefaction and extrapolation: standardizing samples by completeness rather than size. <em>Ecology</em>, 93(12), 2533–2547.</li>
                    <li><strong>Dauby, G. et al. (2017).</strong> ConR: An R package to assist large-scale multispecies preliminary conservation assessments using distribution data. <em>Ecology and Evolution</em>, 7(24), 11292–11303.</li>
                    <li><strong>El Mousadik, A., &amp; Petit, R. J. (1996).</strong> High level of genetic differentiation for allelic richness among populations of the argan tree. <em>Theoretical and Applied Genetics</em>, 92, 832–839.</li>
                    <li><strong>Evanno, G., Regnaut, S., &amp; Goudet, J. (2005).</strong> Detecting the number of clusters of individuals using the software STRUCTURE. <em>Molecular Ecology</em>, 14(8), 2611–2620.</li>
                    <li><strong>Falush, D., Stephens, M., &amp; Pritchard, J. K. (2003).</strong> Inference of population structure using multilocus genotype data: linked loci and correlated allele frequencies. <em>Genetics</em>, 164(4), 1567–1587.</li>
                    <li><strong>Hansen, M. C. et al. (2013).</strong> High-Resolution Global Maps of 21st-Century Forest Cover Change. <em>Science</em>, 342(6160), 850–853.</li>
                    <li><strong>Hubisz, M. J., Falush, D., Stephens, M., &amp; Pritchard, J. K. (2009).</strong> Inferring weak population structure with the assistance of sample group information. <em>Molecular Ecology Resources</em>, 9(5), 1322–1332.</li>
                    <li><strong>IUCN Standards and Petitions Committee (2024).</strong> <em>Guidelines for Using the IUCN Red List Categories and Criteria</em>. Version 16.</li>
                    <li><strong>Janes, J. K. et al. (2017).</strong> The K = 2 conundrum. <em>Molecular Ecology</em>, 26(14), 3594–3602.</li>
                    <li><strong>Moritz, C. (1994).</strong> Defining &lsquo;Evolutionarily Significant Units&rsquo; for conservation. <em>Trends in Ecology &amp; Evolution</em>, 9(10), 373–375.</li>
                    <li><strong>Pritchard, J. K., Stephens, M., &amp; Donnelly, P. (2000).</strong> Inference of population structure using multilocus genotype data. <em>Genetics</em>, 155(2), 945–959.</li>
                    <li><strong>Puechmaille, S. J. (2016).</strong> The program structure does not reliably recover the correct population structure when sampling is uneven. <em>Molecular Ecology Resources</em>, 16(3), 608–627.</li>
                    <li><strong>Puyravaud, J.-P. (2003).</strong> Standardizing the calculation of the annual rate of deforestation. <em>Forest Ecology and Management</em>, 177(1–3), 593–596.</li>
                    <li><strong>Souza, C. M. et al. (2020).</strong> Reconstructing Three Decades of Land Use and Land Cover Changes in Brazilian Biomes with Landsat Archive and Earth Engine. <em>Remote Sensing</em>, 12(17), 2735.</li>
                    <li><strong>Weir, B. S., &amp; Cockerham, C. C. (1984).</strong> Estimating F-statistics for the analysis of population structure. <em>Evolution</em>, 38(6), 1358–1370.</li>
                    <li><strong>Zanaga, D. et al. (2022).</strong> ESA WorldCover 10 m 2021 v200. <em>Zenodo</em>. doi:10.5281/zenodo.7254221.</li>
                    <li><strong>Zizka, A. et al. (2019).</strong> CoordinateCleaner: Standardized cleaning of occurrence records from biological collection databases. <em>Methods in Ecology and Evolution</em>, 10(5), 744–751.</li>
                  </ul>
                </div>

                <div className="pt-3 border-t border-[#E5ECE8] dark:border-white/[0.08] text-xs text-[#546660] dark:text-[#8F9C98]">
                  {locale === 'es'
                    ? 'Desarrollado en la Facultad de Ciencias Forestales, Universidad de Concepción (Biodiversidad y Conservación Biológica, 2026). Dr. Rodrigo Hasbún Zaror y Mauricio Aguirre-Díaz.'
                    : 'Developed at the Faculty of Forest Sciences, Universidad de Concepción (Biodiversity & Conservation Biology, 2026). Dr. Rodrigo Hasbún Zaror & Mauricio Aguirre-Díaz.'}
                </div>
              </div>
            )}
          </div>
        </div>
    </div>
  );
}
