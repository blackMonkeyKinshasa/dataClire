"use client";

import { useMemo, useState } from "react";
import { Code2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { IconTile } from "@/components/ui/section-header";
import { Badge, Card } from "@/components/ui/card";
import { generateScript, SCRIPT_DATA_FILE } from "@/lib/engine/codegen";
import { tableToCsvParts } from "@/lib/engine/parse";
import { canUseLanguage } from "@/lib/plans";
import { isSaasEnabled } from "@/lib/saas/mode";
import { downloadText } from "@/lib/utils";
import type { CodeLang, PlanId, Project } from "@/types";
import { tr } from "@/lib/i18n";
import { FieldHelp } from "@/components/ui/field-help";
import { HELP } from "@/lib/help/copy";
import { tipProps } from "@/components/ui/action-tip";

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
        { sourceColumns: project.raw.names, joins: project.joins, transforms: project.transforms },
      ),
    [project.rules, project.codebook, project.derived, project.patches, project.transforms, project.raw.names, project.joins, lang, allowed],
  );

  /** Données brutes telles que l'application les voit : ce que lisent les scripts. */
  function downloadRawData() {
    const indices = Uint32Array.from({ length: project.raw.rowCount }, (_, index) => index);
    downloadText(SCRIPT_DATA_FILE, tableToCsvParts(project.raw, indices, project.raw.names), "text/csv");
    toast.success(tr(`${SCRIPT_DATA_FILE} téléchargé : placez-le à côté du script.`, `${SCRIPT_DATA_FILE} downloaded: put it next to the script.`));
  }

  return (
    <div className="space-y-4 animate-fade-in">
      <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
        <IconTile icon={Code2} />
        <div className="min-w-0 flex-1 basis-64">
          <h3 className="flex items-center gap-1 text-base font-semibold">
            {tr("Générateur Open Science", "Open Science generator")}
            <FieldHelp text={HELP.panels.script} label={tr("Aide : générateur de code", "Help: code generator")} />
          </h3>
          <p className="text-xs text-muted-foreground">
            {tr(
              "Traduction automatique des règles actives en R, Stata, Python ou SPSS.",
              "Automatic translation of the active rules into R, Stata, Python or SPSS.",
            )}
            {isSaasEnabled() &&
              tr(
                " Le plan Gratuit déverrouille R ; Pro/Équipe ajoutent Stata, Python et SPSS.",
                " The Free plan unlocks R; Pro/Team add Stata, Python and SPSS.",
              )}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {tr("Le script lit", "The script reads")} <code className="font-mono">{SCRIPT_DATA_FILE}</code>
            {tr(
              " : téléchargez-le ici (mêmes colonnes que dans l'application) et placez-le dans le même dossier.",
              ": download it here (same columns as in the app) and put it in the same folder.",
            )}
          </p>
        </div>
        <Button size="sm" variant="outline" tip={tr("Télécharger les données d'origine, que le script lira pour refaire le nettoyage", "Download the original data, which the script reads to redo the cleaning")} onClick={downloadRawData}>
          {tr("Télécharger", "Download")} {SCRIPT_DATA_FILE}
        </Button>
        <div className="flex rounded-xl border border-border bg-background p-1">
          {LANGS.map((item) => (
            <button
              key={item}
              type="button"
              {...tipProps(tr("Afficher le script dans ce langage", "Show the script in this language"))} onClick={() => setLang(item)}
              className={`rounded-lg px-3 py-1.5 font-mono text-xs font-semibold uppercase ${
                lang === item ? "bg-indigo-600 text-white" : "text-muted-foreground"
              }`}
            >
              {item}
            </button>
          ))}
        </div>
      </Card>
      {!allowed && (
        <Badge tone="amber">
          {tr(
            `Langage ${lang.toUpperCase()} réservé aux plans Pro et Institution.`,
            `${lang.toUpperCase()} is reserved for the Pro and Institution plans.`,
          )}
        </Badge>
      )}
      <Card className="relative overflow-x-auto bg-slate-950 p-4 font-mono text-xs text-emerald-400">
        <Button
          size="sm"
          variant="outline"
          className="absolute right-4 top-4"
          tip={tr("Copier le script dans le presse-papiers et le télécharger en fichier", "Copy the script to the clipboard and download it as a file")} onClick={() => {
            navigator.clipboard.writeText(script);
            downloadText(`${project.dataset.name}.${extension(lang)}`, script);
            toast.success(tr("Script copié et téléchargé.", "Script copied and downloaded."));
          }}
        >
          {tr("Copier / télécharger", "Copy / download")}
        </Button>
        <pre className="pt-10 pb-4 whitespace-pre-wrap">{script}</pre>
      </Card>
    </div>
  );
}

function extension(lang: CodeLang) {
  return { r: "R", stata: "do", python: "py", spss: "sps" }[lang];
}
