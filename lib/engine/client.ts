/**
 * Côté interface : pilotage des workers du moteur local.
 *
 * - Import : un worker jetable par fichier (isolation SheetJS, délai maximal).
 * - Pipeline : un worker partagé, une file « dernière demande gagnante » par projet.
 *   Une demande plus récente pour le même projet interrompt le calcul en cours
 *   (le worker est recréé) : on ne calcule jamais un état déjà obsolète.
 *
 * Repli : sans Web Worker (tests Node, navigateur très ancien), même code en synchrone.
 */
import { getLocale, tr } from "@/lib/i18n";
import { inferCodebookFromTable } from "@/lib/engine/infer";
import { cleanFromRows, type CleanData } from "@/lib/engine/result";
import { parseFileToTable, readMatrixFile, type MatrixRead } from "@/lib/engine/parse";
import type { ColumnarTable } from "@/lib/engine/table";
import { applyPipelineToTable, type PipelineInputs } from "@/lib/engine/wrangle";
import type {
  ParseRequest,
  ParseResponse,
  PipelineRequest,
  PipelineResponse,
} from "@/lib/engine/workers/protocol";
import type { CodebookVariable } from "@/types";

const PARSE_TIMEOUT_MS = 180_000;

export function canUseWorkers() {
  return typeof window !== "undefined" && typeof Worker !== "undefined";
}

function createParseWorker() {
  return new Worker(new URL("./workers/parse.worker.ts", import.meta.url), {
    type: "module",
    name: "dataclira-import",
  });
}

function runParseWorker(request: ParseRequest): Promise<Extract<ParseResponse, { ok: true }>> {
  const worker = createParseWorker();
  return new Promise((resolve, reject) => {
    const finish = () => {
      clearTimeout(timer);
      worker.terminate();
    };
    const timer = setTimeout(() => {
      finish();
      reject(new Error(tr("Lecture interrompue : délai dépassé. Le fichier est peut-être trop complexe.", "Reading stopped: time limit reached. The file may be too complex.")));
    }, PARSE_TIMEOUT_MS);
    worker.onmessage = (event: MessageEvent<ParseResponse>) => {
      finish();
      if (event.data.ok) resolve(event.data);
      else reject(new Error(event.data.error));
    };
    worker.onerror = (event) => {
      finish();
      reject(new Error(event.message || tr("Le fichier n'a pas pu être lu.", "The file could not be read.")));
    };
    worker.postMessage({ ...request, locale: getLocale() });
  });
}

export interface ImportedTable {
  table: ColumnarTable;
  totalRows: number;
  codebook: CodebookVariable[];
  ms: number;
}

/** Lit un fichier de données en table colonnaire (au plus `maxRows` lignes gardées). */
export async function parseFileInWorker(file: File, maxRows: number): Promise<ImportedTable> {
  if (!canUseWorkers()) {
    const started = performance.now();
    const { table, totalRows } = await parseFileToTable(file, maxRows);
    return { table, totalRows, codebook: inferCodebookFromTable(table), ms: performance.now() - started };
  }
  const result = await runParseWorker({ kind: "table", file, maxRows });
  if (result.kind !== "table") throw new Error("Réponse d'import inattendue.");
  return { table: result.table, totalRows: result.totalRows, codebook: result.codebook, ms: result.ms };
}

/** Lit un petit fichier tabulaire (mapping, corrections) en matrice brute. */
export async function readMatrixInWorker(file: File, maxRows: number): Promise<MatrixRead> {
  if (!canUseWorkers()) return readMatrixFile(file, maxRows);
  const result = await runParseWorker({ kind: "matrix", file, maxRows });
  if (result.kind !== "matrix") throw new Error("Réponse de lecture inattendue.");
  return { headers: result.headers, body: result.body, totalRows: result.totalRows };
}

export type PipelineOutcome =
  | { status: "done"; clean: CleanData; ms: number }
  | { status: "superseded" }
  | { status: "error"; error: string };

interface PipelineJob {
  table: ColumnarTable;
  inputs: PipelineInputs;
}

interface Pending {
  projectId: string;
  job: PipelineJob;
  resolve: (outcome: PipelineOutcome) => void;
}

class PipelineScheduler {
  private worker: Worker | null = null;
  private current: (Pending & { jobId: number }) | null = null;
  private readonly queue = new Map<string, Pending>();
  private seq = 0;

  run(projectId: string, job: PipelineJob): Promise<PipelineOutcome> {
    return new Promise((resolve) => {
      this.queue.get(projectId)?.resolve({ status: "superseded" });
      if (this.current?.projectId === projectId && this.worker) {
        // Le calcul en cours porte sur un état périmé : on l'interrompt.
        this.current.resolve({ status: "superseded" });
        this.current = null;
        this.disposeWorker();
      }
      this.queue.set(projectId, { projectId, job, resolve });
      this.pump();
    });
  }

  /** Projet supprimé : abandonne ses calculs. */
  forget(projectId: string) {
    this.queue.get(projectId)?.resolve({ status: "superseded" });
    this.queue.delete(projectId);
    if (this.current?.projectId === projectId) {
      this.current.resolve({ status: "superseded" });
      this.current = null;
      this.disposeWorker();
      this.pump();
    }
  }

  private pump() {
    if (this.current) return;
    const next = this.queue.values().next().value as Pending | undefined;
    if (!next) return;
    this.queue.delete(next.projectId);
    const jobId = ++this.seq;
    this.current = { ...next, jobId };

    if (!canUseWorkers()) {
      setTimeout(() => this.runInline(jobId), 0);
      return;
    }
    const request: PipelineRequest = {
      jobId,
      table: next.job.table,
      inputs: next.job.inputs,
      locale: getLocale(),
    };
    this.ensureWorker().postMessage(request);
  }

  private runInline(jobId: number) {
    const current = this.current;
    if (!current || current.jobId !== jobId) return;
    const started = performance.now();
    let outcome: PipelineOutcome;
    try {
      const clean = cleanFromRows(applyPipelineToTable(current.job.table, current.job.inputs));
      outcome = { status: "done", clean, ms: performance.now() - started };
    } catch (error) {
      outcome = { status: "error", error: error instanceof Error ? error.message : String(error) };
    }
    this.settle(jobId, outcome);
  }

  private settle(jobId: number, outcome: PipelineOutcome) {
    const current = this.current;
    if (!current || current.jobId !== jobId) return;
    this.current = null;
    current.resolve(outcome);
    this.pump();
  }

  private ensureWorker() {
    if (this.worker) return this.worker;
    const worker = new Worker(new URL("./workers/pipeline.worker.ts", import.meta.url), {
      type: "module",
      name: "dataclira-pipeline",
    });
    worker.onmessage = (event: MessageEvent<PipelineResponse>) => {
      const data = event.data;
      this.settle(
        data.jobId,
        data.ok ? { status: "done", clean: data.clean, ms: data.ms } : { status: "error", error: data.error },
      );
    };
    worker.onerror = (event) => {
      event.preventDefault();
      const jobId = this.current?.jobId;
      this.disposeWorker();
      if (jobId !== undefined) {
        this.settle(jobId, { status: "error", error: event.message || tr("Le moteur de calcul s'est arrêté.", "The calculation engine stopped.") });
      }
    };
    this.worker = worker;
    return worker;
  }

  private disposeWorker() {
    this.worker?.terminate();
    this.worker = null;
  }
}

let scheduler: PipelineScheduler | null = null;

export function pipelineScheduler() {
  scheduler ??= new PipelineScheduler();
  return scheduler;
}
