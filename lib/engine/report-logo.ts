import type { ReportImage } from "@/lib/engine/report-export";

/** Taille du logo dans les rapports : assez net à l'impression, léger dans le fichier. */
export const REPORT_LOGO_MAX = { width: 600, height: 240 };

/** Dimensions réduites qui tiennent dans le cadre, sans agrandir. */
export function fitLogo(width: number, height: number, max = REPORT_LOGO_MAX): { width: number; height: number } {
  const scale = Math.min(1, max.width / Math.max(1, width), max.height / Math.max(1, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Convertit une image (PNG, JPEG, WebP) en PNG réduit, prêt pour l'en-tête d'un rapport. */
export async function reportLogo(image: Blob): Promise<ReportImage> {
  const bitmap = await createImageBitmap(image);
  const size = fitLogo(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas");
  context.drawImage(bitmap, 0, 0, size.width, size.height);
  bitmap.close();
  const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!png) throw new Error("png");
  return { png: new Uint8Array(await png.arrayBuffer()), ...size };
}

/** Logo téléchargé depuis son adresse publique ; `null` si absent ou illisible. */
export async function reportLogoFromUrl(url: string | null): Promise<ReportImage | null> {
  if (!url) return null;
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    return await reportLogo(await response.blob());
  } catch {
    return null;
  }
}
