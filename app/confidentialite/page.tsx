import type { Metadata } from "next";
import { PrivacyContent } from "@/components/legal/privacy-content";

export const metadata: Metadata = {
  title: "Règles de confidentialité — DataClira",
  description: "Données collectées par DataClira, usage, prestataires, conservation et droits.",
};

export default function PrivacyPage() {
  return <PrivacyContent />;
}
