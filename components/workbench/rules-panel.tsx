"use client";

import { useMemo, useState } from "react";
import { DismissibleHint } from "@/components/ui/dismissible-hint";
import { Plus, Search, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { IconTile } from "@/components/ui/section-header";
import { Card } from "@/components/ui/card";
import { FieldHelp, HeadingWithHelp } from "@/components/ui/field-help";
import { Input } from "@/components/ui/input";
import { HELP, RULE_KIND_HELP } from "@/lib/help/copy";
import { buildEngine, ENGINE_SLOTS, normalizeSearch, RULE_ENGINES, searchEngines, type EngineMapping } from "@/lib/engine/engines";
import { guessPanelVars } from "@/lib/engine/panel";
import { sampleRows } from "@/lib/engine/table";
import { projectResearchType, researchTypeMeta } from "@/lib/engine/research-types";
import { applyRuleEngine, patchRules, setResearchType, setRuleAction } from "@/lib/store/app-store";
import type { Project, ResearchType, RuleAction, RuleEngineId } from "@/types";
import { RULE_ACTION_LABEL, RULE_KIND_LABEL } from "@/components/workbench/rules/shared";
import { EngineCatalog, EngineMappingModal } from "@/components/workbench/rules/engine-catalog";
import { PatchCard } from "@/components/workbench/rules/patch-card";
import { DerivedCard } from "@/components/workbench/rules/derived-card";
import { RuleModal } from "@/components/workbench/rules/rule-modal";
import { tr } from "@/lib/i18n";

export function RulesPanel({
  project,
  onChange,
}: {
  project: Project;
  onChange: (project: Project) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [pendingEngine, setPendingEngine] = useState<RuleEngineId | null>(null);
  const guessed = useMemo(() => guessPanelVars(project.codebook), [project.codebook]);
  const [idVar, setIdVar] = useState(guessed.idVar);
  const [orderVar, setOrderVar] = useState(guessed.orderVar);
  const applied = useMemo(() => project.appliedEngines ?? [], [project.appliedEngines]);
  const engines = useMemo(() => {
    const matches = searchEngines(query);
    const chosen = applied
      .map((id) => matches.find((engine) => engine.id === id))
      .filter((engine): engine is (typeof RULE_ENGINES)[number] => Boolean(engine));
    const rest = matches.filter((engine) => !applied.includes(engine.id));
    return { chosen, rest };
  }, [query, applied]);
  const visibleRules = useMemo(() => {
    const needle = normalizeSearch(query);
    const engineHit = needle ? searchEngines(query).length > 0 : false;
    const filtered =
      needle && !engineHit
        ? project.rules.filter((rule) =>
            normalizeSearch(
              `${rule.name} ${rule.kind} ${rule.targetVar} ${RULE_KIND_LABEL[rule.kind] ?? ""}`,
            ).includes(needle),
          )
        : project.rules;
    return filtered.toSorted((a, b) => Number(b.active) - Number(a.active));
  }, [project.rules, query]);

  function toggle(id: string) {
    onChange(
      patchRules(
        project,
        project.rules.map((rule) => (rule.id === id ? { ...rule, active: !rule.active } : rule)),
      ),
    );
  }

  function changeResearchType(type: ResearchType) {
    if (type === projectResearchType(project.researchType)) return;
    onChange(setResearchType(project, type));
    toast.success(`Moteurs recommandés pour : ${researchTypeMeta(type).label}`);
  }

  function requestApplyEngine(engineId: RuleEngineId) {
    const meta = RULE_ENGINES.find((engine) => engine.id === engineId);
    if (meta?.needsPanel && (!idVar || !orderVar)) {
      toast.error("Choisissez l'identifiant sujet et la variable de visite / date.");
      return;
    }
    if (engineId === "id_corrections" || (ENGINE_SLOTS[engineId] ?? []).length === 0) {
      confirmApplyEngine(engineId);
      return;
    }
    setPendingEngine(engineId);
  }

  function confirmApplyEngine(engineId: RuleEngineId, mapping?: EngineMapping) {
    const meta = RULE_ENGINES.find((engine) => engine.id === engineId);
    const preset = buildEngine(
      engineId,
      project.codebook,
      { idVar, orderVar },
      sampleRows(project.raw),
      mapping,
    );
    if (!preset.rules.length && !preset.derived.length && !preset.allowEmpty) {
      toast.warning(
        tr(
          `Aucune règle générée pour « ${meta?.name ?? engineId} ». Vérifiez les colonnes choisies ou créez la règle à la main.`,
          `No rule generated for “${meta?.name ?? engineId}”. Check the chosen columns or create the rule by hand.`,
        ),
      );
      return;
    }
    onChange(applyRuleEngine(project, engineId, { idVar, orderVar }, mapping));
    setPendingEngine(null);
    if (engineId === "id_corrections") {
      toast.success(tr("Ajoutez des corrections dans le tableau ci-dessous, ou importez un CSV.", "Add corrections in the table below, or import a CSV."));
      return;
    }
    toast.success(
      tr(
        `${preset.rules.length} règle(s) et ${preset.derived.length} variable(s) ajoutées.`,
        `${preset.rules.length} rule(s) and ${preset.derived.length} variable(s) added.`,
      ),
    );
  }

  return (
    <div className="space-y-4 animate-fade-in">
      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <IconTile icon={SlidersHorizontal} />
          <div className="min-w-0 flex-1 basis-64">
            <HeadingWithHelp
              as="h3"
              className="text-base"
              help={HELP.engines.catalog}
            >
              {tr("Moteur de règles de nettoyage", "Cleaning rules engine")}
            </HeadingWithHelp>
            <DismissibleHint id="rules-engines-search" variant="inline">
              {tr(
                "Cherchez un moteur (tension, dates, skip, OMS…), appliquez-le, puis ajustez l'action.",
                "Search for an engine (blood pressure, dates, skips, WHO…), apply it, then adjust the action.",
              )}
            </DismissibleHint>
          </div>
          <Button tip={tr("Ouvrir le formulaire pour écrire votre propre règle de contrôle", "Open the form to write your own check rule")} onClick={() => setOpen(true)}>
            <Plus className="size-4" />
            {tr("Créer une règle", "Create a rule")}
          </Button>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            id="engine-search"
            aria-label={tr("Rechercher un moteur de règles", "Search for a rules engine")}
            aria-describedby="engine-search-help"
            className="pl-9"
            placeholder={tr("Rechercher : z-score OMS, RUTF, EI, patches ID, tension…", "Search: WHO z-score, RUTF, AE, ID patches, blood pressure…")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <span id="engine-search-help" className="sr-only">
            {HELP.engines.search}
          </span>
          <span className="absolute right-2 top-1/2 -translate-y-1/2">
            <FieldHelp text={HELP.engines.search} label={tr("Aide recherche moteurs", "Engine search help")} />
          </span>
        </div>
      </Card>

      <EngineCatalog
        project={project}
        idVar={idVar}
        orderVar={orderVar}
        onIdVar={setIdVar}
        onOrderVar={setOrderVar}
        chosen={engines.chosen}
        rest={engines.rest}
        query={query}
        onApply={requestApplyEngine}
        onResearchType={changeResearchType}
        onCreateRule={() => setOpen(true)}
      />

      {pendingEngine ? (
        <EngineMappingModal
          engineId={pendingEngine}
          project={project}
          onClose={() => setPendingEngine(null)}
          onConfirm={(mapping) => confirmApplyEngine(pendingEngine, mapping)}
        />
      ) : null}

      <PatchCard project={project} onChange={onChange} />

      <DerivedCard
        project={project}
        idVar={idVar}
        orderVar={orderVar}
        onChange={onChange}
      />

      <div className="grid gap-4">
        {visibleRules.length === 0 && (
          <p className="text-sm text-muted-foreground">{tr("Aucune règle ne correspond à cette recherche.", "No rule matches this search.")}</p>
        )}
        {visibleRules.map((rule) => (
          <Card key={rule.id} className="space-y-3 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="rounded-lg border border-cyan-500/20 bg-cyan-500/10 px-2.5 py-1 font-mono text-xs font-semibold text-cyan-500">
                  {rule.id}
                </span>
                <div>
                  <h4 className="flex items-center gap-1 text-sm font-semibold">
                    {rule.name}
                    <FieldHelp
                      text={`${HELP.ruleList.item}\n\n${RULE_KIND_HELP[rule.kind] ?? ""}`}
                      label={tr(`Aide : règle ${rule.name}`, `Help: rule ${rule.name}`)}
                    />
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    {tr("Cible :", "Target:")} <span className="font-mono text-foreground">{rule.targetVar}</span> ·{" "}
                    {RULE_KIND_LABEL[rule.kind] ?? rule.kind} · {RULE_ACTION_LABEL[rule.action] ?? rule.action}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label={tr(`Action de ${rule.name}`, `Action for ${rule.name}`)}
                  className="h-10 rounded-lg border border-input bg-card px-2 text-xs"
                  value={rule.action}
                  onChange={(e) => onChange(setRuleAction(project, rule.id, e.target.value as RuleAction))}
                >
                  {(["flag", "recode_missing", "winsorize", "drop", "dedupe"] as const).map((action) => (
                    <option key={action} value={action}>
                      {RULE_ACTION_LABEL[action]}
                    </option>
                  ))}
                </select>
                <FieldHelp text={HELP.ruleList.action} label={tr(`Aide : action de ${rule.name}`, `Help: action for ${rule.name}`)} />
                <label className="flex min-h-11 items-center gap-2 text-xs">
                  <input type="checkbox" checked={rule.active} onChange={() => toggle(rule.id)} />
                  {tr("Active", "Active")}
                </label>
                <FieldHelp text={HELP.ruleList.active} label={tr(`Aide : activer ${rule.name}`, `Help: turn on ${rule.name}`)} />
              </div>
            </div>
          </Card>
        ))}
      </div>
      {open && (
        <RuleModal
          project={project}
          idVar={idVar}
          orderVar={orderVar}
          onClose={() => setOpen(false)}
          onSave={(rule) => {
            onChange(patchRules(project, [...project.rules, rule]));
            setOpen(false);
            toast.success(
              rule.kind === "required"
                ? tr(
                    `Règle « ${rule.name} » active : les lignes où ${rule.targetVar} est vide seront signalées.`,
                    `Rule “${rule.name}” is active: rows where ${rule.targetVar} is empty will be flagged.`,
                  )
                : tr(`Règle « ${rule.name} » ajoutée et appliquée au pipeline.`, `Rule “${rule.name}” added and applied to the pipeline.`),
            );
          }}
        />
      )}
    </div>
  );
}
