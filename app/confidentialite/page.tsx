import type { Metadata } from "next";
import { PrivacyContent } from "@/components/legal/privacy-content";

export const metadata: Metadata = {
  title: "Règles de confidentialité — Moko",
  description: "Données collectées par Moko, usage, prestataires, conservation et droits.",
};

export default function PrivacyPage() {
  return <PrivacyContent />;
}
