import type { NextRequest } from "next/server";
import { asSupervisor } from "@/lib/collect/server/guard";
import { json, readJson, str } from "@/lib/collect/server/http";
import { createEnumerator, listEnumerators } from "@/lib/collect/server/service";

export function GET(request: NextRequest) {
  return asSupervisor(request, async () => json({ enumerators: await listEnumerators() }));
}

/** Le code d'accès n'est renvoyé qu'ici, une seule fois. */
export function POST(request: NextRequest) {
  return asSupervisor(request, async () => {
    const body = await readJson(request, 16 * 1024);
    const result = await createEnumerator({
      name: str(body.name, 200),
      phone: str(body.phone, 60),
      // Absent : toutes les enquêtes non fermées (décidé par le serveur, pas par une
      // liste que la page n'a peut-être pas fini de charger).
      surveyIds: Array.isArray(body.surveyIds) ? body.surveyIds.map((id) => str(id, 80)) : undefined,
    });
    return json(result, { status: 201 });
  });
}
