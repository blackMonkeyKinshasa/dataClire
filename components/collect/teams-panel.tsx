"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { DismissibleHint } from "@/components/ui/dismissible-hint";
import { AlertTriangle, ShieldCheck, UserMinus, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { apiErrorMessage } from "@/components/collect/admin-api";
import { useAdminApi } from "@/components/collect/collect-api";
import { useLiveReload } from "@/components/collect/use-live-reload";
import { QuotaEditor, QuotaProgress } from "@/components/collect/quota-progress";
import { teamQuotaRoom } from "@/lib/collect/quota";
import type { EnumeratorInfo, SurveyTeams } from "@/lib/collect/types";
import { tr } from "@/lib/i18n";
import { cn, formatDateTime, formatNumber } from "@/lib/utils";

const selectClass = "h-10 w-full min-w-0 rounded-lg border border-input bg-card px-2 text-sm pointer-coarse:h-11";
const NO_TEAM = "";

type Loaded = { teams: SurveyTeams; enumerators: EnumeratorInfo[]; supervisors: EnumeratorInfo[] };

/**
 * Équipes d'une enquête (mode cloud, ADR 0019) : plusieurs superviseurs, chacun avec ses
 * enquêteurs. Un enquêteur appartient à une seule équipe par enquête ; il peut être dans
 * une autre équipe (ou sans superviseur) dans une autre enquête.
 */
export function TeamsPanel({ surveyId }: { surveyId: string }) {
  const adminApi = useAdminApi();
  const [data, setData] = useState<Loaded | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDialog, confirm] = useConfirm();
  const addId = useId();

  const load = useCallback(
    async (quiet: boolean) => {
      try {
        const [teams, enumerators, supervisors] = await Promise.all([
          adminApi<SurveyTeams>(`surveys/${surveyId}/teams`),
          adminApi<{ enumerators: EnumeratorInfo[] }>("enumerators"),
          adminApi<{ supervisors: EnumeratorInfo[] }>("supervisors"),
        ]);
        setData({ teams, enumerators: enumerators.enumerators, supervisors: supervisors.supervisors });
      } catch (error) {
        if (!quiet) toast.error(apiErrorMessage(error));
      }
    },
    [adminApi, surveyId],
  );
  useLiveReload(() => load(true));
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(false);
  }, [load]);

  async function update(body: Record<string, string | null>, success: string) {
    setBusy(true);
    try {
      const teams = await adminApi<SurveyTeams>(`surveys/${surveyId}/teams`, { method: "POST", body });
      setData((current) => (current ? { ...current, teams } : current));
      toast.success(success);
    } catch (error) {
      toast.error(apiErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  /** Quota (ADR 0030) : l'erreur remonte au champ de saisie, qui l'affiche sur place. */
  async function saveQuota(agentId: string, quota: number | null, who: string) {
    let teams: SurveyTeams;
    try {
      teams = await adminApi<SurveyTeams>(`surveys/${surveyId}/teams`, { method: "POST", body: { action: "set_quota", agentId, quota } });
    } catch (error) {
      throw new Error(apiErrorMessage(error));
    }
    setData((current) => (current ? { ...current, teams } : current));
    toast.success(quota ? tr(`Quota de ${who} : ${formatNumber(quota)} fiche(s).`, `${who}'s quota: ${formatNumber(quota)} record(s).`) : tr(`${who} : quota retiré.`, `${who}: quota removed.`));
  }

  if (!data) return <p className="text-sm text-muted-foreground">{tr("Chargement…", "Loading…")}</p>;

  const { teams, enumerators, supervisors } = data;
  const nameOf = new Map([...enumerators, ...supervisors].map((agent) => [agent.id, agent]));
  const teamOf = new Map(teams.members.map((member) => [member.agentId, member.supervisorId]));
  const onSurvey = new Set(teams.supervisors.map((item) => item.id));
  const available = supervisors.filter((item) => item.active && !onSurvey.has(item.id));
  const withoutTeam = teams.members.filter((member) => !member.supervisorId);
  const supName = (id: string) => teams.supervisors.find((item) => item.id === id)?.name ?? nameOf.get(id)?.name ?? "?";

  function moveSelect(agentId: string, label: string) {
    const current = teamOf.get(agentId) ?? NO_TEAM;
    return (
      <select
        aria-label={label}
        value={current}
        disabled={busy}
        onChange={(event) => {
          const next = event.target.value;
          const who = nameOf.get(agentId)?.name ?? "";
          void update(
            { action: "set_team", enumeratorId: agentId, supervisorId: next || null },
            next
              ? tr(`${who} rejoint l'équipe de ${supName(next)}.`, `${who} joins ${supName(next)}'s team.`)
              : tr(`${who} est sans superviseur.`, `${who} has no supervisor.`),
          );
        }}
        className={cn(selectClass, "sm:w-52")}
      >
        {teams.supervisors.map((item) => (
          <option key={item.id} value={item.id}>
            {tr(`Équipe de ${item.name}`, `${item.name}'s team`)}
          </option>
        ))}
        <option value={NO_TEAM}>{tr("Sans superviseur", "No supervisor")}</option>
      </select>
    );
  }

  function memberRow(agentId: string) {
    const agent = nameOf.get(agentId);
    const stats = teams.progress[agentId];
    const member = teams.members.find((item) => item.agentId === agentId);
    const team = member?.supervisorId ? teams.supervisors.find((item) => item.id === member.supervisorId) : undefined;
    const mates = teams.members.filter((item) => item.supervisorId && item.supervisorId === member?.supervisorId).map((item) => ({ id: item.agentId, quota: item.quota }));
    return (
      <li key={agentId} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5" data-testid="team-member">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
            {agent?.name ?? agentId}
            {agent?.pseudonym && <span className="rounded-md border border-border px-1.5 py-0.5 font-mono text-xs font-normal">{agent.pseudonym}</span>}
            {agent && !agent.active && <Badge tone="slate">{tr("Accès retiré", "Access removed")}</Badge>}
          </p>
          <p className="text-xs text-muted-foreground">
            {tr(`${formatNumber(stats?.submissions ?? 0)} fiche(s)`, `${formatNumber(stats?.submissions ?? 0)} record(s)`)}
            {stats?.review ? tr(` · ${stats.review} à vérifier`, ` · ${stats.review} to review`) : ""}
            {stats?.lastReceivedAt ? tr(` · dernière le ${formatDateTime(stats.lastReceivedAt)}`, ` · last on ${formatDateTime(stats.lastReceivedAt)}`) : ""}
          </p>
        </div>
        {moveSelect(agentId, tr(`Équipe de ${agent?.name ?? ""}`, `${agent?.name ?? ""}'s team`))}
        <div className="flex basis-full flex-wrap items-end gap-3">
          <QuotaProgress className="min-w-40 flex-1" count={stats?.submissions ?? 0} quota={member?.quota} label={tr("Quota", "Quota")} />
          <QuotaEditor
            quota={member?.quota}
            label={agent?.name ?? ""}
            room={teamQuotaRoom(team?.quota, mates, agentId)}
            disabled={busy}
            onSave={(quota) => saveQuota(agentId, quota, agent?.name ?? "")}
          />
        </div>
      </li>
    );
  }

  function addToTeam(supervisorId: string, supervisorName: string) {
    // Tout enquêteur actif du projet : celui qui n'a pas l'enquête la reçoit en rejoignant l'équipe.
    const candidates = enumerators.filter((item) => item.active && teamOf.get(item.id) !== supervisorId);
    if (candidates.length === 0) return null;
    return (
      <select
        aria-label={tr(`Ajouter un enquêteur à l'équipe de ${supervisorName}`, `Add an enumerator to ${supervisorName}'s team`)}
        value=""
        disabled={busy}
        onChange={(event) => {
          const agentId = event.target.value;
          if (!agentId) return;
          void update(
            { action: "set_team", enumeratorId: agentId, supervisorId },
            tr(
              `${nameOf.get(agentId)?.name ?? ""} rejoint l'équipe de ${supervisorName}.`,
              `${nameOf.get(agentId)?.name ?? ""} joins ${supervisorName}'s team.`,
            ),
          );
        }}
        className={selectClass}
      >
        <option value="">{tr("+ Ajouter un enquêteur…", "+ Add an enumerator…")}</option>
        {candidates.map((item) => {
          const current = teamOf.get(item.id);
          const where = current
            ? tr(` (équipe de ${supName(current)})`, ` (${supName(current)}'s team)`)
            : teamOf.has(item.id)
              ? ""
              : tr(" (n'a pas encore l'enquête)", " (doesn't have the survey yet)");
          return (
            <option key={item.id} value={item.id}>
              {item.name}
              {where}
            </option>
          );
        })}
      </select>
    );
  }

  async function removeSupervisor(id: string, name: string, size: number) {
    const ok = await confirm({
      title: tr(`Retirer ${name} de cette enquête ?`, `Remove ${name} from this survey?`),
      body:
        size > 0
          ? tr(
              `Ses ${size} enquêteur(s) gardent l'enquête et passent « sans superviseur ». Ses autres enquêtes ne changent pas.`,
              `Their ${size} enumerator(s) keep the survey and become “no supervisor”. Their other surveys don't change.`,
            )
          : tr("Ses autres enquêtes ne changent pas.", "Their other surveys don't change."),
      confirmLabel: tr("Retirer de l'enquête", "Remove from survey"),
      destructive: true,
    });
    if (ok)
      await update({ action: "remove_supervisor", supervisorId: id }, tr(`${name} n'encadre plus cette enquête.`, `${name} no longer leads this survey.`));
  }

  return (
    <div className="space-y-5" data-testid="teams-panel">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <DismissibleHint id="collect-teams" variant="inline" className="max-w-2xl">
          {tr(
            "Plusieurs superviseurs peuvent encadrer cette enquête, chacun avec son équipe. Un enquêteur appartient à une seule équipe dans l'enquête. Sur son téléphone, chaque superviseur voit les envois de son équipe, pas ceux des autres. Les quotas sont facultatifs : celui d'une équipe couvre les fiches de tous ses enquêteurs, et leurs quotas ne peuvent pas le dépasser. Au-delà d'un quota, les fiches sont reçues mais marquées « à vérifier ».",
            "Several supervisors can lead this survey, each with their own team. An enumerator belongs to one team in the survey. On their phone, each supervisor sees their team's submissions, not the others'. Quotas are optional: a team quota covers all its enumerators' records, and their quotas cannot exceed it. Beyond a quota, records are received but marked “to review”.",
          )}
        </DismissibleHint>
        {available.length > 0 && (
          <div className="w-full sm:w-72">
            <label htmlFor={addId} className="mb-1 block text-xs font-semibold text-muted-foreground">
              {tr("Ajouter un superviseur à l'enquête", "Add a supervisor to the survey")}
            </label>
            <select
              id={addId}
              value=""
              disabled={busy}
              onChange={(event) => {
                const id = event.target.value;
                if (id)
                  void update(
                    { action: "add_supervisor", supervisorId: id },
                    tr(`${nameOf.get(id)?.name ?? ""} encadre maintenant cette enquête.`, `${nameOf.get(id)?.name ?? ""} now leads this survey.`),
                  );
              }}
              className={selectClass}
            >
              <option value="">{tr("Choisir…", "Choose…")}</option>
              {available.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                  {item.pseudonym ? ` · ${item.pseudonym}` : ""}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {teams.supervisors.length === 0 ? (
        <EmptyState
          compact
          title={tr("Aucun superviseur sur cette enquête", "No supervisor on this survey")}
          description={
            supervisors.length === 0
              ? tr(
                  "Créez d'abord des superviseurs dans « Superviseurs de terrain », sur la page Collecte terrain, puis revenez ici composer les équipes.",
                  "First create supervisors in “Field supervisors” on the Field collection page, then come back to build the teams.",
                )
              : tr(
                  "Ajoutez un superviseur ci-dessus, puis placez des enquêteurs dans son équipe.",
                  "Add a supervisor above, then put enumerators in their team.",
                )
          }
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {teams.supervisors.map((sup) => {
            const members = teams.members.filter((member) => member.supervisorId === sup.id);
            const records = members.reduce((sum, member) => sum + (teams.progress[member.agentId]?.submissions ?? 0), 0);
            return (
              <Card key={sup.id} className="space-y-3 p-4" data-testid="team" aria-label={tr(`Équipe de ${sup.name}`, `${sup.name}'s team`)} role="region">
                <div className="flex items-start gap-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-cyan-500/12 text-cyan-700 dark:text-cyan-300" aria-hidden>
                    <ShieldCheck className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                      {tr(`Équipe de ${sup.name}`, `${sup.name}'s team`)}
                      {sup.pseudonym && <span className="rounded-md border border-border px-1.5 py-0.5 font-mono text-xs font-normal">{sup.pseudonym}</span>}
                      {!sup.active && <Badge tone="slate">{tr("Accès retiré", "Access removed")}</Badge>}
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      {tr(
                        `${members.length} enquêteur(s) · ${formatNumber(records)} fiche(s)`,
                        `${members.length} enumerator(s) · ${formatNumber(records)} record(s)`,
                      )}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => void removeSupervisor(sup.id, sup.name, members.length)}
                    aria-label={tr(`Retirer ${sup.name} de l'enquête`, `Remove ${sup.name} from the survey`)}
                    tip={tr("Retirer de l'enquête", "Remove from survey")}
                  >
                    <UserMinus className="size-4" />
                  </Button>
                </div>
                <div className="flex flex-wrap items-end gap-3" data-testid="team-quota">
                  <QuotaProgress className="min-w-40 flex-1" count={records} quota={sup.quota} label={tr("Quota de l'équipe", "Team quota")} />
                  <QuotaEditor quota={sup.quota} label={tr(`équipe de ${sup.name}`, `${sup.name}'s team`)} disabled={busy} onSave={(quota) => saveQuota(sup.id, quota, sup.name)} />
                  {sup.quota ? (
                    <p className="basis-full text-xs text-muted-foreground">
                      {tr(
                        `Réparti entre les enquêteurs : ${formatNumber(sup.quota - (teamQuotaRoom(sup.quota, members.map((item) => ({ id: item.agentId, quota: item.quota }))) ?? 0))} sur ${formatNumber(sup.quota)}. Le superviseur peut aussi répartir depuis son téléphone.`,
                        `Shared among enumerators: ${formatNumber(sup.quota - (teamQuotaRoom(sup.quota, members.map((item) => ({ id: item.agentId, quota: item.quota }))) ?? 0))} of ${formatNumber(sup.quota)}. The supervisor can also share it from their phone.`,
                      )}
                    </p>
                  ) : null}
                </div>
                {members.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-border px-3 py-3 text-sm text-muted-foreground">
                    {tr("Équipe vide : ajoutez des enquêteurs.", "Empty team: add enumerators.")}
                  </p>
                ) : (
                  <ul className="divide-y divide-border" aria-label={tr(`Membres de l'équipe de ${sup.name}`, `${sup.name}'s team members`)}>
                    {members.map((member) => memberRow(member.agentId))}
                  </ul>
                )}
                {addToTeam(sup.id, sup.name)}
              </Card>
            );
          })}
        </div>
      )}

      {withoutTeam.length > 0 && (
        <Card className="space-y-2 p-4" role="region" aria-label={tr("Enquêteurs sans superviseur", "Enumerators without supervisor")} data-testid="no-team">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            {teams.supervisors.length > 0 ? (
              <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400" aria-hidden />
            ) : (
              <Users className="size-4 text-muted-foreground" aria-hidden />
            )}
            {tr(`Sans superviseur : ${withoutTeam.length} enquêteur(s)`, `No supervisor: ${withoutTeam.length} enumerator(s)`)}
          </h3>
          {teams.supervisors.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {tr(
                "Ils collectent normalement ; aucun superviseur ne suit leurs envois sur son téléphone.",
                "They collect normally; no supervisor follows their submissions on their phone.",
              )}
            </p>
          )}
          <ul className="divide-y divide-border">{withoutTeam.map((member) => memberRow(member.agentId))}</ul>
        </Card>
      )}
      {confirmDialog}
    </div>
  );
}
