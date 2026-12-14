/**
 * Limitation de débit en mémoire du serveur (connexions de la collecte, relais Kobo / ODK).
 *
 * Adresse du client : les en-têtes `x-forwarded-for` / `x-real-ip` sont écrits par
 * n'importe quel client. Ils ne sont lus que derrière un proxy de confiance
 * (DATACLIRA_TRUST_PROXY=1, ou Vercel qui les réécrit). Sinon tous les clients
 * partagent un même compteur, plus large : on ne peut plus contourner la limite en
 * inventant une adresse à chaque essai.
 *
 * Limite : compteurs perdus au redémarrage et propres à chaque instance du serveur.
 */
import type { NextRequest } from "next/server";

const SHARED = "shared";

export function trustProxyHeaders() {
  return process.env.DATACLIRA_TRUST_PROXY === "1" || process.env.VERCEL === "1";
}

/** Clé de limitation : `scope:adresse`, ou `scope:shared` sans proxy de confiance. */
export function clientKey(request: NextRequest, scope: string) {
  if (!trustProxyHeaders()) return `${scope}:${SHARED}`;
  // Le proxy de confiance ajoute l'adresse qu'il voit EN DERNIER : les entrées
  // précédentes viennent du client et peuvent être inventées.
  const forwarded = request.headers.get("x-forwarded-for")?.split(",").map((part) => part.trim()).filter(Boolean);
  const ip = forwarded?.at(-1) || request.headers.get("x-real-ip")?.trim() || "unknown";
  return `${scope}:${ip}`;
}

export class RateLimiter {
  private readonly entries = new Map<string, { count: number; until: number }>();

  constructor(
    /** Événements permis par adresse et par fenêtre. */
    private readonly max: number,
    private readonly windowMs: number,
    /** Événements permis pour le compteur partagé (sans proxy de confiance). */
    private readonly sharedMax = max * 4,
  ) {}

  private limitFor(key: string) {
    return key.endsWith(`:${SHARED}`) ? this.sharedMax : this.max;
  }

  /** `false` si la limite est atteinte : il faut attendre la fin de la fenêtre. */
  allowed(key: string) {
    const entry = this.entries.get(key);
    if (!entry || entry.until < Date.now()) return true;
    return entry.count < this.limitFor(key);
  }

  hit(key: string) {
    const now = Date.now();
    const entry = this.entries.get(key);
    if (!entry || entry.until < now) {
      if (this.entries.size >= 10_000) this.prune(now);
      this.entries.set(key, { count: 1, until: now + this.windowMs });
    } else {
      entry.count += 1;
    }
  }

  /** Compte l'événement et dit s'il est permis (limite sur toutes les requêtes). */
  consume(key: string) {
    if (!this.allowed(key)) return false;
    this.hit(key);
    return true;
  }

  clear(key: string) {
    this.entries.delete(key);
  }

  reset() {
    this.entries.clear();
  }

  private prune(now: number) {
    for (const [key, entry] of this.entries) if (entry.until < now) this.entries.delete(key);
  }
}
