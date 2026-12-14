# Reprise du travail dans le cloud

État au 14 décembre 2026, rédigé pour reprendre le travail sur une autre machine
(session Claude Code dans le cloud ou poste plus puissant). **Le dépôt GitHub est
public** : aucune valeur secrète ne doit y entrer (voir « Secrets » plus bas).

## Façon de travailler

- Répondre en français.
- **Pour l'instant (décision du 14/12/2026)** : pas de pull request, les mises à jour
  partent directement sur `main` après les tests. Le système « une branche par lot +
  pull request vers `main`, fusion en squash » reprendra plus tard.
- Avant de fusionner : `npm test`, `npx tsc --noEmit`, `npx eslint`, et les tests
  Playwright des écrans touchés (la suite complète pour un changement transversal).
- Pour tout code d'interface (HTML, CSS, JS côté client) : passer d'abord par la skill
  **modern-web-guidance** (`.claude/skills/`), et citer les guides suivis dans la PR.
- Pour tout ce qui touche Supabase ou Postgres : skills **supabase** et
  **supabase-postgres-best-practices**.

## Déjà fait (fusionné dans `main`)

| PR | Contenu |
|---|---|
| #2 | Sécurité : relais Kobo/ODK (Origin exigé, limite de débit, adresse vérifiée à la connexion contre le changement de réponse DNS, IPv6 mappées), limite d'essais sans faire confiance à `x-forwarded-for`, code d'installation de la collecte. |
| #3 | Collecte : un enquêteur créé pendant le chargement de la page ne recevait aucune enquête ; synchronisation du téléphone relancée au lieu d'un résultat périmé. |
| #4 | Accessibilité : champs du dictionnaire nommés, boutons de la grille, plus aucun `window.confirm`. |
| #5 | Fenêtres modales sur `<dialog>` natif (`components/ui/modal.tsx`), tiroir mobile compris. |

## En cours

- **`fix/grille-infobulles`** (poussée, PR à ouvrir ou ouverte) : grille de données en
  vrai tableau ARIA, zone focusable, focus rendu après correction ; bulles survolables
  (WCAG 1.4.13). Tests ciblés réussis ; **la suite Playwright complète reste à lancer**
  avant de fusionner.
- **`feat/p1-multi-tenant`** (poussée) : socle Supabase multi-tenant (migrations, RLS,
  stockage, tests pgTAP, ADR 0001 à 0009, CI, retrait de Prisma). Elle part d'un ancien
  `main` : ne pas la fusionner telle quelle (voir « Prochain chantier »).

## Reste de la revue design / accessibilité (lot « finitions »)

Constats vérifiés pendant la revue Modern Web Guidance, pas encore corrigés :

1. Barres de défilement (`app/globals.css`) : contraste du pouce d'environ 1,6:1 (viser
   3:1) ; `.scroll-quiet` invisible sans survol ; rien pour `prefers-contrast` ni
   `forced-colors` ; propriétés standard `scrollbar-color` / `scrollbar-width` d'abord,
   `::-webkit-scrollbar` en repli.
2. `components/theme-toggle.tsx` : utiliser `resolvedTheme` (sans effet quand le thème
   suit le système).
3. `color-scheme` en CSS (`:root` clair, `.dark` sombre) ; `themeColor` de
   `app/collect/layout.tsx` aligné sur `--background`.
4. FAQ (`app/app/faq/page.tsx`) : `<details>` non contrôlé (ouvrir une question referme
   les autres), marqueur Lucide en cyan-700.
5. `components/ui/collapsible.tsx` : garder le contenu monté avec
   `hidden="until-found"` (recherche dans la page).
6. Menu latéral (`components/layout/app-shell.tsx`) : cibles de 40 px et en-têtes de
   groupe d'environ 22 px, à porter à 44 px au doigt ; rotation du chevron sous
   `motion-safe`.
7. `legacy-scan` : 8 tris d'une copie remplaçables par `toSorted()`, une minuterie
   manuelle par `AbortSignal.timeout()` (`lib/collect/client/sync.ts`).
8. Facultatif : glissé au doigt du tiroir mobile (scroll-snap, guide
   « navigation-drawer ») ; `aria-describedby` au lieu de `aria-description` pour les
   bulles.

## Prochain chantier : collecte multi-tenant sur Supabase

Objectif : enquêtes accessibles à tous sans charger Vercel. Principe proposé :

- Les téléphones parlent **directement à Supabase** (supabase-js, RPC par lots).
  Vercel ne sert que des fichiers statiques et le shell PWA (CDN).
- Réception par une fonction `recevoir_fiches(lot)` : empreinte SHA-256 recalculée,
  doublons reconnus. **La liste de problèmes envoyée par le téléphone n'est pas crue**
  (faille encore ouverte dans `supabase/collect.sql`) : la validation
  (`checkSubmission`) est refaite dans le navigateur du chercheur à l'import.
- Questionnaires publiés immuables, donc mis en cache indéfiniment.
- Traitement des données toujours dans le navigateur (moteur local, Workers) ;
  import incrémental des nouvelles fiches.
- Modèle d'organisation : celui de `feat/p1-multi-tenant` (`organizations`,
  `research_projects`, rôles owner / admin / researcher / analyst / viewer), plus des
  rôles terrain au niveau du projet (superviseur, enquêteur). Enquêteur : code d'accès
  échangé contre une session Supabase.

Ordre proposé : ADR 0010 « Collecte multi-tenant », puis migration SQL qui reconstruit
la collecte sur ce modèle (tests pgTAP), puis implémentation Supabase de
`CollectStore`, puis application enquêteur en supabase-js, puis import incrémental,
puis rebase de `feat/p1-multi-tenant` sur `main`.

Conflits connus entre `feat/p1-multi-tenant` et `main` : la branche supprime
`supabase/schema.sql`, `connexions.sql`, Prisma et `public.users`, alors que
`organisations.sql` et `collect.sql` (sur `main`) en dépendent ; deux types
`public.org_role` différents ; deux modèles d'organisation ; fichiers SQL de `main`
non migrés (ignorés par `supabase db reset` et la CI).

**Question ouverte pour l'utilisateur** : « enquêtes disponibles pour tout le monde »
veut-il dire (a) tous les enquêteurs attribués (code ou compte), ou (b) un lien public
que n'importe qui peut remplir ? Le cas (b) demande un anti-robot et une limite par
enquête.

## Mettre en place l'environnement

```bash
npm ci
npx playwright install chromium   # tests de bout en bout
npm test                          # tests unitaires
npx next typegen && npx tsc --noEmit
npm run test:e2e                  # construit puis sert sur le port 3100
```

`e2e/collect.spec.ts` partage un serveur de collecte : pour le répéter, utiliser
`--repeat-each N --workers 1`.

### Secrets

À définir dans les **variables secrètes de l'environnement cloud** (jamais dans un
fichier versionné). Noms seulement, valeurs dans le tableau de bord Supabase :

| Variable | Usage |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | client Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | serveur uniquement, jamais exposée au navigateur |
| `DATABASE_URL`, `DIRECT_URL` | Postgres (seulement tant que Prisma reste sur `main`) |
| `CREDENTIALS_ENCRYPTION_KEY` | chiffrement des identifiants Kobo / ODK |
| `SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_REF` | CLI Supabase (`supabase link`) |
| `COLLECT_SECRET`, `COLLECT_SETUP_CODE` | collecte locale (facultatif) |

Phase actuelle : `NEXT_PUBLIC_AUTH_ENABLED=false`, `NEXT_PUBLIC_SAAS_ENABLED=false`.
Les variables Stripe ne servent pas tant que l'offre SaaS est en pause.

Jamais versionnés (voir `.gitignore`) : `.env*` sauf `.env.example`, `.mcp.json`,
`.claude/settings.local.json`, `supabase/.temp/`, `.collect-data/`, `graphify-out/`.

### Connecteur Supabase pour l'agent

Copier `.mcp.example.json` en `.mcp.json` et remplacer `<PROJECT_REF>` par la
référence du projet. Le connecteur s'authentifie par OAuth : aucun jeton dans le
fichier. Dans une session cloud, le connecteur Supabase de claude.ai doit être
autorisé dans les réglages des connecteurs.

### Skills

Versionnées dans `.claude/skills/` (contenu public) : `modern-web-guidance`,
`supabase`, `supabase-postgres-best-practices`. Versions figées dans
`skills-lock.json`. La skill modern-web-guidance appelle
`npx -y modern-web-guidance@latest …` : il faut un accès réseau.
