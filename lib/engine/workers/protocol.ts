import type { PipelineInputs } from "@/lib/engine/wrangle";
import type { CleanData } from "@/lib/engine/result";
import type { ColumnarTable } from "@/lib/engine/table";
import type { Locale } from "@/lib/i18n";
import type { CodebookVariable } from "@/types";

/** Messages échangés avec les workers (données uniquement, aucune fonction). */
export type ParseRequest =
  | { kind: "table"; file: File; maxRows: number; locale?: Locale }
  | { kind: "matrix"; file: File; maxRows: number; locale?: Locale };

export type ParseResponse =
  | {
      ok: true;
      kind: "table";
      table: ColumnarTable;
      totalRows: number;
      codebook: CodebookVariable[];
      ms: number;
    }
  | { ok: true; kind: "matrix"; headers: unknown[]; body: unknown[][]; totalRows: number }
  | { ok: false; error: string };

export interface PipelineRequest {
  jobId: number;
  table: ColumnarTable;
  inputs: PipelineInputs;
  /** Langue des messages d'anomalie produits par le worker. */
  locale?: Locale;
}

export type PipelineResponse =
  | { jobId: number; ok: true; clean: CleanData; ms: number }
  | { jobId: number; ok: false; error: string };

/** Contexte minimal d'un worker dédié (évite d'activer la lib TypeScript `webworker`). */
export interface WorkerScope {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent) => void) | null;
}

export function errorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : "Erreur inconnue";
}
