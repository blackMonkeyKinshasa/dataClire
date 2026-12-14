/**
 * `fetch` du relais Kobo / ODK qui vérifie l'adresse AU MOMENT DE LA CONNEXION.
 *
 * `checkServer` valide l'adresse saisie, mais un `fetch` ordinaire refait sa propre
 * résolution DNS : un serveur malveillant peut répondre une adresse publique au
 * contrôle, puis 127.0.0.1 ou 169.254.169.254 à la connexion (« DNS rebinding »).
 * Ici la résolution passe par `guardedLookup`, qui refuse toute adresse interne :
 * l'adresse contrôlée est celle à laquelle on se connecte.
 *
 * Seul le sous-ensemble de `fetch` utilisé par le relais est pris en charge :
 * GET, en-têtes simples, signal d'annulation, pas de redirection suivie.
 */
import dns, { type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import type { LookupFunction } from "node:net";
import { pipeline, Readable, type Transform } from "node:stream";
import zlib from "node:zlib";
import { isPrivateAddress } from "@/lib/connectors/address";

export class BlockedAddressError extends Error {
  readonly code = "EBLOCKED";
  constructor() {
    super("blocked_server");
  }
}

/** Résolution DNS qui refuse les adresses internes (sauf `allowPrivate`). */
export function guardedLookup(allowPrivate: boolean): LookupFunction {
  const lookup = (
    hostname: string,
    options: dns.LookupOptions,
    callback: (error: NodeJS.ErrnoException | null, address?: string | LookupAddress[], family?: number) => void,
  ) => {
    dns.lookup(hostname, { family: options.family, hints: options.hints, all: true }, (error, addresses) => {
      if (error) return callback(error);
      const list = addresses as LookupAddress[];
      if (!list.length || (!allowPrivate && list.some((entry) => isPrivateAddress(entry.address)))) {
        return callback(new BlockedAddressError());
      }
      if (options.all) return callback(null, list);
      callback(null, list[0].address, list[0].family);
    });
  };
  return lookup as unknown as LookupFunction;
}

function decoded(response: http.IncomingMessage): Readable {
  const encoding = String(response.headers["content-encoding"] ?? "").trim().toLowerCase();
  let decoder: Transform | null = null;
  if (encoding === "gzip" || encoding === "x-gzip") decoder = zlib.createGunzip();
  else if (encoding === "deflate") decoder = zlib.createInflate();
  else if (encoding === "br") decoder = zlib.createBrotliDecompress();
  if (!decoder) return response;
  // `pipeline` propage les erreurs (coupure, annulation) jusqu'au corps lu par l'appelant.
  return pipeline(response, decoder, () => undefined);
}

export function guardedFetch(allowPrivate: boolean): typeof fetch {
  const lookup = guardedLookup(allowPrivate);
  const impl = (input: RequestInfo | URL, init: RequestInit = {}) =>
    new Promise<Response>((resolve, reject) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.protocol !== "https:" && !(allowPrivate && url.protocol === "http:")) {
        reject(new BlockedAddressError());
        return;
      }
      // Adresse IP littérale : pas de résolution DNS, on la vérifie ici.
      const host = url.hostname.replace(/^\[|\]$/g, "");
      if (!allowPrivate && isPrivateAddress(host)) {
        reject(new BlockedAddressError());
        return;
      }
      const headers: Record<string, string> = { "accept-encoding": "gzip, deflate, br" };
      new Headers(init.headers).forEach((value, key) => {
        headers[key] = value;
      });
      const client = url.protocol === "https:" ? https : http;
      const request = client.request(
        url,
        { method: "GET", headers, lookup, signal: init.signal ?? undefined },
        (response) => {
          const status = response.statusCode ?? 0;
          if (status < 200 || status > 599) {
            response.destroy();
            reject(new Error("bad_status"));
            return;
          }
          const out = new Headers();
          for (const [key, value] of Object.entries(response.headers)) {
            if (value === undefined || key === "content-encoding" || key === "content-length") continue;
            out.set(key, Array.isArray(value) ? value.join(", ") : value);
          }
          const empty = status === 204 || status === 205 || status === 304;
          if (empty) response.resume();
          const body = empty ? null : (Readable.toWeb(decoded(response)) as ReadableStream<Uint8Array>);
          resolve(new Response(body, { status, statusText: response.statusMessage, headers: out }));
        },
      );
      request.on("error", reject);
      request.end();
    });
  return impl as typeof fetch;
}
