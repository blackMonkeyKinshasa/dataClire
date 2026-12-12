/**
 * Worker d'import, créé pour UN fichier puis détruit.
 *
 * Sécurité : SheetJS (`xlsx` 0.18.5, dernière version publiée sur npm) a deux failles
 * connues (pollution de prototype GHSA-4r6h-8v6p-xvw6, ReDoS GHSA-5pgg-2g8v-p4x9).
 * Le fichier est lu ici, dans un contexte séparé de l'application : une pollution de
 * prototype ne touche que ce worker, qui est terminé juste après ; un ReDoS est coupé
 * par le délai côté client sans geler l'interface. Seules des données (tableaux typés,
 * chaînes) ressortent.
 */
import { adoptLocale } from "@/lib/i18n";
import { inferCodebookFromTable } from "@/lib/engine/infer";
import { parseFileToTable, readMatrixFile } from "@/lib/engine/parse";
import { tableTransferables } from "@/lib/engine/table";
import { errorMessage, type ParseRequest, type WorkerScope } from "@/lib/engine/workers/protocol";

const scope = self as unknown as WorkerScope;

scope.onmessage = async (event: MessageEvent<ParseRequest>) => {
  const request = event.data;
  adoptLocale(request.locale);
  const started = performance.now();
  try {
    if (request.kind === "table") {
      const { table, totalRows } = await parseFileToTable(request.file, request.maxRows);
      const codebook = inferCodebookFromTable(table);
      scope.postMessage(
        { ok: true, kind: "table", table, totalRows, codebook, ms: performance.now() - started },
        tableTransferables(table),
      );
    } else {
      const { headers, body, totalRows } = await readMatrixFile(request.file, request.maxRows);
      scope.postMessage({ ok: true, kind: "matrix", headers, body, totalRows });
    }
  } catch (error) {
    scope.postMessage({ ok: false, error: errorMessage(error) });
  }
};
