import type { NextRequest } from "next/server";
import { asSupervisor } from "@/lib/collect/server/guard";
import { json } from "@/lib/collect/server/http";
import { publishSurvey } from "@/lib/collect/server/service";

export function POST(request: NextRequest, ctx: RouteContext<"/api/collect/admin/surveys/[id]/publish">) {
  return asSupervisor(request, async () => {
    const { id } = await ctx.params;
    const { survey } = await publishSurvey(id);
    return json({ survey });
  });
}
