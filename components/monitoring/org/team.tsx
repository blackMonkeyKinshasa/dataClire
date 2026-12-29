"use client";

import { useId, useState, type FormEvent } from "react";
import { DismissibleHint } from "@/components/ui/dismissible-hint";
import { Check, MailPlus, Minus, UserMinus, Users, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { ChartCard, DailyBars, Kpi, KpiStrip, ShareBar, dailyTable } from "@/components/monitoring/charts";
import { StatusPill, fmt } from "@/components/monitoring/ui";
import { daysSince, splitPeriod } from "@/lib/monitoring/dashboard";
import { canChangeRoleOf, hasPrivilege, privileges, roleLabel } from "@/lib/monitoring/roles";
import { tr } from "@/lib/i18n";
import { changeRole, changeRoles, inviteMember, removeMember, revokeInvitation, teamError, type Member, type OrgBundle, type OrgRole } from "./data";

const ROLES: OrgRole[] = ["owner", "admin", "researcher", "analyst", "viewer"];
const DORMANT_DAYS = 30;

/** Rôles qu'une personne peut attribuer (la base applique la même règle). */
export function assignableRoles(me: OrgRole): OrgRole[] {
  return me === "owner" ? ROLES : ROLES.filter((role) => role !== "owner" && role !== "admin");
}

export function canManage(me: OrgRole, target: Member): boolean {
  return canChangeRoleOf(me, target.role, target.is_me);
}

/** Équipe : sièges, activité, comptes dormants ; inviter, changer un rôle, retirer. */
export function OrgTeam({ bundle, orgId, onChanged }: { bundle: OrgBundle; orgId: string; onChanged: () => Promise<void> }) {
  const d = bundle.dashboard;
  const team = d.team!;
  const me = d.role;
  const [confirmDialog, confirm] = useConfirm();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const manageable = team.list.filter((member) => canManage(me, member));
  const chosen = team.list.filter((member) => selected.has(member.user_id) && canManage(me, member));
  const { current } = splitPeriod(d.series, d.days);
  const dormant = team.list.filter((member) => {
    const since = daysSince(member.last_active ?? member.last_sign_in_at);
    return since == null || since >= DORMANT_DAYS;
  });

  async function run(action: () => PromiseLike<{ error: { message?: string; code?: string } | null }>, done: string) {
    const { error } = await action();
    if (error) {
      toast.error(teamError(error) ?? tr("Action refusée.", "Action refused."));
      return false;
    }
    toast.success(done);
    await onChanged();
    return true;
  }

  async function onRole(member: Member, role: OrgRole) {
    if (role === member.role) return;
    const ok = await confirm({
      title: tr("Changer le rôle ?", "Change the role?"),
      body: tr(
        `${member.name || member.email} passera de « ${roleLabel(member.role)} » à « ${roleLabel(role)} ». Ses droits changent immédiatement.`,
        `${member.name || member.email} will go from “${roleLabel(member.role)}” to “${roleLabel(role)}”. Their rights change immediately.`,
      ),
      confirmLabel: tr("Changer le rôle", "Change role"),
    });
    if (ok) await run(() => changeRole(orgId, member.user_id, role), tr("Rôle modifié.", "Role changed."));
  }

  async function onBulkRole(role: OrgRole) {
    if (!chosen.length) return;
    const names = chosen.map((member) => member.name || member.email);
    const ok = await confirm({
      title: tr(`Changer le rôle de ${chosen.length} membre(s) ?`, `Change the role of ${chosen.length} member(s)?`),
      body: tr(
        `${names.join(", ")} deviendront « ${roleLabel(role)} ». Tout ou rien : si un seul changement est refusé, aucun n'est appliqué. Chaque changement est journalisé.`,
        `${names.join(", ")} will become “${roleLabel(role)}”. All or nothing: if one change is refused, none is applied. Each change is logged.`,
      ),
      confirmLabel: tr("Changer les rôles", "Change roles"),
    });
    if (!ok) return;
    const done = await run(
      () => changeRoles(orgId, chosen.map((member) => member.user_id), role),
      tr(`Rôle « ${roleLabel(role)} » appliqué.`, `Role “${roleLabel(role)}” applied.`),
    );
    if (done) setSelected(new Set());
  }

  function toggle(member: Member) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(member.user_id)) next.delete(member.user_id);
      else next.add(member.user_id);
      return next;
    });
  }

  async function onRemove(member: Member) {
    const ok = await confirm({
      title: tr("Retirer ce membre ?", "Remove this member?"),
      body: tr(
        `${member.name || member.email} perd l'accès à l'espace et à ses projets. Ses travaux restent dans l'espace. Le retrait est journalisé.`,
        `${member.name || member.email} loses access to the space and its projects. Their work stays in the space. The removal is logged.`,
      ),
      confirmLabel: tr("Retirer", "Remove"),
      destructive: true,
    });
    if (ok) await run(() => removeMember(orgId, member.user_id), tr("Membre retiré.", "Member removed."));
  }

  return (
    <div className="space-y-6">
      <KpiStrip label={tr("Chiffres clés de l'équipe", "Team key figures")}>
        <Kpi
          label={tr("Sièges utilisés", "Seats used")}
          value={fmt.of(team.members, team.max_members)}
          hint={tr(`${fmt.n(team.invitations.length)} invitation(s) en attente`, `${fmt.n(team.invitations.length)} pending invitation(s)`)}
        />
        <Kpi label={tr("Actifs sur 7 jours", "Active over 7 days")} value={fmt.n(team.active_7d)} spark={current.map((day) => day.active_members ?? 0)} />
        <Kpi label={tr("Actifs sur 30 jours", "Active over 30 days")} value={fmt.n(team.active_30d)} />
        <Kpi
          label={tr("Comptes dormants", "Dormant accounts")}
          value={fmt.n(dormant.length)}
          hint={tr(`aucune activité depuis ${DORMANT_DAYS} j : retirez les accès inutiles`, `no activity for ${DORMANT_DAYS} d: remove unused access`)}
          status={dormant.length ? "warning" : "ok"}
        />
      </KpiStrip>

      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <ChartCard
          title={tr("Personnes actives par jour", "People active per day")}
          why={tr("Un jour actif = au moins une ouverture de l'application. Aucun détail de navigation n'est gardé.", "An active day = the app was opened at least once. No browsing detail is kept.")}
          table={dailyTable(current, [{ key: "active_members", label: tr("Actifs", "Active") }])}
        >
          <DailyBars data={current} keys={[{ key: "active_members", label: tr("Personnes actives", "Active people") }]} />
        </ChartCard>
        <ChartCard title={tr("Répartition des rôles", "Role split")} why={tr("Peu de propriétaires et d'administrateurs : moins de risques.", "Few owners and admins: less risk.")}>
          <ShareBar label={tr("Rôles", "Roles")} parts={ROLES.map((role) => ({ label: roleLabel(role), value: Number(team.by_role[role] ?? 0) }))} />
        </ChartCard>
      </div>

      {d.organization.kind === "team" ? (
        <InviteForm orgId={orgId} me={me} onInvited={onChanged} />
      ) : (
        <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
          {tr(
            "Un espace personnel n'a qu'un membre. Pour travailler à plusieurs, créez une organisation d'équipe depuis la collecte terrain.",
            "A personal space has a single member. To work with others, create a team organisation from field collection.",
          )}
        </p>
      )}

      <section aria-labelledby="members-title" className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h3 id="members-title" className="text-base font-semibold">{tr("Membres", "Members")}</h3>
          <p className="text-xs text-muted-foreground">
            {me === "owner"
              ? tr("Propriétaire : vous pouvez changer le rôle de tout le monde, sauf le vôtre.", "Owner: you can change everyone's role except your own.")
              : tr("Administrateur : vous changez le rôle des chercheurs, analystes et lecteurs ; un propriétaire gère les administrateurs.", "Admin: you change the role of researchers, analysts and viewers; an owner manages admins.")}
          </p>
        </div>
        {manageable.length > 1 ? (
          <BulkBar me={me} count={chosen.length} onApply={(role) => void onBulkRole(role)} onClear={() => setSelected(new Set())} />
        ) : null}
        <div className="overflow-x-auto rounded-xl border border-border bg-card" tabIndex={0} role="region" aria-labelledby="members-title">
          <table className="w-full min-w-[52rem] text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr className="border-b border-border">
                <th scope="col" className="w-12 pl-4 py-2">
                  {manageable.length > 1 ? (
                    <input
                      type="checkbox"
                      aria-label={tr("Sélectionner tous les membres modifiables", "Select every editable member")}
                      checked={chosen.length === manageable.length}
                      ref={(input) => {
                        if (input) input.indeterminate = chosen.length > 0 && chosen.length < manageable.length;
                      }}
                      onChange={(event) => setSelected(new Set(event.target.checked ? manageable.map((member) => member.user_id) : []))}
                      className="size-4 accent-cyan-700"
                    />
                  ) : (
                    <span className="sr-only">{tr("Sélection", "Selection")}</span>
                  )}
                </th>
                <th scope="col" className="px-3 py-2 font-semibold">{tr("Personne", "Person")}</th>
                <th scope="col" className="px-3 py-2 font-semibold">{tr("Rôle", "Role")}</th>
                <th scope="col" className="px-3 py-2 font-semibold">{tr("Dernière activité", "Last activity")}</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">{tr("Jours actifs (30 j)", "Active days (30 d)")}</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">{tr("Actions (30 j)", "Actions (30 d)")}</th>
                <th scope="col" className="px-4 py-2"><span className="sr-only">{tr("Actions", "Actions")}</span></th>
              </tr>
            </thead>
            <tbody>
              {team.list.map((member) => (
                <MemberRow
                  key={member.user_id}
                  member={member}
                  me={me}
                  checked={selected.has(member.user_id)}
                  onToggle={toggle}
                  onRole={onRole}
                  onRemove={onRemove}
                />
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {team.invitations.length ? (
        <section aria-labelledby="invites-title" className="space-y-3">
          <h3 id="invites-title" className="text-base font-semibold">{tr("Invitations en attente", "Pending invitations")}</h3>
          <ul className="divide-y divide-border rounded-xl border border-border bg-card">
            {team.invitations.map((invitation) => (
              <li key={invitation.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <span>
                  <span className="font-semibold">{invitation.email}</span> · {roleLabel(invitation.role)}
                  <span className="block text-xs text-muted-foreground">{tr(`expire le ${fmt.date(invitation.expires_at)}`, `expires ${fmt.date(invitation.expires_at)}`)}</span>
                </span>
                <Button size="sm" variant="ghost" onClick={() => void run(() => revokeInvitation(invitation.id), tr("Invitation annulée.", "Invitation revoked."))}>
                  <X aria-hidden />
                  {tr("Annuler", "Revoke")}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {confirmDialog}
    </div>
  );
}

function MemberRow({
  member,
  me,
  checked,
  onToggle,
  onRole,
  onRemove,
}: {
  member: Member;
  me: OrgRole;
  checked: boolean;
  onToggle: (m: Member) => void;
  onRole: (m: Member, r: OrgRole) => void;
  onRemove: (m: Member) => void;
}) {
  const id = useId();
  const manage = canManage(me, member);
  const since = daysSince(member.last_active ?? member.last_sign_in_at);
  const options = assignableRoles(me);
  return (
    <tr className="border-b border-border align-top last:border-0">
      <td className="w-12 py-2.5 pl-4">
        {manage ? (
          <input
            type="checkbox"
            checked={checked}
            onChange={() => onToggle(member)}
            aria-label={tr(`Sélectionner ${member.name || member.email}`, `Select ${member.name || member.email}`)}
            className="mt-1 size-4 accent-cyan-700"
          />
        ) : null}
      </td>
      <td className="px-3 py-2.5">
        <span className="font-semibold">{member.name || "—"}</span>
        {member.is_me ? <span className="ml-1.5 text-xs text-muted-foreground">({tr("vous", "you")})</span> : null}
        <span className="block text-xs text-muted-foreground">{member.email}</span>
        <MemberRights member={member} />
      </td>
      <td className="px-3 py-2.5">
        {manage ? (
          <>
            <label htmlFor={id} className="sr-only">{tr(`Rôle de ${member.email}`, `Role of ${member.email}`)}</label>
            <select
              id={id}
              value={member.role}
              onChange={(event) => onRole(member, event.target.value as OrgRole)}
              className="h-9 rounded-lg border border-input bg-card px-2 text-sm pointer-coarse:h-11"
            >
              {(options.includes(member.role) ? options : [member.role, ...options]).map((role) => (
                <option key={role} value={role}>{roleLabel(role)}</option>
              ))}
            </select>
          </>
        ) : (
          roleLabel(member.role)
        )}
      </td>
      <td className="px-3 py-2.5 whitespace-nowrap">
        {since == null ? (
          <StatusPill status="warning" label={tr("jamais", "never")} />
        ) : since >= DORMANT_DAYS ? (
          <StatusPill status="warning" label={tr(`il y a ${since} j`, `${since} d ago`)} />
        ) : (
          <span className="text-muted-foreground">{since === 0 ? tr("aujourd'hui", "today") : tr(`il y a ${since} j`, `${since} d ago`)}</span>
        )}
      </td>
      <td className="px-3 py-2.5 text-right tabular-nums">{fmt.n(member.active_days_30d)}</td>
      <td className="px-3 py-2.5 text-right tabular-nums">{fmt.n(member.actions_30d)}</td>
      <td className="px-4 py-2.5 text-right">
        {manage ? (
          <Button size="sm" variant="ghost" onClick={() => onRemove(member)} aria-label={tr(`Retirer ${member.email}`, `Remove ${member.email}`)}>
            <UserMinus aria-hidden />
            <span className="max-md:sr-only">{tr("Retirer", "Remove")}</span>
          </Button>
        ) : null}
      </td>
    </tr>
  );
}

function InviteForm({ orgId, me, onInvited }: { orgId: string; me: OrgRole; onInvited: () => Promise<void> }) {
  const id = useId();
  const roles = assignableRoles(me).filter((role) => role !== "owner");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<OrgRole>("researcher");
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const value = email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) {
      toast.error(tr("Adresse e-mail invalide.", "Invalid email address."));
      return;
    }
    setPending(true);
    const result = await inviteMember(orgId, value, role);
    setPending(false);
    if ("error" in result) {
      toast.error(result.message || (result.error === "network" ? tr("Pas de connexion, réessayez.", "No connection, try again.") : tr("Invitation refusée.", "Invitation refused.")));
      return;
    }
    if (result.delivery === "notified") {
      toast.success(tr(`${value} a déjà un compte : une notification lui demande d'accepter (7 jours).`, `${value} already has an account: a notification asks them to accept (7 days).`));
    } else if (result.delivery === "emailed") {
      toast.success(tr(`${value} n'a pas encore de compte : un lien d'inscription lui est envoyé par e-mail (7 jours).`, `${value} has no account yet: a sign-up link was emailed (7 days).`));
    } else {
      toast.warning(
        tr(
          `Invitation enregistrée, mais l'e-mail n'a pas pu partir : prévenez ${value}, l'invitation l'attend à sa connexion.`,
          `Invitation saved, but the email could not be sent: let ${value} know, it awaits them when they sign in.`,
        ),
      );
    }
    setEmail("");
    await onInvited();
  }

  return (
    <form onSubmit={submit} className="rounded-xl border border-border bg-card p-4">
      <h3 className="text-base font-semibold">{tr("Inviter une personne", "Invite someone")}</h3>
      <DismissibleHint id="org-invite" variant="inline" className="mt-0.5">
        {tr(
          "Saisissez son adresse e-mail. Si la personne a déjà un compte Moko, elle reçoit une notification à accepter ou refuser ; sinon, un lien d'inscription lui est envoyé par e-mail. Une personne peut faire partie de plusieurs organisations. Seul un propriétaire peut inviter un administrateur.",
          "Enter their email address. If they already have a Moko account, they get a notification to accept or decline; otherwise a sign-up link is emailed to them. A person can belong to several organisations. Only an owner can invite an admin.",
        )}
      </DismissibleHint>
      <div className="mt-3 grid gap-3 sm:grid-cols-[2fr_1fr_auto] sm:items-end">
        <div>
          <Label htmlFor={`${id}-email`}>{tr("Adresse e-mail", "Email address")}</Label>
          <Input id={`${id}-email`} type="email" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} required />
        </div>
        <div>
          <Label htmlFor={`${id}-role`}>{tr("Rôle", "Role")}</Label>
          <select id={`${id}-role`} value={role} onChange={(event) => setRole(event.target.value as OrgRole)} className="mt-1 h-11 w-full rounded-lg border border-input bg-card px-3 text-sm">
            {roles.map((option) => <option key={option} value={option}>{roleLabel(option)}</option>)}
          </select>
        </div>
        <Button type="submit" disabled={pending}>
          <MailPlus aria-hidden />
          {pending ? tr("Envoi…", "Sending…") : tr("Inviter", "Invite")}
        </Button>
      </div>
    </form>
  );
}

/** Droits du membre, dépliables : ce qu'il peut faire et ce qui lui est fermé. */
function MemberRights({ member }: { member: Member }) {
  const all = privileges();
  const open = all.filter((privilege) => hasPrivilege(member.role, privilege));
  const closed = all.filter((privilege) => !hasPrivilege(member.role, privilege));
  return (
    <details className="group mt-1">
      <summary className="inline-flex min-h-8 cursor-pointer list-none items-center text-xs font-semibold text-cyan-700 underline-offset-4 hover:underline dark:text-cyan-400 [&::-webkit-details-marker]:hidden">
        {tr(`Droits : ${open.length} sur ${all.length}`, `Rights: ${open.length} of ${all.length}`)}
      </summary>
      <div className="mt-2 grid gap-3 text-xs sm:grid-cols-2">
        <ul className="space-y-1" aria-label={tr("Peut", "Can")}>
          {open.map((privilege) => (
            <li key={privilege.key} className="flex gap-1.5">
              <Check className="mt-0.5 size-3.5 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden />
              <span>
                <span className="sr-only">{tr("Peut : ", "Can: ")}</span>
                {privilege.label}
              </span>
            </li>
          ))}
        </ul>
        <ul className="space-y-1 text-muted-foreground" aria-label={tr("Ne peut pas", "Cannot")}>
          {closed.map((privilege) => (
            <li key={privilege.key} className="flex gap-1.5">
              <Minus className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span>
                <span className="sr-only">{tr("Ne peut pas : ", "Cannot: ")}</span>
                {privilege.label}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}

/** Barre d'action du lot : un rôle pour tous les membres cochés. */
function BulkBar({ me, count, onApply, onClear }: { me: OrgRole; count: number; onApply: (role: OrgRole) => void; onClear: () => void }) {
  const id = useId();
  const roles = assignableRoles(me);
  const [role, setRole] = useState<OrgRole>(roles.includes("researcher") ? "researcher" : roles[0]);
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm" role="group" aria-label={tr("Changer le rôle de la sélection", "Change the role of the selection")}>
      <Users className="size-4 text-muted-foreground" aria-hidden />
      <span aria-live="polite" className="font-semibold">
        {count ? tr(`${count} membre(s) sélectionné(s)`, `${count} member(s) selected`) : tr("Cochez des membres pour changer leur rôle en une fois", "Tick members to change their role at once")}
      </span>
      <span className="ml-auto flex flex-wrap items-center gap-2">
        <label htmlFor={id} className="text-muted-foreground">{tr("Nouveau rôle", "New role")}</label>
        <select id={id} value={role} onChange={(event) => setRole(event.target.value as OrgRole)} className="h-11 rounded-lg border border-input bg-card px-2 text-sm">
          {roles.map((item) => (
            <option key={item} value={item}>{roleLabel(item)}</option>
          ))}
        </select>
        <Button size="sm" disabled={!count} onClick={() => onApply(role)}>
          {tr("Appliquer à la sélection", "Apply to selection")}
        </Button>
        {count ? (
          <Button size="sm" variant="ghost" onClick={onClear}>
            {tr("Tout décocher", "Clear")}
          </Button>
        ) : null}
      </span>
    </div>
  );
}
