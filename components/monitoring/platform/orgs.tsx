"use client";

import { useId, useMemo, useState } from "react";
import { ChartCard, EmptyChart, RankBars } from "@/components/monitoring/charts";
import { DataTable, fmt } from "@/components/monitoring/ui";
import { Input, Label } from "@/components/ui/input";
import { tr } from "@/lib/i18n";
import type { PlatformBundle } from "./data";

const METRIC_LABEL: Record<string, () => string> = {
  storage_bytes: () => tr("stockage", "storage"),
  submissions_month: () => tr("fiches du mois", "submissions this month"),
};

/** Organisations : celles qui approchent de leurs limites, puis la liste complète. */
export function PlatformOrgs({ bundle }: { bundle: PlatformBundle }) {
  const id = useId();
  const [query, setQuery] = useState("");
  const near = bundle.dashboard.saturation.near_quota;
  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle ? bundle.orgs.filter((org) => String(org.name).toLowerCase().includes(needle)) : bundle.orgs;
  }, [bundle.orgs, query]);
  const top = [...bundle.orgs].sort((a, b) => Number(b.submissions_30d) - Number(a.submissions_30d)).filter((org) => Number(org.submissions_30d) > 0).slice(0, 8);

  return (
    <div className="space-y-6">
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title={tr("Proches de leurs limites (≥ 80 %)", "Near their limits (≥ 80%)")}
          why={tr("Prévenir avant le blocage, proposer une offre adaptée.", "Warn before a block, suggest a suitable plan.")}
        >
          {near.length ? (
            <RankBars
              max={100}
              format={(value) => `${fmt.n(value)} %`}
              rows={near.map((item) => ({ label: item.name, value: item.percent, note: `${METRIC_LABEL[item.metric]?.() ?? item.metric} · ${item.plan}` }))}
            />
          ) : (
            <EmptyChart>{tr("Aucune organisation au-dessus de 80 %.", "No organisation above 80%.")}</EmptyChart>
          )}
        </ChartCard>
        <ChartCard title={tr("Les plus actives (fiches sur 30 j)", "Most active (submissions over 30 d)")} why={tr("Les comptes à soigner en priorité.", "The accounts to look after first.")}>
          {top.length ? (
            <RankBars format={(value) => fmt.n(value)} rows={top.map((org) => ({ label: org.name, value: Number(org.submissions_30d), note: org.plan }))} />
          ) : (
            <EmptyChart>{tr("Aucune fiche sur 30 jours.", "No submission over 30 days.")}</EmptyChart>
          )}
        </ChartCard>
      </div>

      <div className="max-w-sm">
        <Label htmlFor={`${id}-q`}>{tr("Rechercher une organisation", "Search an organisation")}</Label>
        <Input id={`${id}-q`} type="search" value={query} onChange={(event) => setQuery(event.target.value)} />
      </div>
      <DataTable
        caption={tr(`Organisations (${rows.length})`, `Organisations (${rows.length})`)}
        rows={rows}
        rowKey={(row) => row.org_id}
        columns={[
          { key: "name", label: tr("Nom", "Name"), render: (r) => <><span className="font-semibold">{r.name}</span><span className="block text-xs text-muted-foreground">{r.kind === "team" ? tr("Équipe", "Team") : tr("Personnel", "Personal")} · {r.plan}</span></> },
          { key: "members", label: tr("Membres", "Members"), numeric: true, render: (r) => fmt.n(r.members) },
          { key: "projects", label: tr("Projets", "Projects"), numeric: true, render: (r) => fmt.n(r.projects) },
          { key: "sub", label: tr("Fiches (30 j)", "Submissions (30 d)"), numeric: true, render: (r) => fmt.n(r.submissions_30d) },
          { key: "storage", label: tr("Stockage", "Storage"), numeric: true, render: (r) => fmt.bytes(r.storage_bytes) },
          { key: "fail", label: tr("Tâches en échec (7 j)", "Failed jobs (7 d)"), numeric: true, render: (r) => fmt.n(r.jobs_failed_7d) },
          { key: "errors", label: tr("Erreurs (7 j)", "Errors (7 d)"), numeric: true, render: (r) => fmt.n(r.errors_7d) },
          { key: "last", label: tr("Dernière activité", "Last activity"), render: (r) => fmt.date(r.last_activity_at) },
        ]}
      />
    </div>
  );
}
