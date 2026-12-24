import type { NextRequest } from "next/server";
import { asSupervisor } from "@/lib/collect/server/guard";
import { NO_STORE } from "@/lib/collect/server/http";
import { readMedia } from "@/lib/collect/server/media";

/**
 * Fichier joint d'une fiche, pour le superviseur connecté (ADR 0034). Servi tel quel,
 * sans être interprété par le navigateur : type déclaré par la question, « nosniff »,
 * et jamais exécuté (CSP sandbox) ; `?download=1` force le téléchargement.
 */
export function GET(request: NextRequest, ctx: { params: Promise<{ id: string; submission: string; file: string }> }) {
  return asSupervisor(request, async () => {
    const { id, submission, file } = await ctx.params;
    const media = await readMedia(id, submission, file);
    const download = request.nextUrl.searchParams.get("download") === "1";
    return new Response(new Uint8Array(media.data), {
      headers: {
        ...NO_STORE,
        "Content-Type": media.mime,
        "Content-Length": String(media.data.byteLength),
        "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${file}"`,
        "Content-Security-Policy": "sandbox; default-src 'none'; img-src 'self'; media-src 'self'",
        "Cross-Origin-Resource-Policy": "same-origin",
      },
    });
  });
}
