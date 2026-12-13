"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { Button } from "@/components/ui/button";
import { tr } from "@/lib/i18n";

export function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const next = theme === "light" ? "dark" : "light";
  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      aria-label={next === "dark" ? tr("Activer le mode sombre", "Turn on dark mode") : tr("Activer le mode clair", "Turn on light mode")}
      tip={next === "dark" ? tr("Passer en affichage sombre (fond foncé)", "Switch to dark display (dark background)") : tr("Passer en affichage clair (fond gris doux)", "Switch to light display (soft grey background)")}
      onClick={() => setTheme(next)}
    >
      <Sun className="size-4 dark:hidden" />
      <Moon className="hidden size-4 dark:block" />
    </Button>
  );
}
