import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        // Texte sombre sur cyan (4.85:1 en clair, 5.7:1 en sombre) ; le survol garde ce contraste.
        default: "bg-primary text-primary-foreground hover:bg-primary/85",
        // Ancien dégradé (interdit par la règle UI) : même aplat que l'action principale.
        accent: "bg-primary text-primary-foreground hover:bg-primary/85",
        secondary: "bg-secondary text-secondary-foreground hover:opacity-90",
        outline: "border border-border bg-card/60 text-foreground hover:bg-muted",
        ghost: "text-muted-foreground hover:bg-muted hover:text-foreground",
        destructive: "bg-destructive/15 text-destructive hover:bg-destructive/25",
      },
      size: {
        // Cibles tactiles ≥ 44 px (règle UI) ; les tailles compactes s'agrandissent au doigt.
        default: "h-11 px-4",
        sm: "h-9 px-3 text-xs pointer-coarse:h-11",
        lg: "h-12 px-5",
        icon: "size-11",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export function Button({
  className,
  variant,
  size,
  asChild = false,
  tip,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
    /** Bulle d'information au survol : ce que fait le bouton (voir ActionTipLayer). */
    tip?: string;
  }) {
  const Comp = asChild ? Slot : "button";
  return (
    <Comp
      // Bouton grisé avec une bulle : le survol reste actif, pour lire pourquoi il est indisponible.
      className={cn(buttonVariants({ variant, size, className }), tip && "disabled:pointer-events-auto disabled:cursor-not-allowed")}
      data-tip={tip}
      aria-description={tip}
      {...props}
    />
  );
}
