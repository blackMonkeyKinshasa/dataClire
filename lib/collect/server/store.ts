/**
 * Stockage de la collecte, côté serveur.
 *
 * `CollectStore` est l'interface ; `FileStore` la met en œuvre sur le disque pour la
 * phase locale (un ordinateur du superviseur, les téléphones sur le même Wi-Fi).
 * Elle reste le mode « données sensibles / sans internet ». Le mode Supabase (ADR 0010)
 * ne passe pas par ces routes : les téléphones parlent directement à Supabase.
 *
 * Protections contre la perte de données :
 * - écritures atomiques (fichier temporaire + fsync + renommage) : un arrêt brutal
 *   laisse l'ancienne version intacte, jamais un fichier à moitié écrit ;
 * - copie de la version précédente (.bak) de chaque fichier de configuration ;
 * - fiches en ajout seul (une ligne JSON par fiche, fsync à chaque lot) : rien
 *   n'est jamais réécrit ni effacé ;
 * - une ligne abîmée (coupure pendant l'écriture) est ignorée et signalée, les
 *   autres restent lisibles ;
 * - une seule écriture à la fois par fichier (file d'attente en mémoire).
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import type { EnumeratorInfo, Submission, Survey } from "@/lib/collect/types";

export interface Organisation {
  id: string;
  name: string;
  supervisorName: string;
  passwordHash: string;
  /** Change à chaque nouveau mot de passe : les anciennes sessions tombent. */
  sessionVersion: number;
  createdAt: string;
}

export interface EnumeratorRecord extends EnumeratorInfo {
  /** HMAC du code d'accès (recherche directe, code jamais stocké en clair). */
  codeLookup: string;
  /** Change quand le code est renouvelé ou l'accès retiré : les jetons émis tombent. */
  tokenVersion: number;
}

export interface CollectStore {
  getOrganisation(): Promise<Organisation | null>;
  saveOrganisation(org: Organisation): Promise<void>;
  listSurveys(): Promise<Survey[]>;
  getSurvey(id: string): Promise<Survey | null>;
  saveSurvey(survey: Survey): Promise<void>;
  listEnumerators(): Promise<EnumeratorRecord[]>;
  saveEnumerators(list: EnumeratorRecord[]): Promise<void>;
  listSubmissions(surveyId: string): Promise<Submission[]>;
  countSubmissions(surveyId: string): Promise<number>;
  /** Ajoute les fiches nouvelles ; renvoie, pour chaque id, s'il existait déjà (et son empreinte). */
  appendSubmissions(surveyId: string, submissions: Submission[]): Promise<Map<string, { existed: boolean; checksum: string }>>;
}

const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;

function assertSafeId(id: string) {
  // Un identifiant sert de nom de fichier : jamais de « ../ » ni de caractère exotique.
  if (!SAFE_ID.test(id)) throw new Error("invalid_id");
}

class FileQueue {
  private tails = new Map<string, Promise<unknown>>();
  run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(key) ?? Promise.resolve();
    const next = previous.then(task, task);
    this.tails.set(
      key,
      next.catch(() => undefined),
    );
    return next;
  }
}

export class FileStore implements CollectStore {
  private queue = new FileQueue();
  /** Index des fiches déjà reçues, par enquête (id → empreinte). */
  private index = new Map<string, Map<string, string>>();

  constructor(private readonly root: string) {}

  private file(...parts: string[]) {
    return path.join(this.root, ...parts);
  }

  private async ensureDir(dir: string) {
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  }

  private async readJson<T>(file: string): Promise<T | null> {
    try {
      return JSON.parse(await fs.readFile(file, "utf8")) as T;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      // Fichier illisible : on repart de la copie de sécurité plutôt que de tout perdre.
      try {
        const backup = JSON.parse(await fs.readFile(`${file}.bak`, "utf8")) as T;
        console.error(`DataClira collecte : ${path.basename(file)} illisible, copie de sécurité utilisée.`);
        return backup;
      } catch {
        throw error;
      }
    }
  }

  private async writeJson(file: string, value: unknown) {
    await this.ensureDir(path.dirname(file));
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
    const handle = await fs.open(tmp, "w", 0o600);
    try {
      await handle.writeFile(JSON.stringify(value, null, 2), "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
    try {
      await fs.copyFile(file, `${file}.bak`);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    await fs.rename(tmp, file);
  }

  getOrganisation() {
    return this.readJson<Organisation>(this.file("organisation.json"));
  }

  saveOrganisation(org: Organisation) {
    const file = this.file("organisation.json");
    return this.queue.run(file, () => this.writeJson(file, org));
  }

  async listSurveys() {
    const dir = this.file("surveys");
    let names: string[] = [];
    try {
      names = await fs.readdir(dir);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    const surveys = await Promise.all(
      names.filter((name) => name.endsWith(".json")).map((name) => this.readJson<Survey>(path.join(dir, name))),
    );
    return surveys.filter((survey): survey is Survey => !!survey).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  getSurvey(id: string) {
    if (!SAFE_ID.test(id)) return Promise.resolve(null);
    return this.readJson<Survey>(this.file("surveys", `${id}.json`));
  }

  saveSurvey(survey: Survey) {
    assertSafeId(survey.id);
    const file = this.file("surveys", `${survey.id}.json`);
    return this.queue.run(file, () => this.writeJson(file, survey));
  }

  async listEnumerators() {
    return (await this.readJson<EnumeratorRecord[]>(this.file("enumerators.json"))) ?? [];
  }

  saveEnumerators(list: EnumeratorRecord[]) {
    const file = this.file("enumerators.json");
    return this.queue.run(file, () => this.writeJson(file, list));
  }

  private submissionsFile(surveyId: string) {
    assertSafeId(surveyId);
    return this.file("submissions", `${surveyId}.jsonl`);
  }

  private async readSubmissions(surveyId: string): Promise<Submission[]> {
    let text = "";
    try {
      text = await fs.readFile(this.submissionsFile(surveyId), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
    const out: Submission[] = [];
    const lines = text.split("\n");
    lines.forEach((line, index) => {
      if (!line.trim()) return;
      try {
        out.push(JSON.parse(line) as Submission);
      } catch {
        console.error(`DataClira collecte : ligne ${index + 1} illisible dans ${surveyId}.jsonl (ignorée, fichier conservé).`);
      }
    });
    return out;
  }

  private async loadIndex(surveyId: string) {
    let index = this.index.get(surveyId);
    if (!index) {
      index = new Map((await this.readSubmissions(surveyId)).map((item) => [item.id, item.checksum]));
      this.index.set(surveyId, index);
    }
    return index;
  }

  listSubmissions(surveyId: string) {
    return this.readSubmissions(surveyId);
  }

  async countSubmissions(surveyId: string) {
    return (await this.loadIndex(surveyId)).size;
  }

  appendSubmissions(surveyId: string, submissions: Submission[]) {
    const file = this.submissionsFile(surveyId);
    return this.queue.run(file, async () => {
      const index = await this.loadIndex(surveyId);
      const result = new Map<string, { existed: boolean; checksum: string }>();
      const fresh: Submission[] = [];
      for (const submission of submissions) {
        const known = index.get(submission.id);
        if (known !== undefined) {
          result.set(submission.id, { existed: true, checksum: known });
          continue;
        }
        if (fresh.some((item) => item.id === submission.id)) continue;
        fresh.push(submission);
        result.set(submission.id, { existed: false, checksum: submission.checksum });
      }
      if (fresh.length) {
        await this.ensureDir(path.dirname(file));
        const handle = await fs.open(file, "a", 0o600);
        try {
          await handle.appendFile(fresh.map((item) => `${JSON.stringify(item)}\n`).join(""), "utf8");
          // Accusé de réception seulement une fois la fiche réellement sur le disque.
          await handle.sync();
        } finally {
          await handle.close();
        }
        for (const item of fresh) index.set(item.id, item.checksum);
      }
      return result;
    });
  }
}

let store: CollectStore | null = null;

/** Dossier des données de collecte (hors du dépôt Git : voir .gitignore). */
export function collectDataDir() {
  return path.resolve(process.env.COLLECT_DATA_DIR || path.join(process.cwd(), ".collect-data"));
}

export function getCollectStore(): CollectStore {
  if (!store) store = new FileStore(collectDataDir());
  return store;
}

/** Pour les tests. */
export function setCollectStore(next: CollectStore | null) {
  store = next;
}
