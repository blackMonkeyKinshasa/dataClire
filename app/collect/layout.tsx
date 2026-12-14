import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: "Collecte DataClira — Enquêteurs",
  description: "Application des enquêteurs : saisie des fiches hors ligne, envoi sécurisé au superviseur.",
  manifest: "/collect.webmanifest",
  appleWebApp: { capable: true, title: "Collecte", statusBarStyle: "default" },
  icons: { apple: "/collect-icon-192.png" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Pas de zoom automatique sur les champs, mais le zoom manuel reste possible.
  themeColor: [
    // Mêmes valeurs que --background (app/globals.css), clair et sombre.
    { media: "(prefers-color-scheme: light)", color: "#e9edf2" },
    { media: "(prefers-color-scheme: dark)", color: "#020617" },
  ],
};

export default function CollectLayout({ children }: LayoutProps<"/collect">) {
  return <main className="min-h-dvh bg-background pb-10">{children}</main>;
}
