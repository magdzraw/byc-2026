import React, { useMemo, useRef } from 'react';
import { Download } from 'lucide-react';
import type { MapBiomasDiagnostic } from '../../types/models';
import { CLUSTER_PALETTE } from '../../lib/speciesConfig';
import { downloadSvgAsPng300Dpi, downloadSvgElement } from '../../lib/exportUtils';
import { useI18n } from '../../lib/i18n';

interface Props {
  speciesLabel: string;
  speciesSlug: string;
  diagnostic: MapBiomasDiagnostic;
}

function ylOrBrColor(t: number): string {
  const stops = [
    [255, 255, 229],
    [254, 217, 142],
    [254, 153, 41],
    [217, 95, 14],
    [153, 52, 4],
    [102, 37, 6],
  ];
  const cl = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const i0 = Math.floor(cl);
  const i1 = Math.min(stops.length - 1, i0 + 1);
  const f = cl - i0;
  const r = Math.round(stops[i0][0] + (stops[i1][0] - stops[i0][0]) * f);
  const g = Math.round(stops[i0][1] + (stops[i1][1] - stops[i0][1]) * f);
  const b = Math.round(stops[i0][2] + (stops[i1][2] - stops[i0][2]) * f);
  return `rgb(${r},${g},${b})`;
}

function formatRate(v: number): string {
  const clean = Math.abs(v) < 0.005 ? 0 : v;
  if (Math.abs(clean) < 0.005) return '0.00';
  return `${clean > 0 ? '+' : ''}${clean.toFixed(2)}`;
}

export const FigureMapBiomas12B: React.FC<Props> = ({ speciesLabel, speciesSlug, diagnostic }) => {
  const { locale, t } = useI18n();
  const svgRef = useRef<SVGSVGElement>(null);
  const hasStruct = diagnostic.clusters_exposure.length > 0;
  const hasFuego = diagnostic.fuego_disponible && diagnostic.localidades.some((l) => l.fuego_pct_quemado !== null);

  const W = 1380;
  const H = 610;

  // Panel a: Dispersión bivariada (izq)
  const pX = 72, pY = 44, pW = 470, pH = 440;

  // Panel b: 3 small multiples alineados (der)
  const smY = 44, smH = 440;
  const sm1X = 745, sm1W = 180;
  const sm2X = 955, sm2W = 180;
  const sm3X = 1165, sm3W = 180;

  const scatter = useMemo(() => {
    const pts = diagnostic.localidades.map((l) => ({
      codigo: l.codigo,
      x: l.pct_bn_fin,
      y: l.tasa_puyravaud_r ?? 0,
      pf: l.pct_pf_fin,
      fuego: l.fuego_pct_quemado ?? 0,
      cluster: l.cluster_dom ?? '',
    }));

    const maxFuego = Math.max(0, ...pts.map((p) => p.fuego));
    const maxRef = hasFuego ? (maxFuego <= 30 ? 30 : 100) : 100;
    const levels = hasFuego ? (maxRef === 30 ? [0, 10, 25] : [0, 25, 50, 80]) : [0, 25, 50, 75];
    const radiusOf = (val: number) => 5.0 + 11.5 * Math.sqrt(Math.max(0, Math.min(val, maxRef)) / maxRef);
    const maxPf = Math.max(50, ...pts.map((p) => p.pf));

    const xMin = -3, xMax = 103;
    const ys = pts.map((p) => p.y);
    const spanY = Math.max(1.2, Math.max(...ys) - Math.min(...ys));
    const yPad = Math.max(0.35, spanY * 0.2);
    let yMin = Math.min(-0.35, Math.min(...ys) - yPad);
    const yMax = Math.max(0.35, Math.max(...ys) + yPad);

    // Evaluar las 4 esquinas candidatas para la leyenda de tamaños
    const boxes: Record<string, [number, number, number, number]> = {
      'lower right': [0.70, 0.02, 0.99, 0.34],
      'upper right': [0.70, 0.66, 0.99, 0.98],
      'lower left': [0.01, 0.02, 0.28, 0.34],
      'upper left': [0.01, 0.66, 0.28, 0.98],
    };

    const evalBestCorner = (y0: number, y1: number) => {
      let bestKey = 'upper right';
      let bestBox = boxes[bestKey];
      let bestDist = -1;
      for (const [k, bx] of Object.entries(boxes)) {
        let minD = 1;
        for (const pt of pts) {
          const nx = (pt.x - xMin) / (xMax - xMin);
          const ny = (pt.y - y0) / (y1 - y0);
          const dx = Math.max(0, Math.max(bx[0] - nx, nx - bx[2]));
          const dy = Math.max(0, Math.max(bx[1] - ny, ny - bx[3]));
          minD = Math.min(minD, Math.hypot(dx, dy));
        }
        if (minD > bestDist) {
          bestDist = minD;
          bestKey = k;
          bestBox = bx;
        }
      }
      return { bestKey, bestBox, bestDist };
    };

    let corner = evalBestCorner(yMin, yMax);
    if (corner.bestDist < 0.08) {
      yMin -= 0.25 * (yMax - yMin);
      corner = evalBestCorner(yMin, yMax);
    }

    const rngX = xMax - xMin;
    const rngY = yMax - yMin;

    // Repulsión antisolapamiento para códigos respetando la caja de leyenda
    const lx = pts.map((p) => p.x + (p.x > 80 ? -rngX * 0.05 : rngX * 0.035));
    const ly = pts.map((p) => p.y + (p.y > yMax - rngY * 0.14 ? -rngY * 0.045 : rngY * 0.045));
    const [bx0, by0, bx1, by1] = [
      xMin + corner.bestBox[0] * rngX,
      yMin + corner.bestBox[1] * rngY,
      xMin + corner.bestBox[2] * rngX,
      yMin + corner.bestBox[3] * rngY,
    ];
    const dxMin = rngX * 0.09;
    const dyMin = rngY * 0.075;

    for (let it = 0; it < 90; it++) {
      for (let i = 0; i < pts.length; i++) {
        for (let j = 0; j < pts.length; j++) {
          let rx = (lx[i] - pts[j].x) / rngX;
          let ry = (ly[i] - pts[j].y) / rngY;
          let d = Math.hypot(rx, ry);
          if (d < 0.058) {
            if (d < 1e-4) { rx = 0.04; ry = 0.04; d = 0.056; }
            lx[i] += (rx / d) * rngX * 0.012;
            ly[i] += (ry / d) * rngY * 0.012;
          }
        }
        for (let i2 = i + 1; i2 < pts.length; i2++) {
          const ddx = lx[i2] - lx[i];
          const ddy = ly[i2] - ly[i];
          if (Math.abs(ddx) < dxMin && Math.abs(ddy) < dyMin) {
            const py = (dyMin - Math.abs(ddy)) * 0.35 * (ddy >= 0 ? 1 : -1);
            const px = (dxMin - Math.abs(ddx)) * 0.2 * (ddx >= 0 ? 1 : -1);
            ly[i] -= py; ly[i2] += py;
            lx[i] -= px; lx[i2] += px;
          }
        }
        if (lx[i] >= bx0 - rngX * 0.04 && lx[i] <= bx1 + rngX * 0.04 && ly[i] >= by0 - rngY * 0.03 && ly[i] <= by1 + rngY * 0.03) {
          lx[i] = corner.bestBox[0] > 0.5 ? bx0 - rngX * 0.055 : bx1 + rngX * 0.055;
        }
        lx[i] = Math.min(xMax - rngX * 0.06, Math.max(xMin + rngX * 0.05, lx[i]));
        ly[i] = Math.min(yMax - rngY * 0.08, Math.max(yMin + rngY * 0.06, ly[i]));
      }
    }

    // Posición óptima para etiqueta "r = 0"
    const dLeft = Math.min(...pts.map((p) => Math.hypot((p.x - 5) / rngX, p.y / rngY)));
    const dRight = Math.min(...pts.map((p) => Math.hypot((p.x - 95) / rngX, p.y / rngY)));

    const sx = (x: number) => pX + ((x - xMin) / rngX) * pW;
    const sy = (y: number) => pY + pH - ((y - yMin) / rngY) * pH;

    return {
      pts, lx, ly, xMin, xMax, yMin, yMax, rngX, rngY, sx, sy,
      maxRef, levels, radiusOf, maxPf, corner, r0OnLeft: dLeft > dRight,
    };
  }, [diagnostic, hasFuego]);

  // Datos para small multiples (Panel b)
  const smData = useMemo(() => {
    if (hasStruct) {
      return diagnostic.clusters_exposure.map((c) => ({
        label1: c.cluster,
        label2: `(${c.localidades_dom})`,
        v1: c.tasa_r_bn_pond,
        col1: c.color,
        v2: c.pct_plantaciones_pond,
        v3: hasFuego ? (c.fuego_pct_quemado_pond ?? 0) : c.pct_bn_2024_pond,
      }));
    }
    return [...diagnostic.localidades]
      .sort((a, b) => b.lat - a.lat)
      .map((l) => {
        const r = l.tasa_puyravaud_r ?? 0;
        return {
          label1: `${l.codigo} (${l.comuna})`,
          label2: '',
          v1: r,
          col1: r < 0 ? '#B2182B' : '#1F8D49',
          v2: l.pct_pf_fin,
          v3: hasFuego ? (l.fuego_pct_quemado ?? 0) : l.pct_bn_fin,
        };
      });
  }, [diagnostic, hasStruct, hasFuego]);

  const rVals = smData.map((d) => d.v1);
  const rMin = Math.min(-0.2, ...rVals);
  const rMax = Math.max(0.2, ...rVals);
  const rSpan = Math.max(0.8, rMax - rMin);
  const rLimMin = rMin < 0 ? rMin - rSpan * 0.44 : -rSpan * 0.14;
  const rLimMax = rMax > 0 ? rMax + rSpan * 0.44 : rSpan * 0.18;
  const xSm1 = (v: number) => sm1X + ((v - rLimMin) / (rLimMax - rLimMin)) * sm1W;

  const m2Max = Math.max(15, ...smData.map((d) => d.v2)) * 1.4;
  const m3Raw = Math.max(15, ...smData.map((d) => d.v3));
  const m3Max = m3Raw > 75 ? Math.min(134, m3Raw * 1.4) : m3Raw * 1.4;

  // Coordenadas caja de leyenda de tamaños
  const legW = 114, legH = 22 + scatter.levels.length * 24;
  const legX = scatter.corner.bestKey.includes('right') ? pX + pW - legW - 8 : pX + 10;
  const legY = scatter.corner.bestKey.includes('upper') ? pY + 10 : pY + pH - legH - 10;

  return (
    <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-slate-50 border-b border-slate-200">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            {t.fig12BTitle} ({speciesLabel})
          </h3>
          <p className="text-xs text-slate-500">
            {locale === 'es'
              ? `Panel a: hábitat remanente vs. tasa anual r (tamaño = ${hasFuego ? '% quemado' : '% plantaciones'}). Panel b: indicadores alineados con escalas independientes.`
              : `Panel a: remaining native habitat vs. annual rate r (size = ${hasFuego ? '% burned' : '% plantations'}). Panel b: aligned small multiples with independent axes.`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => downloadSvgElement(svgRef.current, `figura_indicadores_${speciesSlug}.svg`)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" /> SVG
          </button>
          <button
            onClick={() => downloadSvgAsPng300Dpi(svgRef.current, `figura_indicadores_${speciesSlug}.png`)}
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
          className="w-full h-auto max-w-[1380px] mx-auto block"
          style={{ fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif' }}
        >
          <rect x={0} y={0} width={W} height={H} fill="#ffffff" />

          {/* ================= PANEL A: BIVARIADO ================= */}
          <text x={pX - 54} y={24} fontSize={15} fontWeight={700} fill="#0f172a">a</text>
          <text x={pX} y={24} fontSize={12.5} fontWeight={500} fill="#1e293b">
            {locale === 'es' ? 'Estado del hábitat y dinámica histórica' : 'Habitat status & historical rate'}
          </text>

          {/* Zona bajo 30% BN y r < 0 */}
          {scatter.yMin < 0 && (
            <rect
              x={pX}
              y={scatter.sy(0)}
              width={Math.max(0, scatter.sx(30) - pX)}
              height={Math.max(0, pY + pH - scatter.sy(0))}
              fill="#F9EFEA"
              opacity={0.75}
            />
          )}

          {/* Grilla suave */}
          {[0, 20, 40, 60, 80, 100].map((xv) => (
            <g key={`gx-${xv}`}>
              <line x1={scatter.sx(xv)} y1={pY} x2={scatter.sx(xv)} y2={pY + pH} stroke="#e2e8f0" strokeDasharray="2,3" strokeWidth={0.75} />
              <line x1={scatter.sx(xv)} y1={pY + pH} x2={scatter.sx(xv)} y2={pY + pH + 4} stroke="#1e293b" strokeWidth={0.8} />
              <text x={scatter.sx(xv)} y={pY + pH + 16} textAnchor="middle" fontSize={10} fill="#334155">{xv}</text>
            </g>
          ))}
          {[0, 0.25, 0.5, 0.75, 1].map((f, i) => {
            const yv = scatter.yMin + f * scatter.rngY;
            const py = scatter.sy(yv);
            return (
              <g key={`gy-${i}`}>
                <line x1={pX} y1={py} x2={pX + pW} y2={py} stroke="#e2e8f0" strokeDasharray="2,3" strokeWidth={0.75} />
                <line x1={pX - 4} y1={py} x2={pX} y2={py} stroke="#1e293b" strokeWidth={0.8} />
                <text x={pX - 7} y={py + 3.5} textAnchor="end" fontSize={10} fill="#334155">{yv.toFixed(1)}</text>
              </g>
            );
          })}

          {/* Líneas de referencia bibliográficas */}
          <line x1={pX} y1={scatter.sy(0)} x2={pX + pW} y2={scatter.sy(0)} stroke="#475569" strokeDasharray="5,3" strokeWidth={1.0} />
          <line x1={scatter.sx(30)} y1={pY} x2={scatter.sx(30)} y2={pY + pH} stroke="#475569" strokeDasharray="2,3" strokeWidth={1.1} />
          <text
            x={scatter.r0OnLeft ? pX + 8 : pX + pW - 6}
            y={scatter.sy(0) - 6}
            textAnchor={scatter.r0OnLeft ? 'start' : 'end'}
            fontSize={9.5}
            fill="#475569"
          >
            r = 0
          </text>
          <text x={scatter.sx(31.2)} y={pY + 14} fontSize={9.5} fill="#475569">
            {locale === 'es' ? 'Umbral 30 % (Andrén, 1994)' : '30% threshold (Andrén, 1994)'}
          </text>

          {/* Puntos y etiquetas */}
          {scatter.pts.map((pt, i) => {
            const cx = scatter.sx(pt.x);
            const cy = scatter.sy(pt.y);
            const tx = scatter.sx(scatter.lx[i]);
            const ty = scatter.sy(scatter.ly[i]);
            const r = scatter.radiusOf(hasFuego ? pt.fuego : pt.pf);
            const kIdx = pt.cluster.startsWith('K') ? parseInt(pt.cluster.slice(1), 10) - 1 : -1;
            const fill = hasStruct && kIdx >= 0
              ? CLUSTER_PALETTE[kIdx % CLUSTER_PALETTE.length]
              : ylOrBrColor(pt.pf / scatter.maxPf);
            const dist = Math.hypot(tx - cx, ty - cy);
            return (
              <g key={pt.codigo}>
                {dist > 14 && <line x1={cx} y1={cy} x2={tx} y2={ty} stroke="#64748b" strokeWidth={0.75} />}
                <circle cx={cx} cy={cy} r={r} fill={fill} fillOpacity={0.88} stroke="#0f172a" strokeWidth={0.95} />
                <text
                  x={tx}
                  y={ty + 3}
                  textAnchor="middle"
                  fontSize={10}
                  fontWeight={700}
                  fill="#0f172a"
                  stroke="#ffffff"
                  strokeWidth={2.4}
                  paintOrder="stroke"
                >
                  {pt.codigo}
                </text>
              </g>
            );
          })}

          {/* Ejes Panel A */}
          <line x1={pX} y1={pY} x2={pX} y2={pY + pH} stroke="#1e293b" strokeWidth={0.95} />
          <line x1={pX} y1={pY + pH} x2={pX + pW} y2={pY + pH} stroke="#1e293b" strokeWidth={0.95} />
          <text x={pX + pW / 2} y={pY + pH + 34} textAnchor="middle" fontSize={11} fill="#0f172a">
            {locale === 'es' ? `Hábitat nativo remanente en ${diagnostic.anio_fin} (%)` : `Remaining native habitat in ${diagnostic.anio_fin} (%)`}
          </text>
          <text x={18} y={pY + pH / 2} transform={`rotate(-90 18 ${pY + pH / 2})`} textAnchor="middle" fontSize={11} fill="#0f172a">
            {locale === 'es' ? 'Tasa anual de cambio de hábitat nativo, r (%/año)' : 'Annual rate of native habitat change, r (%/yr)'}
          </text>

          {/* Leyenda de tamaños en la esquina más libre */}
          <g transform={`translate(${legX}, ${legY})`}>
            <rect x={0} y={0} width={legW} height={legH} rx={4} fill="#ffffff" fillOpacity={0.9} stroke="#cbd5e1" strokeWidth={0.9} />
            <text x={legW / 2} y={15} textAnchor="middle" fontSize={9.5} fontWeight={600} fill="#0f172a">
              {hasFuego ? (locale === 'es' ? 'Área quemada (%)' : 'Burned area (%)') : (locale === 'es' ? 'Plantaciones (%)' : 'Plantations (%)')}
            </text>
            {scatter.levels.map((lv, idx) => (
              <g key={lv} transform={`translate(28, ${32 + idx * 23})`}>
                <circle cx={0} cy={0} r={scatter.radiusOf(lv) * 0.85} fill="#e2e8f0" stroke="#334155" strokeWidth={0.8} />
                <text x={24} y={3.5} fontSize={9.5} fill="#1e293b">{lv}%</text>
              </g>
            ))}
          </g>

          {/* Leyenda inferior: Clúster STRUCTURE o Barra de color Plantaciones */}
          {hasStruct ? (
            <g transform={`translate(${pX + pW / 2}, ${H - 36})`}>
              <text x={0} y={-10} textAnchor="middle" fontSize={10.2} fontWeight={600} fill="#0f172a">
                {locale === 'es'
                  ? `Grupo STRUCTURE (K = ${diagnostic.clusters_exposure.length})`
                  : `STRUCTURE cluster (K = ${diagnostic.clusters_exposure.length})`}
              </text>
              <g transform={`translate(${-(diagnostic.clusters_exposure.length * 56) / 2}, 6)`}>
                {diagnostic.clusters_exposure.map((_, idx) => (
                  <g key={idx} transform={`translate(${idx * 56}, 0)`}>
                    <rect x={0} y={-8} width={14} height={9} fill={CLUSTER_PALETTE[idx % CLUSTER_PALETTE.length]} stroke="#1e293b" strokeWidth={0.6} />
                    <text x={19} y={0} fontSize={9.8} fill="#0f172a">K{idx + 1}</text>
                  </g>
                ))}
              </g>
            </g>
          ) : (
            <g transform={`translate(${pX + 65}, ${H - 52})`}>
              <defs>
                <linearGradient id="grad-ylorbr-12b" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor={ylOrBrColor(0)} />
                  <stop offset="25%" stopColor={ylOrBrColor(0.25)} />
                  <stop offset="50%" stopColor={ylOrBrColor(0.5)} />
                  <stop offset="75%" stopColor={ylOrBrColor(0.75)} />
                  <stop offset="100%" stopColor={ylOrBrColor(1)} />
                </linearGradient>
              </defs>
              <rect x={0} y={0} width={340} height={11} fill="url(#grad-ylorbr-12b)" stroke="#334155" strokeWidth={0.7} />
              {[0, 0.25, 0.5, 0.75, 1].map((f) => (
                <text key={f} x={f * 340} y={24} textAnchor="middle" fontSize={9.2} fill="#334155">
                  {Math.round(f * scatter.maxPf)}
                </text>
              ))}
              <text x={170} y={39} textAnchor="middle" fontSize={10} fill="#0f172a">
                {locale === 'es'
                  ? `Plantaciones forestales en ${diagnostic.anio_fin} (%)`
                  : `Forest plantations in ${diagnostic.anio_fin} (%)`}
              </text>
            </g>
          )}

          {/* ================= PANEL B: 3 SMALL MULTIPLES ALINEADOS ================= */}
          <text x={sm1X - 115} y={24} fontSize={15} fontWeight={700} fill="#0f172a">b</text>
          <text x={sm1X} y={24} fontSize={12.5} fontWeight={500} fill="#1e293b">
            {hasStruct
              ? (locale === 'es' ? 'Exposición ponderada por unidad genética' : 'Ancestry-weighted exposure per genetic cluster')
              : (locale === 'es' ? 'Indicadores por localidad (Norte a Sur)' : 'Indicators by locality (North to South)')}
          </text>

          {/* Columna 1: Tasa r */}
          <line x1={xSm1(0)} y1={smY} x2={xSm1(0)} y2={smY + smH} stroke="#334155" strokeWidth={0.95} />
          <line x1={sm1X} y1={smY} x2={sm1X} y2={smY + smH} stroke="#1e293b" strokeWidth={0.9} />
          <line x1={sm1X} y1={smY + smH} x2={sm1X + sm1W} y2={smY + smH} stroke="#1e293b" strokeWidth={0.9} />
          {[rLimMin, 0, rLimMax].map((tv, i) => (
            <text key={`r1-${i}`} x={xSm1(tv)} y={smY + smH + 15} textAnchor="middle" fontSize={9.2} fill="#334155">
              {tv.toFixed(1)}
            </text>
          ))}
          <text x={sm1X + sm1W / 2} y={smY + smH + 34} textAnchor="middle" fontSize={10.2} fill="#0f172a">
            {locale === 'es' ? 'Tasa cambio BN' : 'Habitat rate'}
          </text>
          <text x={sm1X + sm1W / 2} y={smY + smH + 47} textAnchor="middle" fontSize={10.2} fill="#0f172a">
            {locale === 'es' ? 'r (%/año)' : 'r (%/yr)'}
          </text>

          {/* Columna 2: Plantaciones (%) */}
          <line x1={sm2X} y1={smY} x2={sm2X} y2={smY + smH} stroke="#1e293b" strokeWidth={0.9} />
          <line x1={sm2X} y1={smY + smH} x2={sm2X + sm2W} y2={smY + smH} stroke="#1e293b" strokeWidth={0.9} />
          {[0, 0.5, 1].map((f, i) => (
            <text key={`r2-${i}`} x={sm2X + f * sm2W} y={smY + smH + 15} textAnchor="middle" fontSize={9.2} fill="#334155">
              {Math.round(f * m2Max)}
            </text>
          ))}
          <text x={sm2X + sm2W / 2} y={smY + smH + 34} textAnchor="middle" fontSize={10.2} fill="#0f172a">
            {t.plantations}
          </text>
          <text x={sm2X + sm2W / 2} y={smY + smH + 47} textAnchor="middle" fontSize={10.2} fill="#0f172a">
            {diagnostic.anio_fin} (%)
          </text>

          {/* Columna 3: Área quemada (%) o Bosque Nativo (%) */}
          <line x1={sm3X} y1={smY} x2={sm3X} y2={smY + smH} stroke="#1e293b" strokeWidth={0.9} />
          <line x1={sm3X} y1={smY + smH} x2={sm3X + sm3W} y2={smY + smH} stroke="#1e293b" strokeWidth={0.9} />
          {!hasFuego && (
            <line x1={sm3X + (30 / m3Max) * sm3W} y1={smY} x2={sm3X + (30 / m3Max) * sm3W} y2={smY + smH} stroke="#475569" strokeDasharray="2,3" strokeWidth={0.9} />
          )}
          {[0, 0.5, 1].map((f, i) => (
            <text key={`r3-${i}`} x={sm3X + f * sm3W} y={smY + smH + 15} textAnchor="middle" fontSize={9.2} fill="#334155">
              {Math.round(f * m3Max)}
            </text>
          ))}
          <text x={sm3X + sm3W / 2} y={smY + smH + 34} textAnchor="middle" fontSize={10.2} fill="#0f172a">
            {hasFuego ? t.burnedArea : t.nativeForest}
          </text>
          <text x={sm3X + sm3W / 2} y={smY + smH + 47} textAnchor="middle" fontSize={10.2} fill="#0f172a">
            {hasFuego ? '(%)' : `${diagnostic.anio_fin} (%)`}
          </text>

          {/* Filas de barras */}
          {smData.map((row, idx) => {
            const slot = smH / Math.max(1, smData.length);
            const barH = Math.min(34, slot * 0.52);
            const y = smY + idx * slot + (slot - barH) / 2;
            const yMid = y + barH / 2;

            const x0 = xSm1(0);
            const x1 = xSm1(row.v1);
            const v1Clean = Math.abs(row.v1) < 0.005 ? 0 : row.v1;
            const w2 = (row.v2 / m2Max) * sm2W;
            const w3 = (row.v3 / m3Max) * sm3W;

            return (
              <g key={`${row.label1}-${idx}`}>
                {/* Etiqueta fila */}
                {row.label2 ? (
                  <>
                    <text x={sm1X - 8} y={yMid - 2} textAnchor="end" fontSize={10.2} fontWeight={700} fill="#0f172a">
                      {row.label1}
                    </text>
                    <text x={sm1X - 8} y={yMid + 10} textAnchor="end" fontSize={8.8} fill="#475569">
                      {row.label2.length > 22 ? row.label2.slice(0, 21) + '…)' : row.label2}
                    </text>
                  </>
                ) : (
                  <text x={sm1X - 8} y={yMid + 3.5} textAnchor="end" fontSize={10} fill="#0f172a">
                    {row.label1}
                  </text>
                )}

                {/* Barra Col 1 */}
                <rect
                  x={Math.min(x0, x1)}
                  y={y}
                  width={Math.max(1, Math.abs(x1 - x0))}
                  height={barH}
                  fill={row.col1}
                  stroke="#1e293b"
                  strokeWidth={0.65}
                />
                <text
                  x={v1Clean <= 0 ? Math.min(x0, x1) - 5 : Math.max(x0, x1) + 5}
                  y={yMid + 3.5}
                  textAnchor={v1Clean <= 0 ? 'end' : 'start'}
                  fontSize={9.4}
                  fill="#0f172a"
                >
                  {formatRate(row.v1)}
                </text>

                {/* Barra Col 2 */}
                <rect x={sm2X} y={y} width={Math.max(0.8, w2)} height={barH} fill="#7A5900" fillOpacity={0.86} stroke="#1e293b" strokeWidth={0.65} />
                <text x={sm2X + w2 + 5} y={yMid + 3.5} fontSize={9.4} fill="#0f172a">{row.v2.toFixed(1)}%</text>

                {/* Barra Col 3 */}
                <rect
                  x={sm3X}
                  y={y}
                  width={Math.max(0.8, w3)}
                  height={barH}
                  fill={hasFuego ? '#C04A1C' : '#1F8D49'}
                  fillOpacity={0.88}
                  stroke="#1e293b"
                  strokeWidth={0.65}
                />
                <text x={sm3X + w3 + 5} y={yMid + 3.5} fontSize={9.4} fill="#0f172a">{row.v3.toFixed(1)}%</text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};
