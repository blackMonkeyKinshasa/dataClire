"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { AlertTriangle, ChevronDown, Copy, KeyRound, Loader2, ShieldCheck, UserPlus, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { apiErrorMessage } from "@/components/collect/admin-api";
import { useAdminApi } from "@/components/collect/collect-api";
import { useLiveReload } from "@/components/collect/use-live-reload";
import { useSurveys } from "@/components/collect/surveys-card";
import { CollapsibleCard } from "@/components/ui/collapsible";
import { tr } from "@/lib/i18n";
import { formatDateTime } from "@/lib/utils";
import type { EnumeratorInfo } from "@/lib/collect/types";
import { EmptyState } from "@/components/ui/empty-state";
import { QrCode } from "@/components/ui/qr-code";
import { accessLink } from "@/lib/collect/access-link";

const noop = () => () => undefined;

type Kind = "enumerators" | "supervisors";

/**
 * Gestion des personnes de terrain : création, code d'accès (montré une fois), accès.
 * Enquêteurs : enquêtes attribuées. Superviseurs (mode cloud, ADR 0019) : leurs équipes
 * se composent enquête par enquête, dans l'onglet « Équipes » de l'enquête.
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

  const load = useCallback(
    async (quiet: boolean) => {
      try {
        const result = await adminApi<{ enumerators?: EnumeratorInfo[]; supervisors?: EnumeratorInfo[] }>(kind);
        setList((supervisors ? result.supervisors : result.enumerators) ?? []);
      } catch (error) {
        if (!quiet) toast.error(apiErrorMessage(error));
      }
    },
    [adminApi, kind, supervisors],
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

  function toggleSurvey(enumerator: EnumeratorInfo, surveyId: string) {
    const surveyIds = enumerator.surveyIds.includes(surveyId)
      ? enumerator.surveyIds.filter((id) => id !== surveyId)
      : [...enumerator.surveyIds, surveyId];
    void patch(enumerator, { surveyIds });
  }

  return (
    <CollapsibleCard
      storageKey={`collect:${kind}`}
      name={supervisors ? tr("les superviseurs", "the supervisors") : tr("les enquêteurs", "the enumerators")}
            title={
        <h2 className="flex items-center gap-2 text-base font-semibold">
          {supervisors ? (
            <ShieldCheck className="size-5 text-cyan-600 dark:text-cyan-400" aria-hidden />
          ) : (
            <Users className="size-5 text-cyan-600 dark:text-cyan-400" aria-hidden />
          )}
          {supervisors ? tr("Superviseurs de terrain", "Field supervisors") : tr("Enquêteurs", "Enumerators")}
        </h2>
      }
      summary={list ? tr(`${list.filter((item) => item.active).length} actif(s) sur ${list.length}`, `${list.filter((item) => item.active).length} active of ${list.length}`) : null}
    >
      {supervisors && (
        <p className="text-sm text-muted-foreground">
          {tr(
            "Une enquête peut avoir plusieurs superviseurs, chacun avec son équipe d'enquêteurs. Créez-les ici, puis composez les équipes dans l'onglet « Équipes » de chaque enquête. Sur son téléphone, le superviseur suit les envois de son équipe.",
            "A survey can have several supervisors, each with their own team of enumerators. Create them here, then build the teams in each survey's “Teams” tab. On their phone, the supervisor follows their team's submissions.",
          )}
        </p>
      )}
      <form onSubmit={create} className="grid gap-2 sm:grid-cols-[1fr_12rem_auto] sm:items-end">
        <div>
          <Label htmlFor={`${kind}-name`}>{supervisors ? tr("Nom du superviseur", "Supervisor name") : tr("Nom de l'enquêteur", "Enumerator name")}</Label>
          <Input id={`${kind}-name`} required value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <Label htmlFor={`${kind}-phone`}>{tr("Téléphone (facultatif)", "Phone (optional)")}</Label>
          <Input id={`${kind}-phone`} value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" />
        </div>
        <Button
          type="submit"
          variant="accent"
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
        <ul className="space-y-2">
          {list.map((enumerator) => (
            <li key={enumerator.id} className="space-y-2 rounded-xl border border-border p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{enumerator.name}</span>
                {enumerator.pseudonym ? (
                  <span
                    className="rounded-md border border-border px-1.5 py-0.5 font-mono text-xs"
                    title={tr("Pseudonyme repris dans les données à la place du nom", "Pseudonym used in the data instead of the name")}
                  >
                    <span className="sr-only">{tr("Pseudonyme : ", "Pseudonym: ")}</span>
                    {enumerator.pseudonym}
                  </span>
                ) : null}
                {enumerator.phone && <span className="text-xs text-muted-foreground">{enumerator.phone}</span>}
                <Badge tone={enumerator.active ? "emerald" : "slate"}>
                  {enumerator.active ? tr("Actif", "Active") : tr("Accès retiré", "Access removed")}
                </Badge>
                {supervisors && (
                  <span className="text-xs text-muted-foreground">
                    {tr(`Encadre ${enumerator.surveyIds.length} enquête(s)`, `Leads ${enumerator.surveyIds.length} survey(s)`)}
                  </span>
                )}
                {!supervisors && enumerator.active && enumerator.surveyIds.length === 0 && (
                  <Badge tone="amber" className="gap-1">
                    <AlertTriangle className="size-3" aria-hidden />
                    {tr("Aucune enquête : son téléphone restera vide", "No survey: their phone will stay empty")}
                  </Badge>
                )}
                <span className="text-xs text-muted-foreground">
                  {tr("code …", "code …")}
                  {enumerator.codeHint}
                  {enumerator.lastSeenAt ? ` · ${tr("vu", "seen")} ${formatDateTime(enumerator.lastSeenAt)}` : ` · ${tr("jamais connecté", "never signed in")}`}
                </span>
                <span className="ml-auto flex gap-1">
                  <Button type="button" size="sm" variant="ghost" onClick={() => void renewCode(enumerator)} tip={tr("Créer un nouveau code d'accès (l'ancien cesse de fonctionner)", "Create a new access code (the old one stops working)")}>
                    <KeyRound className="size-4" />
                    {tr("Nouveau code", "New code")}
                  </Button>
                  <Button type="button" size="sm" variant={enumerator.active ? "ghost" : "outline"} onClick={() => void toggleActive(enumerator)}>
                    {enumerator.active ? tr("Retirer l'accès", "Remove access") : tr("Rendre l'accès", "Restore access")}
                  </Button>
                </span>
              </div>
              {!supervisors && surveys && surveys.length > 0 && (
                <details className="group">
                  <summary className="flex min-h-9 cursor-pointer list-none items-center gap-1 text-xs font-semibold text-muted-foreground [&::-webkit-details-marker]:hidden">
                    <ChevronDown className="size-3.5 motion-safe:transition-transform group-open:rotate-180" aria-hidden />
                    {tr(
                      `Enquêtes attribuées : ${enumerator.surveyIds.length} sur ${surveys.length}`,
                      `Assigned surveys: ${enumerator.surveyIds.length} of ${surveys.length}`,
                    )}
                  </summary>
                  <fieldset className="flex flex-wrap gap-x-4 gap-y-1 pt-1">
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
            </li>
          ))}
        </ul>
      )}
      {confirmDialog}
    </CollapsibleCard>
  );
}
