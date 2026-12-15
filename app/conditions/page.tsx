import type { Metadata } from "next";
import { TermsContent } from "@/components/legal/terms-content";

export const metadata: Metadata = {
  title: "Conditions d’utilisation — DataClira",
  description: "Conditions d’utilisation du service DataClira.",
};

export default function TermsPage() {
  return <TermsContent />;
}
