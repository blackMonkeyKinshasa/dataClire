import { handle, json, parseDeclared, publishDraft, PublicationError, sameOrigin } from "@/lib/publications/server";

/**
 * Publie un brouillon de l'appelant après dépôt du rapport PDF.
 * Le fichier est vérifié ici (signature PDF, taille) ; 422 `completeness_too_low`
 * sous 90 % de cellules remplies pour le grand public.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/publications/[id]/publish">) {
  try {
    if (!sameOrigin(request)) throw new PublicationError("forbidden", 403);
    const { id } = await ctx.params;
    const declared = parseDeclared(await request.json().catch(() => null));
    return json({ publication: await publishDraft(id, declared) });
  } catch (error) {
    return handle(error);
  }
}
