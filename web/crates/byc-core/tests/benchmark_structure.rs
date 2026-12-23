use byc_core::bayesian::{
    compute_evanno_and_consensus, compute_genetic_diversity, hungarian_min_cost, run_bayesian_mcmc,
    run_fast_em, GenotypeInput, McmcConfig, McmcRunResult,
};
use byc_core::mapbiomas::{analyze_circular_buffer_raster, puyravaud_rate};
use byc_core::spatial::{
    compute_biodiversity_hexagons, compute_eoo_aoo, wgs84_to_utm, FloraOccurrence, PointCoord,
};
use rand::{Rng, SeedableRng};
use rand_xoshiro::Xoshiro256StarStar;
use std::path::Path;
use std::time::Instant;

fn load_project_data(path: &Path, pop_names: &[&str]) -> GenotypeInput {
    let raw = std::fs::read_to_string(path).expect("No se pudo leer project_data");
    let lines: Vec<&str> = raw.lines().map(|l| l.trim()).filter(|l| !l.is_empty()).collect();
    let loci: Vec<String> = lines[0].split_whitespace().map(|s| s.to_string()).collect();
    let n_loci = loci.len();

    let mut sample_ids = Vec::new();
    let mut pop_indices = Vec::new();
    let mut alleles = Vec::new();

    for ln in lines.iter().skip(1) {
        let toks: Vec<&str> = ln.split_whitespace().collect();
        if toks.len() < 3 + n_loci * 2 {
            continue;
        }
        sample_ids.push(toks[0].to_string());
        let p_id: usize = toks[1].parse::<usize>().unwrap_or(1).saturating_sub(1);
        pop_indices.push(p_id);
        // project_data tiene 3 columnas prefijo: ID, Pop, PopFlag
        let prefix = toks.len() - n_loci * 2;
        for i in 0..(n_loci * 2) {
            let v: i32 = toks[prefix + i].parse().unwrap_or(-9);
            alleles.push(v);
        }
    }

    GenotypeInput {
        marker_type: "SSR".to_string(),
        locus_names: loci,
        sample_ids,
        pop_names: pop_names.iter().map(|s| s.to_string()).collect(),
        pop_indices,
        alleles,
        ploidy: 2,
    }
}

fn pearson_r(a: &[f64], b: &[f64]) -> f64 {
    let n = a.len() as f64;
    let ma = a.iter().sum::<f64>() / n;
    let mb = b.iter().sum::<f64>() / n;
    let mut num = 0.0;
    let mut da = 0.0;
    let mut db = 0.0;
    for (&x, &y) in a.iter().zip(b.iter()) {
        let dx = x - ma;
        let dy = y - mb;
        num += dx * dy;
        da += dx * dx;
        db += dy * dy;
    }
    if da <= 1e-12 || db <= 1e-12 {
        0.0
    } else {
        num / (da * db).sqrt()
    }
}

/// Correlación óptima tras alinear columnas (clústeres) con el algoritmo Húngaro.
fn aligned_q_correlation(q_ref: &[Vec<f64>], q_test: &[Vec<f64>]) -> f64 {
    let n_pops = q_ref.len();
    let k = q_ref[0].len();
    let mut cost = vec![vec![0.0; k]; k];
    for a in 0..k {
        for b in 0..k {
            let mut l1 = 0.0;
            for p in 0..n_pops {
                l1 += (q_ref[p][a] - q_test[p][b]).abs();
            }
            cost[a][b] = l1 / n_pops as f64;
        }
    }
    let perm = hungarian_min_cost(&cost);
    let mut v_ref = Vec::with_capacity(n_pops * k);
    let mut v_tst = Vec::with_capacity(n_pops * k);
    for p in 0..n_pops {
        for a in 0..k {
            v_ref.push(q_ref[p][a]);
            v_tst.push(q_test[p][perm[a]]);
        }
    }
    pearson_r(&v_ref, &v_tst)
}

#[test]
fn test_eoo_aoo_and_puyravaud() {
    let pts = vec![
        PointCoord { lon: -72.5, lat: -35.8 },
        PointCoord { lon: -72.1, lat: -35.1 },
        PointCoord { lon: -72.3, lat: -35.6 },
        PointCoord { lon: -72.05, lat: -35.2 },
    ];
    let res = compute_eoo_aoo(&pts, None, 10, Some(1000.0));
    assert!(res.eoo_raw_km2 > 100.0);
    assert_eq!(res.aoo_2km_cells, 4);
    assert_eq!(res.aoo_2km_km2, 16.0);
    assert_eq!(res.aoo_lit_cells, Some(4));

    let r = puyravaud_rate(21964.0, 9252.0, 25.0).unwrap();
    assert!((r - (-3.458)).abs() < 0.01, "r={r}");

    // Regla UICN v16: cuando EOO bruto < AOO (2 puntos colineales -> área convexa = 0), fijar EOO = AOO
    let tiny = vec![
        PointCoord { lon: -72.50, lat: -35.80 },
        PointCoord { lon: -72.505, lat: -35.802 },
    ];
    let res_tiny = compute_eoo_aoo(&tiny, None, 5, None);
    assert!(res_tiny.eoo_adjusted_to_aoo, "Debe activar ajuste EOO=AOO según UICN v16");
    assert_eq!(res_tiny.eoo_iucn_km2, res_tiny.aoo_2km_km2);
    assert_eq!(res_tiny.n_locations_est, 1);
    assert!(res_tiny.criterion_b_preliminary.starts_with("CR preliminar"));

    // Proyección UTM global Norte (Europa, zona 32N) y Sur (Chile, zona 18S)
    let (e_n, n_n) = wgs84_to_utm(9.0, 48.0, 32, false);
    assert!((e_n - 500_000.0).abs() < 50.0 && n_n > 5_300_000.0 && n_n < 5_400_000.0);
    let (e_s, n_s) = wgs84_to_utm(-75.0, -37.0, 18, true);
    assert!((e_s - 500_000.0).abs() < 50.0 && n_s > 5_800_000.0 && n_s < 6_000_000.0);
}

#[test]
fn test_biodiversity_hill_numbers_and_event_dedup() {
    let focal = vec![PointCoord { lon: -72.0, lat: -37.0 }];
    let flora = vec![
        FloraOccurrence { lon: -72.0, lat: -37.0, species: "SpA".into(), event_date: Some("2024-01-10".into()) },
        // Mismo día y misma especie -> debe deduplicarse
        FloraOccurrence { lon: -72.001, lat: -37.001, species: "SpA".into(), event_date: Some("2024-01-10".into()) },
        FloraOccurrence { lon: -72.0, lat: -37.0, species: "SpB".into(), event_date: Some("2024-01-10".into()) },
        FloraOccurrence { lon: -72.0, lat: -37.0, species: "SpC".into(), event_date: Some("2024-01-11".into()) },
        FloraOccurrence { lon: -72.0, lat: -37.0, species: "SpD".into(), event_date: Some("2024-01-12".into()) },
    ];
    let bio = compute_biodiversity_hexagons(&focal, &flora, 2500.0, 3000.0, 4);
    assert_eq!(bio.dedup_records_removed, 1);
    assert_eq!(bio.total_records, 4);
    assert_eq!(bio.total_species, 4);
    // 4 especies equiprobables -> Hill q1 = 4.0, Hill q2 = 4.0
    assert!((bio.mean_hill_q1 - 4.0).abs() < 0.05, "q1={}", bio.mean_hill_q1);
    assert!((bio.mean_hill_q2 - 4.0).abs() < 0.05, "q2={}", bio.mean_hill_q2);
}

#[test]
fn test_snp_zero_one_weir_cockerham_and_rarefaction() {
    // 2 poblaciones con tamaños distintos (N1=20, N2=10) y SNPs codificados 0/1 (¡0 NO es faltante!)
    let n_loci = 20;
    let mut sample_ids = Vec::new();
    let mut pop_indices = Vec::new();
    let mut alleles = Vec::new();
    let mut rng = Xoshiro256StarStar::seed_from_u64(12345);

    // Pop 0 (N=20): alelo 0 con p=0.92; Pop 1 (N=10): alelo 0 con p=0.08
    for i in 0..30 {
        let p = if i < 20 { 0 } else { 1 };
        let freq0 = if p == 0 { 0.92 } else { 0.08 };
        sample_ids.push(format!("S{i}"));
        pop_indices.push(p);
        for _ in 0..n_loci {
            for _ in 0..2 {
                alleles.push(if rng.gen::<f64>() < freq0 { 0 } else { 1 });
            }
        }
    }

    let ds = GenotypeInput {
        marker_type: "SNP".into(),
        locus_names: (0..n_loci).map(|l| format!("snp_{l}")).collect(),
        sample_ids,
        pop_names: vec!["P1".into(), "P2".into()],
        pop_indices,
        alleles,
        ploidy: 2,
    };

    let div = compute_genetic_diversity(&ds);
    assert_eq!(div.missing_pct, 0.0, "Los alelos SNP 0 no deben tratarse como faltantes");
    assert_eq!(div.rarefaction_g_min, 10);
    assert!(div.populations[1].ar <= div.populations[1].na + 1e-3);
    assert!(div.populations[0].ar <= div.populations[0].na + 1e-3);
    assert!(div.global_fst_wc > 0.65, "Fst WC esperado alto en SNPs diferenciados: {}", div.global_fst_wc);
    assert!((div.pairwise_fst_wc[0][1] - div.global_fst_wc).abs() < 0.01);
}

#[test]
fn test_synthetic_k1_panmixia_and_k3_structure_puechmaille_rhat_locprior() {
    let mut rng = Xoshiro256StarStar::seed_from_u64(98765);
    let n_loci = 24;

    // 1. Escenario panmíctico (K_true = 1): 3 sitios con exactamente las mismas frecuencias alélicas
    let mut sids_k1 = Vec::new();
    let mut pidx_k1 = Vec::new();
    let mut all_k1 = Vec::new();
    for p in 0..3 {
        for i in 0..15 {
            sids_k1.push(format!("P{p}_{i}"));
            pidx_k1.push(p);
            for l in 0..n_loci {
                let f0 = 0.25 + ((l % 5) as f64) * 0.12;
                for _ in 0..2 {
                    all_k1.push(if rng.gen::<f64>() < f0 { 0 } else { 1 });
                }
            }
        }
    }
    let ds_k1 = GenotypeInput {
        marker_type: "SNP".into(),
        locus_names: (0..n_loci).map(|l| format!("L{l}")).collect(),
        sample_ids: sids_k1,
        pop_names: vec!["A".into(), "B".into(), "C".into()],
        pop_indices: pidx_k1,
        alleles: all_k1,
        ploidy: 2,
    };
    let div_k1 = compute_genetic_diversity(&ds_k1);
    assert!(div_k1.global_fst_wc < 0.05, "Panmixia debe tener Fst WC cercano a 0: {}", div_k1.global_fst_wc);

    let mut runs_k1 = Vec::new();
    for k in 1..=3 {
        for rep in 1..=2 {
            runs_k1.push(run_bayesian_mcmc(&ds_k1, &McmcConfig {
                k, burnin: 400, mcmc_reps: 600, thin: 5,
                correlated_freqs: true, locprior: false,
                alpha_init: 1.0, lambda: 1.0,
                seed: 100 + (k * 31 + rep * 7) as u64, replicate_id: rep,
            }));
        }
    }
    let cons_k1 = compute_evanno_and_consensus(&runs_k1, &ds_k1.pop_names, &ds_k1.pop_indices, &[], 0);
    println!("Sintético K=1: diag='{}' | puech={:?}", cons_k1.k1_diagnostic, cons_k1.puechmaille);
    assert_eq!(cons_k1.suggested_k_puechmaille, 1, "Puechmaille debe identificar K=1 bajo panmixia");
    assert_eq!(cons_k1.suggested_k, 1, "Debe sugerir K=1 cuando Pritchard y Puechmaille coinciden en panmixia");

    // 2. Escenario estructurado desbalanceado (K_true = 3; N = 24, 14, 10) con SNPs 0/1 + LOCPRIOR
    let mut sids_k3 = Vec::new();
    let mut pidx_k3 = Vec::new();
    let mut all_k3 = Vec::new();
    let pop_sizes = [24usize, 14, 10];
    let pop_freqs_l = [
        (0..n_loci).map(|l| if l % 3 == 0 { 0.92 } else { 0.12 }).collect::<Vec<f64>>(),
        (0..n_loci).map(|l| if l % 3 == 1 { 0.92 } else { 0.12 }).collect::<Vec<f64>>(),
        (0..n_loci).map(|l| if l % 3 == 2 { 0.92 } else { 0.12 }).collect::<Vec<f64>>(),
    ];
    for (p, &np) in pop_sizes.iter().enumerate() {
        for i in 0..np {
            sids_k3.push(format!("G{p}_{i}"));
            pidx_k3.push(p);
            for l in 0..n_loci {
                let f0 = pop_freqs_l[p][l];
                for _ in 0..2 {
                    all_k3.push(if rng.gen::<f64>() < f0 { 0 } else { 1 });
                }
            }
        }
    }
    let ds_k3 = GenotypeInput {
        marker_type: "SNP".into(),
        locus_names: (0..n_loci).map(|l| format!("L{l}")).collect(),
        sample_ids: sids_k3,
        pop_names: vec!["North".into(), "Center".into(), "South".into()],
        pop_indices: pidx_k3,
        alleles: all_k3,
        ploidy: 2,
    };

    let mut runs_k3 = Vec::new();
    for k in 1..=4 {
        for rep in 1..=2 {
            runs_k3.push(run_bayesian_mcmc(&ds_k3, &McmcConfig {
                k, burnin: 600, mcmc_reps: 800, thin: 5,
                correlated_freqs: true, locprior: true,
                alpha_init: 1.0, lambda: 1.0,
                seed: 500 + (k * 97 + rep * 13) as u64, replicate_id: rep,
            }));
        }
    }
    let cons_k3 = compute_evanno_and_consensus(&runs_k3, &ds_k3.pop_names, &ds_k3.pop_indices, &[45.0, 40.0, 35.0], 3);
    assert_eq!(cons_k3.suggested_k_puechmaille, 3, "Puechmaille MedMedK debe recuperar K=3");
    assert!(cons_k3.rhat_active_k.unwrap_or(9.9) < 1.25, "R-hat={:?}", cons_k3.rhat_active_k);
    assert!(cons_k3.mean_ess_active_k.unwrap_or(0.0) > 10.0, "ESS={:?}", cons_k3.mean_ess_active_k);
    // Cada población debe ser asignada > 0.85 a su clúster dominante
    for p in &cons_k3.populations {
        assert!(p.q_max > 0.85, "Pop {} con Q_max bajo: {}", p.pop_name, p.q_max);
    }
}

#[test]
fn test_multimodality_detection_separates_modes() {
    // 4 réplicas sintéticas en K=3: 3 pertenecen al Modo A (puro) y 1 a un Modo B incompatible
    let pop_names = vec!["P1".into(), "P2".into(), "P3".into()];
    let pop_indices = vec![0, 0, 1, 1, 2, 2];
    let q_mode_a = vec![
        0.95, 0.03, 0.02, 0.94, 0.04, 0.02,
        0.02, 0.95, 0.03, 0.03, 0.94, 0.03,
        0.02, 0.03, 0.95, 0.02, 0.04, 0.94,
    ];
    // Permutación válida del mismo Modo A (columnas 2,0,1) -> debe quedar en Modo A
    let q_mode_a_perm = vec![
        0.02, 0.95, 0.03, 0.02, 0.94, 0.04,
        0.03, 0.02, 0.95, 0.03, 0.03, 0.94,
        0.95, 0.02, 0.03, 0.94, 0.02, 0.04,
    ];
    // Modo B genuinamente distinto (P1 y P2 fusionadas en el mismo clúster)
    let q_mode_b = vec![
        0.90, 0.05, 0.05, 0.90, 0.05, 0.05,
        0.90, 0.05, 0.05, 0.90, 0.05, 0.05,
        0.05, 0.50, 0.45, 0.05, 0.45, 0.50,
    ];
    let mk_run = |rep: usize, lnpd: f64, q_ind: Vec<f64>| McmcRunResult {
        k: 3, replicate_id: rep, est_ln_prob_data: lnpd, mean_ln_like: lnpd, var_ln_like: 1.0,
        alpha_mean: 0.2, f_means: vec![0.1; 3], locprior_r_mean: None, ess_ln_like: 100.0,
        post_ln_l_samples: vec![lnpd; 20], q_ind, q_pop: vec![0.0; 9], trace: vec![],
    };
    let runs = vec![
        mk_run(1, -100.0, q_mode_a.clone()),
        mk_run(2, -101.0, q_mode_a_perm),
        mk_run(3, -102.0, q_mode_a),
        mk_run(4, -99.0, q_mode_b), // incluso con mayor lnP(D), es modo minoritario (1/4)
    ];
    let cons = compute_evanno_and_consensus(&runs, &pop_names, &pop_indices, &[], 3);
    assert_eq!(cons.n_modes, 2, "Debe detectar 2 modos distintos");
    assert_eq!(cons.major_mode_reps, 3, "Modo mayor debe agrupar las 3 réplicas equivalentes");
    assert_eq!(cons.n_reps_used, 3, "El consenso NO debe mezclar la réplica del modo menor");
    for p in &cons.populations {
        assert!(p.q_max > 0.90, "Consenso del Modo Mayor no contaminado por Modo B: {}", p.q_max);
    }
}

#[test]
fn test_mapbiomas_raster_buffer_border_guard() {
    // 100x100 píxeles de 0.001 deg (~100 m), solo 2 píxeles válidos -> frac < 0.10 -> invalid
    let mut lulc = vec![0u8; 2 * 100 * 100];
    lulc[50 * 100 + 50] = 34;
    lulc[100 * 100 + 50 * 100 + 50] = 34;
    let st = analyze_circular_buffer_raster(
        &lulc, 2, None, 100, 100, -72.0, -41.4, -71.9, -41.3, -71.95, -41.35, 3000.0, 25.0,
    );
    assert!(!st.valid, "Buffer con <10% píxeles válidos debe marcarse inválido");
}

#[test]
fn test_alerce_bayesian_mcmc_vs_structure_official() {
    let path = Path::new(r"d:\Universidad\Biod y Conservación 2026\alerce\project_data");
    if !path.exists() {
        eprintln!("Saltando benchmark local de Alerce (archivo no encontrado)");
        return;
    }
    let pop_names = ["PNP", "VPR", "AA", "RP", "CPA", "HP", "CHA", "CHI", "LM", "MAN", "RB", "PNA"];
    let pop_lats = [-40.89, -41.37, -41.62, -41.94, -42.09, -41.96, -42.72, -42.56, -41.17, -40.84, -40.33, -40.02];
    let ds = load_project_data(path, &pop_names);
    assert_eq!(ds.sample_ids.len(), 240);
    assert_eq!(ds.locus_names.len(), 15);

    // 1. Verificar diversidad genética GenAlEx
    let div = compute_genetic_diversity(&ds);
    assert_eq!(div.n_pops, 12);
    assert!(div.mean_he > 0.3 && div.mean_he < 0.95);
    assert!(div.global_fst > 0.05);
    println!(
        "Alerce Diversidad: Na={:.2}, Ne={:.2}, Ho={:.3}, He={:.3}, Fis={:.3}, Fst={:.3}",
        div.mean_na, div.mean_ne, div.mean_ho, div.mean_he, div.mean_fis, div.global_fst
    );

    // 2. Modo rápido EM (< 100 ms)
    let t_em = Instant::now();
    let em_res = run_fast_em(&ds, 5, 120, 42);
    println!("Alerce Fast EM (K=5): {:.1} ms, LnL={:.1}", t_em.elapsed().as_secs_f64() * 1000.0, em_res.mean_ln_like);

    // 3. MCMC Bayesiano completo K=4 (K óptimo Evanno de Alerce) comparado con Alerce_job_run_7_f oficial
    let q_structure_k4: Vec<Vec<f64>> = vec![
        vec![0.002, 0.003, 0.993, 0.002],
        vec![0.002, 0.003, 0.993, 0.002],
        vec![0.002, 0.008, 0.988, 0.002],
        vec![0.005, 0.406, 0.583, 0.006],
        vec![0.005, 0.984, 0.007, 0.004],
        vec![0.003, 0.975, 0.011, 0.011],
        vec![0.005, 0.872, 0.008, 0.114],
        vec![0.008, 0.296, 0.007, 0.689],
        vec![0.021, 0.003, 0.002, 0.974],
        vec![0.340, 0.006, 0.003, 0.650],
        vec![0.879, 0.005, 0.004, 0.112],
        vec![0.991, 0.002, 0.002, 0.005],
    ];

    let t0 = Instant::now();
    let mut runs: Vec<McmcRunResult> = Vec::new();
    for rep in 1..=3 {
        let cfg = McmcConfig {
            k: 4,
            burnin: 2000,
            mcmc_reps: 3000,
            thin: 10,
            correlated_freqs: true,
            locprior: false,
            alpha_init: 1.0,
            lambda: 1.0,
            seed: 1000 + rep as u64 * 7919,
            replicate_id: rep,
        };
        runs.push(run_bayesian_mcmc(&ds, &cfg));
    }
    let dt = t0.elapsed().as_secs_f64();
    for r in &runs {
        let qp: Vec<Vec<f64>> = (0..12).map(|p| r.q_pop[p * 4..(p + 1) * 4].to_vec()).collect();
        let rr = aligned_q_correlation(&q_structure_k4, &qp);
        println!("  Alerce rep {}: LnP(D)={:.1}, alpha={:.3}, F={:?}, r={:.4}", r.replicate_id, r.est_ln_prob_data, r.alpha_mean, r.f_means, rr);
    }
    let cons = compute_evanno_and_consensus(&runs, &ds.pop_names, &ds.pop_indices, &pop_lats, 4);
    let q_rust: Vec<Vec<f64>> = cons.populations.iter().map(|p| p.q.clone()).collect();
    let r_corr = aligned_q_correlation(&q_structure_k4, &q_rust);
    println!(
        "Alerce MCMC (3 reps x 5000 iters, K=4): {:.2} s total | CLUMPP sim={:.4} | Correlación vs STRUCTURE oficial r = {:.4}",
        dt, cons.clumpp_similarity, r_corr
    );
    assert!(r_corr > 0.97, "Correlación Alerce K=4 demasiado baja: r={r_corr:.4}");

    // 4. Benchmark también en Lleuque (project_data vs Results_lleuque.zip K=5 óptimo Evanno)
    let p_lleu = Path::new(r"d:\Universidad\Biod y Conservación 2026\lleuque_structura\project_data");
    if p_lleu.exists() {
        let pop_l = ["SF", "COL", "ANG", "NAH", "MEL", "TOL", "RAL", "TT", "LL", "PNC", "HSL", "ABB"];
        let lat_l = [-36.6, -35.8, -37.8, -37.8, -38.8, -38.2, -38.0, -37.6, -36.9, -38.6, -37.5, -38.2];
        let ds_l = load_project_data(p_lleu, &pop_l);
        // Referencia oficial Results_lleuque.zip (Lleuque_parameters_run_13_f, K=5)
        let q_lleu_ref: Vec<Vec<f64>> = vec![
            vec![0.012, 0.002, 0.947, 0.006, 0.032],
            vec![0.004, 0.004, 0.984, 0.003, 0.005],
            vec![0.006, 0.069, 0.008, 0.005, 0.912],
            vec![0.008, 0.008, 0.010, 0.006, 0.969],
            vec![0.063, 0.007, 0.003, 0.923, 0.004],
            vec![0.107, 0.007, 0.074, 0.800, 0.012],
            vec![0.715, 0.009, 0.025, 0.240, 0.011],
            vec![0.029, 0.010, 0.008, 0.942, 0.011],
            vec![0.913, 0.004, 0.008, 0.069, 0.006],
            vec![0.099, 0.004, 0.003, 0.889, 0.005],
            vec![0.055, 0.900, 0.009, 0.006, 0.030],
            vec![0.004, 0.984, 0.003, 0.005, 0.003],
        ];
        let mut runs_l = Vec::new();
        let tl = Instant::now();
        for rep in 1..=3 {
            runs_l.push(run_bayesian_mcmc(&ds_l, &McmcConfig {
                k: 5, burnin: 2000, mcmc_reps: 3000, thin: 10,
                correlated_freqs: true, locprior: false, alpha_init: 1.0, lambda: 1.0,
                seed: 5000 + rep as u64 * 4999, replicate_id: rep,
            }));
        }
        let cons_l = compute_evanno_and_consensus(&runs_l, &ds_l.pop_names, &ds_l.pop_indices, &lat_l, 5);
        let q_l_rust: Vec<Vec<f64>> = cons_l.populations.iter().map(|p| p.q.clone()).collect();
        let r_l = aligned_q_correlation(&q_lleu_ref, &q_l_rust);
        println!(
            "Lleuque MCMC (3 reps x 5000 iters, K=5): {:.2} s | CLUMPP sim={:.4} | Correlación vs STRUCTURE oficial r = {:.4}",
            tl.elapsed().as_secs_f64(), cons_l.clumpp_similarity, r_l
        );
        assert!(r_l > 0.97, "Correlación Lleuque K=5 demasiado baja: r={r_l:.4}");
    }
}
