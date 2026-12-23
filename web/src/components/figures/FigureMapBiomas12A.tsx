import React, { useMemo, useRef } from 'react';
import { Download } from 'lucide-react';
import type { MapBiomasDiagnostic } from '../../types/models';
import { MAPBIOMAS_COLORS } from '../../lib/speciesConfig';
import { downloadSvgAsPng300Dpi, downloadSvgElement } from '../../lib/exportUtils';
import { useI18n } from '../../lib/i18n';

interface Props {
  speciesLabel: string;
  speciesSlug: string;
  diagnostic: MapBiomasDiagnostic;
}

const STACK_KEYS: { key: keyof typeof MAPBIOMAS_COLORS; field: keyof MapBiomasDiagnostic['localidades'][0]; darkText: boolean }[] = [
  { key: 'bn', field: 'pct_bn_fin', darkText: false },
  { key: 'pf', field: 'pct_pf_fin', darkText: false },
  { key: 'mat', field: 'pct_matorral_fin', darkText: true },
  { key: 'agro', field: 'pct_agro_fin', darkText: true },
  { key: 'infra', field: 'pct_infra_fin', darkText: false },
  { key: 'otras', field: 'pct_otras_fin', darkText: true },
];

export const FigureMapBiomas12A: React.FC<Props> = ({ speciesLabel, speciesSlug, diagnostic }) => {
  const { locale, t, numLocale } = useI18n();
  const svgRef = useRef<SVGSVGElement>(null);
  const groupLabels: Record<keyof typeof MAPBIOMAS_COLORS, string> = {
    bn: t.grpBn,
    pf: t.grpPf,
    mat: t.grpMat,
    agro: t.grpAgro,
    infra: t.grpInfra,
    otras: t.grpOtras,
  };
  const locsOrd = useMemo(
    () => [...diagnostic.localidades].sort((a, b) => b.lat - a.lat),
    [diagnostic.localidades]
  );

  const W = 1360;
  const H = 610;

  // Panel a: Barras 100% apiladas (izq)
  const aX = 165, aY = 44, aW = 500, aH = 475;
  // Panel b: Trayectoria 1999-2024 (arriba derecha)
  const bX = 835, bY = 44, bW = 490, bH = 210;
  // Panel c: Destino pérdida BN (abajo derecha)
  const cX = 835, cY = 328, cW = 490, cH = 191;

  const anios = diagnostic.serie_anios;
  const aMin = anios[0] ?? 1999;
  const aMax = anios[anios.length - 1] ?? 2024;
  const bSeries = [
    { key: 'bn' as const, label: groupLabels.bn, lw: 2.2, vals: diagnostic.serie_ha.bn.map((v) => v / 1000) },
    { key: 'pf' as const, label: groupLabels.pf, lw: 2.2, vals: diagnostic.serie_ha.pf.map((v) => v / 1000) },
    { key: 'mat' as const, label: groupLabels.mat, lw: 1.5, vals: diagnostic.serie_ha.mat.map((v) => v / 1000) },
    { key: 'agro' as const, label: groupLabels.agro, lw: 1.5, vals: diagnostic.serie_ha.agro.map((v) => v / 1000) },
  ];
  const yMaxData = Math.max(1, ...bSeries.flatMap((s) => s.vals));
  const yMaxPlot = yMaxData * 1.48;

  const xOfYear = (yr: number) => bX + ((yr - aMin) / Math.max(1, aMax - aMin)) * bW;
  const yOfKha = (v: number) => bY + bH - (v / yMaxPlot) * bH;

  // Ticks de año adaptativos a cualquier rango temporal global (evitando solapamientos en bordes como 1999/2000)
  const yearTicks = useMemo(() => {
    const span = Math.max(1, aMax - aMin);
    const step = span <= 5 ? 1 : span <= 15 ? 3 : span <= 30 ? 5 : 10;
    const minEdgeGap = step * 0.45;
    const ticks: number[] = [];
    const start = Math.ceil(aMin / step) * step;
    for (let y = start; y <= aMax; y += step) {
      if (y !== aMin && y - aMin < minEdgeGap) continue;
      if (y !== aMax && aMax - y < minEdgeGap) continue;
      ticks.push(y);
    }
    if (!ticks.includes(aMin)) ticks.unshift(aMin);
    if (!ticks.includes(aMax)) ticks.push(aMax);
    return Array.from(new Set(ticks)).slice(0, 7);
  }, [aMin, aMax]);

  const trPlot = diagnostic.transiciones_bn.filter((t) => t.ha > 0);
  const trTot = trPlot.reduce((s, t) => s + t.ha, 0) || 1;
  const trMaxKha = Math.max(0.1, ...trPlot.map((t) => t.ha / 1000));
  const cXmax = trMaxKha * 1.44;

  const rStr = diagnostic.r_bn_sp !== null
    ? `${diagnostic.r_bn_sp >= 0 ? '+' : ''}${diagnostic.r_bn_sp.toFixed(2)}`
    : 's/d';

  return (
    <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-slate-50 border-b border-slate-200">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            {t.fig12ATitle} ({diagnostic.anio_inicio}–{diagnostic.anio_fin}, {speciesLabel})
          </h3>
          <p className="text-xs text-slate-500">
            {locale === 'es' ? 'Fuente' : 'Source'}: {diagnostic.raster_source_label ?? diagnostic.modo}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => downloadSvgElement(svgRef.current, `figura_paisaje_${speciesSlug}.svg`)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" /> SVG
          </button>
          <button
            onClick={() => downloadSvgAsPng300Dpi(svgRef.current, `figura_paisaje_${speciesSlug}.png`)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-white bg-[#0f766e] rounded hover:bg-[#115e59]"
          >
            <Download className="w-3.5 h-3.5" /> PNG 300 dpi
          </button>
        </div>
      </div>

      <div className="p-3 overflow-x-auto">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className="w-full h-auto max-w-[1360px] mx-auto block"
          style={{ fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif' }}
        >
          <rect x={0} y={0} width={W} height={H} fill="#ffffff" />

          {/* ================= PANEL A ================= */}
          <text x={aX - 138} y={24} fontSize={15} fontWeight={700} fill="#0f172a">a</text>
          <text x={aX} y={24} fontSize={12.5} fontWeight={500} fill="#1e293b">
            {t.fig12APanelA} ({diagnostic.anio_fin})
          </text>

          {[0, 20, 40, 60, 80, 100].map((tk) => {
            const tx = aX + (tk / 100) * aW;
            return (
              <g key={`ag-${tk}`}>
                <line x1={tx} y1={aY} x2={tx} y2={aY + aH} stroke="#cbd5e1" strokeDasharray="2,3" strokeWidth={0.7} />
                <line x1={tx} y1={aY + aH} x2={tx} y2={aY + aH + 4} stroke="#1e293b" strokeWidth={0.8} />
                <text x={tx} y={aY + aH + 16} textAnchor="middle" fontSize={10} fill="#334155">{tk}</text>
              </g>
            );
          })}

          {locsOrd.map((loc, idx) => {
            const slot = aH / Math.max(1, locsOrd.length);
            const barH = Math.min(34, slot * 0.68);
            const y = aY + idx * slot + (slot - barH) / 2;
            let leftPct = 0;
            return (
              <g key={loc.codigo}>
                <text x={aX - 8} y={y + barH / 2 + 3.5} textAnchor="end" fontSize={10.2} fill="#0f172a">
                  {loc.codigo} ({loc.comuna})
                </text>
                {STACK_KEYS.map(({ key, field, darkText }) => {
                  const val = Number(loc[field] ?? 0);
                  const w = (val / 100) * aW;
                  const x = aX + (leftPct / 100) * aW;
                  leftPct += val;
                  if (val <= 0.05) return null;
                  return (
                    <g key={key}>
                      <rect x={x} y={y} width={w} height={barH} fill={MAPBIOMAS_COLORS[key]} stroke="#ffffff" strokeWidth={0.7} />
                      {val >= 11 && (
                        <text
                          x={x + w / 2}
                          y={y + barH / 2 + 3.5}
                          textAnchor="middle"
                          fontSize={9.2}
                          fill={darkText ? '#1e293b' : '#ffffff'}
                        >
                          {Math.round(val)}%
                        </text>
                      )}
                    </g>
                  );
                })}
              </g>
            );
          })}

          <line x1={aX} y1={aY} x2={aX} y2={aY + aH} stroke="#1e293b" strokeWidth={0.9} />
          <line x1={aX} y1={aY + aH} x2={aX + aW} y2={aY + aH} stroke="#1e293b" strokeWidth={0.9} />
          <text x={aX + aW / 2} y={aY + aH + 34} textAnchor="middle" fontSize={11} fill="#0f172a">
            {locale === 'es' ? `Cobertura y uso del suelo en ${diagnostic.anio_fin} (%)` : `Land cover & land use in ${diagnostic.anio_fin} (%)`}
          </text>

          {/* Leyenda inferior Panel A */}
          <g transform={`translate(${aX - 10}, ${H - 36})`}>
            {STACK_KEYS.map(({ key }, i) => {
              const col = i % 3;
              const row = Math.floor(i / 3);
              return (
                <g key={key} transform={`translate(${col * 182}, ${row * 18})`}>
                  <rect x={0} y={-8} width={13} height={9} fill={MAPBIOMAS_COLORS[key]} />
                  <text x={18} y={0} fontSize={9.8} fill="#1e293b">{groupLabels[key]}</text>
                </g>
              );
            })}
          </g>

          {/* ================= PANEL B ================= */}
          <text x={bX - 48} y={24} fontSize={15} fontWeight={700} fill="#0f172a">b</text>
          <text x={bX} y={24} fontSize={12.5} fontWeight={500} fill="#1e293b">
            {t.fig12APanelB} ({aMin}–{aMax})
          </text>

          {[0, 0.25, 0.5, 0.75, 1].map((f, i) => {
            const val = yMaxPlot * f;
            const y = yOfKha(val);
            return (
              <g key={`by-${i}`}>
                <line x1={bX} y1={y} x2={bX + bW} y2={y} stroke="#cbd5e1" strokeDasharray="2,3" strokeWidth={0.7} />
                <text x={bX - 6} y={y + 3.5} textAnchor="end" fontSize={9.5} fill="#334155">
                  {val >= 10 ? Math.round(val) : val.toFixed(1)}
                </text>
              </g>
            );
          })}
          {yearTicks.map((yr) => {
            const x = xOfYear(Math.min(aMax, Math.max(aMin, yr)));
            return (
              <g key={`bx-${yr}`}>
                <line x1={x} y1={bY + bH} x2={x} y2={bY + bH + 4} stroke="#1e293b" strokeWidth={0.8} />
                <text x={x} y={bY + bH + 15} textAnchor="middle" fontSize={9.5} fill="#334155">{yr}</text>
              </g>
            );
          })}

          {bSeries.map((s) => {
            const pts = anios.map((yr, i) => `${xOfYear(yr).toFixed(1)},${yOfKha(s.vals[i] ?? 0).toFixed(1)}`).join(' ');
            return (
              <g key={s.key}>
                <polyline fill="none" stroke={MAPBIOMAS_COLORS[s.key]} strokeWidth={s.lw} points={pts} />
                {anios.length <= 10 &&
                  anios.map((yr, i) => (
                    <circle key={yr} cx={xOfYear(yr)} cy={yOfKha(s.vals[i] ?? 0)} r={3.2} fill={MAPBIOMAS_COLORS[s.key]} />
                  ))}
              </g>
            );
          })}

          <line x1={bX} y1={bY} x2={bX} y2={bY + bH} stroke="#1e293b" strokeWidth={0.9} />
          <line x1={bX} y1={bY + bH} x2={bX + bW} y2={bY + bH} stroke="#1e293b" strokeWidth={0.9} />
          <text x={bX - 42} y={bY + bH / 2} transform={`rotate(-90 ${bX - 42} ${bY + bH / 2})`} textAnchor="middle" fontSize={10.5} fill="#0f172a">
            {locale === 'es' ? 'Superficie (miles ha)' : 'Area (thousand ha)'}
          </text>
          <text x={bX + bW / 2} y={bY + bH + 31} textAnchor="middle" fontSize={10.5} fill="#0f172a">
            {locale === 'es' ? 'Año' : 'Year'}
          </text>

          {/* Resumen numérico y leyenda arriba de las curvas */}
          <text x={bX + 8} y={bY + 14} fontSize={9.8} fill="#0f172a">
            {groupLabels.bn}: {(diagnostic.bn_tot_ini_ha / 1000).toFixed(1)} → {(diagnostic.bn_tot_fin_ha / 1000).toFixed(1)} {locale === 'es' ? 'mil ha' : 'k ha'} ({diagnostic.delta_bn_sp >= 0 ? '+' : ''}{diagnostic.delta_bn_sp.toFixed(1)}%, r = {rStr} {locale === 'es' ? '%/año' : '%/yr'})
          </text>
          <g transform={`translate(${bX + 10}, ${bY + 32})`}>
            {bSeries.map((s, i) => {
              const col = i % 2;
              const row = Math.floor(i / 2);
              return (
                <g key={s.key} transform={`translate(${col * 190}, ${row * 16})`}>
                  <line x1={0} y1={-3} x2={16} y2={-3} stroke={MAPBIOMAS_COLORS[s.key]} strokeWidth={2.0} />
                  <circle cx={8} cy={-3} r={2.5} fill={MAPBIOMAS_COLORS[s.key]} />
                  <text x={22} y={0} fontSize={9.4} fill="#1e293b">{s.label}</text>
                </g>
              );
            })}
          </g>

          {/* ================= PANEL C ================= */}
          <text x={cX - 48} y={cY - 12} fontSize={15} fontWeight={700} fill="#0f172a">c</text>
          <text x={cX} y={cY - 12} fontSize={12.5} fontWeight={500} fill="#1e293b">
            {t.fig12APanelC} ({diagnostic.anio_inicio}–{diagnostic.anio_fin})
          </text>

          {[0, 0.25, 0.5, 0.75, 1].map((f, i) => {
            const v = cXmax * f;
            const x = cX + f * cW;
            return (
              <g key={`cx-${i}`}>
                <line x1={x} y1={cY} x2={x} y2={cY + cH} stroke="#cbd5e1" strokeDasharray="2,3" strokeWidth={0.7} />
                <line x1={x} y1={cY + cH} x2={x} y2={cY + cH + 4} stroke="#1e293b" strokeWidth={0.8} />
                <text x={x} y={cY + cH + 15} textAnchor="middle" fontSize={9.5} fill="#334155">{v.toFixed(1)}</text>
              </g>
            );
          })}

          {trPlot.map((t, idx) => {
            const slot = cH / Math.max(1, trPlot.length);
            const barH = Math.min(28, slot * 0.62);
            const y = cY + idx * slot + (slot - barH) / 2;
            const w = ((t.ha / 1000) / cXmax) * cW;
            const pct = (t.ha / trTot) * 100;
            return (
              <g key={t.destino}>
                <text x={cX - 8} y={y + barH / 2 + 3.5} textAnchor="end" fontSize={10} fill="#0f172a">
                  {t.destino}
                </text>
                <rect x={cX} y={y} width={Math.max(1, w)} height={barH} fill={t.color} stroke="#1e293b" strokeWidth={0.6} />
                <text x={cX + w + 7} y={y + barH / 2 + 3.5} fontSize={9.6} fill="#0f172a">
                  {Math.round(t.ha).toLocaleString(numLocale)} ha ({pct.toFixed(1)}%)
                </text>
              </g>
            );
          })}

          <line x1={cX} y1={cY} x2={cX} y2={cY + cH} stroke="#1e293b" strokeWidth={0.9} />
          <line x1={cX} y1={cY + cH} x2={cX + cW} y2={cY + cH} stroke="#1e293b" strokeWidth={0.9} />
          <text x={cX + cW / 2} y={cY + cH + 33} textAnchor="middle" fontSize={10.5} fill="#0f172a">
            {locale === 'es'
              ? `Hábitat nativo convertido entre ${diagnostic.anio_inicio} y ${diagnostic.anio_fin} (miles ha)`
              : `Native habitat converted between ${diagnostic.anio_inicio} and ${diagnostic.anio_fin} (thousand ha)`}
          </text>
        </svg>
      </div>
    </div>
  );
};
