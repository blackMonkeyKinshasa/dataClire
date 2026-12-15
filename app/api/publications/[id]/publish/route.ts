import { handle, json, publishDraft, PublicationError, sameOrigin } from "@/lib/publications/server";

/**
 * Publie un brouillon de l'appelant après dépôt du fichier.
 * La complétude est recalculée ici : 422 `completeness_too_low` sous 90 % pour le public.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/publications/[id]/publish">) {
  try {
    if (!sameOrigin(request)) throw new PublicationError("forbidden", 403);
    const { id } = await ctx.params;
    return json({ publication: await publishDraft(id) });
  } catch (error) {
    return handle(error);
  }
}
