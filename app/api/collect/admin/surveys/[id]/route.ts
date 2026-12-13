import type { NextRequest } from "next/server";
import { asSupervisor } from "@/lib/collect/server/guard";
import { json, readJson, str } from "@/lib/collect/server/http";
import { requireSurvey, updateSurvey } from "@/lib/collect/server/service";
import { getCollectStore } from "@/lib/collect/server/store";
import type { SurveyStatus } from "@/lib/collect/types";

export function GET(request: NextRequest, ctx: RouteContext<"/api/collect/admin/surveys/[id]">) {
  return asSupervisor(request, async () => {
    const { id } = await ctx.params;
    const survey = await requireSurvey(id);
    return json({ survey, submissions: await getCollectStore().countSubmissions(id) });
  });
}

export function PATCH(request: NextRequest, ctx: RouteContext<"/api/collect/admin/surveys/[id]">) {
  return asSupervisor(request, async () => {
    const { id } = await ctx.params;
    const body = await readJson(request, 512 * 1024);
    const survey = await updateSurvey(id, {
      title: typeof body.title === "string" ? str(body.title, 200) : undefined,
      description: typeof body.description === "string" ? str(body.description, 2000) : undefined,
      draft: body.draft,
      status: typeof body.status === "string" ? (body.status as SurveyStatus) : undefined,
    });
    return json({ survey });
  });
}
