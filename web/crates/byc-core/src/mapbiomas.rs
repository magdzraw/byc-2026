use serde::{Deserialize, Serialize};

/// Grupos canónicos MapBiomas Chile Col. 2.0:
/// 0: Bosque Nativo {3, 59, 60, 67}
/// 1: Plantaciones Forestales {9}
/// 2: Matorral {66}
/// 3: Agricultura y Pasturas {14, 15, 18}
/// 4: Infraestructura / S.Veg. {22, 23, 24, 25, 61}
/// 5: Otras Naturales y Agua {10, 11, 12, 26, 29, 33, 34, 63}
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
    /// Transiciones desde Bosque Nativo (banda 0 -> última banda) hacia cada grupo no-BN [pf, mat, agro, infra, otras] en ha
    pub tr_bn_to_ha: [f64; 5],
    pub pct_reemplazo_pf: f64,
    pub tasa_puyravaud_r: Option<f64>,
    pub delta_bn_pct: f64,
    pub umbral_30_bn: String,
    /// Métricas de Fuego Col. 1 (si se proporcionaron bandas de fuego)
    pub fuego_pct_quemado: Option<f64>,
    pub fuego_ha_quemada: Option<f64>,
    pub fuego_freq_max: Option<u8>,
    pub fuego_ultimo_anio: Option<u16>,
}

/// Extrae estadísticas exactas a 30 m en un círculo de radio `radius_m` centrado en (center_lon, center_lat)
/// a partir de una ventana recortada del COG multibanda LULC y (opcionalmente) Fuego Col. 1.
///
/// - `lulc_bands`: `n_bands * width * height` (banda contigua por banda: band0, band1, ..., band_{n-1})
/// - `fuego_bands`: opcional `3 * width * height` (banda0=freq, banda1=ultimo_anio-2000, banda2=cob)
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
    let area_circle_ha = (std::f64::consts::PI * radius_m * radius_m) / 10_000.0;
    let npix = width * height;
    if width == 0 || height == 0 || n_bands == 0 || lulc_bands.len() < n_bands * npix {
        return empty_buffer_stats();
    }

    let dx_deg = (win_xmax - win_xmin) / width as f64;
    let dy_deg = (win_ymax - win_ymin) / height as f64;
    let m_per_deg_lat = 111_320.0_f64;
    let m_per_deg_lon = 111_320.0_f64 * center_lat.to_radians().cos();
    let r2 = radius_m * radius_m;

    let mut inside_circle_total = 0usize;
    let mut valid_per_band = vec![0usize; n_bands];
    let mut grp_counts = vec![[0usize; 6]; n_bands];

    // Transiciones banda 0 -> última banda
    let b_last = n_bands - 1;
    let mut tr_tot_valid = 0usize;
    let mut tr_bn_to_cnt = [0usize; 5]; // pf, mat, agro, infra, otras

    // Fuego Col. 1 sobre píxeles terrestres (excluyendo nodata=0, 27 y agua=33 en última banda LULC)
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
                let cls = lulc_bands[b * npix + idx];
                if is_valid_lulc(cls) {
                    valid_per_band[b] += 1;
                    grp_counts[b][mapbiomas_class_to_group(cls)] += 1;
                }
            }

            let c0 = lulc_bands[idx];
            let c1 = lulc_bands[b_last * npix + idx];
            if is_valid_lulc(c0) && is_valid_lulc(c1) {
                tr_tot_valid += 1;
                if is_native_forest(c0) && !is_native_forest(c1) {
                    let g_to = mapbiomas_class_to_group(c1);
                    if (1..=5).contains(&g_to) {
                        tr_bn_to_cnt[g_to - 1] += 1;
                    }
                }
            }

            if has_fuego && is_terrestrial_lulc(c1) {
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

    // Número esperado de píxeles en el círculo completo (incluso si la ventana del COG está recortada en el borde)
    let px_area_m2 = (dx_deg * m_per_deg_lon).abs() * (dy_deg * m_per_deg_lat).abs();
    let expected_circle_px = ((std::f64::consts::PI * r2) / px_area_m2.max(1.0)).max(1.0);
    let tot_last = valid_per_band[b_last];
    let frac_valida = tot_last as f64 / expected_circle_px;

    // Resguardo fronterizo/costero: < 10 % de cobertura válida -> delegar a respaldo comunal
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
    let umbral_30 = if pct_bn_fin < 30.0 { "< 30 %" } else { "≥ 30 %" }.to_string();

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
        fuego_pct_quemado: f_pct,
        fuego_ha_quemada: f_ha,
        fuego_freq_max: f_max,
        fuego_ultimo_anio: f_ult,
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
        fuego_pct_quemado: None,
        fuego_ha_quemada: None,
        fuego_freq_max: None,
        fuego_ultimo_anio: None,
    }
}

/// Genera imagen RGBA (4 bytes/píxel) para renderizar en Canvas / MapLibre GL y Mapa Estático 12C:
/// - `mode = 0`: Cobertura 2024 editorial MapBiomas Chile Col. 2.0
/// - `mode = 1`: Amenazas (Bosque Nativo persistente + Pérdida BN 1999-2024 + Fuego 1x / >=2x)
pub fn render_mapbiomas_rgba(
    lulc_ini: &[u8],
    lulc_fin: &[u8],
    fuego_freq: Option<&[u8]>,
    mode: u8,
) -> Vec<u8> {
    let n = lulc_fin.len();
    let mut out = vec![0u8; n * 4];

    if mode == 0 {
        for i in 0..n {
            let cls = lulc_fin[i];
            let rgba: [u8; 4] = match cls {
                3 | 59 | 60 | 67 => [46, 133, 85, 225],    // Bosque nativo
                9 => [158, 123, 66, 215],                  // Plantaciones
                66 => [212, 200, 163, 185],                // Matorral
                14 | 15 | 18 => [229, 197, 213, 185],      // Agro / Pastura
                22 | 23 | 24 | 25 | 61 => [209, 102, 88, 205], // Infraestructura
                10 | 11 | 12 | 26 | 29 | 34 | 63 => [189, 211, 214, 170], // Otras nat.
                33 => [181, 208, 224, 180],                // Agua
                _ => [0, 0, 0, 0],
            };
            let o = i * 4;
            out[o..o + 4].copy_from_slice(&rgba);
        }
    } else {
        let has_ini = lulc_ini.len() == n;
        let has_fq = fuego_freq.map_or(false, |f| f.len() == n);
        for i in 0..n {
            let cf = lulc_fin[i];
            let mut rgba = [0u8; 4];
            if is_native_forest(cf) {
                rgba = [196, 222, 199, 195]; // BN persistente verde salvia suave
            }
            if has_ini && is_native_forest(lulc_ini[i]) && is_valid_lulc(cf) && !is_native_forest(cf) {
                rgba = [217, 140, 33, 235]; // Pérdida BN 1999-2024
            }
            if has_fq && is_terrestrial_lulc(cf) {
                if let Some(fq_arr) = fuego_freq {
                    let fq = fq_arr[i];
                    if fq >= 2 {
                        rgba = [127, 0, 13, 245]; // Quemado >=2 veces
                    } else if fq == 1 {
                        rgba = [217, 72, 38, 225]; // Quemado 1 vez
                    }
                }
            }
            let o = i * 4;
            out[o..o + 4].copy_from_slice(&rgba);
        }
    }
    out
}
