# Reprise du travail dans le cloud

État au 14 décembre 2026 (fin de journée), rédigé pour reprendre le travail sur une autre machine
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

## Déjà fait (dans `main`)

| Lot | Contenu |
|---|---|
| 20/12 | **ADR 0024** « Rapports de mission » : le superviseur rédige sur son téléphone un rapport intermédiaire ou final (activités, résultats, difficultés, recommandations ; brouillon gardé, envoi hors réseau) ; le supérieur l'approuve ou demande des compléments, le superviseur complète et renvoie (version + 1) ; export Word / PDF avec la situation financière de la mission. Migration `20261230090000_mission_reports.sql` (appliquée à clera_prod le 20/12), 32 tests pgTAP, e2e dans `e2e/field-missions-local-stack.spec.ts`. |
| 20/12 | **ADR 0025** « Photo du reçu » : le superviseur photographie le reçu de chaque dépense de mission (photo réduite sur le téléphone, envoi différé hors réseau, ajout possible après coup) ; le chercheur voit la vignette avant d'accepter, et la photo rejoint les pièces justificatives de la dépense acceptée. Migration `20261231090000_mission_receipts.sql` (appliquée à clera_prod le 20/12), 24 tests pgTAP, e2e dans `e2e/field-missions-local-stack.spec.ts`. |
| 20/12 | **ADR 0026** « Rapports budgétaires » : deux rapports en plus dans l'onglet Rapports du budget, le budget prévisionnel (postes, sous-totaux, plan de financement) et les apports et utilisations des fonds (relevé à n'importe quelle date : solde d'ouverture, opérations, solde de clôture, filtre par source) ; logo de l'organisation, ou image choisie, en tête du PDF et du Word. Sans migration. Tests dans `lib/budget/finance-report.test.ts` et `e2e/finance-local-stack.spec.ts`. |
| 20/12 | **ADR 0027** « Correcteur orthographique » : correcteur du navigateur dans la langue de l'interface (français ou anglais) sur les zones de texte et les champs texte rédigés ; champs techniques épargnés ; réponses ouvertes des enquêtes soulignées mais jamais remplacées d'office. Sans migration. Tests dans `lib/i18n/spellcheck.test.ts` et `e2e/spellcheck.spec.ts`. |
| 21/12 | **ADR 0028** « Projets par compte » : chaque compte a son propre espace local dans le navigateur (plus de projets d'un autre compte après un changement de compte) ; les projets cloud enregistrent automatiquement tout leur travail (dictionnaire, règles, corrections, journal, rapport) et se rouvrent sur un autre ordinateur ; état de sauvegarde affiché partout (« Enregistré dans le cloud », « En attente d'envoi », « Sur cet appareil seulement »…). Migration `20270101090000_project_workspaces.sql` (appliquée à clera_prod le 21/12), 19 tests pgTAP, e2e dans `e2e/workspaces-local-stack.spec.ts`. |
| 21/12 | **ADR 0029** « Contrôle de sécurité et de charge » : attaques extérieures et intérieures, force brute et charge (10 puis 200 connexions) sur base locale. Aucune fuite entre organisations ; deux failles corrigées : redirection ouverte après connexion (`safeNext`) et blocage global de la connexion des téléphones (limite par adresse IP). Migration `20270102090000_field_access_ip_limit.sql` (appliquée à clera_prod le 21/12/2026, vérifiée : colonne `ip`, index, droits des fonctions), 8 tests pgTAP. hCaptcha activé en production le 21/12/2026 (clé de site sur Vercel, clé secrète dans Supabase). Reste à vérifier : limites d'Auth (Authentication → Rate limits). |
| 21/12 | **ADR 0030** « Quotas et renvoi sans doublon » : quotas facultatifs par superviseur et enquêteur (le superviseur répartit celui de son équipe), fiches au-delà reçues « à vérifier » ; renvoi d'une fiche avec le même identifiant : identique → doublon ignoré, corrigée → révision (ancienne version archivée). Migration `20270103090000_quotas_resubmissions.sql` (appliquée à clera_prod le 21/12/2026, vérifiée : colonnes, RLS de `submission_revisions`, déclencheurs, droits des fonctions), 45 tests pgTAP (fichier 28). |
| 21/12 | **ADR 0031** « Mode grand volume » (chantier 1 du recensement) : synthèse des fiches tenue par la base (`submission_stats`), tableaux de bord, quotas et liste des enquêtes lus dessus ; écran « Données reçues » en pages de 50 filtrées par la base au-delà de 5 000 fiches, import filtré ; signal temps réel regroupé (3 s) ; compression lz4. Mesuré en local avec 1 million de fiches : synthèse 28 ms, tableau de bord 52 ms, page de fiches 10 ms. Migration `20270104090000_high_volume.sql` appliquée à clera_prod le 22/12 (sans elle, le code revient à l'ancien chargement), 36 tests pgTAP (fichier 29). |
| 21/12 | **ADR 0032** « Recensement : zones » (chantier 2) : découpage géographique importé d'un CSV (6 niveaux, chemin de codes), zones confiées aux enquêteurs, zone choisie sur le téléphone et rangée dans la fiche (`_zone`, vérifiée par la base : inconnue ou hors territoire = à vérifier), couverture niveau par niveau tenue par la base avec carte de points, doublons de ménages (position GPS ou réponses clés), filtres zone et échantillon dans la vue grand volume, export CSV ou Parquet d'une zone. Migration `20270105090000_census.sql` appliquée à clera_prod le 22/12 (après 0031 ; sans elle, l'onglet Zones l'indique et le reste marche comme avant), 42 tests pgTAP (fichier 30), e2e `census-local-stack`. |
| 22/12 | **ADR 0033** « Conduite de campagne » (chantier 3) : limite d'envoi par enquêteur (200 fiches par minute, refus HTTP 429 sans rien compter), limite de connexion par adresse IP relevée à 300 échecs en 15 min, envoi étalé sur le téléphone (mise à jour toutes les 1 à 3 min au hasard, nouvel essai progressif quand le serveur est occupé), photos des reçus compressées (400 Ko), synthèse lue sans vérifier le droit ligne à ligne (33 s → 96 ms à 20 M). Guide `docs/CAMPAGNE.md` (dimensionnement, PITR, réplica, vagues, surveillance) et test de charge `scripts/load/write-load.mjs` : 300 fiches/s tenues sur 20 M (p95 35 ms), 2 000 /s sans perte. Migration `20270106090000_campaign.sql` appliquée à clera_prod le 22/12 (après 0032), pgTAP fichier 31. |
| 22/12 | **Imports CSV : encodage reconnu** : un CSV enregistré par Excel en français (Windows-1252) ou en « Texte Unicode » (UTF-16) garde ses accents et apostrophes (`lib/text-encoding.ts`), pour la liste de questions, les données, les correspondances de colonnes, les corrections et les zones. **Tablettes** : application de terrain élargie (48 rem), choix sur deux colonnes quand la place le permet, orientation libre une fois installée ; e2e sur iPad à l'horizontale. |
| 22/12 | **Réponses importées** dans une question à choix unique ou multiples (bouton « Importer des réponses ») : liste collée, fichier TXT / Markdown (puces, listes numérotées, tableaux), ou colonne d'un CSV / Excel d'une enquête précédente avec colonne de codes facultative ; aperçu, doublons retirés, ajout à la suite ou remplacement (`lib/collect/choice-import.ts`, `components/collect/choice-import-panel.tsx`). |
| 24/12 | **Messages d'aide refermables** : chaque encadré d'explication (espace personnel, grande enquête, chiffres des zones) se ferme avec « J'ai compris » et ne revient plus dans ce navigateur ; la FAQ propose « Réafficher les messages d'aide ». Composant commun `components/ui/dismissible-hint.tsx`, à utiliser pour tout nouveau message d'explication (pas pour un état : erreur, retard, élément à corriger). |
| 24/12 | **ADR 0034** « Fichiers joints » : questions photo (appareil photo ou galerie), signature au doigt, dessin, photo annotée, son, vidéo et fichier joint, comme ODK / Kobo (types XLSForm `image` + apparences `signature`, `draw`, `annotate`, `audio`, `video`, `file` importés). Fichier gardé sur le téléphone (IndexedDB v3) et envoyé après l'accusé de la fiche ; bucket privé `survey-media` (dépôt seulement si la fiche reçue le désigne pour une question à fichier du bon type), routes du serveur local ; vignettes, visionneuse et téléchargement côté chercheur. Migration `20270107090000_survey_media.sql` appliquée à clera_prod le 24/12, pgTAP fichier 32. |
| 29/12 | **ADR 0035** « Suivi de patients » : onglet « Suivi » de l'enquête (réglages : rythme, variables suivies ; import Excel/CSV des patients et de leurs visites passées ; tuiles retards ; évolution de la cohorte par mois de suivi ; liste, réaffectation, export ; fiche patient avec courbes). Téléphone : choix du patient ou inscription d'un nouveau patient avant la visite, dernières valeurs rappelées. Colonne `_patient` dans les données. Migration `20270113090000_follow_up.sql` (**appliquée sur clera_prod le 29/12**), 52 tests pgTAP, `e2e/follow-up-local-stack.spec.ts`. |
| 29/12 | **Suivi de patients en pause** (`NEXT_PUBLIC_FOLLOW_UP_ENABLED`, faux par défaut, `lib/collect/follow-up-mode.ts`) : onglet « Suivi », `?vue=suivi`, choix du patient sur le téléphone (pas d'appel à `field_follow_up_surveys` / `field_my_cases`) et fiche FAQ masqués. Base clera_prod et code conservés ; les tests e2e le gardent actif (`playwright.config.ts`). Réactiver : mettre la variable à `true` sur Vercel puis redéployer. |
| 29/12 | **Explications uniformes et masquables** : `DismissibleHint` redessiné (encadré cyan, icône « i », « J'ai compris »), 38 explications de fonctionnalités converties (collecte, équipes, budget, finance, atelier de nettoyage, rapport, publications, FAQ, assistance…). États, avertissements et formats de fichier restent affichés. Règle ajoutée dans `.cursor/rules/ui-ux-anti-ia.mdc`. Tests e2e : bandeau « Projet en cours » lu par `data-testid="current-project"`. |
| 29/12 | **Tarification retirée du site** tant que `NEXT_PUBLIC_SAAS_ENABLED` n'est pas `true` : plus de lien « Tarifs » (menu, pied de page), plus de section « Nos offres » sur l'accueil, `/pricing` renvoie à l'accueil. Code des offres conservé (`components/pricing/`, `lib/saas/offers.ts`). `e2e/pricing.spec.ts` vérifie le retrait ; les tests des offres tournent si l'offre est réactivée. |
| 29/12 | **Moko installable** : manifeste `app/manifest.ts` (ouverture sur `/app`, fenêtre à part, raccourcis Projets / Collecte / application terrain). Bouton « Installer l'application » en bas du menu quand Chrome ou Edge le proposent (ordinateur, Android) ; Safari : « Ajouter au Dock » ou « Sur l'écran d'accueil » (FAQ « Installer Moko comme une application »). L'application terrain `/collect` garde son manifeste et son fonctionnement hors ligne. `e2e/install-app.spec.ts`. |
| 20/12 | **ADR 0023** « Missions de terrain » : l'organisation confie une mission et une enveloppe à un superviseur (onglet « Missions terrain » du budget), lui remet des avances (espèces, mobile money, virement) ; le superviseur déclare ses dépenses sur son téléphone, même hors réseau ; le chercheur les accepte (dépense payée du projet, sur la ligne et la source de la mission) ou les refuse avec un motif ; solde avec reliquat rendu. Notification `budget.mission_expense`. Migration `20261229090000_field_missions.sql` (appliquée à clera_prod le 20/12), 38 tests pgTAP, `e2e/field-missions-local-stack.spec.ts`. |
| 20/12 | **ADR 0022** « Signalements de terrain » : l'enquêteur signale depuis son téléphone (refus, absence, accès, sécurité, questionnaire, matériel ; file d'attente hors réseau) ; le superviseur voit sur son téléphone les signalements de son équipe et les demandes de correction sur ses fiches (sans les valeurs), les marque vus ou réglés avec une réponse ; onglet « Signalements » de l'enquête et notification pour les chercheurs. Cartes lisibles partout : règle `border-color` remise dans `@layer base` (elle écrasait toutes les bordures colorées), cartes plus claires que le fond, champs à 3:1, questions colorées. Migration `20261228090000_field_reports.sql` (appliquée à clera_prod le 20/12), 28 tests pgTAP, `e2e/field-reports-local-stack.spec.ts`. |
| 20/12 | **ADR 0021** « Gestion financière » : onglet Budget refait en Pilotage (indicateurs, alertes avec action recommandée, trésorerie mois par mois, courbe d'exécution), Budget et dépenses (prévisions financées et étalées, dépenses engagées ou payées, approbation au-dessus d'un seuil par un autre administrateur), Financement (bailleurs, échéancier, versements reçus), Planification (dates, plan de trésorerie) et Rapports PDF / Word / Excel (gestion complète, suivi budgétaire, trésorerie, bailleur, journal, portefeuille). Migration `20261227090000_finance_planning.sql` (appliquée à clera_prod le 20/12), 36 tests pgTAP, `e2e/finance-local-stack.spec.ts`. |
| 20/12 | **ADR 0020** « Organisation facultative, invitations » : plus d'organisation imposée (espace personnel par défaut, carte « Vous travaillez seul ») ; invitation par e-mail (`/api/organisations/invitations`) : notification Accepter / Refuser si la personne a un compte, sinon lien d'inscription par e-mail ; refus signalé à l'autrice ; « Quitter » une organisation. Enquêteurs et superviseurs appartiennent à l'organisation, qui choisit le superviseur de chaque enquêteur (appliqué aux enquêtes en cours du superviseur). Migration `20261226090000_org_people_invitations.sql` (**appliquée sur clera_prod le 20/12**), 42 tests pgTAP, `e2e/org-invitations-local-stack.spec.ts`. Prod : modèle d'e-mail « Invite user » à coller depuis `supabase/templates/invite.html`. |
| 20/12 | **ADR 0019** « Équipes par enquête » : plusieurs superviseurs sur une même enquête, chacun avec ses enquêteurs. Carte « Superviseurs de terrain » (code d'accès, pseudonyme `SUP-XXXX`) et onglet « Équipes » de l'enquête (ajouter un superviseur, ajouter ou déplacer un enquêteur, fiches par équipe) ; écran « Mes équipes » sur le téléphone du superviseur (fiches et dernier envoi de son équipe seulement, jamais les réponses) ; colonne `_supervisor` à l'import. Remplace `field_supervisions` (reprise des anciennes lignes). Migration `20261225090000_survey_teams.sql` (**appliquée sur clera_prod le 20/12**), 22 tests pgTAP, `e2e/survey-teams-local-stack.spec.ts`. |
| 20/12 | **ADR 0018** « Notifications, j'aime, partage » : cloche dans le menu et page `/app/notifications` (filtres, réglages par type) alimentées par la base (commentaires, j'aime, nouvelles publications, rôles, arrivées, vérification, assistance, corrections) ; « J'aime », « Enregistrer » (onglet « Enregistrées ») et « Partager » (lien, WhatsApp, LinkedIn, X, Facebook, Telegram, e-mail, aperçu Open Graph) sur les publications. Page FAQ refaite (thèmes avec compteurs, réponses en cartes, étapes numérotées, lien par réponse). Migration `20261223090000_notifications_social.sql` (**appliquée sur clera_prod le 20/12**), 46 tests pgTAP, `e2e/notifications-social-local-stack.spec.ts`. |
| 20/12 | **Notifications en panneau** (addendum ADR 0018) : la cloche déplie un panneau à côté du menu (titre, « Réglages », liste) ; « Réglages » bascule le même panneau sur les cases à cocher. Page `/app/notifications` gardée pour un lien direct. |
| 20/12 | **Budget : pièces justificatives** (addendum ADR 0017) : jusqu'à dix pièces par dépense (PDF, JPEG, PNG, WebP, 10 Mo), jointes à la saisie ou ensuite, ouvertes par URL signée de 5 min ; alerte « Sans justificatif » et colonne dans l'export CSV. La passerelle locale (`scripts/supabase-native/gateway.mjs`) sait maintenant signer des URL. Migration `20261224090000_budget_receipts.sql` (**appliquée sur clera_prod le 20/12**), 20 tests pgTAP, e2e budget étendu. |
| 20/12 | **ADR 0017** « Équipe, assistance, budget, pseudonymes » : droits de chaque membre et changement de rôle en lot (`change_member_roles`) ; page `/app/assistance` (tickets : problème, fonctionnalité, graphique…) et onglet « Assistance » de `/admin` (notes internes, prise en charge) ; onglet « Budget » de `/app/organisation` (prévisions, dépenses, salaires, CSV) ; pseudonymes `ENQ-XXXX` des enquêteurs dans les données importées. Migration `20261222090000_team_support_budget.sql` (**appliquée sur clera_prod le 20/12**), 82 tests pgTAP, `e2e/team-support-budget-local-stack.spec.ts`. |
| 20/12 | **ADR 0016** « Site public » : pied de page (contact, réseaux, liens) réglé dans l'onglet « Site public » de `/admin` ; logo d'organisation (facultatif à la création, exigé pour la vérification, bucket public `org-logos`) ; accueil avec « Créer un compte » / « Se connecter », logos des organisations vérifiées et dernières publications. Migration `20261221090000_site_showcase.sql` (en production le 20/12), 34 tests pgTAP. |
| 19/12 | **ADR 0015** « Tableaux de bord par rôle » (`docs/TABLEAUX-DE-BORD.md`) : `/app/organisation` ouvert à tous les membres (vue d'ensemble, terrain, équipe avec invitations et rôles, consommation avec projection, rôles et droits), console `/admin` à onglets (signaux d'or, budget d'erreur, croissance et cohortes, équipe Moko). Migration `20261220090000_dashboards.sql` (en production le 20/12), 45 tests pgTAP, `e2e/dashboards-local-stack.spec.ts`. Design épuré : plus de dégradé ni de capitales espacées, cartes à 12 px sans ombre, accueil sans grille. |
| #2 | Sécurité : relais Kobo/ODK (Origin exigé, limite de débit, adresse vérifiée à la connexion contre le changement de réponse DNS, IPv6 mappées), limite d'essais sans faire confiance à `x-forwarded-for`, code d'installation de la collecte. |
| #3 | Collecte : un enquêteur créé pendant le chargement de la page ne recevait aucune enquête ; synchronisation du téléphone relancée au lieu d'un résultat périmé. |
| #4 | Accessibilité : champs du dictionnaire nommés, boutons de la grille, plus aucun `window.confirm`. |
| #5 | Fenêtres modales sur `<dialog>` natif (`components/ui/modal.tsx`), tiroir mobile compris. |
| #6 | Préparation de la reprise dans le cloud (skills, `.mcp.example.json`, ce document). |
| #7 | Grille de données en vrai tableau ARIA, bulles survolables (WCAG 1.4.13). |
| `eed71c8` | Finitions de la revue design / accessibilité : barres de défilement, `color-scheme`, thème, FAQ, blocs repliables (`hidden="until-found"`), cibles tactiles de 44 px, `toSorted()`, `AbortSignal.timeout()`. |
| 19/12 | **Rapport : menu « Graphiques » repliable et 14 graphiques** (`lib/engine/report-advanced.ts`, `lib/engine/chart-guide.ts`, `components/workbench/report-advanced-charts.tsx`, `chart-controls.tsx`) : 4 existants (complétude, histogramme, fréquences, tableau croisé) + boîtes à moustaches, barres empilées 100 %, moyennes et IC 95 %, nuage de points (r de Pearson, droite), courbe dans le temps (deux panneaux, jamais deux axes), pyramide des âges, carte des points GPS (arrondi réglable, avertissement de confidentialité), matrice de corrélations, z-scores vs référence OMS, Kaplan-Meier. Chaque graphique : variables choisies par l'utilisateur (identifiants et texte libre exclus), « Utilisation et limites » et bulle « ? », garde-fous (n minimum, types, doublons, lignes écartées, catégories regroupées en « Autres »), tableau des chiffres. Export : natif Word/PPT pour les 4 anciens, image + tableau pour les nouveaux. Tests `lib/engine/report-advanced.test.ts`, `e2e/report-charts.spec.ts`. |
| 19/12 | **Connexion des enquêteurs par QR code** : à la création (ou au renouvellement) d'un code, le chercheur voit aussi un QR code (`…/collect#code=…`) ; le téléphone se connecte en le scannant avec l'appareil photo, ou avec « Scanner un QR code » dans l'application (`components/collect/field/qr-scanner.tsx`, `BarcodeDetector` ou jsQR) ; la saisie du code reste possible. `Permissions-Policy` : `camera=(self)`. Tests : `lib/collect/access-link.test.ts`, lien QR dans `e2e/collect.spec.ts`, scan dans l'application (caméra simulée, `e2e/fake-camera.ts`) dans `e2e/collect-local-stack.spec.ts`. |
| 19/12 | **Import de questions** dans le brouillon d'une enquête : XLSForm (ODK/Kobo), liste CSV/Excel (modèle téléchargeable), fichier de données d'une autre base (une question par colonne), autre questionnaire, dictionnaire d'un projet ; questions modifiables ensuite, avertissements pour ce qui n'est pas repris (`lib/collect/import-questions.ts`, `components/collect/import-questions-dialog.tsx`, `docs/COLLECTE.md`). Tests : `lib/collect/import-questions.test.ts`, `e2e/collect.spec.ts`. Lecture directe depuis KoboToolbox / ODK Central par les connecteurs (`lib/connectors/form-definition.ts`, action `definition` du relais), tests dans `lib/connectors/connectors.test.ts` et `e2e/collect.spec.ts`. |
| 19/12 | **Menu latéral : menu principal repliable** (« MENU » en tête de liste) : replié, il tient sur une rangée d'icônes avec info-bulles, pour laisser la place aux étapes du projet ; état retenu (`components/layout/app-shell.tsx`, `MainMenu`). Test : `e2e/sidebar-insights.spec.ts`. |
| 19/12 | **Typographie alignée sur Geist (Vercel)** : échelle définie une fois dans `app/globals.css` (`@theme`, tailles en rem, interlignes sans unité, approche resserrée sur les titres : 12/16, 14/20, 16/24, 18/28, titres 20/26 → 48/56), graisses ramenées à normal / medium / semibold (plus de bold ni black), `text-wrap: balance` sur h1–h3. |
| 19/12 | **Recherche dans les publications** (`lib/publications/search.ts`) : champ de recherche sur `/publications`, sans accents ni casse, tous les mots dans le titre, le résumé, les auteurs, l'organisation ou la discipline (titre en premier), combinable avec le filtre « organisations vérifiées », nombre de résultats annoncé. Recherche côté navigateur sur les 200 dernières publications chargées : passer à une recherche plein texte Postgres quand le catalogue grossira. Tests : `lib/publications/search.test.ts`, `e2e/org-verification-local-stack.spec.ts`. |
| 19/12 | **Contrôle qualité automatique de la collecte** (`lib/collect/quality.ts`, carton dans « Données reçues ») : cases vides par question (seulement là où elle est posée), valeurs hors bornes et aberrantes (Tukey 3 × IQR), fiches trop rapides, tableau par enquêteur, export CSV et demande de correction directe. 100 000 fiches < 0,5 s. Tests : `lib/collect/quality.test.ts`, `e2e/collect.spec.ts`. |
| 19/12 | **Vérification des organisations** (ADR 0014, migration `20261219090000_organization_verification.sql`) : demande dans Supervision, examen par l'équipe Moko dans `/admin` (motif obligatoire pour un refus ou un retrait), badge « Organisation vérifiée », mention et filtre sur les publications, rappel dans « Publier ». Renommer retire la vérification. Tests : `supabase/tests/database/13_org_verification.test.sql`, `e2e/org-verification-local-stack.spec.ts`. Migration appliquée en production le 19/12. |
| 17/12 (2) | **Téléchargement des rapports réservé aux comptes** (401 `sign_in_required` sans compte ; lecture dans la page toujours possible) et **droit de réponse** : sous un commentaire, conversation entre son auteur et l'auteur de la publication (badge « Auteur »), affichage compact façon réseau social (réponses repliables). Migrations `20261217090000_publication_reports.sql` et `20261217100000_publication_replies.sql` **en production le 17/12** ; `20261217110000_publication_comments_no_anonymous.sql` (sessions anonymes d’enquêteurs exclues des commentaires, signalé par les advisors) en production le 17/12 ; 35 tests pgTAP (fichier 12). **graphify + Obsidian** : skill `.claude/skills/graphify/`, hooks tolérants dans `.claude/settings.json`, `npm run graph` / `npm run graph:obsidian`, voir `docs/GRAPHIFY.md`. |
| 17/12 | **Publications = rapports finaux PDF + commentaires** (révision de l'ADR 0013) : la fenêtre « Publier » demande le rapport PDF (signature vérifiée par le navigateur et le serveur), plus aucun CSV / Excel ni tableau de données publié ; lecteur PDF dans la page (« Ouvrir », « Télécharger (PDF) ») ; commentaires des utilisateurs connectés (suppression par l'auteur, l'éditeur ou un admin, débit limité). Règle des 90 % gardée, complétude déclarée par l'application. Migration `20261217090000_publication_reports.sql` (en production le 17/12), pgTAP 08 + 12 (21 tests), parcours `e2e/publications-local-stack.spec.ts` (7 étapes). |
| 16/12 (5) | **Demandes de correction** (mode cloud) : le chercheur signale des valeurs douteuses d'une fiche, la demande part chez l'enquêteur qui l'a saisie ou chez un autre (indisponibilité) ; correction ou confirmation sur le téléphone, envoyée avec « Envoyer » ; validation, nouvelle demande, réattribution, annulation. Fiche reçue jamais modifiée, corrections validées appliquées par-dessus (aperçu, import). Migration `20261216120000_submission_queries.sql` (en production le 16/12), 46 tests pgTAP, parcours e2e local. |
| 16/12 (4) | Collecte : le téléphone n'envoie que sur « Envoyer » (relecture et correction possibles avant) ; écran chercheur en direct : signal Supabase Realtime sans donnée (`collect:{projet}`, canal privé, RLS sur `realtime.messages`), relecture périodique en secours. Migration `20261216110000_collect_live.sql` (en production le 16/12, partitions `realtime.messages` créées par le service Realtime le 16/12 et signal vérifié), 10 tests pgTAP ; `scripts/pgtap-local/stub.sql` imite `realtime.send` / `realtime.topic`. |
| 16/12 (3) | **Collecte terrain sur Supabase** (comptes cloud) : `/app/collect` ne demande plus ni code d'installation ni mot de passe superviseur ; le chercheur choisit ou crée un projet de recherche, puis enquêtes, questionnaire, publication, enquêteurs (code montré une fois, attributions), fiches reçues et import de sauvegarde passent par Supabase (RLS + fonctions de l'ADR 0010). Mêmes écrans qu'en local : `lib/collect/cloud/admin.ts` sert les chemins de l'API locale, choisi par `components/collect/collect-api.tsx`. Téléphone (`/collect`) : code → session anonyme séparée (`dataclira-field-auth`, hCaptcha si réglé) + `claim_field_access`, questionnaires par `field_assigned_surveys` / `survey_versions`, envoi par `receive_submissions` (texte canonique haché). Sans compte : serveur local inchangé. Parcours `e2e/collect-local-stack.spec.ts`. |
| 16/12 (2) | **Une seule page de connexion** (`/login`, `/signup` y redirige) : email + code ou Google, compte créé à la validation. Après connexion, `profiles.onboarded_at` est lu par l'id : nouveau compte → `/bienvenue` (nom, institution, discipline, téléphone, pays / province / ville pré-remplis côté serveur depuis l'IP, `complete_profile`). Garde dans le studio, retour Google compris. Illustrations SVG maison (`components/brand/illustrations.tsx`), états vides animés (`components/ui/empty-state.tsx`, immobiles si mouvement réduit). Migration `20261216100000_profile_completion.sql` (en production le 16/12), 16 tests pgTAP. |
| 16/12 | Essai sans compte (comptes activés) : **un projet** en plus du projet démo, collecte terrain et supervision réservées aux comptes, projets de l'essai conservés après l'inscription (`lib/auth/account.ts`). Nom / avatar du menu → page Compte ; page Compte sans le bloc logo, pays choisi dans une liste (code ISO, `lib/countries.ts`). Parcours `e2e/trial-local-stack.spec.ts`. |
| 15/12 (4) | **ADR 0013** « Publications » : bouton « Publier » dans l'atelier (interne ou grand public, lecture seule ou lecture et téléchargement), règle des 90 % de cellules remplies recalculée par le serveur, pages `/publications` et `/publications/[id]` (lignes paginées sans cache, rien gardé sur l'appareil), retrait. Liens Publications / Confidentialité / Conditions dans l'en-tête. Migration `20261216090000_publications.sql` (en production le 16/12), 30 tests pgTAP, parcours `e2e/publications-local-stack.spec.ts` (6 étapes). |
| 15/12 (3) | Fusion de `feat/p1-multi-tenant` : ADR 0001-0009, CI GitHub (lint, types, tests, build, pgTAP, Rust), spécification du langage d'opérations et 32 cas de conformité, retrait de Prisma et des anciens fichiers SQL. |
| 15/12 (2) | **ADR 0012** « Comptes et choix cloud / local » : connexion par code e-mail ou Google (agents de terrain : code d'accès), téléphone facultatif, choix cloud ou local à chaque projet (envoi de la version RAW, ouverture sur un autre appareil), écrans `/app/organisation` (propriétaires) et `/admin` (équipe Moko, TOTP), bandeau d'incident, remontée des erreurs du navigateur, sonde `/api/health`, santé et purge planifiées. 235 tests pgTAP ; parcours Playwright `e2e/cloud-local-stack.spec.ts` (8 étapes) contre un Supabase local. |
| 15/12 | **ADR 0011** « Supervision » : espace équipe Moko (santé, erreurs, tâches, organisations ; agrégats seulement, double authentification) et tableau de bord des propriétaires (quotas, activité, collecte, alertes). Migration `20261215090000_monitoring.sql`, 221 tests pgTAP réussis au total. |
| 14/12 | **ADR 0010** « Collecte multi-tenant » (`docs/adr/0010-collecte-multi-tenant.md`) et **schéma complet de la base** (`docs/DATABASE.md`) : 6 migrations dans `supabase/migrations/`, 178 tests pgTAP réussis. |

Reste facultatif de la revue : glissé au doigt du tiroir mobile (scroll-snap, guide
« navigation-drawer ») ; `aria-describedby` au lieu de `aria-description` pour les bulles.

## Schéma de la base (état au 14/12/2026)

- `supabase/migrations/` contient désormais le socle de `feat/p1-multi-tenant` (tenancy,
  stockage, suppression de l'ancien schéma) **plus** :
  - `20261214090000_field_collection.sql` : collecte terrain (ADR 0010) ;
  - `20261214090100_datasets.sql` : datasets, versions, transformations, règles, rapports,
    tâches, exports, import incrémental d'enquête ;
  - `20261214090200_sources_ai_usage.sql` : connexions Kobo/ODK, IA, consommation.
- Deux corrections du socle trouvées par les tests : `remove_member` journalisait après
  avoir retiré le membre (quitter soi-même une organisation échouait) ; un test d'audit
  comptait aussi l'espace personnel.
- `handle_new_user` ne crée plus de profil pour les sessions anonymes (téléphones).
- Tests sans Docker : `bash scripts/pgtap-local/run.sh` (PostgreSQL 16 + pgTAP :
  `apt-get install -y postgresql-16-pgtap`). Référence : CI de `feat/p1-multi-tenant`
  (`supabase start && supabase test db`).
- Production (`clera_prod`) : les 9 migrations sont appliquées (14/12/2026). Réglages Auth
  et variables Vercel restants : voir `docs/DATABASE.md` §6.
- Les anciens fichiers SQL (`schema.sql`, `connexions.sql`, `organisations.sql`,
  `collect.sql`, `supabase/tests/run.sh`) et Prisma sont retirés (ADR 0006).

## Prochain chantier : collecte multi-tenant sur Supabase

Décisions prises (14/12/2026) :

- « Enquêtes disponibles pour tout le monde » = **les deux** : enquêteurs attribués (code
  d'accès échangé contre une session Supabase anonyme) par défaut, et **lien public** en
  option par enquête (captcha, plafond obligatoire, 20 fiches / heure / session).
- Les téléphones parlent directement à Supabase ; Vercel ne sert que le statique et la PWA.
- La liste de problèmes envoyée par le téléphone n'est plus crue (`client_issues`,
  indicatif) ; `checkSubmission` est refait dans le navigateur du chercheur à l'import.
- Le serveur local (`FileStore`) reste comme mode « données sensibles / sans internet » ;
  pas d'implémentation Supabase de `CollectStore` (elle ferait passer les téléphones par
  Vercel) : une interface de transport côté navigateur, deux implémentations.

Étapes suivantes :

1. ~~Intégrer `feat/p1-multi-tenant`~~ : fusionnée dans `main` le 15/12 (ADR 0001-0009,
   CI, spécification du pipeline v1 + `cmam_status` / `formula`, retrait de Prisma).
   Migrations de `main` gardées. CI : CLI Supabase 2.122.1 (la 2.20.12 refuse Postgres 17).
2. ~~Client Supabase de collecte~~ : fait le 16/12 (`lib/collect/client/cloud.ts`).
3. ~~Écran chercheur~~ : fait le 16/12 (`lib/collect/cloud/admin.ts`). Reste : réglage du
   lien public à l'écran (`set_survey_public_access`), superviseurs de terrain.
   Limite connue : une fiche réimportée depuis une sauvegarde arrive sans enquêteur
   (`source = member`), `receive_submissions` ne permettant pas de l'attribuer.
4. Import incrémental (`submissions.seq`, `survey_imports`) avec contrôle refait.
5. Page publique `/r/{token}` (captcha Turnstile).
6. ~~Supervision (ADR 0011)~~ : fait (`/admin`, `/app/organisation`, `/api/health`,
   pg_cron, `report_client_event`). Reste : graphique de `platform_timeseries`, gestion
   des membres de l'équipe Moko à l'écran (`platform_set_admin` en SQL pour l'instant).
7. Synchroniser le travail de nettoyage des projets cloud (transformations, ADR 0005) :
   aujourd'hui seule la version RAW part dans le cloud.

## Supabase local sans Docker (`scripts/supabase-native/`)

Les images Docker de Supabase ne passent pas le proxy de l'environnement cloud. Pile
équivalente en binaires : PostgreSQL 16, GoTrue (Auth), PostgREST, Mailpit (e-mails) et une
passerelle Node (`gateway.mjs`, port 54321) qui imite Kong et un Storage minimal (les
droits passent par PostgREST avec le jeton de la personne : RLS s'applique).

```bash
bash scripts/supabase-native/start.sh      # base neuve + toutes les migrations
cp .supabase-native/env.local .env.local   # jamais versionné ; ajouter CRON_SECRET=…
npm run dev
# codes de connexion : http://127.0.0.1:54324 (Mailpit)
E2E_SUPABASE_LOCAL=1 E2E_PORT=3000 npx playwright test e2e/cloud-local-stack.spec.ts --trace off
bash scripts/supabase-native/stop.sh
```

Supprimer `.env.local` avant la suite Playwright habituelle (elle teste le mode local sans
compte). Limites : pas de pg_cron ni de Google en local (la migration saute pg_cron avec un
avis) ; le premier membre de l'équipe Moko s'ajoute en SQL :
`insert into public.platform_admins (user_id, role) values ('<uuid>', 'superadmin');`.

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
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | client Supabase |
| `SUPABASE_SECRET_KEY` (`sb_secret_…`) | serveur uniquement, jamais exposée au navigateur |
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
