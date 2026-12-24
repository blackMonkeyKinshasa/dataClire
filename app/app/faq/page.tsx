"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Baby,
  ChevronDown,
  Columns3,
  Download,
  FileText,
  Lightbulb,
  Link2,
  MessagesSquare,
  Search,
  Settings2,
  Upload,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { RestoreHintsButton } from "@/components/ui/dismissible-hint";
import { Input } from "@/components/ui/input";
import { useLocale } from "@/components/i18n/locale-provider";
import { isCloudAuthEnabled } from "@/lib/auth/mode";
import { FAQ_CATEGORIES, faqEntries, searchFaq, type FaqCategory, type FaqEntry } from "@/lib/help/faq";
import { tr } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const ICONS: Record<FaqCategory, LucideIcon> = {
  import: Upload,
  variables: Columns3,
  cleaning: Wrench,
  nutrition: Baby,
  report: FileText,
  export: Download,
  interface: Settings2,
};

/** Raccourcis vers les questions les plus posées. */
const POPULAR = ["import-file", "field-collection", "merge-base", "zscores", "export-data", "storage"];

/** Le mot cherché, surligné dans la question (sans tenir compte des accents ni de la casse). */
function highlight(text: string, query: string): ReactNode {
  const words = query
    .trim()
    .split(/\s+/)
    .filter((word) => word.length >= 2);
  if (!words.length) return text;
  const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  // La forme repliée garde la même longueur que le texte (un caractère accentué → un caractère).
  const folded = Array.from(text, (char) => fold(char).charAt(0) || char).join("");
  const marks: Array<[number, number]> = [];
  for (const word of words.map(fold)) {
    let at = folded.indexOf(word);
    while (at >= 0) {
      marks.push([at, at + word.length]);
      at = folded.indexOf(word, at + word.length);
    }
  }
  if (!marks.length || folded.length !== text.length) return text;
  marks.sort((a, b) => a[0] - b[0]);
  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const [start, end] of marks) {
    if (start < cursor) continue;
    if (start > cursor) parts.push(text.slice(cursor, start));
    parts.push(
      <mark key={start} className="rounded-sm bg-amber-300/40 px-0.5 text-inherit dark:bg-amber-400/25">
        {text.slice(start, end)}
      </mark>,
    );
    cursor = end;
  }
  parts.push(text.slice(cursor));
  return parts;
}

async function copyLink(id: string) {
  const url = `${window.location.origin}/app/faq#${id}`;
  try {
    await navigator.clipboard.writeText(url);
    toast.success(tr("Lien de la réponse copié.", "Answer link copied."));
  } catch {
    toast.error(tr("Copie impossible : copiez l'adresse de la page.", "Could not copy: copy the page address."));
  }
}

function Answer({ entry, query }: { entry: FaqEntry; query: string }) {
  return (
    <details id={entry.id} className="faq-item group scroll-mt-24">
      <summary className="flex min-h-12 cursor-pointer list-none items-start gap-3 px-4 py-3 text-sm font-medium leading-6 hover:bg-muted/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-cyan-500 [&::-webkit-details-marker]:hidden">
        {/* Marqueur juste avant la question ; pivote, sans animation si mouvement réduit. */}
        <ChevronDown
          className="mt-1 size-4 shrink-0 -rotate-90 text-cyan-700 group-open:rotate-0 motion-safe:transition-transform dark:text-cyan-400"
          aria-hidden
        />
        <span className="min-w-0">{highlight(entry.q, query)}</span>
      </summary>
      <div className="space-y-3 px-4 pb-4 pl-11 text-sm">
        <ol className="space-y-2">
          {entry.steps.map((step, index) => (
            <li key={step} className="flex gap-3 leading-6">
              <span
                className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-md bg-muted text-[11px] font-semibold tabular-nums text-muted-foreground"
                aria-hidden
              >
                {index + 1}
              </span>
              <span className="min-w-0">{step}</span>
            </li>
          ))}
        </ol>
        {entry.tip && (
          <p className="flex gap-2 rounded-lg bg-cyan-500/8 px-3 py-2 text-xs leading-5 dark:bg-cyan-400/8">
            <Lightbulb className="mt-0.5 size-3.5 shrink-0 text-cyan-700 dark:text-cyan-400" aria-hidden />
            <span>
              <span className="font-semibold">{tr("Astuce : ", "Tip: ")}</span>
              {entry.tip}
            </span>
          </p>
        )}
        <button
          type="button"
          onClick={() => copyLink(entry.id)}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <Link2 className="size-3.5" aria-hidden />
          {tr("Copier le lien de cette réponse", "Copy a link to this answer")}
        </button>
      </div>
    </details>
  );
}

/** FAQ « Comment faire… » : une recette courte par besoin, cherchable, sans compte. */
export default function FaqPage() {
  const locale = useLocale();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<FaqCategory | "all">("all");
  // `locale` recalcule les textes quand on change de langue.
  const entries = useMemo(() => (locale ? faqEntries() : []), [locale]);
  const matching = searchFaq(entries, query);
  const found = matching.filter((entry) => category === "all" || entry.category === category);
  const categories = Object.keys(FAQ_CATEGORIES) as FaqCategory[];
  const name = (key: FaqCategory) => FAQ_CATEGORIES[key][locale === "en" ? "en" : "fr"];
  const count = (key: FaqCategory | "all") => (key === "all" ? matching.length : matching.filter((entry) => entry.category === key).length);
  const popular = POPULAR.map((id) => entries.find((entry) => entry.id === id)).filter((entry): entry is FaqEntry => Boolean(entry));

  // Les réponses sont des <details> non contrôlés : le navigateur gère l'ouverture,
  // plusieurs réponses peuvent rester ouvertes, et la recherche de la page (Ctrl+F)
  // ouvre celle qui contient le mot cherché.
  // Lien direct /app/faq#merge-base : la réponse s'ouvre.
  useEffect(() => {
    const open = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      const target = id ? document.getElementById(id) : null;
      if (!(target instanceof HTMLDetailsElement)) return;
      target.open = true;
      requestAnimationFrame(() => target.scrollIntoView({ block: "start" }));
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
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

  const topicButton = (key: FaqCategory | "all") => {
    const Icon = key === "all" ? Search : ICONS[key];
    const active = category === key;
    const total = count(key);
    return (
      <button
        key={key}
        type="button"
        aria-pressed={active}
        onClick={() => setCategory(key)}
        className={cn(
          "flex min-h-10 shrink-0 items-center gap-2.5 rounded-lg px-3 text-left text-sm font-medium transition-colors pointer-coarse:min-h-11 lg:w-full",
          active ? "bg-cyan-500/12 text-cyan-800 dark:bg-cyan-400/10 dark:text-cyan-200" : "text-muted-foreground hover:bg-muted hover:text-foreground",
          total === 0 && !active && "opacity-50",
        )}
      >
        <Icon className="size-4 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1 whitespace-nowrap lg:whitespace-normal">{key === "all" ? tr("Tout", "All") : name(key)}</span>
        <span className="text-xs tabular-nums opacity-70" aria-hidden>
          {total}
        </span>
      </button>
    );
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 animate-fade-in">
      <header className="space-y-4 rounded-xl border border-border bg-card px-5 py-6 sm:px-8 sm:py-8">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-cyan-700 dark:text-cyan-400">{tr("FAQ · Aide", "FAQ · Help")}</p>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{tr("Comment faire…", "How do I…")}</h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            {tr(
              "Chaque réponse donne le chemin exact dans l'application : onglet → bloc → bouton.",
              "Each answer gives the exact path in the app: tab → block → button.",
            )}
          </p>
        </div>
        <div className="relative max-w-2xl">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={tr("Chercher : fusionner, supprimer, indicateurs, zscore06…", "Search: merge, delete, indicators, zscore06…")}
            aria-label={tr("Chercher dans la FAQ", "Search the FAQ")}
            className="h-12 bg-background pl-10 pr-10 text-base sm:text-sm [&::-webkit-search-cancel-button]:appearance-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="absolute right-2 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:bg-muted"
              aria-label={tr("Effacer la recherche", "Clear the search")}
            >
              <X className="size-4" />
            </button>
          )}
        </div>
        {!query && category === "all" && (
          <div className="flex flex-wrap items-center gap-x-1 gap-y-1 text-xs">
            <span className="mr-1 text-muted-foreground">{tr("Souvent demandé :", "Often asked:")}</span>
            {popular.map((entry, index) => (
              <a
                key={entry.id}
                href={`#${entry.id}`}
                onClick={() => setCategory("all")}
                className={cn(index >= 3 && "max-sm:hidden", "inline-flex min-h-8 items-center rounded-md px-2 font-medium text-cyan-800 underline-offset-4 hover:bg-cyan-500/10 hover:underline dark:text-cyan-300")}
              >
                {entry.q}
              </a>
            ))}
          </div>
        )}
      </header>

      <div className="grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <nav aria-label={tr("Thèmes", "Topics")} className="lg:sticky lg:top-4 lg:self-start">
          <p className="mb-2 hidden px-3 text-xs font-semibold text-muted-foreground lg:block">{tr("Thèmes", "Topics")}</p>
          <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0">
            {(["all", ...categories] as const).map(topicButton)}
          </div>
          <RestoreHintsButton className="mt-2 hidden lg:inline-flex" />
        </nav>

        <div className="min-w-0 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground" role="status">
              {tr(`${found.length} réponse(s)`, `${found.length} answer(s)`)}
            </p>
            <RestoreHintsButton className="lg:hidden" />
          </div>

          {found.length === 0 ? (
            <Card className="space-y-1 p-6 text-sm">
              <p className="font-semibold">{tr("Aucune réponse pour cette recherche.", "No answer for this search.")}</p>
              <p className="text-muted-foreground">
                {tr(
                  "Essayez un autre mot (ex. « colonne », « rapport », « Kobo »), ou les (?) à côté des champs dans l'application.",
                  "Try another word (e.g. “column”, “report”, “Kobo”), or the (?) next to fields in the app.",
                )}
              </p>
            </Card>
          ) : (
            categories
              .filter((key) => found.some((entry) => entry.category === key))
              .map((key) => {
                const Icon = ICONS[key];
                const items = found.filter((entry) => entry.category === key);
                return (
                  <section key={key} className="space-y-2.5" aria-labelledby={`faq-${key}`}>
                    <div className="flex items-center gap-2.5">
                      <span className="grid size-8 place-items-center rounded-lg bg-cyan-500/10 text-cyan-700 dark:text-cyan-400" aria-hidden>
                        <Icon className="size-4" />
                      </span>
                      <h2 id={`faq-${key}`} className="text-base font-semibold">
                        {name(key)}
                      </h2>
                      <span className="text-xs text-muted-foreground">{items.length}</span>
                    </div>
                    <Card className="divide-y divide-border overflow-hidden p-0">
                      {items.map((entry) => (
                        <Answer key={entry.id} entry={entry} query={query} />
                      ))}
                    </Card>
                  </section>
                );
              })
          )}

          <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground" aria-hidden>
              <MessagesSquare className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">{tr("Vous n'avez pas trouvé ?", "Didn't find it?")}</p>
              <p className="text-sm text-muted-foreground">
                {isCloudAuthEnabled()
                  ? tr(
                      "Posez votre question à l'équipe DataClira : la réponse arrive dans « Assistance ».",
                      "Ask the DataClira team: the answer arrives in “Support”.",
                    )
                  : tr(
                      "Les (?) à côté des champs expliquent chaque réglage, et « Revoir le guide pas à pas » reprend la visite.",
                      "The (?) next to fields explain each setting, and “Replay the guided tour” restarts the tour.",
                    )}
              </p>
            </div>
            {isCloudAuthEnabled() && (
              <Link
                href="/app/assistance?type=question&from=/app/faq"
                className="inline-flex min-h-11 items-center justify-center rounded-lg bg-cyan-600 px-4 text-sm font-semibold text-white hover:bg-cyan-700"
              >
                {tr("Poser une question", "Ask a question")}
              </Link>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
