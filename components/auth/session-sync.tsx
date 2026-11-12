"use client";

import { useEffect } from "react";
import { isCloudAuthEnabled } from "@/lib/auth/mode";
import { applyAuthUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/client";

/** Sync Supabase uniquement si l’auth cloud est explicitement activée. */
export function SessionSync() {
  useEffect(() => {
    if (!isCloudAuthEnabled()) return;

    const supabase = createClient();

    void supabase.auth.getUser().then(({ data }) => {
      if (data.user) void applyAuthUser(data.user);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) void applyAuthUser(session.user);
    });

    return () => subscription.unsubscribe();
  }, []);

  return null;
}
