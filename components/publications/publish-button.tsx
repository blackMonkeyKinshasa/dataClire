"use client";

import { useId, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { BookUp } from "lucide-react";
import { toast } from "sonner";
import { useCloudContext } from "@/components/cloud/cloud-projects";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { canWriteTo, type CloudOrg } from "@/lib/cloud/projects";
import { formatNumber, tr } from "@/lib/i18n";
import { PUBLIC_MIN_COMPLETENESS } from "@/lib/publications/completeness";
import {
  projectCompleteness,
  publishProject,
  PublishError,
  type PublicationAccess,
  type PublicationVisibility,
} from "@/lib/publications/client";
import { cn } from "@/lib/utils";
import type { Project } from "@/types";

/** « Publier » : visible pour un membre connecté qui peut écrire dans au moins une organisation. */
export function PublishButton({ project }: { project: Project }) {
  const context = useCloudContext();
  const [open, setOpen] = useState(false);
  const orgs = context?.orgs.filter(canWriteTo) ?? [];
  if (!orgs.length) return null;
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        tip={tr("Publier la base nettoyée pour votre équipe ou le grand public", "Publish the cleaned dataset for your team or the public")}
        onClick={() => setOpen(true)}
      >
        <BookUp className="size-4" aria-hidden />
        {tr("Publier", "Publish")}
      </Button>
      {open && <PublishDialog project={project} orgs={orgs} onClose={() => setOpen(false)} />}
    </>
  );
}

function PublishDialog({
  project,
  orgs,
  onClose,
}: {
  project: Project;
  orgs: CloudOrg[];
  onClose: () => void;
}) {
  const router = useRouter();
  const ids = useId();
  const completeness = useMemo(() => projectCompleteness(project), [project]);
  const publicAllowed = completeness.overall >= PUBLIC_MIN_COMPLETENESS && completeness.rows > 0;
  const [orgId, setOrgId] = useState(orgs[0].id);
  const [title, setTitle] = useState(project.name);
  const [authors, setAuthors] = useState("");
  const [summary, setSummary] = useState(project.description);
  const [visibility, setVisibility] = useState<PublicationVisibility>("internal");
  const [access, setAccess] = useState<PublicationAccess>("read");
  const [pending, setPending] = useState(false);
  const org = orgs.find((item) => item.id === orgId) ?? orgs[0];
  const audience = org.kind === "personal" ? tr("Seulement vous.", "Only you.") : tr(`Seulement les membres de « ${org.name} ».`, `Only members of “${org.name}”.`);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (visibility === "public" && !publicAllowed) return;
    setPending(true);
    try {
      const id = await publishProject(project, org, { title, summary, authors, visibility, access });
      toast.success(tr("Publication en ligne.", "Publication is live."));
      onClose();
      router.push(`/publications/${id}`);
    } catch (error) {
      const code = error instanceof PublishError ? error.code : "";
      toast.error(
        code === "completeness_too_low"
          ? tr(
              `Le serveur mesure ${String(error instanceof PublishError ? error.details?.completeness : "")} % de cellules remplies : il en faut ${PUBLIC_MIN_COMPLETENESS} % pour le grand public.`,
              `The server measured ${String(error instanceof PublishError ? error.details?.completeness : "")}% filled cells: ${PUBLIC_MIN_COMPLETENESS}% is required for the public.`,
            )
          : code === "too_large"
            ? tr("La base dépasse 20 Mo : publication impossible.", "The dataset exceeds 20 MB: cannot publish.")
            : code === "empty_dataset"
              ? tr("La base nettoyée est vide.", "The cleaned dataset is empty.")
              : tr("Publication impossible. Vérifiez la connexion et vos droits.", "Publishing failed. Check the connection and your rights."),
      );
      setPending(false);
    }
  }

  const radio = "mt-0.5 size-4 shrink-0 accent-cyan-600";
  const option = (checked: boolean, disabled = false) =>
    cn(
      "flex gap-2.5 rounded-xl border p-3 text-sm",
      checked ? "border-cyan-600 bg-cyan-500/5 dark:border-cyan-400" : "border-border",
      disabled ? "opacity-60" : "cursor-pointer hover:bg-muted",
    );

  return (
    <Modal labelledBy={`${ids}-title`} onDismiss={() => !pending && onClose()}>
      <Card className="max-h-[calc(100dvh-2rem)] w-[min(36rem,calc(100vw-2rem))] overflow-y-auto p-5 shadow-2xl">
        <form onSubmit={submit} className="space-y-4">
          <div>
            <h1 id={`${ids}-title`} className="text-base font-bold">
              {tr("Publier ce travail", "Publish this work")}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {tr(
                "Un instantané de la base nettoyée (colonnes gardées dans l'export) et de son dictionnaire est envoyé. Le projet reste sur cet appareil.",
                "A snapshot of the cleaned dataset (columns kept for export) and its codebook is sent. The project stays on this device.",
              )}
            </p>
          </div>

          <div className="rounded-xl border border-border bg-muted/40 p-3 text-sm" aria-live="polite">
            <p>
              <span className="font-semibold">{tr("Complétude après nettoyage", "Completeness after cleaning")} : </span>
              <span className={cn("font-mono font-bold", publicAllowed ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400")}>
                {completeness.overall.toLocaleString(undefined, { maximumFractionDigits: 2 })} %
              </span>
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {tr(
                `${formatNumber(completeness.rows)} lignes × ${completeness.columns} colonnes. Une cellule vide ou égale à un code manquant du dictionnaire compte comme non remplie.`,
                `${formatNumber(completeness.rows)} rows × ${completeness.columns} columns. An empty cell or a codebook missing code counts as not filled.`,
              )}
            </p>
          </div>

          {orgs.length > 1 && (
            <div>
              <Label htmlFor={`${ids}-org`}>{tr("Publier au nom de", "Publish on behalf of")}</Label>
              <select
                id={`${ids}-org`}
                name="org"
                className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
                value={orgId}
                onChange={(e) => setOrgId(e.target.value)}
              >
                {orgs.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.kind === "personal" ? tr("Espace personnel", "Personal space") : item.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <Label htmlFor={`${ids}-name`}>{tr("Titre", "Title")}</Label>
            <Input id={`${ids}-name`} name="title" required minLength={3} maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} data-autofocus />
          </div>
          <div>
            <Label htmlFor={`${ids}-authors`}>{tr("Auteurs", "Authors")}</Label>
            <Input id={`${ids}-authors`} name="authors" maxLength={500} autoComplete="off" value={authors} onChange={(e) => setAuthors(e.target.value)} aria-describedby={`${ids}-authors-hint`} />
            <p id={`${ids}-authors-hint`} className="mt-1 text-xs text-muted-foreground">
              {tr("Facultatif. Exemple : A. Mbuyi, J. Kasongo.", "Optional. Example: A. Mbuyi, J. Kasongo.")}
            </p>
          </div>
          <div>
            <Label htmlFor={`${ids}-summary`}>{tr("Résumé", "Summary")}</Label>
            <Textarea id={`${ids}-summary`} name="summary" maxLength={5000} value={summary} onChange={(e) => setSummary(e.target.value)} />
          </div>

          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-semibold">{tr("Qui peut la voir", "Who can see it")}</legend>
            <label className={option(visibility === "internal")}>
              <input type="radio" name="visibility" value="internal" className={radio} checked={visibility === "internal"} onChange={() => setVisibility("internal")} />
              <span>
                <span className="font-medium">{tr("Interne", "Internal")}</span>
                <span className="block text-xs text-muted-foreground">{audience}</span>
              </span>
            </label>
            <label className={option(visibility === "public", !publicAllowed)}>
              <input
                type="radio"
                name="visibility"
                value="public"
                className={radio}
                disabled={!publicAllowed}
                checked={visibility === "public"}
                onChange={() => setVisibility("public")}
                aria-describedby={`${ids}-public-hint`}
              />
              <span>
                <span className="font-medium">{tr("Grand public", "Public")}</span>
                <span id={`${ids}-public-hint`} className="block text-xs text-muted-foreground">
                  {publicAllowed
                    ? tr("Tout le monde, sans compte.", "Everyone, no account needed.")
                    : tr(
                        `Indisponible : il faut au moins ${PUBLIC_MIN_COMPLETENESS} % de cellules remplies après nettoyage.`,
                        `Unavailable: at least ${PUBLIC_MIN_COMPLETENESS}% filled cells after cleaning are required.`,
                      )}
                </span>
              </span>
            </label>
          </fieldset>

          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-semibold">{tr("Accès aux données", "Data access")}</legend>
            <label className={option(access === "read")}>
              <input type="radio" name="access" value="read" className={radio} checked={access === "read"} onChange={() => setAccess("read")} />
              <span>
                <span className="font-medium">{tr("Lecture seule", "Read only")}</span>
                <span className="block text-xs text-muted-foreground">
                  {tr(
                    "Consultation à l'écran ; aucun fichier n'est remis et rien n'est gardé sur l'appareil du lecteur après la fermeture de la page.",
                    "On-screen viewing; no file is handed out and nothing is kept on the reader's device once the page is closed.",
                  )}
                </span>
              </span>
            </label>
            <label className={option(access === "read_download")}>
              <input type="radio" name="access" value="read_download" className={radio} checked={access === "read_download"} onChange={() => setAccess("read_download")} />
              <span>
                <span className="font-medium">{tr("Lecture et téléchargement", "Read and download")}</span>
                <span className="block text-xs text-muted-foreground">{tr("Le lecteur peut aussi télécharger le fichier CSV.", "The reader can also download the CSV file.")}</span>
              </span>
            </label>
          </fieldset>

          <p className="text-xs text-muted-foreground">
            {tr(
              "Une fois publiée, une publication ne se modifie plus ; vous pourrez la retirer depuis la page Publications.",
              "Once published, a publication can't be edited; you can withdraw it from the Publications page.",
            )}
          </p>

          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              {tr("Annuler", "Cancel")}
            </Button>
            <Button type="submit" variant="accent" disabled={pending}>
              {pending ? tr("Publication…", "Publishing…") : tr("Publier", "Publish")}
            </Button>
          </div>
        </form>
      </Card>
    </Modal>
  );
}
