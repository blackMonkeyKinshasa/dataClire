"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { CircleHelp } from "lucide-react";
import { cn } from "@/lib/utils";

type FieldHelpProps = {
  /** Texte court : à quoi sert le champ / l’option, et dans quel cas. */
  text: string;
  label?: string;
  className?: string;
  side?: "top" | "bottom";
};

export function FieldHelp({ text, label = "Aide", className, side = "top" }: FieldHelpProps) {
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
        setPinned(false);
      }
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

  return (
    <span ref={rootRef} className={cn("relative inline-flex align-middle", className)}>
      <button
        type="button"
        className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-cyan-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:text-cyan-400"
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
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => {
          if (!pinned) setOpen(false);
        }}
        onFocus={() => setOpen(true)}
      >
        <CircleHelp className="size-3.5" aria-hidden />
      </button>
      {open ? (
        <span
          id={panelId}
          role="tooltip"
          className={cn(
            "absolute z-50 w-64 rounded-xl border border-border bg-popover p-3 text-left text-[11px] leading-relaxed text-popover-foreground shadow-lg",
            side === "top"
              ? "bottom-[calc(100%+6px)] left-1/2 -translate-x-1/2"
              : "top-[calc(100%+6px)] left-1/2 -translate-x-1/2",
          )}
          onMouseEnter={() => setOpen(true)}
          onMouseLeave={() => {
            if (!pinned) setOpen(false);
          }}
        >
          {text}
        </span>
      ) : null}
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
      <FieldHelp text={help} label={helpLabel ?? `Aide : ${String(children)}`} />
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
    <Tag className={cn("flex items-center gap-1.5 text-sm font-bold", className)}>
      <span>{children}</span>
      <FieldHelp text={help} label={`Aide : ${String(children)}`} />
    </Tag>
  );
}
