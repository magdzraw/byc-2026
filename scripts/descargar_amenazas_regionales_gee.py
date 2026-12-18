#!/usr/bin/env python3
"""
Descarga un mosaico regional continuo (Cloud Optimized GeoTIFF multibanda)
cubriendo las 6 regiones administrativas completas del centro-sur de Chile
(Maule, Ñuble, Biobío, La Araucanía, Los Ríos y Los Lagos) desde GEE:

  - Banda 1 (fuego_freq):   Frecuencia de incendios MapBiomas Fuego Col. 1 (2013-2025)
  - Banda 2 (fuego_ult):    Año del último incendio (anio - 2000; 0 = sin fuego)
  - Banda 3 (amenaza_lulc): Amenaza terrestre MapBiomas Col. 2.0 (1999-2024):
                              1 = Pérdida de Bosque Nativo -> Plantaciones Forestales
                              2 = Pérdida de Bosque Nativo -> Matorral / Agro / Urbano
                              3 = Plantaciones Forestales existentes (2024, clase 9)
                              4 = Presión Agropecuaria / Urbana (2024, clases 14,15,18,22-25,61)
                              5 = Bosque Nativo persistente (1999-2024)
  - Banda 4 (lulc_2024):    Clase de cobertura MapBiomas Col. 2.0 año 2024
  - Banda 5 (region_id):    ID de región administrativa GADM v4.1:
                              1=Maule, 2=Ñuble, 3=Bío-Bío, 4=Araucanía, 5=LosRíos, 6=LosLagos

Uso:
    uv run --with earthengine-api --with geopandas --with rasterio --with numpy --with shapely ^
        python scripts/descargar_amenazas_regionales_gee.py --project byc-2026
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import math
import os
import re
import shutil
import time
from pathlib import Path

try:
    import pyproj
    _pdir = pyproj.datadir.get_data_dir()
    if _pdir and os.path.isdir(_pdir):
        os.environ["PROJ_DATA"] = _pdir
        os.environ["PROJ_LIB"] = _pdir
except Exception:
    pass

import ee
import geopandas as gpd
import numpy as np
import rasterio
import rasterio.features as rio_features
import rasterio.shutil as rio_shutil
from rasterio.io import MemoryFile
from rasterio.merge import merge as rio_merge
from shapely.geometry import box

REPO_ROOT = Path(__file__).resolve().parent.parent
WEB_DATA = REPO_ROOT / "web" / "public" / "data"
WEB_COG = REPO_ROOT / "web" / "public" / "cog"

ASSET_LULC_COL2 = "projects/mapbiomas-chile/assets/LULC/COLLECTION-02/CLASSIFICATIONS/classification-final/clasificacion-final-2"
ASSET_FUEGO_FREQ = "projects/mapbiomas-public/assets/chile/fire/collection1/mapbiomas_chile_fire_collection1_frequency_burned_v1"
ASSET_FUEGO_ULT = "projects/mapbiomas-public/assets/chile/fire/collection1/mapbiomas_chile_fire_collection1_year_last_fire_v1"

# Orden norte -> sur y mapeo exacto a NAME_1 de GADM v4.1
REGIONES_CENTRO_SUR = [
    (1, "Maule", "Región del Maule"),
    (2, "Ñuble", "Región de Ñuble"),
    (3, "Bío-Bío", "Región del Biobío"),
    (4, "Araucanía", "Región de La Araucanía"),
    (5, "LosRíos", "Región de Los Ríos"),
    (6, "LosLagos", "Región de Los Lagos"),
]

# Regiones completas que cubre cada especie del curso (sin recortes rectangulares parciales)
ESPECIE_REGIONES = {
    "ruil": [1, 2],
    "queule": [1, 2, 3],
    "lleuque": [1, 2, 3, 4],
    "araucaria": [3, 4, 5],
    "alerce": [5, 6],
}


def seleccionar_ultima_banda(bandas: list[str]) -> str:
    for pat in (r".*2013.*2025.*", r".*2025.*", r".*2024.*", r".*freq.*", r".*last.*"):
        hits = [b for b in bandas if re.match(pat, b, flags=re.IGNORECASE)]
        if hits:
            return sorted(hits)[-1]
    return sorted(bandas)[-1]


def construir_imagen_amenazas_gee() -> ee.Image:
    """Construye una imagen multibanda uint8 en GEE con Fuego Col. 1 + Amenazas LULC Col. 2 (1999-2024)."""
    img_lulc = ee.Image(ASSET_LULC_COL2)
    b1999 = img_lulc.select("classification_1999").unmask(0)
    b2024 = img_lulc.select("classification_2024").unmask(0)

    # Máscaras canónicas MapBiomas Chile Col. 2.0
    bn_1999 = b1999.eq(3).Or(b1999.eq(59)).Or(b1999.eq(60)).Or(b1999.eq(67))
    bn_2024 = b2024.eq(3).Or(b2024.eq(59)).Or(b2024.eq(60)).Or(b2024.eq(67))
    valid_2024 = b2024.neq(0).And(b2024.neq(27))
    pf_2024 = b2024.eq(9)
    agro_urb_2024 = (
        b2024.eq(14).Or(b2024.eq(15)).Or(b2024.eq(18))
        .Or(b2024.eq(22)).Or(b2024.eq(23)).Or(b2024.eq(24)).Or(b2024.eq(25)).Or(b2024.eq(61))
    )

    loss_to_pf = bn_1999.And(pf_2024)
    loss_to_other = bn_1999.And(bn_2024.Not()).And(pf_2024.Not()).And(valid_2024)
    bn_persist = bn_2024

    # Código amenaza_lulc (prioridad de amenaza más alta sobreescribe)
    amenaza = (
        ee.Image(0)
        .where(bn_persist, 5)
        .where(agro_urb_2024, 4)
        .where(pf_2024, 3)
        .where(loss_to_other, 2)
        .where(loss_to_pf, 1)
        .toUint8()
        .rename("amenaza_lulc")
    )

    # Fuego Col. 1 (frecuencia acumulada + año último incendio - 2000)
    img_fq = ee.Image(ASSET_FUEGO_FREQ)
    b_fq = seleccionar_ultima_banda(img_fq.bandNames().getInfo())
    fuego_freq = img_fq.select([b_fq]).unmask(0).clamp(0, 255).toUint8().rename("fuego_freq")

    img_ult = ee.Image(ASSET_FUEGO_ULT)
    b_ult = seleccionar_ultima_banda(img_ult.bandNames().getInfo())
    ult_raw = img_ult.select([b_ult]).unmask(0)
    fuego_ult = ult_raw.subtract(2000).where(ult_raw.lt(2001), 0).clamp(0, 255).toUint8().rename("fuego_ult")

    lulc_2024 = b2024.clamp(0, 255).toUint8().rename("lulc_2024")
    print(f"GEE bandas Fuego seleccionadas: freq='{b_fq}', ult='{b_ult}'")

    return ee.Image.cat([fuego_freq, fuego_ult, amenaza, lulc_2024]).toUint8()


def construir_tiles_regiones(geom_union, scale_m: float, tile_px: int):
    deg_px = scale_m / 111320.0
    minx, miny, maxx, maxy = geom_union.bounds
    ix0 = math.floor(minx / deg_px)
    ix1 = math.ceil(maxx / deg_px)
    iy0 = math.floor(miny / deg_px)
    iy1 = math.ceil(maxy / deg_px)

    tiles = []
    r_idx = 0
    for y_start in range(iy0, iy1, tile_px):
        y_end = min(y_start + tile_px, iy1)
        h_px = y_end - y_start
        lat_min = y_start * deg_px
        lat_max = y_end * deg_px
        c_idx = 0
        for x_start in range(ix0, ix1, tile_px):
            x_end = min(x_start + tile_px, ix1)
            w_px = x_end - x_start
            lon_min = x_start * deg_px
            lon_max = x_end * deg_px
            if box(lon_min, lat_min, lon_max, lat_max).intersects(geom_union):
                tiles.append({
                    "row": r_idx,
                    "col": c_idx,
                    "width": w_px,
                    "height": h_px,
                    "deg_px": deg_px,
                    "lon_min": lon_min,
                    "lat_max": lat_max,
                })
            c_idx += 1
        r_idx += 1
    return tiles


def descargar_tile(img_multi: ee.Image, tile: dict, out_path: Path, retries: int = 4) -> Path:
    if out_path.exists() and out_path.stat().st_size > 200:
        return out_path
    req = {
        "expression": img_multi,
        "fileFormat": "GEO_TIFF",
        "grid": {
            "dimensions": {"width": tile["width"], "height": tile["height"]},
            "affineTransform": {
                "scaleX": tile["deg_px"],
                "shearX": 0.0,
                "translateX": tile["lon_min"],
                "shearY": 0.0,
                "scaleY": -tile["deg_px"],
                "translateY": tile["lat_max"],
            },
            "crsCode": "EPSG:4326",
        },
    }
    last_err = None
    for attempt in range(1, retries + 1):
        try:
            raw = ee.data.computePixels(req)
            tmp = out_path.with_suffix(".part")
            tmp.write_bytes(raw)
            tmp.replace(out_path)
            return out_path
        except Exception as exc:
            last_err = exc
            wait = 2.0 ** attempt
            print(f"  [Reintento {attempt}/{retries}] r{tile['row']}_c{tile['col']}: {exc} ({wait:.0f}s)")
            time.sleep(wait)
    raise RuntimeError(f"Error descargando tile r{tile['row']}_c{tile['col']}: {last_err}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--project", default="byc-2026")
    ap.add_argument("--scale", type=float, default=90.0, help="Resolución en metros del mosaico regional (default: 90)")
    ap.add_argument("--tile-px", type=int, default=1800)
    ap.add_argument("--workers", type=int, default=6)
    ap.add_argument("--keep-tiles", action="store_true")
    args = ap.parse_args()

    t0 = time.time()
    ee.Initialize(project=args.project)
    print(f"GEE inicializado con proyecto '{args.project}'.")

    # Cargar límites oficiales de regiones administrativas desde GADM v4.1 (nivel 3 disuelto o chile_regiones.geojson)
    gadm3_zip = REPO_ROOT / "data" / "gadm41_CHL_3.json.zip"
    if gadm3_zip.exists():
        gdf_raw = gpd.read_file(f"zip://{gadm3_zip}").to_crs("EPSG:4326")
        gdf_reg = gdf_raw[["NAME_1", "geometry"]].dissolve(by="NAME_1", as_index=False)
    else:
        gdf_reg = gpd.read_file(WEB_DATA / "chile_regiones.geojson").to_crs("EPSG:4326")

    name_to_id = {gadm_name: rid for rid, gadm_name, _ in REGIONES_CENTRO_SUR}
    sub_reg = gdf_reg[gdf_reg["NAME_1"].isin(name_to_id.keys())].copy()
    sub_reg["region_id"] = sub_reg["NAME_1"].map(name_to_id).astype(int)
    geom_union = sub_reg.geometry.union_all()

    tiles = construir_tiles_regiones(geom_union, scale_m=args.scale, tile_px=args.tile_px)
    print(f"Mosaico regional Centro-Sur ({len(sub_reg)} regiones, escala {args.scale:.0f} m): {len(tiles)} tiles.")

    img_multi = construir_imagen_amenazas_gee()

    tmp_dir = REPO_ROOT / "rasters_mapbiomas" / "_tiles_regional_amenazas"
    tmp_dir.mkdir(parents=True, exist_ok=True)

    rutas: list[Path] = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as pool:
        futs = [
            pool.submit(descargar_tile, img_multi, t, tmp_dir / f"reg_r{t['row']:02d}_c{t['col']:02d}.tif")
            for t in tiles
        ]
        done = 0
        for fut in concurrent.futures.as_completed(futs):
            rutas.append(fut.result())
            done += 1
            if done % 5 == 0 or done == len(tiles):
                print(f"  Descargados {done}/{len(tiles)} tiles ({time.time() - t0:.1f}s)")

    rutas = sorted(rutas)
    print("Uniendo mosaico y aplicando máscara administrativa exacta por región...")
    srcs = [rasterio.open(p) for p in rutas]
    try:
        mosaic, out_transform = rio_merge(srcs, nodata=0)
    finally:
        for s in srcs:
            s.close()

    # mosaic tiene shape (4, H, W)
    _, height, width = mosaic.shape
    shapes = [(geom, int(rid)) for geom, rid in zip(sub_reg.geometry, sub_reg["region_id"])]
    reg_mask = rio_features.rasterize(
        shapes=shapes,
        out_shape=(height, width),
        transform=out_transform,
        fill=0,
        dtype=np.uint8,
        all_touched=False,
    )

    # Recorte exacto a las 6 regiones (cero píxeles fuera de límites regionales)
    outside = reg_mask == 0
    out_arr = np.zeros((5, height, width), dtype=np.uint8)
    for b in range(4):
        band = mosaic[b].astype(np.uint8)
        band[outside] = 0
        out_arr[b] = band
    # Limpiar fuego sobre agua/nodata (lulc_2024 == 0, 27, 33)
    agua_o_nodata = (out_arr[3] == 0) | (out_arr[3] == 27) | (out_arr[3] == 33)
    out_arr[0][agua_o_nodata] = 0
    out_arr[1][agua_o_nodata] = 0
    out_arr[4] = reg_mask

    # Estadísticas rápidas de verificación
    px_reg = int((reg_mask > 0).sum())
    px_fuego = int((out_arr[0] > 0).sum())
    px_loss = int(((out_arr[2] == 1) | (out_arr[2] == 2)).sum())
    px_pf = int((out_arr[2] == 3).sum())
    print(f"  Píxeles en las 6 regiones: {px_reg:,} | Fuego>0: {px_fuego:,} | Pérdida BN: {px_loss:,} | Plantaciones: {px_pf:,}")

    # Escribir Cloud Optimized GeoTIFF (COG) con overviews NEAREST
    WEB_COG.mkdir(parents=True, exist_ok=True)
    out_cog = WEB_COG / "mapbiomas_centro_sur_amenazas_cog.tif"
    band_names = ["fuego_freq", "fuego_ult_off2000", "amenaza_lulc", "lulc_2024", "region_id"]

    prof_tmp = {
        "driver": "GTiff",
        "height": height,
        "width": width,
        "count": 5,
        "dtype": "uint8",
        "crs": "EPSG:4326",
        "transform": out_transform,
        "tiled": True,
        "blockxsize": 256,
        "blockysize": 256,
        "compress": "deflate",
        "zlevel": 6,
        "nodata": 0,
    }
    with MemoryFile() as memfile:
        with memfile.open(**prof_tmp) as dst:
            dst.write(out_arr)
            for idx, bname in enumerate(band_names, start=1):
                dst.set_band_description(idx, bname)
        with memfile.open() as src_mem:
            rio_shutil.copy(
                src_mem,
                out_cog,
                driver="COG",
                compress="DEFLATE",
                blocksize=256,
                overview_resampling="NEAREST",
            )

    with rasterio.open(out_cog) as chk:
        bounds = [round(float(x), 6) for x in chk.bounds]

    size_mb = round(out_cog.stat().st_size / 1e6, 2)
    meta = {
        "file": out_cog.name,
        "size_mb": size_mb,
        "scale_m": args.scale,
        "bounds": bounds,
        "width": width,
        "height": height,
        "bands": band_names,
        "regions": [
            {"id": rid, "gadm_name": gname, "label": label}
            for rid, gname, label in REGIONES_CENTRO_SUR
        ],
        "species_regions": ESPECIE_REGIONES,
    }
    (WEB_COG / "regional_manifest.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")

    # También guardar una copia liviana en rasters_mapbiomas/ por si se sube al Release de GitHub
    zip_out = REPO_ROOT / "rasters_mapbiomas" / "mapbiomas_centro_sur_amenazas_cog.tif"
    shutil.copy2(out_cog, zip_out)

    if not args.keep_tiles:
        shutil.rmtree(tmp_dir, ignore_errors=True)

    print(f"OK COG regional generado: {out_cog} ({size_mb} MB, {width}x{height} px) en {time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()
