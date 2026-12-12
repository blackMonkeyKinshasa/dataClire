"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { HeadingWithHelp } from "@/components/ui/field-help";
import { HELP } from "@/lib/help/copy";
import { ENGINE_SLOTS, guessEngineMapping, RULE_ENGINES, type EngineMapping, type EngineSlot } from "@/lib/engine/engines";
import { RESEARCH_TYPES, researchTypeMeta } from "@/lib/engine/research-types";
import { sampleRows } from "@/lib/engine/table";
import type { Project, ResearchType, RuleEngineId } from "@/types";
import { FieldSelect } from "@/components/workbench/rules/shared";

export function EngineCatalog({
  project,
  idVar,
  orderVar,
  onIdVar,
  onOrderVar,
  chosen,
  rest,
  query,
  onApply,
  onResearchType,
  onCreateRule,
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
  onResearchType: (type: ResearchType) => void;
  onCreateRule: () => void;
}) {
  const vars = project.codebook.map((variable) => ({ value: variable.name, label: variable.name }));
  const research = researchTypeMeta(project.researchType);
  const recommended = research.recommended
    .map((id) => rest.find((engine) => engine.id === id))
    .filter((engine): engine is (typeof RULE_ENGINES)[number] => Boolean(engine));
  const others = rest.filter((engine) => !research.recommended.includes(engine.id));
  return (
    <Card className="space-y-4 p-5">
      <div>
        <HeadingWithHelp help={HELP.engines.catalog}>Catalogue de moteurs</HeadingWithHelp>
        <p className="mt-1 text-xs text-muted-foreground">
          Un moteur ajoute d&apos;un coup plusieurs contrôles prêts à l&apos;emploi. Ceux qui
          conviennent à votre type de recherche sont en premier. En cliquant sur « Ajouter », vous
          vérifiez quelles colonnes utiliser (elles sont déjà proposées).
        </p>
      </div>
      <FieldSelect
        id="research-type"
        label="Type de recherche"
        help={HELP.engines.researchType}
        value={research.id}
        onChange={(value) => onResearchType(value as ResearchType)}
        options={RESEARCH_TYPES.map((item) => ({ value: item.id, label: item.label }))}
      />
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
      {recommended.length > 0 && (
        <EngineList
          title={`Recommandés pour : ${research.label}`}
          engines={recommended}
          chosen={false}
          onApply={onApply}
        />
      )}
      {others.length > 0 && (
        <EngineList title="Ajouter d'autres moteurs" engines={others} chosen={false} onApply={onApply} secondary />
      )}
      {chosen.length === 0 && rest.length === 0 && (
        <p className="text-sm text-muted-foreground">Aucun moteur ne correspond à « {query} ».</p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-border p-4">
        <p className="text-xs text-muted-foreground">
          <strong className="font-semibold text-foreground">Il vous manque un contrôle ?</strong>{" "}
          Créez votre propre règle : une plage de valeurs, une liste de réponses permises, une
          condition entre deux colonnes…
        </p>
        <Button type="button" size="sm" variant="outline" onClick={onCreateRule}>
          <Plus className="size-4" />
          Créer une règle personnalisée
        </Button>
      </div>
    </Card>
  );
}

function EngineList({
  title,
  engines,
  chosen,
  onApply,
  secondary = false,
}: {
  title: string;
  engines: typeof RULE_ENGINES;
  chosen: boolean;
  onApply: (id: RuleEngineId) => void;
  /** Moteurs hors nutrition : présentés en retrait. */
  secondary?: boolean;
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
            <Button
              type="button"
              size="sm"
              variant={chosen || secondary ? "outline" : "accent"}
              onClick={() => onApply(engine.id)}
            >
              {chosen ? "Réappliquer" : "Ajouter"}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function EngineMappingModal({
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
