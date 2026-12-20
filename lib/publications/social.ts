import { createClient } from "@/lib/supabase/client";
import { tr } from "@/lib/i18n";

/**
 * « J'aime », enregistrements et partage des publications (ADR 0018).
 * Les compteurs viennent de publication_social (sans compte : publications grand public).
 */

export type PublicationSocial = { likes: number; comments: number; liked: boolean; saved: boolean };
export const EMPTY_SOCIAL: PublicationSocial = { likes: 0, comments: 0, liked: false, saved: false };

type SocialRow = { publication_id: string; likes: number; comments: number; liked: boolean; saved: boolean };

export async function publicationSocial(ids: string[]): Promise<Record<string, PublicationSocial>> {
  const unique = [...new Set(ids)].slice(0, 100);
  if (!unique.length) return {};
  const { data, error } = await createClient().rpc("publication_social", { p_ids: unique });
  if (error) throw error;
  return Object.fromEntries(
    ((data ?? []) as SocialRow[]).map((row) => [row.publication_id, { likes: row.likes, comments: row.comments, liked: row.liked, saved: row.saved }]),
  );
}

export async function toggleLike(id: string): Promise<{ liked: boolean; likes: number }> {
  const { data, error } = await createClient().rpc("toggle_publication_like", { p_publication: id });
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as { liked: boolean; likes: number };
  return { liked: Boolean(row?.liked), likes: Number(row?.likes) || 0 };
}

export async function toggleSave(id: string): Promise<boolean> {
  const { data, error } = await createClient().rpc("toggle_publication_save", { p_publication: id });
  if (error) throw error;
  return Boolean(data);
}

export async function savedPublicationIds(): Promise<string[]> {
  const { data, error } = await createClient().rpc("my_saved_publications");
  if (error) throw error;
  return ((data ?? []) as { publication_id: string }[]).map((row) => row.publication_id);
}

/** Adresse publique d'une publication (toujours l'origine de la page, jamais une entrée). */
export function publicationUrl(origin: string, id: string): string {
  return new URL(`/publications/${encodeURIComponent(id)}`, origin).toString();
}

export type ShareTarget = { id: "whatsapp" | "linkedin" | "x" | "facebook" | "telegram" | "email"; label: string; href: string };

/** Liens de partage vers les réseaux : chacun reçoit seulement l'adresse et le titre. */
export function shareTargets(url: string, title: string): ShareTarget[] {
  const u = encodeURIComponent(url);
  const t = encodeURIComponent(title);
  const both = encodeURIComponent(`${title} — ${url}`);
  return [
    { id: "whatsapp", label: "WhatsApp", href: `https://wa.me/?text=${both}` },
    { id: "linkedin", label: "LinkedIn", href: `https://www.linkedin.com/sharing/share-offsite/?url=${u}` },
    { id: "x", label: "X", href: `https://x.com/intent/post?url=${u}&text=${t}` },
    { id: "facebook", label: "Facebook", href: `https://www.facebook.com/sharer/sharer.php?u=${u}` },
    { id: "telegram", label: "Telegram", href: `https://t.me/share/url?url=${u}&text=${t}` },
    {
      id: "email",
      label: tr("E-mail", "Email"),
      href: `mailto:?subject=${t}&body=${encodeURIComponent(tr(`À lire sur DataClira : ${title}\n${url}`, `Worth reading on DataClira: ${title}\n${url}`))}`,
    },
  ];
}

export function socialError(error: unknown): string {
  const message = (error as { message?: string; code?: string })?.message ?? "";
  const code = (error as { code?: string })?.code;
  if (message.startsWith("rate_limited")) return tr("Trop d'actions d'un coup : réessayez plus tard.", "Too many actions at once: try again later.");
  if (code === "42501") return tr("Connectez-vous avec votre compte pour cela.", "Sign in with your account for this.");
  if (code === "P0002") return tr("Publication introuvable.", "Publication not found.");
  return tr("Action impossible, réessayez.", "Could not do that, try again.");
}
