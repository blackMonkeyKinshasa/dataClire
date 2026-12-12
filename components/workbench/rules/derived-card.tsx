"use client";

import { FormEvent, useState } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { HeadingWithHelp, LabelWithHelp } from "@/components/ui/field-help";
import { Input } from "@/components/ui/input";
import { DERIVED_KIND_HELP, HELP } from "@/lib/help/copy";
import { derivedKindLabel } from "@/lib/engine/panel";
import { patchDerived } from "@/lib/store/app-store";
import { uid } from "@/lib/utils";
import type { DerivedKind, DerivedVariable, Project } from "@/types";
import { FieldSelect } from "@/components/workbench/rules/shared";

export function DerivedCard({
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
