import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ProfileIllustration } from "@/components/brand/illustrations";
import { Logo } from "@/components/brand/logo";
import { ProfileCompletionForm, WelcomeAsideText } from "@/components/auth/profile-completion-form";
import { Card } from "@/components/ui/card";
import { isCloudAuthEnabled } from "@/lib/auth/mode";
import { safeNext } from "@/lib/auth/onboarding";
import { toCountryCode } from "@/lib/countries";
import { locationFromHeaders } from "@/lib/geo";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export const metadata = { title: "Bienvenue — DataClira" };

/**
 * Première connexion : l'utilisateur complète sa fiche (`profiles`, par son id) et sa
 * localisation, pré-remplie côté serveur d'après l'adresse IP (pays et ville approximatifs).
 */
export default async function WelcomePage({ searchParams }: PageProps<"/bienvenue">) {
  const params = await searchParams;
  const next = safeNext(typeof params.next === "string" ? params.next : null);

  if (!isCloudAuthEnabled()) redirect("/app");
  if (!isSupabaseConfigured()) redirect("/login");

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name, institution, discipline, country, phone, onboarded_at")
    .eq("id", user.id)
    .maybeSingle();
  if (profile?.onboarded_at) redirect(next);

  const { data: saved } = await supabase.from("profile_locations").select("country, region, city").eq("user_id", user.id).maybeSingle();
  const guess = locationFromHeaders(await headers());
  const meta = user.user_metadata ?? {};
  // À la création, la base met la partie avant « @ » comme nom provisoire : on ne la propose pas.
  const placeholderName = (user.email ?? "").split("@")[0];
  const storedName = profile?.full_name && profile.full_name !== placeholderName ? profile.full_name : "";

  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_1.1fr]">
      <aside className="theme-invert hidden flex-col justify-between bg-background p-10 text-foreground lg:flex">
        <Logo />
        <ProfileIllustration className="mx-auto w-full max-w-md" />
        <WelcomeAsideText />
      </aside>
      <main className="flex items-center justify-center p-4 sm:p-6">
        <Card className="w-full max-w-xl p-6">
          <ProfileIllustration className="mx-auto mb-4 h-28 w-auto lg:hidden" />
          <ProfileCompletionForm
            email={user.email ?? ""}
            next={next}
            initial={{
              fullName: storedName || String(meta.full_name ?? meta.name ?? ""),
              institution: profile?.institution ?? "",
              discipline: profile?.discipline ?? "",
              phone: profile?.phone ?? "",
              country: toCountryCode(saved?.country ?? profile?.country ?? guess.country ?? ""),
              region: saved?.region ?? "",
              city: saved?.city ?? guess.city ?? "",
            }}
            guess={saved ? null : guess}
          />
        </Card>
      </main>
    </div>
  );
}
