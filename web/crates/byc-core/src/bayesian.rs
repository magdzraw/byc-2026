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
    /// Alelos planos: longitud = n_ind * n_loci * ploidy (< 0 indica dato faltante; >= 0 incluye SNPs 0/1)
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
    #[serde(default)]
    pub locprior: bool,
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
    #[serde(default)]
    pub locprior_r_mean: Option<f64>,
    /// Tamaño muestral efectivo (ESS) de la cadena post burn-in de ln L
    #[serde(default)]
    pub ess_ln_like: f64,
    /// Serie submuestreada post burn-in de ln L para calcular R-hat de Gelman-Rubin entre cadenas
    #[serde(default)]
    pub post_ln_l_samples: Vec<f64>,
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
    /// Riqueza alélica rarefactada (El Mousadik & Petit 1996) estandarizada a 2*g_min copias
    pub ar: f64,
    pub ne: f64,
    pub ho: f64,
    pub he: f64,
    pub uhe: f64,
    pub fis: f64,
    pub private_alleles: usize,
    pub hwe_tested_loci: usize,
    pub hwe_sig_loci: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GeneticDiversitySummary {
    pub n_ind: usize,
    pub n_loci: usize,
    pub n_pops: usize,
    pub marker_type: String,
    pub missing_pct: f64,
    pub rarefaction_g_min: usize,
    pub mean_na: f64,
    pub mean_ar: f64,
    pub mean_ne: f64,
    pub mean_ho: f64,
    pub mean_he: f64,
    pub mean_fis: f64,
    /// Gst global de Nei (1973) (retrocompatibilidad GenAlEx)
    pub global_fst: f64,
    /// Fst global insesgado theta de Weir & Cockerham (1984)
    pub global_fst_wc: f64,
    pub populations: Vec<PopDiversityRow>,
    /// Matriz simétrica n_pops x n_pops de Gst pareado de Nei
    pub pairwise_fst: Vec<Vec<f64>>,
    /// Matriz simétrica n_pops x n_pops de Fst pareado insesgado de Weir & Cockerham (1984)
    pub pairwise_fst_wc: Vec<Vec<f64>>,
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
    /// Probabilidad posterior aproximada de Pritchard P(K | D)
    pub pritchard_prob: f64,
    /// Estadístico de Gelman-Rubin R-hat sobre ln L entre réplicas (>= 2 cadenas)
    pub rhat_ln_like: Option<f64>,
    /// Tamaño muestral efectivo medio (ESS) de ln L en este K
    pub mean_ess_ln_like: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PuechmailleThresholdRow {
    pub threshold: f64,
    pub med_med_k: usize,
    pub med_mean_k: usize,
    pub max_med_k: usize,
    pub max_mean_k: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClusterModeSummary {
    pub mode_id: usize,
    pub n_reps: usize,
    pub replicate_ids: Vec<usize>,
    pub mean_lnpd: f64,
    pub within_similarity: f64,
    pub is_major: bool,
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
    /// Código neutro independiente del idioma ("PURE" | "ADMIXED")
    pub admixture_code: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConsensusResult {
    pub k: usize,
    /// Réplicas utilizadas en el consenso del Modo Mayor (no mezcla modos incompatibles)
    pub n_reps_used: usize,
    pub total_reps_for_k: usize,
    pub major_mode_reps: usize,
    pub n_modes: usize,
    pub modes: Vec<ClusterModeSummary>,
    pub clumpp_similarity: f64,
    pub rhat_active_k: Option<f64>,
    pub mean_ess_active_k: Option<f64>,
    /// Orden de clústeres de Norte a Sur (perm aplicado)
    pub q_ind: Vec<f64>,
    pub populations: Vec<PopConsensusRow>,
    pub evanno: Vec<EvannoRow>,
    pub puechmaille: Vec<PuechmailleThresholdRow>,
    pub suggested_k: usize,
    pub suggested_k_puechmaille: usize,
    pub k1_diagnostic: String,
    /// Código neutro independiente del idioma ("PANMIXIA" | "STRUCTURE" | "K1_NOT_EVALUATED")
    pub k1_code: String,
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
                // >= 0 preserva alelos SNP codificados como 0/1; < 0 (p. ej. -9) es dato faltante
                if raw >= 0 && seen.insert(raw) {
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

/// Estimador multilocus insesgado theta (Fst) de Weir & Cockerham (1984) para un subconjunto de poblaciones.
fn weir_cockerham_theta(
    pop_subset: &[usize],
    n_loci: usize,
    n_alleles: &[usize],
    pop_n_loci: &[Vec<usize>],
    pop_freqs: &[Vec<Vec<f64>>],
    pop_het_allele: &[Vec<Vec<usize>>],
) -> f64 {
    let mut sum_a = 0.0f64;
    let mut sum_abc = 0.0f64;

    for l in 0..n_loci {
        let valid_pops: Vec<usize> = pop_subset
            .iter()
            .copied()
            .filter(|&p| pop_n_loci[p][l] > 0)
            .collect();
        let r = valid_pops.len() as f64;
        if valid_pops.len() < 2 {
            continue;
        }
        let sum_n: f64 = valid_pops.iter().map(|&p| pop_n_loci[p][l] as f64).sum();
        let sum_n2: f64 = valid_pops
            .iter()
            .map(|&p| {
                let nf = pop_n_loci[p][l] as f64;
                nf * nf
            })
            .sum();
        let n_bar = sum_n / r;
        if n_bar <= 1.0 + 1e-9 {
            continue;
        }
        let n_c = (sum_n - sum_n2 / sum_n) / (r - 1.0);
        if n_c <= 1e-9 {
            continue;
        }

        for u in 0..n_alleles[l] {
            let mut p_bar = 0.0;
            let mut h_bar = 0.0;
            for &p in &valid_pops {
                let ni = pop_n_loci[p][l] as f64;
                p_bar += ni * pop_freqs[p][l][u];
                h_bar += pop_het_allele[p][l][u] as f64;
            }
            p_bar /= sum_n;
            h_bar /= sum_n;
            if p_bar <= 1e-12 || p_bar >= 1.0 - 1e-12 {
                continue;
            }

            let mut s2 = 0.0;
            for &p in &valid_pops {
                let ni = pop_n_loci[p][l] as f64;
                let diff = pop_freqs[p][l][u] - p_bar;
                s2 += ni * diff * diff;
            }
            s2 /= (r - 1.0) * n_bar;

            let inner = p_bar * (1.0 - p_bar) - ((r - 1.0) / r) * s2;
            let a_u = (n_bar / n_c) * (s2 - (1.0 / (n_bar - 1.0)) * (inner - 0.25 * h_bar));
            let b_u = (n_bar / (n_bar - 1.0)) * (inner - ((2.0 * n_bar - 1.0) / (4.0 * n_bar)) * h_bar);
            let c_u = 0.5 * h_bar;

            sum_a += a_u;
            sum_abc += a_u + b_u + c_u;
        }
    }

    if sum_abc.abs() > 1e-12 {
        (sum_a / sum_abc).clamp(-1.0, 1.0)
    } else {
        0.0
    }
}

/// Riqueza alélica rarefactada (El Mousadik & Petit 1996) para un locus dado conteos de alelos y 2*g copias.
fn rarefied_allelic_richness(allele_counts: &[usize], two_g: usize) -> f64 {
    let n_genes: usize = allele_counts.iter().sum();
    if n_genes == 0 || two_g == 0 {
        return 0.0;
    }
    let g_eff = two_g.min(n_genes);
    let nf = n_genes as f64;
    let gf = g_eff as f64;
    let log_denom = lgamma(nf + 1.0) - lgamma(nf - gf + 1.0);

    let mut ar = 0.0;
    for &cnt in allele_counts {
        if cnt == 0 {
            continue;
        }
        let rem = n_genes - cnt;
        if rem < g_eff {
            ar += 1.0;
        } else {
            let rf = rem as f64;
            let log_num = lgamma(rf + 1.0) - lgamma(rf - gf + 1.0);
            ar += (1.0 - (log_num - log_denom).exp()).clamp(0.0, 1.0);
        }
    }
    ar
}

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

    // Conteos y frecuencias alélicas + heterocigotos por alelo (para Weir & Cockerham 1984)
    let mut pop_allele_counts: Vec<Vec<Vec<usize>>> = (0..n_pops)
        .map(|_| (0..n_loci).map(|l| vec![0usize; enc.n_alleles[l]]).collect())
        .collect();
    let mut pop_het_allele: Vec<Vec<Vec<usize>>> = (0..n_pops)
        .map(|_| (0..n_loci).map(|l| vec![0usize; enc.n_alleles[l]]).collect())
        .collect();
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
                pop_allele_counts[p][l][a0 as usize] += 1;
                pop_allele_counts[p][l][a1 as usize] += 1;
                if ploidy >= 2 && a0 != a1 {
                    pop_het_loci[p][l] += 1;
                    pop_het_allele[p][l][a0 as usize] += 1;
                    pop_het_allele[p][l][a1 as usize] += 1;
                }
            }
        }
    }

    // Normalizar frecuencias y hallar g_min global para rarefacción (El Mousadik & Petit 1996)
    let mut g_min = usize::MAX;
    for p in 0..n_pops {
        for l in 0..n_loci {
            let nl = pop_n_loci[p][l];
            if nl > 0 {
                g_min = g_min.min(nl);
                let denom = (2 * nl) as f64;
                for j in 0..enc.n_alleles[l] {
                    pop_freqs[p][l][j] = pop_allele_counts[p][l][j] as f64 / denom;
                }
            }
        }
    }
    if g_min == usize::MAX {
        g_min = 1;
    }
    let two_g_min = 2 * g_min;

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
    let mut sum_ar = 0.0;
    let mut sum_ne = 0.0;
    let mut sum_ho = 0.0;
    let mut sum_he = 0.0;
    let mut sum_fis = 0.0;
    let mut valid_pops = 0usize;

    for p in 0..n_pops {
        let mut na_acc = 0.0;
        let mut ar_acc = 0.0;
        let mut ne_acc = 0.0;
        let mut ho_acc = 0.0;
        let mut he_acc = 0.0;
        let mut uhe_acc = 0.0;
        let mut n_acc = 0.0;
        let mut l_ok = 0usize;
        let mut priv_cnt = 0usize;
        let mut hwe_tested = 0usize;
        let mut hwe_sig = 0usize;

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
            let ar_l = rarefied_allelic_richness(&pop_allele_counts[p][l], two_g_min);
            let ne_l = if sum_p2 > 0.0 { 1.0 / sum_p2 } else { 0.0 };
            let he_l = (1.0 - sum_p2).max(0.0);
            let uhe_l = if nl > 1 {
                he_l * (2.0 * nl as f64) / (2.0 * nl as f64 - 1.0)
            } else {
                he_l
            };
            let ho_l = pop_het_loci[p][l] as f64 / nl as f64;

            // Prueba HWE agrupada (homocigotos vs heterocigotos, chi2 1 gl, alfa=0.05 -> 3.8415)
            if na_l >= 2 && nl >= 5 {
                let nlf = nl as f64;
                let e_het = nlf * he_l;
                let e_hom = nlf * sum_p2;
                if e_het >= 1.0 && e_hom >= 1.0 {
                    hwe_tested += 1;
                    let o_het = pop_het_loci[p][l] as f64;
                    let o_hom = nlf - o_het;
                    let chi2 = (o_het - e_het).powi(2) / e_het + (o_hom - e_hom).powi(2) / e_hom;
                    if chi2 > 3.8415 {
                        hwe_sig += 1;
                    }
                }
            }

            na_acc += na_l as f64;
            ar_acc += ar_l;
            ne_acc += ne_l;
            ho_acc += ho_l;
            he_acc += he_l;
            uhe_acc += uhe_l;
        }

        let inv_l = if l_ok > 0 { 1.0 / l_ok as f64 } else { 0.0 };
        let na = na_acc * inv_l;
        let ar = ar_acc * inv_l;
        let ne = ne_acc * inv_l;
        let ho = ho_acc * inv_l;
        let he = he_acc * inv_l;
        let uhe = uhe_acc * inv_l;
        let fis = if he > 1e-9 { 1.0 - ho / he } else { 0.0 };

        if l_ok > 0 {
            valid_pops += 1;
            sum_na += na;
            sum_ar += ar;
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
            ar: (ar * 1000.0).round() / 1000.0,
            ne: (ne * 1000.0).round() / 1000.0,
            ho: (ho * 1000.0).round() / 1000.0,
            he: (he * 1000.0).round() / 1000.0,
            uhe: (uhe * 1000.0).round() / 1000.0,
            fis: (fis * 1000.0).round() / 1000.0,
            private_alleles: priv_cnt,
            hwe_tested_loci: hwe_tested,
            hwe_sig_loci: hwe_sig,
        });
    }

    // Matrices pareadas: Gst de Nei (1973) y theta insesgado de Weir & Cockerham (1984)
    let mut pairwise_fst = vec![vec![0.0f64; n_pops]; n_pops];
    let mut pairwise_fst_wc = vec![vec![0.0f64; n_pops]; n_pops];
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

            let wc = (weir_cockerham_theta(
                &[p1, p2],
                n_loci,
                &enc.n_alleles,
                &pop_n_loci,
                &pop_freqs,
                &pop_het_allele,
            ) * 10000.0)
                .round()
                / 10000.0;
            pairwise_fst_wc[p1][p2] = wc;
            pairwise_fst_wc[p2][p1] = wc;
        }
    }

    // Gst global de Nei y Fst global insesgado de Weir & Cockerham (1984)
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
    let all_pops: Vec<usize> = (0..n_pops).collect();
    let global_fst_wc = (weir_cockerham_theta(
        &all_pops,
        n_loci,
        &enc.n_alleles,
        &pop_n_loci,
        &pop_freqs,
        &pop_het_allele,
    ) * 10000.0)
        .round()
        / 10000.0;

    let vp = valid_pops.max(1) as f64;
    GeneticDiversitySummary {
        n_ind,
        n_loci,
        n_pops,
        marker_type: input.marker_type.clone(),
        missing_pct: (missing_pct * 100.0).round() / 100.0,
        rarefaction_g_min: g_min,
        mean_na: ((sum_na / vp) * 1000.0).round() / 1000.0,
        mean_ar: ((sum_ar / vp) * 1000.0).round() / 1000.0,
        mean_ne: ((sum_ne / vp) * 1000.0).round() / 1000.0,
        mean_ho: ((sum_ho / vp) * 1000.0).round() / 1000.0,
        mean_he: ((sum_he / vp) * 1000.0).round() / 1000.0,
        mean_fis: ((sum_fis / vp) * 1000.0).round() / 1000.0,
        global_fst,
        global_fst_wc,
        populations: pop_rows,
        pairwise_fst,
        pairwise_fst_wc,
    }
}

// ============================================================================
// 2. GIBBS SAMPLER BAYESIANO (PRITCHARD 2000 / FALUSH 2003)
// ============================================================================

/// Tamaño muestral efectivo (ESS) mediante suma de autocorrelaciones positivas iniciales (Geyer 1992).
fn compute_ess(samples: &[f64]) -> f64 {
    let n = samples.len();
    if n < 4 {
        return n as f64;
    }
    let nf = n as f64;
    let mean = samples.iter().sum::<f64>() / nf;
    let var = samples.iter().map(|&x| (x - mean).powi(2)).sum::<f64>() / nf;
    if var <= 1e-12 {
        return nf;
    }
    let max_lag = (n / 2).min(60);
    let mut rhos = Vec::with_capacity(max_lag);
    for lag in 1..=max_lag {
        let mut cov = 0.0;
        for i in 0..(n - lag) {
            cov += (samples[i] - mean) * (samples[i + lag] - mean);
        }
        rhos.push((cov / (nf * var)).clamp(-1.0, 1.0));
    }
    let mut tau = 1.0;
    let mut m = 0usize;
    while m + 1 < rhos.len() {
        let pair_sum = rhos[m] + rhos[m + 1];
        if pair_sum <= 0.0 {
            break;
        }
        tau += 2.0 * pair_sum;
        m += 2;
    }
    (nf / tau.max(1.0)).clamp(1.0, nf)
}

/// Estadístico de convergencia entre cadenas R-hat de Gelman-Rubin (PSRF).
fn compute_gelman_rubin(chains: &[&[f64]]) -> Option<f64> {
    let m = chains.len();
    if m < 2 {
        return None;
    }
    let n = chains.iter().map(|c| c.len()).min().unwrap_or(0);
    if n < 6 {
        return None;
    }
    let nf = n as f64;
    let mf = m as f64;
    let mut means = Vec::with_capacity(m);
    let mut vars = Vec::with_capacity(m);
    for c in chains {
        let sl = &c[..n];
        let mu = sl.iter().sum::<f64>() / nf;
        let v = sl.iter().map(|&x| (x - mu).powi(2)).sum::<f64>() / (nf - 1.0);
        means.push(mu);
        vars.push(v);
    }
    let w = vars.iter().sum::<f64>() / mf;
    let grand_mean = means.iter().sum::<f64>() / mf;
    let b = (nf / (mf - 1.0)) * means.iter().map(|&mu| (mu - grand_mean).powi(2)).sum::<f64>();
    if w <= 1e-12 {
        return Some(if b <= 1e-12 { 1.0 } else { 9.999 });
    }
    let var_hat = ((nf - 1.0) / nf) * w + (1.0 / nf) * b;
    let rhat = (var_hat / w).sqrt().max(1.0);
    Some((rhat * 1000.0).round() / 1000.0)
}

/// Submuestrea uniformemente una serie a como máximo `max_len` puntos para serialización compacta.
fn downsample_series(samples: &[f64], max_len: usize) -> Vec<f64> {
    if samples.len() <= max_len {
        return samples.iter().map(|&v| (v * 100.0).round() / 100.0).collect();
    }
    let mut out = Vec::with_capacity(max_len);
    for i in 0..max_len {
        let idx = (i * (samples.len() - 1)) / (max_len - 1);
        out.push((samples[idx] * 100.0).round() / 100.0);
    }
    out
}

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
    if k > 1 {
        let init_p = vec![1.0f64; k];
        for i in 0..n_ind {
            sample_dirichlet(&init_p, &mut q[i * k..(i + 1) * k], &mut rng);
        }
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
    // Parámetros de deriva F_k para frecuencias alélicas correlacionadas (Falush 2003: mean=0.01, sd=0.05)
    let mut f_vec = vec![0.06f64; k];

    // Modelo LOCPRIOR opcional (Hubisz et al. 2009): alpha_{p,c} específico por población con hiperparámetro r
    let use_locprior = cfg.locprior && k > 1 && n_pops > 1;
    let mut alpha_pop = vec![alpha; n_pops * k];
    let mut loc_r = 1.0f64;
    let mut loc_r_sum = 0.0f64;
    let mut pop_members: Vec<Vec<usize>> = vec![Vec::new(); n_pops];
    if use_locprior {
        for i in 0..n_ind {
            let p = enc.pop_indices.get(i).copied().unwrap_or(0).min(n_pops - 1);
            pop_members[p].push(i);
        }
    }

    // Buffers reutilizables (cero asignaciones dentro del bucle caliente MCMC)
    let mut ind_counts = vec![0u32; n_ind * k];
    let mut allele_counts = vec![0u32; k * total_alleles_sum];
    let mut weights = vec![0.0f64; k];
    let mut q_accum = vec![0.0f64; n_ind * k];

    let total_iters = cfg.burnin + cfg.mcmc_reps;
    let thin = cfg.thin.max(1);
    let trace_step = (total_iters / 60).max(1);
    let mut trace: Vec<[f64; 2]> = Vec::with_capacity(64);
    let mut post_ll_all: Vec<f64> = Vec::with_capacity((cfg.mcmc_reps / thin).max(16));

    let mut n_saved = 0usize;
    let mut ln_l_sum = 0.0f64;
    let mut ln_l_sq_sum = 0.0f64;
    let mut alpha_sum = 0.0f64;
    let mut f_sums = vec![0.0f64; k];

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
        // PASO 1: Muestrear asignaciones latentes Z_{i,l,a}
        ind_counts.fill(0);
        allele_counts.fill(0);

        if k == 1 {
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

        // PASO 2: Actualizar Q_i ~ Dir(alpha + n_i) o Dir(alpha_{pop(i)} + n_i) si LOCPRIOR
        if k > 1 {
            if use_locprior {
                for i in 0..n_ind {
                    let p = enc.pop_indices.get(i).copied().unwrap_or(0).min(n_pops - 1);
                    let ic_base = i * k;
                    let ap_base = p * k;
                    for c in 0..k {
                        tmp_dir[c] = alpha_pop[ap_base + c] + ind_counts[ic_base + c] as f64;
                    }
                    sample_dirichlet(&tmp_dir[..k], &mut q[i * k..(i + 1) * k], &mut rng);
                }
            } else {
                for i in 0..n_ind {
                    let ic_base = i * k;
                    for c in 0..k {
                        tmp_dir[c] = alpha + ind_counts[ic_base + c] as f64;
                    }
                    sample_dirichlet(&tmp_dir[..k], &mut q[i * k..(i + 1) * k], &mut rng);
                }
            }
        }

        // PASO 3: Actualizar frecuencias alélicas P_{k,l}
        for c in 0..k {
            let tau_c = if cfg.correlated_freqs && k > 1 {
                let fk = f_vec[c].clamp(0.001, 0.95);
                ((1.0 - fk) / fk).clamp(0.05, 1000.0)
            } else {
                0.0
            };
            let c_off = c * total_alleles_sum;
            for l in 0..n_loci {
                let off = locus_offset[l];
                let jl = enc.n_alleles[l];
                if cfg.correlated_freqs && k > 1 {
                    for j in 0..jl {
                        let prior_j = (tau_c * p_anc[off + j]).max(1e-4);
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

        // PASO 4: Actualizar hiperparámetro alpha (y alpha_{p,c}, r bajo LOCPRIOR)
        if k > 1 && iter % 2 == 0 {
            if use_locprior {
                // 4a. Actualizar cada alpha_{p,c} con prior Gamma(r * alpha, r) (Hubisz et al. 2009)
                let shape_g = (loc_r * alpha).max(0.05);
                for p in 0..n_pops {
                    let mems = &pop_members[p];
                    if mems.is_empty() {
                        continue;
                    }
                    let npf = mems.len() as f64;
                    let ap_base = p * k;
                    let mut sum_a: f64 = alpha_pop[ap_base..ap_base + k].iter().sum();
                    for c in 0..k {
                        let a_cur = alpha_pop[ap_base + c];
                        let a_prop = a_cur + sample_normal(&mut rng) * 0.08;
                        if a_prop > 0.01 && a_prop < 10.0 {
                            let mut sum_log_qc = 0.0;
                            for &i in mems {
                                sum_log_qc += q[i * k + c].max(1e-12).ln();
                            }
                            let sum_a_prop = sum_a - a_cur + a_prop;
                            let lp_cur = npf * (lgamma(sum_a) - lgamma(a_cur))
                                + (a_cur - 1.0) * sum_log_qc
                                + (shape_g - 1.0) * a_cur.ln()
                                - loc_r * a_cur;
                            let lp_prop = npf * (lgamma(sum_a_prop) - lgamma(a_prop))
                                + (a_prop - 1.0) * sum_log_qc
                                + (shape_g - 1.0) * a_prop.ln()
                                - loc_r * a_prop;
                            if lp_prop >= lp_cur || rng.gen::<f64>().ln() < (lp_prop - lp_cur) {
                                alpha_pop[ap_base + c] = a_prop;
                                sum_a = sum_a_prop;
                            }
                        }
                    }
                }
                // 4b. Actualizar hiperparámetro global alpha y concentración r
                let alpha_prop = alpha + sample_normal(&mut rng) * 0.05;
                if alpha_prop > 0.02 && alpha_prop < 10.0 {
                    let s_cur = (loc_r * alpha).max(0.05);
                    let s_prop = (loc_r * alpha_prop).max(0.05);
                    let mut lp_c = 0.0;
                    let mut lp_p = 0.0;
                    for &ap in &alpha_pop {
                        lp_c += s_cur * loc_r.ln() - lgamma(s_cur) + (s_cur - 1.0) * ap.ln();
                        lp_p += s_prop * loc_r.ln() - lgamma(s_prop) + (s_prop - 1.0) * ap.ln();
                    }
                    if lp_p >= lp_c || rng.gen::<f64>().ln() < (lp_p - lp_c) {
                        alpha = alpha_prop;
                    }
                }
                let r_prop = loc_r + sample_normal(&mut rng) * 0.25;
                if r_prop > 0.05 && r_prop < 25.0 {
                    let s_cur = (loc_r * alpha).max(0.05);
                    let s_prop = (r_prop * alpha).max(0.05);
                    let mut lp_c = 0.0;
                    let mut lp_p = 0.0;
                    for &ap in &alpha_pop {
                        lp_c += s_cur * loc_r.ln() - lgamma(s_cur) + (s_cur - 1.0) * ap.ln() - loc_r * ap;
                        lp_p += s_prop * r_prop.ln() - lgamma(s_prop) + (s_prop - 1.0) * ap.ln() - r_prop * ap;
                    }
                    if lp_p >= lp_c || rng.gen::<f64>().ln() < (lp_p - lp_c) {
                        loc_r = r_prop;
                    }
                }
            } else {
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
        }

        // PASO 5: Actualizar F_k y p_A mediante verosimilitud marginal exacta Dirichlet-Multinomial (Falush 2003)
        // Prior estándar STRUCTURE 2.3.4: Gamma(mean=0.01, sd=0.05) => shape=0.04, rate=4.0
        if cfg.correlated_freqs && k > 1 && iter % 5 == 0 {
            for c in 0..k {
                let f_cur = f_vec[c];
                let f_prop = f_cur + sample_normal(&mut rng) * 0.04;
                if f_prop > 0.001 && f_prop < 0.95 {
                    let tau_cur = ((1.0 - f_cur) / f_cur).clamp(0.05, 1000.0);
                    let tau_prop = ((1.0 - f_prop) / f_prop).clamp(0.05, 1000.0);
                    let c_off = c * total_alleles_sum;
                    let mut lp_cur = -0.96 * f_cur.ln() - 4.0 * f_cur;
                    let mut lp_prop = -0.96 * f_prop.ln() - 4.0 * f_prop;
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
                        let fk = f_vec[c].clamp(0.001, 0.95);
                        let tau_c = ((1.0 - fk) / fk).clamp(0.05, 1000.0);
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

        // PASO 6: Registro post burn-in y traza de convergencia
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
                post_ll_all.push(ll);
                alpha_sum += alpha;
                if use_locprior {
                    loc_r_sum += loc_r;
                }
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
    let est_lnpd = mean_ln - 0.5 * var_ln;
    let ess = (compute_ess(&post_ll_all) * 10.0).round() / 10.0;
    let post_ln_l_samples = downsample_series(&post_ll_all, 120);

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
        locprior_r_mean: if use_locprior {
            Some(((loc_r_sum / ns) * 1000.0).round() / 1000.0)
        } else {
            None
        },
        ess_ln_like: ess,
        post_ln_l_samples,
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
        locprior_r_mean: None,
        ess_ln_like: 0.0,
        post_ln_l_samples: vec![],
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

fn median_f64(vals: &mut [f64]) -> f64 {
    if vals.is_empty() {
        return 0.0;
    }
    vals.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let m = vals.len();
    if m % 2 == 1 {
        vals[m / 2]
    } else {
        0.5 * (vals[m / 2 - 1] + vals[m / 2])
    }
}

/// Calcula los 4 estimadores supervisados de Puechmaille (2016) (MedMedK, MedMeanK, MaxMedK, MaxMeanK)
/// para umbrales estándar t in {0.5, 0.6, 0.7, 0.8}, robustos ante muestreo desbalanceado y compatibles con K=1.
fn compute_puechmaille_estimators(
    by_k: &HashMap<usize, Vec<&McmcRunResult>>,
    ks: &[usize],
    n_pops: usize,
    pop_indices: &[usize],
) -> Vec<PuechmailleThresholdRow> {
    let thresholds = [0.5, 0.6, 0.7, 0.8];
    let n_ind = pop_indices.len();
    let mut pop_members: Vec<Vec<usize>> = vec![Vec::new(); n_pops];
    for (i, &p) in pop_indices.iter().enumerate() {
        if p < n_pops {
            pop_members[p].push(i);
        }
    }

    thresholds
        .iter()
        .map(|&thr| {
            let mut best_med_med = 1usize;
            let mut best_med_mean = 1usize;
            let mut best_max_med = 1usize;
            let mut best_max_mean = 1usize;

            for &k in ks {
                let rs = &by_k[&k];
                let mut counts_med: Vec<f64> = Vec::with_capacity(rs.len());
                let mut counts_mean: Vec<f64> = Vec::with_capacity(rs.len());

                for r in rs {
                    if r.q_ind.len() != n_ind * k {
                        continue;
                    }
                    let mut c_med = 0usize;
                    let mut c_mean = 0usize;
                    for c in 0..k {
                        let mut hit_med = false;
                        let mut hit_mean = false;
                        for mems in &pop_members {
                            if mems.is_empty() {
                                continue;
                            }
                            let mut vals: Vec<f64> = mems.iter().map(|&i| r.q_ind[i * k + c]).collect();
                            let mu = vals.iter().sum::<f64>() / vals.len() as f64;
                            let med = median_f64(&mut vals);
                            if med >= thr {
                                hit_med = true;
                            }
                            if mu >= thr {
                                hit_mean = true;
                            }
                            if hit_med && hit_mean {
                                break;
                            }
                        }
                        if hit_med {
                            c_med += 1;
                        }
                        if hit_mean {
                            c_mean += 1;
                        }
                    }
                    counts_med.push(c_med as f64);
                    counts_mean.push(c_mean as f64);
                }

                if !counts_med.is_empty() {
                    let mm = median_f64(&mut counts_med).round() as usize;
                    let mx = counts_med.iter().copied().fold(0.0f64, f64::max).round() as usize;
                    best_med_med = best_med_med.max(mm);
                    best_max_med = best_max_med.max(mx);
                }
                if !counts_mean.is_empty() {
                    let mm = median_f64(&mut counts_mean).round() as usize;
                    let mx = counts_mean.iter().copied().fold(0.0f64, f64::max).round() as usize;
                    best_med_mean = best_med_mean.max(mm);
                    best_max_mean = best_max_mean.max(mx);
                }
            }

            PuechmailleThresholdRow {
                threshold: thr,
                med_med_k: best_med_med.max(1),
                med_mean_k: best_med_mean.max(1),
                max_med_k: best_max_med.max(1),
                max_mean_k: best_max_mean.max(1),
            }
        })
        .collect()
}

/// Similitud óptima (1 - L1 medio) y permutación Húngara entre dos matrices Q de tamaño n_ind x k.
fn align_q_pair(q_ref: &[f64], q_other: &[f64], n_ind: usize, k: usize) -> (f64, Vec<usize>) {
    if k <= 1 {
        return (1.0, vec![0]);
    }
    let mut cost = vec![vec![0.0f64; k]; k];
    for a in 0..k {
        for b in 0..k {
            let mut diff = 0.0;
            for i in 0..n_ind {
                diff += (q_ref[i * k + a] - q_other[i * k + b]).abs();
            }
            cost[a][b] = diff / n_ind.max(1) as f64;
        }
    }
    let perm = hungarian_min_cost(&cost);
    let mut l1 = 0.0;
    for i in 0..n_ind {
        for a in 0..k {
            l1 += (q_ref[i * k + a] - q_other[i * k + perm[a]]).abs();
        }
    }
    let sim = (1.0 - l1 / (n_ind * k).max(1) as f64).clamp(0.0, 1.0);
    (sim, perm)
}

pub fn compute_evanno_and_consensus(
    runs: &[McmcRunResult],
    pop_names: &[String],
    pop_indices: &[usize],
    pop_lats: &[f64],
    selected_k: usize,
) -> ConsensusResult {
    // 1. Agrupar por K y calcular Evanno (2005), Pritchard P(K|D), R-hat y ESS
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
            let chains: Vec<&[f64]> = rs
                .iter()
                .filter(|r| r.post_ln_l_samples.len() >= 6)
                .map(|r| r.post_ln_l_samples.as_slice())
                .collect();
            let rhat = compute_gelman_rubin(&chains);
            let ess_vals: Vec<f64> = rs.iter().map(|r| r.ess_ln_like).filter(|&v| v > 0.0).collect();
            let mean_ess = if !ess_vals.is_empty() {
                Some(((ess_vals.iter().sum::<f64>() / ess_vals.len() as f64) * 10.0).round() / 10.0)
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
                pritchard_prob: 0.0,
                rhat_ln_like: rhat,
                mean_ess_ln_like: mean_ess,
            }
        })
        .collect();

    // Probabilidad posterior aproximada de Pritchard P(K | D) via softmax estable sobre mean_lnpd
    let max_mean_lnpd = evanno
        .iter()
        .map(|e| e.mean_lnpd)
        .fold(f64::NEG_INFINITY, f64::max);
    let exp_weights: Vec<f64> = evanno
        .iter()
        .map(|e| (e.mean_lnpd - max_mean_lnpd).max(-700.0).exp())
        .collect();
    let exp_sum: f64 = exp_weights.iter().sum::<f64>().max(1e-300);
    for (e, w) in evanno.iter_mut().zip(exp_weights.iter()) {
        e.pritchard_prob = ((w / exp_sum) * 10000.0).round() / 10000.0;
    }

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

    let n_ind = pop_indices.len();
    let n_pops = pop_names.len().max(1);

    // 2. Estimadores de Puechmaille (2016) y diagnóstico explícito de K=1 (panmixia)
    // Nota metodológica (Puechmaille 2016): en panmixia con K=2, fluctuaciones aleatorias en torno a 0.50
    // pueden cruzar t=0.50; por ello la prueba de panmixia combina P(K=1|D) y MedMedK(t=0.6).
    let puechmaille = compute_puechmaille_estimators(&by_k, &ks, n_pops, pop_indices);
    let medmed_05 = puechmaille.first().map(|p| p.med_med_k).unwrap_or(1);
    let medmed_06 = puechmaille.get(1).map(|p| p.med_med_k).unwrap_or(medmed_05);

    let k1_row = evanno.iter().find(|e| e.k == 1);
    let best_pritchard_k = evanno
        .iter()
        .max_by(|a, b| a.mean_lnpd.partial_cmp(&b.mean_lnpd).unwrap_or(std::cmp::Ordering::Equal))
        .map(|e| e.k)
        .unwrap_or(1);
    let is_panmictic = best_pritchard_k == 1 && medmed_06 == 1;
    let suggested_k_puechmaille = if is_panmictic { 1 } else { medmed_05 };

    let (k1_diagnostic, k1_code) = if let Some(r1) = k1_row {
        if is_panmictic {
            (
                format!(
                    "Panmixia respaldada (K=1): P(K=1|D)={:.3}, MedMedK(0.6)={} (MedMedK(0.5)={}). Evanno Delta K no evalúa K=1; priorizar ln P(D) y Puechmaille.",
                    r1.pritchard_prob, medmed_06, medmed_05
                ),
                "PANMIXIA".to_string(),
            )
        } else {
            (
                format!(
                    "Estructura poblacional respaldada sobre K=1: P(K=1|D)={:.3}, K máximo ln P(D)={}, MedMedK(0.5)={}, MedMedK(0.6)={}.",
                    r1.pritchard_prob, best_pritchard_k, medmed_05, medmed_06
                ),
                "STRUCTURE".to_string(),
            )
        }
    } else {
        (
            format!(
                "K=1 no evaluado en la grilla; MedMedK(0.5)={}, MedMedK(0.6)={}. Incluya K=1 para descartar panmixia.",
                medmed_05, medmed_06
            ),
            "K1_NOT_EVALUATED".to_string(),
        )
    };

    // K sugerido por Evanno Delta K (o K=1 si panmixia está respaldada por Pritchard y Puechmaille t=0.6)
    let suggested_k = if is_panmictic {
        1
    } else {
        evanno
            .iter()
            .filter_map(|e| e.delta_k.map(|dk| (e.k, dk)))
            .max_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal))
            .map(|(k, _)| k)
            .unwrap_or_else(|| {
                if suggested_k_puechmaille >= 1 && by_k.contains_key(&suggested_k_puechmaille) {
                    suggested_k_puechmaille
                } else {
                    best_pritchard_k
                }
            })
    };

    let k_active = if selected_k > 0 && by_k.contains_key(&selected_k) {
        selected_k
    } else {
        suggested_k
    };

    let active_ev_row = evanno.iter().find(|e| e.k == k_active);
    let rhat_active_k = active_ev_row.and_then(|e| e.rhat_ln_like);
    let mean_ess_active_k = active_ev_row.and_then(|e| e.mean_ess_ln_like);

    // 3. Detección de multimodalidad (estilo pong / CLUMPAK) + consenso exclusivo del Modo Mayor
    let mut rs_k = by_k.get(&k_active).cloned().unwrap_or_default();
    rs_k.sort_by(|a, b| {
        b.est_ln_prob_data
            .partial_cmp(&a.est_ln_prob_data)
            .unwrap_or(std::cmp::Ordering::Equal)
    });

    let total_reps_for_k = rs_k.len();
    if rs_k.is_empty() {
        return ConsensusResult {
            k: k_active,
            n_reps_used: 0,
            total_reps_for_k: 0,
            major_mode_reps: 0,
            n_modes: 0,
            modes: vec![],
            clumpp_similarity: 1.0,
            rhat_active_k,
            mean_ess_active_k,
            q_ind: vec![],
            populations: vec![],
            evanno,
            puechmaille,
            suggested_k,
            suggested_k_puechmaille,
            k1_diagnostic,
            k1_code,
        };
    }

    // Construir matriz de similitud pareada entre réplicas y agrupar modos (umbral S >= 0.90)
    let m_reps = rs_k.len();
    let mode_threshold = 0.90f64;
    let mut sim_mat = vec![vec![1.0f64; m_reps]; m_reps];
    for a in 0..m_reps {
        for b in (a + 1)..m_reps {
            let s = if rs_k[a].q_ind.len() == n_ind * k_active && rs_k[b].q_ind.len() == n_ind * k_active {
                align_q_pair(&rs_k[a].q_ind, &rs_k[b].q_ind, n_ind, k_active).0
            } else {
                0.0
            };
            sim_mat[a][b] = s;
            sim_mat[b][a] = s;
        }
    }

    let mut visited = vec![false; m_reps];
    let mut raw_modes: Vec<Vec<usize>> = Vec::new();
    for start in 0..m_reps {
        if visited[start] {
            continue;
        }
        visited[start] = true;
        let mut comp = Vec::new();
        let mut stack = vec![start];
        while let Some(u) = stack.pop() {
            comp.push(u);
            for v in 0..m_reps {
                if !visited[v] && sim_mat[u][v] >= mode_threshold {
                    visited[v] = true;
                    stack.push(v);
                }
            }
        }
        comp.sort_unstable();
        raw_modes.push(comp);
    }

    // Ordenar modos por tamaño (mayor número de réplicas primero; desempate por ln P(D) medio)
    raw_modes.sort_by(|a, b| {
        let cmp_len = b.len().cmp(&a.len());
        if cmp_len != std::cmp::Ordering::Equal {
            return cmp_len;
        }
        let ma = a.iter().map(|&idx| rs_k[idx].est_ln_prob_data).sum::<f64>() / a.len() as f64;
        let mb = b.iter().map(|&idx| rs_k[idx].est_ln_prob_data).sum::<f64>() / b.len() as f64;
        mb.partial_cmp(&ma).unwrap_or(std::cmp::Ordering::Equal)
    });

    let modes: Vec<ClusterModeSummary> = raw_modes
        .iter()
        .enumerate()
        .map(|(m_idx, idxs)| {
            let mean_ln = idxs.iter().map(|&i| rs_k[i].est_ln_prob_data).sum::<f64>() / idxs.len() as f64;
            let mut pair_sum = 0.0;
            let mut pair_cnt = 0usize;
            for a in 0..idxs.len() {
                for b in (a + 1)..idxs.len() {
                    pair_sum += sim_mat[idxs[a]][idxs[b]];
                    pair_cnt += 1;
                }
            }
            let within_sim = if pair_cnt > 0 { pair_sum / pair_cnt as f64 } else { 1.0 };
            ClusterModeSummary {
                mode_id: m_idx + 1,
                n_reps: idxs.len(),
                replicate_ids: idxs.iter().map(|&i| rs_k[i].replicate_id).collect(),
                mean_lnpd: (mean_ln * 100.0).round() / 100.0,
                within_similarity: (within_sim * 10000.0).round() / 10000.0,
                is_major: m_idx == 0,
            }
        })
        .collect();

    // Promediar ÚNICAMENTE las réplicas del Modo Mayor (evita mezclar modos biológicamente distintos)
    let major_indices = &raw_modes[0];
    let ref_run = rs_k[major_indices[0]];
    let mut q_ind_acc = ref_run.q_ind.clone();
    let mut sims: Vec<f64> = Vec::new();

    for &r_idx in major_indices.iter().skip(1) {
        let r = rs_k[r_idx];
        if r.q_ind.len() != ref_run.q_ind.len() {
            continue;
        }
        let (sim, perm) = align_q_pair(&ref_run.q_ind, &r.q_ind, n_ind, k_active);
        for i in 0..n_ind {
            for a in 0..k_active {
                q_ind_acc[i * k_active + a] += r.q_ind[i * k_active + perm[a]];
            }
        }
        sims.push(sim);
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

    // 4. Reordenar clústeres por latitud real (Norte a Sur) sin respaldo geográfico fijo a Chile
    let has_real_lats = pop_lats.iter().any(|v| v.is_finite());
    let mut cluster_order: Vec<(usize, f64)> = (0..k_active)
        .map(|c| {
            let mut w_coord = 0.0;
            let mut w_sum = 0.0;
            for p in 0..n_pops {
                let lat = if has_real_lats {
                    pop_lats.get(p).copied().filter(|v| v.is_finite()).unwrap_or(-(p as f64))
                } else {
                    -(p as f64)
                };
                w_coord += q_pop_raw[p][c] * lat;
                w_sum += q_pop_raw[p][c];
            }
            let mean_coord = if w_sum > 1e-9 { w_coord / w_sum } else { f64::NEG_INFINITY };
            (c, mean_coord)
        })
        .collect();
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
        let (estado, admixture_code) = if q_max >= 0.80 {
            ("Pura".to_string(), "PURE".to_string())
        } else {
            ("Mezcla / transición".to_string(), "ADMIXED".to_string())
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
            admixture_code,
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
        total_reps_for_k,
        major_mode_reps: major_indices.len(),
        n_modes: modes.len(),
        modes,
        clumpp_similarity: (sim_mean * 10000.0).round() / 10000.0,
        rhat_active_k,
        mean_ess_active_k,
        q_ind: q_ind_ord,
        populations,
        evanno,
        puechmaille,
        suggested_k,
        suggested_k_puechmaille,
        k1_diagnostic,
        k1_code,
    }
}
