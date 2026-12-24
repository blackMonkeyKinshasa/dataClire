import os from "os";
import path from "path";
import type { NextConfig } from "next";
import { HCAPTCHA_ORIGINS } from "./lib/auth/captcha";
import { GOOGLE_GSI_ORIGINS } from "./lib/auth/google";

const isDev = process.env.NODE_ENV === "development";

/** Origines externes autorisées : uniquement Supabase, et seulement si l'auth cloud est configurée. */
function supabaseOrigins() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) return [];
  try {
    const { origin, host } = new URL(url);
    return [origin, `wss://${host}`];
  } catch {
    return [];
  }
}

/**
 * Politique de sécurité du contenu (sans nonce : pages statiques préservées).
 * - Les données sont traitées localement : aucune origine tierce pour les scripts.
 * - `'wasm-unsafe-eval'` : autorise WebAssembly (noyaux numériques Rust) sans `eval` JS.
 * - `worker-src 'self' blob:` : workers d'import et de nettoyage.
 * - `'unsafe-inline'` (scripts) : requis par Next sans nonce et par le script anti-flash
 *   de next-themes ; `'unsafe-eval'` uniquement en développement (HMR).
 */
function contentSecurityPolicy() {
  // hCaptcha (connexion par code e-mail) : seulement si une clé de site est configurée.
  const captcha = process.env.NEXT_PUBLIC_HCAPTCHA_SITE_KEY?.trim() ? HCAPTCHA_ORIGINS : [];
  // Bouton Google officiel : seulement si un ID client est configuré.
  const google = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID?.trim() ? GOOGLE_GSI_ORIGINS : [];
  const scriptSrc = ["'self'", "'unsafe-inline'", "'wasm-unsafe-eval'", ...captcha, ...google];
  const connectSrc = ["'self'", ...supabaseOrigins(), ...captcha, ...google];
  // Barre d'outils Vercel (commentaires) : déploiements de prévisualisation seulement,
  // origines données par la doc Vercel ; la production garde une politique stricte.
  const vercelToolbar = process.env.VERCEL_ENV === "preview";
  if (vercelToolbar) {
    scriptSrc.push("https://vercel.live");
    connectSrc.push("https://vercel.live", "wss://ws-us3.pusher.com");
  }
  if (isDev) {
    scriptSrc.push("'unsafe-eval'", "https://va.vercel-scripts.com");
    connectSrc.push("ws:", "wss:");
  }
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": scriptSrc,
    "style-src": ["'self'", "'unsafe-inline'", ...captcha, ...google, ...(vercelToolbar ? ["https://vercel.live"] : [])],
    // Logos d'organisation : bucket public de Supabase (ADR 0016).
    "img-src": ["'self'", "blob:", "data:", ...supabaseOrigins().filter((origin) => origin.startsWith("http")), ...(vercelToolbar ? ["https://vercel.live", "https://vercel.com"] : [])],
    // Fichiers joints des fiches (ADR 0034) : sons et vidéos du téléphone (blob:) et
    // de l'espace privé de Supabase (adresses signées).
    "media-src": ["'self'", "blob:", ...supabaseOrigins().filter((origin) => origin.startsWith("http"))],
    "font-src": ["'self'", "data:", ...(vercelToolbar ? ["https://vercel.live", "https://assets.vercel.com"] : [])],
    "connect-src": connectSrc,
    "frame-src": ["'self'", ...captcha, ...google, ...(vercelToolbar ? ["https://vercel.live"] : [])],
    "worker-src": ["'self'", "blob:"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  };
  const policy = Object.entries(directives).map(([key, values]) => `${key} ${values.join(" ")}`);
  if (!isDev) policy.push("upgrade-insecure-requests");
  return policy.join("; ");
}

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy() },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // API sensibles fermées, sauf sur ce site seulement : la position (question GPS de la
  // collecte terrain) et l'appareil photo (scan du QR code d'accès des enquêteurs).
  {
    key: "Permissions-Policy",
    value: "camera=(self), microphone=(), geolocation=(self), payment=(), usb=(), interest-cohort=()",
  },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]),
];

/**
 * Test de la collecte sur le réseau local (`npm run dev:lan`) : les téléphones
 * ouvrent l'adresse IP de l'ordinateur, que le serveur de dev doit accepter.
 */
function lanAddresses() {
  if (!isDev) return [];
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((entry) => entry && entry.family === "IPv4" && !entry.internal)
    .map((entry) => entry!.address);
}

const nextConfig: NextConfig = {
  poweredByHeader: false,
  allowedDevOrigins: lanAddresses(),
  async headers() {
    return [
      { source: "/(.*)", headers: securityHeaders },
      {
        // Bouton Google (mode fenêtre) : la fenêtre accounts.google.com doit pouvoir
        // renvoyer le jeton à la page qui l'a ouverte. Avec « same-origin », le lien est
        // coupé et la fenêtre reste blanche sur /gsi/transform. Valeur demandée par la doc
        // Google, limitée à la page de connexion (la règle ci-dessus est remplacée ici).
        source: "/login",
        headers: [{ key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" }],
      },
      {
        // Rapport PDF d'une publication : affiché dans un cadre de la page de lecture
        // (même origine seulement). Le PDF n'exécute aucun script de l'application.
        source: "/api/publications/:id/report",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'none'; form-action 'none'" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
        ],
      },
      {
        // Service worker de l'application enquêteur : toujours relu, jamais mis en cache HTTP.
        source: "/collect-sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/collect" },
        ],
      },
    ];
  },
  turbopack: {
    root: path.join(__dirname),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
