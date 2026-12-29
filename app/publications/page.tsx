import type { Metadata } from "next";
import { PublicationsList } from "@/components/publications/publications-list";

export const metadata: Metadata = {
  title: "Publications — Moko",
  description: "Bases de recherche nettoyées publiées par les membres de Moko, consultables en lecture seule.",
};

export default function PublicationsPage() {
  return <PublicationsList />;
}
