# Biodiversidad y Conservación Biológica (ByC 2026): Plataforma de Evaluación Espacial UICN/RCE, Biodiversidad, Genética del Paisaje y Amenazas Satelitales

[![Abrir Web App](https://img.shields.io/badge/Web_App-GitHub_Pages-0f766e?logo=github)](https://magdzraw.github.io/byc-2026/)
[![Open In Colab](https://colab.research.google.com/assets/colab-badge.svg)](https://colab.research.google.com/github/magdzraw/byc-2026/blob/main/notebooks/BYC_Dist_AOO_EOO.ipynb)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Rust/WASM](https://img.shields.io/badge/Core-Rust%20%2F%20WASM-b7410e.svg)](web/crates/byc-core)
[![Python 3.10+](https://img.shields.io/badge/Python-3.10%2B-blue.svg)](https://www.python.org/)

Plataforma abierta de análisis espacial para la conservación biológica, biodiversidad local, inferencia bayesiana de estructura genética poblacional y diagnóstico satelital multitemporal de amenazas de uso del suelo e incendios. Combina una **aplicación web estática impulsada por Rust/WebAssembly** (ejecución 100 % local en el navegador, sin servidores externos ni instalación previa) y un **cuaderno reproducible en Google Colab** interoperable con QGIS.

Desarrollada para las actividades prácticas y ayudantías de la asignatura **Biodiversidad y Conservación Biológica (2026)**, impartida en la **Facultad de Ciencias Forestales de la Universidad de Concepción (Chile)**, y diseñada con arquitectura desacoplada para evaluar tanto especies arbóreas chilenas como cualquier taxón a escala global.

* **Docente titular:** Dr. Rodrigo Hasbún Zaror
* **Ayudantía y desarrollo de software:** Mauricio Aguirre-Díaz ([@magdzraw](https://github.com/magdzraw))
* **Casos de estudio preconfigurados (Chile):** Alerce (*Fitzroya cupressoides*), Araucaria (*Araucaria araucana*), Lleuque (*Prumnopitys andina*), Queule (*Gomortega keule*) y Ruil (*Nothofagus alessandrii*), más soporte abierto para cualquier especie del mundo mediante *GBIF Backbone* o planillas CSV offline.

![Visor geoespacial interactivo de la aplicación web BYC-2026 con capas satelitales MapBiomas 30 m, contorno EOO y panel de localidad](assets/web_app_visor_geoespacial.png)

---

## Aplicación Web Interactiva (`web/`, Rust/WebAssembly en el navegador)

Accesible directamente en [`https://magdzraw.github.io/byc-2026/`](https://magdzraw.github.io/byc-2026/), cuenta con interfaz bilingüe (**Español / Inglés**), selector de modo oscuro y claro, y figuras científicas siempre renderizadas sobre fondo blanco de publicación:

1. **Alcance global y curaduría GBIF (estilo `CoordinateCleaner`):**
   * Permite seleccionar cualquiera de las 5 especies del curso o buscar cualquier taxón global en tiempo real vía *GBIF Backbone* (o cargar coordenadas propias en modo estricto CSV/TSV offline con encabezados Darwin Core).
   * Filtra registros fósiles, cultivados, coordenadas cero o iguales, centroides de países e instituciones/herbarios de referencia (`reference_centroids.json`), incertidumbre espacial configurable y valores atípicos geográficos ($5 \times \text{MAD}$), reportando posibles truncamientos de la API.
2. **Evaluación espacial Criterio B (UICN v16 y RCE Chile) en Rust/WASM:**
   * Calcula **EOO oficial UICN v16** (Polígono Convexo Mínimo sin recorte con regla $\text{EOO} \ge \text{AOO}$) y **EOO terrestre** en proyección equivalente LAEA centrada en el taxón, recortada con GADM v4.1 en modo RCE Chile o con máscaras globales **Natural Earth 1:50m** (`world_land_50m.geojson`) en modo UICN Global.
   * Calcula **AOO optimizado ($2 \times 2\text{ km}$)** mediante desplazamiento sistemático de origen (UICN v16 Sec. 4.10), grilla fina complementaria de literatura ($1 \times 1\text{ km}$ para *Queule* y *Ruil*), estimación preliminar de localidades ($10 \times 10\text{ km}$, estilo `ConR`) y subpoblaciones (radio medio MST / Rapoport).
3. **Biodiversidad local de flora acompañante (`Tracheophyta`):**
   * Malla hexagonal equivalente con consulta paginada a GBIF y deduplicación por evento (`species + date + rounded coordinates`).
   * Calcula riqueza observada ($S_{\text{obs}}$), **números de Hill ($q = 0, 1, 2$)**, Shannon-Wiener ($H'$), equitatividad de Pielou ($J'$), Gini-Simpson ($1 - D$), estimador Chao1 y cobertura de muestra de **Chao y Jost (2012)**.
4. **Motor Bayesiano de Estructura Genética Poblacional (`byc-core`, paralelo en *Web Workers*):**
   * Acepta matrices crudas en **GenAlEx (`.xlsx`, `.csv`)**, **STRUCTURE (`.str`, `.txt`, microsatélites SSR y SNPs `0`/`1`)**, **Genepop (`.gen`)**, **VCF (`.vcf`)** y archivos **`Results.zip`** ya corridos en STRUCTURE 2.3.x.
   * Estima diversidad genética por población ($N_a$, riqueza alélica rarefactada $A_R$ de El Mousadik y Petit 1996, $N_e, H_o, H_e, uH_e, F_{IS}$, alelos privados, pruebas de equilibrio Hardy-Weinberg y matriz pareada de **$F_{ST}$ insesgado $\hat{\theta}$ de Weir y Cockerham 1984** junto a $G_{ST}$ de Nei).
   * Ejecuta el **muestreador de Gibbs bayesiano** de mezcla genética (Pritchard et al., 2000; Falush et al., 2003 con prior $\text{Gamma}(0{,}04;\ 4{,}0)$ para $F_k$; modelo `LOCPRIOR` opcional de Hubisz et al., 2009) y un modo rápido EM.
   * Integra selección de $K$ mediante **Evanno ($\Delta K$)** (con tabla numérica completa, picos secundarios y aviso metodológico ante el sesgo jerárquico $K = 2$ de Janes et al., 2017), estimadores supervisados de **Puechmaille (2016)** (`MedMedK`, `MedMeanK`, `MaxMedK`, `MaxMeanK`) con diagnóstico explícito de panmixia ($K = 1$), métricas de convergencia **$\hat{R}$ de Gelman-Rubin y ESS**, detección de **modos mayores y menores** estilo `pong` (Behr et al., 2016) e **interpolación espacial exploratoria IDW** opcional (estilo `tess3r`) con doble enmascaramiento (contorno EOO y radio máximo).
5. **Diagnóstico satelital multitemporal y amenazas a 30 m (COG + LUT global):**
   * Lee únicamente los bloques necesarios mediante peticiones por rangos HTTP desde **Cloud Optimized GeoTIFFs (COG)** locales o remotos, alineados exactamente en proyección Web Mercator (`EPSG:3857`) sobre MapLibre GL.
   * Incorpora una tabla **LUT configurable de 256 bytes** en Rust/WASM con perfiles integrados para **MapBiomas Chile Col. 2.0 y Fuego Col. 1**, **MapBiomas LatAm**, **ESA WorldCover 10 m**, un pipeline continuo para **Hansen Global Forest Change 30 m** (`treecover2000` + `lossyear`) y un editor interactivo de leyendas personalizadas.
   * Evalúa la tasa anual compuesta de cambio de hábitat nativo $r$ (**Puyravaud, 2003**), el **umbral crítico de fragmentación del 30 %** (**Andrén, 1994**), la conversión directa a plantaciones forestales, la recurrencia de incendios y la exposición ponderada por unidad genética ($\bar{Q}$, **Moritz, 1994**).
6. **Exportación científica y reproducibilidad FAIR:**
   * Figuras editoriales multipanel exportables en **SVG vectorial** y **PNG a 300 dpi** (estructura genética `a + b + c`, paisaje 12A, vulnerabilidad y exposición genética 12B, y mapa cartográfico de amenazas 12C).
   * Exportación de **GeoPackage (`.gpkg`)** válido para QGIS proyectado automáticamente a la zona UTM global correspondiente (`EPSG:326xx`/`EPSG:327xx`), tablas `.csv`, **manifiesto reproducible JSON** y archivo de citas **BibTeX (`.bib`)** adaptado a los módulos utilizados.

### Figuras de ejemplo generadas por la plataforma (*Prumnopitys andina*, Lleuque)

![Figura compuesta de estructura genética de Lleuque (K = 5) con superficie exploratoria IDW, selección de K por Evanno y Puechmaille MedMedK, y ancestría individual Norte a Sur](assets/figura_structure_lleuque_K5_idw.png)

![Figura 12A: composición del paisaje 2024, trayectoria histórica 1999-2024 y transiciones desde bosque nativo en Lleuque](assets/ejemplo_mapbiomas_paisaje_lleuque.png)

![Figura 12B: estado del hábitat nativo, tasa anual de cambio y exposición ponderada por unidad genética STRUCTURE en Lleuque](assets/ejemplo_mapbiomas_riesgo_lleuque.png)

![Figura 12C: mapa cartográfico de cobertura 2024, pérdida histórica 1999-2024, recurrencia de incendios y contorno EOO en Lleuque](assets/ejemplo_mapa_amenazas_lleuque.png)

---

## Cuaderno Interactivo en Google Colab ([`BYC_Dist_AOO_EOO.ipynb`](notebooks/BYC_Dist_AOO_EOO.ipynb))

Diseñado como alternativa paso a paso en Python para estudiantes sin experiencia previa en programación ni Google Earth Engine, ejecutable en un clic en **Google Colab** e interoperable con **QGIS**:

1. **Curaduría automatizada de ocurrencias (GBIF API v1 y terreno):** resolución de sinónimos vía *GBIF Backbone* (`taxonKey`), filtros de calidad espacial e integración con localidades de muestreo (`Coordenadas_codigo.csv`).
2. **Criterios B1 (EOO) y B2 (AOO):** MCP en proyección equivalente LAEA recortado con GADM v4.1 (respaldo Natural Earth 1:10m), grilla obligatoria de $2 \times 2\text{ km}$ optimizada por origen y grilla complementaria de $1 \times 1\text{ km}$ para *Queule* y *Ruil*.
3. **Biodiversidad local de flora acompañante:** malla hexagonal equivalente ($r = 2500\text{ m}$) con riqueza, Shannon ($H'$), Pielou ($J'$), Gini-Simpson ($1 - D$), Chao1 y cobertura de muestra ($\hat{C}$).
4. **Módulo 11 (Espacialización de estructura genética `STRUCTURE`):** lectura directa de `Results.zip`, cálculo de Evanno ($\Delta K$), consenso CLUMPP por algoritmo húngaro, figura compuesta a 300 dpi (PNG/SVG), mapa interactivo Folium (`.html`) e interpolación IDW opcional.
5. **Módulo 12 (Amenazas MapBiomas Chile sin GEE):** modo comunal automático (1999–2024) y modo ráster a $30\text{ m}$ + MapBiomas Fuego Col. 1 (2013–2025) descargados automáticamente desde *GitHub Releases*, con síntesis `STRUCTURE` × MapBiomas, figuras a 300 dpi y exportación directa a GeoPackage `.gpkg` para QGIS.

---

## Estructura del repositorio

```text
byc-2026/
├── .github/workflows/
│   └── deploy-web.yml                                         # Tests Rust/JS, compilación WASM, COGs 30 m y despliegue GitHub Pages
├── web/
│   ├── crates/byc-core/                                       # Motor científico Rust/WASM (EOO/AOO, Hill, Gibbs MCMC, LUT 256B, Hansen)
│   ├── scripts/
│   │   ├── test_parsers.mjs                                   # Tests automatizados de parsers genéticos (GenAlEx, STRUCTURE, Genepop, VCF)
│   │   └── test_global_utils.mjs                              # Tests globales (LUT, hemisferios, Web Mercator, IDW, Darwin Core, Natural Earth)
│   ├── src/                                                   # Interfaz React + TypeScript + MapLibre GL + estudio cartográfico SVG 300 dpi
│   └── public/data/                                           # Cartografía Chile, Natural Earth global (50m/110m), centroides y ejemplos curso
├── notebooks/
│   ├── BYC_Dist_AOO_EOO.ipynb                                 # Cuaderno principal para estudiantes (Google Colab / Jupyter, sin GEE)
│   └── Preparar_Rasters_MapBiomas_GEE.ipynb                   # Cuaderno auxiliar docente para preparar paquetes 30 m desde GEE
├── scripts/
│   ├── descargar_mapbiomas_gee.py                             # Descarga automatizada por tiles y mosaico 30 m por especie desde GEE
│   ├── descargar_amenazas_regionales_gee.py                   # Mosaico regional continuo de amenazas y fuego (Centro-Sur de Chile)
│   ├── generar_mascaras_globales.py                           # Generador sin dependencias de capas globales Natural Earth y centroides
│   └── preparar_datos_web.py                                  # Generación de capas vectoriales, tablas y Cloud Optimized GeoTIFFs (COG)
├── data/
│   ├── Coordenadas_codigo.csv                                 # Localidades de referencia y códigos cortos (5 especies del curso)
│   ├── Results_lleuque.zip                                    # Salidas reales de STRUCTURE 2.3.4 para Lleuque (K = 1..8, 24 corridas)
│   ├── ejemplos/                                              # Matrices GenAlEx (.xlsx) de ejemplo para las 5 especies del curso
│   ├── gadm41_CHL_3.json.zip                                  # Límites administrativos comunales y regionales de Chile (GADM v4.1)
│   ├── mapbiomas_chile_col2_cobertura_comunal_1999_2024.csv.gz   # Cobertura anual oficial MapBiomas Chile Col. 2.0 (CC BY 4.0)
│   └── mapbiomas_chile_col2_transicion_comunal_1999_2024.csv.gz  # Transiciones comunales MapBiomas Chile Col. 2.0 (CC BY 4.0)
├── assets/
│   ├── web_app_visor_geoespacial.png
│   ├── figura_structure_lleuque_K5_idw.png
│   ├── ejemplo_mapbiomas_paisaje_lleuque.png
│   ├── ejemplo_mapbiomas_riesgo_lleuque.png
│   └── ejemplo_mapa_amenazas_lleuque.png
├── requirements.txt                                           # Dependencias Python del cuaderno Colab y scripts auxiliares
├── CITATION.cff                                               # Metadatos estándar de citación académica
├── LICENSE                                                    # Licencia MIT
└── README.md
```

---

## Inicio rápido

### Opción A: Aplicación Web (sin instalación)

1. Abre [`https://magdzraw.github.io/byc-2026/`](https://magdzraw.github.io/byc-2026/) en cualquier navegador moderno.
2. Selecciona una especie del curso en el panel izquierdo o pulsa el botón global **+** (icono de globo en la barra lateral) para buscar cualquier taxón del mundo en GBIF o cargar un CSV propio.
3. Explora el mapa interactivo, el resumen UICN/RCE y flora, el módulo de **Inferencia Bayesiana** (con datos GenAlEx de ejemplo para las 5 especies o archivos propios y opción de interpolación IDW) y el panel de **Amenazas y Cobertura Satelital**.
4. Descarga figuras editoriales en PNG 300 dpi / SVG, un GeoPackage `.gpkg` listo para QGIS, y el manifiesto JSON + citas BibTeX desde la pestaña **Metodología**.

### Opción B: Cuaderno en Google Colab

1. Haz clic en el botón **Open in Colab** al inicio de este documento.
2. En la **Sección 2**, selecciona la especie (`Alerce`, `Araucaria`, `Lleuque`, `Queule` o `Ruil`) y la escala (`RCE_CHILE` o `UICN_GLOBAL`).
3. *(Opcional)* En la **Sección 11.1**, activa `ACTIVAR_MODULO_STRUCTURE` y sube un archivo `.zip` de `Results/` (si no subes archivos, el cuaderno usa automáticamente el ejemplo de este repositorio).
4. En la **Sección 12.1**, el diagnóstico de **MapBiomas Chile Col. 2.0 (1999–2024)** y los paquetes a $30\text{ m}$ + **MapBiomas Fuego Col. 1 (2013–2025)** se activan automáticamente desde *GitHub Releases*.
5. Ejecuta **Entorno de ejecución → Ejecutar todo** y descarga los archivos `.gpkg`, `.html`, `.csv`, `.png` y `.svg` generados.

### Desarrollo local y pruebas

```bash
# 1. Ejecutar suite de validación científica en Rust (12 pruebas de integración)
cd web/crates/byc-core && cargo test --release

# 2. Compilar motor WebAssembly y ejecutar pruebas unitarias TypeScript/JS
cd ../.. && npm run wasm:build
npm ci && node scripts/test_parsers.mjs && node scripts/test_global_utils.mjs

# 3. Iniciar servidor de desarrollo local
npm run dev
```

---

## Referencias principales

* **Andrén, H. (1994).** Effects of habitat fragmentation on birds and mammals in landscapes with different proportions of suitable habitat: a review. *Oikos*, 71(3), 355–366. https://doi.org/10.2307/3545823
* **Behr, A. A., Liu, K. Z., Liu-Fang, G., Nakka, P., & Ramachandran, S. (2016).** pong: fast analysis and visualization of latent clusters in population genetic data. *Bioinformatics*, 32(18), 2817–2823. https://doi.org/10.1093/bioinformatics/btw327
* **Bowman, D. M. J. S., Moreira-Muñoz, A., Kolden, C. A., Chávez, R. O., Muñoz, A. A., Salinas, F., ... & Johnston, F. H. (2019).** Human–environmental drivers and impacts of the globally extreme 2017 Chilean fires. *Ambio*, 48(4), 350–362. https://doi.org/10.1007/s13280-018-1084-1
* **Chao, A., & Jost, L. (2012).** Coverage-based rarefaction and extrapolation: standardizing samples by completeness rather than size. *Ecology*, 93(12), 2533–2547. https://doi.org/10.1890/11-1952.1
* **Dauby, G., Stévart, T., Droissart, V., Cosiaux, A., Deblauwe, V., Simo-Droissart, M., ... & Couvreur, T. L. P. (2017).** ConR: An R package to assist large-scale multispecies preliminary conservation assessments using distribution data. *Ecology and Evolution*, 7(24), 11292–11303. https://doi.org/10.1002/ece3.3704
* **Echeverría, C., Coomes, D., Salas, J., Rey-Benayas, J. M., Lara, A., & Newton, A. C. (2006).** Rapid deforestation and fragmentation of Chilean Temperate Forests. *Biological Conservation*, 130(4), 481–494. https://doi.org/10.1016/j.biocon.2006.01.017
* **El Mousadik, A., & Petit, R. J. (1996).** High level of genetic differentiation for allelic richness among populations of the argan tree [*Argania spinosa* (L.) Skeels] endemic to Morocco. *Theoretical and Applied Genetics*, 92, 832–839. https://doi.org/10.1007/BF00221895
* **Evanno, G., Regnaut, S., & Goudet, J. (2005).** Detecting the number of clusters of individuals using the software STRUCTURE: a simulation study. *Molecular Ecology*, 14(8), 2611–2620. https://doi.org/10.1111/j.1365-294X.2005.02553.x
* **Fahrig, L. (2003).** Effects of habitat fragmentation on biodiversity. *Annual Review of Ecology, Evolution, and Systematics*, 34, 487–515. https://doi.org/10.1146/annurev.ecolsys.34.011802.132419
* **Falush, D., Stephens, M., & Pritchard, J. K. (2003).** Inference of population structure using multilocus genotype data: linked loci and correlated allele frequencies. *Genetics*, 164(4), 1567–1587. https://doi.org/10.1093/genetics/164.4.1567
* **Hansen, M. C., Potapov, P. V., Moore, R., Hancher, M., Turubanova, S. A., Tyukavina, A., ... & Townshend, J. R. G. (2013).** High-Resolution Global Maps of 21st-Century Forest Cover Change. *Science*, 342(6160), 850–853. https://doi.org/10.1126/science.1244693
* **Heilmayr, R., Echeverría, C., & Lambin, É. F. (2020).** Impacts of Chilean forest subsidies on forest cover, carbon and biodiversity. *Nature Sustainability*, 3, 701–709. https://doi.org/10.1038/s41893-020-0547-0
* **Hubisz, M. J., Falush, D., Stephens, M., & Pritchard, J. K. (2009).** Inferring weak population structure with the assistance of sample group information. *Molecular Ecology Resources*, 9(5), 1322–1332. https://doi.org/10.1111/j.1755-0998.2009.02591.x
* **IUCN Standards and Petitions Committee (2024).** *Guidelines for Using the IUCN Red List Categories and Criteria*. Version 16.
* **IUCN (2012).** *Guidelines for Application of IUCN Red List Criteria at Regional and National Levels*. Version 4.0.
* **Janes, J. K., Miller, J. M., Dupuis, J. R., Malenfant, R. M., Gorrell, J. C., Cullingham, C. I., & Andrew, R. L. (2017).** The K = 2 conundrum. *Molecular Ecology*, 26(14), 3594–3602. https://doi.org/10.1111/mec.14187
* **MapBiomas Chile (2026).** *Proyecto MapBiomas Chile: Colección 2.0 de la Serie Anual de Mapas de Cobertura y Uso del Suelo de Chile (1999–2024) y Colección 1.0 de MapBiomas Fuego Chile (2013–2025)*. Datos de acceso abierto (CC BY 4.0). https://chile.mapbiomas.org/
* **Miranda, A., Altamirano, A., Cayuela, L., Lara, A., & González, M. (2017).** Native forest loss in the Chilean biodiversity hotspot: revealing the evidence. *Regional Environmental Change*, 17, 285–297. https://doi.org/10.1007/s10113-016-1010-7
* **MMA, Ministerio del Medio Ambiente de Chile (2011).** D.S. N° 29/2011: *Reglamento para la Clasificación de Especies Silvestres (RCE)*.
* **MMA (2020).** D.S. N° 42/2020: *Plan RECOGE del Ruil (Nothofagus alessandrii)*.
* **MMA, FAO y GEF (2022).** *Plan RECOGE del Queule (Gomortega keule)* (pp. 5–7; LEP-UdeC, 2019).
* **Moritz, C. (1994).** Defining 'Evolutionarily Significant Units' for conservation. *Trends in Ecology & Evolution*, 9(10), 373–375. https://doi.org/10.1016/0169-5347(94)90057-4
* **Pereira, A. G., Ferreira, M. F. S., da Silveira, T. C., Soler-Guilhen, J. H., Canal, G. B., Alves, L. B., de Almeida, F. A. N., Gaiotto, F. A., & Ferreira, A. (2022).** Patterns of genetic diversity and structure of a threatened palm species (*Euterpe edulis* Arecaceae) from the Brazilian Atlantic Forest. *Heredity*, 129, 161–168. https://doi.org/10.1038/s41437-022-00549-7 *(inspiración y referencia del diseño visual multipanel A + B + C)*.
* **Pritchard, J. K., Stephens, M., & Donnelly, P. (2000).** Inference of population structure using multilocus genotype data. *Genetics*, 155(2), 945–959. https://doi.org/10.1093/genetics/155.2.945
* **Puechmaille, S. J. (2016).** The program structure does not reliably recover the correct population structure when sampling is uneven: subsampling and new estimators alleviate the problem. *Molecular Ecology Resources*, 16(3), 608–627. https://doi.org/10.1111/1755-0998.12512
* **Puyravaud, J.-P. (2003).** Standardizing the calculation of the annual rate of deforestation. *Forest Ecology and Management*, 177(1–3), 593–596. https://doi.org/10.1016/S0378-1127(02)00335-3
* **Souza, C. M., Shimbo, J. Z., Rosa, M. R., Parente, L. L., Alencar, A. A., Rudorff, B. F. T., ... & Azevedo, T. (2020).** Reconstructing Three Decades of Land Use and Land Cover Changes in Brazilian Biomes with Landsat Archive and Earth Engine. *Remote Sensing*, 12(17), 2735. https://doi.org/10.3390/rs12172735
* **Weir, B. S., & Cockerham, C. C. (1984).** Estimating F-statistics for the analysis of population structure. *Evolution*, 38(6), 1358–1370. https://doi.org/10.1111/j.1558-5646.1984.tb05657.x
* **Zanaga, D., Van De Kerchove, R., Daems, D., De Keersmaecker, W., Brockmann, C., Kirches, G., ... & Arino, O. (2022).** *ESA WorldCover 10 m 2021 v200*. Zenodo. https://doi.org/10.5281/zenodo.7254221
* **Zizka, A., Silvestro, D., Andermann, T., Azevedo, J., Duarte Ritter, C., Edler, D., ... & Antonelli, A. (2019).** CoordinateCleaner: Standardized cleaning of occurrence records from biological collection databases. *Methods in Ecology and Evolution*, 10(5), 744–751. https://doi.org/10.1111/2041-210X.13152
