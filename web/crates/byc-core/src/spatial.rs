use geo::{Area, BooleanOps, Contains, ConvexHull, Coord, LineString, MultiPoint, MultiPolygon, Point, Polygon};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

/// Radio autálico WGS84 (m) para proyección Lambert Azimuthal Equal-Area (LAEA)
const R_AUTHALIC: f64 = 6_371_007.181;

// ============================================================================
// PROYECCIONES: LAEA EQUAL-AREA Y UTM CHILE (EPSG:32718 / EPSG:32719)
// ============================================================================

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct LaeaProj {
    pub lat0_deg: f64,
    pub lon0_deg: f64,
    sin_lat0: f64,
    cos_lat0: f64,
    lon0_rad: f64,
}

impl LaeaProj {
    pub fn new(lat0_deg: f64, lon0_deg: f64) -> Self {
        let lat0_rad = lat0_deg.to_radians();
        Self {
            lat0_deg,
            lon0_deg,
            sin_lat0: lat0_rad.sin(),
            cos_lat0: lat0_rad.cos(),
            lon0_rad: lon0_deg.to_radians(),
        }
    }

    #[inline]
    pub fn forward(&self, lon_deg: f64, lat_deg: f64) -> (f64, f64) {
        let phi = lat_deg.to_radians();
        let dlam = lon_deg.to_radians() - self.lon0_rad;
        let sin_p = phi.sin();
        let cos_p = phi.cos();
        let cos_dl = dlam.cos();
        let denom = (1.0 + self.sin_lat0 * sin_p + self.cos_lat0 * cos_p * cos_dl).max(1e-12);
        let k = (2.0 / denom).sqrt();
        let x = R_AUTHALIC * k * cos_p * dlam.sin();
        let y = R_AUTHALIC * k * (self.cos_lat0 * sin_p - self.sin_lat0 * cos_p * cos_dl);
        (x, y)
    }

    #[inline]
    pub fn inverse(&self, x: f64, y: f64) -> (f64, f64) {
        let rho = (x * x + y * y).sqrt();
        if rho < 1e-9 {
            return (self.lon0_deg, self.lat0_deg);
        }
        let c = 2.0 * (rho / (2.0 * R_AUTHALIC)).clamp(-1.0, 1.0).asin();
        let sin_c = c.sin();
        let cos_c = c.cos();
        let phi = (cos_c * self.sin_lat0 + (y * sin_c * self.cos_lat0) / rho)
            .clamp(-1.0, 1.0)
            .asin();
        let lam = self.lon0_rad
            + (x * sin_c).atan2(rho * self.cos_lat0 * cos_c - y * self.sin_lat0 * sin_c);
        (lam.to_degrees(), phi.to_degrees())
    }
}

/// Proyección exacta WGS84 -> UTM global (hemisferio Norte EPSG:326xx o Sur EPSG:327xx).
pub fn wgs84_to_utm(lon_deg: f64, lat_deg: f64, zone: u32, is_south: bool) -> (f64, f64) {
    let a = 6378137.0_f64;
    let f = 1.0 / 298.257223563_f64;
    let e2 = f * (2.0 - f);
    let ep2 = e2 / (1.0 - e2);
    let k0 = 0.9996_f64;

    let z = zone.clamp(1, 60);
    let lon0 = ((z as f64) * 6.0 - 183.0).to_radians();
    let phi = lat_deg.to_radians();
    let lam = lon_deg.to_radians();

    let sin_p = phi.sin();
    let cos_p = phi.cos();
    let tan_p = phi.tan();
    let n = a / (1.0 - e2 * sin_p * sin_p).sqrt();
    let t = tan_p * tan_p;
    let c = ep2 * cos_p * cos_p;
    let aa = cos_p * (lam - lon0);

    let e4 = e2 * e2;
    let e6 = e4 * e2;
    let m = a
        * ((1.0 - e2 / 4.0 - 3.0 * e4 / 64.0 - 5.0 * e6 / 256.0) * phi
            - (3.0 * e2 / 8.0 + 3.0 * e4 / 32.0 + 45.0 * e6 / 1024.0) * (2.0 * phi).sin()
            + (15.0 * e4 / 256.0 + 45.0 * e6 / 1024.0) * (4.0 * phi).sin()
            - (35.0 * e6 / 3072.0) * (6.0 * phi).sin());

    let easting = 500_000.0
        + k0 * n
            * (aa
                + (1.0 - t + c) * aa.powi(3) / 6.0
                + (5.0 - 18.0 * t + t * t + 72.0 * c - 58.0 * ep2) * aa.powi(5) / 120.0);
    let false_northing = if is_south { 10_000_000.0 } else { 0.0 };
    let northing = false_northing
        + k0 * (m
            + n * tan_p
                * (aa * aa / 2.0
                    + (5.0 - t + 9.0 * c + 4.0 * c * c) * aa.powi(4) / 24.0
                    + (61.0 - 58.0 * t + t * t + 600.0 * c - 330.0 * ep2) * aa.powi(6) / 720.0));
    (easting, northing)
}

/// Retrocompatibilidad: proyección exacta WGS84 -> UTM Sur (EPSG:32718 / EPSG:32719).
pub fn wgs84_to_utm_south(lon_deg: f64, lat_deg: f64, zone: u32) -> (f64, f64) {
    wgs84_to_utm(lon_deg, lat_deg, zone, true)
}

// ============================================================================
// ESTRUCTURAS DE EOO, AOO Y BIODIVERSIDAD HEXAGONAL
// ============================================================================

#[derive(Debug, Clone, Deserialize)]
pub struct PointCoord {
    pub lon: f64,
    pub lat: f64,
}

#[derive(Debug, Clone, Deserialize)]
pub struct FloraOccurrence {
    pub lon: f64,
    pub lat: f64,
    pub species: String,
    #[serde(default)]
    pub event_date: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct EooAooResult {
    pub lat0: f64,
    pub lon0: f64,
    pub n_points: usize,
    pub eoo_raw_km2: f64,
    /// EOO oficial UICN v16 (MCP sin recorte, ajustado a >= AOO según Directrices UICN v16 sec. 4.9)
    pub eoo_iucn_km2: f64,
    pub eoo_adjusted_to_aoo: bool,
    pub eoo_terrestrial_km2: f64,
    pub b1_category: String,
    pub b1_category_iucn: String,
    /// Códigos neutros independientes del idioma ("CR" | "EN" | "VU" | "LC_ABOVE" | "NONE")
    pub b1_code: String,
    pub b1_iucn_code: String,
    pub aoo_2km_km2: f64,
    pub aoo_2km_cells: usize,
    pub aoo_2km_fixed_cells: usize,
    pub b2_category: String,
    pub b2_code: String,
    /// Estimación preliminar de localidades (subcriterio B1a/B2a, grilla deslizante 10x10 km estilo ConR)
    pub n_locations_est: usize,
    /// Estimación preliminar de subpoblaciones (componentes conexos con radio medio MST / Rapoport)
    pub n_subpopulations_est: usize,
    pub rapoport_radius_km: f64,
    /// Porcentaje de celdas AOO pertenecientes a subpoblaciones aisladas (proxy de fragmentación)
    pub severe_frag_proxy_pct: f64,
    /// Categoría preliminar combinada B1/B2 + a (requiere verificación experta de amenaza y subcriterio b/c)
    pub criterion_b_preliminary: String,
    /// Código neutro de categoría ("CR" | "EN" | "VU" | "NT" | "LC" | "NONE") y subcriterio ("B1a+B2a" | "B1a" | "B2a" | "ABOVE" | "NONE")
    pub criterion_b_cat: String,
    pub criterion_b_code: String,
    pub aoo_lit_km2: Option<f64>,
    pub aoo_lit_cells: Option<usize>,
    /// Polígonos en WGS84: Vec de polígonos, cada uno es Vec de anillos [[lon, lat], ...]
    pub eoo_raw_rings: Vec<Vec<[f64; 2]>>,
    pub eoo_terrestrial_polys: Vec<Vec<Vec<[f64; 2]>>>,
    /// Celdas AOO 2x2 km en WGS84 (cada celda es un anillo cerrado de 5 puntos)
    pub aoo_2km_squares: Vec<Vec<[f64; 2]>>,
    pub aoo_lit_squares: Vec<Vec<[f64; 2]>>,
}

#[derive(Debug, Clone, Serialize)]
pub struct HexCellStats {
    pub hex_id: usize,
    pub center_lon: f64,
    pub center_lat: f64,
    pub area_km2: f64,
    pub n_registros: usize,
    pub riqueza_s: usize,
    pub shannon_h: f64,
    pub hill_q1: f64,
    pub hill_q2: f64,
    pub pielou_j: f64,
    pub simpson_1_d: f64,
    pub cobertura_c: f64,
    pub confiable: bool,
    pub sp_dominante: String,
    pub ring_wgs84: Vec<[f64; 2]>,
}

#[derive(Debug, Clone, Serialize)]
pub struct BiodiversityResult {
    pub total_hexagons: usize,
    pub hexagons_with_data: usize,
    pub hexagons_reliable: usize,
    pub total_records: usize,
    pub dedup_records_removed: usize,
    pub total_species: usize,
    pub mean_shannon: f64,
    pub mean_hill_q1: f64,
    pub mean_hill_q2: f64,
    pub mean_pielou: f64,
    pub mean_simpson: f64,
    pub mean_coverage: f64,
    pub cells: Vec<HexCellStats>,
}

fn classify_b1(km2: f64) -> String {
    if km2 < 100.0 {
        "Umbral B1 de CR (<100 km²; requiere ≥2 subcriterios a/b/c)".to_string()
    } else if km2 < 5000.0 {
        "Umbral B1 de EN (<5.000 km²; requiere ≥2 subcriterios a/b/c)".to_string()
    } else if km2 < 20000.0 {
        "Umbral B1 de VU (<20.000 km²; requiere ≥2 subcriterios a/b/c)".to_string()
    } else {
        "Sobre umbral B1 de VU (≥20.000 km²)".to_string()
    }
}

fn classify_b2(km2: f64) -> String {
    if km2 < 10.0 {
        "Umbral B2 de CR (<10 km²; requiere ≥2 subcriterios a/b/c)".to_string()
    } else if km2 < 500.0 {
        "Umbral B2 de EN (<500 km²; requiere ≥2 subcriterios a/b/c)".to_string()
    } else if km2 < 2000.0 {
        "Umbral B2 de VU (<2.000 km²; requiere ≥2 subcriterios a/b/c)".to_string()
    } else {
        "Sobre umbral B2 de VU (≥2.000 km²)".to_string()
    }
}

fn classify_b1_code(km2: f64) -> String {
    if km2 < 100.0 {
        "CR".to_string()
    } else if km2 < 5000.0 {
        "EN".to_string()
    } else if km2 < 20000.0 {
        "VU".to_string()
    } else {
        "LC_ABOVE".to_string()
    }
}

fn classify_b2_code(km2: f64) -> String {
    if km2 < 10.0 {
        "CR".to_string()
    } else if km2 < 500.0 {
        "EN".to_string()
    } else if km2 < 2000.0 {
        "VU".to_string()
    } else {
        "LC_ABOVE".to_string()
    }
}

fn parse_multipolygon_to_laea(
    geojson_str: &str,
    proj: &LaeaProj,
    clip_bbox_wgs: Option<(f64, f64, f64, f64)>,
) -> Option<MultiPolygon<f64>> {
    let gj: geojson::GeoJson = geojson_str.parse().ok()?;
    let mut polys: Vec<Polygon<f64>> = Vec::new();

    fn ring_intersects_bbox(ring: &[Vec<f64>], bbox: (f64, f64, f64, f64)) -> bool {
        let (bx0, by0, bx1, by1) = bbox;
        let mut rmin_x = f64::INFINITY;
        let mut rmax_x = f64::NEG_INFINITY;
        let mut rmin_y = f64::INFINITY;
        let mut rmax_y = f64::NEG_INFINITY;
        for c in ring {
            if c.len() >= 2 {
                rmin_x = rmin_x.min(c[0]);
                rmax_x = rmax_x.max(c[0]);
                rmin_y = rmin_y.min(c[1]);
                rmax_y = rmax_y.max(c[1]);
            }
        }
        !(rmax_x < bx0 || rmin_x > bx1 || rmax_y < by0 || rmin_y > by1)
    }

    fn push_geom(
        geom: &geojson::Geometry,
        proj: &LaeaProj,
        clip_bbox: Option<(f64, f64, f64, f64)>,
        out: &mut Vec<Polygon<f64>>,
    ) {
        match &geom.value {
            geojson::Value::Polygon(rings) => {
                if let Some(poly) = rings_to_poly(rings, proj, clip_bbox) {
                    out.push(poly);
                }
            }
            geojson::Value::MultiPolygon(mp) => {
                for rings in mp {
                    if let Some(poly) = rings_to_poly(rings, proj, clip_bbox) {
                        out.push(poly);
                    }
                }
            }
            geojson::Value::GeometryCollection(gc) => {
                for g in gc {
                    push_geom(g, proj, clip_bbox, out);
                }
            }
            _ => {}
        }
    }

    fn rings_to_poly(
        rings: &[Vec<Vec<f64>>],
        proj: &LaeaProj,
        clip_bbox: Option<(f64, f64, f64, f64)>,
    ) -> Option<Polygon<f64>> {
        if rings.is_empty() {
            return None;
        }
        if let Some(bb) = clip_bbox {
            if !ring_intersects_bbox(&rings[0], bb) {
                return None;
            }
        }
        let conv = |r: &Vec<Vec<f64>>| -> LineString<f64> {
            let coords: Vec<Coord<f64>> = r
                .iter()
                .filter(|c| c.len() >= 2)
                .map(|c| {
                    let (x, y) = proj.forward(c[0], c[1]);
                    Coord { x, y }
                })
                .collect();
            LineString::new(coords)
        };
        let ext = conv(&rings[0]);
        if ext.0.len() < 4 {
            return None;
        }
        let ints: Vec<LineString<f64>> = rings.iter().skip(1).map(conv).filter(|ls| ls.0.len() >= 4).collect();
        Some(Polygon::new(ext, ints))
    }

    match gj {
        geojson::GeoJson::FeatureCollection(fc) => {
            for f in fc.features {
                if let Some(g) = f.geometry {
                    push_geom(&g, proj, clip_bbox_wgs, &mut polys);
                }
            }
        }
        geojson::GeoJson::Feature(f) => {
            if let Some(g) = f.geometry {
                push_geom(&g, proj, clip_bbox_wgs, &mut polys);
            }
        }
        geojson::GeoJson::Geometry(g) => push_geom(&g, proj, clip_bbox_wgs, &mut polys),
    }

    if polys.is_empty() {
        None
    } else {
        Some(MultiPolygon::new(polys))
    }
}

fn poly_to_wgs_rings(poly: &Polygon<f64>, proj: &LaeaProj) -> Vec<Vec<[f64; 2]>> {
    let mut rings = Vec::new();
    let ext: Vec<[f64; 2]> = poly
        .exterior()
        .0
        .iter()
        .map(|c| {
            let (lon, lat) = proj.inverse(c.x, c.y);
            [(lon * 1e5).round() / 1e5, (lat * 1e5).round() / 1e5]
        })
        .collect();
    rings.push(ext);
    for inter in poly.interiors() {
        let ir: Vec<[f64; 2]> = inter
            .0
            .iter()
            .map(|c| {
                let (lon, lat) = proj.inverse(c.x, c.y);
                [(lon * 1e5).round() / 1e5, (lat * 1e5).round() / 1e5]
            })
            .collect();
        rings.push(ir);
    }
    rings
}

fn optimize_aoo_grid(
    pts_ea: &[(f64, f64)],
    cell_m: f64,
    steps: usize,
    proj: &LaeaProj,
) -> (usize, usize, Vec<Vec<[f64; 2]>>) {
    if pts_ea.is_empty() {
        return (0, 0, vec![]);
    }
    let count_for_offset = |ox: f64, oy: f64| -> HashSet<(i64, i64)> {
        let mut s = HashSet::with_capacity(pts_ea.len());
        for &(x, y) in pts_ea {
            let ix = ((x - ox) / cell_m).floor() as i64;
            let iy = ((y - oy) / cell_m).floor() as i64;
            s.insert((ix, iy));
        }
        s
    };

    let fixed = count_for_offset(0.0, 0.0);
    let fixed_n = fixed.len();
    let mut best_set = fixed;
    let mut best_ox = 0.0f64;
    let mut best_oy = 0.0f64;

    let st = steps.max(1);
    for dx_i in 0..st {
        let ox = (dx_i as f64 / st as f64) * cell_m;
        for dy_i in 0..st {
            let oy = (dy_i as f64 / st as f64) * cell_m;
            let cur = count_for_offset(ox, oy);
            if cur.len() < best_set.len() {
                best_set = cur;
                best_ox = ox;
                best_oy = oy;
            }
        }
    }

    let mut squares = Vec::with_capacity(best_set.len());
    for (ix, iy) in &best_set {
        let x0 = (*ix as f64) * cell_m + best_ox;
        let y0 = (*iy as f64) * cell_m + best_oy;
        let x1 = x0 + cell_m;
        let y1 = y0 + cell_m;
        let corners = [(x0, y0), (x1, y0), (x1, y1), (x0, y1), (x0, y0)];
        let ring: Vec<[f64; 2]> = corners
            .iter()
            .map(|&(cx, cy)| {
                let (lon, lat) = proj.inverse(cx, cy);
                [(lon * 1e5).round() / 1e5, (lat * 1e5).round() / 1e5]
            })
            .collect();
        squares.push(ring);
    }
    (best_set.len(), fixed_n, squares)
}

/// Estima preliminarmente localidades definidas por grilla de amenaza (10x10 km estilo ConR, Dauby et al. 2017)
/// y subpoblaciones mediante radio circular de Rapoport (distancia media del árbol de expansión mínima MST).
fn estimate_locations_and_subpops(
    pts_ea: &[(f64, f64)],
    aoo_steps: usize,
    proj: &LaeaProj,
) -> (usize, usize, f64, f64) {
    if pts_ea.is_empty() {
        return (0, 0, 0.0, 0.0);
    }
    // 1. Proxy de localidades (grilla deslizante 10x10 km, estándar ConR)
    let (n_loc, _, _) = optimize_aoo_grid(pts_ea, 10_000.0, aoo_steps.clamp(1, 10), proj);

    // 2. Deduplicar puntos a ~100 m para MST y subpoblaciones
    let mut uniq_pts: Vec<(f64, f64)> = Vec::new();
    let mut seen_cell: HashSet<(i64, i64)> = HashSet::new();
    for &(x, y) in pts_ea {
        let key = ((x / 100.0).round() as i64, (y / 100.0).round() as i64);
        if seen_cell.insert(key) {
            uniq_pts.push((x, y));
        }
    }
    let m = uniq_pts.len();
    if m <= 1 {
        return (n_loc.max(1), 1, 0.0, 0.0);
    }

    // 3. Árbol de expansión mínima exacto (Prim O(m^2)) sobre coordenadas LAEA
    let mut in_tree = vec![false; m];
    let mut min_dist = vec![f64::INFINITY; m];
    min_dist[0] = 0.0;
    let mut mst_edges: Vec<f64> = Vec::with_capacity(m - 1);

    for step in 0..m {
        let mut u = usize::MAX;
        let mut best = f64::INFINITY;
        for i in 0..m {
            if !in_tree[i] && min_dist[i] < best {
                best = min_dist[i];
                u = i;
            }
        }
        if u == usize::MAX {
            break;
        }
        in_tree[u] = true;
        if step > 0 {
            mst_edges.push(best);
        }
        let (ux, uy) = uniq_pts[u];
        for v in 0..m {
            if !in_tree[v] {
                let d = ((ux - uniq_pts[v].0).powi(2) + (uy - uniq_pts[v].1).powi(2)).sqrt();
                if d < min_dist[v] {
                    min_dist[v] = d;
                }
            }
        }
    }

    let mean_mst_m = if mst_edges.is_empty() {
        0.0
    } else {
        mst_edges.iter().sum::<f64>() / mst_edges.len() as f64
    };
    // Radio de Rapoport (mínimo 2 km para corresponder con resolución AOO)
    let radius_m = mean_mst_m.max(2000.0);
    let r2 = radius_m * radius_m;

    // 4. Componentes conexos bajo radio circular de Rapoport (subpoblaciones estimadas)
    let mut visited = vec![false; m];
    let mut comp_sizes: Vec<usize> = Vec::new();
    let mut comp_aoo_cells: Vec<usize> = Vec::new();
    let mut stack: Vec<usize> = Vec::new();

    for start in 0..m {
        if visited[start] {
            continue;
        }
        visited[start] = true;
        stack.push(start);
        let mut cnt = 0usize;
        let mut cells_in_comp: HashSet<(i64, i64)> = HashSet::new();
        while let Some(u) = stack.pop() {
            cnt += 1;
            let (ux, uy) = uniq_pts[u];
            cells_in_comp.insert(((ux / 2000.0).floor() as i64, (uy / 2000.0).floor() as i64));
            for v in 0..m {
                if !visited[v] {
                    let dx = ux - uniq_pts[v].0;
                    let dy = uy - uniq_pts[v].1;
                    if dx * dx + dy * dy <= r2 {
                        visited[v] = true;
                        stack.push(v);
                    }
                }
            }
        }
        comp_sizes.push(cnt);
        comp_aoo_cells.push(cells_in_comp.len().max(1));
    }

    let n_subpops = comp_sizes.len();
    let tot_aoo_c: usize = comp_aoo_cells.iter().sum();
    let iso_aoo_c: usize = if n_subpops >= 2 {
        comp_aoo_cells.iter().copied().filter(|&c| c == 1).sum()
    } else {
        0
    };
    let frag_pct = if tot_aoo_c > 0 {
        ((iso_aoo_c as f64 / tot_aoo_c as f64) * 1000.0).round() / 10.0
    } else {
        0.0
    };

    (
        n_loc.max(1),
        n_subpops,
        (radius_m / 1000.0 * 100.0).round() / 100.0,
        frag_pct,
    )
}

fn classify_criterion_b_prelim(eoo_iucn_km2: f64, aoo_km2: f64, n_loc: usize) -> (String, String, String) {
    let b1_cr = eoo_iucn_km2 < 100.0;
    let b1_en = eoo_iucn_km2 < 5000.0;
    let b1_vu = eoo_iucn_km2 < 20000.0;
    let b2_cr = aoo_km2 < 10.0;
    let b2_en = aoo_km2 < 500.0;
    let b2_vu = aoo_km2 < 2000.0;

    if (b1_cr || b2_cr) && n_loc <= 1 {
        let code = match (b1_cr, b2_cr) {
            (true, true) => "B1a+B2a",
            (true, false) => "B1a",
            _ => "B2a",
        };
        (
            format!("CR preliminar ({code}; ~{n_loc} loc., requiere confirmar b/c)"),
            "CR".to_string(),
            code.to_string(),
        )
    } else if (b1_en || b2_en) && n_loc <= 5 {
        let code = match (b1_en, b2_en) {
            (true, true) => "B1a+B2a",
            (true, false) => "B1a",
            _ => "B2a",
        };
        (
            format!("EN preliminar ({code}; ~{n_loc} loc., requiere confirmar b/c)"),
            "EN".to_string(),
            code.to_string(),
        )
    } else if (b1_vu || b2_vu) && n_loc <= 10 {
        let code = match (b1_vu, b2_vu) {
            (true, true) => "B1a+B2a",
            (true, false) => "B1a",
            _ => "B2a",
        };
        (
            format!("VU preliminar ({code}; ~{n_loc} loc., requiere confirmar b/c)"),
            "VU".to_string(),
            code.to_string(),
        )
    } else if b1_vu || b2_vu {
        (
            format!("NT / potencial B ({n_loc} loc. estimadas > 10; verificar fragmentación y b)"),
            "NT".to_string(),
            "ABOVE".to_string(),
        )
    } else {
        (
            format!("LC preliminar (sobre umbrales B1/B2; ~{n_loc} loc. estimadas)"),
            "LC".to_string(),
            "ABOVE".to_string(),
        )
    }
}

pub fn compute_eoo_aoo(
    points: &[PointCoord],
    land_mask_geojson: Option<&str>,
    aoo_steps: usize,
    lit_grid_m: Option<f64>,
) -> EooAooResult {
    if points.is_empty() {
        return EooAooResult {
            lat0: 0.0,
            lon0: 0.0,
            n_points: 0,
            eoo_raw_km2: 0.0,
            eoo_iucn_km2: 0.0,
            eoo_adjusted_to_aoo: false,
            eoo_terrestrial_km2: 0.0,
            b1_category: "Sin registros".to_string(),
            b1_category_iucn: "Sin registros".to_string(),
            b1_code: "NONE".to_string(),
            b1_iucn_code: "NONE".to_string(),
            aoo_2km_km2: 0.0,
            aoo_2km_cells: 0,
            aoo_2km_fixed_cells: 0,
            b2_category: "Sin registros".to_string(),
            b2_code: "NONE".to_string(),
            n_locations_est: 0,
            n_subpopulations_est: 0,
            rapoport_radius_km: 0.0,
            severe_frag_proxy_pct: 0.0,
            criterion_b_preliminary: "Sin registros".to_string(),
            criterion_b_cat: "NONE".to_string(),
            criterion_b_code: "NONE".to_string(),
            aoo_lit_km2: None,
            aoo_lit_cells: None,
            eoo_raw_rings: vec![],
            eoo_terrestrial_polys: vec![],
            aoo_2km_squares: vec![],
            aoo_lit_squares: vec![],
        };
    }

    let lat0 = points.iter().map(|p| p.lat).sum::<f64>() / points.len() as f64;
    let lon0 = points.iter().map(|p| p.lon).sum::<f64>() / points.len() as f64;
    let proj = LaeaProj::new(lat0, lon0);

    // Bounding box WGS84 de las ocurrencias (margen 0.5 deg) para pre-filtrar polígonos de máscara mundial
    let mut min_lon = f64::INFINITY;
    let mut max_lon = f64::NEG_INFINITY;
    let mut min_lat = f64::INFINITY;
    let mut max_lat = f64::NEG_INFINITY;
    for p in points {
        min_lon = min_lon.min(p.lon);
        max_lon = max_lon.max(p.lon);
        min_lat = min_lat.min(p.lat);
        max_lat = max_lat.max(p.lat);
    }
    let clip_bbox = Some((min_lon - 0.5, min_lat - 0.5, max_lon + 0.5, max_lat + 0.5));

    let pts_ea: Vec<(f64, f64)> = points.iter().map(|p| proj.forward(p.lon, p.lat)).collect();
    let mp = MultiPoint::new(pts_ea.iter().map(|&(x, y)| Point::new(x, y)).collect());
    let hull: Polygon<f64> = mp.convex_hull();
    let eoo_raw_km2 = (hull.unsigned_area() / 1e6 * 100.0).round() / 100.0;
    let eoo_raw_rings = poly_to_wgs_rings(&hull, &proj);

    // Recorte terrestre con máscara de tierra (Chile o Natural Earth mundial) pre-filtrada por bbox
    let mut eoo_terr_km2 = eoo_raw_km2;
    let mut eoo_terr_polys: Vec<Vec<Vec<[f64; 2]>>> = vec![eoo_raw_rings.clone()];

    if let Some(mask_str) = land_mask_geojson {
        if let Some(land_mp) = parse_multipolygon_to_laea(mask_str, &proj, clip_bbox) {
            let hull_mp = MultiPolygon::new(vec![hull.clone()]);
            let clipped = hull_mp.intersection(&land_mp);
            let area_clip = clipped.unsigned_area() / 1e6;
            if area_clip > 0.01 {
                eoo_terr_km2 = (area_clip * 100.0).round() / 100.0;
                eoo_terr_polys = clipped
                    .0
                    .iter()
                    .filter(|p| p.unsigned_area() > 1e4)
                    .map(|p| poly_to_wgs_rings(p, &proj))
                    .collect();
            }
        }
    }

    let (aoo_2_cells, aoo_2_fixed, aoo_2_sq) = optimize_aoo_grid(&pts_ea, 2000.0, aoo_steps, &proj);
    let aoo_2_km2 = (aoo_2_cells as f64) * 4.0;

    let eoo_adjusted_to_aoo = eoo_raw_km2 < aoo_2_km2;
    let eoo_iucn_km2 = eoo_raw_km2.max(aoo_2_km2);
    let eoo_terr_adj = eoo_terr_km2.max(aoo_2_km2);

    let (n_loc_est, n_subpops_est, rap_km, frag_pct) =
        estimate_locations_and_subpops(&pts_ea, aoo_steps, &proj);
    let (crit_b_text, crit_b_cat, crit_b_code) =
        classify_criterion_b_prelim(eoo_iucn_km2, aoo_2_km2, n_loc_est);

    let (aoo_lit_km2, aoo_lit_cells, aoo_lit_sq) = if let Some(gm) = lit_grid_m {
        if gm > 0.0 {
            let (nc, _, sq) = optimize_aoo_grid(&pts_ea, gm, aoo_steps, &proj);
            let cell_km2 = (gm / 1000.0).powi(2);
            (Some(((nc as f64) * cell_km2 * 100.0).round() / 100.0), Some(nc), sq)
        } else {
            (None, None, vec![])
        }
    } else {
        (None, None, vec![])
    };

    EooAooResult {
        lat0: (lat0 * 1e4).round() / 1e4,
        lon0: (lon0 * 1e4).round() / 1e4,
        n_points: points.len(),
        eoo_raw_km2,
        eoo_iucn_km2,
        eoo_adjusted_to_aoo,
        eoo_terrestrial_km2: eoo_terr_adj,
        b1_category: classify_b1(eoo_terr_adj),
        b1_category_iucn: classify_b1(eoo_iucn_km2),
        b1_code: classify_b1_code(eoo_terr_adj),
        b1_iucn_code: classify_b1_code(eoo_iucn_km2),
        aoo_2km_km2: aoo_2_km2,
        aoo_2km_cells: aoo_2_cells,
        aoo_2km_fixed_cells: aoo_2_fixed,
        b2_category: classify_b2(aoo_2_km2),
        b2_code: classify_b2_code(aoo_2_km2),
        n_locations_est: n_loc_est,
        n_subpopulations_est: n_subpops_est,
        rapoport_radius_km: rap_km,
        severe_frag_proxy_pct: frag_pct,
        criterion_b_preliminary: crit_b_text,
        criterion_b_cat: crit_b_cat,
        criterion_b_code: crit_b_code,
        aoo_lit_km2,
        aoo_lit_cells,
        eoo_raw_rings,
        eoo_terrestrial_polys: eoo_terr_polys,
        aoo_2km_squares: aoo_2_sq,
        aoo_lit_squares: aoo_lit_sq,
    }
}

// ============================================================================
// MALLA HEXAGONAL DE BIODIVERSIDAD (SHANNON, PIELOU, SIMPSON, CHAO-JOST)
// ============================================================================

pub fn compute_biodiversity_hexagons(
    focal_points: &[PointCoord],
    flora: &[FloraOccurrence],
    hex_radius_m: f64,
    buffer_m: f64,
    n_min_reliable: usize,
) -> BiodiversityResult {
    if focal_points.is_empty() {
        return BiodiversityResult {
            total_hexagons: 0,
            hexagons_with_data: 0,
            hexagons_reliable: 0,
            total_records: 0,
            dedup_records_removed: 0,
            total_species: 0,
            mean_shannon: 0.0,
            mean_hill_q1: 0.0,
            mean_hill_q2: 0.0,
            mean_pielou: 0.0,
            mean_simpson: 0.0,
            mean_coverage: 0.0,
            cells: vec![],
        };
    }

    let lat0 = focal_points.iter().map(|p| p.lat).sum::<f64>() / focal_points.len() as f64;
    let lon0 = focal_points.iter().map(|p| p.lon).sum::<f64>() / focal_points.len() as f64;
    let proj = LaeaProj::new(lat0, lon0);

    let focal_ea: Vec<(f64, f64)> = focal_points.iter().map(|p| proj.forward(p.lon, p.lat)).collect();
    let r = hex_radius_m.max(500.0);
    let buf_r = buffer_m.max(r);
    let buf_r2 = (buf_r + r) * (buf_r + r);
    let area_km2 = (1.5 * 3.0_f64.sqrt() * r * r) / 1e6;

    // Bounding box de la malla hexagonal
    let mut xmin = f64::INFINITY;
    let mut xmax = f64::NEG_INFINITY;
    let mut ymin = f64::INFINITY;
    let mut ymax = f64::NEG_INFINITY;
    for &(x, y) in &focal_ea {
        xmin = xmin.min(x - buf_r - r);
        xmax = xmax.max(x + buf_r + r);
        ymin = ymin.min(y - buf_r - r);
        ymax = ymax.max(y + buf_r + r);
    }

    let dx = 1.5 * r;
    let dy = 3.0_f64.sqrt() * r;
    let nx = ((xmax - xmin) / dx).ceil() as i64 + 1;
    let ny = ((ymax - ymin) / dy).ceil() as i64 + 1;

    // Generar hexágonos planos que intersectan el buffer de las localidades/ocurrencias
    let mut hex_centers: Vec<(f64, f64)> = Vec::new();
    let mut hex_polys: Vec<Polygon<f64>> = Vec::new();

    for ix in 0..nx {
        let cx = xmin + ix as f64 * dx;
        let y_shift = if ix % 2 == 0 { 0.0 } else { 0.5 * dy };
        for iy in 0..ny {
            let cy = ymin + iy as f64 * dy + y_shift;
            let near = focal_ea
                .iter()
                .any(|&(fx, fy)| (cx - fx).powi(2) + (cy - fy).powi(2) <= buf_r2);
            if !near {
                continue;
            }
            let mut coords = Vec::with_capacity(7);
            for k in 0..6 {
                let ang = (k as f64) * std::f64::consts::PI / 3.0;
                coords.push(Coord {
                    x: cx + r * ang.cos(),
                    y: cy + r * ang.sin(),
                });
            }
            coords.push(coords[0]);
            hex_centers.push((cx, cy));
            hex_polys.push(Polygon::new(LineString::new(coords), vec![]));
        }
    }

    // Asignar registros de flora a su hexágono correspondiente (deduplicando ráfagas especie+fecha por hexágono)
    let mut hex_sp_counts: Vec<HashMap<String, usize>> = vec![HashMap::new(); hex_centers.len()];
    let mut hex_seen_events: Vec<HashSet<String>> = vec![HashSet::new(); hex_centers.len()];
    let mut global_species: HashSet<String> = HashSet::new();
    let mut total_records = 0usize;
    let mut dedup_records_removed = 0usize;

    for occ in flora {
        let (ox, oy) = proj.forward(occ.lon, occ.lat);
        let pt = Point::new(ox, oy);
        // Búsqueda rápida por distancia al centro (< r) seguida de contains exacto
        for (idx, &(cx, cy)) in hex_centers.iter().enumerate() {
            if (ox - cx).powi(2) + (oy - cy).powi(2) <= r * r + 1.0 && hex_polys[idx].contains(&pt) {
                if let Some(ref dt) = occ.event_date {
                    let ev_key = format!("{}|{}", occ.species, dt);
                    if !hex_seen_events[idx].insert(ev_key) {
                        dedup_records_removed += 1;
                        break;
                    }
                }
                *hex_sp_counts[idx].entry(occ.species.clone()).or_insert(0) += 1;
                global_species.insert(occ.species.clone());
                total_records += 1;
                break;
            }
        }
    }

    let mut cells = Vec::with_capacity(hex_centers.len());
    let mut sh_acc = 0.0;
    let mut hq1_acc = 0.0;
    let mut hq2_acc = 0.0;
    let mut pi_acc = 0.0;
    let mut si_acc = 0.0;
    let mut co_acc = 0.0;
    let mut n_data = 0usize;
    let mut n_rel = 0usize;

    for (idx, sp_map) in hex_sp_counts.iter().enumerate() {
        let n_reg: usize = sp_map.values().sum();
        let s = sp_map.len();
        let mut h = 0.0f64;
        let mut sum_p2 = 0.0f64;
        let mut f1 = 0usize;
        let mut f2 = 0usize;
        let mut dom_sp = String::from("—");
        let mut dom_n = 0usize;

        if n_reg > 0 {
            n_data += 1;
            let nf = n_reg as f64;
            for (sp_name, &cnt) in sp_map {
                let p = cnt as f64 / nf;
                h -= p * p.ln();
                sum_p2 += p * p;
                if cnt == 1 {
                    f1 += 1;
                } else if cnt == 2 {
                    f2 += 1;
                }
                if cnt > dom_n {
                    dom_n = cnt;
                    dom_sp = sp_name.clone();
                }
            }
        }
        let j = if s > 1 { h / (s as f64).ln() } else { 0.0 };
        let simpson = if n_reg > 0 { (1.0 - sum_p2).max(0.0) } else { 0.0 };
        let hill_q1 = if n_reg > 0 { h.exp() } else { 0.0 };
        let hill_q2 = if sum_p2 > 1e-12 { 1.0 / sum_p2 } else { 0.0 };
        // Cobertura muestral de Chao & Jost (2012)
        let cov = if n_reg > 1 {
            let nf = n_reg as f64;
            let f1f = f1 as f64;
            let f2f = f2 as f64;
            let num = (nf - 1.0) * f1f;
            let den = num + 2.0 * f2f;
            if den > 0.0 {
                (1.0 - (f1f / nf) * (num / den)).clamp(0.0, 1.0)
            } else {
                1.0
            }
        } else {
            0.0
        };

        let confiable = n_reg >= n_min_reliable;
        if confiable {
            n_rel += 1;
            sh_acc += h;
            hq1_acc += hill_q1;
            hq2_acc += hill_q2;
            pi_acc += j;
            si_acc += simpson;
            co_acc += cov;
        }

        let (clon, clat) = proj.inverse(hex_centers[idx].0, hex_centers[idx].1);
        let ring: Vec<[f64; 2]> = hex_polys[idx]
            .exterior()
            .0
            .iter()
            .map(|c| {
                let (lo, la) = proj.inverse(c.x, c.y);
                [(lo * 1e5).round() / 1e5, (la * 1e5).round() / 1e5]
            })
            .collect();

        cells.push(HexCellStats {
            hex_id: idx + 1,
            center_lon: (clon * 1e5).round() / 1e5,
            center_lat: (clat * 1e5).round() / 1e5,
            area_km2: (area_km2 * 100.0).round() / 100.0,
            n_registros: n_reg,
            riqueza_s: s,
            shannon_h: (h * 1000.0).round() / 1000.0,
            hill_q1: (hill_q1 * 100.0).round() / 100.0,
            hill_q2: (hill_q2 * 100.0).round() / 100.0,
            pielou_j: (j * 1000.0).round() / 1000.0,
            simpson_1_d: (simpson * 1000.0).round() / 1000.0,
            cobertura_c: (cov * 1000.0).round() / 1000.0,
            confiable,
            sp_dominante: dom_sp,
            ring_wgs84: ring,
        });
    }

    let inv_rel = if n_rel > 0 { 1.0 / n_rel as f64 } else { 0.0 };
    BiodiversityResult {
        total_hexagons: hex_centers.len(),
        hexagons_with_data: n_data,
        hexagons_reliable: n_rel,
        total_records,
        dedup_records_removed,
        total_species: global_species.len(),
        mean_shannon: ((sh_acc * inv_rel) * 1000.0).round() / 1000.0,
        mean_hill_q1: ((hq1_acc * inv_rel) * 100.0).round() / 100.0,
        mean_hill_q2: ((hq2_acc * inv_rel) * 100.0).round() / 100.0,
        mean_pielou: ((pi_acc * inv_rel) * 1000.0).round() / 1000.0,
        mean_simpson: ((si_acc * inv_rel) * 1000.0).round() / 1000.0,
        mean_coverage: ((co_acc * inv_rel) * 1000.0).round() / 1000.0,
        cells,
    }
}
