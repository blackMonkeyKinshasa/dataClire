"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ChevronDown, Copy, KeyRound, Loader2, UserPlus, Users } from "lucide-react";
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

/** Gestion des enquêteurs : création, code d'accès (montré une fois), enquêtes attribuées, accès. */
export function EnumeratorsCard() {
  const adminApi = useAdminApi();
  const [list, setList] = useState<EnumeratorInfo[] | null>(null);
  const [surveys] = useSurveys();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [shownCode, setShownCode] = useState<{ name: string; code: string } | null>(null);
  const [confirmDialog, confirm] = useConfirm();

  const load = useCallback(
    async (quiet: boolean) => {
      try {
        setList((await adminApi<{ enumerators: EnumeratorInfo[] }>("enumerators")).enumerators);
      } catch (error) {
        if (!quiet) toast.error(apiErrorMessage(error));
      }
    },
    [adminApi],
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
      const result = await adminApi<{ enumerator: EnumeratorInfo; code: string }>("enumerators", {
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
      const result = await adminApi<{ enumerator: EnumeratorInfo; code?: string }>(`enumerators/${enumerator.id}`, {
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
      storageKey="collect:enumerators"
      name={tr("les enquêteurs", "the enumerators")}
            title={
        <h2 className="flex items-center gap-2 text-base font-bold">
          <Users className="size-5 text-cyan-600 dark:text-cyan-400" aria-hidden />
          {tr("Enquêteurs", "Enumerators")}
        </h2>
      }
      summary={list ? tr(`${list.filter((item) => item.active).length} actif(s) sur ${list.length}`, `${list.filter((item) => item.active).length} active of ${list.length}`) : null}
    >
      <form onSubmit={create} className="grid gap-2 sm:grid-cols-[1fr_12rem_auto] sm:items-end">
        <div>
          <Label htmlFor="enum-name">{tr("Nom de l'enquêteur", "Enumerator name")}</Label>
          <Input id="enum-name" required value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="enum-phone">{tr("Téléphone (facultatif)", "Phone (optional)")}</Label>
          <Input id="enum-phone" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" />
        </div>
        <Button type="submit" variant="accent" disabled={busy || !name.trim()}>
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <UserPlus className="size-4" />}
          {tr("Ajouter", "Add")}
        </Button>
      </form>

      {shownCode && (
        <div role="status" data-testid="enumerator-code" className="space-y-2 rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-4">
          <p className="text-sm">
            {tr(`Code d'accès de ${shownCode.name} :`, `Access code for ${shownCode.name}:`)}{" "}
            <span className="font-mono text-lg font-bold tracking-wider">{shownCode.code}</span>
          </p>
          <p className="text-xs text-muted-foreground">
            {tr(
              "Notez-le maintenant et remettez-le à l'enquêteur en main propre : il ne sera plus jamais affiché (seul un nouveau code peut être créé).",
              "Write it down now and hand it to the enumerator in person: it will never be shown again (only a new code can be created).",
            )}
          </p>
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
              {tr("Copier", "Copy")}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setShownCode(null)}>
              {tr("J'ai noté le code", "I have noted the code")}
            </Button>
          </div>
        </div>
      )}

      {!list ? (
        <p className="text-sm text-muted-foreground">{tr("Chargement…", "Loading…")}</p>
      ) : list.length === 0 ? (
        <EmptyState compact title={tr("Aucun enquêteur pour l'instant", "No enumerator yet")} description={tr("Ajoutez un agent : il recevra un code d'accès pour son téléphone.", "Add an agent: they get an access code for their phone.")} />
      ) : (
        <ul className="space-y-2">
          {list.map((enumerator) => (
            <li key={enumerator.id} className="space-y-2 rounded-xl border border-border p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{enumerator.name}</span>
                {enumerator.phone && <span className="text-xs text-muted-foreground">{enumerator.phone}</span>}
                <Badge tone={enumerator.active ? "emerald" : "slate"}>
                  {enumerator.active ? tr("Actif", "Active") : tr("Accès retiré", "Access removed")}
                </Badge>
                {enumerator.active && enumerator.surveyIds.length === 0 && (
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
              {surveys && surveys.length > 0 && (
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
