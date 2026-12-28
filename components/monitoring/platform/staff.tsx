"use client";

import { useId, useState, type FormEvent } from "react";
import { UserMinus, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { SectionHeader } from "@/components/ui/section-header";
import { Input, Label } from "@/components/ui/input";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { fmt } from "@/components/monitoring/ui";
import { daysSince } from "@/lib/monitoring/dashboard";
import { roleLabel } from "@/lib/monitoring/roles";
import { createClient } from "@/lib/supabase/client";
import { tr } from "@/lib/i18n";
import type { PlatformBundle, Staff } from "./data";

type PlatformRole = Staff["role"];
const ROLES: PlatformRole[] = ["superadmin", "support", "observer"];

/** Équipe DataClira : qui accède à la console ; le superadmin nomme, change, retire. */
export function PlatformStaff({ bundle, onChanged }: { bundle: PlatformBundle; onChanged: () => Promise<void> }) {
  const id = useId();
  const isSuper = bundle.dashboard.role === "superadmin";
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<PlatformRole>("observer");
  const [confirmDialog, confirm] = useConfirm();

  async function apply(target: string, next: PlatformRole | null) {
    const { error } = await createClient().rpc("platform_set_admin_by_email", { p_email: target, p_role: next });
    if (error) {
      toast.error(error.code === "P0002" ? tr("Aucun compte avec cette adresse : la personne doit s'être connectée une fois.", "No account with this address: the person must have signed in once.") : tr("Action refusée (superadmin seulement).", "Action refused (superadmin only)."));
      return false;
    }
    toast.success(next ? tr("Accès enregistré.", "Access saved.") : tr("Accès retiré.", "Access removed."));
    await onChanged();
    return true;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!email.trim()) return;
    const ok = await confirm({
      title: tr("Donner accès à la console ?", "Grant console access?"),
      body: tr(
        `${email.trim()} pourra voir la santé et l'usage de toute la plateforme (agrégats, jamais les données de recherche) avec le rôle « ${roleLabel(role)} ». La double authentification lui sera demandée.`,
        `${email.trim()} will see the whole platform's health and usage (aggregates, never research data) as “${roleLabel(role)}”. Two-factor authentication will be required.`,
      ),
      confirmLabel: tr("Donner l'accès", "Grant access"),
    });
    if (ok && (await apply(email.trim(), role))) setEmail("");
  }

  async function revoke(member: Staff) {
    const ok = await confirm({
      title: tr("Retirer l'accès ?", "Remove access?"),
      body: tr(`${member.email} ne pourra plus ouvrir la console. L'action est journalisée.`, `${member.email} will no longer open the console. The action is logged.`),
      confirmLabel: tr("Retirer", "Remove"),
      destructive: true,
    });
    if (ok) await apply(member.email, null);
  }

  return (
    <div className="space-y-6">
      <div className="overflow-x-auto rounded-xl border border-border bg-card" tabIndex={0} role="region" aria-label={tr("Équipe DataClira", "DataClira team")}>
        <table className="w-full min-w-[36rem] text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr className="border-b border-border">
              <th scope="col" className="px-4 py-2 font-semibold">{tr("Personne", "Person")}</th>
              <th scope="col" className="px-3 py-2 font-semibold">{tr("Rôle", "Role")}</th>
              <th scope="col" className="px-3 py-2 font-semibold">{tr("Depuis", "Since")}</th>
              <th scope="col" className="px-3 py-2 font-semibold">{tr("Dernière activité", "Last activity")}</th>
              <th scope="col" className="px-4 py-2"><span className="sr-only">{tr("Actions", "Actions")}</span></th>
            </tr>
          </thead>
          <tbody>
            {bundle.staff.map((member) => {
              const since = daysSince(member.last_active);
              return (
                <tr key={member.user_id} className="border-b border-border last:border-0">
                  <td className="px-4 py-2.5">
                    <span className="font-semibold">{member.full_name || member.email}</span>
                    {member.is_me ? <span className="ml-1.5 text-xs text-muted-foreground">({tr("vous", "you")})</span> : null}
                    <span className="block text-xs text-muted-foreground">{member.email}</span>
                  </td>
                  <td className="px-3 py-2.5">
                    {isSuper && !member.is_me ? (
                      <select
                        aria-label={tr(`Rôle de ${member.email}`, `Role of ${member.email}`)}
                        value={member.role}
                        onChange={(event) => void apply(member.email, event.target.value as PlatformRole)}
                        className="h-9 rounded-lg border border-input bg-card px-2 text-sm pointer-coarse:h-11"
                      >
                        {ROLES.map((option) => <option key={option} value={option}>{roleLabel(option)}</option>)}
                      </select>
                    ) : (
                      roleLabel(member.role)
                    )}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground">{fmt.date(member.granted_at)}</td>
                  <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground">{since == null ? "—" : since === 0 ? tr("aujourd'hui", "today") : tr(`il y a ${since} j`, `${since} d ago`)}</td>
                  <td className="px-4 py-2.5 text-right">
                    {isSuper && !member.is_me ? (
                      <Button size="sm" variant="ghost" onClick={() => void revoke(member)} aria-label={tr(`Retirer ${member.email}`, `Remove ${member.email}`)}>
                        <UserMinus aria-hidden />
                        <span className="max-md:sr-only">{tr("Retirer", "Remove")}</span>
                      </Button>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {isSuper ? (
        <form onSubmit={submit} className="rounded-xl border border-border bg-card p-4">
          <SectionHeader divider icon={UserPlus} title={<h3 className="text-base font-semibold">{tr("Donner accès à la console", "Grant console access")}</h3>}>
            {tr("Moindre privilège : commencez par « Observateur ».", "Least privilege: start with “Observer”.")}
          </SectionHeader>
          <div className="mt-4 grid gap-3 sm:grid-cols-[2fr_1fr_auto] sm:items-end">
            <div>
              <Label htmlFor={`${id}-email`}>{tr("Adresse e-mail du compte", "Account email address")}</Label>
              <Input id={`${id}-email`} type="email" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} required />
            </div>
            <div>
              <Label htmlFor={`${id}-role`}>{tr("Rôle", "Role")}</Label>
              <select id={`${id}-role`} value={role} onChange={(event) => setRole(event.target.value as PlatformRole)} className="mt-1 h-11 w-full rounded-lg border border-input bg-card px-3 text-sm">
                {ROLES.map((option) => <option key={option} value={option}>{roleLabel(option)}</option>)}
              </select>
            </div>
            <Button type="submit">
              <UserPlus aria-hidden />
              {tr("Donner l'accès", "Grant access")}
            </Button>
          </div>
        </form>
      ) : (
        <p className="text-sm text-muted-foreground">{tr("Seul un superadmin peut changer l'équipe DataClira.", "Only a superadmin can change the DataClira team.")}</p>
      )}
      {confirmDialog}
    </div>
  );
}
