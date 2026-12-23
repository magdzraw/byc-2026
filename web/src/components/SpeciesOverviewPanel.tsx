import React, { useMemo } from 'react';
import { ArrowUpRight, ChevronDown, Globe, MapPin, Play, X } from 'lucide-react';
import type {
  ActiveSpeciesProfile,
  BiodiversityResult,
  ConsensusResult,
  EooAooResult,
  EvaluationScale,
  MapBiomasDiagnostic,
  PresetSpeciesKey,
} from '../types/models';
import { SPECIES_CATALOG } from '../lib/speciesConfig';
import { useI18n } from '../lib/i18n';

interface Props {
  profile: ActiveSpeciesProfile;
  onSelectPreset: (sp: PresetSpeciesKey) => void;
  onOpenCustomSpecies: () => void;
  scale: EvaluationScale;
  onScaleChange: (sc: EvaluationScale) => void;
  eooAoo: EooAooResult | null;
  biodiversity: BiodiversityResult | null;
  mapbiomas: MapBiomasDiagnostic | null;
  consensus: ConsensusResult | null;
  busy: boolean;
  onRunAnalysis: () => void;
  onOpenTab: (tab: 'uicn' | 'mapbiomas' | 'genetics') => void;
  open: boolean;
  onToggleOpen: () => void;
}

const SteppedBarsSvg: React.FC<{ values: number[] }> = ({ values }) => {
  const bars = useMemo(() => {
    if (!values || values.length === 0) return [0.35, 0.42, 0.52, 0.62, 0.72, 0.84, 1.0];
    const step = Math.max(1, Math.floor(values.length / 8));
    const sampled: number[] = [];
    for (let i = 0; i < values.length; i += step) sampled.push(values[i]);
    const slice = sampled.slice(-8);
    const minV = Math.min(...slice);
    const maxV = Math.max(...slice);
    const span = Math.max(1e-6, maxV - minV);
    return slice.map((v) => 0.25 + 0.75 * ((v - minV) / span));
  }, [values]);

  return (
    <svg viewBox="0 0 116 32" className="w-full h-7 mt-2.5 overflow-visible">
      <defs>
        <linearGradient id="bycBarGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.92" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0.30" />
        </linearGradient>
      </defs>
      {bars.map((h, i) => {
        const bh = Math.max(4, h * 26);
        const x = i * 14.5;
        const opacity = 0.28 + (i / Math.max(1, bars.length - 1)) * 0.72;
        return (
          <rect
            key={i}
            x={x}
            y={30 - bh}
            width="10"
            height={bh}
            rx="1.8"
            fill="url(#bycBarGrad)"
            opacity={opacity}
          />
        );
      })}
    </svg>
  );
};

const DottedTrendSvg: React.FC<{ values: number[]; negative?: boolean }> = ({ values, negative }) => {
  const pts = useMemo(() => {
    if (!values || values.length === 0) return [0.2, 0.25, 0.3, 0.4, 0.5, 0.58, 0.68, 0.78, 0.9];
    const step = Math.max(1, Math.floor(values.length / 10));
    const sampled: number[] = [];
    for (let i = 0; i < values.length; i += step) sampled.push(values[i]);
    const slice = sampled.slice(-10);
    const minV = Math.min(...slice);
    const maxV = Math.max(...slice);
    const span = Math.max(1e-6, maxV - minV);
    return slice.map((v) => (v - minV) / span);
  }, [values]);

  return (
    <svg viewBox="0 0 116 32" className="w-full h-7 mt-2.5 overflow-visible">
      {pts.map((v, i) => {
        const cx = 4 + i * (108 / Math.max(1, pts.length - 1));
        const cy = 26 - v * 20;
        const r = 1.4 + (i / Math.max(1, pts.length - 1)) * 1.4;
        const isLast = i === pts.length - 1;
        return (
          <circle
            key={i}
            cx={cx}
            cy={cy}
            r={r}
            fill={isLast && negative ? '#F97316' : 'currentColor'}
            opacity={0.28 + (i / Math.max(1, pts.length - 1)) * 0.72}
          />
        );
      })}
    </svg>
  );
};

const TicksGaugeSvg: React.FC<{ ratio: number }> = ({ ratio }) => {
  const total = 30;
  const clamped = Math.max(0, Math.min(1, ratio));
  const hotCount = Math.round(clamped * total);
  const hotStart = total - hotCount;

  return (
    <svg viewBox="0 0 264 26" className="w-full h-6 mt-2">
      {Array.from({ length: total }).map((_, i) => {
        const x = i * 8.8;
        const h = 11 + (i / (total - 1)) * 13;
        const isHot = i >= hotStart && hotCount > 0;
        return (
          <rect
            key={i}
            x={x}
            y={25 - h}
            width="3.2"
            height={h}
            rx="1.2"
            fill={isHot ? '#F97316' : 'currentColor'}
            opacity={isHot ? 0.95 : 0.18 + (i / total) * 0.42}
          />
        );
      })}
    </svg>
  );
};

export const SpeciesOverviewPanel: React.FC<Props> = ({
  profile,
  onSelectPreset,
  onOpenCustomSpecies,
  scale,
  onScaleChange,
  eooAoo,
  biodiversity,
  mapbiomas,
  consensus,
  busy,
  onRunAnalysis,
  onOpenTab,
  open,
  onToggleOpen,
}) => {
  const { locale, t, numLocale } = useI18n();
  const hasThreatData = Boolean(mapbiomas && mapbiomas.modo !== 'SIN_DATOS');

  const riskRatio = useMemo(() => {
    if (!hasThreatData || !mapbiomas || mapbiomas.localidades.length === 0) return 0;
    if (mapbiomas.n_loc_bajo_umbral30 > 0) {
      return mapbiomas.n_loc_bajo_umbral30 / mapbiomas.localidades.length;
    }
    return mapbiomas.n_loc_perdida_bn / mapbiomas.localidades.length;
  }, [mapbiomas, hasThreatData]);

  const covPct = Math.min(100, Math.round((biodiversity?.mean_coverage ?? 0) * 100));
  const ringCircumference = 2 * Math.PI * 8;
  const ringOffset = ringCircumference * (1 - covPct / 100);

  if (!open) {
    return (
      <div className="fixed left-[68px] top-16 z-20">
        <button
          onClick={onToggleOpen}
          className="px-3.5 py-2 rounded-full text-xs font-medium glass-panel border border-[#D5DDD9] dark:border-white/[0.12] text-[#14221E] dark:text-[#F3F6F5] flex items-center gap-2 hover:border-[#EA580C]/60"
        >
          <span className="w-2 h-2 rounded-full bg-[#F97316]" />
          {profile.commonName} · {t.summaryPill}
        </button>
      </div>
    );
  }

  return (
    <section className="fixed left-[68px] top-[62px] bottom-4 z-20 w-[308px] flex flex-col pointer-events-none">
      {/* Título editorial ligero */}
      <div className="pointer-events-auto mb-3 pr-2">
        <h1 className="text-[24px] leading-[1.12] font-light tracking-[-0.02em] text-[#14221E] dark:text-[#F3F6F5]">
          {profile.isPreset ? t.overviewBrandTitle : t.overviewBrandTitleGlobal}
        </h1>
        <div className="text-[19px] leading-[1.15] font-light tracking-[-0.015em] text-[#546660] dark:text-[#98A6A1] truncate">
          {t.overviewDiagnostic} {profile.commonName}
        </div>
      </div>

      {/* Tarjeta analítica principal */}
      <div className="pointer-events-auto flex-1 max-h-[600px] overflow-y-auto rounded-[22px] p-4 glass-panel border border-[#D5DDD9] dark:border-white/[0.10] flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-[#546660] dark:text-[#98A6A1] truncate">
            {scale === 'RCE_CHILE' && profile.isPreset ? t.rceChileLabel : t.iucnGlobalLabel} · {mapbiomas?.modo ?? 'WASM'}
          </span>
          <div className="flex items-center gap-1">
            <button
              onClick={() => onOpenTab('mapbiomas')}
              title={t.viewThreats}
              className="w-6 h-6 rounded-lg flex items-center justify-center bg-black/[0.04] dark:bg-white/[0.07] text-[#14221E] dark:text-[#F3F6F5] hover:bg-black/10 dark:hover:bg-white/15"
            >
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={onToggleOpen}
              title={t.cancel}
              className="w-6 h-6 rounded-lg flex items-center justify-center bg-black/[0.04] dark:bg-white/[0.07] text-[#14221E] dark:text-[#F3F6F5] hover:bg-black/10 dark:hover:bg-white/15"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Selector de especie focal + acceso rápido a especie global */}
        <div className="rounded-2xl p-3.5 bg-black/[0.025] dark:bg-white/[0.03] border border-black/[0.06] dark:border-white/[0.07] space-y-3">
          <div>
            <div className="relative">
              <select
                aria-label={t.speciesBadge}
                value={profile.isPreset && profile.presetKey ? profile.presetKey : '__ACTIVE_CUSTOM__'}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === '__CUSTOM__') {
                    onOpenCustomSpecies();
                  } else if (v !== '__ACTIVE_CUSTOM__') {
                    onSelectPreset(v as PresetSpeciesKey);
                  }
                }}
                className="w-full appearance-none bg-transparent pr-7 text-[16px] font-normal tracking-tight text-[#14221E] dark:text-[#F3F6F5] cursor-pointer focus:outline-none"
              >
                {!profile.isPreset && (
                  <option value="__ACTIVE_CUSTOM__" className="bg-white dark:bg-[#14181A]">
                    {profile.commonName} ({profile.scientificName})
                  </option>
                )}
                <optgroup label={t.presetGroupLabel} className="bg-white dark:bg-[#14181A]">
                  {(Object.keys(SPECIES_CATALOG) as PresetSpeciesKey[]).map((k) => (
                    <option key={k} value={k} className="bg-white dark:bg-[#14181A] text-[#14221E] dark:text-[#F3F6F5]">
                      {SPECIES_CATALOG[k].nombreComun} ({SPECIES_CATALOG[k].nombreCientifico})
                    </option>
                  ))}
                </optgroup>
                <option value="__CUSTOM__" className="bg-white dark:bg-[#14181A] text-[#1E6B47] font-semibold">
                  {t.customSpeciesOption}
                </option>
              </select>
              <ChevronDown className="pointer-events-none w-4 h-4 text-[#64746E] dark:text-[#8F9C98] absolute right-0.5 top-1/2 -translate-y-1/2" />
            </div>
            <div className="text-[12px] italic text-[#546660] dark:text-[#8F9C98] mt-0.5 truncate">
              {profile.scientificName}{profile.family ? ` · ${profile.family}` : ''}
            </div>
          </div>

          {/* Pills de escala, estado y botón global */}
          <div className="flex flex-wrap items-center gap-1.5">
            {profile.isPreset ? (
              <button
                onClick={() => onScaleChange(scale === 'RCE_CHILE' ? 'UICN_GLOBAL' : 'RCE_CHILE')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10.5px] font-medium bg-black/[0.04] dark:bg-white/[0.06] border border-black/[0.08] dark:border-white/[0.10] text-[#14221E] dark:text-[#D9E2DF] hover:border-[#EA580C]/50"
              >
                <MapPin className="w-3 h-3 text-[#EA580C]" />
                {scale === 'RCE_CHILE' ? 'Chile (RCE)' : 'Global (UICN)'}
              </button>
            ) : (
              <button
                onClick={onOpenCustomSpecies}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10.5px] font-medium bg-[#1E6B47]/15 border border-[#1E6B47]/30 text-[#1E6B47] dark:text-[#6EE7B7]"
              >
                <Globe className="w-3 h-3" />
                {profile.countries.length > 0 ? profile.countries.join(', ') : 'Global'}
              </button>
            )}
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10.5px] font-medium bg-black/[0.04] dark:bg-white/[0.06] border border-black/[0.08] dark:border-white/[0.10] text-[#14221E] dark:text-[#D9E2DF]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#34D399]" />
              {eooAoo?.criterion_b_cat && !profile.isPreset
                ? `${eooAoo.criterion_b_cat} (B)`
                : profile.statusLabel.split(' ')[0]}
            </span>
            {consensus && (
              <button
                onClick={() => onOpenTab('genetics')}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10.5px] font-mono font-medium bg-[#1E6B47]/20 text-[#1E6B47] dark:text-[#6EE7B7] border border-[#1E6B47]/30"
              >
                K={consensus.k}
              </button>
            )}
            <button
              onClick={onOpenCustomSpecies}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-medium bg-black/[0.04] dark:bg-white/[0.06] border border-black/[0.08] dark:border-white/[0.10] text-[#546660] dark:text-[#98A6A1] hover:text-[#1E6B47] dark:hover:text-[#6EE7B7]"
              title={t.customSpeciesModalTitle}
            >
              + {locale === 'es' ? 'Otra' : 'Any'}
            </button>
          </div>

          {/* Dos columnas superiores: EOO + Tasa r */}
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div>
              <div className="text-[10.5px] text-[#546660] dark:text-[#8F9C98]">
                {scale === 'UICN_GLOBAL' ? t.eooIucnMcp : t.eooTerrestrial}
              </div>
              <div className="flex items-baseline gap-1 mt-0.5">
                <span className="text-[19px] font-light font-mono tabular-nums text-[#14221E] dark:text-[#F3F6F5]">
                  {eooAoo
                    ? Math.round(
                        scale === 'UICN_GLOBAL' ? eooAoo.eoo_iucn_km2 : eooAoo.eoo_terrestrial_km2
                      ).toLocaleString(numLocale)
                    : 'n/a'}
                </span>
                <span className="text-[10px] text-[#546660] dark:text-[#8F9C98]">km²</span>
              </div>
              <div className="text-[#14221E] dark:text-[#F3F6F5]">
                <SteppedBarsSvg values={hasThreatData ? mapbiomas?.serie_ha.bn ?? [] : []} />
              </div>
            </div>

            <div>
              <div className="text-[10.5px] text-[#546660] dark:text-[#8F9C98]">{t.nativeRateR}</div>
              <div className="flex items-baseline gap-1 mt-0.5">
                <span
                  className={`text-[19px] font-light font-mono tabular-nums ${
                    (mapbiomas?.r_bn_sp ?? 0) < 0
                      ? 'text-[#EA580C] dark:text-[#FB923C]'
                      : 'text-[#1E6B47] dark:text-[#6EE7B7]'
                  }`}
                >
                  {hasThreatData && mapbiomas && mapbiomas.r_bn_sp !== null
                    ? `${mapbiomas.r_bn_sp >= 0 ? '+' : ''}${mapbiomas.r_bn_sp.toFixed(2)}`
                    : t.noDataShort}
                </span>
                <span className="text-[10px] text-[#546660] dark:text-[#8F9C98]">
                  {locale === 'es' ? '%/a' : '%/yr'}
                </span>
              </div>
              <div className="text-[#14221E] dark:text-[#F3F6F5]">
                <DottedTrendSvg
                  values={hasThreatData ? mapbiomas?.serie_ha.pf ?? [] : []}
                  negative={(mapbiomas?.r_bn_sp ?? 0) < 0}
                />
              </div>
            </div>
          </div>

          {/* Medidor umbral 30 % */}
          <div className="pt-2 border-t border-black/[0.07] dark:border-white/[0.07]">
            <div className="flex items-baseline justify-between">
              <span className="text-[10.5px] text-[#546660] dark:text-[#8F9C98]">{t.sitesBelow30}</span>
              <span className="text-[10px] font-mono text-[#546660] dark:text-[#8F9C98]">
                {hasThreatData && mapbiomas
                  ? `Δ ${mapbiomas.delta_bn_sp >= 0 ? '+' : ''}${mapbiomas.delta_bn_sp.toFixed(1)}%`
                  : 'Andrén (1994)'}
              </span>
            </div>
            <div className="flex items-baseline gap-1.5 mt-0.5">
              <span className="text-[20px] font-light font-mono tabular-nums text-[#14221E] dark:text-[#F3F6F5]">
                {hasThreatData && mapbiomas ? `${mapbiomas.n_loc_bajo_umbral30}` : t.noDataShort}
              </span>
              <span className="text-[11px] text-[#546660] dark:text-[#8F9C98]">
                {hasThreatData && mapbiomas
                  ? t.ofLocalities.replace('{n}', String(mapbiomas.localidades.length))
                  : t.pending}
              </span>
            </div>
            <div className="text-[#14221E] dark:text-[#F3F6F5]">
              <TicksGaugeSvg ratio={riskRatio} />
            </div>
          </div>

          {/* Sub-tarjetas inferiores: AOO + Flora */}
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              onClick={() => onOpenTab('uicn')}
              className="text-left rounded-xl p-2.5 bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.06] dark:border-white/[0.07] hover:border-[#EA580C]/40 transition-colors"
            >
              <div className="flex items-center gap-1.5 text-[10px] text-[#546660] dark:text-[#8F9C98]">
                <span className="w-2 h-2 rounded-[2px] border border-current" />
                {t.aooLabel}
              </div>
              <div className="text-[19px] font-light font-mono tabular-nums text-[#14221E] dark:text-[#F3F6F5] mt-1">
                {eooAoo ? `${eooAoo.aoo_2km_km2.toFixed(0)}` : t.noDataShort}
                <span className="text-[10px] text-[#546660] dark:text-[#8F9C98] ml-1">km²</span>
              </div>
            </button>

            <button
              onClick={() => onOpenTab('uicn')}
              className="text-left rounded-xl p-2.5 bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.06] dark:border-white/[0.07] hover:border-[#1E6B47]/60 transition-colors"
            >
              <div className="flex items-center gap-1.5 text-[10px] text-[#546660] dark:text-[#8F9C98]">
                <svg width="16" height="16" viewBox="0 0 20 20" className="-rotate-90 shrink-0">
                  <circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2.2" />
                  <circle
                    cx="10"
                    cy="10"
                    r="8"
                    fill="none"
                    stroke="#34D399"
                    strokeWidth="2.2"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                    strokeLinecap="round"
                  />
                </svg>
                {t.floraLabel}
              </div>
              <div className="text-[19px] font-light font-mono tabular-nums text-[#14221E] dark:text-[#F3F6F5] mt-1">
                {biodiversity ? biodiversity.mean_shannon.toFixed(2) : t.noDataShort}
                <span className="text-[10px] text-[#546660] dark:text-[#8F9C98] ml-1">
                  {biodiversity ? `C ${covPct}%` : ''}
                </span>
              </div>
            </button>
          </div>
        </div>

        <button
          onClick={onRunAnalysis}
          disabled={busy}
          className="w-full py-2 px-3 rounded-xl text-xs font-medium bg-[#1E6B47] hover:bg-[#165337] text-white flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
        >
          <Play className="w-3.5 h-3.5" />
          {busy ? t.processingWasm : t.updateAnalysis}
        </button>
      </div>
    </section>
  );
};
