/**
 * Ajoute les variables non secrètes nécessaires au mode local-first sur Vercel.
 * Prérequis : `npx vercel login` puis `npx vercel link` dans ce repo.
 *
 * Usage : node scripts/vercel-env-local-first.mjs
 */
import { spawnSync } from "node:child_process";

const targets = "production,preview,development";

/** Placeholders Prisma : requis par `prisma generate` au build, sans connexion réelle. */
const vars = {
  NEXT_PUBLIC_AUTH_ENABLED: "false",
  NEXT_PUBLIC_APP_URL: "https://dataclera.vercel.app",
  DATABASE_URL: "postgresql://build:build@127.0.0.1:5432/dataclera_build?schema=public",
  DIRECT_URL: "postgresql://build:build@127.0.0.1:5432/dataclera_build?schema=public",
};

function addEnv(name, value) {
  const result = spawnSync(
    "npx",
    [
      "vercel",
      "env",
      "add",
      name,
      "--environment",
      targets,
      "--value",
      value,
      "--yes",
      "--force",
      "--no-sensitive",
    ],
    { encoding: "utf8", shell: true },
  );
  const out = `${result.stdout ?? ""}${result.stderr ?? ""}`.trim();
  if (result.status !== 0) {
    console.error(`✗ ${name}\n${out}`);
    return false;
  }
  console.log(`✓ ${name}`);
  return true;
}

let ok = true;
for (const [name, value] of Object.entries(vars)) {
  if (!addEnv(name, value)) ok = false;
}

if (!ok) {
  console.error(
    "\nÉchec partiel. Connecte Vercel (`npx vercel login` + `npx vercel link`) puis relance.",
  );
  process.exit(1);
}

console.log("\nVariables local-first poussées. Redéploie Production pour les prendre en compte.");
console.log(
  "Ne pas ajouter les clés Supabase/Stripe tant que NEXT_PUBLIC_AUTH_ENABLED=false.",
);
