/**
 * Côté navigateur : appels au relais /api/connectors (même origine) et
 * conversion des soumissions en table colonnaire.
 */
import { matrixToTable } from "@/lib/engine/parse";
import type { ColumnarTable } from "@/lib/engine/table";
import type { ConnectorProvider } from "@/lib/connectors/records";

export type { ConnectorProvider };

export interface ConnectorAccess {
  server: string;
  token?: string;
  email?: string;
  password?: string;
}

export interface RemoteForm {
  id: string;
  name: string;
  submissions: number | null;
}

/** Serveurs proposés par défaut. */
export const KOBO_SERVERS = [
  { value: "https://kf.kobotoolbox.org", label: "KoboToolbox — serveur mondial (kf.kobotoolbox.org)" },
  { value: "https://eu.kobotoolbox.org", label: "KoboToolbox — serveur Europe (eu.kobotoolbox.org)" },
] as const;

export class ConnectorRequestError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

async function call<T>(provider: ConnectorProvider, payload: Record<string, unknown>): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/connectors/${provider}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      cache: "no-store",
    });
  } catch {
    throw new ConnectorRequestError("network");
  }
  const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) throw new ConnectorRequestError(typeof json.error === "string" ? json.error : "upstream");
  return json as T;
}

export async function listRemoteForms(provider: ConnectorProvider, access: ConnectorAccess) {
  const { forms } = await call<{ forms: RemoteForm[] }>(provider, { action: "forms", ...access });
  return forms;
}

export async function importRemoteForm(
  provider: ConnectorProvider,
  access: ConnectorAccess,
  formId: string,
  maxRows: number,
): Promise<{ table: ColumnarTable; totalRows: number; truncated: boolean }> {
  const data = await call<{ headers: string[]; body: unknown[][]; total: number; truncated: boolean }>(provider, {
    action: "data",
    ...access,
    formId,
    maxRows,
  });
  return { table: matrixToTable(data.headers, data.body), totalRows: data.total, truncated: data.truncated };
}

/** Message simple pour chaque erreur du relais. */
export const CONNECTOR_ERROR_FR: Record<string, string> = {
  bad_request: "Demande incomplète. Vérifiez les champs.",
  invalid_server: "Adresse du serveur invalide. Exemple : https://kf.kobotoolbox.org",
  blocked_server: "Ce serveur n'est pas joignable par DataClira (adresse interne ou privée).",
  auth: "Identifiants refusés. Vérifiez le jeton (Kobo) ou l'e-mail et le mot de passe (ODK).",
  not_found: "Formulaire ou projet introuvable sur ce serveur.",
  timeout: "Le serveur met trop de temps à répondre. Réessayez.",
  network: "Serveur injoignable. Vérifiez l'adresse et votre connexion Internet.",
  upstream: "Le serveur a renvoyé une erreur. Réessayez plus tard.",
  forbidden: "Demande refusée.",
};
