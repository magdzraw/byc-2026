use rand::{Rng, SeedableRng};
use rand_xoshiro::Xoshiro256StarStar;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

// ============================================================================
// ESTRUCTURAS DE ENTRADA / SALIDA
// ============================================================================

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct GenotypeInput {
    pub marker_type: String,
    pub locus_names: Vec<String>,
    pub sample_ids: Vec<String>,
    pub pop_names: Vec<String>,
    /// Pop índice (0..n_pops) para cada individuo
    pub pop_indices: Vec<usize>,
    /// Alelos planos: longitud = n_ind * n_loci * ploidy (<= 0 indica dato faltante)
    pub alleles: Vec<i32>,
    pub ploidy: usize,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct McmcConfig {
    pub k: usize,
    pub burnin: usize,
    pub mcmc_reps: usize,
    pub thin: usize,
    pub correlated_freqs: bool,
    pub alpha_init: f64,
    pub lambda: f64,
    pub seed: u64,
    pub replicate_id: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct McmcRunResult {
    pub k: usize,
    pub replicate_id: usize,
    pub est_ln_prob_data: f64,
    pub mean_ln_like: f64,
    pub var_ln_like: f64,
    pub alpha_mean: f64,
    pub f_means: Vec<f64>,
    /// Q individual plano: n_ind * k
    pub q_ind: Vec<f64>,
    /// Q poblacional plano: n_pops * k
    pub q_pop: Vec<f64>,
    /// Traza de convergencia: pares [iteracion, ln_like]
    pub trace: Vec<[f64; 2]>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PopDiversityRow {
    pub pop_index: usize,
    pub pop_name: String,
    pub n_ind: usize,
    pub n_mean: f64,
    pub na: f64,
    pub ne: f64,
    pub ho: f64,
    pub he: f64,
    pub uhe: f64,
    pub fis: f64,
    pub private_alleles: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GeneticDiversitySummary {
    pub n_ind: usize,
    pub n_loci: usize,
    pub n_pops: usize,
    pub marker_type: String,
    pub missing_pct: f64,
    pub mean_na: f64,
    pub mean_ne: f64,
    pub mean_ho: f64,
    pub mean_he: f64,
    pub mean_fis: f64,
    pub global_fst: f64,
    pub populations: Vec<PopDiversityRow>,
    /// Matriz simétrica n_pops x n_pops de Fst pareado
    pub pairwise_fst: Vec<Vec<f64>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EvannoRow {
    pub k: usize,
    pub n_reps: usize,
    pub mean_lnpd: f64,
    pub sd_lnpd: Option<f64>,
    pub max_lnpd: f64,
    pub l_prime: Option<f64>,
    pub abs_l_double_prime: Option<f64>,
    pub delta_k: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PopConsensusRow {
    pub pop_index: usize,
    pub pop_name: String,
    pub n_ind: usize,
    pub q: Vec<f64>,
    pub cluster_dom: usize,
    pub q_max: f64,
    pub entropy_q: f64,
    pub estado_mezcla: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConsensusResult {
    pub k: usize,
    pub n_reps_used: usize,
    pub clumpp_similarity: f64,
    /// Orden de clústeres de Norte a Sur (perm aplicado)
    pub q_ind: Vec<f64>,
    pub populations: Vec<PopConsensusRow>,
    pub evanno: Vec<EvannoRow>,
    pub suggested_k: usize,
}

// ============================================================================
// FUNCIONES MATEMATICAS AUXILIARES (GAMMA, DIRICHLET, LGAMMA)
// ============================================================================

/// Aproximación de Lanczos para ln(Gamma(x)) con precisión ~1e-13 (x > 0).
#[inline]
fn lgamma(x: f64) -> f64 {
    const COEFFS: [f64; 9] = [
        0.99999999999980993,
        676.5203681218851,
        -1259.1392167224028,
        771.32342877765313,
        -176.61502916214059,
        12.507343278686905,
        -0.13857109526572012,
        9.9843695780195716e-6,
        1.5056327351493116e-7,
    ];
    if x < 0.5 {
        std::f64::consts::PI.ln() - (std::f64::consts::PI * x).sin().ln() - lgamma(1.0 - x)
    } else {
        let z = x - 1.0;
        let mut a = COEFFS[0];
        for (i, &c) in COEFFS.iter().enumerate().skip(1) {
            a += c / (z + i as f64);
        }
        let t = z + 7.5;
        0.5 * (2.0 * std::f64::consts::PI).ln() + (z + 0.5) * t.ln() - t + a.ln()
    }
}

/// Normal estándar (Box-Muller polar).
#[inline]
fn sample_normal(rng: &mut Xoshiro256StarStar) -> f64 {
    loop {
        let u1: f64 = rng.gen::<f64>() * 2.0 - 1.0;
        let u2: f64 = rng.gen::<f64>() * 2.0 - 1.0;
        let s = u1 * u1 + u2 * u2;
        if s > 0.0 && s < 1.0 {
            return u1 * (-2.0 * s.ln() / s).sqrt();
        }
    }
}

/// Muestreador exacto Gamma(shape, scale=1) de Marsaglia & Tsang (2000).
#[inline]
fn sample_gamma(shape: f64, rng: &mut Xoshiro256StarStar) -> f64 {
    let a = shape.max(1e-6);
    if a < 1.0 {
        let g = sample_gamma(a + 1.0, rng);
        let u: f64 = rng.gen::<f64>().max(1e-15);
        return (g * u.powf(1.0 / a)).max(1e-300);
    }
    let d = a - 1.0 / 3.0;
    let c = 1.0 / (9.0 * d).sqrt();
    loop {
        let mut x: f64;
        let mut v: f64;
        loop {
            x = sample_normal(rng);
            v = 1.0 + c * x;
            if v > 0.0 {
                break;
            }
        }
        v = v * v * v;
        let u: f64 = rng.gen::<f64>().max(1e-15);
        if u < 1.0 - 0.0331 * (x * x) * (x * x) {
            return (d * v).max(1e-300);
        }
        if u.ln() < 0.5 * x * x + d * (1.0 - v + v.ln()) {
            return (d * v).max(1e-300);
        }
    }
}

/// Muestrea vector Dirichlet(params) in-place dentro de `out`.
#[inline]
fn sample_dirichlet(params: &[f64], out: &mut [f64], rng: &mut Xoshiro256StarStar) {
    let mut sum = 0.0;
    for (p, o) in params.iter().zip(out.iter_mut()) {
        let g = sample_gamma(*p, rng);
        *o = g;
        sum += g;
    }
    if sum <= 1e-300 || !sum.is_finite() {
        let inv = 1.0 / (out.len() as f64);
        for o in out.iter_mut() {
            *o = inv;
        }
    } else {
        let inv = 1.0 / sum;
        for o in out.iter_mut() {
            *o = (*o * inv).max(1e-12);
        }
        // Renormalizar tras piso numérico
        let s2: f64 = out.iter().sum();
        for o in out.iter_mut() {
            *o /= s2;
        }
    }
}

// ============================================================================
// PREPROCESAMIENTO COMPACTO DE ALELOS POR LOCUS
// ============================================================================

struct EncodedGenotypes {
    n_ind: usize,
    n_loci: usize,
    n_pops: usize,
    ploidy: usize,
    /// Alelos remapeados a 0..n_alleles[l], o -1 si faltante
    encoded: Vec<i32>,
    n_alleles: Vec<usize>,
    /// Frecuencias globales empíricas suavizadas por locus (inicialización de p_A)
    global_freqs: Vec<Vec<f64>>,
    pop_indices: Vec<usize>,
}

fn encode_genotypes(input: &GenotypeInput) -> EncodedGenotypes {
    let n_ind = input.sample_ids.len();
    let n_loci = input.locus_names.len();
    let n_pops = input.pop_names.len().max(1);
    let ploidy = input.ploidy.max(1);
    let mut encoded = vec![-1i32; n_ind * n_loci * ploidy];
    let mut n_alleles = vec![0usize; n_loci];
    let mut global_freqs = Vec::with_capacity(n_loci);

    for l in 0..n_loci {
        let mut uniq: Vec<i32> = Vec::new();
        let mut seen: HashSet<i32> = HashSet::new();
        for i in 0..n_ind {
            let base = (i * n_loci + l) * ploidy;
            for a in 0..ploidy {
                let raw = *input.alleles.get(base + a).unwrap_or(&-9);
                if raw > 0 && seen.insert(raw) {
                    uniq.push(raw);
                }
            }
        }
        uniq.sort_unstable();
        let j_l = uniq.len().max(1);
        n_alleles[l] = j_l;
        let map: HashMap<i32, i32> = uniq
            .iter()
            .enumerate()
            .map(|(idx, &v)| (v, idx as i32))
            .collect();

        let mut cnts = vec![0.5f64; j_l]; // leve suavizado Laplace
        for i in 0..n_ind {
            let base = (i * n_loci + l) * ploidy;
            for a in 0..ploidy {
                let raw = *input.alleles.get(base + a).unwrap_or(&-9);
                if let Some(&idx) = map.get(&raw) {
                    encoded[base + a] = idx;
                    cnts[idx as usize] += 1.0;
                }
            }
        }
        let s: f64 = cnts.iter().sum();
        for c in cnts.iter_mut() {
            *c /= s;
        }
        global_freqs.push(cnts);
    }

    EncodedGenotypes {
        n_ind,
        n_loci,
        n_pops,
        ploidy,
        encoded,
        n_alleles,
        global_freqs,
        pop_indices: input.pop_indices.clone(),
    }
}

// ============================================================================
// 1. DIVERSIDAD GENETICA TIPO GENALEX (Na, Ne, Ho, He, uHe, Fis, Fst)
// ============================================================================

pub fn compute_genetic_diversity(input: &GenotypeInput) -> GeneticDiversitySummary {
    let enc = encode_genotypes(input);
    let n_ind = enc.n_ind;
    let n_loci = enc.n_loci;
    let n_pops = enc.n_pops;
    let ploidy = enc.ploidy;

    // Conteo de datos faltantes
    let total_calls = n_ind * n_loci * ploidy;
    let missing_calls = enc.encoded.iter().filter(|&&v| v < 0).count();
    let missing_pct = if total_calls > 0 {
        (missing_calls as f64 / total_calls as f64) * 100.0
    } else {
        0.0
    };

    // Frecuencias alélicas por población y locus: pop_freqs[p][l][allele]
    let mut pop_freqs: Vec<Vec<Vec<f64>>> = (0..n_pops)
        .map(|_| (0..n_loci).map(|l| vec![0.0; enc.n_alleles[l]]).collect())
        .collect();
    let mut pop_n_loci: Vec<Vec<usize>> = vec![vec![0; n_loci]; n_pops];
    let mut pop_het_loci: Vec<Vec<usize>> = vec![vec![0; n_loci]; n_pops];
    let mut pop_ind_cnt = vec![0usize; n_pops];

    for i in 0..n_ind {
        let p = enc.pop_indices.get(i).copied().unwrap_or(0).min(n_pops - 1);
        pop_ind_cnt[p] += 1;
        for l in 0..n_loci {
            let base = (i * n_loci + l) * ploidy;
            let a0 = enc.encoded[base];
            let a1 = if ploidy >= 2 { enc.encoded[base + 1] } else { a0 };
            if a0 >= 0 && a1 >= 0 {
                pop_n_loci[p][l] += 1;
                pop_freqs[p][l][a0 as usize] += 1.0;
                pop_freqs[p][l][a1 as usize] += 1.0;
                if ploidy >= 2 && a0 != a1 {
                    pop_het_loci[p][l] += 1;
                }
            }
        }
    }

    // Normalizar frecuencias
    for p in 0..n_pops {
        for l in 0..n_loci {
            let denom = (2 * pop_n_loci[p][l]) as f64;
            if denom > 0.0 {
                for f in pop_freqs[p][l].iter_mut() {
                    *f /= denom;
                }
            }
        }
    }

    // Contar en cuántas poblaciones está presente cada alelo (para alelos privados)
    let mut allele_pop_presence: Vec<Vec<usize>> = (0..n_loci)
        .map(|l| vec![0usize; enc.n_alleles[l]])
        .collect();
    for p in 0..n_pops {
        for l in 0..n_loci {
            for (j, &f) in pop_freqs[p][l].iter().enumerate() {
                if f > 0.0 {
                    allele_pop_presence[l][j] += 1;
                }
            }
        }
    }

    let mut pop_rows = Vec::with_capacity(n_pops);
    let mut sum_na = 0.0;
    let mut sum_ne = 0.0;
    let mut sum_ho = 0.0;
    let mut sum_he = 0.0;
    let mut sum_fis = 0.0;
    let mut valid_pops = 0usize;

    for p in 0..n_pops {
        let mut na_acc = 0.0;
        let mut ne_acc = 0.0;
        let mut ho_acc = 0.0;
        let mut he_acc = 0.0;
        let mut uhe_acc = 0.0;
        let mut n_acc = 0.0;
        let mut l_ok = 0usize;
        let mut priv_cnt = 0usize;

        for l in 0..n_loci {
            let nl = pop_n_loci[p][l];
            if nl == 0 {
                continue;
            }
            l_ok += 1;
            n_acc += nl as f64;
            let mut na_l = 0usize;
            let mut sum_p2 = 0.0;
            for (j, &f) in pop_freqs[p][l].iter().enumerate() {
                if f > 0.0 {
                    na_l += 1;
                    sum_p2 += f * f;
                    if allele_pop_presence[l][j] == 1 {
                        priv_cnt += 1;
                    }
                }
            }
            let ne_l = if sum_p2 > 0.0 { 1.0 / sum_p2 } else { 0.0 };
            let he_l = (1.0 - sum_p2).max(0.0);
            let uhe_l = if nl > 1 {
                he_l * (2.0 * nl as f64) / (2.0 * nl as f64 - 1.0)
            } else {
                he_l
            };
            let ho_l = pop_het_loci[p][l] as f64 / nl as f64;

            na_acc += na_l as f64;
            ne_acc += ne_l;
            ho_acc += ho_l;
            he_acc += he_l;
            uhe_acc += uhe_l;
        }

        let inv_l = if l_ok > 0 { 1.0 / l_ok as f64 } else { 0.0 };
        let na = na_acc * inv_l;
        let ne = ne_acc * inv_l;
        let ho = ho_acc * inv_l;
        let he = he_acc * inv_l;
        let uhe = uhe_acc * inv_l;
        let fis = if he > 1e-9 { 1.0 - ho / he } else { 0.0 };

        if l_ok > 0 {
            valid_pops += 1;
            sum_na += na;
            sum_ne += ne;
            sum_ho += ho;
            sum_he += he;
            sum_fis += fis;
        }

        pop_rows.push(PopDiversityRow {
            pop_index: p,
            pop_name: input
                .pop_names
                .get(p)
                .cloned()
                .unwrap_or_else(|| format!("P{}", p + 1)),
            n_ind: pop_ind_cnt[p],
            n_mean: (n_acc * inv_l * 100.0).round() / 100.0,
            na: (na * 1000.0).round() / 1000.0,
            ne: (ne * 1000.0).round() / 1000.0,
            ho: (ho * 1000.0).round() / 1000.0,
            he: (he * 1000.0).round() / 1000.0,
            uhe: (uhe * 1000.0).round() / 1000.0,
            fis: (fis * 1000.0).round() / 1000.0,
            private_alleles: priv_cnt,
        });
    }

    // Fst pareado (estimador multilocus de Nei / Hudson ponderado entre pares) y Fst global
    let mut pairwise_fst = vec![vec![0.0f64; n_pops]; n_pops];
    for p1 in 0..n_pops {
        for p2 in (p1 + 1)..n_pops {
            let mut num = 0.0;
            let mut den = 0.0;
            for l in 0..n_loci {
                if pop_n_loci[p1][l] == 0 || pop_n_loci[p2][l] == 0 {
                    continue;
                }
                let mut h1 = 1.0;
                let mut h2 = 1.0;
                let mut ht = 1.0;
                for j in 0..enc.n_alleles[l] {
                    let f1 = pop_freqs[p1][l][j];
                    let f2 = pop_freqs[p2][l][j];
                    let fm = 0.5 * (f1 + f2);
                    h1 -= f1 * f1;
                    h2 -= f2 * f2;
                    ht -= fm * fm;
                }
                let hs = 0.5 * (h1 + h2);
                num += (ht - hs).max(0.0);
                den += ht.max(0.0);
            }
            let fst = if den > 1e-9 {
                ((num / den).clamp(0.0, 1.0) * 10000.0).round() / 10000.0
            } else {
                0.0
            };
            pairwise_fst[p1][p2] = fst;
            pairwise_fst[p2][p1] = fst;
        }
    }

    // Fst global (1 - Hs/Ht promedio multilocus)
    let mut hs_glob = 0.0;
    let mut ht_glob = 0.0;
    for l in 0..n_loci {
        let mut hs_l = 0.0;
        let mut cnt_p = 0usize;
        let mut mean_f = vec![0.0; enc.n_alleles[l]];
        for p in 0..n_pops {
            if pop_n_loci[p][l] == 0 {
                continue;
            }
            cnt_p += 1;
            let mut s2 = 0.0;
            for j in 0..enc.n_alleles[l] {
                let f = pop_freqs[p][l][j];
                s2 += f * f;
                mean_f[j] += f;
            }
            hs_l += 1.0 - s2;
        }
        if cnt_p > 0 {
            hs_l /= cnt_p as f64;
            let mut st2 = 0.0;
            for f in mean_f.iter_mut() {
                *f /= cnt_p as f64;
                st2 += (*f) * (*f);
            }
            let ht_l = (1.0 - st2).max(0.0);
            hs_glob += hs_l;
            ht_glob += ht_l;
        }
    }
    let global_fst = if ht_glob > 1e-9 {
        (((ht_glob - hs_glob) / ht_glob).clamp(0.0, 1.0) * 10000.0).round() / 10000.0
    } else {
        0.0
    };

    let vp = valid_pops.max(1) as f64;
    GeneticDiversitySummary {
        n_ind,
        n_loci,
        n_pops,
        marker_type: input.marker_type.clone(),
        missing_pct: (missing_pct * 100.0).round() / 100.0,
        mean_na: ((sum_na / vp) * 1000.0).round() / 1000.0,
        mean_ne: ((sum_ne / vp) * 1000.0).round() / 1000.0,
        mean_ho: ((sum_ho / vp) * 1000.0).round() / 1000.0,
        mean_he: ((sum_he / vp) * 1000.0).round() / 1000.0,
        mean_fis: ((sum_fis / vp) * 1000.0).round() / 1000.0,
        global_fst,
        populations: pop_rows,
        pairwise_fst,
    }
}

// ============================================================================
// 2. GIBBS SAMPLER BAYESIANO (PRITCHARD 2000 / FALUSH 2003)
// ============================================================================

pub fn run_bayesian_mcmc(input: &GenotypeInput, cfg: &McmcConfig) -> McmcRunResult {
    let enc = encode_genotypes(input);
    let n_ind = enc.n_ind;
    let n_loci = enc.n_loci;
    let n_pops = enc.n_pops;
    let ploidy = enc.ploidy;
    let k = cfg.k.max(1);
    let mut rng = Xoshiro256StarStar::seed_from_u64(cfg.seed);

    let total_alleles_sum: usize = enc.n_alleles.iter().sum();
    let mut locus_offset = vec![0usize; n_loci];
    {
        let mut acc = 0usize;
        for l in 0..n_loci {
            locus_offset[l] = acc;
            acc += enc.n_alleles[l];
        }
    }

    // Q[i * k + c]
    let mut q = vec![1.0 / (k as f64); n_ind * k];
    // Inicialización aleatoria ligeramente asimétrica para romper simetría desde el inicio
    if k > 1 {
        let mut init_p = vec![1.0f64; k];
        for i in 0..n_ind {
            sample_dirichlet(&init_p, &mut q[i * k..(i + 1) * k], &mut rng);
        }
        let _ = &mut init_p;
    }

    // P[c * total_alleles_sum + locus_offset[l] + allele]
    let mut p_mat = vec![0.0f64; k * total_alleles_sum];
    let mut p_anc = vec![0.0f64; total_alleles_sum];
    for l in 0..n_loci {
        let off = locus_offset[l];
        let jl = enc.n_alleles[l];
        for j in 0..jl {
            p_anc[off + j] = enc.global_freqs[l][j].max(1e-4);
        }
        let s: f64 = p_anc[off..off + jl].iter().sum();
        for j in 0..jl {
            p_anc[off + j] /= s;
        }
    }

    // Inicializar P con perturbación Dirichlet alrededor de p_anc
    let mut tmp_dir = vec![0.0f64; enc.n_alleles.iter().copied().max().unwrap_or(1).max(k)];
    for c in 0..k {
        for l in 0..n_loci {
            let off = locus_offset[l];
            let jl = enc.n_alleles[l];
            for j in 0..jl {
                tmp_dir[j] = (p_anc[off + j] * 2.0 + 0.5).max(0.1);
            }
            let p_slice = &mut p_mat[c * total_alleles_sum + off..c * total_alleles_sum + off + jl];
            sample_dirichlet(&tmp_dir[..jl], p_slice, &mut rng);
        }
    }

    let mut alpha = cfg.alpha_init.clamp(0.02, 10.0);
    let lambda = cfg.lambda.clamp(0.1, 5.0);
    // Parámetros de deriva F_k para el modelo de frecuencias alélicas correlacionadas (Falush 2003)
    let mut f_vec = vec![0.15f64; k];

    // Buffers reutilizables (cero asignaciones dentro del bucle caliente MCMC)
    let mut ind_counts = vec![0u32; n_ind * k];
    let mut allele_counts = vec![0u32; k * total_alleles_sum];
    let mut weights = vec![0.0f64; k];
    let mut q_accum = vec![0.0f64; n_ind * k];

    let total_iters = cfg.burnin + cfg.mcmc_reps;
    let thin = cfg.thin.max(1);
    let trace_step = (total_iters / 60).max(1);
    let mut trace: Vec<[f64; 2]> = Vec::with_capacity(64);

    let mut n_saved = 0usize;
    let mut ln_l_sum = 0.0f64;
    let mut ln_l_sq_sum = 0.0f64;
    let mut alpha_sum = 0.0f64;
    let mut f_sums = vec![0.0f64; k];

    // Pre-evaluar función auxiliar de log-verosimilitud exacta del genotipo dado (Q, P)
    let compute_log_like = |q_ref: &[f64], p_ref: &[f64]| -> f64 {
        let mut ll = 0.0f64;
        for i in 0..n_ind {
            let q_i = &q_ref[i * k..(i + 1) * k];
            let ind_base = i * n_loci * ploidy;
            for l in 0..n_loci {
                let off = locus_offset[l];
                let l_base = ind_base + l * ploidy;
                for a in 0..ploidy {
                    let al = enc.encoded[l_base + a];
                    if al < 0 {
                        continue;
                    }
                    let al_u = al as usize;
                    let mut prob = 0.0f64;
                    for c in 0..k {
                        prob += q_i[c] * p_ref[c * total_alleles_sum + off + al_u];
                    }
                    ll += prob.max(1e-300).ln();
                }
            }
        }
        ll
    };

    for iter in 0..total_iters {
        // --------------------------------------------------------------------
        // PASO 1: Muestrear asignaciones latentes Z_{i,l,a} y acumular conteos
        // --------------------------------------------------------------------
        ind_counts.fill(0);
        allele_counts.fill(0);

        if k == 1 {
            // Caso K=1 determinista (no requiere muestreo categórico)
            for i in 0..n_ind {
                let ind_base = i * n_loci * ploidy;
                for l in 0..n_loci {
                    let off = locus_offset[l];
                    let l_base = ind_base + l * ploidy;
                    for a in 0..ploidy {
                        let al = enc.encoded[l_base + a];
                        if al >= 0 {
                            ind_counts[i] += 1;
                            allele_counts[off + al as usize] += 1;
                        }
                    }
                }
            }
        } else {
            for i in 0..n_ind {
                let q_i = &q[i * k..(i + 1) * k];
                let ind_base = i * n_loci * ploidy;
                let ic_base = i * k;
                for l in 0..n_loci {
                    let off = locus_offset[l];
                    let l_base = ind_base + l * ploidy;
                    for a in 0..ploidy {
                        let al = enc.encoded[l_base + a];
                        if al < 0 {
                            continue;
                        }
                        let al_u = al as usize;
                        let mut w_sum = 0.0f64;
                        for c in 0..k {
                            let w = q_i[c] * p_mat[c * total_alleles_sum + off + al_u];
                            weights[c] = w;
                            w_sum += w;
                        }
                        let chosen = if w_sum <= 1e-300 {
                            rng.gen_range(0..k)
                        } else {
                            let mut u = rng.gen::<f64>() * w_sum;
                            let mut idx = k - 1;
                            for c in 0..k {
                                u -= weights[c];
                                if u <= 0.0 {
                                    idx = c;
                                    break;
                                }
                            }
                            idx
                        };
                        ind_counts[ic_base + chosen] += 1;
                        allele_counts[chosen * total_alleles_sum + off + al_u] += 1;
                    }
                }
            }
        }

        // --------------------------------------------------------------------
        // PASO 2: Actualizar proporciones de ancestría Q_i ~ Dir(alpha + n_i)
        // --------------------------------------------------------------------
        if k > 1 {
            for i in 0..n_ind {
                let ic_base = i * k;
                for c in 0..k {
                    tmp_dir[c] = alpha + ind_counts[ic_base + c] as f64;
                }
                sample_dirichlet(&tmp_dir[..k], &mut q[i * k..(i + 1) * k], &mut rng);
            }
        }

        // --------------------------------------------------------------------
        // PASO 3: Actualizar frecuencias alélicas P_{k,l}
        // --------------------------------------------------------------------
        for c in 0..k {
            let tau_c = if cfg.correlated_freqs && k > 1 {
                let fk = f_vec[c].clamp(0.005, 0.95);
                ((1.0 - fk) / fk).clamp(0.05, 200.0)
            } else {
                0.0
            };
            let c_off = c * total_alleles_sum;
            for l in 0..n_loci {
                let off = locus_offset[l];
                let jl = enc.n_alleles[l];
                if cfg.correlated_freqs && k > 1 {
                    for j in 0..jl {
                        let prior_j = (tau_c * p_anc[off + j]).max(1e-3);
                        tmp_dir[j] = prior_j + allele_counts[c_off + off + j] as f64;
                    }
                } else {
                    for j in 0..jl {
                        tmp_dir[j] = lambda + allele_counts[c_off + off + j] as f64;
                    }
                }
                let p_slice = &mut p_mat[c_off + off..c_off + off + jl];
                sample_dirichlet(&tmp_dir[..jl], p_slice, &mut rng);
            }
        }

        // --------------------------------------------------------------------
        // PASO 4: Actualizar hiperparámetro alpha (Metropolis-Hastings)
        // --------------------------------------------------------------------
        if k > 1 && iter % 2 == 0 {
            let prop = alpha + sample_normal(&mut rng) * 0.05;
            if prop > 0.01 && prop < 10.0 {
                let sum_log_q: f64 = q.iter().map(|&v| v.max(1e-12).ln()).sum();
                let nf = n_ind as f64;
                let kf = k as f64;
                let cur_lp = nf * (lgamma(kf * alpha) - kf * lgamma(alpha)) + (alpha - 1.0) * sum_log_q;
                let new_lp = nf * (lgamma(kf * prop) - kf * lgamma(prop)) + (prop - 1.0) * sum_log_q;
                if new_lp >= cur_lp || rng.gen::<f64>().ln() < (new_lp - cur_lp) {
                    alpha = prop;
                }
            }
        }

        // --------------------------------------------------------------------
        // PASO 5: Actualizar F_k y p_A mediante verosimilitud marginal exacta
        // Dirichlet-Multinomial (integrando P analíticamente, Falush 2003)
        // --------------------------------------------------------------------
        if cfg.correlated_freqs && k > 1 && iter % 5 == 0 {
            // 5a. Actualizar F_k con propuesta en escala logit/normal y prior suave (media ~0.10)
            for c in 0..k {
                let f_cur = f_vec[c];
                let f_prop = f_cur + sample_normal(&mut rng) * 0.04;
                if f_prop > 0.005 && f_prop < 0.95 {
                    let tau_cur = ((1.0 - f_cur) / f_cur).clamp(0.05, 200.0);
                    let tau_prop = ((1.0 - f_prop) / f_prop).clamp(0.05, 200.0);
                    let c_off = c * total_alleles_sum;
                    // Prior Gamma suave en F_k (shape=1.0, rate=4.0 -> sin polo infinito en 0)
                    let mut lp_cur = -4.0 * f_cur;
                    let mut lp_prop = -4.0 * f_prop;
                    for l in 0..n_loci {
                        let off = locus_offset[l];
                        let jl = enc.n_alleles[l];
                        let mut m_tot = 0.0;
                        for j in 0..jl {
                            m_tot += allele_counts[c_off + off + j] as f64;
                        }
                        if m_tot <= 0.0 {
                            continue;
                        }
                        lp_cur += lgamma(tau_cur) - lgamma(tau_cur + m_tot);
                        lp_prop += lgamma(tau_prop) - lgamma(tau_prop + m_tot);
                        for j in 0..jl {
                            let mj = allele_counts[c_off + off + j] as f64;
                            if mj > 0.0 {
                                let a_c = (tau_cur * p_anc[off + j]).max(1e-6);
                                let a_p = (tau_prop * p_anc[off + j]).max(1e-6);
                                lp_cur += lgamma(a_c + mj) - lgamma(a_c);
                                lp_prop += lgamma(a_p + mj) - lgamma(a_p);
                            }
                        }
                    }
                    if lp_prop >= lp_cur || rng.gen::<f64>().ln() < (lp_prop - lp_cur) {
                        f_vec[c] = f_prop;
                    }
                }
            }

            // 5b. Actualizar p_{A,l} mediante verosimilitud marginal Dirichlet-Multinomial
            for l in 0..n_loci {
                let jl = enc.n_alleles[l];
                if jl < 2 {
                    continue;
                }
                let off = locus_offset[l];
                let j1 = rng.gen_range(0..jl);
                let mut j2 = rng.gen_range(0..jl - 1);
                if j2 >= j1 {
                    j2 += 1;
                }
                let delta = sample_normal(&mut rng) * 0.03;
                let v1 = p_anc[off + j1] + delta;
                let v2 = p_anc[off + j2] - delta;
                if v1 > 1e-4 && v2 > 1e-4 {
                    let mut lp_cur = (lambda - 1.0) * (p_anc[off + j1].ln() + p_anc[off + j2].ln());
                    let mut lp_prop = (lambda - 1.0) * (v1.ln() + v2.ln());
                    for c in 0..k {
                        let fk = f_vec[c].clamp(0.005, 0.95);
                        let tau_c = ((1.0 - fk) / fk).clamp(0.05, 200.0);
                        let c_off = c * total_alleles_sum;
                        let m1 = allele_counts[c_off + off + j1] as f64;
                        let m2 = allele_counts[c_off + off + j2] as f64;
                        if m1 > 0.0 {
                            let a1_c = (tau_c * p_anc[off + j1]).max(1e-6);
                            let a1_p = (tau_c * v1).max(1e-6);
                            lp_cur += lgamma(a1_c + m1) - lgamma(a1_c);
                            lp_prop += lgamma(a1_p + m1) - lgamma(a1_p);
                        }
                        if m2 > 0.0 {
                            let a2_c = (tau_c * p_anc[off + j2]).max(1e-6);
                            let a2_p = (tau_c * v2).max(1e-6);
                            lp_cur += lgamma(a2_c + m2) - lgamma(a2_c);
                            lp_prop += lgamma(a2_p + m2) - lgamma(a2_p);
                        }
                    }
                    if lp_prop >= lp_cur || rng.gen::<f64>().ln() < (lp_prop - lp_cur) {
                        p_anc[off + j1] = v1;
                        p_anc[off + j2] = v2;
                    }
                }
            }
        }

        // --------------------------------------------------------------------
        // PASO 6: Registro post burn-in y traza de convergencia
        // --------------------------------------------------------------------
        let is_post = iter >= cfg.burnin;
        let record_trace = iter % trace_step == 0 || iter + 1 == total_iters;
        let record_sample = is_post && ((iter - cfg.burnin) % thin == 0);

        if record_sample || record_trace {
            let ll = compute_log_like(&q, &p_mat);
            if record_trace {
                trace.push([(iter + 1) as f64, (ll * 100.0).round() / 100.0]);
            }
            if record_sample {
                n_saved += 1;
                ln_l_sum += ll;
                ln_l_sq_sum += ll * ll;
                alpha_sum += alpha;
                for c in 0..k {
                    f_sums[c] += f_vec[c];
                }
                for idx in 0..(n_ind * k) {
                    q_accum[idx] += q[idx];
                }
            }
        }
    }

    let ns = n_saved.max(1) as f64;
    let mean_ln = ln_l_sum / ns;
    let var_ln = ((ln_l_sq_sum / ns) - mean_ln * mean_ln).max(0.0);
    // Estimador estándar de STRUCTURE (Pritchard et al. 2000, Ec. A12)
    let est_lnpd = mean_ln - 0.5 * var_ln;

    let mut q_ind = vec![0.0f64; n_ind * k];
    for i in 0..n_ind {
        let mut s = 0.0;
        for c in 0..k {
            let v = q_accum[i * k + c] / ns;
            q_ind[i * k + c] = v;
            s += v;
        }
        if s > 0.0 {
            for c in 0..k {
                q_ind[i * k + c] /= s;
            }
        }
    }

    // Promedio poblacional Q_pop
    let mut q_pop = vec![0.0f64; n_pops * k];
    let mut pop_cnt = vec![0usize; n_pops];
    for i in 0..n_ind {
        let p = enc.pop_indices.get(i).copied().unwrap_or(0).min(n_pops - 1);
        pop_cnt[p] += 1;
        for c in 0..k {
            q_pop[p * k + c] += q_ind[i * k + c];
        }
    }
    for p in 0..n_pops {
        if pop_cnt[p] > 0 {
            let inv = 1.0 / pop_cnt[p] as f64;
            for c in 0..k {
                q_pop[p * k + c] *= inv;
            }
        }
    }

    McmcRunResult {
        k,
        replicate_id: cfg.replicate_id,
        est_ln_prob_data: (est_lnpd * 100.0).round() / 100.0,
        mean_ln_like: (mean_ln * 100.0).round() / 100.0,
        var_ln_like: (var_ln * 100.0).round() / 100.0,
        alpha_mean: ((alpha_sum / ns) * 10000.0).round() / 10000.0,
        f_means: f_sums.iter().map(|&s| ((s / ns) * 10000.0).round() / 10000.0).collect(),
        q_ind,
        q_pop,
        trace,
    }
}

// ============================================================================
// 3. MODO EXPLORACION RAPIDA EM MULTIALELICO (< 100 ms)
// ============================================================================

pub fn run_fast_em(input: &GenotypeInput, k_in: usize, max_iters: usize, seed: u64) -> McmcRunResult {
    let enc = encode_genotypes(input);
    let n_ind = enc.n_ind;
    let n_loci = enc.n_loci;
    let n_pops = enc.n_pops;
    let ploidy = enc.ploidy;
    let k = k_in.max(1);
    let mut rng = Xoshiro256StarStar::seed_from_u64(seed);

    let total_alleles_sum: usize = enc.n_alleles.iter().sum();
    let mut locus_offset = vec![0usize; n_loci];
    let mut acc = 0usize;
    for l in 0..n_loci {
        locus_offset[l] = acc;
        acc += enc.n_alleles[l];
    }

    let mut q = vec![1.0 / k as f64; n_ind * k];
    if k > 1 {
        let ones = vec![1.0f64; k];
        for i in 0..n_ind {
            sample_dirichlet(&ones, &mut q[i * k..(i + 1) * k], &mut rng);
        }
    }
    let mut p_mat = vec![0.0f64; k * total_alleles_sum];
    let mut tmp = vec![0.0f64; enc.n_alleles.iter().copied().max().unwrap_or(1)];
    for c in 0..k {
        for l in 0..n_loci {
            let off = locus_offset[l];
            let jl = enc.n_alleles[l];
            for j in 0..jl {
                tmp[j] = enc.global_freqs[l][j] * 2.0 + 0.3;
            }
            sample_dirichlet(&tmp[..jl], &mut p_mat[c * total_alleles_sum + off..c * total_alleles_sum + off + jl], &mut rng);
        }
    }

    let mut q_new = vec![0.0f64; n_ind * k];
    let mut p_new = vec![0.0f64; k * total_alleles_sum];
    let mut resp = vec![0.0f64; k];
    let mut trace = Vec::new();
    let mut prev_ll = f64::NEG_INFINITY;
    let mut cur_ll = 0.0;

    for it in 0..max_iters.max(20) {
        q_new.fill(1e-4);
        p_new.fill(1e-4);
        cur_ll = 0.0;

        for i in 0..n_ind {
            let q_i = &q[i * k..(i + 1) * k];
            let ind_base = i * n_loci * ploidy;
            for l in 0..n_loci {
                let off = locus_offset[l];
                let l_base = ind_base + l * ploidy;
                for a in 0..ploidy {
                    let al = enc.encoded[l_base + a];
                    if al < 0 {
                        continue;
                    }
                    let al_u = al as usize;
                    let mut denom = 0.0;
                    for c in 0..k {
                        let v = q_i[c] * p_mat[c * total_alleles_sum + off + al_u];
                        resp[c] = v;
                        denom += v;
                    }
                    cur_ll += denom.max(1e-300).ln();
                    let inv = 1.0 / denom.max(1e-300);
                    for c in 0..k {
                        let r = resp[c] * inv;
                        q_new[i * k + c] += r;
                        p_new[c * total_alleles_sum + off + al_u] += r;
                    }
                }
            }
        }

        // Normalizar Q y P
        for i in 0..n_ind {
            let s: f64 = q_new[i * k..(i + 1) * k].iter().sum();
            for c in 0..k {
                q[i * k + c] = q_new[i * k + c] / s.max(1e-12);
            }
        }
        for c in 0..k {
            let c_off = c * total_alleles_sum;
            for l in 0..n_loci {
                let off = locus_offset[l];
                let jl = enc.n_alleles[l];
                let s: f64 = p_new[c_off + off..c_off + off + jl].iter().sum();
                for j in 0..jl {
                    p_mat[c_off + off + j] = p_new[c_off + off + j] / s.max(1e-12);
                }
            }
        }

        if it % 5 == 0 {
            trace.push([(it + 1) as f64, (cur_ll * 100.0).round() / 100.0]);
        }
        if (cur_ll - prev_ll).abs() < 1e-3 && it >= 15 {
            trace.push([(it + 1) as f64, (cur_ll * 100.0).round() / 100.0]);
            break;
        }
        prev_ll = cur_ll;
    }

    let mut q_pop = vec![0.0f64; n_pops * k];
    let mut pop_cnt = vec![0usize; n_pops];
    for i in 0..n_ind {
        let p = enc.pop_indices.get(i).copied().unwrap_or(0).min(n_pops - 1);
        pop_cnt[p] += 1;
        for c in 0..k {
            q_pop[p * k + c] += q[i * k + c];
        }
    }
    for p in 0..n_pops {
        if pop_cnt[p] > 0 {
            for c in 0..k {
                q_pop[p * k + c] /= pop_cnt[p] as f64;
            }
        }
    }

    McmcRunResult {
        k,
        replicate_id: 1,
        est_ln_prob_data: (cur_ll * 100.0).round() / 100.0,
        mean_ln_like: (cur_ll * 100.0).round() / 100.0,
        var_ln_like: 0.0,
        alpha_mean: 1.0,
        f_means: vec![0.0; k],
        q_ind: q,
        q_pop,
        trace,
    }
}

// ============================================================================
// 4. EVANNO (2005) + ALINEACION HUNGARA TIPO CLUMPP + ORDEN NORTE-A-SUR
// ============================================================================

/// Algoritmo Húngaro exacto (Kuhn-Munkres) para asignación de costo mínimo O(n^3).
pub fn hungarian_min_cost(cost: &[Vec<f64>]) -> Vec<usize> {
    let n = cost.len();
    if n == 0 {
        return vec![];
    }
    let mut u = vec![0.0f64; n + 1];
    let mut v = vec![0.0f64; n + 1];
    let mut p = vec![0usize; n + 1];
    let mut way = vec![0usize; n + 1];

    for i in 1..=n {
        p[0] = i;
        let mut j0 = 0usize;
        let mut minv = vec![f64::INFINITY; n + 1];
        let mut used = vec![false; n + 1];
        loop {
            used[j0] = true;
            let i0 = p[j0];
            let mut delta = f64::INFINITY;
            let mut j1 = 0usize;
            for j in 1..=n {
                if !used[j] {
                    let cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
                    if cur < minv[j] {
                        minv[j] = cur;
                        way[j] = j0;
                    }
                    if minv[j] < delta {
                        delta = minv[j];
                        j1 = j;
                    }
                }
            }
            for j in 0..=n {
                if used[j] {
                    u[p[j]] += delta;
                    v[j] -= delta;
                } else {
                    minv[j] -= delta;
                }
            }
            j0 = j1;
            if p[j0] == 0 {
                break;
            }
        }
        loop {
            let j1 = way[j0];
            p[j0] = p[j1];
            j0 = j1;
            if j0 == 0 {
                break;
            }
        }
    }

    let mut ans = vec![0usize; n];
    for j in 1..=n {
        if p[j] > 0 {
            ans[p[j] - 1] = j - 1;
        }
    }
    ans
}

pub fn compute_evanno_and_consensus(
    runs: &[McmcRunResult],
    pop_names: &[String],
    pop_indices: &[usize],
    pop_lats: &[f64],
    selected_k: usize,
) -> ConsensusResult {
    // 1. Agrupar por K y calcular Evanno et al. (2005)
    let mut by_k: HashMap<usize, Vec<&McmcRunResult>> = HashMap::new();
    for r in runs {
        by_k.entry(r.k).or_default().push(r);
    }
    let mut ks: Vec<usize> = by_k.keys().copied().collect();
    ks.sort_unstable();

    let mut evanno: Vec<EvannoRow> = ks
        .iter()
        .map(|&k| {
            let rs = &by_k[&k];
            let n = rs.len();
            let mean = rs.iter().map(|r| r.est_ln_prob_data).sum::<f64>() / n as f64;
            let max_v = rs
                .iter()
                .map(|r| r.est_ln_prob_data)
                .fold(f64::NEG_INFINITY, f64::max);
            let sd = if n > 1 {
                let var = rs
                    .iter()
                    .map(|r| (r.est_ln_prob_data - mean).powi(2))
                    .sum::<f64>()
                    / (n - 1) as f64;
                Some(var.sqrt())
            } else {
                None
            };
            EvannoRow {
                k,
                n_reps: n,
                mean_lnpd: (mean * 100.0).round() / 100.0,
                sd_lnpd: sd.map(|s| (s * 100.0).round() / 100.0),
                max_lnpd: (max_v * 100.0).round() / 100.0,
                l_prime: None,
                abs_l_double_prime: None,
                delta_k: None,
            }
        })
        .collect();

    for i in 1..evanno.len() {
        if evanno[i].k == evanno[i - 1].k + 1 {
            let lp = evanno[i].mean_lnpd - evanno[i - 1].mean_lnpd;
            evanno[i].l_prime = Some((lp * 100.0).round() / 100.0);
        }
    }
    for i in 1..evanno.len().saturating_sub(1) {
        if evanno[i].k == evanno[i - 1].k + 1 && evanno[i + 1].k == evanno[i].k + 1 {
            let ldd = (evanno[i + 1].mean_lnpd - 2.0 * evanno[i].mean_lnpd + evanno[i - 1].mean_lnpd).abs();
            evanno[i].abs_l_double_prime = Some((ldd * 100.0).round() / 100.0);
            if let Some(sd) = evanno[i].sd_lnpd {
                if sd > 1e-9 {
                    evanno[i].delta_k = Some(((ldd / sd) * 100.0).round() / 100.0);
                }
            }
        }
    }

    // K sugerido por máximo Delta K (o máximo mean_lnpd con K>=2 si no hay Delta K)
    let suggested_k = evanno
        .iter()
        .filter_map(|e| e.delta_k.map(|dk| (e.k, dk)))
        .max_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal))
        .map(|(k, _)| k)
        .unwrap_or_else(|| {
            evanno
                .iter()
                .filter(|e| e.k >= 2)
                .max_by(|a, b| a.mean_lnpd.partial_cmp(&b.mean_lnpd).unwrap_or(std::cmp::Ordering::Equal))
                .map(|e| e.k)
                .unwrap_or(*ks.first().unwrap_or(&2))
        });

    let k_active = if selected_k > 0 && by_k.contains_key(&selected_k) {
        selected_k
    } else {
        suggested_k
    };

    // 2. Consenso CLUMPP para k_active
    let mut rs_k = by_k.get(&k_active).cloned().unwrap_or_default();
    rs_k.sort_by(|a, b| {
        b.est_ln_prob_data
            .partial_cmp(&a.est_ln_prob_data)
            .unwrap_or(std::cmp::Ordering::Equal)
    });

    let n_ind = pop_indices.len();
    let n_pops = pop_names.len().max(1);
    if rs_k.is_empty() {
        return ConsensusResult {
            k: k_active,
            n_reps_used: 0,
            clumpp_similarity: 1.0,
            q_ind: vec![],
            populations: vec![],
            evanno,
            suggested_k,
        };
    }

    let ref_run = rs_k[0];
    let mut q_ind_acc = ref_run.q_ind.clone();
    let mut sims: Vec<f64> = Vec::new();

    for r in rs_k.iter().skip(1) {
        if r.q_ind.len() != ref_run.q_ind.len() {
            continue;
        }
        let mut cost = vec![vec![0.0f64; k_active]; k_active];
        for a in 0..k_active {
            for b in 0..k_active {
                let mut diff = 0.0;
                for i in 0..n_ind {
                    diff += (ref_run.q_ind[i * k_active + a] - r.q_ind[i * k_active + b]).abs();
                }
                cost[a][b] = diff / n_ind.max(1) as f64;
            }
        }
        let perm = hungarian_min_cost(&cost);
        let mut l1_sum = 0.0;
        for i in 0..n_ind {
            for a in 0..k_active {
                let val = r.q_ind[i * k_active + perm[a]];
                q_ind_acc[i * k_active + a] += val;
                l1_sum += (ref_run.q_ind[i * k_active + a] - val).abs();
            }
        }
        sims.push(1.0 - l1_sum / (n_ind * k_active).max(1) as f64);
    }

    let n_used = 1 + sims.len();
    let mut q_ind_mean = vec![0.0f64; n_ind * k_active];
    for i in 0..n_ind {
        let mut s = 0.0;
        for c in 0..k_active {
            let v = q_ind_acc[i * k_active + c] / n_used as f64;
            q_ind_mean[i * k_active + c] = v;
            s += v;
        }
        if s > 0.0 {
            for c in 0..k_active {
                q_ind_mean[i * k_active + c] /= s;
            }
        }
    }

    // Q poblacional preliminar
    let mut q_pop_raw = vec![vec![0.0f64; k_active]; n_pops];
    let mut pop_cnt = vec![0usize; n_pops];
    for i in 0..n_ind {
        let p = pop_indices[i].min(n_pops - 1);
        pop_cnt[p] += 1;
        for c in 0..k_active {
            q_pop_raw[p][c] += q_ind_mean[i * k_active + c];
        }
    }
    for p in 0..n_pops {
        if pop_cnt[p] > 0 {
            for c in 0..k_active {
                q_pop_raw[p][c] /= pop_cnt[p] as f64;
            }
        }
    }

    // 3. Reordenar clústeres de Norte a Sur por latitud media ponderada por Q_pop
    let mut cluster_order: Vec<(usize, f64)> = (0..k_active)
        .map(|c| {
            let mut w_lat = 0.0;
            let mut w_sum = 0.0;
            for p in 0..n_pops {
                let lat = pop_lats.get(p).copied().unwrap_or(-37.0 - p as f64 * 0.1);
                w_lat += q_pop_raw[p][c] * lat;
                w_sum += q_pop_raw[p][c];
            }
            let mean_lat = if w_sum > 1e-9 { w_lat / w_sum } else { -40.0 };
            (c, mean_lat)
        })
        .collect();
    // Más al norte = latitud mayor (menos negativa en hemisferio sur)
    cluster_order.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    let ord_idx: Vec<usize> = cluster_order.iter().map(|&(c, _)| c).collect();

    let mut q_ind_ord = vec![0.0f64; n_ind * k_active];
    for i in 0..n_ind {
        for (new_c, &old_c) in ord_idx.iter().enumerate() {
            q_ind_ord[i * k_active + new_c] = (q_ind_mean[i * k_active + old_c] * 10000.0).round() / 10000.0;
        }
    }

    let mut populations = Vec::with_capacity(n_pops);
    for p in 0..n_pops {
        let qv: Vec<f64> = ord_idx
            .iter()
            .map(|&old_c| (q_pop_raw[p][old_c] * 10000.0).round() / 10000.0)
            .collect();
        let mut c_dom = 0usize;
        let mut q_max = -1.0f64;
        let mut hq = 0.0f64;
        for (c, &v) in qv.iter().enumerate() {
            if v > q_max {
                q_max = v;
                c_dom = c;
            }
            if v > 1e-9 {
                hq -= v * v.ln();
            }
        }
        let estado = if q_max >= 0.80 {
            "Pura".to_string()
        } else {
            "Mezcla / transición".to_string()
        };
        populations.push(PopConsensusRow {
            pop_index: p,
            pop_name: pop_names
                .get(p)
                .cloned()
                .unwrap_or_else(|| format!("P{}", p + 1)),
            n_ind: pop_cnt[p],
            q: qv,
            cluster_dom: c_dom + 1,
            q_max: (q_max * 1000.0).round() / 1000.0,
            entropy_q: (hq * 1000.0).round() / 1000.0,
            estado_mezcla: estado,
        });
    }

    let sim_mean = if sims.is_empty() {
        1.0
    } else {
        sims.iter().sum::<f64>() / sims.len() as f64
    };

    ConsensusResult {
        k: k_active,
        n_reps_used: n_used,
        clumpp_similarity: (sim_mean * 10000.0).round() / 10000.0,
        q_ind: q_ind_ord,
        populations,
        evanno,
        suggested_k,
    }
}
