/**
 * Sélection du moteur numérique : Rust/WASM si chargé, sinon JS (résultats identiques,
 * même définition des quantiles — type 7, comme R).
 *
 * Mesuré (engine-rs/bench) : statistiques descriptives et barrières d'aberrants
 * 25 à 45× plus rapides que le calcul JS sur objets ligne, ~5× plus rapides qu'un
 * calcul JS sur Float64Array.
 */
import { instantiateKernels, type WasmKernels } from "@/lib/engine/wasm-kernels";
import { getColumn, TAG_NUM, type ColumnarTable } from "@/lib/engine/table";
import type { DataRow } from "@/types";

export const WASM_URL = "/engine/dataclira_core.wasm";
/** En dessous, la copie vers la mémoire WASM coûte plus qu'elle ne rapporte. */
const MIN_WASM_SIZE = 512;

let backend: WasmKernels | null = null;
let loading: Promise<boolean> | null = null;

export function setNumericBackend(kernels: WasmKernels | null) {
  backend = kernels;
}

/** Noyaux WASM à utiliser pour `size` valeurs, ou `null` (repli JS). */
export function wasmFor(size: number): WasmKernels | null {
  return backend && size >= MIN_WASM_SIZE ? backend : null;
}

export function hasWasmBackend() {
  return backend !== null;
}

/** Colonne numérique contiguë (NaN = manquant / non numérique), depuis des lignes ou une table. */
export function numericColumn(source: DataRow[] | ColumnarTable, name: string): Float64Array {
  if (!Array.isArray(source)) {
    const out = new Float64Array(source.rowCount).fill(Number.NaN);
    const column = getColumn(source, name);
    if (!column?.nums) return out;
    const { tags, nums } = column;
    for (let i = 0; i < out.length; i += 1) {
      if (tags[i] === TAG_NUM && Number.isFinite(nums[i])) out[i] = nums[i];
    }
    return out;
  }
  const out = new Float64Array(source.length);
  for (let i = 0; i < source.length; i += 1) {
    const value = source[i][name];
    out[i] = typeof value === "number" && Number.isFinite(value) ? value : Number.NaN;
  }
  return out;
}

/**
 * Charge le module une seule fois (navigateur ou worker). Ne lève jamais :
 * en cas d'échec (CSP, réseau, navigateur sans WASM), le moteur reste en JS.
 */
export function loadWasmKernels(url: string | URL = WASM_URL): Promise<boolean> {
  if (backend) return Promise.resolve(true);
  if (loading) return loading;
  if (typeof WebAssembly === "undefined" || typeof fetch === "undefined") return Promise.resolve(false);
  loading = (async () => {
    try {
      const response = await fetch(url, { credentials: "same-origin" });
      if (!response.ok) return false;
      let kernels: WasmKernels;
      try {
        kernels = await instantiateKernels(response.clone());
      } catch {
        // Type MIME non `application/wasm` : instanciation depuis les octets.
        kernels = await instantiateKernels(await response.arrayBuffer());
      }
      backend = kernels;
      return true;
    } catch {
      return false;
    } finally {
      loading = null;
    }
  })();
  return loading;
}
