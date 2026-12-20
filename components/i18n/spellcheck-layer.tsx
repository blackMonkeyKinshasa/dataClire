"use client";

import { useEffect } from "react";
import { getLocale } from "@/lib/i18n";
import { wantsSpellcheck } from "@/lib/i18n/spellcheck";

/**
 * Correcteur orthographique dans la langue de l'interface (ADR 0027) : la page prend la
 * langue choisie (`<html lang>`), et chaque champ de texte rédigé reçoit le correcteur au
 * moment où il prend le focus. Les champs techniques et ceux qui fixent eux-mêmes
 * `spellcheck` ne changent pas.
 */
export function SpellcheckLayer() {
  useEffect(() => {
    document.documentElement.lang = getLocale();
    function prepare(event: FocusEvent) {
      const element = event.target;
      if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) return;
      if (element.dataset.spellcheckReady) return;
      element.dataset.spellcheckReady = "1";
      const textarea = element instanceof HTMLTextAreaElement;
      const wanted = wantsSpellcheck({
        tag: textarea ? "textarea" : "input",
        type: textarea ? "textarea" : (element.getAttribute("type") ?? ""),
        autocomplete: element.getAttribute("autocomplete") ?? "",
        inputMode: element.getAttribute("inputmode") ?? "",
        className: element.className,
        readOnly: element.readOnly,
        placeholder: element.placeholder,
        explicit: element.hasAttribute("spellcheck"),
      });
      if (!wanted) return;
      element.spellcheck = true;
      // Correction automatique en cours de frappe (Safari, claviers de téléphone).
      if (!element.hasAttribute("autocorrect")) element.setAttribute("autocorrect", "on");
    }
    document.addEventListener("focusin", prepare, true);
    return () => document.removeEventListener("focusin", prepare, true);
  }, []);
  return null;
}
