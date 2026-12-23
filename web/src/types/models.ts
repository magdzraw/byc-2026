import type { LegendProfileId } from '../lib/legendProfiles';

export type PresetSpeciesKey = 'Alerce' | 'Araucaria' | 'Lleuque' | 'Queule' | 'Ruil';
export type SpeciesKey = PresetSpeciesKey;
export type EvaluationScale = 'RCE_CHILE' | 'UICN_GLOBAL';
export type OccurrenceSourceMode = 'GBIF' | 'CSV_ONLY' | 'GBIF_PLUS_CSV';

export interface ActiveSpeciesProfile {
  id: string;
  isPreset: boolean;
  presetKey?: PresetSpeciesKey;
  commonName: string;
  scientificName: string;
  family?: string;
  statusLabel: string;
  countries: string[];
  aooLitGridM: number | null;
  defaultLegendProfileId: LegendProfileId;
  referenceNote: string;
  useEnvelopes: boolean;
}

export interface LocalityPoint {
  id: number;
  codigo: string;
  referencia: string;
  lat: number;
  lon: number;
}

export interface OccurrencePoint {
  lon: number;
  lat: number;
  source: 'GBIF' | 'CSV';
  uncertaintyM?: number;
  year?: number;
  subpoblacion: string;
}

export interface FloraRecord {
  lon: number;
  lat: number;
  species: string;
  event_date?: string;
}

export interface EooAooResult {
  lat0: number;
  lon0: number;
  n_points: number;
  eoo_raw_km2: number;
  eoo_iucn_km2: number;
  eoo_adjusted_to_aoo: boolean;
  eoo_terrestrial_km2: number;
  b1_category: string;
  b1_category_iucn: string;
  b1_code?: string;
  b1_iucn_code?: string;
  aoo_2km_km2: number;
  aoo_2km_cells: number;
  aoo_2km_fixed_cells: number;
  b2_category: string;
  b2_code?: string;
  n_locations_est: number;
  n_subpopulations_est: number;
  rapoport_radius_km: number;
  severe_frag_proxy_pct: number;
  criterion_b_preliminary: string;
  criterion_b_cat?: string;
  criterion_b_code?: string;
  aoo_lit_km2: number | null;
  aoo_lit_cells: number | null;
  eoo_raw_rings: number[][][];
  eoo_terrestrial_polys: number[][][][];
  aoo_2km_squares: number[][][];
  aoo_lit_squares: number[][][];
}

export interface HexCellStats {
  hex_id: number;
  center_lon: number;
  center_lat: number;
  area_km2: number;
  n_registros: number;
  riqueza_s: number;
  shannon_h: number;
  hill_q1: number;
  hill_q2: number;
  pielou_j: number;
  simpson_1_d: number;
  cobertura_c: number;
  confiable: boolean;
  sp_dominante: string;
  ring_wgs84: number[][];
}

export interface BiodiversityResult {
  total_hexagons: number;
  hexagons_with_data: number;
  hexagons_reliable: number;
  total_records: number;
  dedup_records_removed: number;
  total_species: number;
  mean_shannon: number;
  mean_hill_q1: number;
  mean_hill_q2: number;
  mean_pielou: number;
  mean_simpson: number;
  mean_coverage: number;
  cells: HexCellStats[];
}

// --- Genética Poblacional y Motor Bayesiano ---

export interface GenotypeInput {
  marker_type: string;
  locus_names: string[];
  sample_ids: string[];
  pop_names: string[];
  pop_indices: number[];
  alleles: number[];
  ploidy: number;
}

export interface PopDiversityRow {
  pop_index: number;
  pop_name: string;
  n_ind: number;
  n_mean: number;
  na: number;
  ar: number;
  ne: number;
  ho: number;
  he: number;
  uhe: number;
  fis: number;
  private_alleles: number;
  hwe_tested_loci: number;
  hwe_sig_loci: number;
}

export interface GeneticDiversitySummary {
  n_ind: number;
  n_loci: number;
  n_pops: number;
  marker_type: string;
  missing_pct: number;
  rarefaction_g_min: number;
  mean_na: number;
  mean_ar: number;
  mean_ne: number;
  mean_ho: number;
  mean_he: number;
  mean_fis: number;
  global_fst: number;
  global_fst_wc: number;
  populations: PopDiversityRow[];
  pairwise_fst: number[][];
  pairwise_fst_wc: number[][];
}

export interface McmcConfig {
  k: number;
  burnin: number;
  mcmc_reps: number;
  thin: number;
  correlated_freqs: boolean;
  locprior?: boolean;
  alpha_init: number;
  lambda: number;
  seed: number;
  replicate_id: number;
}

export interface McmcRunResult {
  k: number;
  replicate_id: number;
  est_ln_prob_data: number;
  mean_ln_like: number;
  var_ln_like: number;
  alpha_mean: number;
  f_means: number[];
  locprior_r_mean?: number | null;
  ess_ln_like?: number;
  post_ln_l_samples?: number[];
  q_ind: number[];
  q_pop: number[];
  trace: [number, number][];
}

export interface EvannoRow {
  k: number;
  n_reps: number;
  mean_lnpd: number;
  sd_lnpd: number | null;
  max_lnpd: number;
  l_prime: number | null;
  abs_l_double_prime: number | null;
  delta_k: number | null;
  pritchard_prob: number;
  rhat_ln_like: number | null;
  mean_ess_ln_like: number | null;
}

export interface PuechmailleThresholdRow {
  threshold: number;
  med_med_k: number;
  med_mean_k: number;
  max_med_k: number;
  max_mean_k: number;
}

export interface ClusterModeSummary {
  mode_id: number;
  n_reps: number;
  replicate_ids: number[];
  mean_lnpd: number;
  within_similarity: number;
  is_major: boolean;
}

export interface PopConsensusRow {
  pop_index: number;
  pop_name: string;
  n_ind: number;
  q: number[];
  cluster_dom: number;
  q_max: number;
  entropy_q: number;
  estado_mezcla: string;
  admixture_code?: string;
}

export interface ConsensusResult {
  k: number;
  n_reps_used: number;
  total_reps_for_k: number;
  major_mode_reps: number;
  n_modes: number;
  modes: ClusterModeSummary[];
  clumpp_similarity: number;
  rhat_active_k: number | null;
  mean_ess_active_k: number | null;
  q_ind: number[];
  populations: PopConsensusRow[];
  evanno: EvannoRow[];
  puechmaille: PuechmailleThresholdRow[];
  suggested_k: number;
  suggested_k_puechmaille: number;
  k1_diagnostic: string;
  k1_code?: string;
}

// --- MapBiomas Chile Col. 2.0 + Fuego Col. 1 ---

export interface MapBiomasCommunalEntry {
  comuna: string;
  region: string;
  series: {
    bn: number[];
    pf: number[];
    mat: number[];
    agro: number[];
    infra: number[];
    otras: number[];
  };
  trans_bn: {
    pf: number;
    mat: number;
    agro: number;
    infra: number;
    otras: number;
  };
}

export interface MapBiomasCommunalDataset {
  anios: number[];
  comunas: Record<string, MapBiomasCommunalEntry>;
}

export interface LocalityThreatRow {
  id: number;
  codigo: string;
  referencia: string;
  lat: number;
  lon: number;
  com_key: string;
  comuna: string;
  region: string;
  escala_lulc: string;
  area_eval_ha: number;
  bn_ini_ha: number;
  bn_fin_ha: number;
  pct_bn_ini: number;
  pct_bn_fin: number;
  delta_bn_pct: number;
  perdida_bn_pct: number;
  tasa_puyravaud_r: number | null;
  pct_pf_ini: number;
  pct_pf_fin: number;
  pct_matorral_fin: number;
  pct_agro_fin: number;
  pct_infra_fin: number;
  pct_otras_fin: number;
  pct_reemplazo_pf: number;
  umbral_30_bn: string;
  umbral_30_code?: 'BELOW_30' | 'ABOVE_30' | 'NO_DATA';
  vector_perdida_dom: string;
  fuego_pct_quemado: number | null;
  fuego_ha_quemada: number | null;
  fuego_freq_max: number | null;
  fuego_ultimo_anio: number | null;
  // Integración STRUCTURE opcional
  cluster_dom?: string;
  q_max?: number;
  estado_mezcla?: string;
  q_values?: number[];
}

export interface ClusterExposureRow {
  cluster: string;
  color: string;
  localidades_dom: string;
  n_localidades_dom: number;
  peso_ancestria: number;
  tasa_r_bn_pond: number;
  pct_bn_2024_pond: number;
  pct_plantaciones_pond: number;
  fuego_pct_quemado_pond: number | null;
}

export interface MapBiomasDiagnostic {
  modo: 'RASTER_30M' | 'COMUNAL_COL2' | 'HANSEN_GFC' | 'SIN_DATOS';
  legend_profile_id?: LegendProfileId;
  raster_source_label?: string;
  crs_warning?: string | null;
  fuego_disponible: boolean;
  anio_inicio: number;
  anio_fin: number;
  comunas_analizadas: string[];
  bn_tot_ini_ha: number;
  bn_tot_fin_ha: number;
  delta_bn_sp: number;
  r_bn_sp: number | null;
  pf_tot_ini_ha: number;
  pf_tot_fin_ha: number;
  n_loc_perdida_bn: number;
  n_loc_bajo_umbral30: number;
  subcriterio_b_b_iii: string;
  serie_anios: number[];
  serie_ha: {
    bn: number[];
    pf: number[];
    mat: number[];
    agro: number[];
    infra: number[];
    otras: number[];
  };
  transiciones_bn: {
    destino: string;
    ha: number;
    color: string;
  }[];
  localidades: LocalityThreatRow[];
  clusters_exposure: ClusterExposureRow[];
  /** Capas ráster RGBA decodificadas para MapLibre GL y Mapa Estático 12C */
  raster_preview?: {
    bounds: [number, number, number, number]; // [xmin, ymin, xmax, ymax]
    width: number;
    height: number;
    lulc_rgba: Uint8ClampedArray;
    amenazas_rgba: Uint8ClampedArray;
    fuego_rgba?: Uint8ClampedArray;
    loss_rgba?: Uint8ClampedArray;
    plantaciones_rgba?: Uint8ClampedArray;
    agro_urb_rgba?: Uint8ClampedArray;
    regional_scope?: 'species_regions' | 'all_centro_sur' | 'species_bbox';
    regiones_cubiertas?: string[];
    tiene_loss: boolean;
    tiene_fuego: boolean;
  };
}
