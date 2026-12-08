/**
 * Pont JS ↔ noyaux Rust/WASM (engine-rs/). ABI brute, sans wasm-bindgen.
 * Facultatif : si le module est absent ou refusé, l'appelant garde l'implémentation JS.
 */

export interface DescribeResult {
  n: number;
  mean: number | null;
  sd: number | null;
  min: number | null;
  q1: number | null;
  median: number | null;
  q3: number | null;
  max: number | null;
}

interface CoreExports {
  memory: WebAssembly.Memory;
  alloc_f64(len: number): number;
  free_f64(ptr: number, len: number): void;
  alloc_u8(len: number): number;
  free_u8(ptr: number, len: number): void;
  describe_f64(ptr: number, len: number, out: number): void;
  outliers_f64(ptr: number, len: number, method: number, k: number, mask: number): number;
}

export interface WasmKernels {
  describe(values: Float64Array): DescribeResult;
  /** method : "iqr" (k = coefficient de Tukey) ou "zscore" (k = seuil |z|). */
  outliers(values: Float64Array, method: "iqr" | "zscore", k: number): Uint8Array;
}

const nullable = (value: number) => (Number.isFinite(value) ? value : null);

export async function instantiateKernels(source: BufferSource | Response): Promise<WasmKernels> {
  const { instance } =
    source instanceof Response
      ? await WebAssembly.instantiateStreaming(source, {})
      : await WebAssembly.instantiate(source, {});
  const core = instance.exports as unknown as CoreExports;

  /** Copie `values` dans la mémoire WASM le temps d'un appel, puis libère. */
  function withBuffer<T>(values: Float64Array, run: (ptr: number) => T): T {
    const ptr = core.alloc_f64(values.length);
    try {
      new Float64Array(core.memory.buffer, ptr, values.length).set(values);
      return run(ptr);
    } finally {
      core.free_f64(ptr, values.length);
    }
  }

  return {
    describe(values) {
      const out = core.alloc_f64(8);
      try {
        withBuffer(values, (ptr) => core.describe_f64(ptr, values.length, out));
        // La mémoire a pu grandir pendant l'appel : relire le buffer courant.
        const r = new Float64Array(core.memory.buffer, out, 8);
        return {
          n: r[0],
          mean: nullable(r[1]),
          sd: nullable(r[2]),
          min: nullable(r[3]),
          q1: nullable(r[4]),
          median: nullable(r[5]),
          q3: nullable(r[6]),
          max: nullable(r[7]),
        };
      } finally {
        core.free_f64(out, 8);
      }
    },
    outliers(values, method, k) {
      const mask = core.alloc_u8(values.length);
      try {
        withBuffer(values, (ptr) =>
          core.outliers_f64(ptr, values.length, method === "iqr" ? 0 : 1, k, mask),
        );
        return new Uint8Array(core.memory.buffer, mask, values.length).slice();
      } finally {
        core.free_u8(mask, values.length);
      }
    },
  };
}
