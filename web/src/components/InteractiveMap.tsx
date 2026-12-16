import React, { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { Layers } from 'lucide-react';
import type {
  BiodiversityResult,
  ConsensusResult,
  EooAooResult,
  LocalityPoint,
  MapBiomasDiagnostic,
  OccurrencePoint,
} from '../types/models';
import { CLUSTER_PALETTE, puyravaudColor } from '../lib/speciesConfig';
import { rgbaToDataUrl } from '../lib/exportUtils';

interface Props {
  localities: LocalityPoint[];
  occurrences: OccurrencePoint[];
  eooAoo: EooAooResult | null;
  biodiversity: BiodiversityResult | null;
  consensus: ConsensusResult | null;
  mapbiomas: MapBiomasDiagnostic | null;
  bufferRadiusM: number;
  className?: string;
}

type BasemapMode = 'light' | 'topo' | 'satellite';

const BASEMAPS: Record<BasemapMode, { label: string; tiles: string[]; attribution: string }> = {
  light: {
    label: 'Claro (Esri)',
    tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}'],
    attribution: 'Tiles &copy; Esri',
  },
  topo: {
    label: 'Topográfico (Esri)',
    tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}'],
    attribution: 'Tiles &copy; Esri',
  },
  satellite: {
    label: 'Satélite (Esri)',
    tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
    attribution: 'Tiles &copy; Esri',
  },
};

function makeCircleGeoJson(lon: number, lat: number, radiusM: number, steps = 40): number[][] {
  const cosLat = Math.cos((lat * Math.PI) / 180);
  const dLat = radiusM / 111_320;
  const dLon = radiusM / (111_320 * cosLat);
  const ring: number[][] = [];
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    ring.push([lon + dLon * Math.cos(a), lat + dLat * Math.sin(a)]);
  }
  return ring;
}

function buildPieSvgString(values: number[], colors: string[], size = 34): string {
  const r = size / 2 - 2;
  const cx = size / 2;
  const cy = size / 2;
  const tot = values.reduce((a, b) => a + b, 0) || 1;
  const maxVal = Math.max(...values);
  if (maxVal / tot >= 0.999) {
    const idx = values.indexOf(maxVal);
    return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg"><circle cx="${cx}" cy="${cy}" r="${r}" fill="${colors[idx % colors.length]}" stroke="#0f172a" stroke-width="1.3"/></svg>`;
  }
  let ang = -Math.PI / 2;
  let paths = '';
  values.forEach((v, idx) => {
    const frac = v / tot;
    if (frac <= 1e-4) return;
    const next = ang + Math.PI * 2 * frac;
    const x1 = cx + r * Math.cos(ang);
    const y1 = cy + r * Math.sin(ang);
    const x2 = cx + r * Math.cos(next);
    const y2 = cy + r * Math.sin(next);
    const la = frac > 0.5 ? 1 : 0;
    paths += `<path d="M ${cx.toFixed(1)} ${cy.toFixed(1)} L ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r.toFixed(1)} ${r.toFixed(1)} 0 ${la} 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z" fill="${colors[idx % colors.length]}" stroke="#0f172a" stroke-width="0.7"/>`;
    ang = next;
  });
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg">${paths}<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#0f172a" stroke-width="1.2"/></svg>`;
}

export const InteractiveMap: React.FC<Props> = ({
  localities,
  occurrences,
  eooAoo,
  biodiversity,
  consensus,
  mapbiomas,
  bufferRadiusM,
  className = 'w-full h-full min-h-[560px]',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const [mapReady, setMapReady] = useState(false);

  const [basemap, setBasemap] = useState<BasemapMode>('topo');
  const [showPanel, setShowPanel] = useState(false);
  const [layers, setLayers] = useState({
    eoo: true,
    aoo: true,
    occurrences: true,
    biodiversity: false,
    rasterLulc: false,
    rasterAmenazas: true,
    buffersMb: true,
    pies: true,
  });

  // Inicializar mapa MapLibre GL
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: {
        version: 8,
        sources: {
          basemap: {
            type: 'raster',
            tiles: BASEMAPS.topo.tiles,
            tileSize: 256,
            attribution: BASEMAPS.topo.attribution,
          },
        },
        layers: [{ id: 'basemap-layer', type: 'raster', source: 'basemap' }],
      },
      center: [-72.1, -37.5],
      zoom: 6.2,
    });
    map.addControl(new maplibregl.NavigationControl(), 'top-left');
    map.addControl(new maplibregl.ScaleControl({ maxWidth: 120, unit: 'metric' }), 'bottom-left');
    map.on('load', () => setMapReady(true));
    mapRef.current = map;

    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
  }, []);

  // Cambiar mapa base sin destruir capas
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const src = map.getSource('basemap') as maplibregl.RasterTileSource | undefined;
    if (src && typeof src.setTiles === 'function') {
      src.setTiles(BASEMAPS[basemap].tiles);
    }
  }, [basemap, mapReady]);

  // Sincronizar todas las capas vectoriales y ráster COG
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const removeIfExists = (layerIds: string[], sourceId: string) => {
      for (const lid of layerIds) {
        if (map.getLayer(lid)) map.removeLayer(lid);
      }
      if (map.getSource(sourceId)) map.removeSource(sourceId);
    };

    // 1. Ráster MapBiomas LULC 2024 y Amenazas+Fuego (ImageSource desde WASM RGBA)
    removeIfExists(['mb-lulc-layer'], 'mb-lulc-src');
    removeIfExists(['mb-amen-layer'], 'mb-amen-src');
    const rp = mapbiomas?.raster_preview;
    if (rp) {
      const [x0, y0, x1, y1] = rp.bounds;
      const coords: [[number, number], [number, number], [number, number], [number, number]] = [
        [x0, y1],
        [x1, y1],
        [x1, y0],
        [x0, y0],
      ];
      map.addSource('mb-lulc-src', {
        type: 'image',
        url: rgbaToDataUrl(rp.lulc_rgba, rp.width, rp.height),
        coordinates: coords,
      });
      map.addLayer({
        id: 'mb-lulc-layer',
        type: 'raster',
        source: 'mb-lulc-src',
        layout: { visibility: layers.rasterLulc ? 'visible' : 'none' },
        paint: { 'raster-opacity': 0.78, 'raster-resampling': 'nearest' },
      });

      map.addSource('mb-amen-src', {
        type: 'image',
        url: rgbaToDataUrl(rp.amenazas_rgba, rp.width, rp.height),
        coordinates: coords,
      });
      map.addLayer({
        id: 'mb-amen-layer',
        type: 'raster',
        source: 'mb-amen-src',
        layout: { visibility: layers.rasterAmenazas ? 'visible' : 'none' },
        paint: { 'raster-opacity': 0.82, 'raster-resampling': 'nearest' },
      });
    }

    // 2. Hexágonos de biodiversidad flora vascular
    removeIfExists(['bio-fill', 'bio-line'], 'bio-src');
    if (biodiversity && biodiversity.cells.length > 0) {
      map.addSource('bio-src', {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: biodiversity.cells
            .filter((c) => c.n_registros > 0)
            .map((c) => ({
              type: 'Feature',
              properties: {
                hex_id: c.hex_id,
                n_registros: c.n_registros,
                riqueza_s: c.riqueza_s,
                shannon_h: c.shannon_h,
                pielou_j: c.pielou_j,
                cobertura_c: c.cobertura_c,
                sp_dominante: c.sp_dominante,
              },
              geometry: { type: 'Polygon', coordinates: [c.ring_wgs84] },
            })),
        },
      });
      map.addLayer({
        id: 'bio-fill',
        type: 'fill',
        source: 'bio-src',
        layout: { visibility: layers.biodiversity ? 'visible' : 'none' },
        paint: {
          'fill-color': [
            'interpolate', ['linear'], ['get', 'shannon_h'],
            0, '#440154',
            1.5, '#31688e',
            2.5, '#35b779',
            3.8, '#fde725',
          ],
          'fill-opacity': 0.52,
        },
      });
      map.addLayer({
        id: 'bio-line',
        type: 'line',
        source: 'bio-src',
        layout: { visibility: layers.biodiversity ? 'visible' : 'none' },
        paint: { 'line-color': '#334155', 'line-width': 0.6 },
      });
    }

    // 3. Celdas AOO 2x2 km
    removeIfExists(['aoo-fill', 'aoo-line'], 'aoo-src');
    if (eooAoo && eooAoo.aoo_2km_squares.length > 0) {
      map.addSource('aoo-src', {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: eooAoo.aoo_2km_squares.map((sq, i) => ({
            type: 'Feature',
            properties: { id: i + 1 },
            geometry: { type: 'Polygon', coordinates: [sq] },
          })),
        },
      });
      map.addLayer({
        id: 'aoo-fill',
        type: 'fill',
        source: 'aoo-src',
        layout: { visibility: layers.aoo ? 'visible' : 'none' },
        paint: { 'fill-color': '#d97706', 'fill-opacity': 0.35 },
      });
      map.addLayer({
        id: 'aoo-line',
        type: 'line',
        source: 'aoo-src',
        layout: { visibility: layers.aoo ? 'visible' : 'none' },
        paint: { 'line-color': '#92400e', 'line-width': 1.0 },
      });
    }

    // 4. Contorno EOO oficial (sin relleno para no saturar visualmente)
    removeIfExists(['eoo-line'], 'eoo-src');
    if (eooAoo && eooAoo.eoo_terrestrial_polys.length > 0) {
      map.addSource('eoo-src', {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: eooAoo.eoo_terrestrial_polys.map((poly) => ({
            type: 'Feature',
            properties: { eoo_km2: eooAoo.eoo_terrestrial_km2 },
            geometry: { type: 'Polygon', coordinates: poly },
          })),
        },
      });
      map.addLayer({
        id: 'eoo-line',
        type: 'line',
        source: 'eoo-src',
        layout: { visibility: layers.eoo ? 'visible' : 'none' },
        paint: { 'line-color': '#1B365D', 'line-width': 2.2, 'line-dasharray': [4, 2.5] },
      });
    }

    // 5. Buffers 7,5 km MapBiomas coloreados por tasa anual r (Puyravaud 2003)
    removeIfExists(['mb-buf-fill', 'mb-buf-line'], 'mb-buf-src');
    if (mapbiomas && mapbiomas.localidades.length > 0) {
      map.addSource('mb-buf-src', {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: mapbiomas.localidades.map((loc) => ({
            type: 'Feature',
            properties: {
              codigo: loc.codigo,
              referencia: loc.referencia,
              comuna: loc.comuna,
              color: puyravaudColor(loc.tasa_puyravaud_r),
              bn: loc.pct_bn_fin,
              pf: loc.pct_pf_fin,
              r: loc.tasa_puyravaud_r,
              umbral: loc.umbral_30_bn,
              fuego: loc.fuego_pct_quemado,
              fmax: loc.fuego_freq_max,
              fult: loc.fuego_ultimo_anio,
              cluster: loc.cluster_dom ?? '',
            },
            geometry: {
              type: 'Polygon',
              coordinates: [makeCircleGeoJson(loc.lon, loc.lat, bufferRadiusM)],
            },
          })),
        },
      });
      map.addLayer({
        id: 'mb-buf-fill',
        type: 'fill',
        source: 'mb-buf-src',
        layout: { visibility: layers.buffersMb ? 'visible' : 'none' },
        paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.28 },
      });
      map.addLayer({
        id: 'mb-buf-line',
        type: 'line',
        source: 'mb-buf-src',
        layout: { visibility: layers.buffersMb ? 'visible' : 'none' },
        paint: { 'line-color': '#0f172a', 'line-width': 1.25 },
      });
    }

    // 6. Ocurrencias GBIF + CSV
    removeIfExists(['occ-pts'], 'occ-src');
    if (occurrences.length > 0) {
      map.addSource('occ-src', {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: occurrences.map((o) => ({
            type: 'Feature',
            properties: { source: o.source, subpoblacion: o.subpoblacion },
            geometry: { type: 'Point', coordinates: [o.lon, o.lat] },
          })),
        },
      });
      map.addLayer({
        id: 'occ-pts',
        type: 'circle',
        source: 'occ-src',
        layout: { visibility: layers.occurrences ? 'visible' : 'none' },
        paint: {
          'circle-radius': 3.5,
          'circle-color': ['match', ['get', 'source'], 'CSV', '#0f172a', '#0f766e'],
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 0.9,
        },
      });
    }

    // 7. Marcadores de localidades (Tortas SVG de STRUCTURE si hay consenso, o marcadores limpios)
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];
    const popByCode = new Map(consensus?.populations.map((p) => [p.pop_name.toUpperCase(), p]) ?? []);
    const mbByCode = new Map(mapbiomas?.localidades.map((l) => [l.codigo.toUpperCase(), l]) ?? []);

    if (layers.pies) {
      localities.forEach((loc, idx) => {
        const pop = popByCode.get(loc.codigo.toUpperCase()) ?? consensus?.populations[idx];
        const mb = mbByCode.get(loc.codigo.toUpperCase());
        const el = document.createElement('div');
        el.style.cursor = 'pointer';
        el.style.display = 'flex';
        el.style.flexDirection = 'column';
        el.style.alignItems = 'center';

        if (pop && consensus) {
          const svg = buildPieSvgString(pop.q, CLUSTER_PALETTE.slice(0, consensus.k), 32);
          el.innerHTML = `${svg}<span style="font-size:10px;font-weight:700;color:#0f172a;background:rgba(255,255,255,0.92);padding:0 3px;border-radius:3px;border:1px solid #94a3b8;margin-top:-2px;">${loc.codigo}</span>`;
        } else {
          el.innerHTML = `<div style="width:10px;height:10px;border-radius:9999px;background:#0f172a;border:2px solid #fff;box-shadow:0 1px 3px rgba(0,0,0,0.4);"></div><span style="font-size:10px;font-weight:700;color:#0f172a;background:rgba(255,255,255,0.9);padding:0 3px;border-radius:3px;border:1px solid #cbd5e1;margin-top:2px;">${loc.codigo}</span>`;
        }

        const mbHtml = mb
          ? `<div style="margin-top:5px;border-top:1px solid #e2e8f0;padding-top:4px;">
              <div><b>Comuna:</b> ${mb.comuna}</div>
              <div><b>BN 2024:</b> ${mb.pct_bn_fin.toFixed(1)}% (${mb.umbral_30_bn}) | <b>r:</b> ${mb.tasa_puyravaud_r !== null ? mb.tasa_puyravaud_r.toFixed(2) + ' %/año' : 's/d'}</div>
              <div><b>Plantaciones:</b> ${mb.pct_pf_fin.toFixed(1)}%${mb.fuego_pct_quemado !== null ? ` | <b>Quemado:</b> ${mb.fuego_pct_quemado.toFixed(1)}%` : ''}</div>
            </div>`
          : '';
        const genHtml = pop && consensus
          ? `<div style="margin-top:5px;border-top:1px solid #e2e8f0;padding-top:4px;">
              <b>Ancestría (K=${consensus.k}):</b> K${pop.cluster_dom} (Q<sub>max</sub>=${pop.q_max.toFixed(2)}, ${pop.estado_mezcla})
            </div>`
          : '';

        const popup = new maplibregl.Popup({ offset: 14 }).setHTML(
          `<div>
            <div style="font-weight:700;font-size:12.5px;">${loc.codigo} — ${loc.referencia}</div>
            <div style="font-family:JetBrains Mono,monospace;font-size:10.5px;color:#475569;">${loc.lat.toFixed(4)}°, ${loc.lon.toFixed(4)}°</div>
            ${mbHtml}${genHtml}
          </div>`
        );

        const mk = new maplibregl.Marker({ element: el, anchor: 'center' })
          .setLngLat([loc.lon, loc.lat])
          .setPopup(popup)
          .addTo(map);
        markersRef.current.push(mk);
      });
    }

    // Ajustar encuadre al conjunto de localidades
    if (localities.length > 0) {
      const bounds = new maplibregl.LngLatBounds();
      localities.forEach((l) => bounds.extend([l.lon, l.lat]));
      if (eooAoo) {
        eooAoo.eoo_terrestrial_polys.forEach((p) => p[0]?.forEach((pt) => bounds.extend([pt[0], pt[1]])));
      }
      map.fitBounds(bounds, { padding: 55, duration: 500, maxZoom: 10 });
    }
  }, [mapReady, localities, occurrences, eooAoo, biodiversity, consensus, mapbiomas, bufferRadiusM, layers]);

  const toggleLayer = (k: keyof typeof layers) => setLayers((prev) => ({ ...prev, [k]: !prev[k] }));
  const activeLayerCount = Object.values(layers).filter(Boolean).length;

  return (
    <div className={`relative bg-slate-100 overflow-hidden ${className}`}>
      <div ref={containerRef} className="w-full h-full" />

      {/* Control de capas y mapa base (esquina superior derecha, colapsado por defecto) */}
      <div className={`absolute top-3 right-3 z-10 ${showPanel ? 'w-64' : 'w-auto'} bg-white/95 backdrop-blur border border-slate-200 rounded-md shadow-sm text-xs`}>
        <button
          onClick={() => setShowPanel((s) => !s)}
          className={`w-full flex items-center justify-between gap-2 px-3 py-2 font-semibold text-slate-800 ${showPanel ? 'border-b border-slate-200' : ''}`}
        >
          <span className="inline-flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-[#0f766e]" />
            {showPanel ? 'Capas del Visor' : `Capas (${activeLayerCount}) · ${BASEMAPS[basemap].label.split(' ')[0]}`}
          </span>
          <span className="text-[11px] text-slate-500">{showPanel ? 'Ocultar' : '▾'}</span>
        </button>

        {showPanel && (
          <div className="p-3 space-y-2.5">
            <div>
              <div className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500 mb-1">Mapa base</div>
              <div className="grid grid-cols-3 gap-1">
                {(Object.keys(BASEMAPS) as BasemapMode[]).map((k) => (
                  <button
                    key={k}
                    onClick={() => setBasemap(k)}
                    className={`px-1.5 py-1 rounded text-[11px] border ${
                      basemap === k
                        ? 'bg-[#0f766e] text-white border-[#0f766e]'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {BASEMAPS[k].label.split(' ')[0]}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5 pt-1 border-t border-slate-100">
              <div className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">Capas temáticas</div>
              {[
                { k: 'eoo' as const, label: 'Contorno EOO oficial (B1)' },
                { k: 'aoo' as const, label: 'Celdas AOO 2×2 km (B2)' },
                { k: 'occurrences' as const, label: 'Ocurrencias GBIF + CSV' },
                { k: 'biodiversity' as const, label: 'Hexágonos Flora (Shannon H’)' },
                { k: 'rasterLulc' as const, label: 'MapBiomas 30 m (2024)', disabled: !mapbiomas?.raster_preview },
                { k: 'rasterAmenazas' as const, label: 'Pérdida BN + Fuego 30 m', disabled: !mapbiomas?.raster_preview },
                { k: 'buffersMb' as const, label: `Buffers ${bufferRadiusM / 1000} km (tasa r)` },
                { k: 'pies' as const, label: consensus ? `Tortas ancestría (K=${consensus.k})` : 'Localidades muestreo' },
              ].map((item) => (
                <label
                  key={item.k}
                  className={`flex items-center gap-2 cursor-pointer ${item.disabled ? 'opacity-45 cursor-not-allowed' : ''}`}
                >
                  <input
                    type="checkbox"
                    disabled={item.disabled}
                    checked={layers[item.k] && !item.disabled}
                    onChange={() => toggleLayer(item.k)}
                    className="rounded border-slate-300 text-[#0f766e] focus:ring-[#0f766e]"
                  />
                  <span className="text-slate-700">{item.label}</span>
                </label>
              ))}
            </div>

            {/* Leyenda compacta de tasa r */}
            <div className="pt-2 border-t border-slate-100 text-[10.5px] text-slate-600 space-y-1">
              <div className="font-semibold text-slate-700">Tasa anual cambio BN (Puyravaud, 2003)</div>
              <div className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#B2182B]" /> Pérdida rápida (&lt; −1,0 %/año)</div>
              <div className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#EF8A62]" /> Pérdida moderada (−1,0 a −0,2)</div>
              <div className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#2D8653]" /> Estable o ganancia (≥ 0,0)</div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
