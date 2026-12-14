"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Bulles d'information des boutons d'action.
 *
 * Un seul composant pour toute l'application : tout élément portant `data-tip="…"`
 * affiche une bulle au survol (après un court délai, pour ne pas gêner) et dès qu'il
 * reçoit le focus au clavier. Le texte est aussi exposé aux lecteurs d'écran via
 * `aria-description` (posé par `Button` / `LinkButton`).
 *
 * WCAG 1.4.13 : la bulle se ferme avec Échap, et la souris peut s'y poser pour la lire
 * (délai de grâce entre le bouton et la bulle). Seule la bulle « par-dessus » (nom
 * tronqué) laisse passer les clics : elle couvre exactement le texte qu'elle complète.
 */
const SHOW_DELAY_MS = 350;
/** Le temps de passer du bouton à la bulle : elle reste ouverte si la souris y arrive. */
const HIDE_GRACE_MS = 200;
const GAP = 8;
const MARGIN = 8;
/** Marge intérieure de la bulle « par-dessus » : le texte tombe pile sur le texte coupé. */
const OVER_PAD_X = 6;
const OVER_PAD_Y = 3;

type Tip = { text: string; target: HTMLElement; over: boolean };
type Place = { tip: Tip; top: number; left: number; below: boolean };

function tipTarget(node: EventTarget | null): HTMLElement | null {
  return node instanceof Element ? (node.closest("[data-tip]") as HTMLElement | null) : null;
}

export function ActionTipLayer() {
  const [tip, setTip] = useState<Tip | null>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const timer = useRef<number | null>(null);
  const hideTimer = useRef<number | null>(null);
  const current = useRef<HTMLElement | null>(null);

  useEffect(() => {
    function clearTimer() {
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = null;
    }
    function cancelHide() {
      if (hideTimer.current !== null) window.clearTimeout(hideTimer.current);
      hideTimer.current = null;
    }
    function hide() {
      clearTimer();
      cancelHide();
      current.current = null;
      setTip(null);
    }
    function hideSoon() {
      clearTimer();
      cancelHide();
      hideTimer.current = window.setTimeout(hide, HIDE_GRACE_MS);
    }
    const inBubble = (node: EventTarget | null) => node instanceof Node && !!bubbleRef.current?.contains(node);
    function show(target: HTMLElement, delay: number) {
      const text = target.dataset.tip?.trim();
      if (!text) return;
      clearTimer();
      current.current = target;
      timer.current = window.setTimeout(() => {
        if (current.current === target && target.isConnected)
          setTip({ text, target, over: target.dataset.tipPlace === "over" });
      }, delay);
    }
    function onOver(event: PointerEvent) {
      // Au doigt, la bulle resterait collée : on s'en tient au survol souris / stylet.
      if (event.pointerType === "touch") return;
      // Souris sur la bulle ouverte : elle reste.
      if (inBubble(event.target)) return cancelHide();
      const target = tipTarget(event.target);
      if (target && target === current.current) return cancelHide();
      if (!target) {
        if (current.current) hideSoon();
        return;
      }
      cancelHide();
      show(target, SHOW_DELAY_MS);
    }
    function onOut(event: PointerEvent) {
      const from = tipTarget(event.target);
      const to = tipTarget(event.relatedTarget);
      if (from && from !== to && !inBubble(event.relatedTarget)) hideSoon();
    }
    function onFocusIn(event: FocusEvent) {
      const target = tipTarget(event.target);
      if (!target) return;
      // Seulement au clavier (pas après un clic souris).
      if (!(event.target as Element).matches?.(":focus-visible")) return;
      show(target, 0);
    }
    function follow() {
      // Au défilement, la bulle suit son bouton ; elle se ferme s'il sort de l'écran.
      setTip((value) => {
        if (!value) return value;
        const rect = value.target.getBoundingClientRect();
        const visible = value.target.isConnected && rect.bottom > 0 && rect.top < window.innerHeight;
        return visible ? { ...value } : null;
      });
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") hide();
    }
    document.addEventListener("pointerover", onOver);
    document.addEventListener("pointerout", onOut);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", hide);
    function onPointerDown(event: PointerEvent) {
      // Clic dans la bulle (sélectionner le texte) : elle reste.
      if (!inBubble(event.target)) hide();
    }
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", follow, true);
    window.addEventListener("resize", follow);
    return () => {
      clearTimer();
      cancelHide();
      document.removeEventListener("pointerover", onOver);
      document.removeEventListener("pointerout", onOut);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", hide);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", follow, true);
      window.removeEventListener("resize", follow);
    };
  }, []);

  useLayoutEffect(() => {
    if (!tip) return;
    const bubble = bubbleRef.current;
    if (!bubble) return;
    // Au-dessus du bouton ; en dessous s'il manque la place. Toujours dans l'écran.
    const rect = tip.target.getBoundingClientRect();
    const { width, height } = bubble.getBoundingClientRect();
    if (tip.over) {
      // Texte coupé : le nom complet se pose sur le nom tronqué, comme sous Windows.
      const top = Math.min(Math.max(MARGIN, rect.top - OVER_PAD_Y), window.innerHeight - height - MARGIN);
      const left = Math.min(Math.max(MARGIN, rect.left - OVER_PAD_X), window.innerWidth - width - MARGIN);
      setPlace({ tip, top, left, below: false });
      return;
    }
    const below = rect.top - GAP - height < MARGIN;
    const top = below ? rect.bottom + GAP : rect.top - GAP - height;
    const centered = rect.left + rect.width / 2 - width / 2;
    const left = Math.min(Math.max(MARGIN, centered), window.innerWidth - width - MARGIN);
    setPlace({ tip, top, left, below });
  }, [tip]);

  if (!tip || typeof document === "undefined") return null;
  // Position mesurée pour une autre bulle : on attend la nouvelle mesure.
  const placed = place?.tip === tip ? place : null;
  if (tip.over) {
    const style = window.getComputedStyle(tip.target);
    return createPortal(
      <div
        ref={bubbleRef}
        role="tooltip"
        className="pointer-events-none fixed z-200 rounded-md border border-border bg-popover text-popover-foreground shadow-lg"
        style={{
          top: placed?.top ?? 0,
          left: placed?.left ?? 0,
          padding: `${OVER_PAD_Y - 1}px ${OVER_PAD_X - 1}px`,
          // Part du début du nom et va à la ligne avant le bord de l'écran.
          maxWidth: Math.max(
            Math.min(320, window.innerWidth - MARGIN * 2),
            window.innerWidth - tip.target.getBoundingClientRect().left + OVER_PAD_X - MARGIN,
          ),
          overflowWrap: "anywhere",
          font: style.font,
          letterSpacing: style.letterSpacing,
          color: style.color,
          visibility: placed ? "visible" : "hidden",
        }}
      >
        {tip.text}
      </div>,
      document.body,
    );
  }
  return createPortal(
    <div
      ref={bubbleRef}
      role="tooltip"
      className="fixed z-200 max-w-72 rounded-xl border border-border bg-popover px-3 py-2 text-left text-xs leading-relaxed text-popover-foreground shadow-lg"
      style={{
        top: placed?.top ?? 0,
        left: placed?.left ?? 0,
        // Mesurée avant d'être montrée : pas de saut visible.
        visibility: placed ? "visible" : "hidden",
      }}
    >
      {/* Espace insécable avant ; : ! ? » : la ponctuation ne passe pas seule à la ligne. */}
      {tip.text.replace(/ ([;:!?»])/g, "\u00a0$1")}
    </div>,
    document.body,
  );
}

/** Attributs d'une bulle pour un élément qui n'est pas un `Button` (bouton brut, lien). */
export function tipProps(text: string) {
  return { "data-tip": text, "aria-description": text };
}
