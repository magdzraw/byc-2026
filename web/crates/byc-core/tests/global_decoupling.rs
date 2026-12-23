use byc_core::bayesian::{compute_evanno_and_consensus, McmcRunResult};
use byc_core::mapbiomas::{
    analyze_circular_buffer_hansen_gfc, analyze_circular_buffer_raster,
    analyze_circular_buffer_raster_with_lut, default_chile_col2_lut,
    render_mapbiomas_rgba, render_mapbiomas_rgba_with_lut,
    GRP_AGRO, GRP_INFRA, GRP_NATIVE, GRP_NODATA, GRP_OTHER_NAT, GRP_PLANTATION, GRP_SHRUB, GRP_WATER,
};
use byc_core::spatial::{compute_eoo_aoo, PointCoord};

#[test]
fn test_chile_col2_lut_exact_equivalence() {
    let w = 40;
    let h = 40;
    let npix = w * h;
    let mut lulc = vec![0u8; 2 * npix];
    let mut fuego = vec![0u8; 3 * npix];
    for r in 0..h {
        for c in 0..w {
            let idx = r * w + c;
            // Banda 0 (1999): mayormente bosque nativo (3, 59) y algo de matorral (66)
            lulc[idx] = if c < 28 { 3 } else if c < 34 { 59 } else { 66 };
            // Banda 1 (2024): parte del bosque nativo pasa a plantaciones (9), agro (15) o agua (33)
            lulc[npix + idx] = if c < 18 {
                3
            } else if c < 26 {
                9
            } else if c < 32 {
                15
            } else if c < 36 {
                24
            } else {
                33
            };
            if r >= 10 && r < 20 && c < 20 {
                fuego[idx] = 2;
                fuego[npix + idx] = 23; // 2023
            }
        }
    }

    let lut = default_chile_col2_lut();
    let ref_res = analyze_circular_buffer_raster(
        &lulc, 2, Some(&fuego), w, h, -72.2, -37.2, -71.8, -36.8, -72.0, -37.0, 12000.0, 25.0,
    );
    let lut_res = analyze_circular_buffer_raster_with_lut(
        &lulc, 2, Some(&fuego), w, h, -72.2, -37.2, -71.8, -36.8, -72.0, -37.0, 12000.0, 25.0, &lut,
    );
    assert!(ref_res.valid);
    assert_eq!(ref_res.area_mapeada_ha, lut_res.area_mapeada_ha);
    assert_eq!(ref_res.pct_by_band, lut_res.pct_by_band);
    assert_eq!(ref_res.ha_by_band, lut_res.ha_by_band);
    assert_eq!(ref_res.tr_bn_to_ha, lut_res.tr_bn_to_ha);
    assert_eq!(ref_res.tasa_puyravaud_r, lut_res.tasa_puyravaud_r);
    assert_eq!(ref_res.fuego_pct_quemado, lut_res.fuego_pct_quemado);
    assert_eq!(ref_res.umbral_30_code, lut_res.umbral_30_code);

    let rgba_ref = render_mapbiomas_rgba(&lulc[..npix], &lulc[npix..], Some(&fuego[..npix]), 1);
    let rgba_lut = render_mapbiomas_rgba_with_lut(&lulc[..npix], &lulc[npix..], Some(&fuego[..npix]), &lut, 1);
    assert_eq!(rgba_ref, rgba_lut);
}

#[test]
fn test_mapbiomas_latam_lut_and_esa_worldcover() {
    // 1. Perfil MapBiomas Brasil/LatAm: nativo {3,4,5}, plantaciones {9}, agro {15,18}, infra {24}, agua {33}
    let mut lut_br = [GRP_OTHER_NAT; 256];
    lut_br[0] = GRP_NODATA;
    lut_br[27] = GRP_NODATA;
    for &c in &[3usize, 4, 5, 6, 49] {
        lut_br[c] = GRP_NATIVE;
    }
    lut_br[9] = GRP_PLANTATION;
    for &c in &[11usize, 12, 29, 32, 50] {
        lut_br[c] = GRP_SHRUB;
    }
    for &c in &[14usize, 15, 18, 19, 20, 21, 39, 40, 41] {
        lut_br[c] = GRP_AGRO;
    }
    for &c in &[22usize, 23, 24, 25, 30] {
        lut_br[c] = GRP_INFRA;
    }
    for &c in &[26usize, 31, 33] {
        lut_br[c] = GRP_WATER;
    }

    let w = 30;
    let h = 30;
    let npix = w * h;
    let mut lulc_br = vec![0u8; 2 * npix];
    for i in 0..npix {
        // 1985: 80% floresta/savana (3, 4), 20% pastura (15)
        lulc_br[i] = if i % 5 == 0 { 15 } else if i % 2 == 0 { 3 } else { 4 };
        // 2023: 20% floresta (3), 40% agro/soja (39), 20% plantación (9), 20% urbano (24)
        lulc_br[npix + i] = match i % 5 {
            0 => 3,
            1 | 2 => 39,
            3 => 9,
            _ => 24,
        };
    }
    let res_br = analyze_circular_buffer_raster_with_lut(
        &lulc_br, 2, None, w, h, -48.5, -24.5, -48.1, -24.1, -48.3, -24.3, 10000.0, 38.0, &lut_br,
    );
    assert!(res_br.valid);
    assert_eq!(res_br.umbral_30_code, "BELOW_30");
    assert!(res_br.tasa_puyravaud_r.unwrap() < -2.0);
    assert!(res_br.tr_bn_to_ha[2] > 0.0, "Debe detectar transición BN -> Agro (soja/pastura)");

    // 2. Perfil ESA WorldCover 10 m: nativo {10, 95}, shrub/grass {20, 30}, cropland {40}, built-up {50, 60}, water {80}
    let mut lut_wc = [GRP_OTHER_NAT; 256];
    lut_wc[0] = GRP_NODATA;
    lut_wc[10] = GRP_NATIVE;
    lut_wc[95] = GRP_NATIVE;
    lut_wc[20] = GRP_SHRUB;
    lut_wc[30] = GRP_SHRUB;
    lut_wc[40] = GRP_AGRO;
    lut_wc[50] = GRP_INFRA;
    lut_wc[60] = GRP_INFRA;
    lut_wc[80] = GRP_WATER;

    let lulc_wc = vec![10u8; npix]; // 100 % bosque (1 banda)
    let res_wc = analyze_circular_buffer_raster_with_lut(
        &lulc_wc, 1, None, w, h, 20.0, 38.0, 20.4, 38.4, 20.2, 38.2, 8000.0, 1.0, &lut_wc,
    );
    assert!(res_wc.valid);
    assert_eq!(res_wc.umbral_30_code, "ABOVE_30");
    assert!((res_wc.pct_by_band[0][0] - 100.0).abs() < 0.01);
}

#[test]
fn test_hansen_gfc_continuous_loss() {
    let w = 30;
    let h = 30;
    let npix = w * h;
    let mut tc = vec![0u8; npix];
    let mut ly = vec![0u8; npix];

    // 50 % bosque inicial (80 % dosel), 25 % bosque inicial que pierde cobertura en 2010 (ly=10) y 2020 (ly=20), 25 % no-bosque (15 % dosel)
    for i in 0..npix {
        match i % 4 {
            0 | 1 => {
                tc[i] = 80;
                ly[i] = 0;
            }
            2 => {
                tc[i] = 65;
                ly[i] = if i % 8 == 2 { 10 } else { 20 };
            }
            _ => {
                tc[i] = 15; // bajo umbral 30 % -> no bosque
                ly[i] = 0;
            }
        }
    }

    let res = analyze_circular_buffer_hansen_gfc(
        &tc, &ly, w, h, -87.0, 30.2, -86.4, 30.8, -86.7, 30.5, 10000.0, 30, 24,
    );
    assert!(res.valid);
    assert_eq!(res.pct_by_band.len(), 25, "Serie anual completa 2000..=2024 (25 pasos)");
    assert!((res.pct_by_band[0][0] - 75.0).abs() < 3.0, "Bosque año 2000 ~75 %: {}", res.pct_by_band[0][0]);
    assert!((res.pct_by_band[24][0] - 50.0).abs() < 3.0, "Bosque año 2024 ~50 %: {}", res.pct_by_band[24][0]);
    assert!(res.tasa_puyravaud_r.unwrap() < -1.0, "Tasa Puyravaud negativa esperada: {:?}", res.tasa_puyravaud_r);
    assert_eq!(res.umbral_30_code, "ABOVE_30");
}

#[test]
fn test_eoo_world_land_mask_bbox_clip() {
    // Máscara sintética con 2 continentes: uno lejano (Oceanía, debe descartarse por bbox) y una península en Florida
    let mask = r#"{
      "type": "FeatureCollection",
      "features": [
        {
          "type": "Feature",
          "properties": {"name": "FarAway"},
          "geometry": {
            "type": "Polygon",
            "coordinates": [[[140.0, -35.0], [150.0, -35.0], [150.0, -25.0], [140.0, -25.0], [140.0, -35.0]]]
          }
        },
        {
          "type": "Feature",
          "properties": {"name": "FloridaSlice"},
          "geometry": {
            "type": "Polygon",
            "coordinates": [[[-87.5, 30.0], [-85.5, 30.0], [-85.5, 31.2], [-87.5, 31.2], [-87.5, 30.0]]]
          }
        }
      ]
    }"#;

    // Puntos cuyo MCP incluye agua al sur (lat 29.0) y tierra al norte (30.2..31.0)
    let pts = vec![
        PointCoord { lon: -87.2, lat: 30.8 },
        PointCoord { lon: -86.0, lat: 30.8 },
        PointCoord { lon: -86.6, lat: 29.0 },
    ];
    let res = compute_eoo_aoo(&pts, Some(mask), 5, None);
    assert!(res.eoo_raw_km2 > res.eoo_terrestrial_km2, "Recorte terrestre debe eliminar porción marina");
    assert!(res.eoo_terrestrial_km2 > 1000.0);
    assert_eq!(res.b1_iucn_code, "VU");
    assert_eq!(res.b2_code, "EN");
    assert_eq!(res.criterion_b_cat, "EN");
}

#[test]
fn test_language_neutral_codes() {
    let run = McmcRunResult {
        k: 2,
        replicate_id: 1,
        est_ln_prob_data: -120.0,
        mean_ln_like: -119.0,
        var_ln_like: 2.0,
        alpha_mean: 0.1,
        f_means: vec![0.2, 0.2],
        locprior_r_mean: None,
        ess_ln_like: 80.0,
        post_ln_l_samples: vec![-119.0; 20],
        q_ind: vec![0.95, 0.05, 0.55, 0.45],
        q_pop: vec![0.95, 0.05, 0.55, 0.45],
        trace: vec![],
    };
    let cons = compute_evanno_and_consensus(&[run], &["Pop1".into(), "Pop2".into()], &[0, 1], &[40.0, 35.0], 2);
    assert_eq!(cons.k1_code, "K1_NOT_EVALUATED");
    assert_eq!(cons.populations[0].admixture_code, "PURE");
    assert_eq!(cons.populations[1].admixture_code, "ADMIXED");
}
