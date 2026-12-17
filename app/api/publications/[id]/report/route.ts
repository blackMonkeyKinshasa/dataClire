import { downloadFile, fileSlug, handle, NO_STORE, visiblePublication } from "@/lib/publications/server";

/**
 * Rapport PDF d'une publication visible par l'appelant (RLS vérifiée d'abord).
 * `?download=1` : pièce jointe ; sinon affiché dans le lecteur de la page.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/publications/[id]/report">) {
  try {
    const { id } = await ctx.params;
    const meta = await visiblePublication(id);
    const file = await downloadFile(meta.storage_path!);
    const download = new URL(request.url).searchParams.get("download") === "1";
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
