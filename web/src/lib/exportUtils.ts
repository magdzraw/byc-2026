export function formatLonTick(lon: number, locale: 'es' | 'en' = 'es'): string {
  const abs = Math.abs(lon).toFixed(1);
  if (Math.abs(lon) < 0.05) return '0.0°';
  return lon < 0 ? `${abs}°${locale === 'es' ? 'O' : 'W'}` : `${abs}°E`;
}

export function formatLatTick(lat: number): string {
  const abs = Math.abs(lat).toFixed(1);
  if (Math.abs(lat) < 0.05) return '0.0°';
  return lat < 0 ? `${abs}°S` : `${abs}°N`;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadCsv(rows: Record<string, unknown>[], filename: string): void {
  if (!rows.length) return;
  const cols = Object.keys(rows[0]);
  const esc = (v: unknown) => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))];
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  downloadBlob(blob, filename);
}

export function serializeSvgElement(svgEl: SVGSVGElement): string {
  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(clone);
}

export function downloadSvgElement(svgEl: SVGSVGElement | null, filename: string): void {
  if (!svgEl) return;
  const str = serializeSvgElement(svgEl);
  downloadBlob(new Blob([str], { type: 'image/svg+xml;charset=utf-8' }), filename);
}

/**
 * Rasteriza un SVG vectorial editorial a PNG exactamente a 300 dpi (escala ~3.125x respecto a 96 dpi).
 */
export async function downloadSvgAsPng300Dpi(
  svgEl: SVGSVGElement | null,
  filename: string,
  scaleFactor = 3.125
): Promise<void> {
  if (!svgEl) return;
  const vb = svgEl.viewBox.baseVal;
  const w = vb && vb.width > 0 ? vb.width : svgEl.clientWidth || 1200;
  const h = vb && vb.height > 0 ? vb.height : svgEl.clientHeight || 650;

  const str = serializeSvgElement(svgEl);
  const svgBlob = new Blob([str], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = (e) => reject(e);
      im.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * scaleFactor);
    canvas.height = Math.round(h * scaleFactor);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const pngBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (pngBlob) downloadBlob(pngBlob, filename);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function rgbaToDataUrl(rgba: Uint8ClampedArray, width: number, height: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const imgData = new ImageData(new Uint8ClampedArray(rgba), width, height);
  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL('image/png');
}

function latToMercatorY(latDeg: number): number {
  const clamped = Math.max(-85.051129, Math.min(85.051129, latDeg));
  const rad = (clamped * Math.PI) / 180;
  return Math.log(Math.tan(Math.PI / 4 + rad / 2));
}

export function reprojectRgba4326ToMercator(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  ymin: number,
  ymax: number
): Uint8ClampedArray {
  if (width <= 0 || height <= 0 || ymax <= ymin) return rgba;
  const yMercMax = latToMercatorY(ymax);
  const yMercMin = latToMercatorY(ymin);
  const yMercSpan = yMercMax - yMercMin;
  const latSpan = ymax - ymin;
  if (yMercSpan <= 1e-12 || latSpan <= 1e-12) return rgba;

  const out = new Uint8ClampedArray(width * height * 4);
  const rowBytes = width * 4;
  for (let dstRow = 0; dstRow < height; dstRow++) {
    const fracMerc = (dstRow + 0.5) / height;
    const yMerc = yMercMax - fracMerc * yMercSpan;
    const latDeg = (2 * Math.atan(Math.exp(yMerc)) - Math.PI / 2) * (180 / Math.PI);
    let srcRow = Math.floor(((ymax - latDeg) / latSpan) * height);
    if (srcRow < 0) srcRow = 0;
    else if (srcRow >= height) srcRow = height - 1;
    out.set(rgba.subarray(srcRow * rowBytes, (srcRow + 1) * rowBytes), dstRow * rowBytes);
  }
  return out;
}

/**
 * Remuestrea un buffer RGBA equirectangular (EPSG:4326, filas lineales en grados)
 * a filas lineales en Web Mercator (EPSG:3857) para alineación exacta en capas `type: 'image'` de MapLibre GL.
 */
export function rgba4326ToMercatorDataUrl(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  ymin: number,
  ymax: number
): string {
  const projected = reprojectRgba4326ToMercator(rgba, width, height, ymin, ymax);
  return rgbaToDataUrl(projected, width, height);
}

/** Convierte geometría GeoJSON (Polygon / MultiPolygon) a atributo SVG `d` usando proyector (lon,lat)->(x,y). */
export function geoJsonToSvgPath(
  geojson: any,
  project: (lon: number, lat: number) => [number, number],
  clipBounds?: [number, number, number, number]
): string {
  if (!geojson) return '';
  const feats = geojson.type === 'FeatureCollection' ? geojson.features : [geojson];
  const parts: string[] = [];

  const ringToPath = (ring: number[][]) => {
    if (!ring || ring.length < 2) return;
    if (clipBounds) {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const p of ring) {
        if (p[0] < minX) minX = p[0];
        if (p[0] > maxX) maxX = p[0];
        if (p[1] < minY) minY = p[1];
        if (p[1] > maxY) maxY = p[1];
      }
      if (maxX < clipBounds[0] || minX > clipBounds[2] || maxY < clipBounds[1] || minY > clipBounds[3]) {
        return;
      }
    }
    const [x0, y0] = project(ring[0][0], ring[0][1]);
    let d = `M${x0.toFixed(1)},${y0.toFixed(1)}`;
    for (let i = 1; i < ring.length; i++) {
      const [xi, yi] = project(ring[i][0], ring[i][1]);
      d += `L${xi.toFixed(1)},${yi.toFixed(1)}`;
    }
    d += 'Z';
    parts.push(d);
  };

  for (const f of feats) {
    const g = f?.geometry ?? f;
    if (!g) continue;
    if (g.type === 'Polygon') {
      for (const r of g.coordinates) ringToPath(r);
    } else if (g.type === 'MultiPolygon') {
      for (const poly of g.coordinates) {
        for (const r of poly) ringToPath(r);
      }
    }
  }
  return parts.join(' ');
}
