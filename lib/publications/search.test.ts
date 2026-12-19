import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { foldText, searchPublications } from "@/lib/publications/search";

const base = { summary: "", authors: "", publisher: "", discipline: null as string | null };
const items = [
  { ...base, id: "a", title: "Paludisme à Goma", summary: "Enquête sur la malnutrition aiguë." },
  { ...base, id: "b", title: "Malnutrition infantile à Kinshasa", authors: "M. Kabila", discipline: "Nutrition" },
  { ...base, id: "c", title: "Rendement du manioc", publisher: "Université de Lubumbashi" },
];

describe("searchPublications", () => {
  it("ignore accents, casse et ponctuation", () => {
    assert.equal(foldText("  Étude — Kinshasa ! "), "etude kinshasa");
    assert.deepEqual(searchPublications(items, "LUBUMBASHI").map((item) => item.id), ["c"]);
  });

  it("demande tous les mots, dans n'importe quel champ", () => {
    assert.deepEqual(searchPublications(items, "kinshasa nutrition").map((item) => item.id), ["b"]);
    assert.deepEqual(searchPublications(items, "manioc goma"), []);
  });

  it("met les correspondances du titre en premier", () => {
    assert.deepEqual(searchPublications(items, "malnutrition").map((item) => item.id), ["b", "a"]);
  });

  it("rend tout quand la recherche est vide", () => {
    assert.equal(searchPublications(items, "  ").length, 3);
  });
});
