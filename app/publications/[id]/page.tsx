import type { Metadata } from "next";
import { PublicationViewer } from "@/components/publications/publication-viewer";

export const metadata: Metadata = {
  title: "Publication — DataClira",
  // Les données d'une publication ne sont pas faites pour être indexées.
  robots: { index: false, follow: false },
};

export default async function PublicationPage({ params }: PageProps<"/publications/[id]">) {
  const { id } = await params;
  return <PublicationViewer id={id} />;
}
