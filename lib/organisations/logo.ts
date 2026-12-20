import { createClient } from "@/lib/supabase/client";

/** Logos d'organisation (bucket public « org-logos », ADR 0016). */
export const LOGO_MAX_BYTES = 512 * 1024;
const TYPES: Record<string, "png" | "jpg" | "webp"> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

export function orgLogoUrl(path: string | null | undefined): string | null {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!path || !base) return null;
  return `${base.replace(/\/$/, "")}/storage/v1/object/public/org-logos/${path.split("/").map(encodeURIComponent).join("/")}`;
}

export type LogoProblem = "type" | "size" | "dimensions";

/** Contrôle avant envoi : PNG, JPEG ou WebP, 512 Kio, au moins 64 px de côté. */
export async function checkLogoFile(file: File): Promise<LogoProblem | null> {
  if (!TYPES[file.type]) return "type";
  if (file.size > LOGO_MAX_BYTES) return "size";
  try {
    const bitmap = await createImageBitmap(file);
    const ok = bitmap.width >= 64 && bitmap.height >= 64;
    bitmap.close();
    return ok ? null : "dimensions";
  } catch {
    return "type";
  }
}

/** Dépose le fichier puis l'enregistre comme logo ; l'ancien fichier est supprimé ensuite. */
export async function uploadOrgLogo(orgId: string, file: File, previous: string | null): Promise<string> {
  const supabase = createClient();
  const path = `${orgId}/logo-${Date.now()}.${TYPES[file.type]}`;
  const upload = await supabase.storage.from("org-logos").upload(path, file, { contentType: file.type, upsert: false });
  if (upload.error) throw upload.error;
  const { error } = await supabase.rpc("set_org_logo", { p_org: orgId, p_path: path });
  if (error) {
    await supabase.storage.from("org-logos").remove([path]);
    throw error;
  }
  if (previous && previous !== path) await supabase.storage.from("org-logos").remove([previous]);
  return path;
}

export async function removeOrgLogo(orgId: string, previous: string) {
  const supabase = createClient();
  const { error } = await supabase.rpc("set_org_logo", { p_org: orgId, p_path: null });
  if (error) throw error;
  await supabase.storage.from("org-logos").remove([previous]);
}

/** Chemin du logo d'une organisation (`null` : pas de logo ou organisation illisible). */
export async function orgLogoPath(orgId: string): Promise<string | null> {
  const { data } = await createClient().from("organizations").select("logo_path").eq("id", orgId).maybeSingle();
  return (data as { logo_path: string | null } | null)?.logo_path ?? null;
}
