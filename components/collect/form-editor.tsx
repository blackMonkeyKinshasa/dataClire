"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, FileUp, Plus, Trash2, X } from "lucide-react";
import { ChoiceImportPanel } from "@/components/collect/choice-import-panel";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { tr } from "@/lib/i18n";
import { roleLabel } from "@/lib/engine/report-doc";
import { cn } from "@/lib/utils";
import {
  QUESTION_TYPES,
  MEDIA_RULES,
  isMediaType,
  suggestName,
  type MediaType,
  type Condition,
  type ConditionOp,
  type FormProblem,
  type Question,
  type QuestionType,
  type SurveyForm,
  type VariableRoleHint,
} from "@/lib/collect/form";

export function typeLabel(type: QuestionType) {
  const labels: Record<QuestionType, () => string> = {
    text: () => tr("Texte", "Text"),
    integer: () => tr("Nombre entier", "Whole number"),
    decimal: () => tr("Nombre décimal", "Decimal number"),
    select_one: () => tr("Choix unique", "Single choice"),
    select_multiple: () => tr("Choix multiples", "Multiple choice"),
    date: () => tr("Date", "Date"),
    geopoint: () => tr("Position GPS", "GPS position"),
    note: () => tr("Note (texte affiché, sans réponse)", "Note (displayed text, no answer)"),
    photo: () => tr("Photo (appareil photo ou galerie)", "Photo (camera or gallery)"),
    signature: () => tr("Signature au doigt", "Finger signature"),
    drawing: () => tr("Dessin", "Drawing"),
    annotate: () => tr("Photo annotée (dessiner sur une photo)", "Annotated photo (draw on a photo)"),
    audio: () => tr("Enregistrement sonore", "Audio recording"),
    video: () => tr("Vidéo", "Video"),
    file: () => tr("Fichier joint (PDF, Word, Excel…)", "Attached file (PDF, Word, Excel…)"),
  };
  return labels[type]();
}

/** Options du choix de type : les fichiers joints à part, pour rester lisible. */
function TypeOptions() {
  return (
    <>
      {QUESTION_TYPES.filter((type) => !isMediaType(type)).map((type) => (
        <option key={type} value={type}>
          {typeLabel(type)}
        </option>
      ))}
      <optgroup label={tr("Fichiers joints", "Attached files")}>
        {QUESTION_TYPES.filter(isMediaType).map((type) => (
          <option key={type} value={type}>
            {typeLabel(type)}
          </option>
        ))}
      </optgroup>
    </>
  );
}

/** Ce que reçoit une question à fichier joint (taille, format). */
export function mediaHint(type: MediaType): string {
  const mb = Math.round(MEDIA_RULES[type].maxBytes / 1024 / 1024);
  switch (type) {
    case "photo":
      return tr(`Photo réduite sur le téléphone avant l'envoi (${mb} Mo au plus).`, `Photo reduced on the phone before sending (${mb} MB max).`);
    case "annotate":
      return tr("L'enquêteur prend ou choisit une photo, puis entoure ou dessine dessus.", "The enumerator takes or picks a photo, then circles or draws on it.");
    case "signature":
      return tr("La personne signe au doigt sur l'écran (consentement éclairé).", "The person signs with a finger on the screen (informed consent).");
    case "drawing":
      return tr("Dessin libre au doigt sur l'écran.", "Free finger drawing on the screen.");
    case "audio":
      return tr(`Enregistré par le micro du téléphone (${mb} Mo au plus, environ 20 minutes).`, `Recorded with the phone's microphone (${mb} MB max, about 20 minutes).`);
    case "video":
      return tr(`Filmée avec l'appareil photo (${mb} Mo au plus : une vidéo courte).`, `Filmed with the camera (${mb} MB max: a short video).`);
    case "file":
      return tr(`PDF, image, Word, Excel, OpenDocument, texte ou CSV (${mb} Mo au plus).`, `PDF, image, Word, Excel, OpenDocument, text or CSV (${mb} MB max).`);
  }
}

const OPS: Array<{ id: ConditionOp; label: () => string; needsValue: boolean }> = [
  { id: "eq", label: () => "=", needsValue: true },
  { id: "neq", label: () => "≠", needsValue: true },
  { id: "gt", label: () => ">", needsValue: true },
  { id: "gte", label: () => "≥", needsValue: true },
  { id: "lt", label: () => "<", needsValue: true },
  { id: "lte", label: () => "≤", needsValue: true },
  { id: "selected", label: () => tr("a coché", "has ticked"), needsValue: true },
  { id: "answered", label: () => tr("a une réponse", "is answered"), needsValue: false },
];

const ROLES: VariableRoleHint[] = ["ID", "Demographic", "Anthropometry", "Outcome", "Socioeconomic", "Economic", "Experimental", "Ethics", "Other"];

export function problemMessage(problem: FormProblem): string {
  switch (problem.code) {
    case "empty":
      return tr("Ajoutez au moins une question.", "Add at least one question.");
    case "bad_name":
      return tr(`« ${problem.question} » : nom de variable invalide (lettres, chiffres, _ ; commence par une lettre).`, `“${problem.question}”: invalid variable name (letters, digits, _; starts with a letter).`);
    case "duplicate_name":
      return tr(`« ${problem.question} » : ce nom de variable est déjà utilisé.`, `“${problem.question}”: this variable name is already used.`);
    case "reserved_name":
      return tr(`« ${problem.question} » : nom réservé, choisissez-en un autre.`, `“${problem.question}”: reserved name, pick another.`);
    case "no_label":
      return tr(`« ${problem.question} » : la question n'a pas de texte.`, `“${problem.question}”: the question has no text.`);
    case "no_choices":
      return tr(`« ${problem.question} » : chaque réponse proposée doit avoir un code et un texte.`, `“${problem.question}”: each answer choice needs a code and a text.`);
    case "duplicate_choice":
      return tr(`« ${problem.question} » : deux réponses ont le même code.`, `“${problem.question}”: two choices share the same code.`);
    case "bad_bounds":
      return tr(`« ${problem.question} » : le minimum dépasse le maximum.`, `“${problem.question}”: minimum is above maximum.`);
    case "bad_condition":
      return tr(
        `« ${problem.question} » : la condition vise « ${problem.target} », qui doit être une question placée avant.`,
        `“${problem.question}”: the condition targets “${problem.target}”, which must be an earlier question.`,
      );
  }
}

function newQuestion(type: QuestionType, form: SurveyForm): Question {
  const taken = form.questions.map((question) => question.name);
  const base: Question = {
    id: Math.random().toString(36).slice(2, 12),
    name: suggestName(type === "note" ? "note" : "question", taken),
    label: "",
    type,
    required: type !== "note",
  };
  if (type === "select_one" || type === "select_multiple") {
    base.choices = [
      { value: "1", label: "" },
      { value: "2", label: "" },
    ];
  }
  return base;
}

/**
 * Éditeur du questionnaire. Chaque question est une variable du futur jeu de données :
 * son nom de colonne, son texte, son type, ses bornes et ses modalités.
 */
export function FormEditor({
  form,
  onChange,
  problems,
  readOnlyNames,
}: {
  form: SurveyForm;
  onChange: (form: SurveyForm) => void;
  problems: FormProblem[];
  /** Variables déjà publiées : renommer casserait les données déjà reçues. */
  readOnlyNames: Set<string>;
}) {
  const [openId, setOpenId] = useState<string | null>(form.questions[0]?.id ?? null);
  const [addType, setAddType] = useState<QuestionType>("text");

  function update(index: number, patch: Partial<Question>) {
    const questions = [...form.questions];
    const current = questions[index];
    const next = { ...current, ...patch };
    // Le nom suit le libellé tant qu'il n'a pas été choisi (et jamais après publication).
    if (patch.label !== undefined && !readOnlyNames.has(current.name)) {
      const auto = suggestName(current.label || current.type, questions.filter((_, i) => i !== index).map((q) => q.name));
      if (current.name === auto || /^question(_\d+)?$|^note(_\d+)?$/.test(current.name)) {
        next.name = suggestName(patch.label || current.type, questions.filter((_, i) => i !== index).map((q) => q.name));
      }
    }
    questions[index] = next;
    onChange({ questions });
  }

  function move(index: number, delta: number) {
    const target = index + delta;
    if (target < 0 || target >= form.questions.length) return;
    const questions = [...form.questions];
    [questions[index], questions[target]] = [questions[target], questions[index]];
    onChange({ questions });
  }

  function remove(index: number) {
    onChange({ questions: form.questions.filter((_, i) => i !== index) });
  }

  function add() {
    const question = newQuestion(addType, form);
    onChange({ questions: [...form.questions, question] });
    setOpenId(question.id);
  }

  const problemsByName = new Map<string, string[]>();
  for (const problem of problems) {
    if (problem.code === "empty") continue;
    const list = problemsByName.get(problem.question) ?? [];
    list.push(problemMessage(problem));
    problemsByName.set(problem.question, list);
  }

  return (
    <div className="space-y-3">
      {form.questions.length === 0 && (
        <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
          {tr("Aucune question. Choisissez un type ci-dessous puis « Ajouter une question ».", "No question yet. Pick a type below, then “Add a question”.")}
        </p>
      )}
      <ol className="space-y-2">
        {form.questions.map((question, index) => (
          <QuestionRow
            key={question.id}
            index={index}
            question={question}
            earlier={form.questions.slice(0, index)}
            open={openId === question.id}
            onToggle={() => setOpenId((current) => (current === question.id ? null : question.id))}
            onChange={(patch) => update(index, patch)}
            onMove={(delta) => move(index, delta)}
            onRemove={() => remove(index)}
            isFirst={index === 0}
            isLast={index === form.questions.length - 1}
            problems={problemsByName.get(question.name) ?? []}
            nameLocked={readOnlyNames.has(question.name)}
          />
        ))}
      </ol>
      <div className="flex flex-wrap items-end gap-2 rounded-xl border border-dashed border-border p-3">
        <div className="min-w-48 flex-1">
          <Label htmlFor="add-question-type">{tr("Type de la nouvelle question", "Type of the new question")}</Label>
          <select
            id="add-question-type"
            className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
            value={addType}
            onChange={(e) => setAddType(e.target.value as QuestionType)}
          >
            <TypeOptions />
          </select>
        </div>
        <Button type="button" variant="outline" onClick={add}>
          <Plus className="size-4" />
          {tr("Ajouter une question", "Add a question")}
        </Button>
      </div>
    </div>
  );
}

function QuestionRow({
  index,
  question,
  earlier,
  open,
  onToggle,
  onChange,
  onMove,
  onRemove,
  isFirst,
  isLast,
  problems,
  nameLocked,
}: {
  index: number;
  question: Question;
  earlier: Question[];
  open: boolean;
  onToggle: () => void;
  onChange: (patch: Partial<Question>) => void;
  onMove: (delta: number) => void;
  onRemove: () => void;
  isFirst: boolean;
  isLast: boolean;
  problems: string[];
  nameLocked: boolean;
}) {
  const id = `q-${question.id}`;
  const numeric = question.type === "integer" || question.type === "decimal";
  const select = question.type === "select_one" || question.type === "select_multiple";
  return (
    <li
      className={cn("rounded-xl border border-l-4 bg-question", problems.length ? "border-amber-500/70 border-l-amber-500" : "border-question-border border-l-question-accent")}
      data-testid="question-row"
    >
      <div className="flex items-center gap-2 p-2 pl-3">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`${id}-body`}
          onClick={onToggle}
          className="flex min-h-10 min-w-0 flex-1 items-center gap-2 text-left text-sm"
        >
          <ChevronDown className={cn("size-4 shrink-0 transition-transform", !open && "-rotate-90")} aria-hidden />
          <span className="font-mono text-xs text-muted-foreground">{index + 1}.</span>
          <span className="min-w-0 truncate font-semibold">{question.label || tr("(sans texte)", "(no text)")}</span>
          <span className="hidden shrink-0 font-mono text-xs text-muted-foreground sm:inline">{question.name}</span>
          <Badge tone="slate">{typeLabel(question.type).split(" (")[0]}</Badge>
          {question.required && question.type !== "note" && <span className="text-xs text-rose-600" aria-label={tr("obligatoire", "required")}>*</span>}
          {question.relevant?.length ? <Badge tone="indigo">{tr("condition", "condition")}</Badge> : null}
        </button>
        <Button type="button" size="sm" variant="ghost" aria-label={tr("Monter", "Move up")} disabled={isFirst} onClick={() => onMove(-1)}>
          <ArrowUp className="size-4" />
        </Button>
        <Button type="button" size="sm" variant="ghost" aria-label={tr("Descendre", "Move down")} disabled={isLast} onClick={() => onMove(1)}>
          <ArrowDown className="size-4" />
        </Button>
        <Button type="button" size="sm" variant="ghost" aria-label={tr(`Supprimer la question ${question.name}`, `Delete question ${question.name}`)} onClick={onRemove}>
          <Trash2 className="size-4" />
        </Button>
      </div>
      {problems.length > 0 && (
        <ul className="px-4 pb-2 text-xs text-amber-700 dark:text-amber-400">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      )}
      {open && (
        <div id={`${id}-body`} className="grid gap-3 border-t border-question-border p-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Label htmlFor={`${id}-label`}>{tr("Texte de la question", "Question text")}</Label>
            <Input id={`${id}-label`} value={question.label} onChange={(e) => onChange({ label: e.target.value })} placeholder={tr("ex. Périmètre brachial (PB)", "e.g. Mid-upper arm circumference")} />
          </div>
          <div>
            <Label htmlFor={`${id}-name`}>{tr("Nom de la variable (colonne)", "Variable name (column)")}</Label>
            <Input
              id={`${id}-name`}
              className="font-mono"
              value={question.name}
              readOnly={nameLocked}
              onChange={(e) => onChange({ name: e.target.value.replace(/\s+/g, "_") })}
              aria-describedby={nameLocked ? `${id}-name-locked` : undefined}
            />
            {nameLocked && (
              <p id={`${id}-name-locked`} className="mt-1 text-xs text-muted-foreground">
                {tr("Déjà publiée : le nom ne change plus (les fiches reçues l'utilisent).", "Already published: the name is fixed (received records use it).")}
              </p>
            )}
          </div>
          <div>
            <Label htmlFor={`${id}-type`}>{tr("Type", "Type")}</Label>
            <select
              id={`${id}-type`}
              className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
              value={question.type}
              onChange={(e) => {
                const type = e.target.value as QuestionType;
                const needsChoices = type === "select_one" || type === "select_multiple";
                onChange({
                  type,
                  choices: needsChoices ? (question.choices?.length ? question.choices : [{ value: "1", label: "" }, { value: "2", label: "" }]) : undefined,
                  min: type === "integer" || type === "decimal" || type === "date" ? question.min : undefined,
                  max: type === "integer" || type === "decimal" || type === "date" ? question.max : undefined,
                });
              }}
            >
              <TypeOptions />
            </select>
          </div>
          {isMediaType(question.type) && (
            <p className="text-xs text-muted-foreground sm:col-span-2" data-testid="media-hint">
              {mediaHint(question.type)}
            </p>
          )}
          <div className="sm:col-span-2">
            <Label htmlFor={`${id}-hint`}>{tr("Aide pour l'enquêteur (facultatif)", "Help for the enumerator (optional)")}</Label>
            <Input id={`${id}-hint`} value={question.hint ?? ""} onChange={(e) => onChange({ hint: e.target.value || undefined })} />
          </div>
          {question.type !== "note" && (
            <label className="flex min-h-10 items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-cyan-600" checked={question.required} onChange={(e) => onChange({ required: e.target.checked })} />
              {tr("Réponse obligatoire", "Answer required")}
            </label>
          )}
          {question.type !== "note" && (
            <div>
              <Label htmlFor={`${id}-role`}>{tr("Rôle de la variable", "Variable role")}</Label>
              <select
                id={`${id}-role`}
                className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
                value={question.role ?? "Other"}
                onChange={(e) => onChange({ role: e.target.value as VariableRoleHint })}
              >
                {ROLES.map((role) => (
                  <option key={role} value={role}>
                    {roleLabel(role)}
                  </option>
                ))}
              </select>
            </div>
          )}
          {(numeric || question.type === "date") && (
            <>
              <div>
                <Label htmlFor={`${id}-min`}>{tr("Minimum", "Minimum")}</Label>
                <Input
                  id={`${id}-min`}
                  type={question.type === "date" ? "date" : "number"}
                  step="any"
                  value={question.min ?? ""}
                  onChange={(e) => onChange({ min: e.target.value === "" ? null : question.type === "date" ? e.target.value : Number(e.target.value) })}
                />
              </div>
              <div>
                <Label htmlFor={`${id}-max`}>{tr("Maximum", "Maximum")}</Label>
                <Input
                  id={`${id}-max`}
                  type={question.type === "date" ? "date" : "number"}
                  step="any"
                  value={question.max ?? ""}
                  onChange={(e) => onChange({ max: e.target.value === "" ? null : question.type === "date" ? e.target.value : Number(e.target.value) })}
                />
              </div>
            </>
          )}
          {numeric && (
            <div>
              <Label htmlFor={`${id}-unit`}>{tr("Unité (facultatif)", "Unit (optional)")}</Label>
              <Input id={`${id}-unit`} value={question.unit ?? ""} placeholder="kg, cm, mm, mois…" onChange={(e) => onChange({ unit: e.target.value || undefined })} />
            </div>
          )}
          {select && <ChoicesEditor question={question} onChange={onChange} />}
          {earlier.length > 0 && <ConditionEditor question={question} earlier={earlier} onChange={onChange} />}
        </div>
      )}
    </li>
  );
}

function ChoicesEditor({ question, onChange }: { question: Question; onChange: (patch: Partial<Question>) => void }) {
  const choices = question.choices ?? [];
  const [importing, setImporting] = useState(false);
  function set(index: number, patch: Partial<{ value: string; label: string }>) {
    onChange({ choices: choices.map((choice, i) => (i === index ? { ...choice, ...patch } : choice)) });
  }
  return (
    <fieldset className="space-y-2 sm:col-span-2">
      <legend className="mb-1 text-xs font-semibold text-muted-foreground">{tr("Réponses proposées (code → texte)", "Answer choices (code → text)")}</legend>
      {choices.map((choice, index) => (
        <div key={index} className="flex items-center gap-2">
          <Input
            aria-label={tr(`Code de la réponse ${index + 1}`, `Code of choice ${index + 1}`)}
            className="w-24 shrink-0 font-mono"
            value={choice.value}
            onChange={(e) => set(index, { value: e.target.value.trim() })}
          />
          <Input
            aria-label={tr(`Texte de la réponse ${index + 1}`, `Text of choice ${index + 1}`)}
            value={choice.label}
            onChange={(e) => set(index, { label: e.target.value })}
          />
          <Button type="button" size="sm" variant="ghost" aria-label={tr(`Retirer la réponse ${index + 1}`, `Remove choice ${index + 1}`)} onClick={() => onChange({ choices: choices.filter((_, i) => i !== index) })}>
            <X className="size-4" />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        size="sm"
        variant="ghost"
        onClick={() => onChange({ choices: [...choices, { value: String(choices.length + 1), label: "" }] })}
      >
        <Plus className="size-4" />
        {tr("Ajouter une réponse", "Add a choice")}
      </Button>
      <Button type="button" size="sm" variant="ghost" aria-expanded={importing} onClick={() => setImporting((open) => !open)}>
        <FileUp className="size-4" />
        {tr("Importer des réponses", "Import choices")}
      </Button>
      {importing && <ChoiceImportPanel current={choices} onApply={(next) => onChange({ choices: next })} onClose={() => setImporting(false)} />}
    </fieldset>
  );
}

function ConditionEditor({ question, earlier, onChange }: { question: Question; earlier: Question[]; onChange: (patch: Partial<Question>) => void }) {
  const conditions = question.relevant ?? [];
  const candidates = earlier.filter((item) => item.type !== "note");
  function set(index: number, patch: Partial<Condition>) {
    onChange({ relevant: conditions.map((condition, i) => (i === index ? { ...condition, ...patch } : condition)) });
  }
  if (!candidates.length) return null;
  return (
    <fieldset className="space-y-2 sm:col-span-2">
      <legend className="mb-1 text-xs font-semibold text-muted-foreground">
        {tr("Afficher cette question seulement si… (toutes les conditions)", "Show this question only if… (all conditions)")}
      </legend>
      {conditions.map((condition, index) => {
        const source = candidates.find((item) => item.name === condition.question);
        const op = OPS.find((item) => item.id === condition.op);
        return (
          <div key={index} className="flex flex-wrap items-center gap-2">
            <select
              aria-label={tr("Question de référence", "Reference question")}
              className="h-10 min-w-40 flex-1 rounded-lg border border-input bg-card px-2 text-sm"
              value={condition.question}
              onChange={(e) => {
                const next = candidates.find((item) => item.name === e.target.value);
                set(index, next && isMediaType(next.type) ? { question: e.target.value, op: "answered", value: undefined } : { question: e.target.value });
              }}
            >
              {candidates.map((item) => (
                <option key={item.id} value={item.name}>
                  {item.label || item.name}
                </option>
              ))}
            </select>
            <select
              aria-label={tr("Comparaison", "Comparison")}
              className="h-10 rounded-lg border border-input bg-card px-2 text-sm"
              value={condition.op}
              onChange={(e) => set(index, { op: e.target.value as ConditionOp })}
            >
              {/* Fichier joint : seule « a été répondue » a un sens. */}
              {OPS.filter((item) => !source || !isMediaType(source.type) || item.id === "answered").map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label()}
                </option>
              ))}
            </select>
            {op?.needsValue &&
              (source?.choices?.length ? (
                <select
                  aria-label={tr("Valeur", "Value")}
                  className="h-10 min-w-32 rounded-lg border border-input bg-card px-2 text-sm"
                  value={condition.value ?? ""}
                  onChange={(e) => set(index, { value: e.target.value })}
                >
                  <option value="">—</option>
                  {source.choices.map((choice) => (
                    <option key={choice.value} value={choice.value}>
                      {choice.label || choice.value}
                    </option>
                  ))}
                </select>
              ) : (
                <Input aria-label={tr("Valeur", "Value")} className="w-32" value={condition.value ?? ""} onChange={(e) => set(index, { value: e.target.value })} />
              ))}
            <Button type="button" size="sm" variant="ghost" aria-label={tr("Retirer la condition", "Remove the condition")} onClick={() => onChange({ relevant: conditions.filter((_, i) => i !== index) })}>
              <X className="size-4" />
            </Button>
          </div>
        );
      })}
      <Button
        type="button"
        size="sm"
        variant="ghost"
        onClick={() => onChange({ relevant: [...conditions, { question: candidates[candidates.length - 1].name, op: "eq", value: "" }] })}
      >
        <Plus className="size-4" />
        {tr("Ajouter une condition", "Add a condition")}
      </Button>
    </fieldset>
  );
}
