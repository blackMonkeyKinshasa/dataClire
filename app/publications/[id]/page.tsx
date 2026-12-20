import type { Metadata } from "next";
import { PublicationViewer } from "@/components/publications/publication-viewer";
import { isSupabaseConfigured, supabasePublicEnv } from "@/lib/supabase/env";

const BASE: Metadata = {
  title: "Publication — DataClira",
  // Les données d'une publication ne sont pas faites pour être indexées.
  robots: { index: false, follow: false },
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Aperçu du lien partagé (WhatsApp, LinkedIn, X…) : titre, éditeur et résumé, pour une
 * publication grand public seulement. Lu sans session, avec la clé publique : une
 * publication interne ne donne jamais plus que le titre générique.
 */
export async function generateMetadata({ params }: PageProps<"/publications/[id]">): Promise<Metadata> {
  const { id } = await params;
  if (!UUID.test(id) || !isSupabaseConfigured()) return BASE;
  try {
    const { url, publishableKey } = supabasePublicEnv();
    const query = new URLSearchParams({
      id: `eq.${id}`,
      status: "eq.published",
      visibility: "eq.public",
      select: "title,summary,publisher",
    });
    const response = await fetch(`${url}/rest/v1/publications?${query}`, {
      headers: { apikey: publishableKey, Authorization: `Bearer ${publishableKey}` },
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) return BASE;
    const [row] = (await response.json()) as { title: string; summary: string; publisher: string }[];
    if (!row) return BASE;
    const description = (row.summary || `Rapport de recherche publié par ${row.publisher} sur DataClira.`).slice(0, 200);
    return {
      ...BASE,
      title: `${row.title} — ${row.publisher}`,
      description,
      openGraph: { type: "article", siteName: "DataClira", title: row.title, description },
      twitter: { card: "summary", title: row.title, description },
    };
  } catch {
    return BASE;
  }
}

export default async function PublicationPage({ params }: PageProps<"/publications/[id]">) {
  const { id } = await params;
  return <PublicationViewer id={id} />;
}
