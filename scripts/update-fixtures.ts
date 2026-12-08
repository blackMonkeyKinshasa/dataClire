/**
 * Régénère `expected.json` de chaque cas de conformité avec le moteur de référence (TS).
 *
 * À n'utiliser que pour un nouveau cas, ou après un changement de comportement VOULU
 * (nouvelle dsl_version). Relire le diff de chaque expected.json avant de le committer :
 * ce fichier est le contrat que les autres moteurs devront respecter.
 *
 *   npm run conformance:update            → tous les cas
 *   npm run conformance:update -- 008     → cas dont le nom contient « 008 »
 */
import { writeFileSync } from "node:fs";
import { listFixtures, runFixture } from "@/lib/engine/conformance";

const filter = process.argv[2];
let written = 0;
for (const fixture of listFixtures()) {
  if (filter && !fixture.name.includes(filter)) continue;
  const rows = runFixture(fixture);
  writeFileSync(fixture.expectedPath, JSON.stringify(rows, null, 2) + "\n", "utf8");
  written += 1;
  console.log(`${fixture.name} : ${rows.length} ligne(s)`);
}
console.log(`${written} fichier(s) expected.json écrit(s).`);
