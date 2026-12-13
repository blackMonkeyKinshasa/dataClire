import type { NextRequest } from "next/server";
import { asSupervisor } from "@/lib/collect/server/guard";
import { json } from "@/lib/collect/server/http";
import { surveyData } from "@/lib/collect/server/service";

export function GET(request: NextRequest, ctx: RouteContext<"/api/collect/admin/surveys/[id]/submissions">) {
  return asSupervisor(request, async () => {
    const { id } = await ctx.params;
    return json(await surveyData(id));
  });
}
