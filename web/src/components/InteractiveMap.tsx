import React, { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { Crosshair, Layers, Minus, Plus, X, ArrowUpRight } from 'lucide-react';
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

export type MapTheme = 'dark' | 'light';

interface Props {
  localities: LocalityPoint[];
  occurrences: OccurrencePoint[];
  eooAoo: EooAooResult | null;
  biodiversity: BiodiversityResult | null;
  consensus: ConsensusResult | null;
  mapbiomas: MapBiomasDiagnostic | null;
  bufferRadiusM: number;
  theme: MapTheme;
  selectedLocalityCode: string | null;
  onSelectLocality: (code: string) => void;
  onOpenLocalityDetail?: () => void;
  rightPanelOpen?: boolean;
  className?: string;
}

type BasemapMode = 'darkRelief' | 'topo' | 'light' | 'satellite';

const BASEMAPS: Record<
  BasemapMode,
  { label: string; short: string; tiles: string[]; hillshade?: string[]; refTiles?: string[]; attribution: string }
> = {
  darkRelief: {
    label: 'Relieve oscuro',
    short: 'Oscuro',
    tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}'],
    hillshade: ['https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade_Dark/MapServer/tile/{z}/{y}/{x}'],
    refTiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}'],
    attribution: 'Tiles &copy; Esri',
  },
  topo: {
    label: 'Topográfico (Esri)',
    short: 'Topo',
    tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}'],
    attribution: 'Tiles &copy; Esri',
  },
  light: {
    label: 'Claro (Esri)',
    short: 'Claro',
    tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}'],
    refTiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}'],
    attribution: 'Tiles &copy; Esri',
  },
  satellite: {
    label: 'Satélite (Esri)',
    short: 'Satélite',
    tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
    attribution: 'Tiles &copy; Esri',
  },
};

function makeCircleGeoJson(lon: number, lat: number, radiusM: number, steps = 44): number[][] {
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

function buildPieSvgString(values: number[], colors: string[], size = 28, selected = false): string {
  const r = size / 2 - 2.5;
  const cx = size / 2;
  const cy = size / 2;
  const tot = values.reduce((a, b) => a + b, 0) || 1;
  const maxVal = Math.max(...values);
  const stroke = selected ? '#F97316' : '#ffffff';
  const sw = selected ? '2' : '1.2';
  if (maxVal / tot >= 0.999) {
    const idx = values.indexOf(maxVal);
    return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg"><circle cx="${cx}" cy="${cy}" r="${r}" fill="${colors[idx % colors.length]}" stroke="${stroke}" stroke-width="${sw}"/></svg>`;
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
    paths += `<path d="M ${cx.toFixed(1)} ${cy.toFixed(1)} L ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r.toFixed(1)} ${r.toFixed(1)} 0 ${la} 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z" fill="${colors[idx % colors.length]}" stroke="#0A0D0E" stroke-width="0.6"/>`;
    ang = next;
  });
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg">${paths}<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${stroke}" stroke-width="${sw}"/></svg>`;
}

/** Mini diagrama técnico SVG en líneas finas blancas para la tarjeta flotante sobre el mapa */
const LocalityMiniGlyph: React.FC<{ bn: number; pf: number; fuego: number | null }> = ({ bn, pf, fuego }) => {
  const bnH = Math.max(6, Math.round((Math.min(100, bn) / 100) * 44));
  const pfH = Math.max(4, Math.round((Math.min(100, pf) / 100) * 44));
  const fgH = fuego !== null ? Math.max(3, Math.round((Math.min(100, fuego) / 100) * 44)) : 0;
  return (
    <svg width="64" height="58" viewBox="0 0 64 58" fill="none" className="shrink-0 opacity-90">
      {/* Marco topográfico técnico */}
      <line x1="4" y1="50" x2="60" y2="50" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1" />
      <line x1="4" y1="35" x2="60" y2="35" stroke="currentColor" strokeOpacity="0.16" strokeWidth="0.8" strokeDasharray="2 2" />
      <line x1="4" y1="20" x2="60" y2="20" stroke="currentColor" strokeOpacity="0.16" strokeWidth="0.8" strokeDasharray="2 2" />
      {/* Columna Bosque Nativo */}
      <rect x="10" y={50 - bnH} width="11" height={bnH} stroke="currentColor" strokeWidth="1.2" fill="currentColor" fillOpacity="0.14" />
      <line x1="10" y1={50 - bnH} x2="21" y2={50} stroke="currentColor" strokeOpacity="0.35" strokeWidth="0.7" />
      {/* Columna Plantaciones */}
      <rect x="27" y={50 - pfH} width="11" height={pfH} stroke="currentColor" strokeOpacity="0.7" strokeWidth="1.1" fill="none" />
      {/* Columna Fuego */}
      {fgH > 0 ? (
        <rect x="44" y={50 - fgH} width="11" height={fgH} stroke="#F97316" strokeWidth="1.2" fill="#F97316" fillOpacity="0.22" />
      ) : (
        <line x1="44" y1="50" x2="55" y2="50" stroke="currentColor" strokeOpacity="0.4" strokeWidth="1.2" />
      )}
      <text x="15.5" y="57" textAnchor="middle" fill="currentColor" fillOpacity="0.6" fontSize="6.5" fontFamily="IBM Plex Mono">BN</text>
      <text x="32.5" y="57" textAnchor="middle" fill="currentColor" fillOpacity="0.6" fontSize="6.5" fontFamily="IBM Plex Mono">PF</text>
      <text x="49.5" y="57" textAnchor="middle" fill="#F97316" fillOpacity="0.85" fontSize="6.5" fontFamily="IBM Plex Mono">FG</text>
    </svg>
  );
};

export const InteractiveMap: React.FC<Props> = ({
  localities,
  occurrences,
  eooAoo,
  biodiversity,
  consensus,
  mapbiomas,
  bufferRadiusM,
  theme,
  selectedLocalityCode,
  onSelectLocality,
  onOpenLocalityDetail,
  rightPanelOpen = true,
  className = 'w-full h-full',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const lastFittedSpeciesSig = useRef<string>('');
  const [mapReady, setMapReady] = useState(false);

  const [basemap, setBasemap] = useState<BasemapMode>(theme === 'dark' ? 'darkRelief' : 'topo');
  const [showLayerMenu, setShowLayerMenu] = useState(false);
  const [showMiniCard, setShowMiniCard] = useState(true);
  const [scaleBarKm, setScaleBarKm] = useState<number>(200);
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

  // Sincronizar mapa base cuando cambia el tema global oscuro/claro
  useEffect(() => {
    setBasemap((prev) => {
      if (theme === 'dark' && (prev === 'topo' || prev === 'light')) return 'darkRelief';
      if (theme === 'light' && prev === 'darkRelief') return 'topo';
      return prev;
    });
  }, [theme]);

  // Calcular escala cartográfica dinámica para la barra superior
  const updateDynamicScale = (map: maplibregl.Map) => {
    const center = map.getCenter();
    const zoom = map.getZoom();
    const metersPerPixel = (156543.03392 * Math.cos((center.lat * Math.PI) / 180)) / Math.pow(2, zoom);
    const targetMeters = metersPerPixel * 160;
    const niceSteps = [5, 10, 20, 50, 100, 200, 500, 1000];
    const km = targetMeters / 1000;
    const picked = niceSteps.find((s) => s >= km * 0.7) ?? 500;
    setScaleBarKm(picked);
  };

  // Inicializar MapLibre GL
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const initialMode: BasemapMode = theme === 'dark' ? 'darkRelief' : 'topo';
    const bm = BASEMAPS[initialMode];

    const sources: Record<string, any> = {
      basemap: {
        type: 'raster',
        tiles: bm.tiles,
        tileSize: 256,
        attribution: bm.attribution,
      },
      hillshade: {
        type: 'raster',
        tiles: BASEMAPS.darkRelief.hillshade!,
        tileSize: 256,
      },
      reflabels: {
        type: 'raster',
        tiles: BASEMAPS.darkRelief.refTiles!,
        tileSize: 256,
      },
    };

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: {
        version: 8,
        sources,
        layers: [
          {
            id: 'basemap-layer',
            type: 'raster',
            source: 'basemap',
            paint: { 'raster-contrast': initialMode === 'darkRelief' ? 0.12 : 0 },
          },
          {
            id: 'hillshade-layer',
            type: 'raster',
            source: 'hillshade',
            layout: { visibility: initialMode === 'darkRelief' ? 'visible' : 'none' },
            paint: { 'raster-opacity': 0.42 },
          },
          {
            id: 'reflabels-layer',
            type: 'raster',
            source: 'reflabels',
            layout: { visibility: initialMode === 'darkRelief' ? 'visible' : 'none' },
            paint: { 'raster-opacity': 0.78 },
          },
        ],
      },
      center: [-72.1, -37.5],
      zoom: 6.1,
      attributionControl: { compact: true },
    });

    map.on('load', () => {
      setMapReady(true);
      updateDynamicScale(map);
    });
    map.on('zoomend', () => updateDynamicScale(map));
    map.on('moveend', () => updateDynamicScale(map));
    mapRef.current = map;

    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
  }, []);

  // Actualizar mapa base cuando el usuario o el tema lo cambia
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const bm = BASEMAPS[basemap];
    const src = map.getSource('basemap') as maplibregl.RasterTileSource | undefined;
    if (src && typeof src.setTiles === 'function') {
      src.setTiles(bm.tiles);
    }
    if (map.getLayer('basemap-layer')) {
      map.setPaintProperty('basemap-layer', 'raster-contrast', basemap === 'darkRelief' ? 0.12 : 0);
    }
    if (map.getLayer('hillshade-layer')) {
      map.setLayoutProperty('hillshade-layer', 'visibility', basemap === 'darkRelief' ? 'visible' : 'none');
    }
    if (map.getLayer('reflabels-layer')) {
      const refSrc = map.getSource('reflabels') as maplibregl.RasterTileSource | undefined;
      if (bm.refTiles && refSrc && typeof refSrc.setTiles === 'function') {
        refSrc.setTiles(bm.refTiles);
        map.setLayoutProperty('reflabels-layer', 'visibility', 'visible');
      } else {
        map.setLayoutProperty('reflabels-layer', 'visibility', 'none');
      }
    }
  }, [basemap, mapReady]);

  // Sincronizar capas vectoriales, ráster COG y marcadores
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const removeIfExists = (layerIds: string[], sourceId: string) => {
      for (const lid of layerIds) {
        if (map.getLayer(lid)) map.removeLayer(lid);
      }
      if (map.getSource(sourceId)) map.removeSource(sourceId);
    };

    // 1. Ráster MapBiomas 30 m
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
        paint: { 'raster-opacity': 0.72, 'raster-resampling': 'nearest' },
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
        paint: { 'raster-opacity': basemap === 'darkRelief' ? 0.76 : 0.80, 'raster-resampling': 'nearest' },
      });
    }

    // 2. Hexágonos Flora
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
              properties: { shannon_h: c.shannon_h },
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
            0, '#134e4a',
            1.5, '#0f766e',
            2.5, '#22c55e',
            3.8, '#bef264',
          ],
          'fill-opacity': 0.45,
        },
      });
      map.addLayer({
        id: 'bio-line',
        type: 'line',
        source: 'bio-src',
        layout: { visibility: layers.biodiversity ? 'visible' : 'none' },
        paint: { 'line-color': 'rgba(255,255,255,0.25)', 'line-width': 0.6 },
      });
    }

    // 3. Polígono EOO Terrestre en Naranja Foco (#EA580C — inspiración Geospatial Asset Intelligence)
    removeIfExists(['eoo-fill', 'eoo-line'], 'eoo-src');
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
        id: 'eoo-fill',
        type: 'fill',
        source: 'eoo-src',
        layout: { visibility: layers.eoo ? 'visible' : 'none' },
        paint: {
          'fill-color': '#EA580C',
          'fill-opacity': basemap === 'darkRelief' ? 0.16 : 0.11,
        },
      });
      map.addLayer({
        id: 'eoo-line',
        type: 'line',
        source: 'eoo-src',
        layout: { visibility: layers.eoo ? 'visible' : 'none' },
        paint: {
          'line-color': '#F97316',
          'line-width': 2.0,
          'line-dasharray': [5, 3],
        },
      });
    }

    // 4. Celdas AOO 2×2 km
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
        paint: { 'fill-color': '#F97316', 'fill-opacity': 0.30 },
      });
      map.addLayer({
        id: 'aoo-line',
        type: 'line',
        source: 'aoo-src',
        layout: { visibility: layers.aoo ? 'visible' : 'none' },
        paint: { 'line-color': '#FDBA74', 'line-width': 0.9 },
      });
    }

    // 5. Buffers 7,5 km MapBiomas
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
              color: puyravaudColor(loc.tasa_puyravaud_r),
              selected: loc.codigo.toUpperCase() === selectedLocalityCode?.toUpperCase() ? 1 : 0,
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
        paint: {
          'fill-color': ['get', 'color'],
          'fill-opacity': ['case', ['==', ['get', 'selected'], 1], 0.42, 0.22],
        },
      });
      map.addLayer({
        id: 'mb-buf-line',
        type: 'line',
        source: 'mb-buf-src',
        layout: { visibility: layers.buffersMb ? 'visible' : 'none' },
        paint: {
          'line-color': [
            'case',
            ['==', ['get', 'selected'], 1],
            '#FFFFFF',
            basemap === 'darkRelief' ? 'rgba(255,255,255,0.45)' : '#14221E',
          ],
          'line-width': ['case', ['==', ['get', 'selected'], 1], 2.0, 1.0],
        },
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
            properties: { source: o.source },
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
          'circle-radius': 2.8,
          'circle-color': ['match', ['get', 'source'], 'CSV', '#F97316', '#34D399'],
          'circle-stroke-color': '#0A0D0E',
          'circle-stroke-width': 0.8,
          'circle-opacity': 0.85,
        },
      });
    }

    // 7. Marcadores geométricos de localidades (estilo Geospatial Asset Intelligence)
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];
    const popByCode = new Map(consensus?.populations.map((p) => [p.pop_name.toUpperCase(), p]) ?? []);

    if (layers.pies) {
      localities.forEach((loc, idx) => {
        const isSelected = loc.codigo.toUpperCase() === selectedLocalityCode?.toUpperCase();
        const pop = popByCode.get(loc.codigo.toUpperCase()) ?? consensus?.populations[idx];
        const el = document.createElement('div');
        el.style.cursor = 'pointer';
        el.style.display = 'flex';
        el.style.flexDirection = 'column';
        el.style.alignItems = 'center';
        el.style.zIndex = isSelected ? '20' : '5';

        const labelBg = isSelected
          ? '#F97316'
          : basemap === 'darkRelief'
            ? 'rgba(14, 18, 20, 0.88)'
            : 'rgba(255, 255, 255, 0.92)';
        const labelText = isSelected ? '#FFFFFF' : basemap === 'darkRelief' ? '#F3F6F5' : '#14221E';
        const labelBorder = isSelected
          ? '#FDBA74'
          : basemap === 'darkRelief'
            ? 'rgba(255,255,255,0.18)'
            : '#CBD5E1';

        if (pop && consensus) {
          const svg = buildPieSvgString(pop.q, CLUSTER_PALETTE.slice(0, consensus.k), isSelected ? 34 : 28, isSelected);
          el.innerHTML = `${svg}<span style="font-family:'IBM Plex Mono',monospace;font-size:9.5px;font-weight:600;color:${labelText};background:${labelBg};padding:1px 4px;border-radius:4px;border:1px solid ${labelBorder};margin-top:-1px;letter-spacing:0.02em;">${loc.codigo}</span>`;
        } else {
          // Marcador cuadrado geométrico sobrio (idéntico a los nodos de licencia de la referencia)
          const boxSize = isSelected ? 14 : 10;
          const boxBg = isSelected ? '#F97316' : basemap === 'darkRelief' ? '#14181A' : '#1E6B47';
          const boxBorder = isSelected ? '#FFFFFF' : basemap === 'darkRelief' ? '#F3F6F5' : '#FFFFFF';
          const ring = isSelected ? 'box-shadow:0 0 0 4px rgba(249,115,22,0.32);' : 'box-shadow:0 2px 6px rgba(0,0,0,0.45);';
          el.innerHTML = `<div style="width:${boxSize}px;height:${boxSize}px;border-radius:2px;background:${boxBg};border:1.8px solid ${boxBorder};${ring}transition:transform 150ms;"></div><span style="font-family:'IBM Plex Mono',monospace;font-size:9.5px;font-weight:600;color:${labelText};background:${labelBg};padding:1px 4px;border-radius:4px;border:1px solid ${labelBorder};margin-top:3px;">${loc.codigo}</span>`;
        }

        el.addEventListener('click', (e) => {
          e.stopPropagation();
          onSelectLocality(loc.codigo);
          setShowMiniCard(true);
        });

        const mk = new maplibregl.Marker({ element: el, anchor: 'center' })
          .setLngLat([loc.lon, loc.lat])
          .addTo(map);
        markersRef.current.push(mk);
      });
    }

    // Ajustar encuadre al cambiar de especie (dejando padding para los paneles flotantes)
    const sig = localities.map((l) => l.codigo).join(',') + '|' + (eooAoo?.eoo_terrestrial_km2 ?? '');
    if (localities.length > 0 && lastFittedSpeciesSig.current !== sig) {
      lastFittedSpeciesSig.current = sig;
      const bounds = new maplibregl.LngLatBounds();
      localities.forEach((l) => bounds.extend([l.lon, l.lat]));
      if (eooAoo) {
        eooAoo.eoo_terrestrial_polys.forEach((p) => p[0]?.forEach((pt) => bounds.extend([pt[0], pt[1]])));
      }
      map.fitBounds(bounds, {
        padding: { top: 80, bottom: 90, left: 390, right: rightPanelOpen ? 360 : 80 },
        duration: 600,
        maxZoom: 9.2,
      });
    }
  }, [
    mapReady,
    localities,
    occurrences,
    eooAoo,
    biodiversity,
    consensus,
    mapbiomas,
    bufferRadiusM,
    layers,
    basemap,
    selectedLocalityCode,
    rightPanelOpen,
  ]);

  // Centrar suavemente cuando el usuario cambia la localidad activa con ← → o buscador
  const prevSelRef = useRef<string | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !selectedLocalityCode) return;
    if (prevSelRef.current === selectedLocalityCode) return;
    const isInitialAutoSelect = prevSelRef.current === null;
    prevSelRef.current = selectedLocalityCode;
    if (isInitialAutoSelect) return;

    const loc = localities.find((l) => l.codigo.toUpperCase() === selectedLocalityCode.toUpperCase());
    if (loc) {
      map.easeTo({
        center: [loc.lon, loc.lat],
        zoom: Math.max(map.getZoom(), 7.6),
        duration: 550,
      });
    }
  }, [selectedLocalityCode, localities, mapReady]);

  const handleFitExtent = () => {
    const map = mapRef.current;
    if (!map || localities.length === 0) return;
    const bounds = new maplibregl.LngLatBounds();
    localities.forEach((l) => bounds.extend([l.lon, l.lat]));
    if (eooAoo) {
      eooAoo.eoo_terrestrial_polys.forEach((p) => p[0]?.forEach((pt) => bounds.extend([pt[0], pt[1]])));
    }
    map.fitBounds(bounds, {
      padding: { top: 80, bottom: 90, left: 390, right: rightPanelOpen ? 360 : 80 },
      duration: 550,
      maxZoom: 9.2,
    });
  };

  const selectedLoc = useMemo(
    () => localities.find((l) => l.codigo.toUpperCase() === selectedLocalityCode?.toUpperCase()) ?? localities[0] ?? null,
    [localities, selectedLocalityCode]
  );
  const selectedThreat = useMemo(
    () =>
      selectedLoc
        ? mapbiomas?.localidades.find((l) => l.codigo.toUpperCase() === selectedLoc.codigo.toUpperCase()) ?? null
        : null,
    [mapbiomas, selectedLoc]
  );

  const toggleLayer = (k: keyof typeof layers) => setLayers((prev) => ({ ...prev, [k]: !prev[k] }));
  const activeLayerCount = Object.values(layers).filter(Boolean).length;

  return (
    <div className={`relative bg-[#E5ECE9] dark:bg-[#0A0D0E] overflow-hidden ${className}`}>
      <div ref={containerRef} className="w-full h-full" />

      {/* Escala cartográfica superior minimalista (estilo Dribbble referencia) */}
      <div className="hidden md:flex pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 z-10 flex-col items-center">
        <div className="flex items-center justify-between w-40 text-[10px] font-mono text-[#14221E]/75 dark:text-[#F3F6F5]/65 mb-1">
          <span>0</span>
          <span>{Math.round(scaleBarKm / 2)}</span>
          <span>{scaleBarKm} km</span>
        </div>
        <div className="w-40 h-1.5 border-b border-l border-r border-[#14221E]/55 dark:border-[#F3F6F5]/45 relative">
          <span className="absolute left-1/2 bottom-0 h-1.5 border-l border-[#14221E]/45 dark:border-[#F3F6F5]/40" />
        </div>
      </div>

      {/* Cápsula flotante de controles de zoom, encuadre y capas */}
      <div
        className={`absolute top-4 z-20 transition-all duration-200 ${
          rightPanelOpen ? 'right-4 lg:right-[366px]' : 'right-4'
        }`}
      >
        <div className="flex items-center gap-1 rounded-full px-1.5 py-1 glass-panel border border-[#D5DDD9] dark:border-white/[0.10]">
          <button
            onClick={() => mapRef.current?.zoomIn({ duration: 250 })}
            className="w-7 h-7 rounded-full flex items-center justify-center text-[#14221E] dark:text-[#F3F6F5] hover:bg-black/5 dark:hover:bg-white/10"
            title="Acercar"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => mapRef.current?.zoomOut({ duration: 250 })}
            className="w-7 h-7 rounded-full flex items-center justify-center text-[#14221E] dark:text-[#F3F6F5] hover:bg-black/5 dark:hover:bg-white/10"
            title="Alejar"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={handleFitExtent}
            className="w-7 h-7 rounded-full flex items-center justify-center text-[#14221E] dark:text-[#F3F6F5] hover:bg-black/5 dark:hover:bg-white/10"
            title="Centrar extensión de la especie"
          >
            <Crosshair className="w-3.5 h-3.5" />
          </button>
          <div className="w-px h-4 bg-black/10 dark:bg-white/15 mx-0.5" />
          <button
            onClick={() => setShowLayerMenu((s) => !s)}
            className={`h-7 px-2.5 rounded-full flex items-center gap-1.5 text-[11px] font-medium transition-colors ${
              showLayerMenu
                ? 'bg-[#EA580C] text-white'
                : 'text-[#14221E] dark:text-[#F3F6F5] hover:bg-black/5 dark:hover:bg-white/10'
            }`}
            title="Capas y mapa base"
          >
            <Layers className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{activeLayerCount}</span>
          </button>
        </div>

        {/* Menú desplegable de capas y mapa base */}
        {showLayerMenu && (
          <div className="mt-2 w-64 rounded-2xl p-3.5 glass-panel border border-[#D5DDD9] dark:border-white/[0.10] text-xs space-y-3">
            <div>
              <div className="text-[11px] font-medium text-[#546660] dark:text-[#8F9C98] mb-1.5">Mapa base</div>
              <div className="grid grid-cols-2 gap-1">
                {(Object.keys(BASEMAPS) as BasemapMode[]).map((k) => (
                  <button
                    key={k}
                    onClick={() => setBasemap(k)}
                    className={`px-2 py-1.5 rounded-lg text-[11px] font-medium transition-colors ${
                      basemap === k
                        ? 'bg-[#1E6B47] text-white'
                        : 'bg-black/[0.04] dark:bg-white/[0.06] text-[#14221E] dark:text-[#D5DFDC] hover:bg-black/10 dark:hover:bg-white/12'
                    }`}
                  >
                    {BASEMAPS[k].short}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5 pt-2 border-t border-black/10 dark:border-white/10">
              <div className="text-[11px] font-medium text-[#546660] dark:text-[#8F9C98]">Capas geoespaciales</div>
              {[
                { k: 'eoo' as const, label: 'Área EOO en foco (B1)' },
                { k: 'aoo' as const, label: 'Celdas AOO 2×2 km (B2)' },
                { k: 'occurrences' as const, label: 'Ocurrencias GBIF + CSV' },
                { k: 'biodiversity' as const, label: 'Hexágonos flora (Shannon)' },
                { k: 'rasterLulc' as const, label: 'MapBiomas 30 m (2024)', disabled: !mapbiomas?.raster_preview },
                { k: 'rasterAmenazas' as const, label: 'Pérdida BN + Fuego 30 m', disabled: !mapbiomas?.raster_preview },
                { k: 'buffersMb' as const, label: `Buffers ${bufferRadiusM / 1000} km (tasa r)` },
                { k: 'pies' as const, label: consensus ? `Ancestría (K=${consensus.k})` : 'Localidades muestreo' },
              ].map((item) => (
                <label
                  key={item.k}
                  className={`flex items-center gap-2 cursor-pointer py-0.5 ${item.disabled ? 'opacity-40 cursor-not-allowed' : ''}`}
                >
                  <input
                    type="checkbox"
                    disabled={item.disabled}
                    checked={layers[item.k] && !item.disabled}
                    onChange={() => toggleLayer(item.k)}
                    className="rounded border-slate-400 accent-[#EA580C]"
                  />
                  <span className="text-[#14221E] dark:text-[#E2EAE7]">{item.label}</span>
                </label>
              ))}
            </div>

            <div className="pt-2 border-t border-black/10 dark:border-white/10 text-[10.5px] text-[#546660] dark:text-[#8F9C98] space-y-1">
              <div className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-sm bg-[#EA580C]" /> EOO en foco / pérdida rápida</div>
              <div className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-sm bg-[#EF8A62]" /> Pérdida moderada (−1,0 a −0,2)</div>
              <div className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-sm bg-[#2D8653]" /> Bosque nativo estable</div>
            </div>
          </div>
        )}
      </div>

      {/* Tarjeta flotante contextual sobre el mapa para la localidad en foco (inspiración Captura 1 y 2) */}
      {showMiniCard && selectedLoc && (
        <div
          className={`hidden xl:block absolute bottom-5 z-10 w-[238px] rounded-2xl p-3.5 glass-panel border border-[#D5DDD9] dark:border-white/[0.12] transition-all ${
            rightPanelOpen ? 'right-[366px]' : 'right-5'
          }`}
        >
          <div className="flex items-center justify-between text-[10px] font-mono text-[#546660] dark:text-[#8F9C98] mb-2">
            <span>LOC · {selectedLoc.codigo}</span>
            <div className="flex items-center gap-1">
              {onOpenLocalityDetail && (
                <button
                  onClick={onOpenLocalityDetail}
                  className="w-5 h-5 rounded-md flex items-center justify-center bg-black/[0.05] dark:bg-white/[0.08] text-[#14221E] dark:text-[#F3F6F5] hover:bg-black/10 dark:hover:bg-white/15"
                  title="Abrir ficha detallada"
                >
                  <ArrowUpRight className="w-3 h-3" />
                </button>
              )}
              <button
                onClick={() => setShowMiniCard(false)}
                className="w-5 h-5 rounded-md flex items-center justify-center bg-black/[0.05] dark:bg-white/[0.08] text-[#14221E] dark:text-[#F3F6F5] hover:bg-black/10 dark:hover:bg-white/15"
                title="Cerrar vista rápida"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          </div>

          <div className="flex items-end justify-between gap-2">
            <div className="min-w-0">
              <div className="text-base font-light tracking-tight text-[#14221E] dark:text-[#F3F6F5] leading-tight truncate">
                {selectedLoc.referencia}
              </div>
              <div className="text-[11px] text-[#546660] dark:text-[#8F9C98] mt-0.5 truncate">
                {selectedThreat?.comuna ?? 'Chile'}
              </div>
            </div>
            {selectedThreat && (
              <div className="text-[#14221E] dark:text-[#F3F6F5]">
                <LocalityMiniGlyph
                  bn={selectedThreat.pct_bn_fin}
                  pf={selectedThreat.pct_pf_fin}
                  fuego={selectedThreat.fuego_pct_quemado}
                />
              </div>
            )}
          </div>

          <div className="mt-3 pt-2.5 border-t border-black/10 dark:border-white/10 flex items-center justify-between gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium ${
                selectedThreat && selectedThreat.pct_bn_fin < 30
                  ? 'bg-[#EA580C]/15 text-[#EA580C] dark:text-[#FB923C]'
                  : 'bg-[#1E6B47]/15 text-[#1E6B47] dark:text-[#6EE7B7]'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  selectedThreat && selectedThreat.pct_bn_fin < 30 ? 'bg-[#F97316]' : 'bg-[#34D399]'
                }`}
              />
              {selectedThreat
                ? selectedThreat.pct_bn_fin < 30
                  ? 'Bajo 30% BN'
                  : `BN ${selectedThreat.pct_bn_fin.toFixed(0)}%`
                : 'Sitio activo'}
            </span>
            <div className="text-right font-mono text-[9.5px] leading-tight text-[#546660] dark:text-[#8F9C98]">
              <div>{Math.abs(selectedLoc.lat).toFixed(4)}° S</div>
              <div>{Math.abs(selectedLoc.lon).toFixed(4)}° W</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
