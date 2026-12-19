"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { CircleHelp } from "lucide-react";
import { tr } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type FieldHelpProps = {
  /** Texte court : à quoi sert le champ / l’option, et dans quel cas. */
  text: string;
  label?: string;
  className?: string;
  side?: "top" | "bottom";
};

export function FieldHelp({ text, label, className, side = "top" }: FieldHelpProps) {
  label ??= tr("Aide", "Help");
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const rootRef = useRef<HTMLSpanElement>(null);
  const tipRef = useRef<HTMLSpanElement>(null);
  const panelId = useId();
  // Délai de grâce : la souris doit pouvoir passer du bouton à la bulle sans qu'elle se
  // ferme (WCAG 1.4.13, contenu survolable).
  const hideTimer = useRef<number | null>(null);
  function keepOpen() {
    if (hideTimer.current !== null) window.clearTimeout(hideTimer.current);
    hideTimer.current = null;
    setOpen(true);
  }
  function closeSoon() {
    if (pinned) return;
    if (hideTimer.current !== null) window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setOpen(false), 200);
  }
  useEffect(
    () => () => {
      if (hideTimer.current !== null) window.clearTimeout(hideTimer.current);
    },
    [],
  );

  useLayoutEffect(() => {
    // Fermé : l'infobulle n'est pas rendue (`open && coords`). À la réouverture,
    // `place()` repositionne avant le rendu à l'écran (layout effect).
    if (!open) return;
    function place() {
      const button = rootRef.current?.querySelector("button");
      if (!button) return;
      const rect = button.getBoundingClientRect();
      setCoords({
        top: side === "top" ? rect.top - 6 : rect.bottom + 6,
        left: rect.left + rect.width / 2,
      });
    }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, side, text]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || tipRef.current?.contains(target)) return;
      setOpen(false);
      setPinned(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        setPinned(false);
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const tooltip =
    open && coords && typeof document !== "undefined"
      ? createPortal(
          <span
            ref={tipRef}
            id={panelId}
            role="tooltip"
            className={cn(
              "pointer-events-auto fixed z-200 w-72 max-w-[calc(100vw-1rem)] whitespace-pre-line rounded-xl border border-border bg-popover p-3 text-left text-xs leading-relaxed text-popover-foreground shadow-lg",
            )}
            style={{
              top: coords.top,
              left: coords.left,
              transform: side === "top" ? "translate(-50%, -100%)" : "translate(-50%, 0)",
            }}
            onMouseEnter={keepOpen}
            onMouseLeave={closeSoon}
          >
            {text}
          </span>,
          document.body,
        )
      : null;

  return (
    <span ref={rootRef} className={cn("relative inline-flex align-middle", className)}>
      <button
        type="button"
        // 24 px à l'écran ; au doigt, zone de 44 px par un pseudo-élément (pas de décalage).
        className="relative inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors after:absolute after:content-[''] pointer-coarse:after:-inset-2.5 hover:bg-muted hover:text-cyan-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:text-cyan-400"
        aria-label={label}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setPinned((value) => {
            const next = !value;
            setOpen(next);
            return next;
          });
        }}
        onMouseEnter={keepOpen}
        onMouseLeave={closeSoon}
        onFocus={keepOpen}
        onBlur={() => {
          if (!pinned) setOpen(false);
        }}
      >
        <CircleHelp className="size-3.5" aria-hidden />
      </button>
      {tooltip}
    </span>
  );
}

type LabelWithHelpProps = {
  htmlFor?: string;
  children: ReactNode;
  help: string;
  helpLabel?: string;
  className?: string;
};

export function LabelWithHelp({
  htmlFor,
  children,
  help,
  helpLabel,
  className,
}: LabelWithHelpProps) {
  return (
    <span className={cn("mb-1.5 flex items-center gap-1.5", className)}>
      <label htmlFor={htmlFor} className="text-xs font-semibold text-muted-foreground">
        {children}
      </label>
      <FieldHelp text={help} label={helpLabel ?? tr(`Aide : ${String(children)}`, `Help: ${String(children)}`)} />
    </span>
  );
}

export function HeadingWithHelp({
  as: Tag = "h3",
  children,
  help,
  className,
}: {
  as?: "h2" | "h3" | "h4";
  children: ReactNode;
  help: string;
  className?: string;
}) {
  return (
    <Tag className={cn("flex items-center gap-1.5 text-sm font-semibold", className)}>
      <span>{children}</span>
      <FieldHelp text={help} label={tr(`Aide : ${String(children)}`, `Help: ${String(children)}`)} />
    </Tag>
  );
}
