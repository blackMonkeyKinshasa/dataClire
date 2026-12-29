# DataClira — sécurité

## 1. Modèle de menace (résumé)

| Menace | Impact | Contre-mesure principale |
| --- | --- | --- |
| Un membre de l'organisation A lit les données de B | Critique | RLS + `org_id` partout + préfixes Storage + tests pgTAP |
| Fuite de la clé secrète (`sb_secret_…`, rôle `service_role`) | Critique | Workers, et Vercel **production** seulement (variable « sensible ») pour `/api/health` ; jamais côté navigateur ; rotation documentée |
| Données de santé envoyées à un LLM | Critique | `ai_policy` par organisation, sensibilité par dataset, masquage |
| Fichier piégé (XLSX, CSV) | Élevé | Parsing dans un worker isolé, limites taille/lignes/colonnes, pas d'évaluation de formules |
| Injection via le DSL | Élevé | Opérations validées par JSON Schema ; aucune exécution de code ; `derive.expr` = grammaire bornée |
| Injection de prompt via les données | Moyen | Données présentées comme données ; l'IA n'a aucun outil d'écriture |
| Abus de ressources | Moyen | Quotas par organisation, limites de débit par utilisateur |
| Secrets Kobo/ODK | Élevé | Chiffrés (`bytea`), colonne non lisible par `authenticated` (existant à conserver) |

## 2. Isolation multi-tenant

1. **Base** : RLS sur toutes les tables, fonction unique `has_org_role`
   ([DATABASE §4](DATABASE.md#4-rls)).
2. **Storage** : chemins `org/{org_id}/…` + politique Storage ; URL signées ≤ 15 min.
3. **API** : JWT Supabase vérifié (signature, `aud`, expiration) ; requêtes exécutées
   avec les claims de l'utilisateur ([ADR 0002](adr/0002-rls-source-unique-autorisation.md)).
4. **Workers** : `service_role`, mais chaque tâche porte `org_id` + `requested_by`
   vérifiés à la mise en file ; chaque lecture/écriture filtre sur `org_id` ;
   chemins Storage construits par une seule fonction qui exige `org_id`.

### Tests obligatoires (CI bloquante)

- `supabase/tests/*.sql` (pgTAP) : pour chaque table × chaque rôle, A ne lit / n'écrit
  jamais chez B ; un `viewer` ne peut rien modifier ; `audit_logs` non modifiable.
- Tests d'intégration API : jeton de A sur une ressource de B → 404 (pas 403, pour ne pas
  révéler l'existence).
- Test worker : une tâche dont `org_id` ne correspond pas au dataset échoue.

## 3. Secrets

- Jamais dans le dépôt, les logs, les messages d'erreur ni les réponses API.
  `.env*` ignoré (sauf `.env.example`, sans valeur).
- Vercel : `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, URL de l'API ;
  en **production seulement**, variables « sensibles » `SUPABASE_SECRET_KEY` et `CRON_SECRET`,
  lues par la seule route `/api/health` (décision du 14/12/2026).
- Google : bouton officiel (Google Identity Services, `signInWithIdToken` avec nonce
  SHA-256) si `NEXT_PUBLIC_GOOGLE_CLIENT_ID` est défini (ID client public, type
  « Application Web ») ; la CSP n'ouvre alors que `https://accounts.google.com/gsi/`.
  `Cross-Origin-Opener-Policy: same-origin-allow-popups` vaut pour tout le site : limité à
  `/login`, il serait ignoré après un lien interne et la fenêtre Google resterait blanche.
  Sans lui : redirection OAuth de Supabase. Laisser « Skip nonce check » désactivé.
- hCaptcha **désactivé depuis le 28/12/2026** (Supabase et site). Pour le rallumer : Attack Protection
  dans Supabase **et** `NEXT_PUBLIC_HCAPTCHA_ENABLED=true` dans Vercel, puis redéployer. À faire avant
  une large ouverture au public.
- hCaptcha : clé de site publique `NEXT_PUBLIC_HCAPTCHA_SITE_KEY` (Vercel) ; la clé
  secrète n'existe que dans Supabase (Attack Protection), qui vérifie le jeton. La CSP
  n'autorise `hcaptcha.com` que si la clé de site est définie.
- Workers : `SUPABASE_SECRET_KEY`, `CREDENTIALS_ENCRYPTION_KEY`, clés LLM — dans le
  gestionnaire de secrets de l'hébergeur ; rotation au moins annuelle et à chaque départ.
- Chiffrement des identifiants Kobo/ODK : AES-256-GCM, clé versionnée (`key_id` dans le
  blob) pour permettre la rotation sans tout déchiffrer en une fois.
- Journaux structurés avec liste blanche de champs ; filtre de masquage
  (`token`, `password`, `authorization`, `key`) avant envoi à Sentry.

## 4. Données personnelles et sensibles

- Niveau `sensitivity` par dataset ; `restricted` ⇒ aucun envoi LLM, exports réservés aux
  `owner`/`admin`, téléchargement journalisé.
- `sensitive_fields` par source (existant `champs_sensibles`) : masqués dans aperçus IA et
  journaux.
- Droit à l'effacement : `profiles.deleted_at` + tâche de purge (données, versions,
  exports) avec preuve dans `audit_logs` (sans contenu).
- Mode local-first ([ADR 0003](adr/0003-local-first-conserve.md)) : recommandé pour les
  données soumises à un accord interdisant l'hébergement externe.

## 5. Application web

- En-têtes de sécurité et CSP déjà définis dans `next.config.ts` : à étendre au domaine
  de l'API.
- Aucune clé serveur (`SUPABASE_SECRET_KEY`) dans un Client Component ni dans une variable
  `NEXT_PUBLIC_*` ; sur Vercel, uniquement en production et pour `/api/health`.
- Clés API Supabase au nouveau format seulement (`sb_publishable_…`, `sb_secret_…`) ; les
  anciennes clés JWT `anon` / `service_role` sont à désactiver dans le tableau de bord.
- Dépendances : `npm audit` et `pip-audit` en CI ; Dependabot hebdomadaire.
- SheetJS installé depuis le CDN officiel (`package.json`) : version épinglée, à
  vérifier à chaque mise à jour.

## 6. Audit

`audit_logs` append-only : connexions aux sources, imports, approbations, retours arrière,
exports, changements de rôle, changements de politique IA, téléchargements de données
`restricted`. Rétention : durée de vie de l'organisation + 1 an (à valider juridiquement).

## 7. Contrôles réalisés

- **21/12/2026** — [ADR 0029](adr/0029-controle-de-securite-decembre-2026.md) : attaques
  extérieures et intérieures, force brute, charge normale et en pic, sur base locale.
  Deux failles corrigées (redirection ouverte après connexion ; blocage global de la
  connexion des téléphones). hCaptcha activé en production le même jour ; reste à
  vérifier les limites d'Auth.
