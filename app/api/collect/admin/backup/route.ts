import type { NextRequest } from "next/server";
import { asSupervisor } from "@/lib/collect/server/guard";
import { json, readJson } from "@/lib/collect/server/http";
import { importBackup } from "@/lib/collect/server/service";

/** Import de la sauvegarde d'un téléphone (fichier JSON exporté par l'enquêteur). */
export function POST(request: NextRequest) {
  return asSupervisor(request, async () => json(await importBackup(await readJson(request, 20 * 1024 * 1024))));
}
