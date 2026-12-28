"use client";

import { useEffect } from "react";
import type { User } from "@supabase/supabase-js";
import { isCloudAuthEnabled } from "@/lib/auth/mode";
import { applyAuthUser, whenLeft } from "@/lib/auth/session";
import { openWorkspace, useAppStore } from "@/lib/store/app-store";
import { createClient } from "@/lib/supabase/client";

/** Sync Supabase uniquement si l’auth cloud est explicitement activée. */
export function SessionSync() {
  useEffect(() => {
    if (!isCloudAuthEnabled()) return;

    const supabase = createClient();

    // Chaque compte a son espace local (ADR 0028) : changer de compte recharge les
    // projets de ce compte, jamais ceux du précédent.
    async function follow(user: User | null) {
      const account = user && !user.is_anonymous ? user : null;
      if (account) return applyAuthUser(account);
      // Déconnexion depuis le studio : d'abord la page d'arrivée, puis l'espace invité.
      await whenLeft();
      await openWorkspace(null);
      if (useAppStore.getState().user) useAppStore.getState().signOut();
    }

    void supabase.auth.getUser().then(({ data }) => {
      if (data.user) void follow(data.user);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (session?.user) void follow(session.user);
      else if (event === "SIGNED_OUT") void follow(null);
    });

    return () => subscription.unsubscribe();
  }, []);

  return null;
}
