"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, LifeBuoy, Search, X } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useLocale } from "@/components/i18n/locale-provider";
import { FAQ_CATEGORIES, faqEntries, searchFaq, type FaqCategory } from "@/lib/help/faq";
import { tr } from "@/lib/i18n";

/** FAQ « Comment faire… » : une recette courte par besoin, cherchable, sans compte. */
export default function FaqPage() {
  const locale = useLocale();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<FaqCategory | "all">("all");
  // `locale` recalcule les textes quand on change de langue.
  const entries = useMemo(() => (locale ? faqEntries() : []), [locale]);
  const found = searchFaq(entries, query).filter((entry) => category === "all" || entry.category === category);
  const categories = Object.keys(FAQ_CATEGORIES) as FaqCategory[];
  const name = (key: FaqCategory) => FAQ_CATEGORIES[key][locale === "en" ? "en" : "fr"];

  // Les réponses sont des <details> non contrôlés : le navigateur gère l'ouverture,
  // plusieurs réponses peuvent rester ouvertes, et la recherche de la page (Ctrl+F)
  // ouvre celle qui contient le mot cherché.
  // Lien direct /app/faq#merge-base : la réponse s'ouvre.
  useEffect(() => {
    const id = window.location.hash.slice(1);
    const target = id ? document.getElementById(id) : null;
    if (!(target instanceof HTMLDetailsElement)) return;
    target.open = true;
    requestAnimationFrame(() => target.scrollIntoView({ block: "start" }));
  }, []);

  // Recherche avec 3 réponses ou moins : elles s'ouvrent d'elles-mêmes.
  const foundIds = found.map((entry) => entry.id).join(" ");
  useEffect(() => {
    if (!query.trim() || !foundIds || foundIds.split(" ").length > 3) return;
    for (const id of foundIds.split(" ")) {
      const details = document.getElementById(id);
      if (details instanceof HTMLDetailsElement) details.open = true;
    }
  }, [query, foundIds]);

  return (
    <div className="mx-auto max-w-4xl space-y-5 animate-fade-in">
      <header className="space-y-1">
        <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-cyan-500">
          <LifeBuoy className="size-4" />
          FAQ
        </p>
        <h1 className="text-2xl font-semibold">{tr("Comment faire…", "How do I…")}</h1>
        <p className="text-sm text-muted-foreground">
          {tr(
            "Chaque réponse donne le chemin exact dans l'application : onglet → bloc → bouton.",
            "Each answer gives the exact path in the app: tab → block → button.",
          )}
        </p>
      </header>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={tr("Chercher : fusionner, supprimer, indicateurs, zscore06…", "Search: merge, delete, indicators, zscore06…")}
          aria-label={tr("Chercher dans la FAQ", "Search the FAQ")}
          className="h-11 pl-9 pr-9 [&::-webkit-search-cancel-button]:appearance-none"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery("")}
            className="absolute right-2 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:bg-muted"
            aria-label={tr("Effacer la recherche", "Clear the search")}
          >
            <X className="size-4" />
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5" role="group" aria-label={tr("Thèmes", "Topics")}>
        {(["all", ...categories] as const).map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={category === key}
            onClick={() => setCategory(key)}
            className={`rounded-md border px-3 py-1 text-xs font-semibold transition-colors ${
              category === key ? "border-cyan-500 bg-cyan-500 text-white" : "border-border hover:bg-muted"
            }`}
          >
            {key === "all" ? tr("Tout", "All") : name(key)}
          </button>
        ))}
      </div>

      <p className="text-xs text-muted-foreground" role="status">
        {tr(`${found.length} réponse(s)`, `${found.length} answer(s)`)}
      </p>

      {found.length === 0 ? (
        <Card className="p-6 text-sm text-muted-foreground">
          {tr(
            "Rien trouvé. Essayez un autre mot (ex. « colonne », « rapport », « Kobo »), ou les (?) à côté des champs dans l'application.",
            "Nothing found. Try another word (e.g. “column”, “report”, “Kobo”), or the (?) next to fields in the app.",
          )}
        </Card>
      ) : (
        categories
          .filter((key) => found.some((entry) => entry.category === key))
          .map((key) => (
            <section key={key} className="space-y-2" aria-labelledby={`faq-${key}`}>
              <h2 id={`faq-${key}`} className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {name(key)}
              </h2>
              {found
                .filter((entry) => entry.category === key)
                .map((entry) => (
                  <details
                    key={entry.id}
                    id={entry.id}
                    className="group scroll-mt-40 rounded-xl border border-border bg-card"
                  >
                    <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-semibold hover:bg-muted/50 [&::-webkit-details-marker]:hidden">
                      {/* Marqueur juste avant la question ; pivote, sans animation si mouvement réduit. */}
                      <ChevronDown
                        className="size-4 shrink-0 -rotate-90 text-cyan-700 group-open:rotate-0 motion-safe:transition-transform dark:text-cyan-400"
                        aria-hidden
                      />
                      <span className="min-w-0">{entry.q}</span>
                    </summary>
                    <div className="space-y-2 border-t border-border px-4 py-3 text-sm">
                      <ol className="list-decimal space-y-1.5 pl-5 leading-6">
                        {entry.steps.map((step) => (
                          <li key={step}>{step}</li>
                        ))}
                      </ol>
                      {entry.tip && (
                        <p className="rounded-lg bg-cyan-500/10 px-3 py-2 text-xs leading-5">
                          <span className="font-semibold">{tr("Astuce : ", "Tip: ")}</span>
                          {entry.tip}
                        </p>
                      )}
                    </div>
                  </details>
                ))}
            </section>
          ))
      )}
    </div>
  );
}
