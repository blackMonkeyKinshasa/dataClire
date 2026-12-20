"use client";

import { useEffect, useState } from "react";
import { MailOpen } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { VerifiedBadge } from "@/components/organisations/verified-badge";
import { isCloudAuthEnabled } from "@/lib/auth/mode";
import { roleLabel } from "@/lib/monitoring/roles";
import { createClient } from "@/lib/supabase/client";
import { tr } from "@/lib/i18n";

type Invitation = { id: string; org_id: string; org_name: string; verified: boolean; role: string; invited_by: string | null; expires_at: string };

/**
 * Invitations reçues par la personne connectée : elle les voit ici et les accepte.
 * Rien ne s'affiche sans compte ou sans invitation en attente.
 */
export function MyInvitations({ onAccepted }: { onAccepted?: (orgId: string) => void }) {
  const [items, setItems] = useState<Invitation[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!isCloudAuthEnabled()) return;
    let active = true;
    createClient()
      .rpc("my_invitations")
      .then(({ data }) => {
        if (active && Array.isArray(data)) setItems(data as Invitation[]);
      });
    return () => {
      active = false;
    };
  }, []);

  async function accept(invitation: Invitation) {
    setBusy(invitation.id);
    const { error } = await createClient().rpc("accept_invitation", { p_invitation: invitation.id });
    setBusy(null);
    if (error) {
      toast.error(tr("Invitation expirée ou retirée.", "Invitation expired or revoked."));
      return;
    }
    toast.success(tr(`Vous avez rejoint ${invitation.org_name}.`, `You joined ${invitation.org_name}.`));
    setItems((list) => list.filter((item) => item.id !== invitation.id));
    onAccepted?.(invitation.org_id);
  }

  if (!items.length) return null;
  return (
    <section aria-label={tr("Invitations reçues", "Invitations received")} className="divide-y divide-border rounded-xl border border-cyan-600/40 bg-cyan-500/5">
      {items.map((invitation) => (
        <div key={invitation.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
          <p className="flex min-w-0 items-start gap-3">
            <MailOpen className="mt-0.5 size-4 shrink-0 text-cyan-700 dark:text-cyan-400" aria-hidden />
            <span>
              <span className="font-semibold">{invitation.org_name}</span>
              {invitation.verified ? <VerifiedBadge /> : null}
              {tr(` vous invite comme ${roleLabel(invitation.role).toLowerCase()}.`, ` invites you as ${roleLabel(invitation.role).toLowerCase()}.`)}
              {invitation.invited_by ? <span className="block text-xs text-muted-foreground">{tr(`De la part de ${invitation.invited_by}`, `From ${invitation.invited_by}`)}</span> : null}
            </span>
          </p>
          <Button size="sm" disabled={busy === invitation.id} onClick={() => void accept(invitation)}>
            {busy === invitation.id ? tr("Un instant…", "One moment…") : tr("Rejoindre", "Join")}
          </Button>
        </div>
      ))}
    </section>
  );
}
