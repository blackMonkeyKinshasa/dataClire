/**
 * Mode grand volume de l'écran « Données reçues » (ADR 0031).
 *
 * Au-delà de `LARGE_SURVEY` fiches (mode cloud), l'écran ne télécharge plus toutes les
 * fiches : il lit la synthèse tenue par la base (`survey_submission_summary`) et les fiches
 * par pages de 50, filtrées par la base. Fonctions pures, testées dans `large.test.ts`.
 */
import type { Submission } from "@/lib/collect/types";

/** Au-delà : mode grand volume. En dessous, l'écran garde tout en mémoire comme avant. */
export const LARGE_SURVEY = 5_000;
/** Fiches par page dans le tableau. */
export const RECORDS_PAGE = 50;
/** Fiches lues par appel pour un import (la base en sert 1 000 au plus). */
export const IMPORT_PAGE = 1_000;

export type RecordFilter = {
  /** Identifiant de la personne de terrain ; vide : toutes. */
  agent?: string;
  /** « review » : à vérifier ; « revised » : corrigées et renvoyées. */
  status?: "review" | "revised";
  /** Zone (recensement, ADR 0032) : chemin de codes ; la zone et toutes ses sous-zones. */
  zone?: string;
  /** Échantillon reproductible : pourcentage des fiches (1 à 99). */
  sample?: number;
};

const ZONE_PATH_RE = /^[A-Za-z0-9.-]{1,40}(\/[A-Za-z0-9.-]{1,40}){0,5}$/;

export interface SurveySummary {
  total: number;
  review: number;
  revised: number;
  lastReceivedAt?: string;
  /** Personnes de terrain ayant envoyé au moins une fiche. */
  agents: number;
  /** Les 500 plus actives : id (ou source sans enquêteur), fiches, à vérifier, dernier envoi. */
  byAgent: Array<{ enumeratorId: string; received: number; review: number; revised: number; lastReceivedAt?: string }>;
  byDay: Array<{ day: string; received: number; review: number }>;
}

export interface RecordsPage {
  submissions: Submission[];
  /** Curseur de la page suivante (ordre de réception décroissant) ; absent : dernière page. */
  next?: number;
}

/** Chemin de l'API pour une page de fiches. */
export function recordsPath(surveyId: string, filter: RecordFilter, before?: number, limit = RECORDS_PAGE): string {
  const params = new URLSearchParams();
  if (filter.agent) params.set("agent", filter.agent);
  if (filter.status) params.set("status", filter.status);
  if (filter.zone) params.set("zone", filter.zone);
  if (filter.sample) params.set("sample", String(filter.sample));
  if (before !== undefined) params.set("before", String(before));
  params.set("limit", String(limit));
  return `surveys/${surveyId}/records?${params.toString()}`;
}

/** Lit les paramètres d'une page de fiches (bornés : jamais plus de 1 000 par appel). */
export function parseRecordsQuery(query: string): { filter: RecordFilter; before?: number; limit: number } {
  const params = new URLSearchParams(query);
  const status = params.get("status");
  const before = Number(params.get("before"));
  const limit = Number(params.get("limit"));
  const zone = params.get("zone") ?? "";
  const sample = Number(params.get("sample"));
  return {
    filter: {
      ...(params.get("agent") ? { agent: params.get("agent")! } : {}),
      ...(status === "review" || status === "revised" ? { status } : {}),
      ...(ZONE_PATH_RE.test(zone) ? { zone } : {}),
      ...(Number.isInteger(sample) && sample >= 1 && sample <= 99 ? { sample } : {}),
    },
    ...(Number.isSafeInteger(before) && before > 0 ? { before } : {}),
    limit: Number.isInteger(limit) && limit > 0 ? Math.min(limit, IMPORT_PAGE) : RECORDS_PAGE,
  };
}

type SummaryRow = {
  total?: number;
  review?: number;
  revised?: number;
  last_received_at?: string | null;
  agents?: number;
  by_agent?: Array<{ agent_id: string | null; source: string; received: number; review: number; revised: number; last_received_at: string | null }>;
  by_day?: Array<{ day: string; received: number; review: number }>;
};

/** Réponse de `survey_submission_summary` → synthèse de l'écran. */
export function toSummary(row: SummaryRow | null, memberSource: string, publicSource: string): SurveySummary {
  return {
    total: Number(row?.total ?? 0),
    review: Number(row?.review ?? 0),
    revised: Number(row?.revised ?? 0),
    ...(row?.last_received_at ? { lastReceivedAt: row.last_received_at } : {}),
    agents: Number(row?.agents ?? 0),
    byAgent: (row?.by_agent ?? []).map((item) => ({
      enumeratorId: item.agent_id ?? (item.source === "public" ? publicSource : memberSource),
      received: Number(item.received),
      review: Number(item.review),
      revised: Number(item.revised),
      ...(item.last_received_at ? { lastReceivedAt: item.last_received_at } : {}),
    })),
    byDay: (row?.by_day ?? []).map((item) => ({ day: item.day, received: Number(item.received), review: Number(item.review) })),
  };
}

/** Nombre de fiches attendues pour un filtre, d'après la synthèse (barre de progression de l'import). */
export function expectedCount(summary: SurveySummary, filter: RecordFilter): number {
  const rows = filter.agent ? summary.byAgent.filter((item) => item.enumeratorId === filter.agent) : null;
  const pick = (key: "received" | "review" | "revised") => (rows ? rows.reduce((sum, item) => sum + item[key], 0) : summary[key === "received" ? "total" : key]);
  if (filter.status === "review") return pick("review");
  if (filter.status === "revised") return pick("revised");
  return pick("received");
}
