import { downloadFile, fileSlug, handle, NO_STORE, PublicationError, signedInUser, visiblePublication } from "@/lib/publications/server";

/**
 * Rapport PDF d'une publication visible par l'appelant (RLS vérifiée d'abord).
 * Affiché dans le lecteur de la page pour tous ceux qui peuvent le lire ;
 * `?download=1` (pièce jointe) seulement pour un utilisateur connecté (401 sinon).
 */
export async function GET(request: Request, ctx: RouteContext<"/api/publications/[id]/report">) {
  try {
    const { id } = await ctx.params;
    const download = new URL(request.url).searchParams.get("download") === "1";
    if (download && !(await signedInUser())) throw new PublicationError("sign_in_required", 401);
    const meta = await visiblePublication(id);
    const file = await downloadFile(meta.storage_path!);
    return new Response(file.stream(), {
      headers: {
        ...NO_STORE,
        "Content-Type": "application/pdf",
        "Content-Length": String(file.size),
        "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${fileSlug(meta.title)}.pdf"`,
      },
    });
  } catch (error) {
    return handle(error);
  }
}
