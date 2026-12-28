import { NextResponse, type NextRequest } from "next/server";
import { needsOnboarding, onboardingUrl, safeNext } from "@/lib/auth/onboarding";
import { recordTerms, TERMS_VERSION } from "@/lib/auth/terms";
import { createClient } from "@/lib/supabase/server";

/**
 * Retour OAuth (Google) : échange le code contre une session (cookies), puis vérifie
 * par l'id que la fiche `profiles` est complète ; sinon, passage par /bienvenue.
 * `next` n'accepte qu'un chemin relatif.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const next = safeNext(searchParams.get("next"));

  if (code) {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      // La case des conditions a été cochée avant le départ vers Google.
      if (data.user && searchParams.get("terms") === TERMS_VERSION) await recordTerms(supabase, data.user);
      const target = data.user && (await needsOnboarding(supabase, data.user.id)) ? onboardingUrl(next) : next;
      return NextResponse.redirect(`${origin}${target}`);
    }
  }
  return NextResponse.redirect(`${origin}/login?error=oauth`);
}
