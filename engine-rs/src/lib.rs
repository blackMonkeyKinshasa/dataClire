//! Noyaux numériques DataClira, compilés en WebAssembly (`wasm32-unknown-unknown`).
//!
//! ABI volontairement minimale (pas de wasm-bindgen) : le JS alloue un tampon `f64`
//! dans la mémoire linéaire, y copie une colonne, appelle un noyau, relit le résultat.
//! Convention : `NaN` = valeur manquante (ignorée par tous les calculs).
//!
//! Quantiles : interpolation linéaire « type 7 », identique à R `quantile()` par défaut
//! et à `lib/engine/stats.ts` — les scripts R/Stata/Python générés donnent les mêmes bornes.

use std::alloc::{alloc, dealloc, Layout};

/// Alloue `len` f64 dans la mémoire linéaire (pointeur nul si `len == 0`).
#[no_mangle]
pub extern "C" fn alloc_f64(len: usize) -> *mut f64 {
    if len == 0 {
        return std::ptr::null_mut();
    }
    let layout = Layout::array::<f64>(len).expect("taille invalide");
    unsafe { alloc(layout) as *mut f64 }
}

/// Libère un tampon obtenu par [`alloc_f64`].
#[no_mangle]
pub extern "C" fn free_f64(ptr: *mut f64, len: usize) {
    if ptr.is_null() || len == 0 {
        return;
    }
    let layout = Layout::array::<f64>(len).expect("taille invalide");
    unsafe { dealloc(ptr as *mut u8, layout) }
}

/// Alloue `len` octets (masques de sortie).
#[no_mangle]
pub extern "C" fn alloc_u8(len: usize) -> *mut u8 {
    if len == 0 {
        return std::ptr::null_mut();
    }
    let layout = Layout::array::<u8>(len).expect("taille invalide");
    unsafe { alloc(layout) }
}

#[no_mangle]
pub extern "C" fn free_u8(ptr: *mut u8, len: usize) {
    if ptr.is_null() || len == 0 {
        return;
    }
    let layout = Layout::array::<u8>(len).expect("taille invalide");
    unsafe { dealloc(ptr, layout) }
}

fn quantile_sorted(sorted: &[f64], q: f64) -> f64 {
    let pos = (sorted.len() - 1) as f64 * q;
    let base = pos.floor() as usize;
    let rest = pos - base as f64;
    match sorted.get(base + 1) {
        Some(next) => sorted[base] + rest * (next - sorted[base]),
        None => sorted[base],
    }
}

/// Valeurs non manquantes, triées (tri non stable pdqsort, ordre total IEEE).
fn finite_sorted(values: &[f64]) -> Vec<f64> {
    let mut out: Vec<f64> = values.iter().copied().filter(|v| v.is_finite()).collect();
    out.sort_unstable_by(|a, b| a.total_cmp(b));
    out
}

/// Statistiques descriptives d'une colonne.
/// Écrit 8 valeurs dans `out` : n, moyenne, écart-type (n−1), min, Q1, médiane, Q3, max.
/// Les statistiques indéfinies valent NaN.
pub fn describe(values: &[f64]) -> [f64; 8] {
    let sorted = finite_sorted(values);
    let n = sorted.len();
    if n == 0 {
        return [0.0, f64::NAN, f64::NAN, f64::NAN, f64::NAN, f64::NAN, f64::NAN, f64::NAN];
    }
    // Moyenne / variance de Welford : stable numériquement sur de grands effectifs.
    let mut mean = 0.0;
    let mut m2 = 0.0;
    for (i, &x) in sorted.iter().enumerate() {
        let delta = x - mean;
        mean += delta / (i + 1) as f64;
        m2 += delta * (x - mean);
    }
    let sd = if n > 1 { (m2 / (n - 1) as f64).sqrt() } else { f64::NAN };
    [
        n as f64,
        mean,
        sd,
        sorted[0],
        quantile_sorted(&sorted, 0.25),
        quantile_sorted(&sorted, 0.5),
        quantile_sorted(&sorted, 0.75),
        sorted[n - 1],
    ]
}

/// Masque des valeurs aberrantes (1 = aberrante). Retourne le nombre de valeurs signalées.
/// `method` : 0 = barrières de Tukey (Q1 − k·IQR, Q3 + k·IQR), 1 = |z| > k.
pub fn outliers(values: &[f64], method: u32, k: f64, mask: &mut [u8]) -> u32 {
    mask.iter_mut().for_each(|m| *m = 0);
    let stats = describe(values);
    if stats[0] == 0.0 {
        return 0;
    }
    let (low, high) = if method == 0 {
        let iqr = stats[6] - stats[4];
        (stats[4] - k * iqr, stats[6] + k * iqr)
    } else {
        let (mean, sd) = (stats[1], stats[2]);
        if !sd.is_finite() || sd == 0.0 {
            return 0;
        }
        (mean - k * sd, mean + k * sd)
    };
    let mut count = 0;
    for (value, flag) in values.iter().zip(mask.iter_mut()) {
        if value.is_finite() && (*value < low || *value > high) {
            *flag = 1;
            count += 1;
        }
    }
    count
}

/// # Safety
/// `ptr` désigne `len` f64 et `out` 8 f64, alloués par ce module.
#[no_mangle]
pub unsafe extern "C" fn describe_f64(ptr: *const f64, len: usize, out: *mut f64) {
    let values = if len == 0 { &[][..] } else { std::slice::from_raw_parts(ptr, len) };
    let result = describe(values);
    std::slice::from_raw_parts_mut(out, 8).copy_from_slice(&result);
}

/// # Safety
/// `ptr` désigne `len` f64 et `mask` `len` octets, alloués par ce module.
#[no_mangle]
pub unsafe extern "C" fn outliers_f64(ptr: *const f64, len: usize, method: u32, k: f64, mask: *mut u8) -> u32 {
    if len == 0 {
        return 0;
    }
    let values = std::slice::from_raw_parts(ptr, len);
    let flags = std::slice::from_raw_parts_mut(mask, len);
    outliers(values, method, k, flags)
}

/// Tri croissant en place (NaN rejetés en fin). Retourne le nombre de valeurs finies.
///
/// # Safety
/// `ptr` désigne `len` f64 alloués par ce module.
#[no_mangle]
pub unsafe extern "C" fn sort_f64(ptr: *mut f64, len: usize) -> usize {
    if len == 0 {
        return 0;
    }
    let values = std::slice::from_raw_parts_mut(ptr, len);
    values.sort_unstable_by(|a, b| match (a.is_finite(), b.is_finite()) {
        (true, true) => a.total_cmp(b),
        (true, false) => std::cmp::Ordering::Less,
        (false, true) => std::cmp::Ordering::Greater,
        (false, false) => std::cmp::Ordering::Equal,
    });
    values.iter().take_while(|v| v.is_finite()).count()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn describe_matches_r_type7() {
        let values = [2.0, 4.0, 4.0, 4.0, 5.0, 5.0, 7.0, 9.0, f64::NAN];
        let d = describe(&values);
        assert_eq!(d[0], 8.0);
        assert!((d[1] - 5.0).abs() < 1e-12);
        assert!((d[2] - 2.138_089_935).abs() < 1e-6);
        assert_eq!(d[3], 2.0);
        assert_eq!(d[4], 4.0); // R : quantile(x, .25) = 4
        assert_eq!(d[5], 4.5);
        assert_eq!(d[6], 5.5); // R : quantile(x, .75) = 5.5
        assert_eq!(d[7], 9.0);
    }

    #[test]
    fn iqr_flags_obvious_outlier() {
        let values = [10.0, 11.0, 12.0, 13.0, 1000.0];
        let mut mask = [0u8; 5];
        assert_eq!(outliers(&values, 0, 1.5, &mut mask), 1);
        assert_eq!(mask, [0, 0, 0, 0, 1]);
    }

    #[test]
    fn empty_and_constant_columns() {
        assert_eq!(describe(&[])[0], 0.0);
        let mut mask = [0u8; 3];
        assert_eq!(outliers(&[1.0, 1.0, 1.0], 1, 3.0, &mut mask), 0);
    }
}
