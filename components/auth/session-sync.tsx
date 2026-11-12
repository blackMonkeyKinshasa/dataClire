"use client";

import { useEffect } from "react";
import { applyAuthUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { useAppStore } from "@/lib/store/app-store";

export function SessionSync() {
  useEffect(() => {
    if (!isSupabaseConfigured()) return;

    const supabase = createClient();

    void supabase.auth.getUser().then(({ data }) => {
      if (data.user) {
        void applyAuthUser(data.user);
        return;
      }
      if (useAppStore.getState().user) {
        useAppStore.getState().signOut();
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (session?.user) {
        void applyAuthUser(session.user);
        return;
      }
      if (event === "SIGNED_OUT") {
        useAppStore.getState().signOut();
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  return null;
}
