/**
 * Soumissions KoboToolbox / ODK Central → tableau (en-têtes + lignes).
 * Les groupes (« identification/age_mois ») sont mis à plat ; un groupe répété
 * devient un compteur (« visites_count ») ; les métadonnées techniques sont retirées.
 */
export type ConnectorProvider = "kobo" | "odk";

export type SubmissionRecord = Record<string, unknown>;

export interface ConnectorMatrix {
  headers: string[];
  body: unknown[][];
}

/** Métadonnées Kobo sans intérêt pour l'analyse. */
const KOBO_DROP = new Set([
  "_attachments",
  "_geolocation",
  "_tags",
  "_notes",
  "_validation_status",
  "_status",
  "_xform_id_string",
  "__version__",
  "_bamboo_dataset_id",
  "formhub/uuid",
]);

/** Champs système ODK gardés, sous un nom proche de celui de Kobo. */
const ODK_RENAME: Record<string, string> = {
  __id: "instance_id",
  "__system/submissionDate": "_submission_time",
  "__system/submitterName": "_submitted_by",
  "__system/reviewState": "_review_state",
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function flattenInto(value: Record<string, unknown>, prefix: string, out: Map<string, unknown>) {
  for (const [key, item] of Object.entries(value)) {
    if (key.includes("@odata")) continue; // liens OData (groupes répétés ODK)
    const path = prefix ? `${prefix}/${key}` : key;
    if (isPlainObject(item)) {
      flattenInto(item, path, out);
    } else if (Array.isArray(item)) {
      if (item.some(isPlainObject)) out.set(`${path}_count`, item.length);
      else out.set(path, item.map((part) => String(part)).join(" "));
    } else {
      out.set(path, item);
    }
  }
}

/** Une soumission → chemins complets (« groupe/champ ») et valeurs. */
export function flattenSubmission(record: SubmissionRecord, provider: ConnectorProvider): Map<string, unknown> {
  const flat = new Map<string, unknown>();
  flattenInto(record, "", flat);
  const out = new Map<string, unknown>();
  for (const [path, value] of flat) {
    if (provider === "kobo") {
      if (KOBO_DROP.has(path) || (path.startsWith("meta/") && path !== "meta/instanceName")) continue;
      out.set(path, value);
    } else {
      if (path in ODK_RENAME) out.set(ODK_RENAME[path], value);
      else if (path.startsWith("__system/")) continue;
      else if (path.startsWith("meta/") && path !== "meta/instanceName") continue;
      else out.set(path, value);
    }
  }
  return out;
}

/**
 * Nom de colonne : le dernier segment (« age_mois ») s'il est unique, sinon le
 * chemin complet avec « _ » (« enfant_1_age » / « enfant_2_age »).
 */
export function columnNames(paths: string[]): string[] {
  const last = (path: string) => path.split("/").pop() || path;
  const counts = new Map<string, number>();
  for (const path of paths) counts.set(last(path), (counts.get(last(path)) ?? 0) + 1);
  return paths.map((path) => ((counts.get(last(path)) ?? 0) > 1 ? path.replace(/\//g, "_") : last(path)));
}

export function submissionsToMatrix(records: SubmissionRecord[], provider: ConnectorProvider): ConnectorMatrix {
  const order: string[] = [];
  const seen = new Set<string>();
  const flats = records.map((record) => {
    const flat = flattenSubmission(record, provider);
    for (const path of flat.keys()) {
      if (!seen.has(path)) {
        seen.add(path);
        order.push(path);
      }
    }
    return flat;
  });
  return {
    headers: columnNames(order),
    body: flats.map((flat) => order.map((path) => flat.get(path) ?? null)),
  };
}
