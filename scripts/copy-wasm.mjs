// Copie le module compilé vers public/ : servi tel quel, Vercel n'a pas besoin de Rust.
import { copyFileSync, mkdirSync, statSync } from "node:fs";

const from = "engine-rs/target/wasm32-unknown-unknown/release/dataclira_core.wasm";
const to = "public/engine/dataclira_core.wasm";
mkdirSync("public/engine", { recursive: true });
copyFileSync(from, to);
console.log(`${to} (${(statSync(to).size / 1024).toFixed(1)} Ko)`);
