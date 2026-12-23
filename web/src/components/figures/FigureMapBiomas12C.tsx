import React, { useMemo, useRef } from 'react';
import { Download } from 'lucide-react';
import type { EooAooResult, MapBiomasDiagnostic } from '../../types/models';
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
  diagnostic: MapBiomasDiagnostic;
  eooAoo: EooAooResult | null;
  regionesGeo: any;
  argentinaGeo: any;
  worldCountriesGeo?: any;
  isChileContext?: boolean;
  bufferRadiusM?: number;
}

export const FigureMapBiomas12C: React.FC<Props> = ({
  speciesLabel,
  speciesSlug,
  diagnostic,
  eooAoo,
  regionesGeo,
  argentinaGeo,
  worldCountriesGeo,
  isChileContext = true,
  bufferRadiusM = 7500,
}) => {
  const { locale, t } = useI18n();
  const svgRef = useRef<SVGSVGElement>(null);

  const W = 1280;
  const H = 780;
  const mY = 40;
  const mH = 640;
  const m1X = 64, m1W = 555;
  const m2X = 678, m2W = 555;

  const hasRaster = Boolean(diagnostic.raster_preview);
  const hasFuego = diagnostic.fuego_disponible && diagnostic.localidades.some((l) => l.fuego_pct_quemado !== null);

  const rasterUrls = useMemo(() => {
    const rp = diagnostic.raster_preview;
    if (!rp) return null;
    return {
      bounds: rp.bounds,
      lulcUrl: rgbaToDataUrl(rp.lulc_rgba, rp.width, rp.height),
      amenUrl: rgbaToDataUrl(rp.amenazas_rgba, rp.width, rp.height),
      tieneLoss: rp.tiene_loss,
      tieneFuego: rp.tiene_fuego,
    };
  }, [diagnostic.raster_preview]);

  const layout = useMemo(() => {
    const locs = diagnostic.localidades;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const l of locs) {
      const dLat = bufferRadiusM / 111_320;
      const dLon = bufferRadiusM / (111_320 * Math.cos((l.lat * Math.PI) / 180));
      x0 = Math.min(x0, l.lon - dLon); x1 = Math.max(x1, l.lon + dLon);
      y0 = Math.min(y0, l.lat - dLat); y1 = Math.max(y1, l.lat + dLat);
    }
    if (eooAoo) {
      for (const poly of eooAoo.eoo_terrestrial_polys) {
        for (const pt of poly[0] ?? []) {
          x0 = Math.min(x0, pt[0]); x1 = Math.max(x1, pt[0]);
          y0 = Math.min(y0, pt[1]); y1 = Math.max(y1, pt[1]);
        }
      }
    }
    if (!Number.isFinite(x0)) { x0 = -73.5; x1 = -71.0; y0 = -39.0; y1 = -35.5; }

    const midLat = 0.5 * (y0 + y1);
    const cosLat = Math.max(0.15, Math.cos((midLat * Math.PI) / 180));
    const dy = Math.max(0.35, y1 - y0) * 1.26;
    const dxNeed = (dy * (m1W / mH)) / cosLat;
    const dx = Math.max((x1 - x0) * 1.38, dxNeed);
    const cx = 0.5 * (x0 + x1);
    const cy = 0.5 * (y0 + y1);
    const xmin = cx - dx * 0.5;
    const xmax = cx + dx * 0.5;
    const ymin = cy - dy * 0.5;
    const ymax = cy + dy * 0.5;

    const makeProj = (ox: number) => (lon: number, lat: number): [number, number] => [
      ox + ((lon - xmin) / (xmax - xmin)) * m1W,
      mY + ((ymax - lat) / (ymax - ymin)) * mH,
    ];
    const p1 = makeProj(m1X);
    const p2 = makeProj(m2X);

    const clip: [number, number, number, number] = [xmin - 0.3, ymin - 0.3, xmax + 0.3, ymax + 0.3];
    const baseGeo = isChileContext ? regionesGeo : worldCountriesGeo;
    const reg1 = geoJsonToSvgPath(baseGeo, p1, clip);
    const reg2 = geoJsonToSvgPath(baseGeo, p2, clip);
    const arg1 = isChileContext ? geoJsonToSvgPath(argentinaGeo, p1, clip) : '';
    const arg2 = isChileContext ? geoJsonToSvgPath(argentinaGeo, p2, clip) : '';

    const buildEoo = (proj: (lo: number, la: number) => [number, number]) => {
      if (!eooAoo) return [];
      const out: string[] = [];
      for (const poly of eooAoo.eoo_terrestrial_polys) {
        const ring = poly[0];
        if (!ring || ring.length < 3) continue;
        const [sx, sy] = proj(ring[0][0], ring[0][1]);
        let d = `M${sx.toFixed(1)},${sy.toFixed(1)}`;
        for (let i = 1; i < ring.length; i++) {
          const [xi, yi] = proj(ring[i][0], ring[i][1]);
          d += `L${xi.toFixed(1)},${yi.toFixed(1)}`;
        }
        out.push(d + 'Z');
      }
      return out;
    };

    // Etiquetas con repulsión antisolapamiento respetando inserto, barra de escala y bordes (0.17*dx)
    const medLon = [...locs.map((l) => l.lon)].sort((a, b) => a - b)[Math.floor(locs.length / 2)] ?? cx;
    const nIzqSup = locs.filter((l) => l.lon < xmin + 0.3 * dx && l.lat > ymax - 0.32 * dy).length;
    const insetLeft = nIzqSup === 0;

    const placeLabels = (avoidExtras: boolean) => {
      const lx = locs.map((l) => l.lon + (l.lon <= medLon ? -1 : 1) * dx * 0.14);
      const ly = locs.map((l) => l.lat);
      const dxBox = dx * 0.22;
      const dyBox = dy * 0.055;
      for (let it = 0; it < 100; it++) {
        for (let i = 0; i < locs.length; i++) {
          for (let j = 0; j < locs.length; j++) {
            let rx = (lx[i] - locs[j].lon) / dx;
            let ry = (ly[i] - locs[j].lat) / dy;
            let d = Math.hypot(rx, ry);
            if (d < 0.068) {
              if (d < 1e-4) { rx = 0.05; ry = 0.03; d = 0.058; }
              lx[i] += (rx / d) * dx * 0.015;
              ly[i] += (ry / d) * dy * 0.015;
            }
          }
          for (let i2 = i + 1; i2 < locs.length; i2++) {
            const ddx = lx[i2] - lx[i];
            const ddy = ly[i2] - ly[i];
            if (Math.abs(ddx) < dxBox && Math.abs(ddy) < dyBox) {
              const py = (dyBox - Math.abs(ddy)) * 0.42 * (ddy >= 0 ? 1 : -1);
              const px = (dxBox - Math.abs(ddx)) * 0.14 * (ddx >= 0 ? 1 : -1);
              ly[i] -= py; ly[i2] += py;
              lx[i] -= px; lx[i2] += px;
            }
          }
          if (avoidExtras) {
            if (insetLeft && lx[i] < xmin + 0.28 * dx && ly[i] > ymax - 0.32 * dy) lx[i] = xmin + 0.31 * dx;
            if (!insetLeft && lx[i] > xmax - 0.28 * dx && ly[i] > ymax - 0.32 * dy) lx[i] = xmax - 0.31 * dx;
            if (lx[i] < xmin + 0.38 * dx && ly[i] < ymin + 0.22 * dy) ly[i] = ymin + 0.23 * dy;
          }
          lx[i] = Math.min(xmax - dx * 0.17, Math.max(xmin + dx * 0.17, lx[i]));
          ly[i] = Math.min(ymax - dy * 0.05, Math.max(ymin + dy * 0.05, ly[i]));
        }
      }
      return { lx, ly };
    };

    const lbl1 = placeLabels(true);
    const lbl2 = placeLabels(false);

    // Inserto contextual (Chile para presets nacionales, dinámico continental/global para cualquier especie)
    const insW = isChileContext ? 74 : 112;
    const insH = isChileContext ? 122 : 84;
    const insX = insetLeft ? m1X + 12 : m1X + m1W - insW - 12;
    const insY = mY + 12;
    const insMinLon = isChileContext ? -76.5 : Math.max(-180, cx - Math.max(18, dx * 2.6));
    const insMaxLon = isChileContext ? -66.0 : Math.min(180, cx + Math.max(18, dx * 2.6));
    const insMinLat = isChileContext ? -56.5 : Math.max(-60, cy - Math.max(14, dy * 2.6));
    const insMaxLat = isChileContext ? -17.0 : Math.min(82, cy + Math.max(14, dy * 2.6));
    const pIns = (lon: number, lat: number): [number, number] => [
      insX + ((lon - insMinLon) / Math.max(1, insMaxLon - insMinLon)) * insW,
      insY + ((insMaxLat - lat) / Math.max(1, insMaxLat - insMinLat)) * insH,
    ];
    const insClip: [number, number, number, number] = [insMinLon - 2, insMinLat - 2, insMaxLon + 2, insMaxLat + 2];
    const insPath = isChileContext
      ? geoJsonToSvgPath(regionesGeo, pIns)
      : geoJsonToSvgPath(worldCountriesGeo, pIns, insClip);
    const [ix0, iy1] = pIns(xmin, ymin);
    const [ix1, iy0] = pIns(xmax, ymax);

    // Escala en km
    const kmPerDeg = 111.32 * cosLat;
    const scaleKm = [10, 20, 40, 50, 100, 150, 250, 500].find((v) => v >= dx * kmPerDeg * 0.18) ?? 50;
    const scalePx = (scaleKm / kmPerDeg / dx) * m1W;

    // Radio de buffer en px
    const bufRx = ((bufferRadiusM / (111_320 * cosLat)) / dx) * m1W;
    const bufRy = ((bufferRadiusM / 111_320) / dy) * mH;

    return {
      xmin, xmax, ymin, ymax, dx, dy, p1, p2, reg1, reg2, arg1, arg2,
      eoo1: buildEoo(p1), eoo2: buildEoo(p2),
      lbl1, lbl2, bufRx, bufRy,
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
  }, [diagnostic, eooAoo, regionesGeo, argentinaGeo, worldCountriesGeo, isChileContext, bufferRadiusM, locale]);

  const xTicks = [0.18, 0.5, 0.82].map((f) => layout.xmin + f * layout.dx);
  const yTicks = [0.14, 0.38, 0.62, 0.86].map((f) => layout.ymin + f * layout.dy);

  const renderRasterBox = (proj: (lo: number, la: number) => [number, number], url: string) => {
    if (!rasterUrls) return null;
    const [rx0, ry0, rx1, ry1] = rasterUrls.bounds;
    const [xA, yA] = proj(rx0, ry1);
    const [xB, yB] = proj(rx1, ry0);
    return (
      <image
        href={url}
        x={xA}
        y={yA}
        width={Math.max(1, xB - xA)}
        height={Math.max(1, yB - yA)}
        preserveAspectRatio="none"
        style={{ imageRendering: 'pixelated' }}
      />
    );
  };

  return (
    <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-slate-50 border-b border-slate-200">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            {t.fig12CTitle} ({diagnostic.anio_fin}, {speciesLabel})
          </h3>
          <p className="text-xs text-slate-500">
            {locale === 'es'
              ? `Lámina cartográfica de dos paneles (a: cobertura y % hábitat nativo; b: pérdida ${diagnostic.anio_inicio}–${diagnostic.anio_fin} y amenazas espaciales).`
              : `Two-panel cartographic plate (a: latest land cover & % native habitat; b: habitat loss ${diagnostic.anio_inicio}–${diagnostic.anio_fin} & spatial threats).`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => downloadSvgElement(svgRef.current, `mapa_estatico_amenazas_${speciesSlug}.svg`)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" /> SVG
          </button>
          <button
            onClick={() => downloadSvgAsPng300Dpi(svgRef.current, `mapa_estatico_amenazas_${speciesSlug}.png`)}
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
          className="w-full h-auto max-w-[1280px] mx-auto block"
          style={{ fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif' }}
        >
          <defs>
            <clipPath id="clip-12c-1"><rect x={m1X} y={mY} width={m1W} height={mH} /></clipPath>
            <clipPath id="clip-12c-2"><rect x={m2X} y={mY} width={m2W} height={mH} /></clipPath>
            <clipPath id="clip-12c-ins"><rect x={layout.ins.x} y={layout.ins.y} width={layout.ins.w} height={layout.ins.h} /></clipPath>
          </defs>

          <rect x={0} y={0} width={W} height={H} fill="#ffffff" />

          {/* ================= PANEL A ================= */}
          <text x={m1X - 24} y={25} fontSize={15} fontWeight={700} fill="#0f172a">a</text>
          <text x={m1X} y={25} fontSize={12.5} fontWeight={500} fill="#1e293b">
            {locale === 'es'
              ? `Cobertura ${diagnostic.anio_fin} y EOO (etiqueta: % hábitat nativo)`
              : `Land cover ${diagnostic.anio_fin} & EOO (label: % native habitat)`}
          </text>

          <rect x={m1X} y={mY} width={m1W} height={mH} fill="#EAF1F7" />
          <g clipPath="url(#clip-12c-1)">
            {layout.arg1 && <path d={layout.arg1} fill="#EFEEE9" stroke="#B5B5AE" strokeWidth={0.7} />}
            {layout.reg1 && <path d={layout.reg1} fill="#F7F6F1" stroke="none" />}
            {rasterUrls && renderRasterBox(layout.p1, rasterUrls.lulcUrl)}
            {layout.reg1 && <path d={layout.reg1} fill="none" stroke="#777772" strokeWidth={0.65} />}
            {layout.eoo1.map((d, i) => (
              <path key={`e1-${i}`} d={d} fill="none" stroke="#1B365D" strokeWidth={1.8} strokeDasharray="7,4" />
            ))}
            {diagnostic.localidades.map((loc, i) => {
              const [px, py] = layout.p1(loc.lon, loc.lat);
              const [tx, ty] = layout.p1(layout.lbl1.lx[i], layout.lbl1.ly[i]);
              return (
                <g key={`m1-${loc.codigo}`}>
                  <ellipse cx={px} cy={py} rx={layout.bufRx} ry={layout.bufRy} fill="none" stroke="#334155" strokeWidth={0.9} strokeDasharray="2,2" />
                  <line x1={px} y1={py} x2={tx} y2={ty} stroke="#334155" strokeWidth={0.85} />
                  <circle cx={px} cy={py} r={3.6} fill="#0f172a" stroke="#ffffff" strokeWidth={1.1} />
                  <text x={tx} y={ty + 3} textAnchor="middle" fontSize={10} fontWeight={700} fill="#0f172a" stroke="#ffffff" strokeWidth={2.6} paintOrder="stroke">
                    {loc.codigo} ({Math.round(loc.pct_bn_fin)}%)
                  </text>
                </g>
              );
            })}

            {/* Barra de escala y flecha Norte */}
            <g transform={`translate(${m1X + 18}, ${mY + mH - 22})`}>
              <rect x={0} y={0} width={layout.scalePx * 0.5} height={7} fill="#0f172a" stroke="#0f172a" strokeWidth={0.7} />
              <rect x={layout.scalePx * 0.5} y={0} width={layout.scalePx * 0.5} height={7} fill="#ffffff" stroke="#0f172a" strokeWidth={0.7} />
              <text x={0} y={-4} fontSize={9.8} fontWeight={700} fill="#0f172a" stroke="#fff" strokeWidth={2.2} paintOrder="stroke">0</text>
              <text x={layout.scalePx} y={-4} textAnchor="middle" fontSize={9.8} fontWeight={700} fill="#0f172a" stroke="#fff" strokeWidth={2.2} paintOrder="stroke">
                {layout.scaleKm} km
              </text>
              <g transform="translate(10, -48)">
                <line x1={0} y1={16} x2={0} y2={0} stroke="#0f172a" strokeWidth={1.4} />
                <polygon points="0,-3 -3.5,4 3.5,4" fill="#0f172a" />
                <text x={0} y={26} textAnchor="middle" fontSize={10.5} fontWeight={700} fill="#0f172a" stroke="#fff" strokeWidth={2} paintOrder="stroke">N</text>
              </g>
            </g>
          </g>

          {/* Inserto contextual */}
          <rect x={layout.ins.x} y={layout.ins.y} width={layout.ins.w} height={layout.ins.h} fill="#EAF1F7" stroke="#334155" strokeWidth={0.9} />
          <g clipPath="url(#clip-12c-ins)">
            {layout.ins.path && <path d={layout.ins.path} fill="#D1D5DB" stroke="#475569" strokeWidth={0.5} />}
            <rect x={layout.ins.rx} y={layout.ins.ry} width={layout.ins.rw} height={layout.ins.rh} fill="none" stroke="#B2182B" strokeWidth={1.5} />
          </g>
          <text x={layout.ins.x + layout.ins.w / 2} y={layout.ins.y + 11} textAnchor="middle" fontSize={9} fontWeight={700} fill="#0f172a">{layout.ins.label}</text>

          <rect x={m1X} y={mY} width={m1W} height={mH} fill="none" stroke="#1e293b" strokeWidth={1.0} />

          {/* ================= PANEL B ================= */}
          <text x={m2X - 20} y={25} fontSize={15} fontWeight={700} fill="#0f172a">b</text>
          <text x={m2X} y={25} fontSize={12.5} fontWeight={500} fill="#1e293b">
            {hasFuego
              ? (locale === 'es'
                  ? `Pérdida de hábitat (${diagnostic.anio_inicio}–${diagnostic.anio_fin}) e incendios (etiqueta: % quemado)`
                  : `Habitat loss (${diagnostic.anio_inicio}–${diagnostic.anio_fin}) & wildfires (label: % burned)`)
              : (locale === 'es'
                  ? `Pérdida de hábitat (${diagnostic.anio_inicio}–${diagnostic.anio_fin}) y EOO (etiqueta: tasa r)`
                  : `Habitat loss (${diagnostic.anio_inicio}–${diagnostic.anio_fin}) & EOO (label: annual rate r)`)}
          </text>

          <rect x={m2X} y={mY} width={m2W} height={mH} fill="#EAF1F7" />
          <g clipPath="url(#clip-12c-2)">
            {layout.arg2 && <path d={layout.arg2} fill="#EFEEE9" stroke="#B5B5AE" strokeWidth={0.7} />}
            {layout.reg2 && <path d={layout.reg2} fill="#F7F6F1" stroke="none" />}
            {rasterUrls && renderRasterBox(layout.p2, rasterUrls.amenUrl)}
            {layout.reg2 && <path d={layout.reg2} fill="none" stroke="#777772" strokeWidth={0.65} />}
            {layout.eoo2.map((d, i) => (
              <path key={`e2-${i}`} d={d} fill="none" stroke="#1B365D" strokeWidth={1.8} strokeDasharray="7,4" />
            ))}
            {diagnostic.localidades.map((loc, i) => {
              const [px, py] = layout.p2(loc.lon, loc.lat);
              const [tx, ty] = layout.p2(layout.lbl2.lx[i], layout.lbl2.ly[i]);
              const tag = hasFuego
                ? (() => {
                    const v = loc.fuego_pct_quemado ?? 0;
                    return v > 0 && v < 0.5 ? `${loc.codigo} (<1%)` : `${loc.codigo} (${Math.round(v)}%)`;
                  })()
                : `${loc.codigo} (${(loc.tasa_puyravaud_r ?? 0) >= 0 ? '+' : ''}${(loc.tasa_puyravaud_r ?? 0).toFixed(1)}${locale === 'es' ? '%/a' : '%/yr'})`;
              return (
                <g key={`m2-${loc.codigo}`}>
                  <ellipse cx={px} cy={py} rx={layout.bufRx} ry={layout.bufRy} fill="none" stroke="#334155" strokeWidth={0.9} strokeDasharray="2,2" />
                  <line x1={px} y1={py} x2={tx} y2={ty} stroke="#334155" strokeWidth={0.85} />
                  <circle cx={px} cy={py} r={3.6} fill="#0f172a" stroke="#ffffff" strokeWidth={1.1} />
                  <text x={tx} y={ty + 3} textAnchor="middle" fontSize={10} fontWeight={700} fill="#0f172a" stroke="#ffffff" strokeWidth={2.6} paintOrder="stroke">
                    {tag}
                  </text>
                </g>
              );
            })}
          </g>
          <rect x={m2X} y={mY} width={m2W} height={mH} fill="none" stroke="#1e293b" strokeWidth={1.0} />

          {/* Coordenadas Latitud / Longitud con hemisferio dinámico */}
          {yTicks.map((lat, i) => {
            const [, ty] = layout.p1(layout.xmin, lat);
            return (
              <g key={`yt-${i}`}>
                <line x1={m1X - 4} y1={ty} x2={m1X} y2={ty} stroke="#1e293b" strokeWidth={0.8} />
                <text x={m1X - 7} y={ty + 3} textAnchor="end" fontSize={9.6} fill="#334155">{formatLatTick(lat)}</text>
                <line x1={m2X - 4} y1={ty} x2={m2X} y2={ty} stroke="#1e293b" strokeWidth={0.8} />
              </g>
            );
          })}
          {xTicks.map((lon, i) => {
            const [t1] = layout.p1(lon, layout.ymin);
            const [t2] = layout.p2(lon, layout.ymin);
            return (
              <g key={`xt-${i}`}>
                <line x1={t1} y1={mY + mH} x2={t1} y2={mY + mH + 4} stroke="#1e293b" strokeWidth={0.8} />
                <text x={t1} y={mY + mH + 16} textAnchor="middle" fontSize={9.6} fill="#334155">{formatLonTick(lon, locale)}</text>
                <line x1={t2} y1={mY + mH} x2={t2} y2={mY + mH + 4} stroke="#1e293b" strokeWidth={0.8} />
                <text x={t2} y={mY + mH + 16} textAnchor="middle" fontSize={9.6} fill="#334155">{formatLonTick(lon, locale)}</text>
              </g>
            );
          })}
          <text x={17} y={mY + mH / 2} transform={`rotate(-90 17 ${mY + mH / 2})`} textAnchor="middle" fontSize={11} fill="#0f172a">
            {locale === 'es' ? 'Latitud' : 'Latitude'}
          </text>
          <text x={m1X + m1W / 2} y={mY + mH + 32} textAnchor="middle" fontSize={10.8} fill="#0f172a">
            {locale === 'es' ? 'Longitud' : 'Longitude'}
          </text>
          <text x={m2X + m2W / 2} y={mY + mH + 32} textAnchor="middle" fontSize={10.8} fill="#0f172a">
            {locale === 'es' ? 'Longitud' : 'Longitude'}
          </text>

          {/* Leyendas inferiores */}
          <g transform={`translate(${m1X + 4}, ${H - 36})`}>
            {[
              { color: '#2E8555', label: t.grpBn, line: false },
              { color: '#9E7B42', label: t.plantations, line: false },
              { color: '#D4C8A3', label: t.grpMat, line: false },
              { color: '#E5C5D5', label: t.grpAgro, line: false },
              { color: '#D16658', label: t.grpInfra, line: false },
              { color: '#1B365D', label: t.layerEoo, line: true, dash: '6,3' },
              { color: '#334155', label: `Buffer ${(bufferRadiusM / 1000).toFixed(1)} km`, line: true, dash: '2,2' },
            ].map((it, idx) => {
              const col = idx % 4;
              const row = Math.floor(idx / 4);
              return (
                <g key={it.label} transform={`translate(${col * 138}, ${row * 18})`}>
                  {it.line ? (
                    <line x1={0} y1={-3} x2={15} y2={-3} stroke={it.color} strokeWidth={1.6} strokeDasharray={it.dash} />
                  ) : (
                    <rect x={0} y={-8} width={13} height={9} fill={it.color} stroke="#475569" strokeWidth={0.5} />
                  )}
                  <text x={19} y={0} fontSize={9.2} fill="#1e293b">{it.label}</text>
                </g>
              );
            })}
          </g>

          <g transform={`translate(${m2X + 4}, ${H - 36})`}>
            {[
              ...(hasRaster
                ? [
                    { color: '#C4DEC7', label: `${t.nativeForest} (${diagnostic.anio_fin})`, line: false },
                    { color: '#D98C21', label: `${locale === 'es' ? 'Pérdida' : 'Loss'} (${diagnostic.anio_inicio}–${diagnostic.anio_fin})`, line: false },
                    ...(rasterUrls?.tieneFuego
                      ? [
                          { color: '#D94826', label: locale === 'es' ? 'Quemado 1 vez' : 'Burned 1×', line: false },
                          { color: '#7F000D', label: locale === 'es' ? 'Quemado ≥2 veces' : 'Burned ≥2×', line: false },
                        ]
                      : []),
                  ]
                : []),
              { color: '#1B365D', label: t.layerEoo, line: true, dash: '6,3' },
              { color: '#334155', label: `Buffer ${(bufferRadiusM / 1000).toFixed(1)} km`, line: true, dash: '2,2' },
            ].map((it, idx) => {
              const col = idx % 3;
              const row = Math.floor(idx / 3);
              return (
                <g key={it.label} transform={`translate(${col * 185}, ${row * 18})`}>
                  {it.line ? (
                    <line x1={0} y1={-3} x2={15} y2={-3} stroke={it.color} strokeWidth={1.6} strokeDasharray={it.dash} />
                  ) : (
                    <rect x={0} y={-8} width={13} height={9} fill={it.color} stroke="#475569" strokeWidth={0.5} />
                  )}
                  <text x={19} y={0} fontSize={9.2} fill="#1e293b">{it.label}</text>
                </g>
              );
            })}
          </g>
        </svg>
      </div>
    </div>
  );
};
