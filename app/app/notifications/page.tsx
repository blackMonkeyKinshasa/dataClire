"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Bell } from "lucide-react";
import { Card } from "@/components/ui/card";
import { SectionHeader } from "@/components/ui/section-header";
import { NotificationFeed, NotificationSettings } from "@/components/notifications/notification-center";
import { loadCloudContext } from "@/lib/cloud/projects";
import { tr } from "@/lib/i18n";

/**
 * Centre de notifications en pleine page (ADR 0018), pour un lien direct. Au quotidien,
 * la cloche du menu ouvre le même contenu dans un panneau à côté du menu.
 */
export default function NotificationsPage() {
  const [state, setState] = useState<"loading" | "signed-out" | "ready">("loading");

  useEffect(() => {
    loadCloudContext()
      .catch(() => null)
      .then((context) => setState(context ? "ready" : "signed-out"));
  }, []);

  if (state === "loading") return <p className="text-sm text-muted-foreground">{tr("Chargement…", "Loading…")}</p>;
  if (state === "signed-out") {
    return (
      <Card className="mx-auto max-w-xl space-y-3 p-6">
        <SectionHeader icon={Bell} title={<h1 className="text-xl font-semibold">Notifications</h1>} />
        <p className="text-sm text-muted-foreground">
          {tr(
            "Connectez-vous pour suivre les commentaires et les « j'aime » sur vos publications, la vie de vos organisations et les réponses de l'équipe DataClira.",
            "Sign in to follow comments and likes on your publications, your organisations' activity and the DataClira team's answers.",
          )}
        </p>
        <Link href="/login" className="inline-flex min-h-11 items-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground">
          {tr("Se connecter", "Sign in")}
        </Link>
      </Card>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <h1 className="text-2xl font-semibold">Notifications</h1>
      <NotificationFeed />
      <section id="notification-settings" aria-label={tr("Réglages des notifications", "Notification settings")} className="scroll-mt-6">
        <NotificationSettings />
      </section>
    </div>
  );
}
