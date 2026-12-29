import { isCloudAuthEnabled } from "@/lib/auth/mode";
import { profileFromAuthUser } from "@/lib/auth/profile";
import { createClient } from "@/lib/supabase/client";
import { openWorkspace, useAppStore } from "@/lib/store/app-store";

/**
 * Profil du compte connecté, une fois son espace local ouvert (ADR 0028). Attendre cette
 * fonction avant de naviguer : le studio s'affiche alors directement, sans écran de chargement.
 */
export async function applyAuthUser(user: Parameters<typeof profileFromAuthUser>[0] & { id: string }) {
  await openWorkspace(user.id);
  useAppStore.getState().signIn(profileFromAuthUser(user));
}

/** Au-delà, on ferme la session sans attendre la page d'arrivée (réseau lent ou coupé). */
const LEAVE_TIMEOUT_MS = 2_000;
let leaving: { done: Promise<void>; finish: () => void } | null = null;

/**
 * Déconnexion sans tressaillement : la page affichée ne change pas d'aspect tant que la page
 * d'arrivée n'est pas là. Le profil est retiré au moment où elle s'affiche (`finishLeaving`,
 * appelé par StoreProvider), et l'espace local du compte se ferme ensuite (SessionSync).
 * La session Supabase, elle, est fermée tout de suite.
 */
export async function signOutWorkbench(navigate: () => void) {
  if (leaving) return;
  let resolve = () => {};
  const done = new Promise<void>((ok) => (resolve = ok));
  const timer = setTimeout(() => finishLeaving(), LEAVE_TIMEOUT_MS);
  leaving = {
    done,
    finish: () => {
      clearTimeout(timer);
      leaving = null;
      useAppStore.getState().signOut();
      resolve();
    },
  };
  navigate();
  await Promise.all([done, isCloudAuthEnabled() ? createClient().auth.signOut() : null]);
}

/** La page d'arrivée est affichée (ou l'attente a trop duré). Sans déconnexion en cours : rien. */
export function finishLeaving() {
  leaving?.finish();
}

/**
 * Personne connectée, vue des pages publiques : déjà `null` pendant une déconnexion, pour que
 * la page d'arrivée s'affiche du premier coup dans sa version visiteur.
 */
export function useSiteUser() {
  const user = useAppStore((state) => state.user);
  return leaving ? null : user;
}

/** Attend la fin de la déconnexion en cours, s'il y en a une. */
export async function whenLeft() {
  await leaving?.done;
}
