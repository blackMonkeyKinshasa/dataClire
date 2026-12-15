import type { Metadata } from "next";
import { PublicationsList } from "@/components/publications/publications-list";

export const metadata: Metadata = {
  title: "Publications — DataClira",
  description: "Bases de recherche nettoyées publiées par les membres de DataClira, consultables en lecture seule.",
};

export default function PublicationsPage() {
  return <PublicationsList />;
}
