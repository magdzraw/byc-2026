pub mod bayesian;
pub mod mapbiomas;
pub mod spatial;

use wasm_bindgen::prelude::*;

#[wasm_bindgen(start)]
pub fn init_panic_hook() {
    console_error_panic_hook::set_once();
}

/// Calcula estadísticas de diversidad genética tipo GenAlEx (Na, Ne, Ho, He, uHe, Fis, Fst).
#[wasm_bindgen]
pub fn wasm_genetic_diversity(input_json: &str) -> Result<String, JsValue> {
    let input: bayesian::GenotypeInput =
        serde_json::from_str(input_json).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let res = bayesian::compute_genetic_diversity(&input);
    serde_json::to_string(&res).map_err(|e| JsValue::from_str(&e.to_string()))
}

/// Ejecuta una corrida MCMC Bayesiana completa (Pritchard 2000 / Falush 2003).
#[wasm_bindgen]
pub fn wasm_run_mcmc(input_json: &str, config_json: &str) -> Result<String, JsValue> {
    let input: bayesian::GenotypeInput =
        serde_json::from_str(input_json).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let cfg: bayesian::McmcConfig =
        serde_json::from_str(config_json).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let res = bayesian::run_bayesian_mcmc(&input, &cfg);
    serde_json::to_string(&res).map_err(|e| JsValue::from_str(&e.to_string()))
}

/// Ejecuta modo exploración rápida EM multialélico (< 100 ms).
#[wasm_bindgen]
pub fn wasm_run_fast_em(input_json: &str, k: usize, max_iters: usize, seed: u64) -> Result<String, JsValue> {
    let input: bayesian::GenotypeInput =
        serde_json::from_str(input_json).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let res = bayesian::run_fast_em(&input, k, max_iters, seed);
    serde_json::to_string(&res).map_err(|e| JsValue::from_str(&e.to_string()))
}

/// Calcula Evanno (2005) Delta K + alineación húngara CLUMPP + orden Norte-a-Sur.
#[wasm_bindgen]
pub fn wasm_evanno_consensus(
    runs_json: &str,
    pop_names_json: &str,
    pop_indices_json: &str,
    pop_lats_json: &str,
    selected_k: usize,
) -> Result<String, JsValue> {
    let runs: Vec<bayesian::McmcRunResult> =
        serde_json::from_str(runs_json).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let pop_names: Vec<String> =
        serde_json::from_str(pop_names_json).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let pop_indices: Vec<usize> =
        serde_json::from_str(pop_indices_json).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let pop_lats: Vec<f64> =
        serde_json::from_str(pop_lats_json).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let res = bayesian::compute_evanno_and_consensus(&runs, &pop_names, &pop_indices, &pop_lats, selected_k);
    serde_json::to_string(&res).map_err(|e| JsValue::from_str(&e.to_string()))
}

/// Calcula EOO terrestre (LAEA Equal-Area recortado a Chile) y AOO optimizado (2x2 km y opcional 1x1 km).
#[wasm_bindgen]
pub fn wasm_compute_eoo_aoo(
    points_json: &str,
    land_mask_geojson: Option<String>,
    aoo_steps: usize,
    lit_grid_m: f64,
) -> Result<String, JsValue> {
    let pts: Vec<spatial::PointCoord> =
        serde_json::from_str(points_json).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let lit_opt = if lit_grid_m > 0.0 { Some(lit_grid_m) } else { None };
    let res = spatial::compute_eoo_aoo(&pts, land_mask_geojson.as_deref(), aoo_steps, lit_opt);
    serde_json::to_string(&res).map_err(|e| JsValue::from_str(&e.to_string()))
}

/// Calcula malla hexagonal de biodiversidad vascular (Shannon H', Pielou J', Simpson 1-D, Cobertura Chao-Jost C).
#[wasm_bindgen]
pub fn wasm_compute_biodiversity(
    focal_points_json: &str,
    flora_json: &str,
    hex_radius_m: f64,
    buffer_m: f64,
    n_min_reliable: usize,
) -> Result<String, JsValue> {
    let focal: Vec<spatial::PointCoord> =
        serde_json::from_str(focal_points_json).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let flora: Vec<spatial::FloraOccurrence> =
        serde_json::from_str(flora_json).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let res = spatial::compute_biodiversity_hexagons(&focal, &flora, hex_radius_m, buffer_m, n_min_reliable);
    serde_json::to_string(&res).map_err(|e| JsValue::from_str(&e.to_string()))
}

/// Proyecta un array plano de pares [lon0, lat0, lon1, lat1, ...] a UTM global (Norte o Sur).
#[wasm_bindgen]
pub fn wasm_project_utm(coords_wgs84: &[f64], zone: u32, is_south: bool) -> Vec<f64> {
    let mut out = Vec::with_capacity(coords_wgs84.len());
    for pair in coords_wgs84.chunks_exact(2) {
        let (e, n) = spatial::wgs84_to_utm(pair[0], pair[1], zone, is_south);
        out.push(e);
        out.push(n);
    }
    out
}

/// Proyecta un array plano de pares [lon0, lat0, lon1, lat1, ...] a UTM Chile Sur (EPSG:32718 o 32719).
#[wasm_bindgen]
pub fn wasm_project_utm_south(coords_wgs84: &[f64], zone: u32) -> Vec<f64> {
    wasm_project_utm(coords_wgs84, zone, true)
}

/// Extrae estadísticas zonales exactas 30 m en un buffer circular desde ventanas decodificadas de COG.
#[wasm_bindgen]
#[allow(clippy::too_many_arguments)]
pub fn wasm_analyze_buffer_raster(
    lulc_bands: &[u8],
    n_bands: usize,
    fuego_bands: Option<Vec<u8>>,
    width: usize,
    height: usize,
    win_xmin: f64,
    win_ymin: f64,
    win_xmax: f64,
    win_ymax: f64,
    center_lon: f64,
    center_lat: f64,
    radius_m: f64,
    dt_years: f64,
) -> Result<String, JsValue> {
    let res = mapbiomas::analyze_circular_buffer_raster(
        lulc_bands,
        n_bands,
        fuego_bands.as_deref(),
        width,
        height,
        win_xmin,
        win_ymin,
        win_xmax,
        win_ymax,
        center_lon,
        center_lat,
        radius_m,
        dt_years,
    );
    serde_json::to_string(&res).map_err(|e| JsValue::from_str(&e.to_string()))
}

/// Extrae estadísticas zonales en un buffer circular usando una LUT de 256 bytes configurable por perfil.
#[wasm_bindgen]
#[allow(clippy::too_many_arguments)]
pub fn wasm_analyze_buffer_raster_lut(
    lulc_bands: &[u8],
    n_bands: usize,
    fuego_bands: Option<Vec<u8>>,
    width: usize,
    height: usize,
    win_xmin: f64,
    win_ymin: f64,
    win_xmax: f64,
    win_ymax: f64,
    center_lon: f64,
    center_lat: f64,
    radius_m: f64,
    dt_years: f64,
    class_lut: &[u8],
) -> Result<String, JsValue> {
    let res = mapbiomas::analyze_circular_buffer_raster_with_lut(
        lulc_bands,
        n_bands,
        fuego_bands.as_deref(),
        width,
        height,
        win_xmin,
        win_ymin,
        win_xmax,
        win_ymax,
        center_lon,
        center_lat,
        radius_m,
        dt_years,
        class_lut,
    );
    serde_json::to_string(&res).map_err(|e| JsValue::from_str(&e.to_string()))
}

/// Analiza un buffer circular con bandas continuas Hansen Global Forest Change (treecover2000 + lossyear).
#[wasm_bindgen]
#[allow(clippy::too_many_arguments)]
pub fn wasm_analyze_buffer_hansen_gfc(
    treecover2000: &[u8],
    lossyear: &[u8],
    width: usize,
    height: usize,
    win_xmin: f64,
    win_ymin: f64,
    win_xmax: f64,
    win_ymax: f64,
    center_lon: f64,
    center_lat: f64,
    radius_m: f64,
    canopy_threshold_pct: u8,
    end_year_offset: u8,
) -> Result<String, JsValue> {
    let res = mapbiomas::analyze_circular_buffer_hansen_gfc(
        treecover2000,
        lossyear,
        width,
        height,
        win_xmin,
        win_ymin,
        win_xmax,
        win_ymax,
        center_lon,
        center_lat,
        radius_m,
        canopy_threshold_pct,
        end_year_offset,
    );
    serde_json::to_string(&res).map_err(|e| JsValue::from_str(&e.to_string()))
}

/// Genera matriz RGBA (Uint8Array) para cualquier perfil LUT de 256 bytes (mode 0..=5).
#[wasm_bindgen]
pub fn wasm_render_mapbiomas_rgba_lut(
    lulc_ini: &[u8],
    lulc_fin: &[u8],
    fuego_freq: Option<Vec<u8>>,
    class_lut: &[u8],
    mode: u8,
) -> Vec<u8> {
    mapbiomas::render_mapbiomas_rgba_with_lut(
        lulc_ini,
        lulc_fin,
        fuego_freq.as_deref(),
        class_lut,
        mode,
    )
}

/// Genera matriz RGBA (Uint8Array) para renderizar MapBiomas 2024 (mode=0) o Amenazas+Fuego (mode=1).
#[wasm_bindgen]
pub fn wasm_render_mapbiomas_rgba(
    lulc_ini: &[u8],
    lulc_fin: &[u8],
    fuego_freq: Option<Vec<u8>>,
    mode: u8,
) -> Vec<u8> {
    mapbiomas::render_mapbiomas_rgba(lulc_ini, lulc_fin, fuego_freq.as_deref(), mode)
}
