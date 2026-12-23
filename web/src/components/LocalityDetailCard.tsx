import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Download,
  Dna,
  FileSpreadsheet,
  Flame,
  MapPin,
  X,
} from 'lucide-react';
import type {
  ConsensusResult,
  LocalityPoint,
  LocalityThreatRow,
  MapBiomasDiagnostic,
  PopConsensusRow,
} from '../types/models';
import { CLUSTER_PALETTE } from '../lib/speciesConfig';
import { useI18n } from '../lib/i18n';

interface Props {
  localities: LocalityPoint[];
  selectedIndex: number;
  onSelectIndex: (idx: number) => void;
  mapbiomas: MapBiomasDiagnostic | null;
  consensus: ConsensusResult | null;
  bufferRadiusM: number;
  rceStatus: string;
  open: boolean;
  onToggleOpen: () => void;
  onOpenTab: (tab: 'mapbiomas' | 'genetics' | 'uicn') => void;
  onExportGpkg: () => void;
  onExportCsv: () => void;
}

const CoverageProfileSvg: React.FC<{ threat: LocalityThreatRow | null; hasData: boolean }> = ({ threat, hasData }) => {
  const bn = hasData ? threat?.pct_bn_fin ?? 45 : 33;
  const pf = hasData ? threat?.pct_pf_fin ?? 25 : 33;
  const mat = hasData ? (threat?.pct_matorral_fin ?? 15) + (threat?.pct_agro_fin ?? 10) : 34;
  const tot = Math.max(1, bn + pf + mat);
  const totalH = 92;
  const hBn = Math.max(10, (bn / tot) * totalH);
  const hPf = Math.max(8, (pf / tot) * totalH);
  const hMat = Math.max(8, totalH - hBn - hPf);
  const fuego = hasData ? threat?.fuego_pct_quemado ?? 0 : 0;

  return (
    <svg width="78" height="122" viewBox="0 0 78 122" fill="none" className="shrink-0">
      <line x1="39" y1="4" x2="39" y2="118" stroke="#FFFFFF" strokeOpacity="0.45" strokeWidth="1" />
      <ellipse cx="39" cy="14" rx="22" ry="5" stroke="#FFFFFF" strokeOpacity="0.65" strokeWidth="1" />
      <line x1="25" y1="9" x2="53" y2="9" stroke="#FFFFFF" strokeOpacity="0.35" strokeWidth="0.9" />
      <rect
        x="17"
        y="16"
        width="44"
        height={hBn}
        stroke="#FFFFFF"
        strokeOpacity={hasData ? 0.88 : 0.35}
        strokeWidth="1.1"
        fill="#FFFFFF"
        fillOpacity={hasData ? 0.14 : 0.04}
      />
      <line x1="17" y1="16" x2="39" y2={16 + hBn} stroke="#FFFFFF" strokeOpacity="0.3" strokeWidth="0.8" />
      <line x1="61" y1="16" x2="39" y2={16 + hBn} stroke="#FFFFFF" strokeOpacity="0.3" strokeWidth="0.8" />
      <rect
        x="17"
        y={16 + hBn}
        width="44"
        height={hPf}
        stroke="#FFFFFF"
        strokeOpacity={hasData ? 0.68 : 0.3}
        strokeWidth="1"
        fill="none"
      />
      <line
        x1="17"
        y1={16 + hBn + hPf / 2}
        x2="61"
        y2={16 + hBn + hPf / 2}
        stroke="#FFFFFF"
        strokeOpacity="0.28"
        strokeDasharray="3 2"
        strokeWidth="0.8"
      />
      <rect
        x="17"
        y={16 + hBn + hPf}
        width="44"
        height={hMat}
        stroke="#FFFFFF"
        strokeOpacity={hasData ? 0.45 : 0.25}
        strokeWidth="0.9"
        fill="#000000"
        fillOpacity="0.15"
      />
      {fuego > 0.5 && (
        <g>
          <line
            x1="66"
            y1="16"
            x2="66"
            y2={16 + Math.min(totalH, (fuego / 100) * totalH)}
            stroke="#FDBA74"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <circle cx="66" cy="16" r="2.2" fill="#F97316" />
        </g>
      )}
      <ellipse cx="39" cy={16 + totalH} rx="22" ry="4.5" stroke="#FFFFFF" strokeOpacity="0.55" strokeWidth="1" />
    </svg>
  );
};

const AncestryDiagramSvg: React.FC<{ pop: PopConsensusRow; k: number }> = ({ pop, k }) => {
  const cx = 39;
  const cy = 58;
  const rOuter = 30;
  const rInner = 16;
  const tot = pop.q.reduce((a, b) => a + b, 0) || 1;
  let ang = -Math.PI / 2;

  return (
    <svg width="78" height="122" viewBox="0 0 78 122" fill="none" className="shrink-0">
      <circle cx={cx} cy={cy} r={rOuter + 5} stroke="#FFFFFF" strokeOpacity="0.22" strokeDasharray="2 3" strokeWidth="0.9" />
      <line x1={cx} y1="14" x2={cx} y2="104" stroke="#FFFFFF" strokeOpacity="0.22" strokeWidth="0.8" />
      <line x1="6" y1={cy} x2="72" y2={cy} stroke="#FFFFFF" strokeOpacity="0.22" strokeWidth="0.8" />
      {pop.q.map((val, idx) => {
        const frac = val / tot;
        if (frac < 0.005) return null;
        const next = ang + Math.PI * 2 * frac;
        const x1 = cx + rOuter * Math.cos(ang);
        const y1 = cy + rOuter * Math.sin(ang);
        const x2 = cx + rOuter * Math.cos(next);
        const y2 = cy + rOuter * Math.sin(next);
        const ix1 = cx + rInner * Math.cos(next);
        const iy1 = cy + rInner * Math.sin(next);
        const ix2 = cx + rInner * Math.cos(ang);
        const iy2 = cy + rInner * Math.sin(ang);
        const la = frac > 0.5 ? 1 : 0;
        const color = CLUSTER_PALETTE[idx % CLUSTER_PALETTE.length];
        const path =
          frac >= 0.995
            ? ''
            : `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${rOuter} ${rOuter} 0 ${la} 1 ${x2.toFixed(1)} ${y2.toFixed(1)} L ${ix1.toFixed(1)} ${iy1.toFixed(1)} A ${rInner} ${rInner} 0 ${la} 0 ${ix2.toFixed(1)} ${iy2.toFixed(1)} Z`;
        ang = next;
        return frac >= 0.995 ? (
          <circle
            key={idx}
            cx={cx}
            cy={cy}
            r={(rOuter + rInner) / 2}
            stroke={color}
            strokeWidth={rOuter - rInner}
            strokeOpacity="0.88"
          />
        ) : (
          <path key={idx} d={path} fill={color} fillOpacity="0.82" stroke="#FFFFFF" strokeWidth="0.9" />
        );
      })}
      <circle cx={cx} cy={cy} r={rInner} stroke="#FFFFFF" strokeOpacity="0.7" strokeWidth="1" fill="#0E3D28" />
      <text x={cx} y={cy + 3.5} textAnchor="middle" fill="#FFFFFF" fontSize="9.5" fontFamily="IBM Plex Mono" fontWeight="600">
        K={k}
      </text>
      <text x={cx} y="114" textAnchor="middle" fill="#FFFFFF" fillOpacity="0.7" fontSize="8" fontFamily="IBM Plex Mono">
        Qmax {pop.q_max.toFixed(2)}
      </text>
    </svg>
  );
};

export const LocalityDetailCard: React.FC<Props> = ({
  localities,
  selectedIndex,
  onSelectIndex,
  mapbiomas,
  consensus,
  bufferRadiusM,
  rceStatus,
  open,
  onToggleOpen,
  onOpenTab,
  onExportGpkg,
  onExportCsv,
}) => {
  const { locale, t } = useI18n();
  const [actionsOpen, setActionsOpen] = useState(false);
  const [diagramMode, setDiagramMode] = useState<'coverage' | 'ancestry'>('coverage');

  useEffect(() => {
    if (consensus) setDiagramMode('ancestry');
    else setDiagramMode('coverage');
  }, [consensus]);

  const loc = localities[selectedIndex] ?? localities[0] ?? null;
  if (!loc) return null;

  const hasThreatData = Boolean(mapbiomas && mapbiomas.modo !== 'SIN_DATOS');
  const threat =
    mapbiomas?.localidades.find((l) => l.codigo.toUpperCase() === loc.codigo.toUpperCase()) ?? null;
  const popCons =
    consensus?.populations.find((p) => p.pop_name.toUpperCase() === loc.codigo.toUpperCase()) ??
    consensus?.populations[selectedIndex] ??
    null;

  const activeDiagram = diagramMode === 'ancestry' && popCons && consensus ? 'ancestry' : 'coverage';

  const handlePrev = () => {
    const next = (selectedIndex - 1 + localities.length) % localities.length;
    onSelectIndex(next);
  };
  const handleNext = () => {
    const next = (selectedIndex + 1) % localities.length;
    onSelectIndex(next);
  };

  const formattedCoords = `${Math.abs(loc.lat).toFixed(4)}°${loc.lat < 0 ? 'S' : 'N'}, ${Math.abs(loc.lon).toFixed(4)}°${loc.lon < 0 ? (locale === 'es' ? 'O' : 'W') : 'E'}`;
  const localizeScaleLabel = (raw?: string | null) => {
    if (!raw) return '';
    if (locale === 'es') return raw;
    return raw.replace(/^Ráster\b/, 'Raster').replace(/\bComunal\b/, 'Municipal');
  };
  const localizeDriverLabel = (raw?: string | null) => {
    if (!raw) return t.noDataShort;
    if (locale === 'es') return raw;
    const map: Record<string, string> = {
      'Plantaciones forestales': 'Forest plantations',
      'Matorral / Degradación': 'Shrubland / Degradation',
      'Agropecuario': 'Agriculture / Pasture',
      'Urbano / Infraestructura': 'Urban / Infrastructure',
      'Sin conversión relevante': 'No major conversion',
    };
    return map[raw] ?? raw;
  };
  const locHeaderSub =
    threat && threat.comuna && threat.region
      ? `${threat.comuna}, ${threat.region}`
      : threat?.comuna || loc.referencia || 'Global';

  const mixLabel = popCons
    ? popCons.admixture_code === 'PURE'
      ? t.pureState
      : popCons.admixture_code === 'ADMIXED'
        ? t.admixedState
        : popCons.estado_mezcla
    : '';

  if (!open) {
    return (
      <div className="fixed right-4 bottom-4 z-20">
        <button
          onClick={onToggleOpen}
          className="emerald-card text-white px-4 py-2.5 rounded-full text-xs font-medium border border-white/15 flex items-center gap-2"
        >
          <MapPin className="w-3.5 h-3.5 text-[#86EFAC]" />
          {loc.codigo} ({selectedIndex + 1}/{localities.length})
        </button>
      </div>
    );
  }

  return (
    <aside className="fixed right-4 top-4 bottom-4 z-30 w-[336px] max-w-[calc(100vw-2rem)] rounded-[24px] emerald-card border border-white/[0.16] text-white flex flex-col overflow-hidden">
      <div className="p-5 pb-4 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2 text-[11.5px] text-white/80">
          <div className="flex items-center gap-1.5 min-w-0">
            <MapPin className="w-3.5 h-3.5 shrink-0 text-[#86EFAC]" />
            <span className="truncate">{locHeaderSub}</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => onOpenTab('mapbiomas')}
              title={t.viewThreats}
              className="w-6 h-6 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
            >
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={onToggleOpen}
              title={t.cancel}
              className="w-6 h-6 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-[24px] leading-[1.08] font-light tracking-[-0.02em] text-white truncate">
              {loc.referencia}
            </h2>
            <div className="text-[17px] font-light font-mono text-white/85 mt-0.5 truncate">
              {loc.codigo}
            </div>
          </div>

          <div className="flex flex-col items-end gap-1.5 shrink-0">
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10px] font-medium bg-white/12 text-white/95">
              {rceStatus.split(' ')[0]}
              <span className="w-1.5 h-1.5 rounded-sm bg-[#60A5FA]" />
            </span>
            {hasThreatData && threat && threat.umbral_30_code !== 'NO_DATA' && (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10px] font-medium bg-white/12 text-white/95">
                {threat.pct_bn_fin < 30 ? t.below30Short : t.above30Short}
                <span
                  className={`w-1.5 h-1.5 rounded-sm ${
                    threat.pct_bn_fin < 30 ? 'bg-[#FB923C]' : 'bg-[#4ADE80]'
                  }`}
                />
              </span>
            )}
            {hasThreatData && threat?.fuego_ultimo_anio && (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10px] font-medium bg-white/12 text-white/95">
                {locale === 'es' ? 'Fuego' : 'Fire'} {threat.fuego_ultimo_anio}
                <span className="w-1.5 h-1.5 rounded-sm bg-[#F97316]" />
              </span>
            )}
          </div>
        </div>

        {/* Grilla 2x2 */}
        <div className="grid grid-cols-2 gap-x-4 gap-y-3 pt-1">
          <div>
            <div className="text-[10.5px] text-white/65">
              {t.nativeForest} {hasThreatData ? mapbiomas?.anio_fin : ''}
            </div>
            <div className="text-[20px] font-light font-mono tabular-nums mt-0.5">
              {hasThreatData && threat ? `${threat.pct_bn_fin.toFixed(1)}%` : t.noDataShort}
            </div>
          </div>
          <div>
            <div className="text-[10.5px] text-white/65">{t.plantations}</div>
            <div className="text-[20px] font-light font-mono tabular-nums mt-0.5">
              {hasThreatData && threat ? `${threat.pct_pf_fin.toFixed(1)}%` : t.noDataShort}
            </div>
          </div>
          <div>
            <div className="text-[10.5px] text-white/65">{t.annualRateR}</div>
            <div className="text-[20px] font-light font-mono tabular-nums mt-0.5">
              {hasThreatData && threat && threat.tasa_puyravaud_r !== null
                ? `${threat.tasa_puyravaud_r >= 0 ? '+' : ''}${threat.tasa_puyravaud_r.toFixed(2)}`
                : t.noDataShort}
              <span className="text-[10px] text-white/60 ml-1">
                {locale === 'es' ? '%/a' : '%/yr'}
              </span>
            </div>
          </div>
          <div className="flex flex-col justify-end relative">
            <button
              onClick={() => setActionsOpen((o) => !o)}
              className="w-full py-2 px-3 rounded-full bg-white/14 hover:bg-white/22 border border-white/15 text-[11.5px] font-medium flex items-center justify-between transition-colors"
            >
              <span>{t.actions}</span>
              {actionsOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>

            {actionsOpen && (
              <div className="absolute right-0 top-11 z-40 w-52 rounded-2xl p-1.5 bg-[#102E20] border border-white/15 shadow-2xl text-[11.5px] space-y-0.5">
                <button
                  onClick={() => {
                    setActionsOpen(false);
                    onOpenTab('mapbiomas');
                  }}
                  className="w-full px-2.5 py-2 rounded-xl hover:bg-white/12 flex items-center gap-2 text-left"
                >
                  <Flame className="w-3.5 h-3.5 text-[#FDBA74]" />
                  {t.viewThreats}
                </button>
                <button
                  onClick={() => {
                    setActionsOpen(false);
                    onOpenTab('genetics');
                  }}
                  className="w-full px-2.5 py-2 rounded-xl hover:bg-white/12 flex items-center gap-2 text-left"
                >
                  <Dna className="w-3.5 h-3.5 text-[#86EFAC]" />
                  {t.openGenetics}
                </button>
                <button
                  onClick={() => {
                    setActionsOpen(false);
                    onExportCsv();
                  }}
                  className="w-full px-2.5 py-2 rounded-xl hover:bg-white/12 flex items-center gap-2 text-left"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-white/80" />
                  {t.exportThreatsCsv}
                </button>
                <button
                  onClick={() => {
                    setActionsOpen(false);
                    onExportGpkg();
                  }}
                  className="w-full px-2.5 py-2 rounded-xl hover:bg-white/12 flex items-center gap-2 text-left"
                >
                  <Download className="w-3.5 h-3.5 text-white/80" />
                  {t.exportGpkg}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Sub-panel inferior */}
      <div className="flex-1 min-h-0 mx-3 mb-3 rounded-[18px] bg-black/20 border border-white/10 p-4 flex flex-col justify-between overflow-y-auto">
        <div>
          <div className="flex items-start justify-between gap-2 mb-3">
            <div>
              <div className="text-[14px] font-normal text-white leading-snug">
                {activeDiagram === 'ancestry'
                  ? `${t.bayesianAncestry} (K=${consensus?.k})`
                  : `${t.landscapeProfile} (${(bufferRadiusM / 1000).toFixed(1)} km)`}
              </div>
              <div className="text-[11px] text-white/65 mt-0.5">
                {activeDiagram === 'ancestry'
                  ? `CLUMPP ${consensus?.clumpp_similarity.toFixed(3)} · ${mixLabel}`
                  : hasThreatData
                    ? localizeScaleLabel(threat?.escala_lulc ?? mapbiomas?.raster_source_label)
                    : t.noRasterTitle}
              </div>
            </div>

            {consensus && popCons && (
              <div className="flex items-center bg-black/25 rounded-full p-0.5 border border-white/10 text-[9.5px] shrink-0">
                <button
                  onClick={() => setDiagramMode('coverage')}
                  className={`px-2 py-0.5 rounded-full transition-colors ${
                    activeDiagram === 'coverage' ? 'bg-white/20 text-white font-medium' : 'text-white/60'
                  }`}
                >
                  {t.tabUse}
                </button>
                <button
                  onClick={() => setDiagramMode('ancestry')}
                  className={`px-2 py-0.5 rounded-full transition-colors ${
                    activeDiagram === 'ancestry' ? 'bg-white/20 text-white font-medium' : 'text-white/60'
                  }`}
                >
                  {t.tabGen}
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="space-y-3 min-w-0 flex-1">
              {activeDiagram === 'ancestry' && popCons ? (
                <>
                  <div>
                    <div className="text-[10.5px] text-white/65">{t.dominantCluster}</div>
                    <div className="text-[19px] font-light font-mono mt-0.5">
                      K{popCons.cluster_dom}{' '}
                      <span className="text-[11px] text-white/70">({(popCons.q_max * 100).toFixed(0)}%)</span>
                    </div>
                  </div>
                  <div>
                    <div className="text-[10.5px] text-white/65">{t.individualsEntropy}</div>
                    <div className="text-[18px] font-light font-mono mt-0.5">
                      {popCons.n_ind}{' '}
                      <span className="text-[11px] text-white/70">· {popCons.entropy_q.toFixed(2)}</span>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <div className="text-[10.5px] text-white/65">{t.burnedArea}</div>
                    <div className="text-[19px] font-light font-mono mt-0.5">
                      {hasThreatData && threat?.fuego_pct_quemado !== null && threat?.fuego_pct_quemado !== undefined
                        ? `${threat.fuego_pct_quemado.toFixed(1)}%`
                        : t.noDataShort}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10.5px] text-white/65">{t.replacementBnPf}</div>
                    <div className="text-[19px] font-light font-mono mt-0.5">
                      {hasThreatData && threat ? `${threat.pct_reemplazo_pf.toFixed(1)}%` : t.noDataShort}
                    </div>
                  </div>
                </>
              )}
            </div>

            {activeDiagram === 'ancestry' && popCons && consensus ? (
              <AncestryDiagramSvg pop={popCons} k={consensus.k} />
            ) : (
              <CoverageProfileSvg threat={threat} hasData={hasThreatData} />
            )}
          </div>

          <dl className="mt-3 pt-3 border-t border-white/10 space-y-1.5 text-[11px]">
            <div className="flex justify-between gap-2">
              <dt className="text-white/60">{t.coordinatesLabel}</dt>
              <dd className="font-mono text-white/95">{formattedCoords}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-white/60">{t.mainDriver}</dt>
              <dd className="text-white/95 text-right truncate max-w-[165px]">
                {hasThreatData ? localizeDriverLabel(threat?.vector_perdida_dom) : t.noDataShort}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-white/60">{t.fireRecurrence}</dt>
              <dd className="font-mono text-white/95">
                {hasThreatData && threat?.fuego_freq_max
                  ? `${threat.fuego_freq_max} ${t.events}`
                  : t.noFireRecord}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-white/60">{t.subcriterionB}</dt>
              <dd className="text-[#86EFAC] font-medium text-right">
                {!hasThreatData
                  ? t.noDataShort
                  : mapbiomas?.subcriterio_b_b_iii.toLowerCase().includes('respaldado')
                    ? t.supported
                    : t.evaluated}
              </dd>
            </div>
          </dl>
        </div>

        <div className="mt-4 pt-2 flex items-center justify-between">
          <span className="text-[11px] font-mono text-white/65">
            {t.siteCounter} {selectedIndex + 1} / {localities.length}
          </span>
          <div className="inline-flex items-center gap-1 rounded-full bg-white/10 border border-white/15 p-1">
            <button
              onClick={handlePrev}
              className="w-7 h-7 rounded-full hover:bg-white/15 flex items-center justify-center transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={handleNext}
              className="w-7 h-7 rounded-full hover:bg-white/15 flex items-center justify-center transition-colors"
            >
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
};
