import { handle, json, loadParsed, MAX_PAGE, visiblePublication } from "@/lib/publications/server";

/**
 * Une page de lignes d'une publication visible par l'appelant.
 * Réponse jamais mise en cache (`no-store`) : le navigateur ne garde rien une fois
 * la page fermée, sauf si l'éditeur a autorisé le téléchargement.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/publications/[id]/rows">) {
  try {
    const { id } = await ctx.params;
    const meta = await visiblePublication(id);
    const parsed = await loadParsed(meta);
    const url = new URL(request.url);
    const offset = Math.max(0, Math.trunc(Number(url.searchParams.get("offset")) || 0));
    const limit = Math.min(MAX_PAGE, Math.max(1, Math.trunc(Number(url.searchParams.get("limit")) || 50)));
    return json({
      columns: parsed.columns,
      total: parsed.rows.length,
      offset,
      rows: parsed.rows.slice(offset, offset + limit),
    });
  } catch (error) {
    return handle(error);
  }
}
