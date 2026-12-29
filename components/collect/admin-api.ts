/**
 * Appels de l'espace superviseur vers le serveur local /api/collect/admin/* (cookie de
 * session). Le mode cloud sert les mêmes chemins depuis Supabase (lib/collect/cloud/admin.ts).
 */
import { tr } from "@/lib/i18n";

export class ApiError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    public readonly details?: unknown,
  ) {
    super(code);
  }
}

export async function adminApi<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const response = await fetch(`/api/collect/admin/${path}`, {
    method: init.method ?? (init.body ? "POST" : "GET"),
    headers: init.body ? { "Content-Type": "application/json" } : undefined,
    body: init.body ? JSON.stringify(init.body) : undefined,
    credentials: "same-origin",
    cache: "no-store",
  });
  const data = (await response.json().catch(() => ({}))) as { error?: string; details?: unknown };
  if (!response.ok) throw new ApiError(data.error ?? "network", response.status, data.details);
  return data as T;
}

/** Message clair pour chaque code d'erreur du serveur. */
export function apiErrorMessage(error: unknown): string {
  const code = error instanceof ApiError ? error.code : "network";
  // Quotas : le message de la base dit déjà ce qui reste à répartir.
  if (code === "quota" && error instanceof ApiError && typeof error.details === "string") return `${error.details}.`;
  if (code === "zones_invalid" && error instanceof ApiError && typeof error.details === "string") return `${error.details}.`;
  if (code === "follow_up_invalid" && error instanceof ApiError && typeof error.details === "string") return `${error.details}.`;
  const messages: Record<string, () => string> = {
    census_unavailable: () =>
      tr("Les zones de recensement ne sont pas encore activées sur ce serveur (migration à appliquer).", "Census areas are not enabled on this server yet (migration pending)."),
    census_zone_required: () => tr("Enquête trop grande : choisissez d'abord une zone.", "Survey too large: choose an area first."),
    follow_up_unavailable: () =>
      tr(
        "Le suivi de patients n'est pas encore installé sur cette base (migration 20270113090000).",
        "Patient follow-up is not installed on this database yet (migration 20270113090000).",
      ),
    case_in_use: () => tr("Ce dossier a déjà des visites reçues : clôturez-le plutôt que de le supprimer.", "This record already has visits received: close it instead of deleting it."),
    zones_in_use: () => tr("Des fiches sont déjà rangées dans ces zones : impossible de les effacer.", "Records are already filed in these areas: they cannot be cleared."),
    network: () => tr("Serveur injoignable. Vérifiez que l'application tourne et votre connexion.", "Server unreachable. Check the app is running and your connection."),
    unauthorized: () => tr("Session expirée : reconnectez-vous.", "Session expired: sign in again."),
    wrong_password: () => tr("Mot de passe incorrect.", "Wrong password."),
    too_many_attempts: () => tr("Trop d'essais. Réessayez dans 15 minutes.", "Too many attempts. Try again in 15 minutes."),
    weak_password: () => tr("Mot de passe trop court (10 caractères au moins).", "Password too short (at least 10 characters)."),
    wrong_setup_code: () =>
      tr(
        "Code d'installation incorrect. Il est affiché dans le terminal du serveur Moko.",
        "Wrong setup code. It is shown in the Moko server terminal.",
      ),
    already_configured: () => tr("L'organisation est déjà configurée.", "The organisation is already set up."),
    missing_name: () => tr("Le nom est obligatoire.", "The name is required."),
    missing_title: () => tr("Le titre est obligatoire.", "The title is required."),
    form_invalid: () => tr("Le questionnaire contient des erreurs (voir la liste).", "The questionnaire has errors (see the list)."),
    nothing_to_publish: () => tr("Aucune modification depuis la dernière version publiée.", "No change since the last published version."),
    not_published: () => tr("Publiez d'abord le questionnaire.", "Publish the questionnaire first."),
    forbidden: () => tr("Requête refusée.", "Request refused."),
    too_large: () => tr("Questionnaire trop volumineux.", "Questionnaire too large."),
    not_found: () => tr("Élément introuvable (supprimé, ou pas dans ce projet).", "Not found (deleted, or not in this project)."),
    survey_closed: () => tr("Enquête fermée : remettez-la « en collecte » avant de publier.", "Survey closed: set it back to “collecting” before publishing."),
    not_assignable: () => tr("Seul un enquêteur actif peut recevoir une enquête.", "Only an active enumerator can be given a survey."),
    bad_form: () => tr("Questionnaire illisible.", "Unreadable questionnaire."),
    no_agent: () => tr("Cette fiche n'a pas d'enquêteur : choisissez qui doit la corriger.", "This record has no enumerator: choose who should correct it."),
    no_field: () => tr("Cochez au moins une question à revoir.", "Tick at least one question to review."),
    unknown_field: () => tr("Question inconnue du questionnaire.", "Question not in the questionnaire."),
    no_message: () => tr("Expliquez à l'enquêteur ce qu'il faut vérifier.", "Tell the enumerator what to check."),
    query_exists: () => tr("Une demande de correction est déjà en cours pour cette fiche.", "A correction request is already in progress for this record."),
    bad_state: () => tr("Cette demande a changé entre-temps : actualisez.", "This request changed in the meantime: refresh."),
    queries_unavailable: () => tr("Les demandes de correction ne sont pas encore disponibles sur ce serveur.", "Correction requests are not available on this server yet."),
  };
  return (messages[code] ?? (() => tr(`Erreur : ${code}`, `Error: ${code}`)))();
}
