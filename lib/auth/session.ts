import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { profileFromAuthUser } from "@/lib/auth/profile";
import { useAppStore } from "@/lib/store/app-store";

export async function applyAuthUser(user: Parameters<typeof profileFromAuthUser>[0]) {
  useAppStore.getState().signIn(profileFromAuthUser(user));
}

export async function signOutWorkbench() {
  useAppStore.getState().signOut();
  if (!isSupabaseConfigured()) return;
  const supabase = createClient();
  await supabase.auth.signOut();
}
