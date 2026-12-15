use byc_core::bayesian::{
    compute_evanno_and_consensus, compute_genetic_diversity, hungarian_min_cost, run_bayesian_mcmc,
    run_fast_em, GenotypeInput, McmcConfig, McmcRunResult,
};
use byc_core::mapbiomas::{analyze_circular_buffer_raster, puyravaud_rate};
use byc_core::spatial::{compute_eoo_aoo, PointCoord};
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
                correlated_freqs: true, alpha_init: 1.0, lambda: 1.0,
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
