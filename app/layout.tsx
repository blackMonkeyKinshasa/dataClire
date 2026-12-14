import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import { Toaster } from "sonner";
import { LocaleProvider } from "@/components/i18n/locale-provider";
import { ActionTipLayer } from "@/components/ui/action-tip";
import { StoreProvider } from "@/components/store-provider";
import { ThemeProvider } from "@/components/theme-provider";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "DataClira — Données de recherche propres, sans code",
  description:
    "Studio no-code local-first pour toutes les recherches scientifiques (enquêtes, essais cliniques, laboratoire, nutrition…) : collecte terrain, contrôles de saisie, nettoyage, rapport et scripts R, Stata, Python et SPSS.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="fr"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full`}
    >
      <body className="min-h-full bg-background font-sans text-foreground antialiased">
        <ThemeProvider>
          <StoreProvider>
            <LocaleProvider>{children}</LocaleProvider>
            <Toaster richColors position="top-right" />
            <ActionTipLayer />
            <Analytics />
          </StoreProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
