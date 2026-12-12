import type { ReactNode } from "react";
import Link from "next/link";
import type { VariantProps } from "class-variance-authority";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function LinkButton({
  href,
  className,
  variant,
  size,
  children,
  tip,
}: {
  href: string;
  className?: string;
  children: ReactNode;
  /** Bulle d'information au survol (voir ActionTipLayer). */
  tip?: string;
} & VariantProps<typeof buttonVariants>) {
  return (
    <Link
      href={href}
      className={cn(buttonVariants({ variant, size }), className)}
      data-tip={tip}
      aria-description={tip}
    >
      {children}
    </Link>
  );
}
