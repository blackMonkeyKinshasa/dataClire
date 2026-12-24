// Passerelle locale qui imite l'API Supabase sur un seul port (comme Kong dans
// `supabase start`) : /auth/v1 → GoTrue, /rest/v1 → PostgREST, /storage/v1 → petit
// service de fichiers ci-dessous. Réservé aux tests locaux sans Docker.
//
// Stockage : chaque opération passe par PostgREST AVEC le jeton de l'utilisateur, donc
// par les politiques RLS de storage.objects (comme Supabase Storage) ; les octets sont
// écrits sur le disque. Ce n'est pas Supabase Storage : seules les opérations dont
// l'application a besoin existent (envoi, lecture, URL signée, liste, suppression).
import http from "node:http";
import { promises as fs, createReadStream } from "node:fs";
import path from "node:path";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const PORT = Number(process.env.GATEWAY_PORT ?? 54321);
const AUTH = process.env.AUTH_URL ?? "http://127.0.0.1:9999";
const REST = process.env.REST_URL ?? "http://127.0.0.1:3001";
const FILES = process.env.STORAGE_DIR ?? path.resolve(".supabase-native/storage");
const TEMPLATES = process.env.TEMPLATES_DIR ?? path.resolve("supabase/templates");
const ANON_KEY = process.env.ANON_KEY ?? "";
// Clé des URL signées : propre à ce processus (une URL signée meurt au redémarrage).
const SIGNING_KEY = randomBytes(32);
const FILE_TYPES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", pdf: "application/pdf", csv: "text/csv" };

function signature(payload) {
  return createHmac("sha256", SIGNING_KEY).update(payload).digest("base64url");
}

function cors(req, res) {
  res.setHeader("Access-Control-Allow-Origin", req.headers.origin ?? "*");
  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS,HEAD");
  res.setHeader(
    "Access-Control-Allow-Headers",
    req.headers["access-control-request-headers"] ?? "authorization,apikey,content-type,x-client-info,x-upsert,prefer,accept-profile,content-profile,range",
  );
  res.setHeader("Access-Control-Expose-Headers", "content-range,content-length,content-type,x-supabase-api-version");
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function proxy(req, res, target, prefix) {
  const url = new URL(req.url.slice(prefix.length) || "/", target);
  const body = ["GET", "HEAD"].includes(req.method) ? undefined : await readBody(req);
  const headers = { ...req.headers };
  delete headers.host;
  delete headers["content-length"];
  // Kong ajoute ce jeton quand le client n'envoie que la clé : même comportement.
  if (!headers.authorization && headers.apikey) headers.authorization = `Bearer ${headers.apikey}`;
  const upstream = await fetch(url, { method: req.method, headers, body, redirect: "manual" });
  res.statusCode = upstream.status;
  upstream.headers.forEach((value, key) => {
    if (!["content-encoding", "transfer-encoding", "connection", "access-control-allow-origin"].includes(key)) {
      res.setHeader(key, value);
    }
  });
  res.end(Buffer.from(await upstream.arrayBuffer()));
}

function bearer(req) {
  const header = req.headers.authorization;
  if (header?.startsWith("Bearer ")) return header;
  return `Bearer ${req.headers.apikey ?? ANON_KEY}`;
}

function claims(token) {
  try {
    return JSON.parse(Buffer.from(token.replace(/^Bearer /, "").split(".")[1], "base64url").toString());
  } catch {
    return {};
  }
}

function safePath(bucket, name) {
  if (!/^[a-z0-9_-]+$/.test(bucket) || !name || name.split("/").some((part) => part === ".." || part === "")) {
    throw Object.assign(new Error("Chemin invalide"), { status: 400 });
  }
  return path.join(FILES, bucket, name);
}

async function rest(method, query, token, body, extra = {}) {
  const response = await fetch(`${REST}/objects${query}`, {
    method,
    headers: {
      authorization: token,
      "accept-profile": "storage",
      "content-profile": "storage",
      "content-type": "application/json",
      ...extra,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : null };
}

function multipartFile(buffer, boundary) {
  const delimiter = Buffer.from(`--${boundary}`);
  let start = buffer.indexOf(delimiter);
  while (start !== -1) {
    const next = buffer.indexOf(delimiter, start + delimiter.length);
    if (next === -1) break;
    const part = buffer.subarray(start + delimiter.length + 2, next - 2); // \r\n de part et d'autre
    const split = part.indexOf("\r\n\r\n");
    const head = part.subarray(0, split).toString();
    if (/filename=/i.test(head)) {
      const type = /content-type:\s*([^\r\n]+)/i.exec(head)?.[1] ?? "application/octet-stream";
      return { data: part.subarray(split + 4), type };
    }
    start = next;
  }
  return { data: Buffer.alloc(0), type: "application/octet-stream" };
}

function json(res, status, value) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify(value));
}

async function storage(req, res) {
  const url = new URL(req.url, "http://local");
  const parts = url.pathname.replace(/^\/storage\/v1\//, "").split("/").map(decodeURIComponent);
  const token = bearer(req);

  // Liste des compartiments : GET /bucket (sonde de santé).
  if (parts[0] === "bucket" && req.method === "GET") {
    const response = await fetch(`${REST}/buckets?select=id,name,public`, {
      headers: { authorization: token, "accept-profile": "storage" },
    });
    res.statusCode = response.status;
    res.setHeader("content-type", "application/json");
    return res.end(await response.text());
  }

  // Liste : POST /object/list/{bucket} { prefix, limit, offset }
  if (parts[0] === "object" && parts[1] === "list" && req.method === "POST") {
    const bucket = parts[2];
    const { prefix = "", limit = 100, offset = 0 } = JSON.parse((await readBody(req)).toString() || "{}");
    const like = `${prefix}${prefix && !prefix.endsWith("/") ? "/" : ""}*`;
    const { status, data } = await rest(
      "GET",
      `?select=id,name,metadata,created_at,updated_at&bucket_id=eq.${bucket}&name=like.${encodeURIComponent(like)}&limit=${limit}&offset=${offset}&order=name`,
      token,
    );
    if (status >= 300) return json(res, status, { error: "list_failed", message: JSON.stringify(data) });
    const base = prefix ? `${prefix.replace(/\/$/, "")}/` : "";
    return json(res, 200, data.map((row) => ({ ...row, name: row.name.slice(base.length) })));
  }

  // Suppression : DELETE /object/{bucket} { prefixes: [...] }
  if (parts[0] === "object" && parts.length === 2 && req.method === "DELETE") {
    const bucket = parts[1];
    const { prefixes = [] } = JSON.parse((await readBody(req)).toString() || "{}");
    const list = prefixes.map((name) => `"${String(name).replace(/"/g, "")}"`).join(",");
    const { status, data } = await rest("DELETE", `?bucket_id=eq.${bucket}&name=in.(${encodeURIComponent(list)})`, token, null, {
      prefer: "return=representation",
    });
    if (status >= 300) return json(res, status, { error: "delete_failed", message: JSON.stringify(data) });
    for (const row of data) await fs.rm(safePath(bucket, row.name), { force: true });
    return json(res, 200, data);
  }

  // URL signée : POST /object/sign/{bucket}/{chemin} { expiresIn } — seulement si la RLS
  // laisse l'appelant lire l'objet ; GET /object/sign/{bucket}/{chemin}?token=… le sert
  // ensuite sans jeton d'utilisateur, jusqu'à expiration (comme Supabase Storage).
  // Plusieurs URL signées en une fois : POST /object/sign/{bucket} { expiresIn, paths }.
  // Réponse ligne à ligne, comme Supabase : une erreur par objet absent ou interdit.
  if (parts[0] === "object" && parts[1] === "sign" && parts.length === 3 && req.method === "POST") {
    const bucket = parts[2];
    const body = JSON.parse((await readBody(req)).toString() || "{}");
    const paths = Array.isArray(body.paths) ? body.paths.slice(0, 1000).map(String) : [];
    for (const name of paths) safePath(bucket, name);
    const list = paths.map((name) => `"${name.replace(/"/g, "")}"`).join(",");
    const { status, data } = paths.length
      ? await rest("GET", `?select=name&bucket_id=eq.${bucket}&name=in.(${encodeURIComponent(list)})`, token)
      : { status: 200, data: [] };
    if (status >= 300) return json(res, status, { error: "sign_failed", message: JSON.stringify(data) });
    const readable = new Set(data.map((row) => row.name));
    const expires = Date.now() + Math.min(Number(body.expiresIn) || 60, 604800) * 1000;
    return json(
      res,
      200,
      paths.map((name) => {
        if (!readable.has(name)) return { path: name, error: "Either the object does not exist or you do not have access to it", signedURL: null };
        const payload = Buffer.from(JSON.stringify({ b: bucket, n: name, e: expires })).toString("base64url");
        return { path: name, error: null, signedURL: `/object/sign/${bucket}/${name.split("/").map(encodeURIComponent).join("/")}?token=${payload}.${signature(payload)}` };
      }),
    );
  }
  if (parts[0] === "object" && parts[1] === "sign" && req.method === "POST") {
    const bucket = parts[2];
    const name = parts.slice(3).join("/");
    safePath(bucket, name);
    const body = JSON.parse((await readBody(req)).toString() || "{}");
    const { status, data } = await rest("GET", `?select=id&bucket_id=eq.${bucket}&name=eq.${encodeURIComponent(name)}`, token);
    if (status >= 300 || !data?.length) return json(res, 400, { statusCode: "404", error: "not_found", message: "Object not found" });
    const payload = Buffer.from(JSON.stringify({ b: bucket, n: name, e: Date.now() + Math.min(Number(body.expiresIn) || 60, 604800) * 1000 })).toString("base64url");
    const signed = `${payload}.${signature(payload)}`;
    return json(res, 200, { signedURL: `/object/sign/${bucket}/${name.split("/").map(encodeURIComponent).join("/")}?token=${signed}` });
  }
  if (parts[0] === "object" && parts[1] === "sign" && ["GET", "HEAD"].includes(req.method)) {
    const bucket = parts[2];
    const name = parts.slice(3).join("/");
    const [payload = "", mac = ""] = (url.searchParams.get("token") ?? "").split(".");
    const expected = Buffer.from(signature(payload));
    const given = Buffer.from(mac);
    let claim = null;
    if (given.length === expected.length && timingSafeEqual(given, expected)) {
      claim = JSON.parse(Buffer.from(payload, "base64url").toString());
    }
    if (!claim || claim.b !== bucket || claim.n !== name || claim.e < Date.now()) {
      return json(res, 400, { statusCode: "400", error: "InvalidSignature", message: "Invalid or expired signature" });
    }
    const file = safePath(bucket, name);
    try {
      await fs.access(file);
    } catch {
      return json(res, 400, { statusCode: "404", error: "not_found", message: "Object not found" });
    }
    res.statusCode = 200;
    res.setHeader("content-type", FILE_TYPES[name.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream");
    const download = url.searchParams.get("download");
    if (download !== null) res.setHeader("content-disposition", `attachment; filename="${(download || path.basename(name)).replace(/["\\\r\n]/g, "")}"`);
    if (req.method === "HEAD") return res.end();
    return createReadStream(file).pipe(res);
  }

  // Envoi : POST|PUT /object/{bucket}/{chemin}
  if (parts[0] === "object" && ["POST", "PUT"].includes(req.method) && parts.length >= 3) {
    const bucket = parts[1];
    const name = parts.slice(2).join("/");
    const file = safePath(bucket, name);
    let body = await readBody(req);
    let mimetype = req.headers["content-type"] ?? "application/octet-stream";
    // supabase-js envoie un Blob / File en multipart : on garde la partie « fichier ».
    const boundary = /multipart\/form-data;\s*boundary=(.+)$/i.exec(mimetype)?.[1];
    if (boundary) {
      const file = multipartFile(body, boundary.replace(/^"|"$/g, ""));
      body = file.data;
      mimetype = file.type;
    }
    const { status, data } = await rest(
      "POST",
      "",
      token,
      {
        bucket_id: bucket,
        name,
        owner: claims(token).sub ?? null,
        metadata: { size: body.length, mimetype },
      },
      { prefer: "return=representation" },
    );
    if (status === 409) return json(res, 409, { statusCode: "409", error: "Duplicate", message: "The resource already exists" });
    if (status >= 300) {
      return json(res, status === 401 ? 401 : 403, {
        statusCode: "403",
        error: "Unauthorized",
        message: "new row violates row-level security policy",
      });
    }
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, body);
    return json(res, 200, { Key: `${bucket}/${name}`, Id: data[0]?.id });
  }

  // Lecture publique : GET /object/public/{bucket}/{chemin}, sans RLS, pour un bucket public
  // (comme Supabase Storage : l'URL publique ne demande aucun jeton).
  if (parts[0] === "object" && parts[1] === "public" && ["GET", "HEAD"].includes(req.method)) {
    const bucket = parts[2];
    const name = parts.slice(3).join("/");
    const response = await fetch(`${REST}/buckets?select=public&id=eq.${encodeURIComponent(bucket)}`, {
      headers: { authorization: `Bearer ${process.env.ANON_KEY}`, apikey: process.env.ANON_KEY ?? "", "accept-profile": "storage" },
    });
    const rows = response.ok ? await response.json() : [];
    const file = safePath(bucket, name);
    if (!rows[0]?.public || !file) return json(res, 400, { statusCode: "404", error: "not_found", message: "Object not found" });
    try {
      await fs.access(file);
    } catch {
      return json(res, 400, { statusCode: "404", error: "not_found", message: "Object not found" });
    }
    const types = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", pdf: "application/pdf" };
    res.statusCode = 200;
    res.setHeader("content-type", types[name.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream");
    res.setHeader("cache-control", "public, max-age=3600");
    if (req.method === "HEAD") return res.end();
    return createReadStream(file).pipe(res);
  }

  // Lecture : GET /object/(authenticated/)?{bucket}/{chemin}
  if (parts[0] === "object" && ["GET", "HEAD"].includes(req.method)) {
    const rest_ = parts[1] === "authenticated" || parts[1] === "public" ? parts.slice(2) : parts.slice(1);
    const bucket = rest_[0];
    const name = rest_.slice(1).join("/");
    const file = safePath(bucket, name);
    const { status, data } = await rest("GET", `?select=id,metadata&bucket_id=eq.${bucket}&name=eq.${encodeURIComponent(name)}`, token);
    if (status >= 300 || !data?.length) return json(res, 400, { statusCode: "404", error: "not_found", message: "Object not found" });
    res.statusCode = 200;
    res.setHeader("content-type", data[0].metadata?.mimetype ?? "application/octet-stream");
    if (req.method === "HEAD") return res.end();
    return createReadStream(file).pipe(res);
  }

  return json(res, 404, { error: "not_supported", message: `${req.method} ${url.pathname}` });
}

const server = http.createServer(async (req, res) => {
  cors(req, res);
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    return res.end();
  }
  try {
    if (req.url.startsWith("/auth/v1")) return await proxy(req, res, AUTH, "/auth/v1");
    if (req.url.startsWith("/rest/v1")) return await proxy(req, res, REST, "/rest/v1");
    if (req.url.startsWith("/storage/v1")) return await storage(req, res);
    if (req.url.startsWith("/templates/")) {
      const name = path.basename(req.url);
      res.setHeader("content-type", "text/html; charset=utf-8");
      return res.end(await fs.readFile(path.join(TEMPLATES, name)));
    }
    return json(res, 404, { error: "not_found" });
  } catch (error) {
    return json(res, error.status ?? 502, { error: "gateway", message: String(error.message ?? error) });
  }
});

server.listen(PORT, "127.0.0.1", () => console.log(`Passerelle Supabase locale : http://127.0.0.1:${PORT}`));
