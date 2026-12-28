import type { Metadata } from "next";
import { TermsContent } from "@/components/legal/terms-content";

export const metadata: Metadata = {
  title: "Conditions d’utilisation — Moko",
  description: "Conditions d’utilisation du service Moko.",
};

export default function TermsPage() {
  return <TermsContent />;
}
