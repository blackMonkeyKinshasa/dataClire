import type { NextRequest } from "next/server";
import { asSupervisor } from "@/lib/collect/server/guard";
import { json, readJson, str } from "@/lib/collect/server/http";
import { updateEnumerator } from "@/lib/collect/server/service";

export function PATCH(request: NextRequest, ctx: RouteContext<"/api/collect/admin/enumerators/[id]">) {
  return asSupervisor(request, async () => {
    const { id } = await ctx.params;
    const body = await readJson(request, 16 * 1024);
    const result = await updateEnumerator(id, {
      name: typeof body.name === "string" ? str(body.name, 200) : undefined,
      phone: typeof body.phone === "string" ? str(body.phone, 60) : undefined,
      surveyIds: Array.isArray(body.surveyIds) ? body.surveyIds.map((value) => str(value, 80)) : undefined,
      active: typeof body.active === "boolean" ? body.active : undefined,
      newCode: body.newCode === true,
    });
    return json(result);
  });
}
