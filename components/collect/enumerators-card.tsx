"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { DismissibleHint } from "@/components/ui/dismissible-hint";
import { AlertTriangle, ChevronDown, Copy, KeyRound, Loader2, ShieldCheck, UserPlus, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { apiErrorMessage } from "@/components/collect/admin-api";
import { useAdminApi, useCollectMode } from "@/components/collect/collect-api";
import { useLiveReload } from "@/components/collect/use-live-reload";
import { useSurveys } from "@/components/collect/surveys-card";
import { CollapsibleCard } from "@/components/ui/collapsible";
import { tr } from "@/lib/i18n";
import { cn, formatDateTime } from "@/lib/utils";
import type { EnumeratorInfo } from "@/lib/collect/types";
import { EmptyState } from "@/components/ui/empty-state";
import { QrCode } from "@/components/ui/qr-code";
import { accessLink } from "@/lib/collect/access-link";

const noop = () => () => undefined;

/** « Awa Diallo » → « AD ». */
const initials = (name: string) => {
  const words = name.trim().split(/\s+/);
  return ((words[0]?.[0] ?? "") + (words.length > 1 ? words.at(-1)![0] : "")).toUpperCase();
};

type Kind = "enumerators" | "supervisors";

/**
 * Gestion des personnes de terrain : création, code d'accès (montré une fois), accès.
 * Enquêteurs : enquêtes attribuées. En mode cloud (ADR 0020), enquêteurs et superviseurs
 * appartiennent à l'organisation : chaque enquêteur a son superviseur, choisi ici ; il le
 * suit dans les enquêtes que ce superviseur encadre (onglet « Équipes » pour ajuster).
 */
export function EnumeratorsCard({ kind = "enumerators" }: { kind?: Kind }) {
  const adminApi = useAdminApi();
  const supervisors = kind === "supervisors";
  const one = supervisors ? tr("le superviseur", "the supervisor") : tr("l'enquêteur", "the enumerator");
  const [list, setList] = useState<EnumeratorInfo[] | null>(null);
  const [surveys] = useSurveys();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [shownCode, setShownCode] = useState<{ name: string; code: string } | null>(null);
  const origin = useSyncExternalStore(noop, () => window.location.origin, () => "");
  const [confirmDialog, confirm] = useConfirm();
  const cloud = useCollectMode() === "cloud";
  // Superviseurs de l'organisation, pour choisir celui de chaque enquêteur (cloud seulement).
  const [leads, setLeads] = useState<EnumeratorInfo[]>([]);

  const load = useCallback(
    async (quiet: boolean) => {
      try {
        const result = await adminApi<{ enumerators?: EnumeratorInfo[]; supervisors?: EnumeratorInfo[] }>(kind);
        setList((supervisors ? result.supervisors : result.enumerators) ?? []);
        if (cloud && !supervisors) {
          const found = await adminApi<{ supervisors?: EnumeratorInfo[] }>("supervisors").catch(() => null);
          setLeads(found?.supervisors ?? []);
        }
      } catch (error) {
        if (!quiet) toast.error(apiErrorMessage(error));
      }
    },
    [adminApi, kind, supervisors, cloud],
  );
  const reload = useCallback(() => load(false), [load]);
  // Dernière connexion des enquêteurs, accès changés ailleurs : à jour sans recharger.
  useLiveReload(() => load(true));
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload();
  }, [reload]);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      // Le serveur attribue toutes les enquêtes non fermées : pas de dépendance à la
      // liste affichée, qui peut être encore en chargement.
      const result = await adminApi<{ enumerator: EnumeratorInfo; code: string }>(kind, {
        body: { name, phone },
      });
      setShownCode({ name: result.enumerator.name, code: result.code });
      setName("");
      setPhone("");
      await reload();
    } catch (error) {
      toast.error(apiErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function patch(enumerator: EnumeratorInfo, body: Record<string, unknown>) {
    try {
      const result = await adminApi<{ enumerator: EnumeratorInfo; code?: string }>(`${kind}/${enumerator.id}`, {
        method: "PATCH",
        body,
      });
      if (result.code) setShownCode({ name: result.enumerator.name, code: result.code });
      await reload();
    } catch (error) {
      toast.error(apiErrorMessage(error));
    }
  }

  async function renewCode(enumerator: EnumeratorInfo) {
    const ok = await confirm({
      title: tr(`Nouveau code pour ${enumerator.name} ?`, `New code for ${enumerator.name}?`),
      body: tr(
        "L'ancien code ne fonctionnera plus et le téléphone devra se reconnecter avec le nouveau. Les fiches déjà saisies restent sur le téléphone et partiront après reconnexion.",
        "The old code will stop working and the phone must sign in again with the new one. Records already entered stay on the phone and will be sent after signing in.",
      ),
      confirmLabel: tr("Créer un nouveau code", "Create a new code"),
    });
    if (ok) await patch(enumerator, { newCode: true });
  }

  async function toggleActive(enumerator: EnumeratorInfo) {
    if (enumerator.active) {
      const ok = await confirm({
        title: tr(`Retirer l'accès de ${enumerator.name} ?`, `Remove ${enumerator.name}'s access?`),
        body: tr(
          "Son téléphone ne pourra plus envoyer de fiches ni recevoir les questionnaires. Les fiches déjà reçues sont gardées. Vous pourrez rendre l'accès plus tard.",
          "Their phone can no longer send records or receive questionnaires. Records already received are kept. You can restore access later.",
        ),
        confirmLabel: tr("Retirer l'accès", "Remove access"),
        destructive: true,
      });
      if (!ok) return;
    }
    await patch(enumerator, { active: !enumerator.active });
  }

  async function chooseSupervisor(enumerator: EnumeratorInfo, supervisorId: string) {
    const lead = leads.find((item) => item.id === supervisorId);
    await patch(enumerator, { supervisorId: supervisorId || null });
    toast.success(
      lead
        ? tr(
            `${enumerator.name} rejoint l'équipe de ${lead.name}, dans les enquêtes en cours qu'il ou elle encadre.`,
            `${enumerator.name} joins ${lead.name}'s team, in the ongoing surveys they lead.`,
          )
        : tr(`${enumerator.name} n'a plus de superviseur.`, `${enumerator.name} no longer has a supervisor.`),
    );
  }

  function toggleSurvey(enumerator: EnumeratorInfo, surveyId: string) {
    const surveyIds = enumerator.surveyIds.includes(surveyId)
      ? enumerator.surveyIds.filter((id) => id !== surveyId)
      : [...enumerator.surveyIds, surveyId];
    void patch(enumerator, { surveyIds });
  }

  const activeCount = list?.filter((item) => item.active).length ?? 0;

  return (
    <CollapsibleCard
      storageKey={`collect:${kind}`}
      name={supervisors ? tr("les superviseurs", "the supervisors") : tr("les enquêteurs", "the enumerators")}
      icon={supervisors ? ShieldCheck : Users}
      title={<h2 className="text-base font-semibold">{supervisors ? tr("Superviseurs de terrain", "Field supervisors") : tr("Enquêteurs", "Enumerators")}</h2>}
      summary={list ? tr(`${activeCount} actif${activeCount > 1 ? "s" : ""} sur ${list.length}`, `${activeCount} active of ${list.length}`) : null}
    >
      {supervisors && (
        <DismissibleHint id="collect-supervisors" variant="inline" className="max-w-prose">
          {tr(
            "Ils appartiennent à l'organisation. Choisissez le superviseur de chaque enquêteur dans la liste des enquêteurs : l'enquêteur le suit dans les enquêtes que ce superviseur encadre. Une enquête peut avoir plusieurs superviseurs (onglet « Équipes » de l'enquête). Sur son téléphone, le superviseur suit les envois de son équipe.",
            "They belong to the organisation. Choose each enumerator's supervisor in the enumerators list: the enumerator follows them in the surveys that supervisor leads. A survey can have several supervisors (the survey's “Teams” tab). On their phone, the supervisor follows their team's submissions.",
          )}
        </DismissibleHint>
      )}
      {!supervisors && cloud && (
        <DismissibleHint id="collect-enumerators-org" variant="inline" className="max-w-prose">
          {tr(
            "Les enquêteurs appartiennent à l'organisation : ils peuvent travailler sur tous ses projets. Ici, cochez les enquêtes de ce projet.",
            "Enumerators belong to the organisation: they can work on all its projects. Here, tick this project's surveys.",
          )}
        </DismissibleHint>
      )}
      <form onSubmit={create} className="grid gap-3 rounded-lg bg-muted/50 p-3 sm:grid-cols-[1fr_12rem_auto] sm:items-end sm:gap-2">
        <div>
          <Label htmlFor={`${kind}-name`}>{supervisors ? tr("Nom du superviseur", "Supervisor name") : tr("Nom de l'enquêteur", "Enumerator name")}</Label>
          <Input id={`${kind}-name`} className="h-11" required value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <Label htmlFor={`${kind}-phone`}>{tr("Téléphone (facultatif)", "Phone (optional)")}</Label>
          <Input id={`${kind}-phone`} className="h-11" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" />
        </div>
        <Button
          type="submit"
          variant={name.trim() ? "accent" : "outline"}
          disabled={busy || !name.trim()}
          aria-label={supervisors ? tr("Ajouter le superviseur", "Add the supervisor") : undefined}
        >
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <UserPlus className="size-4" />}
          {tr("Ajouter", "Add")}
        </Button>
      </form>

      {shownCode && (
        <div role="status" data-testid={supervisors ? "supervisor-code" : "enumerator-code"} className="space-y-3 rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-4">
          <p className="text-sm font-semibold">{tr(`Accès de ${shownCode.name}`, `Access for ${shownCode.name}`)}</p>
          <div className="flex flex-wrap items-start gap-4">
            {origin && (
              <figure className="space-y-1">
                <QrCode
                  value={accessLink(origin, shownCode.code)}
                  label={tr(`QR code d'accès de ${shownCode.name}`, `Access QR code for ${shownCode.name}`)}
                  className="size-44"
                />
                <figcaption className="max-w-44 text-xs text-muted-foreground">{tr("Option 1 : scanner", "Option 1: scan")}</figcaption>
              </figure>
            )}
            <div className="min-w-0 flex-1 space-y-2 text-sm">
              <p>
                <span className="text-muted-foreground">{tr("Option 2 : saisir le code", "Option 2: type the code")}</span>
                <span className="block font-mono text-xl font-semibold tracking-wider" data-testid={supervisors ? "supervisor-code-value" : "enumerator-code-value"}>
                  {shownCode.code}
                </span>
              </p>
              <p className="text-xs text-muted-foreground">
                {tr(
                  "L'enquêteur scanne le QR code avec l'appareil photo de son téléphone (l'application s'ouvre et le connecte) ou avec « Scanner un QR code » dans l'application ; sinon il saisit le code.",
                  "The enumerator scans the QR code with the phone's camera (the app opens and signs them in) or with “Scan a QR code” in the app; otherwise they type the code.",
                )}
              </p>
              <p className="text-xs text-muted-foreground">
                {tr(
                  "Remettez-le en main propre : QR code et code ne seront plus jamais affichés (seul un nouveau code peut être créé). Qui a le QR code peut se connecter à la place de l'enquêteur.",
                  "Hand it over in person: the QR code and code will never be shown again (only a new code can be created). Whoever holds the QR code can sign in as the enumerator.",
                )}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                void navigator.clipboard?.writeText(shownCode.code).then(() => toast.success(tr("Code copié.", "Code copied.")));
              }}
            >
              <Copy className="size-4" />
              {tr("Copier le code", "Copy the code")}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setShownCode(null)}>
              {supervisors ? tr("C'est remis au superviseur", "Handed to the supervisor") : tr("C'est remis à l'enquêteur", "Handed to the enumerator")}
            </Button>
          </div>
        </div>
      )}

      {!list ? (
        <p className="text-sm text-muted-foreground">{tr("Chargement…", "Loading…")}</p>
      ) : list.length === 0 ? (
        <EmptyState
          compact
          title={supervisors ? tr("Aucun superviseur pour l'instant", "No supervisor yet") : tr("Aucun enquêteur pour l'instant", "No enumerator yet")}
          description={tr(`Ajoutez ${one} : un code d'accès pour son téléphone lui sera remis.`, `Add ${one}: they get an access code for their phone.`)}
        />
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {list.map((enumerator) => (
            <li key={enumerator.id} className="space-y-3 p-4 text-sm">
              <div className="flex flex-wrap items-center gap-3">
                <span
                  className={cn(
                    "grid size-10 shrink-0 place-items-center rounded-lg text-sm font-semibold",
                    enumerator.active ? "bg-secondary text-secondary-foreground" : "bg-muted text-muted-foreground",
                  )}
                  aria-hidden
                >
                  {initials(enumerator.name)}
                </span>
                <div className="min-w-0 flex-1 basis-56">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-base font-semibold">{enumerator.name}</span>
                    {enumerator.pseudonym ? (
                      <span
                        className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground"
                        title={tr("Pseudonyme repris dans les données à la place du nom", "Pseudonym used in the data instead of the name")}
                      >
                        <span className="sr-only">{tr("Pseudonyme : ", "Pseudonym: ")}</span>
                        {enumerator.pseudonym}
                      </span>
                    ) : null}
                    <Badge tone={enumerator.active ? "emerald" : "slate"} className="gap-1.5">
                      <span className="size-1.5 rounded-full bg-current" aria-hidden />
                      {enumerator.active ? tr("Actif", "Active") : tr("Accès retiré", "Access removed")}
                    </Badge>
                    {!supervisors && enumerator.active && enumerator.surveyIds.length === 0 && (
                      <Badge tone="amber" className="gap-1">
                        <AlertTriangle className="size-3" aria-hidden />
                        {tr("Aucune enquête : son téléphone restera vide", "No survey: their phone will stay empty")}
                      </Badge>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {[
                      supervisors
                        ? tr(`Encadre ${enumerator.surveyIds.length} enquête(s)`, `Leads ${enumerator.surveyIds.length} survey(s)`)
                        : null,
                      enumerator.lastSeenAt ? tr(`Vu le ${formatDateTime(enumerator.lastSeenAt)}`, `Seen ${formatDateTime(enumerator.lastSeenAt)}`) : tr("Jamais connecté", "Never signed in"),
                      tr(`code …${enumerator.codeHint}`, `code …${enumerator.codeHint}`),
                      enumerator.phone,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={() => void renewCode(enumerator)} tip={tr("Créer un nouveau code d'accès (l'ancien cesse de fonctionner)", "Create a new access code (the old one stops working)")}>
                    <KeyRound className="size-4" aria-hidden />
                    {tr("Nouveau code", "New code")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={enumerator.active ? "ghost" : "outline"}
                    className={enumerator.active ? "hover:bg-rose-500/10 hover:text-rose-700 dark:hover:text-rose-400" : undefined}
                    onClick={() => void toggleActive(enumerator)}
                  >
                    {enumerator.active ? tr("Retirer l'accès", "Remove access") : tr("Rendre l'accès", "Restore access")}
                  </Button>
                </div>
              </div>
              {/* Superviseur et enquêtes sur une ligne ; la liste ouverte prend toute la largeur. */}
              {!supervisors && (
                <div className="flex flex-wrap items-center gap-x-6 gap-y-1 sm:pl-13">
                {cloud && enumerator.supervisorId !== undefined && (leads.length > 0 || enumerator.supervisorId) && (
                  <div className="flex flex-wrap items-center gap-2">
                    <label htmlFor={`lead-${enumerator.id}`} className="text-xs font-semibold text-muted-foreground">
                      {tr(`Superviseur de ${enumerator.name}`, `${enumerator.name}'s supervisor`)}
                    </label>
                    <select
                      id={`lead-${enumerator.id}`}
                      value={enumerator.supervisorId ?? ""}
                      onChange={(event) => void chooseSupervisor(enumerator, event.target.value)}
                      disabled={!enumerator.active}
                      className="h-9 min-w-48 rounded-lg border border-input bg-card px-2 text-sm pointer-coarse:h-11"
                    >
                      <option value="">{tr("Aucun superviseur", "No supervisor")}</option>
                      {leads
                        .filter((lead) => lead.active || lead.id === enumerator.supervisorId)
                        .map((lead) => (
                          <option key={lead.id} value={lead.id}>
                            {lead.name}
                            {lead.pseudonym ? ` · ${lead.pseudonym}` : ""}
                          </option>
                        ))}
                    </select>
                  </div>
                )}
                {surveys && surveys.length > 0 && (
                  <details className="group open:basis-full">
                    <summary className="inline-flex min-h-9 cursor-pointer list-none items-center gap-1 rounded-md text-xs font-semibold text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
                      <ChevronDown className="size-3.5 motion-safe:transition-transform group-open:rotate-180" aria-hidden />
                      {tr(
                        `Enquêtes attribuées : ${surveys.filter((survey) => enumerator.surveyIds.includes(survey.id)).length} sur ${surveys.length}`,
                        `Assigned surveys: ${surveys.filter((survey) => enumerator.surveyIds.includes(survey.id)).length} of ${surveys.length}`,
                      )}
                    </summary>
                    <fieldset className="mt-1 flex flex-wrap gap-x-5 gap-y-1 rounded-lg bg-muted/50 px-3 py-2">
                      <legend className="sr-only">{tr(`Enquêtes de ${enumerator.name}`, `${enumerator.name}'s surveys`)}</legend>
                      {surveys.map((survey) => (
                        <label key={survey.id} className="inline-flex min-h-9 items-center gap-2 text-xs">
                          <input
                            type="checkbox"
                            className="size-4 accent-cyan-600"
                            checked={enumerator.surveyIds.includes(survey.id)}
                            onChange={() => toggleSurvey(enumerator, survey.id)}
                          />
                          {survey.title}
                        </label>
                      ))}
                    </fieldset>
                  </details>
                )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {confirmDialog}
    </CollapsibleCard>
  );
}
