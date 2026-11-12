"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { generateScript } from "@/lib/engine/codegen";
import { canUseLanguage } from "@/lib/plans";
import { downloadText } from "@/lib/utils";
import type { CodeLang, PlanId, Project } from "@/types";

const LANGS: CodeLang[] = ["r", "stata", "python", "spss"];

export function ScriptPanel({ project, plan }: { project: Project; plan: PlanId }) {
  const [lang, setLang] = useState<CodeLang>("r");
  const allowed = canUseLanguage(plan, lang);
  const script = useMemo(
    () =>
      generateScript(
        project.rules,
        project.codebook,
        allowed ? lang : "r",
        project.derived ?? [],
        project.patches ?? [],
      ),
    [project.rules, project.codebook, project.derived, project.patches, lang, allowed],
  );

  return (
    <div className="space-y-4 animate-fade-in">
      <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <h3 className="text-base font-bold">Générateur Open Science</h3>
          <p className="text-xs text-muted-foreground">
            Traduction automatique des règles actives. Le plan Gratuit déverrouille R ; Pro/Équipe
            ajoutent Stata, Python et SPSS.
          </p>
        </div>
        <div className="flex rounded-xl border border-border bg-background p-1">
          {LANGS.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setLang(item)}
              className={`rounded-lg px-3 py-1.5 font-mono text-xs font-bold uppercase ${
                lang === item ? "bg-indigo-600 text-white" : "text-muted-foreground"
              }`}
            >
              {item}
            </button>
          ))}
        </div>
      </Card>
      {!allowed && (
        <Badge tone="amber">Langage {lang.toUpperCase()} réservé aux plans Pro et Institution.</Badge>
      )}
      <Card className="relative overflow-x-auto bg-slate-950 p-4 font-mono text-xs text-emerald-400">
        <Button
          size="sm"
          variant="outline"
          className="absolute right-4 top-4"
          onClick={() => {
            navigator.clipboard.writeText(script);
            downloadText(`${project.dataset.name}.${extension(lang)}`, script);
            toast.success("Script copié et téléchargé.");
          }}
        >
          Copier / télécharger
        </Button>
        <pre className="pt-10 pb-4 whitespace-pre-wrap">{script}</pre>
      </Card>
    </div>
  );
}

function extension(lang: CodeLang) {
  return { r: "R", stata: "do", python: "py", spss: "sps" }[lang];
}
