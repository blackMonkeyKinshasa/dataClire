import type { PublicationSummary } from "@/lib/publications/client";

/** Minuscules, sans accents ni ponctuation : « Étude Kinshasa » et « etude kinshasa » se valent. */
export function foldText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

type Searchable = Pick<PublicationSummary, "title" | "summary" | "authors" | "publisher" | "discipline">;

/**
 * Garde les publications qui contiennent tous les mots cherchés, dans n'importe quel ordre,
 * parmi le titre, le résumé, les auteurs, l'organisation et la discipline.
 * Les correspondances dans le titre passent devant ; sinon l'ordre d'origine est gardé.
 */
export function searchPublications<T extends Searchable>(items: readonly T[], query: string): T[] {
  const words = foldText(query).split(" ").filter(Boolean);
  if (!words.length) return [...items];
  const scored: { item: T; score: number; index: number }[] = [];
  items.forEach((item, index) => {
    const title = foldText(item.title);
    const text = `${title} ${foldText(item.summary ?? "")} ${foldText(item.authors ?? "")} ${foldText(item.publisher ?? "")} ${foldText(item.discipline ?? "")}`;
    if (!words.every((word) => text.includes(word))) return;
    scored.push({ item, score: words.filter((word) => title.includes(word)).length, index });
  });
  return scored.sort((a, b) => b.score - a.score || a.index - b.index).map((entry) => entry.item);
}
