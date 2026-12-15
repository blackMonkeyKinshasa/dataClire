import { downloadFile, handle, json, NO_STORE, visiblePublication } from "@/lib/publications/server";

/** Fichier CSV d'une publication, seulement si l'éditeur a choisi « lire et télécharger ». */
export async function GET(_request: Request, ctx: RouteContext<"/api/publications/[id]/download">) {
  try {
    const { id } = await ctx.params;
    const meta = await visiblePublication(id);
    if (meta.access !== "read_download") return json({ error: "download_not_allowed" }, 403);
    const file = await downloadFile(meta.storage_path!);
    const slug =
      meta.title
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .replace(/[^a-zA-Z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 60)
        .toLowerCase() || "publication";
    return new Response(file.stream(), {
      headers: {
        ...NO_STORE,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${slug}.csv"`,
      },
    });
  } catch (error) {
    return handle(error);
  }
}
