import { isCloudAuthEnabled } from "@/lib/auth/mode";
import { profileFromAuthUser } from "@/lib/auth/profile";
import { createClient } from "@/lib/supabase/client";
import { useAppStore } from "@/lib/store/app-store";

export async function applyAuthUser(user: Parameters<typeof profileFromAuthUser>[0]) {
  useAppStore.getState().signIn(profileFromAuthUser(user));
}

export async function signOutWorkbench() {
  useAppStore.getState().signOut();
  if (!isCloudAuthEnabled()) return;
  const supabase = createClient();
  await supabase.auth.signOut();
}
