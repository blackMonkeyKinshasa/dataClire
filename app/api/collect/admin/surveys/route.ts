import type { NextRequest } from "next/server";
import { asSupervisor } from "@/lib/collect/server/guard";
import { json, readJson, str } from "@/lib/collect/server/http";
import { createSurvey, surveySummaries } from "@/lib/collect/server/service";

export function GET(request: NextRequest) {
  return asSupervisor(request, async () => json({ surveys: await surveySummaries() }));
}

export function POST(request: NextRequest) {
  return asSupervisor(request, async () => {
    const body = await readJson(request, 512 * 1024);
    const survey = await createSurvey({
      title: str(body.title, 200),
      description: str(body.description, 2000),
      draft: body.draft as never,
    });
    return json({ survey }, { status: 201 });
  });
}
