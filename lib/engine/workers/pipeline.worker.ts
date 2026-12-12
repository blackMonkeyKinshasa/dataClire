/**
 * Worker du pipeline de nettoyage : le calcul (plusieurs secondes sur un gros fichier)
 * ne bloque plus l'interface. Sans état : chaque message apporte la table et les règles,
 * le worker ne garde aucune copie des données entre deux calculs.
 */
import { adoptLocale } from "@/lib/i18n";
import { loadWasmKernels } from "@/lib/engine/kernels";
import { cleanFromRows, cleanTransferables } from "@/lib/engine/result";
import { applyPipelineToTable } from "@/lib/engine/wrangle";
import {
  errorMessage,
  type PipelineRequest,
  type WorkerScope,
} from "@/lib/engine/workers/protocol";

const scope = self as unknown as WorkerScope;
/** Noyaux Rust/WASM chargés une fois par worker ; en cas d'échec le calcul reste en JS. */
const wasmReady = loadWasmKernels();

scope.onmessage = async (event: MessageEvent<PipelineRequest>) => {
  await wasmReady;
  const { jobId, table, inputs, locale } = event.data;
  adoptLocale(locale);
  const started = performance.now();
  try {
    // Les objets ligne ne vivent que le temps du calcul, dans ce worker : le résultat
    // repart en colonnes, transféré sans copie (buffers détachés de ce côté).
    const clean = cleanFromRows(applyPipelineToTable(table, inputs));
    scope.postMessage({ jobId, ok: true, clean, ms: performance.now() - started }, cleanTransferables(clean));
  } catch (error) {
    scope.postMessage({ jobId, ok: false, error: errorMessage(error) });
  }
};
