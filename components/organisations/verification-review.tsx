"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { BadgeCheck, ExternalLink, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label, Textarea } from "@/components/ui/input";
import { VerifiedBadge } from "@/components/organisations/verified-badge";
import { OrgLogo } from "@/components/organisations/logo-field";
import { createClient } from "@/lib/supabase/client";
import { countryName } from "@/lib/countries";
import { formatDateTime } from "@/lib/utils";
import { tr } from "@/lib/i18n";
import {
  categoryLabel,
  platformVerifications,
  reviewVerification,
  revokeVerification,
  verificationErrorMessage,
  type PlatformVerification,
  type VerificationStatus,
} from "@/lib/organisations/verification";

/** Seuls les liens http(s) sont rendus cliquables (texte saisi par le demandeur). */
function SafeLink({ href }: { href: string | null }) {
  if (!href || !/^https?:\/\//i.test(href)) return <span className="text-muted-foreground">—</span>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex max-w-full items-center gap-1 break-all text-cyan-700 underline dark:text-cyan-400">
      {href}
      <ExternalLink className="size-3 shrink-0" aria-hidden />
    </a>
  );
}

/**
 * Console de l'équipe DataClira : examen des demandes de vérification
 * (approuver, refuser avec motif) et retrait d'un badge déjà accordé.
 */
export function VerificationReview() {
  const ids = useId();
  const [status, setStatus] = useState<VerificationStatus>("pending");
  const [items, setItems] = useState<PlatformVerification[] | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async (next: VerificationStatus) => {
    try {
      setItems(await platformVerifications(next));
    } catch (error) {
      toast.error(verificationErrorMessage(error));
      setItems([]);
    }
  }, []);

  useEffect(() => {
    let live = true;
    platformVerifications(status)
      .then((list) => live && setItems(list))
      .catch(() => live && setItems([]));
    return () => {
      live = false;
    };
  }, [status]);

  async function act(item: PlatformVerification, action: "approve" | "reject" | "revoke") {
    const note = (notes[item.id] ?? "").trim();
    if ((action === "reject" || action === "revoke") && note.length < 5) {
      toast.error(tr("Écrivez le motif (5 caractères au moins) : l'organisation le lira.", "Write the reason (5 characters at least): the organisation will read it."));
      return;
    }
    setBusy(item.id);
    try {
      if (action === "revoke") await revokeVerification(item.org_id, note);
      else await reviewVerification(item.id, action === "approve", note);
      toast.success(
        action === "approve"
          ? tr(`« ${item.org_name} » est vérifiée.`, `“${item.org_name}” is verified.`)
          : action === "reject"
            ? tr("Demande refusée.", "Request declined.")
            : tr("Badge retiré.", "Badge removed."),
      );
      await load(status);
    } catch (error) {
      toast.error(verificationErrorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  const tabs: Array<[VerificationStatus, string]> = [
    ["pending", tr("À examiner", "To review")],
    ["approved", tr("Vérifiées", "Verified")],
    ["rejected", tr("Refusées", "Declined")],
  ];

  return (
    <section aria-labelledby={`${ids}-title`} className="space-y-3" data-testid="verification-review">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h2 id={`${ids}-title`} className="flex items-center gap-2 text-base font-semibold">
          <BadgeCheck className="size-4 text-sky-600 dark:text-sky-400" aria-hidden />
          {tr("Vérification des organisations", "Organisation verification")}
        </h2>
        <div role="group" aria-label={tr("Statut des demandes", "Request status")} className="flex gap-1">
          {tabs.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={status === id}
              onClick={() => {
                setItems(null);
                setStatus(id);
              }}
              className={
                status === id
                  ? "min-h-9 rounded-lg bg-sky-600 px-3 text-sm font-semibold text-white"
                  : "min-h-9 rounded-lg border border-border px-3 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
              }
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {items === null ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden /> {tr("Chargement…", "Loading…")}
        </p>
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{status === "pending" ? tr("Aucune demande en attente.", "No pending request.") : tr("Rien ici.", "Nothing here.")}</p>
      ) : (
        <ul className="space-y-3">
          {items.map((item) => (
            <li key={item.id}>
              <Card className="space-y-3 p-4 text-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-3">
                  <ReviewLogo orgId={item.org_id} name={item.org_name} />
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-base font-semibold">
                      {item.legal_name}
                      {item.org_verified_at ? <VerifiedBadge /> : null}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {tr(`Organisation « ${item.org_name} » · créée le ${formatDateTime(item.org_created_at)} · ${item.members} membre(s) · ${item.publications} publication(s)`, `Organisation “${item.org_name}” · created ${formatDateTime(item.org_created_at)} · ${item.members} member(s) · ${item.publications} publication(s)`)}
                    </p>
                  </div>
                  </div>
                  <p className="text-xs text-muted-foreground">{tr(`Demande du ${formatDateTime(item.created_at)}`, `Requested ${formatDateTime(item.created_at)}`)}</p>
                </div>
                <dl className="grid gap-x-4 gap-y-1.5 sm:grid-cols-[auto_1fr]">
                  <dt className="font-semibold">{tr("Type", "Type")}</dt>
                  <dd>{categoryLabel(item.category)}</dd>
                  <dt className="font-semibold">{tr("Pays", "Country")}</dt>
                  <dd>{countryName(item.country)}</dd>
                  <dt className="font-semibold">{tr("Enregistrement", "Registration")}</dt>
                  <dd>{item.registration_number || "—"}</dd>
                  <dt className="font-semibold">{tr("Site officiel", "Official website")}</dt>
                  <dd>
                    <SafeLink href={item.website} />
                  </dd>
                  <dt className="font-semibold">{tr("Preuve", "Proof")}</dt>
                  <dd>
                    <SafeLink href={item.proof_url} />
                  </dd>
                  <dt className="font-semibold">{tr("Contact", "Contact")}</dt>
                  <dd className="break-all">
                    {item.contact_email}
                    {item.requester_name || item.contact_role ? ` · ${[item.requester_name, item.contact_role].filter(Boolean).join(", ")}` : ""}
                  </dd>
                  {item.description ? (
                    <>
                      <dt className="font-semibold">{tr("Présentation", "Presentation")}</dt>
                      <dd className="whitespace-pre-line">{item.description}</dd>
                    </>
                  ) : null}
                  {item.review_note ? (
                    <>
                      <dt className="font-semibold">{tr("Motif", "Reason")}</dt>
                      <dd>{item.review_note}</dd>
                    </>
                  ) : null}
                </dl>
                {status === "pending" || (status === "approved" && item.org_verified_at) ? (
                  <div className="space-y-2 border-t border-border pt-3">
                    <Label htmlFor={`${ids}-${item.id}-note`}>
                      {status === "pending" ? tr("Motif (obligatoire pour un refus, lu par l'organisation)", "Reason (required to decline, read by the organisation)") : tr("Motif du retrait (lu par l'organisation)", "Reason for removal (read by the organisation)")}
                    </Label>
                    <Textarea
                      id={`${ids}-${item.id}-note`}
                      className="min-h-14"
                      maxLength={2000}
                      value={notes[item.id] ?? ""}
                      onChange={(event) => setNotes((current) => ({ ...current, [item.id]: event.target.value }))}
                    />
                    <div className="flex flex-wrap justify-end gap-2">
                      {status === "pending" ? (
                        <>
                          <Button type="button" variant="outline" disabled={busy === item.id} onClick={() => void act(item, "reject")}>
                            <X className="size-4" />
                            {tr("Refuser", "Decline")}
                          </Button>
                          <Button type="button" variant="accent" disabled={busy === item.id} onClick={() => void act(item, "approve")}>
                            <BadgeCheck className="size-4" />
                            {tr("Vérifier l'organisation", "Verify the organisation")}
                          </Button>
                        </>
                      ) : (
                        <Button type="button" variant="outline" disabled={busy === item.id} onClick={() => void act(item, "revoke")}>
                          {tr("Retirer le badge", "Remove the badge")}
                        </Button>
                      )}
                    </div>
                  </div>
                ) : null}
              </Card>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Logo soumis avec la demande : l'équipe vérifie qu'il correspond bien à la structure. */
function ReviewLogo({ orgId, name }: { orgId: string; name: string }) {
  const [path, setPath] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void createClient()
      .rpc("platform_org_logo", { p_org: orgId })
      .then(({ data }) => live && setPath((data as string | null) ?? null));
    return () => {
      live = false;
    };
  }, [orgId]);
  return <OrgLogo path={path} name={name} />;
}
