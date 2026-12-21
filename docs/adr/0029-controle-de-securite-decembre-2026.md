# 0029 — Contrôle de sécurité et de charge (décembre 2026)

- **Statut** : Proposé
- **Date** : 2026-12-21
- **Décideurs** : équipe DataClira

## Contexte

Contrôle demandé : usage normal et anormal, fort pic de trafic, attaques extérieures et
intérieures. Tout a été joué contre la base **locale** (`scripts/supabase-native/`) et un
serveur Next local, jamais contre la production : un pic ou une attaque simulée sur
clera_prod aurait gêné les utilisateurs réels.

## Ce qui a été testé

- **Attaque extérieure, par le réseau** : les 61 tables et 140 fonctions exposées par l'API,
  en lecture, modification et suppression, plus les 7 buckets privés (liste et
  téléchargement). Quatre profils : visiteur avec la clé publique, session anonyme,
  compte d'une autre organisation, membre « lecteur » et « analyste » de l'organisation
  visée.
- **Attaque intérieure** : 16 tentatives d'élévation de droits (lecteur → propriétaire,
  admin → propriétaire, retrait du propriétaire, invitation d'un propriétaire, console de
  la plateforme, réglages du site, demande de vérification, enquête ouverte au public,
  ticket rattaché à une autre organisation…).
- **Force brute** : codes d'accès des téléphones, codes de connexion par e-mail.
- **Application web** : en-têtes de sécurité, relais Kobo/ODK (origine, adresses
  internes), routes sans session, redirections après connexion, XSS (impression des
  rapports, liens saisis par les utilisateurs), injection de formules dans les exports.
- **Charge** : 15 s par cible, 10 connexions (usage normal) puis 200 (pic), sur trois pages
  et trois appels de l'API.

## Résultats

- Aucune donnée d'une autre organisation lisible, modifiable ou supprimable ; aucun
  fichier privé listé ni téléchargé ; les 16 élévations de droits refusées par la base.
- **Faille 1 (moyenne) — redirection ouverte après connexion** : un lien
  `/login?next=/<tabulation>/site-pirate` renvoyait vers un autre site après la saisie du
  code (le navigateur retire la tabulation : `//site-pirate`). Corrigé : `safeNext` lit le
  chemin comme le navigateur et refuse toute autre origine.
- **Faille 2 (moyenne) — déni de service de la connexion des téléphones** : au-delà de
  500 échecs en 15 minutes sur toute la plateforme, plus aucun enquêteur ne pouvait se
  connecter ; une soixantaine de sessions anonymes suffisaient. Corrigé (migration
  `20270102090000_field_access_ip_limit`) : 8 échecs par session et 30 par adresse IP
  (`cf-connecting-ip`, posée par le proxy de Supabase), plus de plafond global.
- **Charge** : usage normal sans erreur (pages ~9 ms, API 3 à 8 ms en médiane) ; au pic,
  le service tient (pages ~120 à 170 ms, API 90 à 220 ms en médiane), avec environ 1 %
  d'erreurs de connexion sur les pages au premier passage et aucune au second.

## Points restants (non corrigés dans le code)

- **Limites d'Auth en production** : la base locale n'applique pas les limites de
  `supabase/config.toml` (40 sessions anonymes de suite acceptées, 40 mauvais codes
  e-mail sans blocage). À vérifier dans le tableau de bord Supabase de clera_prod
  (Authentication → Rate limits). Le CAPTCHA (hCaptcha) est activé en production depuis le
  21/12/2026 : clé de site `NEXT_PUBLIC_HCAPTCHA_SITE_KEY` sur Vercel, clé secrète dans
  Supabase (Authentication → Attack Protection).
- **Limites de débit des routes Next en mémoire** : chaque instance Vercel a son
  compteur ; contre une attaque répartie, compter sur la protection de Vercel (pare-feu,
  « Attack Challenge Mode »).
- **Lien public d'enquête** : n'importe qui peut remplir jusqu'au plafond choisi par le
  chercheur ; c'est le principe du lien public (plafond et date de fin réglables).
- **Bucket `datasets`** sans liste de types de fichiers : bucket privé, fichiers servis
  depuis le domaine de Supabase et non celui de l'application ; à restreindre quand les
  formats des travaux serveur seront arrêtés.

## Tests

- `lib/auth/onboarding.test.ts` (redirections) ;
- pgTAP `27_field_access_ip_limit.test.sql` (8 tests : 560 échecs répartis sans blocage
  global, enquêtrice légitime connectée, limites par session et par adresse) ;
- scripts de sonde et de charge gardés hors du dépôt (base locale seulement).
