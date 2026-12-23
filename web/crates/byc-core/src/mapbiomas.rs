use serde::{Deserialize, Serialize};

/// Grupos canónicos de cobertura del suelo (valores válidos en la LUT de 256 bytes):
/// 0: Bosque / Hábitat Nativo
/// 1: Plantaciones Forestales / Silvicultura
/// 2: Matorral / Vegetación Secundaria / Pastizal
/// 3: Agricultura y Pasturas
/// 4: Infraestructura / Urbano / Suelo sin Vegetación
/// 5: Otras Coberturas Naturales (humedales, nieve, afloramientos)
/// 6: Agua (válida en LULC, pero excluida de fuego terrestre)
/// 255: NoData (píxel inválido)
pub const GRP_NATIVE: u8 = 0;
pub const GRP_PLANTATION: u8 = 1;
pub const GRP_SHRUB: u8 = 2;
pub const GRP_AGRO: u8 = 3;
pub const GRP_INFRA: u8 = 4;
pub const GRP_OTHER_NAT: u8 = 5;
pub const GRP_WATER: u8 = 6;
pub const GRP_NODATA: u8 = 255;

/// Tabla de búsqueda (LUT) por defecto para MapBiomas Chile Colección 2.0.
/// Replica exactamente las clases originales:
/// - Bosque Nativo: {3, 59, 60, 67}
/// - Plantaciones: {9}
/// - Matorral: {66}
/// - Agricultura y Pasturas: {14, 15, 18}
/// - Infraestructura / S.Veg.: {22, 23, 24, 25, 61}
/// - Agua: {33}
/// - NoData: {0, 27}
/// - Resto de códigos válidos -> Otras Naturales (5)
pub fn default_chile_col2_lut() -> [u8; 256] {
    let mut lut = [GRP_OTHER_NAT; 256];
    lut[0] = GRP_NODATA;
    lut[27] = GRP_NODATA;
    for &c in &[3usize, 59, 60, 67] {
        lut[c] = GRP_NATIVE;
    }
    lut[9] = GRP_PLANTATION;
    lut[66] = GRP_SHRUB;
    for &c in &[14usize, 15, 18] {
        lut[c] = GRP_AGRO;
    }
    for &c in &[22usize, 23, 24, 25, 61] {
        lut[c] = GRP_INFRA;
    }
    lut[33] = GRP_WATER;
    lut
}

/// Retrocompatibilidad: grupo canónico (0..=5) para MapBiomas Chile Col. 2.0 (Agua se agrupa con Otras Naturales en índice 5).
#[inline]
pub fn mapbiomas_class_to_group(cls: u8) -> usize {
    match cls {
        3 | 59 | 60 | 67 => 0,
        9 => 1,
        66 => 2,
        14 | 15 | 18 => 3,
        22 | 23 | 24 | 25 | 61 => 4,
        _ => 5,
    }
}

#[inline]
pub fn is_native_forest(cls: u8) -> bool {
    matches!(cls, 3 | 59 | 60 | 67)
}

#[inline]
pub fn is_valid_lulc(cls: u8) -> bool {
    cls != 0 && cls != 27
}

#[inline]
pub fn is_terrestrial_lulc(cls: u8) -> bool {
    cls != 0 && cls != 27 && cls != 33
}

#[inline]
fn lut_group_to_idx6(g: u8) -> usize {
    match g {
        0 => 0,
        1 => 1,
        2 => 2,
        3 => 3,
        4 => 4,
        _ => 5, // Otras Naturales (5) y Agua (6) -> grupo 5 en barras de 6 categorías
    }
}

/// Tasa anual compuesta de Puyravaud (2003), en %/año.
pub fn puyravaud_rate(a1: f64, a2: f64, dt: f64) -> Option<f64> {
    if dt <= 0.0 || a1 <= 0.0 || a2 <= 0.0 {
        return None;
    }
    Some(((1.0 / dt) * (a2 / a1).ln() * 100.0 * 1000.0).round() / 1000.0)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BufferRasterStats {
    pub valid: bool,
    pub valid_fraction: f64,
    pub area_mapeada_ha: f64,
    /// Porcentajes por grupo (6) en cada banda/año: [n_bands][6]
    pub pct_by_band: Vec<[f64; 6]>,
    /// Hectáreas por grupo (6) en cada banda/año: [n_bands][6]
    pub ha_by_band: Vec<[f64; 6]>,
    /// Transiciones desde Hábitat/Bosque Nativo (banda 0 -> última banda) hacia [pf, mat, agro, infra, otras] en ha
    pub tr_bn_to_ha: [f64; 5],
    pub pct_reemplazo_pf: f64,
    pub tasa_puyravaud_r: Option<f64>,
    pub delta_bn_pct: f64,
    pub umbral_30_bn: String,
    /// Código neutro independiente del idioma: "BELOW_30" | "ABOVE_30" | "NO_DATA"
    pub umbral_30_code: String,
    /// Métricas de Fuego (si se proporcionaron bandas de fuego)
    pub fuego_pct_quemado: Option<f64>,
    pub fuego_ha_quemada: Option<f64>,
    pub fuego_freq_max: Option<u8>,
    pub fuego_ultimo_anio: Option<u16>,
}

/// Extrae estadísticas exactas en un buffer circular usando una LUT de 256 bytes configurable por perfil
/// (MapBiomas Chile, MapBiomas LatAm/Brasil, ESA WorldCover, CORINE, NLCD o GeoTIFF personalizado).
#[allow(clippy::too_many_arguments)]
pub fn analyze_circular_buffer_raster_with_lut(
    lulc_bands: &[u8],
    n_bands: usize,
    fuego_bands: Option<&[u8]>,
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
) -> BufferRasterStats {
    let default_lut = default_chile_col2_lut();
    let lut: &[u8] = if class_lut.len() == 256 {
        class_lut
    } else {
        &default_lut
    };

    let area_circle_ha = (std::f64::consts::PI * radius_m * radius_m) / 10_000.0;
    let npix = width * height;
    if width == 0 || height == 0 || n_bands == 0 || lulc_bands.len() < n_bands * npix {
        return empty_buffer_stats();
    }

    let dx_deg = (win_xmax - win_xmin) / width as f64;
    let dy_deg = (win_ymax - win_ymin) / height as f64;
    let m_per_deg_lat = 111_320.0_f64;
    let m_per_deg_lon = 111_320.0_f64 * center_lat.to_radians().cos().max(1e-6);
    let r2 = radius_m * radius_m;

    let mut inside_circle_total = 0usize;
    let mut valid_per_band = vec![0usize; n_bands];
    let mut grp_counts = vec![[0usize; 6]; n_bands];

    let b_last = n_bands - 1;
    let mut tr_tot_valid = 0usize;
    let mut tr_bn_to_cnt = [0usize; 5];

    let has_fuego = fuego_bands.map_or(false, |f| f.len() >= 2 * npix);
    let mut fuego_terr_tot = 0usize;
    let mut fuego_burned_cnt = 0usize;
    let mut fuego_max_freq = 0u8;
    let mut fuego_max_year = 0u16;

    for row in 0..height {
        let lat = win_ymax - (row as f64 + 0.5) * dy_deg;
        let dym = (lat - center_lat) * m_per_deg_lat;
        let dy2 = dym * dym;
        if dy2 > r2 {
            continue;
        }
        let row_off = row * width;
        for col in 0..width {
            let lon = win_xmin + (col as f64 + 0.5) * dx_deg;
            let dxm = (lon - center_lon) * m_per_deg_lon;
            if dxm * dxm + dy2 > r2 {
                continue;
            }
            inside_circle_total += 1;
            let idx = row_off + col;

            for b in 0..n_bands {
                let g = lut[lulc_bands[b * npix + idx] as usize];
                if g != GRP_NODATA {
                    valid_per_band[b] += 1;
                    grp_counts[b][lut_group_to_idx6(g)] += 1;
                }
            }

            let g0 = lut[lulc_bands[idx] as usize];
            let g1 = lut[lulc_bands[b_last * npix + idx] as usize];
            if g0 != GRP_NODATA && g1 != GRP_NODATA {
                tr_tot_valid += 1;
                if g0 == GRP_NATIVE && g1 != GRP_NATIVE {
                    let g_to = lut_group_to_idx6(g1);
                    if (1..=5).contains(&g_to) {
                        tr_bn_to_cnt[g_to - 1] += 1;
                    }
                }
            }

            if has_fuego && g1 != GRP_NODATA && g1 != GRP_WATER {
                fuego_terr_tot += 1;
                if let Some(fb) = fuego_bands {
                    let fq = fb[idx];
                    let yr_off = fb[npix + idx];
                    if fq > 0 {
                        fuego_burned_cnt += 1;
                        if fq > fuego_max_freq {
                            fuego_max_freq = fq;
                        }
                    }
                    if yr_off > 0 {
                        let yr = 2000u16 + yr_off as u16;
                        if (2001..=2035).contains(&yr) && yr > fuego_max_year {
                            fuego_max_year = yr;
                        }
                    }
                }
            }
        }
    }

    let px_area_m2 = (dx_deg * m_per_deg_lon).abs() * (dy_deg * m_per_deg_lat).abs();
    let expected_circle_px = ((std::f64::consts::PI * r2) / px_area_m2.max(1.0)).max(1.0);
    let tot_last = valid_per_band[b_last];
    let frac_valida = tot_last as f64 / expected_circle_px;

    // Resguardo fronterizo/costero: < 10 % de cobertura válida -> no concluyente
    if tot_last == 0 || inside_circle_total == 0 || frac_valida < 0.10 {
        return BufferRasterStats {
            valid: false,
            valid_fraction: (frac_valida * 1000.0).round() / 1000.0,
            ..empty_buffer_stats()
        };
    }

    let area_mapeada_ha = area_circle_ha * frac_valida.min(1.0);
    let mut pct_by_band = Vec::with_capacity(n_bands);
    let mut ha_by_band = Vec::with_capacity(n_bands);
    for b in 0..n_bands {
        let tb = valid_per_band[b].max(1) as f64;
        let area_b = area_circle_ha * (valid_per_band[b] as f64 / expected_circle_px).min(1.0);
        let mut pb = [0.0f64; 6];
        let mut hb = [0.0f64; 6];
        for g in 0..6 {
            let frac = grp_counts[b][g] as f64 / tb;
            pb[g] = (frac * 10000.0).round() / 100.0;
            hb[g] = (frac * area_b * 100.0).round() / 100.0;
        }
        pct_by_band.push(pb);
        ha_by_band.push(hb);
    }

    let mut tr_bn_to_ha = [0.0f64; 5];
    let mut bruta_ha = 0.0;
    if tr_tot_valid > 0 {
        for g in 0..5 {
            let ha = (tr_bn_to_cnt[g] as f64 / tr_tot_valid as f64) * area_mapeada_ha;
            tr_bn_to_ha[g] = (ha * 100.0).round() / 100.0;
            bruta_ha += ha;
        }
    }
    let pct_reemplazo_pf = if bruta_ha > 1e-6 {
        ((tr_bn_to_ha[0] / bruta_ha) * 1000.0).round() / 10.0
    } else {
        0.0
    };

    let bn1 = ha_by_band[0][0];
    let bn2 = ha_by_band[b_last][0];
    let delta_bn = if bn1 > 0.0 {
        (((bn2 - bn1) / bn1) * 10000.0).round() / 100.0
    } else {
        0.0
    };
    let r_puy = puyravaud_rate(bn1, bn2, dt_years);
    let pct_bn_fin = pct_by_band[b_last][0];
    let (umbral_30, umbral_30_code) = if pct_bn_fin < 30.0 {
        ("< 30 %".to_string(), "BELOW_30".to_string())
    } else {
        ("≥ 30 %".to_string(), "ABOVE_30".to_string())
    };

    let (f_pct, f_ha, f_max, f_ult) = if has_fuego && fuego_terr_tot > 0 {
        let frac = fuego_burned_cnt as f64 / fuego_terr_tot as f64;
        (
            Some((frac * 10000.0).round() / 100.0),
            Some((frac * area_mapeada_ha * 100.0).round() / 100.0),
            Some(fuego_max_freq),
            if fuego_max_year >= 2001 {
                Some(fuego_max_year)
            } else {
                None
            },
        )
    } else {
        (None, None, None, None)
    };

    BufferRasterStats {
        valid: true,
        valid_fraction: (frac_valida * 1000.0).round() / 1000.0,
        area_mapeada_ha: (area_mapeada_ha * 100.0).round() / 100.0,
        pct_by_band,
        ha_by_band,
        tr_bn_to_ha,
        pct_reemplazo_pf,
        tasa_puyravaud_r: r_puy,
        delta_bn_pct: delta_bn,
        umbral_30_bn: umbral_30,
        umbral_30_code,
        fuego_pct_quemado: f_pct,
        fuego_ha_quemada: f_ha,
        fuego_freq_max: f_max,
        fuego_ultimo_anio: f_ult,
    }
}

/// Retrocompatibilidad: ejecuta análisis zonal con el perfil MapBiomas Chile Col. 2.0 por defecto.
#[allow(clippy::too_many_arguments)]
pub fn analyze_circular_buffer_raster(
    lulc_bands: &[u8],
    n_bands: usize,
    fuego_bands: Option<&[u8]>,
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
) -> BufferRasterStats {
    let lut = default_chile_col2_lut();
    analyze_circular_buffer_raster_with_lut(
        lulc_bands,
        n_bands,
        fuego_bands,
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
        &lut,
    )
}

/// Analiza un buffer circular usando bandas continuas de Hansen Global Forest Change (30 m global):
/// - `treecover2000`: porcentaje de dosel arbóreo año 2000 (0..=100; >100 indica NoData)
/// - `lossyear`: 0 = sin pérdida, 1..=end_year_offset = año de pérdida (2001..2000+end_year_offset)
/// Genera trayectoria anual completa 2000..=2000+end_year_offset, tasa de Puyravaud (2003) y umbral 30 %.
#[allow(clippy::too_many_arguments)]
pub fn analyze_circular_buffer_hansen_gfc(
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
) -> BufferRasterStats {
    let area_circle_ha = (std::f64::consts::PI * radius_m * radius_m) / 10_000.0;
    let npix = width * height;
    let end_yr = end_year_offset.clamp(1, 30) as usize;
    let n_years = end_yr + 1; // índice 0 = año 2000, índice end_yr = 2000 + end_yr
    if width == 0 || height == 0 || treecover2000.len() < npix || lossyear.len() < npix {
        return empty_buffer_stats();
    }

    let dx_deg = (win_xmax - win_xmin) / width as f64;
    let dy_deg = (win_ymax - win_ymin) / height as f64;
    let m_per_deg_lat = 111_320.0_f64;
    let m_per_deg_lon = 111_320.0_f64 * center_lat.to_radians().cos().max(1e-6);
    let r2 = radius_m * radius_m;
    let thr = canopy_threshold_pct.clamp(1, 100);

    let mut valid_px = 0usize;
    let mut forest_2000 = 0usize;
    let mut loss_by_year = vec![0usize; n_years]; // loss_by_year[y] = pérdidas ocurridas en el año 2000+y (y>=1)

    for row in 0..height {
        let lat = win_ymax - (row as f64 + 0.5) * dy_deg;
        let dym = (lat - center_lat) * m_per_deg_lat;
        let dy2 = dym * dym;
        if dy2 > r2 {
            continue;
        }
        let row_off = row * width;
        for col in 0..width {
            let lon = win_xmin + (col as f64 + 0.5) * dx_deg;
            let dxm = (lon - center_lon) * m_per_deg_lon;
            if dxm * dxm + dy2 > r2 {
                continue;
            }
            let idx = row_off + col;
            let tc = treecover2000[idx];
            if tc > 100 {
                continue;
            }
            valid_px += 1;
            if tc >= thr {
                forest_2000 += 1;
                let ly = lossyear[idx] as usize;
                if ly >= 1 && ly <= end_yr {
                    loss_by_year[ly] += 1;
                }
            }
        }
    }

    let px_area_m2 = (dx_deg * m_per_deg_lon).abs() * (dy_deg * m_per_deg_lat).abs();
    let expected_circle_px = ((std::f64::consts::PI * r2) / px_area_m2.max(1.0)).max(1.0);
    let frac_valida = valid_px as f64 / expected_circle_px;
    if valid_px == 0 || frac_valida < 0.10 {
        return BufferRasterStats {
            valid: false,
            valid_fraction: (frac_valida * 1000.0).round() / 1000.0,
            ..empty_buffer_stats()
        };
    }

    let area_mapeada_ha = area_circle_ha * frac_valida.min(1.0);
    let mut pct_by_band = Vec::with_capacity(n_years);
    let mut ha_by_band = Vec::with_capacity(n_years);
    let mut cum_loss = 0usize;
    let vp_f = valid_px as f64;

    for y in 0..n_years {
        if y >= 1 {
            cum_loss += loss_by_year[y];
        }
        let f_rem = forest_2000.saturating_sub(cum_loss);
        let non_forest_init = valid_px.saturating_sub(forest_2000);
        // Grupo 0 = Bosque remanente, Grupo 2 = Pérdida acumulada (deforestación), Grupo 5 = No bosque inicial
        let frac_f = f_rem as f64 / vp_f;
        let frac_loss = cum_loss as f64 / vp_f;
        let frac_other = non_forest_init as f64 / vp_f;

        pct_by_band.push([
            (frac_f * 10000.0).round() / 100.0,
            0.0,
            (frac_loss * 10000.0).round() / 100.0,
            0.0,
            0.0,
            (frac_other * 10000.0).round() / 100.0,
        ]);
        ha_by_band.push([
            (frac_f * area_mapeada_ha * 100.0).round() / 100.0,
            0.0,
            (frac_loss * area_mapeada_ha * 100.0).round() / 100.0,
            0.0,
            0.0,
            (frac_other * area_mapeada_ha * 100.0).round() / 100.0,
        ]);
    }

    let loss_total_ha = ((cum_loss as f64 / vp_f) * area_mapeada_ha * 100.0).round() / 100.0;
    let bn1 = ha_by_band[0][0];
    let bn2 = ha_by_band[n_years - 1][0];
    let delta_bn = if bn1 > 0.0 {
        (((bn2 - bn1) / bn1) * 10000.0).round() / 100.0
    } else {
        0.0
    };
    let r_puy = puyravaud_rate(bn1, bn2, end_yr as f64);
    let pct_bn_fin = pct_by_band[n_years - 1][0];
    let (umbral_30, umbral_30_code) = if pct_bn_fin < 30.0 {
        ("< 30 %".to_string(), "BELOW_30".to_string())
    } else {
        ("≥ 30 %".to_string(), "ABOVE_30".to_string())
    };

    BufferRasterStats {
        valid: true,
        valid_fraction: (frac_valida * 1000.0).round() / 1000.0,
        area_mapeada_ha: (area_mapeada_ha * 100.0).round() / 100.0,
        pct_by_band,
        ha_by_band,
        // Pérdida de bosque acumulada registrada en slot "Matorral / Degradación / Pérdida" (índice 1)
        tr_bn_to_ha: [0.0, loss_total_ha, 0.0, 0.0, 0.0],
        pct_reemplazo_pf: 0.0,
        tasa_puyravaud_r: r_puy,
        delta_bn_pct: delta_bn,
        umbral_30_bn: umbral_30,
        umbral_30_code,
        fuego_pct_quemado: None,
        fuego_ha_quemada: None,
        fuego_freq_max: None,
        fuego_ultimo_anio: None,
    }
}

fn empty_buffer_stats() -> BufferRasterStats {
    BufferRasterStats {
        valid: false,
        valid_fraction: 0.0,
        area_mapeada_ha: 0.0,
        pct_by_band: vec![],
        ha_by_band: vec![],
        tr_bn_to_ha: [0.0; 5],
        pct_reemplazo_pf: 0.0,
        tasa_puyravaud_r: None,
        delta_bn_pct: 0.0,
        umbral_30_bn: "Sin dato".to_string(),
        umbral_30_code: "NO_DATA".to_string(),
        fuego_pct_quemado: None,
        fuego_ha_quemada: None,
        fuego_freq_max: None,
        fuego_ultimo_anio: None,
    }
}

/// Genera imagen RGBA (4 bytes/píxel) a partir de cualquier LUT de 256 bytes:
/// - `mode = 0`: Cobertura editorial completa (6 grupos + agua)
/// - `mode = 1`: Compuesto de amenazas (Bosque Nativo persistente + Pérdida BN + Fuego 1x / >=2x)
/// - `mode = 2`: Capa independiente de Pérdida de Bosque Nativo
/// - `mode = 3`: Capa independiente de Plantaciones Forestales
/// - `mode = 4`: Capa independiente de Fuego (frecuencia 1x / 2x / >=3x)
/// - `mode = 5`: Capa independiente de Presión Agropecuaria / Urbana
pub fn render_mapbiomas_rgba_with_lut(
    lulc_ini: &[u8],
    lulc_fin: &[u8],
    fuego_freq: Option<&[u8]>,
    class_lut: &[u8],
    mode: u8,
) -> Vec<u8> {
    let default_lut = default_chile_col2_lut();
    let lut: &[u8] = if class_lut.len() == 256 {
        class_lut
    } else {
        &default_lut
    };

    let n = lulc_fin.len();
    let mut out = vec![0u8; n * 4];
    let has_ini = lulc_ini.len() == n;
    let has_fq = fuego_freq.map_or(false, |f| f.len() == n);

    match mode {
        0 => {
            for i in 0..n {
                let g = lut[lulc_fin[i] as usize];
                let rgba: [u8; 4] = match g {
                    GRP_NATIVE => [46, 133, 85, 225],
                    GRP_PLANTATION => [158, 123, 66, 215],
                    GRP_SHRUB => [212, 200, 163, 185],
                    GRP_AGRO => [229, 197, 213, 185],
                    GRP_INFRA => [209, 102, 88, 205],
                    GRP_OTHER_NAT => [189, 211, 214, 170],
                    GRP_WATER => [181, 208, 224, 180],
                    _ => [0, 0, 0, 0],
                };
                let o = i * 4;
                out[o..o + 4].copy_from_slice(&rgba);
            }
        }
        1 => {
            for i in 0..n {
                let gf = lut[lulc_fin[i] as usize];
                let mut rgba = [0u8; 4];
                if gf == GRP_NATIVE {
                    rgba = [196, 222, 199, 195];
                }
                if has_ini && lut[lulc_ini[i] as usize] == GRP_NATIVE && gf != GRP_NODATA && gf != GRP_NATIVE {
                    rgba = [217, 140, 33, 235];
                }
                if has_fq && gf != GRP_NODATA && gf != GRP_WATER {
                    if let Some(fq_arr) = fuego_freq {
                        let fq = fq_arr[i];
                        if fq >= 2 {
                            rgba = [127, 0, 13, 245];
                        } else if fq == 1 {
                            rgba = [217, 72, 38, 225];
                        }
                    }
                }
                let o = i * 4;
                out[o..o + 4].copy_from_slice(&rgba);
            }
        }
        2 => {
            if has_ini {
                for i in 0..n {
                    let gf = lut[lulc_fin[i] as usize];
                    if lut[lulc_ini[i] as usize] == GRP_NATIVE && gf != GRP_NODATA && gf != GRP_NATIVE {
                        let o = i * 4;
                        let rgba: [u8; 4] = if gf == GRP_PLANTATION {
                            [245, 158, 11, 230]
                        } else {
                            [251, 191, 36, 205]
                        };
                        out[o..o + 4].copy_from_slice(&rgba);
                    }
                }
            }
        }
        3 => {
            for i in 0..n {
                if lut[lulc_fin[i] as usize] == GRP_PLANTATION {
                    let o = i * 4;
                    out[o..o + 4].copy_from_slice(&[168, 85, 247, 148]);
                }
            }
        }
        4 => {
            if let Some(fq_arr) = fuego_freq {
                if has_fq {
                    for i in 0..n {
                        let gf = lut[lulc_fin[i] as usize];
                        if gf != GRP_NODATA && gf != GRP_WATER {
                            let fq = fq_arr[i];
                            if fq > 0 {
                                let o = i * 4;
                                let rgba: [u8; 4] = if fq >= 3 {
                                    [153, 0, 36, 250]
                                } else if fq == 2 {
                                    [220, 30, 38, 242]
                                } else {
                                    [255, 82, 28, 228]
                                };
                                out[o..o + 4].copy_from_slice(&rgba);
                            }
                        }
                    }
                }
            }
        }
        5 => {
            for i in 0..n {
                let gf = lut[lulc_fin[i] as usize];
                if gf == GRP_AGRO || gf == GRP_INFRA {
                    let o = i * 4;
                    out[o..o + 4].copy_from_slice(&[226, 160, 190, 135]);
                }
            }
        }
        _ => {}
    }
    out
}

/// Retrocompatibilidad: renderiza RGBA usando la LUT MapBiomas Chile Col. 2.0 por defecto.
pub fn render_mapbiomas_rgba(
    lulc_ini: &[u8],
    lulc_fin: &[u8],
    fuego_freq: Option<&[u8]>,
    mode: u8,
) -> Vec<u8> {
    let lut = default_chile_col2_lut();
    render_mapbiomas_rgba_with_lut(lulc_ini, lulc_fin, fuego_freq, &lut, mode)
}
