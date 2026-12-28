"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { Building2, Link2, Loader2, Plus, Share2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { SectionHeader } from "@/components/ui/section-header";
import { Card } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { SiteFooterPreview } from "@/components/layout/site-footer";
import { EMPTY_SITE, fetchSiteSettings, saveSiteSettings, SOCIALS, type FooterLink, type SiteSettings, type Social } from "@/lib/site/settings";
import { tr } from "@/lib/i18n";

const SOCIAL_LABEL: Record<Social, string> = {
  website: "Site web",
  linkedin: "LinkedIn",
  facebook: "Facebook",
  x: "X (Twitter)",
  youtube: "YouTube",
  instagram: "Instagram",
  github: "GitHub",
  whatsapp: "WhatsApp (lien wa.me)",
};

/**
 * Pied de page et vitrine de la page d'accueil (ADR 0016) : modifiés par un superadmin,
 * lus sans compte. Les autres rôles voient les réglages sans pouvoir les changer.
 */
export function PlatformSite({ canEdit }: { canEdit: boolean }) {
  const id = useId();
  const [settings, setSettings] = useState<SiteSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void fetchSiteSettings().then((value) => live && setSettings(value));
    return () => {
      live = false;
    };
  }, []);

  if (!settings) return <p className="text-sm text-muted-foreground">{tr("Chargement…", "Loading…")}</p>;
  const set = <K extends keyof SiteSettings>(key: K, value: SiteSettings[K]) => setSettings((current) => ({ ...(current ?? EMPTY_SITE), [key]: value }));
  const setLink = (index: number, patch: Partial<FooterLink>) =>
    set(
      "extra_links",
      settings.extra_links.map((link, i) => (i === index ? { ...link, ...patch } : link)),
    );

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings) return;
    setSaving(true);
    setError(null);
    try {
      await saveSiteSettings({ ...settings, extra_links: settings.extra_links.filter((link) => link.label.trim() || link.url.trim()) });
      setSettings(await fetchSiteSettings());
      toast.success(tr("Pied de page enregistré : il est en ligne.", "Footer saved: it is live."));
    } catch (cause) {
      const code = (cause as { code?: string } | null)?.code;
      setError(
        code === "42501"
          ? tr("Réservé aux superadmins.", "Superadmins only.")
          : code === "23514"
            ? tr("Vérifiez les champs : adresses en https://, e-mail, téléphone (chiffres, espaces, +).", "Check the fields: https:// addresses, e-mail, phone (digits, spaces, +).")
            : ((cause as { message?: string } | null)?.message ?? tr("Enregistrement impossible.", "Could not save.")),
      );
    } finally {
      setSaving(false);
    }
  }

  const field = "space-y-1";
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
      <form onSubmit={(event) => void submit(event)} aria-labelledby={`${id}-title`} className="space-y-6">
        <div>
          <h2 id={`${id}-title`} className="text-lg font-semibold">
            {tr("Site public : pied de page et page d'accueil", "Public site: footer and home page")}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {canEdit
              ? tr("Visible par tous, sans compte. Laissez un champ vide pour le masquer.", "Visible to everyone, without an account. Leave a field empty to hide it.")
              : tr("Lecture seule : seul un superadmin modifie ces réglages.", "Read only: only a superadmin changes these settings.")}
          </p>
        </div>

        <fieldset disabled={!canEdit} className="space-y-6">
          <Card className="space-y-4 p-5">
            <SectionHeader divider icon={Building2} title={<h3 className="text-base font-semibold">{tr("Présentation et contact", "About and contact")}</h3>} />
            <div className={field}>
              <Label htmlFor={`${id}-tagline`}>{tr("Phrase de présentation", "Tagline")}</Label>
              <Input id={`${id}-tagline`} name="tagline" maxLength={200} value={settings.tagline ?? ""} onChange={(e) => set("tagline", e.target.value)} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className={field}>
                <Label htmlFor={`${id}-email`}>{tr("E-mail de contact", "Contact e-mail")}</Label>
                <Input
                  id={`${id}-email`}
                  name="contact_email"
                  type="email"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={320}
                  value={settings.contact_email ?? ""}
                  onChange={(e) => set("contact_email", e.target.value)}
                />
              </div>
              <div className={field}>
                <Label htmlFor={`${id}-phone`}>{tr("Téléphone", "Phone")}</Label>
                <Input
                  id={`${id}-phone`}
                  name="contact_phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="off"
                  maxLength={30}
                  pattern="\+?[0-9 ().\-]{6,30}"
                  value={settings.contact_phone ?? ""}
                  onChange={(e) => set("contact_phone", e.target.value)}
                />
              </div>
            </div>
            <div className={field}>
              <Label htmlFor={`${id}-address`}>{tr("Adresse", "Address")}</Label>
              <textarea
                id={`${id}-address`}
                name="address"
                rows={2}
                maxLength={300}
                value={settings.address ?? ""}
                onChange={(e) => set("address", e.target.value)}
                className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
              />
            </div>
          </Card>

          <Card className="space-y-4 p-5">
            <SectionHeader divider icon={Share2} title={<h3 className="text-base font-semibold">{tr("Réseaux sociaux", "Social networks")}</h3>}>
              {tr("Adresses complètes en https://.", "Full https:// addresses.")}
            </SectionHeader>
            <div className="grid gap-4 sm:grid-cols-2">
              {SOCIALS.map((social) => (
                <div key={social} className={field}>
                  <Label htmlFor={`${id}-${social}`}>{SOCIAL_LABEL[social]}</Label>
                  <Input
                    id={`${id}-${social}`}
                    name={`${social}_url`}
                    type="url"
                    inputMode="url"
                    placeholder="https://"
                    spellCheck={false}
                    maxLength={300}
                    value={settings[`${social}_url`] ?? ""}
                    onChange={(e) => set(`${social}_url`, e.target.value)}
                  />
                </div>
              ))}
            </div>
          </Card>

          <Card className="space-y-4 p-5">
            <SectionHeader divider icon={Link2} title={<h3 className="text-base font-semibold">{tr("Liens libres du pied de page", "Extra footer links")}</h3>}>
              {tr("8 au plus : adresse https:// ou chemin du site (par exemple /app/faq).", "8 at most: https:// address or site path (e.g. /app/faq).")}
            </SectionHeader>
            {settings.extra_links.map((link, index) => (
              <div key={index} className="grid items-end gap-2 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto]">
                <div className={field}>
                  <Label htmlFor={`${id}-link-label-${index}`}>{tr(`Libellé ${index + 1}`, `Label ${index + 1}`)}</Label>
                  <Input id={`${id}-link-label-${index}`} maxLength={40} value={link.label} onChange={(e) => setLink(index, { label: e.target.value })} />
                </div>
                <div className={field}>
                  <Label htmlFor={`${id}-link-url-${index}`}>{tr(`Adresse ${index + 1}`, `Address ${index + 1}`)}</Label>
                  <Input id={`${id}-link-url-${index}`} maxLength={300} spellCheck={false} value={link.url} onChange={(e) => setLink(index, { url: e.target.value })} />
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={tr(`Supprimer le lien ${index + 1}`, `Delete link ${index + 1}`)}
                  onClick={() =>
                    set(
                      "extra_links",
                      settings.extra_links.filter((_, i) => i !== index),
                    )
                  }
                >
                  <Trash2 aria-hidden />
                </Button>
              </div>
            ))}
            {settings.extra_links.length < 8 ? (
              <Button type="button" variant="outline" size="sm" onClick={() => set("extra_links", [...settings.extra_links, { label: "", url: "" }])}>
                <Plus aria-hidden />
                {tr("Ajouter un lien", "Add a link")}
              </Button>
            ) : null}
          </Card>

          <Card className="space-y-3 p-5">
            <fieldset className="space-y-2">
              <legend className="font-semibold">{tr("Page d'accueil", "Home page")}</legend>
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" checked={settings.show_partners} onChange={(e) => set("show_partners", e.target.checked)} className="size-4 accent-cyan-700" />
                {tr("Afficher les logos des organisations vérifiées", "Show the logos of verified organisations")}
              </label>
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" checked={settings.show_publications} onChange={(e) => set("show_publications", e.target.checked)} className="size-4 accent-cyan-700" />
                {tr("Afficher les dernières publications", "Show the latest publications")}
              </label>
            </fieldset>
          </Card>
        </fieldset>

        <p role="status" aria-live="polite" className="text-sm font-semibold text-rose-700 empty:hidden dark:text-rose-400">
          {error}
        </p>
        {canEdit ? (
          <Button type="submit" variant="accent" disabled={saving}>
            {saving ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : null}
            {tr("Enregistrer et publier", "Save and publish")}
          </Button>
        ) : null}
      </form>

      <aside aria-label={tr("Aperçu du pied de page", "Footer preview")} className="space-y-2 xl:sticky xl:top-4 xl:self-start">
        <p className="text-sm font-semibold">{tr("Aperçu", "Preview")}</p>
        <div className="overflow-hidden rounded-xl border border-border">
          <SiteFooterPreview settings={settings} />
        </div>
      </aside>
    </div>
  );
}
