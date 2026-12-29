/**
 * Tableaux de bord (ADR 0015) contre un Supabase local : 60 jours de collecte et
 * d'activité générés en SQL, tableau de bord du propriétaire (onglets, graphiques,
 * invitation, changement de rôle), vue réduite d'une analyste invitée, console /admin.
 *
 * Ignoré par défaut. Lancer avec l'application configurée sur le Supabase local :
 *   E2E_SUPABASE_LOCAL=1 E2E_PORT=3000 npx playwright test e2e/dashboards-local-stack.spec.ts --trace off
 */
import { createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";

const DB = process.env.E2E_DB_URL ?? "postgresql://postgres@127.0.0.1:54322/postgres";
const MAILPIT = process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:54324";

test.skip(!process.env.E2E_SUPABASE_LOCAL, "Supabase local requis (E2E_SUPABASE_LOCAL=1)");
test.describe.configure({ mode: "serial" });

function sql(query: string) {
  return execFileSync("psql", [DB, "-v", "ON_ERROR_STOP=1", "-Atc", query], { encoding: "utf8" }).trim();
}

async function emailCode(to: string) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const list = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`).then((r) => r.json());
    const id = list.messages?.[0]?.ID;
    if (id) {
      const message = await fetch(`${MAILPIT}/api/v1/message/${id}`).then((r) => r.json());
      const code = /\b(\d{6})\b/.exec(`${message.Text} ${message.HTML}`)?.[1];
      if (code) return code;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Aucun code reçu pour ${to}`);
}

function totp(secret: string) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const char of secret.replace(/=+$/, "").toUpperCase()) bits += alphabet.indexOf(char).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const hmac = createHmac("sha1", key).update(counter).digest();
  const start = hmac[hmac.length - 1] & 0xf;
  return String((hmac.readUInt32BE(start) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

async function signIn(page: Page, email: string, name: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("checkbox", { name: /^J.accepte/ }).check();
  await page.getByRole("button", { name: "Recevoir un code" }).click();
  await page.getByLabel("Code à 6 chiffres").fill(await emailCode(email));
  await page.getByRole("button", { name: "Valider le code" }).click();
  await page.waitForURL(/\/bienvenue/);
  await page.getByLabel("Nom complet").fill(name);
  await page.getByLabel("Pays").selectOption("CD");
  await page.getByRole("button", { name: "Enregistrer et ouvrir le studio" }).click();
  await page.waitForURL(/\/app$/);
}

const run = Date.now();
const email = `coordinatrice.${run}@example.org`;
const invited = `analyste.${run}@example.org`;
const ORG = `Labo Kwilu ${run}`;
let page: Page;
let orgId = "";

/** 60 jours de collecte : 6 enquêteurs, durées réalistes, quelques entretiens trop courts. */
function seed(owner: string) {
  orgId = sql(`insert into public.organizations (kind, name, slug, plan) values ('team', '${ORG}', 'kwilu-${run}', 'team') returning id`).split("\n")[0];
  sql(`
    insert into public.organization_members (org_id, user_id, role) values ('${orgId}', '${owner}', 'owner');
    insert into auth.users (id, email, last_sign_in_at)
      select gen_random_uuid(), x.email, now() - x.ago from (values
        ('remi.${run}@example.org', interval '1 day'), ('carine.${run}@example.org', interval '3 days'),
        ('ousmane.${run}@example.org', interval '45 days')) x(email, ago);
    insert into public.organization_members (org_id, user_id, role)
      select '${orgId}', p.id, case when p.email like 'remi.%' then 'researcher' when p.email like 'carine.%' then 'analyst' else 'viewer' end::public.org_role
      from public.profiles p where p.email in ('remi.${run}@example.org', 'carine.${run}@example.org', 'ousmane.${run}@example.org');
    update public.profiles set full_name = initcap(split_part(email, '.', 1)) where email like '%.${run}@example.org' and full_name is null;
  `);
  const project = sql(`insert into public.research_projects (org_id, name) values ('${orgId}', 'Nutrition Kwilu') returning id`).split("\n")[0];
  // Second projet : la collecte ne peut plus deviner lequel ouvrir.
  sql(`insert into public.research_projects (org_id, name) values ('${orgId}', 'Autre étude')`);
  const survey = sql(`insert into public.surveys (org_id, project_id, title, status) values ('${orgId}', '${project}', 'Dépistage des ménages', 'open') returning id`).split("\n")[0];
  const survey2 = sql(`insert into public.surveys (org_id, project_id, title, status, public_enabled, public_token, public_max_submissions)
    values ('${orgId}', '${project}', 'Satisfaction des centres', 'open', true, md5('${run}'), 300) returning id`).split("\n")[0];
  sql(`
    insert into public.field_agents (org_id, project_id, display_name, role, last_seen_at)
      select '${orgId}', '${project}', n, case when n = 'Béatrice' then 'supervisor' else 'enumerator' end::public.field_role, now() - make_interval(days => d)
      from (values ('Aline', 0), ('Béatrice', 0), ('Christophe', 1), ('Dieudonné', 0), ('Esther', 6), ('Fiston', 0)) x(n, d);
    -- Fiches : rythme croissant, week-ends plus calmes ; Fiston fait des entretiens trop courts.
    insert into public.submissions (id, org_id, project_id, survey_id, version, source, agent_id, checksum, payload, answers,
                                    started_at, completed_at, received_at, status)
    select gen_random_uuid(), '${orgId}', '${project}', '${survey}', 1, 'agent', a.id, repeat('c', 64), '{}', '{}',
           t - make_interval(mins => case when a.display_name = 'Fiston' and random() < 0.4 then 3 else 9 + (random() * 8)::int end),
           t, t + interval '5 minutes',
           case when random() < case when a.display_name = 'Fiston' then 0.3 else 0.06 end then 'review' else 'received' end::public.submission_status
    from public.field_agents a
    cross join lateral generate_series(0, 59) day
    cross join lateral generate_series(1, greatest(0, (3 + day / 12 + (random() * 4)::int
               - case when extract(isodow from current_date - day) >= 6 then 3 else 0 end
               - case when a.display_name = 'Esther' and day < 6 then 99 else 0 end))) k
    cross join lateral (select (current_date - day)::timestamptz + interval '8 hours' + make_interval(mins => k * 37) as t) tt
    where a.org_id = '${orgId}' and t < now();
    insert into public.submissions (id, org_id, project_id, survey_id, version, source, checksum, payload, answers, received_at, status)
    select gen_random_uuid(), '${orgId}', '${project}', '${survey2}', 1, 'public', repeat('d', 64), '{}', '{}',
           now() - make_interval(hours => (random() * 24 * 20)::int), 'received'
    from generate_series(1, 120);
    -- Corrections : ouvertes, répondues, validées.
    insert into public.submission_queries (org_id, project_id, survey_id, submission_id, fields, message, agent_id, status,
                                           answered_at, resolved_at, created_at)
    select s.org_id, s.project_id, s.survey_id, s.id, array['poids'], 'Poids à vérifier', s.agent_id,
           (array['open', 'answered', 'accepted', 'accepted'])[1 + (row_number() over () % 4)]::public.query_status,
           case when row_number() over () % 4 <> 0 then s.received_at + interval '20 hours' end,
           case when row_number() over () % 4 >= 2 then s.received_at + interval '30 hours' end,
           s.received_at + interval '1 hour'
    from (select * from public.submissions where org_id = '${orgId}' and status = 'review' order by received_at limit 40) s;
    -- Jours actifs des membres.
    insert into public.user_activity_days (user_id, day)
      select m.user_id, current_date - d from public.organization_members m cross join generate_series(0, 59) d
      where m.org_id = '${orgId}' and m.role in ('owner', 'researcher') and random() < 0.75
      union
      select m.user_id, current_date - d from public.organization_members m cross join generate_series(0, 59) d
      where m.org_id = '${orgId}' and m.role = 'analyst' and random() < 0.35
    on conflict do nothing;
    insert into public.organization_invitations (org_id, email, role) values ('${orgId}', 'consultant.${run}@example.org', 'viewer');
    insert into public.app_events (level, source, code, message, org_id, at)
      select 'error', 'worker', 'ingest.parse_failed', 'Fichier illisible', '${orgId}', now() - make_interval(days => d) from (values (2), (2), (9)) x(d);
    insert into public.processing_jobs (org_id, project_id, kind, status, idempotency_key, queued_at, started_at, finished_at)
      select '${orgId}', '${project}', 'ingest', case when g % 9 = 0 then 'failed' else 'succeeded' end::public.job_status, 'job-${run}-' || g,
             now() - make_interval(hours => g * 7), now() - make_interval(hours => g * 7), now() - make_interval(hours => g * 7) + make_interval(secs => 20 + g % 40)
      from generate_series(1, 150) g;
    -- Sondes de santé toutes les heures sur 30 jours, quelques dégradations.
    insert into public.health_checks (component, status, latency_ms, at)
      select c, case when random() < 0.003 then 'down' when random() < 0.01 then 'degraded' else 'ok' end::public.health_status,
             (20 + random() * 60)::int, now() - make_interval(hours => h)
      from unnest(array['api', 'database', 'storage']) c cross join generate_series(0, 24 * 30) h;
  `);
}

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
});
test.afterAll(async () => {
  await page.close();
});

test("propriétaire : vue d'ensemble, terrain, consommation", async () => {
  await signIn(page, email, "Grace Ilunga");
  seed(sql(`select id from public.profiles where email = '${email}'`));

  await page.goto("/app/organisation");
  await page.getByLabel("Espace", { exact: true }).selectOption({ label: `${ORG} · Propriétaire` });
  await expect(page.getByRole("heading", { name: "Tableau de bord" })).toBeVisible();
  const tabs = page.getByRole("tablist", { name: "Sections du tableau de bord" });
  for (const name of ["Vue d'ensemble", "Terrain", "Équipe", "Consommation", "Réglages", "Rôles et droits"]) {
    await expect(tabs.getByRole("tab", { name: new RegExp(`^${name}`) })).toBeVisible();
  }
  await expect(page.getByRole("region", { name: "Chiffres clés de la collecte" }).getByText("Fiches reçues")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Fiches reçues par jour" })).toBeVisible();
  await expect(page.getByRole("table").getByText("Dépistage des ménages", { exact: true })).toBeVisible();
  await expect(page.locator(".recharts-surface").first()).toBeVisible();
  await page.screenshot({ path: "test-results/dash-org-overview.png", fullPage: true });

  // Survol d'un onglet : ce qu'il contient et ce que compte son chiffre.
  const overview = tabs.getByRole("tab", { name: /^Vue d'ensemble/ });
  const alerts = page.getByRole("region", { name: "Alertes" });
  const count = await alerts.getByRole("button", { name: /^Fermer l'alerte/ }).count();
  expect(count).toBeGreaterThan(1);
  await overview.hover();
  await expect(page.getByRole("tooltip")).toContainText(`Le chiffre ${count} : nombre d'alertes`);
  await tabs.getByRole("tab", { name: /^Budget/ }).hover();
  await expect(page.getByRole("tooltip")).toContainText("L'argent des projets");
  await page.getByRole("button", { name: "Aide : Fiches à vérifier" }).hover();
  await expect(page.getByRole("tooltip").filter({ hasText: "contrôle automatique" })).toBeVisible();

  await page.getByRole("button", { name: "Quitter", exact: true }).hover();
  await expect(page.getByRole("tooltip").filter({ hasText: "Quitter l'organisation" })).toBeVisible();

  // Alertes : fermées une à une ou toutes, le chiffre suit, le choix est gardé.
  await alerts.getByRole("button", { name: /^Fermer l'alerte/ }).first().click();
  await expect(alerts.getByRole("button", { name: /^Fermer l'alerte/ })).toHaveCount(count - 1);
  await expect(overview).toHaveText(`Vue d'ensemble${count - 1}`);
  if (count > 2) await page.getByRole("button", { name: "Tout fermer" }).click();
  else await alerts.getByRole("button", { name: /^Fermer l'alerte/ }).click();
  await expect(alerts).toHaveCount(0);
  await expect(overview).toHaveText("Vue d'ensemble");
  await page.reload();
  await page.getByLabel("Espace", { exact: true }).selectOption({ label: `${ORG} · Propriétaire` });
  await page.getByRole("button", { name: `Réafficher les alertes fermées (${count})` }).click();
  await expect(alerts.getByRole("button", { name: /^Fermer l'alerte/ })).toHaveCount(count);

  // Période : 7 jours → la comparaison suit.
  await page.getByText("7 j", { exact: true }).click();
  await expect(page.getByText("vs 7 j précédents").first()).toBeVisible();
  await page.getByText("30 j", { exact: true }).click();

  // Clavier : flèche droite → onglet suivant.
  await tabs.getByRole("tab", { name: /^Vue d'ensemble/ }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(tabs.getByRole("tab", { name: /^Terrain/ })).toHaveAttribute("aria-selected", "true");
  const agents = page.getByRole("region", { name: "Suivi par agent" });
  await expect(agents.getByText("Fiston")).toBeVisible();
  await expect(agents.getByRole("row").filter({ hasText: "Fiston" }).getByText("Entretiens trop courts")).toBeVisible();
  await expect(agents.getByRole("row").filter({ hasText: "Esther" }).getByText(/Rien depuis/)).toBeVisible();
  await page.screenshot({ path: "test-results/dash-org-field.png", fullPage: true });

  await tabs.getByRole("tab", { name: /^Consommation/ }).click();
  await expect(page.getByText("Fiches reçues ce mois")).toBeVisible();
  await expect(page.getByText(/Fin de mois au rythme actuel/).first()).toBeVisible();
  await page.screenshot({ path: "test-results/dash-org-usage.png", fullPage: true });
});

test("fiches pas encore importées : le lien ouvre l'enquête du bon projet", async () => {
  await page.goto("/app/organisation");
  await page.getByLabel("Espace", { exact: true }).selectOption({ label: `${ORG} · Propriétaire` });
  await page.getByRole("link", { name: /^Satisfaction des centres/ }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/dash-org-import.png" });
  await page.getByRole("link", { name: /^Satisfaction des centres/ }).click();
  await expect(page.getByLabel("Titre de l'enquête")).toHaveValue("Satisfaction des centres");
  await expect(page.getByRole("tab", { name: "Données reçues" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("submission-count")).toHaveText("120");
  // Import : l'enquête quitte la liste « pas encore importées ».
  await page.getByRole("button", { name: "Importer dans un projet" }).click();
  await page.waitForURL(/\/app\/projects\//);
  await page.goto("/app/organisation");
  await page.getByLabel("Espace", { exact: true }).selectOption({ label: `${ORG} · Propriétaire` });
  await expect(page.getByRole("link", { name: /^Dépistage des ménages/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Satisfaction des centres/ })).toHaveCount(0);
  await page.getByRole("link", { name: /^Dépistage des ménages/ }).click();
  await expect(page.getByLabel("Titre de l'enquête")).toHaveValue("Dépistage des ménages");
  // Retour à la liste : le projet de l'enquête, sans le redemander.
  await page.getByRole("link", { name: "Toutes les enquêtes" }).click();
  await expect(page.getByTestId("current-project")).toContainText("Nutrition Kwilu");
  await page.goto("/app/organisation");
  await page.getByLabel("Espace", { exact: true }).selectOption({ label: `${ORG} · Propriétaire` });
});

test("propriétaire : équipe, invitation, changement de rôle", async () => {
  const tabs = page.getByRole("tablist", { name: "Sections du tableau de bord" });
  await tabs.getByRole("tab", { name: /^Équipe/ }).click();
  await expect(page.getByRole("region", { name: "Chiffres clés de l'équipe" }).getByText("Comptes dormants")).toBeVisible();
  // Ousmane ne s'est pas connecté depuis 45 jours : dormant.
  await expect(page.getByRole("row").filter({ hasText: `ousmane.${run}` }).getByText(/il y a 4\d j|jamais/)).toBeVisible();

  await page.getByLabel("Adresse e-mail").fill(invited);
  await page.getByLabel("Rôle", { exact: true }).selectOption({ label: "Analyste" });
  await page.getByRole("button", { name: "Inviter" }).click();
  await expect(page.getByText(`${invited} n'a pas encore de compte : un lien d'inscription lui est envoyé par e-mail`)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Invitations en attente" })).toBeVisible();
  await expect(page.getByText(invited, { exact: true })).toBeVisible();

  await page.getByLabel(`Rôle de carine.${run}@example.org`).selectOption({ label: "Chercheur" });
  await page.getByRole("button", { name: "Changer le rôle" }).click();
  await expect(page.getByText("Rôle modifié.")).toBeVisible();
  expect(sql(`select m.role from public.organization_members m join public.profiles p on p.id = m.user_id where m.org_id = '${orgId}' and p.email = 'carine.${run}@example.org'`)).toBe("researcher");
  await page.screenshot({ path: "test-results/dash-org-team.png", fullPage: true });

  await tabs.getByRole("tab", { name: /^Rôles et droits/ }).click();
  await expect(page.getByText("Votre rôle", { exact: true })).toBeVisible();
  await expect(page.getByText("Retirer le dernier propriétaire (la base le refuse)")).toBeVisible();
});

test("analyste invitée : rejoint l'espace et ne voit que sa part", async ({ browser }) => {
  const other = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await signIn(other, invited, "Nadia Kalala");
  await other.goto("/app/organisation");
  await expect(other.getByText(`${ORG}`).first()).toBeVisible();
  await other.getByRole("button", { name: "Rejoindre" }).click();
  await expect(other.getByText(`Vous avez rejoint ${ORG}.`)).toBeVisible();
  const tabs = other.getByRole("tablist", { name: "Sections du tableau de bord" });
  await expect(tabs.getByRole("tab", { name: /^Vue d'ensemble/ })).toBeVisible();
  await expect(tabs.getByRole("tab", { name: /^Terrain/ })).toHaveCount(0);
  await expect(tabs.getByRole("tab", { name: /^Équipe/ })).toHaveCount(0);
  await expect(other.getByText("Votre rôle : Analyste")).toBeVisible();
  await expect(other.getByRole("table").getByText("Dépistage des ménages", { exact: true })).toBeVisible();
  // Pas de lien vers la collecte : ce rôle ne peut pas l'ouvrir.
  await expect(other.getByRole("heading", { name: "Fiches pas encore importées" })).toBeVisible();
  await expect(other.getByRole("link", { name: /^Satisfaction des centres/ })).toHaveCount(0);
  await other.close();
});

test("nouvelle organisation : nom et logo facultatif dès la création", async () => {
  const name = `Clinique Mbanza ${run}`;
  await page.goto("/app/organisation");
  await page.getByRole("button", { name: "Nouvelle organisation" }).click();
  const form = page.getByRole("form", { name: "Nouvelle organisation" });
  await form.getByLabel("Nom de l'organisation").fill(name);
  await form.getByLabel("Logo (facultatif)").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAIAAABt+uBvAAAA9UlEQVR4nO3bsQ3CAAwAQYJShOFYJbuEUWA4WiZAX2CJFHcDWNbLrZfteF747vrvBc5OoCBQECgIFAQKAgWBgkBBoCBQECgIFAQKAgWBgkBBoCBQECgIFAQKAoV1atB7v0+NmnJ7vH4f4oKCQEGgIFAQKAgUBAoCBYGCQEGgIFAQKAgUBAoCBYGCQEGgIFAQKAgUBAoCBYGCQEGgIFAQKAgUBAoCBYGCQEGgIFAQKAgUBAoCBYGCQEGgIFAQKAgUBAoChbGHupHvtRNyQUGgIFAQKAgUBAoCBYGCQEGgIFAQKAgUBAoCBYGCQEGgIFAQKAgUBAof18cGXS9HphoAAAAASUVORK5CYII=", "base64") });
  await form.getByRole("button", { name: "Créer l'organisation" }).click();
  await expect(page.getByText(`Organisation « ${name} » créée.`)).toBeVisible();
  await expect(page.getByText(name).first()).toBeVisible();
  expect(sql(`select logo_path ~ '^[0-9a-f-]{36}/logo-[0-9]+\\.png$' from public.organizations where name = '${name}'`)).toBe("t");
  await page.getByRole("tab", { name: "Réglages" }).click();
  await expect(page.getByTestId("org-logo").getByRole("img", { name: `Logo de ${name}` })).toBeVisible();
  await expect(page.getByTestId("org-logo").getByRole("button", { name: "Remplacer le logo" })).toBeVisible();
  await expect(page.getByTestId("org-verification").getByRole("button", { name: "Demander la vérification" })).toBeVisible();
});

test("console /admin : signaux d'or, croissance, équipe Moko", async () => {
  sql(`insert into public.platform_admins (user_id, role) select id, 'superadmin' from public.profiles where email = '${email}'`);
  await page.goto("/admin");
  await page.getByRole("button", { name: "Commencer" }).click();
  const secret = (await page.getByTestId("totp-secret").textContent())!.trim();
  await page.getByLabel("Code à 6 chiffres").fill(totp(secret));
  await page.getByRole("button", { name: "Valider" }).click();
  await expect(page.getByRole("heading", { name: "Console de la plateforme" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Signaux d'or" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Disponibilité face à l'objectif/ })).toBeVisible();
  await expect(page.getByText("Budget d'erreur restant").first()).toBeVisible();
  await page.screenshot({ path: "test-results/dash-admin-health.png", fullPage: true });

  const tabs = page.getByRole("tablist", { name: "Sections de la console" });
  await tabs.getByRole("tab", { name: /^Croissance/ }).click();
  await expect(page.getByRole("heading", { name: "Rétention par cohorte hebdomadaire" })).toBeVisible();
  await page.screenshot({ path: "test-results/dash-admin-growth.png", fullPage: true });

  await tabs.getByRole("tab", { name: /^Organisations/ }).click();
  await page.getByLabel("Rechercher une organisation").fill(ORG);
  await expect(page.getByRole("region", { name: /Organisations \(1\)/ }).getByText(ORG)).toBeVisible();

  await tabs.getByRole("tab", { name: /^Équipe Moko/ }).click();
  await expect(page.getByText(email).first()).toBeVisible();
  await page.getByLabel("Adresse e-mail du compte").fill(`remi.${run}@example.org`);
  await page.getByRole("button", { name: "Donner l'accès" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Donner l'accès" }).click();
  await expect(page.getByText("Accès enregistré.")).toBeVisible();
  expect(sql(`select a.role from public.platform_admins a join public.profiles p on p.id = a.user_id where p.email = 'remi.${run}@example.org'`)).toBe("observer");
});
