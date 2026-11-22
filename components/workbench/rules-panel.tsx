"use client";

import { FormEvent, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Plus, Search, Trash2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { FieldHelp, HeadingWithHelp, LabelWithHelp } from "@/components/ui/field-help";
import { Input, Label } from "@/components/ui/input";
import {
  DERIVED_KIND_HELP,
  HELP,
  RULE_ACTION_HELP,
  RULE_KIND_HELP,
} from "@/lib/help/copy";
import {
  buildEngine,
  COMPARE_OPS,
  ENGINE_SLOTS,
  guessEngineMapping,
  normalizeSearch,
  RULE_ENGINES,
  searchEngines,
  type EngineMapping,
  type EngineSlot,
} from "@/lib/engine/engines";
import { derivedKindLabel, guessPanelVars } from "@/lib/engine/panel";
import { parseCsv } from "@/lib/engine/parse";
import { sampleRows } from "@/lib/engine/table";
import { applyRuleEngine, patchDerived, patchPatches, patchRules, setRuleAction } from "@/lib/store/app-store";
import { uid } from "@/lib/utils";
import type {
  CellPatch,
  CleaningRule,
  CompareOp,
  DataRow,
  DerivedKind,
  DerivedVariable,
  LogicOp,
  Project,
  RuleAction,
  RuleEngineId,
  RuleKind,
} from "@/types";

const RULE_KIND_LABEL: Record<RuleKind, string> = {
  required: "Champ obligatoire (non vide)",
  sentinel: "Codes sentinelles (−99, 999…) → manquant",
  range: "Plage min-max",
  equals: "Égal à une valeur",
  outlier_iqr: "Outlier IQR",
  outlier_z: "Outlier Z-score",
  duplicate: "Doublons",
  consent: "Consentement",
  repeat_diff: "Double mesure",
  panel_delta: "Variation entre visites",
  logic_if: "Si… alors (cohérence)",
  who_flag: "Flag z-score OMS",
  cross_compare: "Comparer deux variables",
  diff_range: "Écart entre deux variables",
  date_order: "Ordre de dates",
  date_window: "Fenêtre de visite",
  skip_logic: "Skip logic (détail interdit)",
  digit_heaping: "Préférence de chiffres",
  below_lod: "Sous la limite de détection",
};

const LOGIC_OPS: Array<{ value: LogicOp; label: string }> = [
  { value: "eq", label: "égal à" },
  { value: "neq", label: "différent de" },
  { value: "lt", label: "inférieur à" },
  { value: "gt", label: "supérieur à" },
  { value: "lte", label: "≤" },
  { value: "gte", label: "≥" },
  { value: "missing", label: "manquant" },
  { value: "not_missing", label: "non manquant" },
];

function parseScalar(raw: string): string | number {
  const trimmed = raw.trim();
  if (trimmed === "") return "";
  const n = Number(trimmed.replace(",", "."));
  return Number.isNaN(n) ? trimmed : n;
}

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
    return [...filtered].sort((a, b) => Number(b.active) - Number(a.active));
  }, [project.rules, query]);

  function toggle(id: string) {
    onChange(
      patchRules(
        project,
        project.rules.map((rule) => (rule.id === id ? { ...rule, active: !rule.active } : rule)),
      ),
    );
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
        `Aucune règle générée pour « ${meta?.name ?? engineId} ». Vérifiez les colonnes choisies ou créez la règle à la main.`,
      );
      return;
    }
    onChange(applyRuleEngine(project, engineId, { idVar, orderVar }, mapping));
    setPendingEngine(null);
    if (engineId === "id_corrections") {
      toast.success("Ajoutez des corrections dans le tableau ci-dessous, ou importez un CSV.");
      return;
    }
    toast.success(`${preset.rules.length} règle(s) et ${preset.derived.length} variable(s) ajoutées.`);
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <HeadingWithHelp
              as="h3"
              className="text-base"
              help={HELP.engines.catalog}
            >
              Moteur de règles de nettoyage
            </HeadingWithHelp>
            <p className="text-xs text-muted-foreground">
              Cherchez un moteur (tension, dates, skip, OMS…), appliquez-le, puis ajustez l&apos;action.
            </p>
          </div>
          <Button onClick={() => setOpen(true)}>
            <Plus className="size-4" />
            Créer une règle
          </Button>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            id="engine-search"
            aria-label="Rechercher un moteur de règles"
            aria-describedby="engine-search-help"
            className="pl-9"
            placeholder="Rechercher : z-score OMS, RUTF, EI, patches ID, tension…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <span id="engine-search-help" className="sr-only">
            {HELP.engines.search}
          </span>
          <span className="absolute right-2 top-1/2 -translate-y-1/2">
            <FieldHelp text={HELP.engines.search} label="Aide recherche moteurs" />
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
          <p className="text-sm text-muted-foreground">Aucune règle ne correspond à cette recherche.</p>
        )}
        {visibleRules.map((rule) => (
          <Card key={rule.id} className="space-y-3 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="rounded-lg border border-cyan-500/20 bg-cyan-500/10 px-2.5 py-1 font-mono text-xs font-bold text-cyan-500">
                  {rule.id}
                </span>
                <div>
                  <h4 className="text-sm font-bold">{rule.name}</h4>
                  <p className="text-xs text-muted-foreground">
                    Cible: <span className="font-mono text-foreground">{rule.targetVar}</span> ·{" "}
                    {RULE_KIND_LABEL[rule.kind] ?? rule.kind} · {rule.action}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label={`Action de ${rule.name}`}
                  className="h-10 rounded-xl border border-input bg-background px-2 text-xs"
                  value={rule.action}
                  onChange={(e) => onChange(setRuleAction(project, rule.id, e.target.value as RuleAction))}
                >
                  <option value="flag">Signaler seulement</option>
                  <option value="recode_missing">Recoder en NA</option>
                  <option value="winsorize">Plafonner</option>
                  <option value="drop">Exclure la ligne</option>
                  <option value="dedupe">Supprimer le doublon</option>
                </select>
                <label className="flex min-h-11 items-center gap-2 text-xs">
                  <input type="checkbox" checked={rule.active} onChange={() => toggle(rule.id)} />
                  Active
                </label>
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
                ? `Règle « ${rule.name} » active : les lignes où ${rule.targetVar} est vide seront signalées.`
                : `Règle « ${rule.name} » ajoutée et appliquée au pipeline.`,
            );
          }}
        />
      )}
    </div>
  );
}

function EngineCatalog({
  project,
  idVar,
  orderVar,
  onIdVar,
  onOrderVar,
  chosen,
  rest,
  query,
  onApply,
}: {
  project: Project;
  idVar: string;
  orderVar: string;
  onIdVar: (value: string) => void;
  onOrderVar: (value: string) => void;
  chosen: typeof RULE_ENGINES;
  rest: typeof RULE_ENGINES;
  query: string;
  onApply: (id: RuleEngineId) => void;
}) {
  const vars = project.codebook.map((variable) => ({ value: variable.name, label: variable.name }));
  return (
    <Card className="space-y-4 p-5">
      <div>
        <HeadingWithHelp help={HELP.engines.catalog}>Catalogue de moteurs</HeadingWithHelp>
        <p className="mt-1 text-xs text-muted-foreground">
          Les moteurs déjà choisis restent en tête. Au clic sur « Ajouter », vous choisissez les
          colonnes concernées (préremplies, modifiables).
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <FieldSelect
          id="panel-id"
          label="Identifiant sujet (suivi)"
          help={HELP.engines.idVar}
          value={idVar}
          onChange={onIdVar}
          options={vars}
        />
        <FieldSelect
          id="panel-order"
          label="Visite ou date"
          help={HELP.engines.orderVar}
          value={orderVar}
          onChange={onOrderVar}
          options={vars}
        />
      </div>
      {chosen.length > 0 && (
        <EngineList title="Moteurs choisis" engines={chosen} chosen onApply={onApply} />
      )}
      {rest.length > 0 && (
        <EngineList
          title={chosen.length ? "Autres moteurs" : "Moteurs disponibles"}
          engines={rest}
          chosen={false}
          onApply={onApply}
        />
      )}
      {chosen.length === 0 && rest.length === 0 && (
        <p className="text-sm text-muted-foreground">Aucun moteur ne correspond à « {query} ».</p>
      )}
    </Card>
  );
}

function EngineList({
  title,
  engines,
  chosen,
  onApply,
}: {
  title: string;
  engines: typeof RULE_ENGINES;
  chosen: boolean;
  onApply: (id: RuleEngineId) => void;
}) {
  return (
    <div className="space-y-2">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{title}</p>
      <ul className="grid gap-3">
        {engines.map((engine) => (
          <li
            key={engine.id}
            className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-border bg-background/60 p-4"
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="text-sm font-bold">{engine.name}</h4>
                <Badge tone={chosen ? "emerald" : "slate"}>{engine.domain}</Badge>
                {chosen && <Badge tone="cyan">Choisi</Badge>}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{engine.description}</p>
            </div>
            <Button type="button" size="sm" variant={chosen ? "outline" : "accent"} onClick={() => onApply(engine.id)}>
              {chosen ? "Réappliquer" : "Ajouter"}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function cellText(row: DataRow, aliases: string[]) {
  for (const alias of aliases) {
    const value = row[alias];
    if (value !== undefined && value !== null && String(value).trim() !== "") return String(value);
  }
  return "";
}

function patchesFromCsv(text: string): CellPatch[] {
  const { rows } = parseCsv(text);
  const patches: CellPatch[] = [];
  for (const row of rows) {
    const matchVar = cellText(row, ["match_var", "variable_cible", "if_var", "uuid_var", "id_var"]);
    const matchValue = cellText(row, ["match_value", "valeur_cible", "if_value", "uuid", "old_id"]);
    const setVar = cellText(row, ["set_var", "variable", "then_var", "target", "colonne"]);
    const setValue = cellText(row, ["set_value", "nouvelle_valeur", "then_value", "new_id", "value"]);
    const note = cellText(row, ["note", "comment", "commentaire"]);
    if (!matchVar || !matchValue || !setVar) continue;
    patches.push({
      id: uid("patch"),
      matchVar,
      matchValue,
      setVar,
      setValue,
      note: note || undefined,
    });
  }
  return patches;
}

function PatchCard({
  project,
  onChange,
}: {
  project: Project;
  onChange: (project: Project) => void;
}) {
  const patches = project.patches ?? [];
  const vars = project.codebook.map((variable) => ({ value: variable.name, label: variable.name }));
  const [matchVar, setMatchVar] = useState(vars[0]?.value ?? "");
  const [matchValue, setMatchValue] = useState("");
  const [setVar, setSetVar] = useState(vars[0]?.value ?? "");
  const [setValue, setSetValue] = useState("");
  const [note, setNote] = useState("");

  function addPatch(event: FormEvent) {
    event.preventDefault();
    if (!matchVar || matchValue.trim() === "" || !setVar) {
      toast.error("Indiquez la variable de matching, sa valeur, et la colonne à corriger.");
      return;
    }
    const item: CellPatch = {
      id: uid("patch"),
      matchVar,
      matchValue: matchValue.trim(),
      setVar,
      setValue: setValue.trim(),
      note: note.trim() || undefined,
    };
    onChange(patchPatches(project, [...patches, item]));
    setMatchValue("");
    setSetValue("");
    setNote("");
    toast.success("Correction ajoutée.");
  }

  async function importCsv(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    const imported = patchesFromCsv(text);
    if (!imported.length) {
      toast.error("Aucune ligne lisible. Colonnes attendues : match_var, match_value, set_var, set_value, note.");
      return;
    }
    onChange(patchPatches(project, [...patches, ...imported]));
    toast.success(`${imported.length} correction(s) importée(s).`);
  }

  return (
    <Card className="space-y-4 p-5">
      <div>
        <HeadingWithHelp help={HELP.patches.section}>Corrections ID / recodages ciblés</HeadingWithHelp>
        <p className="mt-1 text-xs text-muted-foreground">
          Équivalent générique des milliers de <span className="font-mono">replace</span> Stata : si
          une clé (uuid, ID, visite) égale une valeur, alors corriger une autre colonne. Rien n&apos;est
          appliqué sans votre CSV ou votre saisie.
        </p>
      </div>
      <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" onSubmit={addPatch}>
        <FieldSelect
          id="patch-match-var"
          label="Si cette variable…"
          help={HELP.patches.matchVar}
          value={matchVar}
          onChange={setMatchVar}
          options={vars}
        />
        <div>
          <LabelWithHelp htmlFor="patch-match-value" help={HELP.patches.matchValue}>
            vaut
          </LabelWithHelp>
          <Input
            id="patch-match-value"
            value={matchValue}
            onChange={(e) => setMatchValue(e.target.value)}
            placeholder="uuid ou ID erroné"
          />
        </div>
        <FieldSelect
          id="patch-set-var"
          label="alors corriger"
          help={HELP.patches.setVar}
          value={setVar}
          onChange={setSetVar}
          options={vars}
        />
        <div>
          <LabelWithHelp htmlFor="patch-set-value" help={HELP.patches.setValue}>
            Nouvelle valeur
          </LabelWithHelp>
          <Input
            id="patch-set-value"
            value={setValue}
            onChange={(e) => setSetValue(e.target.value)}
            placeholder="ID corrigé"
          />
        </div>
        <div>
          <LabelWithHelp htmlFor="patch-note" help={HELP.patches.note}>
            Note (optionnel)
          </LabelWithHelp>
          <Input id="patch-note" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <div className="flex items-end gap-2">
          <Button type="submit" className="flex-1">
            Ajouter
          </Button>
          <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-input px-3 text-xs">
            <Upload className="size-4" />
            CSV
            <FieldHelp text={HELP.patches.csv} label="Aide import CSV corrections" />
            <input
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              aria-label="Importer un CSV de corrections"
              onChange={(e) => {
                void importCsv(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
        </div>
      </form>
      {patches.length > 0 && (
        <ul className="space-y-2">
          {patches.map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-xs"
            >
              <span>
                <span className="font-mono">
                  {item.matchVar}={item.matchValue}
                </span>
                {" → "}
                <span className="font-mono font-bold">
                  {item.setVar}={item.setValue}
                </span>
                {item.note ? <span className="text-muted-foreground"> · {item.note}</span> : null}
              </span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label={`Supprimer le patch ${item.matchValue}`}
                onClick={() => onChange(patchPatches(project, patches.filter((row) => row.id !== item.id)))}
              >
                <Trash2 className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function DerivedCard({
  project,
  idVar,
  orderVar,
  onChange,
}: {
  project: Project;
  idVar: string;
  orderVar: string;
  onChange: (project: Project) => void;
}) {
  const derived = project.derived ?? [];
  const [name, setName] = useState("");
  const [label, setLabel] = useState("");
  const [kind, setKind] = useState<DerivedKind>("lag_delta");
  const [sourceVar, setSourceVar] = useState(project.codebook[0]?.name ?? "");
  const [sourceVar2, setSourceVar2] = useState(project.codebook[1]?.name ?? project.codebook[0]?.name ?? "");
  const [scale, setScale] = useState("1");
  const [cuts, setCuts] = useState("18, 25, 40");
  const [unit, setUnit] = useState<"years" | "months" | "days">("years");
  const [sexVar, setSexVar] = useState(project.codebook.find((v) => /sex|gender|sexe/i.test(v.name))?.name ?? "");
  const [ageUnit, setAgeUnit] = useState<"days" | "months" | "years">("months");
  const [weightVar, setWeightVar] = useState(project.codebook.find((v) => /weight|poids/i.test(v.name))?.name ?? "");
  const [heightVar, setHeightVar] = useState(project.codebook.find((v) => /height|taille/i.test(v.name))?.name ?? "");
  const [muacVar, setMuacVar] = useState(project.codebook.find((v) => /muac|pb/i.test(v.name))?.name ?? "");
  const varOptions = [
    { value: "", label: "(aucune)" },
    ...project.codebook.map((variable) => ({ value: variable.name, label: variable.name })),
  ];

  function addDerived(event: FormEvent) {
    event.preventDefault();
    const slug = (name.trim() || (kind === "who_zscore" ? "who_zscore" : "")).replace(/\s+/g, "_");
    if (!slug) {
      toast.error("Donnez un nom à la variable calculée.");
      return;
    }
    if (kind !== "who_zscore") {
      if (project.codebook.some((variable) => variable.name === slug) || derived.some((item) => item.name === slug)) {
        toast.error("Ce nom existe déjà dans le codebook.");
        return;
      }
    }
    const needsPanel = kind !== "cut_bin" && kind !== "date_diff" && kind !== "who_zscore";
    if (needsPanel && (!idVar || !orderVar)) {
      toast.error("Choisissez d'abord l'identifiant et la visite ci-dessus.");
      return;
    }
    if (kind === "who_zscore" && (!sexVar || !sourceVar)) {
      toast.error("Les z-scores OMS demandent le sexe et l'âge.");
      return;
    }
    const item: DerivedVariable = {
      id: uid("drv"),
      name: slug,
      label:
        label.trim() ||
        (kind === "who_zscore" ? "Z-scores OMS 2006" : kind === "gain_kgd" ? "Gain de poids (g/kg/jour)" : slug),
      kind,
      sourceVar,
      sourceVar2: kind === "date_diff" || kind === "gain_kgd" ? sourceVar2 || undefined : undefined,
      idVar: needsPanel ? idVar : undefined,
      orderVar: needsPanel ? orderVar : undefined,
      scale: kind === "lag_delta" ? Number(scale) || 1 : kind === "gain_kgd" ? Number(scale) || 7 : undefined,
      unit: kind === "date_diff" ? unit : undefined,
      cuts:
        kind === "cut_bin"
          ? cuts
              .split(",")
              .map((item) => Number(item.trim().replace(",", ".")))
              .filter((value) => Number.isFinite(value))
          : undefined,
      sexVar: kind === "who_zscore" ? sexVar : undefined,
      ageVar: kind === "who_zscore" ? sourceVar : undefined,
      ageUnit: kind === "who_zscore" ? ageUnit : undefined,
      weightVar: kind === "who_zscore" ? weightVar || undefined : undefined,
      heightVar: kind === "who_zscore" ? heightVar || undefined : undefined,
      muacVar: kind === "who_zscore" ? muacVar || undefined : undefined,
    };
    onChange(patchDerived(project, [...derived, item]));
    setName("");
    setLabel("");
    toast.success(kind === "who_zscore" ? "Z-scores OMS ajoutés (haz, waz, whz, bmiz, acaz)." : `Variable ${slug} ajoutée.`);
  }

  return (
    <Card className="space-y-4 p-5">
      <div>
        <HeadingWithHelp help={HELP.derived.section}>
          Variables de suivi (admission, sortie, lag, tranches)
        </HeadingWithHelp>
        <p className="mt-1 text-xs text-muted-foreground">
          Équivalent générique de <span className="font-mono">bysort id:</span> dans Stata : écart
          vs visite précédente, valeur à la 1re / dernière visite, découpage en classes.
        </p>
      </div>
      <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" onSubmit={addDerived}>
        <div>
          <LabelWithHelp htmlFor="drv-name" help={HELP.derived.name}>
            Nom
          </LabelWithHelp>
          <Input id="drv-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="wgain_w" />
        </div>
        <div>
          <LabelWithHelp htmlFor="drv-label" help={HELP.derived.label}>
            Libellé
          </LabelWithHelp>
          <Input
            id="drv-label"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Gain de poids (g)"
          />
        </div>
        <FieldSelect
          id="drv-kind"
          label="Calcul"
          help={`${HELP.derived.kind} ${DERIVED_KIND_HELP[kind]}`}
          value={kind}
          onChange={(value) => {
            const next = value as DerivedKind;
            setKind(next);
            if (next === "gain_kgd") {
              setScale("7");
              setSourceVar2("");
            }
            if (next === "lag_delta") setScale("1");
          }}
          options={(
            ["lag_delta", "lag_pct", "gain_kgd", "first_by_id", "last_by_id", "cut_bin", "date_diff", "who_zscore"] as DerivedKind[]
          ).map((item) => ({ value: item, label: derivedKindLabel(item) }))}
        />
        <FieldSelect
          id="drv-source"
          label={kind === "who_zscore" ? "Âge" : "Variable source"}
          help={kind === "who_zscore" ? HELP.derived.whoAge : HELP.derived.source}
          value={sourceVar}
          onChange={setSourceVar}
          options={project.codebook.map((variable) => ({
            value: variable.name,
            label: variable.name,
          }))}
        />
        {kind === "who_zscore" && (
          <>
            <FieldSelect
              id="drv-sex"
              label="Sexe"
              help={HELP.derived.whoSex}
              value={sexVar}
              onChange={setSexVar}
              options={varOptions.filter((o) => o.value)}
            />
            <FieldSelect
              id="drv-age-unit"
              label="Unité d'âge"
              help={HELP.derived.whoAgeUnit}
              value={ageUnit}
              onChange={(value) => setAgeUnit(value as "days" | "months" | "years")}
              options={[
                { value: "days", label: "Jours" },
                { value: "months", label: "Mois" },
                { value: "years", label: "Années" },
              ]}
            />
            <FieldSelect
              id="drv-weight"
              label="Poids (kg)"
              help={HELP.derived.whoWeight}
              value={weightVar}
              onChange={setWeightVar}
              options={varOptions}
            />
            <FieldSelect
              id="drv-height"
              label="Taille (cm)"
              help={HELP.derived.whoHeight}
              value={heightVar}
              onChange={setHeightVar}
              options={varOptions}
            />
            <FieldSelect
              id="drv-muac"
              label="PB / MUAC"
              help={HELP.derived.whoMuac}
              value={muacVar}
              onChange={setMuacVar}
              options={varOptions}
            />
          </>
        )}
        {kind === "lag_delta" && (
          <div>
            <LabelWithHelp htmlFor="drv-scale" help={HELP.derived.scale}>
              Échelle (ex. 1000 pour kg → g)
            </LabelWithHelp>
            <Input id="drv-scale" value={scale} onChange={(e) => setScale(e.target.value)} />
          </div>
        )}
        {kind === "gain_kgd" && (
          <>
            <FieldSelect
              id="drv-gain-date"
              label="Date (si la visite n'est pas une date)"
              help={HELP.derived.gainDate}
              value={sourceVar2}
              onChange={setSourceVar2}
              options={varOptions}
            />
            <div>
              <LabelWithHelp htmlFor="drv-gain-days" help={HELP.derived.gainDays}>
                Jours par visite si date absente
              </LabelWithHelp>
              <Input
                id="drv-gain-days"
                value={scale}
                onChange={(e) => setScale(e.target.value)}
                placeholder="7"
              />
            </div>
          </>
        )}
        {kind === "cut_bin" && (
          <div>
            <LabelWithHelp htmlFor="drv-cuts" help={HELP.derived.cuts}>
              Seuils (virgules)
            </LabelWithHelp>
            <Input id="drv-cuts" value={cuts} onChange={(e) => setCuts(e.target.value)} />
          </div>
        )}
        {kind === "date_diff" && (
          <>
            <FieldSelect
              id="drv-source-2"
              label="Date de fin"
              help="Date de fin de l’intervalle (ex. sortie, date de mesure 2)."
              value={sourceVar2}
              onChange={setSourceVar2}
              options={project.codebook.map((variable) => ({
                value: variable.name,
                label: variable.name,
              }))}
            />
            <FieldSelect
              id="drv-unit"
              label="Unité"
              help="Unité d’affichage de la durée calculée (années, mois ou jours)."
              value={unit}
              onChange={(value) => setUnit(value as "years" | "months" | "days")}
              options={[
                { value: "years", label: "Années" },
                { value: "months", label: "Mois" },
                { value: "days", label: "Jours" },
              ]}
            />
          </>
        )}
        <div className="flex items-end">
          <Button type="submit" className="w-full">
            Ajouter la variable
          </Button>
        </div>
      </form>
      {derived.length > 0 && (
        <ul className="space-y-2">
          {derived.map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-xs"
            >
              <span>
                <span className="font-mono font-bold">{item.name}</span>
                <span className="text-muted-foreground">
                  {" "}
                  · {derivedKindLabel(item.kind)}
                  {item.kind === "who_zscore"
                    ? ` (${item.sexVar}, ${item.ageVar ?? item.sourceVar})`
                    : ` de ${item.sourceVar}`}
                </span>
              </span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label={`Supprimer ${item.name}`}
                onClick={() => onChange(patchDerived(project, derived.filter((row) => row.id !== item.id)))}
              >
                <Trash2 className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function EngineMappingModal({
  engineId,
  project,
  onClose,
  onConfirm,
}: {
  engineId: RuleEngineId;
  project: Project;
  onClose: () => void;
  onConfirm: (mapping: EngineMapping) => void;
}) {
  const meta = RULE_ENGINES.find((engine) => engine.id === engineId);
  const slots = ENGINE_SLOTS[engineId] ?? [];
  const [mapping, setMapping] = useState<EngineMapping>(() =>
    guessEngineMapping(engineId, project.codebook, sampleRows(project.raw)),
  );
  const vars = project.codebook.map((variable) => ({ value: variable.name, label: variable.name }));

  function setSlot(slot: EngineSlot, value: string) {
    setMapping((current) => ({ ...current, [slot.key]: value }));
  }

  function toggleMulti(slot: EngineSlot, name: string, checked: boolean) {
    const selected = new Set(
      (mapping[slot.key] ?? "")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean),
    );
    if (checked) selected.add(name);
    else selected.delete(name);
    setSlot(slot, [...selected].join(","));
  }

  const modal = (
    <div
      className="fixed inset-0 z-100 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="engine-mapping-title"
    >
      <Card className="flex max-h-[min(90vh,720px)] w-full max-w-lg flex-col overflow-hidden shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-border px-6 py-4">
          <div>
            <h3 id="engine-mapping-title" className="font-bold">
              Colonnes pour « {meta?.name ?? engineId} »
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Préremplies automatiquement — ajustez avant d&apos;ajouter le moteur.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="inline-flex size-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-5" />
          </button>
        </div>
        <div className="space-y-4 overflow-y-auto p-6">
          {slots.map((slot) => {
            if (slot.multi) {
              const selected = new Set(
                (mapping[slot.key] ?? "")
                  .split(",")
                  .map((item) => item.trim())
                  .filter(Boolean),
              );
              const candidates = [
                ...new Set([
                  ...selected,
                  ...project.codebook
                    .filter((variable) =>
                      slot.aliases.some((alias) =>
                        `${variable.name} ${variable.label}`.toLowerCase().includes(alias.toLowerCase()),
                      ),
                    )
                    .map((variable) => variable.name),
                  ...project.codebook.map((variable) => variable.name),
                ]),
              ].slice(0, 40);
              return (
                <div key={slot.key} className="space-y-2">
                  <p className="text-xs font-semibold text-muted-foreground">{slot.label}</p>
                  <div className="max-h-40 space-y-1 overflow-y-auto rounded-xl border border-border p-2">
                    {candidates.map((name) => (
                      <label key={name} className="flex min-h-9 items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          checked={selected.has(name)}
                          onChange={(e) => toggleMulti(slot, name, e.target.checked)}
                        />
                        <span className="font-mono">{name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              );
            }
            return (
              <FieldSelect
                key={slot.key}
                id={`engine-slot-${slot.key}`}
                label={slot.label + (slot.required ? " *" : "")}
                help="Laissez vide pour ignorer ce rôle dans le moteur."
                value={mapping[slot.key] ?? ""}
                onChange={(value) => setSlot(slot, value)}
                options={[{ value: "", label: "— Ignorer —" }, ...vars]}
              />
            );
          })}
        </div>
        <div className="flex shrink-0 justify-end gap-2 border-t border-border px-6 py-4">
          <Button type="button" variant="ghost" onClick={onClose}>
            Annuler
          </Button>
          <Button type="button" variant="accent" onClick={() => onConfirm(mapping)}>
            Ajouter le moteur
          </Button>
        </div>
      </Card>
    </div>
  );

  return createPortal(modal, document.body);
}

function RuleModal({
  project,
  idVar,
  orderVar,
  onClose,
  onSave,
}: {
  project: Project;
  idVar: string;
  orderVar: string;
  onClose: () => void;
  onSave: (rule: CleaningRule) => void;
}) {
  const [name, setName] = useState("");
  const [targetVar, setTargetVar] = useState(project.codebook[0]?.name ?? "");
  const [kind, setKind] = useState<RuleKind>("required");
  const [action, setAction] = useState<RuleAction>("flag");
  const [values, setValues] = useState("-99, 999");
  const [min, setMin] = useState("0");
  const [max, setMax] = useState("120");
  const [equals, setEquals] = useState("0");
  const [variable2, setVariable2] = useState(project.codebook[1]?.name ?? project.codebook[0]?.name ?? "");
  const [threshold, setThreshold] = useState("0.2");
  const [panelId, setPanelId] = useState(idVar);
  const [panelOrder, setPanelOrder] = useState(orderVar);
  const [minDelta, setMinDelta] = useState("-500");
  const [maxDelta, setMaxDelta] = useState("700");
  const [scale, setScale] = useState("1");
  const [mode, setMode] = useState<"abs" | "percent">("abs");
  const [ifOp, setIfOp] = useState<LogicOp>("eq");
  const [ifValue, setIfValue] = useState("0");
  const [thenVar, setThenVar] = useState(project.codebook[1]?.name ?? "");
  const [thenOp, setThenOp] = useState<LogicOp>("missing");
  const [thenValue, setThenValue] = useState("");
  const [whoIndex, setWhoIndex] = useState<"haz" | "waz" | "whz" | "bmiz" | "acaz">("whz");
  const [compareOp, setCompareOp] = useState<CompareOp>("gt");
  const [offsetDays, setOffsetDays] = useState("0");
  const [minDays, setMinDays] = useState("0");
  const [maxDays, setMaxDays] = useState("14");
  const [ifVar, setIfVar] = useState(project.codebook[0]?.name ?? "");
  const [digits, setDigits] = useState("0, 5");
  const [lodThreshold, setLodThreshold] = useState("0.01");

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const params: CleaningRule["params"] = {};
    if (kind === "sentinel") {
      params.values = values.split(",").map((item) => parseScalar(item));
    }
    if (kind === "range") {
      params.min = Number(min);
      params.max = Number(max);
    }
    if (kind === "equals" || kind === "consent") params.equals = parseScalar(equals);
    if (kind === "duplicate") params.columns = [targetVar];
    if (kind === "repeat_diff") {
      params.variable2 = variable2;
      params.threshold = Number(threshold);
    }
    if (kind === "panel_delta") {
      params.idVar = panelId;
      params.orderVar = panelOrder;
      params.minDelta = Number(minDelta);
      params.maxDelta = Number(maxDelta);
      params.scale = Number(scale) || 1;
      params.mode = mode;
    }
    if (kind === "logic_if") {
      params.ifOp = ifOp;
      params.ifValue = parseScalar(ifValue);
      params.thenVar = thenVar;
      params.thenOp = thenOp;
      params.thenValue = parseScalar(thenValue);
    }
    if (kind === "who_flag") params.index = whoIndex;
    if (kind === "cross_compare") {
      params.variable2 = variable2;
      params.op = compareOp;
    }
    if (kind === "diff_range") {
      params.variable2 = variable2;
      params.min = Number(min);
      params.max = Number(max);
    }
    if (kind === "date_order") {
      params.variable2 = variable2;
      params.op = compareOp;
      params.offsetDays = Number(offsetDays) || 0;
    }
    if (kind === "date_window") {
      params.variable2 = variable2;
      params.minDays = Number(minDays);
      params.maxDays = Number(maxDays);
    }
    if (kind === "skip_logic") {
      params.ifVar = ifVar;
      params.ifOp = ifOp;
      params.ifValue = parseScalar(ifValue);
    }
    if (kind === "digit_heaping") {
      params.digits = digits
        .split(",")
        .map((item) => Number(item.trim()))
        .filter((value) => Number.isFinite(value));
    }
    if (kind === "below_lod") params.threshold = Number(lodThreshold);
    onSave({
      id: uid("RULE"),
      name,
      kind,
      targetVar,
      action,
      params,
      active: true,
    });
  }

  const vars = project.codebook.map((variable) => ({ value: variable.name, label: variable.name }));

  const modal = (
    <div
      className="fixed inset-0 z-100 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rule-modal-title"
    >
      <Card className="flex max-h-[min(90vh,720px)] w-full max-w-lg flex-col overflow-hidden shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-border px-6 py-4">
          <h3 id="rule-modal-title" className="font-bold">
            Ajouter une règle
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="inline-flex size-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-5" />
          </button>
        </div>
        <form className="space-y-4 overflow-y-auto p-6" onSubmit={onSubmit}>
          <div>
            <LabelWithHelp htmlFor="rule-name" help={HELP.rule.name}>
              Nom
            </LabelWithHelp>
            <Input id="rule-name" required value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <FieldSelect
              id="target"
              label="Variable"
              help={HELP.rule.target}
              value={targetVar}
              onChange={setTargetVar}
              options={vars}
            />
            <FieldSelect
              id="kind"
              label="Type de règle"
              help={`${HELP.rule.kind} ${RULE_KIND_HELP[kind]}`}
              value={kind}
              onChange={(value) => {
                const next = value as RuleKind;
                setKind(next);
                if (next === "required") setAction("flag");
                if (next === "sentinel") setAction("recode_missing");
              }}
              options={(Object.keys(RULE_KIND_LABEL) as RuleKind[]).map((item) => ({
                value: item,
                label: RULE_KIND_LABEL[item],
              }))}
            />
          </div>
          {kind === "required" ? (
            <p className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 px-3 py-2 text-xs text-muted-foreground">
              Signale les lignes où la variable est vide (null / NA). Ce n’est pas une sentinelle :
              les codes −99 / 999 se règlent avec « Codes sentinelles ».
            </p>
          ) : null}
          <div>
            <LabelWithHelp htmlFor="action" help={`${HELP.rule.action} ${RULE_ACTION_HELP[action]}`}>
              Action
            </LabelWithHelp>
            <select
              id="action"
              className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
              value={action}
              onChange={(e) => setAction(e.target.value as RuleAction)}
            >
              <option value="flag">Signaler (flag)</option>
              {kind !== "required" ? (
                <option value="recode_missing">Recoder en manquant</option>
              ) : null}
              <option value="drop">Exclure la ligne</option>
              {kind !== "required" ? (
                <>
                  <option value="winsorize">Winsoriser</option>
                  <option value="dedupe">Dédupliquer</option>
                </>
              ) : null}
            </select>
          </div>
          {kind === "sentinel" && (
            <div>
              <LabelWithHelp htmlFor="values" help={HELP.rule.sentinel}>
                Valeurs sentinelles
              </LabelWithHelp>
              <Input id="values" value={values} onChange={(e) => setValues(e.target.value)} />
            </div>
          )}
          {kind === "range" && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <LabelWithHelp htmlFor="min" help={HELP.rule.range}>
                  Min
                </LabelWithHelp>
                <Input id="min" value={min} onChange={(e) => setMin(e.target.value)} />
              </div>
              <div>
                <LabelWithHelp htmlFor="max" help={HELP.rule.range}>
                  Max
                </LabelWithHelp>
                <Input id="max" value={max} onChange={(e) => setMax(e.target.value)} />
              </div>
            </div>
          )}
          {(kind === "equals" || kind === "consent") && (
            <div>
              <LabelWithHelp htmlFor="equals" help={HELP.rule.equals}>
                Valeur cible
              </LabelWithHelp>
              <Input id="equals" value={equals} onChange={(e) => setEquals(e.target.value)} />
            </div>
          )}
          {kind === "repeat_diff" && (
            <div className="grid grid-cols-2 gap-3">
              <FieldSelect
                id="variable2"
                label="Seconde mesure"
                help="Deuxième colonne du même item (retest / double saisie)."
                value={variable2}
                onChange={setVariable2}
                options={vars}
              />
              <div>
                <LabelWithHelp htmlFor="threshold" help={HELP.rule.threshold}>
                  Écart max toléré
                </LabelWithHelp>
                <Input id="threshold" value={threshold} onChange={(e) => setThreshold(e.target.value)} />
              </div>
            </div>
          )}
          {kind === "panel_delta" && (
            <div className="grid grid-cols-2 gap-3">
              <FieldSelect
                id="panel-id-rule"
                label="Identifiant"
                help={HELP.engines.idVar}
                value={panelId}
                onChange={setPanelId}
                options={vars}
              />
              <FieldSelect
                id="panel-order-rule"
                label="Visite / date"
                help={HELP.engines.orderVar}
                value={panelOrder}
                onChange={setPanelOrder}
                options={vars}
              />
              <div>
                <LabelWithHelp htmlFor="min-delta" help={HELP.rule.panelDelta}>
                  Delta min
                </LabelWithHelp>
                <Input id="min-delta" value={minDelta} onChange={(e) => setMinDelta(e.target.value)} />
              </div>
              <div>
                <LabelWithHelp htmlFor="max-delta" help={HELP.rule.panelDelta}>
                  Delta max
                </LabelWithHelp>
                <Input id="max-delta" value={maxDelta} onChange={(e) => setMaxDelta(e.target.value)} />
              </div>
              <div>
                <LabelWithHelp htmlFor="scale" help={HELP.derived.scale}>
                  Échelle
                </LabelWithHelp>
                <Input id="scale" value={scale} onChange={(e) => setScale(e.target.value)} />
              </div>
              <FieldSelect
                id="mode"
                label="Mode"
                help="Absolu = différence brute ; % = variation relative entre deux visites."
                value={mode}
                onChange={(value) => setMode(value as "abs" | "percent")}
                options={[
                  { value: "abs", label: "Écart absolu" },
                  { value: "percent", label: "Variation %" },
                ]}
              />
            </div>
          )}
          {kind === "logic_if" && (
            <div className="grid grid-cols-2 gap-3">
              <FieldSelect
                id="if-op"
                label="Si la variable…"
                value={ifOp}
                onChange={(value) => setIfOp(value as LogicOp)}
                options={LOGIC_OPS}
              />
              {ifOp !== "missing" && ifOp !== "not_missing" && (
                <div>
                  <Label htmlFor="if-value">Valeur</Label>
                  <Input id="if-value" value={ifValue} onChange={(e) => setIfValue(e.target.value)} />
                </div>
              )}
              <FieldSelect id="then-var" label="Alors, la variable…" value={thenVar} onChange={setThenVar} options={vars} />
              <FieldSelect
                id="then-op"
                label="doit être"
                value={thenOp}
                onChange={(value) => setThenOp(value as LogicOp)}
                options={LOGIC_OPS}
              />
              {thenOp !== "missing" && thenOp !== "not_missing" && (
                <div className="col-span-2">
                  <Label htmlFor="then-value">Valeur</Label>
                  <Input id="then-value" value={thenValue} onChange={(e) => setThenValue(e.target.value)} />
                </div>
              )}
            </div>
          )}
          {kind === "who_flag" && (
            <FieldSelect
              id="who-index"
              label="Indice OMS (colonne déjà calculée)"
              value={whoIndex}
              onChange={(value) => setWhoIndex(value as "haz" | "waz" | "whz" | "bmiz" | "acaz")}
              options={[
                { value: "haz", label: "HAZ hors [-6 ; 6]" },
                { value: "waz", label: "WAZ hors [-6 ; 5]" },
                { value: "whz", label: "WHZ hors [-5 ; 5]" },
                { value: "bmiz", label: "BMIZ hors [-5 ; 5]" },
                { value: "acaz", label: "ACAZ hors [-5 ; 5]" },
              ]}
            />
          )}
          {(kind === "cross_compare" || kind === "diff_range" || kind === "date_order" || kind === "date_window") && (
            <FieldSelect
              id="variable2-generic"
              label={kind.startsWith("date") ? "Date de référence" : "Seconde variable"}
              value={variable2}
              onChange={setVariable2}
              options={vars}
            />
          )}
          {kind === "cross_compare" && (
            <FieldSelect
              id="compare-op"
              label="La cible doit être"
              value={compareOp}
              onChange={(value) => setCompareOp(value as CompareOp)}
              options={COMPARE_OPS}
            />
          )}
          {kind === "diff_range" && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="diff-min">Écart min</Label>
                <Input id="diff-min" value={min} onChange={(e) => setMin(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="diff-max">Écart max</Label>
                <Input id="diff-max" value={max} onChange={(e) => setMax(e.target.value)} />
              </div>
            </div>
          )}
          {kind === "date_order" && (
            <div className="grid grid-cols-2 gap-3">
              <FieldSelect
                id="date-op"
                label="Ordre attendu"
                value={compareOp}
                onChange={(value) => setCompareOp(value as CompareOp)}
                options={COMPARE_OPS}
              />
              <div>
                <Label htmlFor="offset-days">Décalage (jours)</Label>
                <Input id="offset-days" value={offsetDays} onChange={(e) => setOffsetDays(e.target.value)} />
              </div>
            </div>
          )}
          {kind === "date_window" && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="min-days">Jours min</Label>
                <Input id="min-days" value={minDays} onChange={(e) => setMinDays(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="max-days">Jours max</Label>
                <Input id="max-days" value={maxDays} onChange={(e) => setMaxDays(e.target.value)} />
              </div>
            </div>
          )}
          {kind === "skip_logic" && (
            <div className="grid grid-cols-2 gap-3">
              <FieldSelect id="if-var" label="Si cette question…" value={ifVar} onChange={setIfVar} options={vars} />
              <FieldSelect
                id="skip-if-op"
                label="vaut"
                value={ifOp}
                onChange={(value) => setIfOp(value as LogicOp)}
                options={LOGIC_OPS}
              />
              {ifOp !== "missing" && ifOp !== "not_missing" && (
                <div className="col-span-2">
                  <LabelWithHelp htmlFor="skip-if-value" help={HELP.rule.skipLogic}>
                    Valeur filtre (le détail doit alors être vide)
                  </LabelWithHelp>
                  <Input id="skip-if-value" value={ifValue} onChange={(e) => setIfValue(e.target.value)} />
                </div>
              )}
            </div>
          )}
          {kind === "digit_heaping" && (
            <div>
              <LabelWithHelp htmlFor="digits" help={HELP.rule.digits}>
                Chiffres à signaler
              </LabelWithHelp>
              <Input id="digits" value={digits} onChange={(e) => setDigits(e.target.value)} />
            </div>
          )}
          {kind === "below_lod" && (
            <div>
              <LabelWithHelp htmlFor="lod" help={HELP.rule.lod}>
                Seuil de détection
              </LabelWithHelp>
              <Input id="lod" value={lodThreshold} onChange={(e) => setLodThreshold(e.target.value)} />
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Annuler
            </Button>
            <Button type="submit">Enregistrer</Button>
          </div>
        </form>
      </Card>
    </div>
  );

  if (typeof document === "undefined") return null;
  return createPortal(modal, document.body);
}

function FieldSelect({
  id,
  label,
  value,
  onChange,
  options,
  help,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
  help?: string;
}) {
  return (
    <div>
      {help ? (
        <LabelWithHelp htmlFor={id} help={help}>
          {label}
        </LabelWithHelp>
      ) : (
        <Label htmlFor={id}>{label}</Label>
      )}
      <select
        id={id}
        className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}
