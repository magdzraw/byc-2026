import React, { useMemo, useRef } from 'react';
import { Download } from 'lucide-react';
import type { ConsensusResult, EooAooResult, LocalityPoint } from '../../types/models';
import { CLUSTER_PALETTE } from '../../lib/speciesConfig';
import type { IdwSurfaceResult } from '../../lib/idwAncestry';
import {
  downloadSvgAsPng300Dpi,
  downloadSvgElement,
  formatLatTick,
  formatLonTick,
  geoJsonToSvgPath,
  rgbaToDataUrl,
} from '../../lib/exportUtils';
import { useI18n } from '../../lib/i18n';

interface Props {
  speciesLabel: string;
  speciesSlug: string;
  consensus: ConsensusResult;
  popIndices: number[];
  localities: LocalityPoint[];
  eooAoo: EooAooResult | null;
  regionesGeo: any;
  argentinaGeo: any;
  worldCountriesGeo?: any;
  isChileContext?: boolean;
  idwSurface?: IdwSurfaceResult | null;
}

function distributeVertical(targets: number[], yMin: number, yMax: number, minSep: number): number[] {
  const n = targets.length;
  if (n === 0) return [];
  if (n === 1) return [Math.min(yMax, Math.max(yMin, targets[0]))];
  if ((n - 1) * minSep >= yMax - yMin) {
    return Array.from({ length: n }, (_, i) => yMin + (i / (n - 1)) * (yMax - yMin));
  }
  const ys = targets.map((y) => Math.min(yMax, Math.max(yMin, y)));
  for (let it = 0; it < 120; it++) {
    for (let i = 0; i < n - 1; i++) {
      const gap = ys[i + 1] - ys[i];
      if (gap < minSep) {
        const diff = (minSep - gap) * 0.5;
        ys[i] -= diff;
        ys[i + 1] += diff;
      }
    }
    if (ys[0] < yMin) {
      const d = yMin - ys[0];
      for (let i = 0; i < n; i++) ys[i] += d;
    }
    if (ys[n - 1] > yMax) {
      const d = ys[n - 1] - yMax;
      for (let i = 0; i < n; i++) ys[i] -= d;
    }
    for (let i = 0; i < n; i++) ys[i] = Math.min(yMax, Math.max(yMin, ys[i]));
  }
  return ys;
}

function PieSvg({ cx, cy, r, values, colors }: { cx: number; cy: number; r: number; values: number[]; colors: string[] }) {
  const tot = values.reduce((a, b) => a + b, 0) || 1;
  const maxVal = Math.max(...values);
  if (maxVal / tot >= 0.999) {
    const idx = values.indexOf(maxVal);
    return <circle cx={cx} cy={cy} r={r} fill={colors[idx % colors.length]} stroke="#111" strokeWidth={1.1} />;
  }
  let ang = -Math.PI / 2;
  const slices: React.ReactNode[] = [];
  values.forEach((v, idx) => {
    const frac = v / tot;
    if (frac <= 1e-4) return;
    const nextAng = ang + Math.PI * 2 * frac;
    const x1 = cx + r * Math.cos(ang);
    const y1 = cy + r * Math.sin(ang);
    const x2 = cx + r * Math.cos(nextAng);
    const y2 = cy + r * Math.sin(nextAng);
    const largeArc = frac > 0.5 ? 1 : 0;
    const d = `M ${cx.toFixed(2)} ${cy.toFixed(2)} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r.toFixed(2)} ${r.toFixed(2)} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
    slices.push(<path key={idx} d={d} fill={colors[idx % colors.length]} stroke="#111" strokeWidth={0.55} />);
    ang = nextAng;
  });
  return (
    <g>
      {slices}
      <circle cx={cx} cy={cy} r={r} fill="none" stroke="#111" strokeWidth={1.0} />
    </g>
  );
}

export const FigureGeneticStructure: React.FC<Props> = ({
  speciesLabel,
  speciesSlug,
  consensus,
  popIndices,
  localities,
  eooAoo,
  regionesGeo,
  argentinaGeo,
  worldCountriesGeo,
  isChileContext = true,
  idwSurface = null,
}) => {
  const { locale, t } = useI18n();
  const svgRef = useRef<SVGSVGElement>(null);
  const K = consensus.k;
  const colors = CLUSTER_PALETTE.slice(0, K);

  const idwDataUrl = useMemo(() => {
    if (!idwSurface) return null;
    return rgbaToDataUrl(idwSurface.rgba, idwSurface.width, idwSurface.height);
  }, [idwSurface]);

  // Emparejar poblaciones con coordenadas reales y ordenar Norte a Sur (sin inventar coordenadas falsas)
  const { popGeo, unmatchedNames } = useMemo(() => {
    const byCode = new Map(localities.map((l) => [l.codigo.toUpperCase(), l]));
    const isGenericPopLabels = consensus.populations.every((p) => /^P\d+$/i.test(p.pop_name));
    const allowPositionalFallback = isGenericPopLabels && consensus.populations.length === localities.length;

    const unmatched: string[] = [];
    const mapped = consensus.populations.map((p, idx) => {
      const loc = byCode.get(p.pop_name.toUpperCase()) ?? (allowPositionalFallback ? localities[idx] : undefined);
      if (!loc) unmatched.push(p.pop_name);
      return {
        ...p,
        hasCoord: Boolean(loc),
        lat: loc?.lat ?? NaN,
        lon: loc?.lon ?? NaN,
        referencia: loc?.referencia ?? p.pop_name,
      };
    });

    mapped.sort((a, b) => {
      if (a.hasCoord && b.hasCoord) return b.lat - a.lat;
      if (a.hasCoord) return -1;
      if (b.hasCoord) return 1;
      return a.pop_index - b.pop_index;
    });
    return { popGeo: mapped, unmatchedNames: unmatched };
  }, [consensus, localities]);

  // Dimensiones globales editoriales (1320 x 660 px -> 300 dpi ~ 4125 x 2062 px)
  const W = 1320;
  const H = 660;

  // Panel A (Mapa): x=48..540, y=38..592
  const mapX = 48, mapY = 38, mapW = 492, mapH = 554;
  // Panel B (Evanno): x=615..930, y=38..592 (2 subpaneles apilados)
  const evX = 615, evW = 305;
  // Panel C (Barplot individual): x=995..1285, y=38..592
  const barX = 995, barY = 38, barW = 285, barH = 554;

  // Proyección del mapa en Panel A (con corredores laterales para tortas)
  const mapLayout = useMemo(() => {
    const geoPops = popGeo.filter((p) => p.hasCoord);
    const lats = geoPops.length > 0 ? geoPops.map((p) => p.lat) : localities.map((l) => l.lat);
    const lons = geoPops.length > 0 ? geoPops.map((p) => p.lon) : localities.map((l) => l.lon);
    let minLon = lons.length ? Math.min(...lons) : -73.5;
    let maxLon = lons.length ? Math.max(...lons) : -71.0;
    let minLat = lats.length ? Math.min(...lats) : -39.0;
    let maxLat = lats.length ? Math.max(...lats) : -35.0;
    if (eooAoo) {
      for (const poly of eooAoo.eoo_terrestrial_polys) {
        for (const pt of poly[0] ?? []) {
          minLon = Math.min(minLon, pt[0]); maxLon = Math.max(maxLon, pt[0]);
          minLat = Math.min(minLat, pt[1]); maxLat = Math.max(maxLat, pt[1]);
        }
      }
    }
    const midLat = 0.5 * (minLat + maxLat);
    const cosLat = Math.max(0.15, Math.cos((midLat * Math.PI) / 180));
    const dy = Math.max(0.5, maxLat - minLat) * 1.24;
    const dxNeed = (dy * (mapW / mapH)) / cosLat;
    const dx = Math.max((maxLon - minLon) * 2.15, dxNeed);
    const cLon = 0.5 * (minLon + maxLon);
    const cLat = 0.5 * (minLat + maxLat);
    const xmin = cLon - dx * 0.5;
    const xmax = cLon + dx * 0.5;
    const ymin = cLat - dy * 0.5;
    const ymax = cLat + dy * 0.5;

    const project = (lon: number, lat: number): [number, number] => [
      mapX + ((lon - xmin) / (xmax - xmin)) * mapW,
      mapY + ((ymax - lat) / (ymax - ymin)) * mapH,
    ];

    const clip: [number, number, number, number] = [xmin - 0.5, ymin - 0.5, xmax + 0.5, ymax + 0.5];
    const regPath = isChileContext
      ? geoJsonToSvgPath(regionesGeo, project, clip)
      : geoJsonToSvgPath(worldCountriesGeo, project, clip);
    const argPath = isChileContext ? geoJsonToSvgPath(argentinaGeo, project, clip) : '';

    const eooPaths: string[] = [];
    if (eooAoo) {
      for (const poly of eooAoo.eoo_terrestrial_polys) {
        const ring = poly[0];
        if (!ring || ring.length < 3) continue;
        const [x0, y0] = project(ring[0][0], ring[0][1]);
        let d = `M${x0.toFixed(1)},${y0.toFixed(1)}`;
        for (let i = 1; i < ring.length; i++) {
          const [xi, yi] = project(ring[i][0], ring[i][1]);
          d += `L${xi.toFixed(1)},${yi.toFixed(1)}`;
        }
        eooPaths.push(d + 'Z');
      }
    }

    // Ubicar tortas en corredores izquierdo/derecho sin solapamiento de círculos ni etiquetas
    const medLon = [...lons].sort((a, b) => a - b)[Math.floor(lons.length / 2)] ?? cLon;
    const leftPops = geoPops.filter((p) => p.lon < medLon);
    const rightPops = geoPops.filter((p) => p.lon >= medLon);
    while (rightPops.length > leftPops.length + 1) {
      leftPops.push(rightPops.shift()!);
    }
    while (leftPops.length > rightPops.length + 1) {
      rightPops.push(leftPops.shift()!);
    }
    leftPops.sort((a, b) => b.lat - a.lat);
    rightPops.sort((a, b) => b.lat - a.lat);

    const maxSide = Math.max(leftPops.length, rightPops.length, 1);
    const pieR = maxSide <= 4 ? 17.5 : maxSide <= 6 ? 15 : 13;
    const sep = pieR * 2.95;
    const leftYs = distributeVertical(leftPops.map((p) => project(p.lon, p.lat)[1]), mapY + 122, mapY + mapH - 64, sep);
    const rightYs = distributeVertical(rightPops.map((p) => project(p.lon, p.lat)[1]), mapY + 34, mapY + mapH - 36, sep);

    const pies = [
      ...leftPops.map((p, i) => {
        const [px, py] = project(p.lon, p.lat);
        return { pop: p, px, py, cx: mapX + 42, cy: leftYs[i], side: 'L' as const };
      }),
      ...rightPops.map((p, i) => {
        const [px, py] = project(p.lon, p.lat);
        return { pop: p, px, py, cx: mapX + mapW - 42, cy: rightYs[i], side: 'R' as const };
      }),
    ];

    // Inserto geográfico (Chile para presets nacionales, contexto continental dinámico para especies globales)
    const insX = mapX + 10, insY = mapY + 12, insW = isChileContext ? 68 : 96, insH = isChileContext ? 92 : 74;
    const insMinLon = isChileContext ? -76.5 : Math.max(-180, cLon - Math.max(18, dx * 2.6));
    const insMaxLon = isChileContext ? -66.0 : Math.min(180, cLon + Math.max(18, dx * 2.6));
    const insMinLat = isChileContext ? -56.5 : Math.max(-60, cLat - Math.max(14, dy * 2.6));
    const insMaxLat = isChileContext ? -17.0 : Math.min(82, cLat + Math.max(14, dy * 2.6));
    const projIns = (lon: number, lat: number): [number, number] => [
      insX + ((lon - insMinLon) / Math.max(1, insMaxLon - insMinLon)) * insW,
      insY + ((insMaxLat - lat) / Math.max(1, insMaxLat - insMinLat)) * insH,
    ];
    const insClip: [number, number, number, number] = [insMinLon - 2, insMinLat - 2, insMaxLon + 2, insMaxLat + 2];
    const insPath = isChileContext
      ? geoJsonToSvgPath(regionesGeo, projIns)
      : geoJsonToSvgPath(worldCountriesGeo, projIns, insClip);
    const [ix0, iy1] = projIns(xmin, ymin);
    const [ix1, iy0] = projIns(xmax, ymax);

    // Barra de escala en km
    const kmPerDeg = 111.32 * cosLat;
    const widthKm = (xmax - xmin) * kmPerDeg;
    const scaleKm = [10, 20, 40, 50, 100, 150, 200, 500, 1000].find((v) => v >= widthKm * 0.16) ?? 50;
    const scalePx = (scaleKm / kmPerDeg / (xmax - xmin)) * mapW;

    return {
      xmin, xmax, ymin, ymax, project, regPath, argPath, eooPaths, pies, pieR,
      ins: {
        x: insX,
        y: insY,
        w: insW,
        h: insH,
        path: insPath,
        label: isChileContext ? 'Chile' : (locale === 'es' ? 'Contexto' : 'Context'),
        rx: ix0,
        ry: iy0,
        rw: Math.max(5, ix1 - ix0),
        rh: Math.max(5, iy1 - iy0),
      },
      scaleKm, scalePx,
    };
  }, [popGeo, eooAoo, regionesGeo, argentinaGeo, worldCountriesGeo, isChileContext, locale]);

  // Individuos ordenados por población Norte -> Sur para Panel C
  // Con respaldo seguro si popIndices llegara vacío (reconstruye índices contiguos desde populations.n_ind)
  const indBars = useMemo(() => {
    const effectivePopIndices =
      popIndices.length > 0
        ? popIndices
        : [...consensus.populations]
            .sort((a, b) => a.pop_index - b.pop_index)
            .flatMap((p) => Array.from({ length: p.n_ind }, () => p.pop_index));
    const orderPopIdx = popGeo.map((p) => p.pop_index);
    const grouped: { popName: string; startRow: number; endRow: number; rows: number[][] }[] = [];
    let cursor = 0;
    for (const pIdx of orderPopIdx) {
      const pop = popGeo.find((p) => p.pop_index === pIdx)!;
      const rows: number[][] = [];
      for (let i = 0; i < effectivePopIndices.length; i++) {
        if (effectivePopIndices[i] === pIdx && (i + 1) * K <= consensus.q_ind.length) {
          rows.push(consensus.q_ind.slice(i * K, (i + 1) * K));
        }
      }
      if (rows.length > 0) {
        grouped.push({ popName: pop.pop_name, startRow: cursor, endRow: cursor + rows.length, rows });
        cursor += rows.length;
      }
    }
    return { grouped, total: Math.max(1, cursor) };
  }, [popGeo, popIndices, consensus, K]);

  // Datos Evanno para Panel B
  const ev = consensus.evanno;
  const evTopY = 38, evTopH = 240;
  const evBotY = 344, evBotH = 248;

  const evScales = useMemo(() => {
    if (ev.length === 0) return null;
    const kMin = Math.min(...ev.map((e) => e.k));
    const kMax = Math.max(...ev.map((e) => e.k));
    const kSpan = Math.max(1, kMax - kMin);

    const lnVals = ev.flatMap((e) => [e.mean_lnpd - (e.sd_lnpd ?? 0), e.mean_lnpd + (e.sd_lnpd ?? 0)]);
    const lnMin = Math.min(...lnVals);
    const lnMax = Math.max(...lnVals);
    const lnPad = Math.max(10, (lnMax - lnMin) * 0.14);

    const dkVals = ev.filter((e) => e.delta_k !== null).map((e) => e.delta_k!);
    const dkMax = dkVals.length ? Math.max(...dkVals) * 1.18 : 10;

    return {
      xOf: (k: number) => evX + 46 + ((k - kMin) / kSpan) * (evW - 60),
      yLn: (v: number) => evTopY + evTopH - 26 - ((v - (lnMin - lnPad)) / Math.max(1, lnMax - lnMin + 2 * lnPad)) * (evTopH - 42),
      yDk: (v: number) => evBotY + evBotH - 28 - (v / Math.max(1, dkMax)) * (evBotH - 46),
      lnMin: lnMin - lnPad,
      lnMax: lnMax + lnPad,
      dkMax,
    };
  }, [ev]);

  const xTicks = [0.2, 0.5, 0.8].map((f) => mapLayout.xmin + f * (mapLayout.xmax - mapLayout.xmin));
  const yTicks = [0.15, 0.4, 0.65, 0.88].map((f) => mapLayout.ymin + f * (mapLayout.ymax - mapLayout.ymin));

  return (
    <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-slate-50 border-b border-slate-200">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            {t.figGenTitle} (K = {K}), {speciesLabel}
          </h3>
          <p className="text-xs text-slate-500">
            {t.figGenSub}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => downloadSvgElement(svgRef.current, `figura_estructura_${speciesSlug}_K${K}.svg`)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" /> SVG
          </button>
          <button
            onClick={() => downloadSvgAsPng300Dpi(svgRef.current, `figura_estructura_${speciesSlug}_K${K}.png`)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-white bg-[#0f766e] rounded hover:bg-[#115e59]"
          >
            <Download className="w-3.5 h-3.5" /> PNG 300 dpi
          </button>
        </div>
      </div>

      <div className="p-3 overflow-x-auto">
        {unmatchedNames.length > 0 && (
          <div className="mb-2.5 px-3 py-1.5 rounded bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
            {locale === 'es'
              ? `Nota cartográfica: ${unmatchedNames.length} poblaciones sin coordenadas coincidentes en ${speciesLabel} (${unmatchedNames.join(', ')}) se omiten en el mapa pero se conservan en el panel c.`
              : `Cartographic note: ${unmatchedNames.length} populations without matching coordinates for ${speciesLabel} (${unmatchedNames.join(', ')}) are omitted from the map but retained in panel c.`}
          </div>
        )}
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className="w-full h-auto max-w-[1320px] mx-auto block"
          style={{ fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif' }}
        >
          <defs>
            <clipPath id="clip-gen-map">
              <rect x={mapX} y={mapY} width={mapW} height={mapH} />
            </clipPath>
            <clipPath id="clip-gen-ins">
              <rect x={mapLayout.ins.x} y={mapLayout.ins.y} width={mapLayout.ins.w} height={mapLayout.ins.h} />
            </clipPath>
          </defs>

          <rect x={0} y={0} width={W} height={H} fill="#ffffff" />

          {/* ================= PANEL A: MAPA DE ANCESTRIA ================= */}
          <text x={mapX - 24} y={24} fontSize={15} fontWeight={700} fill="#0f172a">a</text>
          <text x={mapX} y={24} fontSize={12.5} fontWeight={500} fill="#1e293b">
            {t.figGenPanelA} (K = {K}){idwSurface ? ` + IDW (r≤${idwSurface.radiusKm} km, p=${idwSurface.power})` : ''}
          </text>

          <rect x={mapX} y={mapY} width={mapW} height={mapH} fill="#EAF1F7" />
          <g clipPath="url(#clip-gen-map)">
            {mapLayout.argPath && <path d={mapLayout.argPath} fill="#EFEEE9" stroke="#B5B5AE" strokeWidth={0.7} />}
            {mapLayout.regPath && <path d={mapLayout.regPath} fill="#F7F6F1" stroke="#85857F" strokeWidth={0.65} />}
            {idwSurface && idwDataUrl && (() => {
              const [ix0, iy0] = mapLayout.project(idwSurface.bounds[0], idwSurface.bounds[3]);
              const [ix1, iy1] = mapLayout.project(idwSurface.bounds[2], idwSurface.bounds[1]);
              return (
                <image
                  href={idwDataUrl}
                  x={ix0}
                  y={iy0}
                  width={Math.max(1, ix1 - ix0)}
                  height={Math.max(1, iy1 - iy0)}
                  preserveAspectRatio="none"
                />
              );
            })()}
            {mapLayout.eooPaths.map((d, i) => (
              <path key={i} d={d} fill="none" stroke="#1B365D" strokeWidth={1.6} strokeDasharray="6,4" />
            ))}
            {/* Líneas guía */}
            {mapLayout.pies.map((item, i) => (
              <line
                key={`ln-${i}`}
                x1={item.px}
                y1={item.py}
                x2={item.cx}
                y2={item.cy}
                stroke="#334155"
                strokeWidth={0.9}
              />
            ))}
            {/* Puntos de localidad */}
            {mapLayout.pies.map((item, i) => (
              <circle key={`pt-${i}`} cx={item.px} cy={item.py} r={3.5} fill="#0f172a" stroke="#ffffff" strokeWidth={1.1} />
            ))}
            {/* Tortas SVG + código */}
            {mapLayout.pies.map((item, i) => (
              <g key={`pie-${i}`}>
                <PieSvg cx={item.cx} cy={item.cy} r={mapLayout.pieR} values={item.pop.q} colors={colors} />
                <text
                  x={item.cx}
                  y={item.cy + mapLayout.pieR + 11}
                  textAnchor="middle"
                  fontSize={9.5}
                  fontWeight={700}
                  fill="#0f172a"
                  stroke="#ffffff"
                  strokeWidth={2.4}
                  paintOrder="stroke"
                >
                  {item.pop.pop_name}
                </text>
              </g>
            ))}

            {/* Barra de escala y flecha Norte */}
            <g transform={`translate(${mapX + 14}, ${mapY + mapH - 22})`}>
              <rect x={0} y={0} width={mapLayout.scalePx * 0.5} height={6} fill="#0f172a" stroke="#0f172a" strokeWidth={0.7} />
              <rect x={mapLayout.scalePx * 0.5} y={0} width={mapLayout.scalePx * 0.5} height={6} fill="#ffffff" stroke="#0f172a" strokeWidth={0.7} />
              <text x={0} y={-4} fontSize={9.5} fontWeight={700} fill="#0f172a" stroke="#fff" strokeWidth={2} paintOrder="stroke">0</text>
              <text x={mapLayout.scalePx} y={-4} textAnchor="middle" fontSize={9.5} fontWeight={700} fill="#0f172a" stroke="#fff" strokeWidth={2} paintOrder="stroke">
                {mapLayout.scaleKm} km
              </text>
              <g transform="translate(8, -36)">
                <line x1={0} y1={14} x2={0} y2={0} stroke="#0f172a" strokeWidth={1.4} />
                <polygon points="0,-3 -3.5,4 3.5,4" fill="#0f172a" />
                <text x={0} y={24} textAnchor="middle" fontSize={10} fontWeight={700} fill="#0f172a" stroke="#fff" strokeWidth={2} paintOrder="stroke">N</text>
              </g>
            </g>
          </g>

          {/* Inserto contextual */}
          <rect x={mapLayout.ins.x} y={mapLayout.ins.y} width={mapLayout.ins.w} height={mapLayout.ins.h} fill="#EAF1F7" stroke="#334155" strokeWidth={0.9} />
          <g clipPath="url(#clip-gen-ins)">
            {mapLayout.ins.path && <path d={mapLayout.ins.path} fill="#D1D5DB" stroke="#475569" strokeWidth={0.5} />}
            <rect x={mapLayout.ins.rx} y={mapLayout.ins.ry} width={mapLayout.ins.rw} height={mapLayout.ins.rh} fill="none" stroke="#B2182B" strokeWidth={1.4} />
          </g>
          <text x={mapLayout.ins.x + mapLayout.ins.w / 2} y={mapLayout.ins.y + 10} textAnchor="middle" fontSize={8.5} fontWeight={700} fill="#0f172a">
            {mapLayout.ins.label}
          </text>

          {/* Marco y coordenadas Panel A (con hemisferio dinámico) */}
          <rect x={mapX} y={mapY} width={mapW} height={mapH} fill="none" stroke="#1e293b" strokeWidth={1.0} />
          {xTicks.map((lon, i) => {
            const [tx] = mapLayout.project(lon, mapLayout.ymin);
            return (
              <g key={`xt-${i}`}>
                <line x1={tx} y1={mapY + mapH} x2={tx} y2={mapY + mapH + 4} stroke="#1e293b" strokeWidth={0.8} />
                <text x={tx} y={mapY + mapH + 15} textAnchor="middle" fontSize={9.5} fill="#334155">
                  {formatLonTick(lon, locale)}
                </text>
              </g>
            );
          })}
          {yTicks.map((lat, i) => {
            const [, ty] = mapLayout.project(mapLayout.xmin, lat);
            return (
              <g key={`yt-${i}`}>
                <line x1={mapX - 4} y1={ty} x2={mapX} y2={ty} stroke="#1e293b" strokeWidth={0.8} />
                <text x={mapX - 7} y={ty + 3} textAnchor="end" fontSize={9.5} fill="#334155">
                  {formatLatTick(lat)}
                </text>
              </g>
            );
          })}

          {/* ================= PANEL B: EVANNO (LnP(D) y Delta K) ================= */}
          <text x={evX - 18} y={24} fontSize={15} fontWeight={700} fill="#0f172a">b</text>
          <text x={evX + 4} y={24} fontSize={12.5} fontWeight={500} fill="#1e293b">
            {t.figGenPanelB}
          </text>

          {evScales && (
            <g>
              {/* Subpanel B1: Mean LnP(D) ± SD */}
              <line x1={evX + 46} y1={evTopY + 12} x2={evX + 46} y2={evTopY + evTopH - 26} stroke="#1e293b" strokeWidth={0.9} />
              <line x1={evX + 46} y1={evTopY + evTopH - 26} x2={evX + evW - 8} y2={evTopY + evTopH - 26} stroke="#1e293b" strokeWidth={0.9} />
              <text x={evX + 10} y={evTopY + evTopH / 2} transform={`rotate(-90 ${evX + 10} ${evTopY + evTopH / 2})`} textAnchor="middle" fontSize={10} fill="#334155">
                {t.figGenMeanLn}
              </text>
              {consensus.suggested_k_puechmaille > 0 &&
                ev.some((e) => e.k === consensus.suggested_k_puechmaille) &&
                consensus.suggested_k_puechmaille !== consensus.suggested_k && (
                  <g>
                    <line
                      x1={evScales.xOf(consensus.suggested_k_puechmaille)}
                      y1={evTopY + 16}
                      x2={evScales.xOf(consensus.suggested_k_puechmaille)}
                      y2={evTopY + evTopH - 26}
                      stroke="#0f766e"
                      strokeDasharray="3,3"
                      strokeWidth={1.0}
                    />
                    <text
                      x={evScales.xOf(consensus.suggested_k_puechmaille) - 3}
                      y={evTopY + 25}
                      textAnchor="end"
                      fontSize={8.2}
                      fontWeight={600}
                      fill="#0f766e"
                    >
                      MedMedK={consensus.suggested_k_puechmaille}
                    </text>
                  </g>
                )}
              <polyline
                fill="none"
                stroke="#0f766e"
                strokeWidth={1.8}
                points={ev.map((e) => `${evScales.xOf(e.k).toFixed(1)},${evScales.yLn(e.mean_lnpd).toFixed(1)}`).join(' ')}
              />
              {ev.map((e) => {
                const cx = evScales.xOf(e.k);
                const cy = evScales.yLn(e.mean_lnpd);
                const sd = e.sd_lnpd ?? 0;
                return (
                  <g key={`ln-${e.k}`}>
                    {sd > 0 && (
                      <line x1={cx} y1={evScales.yLn(e.mean_lnpd + sd)} x2={cx} y2={evScales.yLn(e.mean_lnpd - sd)} stroke="#0f766e" strokeWidth={1.1} />
                    )}
                    <circle cx={cx} cy={cy} r={e.k === K ? 4.8 : 3.4} fill={e.k === K ? '#B2182B' : '#0f766e'} stroke="#fff" strokeWidth={0.8} />
                    <text x={cx} y={evTopY + evTopH - 12} textAnchor="middle" fontSize={9.5} fill="#334155">{e.k}</text>
                  </g>
                );
              })}
              <text x={evX + 42} y={evTopY + 18} textAnchor="end" fontSize={8.5} fill="#475569">{evScales.lnMax.toFixed(0)}</text>
              <text x={evX + 42} y={evTopY + evTopH - 26} textAnchor="end" fontSize={8.5} fill="#475569">{evScales.lnMin.toFixed(0)}</text>

              {/* Subpanel B2: Delta K */}
              <line x1={evX + 46} y1={evBotY + 12} x2={evX + 46} y2={evBotY + evBotH - 28} stroke="#1e293b" strokeWidth={0.9} />
              <line x1={evX + 46} y1={evBotY + evBotH - 28} x2={evX + evW - 8} y2={evBotY + evBotH - 28} stroke="#1e293b" strokeWidth={0.9} />
              <text x={evX + 10} y={evBotY + evBotH / 2} transform={`rotate(-90 ${evX + 10} ${evBotY + evBotH / 2})`} textAnchor="middle" fontSize={10} fill="#334155">
                {t.figGenDeltaK}
              </text>
              <text x={evX + evW / 2 + 16} y={evBotY + evBotH} textAnchor="middle" fontSize={10.5} fill="#1e293b">
                {t.figGenKAxis}
              </text>
              {(() => {
                const dkPts = ev.filter((e) => e.delta_k !== null);
                if (dkPts.length === 0) {
                  return (
                    <text x={evX + evW / 2 + 12} y={evBotY + evBotH / 2} textAnchor="middle" fontSize={10} fill="#64748b">
                      {locale === 'es' ? 'Se requieren ≥3 valores de K y ≥2 réplicas para ΔK' : 'Requires ≥3 K values and ≥2 replicates for ΔK'}
                    </text>
                  );
                }
                const maxDk = Math.max(...dkPts.map((e) => e.delta_k!));
                const secondary = dkPts
                  .filter((e) => e.k !== consensus.suggested_k && e.k > 2)
                  .sort((a, b) => (b.delta_k ?? 0) - (a.delta_k ?? 0))[0];
                const showSecondary =
                  secondary && secondary.delta_k !== null && (secondary.delta_k >= 5 || secondary.delta_k >= maxDk * 0.12);
                return (
                  <>
                    <polyline
                      fill="none"
                      stroke="#1e293b"
                      strokeWidth={1.8}
                      points={dkPts.map((e) => `${evScales.xOf(e.k).toFixed(1)},${evScales.yDk(e.delta_k!).toFixed(1)}`).join(' ')}
                    />
                    {dkPts.map((e) => {
                      const cx = evScales.xOf(e.k);
                      const cy = evScales.yDk(e.delta_k!);
                      const isPeak = e.k === consensus.suggested_k;
                      const isSec = showSecondary && secondary && e.k === secondary.k;
                      return (
                        <g key={`dk-${e.k}`}>
                          <circle
                            cx={cx}
                            cy={cy}
                            r={isPeak ? 5 : isSec ? 4.2 : 3.4}
                            fill={isPeak ? '#B2182B' : isSec ? '#0f766e' : '#1e293b'}
                            stroke="#fff"
                            strokeWidth={0.8}
                          />
                          {isPeak && (
                            <text x={cx} y={cy - 9} textAnchor="middle" fontSize={9.2} fontWeight={700} fill="#B2182B">
                              K={e.k} ({e.delta_k!.toFixed(1)})
                            </text>
                          )}
                          {isSec && (
                            <text x={cx} y={cy - 9} textAnchor="middle" fontSize={8.5} fontWeight={600} fill="#0f766e">
                              K={e.k} ({e.delta_k!.toFixed(1)})
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </>
                );
              })()}
              {ev.map((e) => (
                <text key={`kx-${e.k}`} x={evScales.xOf(e.k)} y={evBotY + evBotH - 13} textAnchor="middle" fontSize={9.5} fill="#334155">
                  {e.k}
                </text>
              ))}
              <text x={evX + 42} y={evBotY + 18} textAnchor="end" fontSize={8.5} fill="#475569">{evScales.dkMax.toFixed(0)}</text>
              <text x={evX + 42} y={evBotY + evBotH - 28} textAnchor="end" fontSize={8.5} fill="#475569">0</text>
            </g>
          )}

          {/* ================= PANEL C: BARPLOT INDIVIDUAL NORTE->SUR ================= */}
          <text x={barX - 36} y={24} fontSize={15} fontWeight={700} fill="#0f172a">c</text>
          <text x={barX} y={24} fontSize={12.5} fontWeight={500} fill="#1e293b">
            {t.figGenPanelC}
          </text>

          <g>
            {indBars.grouped.map((grp) => {
              const rowH = barH / indBars.total;
              const yMid = barY + ((grp.startRow + grp.endRow) / 2) * rowH;
              const yEnd = barY + grp.endRow * rowH;
              return (
                <g key={grp.popName}>
                  {grp.rows.map((qRow, rIdx) => {
                    const y = barY + (grp.startRow + rIdx) * rowH;
                    let left = barX;
                    return (
                      <g key={rIdx}>
                        {qRow.map((val, cIdx) => {
                          const w = val * barW;
                          const rect = <rect key={cIdx} x={left} y={y} width={Math.max(0, w + 0.3)} height={Math.max(0.5, rowH + 0.2)} fill={colors[cIdx]} />;
                          left += w;
                          return rect;
                        })}
                      </g>
                    );
                  })}
                  <line x1={barX} y1={yEnd} x2={barX + barW} y2={yEnd} stroke="#ffffff" strokeWidth={1.1} />
                  <text x={barX - 6} y={yMid + 3} textAnchor="end" fontSize={9.8} fontWeight={700} fill="#0f172a">
                    {grp.popName}
                  </text>
                </g>
              );
            })}
            <rect x={barX} y={barY} width={barW} height={barH} fill="none" stroke="#1e293b" strokeWidth={1.0} />
            {[0, 0.5, 1].map((v) => (
              <g key={v}>
                <line x1={barX + v * barW} y1={barY + barH} x2={barX + v * barW} y2={barY + barH + 4} stroke="#1e293b" strokeWidth={0.8} />
                <text x={barX + v * barW} y={barY + barH + 15} textAnchor="middle" fontSize={9.5} fill="#334155">
                  {v.toFixed(1)}
                </text>
              </g>
            ))}
            <text x={barX + barW / 2} y={barY + barH + 31} textAnchor="middle" fontSize={10.5} fill="#1e293b">
              {t.figGenQAxis}
            </text>
          </g>

          {/* Leyenda de grupos K abajo */}
          <g transform={`translate(${W / 2 - (K * 68) / 2}, ${H - 22})`}>
            {colors.map((col, idx) => (
              <g key={idx} transform={`translate(${idx * 68}, 0)`}>
                <rect x={0} y={-9} width={14} height={10} fill={col} stroke="#1e293b" strokeWidth={0.6} />
                <text x={19} y={0} fontSize={10.5} fontWeight={600} fill="#0f172a">K{idx + 1}</text>
              </g>
            ))}
          </g>
        </svg>
      </div>
    </div>
  );
};
