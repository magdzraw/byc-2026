"""
Descarga y simplifica capas cartográficas globales de dominio público (Natural Earth)
usando únicamente la biblioteca estándar de Python (sin dependencias externas)
para habilitar recorte terrestre mundial (EOO), insertos globales y centroides de
referencia estilo CoordinateCleaner en la aplicación web BYC-2026.

Salidas en web/public/data/:
  - world_land_50m.geojson        (<= 650 KB, máscaras terrestres 1:50m simplificadas)
  - world_countries_110m.geojson  (<= 220 KB, límites nacionales 1:110m para insertos)
  - reference_centroids.json      (~20 KB, instituciones/herbarios + centroides de países)
"""

from __future__ import annotations

import json
import math
import pathlib
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "web" / "public" / "data"
OUT_DIR.mkdir(parents=True, exist_ok=True)

NE_LAND_50M_URL = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_land.geojson"
NE_COUNTRIES_110M_URL = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson"

REFERENCE_INSTITUTIONS = [
    {"name": "GBIF HQ (Copenhagen)", "lat": 55.7024, "lon": 12.5597, "radiusKm": 1.5, "kind": "institution"},
    {"name": "Royal Botanic Gardens Kew", "lat": 51.4787, "lon": -0.2956, "radiusKm": 1.5, "kind": "institution"},
    {"name": "Natural History Museum London", "lat": 51.4967, "lon": -0.1764, "radiusKm": 1.0, "kind": "institution"},
    {"name": "MNHN Paris", "lat": 48.8422, "lon": 2.3563, "radiusKm": 1.0, "kind": "institution"},
    {"name": "Smithsonian NMNH (Washington DC)", "lat": 38.8913, "lon": -77.0261, "radiusKm": 1.0, "kind": "institution"},
    {"name": "Missouri Botanical Garden (MO)", "lat": 38.6128, "lon": -90.2594, "radiusKm": 1.0, "kind": "institution"},
    {"name": "New York Botanical Garden (NY)", "lat": 40.8624, "lon": -73.8772, "radiusKm": 1.0, "kind": "institution"},
    {"name": "MNHN / Herbario SGO (Santiago)", "lat": -33.4422, "lon": -70.6819, "radiusKm": 1.2, "kind": "institution"},
    {"name": "Herbario CONC (UdeC)", "lat": -36.8286, "lon": -73.0358, "radiusKm": 0.6, "kind": "institution"},
    {"name": "Jardim Botanico do Rio de Janeiro (RB)", "lat": -22.9675, "lon": -43.2249, "radiusKm": 1.0, "kind": "institution"},
    {"name": "UNAM Herbario MEXU", "lat": 19.3228, "lon": -99.1932, "radiusKm": 1.0, "kind": "institution"},
]


def fetch_json(url: str) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": "BYC-2026-DataPrep/1.2"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        return json.loads(resp.read().decode("utf-8"))


def point_line_dist_sq(px: float, py: float, ax: float, ay: float, bx: float, by: float) -> float:
    dx = bx - ax
    dy = by - ay
    len_sq = dx * dx + dy * dy
    if len_sq <= 1e-18:
        return (px - ax) ** 2 + (py - ay) ** 2
    t = ((px - ax) * dx + (py - ay) * dy) / len_sq
    t = 0.0 if t < 0.0 else (1.0 if t > 1.0 else t)
    proj_x = ax + t * dx
    proj_y = ay + t * dy
    return (px - proj_x) ** 2 + (py - proj_y) ** 2


def rdp_open(pts: list[list[float]], tol_sq: float) -> list[list[float]]:
    n = len(pts)
    if n <= 2:
        return pts
    keep = [False] * n
    keep[0] = True
    keep[-1] = True
    stack = [(0, n - 1)]
    while stack:
        s, e = stack.pop()
        if e - s <= 1:
            continue
        ax, ay = pts[s][0], pts[s][1]
        bx, by = pts[e][0], pts[e][1]
        max_d = -1.0
        idx = -1
        for i in range(s + 1, e):
            d = point_line_dist_sq(pts[i][0], pts[i][1], ax, ay, bx, by)
            if d > max_d:
                max_d = d
                idx = i
        if max_d > tol_sq and idx != -1:
            keep[idx] = True
            stack.append((s, idx))
            stack.append((idx, e))
    return [pts[i] for i in range(n) if keep[i]]


def simplify_ring(ring: list[list[float]], tol: float, ndigits: int) -> list[list[float]] | None:
    if len(ring) < 4:
        return None
    pts = ring[:-1] if ring[0] == ring[-1] else list(ring)
    if len(pts) < 3:
        return None
    p0x, p0y = pts[0][0], pts[0][1]
    far_idx = max(range(1, len(pts)), key=lambda i: (pts[i][0] - p0x) ** 2 + (pts[i][1] - p0y) ** 2)
    tol_sq = tol * tol
    first_half = rdp_open(pts[: far_idx + 1], tol_sq)
    second_half = rdp_open(pts[far_idx:] + [pts[0]], tol_sq)
    merged = first_half[:-1] + second_half
    rounded: list[list[float]] = []
    for p in merged:
        rp = [round(float(p[0]), ndigits), round(float(p[1]), ndigits)]
        if not rounded or rounded[-1] != rp:
            rounded.append(rp)
    if len(rounded) < 3:
        return None
    if rounded[0] != rounded[-1]:
        rounded.append(rounded[0])
    if len(rounded) < 4:
        return None
    return rounded


def ring_signed_area(ring: list[list[float]]) -> float:
    area = 0.0
    n = len(ring)
    for i in range(n - 1):
        area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1]
    return 0.5 * area


def ring_centroid(ring: list[list[float]]) -> tuple[float, float]:
    a = ring_signed_area(ring)
    if abs(a) < 1e-12:
        xs = [p[0] for p in ring]
        ys = [p[1] for p in ring]
        return (sum(xs) / len(xs), sum(ys) / len(ys))
    cx = 0.0
    cy = 0.0
    for i in range(len(ring) - 1):
        x0, y0 = ring[i][0], ring[i][1]
        x1, y1 = ring[i + 1][0], ring[i + 1][1]
        cross = x0 * y1 - x1 * y0
        cx += (x0 + x1) * cross
        cy += (y0 + y1) * cross
    return (cx / (6.0 * a), cy / (6.0 * a))


def simplify_polygon_coords(poly: list[list[list[float]]], tol: float, ndigits: int, min_area: float) -> list[list[list[float]]] | None:
    if not poly:
        return None
    outer_raw = poly[0]
    if abs(ring_signed_area(outer_raw)) < min_area:
        return None
    outer = simplify_ring(outer_raw, tol, ndigits)
    if not outer or abs(ring_signed_area(outer)) < min_area * 0.5:
        return None
    rings = [outer]
    for hole_raw in poly[1:]:
        if abs(ring_signed_area(hole_raw)) < max(min_area, 0.02):
            continue
        hole = simplify_ring(hole_raw, tol, ndigits)
        if hole:
            rings.append(hole)
    return rings


def simplify_geometry(geom: dict, tol: float, ndigits: int, min_area: float) -> dict | None:
    gtype = geom.get("type")
    coords = geom.get("coordinates")
    if gtype == "Polygon":
        sp = simplify_polygon_coords(coords, tol, ndigits, min_area)
        return {"type": "Polygon", "coordinates": sp} if sp else None
    if gtype == "MultiPolygon":
        polys = []
        for poly in coords:
            sp = simplify_polygon_coords(poly, tol, ndigits, min_area)
            if sp:
                polys.append(sp)
        if not polys:
            return None
        if len(polys) == 1:
            return {"type": "Polygon", "coordinates": polys[0]}
        return {"type": "MultiPolygon", "coordinates": polys}
    return None


def export_simplified(features: list[dict], out_path: pathlib.Path, tol: float, ndigits: int, min_area: float, keep_props: list[str]) -> tuple[int, int]:
    out_feats = []
    for f in features:
        geom = f.get("geometry")
        if not geom:
            continue
        sg = simplify_geometry(geom, tol, ndigits, min_area)
        if not sg:
            continue
        src_props = f.get("properties") or {}
        props = {k: str(src_props[k]) for k in keep_props if k in src_props and src_props[k] is not None}
        out_feats.append({"type": "Feature", "properties": props, "geometry": sg})
    fc = {"type": "FeatureCollection", "features": out_feats}
    txt = json.dumps(fc, separators=(",", ":"), ensure_ascii=False)
    out_path.write_text(txt, encoding="utf-8")
    return out_path.stat().st_size, len(out_feats)


def largest_outer_ring(geom: dict) -> list[list[float]] | None:
    gtype = geom.get("type")
    coords = geom.get("coordinates")
    if gtype == "Polygon" and coords:
        return coords[0]
    if gtype == "MultiPolygon" and coords:
        return max((p[0] for p in coords if p), key=lambda r: abs(ring_signed_area(r)), default=None)
    return None


def main() -> None:
    print("1/3 Descargando Natural Earth 1:50m Land...")
    land_fc = fetch_json(NE_LAND_50M_URL)
    land_feats = land_fc.get("features", [])
    for tol in (0.04, 0.06, 0.08, 0.11, 0.14):
        sz, cnt = export_simplified(
            land_feats,
            OUT_DIR / "world_land_50m.geojson",
            tol=tol,
            ndigits=2,
            min_area=0.005,
            keep_props=[],
        )
        print(f"  land tol={tol} -> {sz / 1024:.1f} KB ({cnt} polígonos)")
        if sz <= 650 * 1024:
            break

    print("2/3 Descargando Natural Earth 1:110m Countries...")
    ctry_fc = fetch_json(NE_COUNTRIES_110M_URL)
    ctry_feats = [
        f
        for f in ctry_fc.get("features", [])
        if str((f.get("properties") or {}).get("ISO_A2", "")).upper() != "AQ"
    ]
    for tol in (0.04, 0.08, 0.12, 0.18):
        sz_c, cnt_c = export_simplified(
            ctry_feats,
            OUT_DIR / "world_countries_110m.geojson",
            tol=tol,
            ndigits=2,
            min_area=0.0,
            keep_props=["ISO_A2", "NAME"],
        )
        print(f"  countries tol={tol} -> {sz_c / 1024:.1f} KB ({cnt_c} países)")
        if sz_c <= 220 * 1024:
            break

    print("3/3 Generando reference_centroids.json (instituciones + centroides nacionales)...")
    centroids = list(REFERENCE_INSTITUTIONS)
    for f in ctry_feats:
        geom = f.get("geometry")
        if not geom:
            continue
        props = f.get("properties") or {}
        name = str(props.get("NAME") or "").strip()
        iso = str(props.get("ISO_A2") or "").strip()
        if not name:
            continue
        main_ring = largest_outer_ring(geom)
        if not main_ring:
            continue
        cx, cy = ring_centroid(main_ring)
        if not (math.isfinite(cx) and math.isfinite(cy)):
            continue
        centroids.append(
            {
                "name": f"Centroid {name} ({iso})" if iso and iso != "-99" else f"Centroid {name}",
                "lat": round(cy, 4),
                "lon": round(cx, 4),
                "radiusKm": 1.5,
                "kind": "centroid",
            }
        )

    ref_path = OUT_DIR / "reference_centroids.json"
    ref_path.write_text(json.dumps(centroids, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    print(f"  reference_centroids.json -> {ref_path.stat().st_size / 1024:.1f} KB ({len(centroids)} puntos)")
    print("OK: Capas globales listas.")


if __name__ == "__main__":
    main()
