/**
 * Sécurité de la collecte (côté serveur uniquement).
 *
 * - Superviseur : mot de passe haché (scrypt + sel), session dans un cookie
 *   httpOnly, SameSite=Strict, signé (HMAC-SHA256), 12 h.
 * - Enquêteur : code d'accès aléatoire (12 caractères, ~60 bits) montré une seule
 *   fois au superviseur ; le serveur n'en garde qu'un HMAC. Jeton signé de 30 jours
 *   (le terrain peut rester longtemps hors ligne), invalidé dès que le code est
 *   renouvelé ou l'accès retiré.
 * - Tentatives de connexion limitées (par adresse IP derrière un proxy de confiance,
 *   sinon compteur commun à tous les clients).
 * - Première configuration : code d'installation (COLLECT_SETUP_CODE, sinon code
 *   aléatoire affiché dans le terminal du serveur).
 * - Clé de signature : variable COLLECT_SECRET, sinon fichier secret.key créé au
 *   premier démarrage dans le dossier de données (droits 600).
 */
import { createHmac, randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import type { NextRequest } from "next/server";
import { collectDataDir, getCollectStore, type EnumeratorRecord, type Organisation } from "@/lib/collect/server/store";
import { clientKey, RateLimiter } from "@/lib/server/rate-limit";

const scrypt = promisify(scryptCb) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;

export const SUPERVISOR_COOKIE = "dc_collect";
const SUPERVISOR_TTL_S = 12 * 3600;
const ENUMERATOR_TTL_S = 30 * 24 * 3600;

let secret: Buffer | null = null;

async function signingKey(): Promise<Buffer> {
  if (secret) return secret;
  if (process.env.COLLECT_SECRET && process.env.COLLECT_SECRET.length >= 32) {
    secret = Buffer.from(process.env.COLLECT_SECRET, "utf8");
    return secret;
  }
  const file = path.join(collectDataDir(), "secret.key");
  try {
    secret = Buffer.from((await fs.readFile(file, "utf8")).trim(), "hex");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    const fresh = randomBytes(32);
    try {
      // « wx » : si deux requêtes arrivent en même temps, une seule clé est créée.
      await fs.writeFile(file, fresh.toString("hex"), { mode: 0o600, flag: "wx" });
      secret = fresh;
    } catch {
      secret = Buffer.from((await fs.readFile(file, "utf8")).trim(), "hex");
    }
  }
  return secret!;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(password.normalize("NFKC"), salt, 64);
  return `scrypt$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, saltText, hashText] = stored.split("$");
  if (scheme !== "scrypt" || !saltText || !hashText) return false;
  const expected = Buffer.from(hashText, "base64");
  const actual = await scrypt(password.normalize("NFKC"), Buffer.from(saltText, "base64"), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Code d'accès lisible, sans caractères ambigus (0/O, 1/I/L) : « K7Q2-M9XA-3FHT ». */
export function newAccessCode(): string {
  const alphabet = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
  const bytes = randomBytes(12);
  const chars = Array.from(bytes, (byte) => alphabet[byte % alphabet.length]);
  return `${chars.slice(0, 4).join("")}-${chars.slice(4, 8).join("")}-${chars.slice(8).join("")}`;
}

export function normaliseCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export async function codeLookup(code: string): Promise<string> {
  return createHmac("sha256", await signingKey()).update(`code:${normaliseCode(code)}`).digest("hex");
}

interface TokenPayload {
  sub: string;
  role: "supervisor" | "enumerator";
  /** Version de session / de code au moment de l'émission. */
  v: number;
  exp: number;
  jti: string;
}

async function sign(payload: TokenPayload): Promise<string> {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const mac = createHmac("sha256", await signingKey()).update(body).digest("base64url");
  return `${body}.${mac}`;
}

async function verify(token: string | undefined | null): Promise<TokenPayload | null> {
  if (!token || token.length > 2000) return null;
  const [body, mac] = token.split(".");
  if (!body || !mac) return null;
  const expected = createHmac("sha256", await signingKey()).update(body).digest();
  const given = Buffer.from(mac, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as TokenPayload;
    if (typeof payload.exp !== "number" || payload.exp * 1000 < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

export async function supervisorToken(org: Organisation) {
  return sign({
    sub: org.id,
    role: "supervisor",
    v: org.sessionVersion,
    exp: Math.floor(Date.now() / 1000) + SUPERVISOR_TTL_S,
    jti: randomUUID(),
  });
}

export async function enumeratorToken(enumerator: EnumeratorRecord) {
  return sign({
    sub: enumerator.id,
    role: "enumerator",
    v: enumerator.tokenVersion,
    exp: Math.floor(Date.now() / 1000) + ENUMERATOR_TTL_S,
    jti: randomUUID(),
  });
}

export function supervisorCookie(token: string, request: NextRequest, maxAge = SUPERVISOR_TTL_S) {
  const secure = request.nextUrl.protocol === "https:";
  return `${SUPERVISOR_COOKIE}=${token}; Path=/api/collect; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}

export async function currentSupervisor(request: NextRequest): Promise<Organisation | null> {
  const payload = await verify(request.cookies.get(SUPERVISOR_COOKIE)?.value);
  if (!payload || payload.role !== "supervisor") return null;
  const org = await getCollectStore().getOrganisation();
  if (!org || org.id !== payload.sub || org.sessionVersion !== payload.v) return null;
  return org;
}

export async function currentEnumerator(request: NextRequest): Promise<EnumeratorRecord | null> {
  const header = request.headers.get("authorization") ?? "";
  const payload = await verify(header.startsWith("Bearer ") ? header.slice(7) : null);
  if (!payload || payload.role !== "enumerator") return null;
  const enumerator = (await getCollectStore().listEnumerators()).find((item) => item.id === payload.sub);
  if (!enumerator || !enumerator.active || enumerator.tokenVersion !== payload.v) return null;
  return enumerator;
}

// ——— Limitation des tentatives de connexion (mémoire du serveur, voir lib/server/rate-limit.ts).

/** 8 échecs par adresse et par quart d'heure ; 32 pour le compteur partagé. */
const loginAttempts = new RateLimiter(8, 15 * 60 * 1000);

export { clientKey };

/** `false` si trop d'échecs récents : il faut attendre. */
export function attemptAllowed(key: string) {
  return loginAttempts.allowed(key);
}

export function recordFailure(key: string) {
  loginAttempts.hit(key);
}

export function recordSuccess(key: string) {
  // Compteur partagé : une connexion réussie ne remet pas à zéro les essais des autres.
  if (!key.endsWith(":shared")) loginAttempts.clear(key);
}

/** Pour les tests. */
export function resetAttempts() {
  loginAttempts.reset();
}

// ——— Code d'installation (première configuration de l'organisation).
//
// Sans lui, la première personne qui ouvre /app/collect sur une installation neuve
// (par exemple sur le même Wi-Fi pendant `npm run dev:lan`) deviendrait superviseur.
// Le code vient de COLLECT_SETUP_CODE, sinon il est tiré au hasard, gardé dans
// `setup-code` (droits 600) et affiché dans le terminal du serveur.

const SETUP_FILE = "setup-code";
let setupAnnounced = false;

function envSetupCode(): string | null {
  const value = process.env.COLLECT_SETUP_CODE;
  return value && normaliseCode(value).length >= 8 ? value : null;
}

async function storedSetupCode(): Promise<string> {
  const file = path.join(collectDataDir(), SETUP_FILE);
  try {
    return (await fs.readFile(file, "utf8")).trim();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const fresh = newAccessCode();
  try {
    await fs.writeFile(file, fresh, { mode: 0o600, flag: "wx" });
    return fresh;
  } catch {
    return (await fs.readFile(file, "utf8")).trim();
  }
}

async function setupCode(): Promise<string> {
  return envSetupCode() ?? (await storedSetupCode());
}

/** Affiche le code d'installation dans le terminal (une fois par démarrage). */
export async function announceSetupCode() {
  if (setupAnnounced) return;
  setupAnnounced = true;
  if (envSetupCode()) {
    console.warn("DataClira collecte : organisation à configurer. Code d'installation : valeur de COLLECT_SETUP_CODE.");
    return;
  }
  const code = await setupCode();
  console.warn(`DataClira collecte : organisation à configurer. Code d'installation : ${code}`);
}

/** Comparaison à temps constant, sans tenir compte des tirets ni de la casse. */
export async function setupCodeMatches(input: string): Promise<boolean> {
  const expected = createHmac("sha256", "setup").update(normaliseCode(await setupCode())).digest();
  const actual = createHmac("sha256", "setup").update(normaliseCode(input)).digest();
  return normaliseCode(input).length > 0 && timingSafeEqual(expected, actual);
}

/** Après la configuration : le code ne sert plus. */
export async function forgetSetupCode() {
  await fs.rm(path.join(collectDataDir(), SETUP_FILE), { force: true });
  setupAnnounced = false;
}
