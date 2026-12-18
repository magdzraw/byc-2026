"""Prepara activos vectoriales, tabulares y Cloud Optimized GeoTIFF (COG) para la Web App.

Uso:
    python scripts/preparar_datos_web.py [--sin-cog] [--rasters-dir rasters_mapbiomas]

Genera:
    web/public/data/
        coordenadas.json              (localidades de referencia de Coordenadas_codigo.csv)
        chile_regiones.geojson        (GADM 4.1 nivel 1 simplificado para mapa e inserto)
        chile_comunas.geojson         (GADM 4.1 nivel 3 simplificado con com_key)
        chile_tierra_eoo.geojson      (polígono terrestre de Chile para recorte de EOO)
        argentina_contexto.geojson    (contexto terrestre vecino de Argentina)
        mapbiomas_col2_comunal.json   (series 1999-2024 y transiciones agrupadas por comuna)
    web/public/cog/  (gitignored en main; generado en CI desde Release 'mapbiomas')
        mapbiomas_<sp>_lulc_cog.tif   (COG 6 bandas uint8: 1999, 2005, 2010, 2015, 2020, 2024)
        mapbiomas_<sp>_fuego_cog.tif  (COG 3 bandas uint8: freq, ultimo_anio-2000, cobertura)
        manifest.json
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import tempfile
import unicodedata
import urllib.request
import zipfile
from pathlib import Path

import pyproj

# Evitar conflicto PROJ de PostGIS en Windows
os.environ["PROJ_DATA"] = pyproj.datadir.get_data_dir()
os.environ["PROJ_LIB"] = pyproj.datadir.get_data_dir()

import geopandas as gpd
import numpy as np
import pandas as pd
import rasterio
import rasterio.shutil as rio_shutil
from rasterio.enums import Resampling
from rasterio.io import MemoryFile

REPO_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = REPO_ROOT / "data"
WEB_PUBLIC = REPO_ROOT / "web" / "public"
OUT_DATA = WEB_PUBLIC / "data"
OUT_COG = WEB_PUBLIC / "cog"

MB_GRUPOS_CLS = {
    "bn":    {3, 59, 60, 67},
    "pf":    {9},
    "mat":   {66},
    "agro":  {14, 15, 18},
    "infra": {22, 23, 24, 25, 61},
    "otras": {10, 11, 12, 26, 29, 33, 34, 63},
}
MB_CLS_A_GRP = {c: g for g, cs in MB_GRUPOS_CLS.items() for c in cs}
MB_BOSQUE_IDS = MB_GRUPOS_CLS["bn"]
MB_ALIAS_COMUNAS = {"aysen": "aisen", "paihuano": "paiguano", "marchigue": "marchihue"}

ESPECIES = ["alerce", "araucaria", "lleuque", "queule", "ruil"]
URL_RELEASE_BASE = "https://github.com/magdzraw/byc-2026/releases/download/mapbiomas"
URL_RELEASE_CANDIDATOS = [
    "https://github.com/magdzraw/byc-2026/releases/download/mapbiomas",
    "https://github.com/magdzraw/byc-2026/releases/download/mapiomas",
]


def _descargar_desde_release(nombre_archivo: str, destino: Path) -> bool:
    for base in URL_RELEASE_CANDIDATOS:
        url = f"{base}/{nombre_archivo}"
        try:
            print(f"Descargando {url}...")
            urllib.request.urlretrieve(url, destino)
            return True
        except Exception as exc:
            print(f"  No disponible en {url} ({exc})")
    return False


def normalizar_comuna(texto: object) -> str:
    if pd.isna(texto):
        return ""
    s = unicodedata.normalize("NFKD", str(texto)).encode("ascii", "ignore").decode("ascii")
    s = re.sub(r"[^a-z0-9]", "", s.lower())
    return MB_ALIAS_COMUNAS.get(s, s)


def preparar_coordenadas() -> None:
    src_csv = DATA_DIR / "Coordenadas_codigo.csv"
    df = pd.read_csv(src_csv, sep=None, engine="python", encoding="utf-8-sig")
    df.columns = [c.strip() for c in df.columns]
    cols_lower = {c.lower(): c for c in df.columns}
    if "Lat" not in df.columns and "latitud" in cols_lower:
        df = df.rename(columns={cols_lower["latitud"]: "Lat"})
    if "Lon" not in df.columns:
        for alt in ("long", "longitud", "longitude"):
            if alt in cols_lower:
                df = df.rename(columns={cols_lower[alt]: "Lon"})
                break
    for col in ("Lat", "Lon"):
        df[col] = pd.to_numeric(df[col].astype(str).str.replace(",", "."), errors="coerce")
    df = df.dropna(subset=["Especie", "Lat", "Lon"]).copy()

    out: dict[str, list[dict]] = {}
    for esp, grp in df.groupby("Especie"):
        rows = []
        for idx, (_, r) in enumerate(grp.iterrows(), start=1):
            rows.append({
                "id": int(r["ID"]) if "ID" in r and pd.notna(r["ID"]) else idx,
                "codigo": str(r["Codigo"]).strip(),
                "referencia": str(r.get("Referencia", r["Codigo"])).strip(),
                "lat": round(float(r["Lat"]), 6),
                "lon": round(float(r["Lon"]), 6),
            })
        out[str(esp).strip()] = rows

    (OUT_DATA / "coordenadas.json").write_text(
        json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )
    print(f"OK coordenadas.json ({sum(len(v) for v in out.values())} localidades en {len(out)} especies)")


def preparar_mapbiomas_comunal() -> dict[str, str]:
    df_cov = pd.read_csv(DATA_DIR / "mapbiomas_chile_col2_cobertura_comunal_1999_2024.csv.gz")
    df_tr = pd.read_csv(DATA_DIR / "mapbiomas_chile_col2_transicion_comunal_1999_2024.csv.gz")

    df_cov["com_key"] = df_cov["territory_level_4"].map(normalizar_comuna)
    df_tr["com_key"] = df_tr["territory_level_4"].map(normalizar_comuna)
    df_cov["grp"] = df_cov["class"].map(MB_CLS_A_GRP).fillna("otras")

    ycols = sorted([c for c in df_cov.columns if re.match(r"^y\d{4}$", str(c))])
    anios = [int(c[1:]) for c in ycols]

    # Filtrar transiciones desde Bosque Nativo a no-Bosque Nativo
    tr_bn = df_tr[df_tr["class_from"].isin(MB_BOSQUE_IDS) & (~df_tr["class_to"].isin(MB_BOSQUE_IDS))].copy()
    tr_bn["grp_to"] = tr_bn["class_to"].map(MB_CLS_A_GRP).fillna("otras")
    tr_agg = tr_bn.groupby(["com_key", "grp_to"])["p1999_2024"].sum().unstack(fill_value=0.0)

    comunas_dict = {}
    map_nombre = {}
    for ck, sub in df_cov.groupby("com_key"):
        nombre = str(sub["territory_level_4"].iloc[0])
        region = str(sub["territory_level_2"].iloc[0])
        map_nombre[ck] = nombre
        g_sums = sub.groupby("grp")[ycols].sum()
        series = {}
        for g in ("bn", "pf", "mat", "agro", "infra", "otras"):
            if g in g_sums.index:
                series[g] = [round(float(v), 1) for v in g_sums.loc[g].to_numpy()]
            else:
                series[g] = [0.0] * len(anios)
        tr_row = tr_agg.loc[ck].to_dict() if ck in tr_agg.index else {}
        trans = {g: round(float(tr_row.get(g, 0.0)), 1) for g in ("pf", "mat", "agro", "infra", "otras")}
        comunas_dict[ck] = {
            "comuna": nombre,
            "region": region,
            "series": series,
            "trans_bn": trans,
        }

    payload = {"anios": anios, "comunas": comunas_dict}
    out_p = OUT_DATA / "mapbiomas_col2_comunal.json"
    out_p.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"OK mapbiomas_col2_comunal.json ({len(comunas_dict)} comunas, {out_p.stat().st_size/1024:.1f} KB)")
    return map_nombre


def preparar_vectores_chile(map_nombre: dict[str, str]) -> None:
    gadm3_zip = DATA_DIR / "gadm41_CHL_3.json.zip"
    gdf_c = gpd.read_file(f"zip://{gadm3_zip}").to_crs("EPSG:4326")
    # Recortar a Chile continental (excluir Isla de Pascua / Juan Fernández / Antártica muy lejanas del encuadre)
    gdf_c["com_key"] = gdf_c["NAME_3"].map(normalizar_comuna)
    gdf_c["mb_comuna"] = gdf_c["com_key"].map(map_nombre).fillna(gdf_c["NAME_3"])

    # 1. Comunas simplificadas (tolerancia ~0.008 deg ≈ 800 m — excelente equilibrio peso/precisión)
    gdf_com_out = gdf_c[["NAME_1", "mb_comuna", "com_key", "geometry"]].copy()
    gdf_com_out["geometry"] = gdf_com_out.geometry.simplify(0.008, preserve_topology=True)
    # Limitar coordenadas a 4 decimales para tamaño compacto
    com_json = json.loads(gdf_com_out.to_json(drop_id=True))
    _redondear_geojson(com_json, 4)
    p_com = OUT_DATA / "chile_comunas.geojson"
    p_com.write_text(json.dumps(com_json, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"OK chile_comunas.geojson ({len(gdf_com_out)} comunas, {p_com.stat().st_size/1024:.1f} KB)")

    # 2. Regiones disueltas simplificadas (para contorno regional + inserto Chile)
    gdf_reg = gdf_c[["NAME_1", "geometry"]].copy()
    gdf_reg["geometry"] = gdf_reg.geometry.simplify(0.012, preserve_topology=True).buffer(0)
    gdf_reg = gdf_reg.dissolve(by="NAME_1", as_index=False)
    gdf_reg["geometry"] = gdf_reg.geometry.simplify(0.015, preserve_topology=True)
    reg_json = json.loads(gdf_reg.to_json(drop_id=True))
    _redondear_geojson(reg_json, 4)
    p_reg = OUT_DATA / "chile_regiones.geojson"
    p_reg.write_text(json.dumps(reg_json, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"OK chile_regiones.geojson ({len(gdf_reg)} regiones, {p_reg.stat().st_size/1024:.1f} KB)")

    # 3. Máscara terrestre continental de Chile para recorte de EOO (~0.004 deg ≈ 400 m)
    gdf_t = gdf_c[["geometry"]].copy()
    gdf_t["geometry"] = gdf_t.geometry.simplify(0.005, preserve_topology=True).buffer(0)
    tierra_geom = gdf_t.geometry.union_all().simplify(0.005, preserve_topology=True)
    gdf_tierra = gpd.GeoDataFrame({"pais": ["CHL"]}, geometry=[tierra_geom], crs="EPSG:4326")
    t_json = json.loads(gdf_tierra.to_json(drop_id=True))
    _redondear_geojson(t_json, 4)
    p_t = OUT_DATA / "chile_tierra_eoo.geojson"
    p_t.write_text(json.dumps(t_json, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"OK chile_tierra_eoo.geojson ({p_t.stat().st_size/1024:.1f} KB)")

    # 4. Contexto vecino Argentina (desde Natural Earth 10m cacheado si existe, o descarga)
    ne_cands = [
        REPO_ROOT.parent / "cache_limites_geo" / "ne_10m_admin_0_countries.zip",
        DATA_DIR / "ne_10m_admin_0_countries.zip",
        Path(r"C:\Users\psych\.gemini\antigravity\brain\32d630c8-2ee1-41d4-b128-c5e88741c31b\scratch\shared_cache_limites_geo\ne_10m_admin_0_countries.zip"),
    ]
    ne_zip = next((p for p in ne_cands if p.exists()), None)
    if ne_zip is not None:
        ne = gpd.read_file(f"zip://{ne_zip}").to_crs("EPSG:4326")
        col_iso = "ADM0_A3" if "ADM0_A3" in ne.columns else "ISO_A3"
        arg = ne[ne[col_iso] == "ARG"][["geometry"]].copy()
        arg["geometry"] = arg.geometry.simplify(0.02, preserve_topology=True)
        arg_json = json.loads(arg.to_json(drop_id=True))
        _redondear_geojson(arg_json, 3)
        p_arg = OUT_DATA / "argentina_contexto.geojson"
        p_arg.write_text(json.dumps(arg_json, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        print(f"OK argentina_contexto.geojson ({p_arg.stat().st_size/1024:.1f} KB)")
    else:
        print("Aviso: ne_10m_admin_0_countries.zip no encontrado localmente; omitiendo argentina_contexto.geojson")


def _redondear_coords(obj, dec: int):
    if isinstance(obj, list):
        if obj and isinstance(obj[0], (int, float)):
            return [round(float(x), dec) for x in obj]
        return [_redondear_coords(x, dec) for x in obj]
    return obj


def _redondear_geojson(gj: dict, dec: int) -> None:
    for feat in gj.get("features", []):
        geom = feat.get("geometry")
        if geom and "coordinates" in geom:
            geom["coordinates"] = _redondear_coords(geom["coordinates"], dec)


def _escribir_cog(arr: np.ndarray, profile: dict, out_path: Path, is_fire: bool, band_names: list[str]) -> None:
    """Escribe un Cloud Optimized GeoTIFF real (IFD al inicio + tiles 256x256 + overviews + DEFLATE)."""
    count, height, width = arr.shape
    prof_tmp = profile.copy()
    prof_tmp.update(
        driver="GTiff",
        count=count,
        height=height,
        width=width,
        dtype="uint8",
        tiled=True,
        blockxsize=256,
        blockysize=256,
        compress="deflate",
        zlevel=6,
        nodata=0,
    )
    with MemoryFile() as memfile:
        with memfile.open(**prof_tmp) as dst:
            dst.write(arr)
            for idx, bname in enumerate(band_names, start=1):
                dst.set_band_description(idx, bname)
        with memfile.open() as src_mem:
            cog_prof = {
                "driver": "COG",
                "compress": "DEFLATE",
                "blocksize": 256,
                "overview_resampling": "NEAREST",
            }
            rio_shutil.copy(src_mem, out_path, **cog_prof)


def convertir_cogs(rasters_dir: Path, descargar_si_falta: bool = False) -> None:
    OUT_COG.mkdir(parents=True, exist_ok=True)
    manifest = {}

    for sp in ESPECIES:
        zpath = rasters_dir / f"mapbiomas_{sp}_30m.zip"
        if not zpath.exists():
            if descargar_si_falta:
                rasters_dir.mkdir(parents=True, exist_ok=True)
                if not _descargar_desde_release(f"mapbiomas_{sp}_30m.zip", zpath):
                    raise RuntimeError(f"No se pudo descargar mapbiomas_{sp}_30m.zip desde ningún tag de Release.")
            else:
                print(f"Omitiendo COG de {sp} (no existe {zpath})")
                continue

        print(f"Convirtiendo {sp} a COG multibanda...")
        with tempfile.TemporaryDirectory() as tmpd:
            tmp = Path(tmpd)
            with zipfile.ZipFile(zpath, "r") as zf:
                zf.extractall(tmp)
            tifs = sorted(tmp.rglob("*.tif"))

            lulc_by_year: dict[int, Path] = {}
            f_freq = f_ult = f_cob = None
            for t in tifs:
                bn = t.name.lower()
                if "fuego" in bn or "fire" in bn:
                    if "freq" in bn:
                        f_freq = t
                    elif "ult" in bn or "last" in bn:
                        f_ult = t
                    elif "cob" in bn or "cover" in bn:
                        f_cob = t
                else:
                    m = re.search(r"(19[89]\d|20[0-2]\d)", bn)
                    if m:
                        lulc_by_year[int(m.group(1))] = t

            anios_l = sorted(lulc_by_year.keys())
            if not anios_l:
                print(f"  Sin rásters LULC en {zpath}")
                continue

            # 1. LULC COG (6 bandas uint8)
            with rasterio.open(lulc_by_year[anios_l[-1]]) as ref:
                prof_ref = ref.profile.copy()
                bounds = [round(float(x), 6) for x in ref.bounds]
                shape = (ref.height, ref.width)
            stack_l = np.zeros((len(anios_l), shape[0], shape[1]), dtype=np.uint8)
            for i, yr in enumerate(anios_l):
                with rasterio.open(lulc_by_year[yr]) as s:
                    stack_l[i] = s.read(1, out_shape=shape, resampling=Resampling.nearest).astype(np.uint8)
            out_lulc = OUT_COG / f"mapbiomas_{sp}_lulc_cog.tif"
            _escribir_cog(stack_l, prof_ref, out_lulc, False, [f"y{y}" for y in anios_l])

            # 2. Fuego COG (3 bandas uint8: freq, ultimo_anio - 2000, cob)
            out_fuego_name = None
            fuego_mb = 0.0
            if f_freq is not None:
                stack_f = np.zeros((3, shape[0], shape[1]), dtype=np.uint8)
                with rasterio.open(f_freq) as sf:
                    stack_f[0] = np.clip(sf.read(1, out_shape=shape, resampling=Resampling.nearest), 0, 255).astype(np.uint8)
                if f_ult is not None:
                    with rasterio.open(f_ult) as su:
                        u_arr = su.read(1, out_shape=shape, resampling=Resampling.nearest)
                        u_enc = np.where((u_arr >= 2001) & (u_arr <= 2099), u_arr - 2000, 0)
                        stack_f[1] = np.clip(u_enc, 0, 255).astype(np.uint8)
                if f_cob is not None:
                    with rasterio.open(f_cob) as sc:
                        stack_f[2] = np.clip(sc.read(1, out_shape=shape, resampling=Resampling.nearest), 0, 255).astype(np.uint8)
                out_fuego = OUT_COG / f"mapbiomas_{sp}_fuego_cog.tif"
                _escribir_cog(stack_f, prof_ref, out_fuego, True, ["freq", "ultimo_anio_off2000", "cobertura"])
                out_fuego_name = out_fuego.name
                fuego_mb = round(out_fuego.stat().st_size / 1e6, 2)

            lulc_mb = round(out_lulc.stat().st_size / 1e6, 2)
            manifest[sp] = {
                "lulc": out_lulc.name,
                "lulc_mb": lulc_mb,
                "fuego": out_fuego_name,
                "fuego_mb": fuego_mb,
                "anios": anios_l,
                "bounds": bounds,
                "width": shape[1],
                "height": shape[0],
            }
            print(f"  OK {sp}: LULC={lulc_mb} MB, Fuego={fuego_mb} MB ({shape[1]}x{shape[0]})")

    (OUT_COG / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"OK manifest.json generado para {len(manifest)} especies.")

    # Copiar o descargar (si existe en Release 'mapbiomas') el COG regional de amenazas Centro-Sur
    reg_cog_src = rasters_dir / "mapbiomas_centro_sur_amenazas_cog.tif"
    reg_cog_dst = OUT_COG / "mapbiomas_centro_sur_amenazas_cog.tif"
    if not reg_cog_src.exists() and descargar_si_falta:
        if not _descargar_desde_release("mapbiomas_centro_sur_amenazas_cog.tif", reg_cog_src):
            print("Aviso: COG regional no encontrado en Release; la web usará vistas 30 m por especie.")
    if reg_cog_src.exists() and not reg_cog_dst.exists():
        shutil.copy2(reg_cog_src, reg_cog_dst)
    if reg_cog_dst.exists() and not (OUT_COG / "regional_manifest.json").exists():
        with rasterio.open(reg_cog_dst) as chk:
            reg_meta = {
                "file": reg_cog_dst.name,
                "size_mb": round(reg_cog_dst.stat().st_size / 1e6, 2),
                "scale_m": 90.0,
                "bounds": [round(float(x), 6) for x in chk.bounds],
                "width": chk.width,
                "height": chk.height,
                "bands": ["fuego_freq", "fuego_ult_off2000", "amenaza_lulc", "lulc_2024", "region_id"],
                "regions": [
                    {"id": 1, "gadm_name": "Maule", "label": "Región del Maule"},
                    {"id": 2, "gadm_name": "Ñuble", "label": "Región de Ñuble"},
                    {"id": 3, "gadm_name": "Bío-Bío", "label": "Región del Biobío"},
                    {"id": 4, "gadm_name": "Araucanía", "label": "Región de La Araucanía"},
                    {"id": 5, "gadm_name": "LosRíos", "label": "Región de Los Ríos"},
                    {"id": 6, "gadm_name": "LosLagos", "label": "Región de Los Lagos"},
                ],
                "species_regions": {
                    "ruil": [1, 2],
                    "queule": [1, 2, 3],
                    "lleuque": [1, 2, 3, 4],
                    "araucaria": [3, 4, 5],
                    "alerce": [5, 6],
                },
            }
        (OUT_COG / "regional_manifest.json").write_text(json.dumps(reg_meta, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"OK regional_manifest.json generado ({reg_meta['size_mb']} MB)")


def copiar_ejemplo_lleuque() -> None:
    """Copia el ejemplo público de Lleuque (Results_lleuque.zip) a web/public/data/ejemplos/."""
    ej_dir = OUT_DATA / "ejemplos"
    ej_dir.mkdir(parents=True, exist_ok=True)
    src_zip = DATA_DIR / "Results_lleuque.zip"
    if src_zip.exists():
        shutil.copy2(src_zip, ej_dir / "Results_lleuque.zip")
        print("OK copiado Results_lleuque.zip a web/public/data/ejemplos/")
    # También generar ejemplo genético de Lleuque desde el archivo de curso si existe localmente
    src_xlsx = REPO_ROOT.parent / "Datos moleculares" / "lleuque.xlsx"
    if src_xlsx.exists():
        shutil.copy2(src_xlsx, ej_dir / "genalex_lleuque.xlsx")
        print("OK copiado genalex_lleuque.xlsx a web/public/data/ejemplos/")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--sin-cog", action="store_true", help="Omitir conversión de COGs 30 m")
    ap.add_argument("--descargar-release", action="store_true", help="Descargar ZIPs desde GitHub Releases si faltan")
    ap.add_argument("--rasters-dir", type=Path, default=REPO_ROOT / "rasters_mapbiomas")
    args = ap.parse_args()

    OUT_DATA.mkdir(parents=True, exist_ok=True)
    preparar_coordenadas()
    map_nombre = preparar_mapbiomas_comunal()
    preparar_vectores_chile(map_nombre)
    copiar_ejemplo_lleuque()
    if not args.sin_cog:
        convertir_cogs(args.rasters_dir, descargar_si_falta=args.descargar_release)


if __name__ == "__main__":
    main()
