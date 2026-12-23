import type {
  BiodiversityResult,
  ConsensusResult,
  EooAooResult,
  EvaluationScale,
  GeneticDiversitySummary,
  MapBiomasDiagnostic,
  OccurrenceSourceMode,
} from '../types/models';
import type { GbifCurationReport } from './gbif';
import type { LegendProfileId } from './legendProfiles';
import { downloadBlob } from './exportUtils';
import { slugifySpecies } from './speciesConfig';

export interface ReproducibilityManifestInput {
  species: string;
  scientificName: string;
  scale: EvaluationScale;
  uiLocale?: 'es' | 'en';
  parameters: {
    sourceMode?: OccurrenceSourceMode;
    countries?: string[];
    legendProfileId?: LegendProfileId;
    maxUncertaintyM: number;
    dropMissingUncertainty: boolean;
    filterOutliers: boolean;
    includeCsvInUicn: boolean;
    aooSteps: number;
    hexRadiusM: number;
    bufferRadiusM: number;
    maxFloraRecords: number;
    useCog30m: boolean;
    idwEnabled?: boolean;
    idwRadiusKm?: number;
    idwPower?: number;
    idwClipToEoo?: boolean;
  };
  gbifReport: GbifCurationReport | null;
  eooAoo: EooAooResult | null;
  biodiversity: BiodiversityResult | null;
  mapbiomas: MapBiomasDiagnostic | null;
  diversity?: GeneticDiversitySummary | null;
  consensus: ConsensusResult | null;
}

/**
 * Construye un manifiesto estructurado de reproducibilidad y proveniencia (esquema byc-repro-v1, principios FAIR).
 */
export function buildReproducibilityManifest(input: ReproducibilityManifestInput) {
  return {
    schema: 'byc-reproducibility-v1',
    software: {
      name: 'BYC-2026 Conservation & Landscape Genetics Platform',
      core_engine: 'byc-core (Rust/WebAssembly)',
      version: '2.0.0',
      repository: 'https://github.com/magdzraw/byc-2026',
      license: 'MIT',
      execution_mode: 'client-side browser WASM (zero server upload)',
    },
    generated_at_iso: new Date().toISOString(),
    environment: {
      user_agent: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
      hardware_concurrency: typeof navigator !== 'undefined' ? navigator.hardwareConcurrency ?? null : null,
    },
    analysis_scope: {
      species: input.species,
      scientific_name: input.scientificName,
      evaluation_scale: input.scale,
      ui_locale: input.uiLocale ?? 'es',
      parameters: input.parameters,
    },
    gbif_provenance: input.gbifReport
      ? {
          scientific_name: input.gbifReport.scientificName,
          taxon_key: input.gbifReport.taxonKey,
          queried_at_iso: input.gbifReport.queriedAtIso,
          countries: input.gbifReport.countries,
          query_urls: input.gbifReport.queryUrls,
          raw_downloaded: input.gbifReport.rawDownloaded,
          api_total: input.gbifReport.apiTotal,
          truncated_by_cap: input.gbifReport.truncatedByCap,
          curation_counts: {
            dropped_fossil: input.gbifReport.droppedFossil,
            dropped_cultivated: input.gbifReport.droppedCultivated,
            dropped_zero_equal: input.gbifReport.droppedZeroEqual,
            dropped_institutions_centroids: input.gbifReport.droppedInstitutions,
            dropped_uncertainty: input.gbifReport.droppedUncertainty,
            dropped_missing_uncertainty: input.gbifReport.droppedMissingUncertainty,
            dropped_envelope: input.gbifReport.droppedEnvelope,
            flagged_outliers_mad: input.gbifReport.flaggedOutliers,
            dropped_outliers_mad: input.gbifReport.droppedOutliers,
            valid_without_uncertainty: input.gbifReport.validNoUncertainty,
            final_unique_occurrences: input.gbifReport.finalUniqueCount,
          },
        }
      : null,
    iucn_criterion_b: input.eooAoo
      ? {
          projection: `LAEA equal-area centered at (${input.eooAoo.lat0}, ${input.eooAoo.lon0})`,
          n_points: input.eooAoo.n_points,
          eoo_raw_mcp_km2: input.eooAoo.eoo_raw_km2,
          eoo_iucn_v16_km2: input.eooAoo.eoo_iucn_km2,
          eoo_adjusted_to_aoo: input.eooAoo.eoo_adjusted_to_aoo,
          eoo_terrestrial_km2: input.eooAoo.eoo_terrestrial_km2,
          b1_category_iucn: input.eooAoo.b1_category_iucn,
          b1_category_regional: input.eooAoo.b1_category,
          aoo_2km_km2: input.eooAoo.aoo_2km_km2,
          aoo_2km_cells_optimized: input.eooAoo.aoo_2km_cells,
          aoo_2km_cells_fixed_origin: input.eooAoo.aoo_2km_fixed_cells,
          b2_category: input.eooAoo.b2_category,
          n_locations_est_10km: input.eooAoo.n_locations_est,
          n_subpopulations_est_rapoport: input.eooAoo.n_subpopulations_est,
          rapoport_radius_km: input.eooAoo.rapoport_radius_km,
          severe_frag_proxy_pct: input.eooAoo.severe_frag_proxy_pct,
          criterion_b_preliminary: input.eooAoo.criterion_b_preliminary,
        }
      : null,
    biodiversity_inventory: input.biodiversity
      ? {
          total_hexagons: input.biodiversity.total_hexagons,
          hexagons_with_data: input.biodiversity.hexagons_with_data,
          hexagons_reliable: input.biodiversity.hexagons_reliable,
          total_records_after_dedup: input.biodiversity.total_records,
          dedup_records_removed: input.biodiversity.dedup_records_removed,
          total_species: input.biodiversity.total_species,
          mean_shannon_h: input.biodiversity.mean_shannon,
          mean_hill_q1: input.biodiversity.mean_hill_q1,
          mean_hill_q2: input.biodiversity.mean_hill_q2,
          mean_pielou_j: input.biodiversity.mean_pielou,
          mean_simpson_1_d: input.biodiversity.mean_simpson,
          mean_chao_jost_coverage: input.biodiversity.mean_coverage,
        }
      : null,
    population_genetics: input.consensus
      ? {
          k_active: input.consensus.k,
          suggested_k_evanno: input.consensus.suggested_k,
          suggested_k_puechmaille_medmedk_05: input.consensus.suggested_k_puechmaille,
          k1_diagnostic: input.consensus.k1_diagnostic,
          total_replicates_at_k: input.consensus.total_reps_for_k,
          major_mode_replicates: input.consensus.major_mode_reps,
          n_modes_detected: input.consensus.n_modes,
          modes: input.consensus.modes,
          clumpp_similarity_major_mode: input.consensus.clumpp_similarity,
          gelman_rubin_rhat_lnl: input.consensus.rhat_active_k,
          mean_ess_lnl: input.consensus.mean_ess_active_k,
          evanno_table: input.consensus.evanno,
          puechmaille_table: input.consensus.puechmaille,
          diversity_summary: input.diversity
            ? {
                n_ind: input.diversity.n_ind,
                n_loci: input.diversity.n_loci,
                n_pops: input.diversity.n_pops,
                marker_type: input.diversity.marker_type,
                missing_pct: input.diversity.missing_pct,
                rarefaction_g_min: input.diversity.rarefaction_g_min,
                mean_na: input.diversity.mean_na,
                mean_ar: input.diversity.mean_ar,
                mean_ho: input.diversity.mean_ho,
                mean_he: input.diversity.mean_he,
                mean_fis: input.diversity.mean_fis,
                global_fst_weir_cockerham: input.diversity.global_fst_wc,
                global_gst_nei: input.diversity.global_fst,
              }
            : null,
        }
      : null,
    landscape_threats_mapbiomas: input.mapbiomas
      ? {
          mode: input.mapbiomas.modo,
          legend_profile_id: input.mapbiomas.legend_profile_id ?? null,
          raster_source_label: input.mapbiomas.raster_source_label ?? null,
          fire_available: input.mapbiomas.fuego_disponible,
          year_start: input.mapbiomas.anio_inicio,
          year_end: input.mapbiomas.anio_fin,
          native_forest_start_ha: input.mapbiomas.bn_tot_ini_ha,
          native_forest_end_ha: input.mapbiomas.bn_tot_fin_ha,
          delta_native_forest_pct: input.mapbiomas.delta_bn_sp,
          puyravaud_annual_rate_pct: input.mapbiomas.r_bn_sp,
          localities_below_30pct_threshold: input.mapbiomas.n_loc_bajo_umbral30,
          subcriterion_b_b_iii: input.mapbiomas.subcriterio_b_b_iii,
        }
      : null,
  };
}

/**
 * Genera archivo BibTeX automático con las referencias metodológicas de los módulos utilizados.
 */
export function buildReproducibilityBibtex(
  hasGenetics: boolean,
  hasMapbiomas: boolean,
  legendProfileId?: LegendProfileId
): string {
  const entries: string[] = [
    `@misc{iucn2024guidelines,
  author = {{IUCN Standards and Petitions Committee}},
  title = {Guidelines for Using the IUCN Red List Categories and Criteria. Version 16},
  year = {2024},
  url = {https://www.iucnredlist.org/documents/RedListGuidelines.pdf}
}`,
    `@article{dauby2017conr,
  author = {Dauby, Gilles and St{\\'e}vart, Tariq and Droissart, Vincent and Cosiaux, Ariane and Deblauwe, Vincent and Simo-Droissart, Murielle and Sosef, Marc S. M. and Lowry, Porter P. and Schatz, George E. and Gereau, Roy E. and Couvreur, Thomas L. P.},
  title = {ConR: An R package to assist large-scale multispecies preliminary conservation assessments using distribution data},
  journal = {Ecology and Evolution},
  year = {2017},
  volume = {7},
  number = {24},
  pages = {11292--11303},
  doi = {10.1002/ece3.3704}
}`,
    `@article{zizka2019coordinatecleaner,
  author = {Zizka, Alexander and Silvestro, Daniele and Andermann, Tobias and Azevedo, Josu{\\'e} and Duarte Ritter, Camila and Edler, Daniel and Farooq, Harith and Herdean, Andrei and Ariza, Mar{\\'i}a and Scharn, Ruud and Svanteson, Sten and Wengstr{\\"o}m, Niklas and Zizka, Vera and Antonelli, Alexandre},
  title = {CoordinateCleaner: Standardized cleaning of occurrence records from biological collection databases},
  journal = {Methods in Ecology and Evolution},
  year = {2019},
  volume = {10},
  number = {5},
  pages = {744--751},
  doi = {10.1111/2041-210X.13152}
}`,
    `@article{chao2012coverage,
  author = {Chao, Anne and Jost, Lou},
  title = {Coverage-based rarefaction and extrapolation: standardizing samples by completeness rather than size},
  journal = {Ecology},
  year = {2012},
  volume = {93},
  number = {12},
  pages = {2533--2547},
  doi = {10.1890/11-1952.1}
}`,
  ];

  if (hasGenetics) {
    entries.push(
      `@article{pritchard2000structure,
  author = {Pritchard, Jonathan K. and Stephens, Matthew and Donnelly, Peter},
  title = {Inference of population structure using multilocus genotype data},
  journal = {Genetics},
  year = {2000},
  volume = {155},
  number = {2},
  pages = {945--959},
  doi = {10.1093/genetics/155.2.945}
}`,
      `@article{falush2003correlated,
  author = {Falush, Daniel and Stephens, Matthew and Pritchard, Jonathan K.},
  title = {Inference of population structure using multilocus genotype data: linked loci and correlated allele frequencies},
  journal = {Genetics},
  year = {2003},
  volume = {164},
  number = {4},
  pages = {1567--1587},
  doi = {10.1093/genetics/164.4.1567}
}`,
      `@article{hubisz2009locprior,
  author = {Hubisz, Melissa J. and Falush, Daniel and Stephens, Matthew and Pritchard, Jonathan K.},
  title = {Inferring weak population structure with the assistance of sample group information},
  journal = {Molecular Ecology Resources},
  year = {2009},
  volume = {9},
  number = {5},
  pages = {1322--1332},
  doi = {10.1111/j.1755-0998.2009.02591.x}
}`,
      `@article{evanno2005deltak,
  author = {Evanno, Guillaume and Regnaut, S{\\'e}bastien and Goudet, J{\\'e}r{\\^o}me},
  title = {Detecting the number of clusters of individuals using the software STRUCTURE: a simulation study},
  journal = {Molecular Ecology},
  year = {2005},
  volume = {14},
  number = {8},
  pages = {2611--2620},
  doi = {10.1111/j.1365-294X.2005.02553.x}
}`,
      `@article{puechmaille2016k,
  author = {Puechmaille, S{\\'e}bastien J.},
  title = {The program structure does not reliably recover the correct population structure when sampling is uneven: subsampling and new estimators alleviate the problem},
  journal = {Molecular Ecology Resources},
  year = {2016},
  volume = {16},
  number = {3},
  pages = {608--627},
  doi = {10.1111/1755-0998.12512}
}`,
      `@article{janes2017k2,
  author = {Janes, Jasmine K. and Miller, Joshua M. and Dupuis, Julian R. and Malenfant, Ren{\\'e} M. and Gorrell, Jamieson C. and Cullingham, Catherine I. and Andrew, Rose L.},
  title = {The K = 2 conundrum},
  journal = {Molecular Ecology},
  year = {2017},
  volume = {26},
  number = {14},
  pages = {3594--3602},
  doi = {10.1111/mec.14187}
}`,
      `@article{weir1984fst,
  author = {Weir, Bruce S. and Cockerham, C. Clark},
  title = {Estimating F-statistics for the analysis of population structure},
  journal = {Evolution},
  year = {1984},
  volume = {38},
  number = {6},
  pages = {1358--1370},
  doi = {10.1111/j.1558-5646.1984.tb05657.x}
}`,
      `@article{elmousadik1996ar,
  author = {El Mousadik, Abdelhamid and Petit, R{\\'e}my J.},
  title = {High level of genetic differentiation for allelic richness among populations of the argan tree [Argania spinosa (L.) Skeels] endemic to Morocco},
  journal = {Theoretical and Applied Genetics},
  year = {1996},
  volume = {92},
  pages = {832--839},
  doi = {10.1007/BF00221895}
}`,
      `@article{behr2016pong,
  author = {Behr, Aaron A. and Liu, Katherine Z. and Liu-Fang, Gracie and Nakka, Priyanka and Ramachandran, Sohini},
  title = {pong: fast analysis and visualization of latent clusters in population genetic data},
  journal = {Bioinformatics},
  year = {2016},
  volume = {32},
  number = {18},
  pages = {2817--2823},
  doi = {10.1093/bioinformatics/btw327}
}`
    );
  }

  if (hasMapbiomas) {
    entries.push(
      `@article{puyravaud2003rate,
  author = {Puyravaud, Jean-Philippe},
  title = {Standardizing the calculation of the annual rate of deforestation},
  journal = {Forest Ecology and Management},
  year = {2003},
  volume = {177},
  number = {1--3},
  pages = {593--596},
  doi = {10.1016/S0378-1127(02)00335-3}
}`,
      `@article{andren1994threshold,
  author = {Andr{\\'e}n, Henrik},
  title = {Effects of habitat fragmentation on birds and mammals in landscapes with different proportions of suitable habitat: a review},
  journal = {Oikos},
  year = {1994},
  volume = {71},
  number = {3},
  pages = {355--366},
  doi = {10.2307/3545823}
}`
    );

    if (legendProfileId === 'hansen_gfc_30m') {
      entries.push(`@article{hansen2013gfc,
  author = {Hansen, Matthew C. and Potapov, Peter V. and Moore, Rebecca and Hancher, Matt and Turubanova, Svetlana A. and Tyukavina, Alexandra and Thau, David and Stehman, Stephen V. and Goetz, Scott J. and Loveland, Thomas R. and Kommareddy, Anil and Egorov, Alexey and Chini, Luigi and Justice, Christopher O. and Townshend, John R. G.},
  title = {High-Resolution Global Maps of 21st-Century Forest Cover Change},
  journal = {Science},
  year = {2013},
  volume = {342},
  number = {6160},
  pages = {850--853},
  doi = {10.1126/science.1244693}
}`);
    } else if (legendProfileId === 'esa_worldcover_10m') {
      entries.push(`@misc{zanaga2022worldcover,
  author = {Zanaga, Daniele and Van De Kerchove, Ruben and Daems, Dirk and De Keersmaecker, Wanda and Brockmann, Carsten and Kirches, Grit and Wevers, Jan and Cartus, Oliver and Santoro, Maurizio and Fritz, Steffen and Lesiv, Myroslava and Herold, Martin and Tsendbazar, Nandin-Erdene and Xu, Panpan and Ramoino, Fabrizio and Arino, Olivier},
  title = {ESA WorldCover 10 m 2021 v200},
  year = {2022},
  doi = {10.5281/zenodo.7254221}
}`);
    } else if (legendProfileId === 'mapbiomas_latam') {
      entries.push(`@article{souza2020mapbiomas,
  author = {Souza, Carlos M. and Shimbo, J{\\'u}lia Z. and Rosa, Marcos R. and Parente, Leandro L. and Alencar, Ane A. and Rudorff, Bernardo F. T. and Hasenack, Heinrich and Matsumoto, Marcelo and Ferreira, Laerte G. and Souza-Filho, Pedro W. M. and de Oliveira, S{\\'e}rgio W. and Rocha, Washington F. and Fonseca, Ant{\\^o}nio V. and Marques, Camila B. and Diniz, C{\\'e}sar G. and Costa, Diego and Monteiro, Dyeden and Rosa, Eduardo R. and V{\\'e}lez-Martin, Eduardo and Weber, Eliseu J. and Lenti, Felipe E. B. and Paternost, Fernando F. and Pareyn, Frans G. C. and Siqueira, Jo{\\~a}o V. and Viera, Jos{\\'e} L. and Neto, Luiz C. Ferreira and Saraiva, Marciano M. and Sales, Marcio H. and Salgado, Mois{\\'e}s P. G. and Vasconcelos, Rodrigo and Galano, Soltan and Mesquita, Vinicius V. and Azevedo, Tasso},
  title = {Reconstructing Three Decades of Land Use and Land Cover Changes in Brazilian Biomes with Landsat Archive and Earth Engine},
  journal = {Remote Sensing},
  year = {2020},
  volume = {12},
  number = {17},
  pages = {2735},
  doi = {10.3390/rs12172735}
}`);
    } else {
      entries.push(`@misc{mapbiomaschile2026,
  author = {{Proyecto MapBiomas Chile}},
  title = {Colecci{\\'o}n 2.0 de la Serie Anual de Mapas de Cobertura y Uso del Suelo de Chile (1999--2024) y Colecci{\\'o}n 1.0 MapBiomas Fuego Chile (2013--2025)},
  year = {2026},
  url = {https://chile.mapbiomas.org}
}`);
    }
  }

  return entries.join('\n\n') + '\n';
}

export function downloadReproducibilityJson(input: ReproducibilityManifestInput) {
  const manifest = buildReproducibilityManifest(input);
  const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json;charset=utf-8' });
  downloadBlob(blob, `manifiesto_reproducible_${slugifySpecies(input.species)}.json`);
}

export function downloadReproducibilityBibtex(
  species: string,
  hasGenetics: boolean,
  hasMapbiomas: boolean,
  legendProfileId?: LegendProfileId
) {
  const bib = buildReproducibilityBibtex(hasGenetics, hasMapbiomas, legendProfileId);
  const blob = new Blob([bib], { type: 'application/x-bibtex;charset=utf-8' });
  downloadBlob(blob, `referencias_metodologicas_${slugifySpecies(species)}.bib`);
}
