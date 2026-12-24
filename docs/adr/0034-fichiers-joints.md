# 0034 — Questions à fichier joint : photo, signature, dessin, son, vidéo, fichier

- **Statut** : Proposé
- **Date** : 2026-12-24
- **Décideurs** : équipe DataClira

## Contexte

ODK et KoboToolbox proposent des questions qui recueillent un fichier pendant l'enquête :
`image` (photo prise ou choisie dans la galerie), `image` avec l'apparence `signature`
(consentement éclairé signé au doigt), `draw` (dessin) ou `annotate` (on entoure quelque
chose sur une photo), `audio`, `video` et `file`. Nos questionnaires XLSForm importés
perdaient ces questions, et rien ne permettait de joindre la photo d'une carte de
vaccination ou la signature de l'enquêté.

Contraintes : le téléphone travaille hors réseau ; une fiche ne doit jamais attendre un
fichier lourd ; un fichier est une donnée personnelle (visage, signature, voix) qui ne
doit être lu que par l'équipe du projet ; rien ne doit permettre de déposer un fichier
dangereux (page HTML, SVG avec script) ni d'écraser celui d'un autre.

## Décision

1. **Sept types de question** (`lib/collect/form.ts`, `MEDIA_RULES`) :

   | Type | Formats | Taille max |
   | --- | --- | --- |
   | `photo` (appareil photo ou galerie) | JPEG (réduit sur le téléphone, 1 600 px) | 5 Mo |
   | `signature` (au doigt) | PNG | 1 Mo |
   | `drawing` (dessin libre) | PNG | 2 Mo |
   | `annotate` (photo puis dessin dessus) | JPEG | 5 Mo |
   | `audio` (micro du navigateur, ou fichier son) | webm, ogg, m4a, mp3, aac, wav, amr, 3gp | 20 Mo |
   | `video` (caméra ou galerie) | mp4, webm, mov, 3gp | 50 Mo |
   | `file` | pdf, jpg, png, txt, csv, doc(x), xls(x), odt, ods | 20 Mo |

   Ni SVG ni HTML : ce sont des documents qui peuvent exécuter du code.

2. **La réponse est le nom du fichier** : `{uuid}.{extension}`, tiré au hasard sur le
   téléphone. Il est couvert par l'empreinte de la fiche (renvoi sans doublon, ADR 0030).
   Un fichier corrigé porte un nouveau nom : un fichier reçu n'est jamais remplacé.

3. **Téléphone** : le fichier est écrit dans IndexedDB (magasin `media`, base v3)
   **avant** que son nom n'entre dans la réponse. Il part **après l'accusé de la fiche**,
   un par un ; une coupure réseau ne fait que retarder l'envoi (« N fichier(s) joint(s)
   à envoyer » sur l'écran d'accueil, nouvel essai au prochain « Envoyer »). Une fiche
   dont un fichier n'est pas reçu ne peut pas être effacée du téléphone. Un fichier
   remplacé avant l'envoi est effacé. Saisie : boutons natifs (`capture`) pour photo,
   vidéo et son ; zone de dessin au doigt (pointeurs, traits en coordonnées relatives,
   « Annuler le trait », « Tout effacer ») pour signature, dessin et photo annotée ;
   enregistreur du micro (MediaRecorder, 64 kbit/s) avec repli sur l'enregistreur du
   téléphone.

4. **Cloud** (`20270107090000_survey_media.sql`) : bucket **privé** `survey-media`,
   50 Mio, types MIME listés, chemin `{enquête}/{fiche}/{fichier}`. Règle
   `can_access_survey_media(name, mode)` :
   - dépôt : la personne de terrain qui a envoyé la fiche, si la fiche reçue désigne
     ce fichier pour une **question à fichier** dont le type admet cette extension
     (`media_extension_allowed`), dans la version du questionnaire de la fiche — un nom
     glissé dans une réponse texte est refusé ;
   - lecture : qui lit les fiches du projet (analyste et plus) et la personne de terrain
     pour ses fiches ; adresses signées de 10 minutes, demandées en une fois par page ;
   - suppression : chercheurs du projet ; aucune mise à jour.

5. **Serveur local** : `POST /api/collect/field/media` (jeton de l'enquêteur ; fiche de
   cet enquêteur qui désigne le fichier ; taille du type) écrit
   `media/{enquête}/{fiche}/{fichier}` dans le dossier des données, sans jamais
   remplacer ; `GET /api/collect/admin/surveys/{id}/media/{fiche}/{fichier}` le sert au
   superviseur avec le type de la question, `nosniff` et `CSP: sandbox`.

6. **Chercheur** : vignette dans la liste des fiches (images), visionneuse (image, son,
   vidéo), téléchargement. À l'import dans un projet, la colonne garde le nom du fichier.

7. **XLSForm / Kobo** : `image` (et l'apparence `signature`, `draw`, `annotate`), `audio`,
   `video`, `file` sont importés ; `background-audio` reste ignoré.

## Conséquences

- La sauvegarde JSON du téléphone ne contient pas les fichiers (trop lourds) : ils
  restent sur le téléphone tant qu'ils ne sont pas reçus.
- Une correction demandée à distance sur une question à fichier se fait en rouvrant la
  fiche depuis « Envoyées » (le formulaire de correction ne remplace pas de fichier).
- Les fichiers d'une fiche supprimée restent dans le bucket jusqu'à leur suppression par
  un chercheur ; une purge automatique pourra suivre.
- L'émulation locale du stockage (`scripts/supabase-native/gateway.mjs`) sert aussi les
  adresses signées par lot, comme Supabase ; le stub pgTAP a l'index unique
  `bucketid_objname`.
- Tests : `lib/collect/form.test.ts`, `import-questions.test.ts`, pgTAP fichier 32,
  e2e `collect.spec.ts` (photo de la galerie et signature, mode local) et
  `survey-media-local-stack.spec.ts` (photo hors ligne et PDF, mode cloud).
