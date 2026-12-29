import type { MetadataRoute } from "next";

/**
 * Moko installable comme une application (ordinateur et téléphone) : Chrome et Edge
 * proposent « Installer », Safari « Ajouter au Dock » ou « Sur l'écran d'accueil ».
 * L'application terrain garde son propre manifeste (`/collect.webmanifest`, hors ligne).
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/app",
    name: "Moko",
    short_name: "Moko",
    description: "Données de recherche propres, sans code : projets, collecte terrain, suivi, analyse et rapports.",
    start_url: "/app",
    scope: "/",
    display: "standalone",
    display_override: ["window-controls-overlay", "standalone"],
    background_color: "#0f1a2b",
    theme_color: "#0e7490",
    lang: "fr",
    categories: ["productivity", "education", "medical"],
    icons: [
      { src: "/brand/moko-logo-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/brand/moko-logo-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
    shortcuts: [
      { name: "Projets", url: "/app" },
      { name: "Collecte terrain", url: "/app/collect" },
      { name: "Application terrain (enquêteurs)", url: "/collect" },
    ],
  };
}
