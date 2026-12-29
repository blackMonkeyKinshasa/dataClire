"use client";

import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { DismissibleHint } from "@/components/ui/dismissible-hint";
import { BadgeCheck, Clock3, Loader2, ShieldQuestion } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { IconTile } from "@/components/ui/section-header";
import { Card } from "@/components/ui/card";
import { Input, Label, Textarea } from "@/components/ui/input";
import { VerifiedBadge } from "@/components/organisations/verified-badge";
import { LogoField } from "@/components/organisations/logo-field";
import type { CloudOrg } from "@/lib/cloud/projects";
import { countryOptions } from "@/lib/countries";
import { formatDateTime } from "@/lib/utils";
import { tr } from "@/lib/i18n";
import {
  ORG_CATEGORIES,
  categoryLabel,
  orgVerificationRequests,
  requestVerification,
  verificationErrorMessage,
  withdrawVerification,
  type OrgCategory,
  type VerificationRequest,
} from "@/lib/organisations/verification";

function Benefits() {
  return (
    <ul className="mt-2 grid gap-1.5 text-sm sm:grid-cols-3">
      {[
        tr("Badge « Organisation vérifiée » à côté de votre nom", "“Verified organisation” badge next to your name"),
        tr("Mention spéciale sur toutes vos publications, même déjà en ligne", "Special mention on all your publications, even those already online"),
        tr("Vos rapports mis en avant pour les lecteurs (filtre « vérifiées »)", "Your reports highlighted for readers (“verified” filter)"),
      ].map((item) => (
        <li key={item} className="flex gap-2 rounded-lg bg-sky-500/5 px-3 py-2">
          <BadgeCheck className="mt-0.5 size-4 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Vérification de l'organisation (propriétaires et administrateurs d'une équipe) :
 * état, motif d'un refus, formulaire de demande, et ce que la vérification apporte.
 */
export function VerificationCard({ org, onLogoChange }: { org: CloudOrg; onLogoChange?: (path: string | null) => void }) {
  const ids = useId();
  const [requests, setRequests] = useState<VerificationRequest[] | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [sending, setSending] = useState(false);

  const reload = useCallback(async () => {
    try {
      setRequests(await orgVerificationRequests(org.id));
    } catch {
      setRequests([]);
    }
  }, [org.id]);

  useEffect(() => {
    let live = true;
    orgVerificationRequests(org.id)
      .then((list) => live && setRequests(list))
      .catch(() => live && setRequests([]));
    return () => {
      live = false;
    };
  }, [org.id]);

  if (org.kind !== "team") {
    return (
      <Card className="p-4 text-sm">
        <h2 className="flex items-center gap-2 font-semibold">
          <ShieldQuestion className="size-4 text-sky-600 dark:text-sky-400" aria-hidden />
          {tr("Vérification", "Verification")}
        </h2>
        <p className="mt-1 text-muted-foreground">
          {tr(
            "Seules les organisations d'équipe peuvent être vérifiées. Créez l'organisation de votre structure pour obtenir le badge.",
            "Only team organisations can be verified. Create your institution's organisation to get the badge.",
          )}
        </p>
      </Card>
    );
  }

  const pending = requests?.find((item) => item.status === "pending");
  const last = requests?.[0];
  const verified = Boolean(org.verifiedAt);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name) ?? "").trim();
    setSending(true);
    try {
      await requestVerification(org.id, {
        legalName: value("legalName"),
        category: value("category") as OrgCategory,
        country: value("country"),
        contactEmail: value("contactEmail"),
        registrationNumber: value("registrationNumber"),
        website: value("website"),
        contactRole: value("contactRole"),
        proofUrl: value("proofUrl"),
        description: value("description"),
      });
      toast.success(tr("Demande envoyée. L'équipe Moko l'examine, en général sous quelques jours.", "Request sent. The Moko team reviews it, usually within a few days."));
      setFormOpen(false);
      await reload();
    } catch (error) {
      toast.error(verificationErrorMessage(error));
    } finally {
      setSending(false);
    }
  }

  async function withdraw(id: string) {
    try {
      await withdrawVerification(id);
      toast.success(tr("Demande retirée.", "Request withdrawn."));
      await reload();
    } catch (error) {
      toast.error(verificationErrorMessage(error));
    }
  }

  return (
    <Card className="p-4" data-testid="org-verification">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <IconTile icon={ShieldQuestion} />
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="flex flex-wrap items-center gap-2 font-semibold">
            {tr("Vérification de l'organisation", "Organisation verification")}
            {verified ? <VerifiedBadge /> : null}
          </h2>
          {verified ? (
            <p className="mt-1 text-sm text-muted-foreground">
              {tr(`« ${org.name} » est vérifiée depuis le ${formatDateTime(org.verifiedAt!)}.`, `“${org.name}” has been verified since ${formatDateTime(org.verifiedAt!)}.`)}{" "}
              {tr("Renommer l'organisation retire le badge : il faudra le redemander.", "Renaming the organisation removes the badge: you'll need to request it again.")}
            </p>
          ) : (
            <DismissibleHint id="org-verification" variant="inline" className="mt-1">
              {tr(
                "Faites vérifier votre organisation par l'équipe Moko : vos lecteurs savent que vos rapports viennent bien de votre structure.",
                "Have your organisation verified by the Moko team: readers know your reports really come from your institution.",
              )}
            </DismissibleHint>
          )}
        </div>
        {!verified && !pending && !formOpen && requests !== null && org.logoPath ? (
          <Button type="button" variant="accent" onClick={() => setFormOpen(true)}>
            <BadgeCheck className="size-4" />
            {tr("Demander la vérification", "Request verification")}
          </Button>
        ) : null}
      </div>

      <div className="mt-4 border-t border-border pt-4">
        <LogoField org={org} locked={verified || Boolean(pending)} onChange={(path) => onLogoChange?.(path)} />
      </div>

      {!verified && !pending && !org.logoPath && requests !== null ? (
        <p className="mt-3 rounded-lg bg-muted px-3 py-2 text-sm" role="status">
          {tr(
            "Ajoutez d'abord le logo de l'organisation : il est exigé pour demander la vérification, puis affiché sur la page d'accueil une fois l'organisation vérifiée.",
            "Add the organisation's logo first: it is required to request verification, then shown on the home page once the organisation is verified.",
          )}
        </p>
      ) : null}

      {!verified && !pending && !formOpen ? <Benefits /> : null}

      {requests === null ? (
        <p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden /> {tr("Chargement…", "Loading…")}
        </p>
      ) : null}

      {pending ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-sm" role="status">
          <span className="flex items-center gap-2">
            <Clock3 className="size-4 shrink-0" aria-hidden />
            {tr(
              `Demande en cours d'examen (« ${pending.legal_name} », envoyée le ${formatDateTime(pending.created_at)}).`,
              `Request under review (“${pending.legal_name}”, sent on ${formatDateTime(pending.created_at)}).`,
            )}
          </span>
          <Button type="button" size="sm" variant="ghost" onClick={() => void withdraw(pending.id)}>
            {tr("Retirer la demande", "Withdraw the request")}
          </Button>
        </div>
      ) : null}

      {!verified && !pending && last && (last.status === "rejected" || last.status === "revoked") && last.review_note ? (
        <p className="mt-3 rounded-xl border border-rose-500/40 bg-rose-500/5 px-3 py-2 text-sm" role="status">
          <span className="font-semibold">
            {last.status === "rejected" ? tr("Dernière demande refusée : ", "Last request declined: ") : tr("Vérification retirée : ", "Verification removed: ")}
          </span>
          {last.review_note}
        </p>
      ) : null}

      {formOpen ? (
        <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={(event) => void submit(event)} aria-label={tr("Demande de vérification", "Verification request")}>
          <div className="sm:col-span-2">
            <Label htmlFor={`${ids}-legal`}>{tr("Nom légal complet", "Full legal name")}</Label>
            <Input id={`${ids}-legal`} name="legalName" required minLength={2} maxLength={200} defaultValue={last?.legal_name ?? org.name} data-autofocus />
          </div>
          <div>
            <Label htmlFor={`${ids}-category`}>{tr("Type de structure", "Type of institution")}</Label>
            <select id={`${ids}-category`} name="category" required defaultValue={last?.category ?? ""} className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm">
              <option value="" disabled>
                {tr("Choisir…", "Choose…")}
              </option>
              {ORG_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {categoryLabel(category)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor={`${ids}-country`}>{tr("Pays d'enregistrement", "Country of registration")}</Label>
            <select id={`${ids}-country`} name="country" required defaultValue={last?.country ?? ""} className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm">
              <option value="" disabled>
                {tr("Choisir un pays…", "Choose a country…")}
              </option>
              {countryOptions().map((option) => (
                <option key={option.code} value={option.code}>
                  {option.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor={`${ids}-registration`}>{tr("N° d'enregistrement (RCCM, agrément, SIRET…)", "Registration number")}</Label>
            <Input id={`${ids}-registration`} name="registrationNumber" maxLength={100} defaultValue={last?.registration_number ?? ""} />
          </div>
          <div>
            <Label htmlFor={`${ids}-website`}>{tr("Site web officiel", "Official website")}</Label>
            <Input id={`${ids}-website`} name="website" type="url" inputMode="url" placeholder="https://" maxLength={300} defaultValue={last?.website ?? ""} />
          </div>
          <div>
            <Label htmlFor={`${ids}-email`}>{tr("E-mail de contact (de préférence au domaine de la structure)", "Contact e-mail (ideally on the institution's domain)")}</Label>
            <Input id={`${ids}-email`} name="contactEmail" type="email" autoComplete="email" required maxLength={320} defaultValue={last?.contact_email ?? ""} />
          </div>
          <div>
            <Label htmlFor={`${ids}-role`}>{tr("Votre fonction dans la structure", "Your role in the institution")}</Label>
            <Input id={`${ids}-role`} name="contactRole" maxLength={100} defaultValue={last?.contact_role ?? ""} />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor={`${ids}-proof`}>{tr("Lien vers une preuve (registre officiel, page de l'institution, publication…)", "Link to a proof (official register, institution page, publication…)")}</Label>
            <Input id={`${ids}-proof`} name="proofUrl" type="url" inputMode="url" placeholder="https://" maxLength={500} defaultValue={last?.proof_url ?? ""} />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor={`${ids}-description`}>{tr("Présentation courte (facultatif)", "Short presentation (optional)")}</Label>
            <Textarea id={`${ids}-description`} name="description" maxLength={2000} className="min-h-16" defaultValue={last?.description ?? ""} />
          </div>
          <p className="text-xs text-muted-foreground sm:col-span-2">
            {tr(
              "Ces informations ne sont lues que par l'équipe Moko, pour vérifier l'identité de la structure. Elles ne sont jamais publiées.",
              "Only the Moko team reads this, to check the institution's identity. It is never published.",
            )}
          </p>
          <div className="flex flex-wrap justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
              {tr("Annuler", "Cancel")}
            </Button>
            <Button type="submit" variant="accent" disabled={sending}>
              {sending ? <Loader2 className="size-4 animate-spin" /> : <BadgeCheck className="size-4" />}
              {tr("Envoyer la demande", "Send the request")}
            </Button>
          </div>
        </form>
      ) : null}
    </Card>
  );
}
