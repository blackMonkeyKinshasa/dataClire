"use client";

import { useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Fenêtre modale de l'application, sur le `<dialog>` natif ouvert par `showModal()`.
 *
 * Le navigateur s'occupe de ce qu'on refaisait à la main (guide « dialog » de
 * Modern Web Guidance) : page derrière inerte (ni clavier, ni lecteur d'écran),
 * focus gardé dans la fenêtre, Échap et geste « retour », focus rendu au bouton
 * qui l'a ouverte, couche supérieure (pas de z-index).
 *
 * Focus initial : `data-autofocus` sur le premier champ, ou sur l'action sûre d'une
 * confirmation (« Annuler »). Sans lui, le navigateur place le focus sur la fenêtre.
 *
 * Usage : monter le composant quand la fenêtre doit s'afficher, le démonter pour
 * la fermer. `onDismiss` est appelé quand l'utilisateur veut la quitter (Échap,
 * retour, clic à l'extérieur si `closedBy="any"`) : au parent de la démonter,
 * ou de demander d'abord confirmation (formulaire modifié).
 *
 * Pas de role="dialog" ni d'aria-modal : `<dialog>` modal les fournit déjà.
 */
export function Modal({
  id,
  onDismiss,
  closedBy = "closerequest",
  labelledBy,
  label,
  describedBy,
  role,
  className,
  style,
  children,
}: {
  id?: string;
  onDismiss: () => void;
  /** « any » : aussi un clic à l'extérieur. « closerequest » : Échap et retour seulement. */
  closedBy?: "any" | "closerequest";
  labelledBy?: string;
  /** Nom de la fenêtre quand elle n'a pas de titre visible. */
  label?: string;
  describedBy?: string;
  /** « alertdialog » pour une confirmation. */
  role?: "alertdialog";
  className?: string;
  /** Variables CSS propres à une fenêtre (ex. largeur du menu pour un panneau latéral). */
  style?: CSSProperties;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const dismiss = useRef(onDismiss);
  useEffect(() => {
    dismiss.current = onDismiss;
  });

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (!dialog.open) {
      dialog.showModal();
      // React n'écrit pas l'attribut `autofocus` (il appelle focus() au montage, quand la
      // fenêtre est encore fermée) : on marque le champ voulu avec `data-autofocus`.
      dialog.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    }

    // Échap, geste « retour », clic extérieur (closedby natif) : le parent décide.
    const onCancel = (event: Event) => {
      event.preventDefault();
      dismiss.current();
    };
    dialog.addEventListener("cancel", onCancel);

    // Safari n'a pas `closedby` : clic extérieur testé sur la position du pointeur
    // (pas sur la cible : le <dialog> est aussi la cible de ses propres marges).
    // Appui ET relâchement dehors, pour qu'une sélection de texte qui déborde ne ferme rien.
    let pressedOutside = false;
    const outside = (event: PointerEvent) => {
      const box = dialog.getBoundingClientRect();
      return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
    };
    const onDown = (event: PointerEvent) => {
      pressedOutside = outside(event);
    };
    const onUp = (event: PointerEvent) => {
      if (pressedOutside && outside(event)) dismiss.current();
      pressedOutside = false;
    };
    const lightDismissFallback = closedBy === "any" && !("closedBy" in HTMLDialogElement.prototype);
    if (lightDismissFallback) {
      dialog.addEventListener("pointerdown", onDown);
      dialog.addEventListener("pointerup", onUp);
    }

    return () => {
      dialog.removeEventListener("cancel", onCancel);
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointerup", onUp);
      // Avant le retrait du DOM : le navigateur rend le focus au bouton d'origine.
      // Fenêtres imbriquées fermées dans le même rendu (confirmation « Abandonner » puis
      // formulaire) : React nettoie le parent d'abord. On ferme d'abord les enfants,
      // sinon le dernier à se fermer renverrait le focus vers un champ déjà retiré.
      for (const nested of dialog.querySelectorAll("dialog[open]")) (nested as HTMLDialogElement).close();
      if (dialog.open) dialog.close();
    };
  }, [closedBy]);

  return (
    <dialog
      ref={ref}
      id={id}
      {...({ closedby: closedBy } as Record<string, string>)}
      role={role}
      aria-labelledby={labelledBy}
      aria-label={label}
      aria-describedby={describedBy}
      className={cn("modal-dialog", className)}
      style={style}
    >
      {children}
    </dialog>
  );
}
