"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/**
 * Texte sur une seule ligne, coupé par « … » s'il est trop long.
 *
 * Comme les noms de fichiers trop longs sous Windows : au survol, le texte complet
 * s'affiche par-dessus, au même endroit (bulle `data-tip` posée « over », gérée par
 * `ActionTipLayer`). La bulle n'existe que si le texte est vraiment coupé.
 * Le texte complet reste dans la page : les lecteurs d'écran le lisent en entier.
 */
export function TruncatedText({
  text,
  children,
  className = "",
}: {
  /** Texte complet affiché dans la bulle. */
  text: string;
  /** Contenu affiché (par défaut : `text`). */
  children?: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [cut, setCut] = useState(false);

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => setCut(node.scrollWidth > node.clientWidth + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [text, children]);

  return (
    <span
      ref={ref}
      className={`block min-w-0 truncate ${className}`}
      data-tip={cut ? text : undefined}
      data-tip-place={cut ? "over" : undefined}
    >
      {children ?? text}
    </span>
  );
}
