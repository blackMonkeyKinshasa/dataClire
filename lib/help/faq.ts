import { getLocale } from "@/lib/i18n";
import { isFollowUpEnabled } from "@/lib/collect/follow-up-mode";

/**
 * FAQ « Comment faire… » : une recette par besoin, avec le chemin exact dans
 * l'interface (onglet → bloc → bouton). Les intitulés reprennent ceux de l'écran ;
 * si un libellé change dans l'application, le changer ici aussi.
 */
export type FaqCategory = "import" | "variables" | "cleaning" | "nutrition" | "report" | "export" | "interface";

type Localized = { q: string; steps: string[]; tip?: string };
type FaqSource = { id: string; category: FaqCategory; keywords: string; fr: Localized; en: Localized };
export type FaqEntry = { id: string; category: FaqCategory; keywords: string } & Localized;

export const FAQ_CATEGORIES: Record<FaqCategory, { fr: string; en: string }> = {
  import: { fr: "Importer et fusionner", en: "Import and merge" },
  variables: { fr: "Variables et colonnes", en: "Variables and columns" },
  cleaning: { fr: "Nettoyer et corriger", en: "Clean and fix" },
  nutrition: { fr: "Malnutrition (OMS / CMAM)", en: "Malnutrition (WHO / CMAM)" },
  report: { fr: "Rapport", en: "Report" },
  export: { fr: "Exporter et scripts", en: "Export and scripts" },
  interface: { fr: "Affichage et compte", en: "Display and account" },
};

const SOURCES: FaqSource[] = [
  // ——— Importer et fusionner
  {
    id: "import-file",
    category: "import",
    keywords: "importer fichier csv excel xlsx charger nouveau projet",
    fr: {
      q: "Importer un fichier CSV ou Excel",
      steps: [
        "Menu de gauche → « Nouveau projet ».",
        "Choisissez le type de recherche, puis « Fichier (CSV, Excel) » et déposez votre fichier.",
        "L'application devine le dictionnaire (types, rôles, unités) et ajoute les contrôles adaptés ; tout se corrige ensuite.",
      ],
      tip: "Rien ne quitte votre ordinateur : le fichier est lu dans le navigateur.",
    },
    en: {
      q: "Import a CSV or Excel file",
      steps: [
        "Left menu → “New project”.",
        "Pick the research type, then “File (CSV, Excel)” and drop your file.",
        "The app guesses the dictionary (types, roles, units) and adds the matching checks; you can change everything afterwards.",
      ],
      tip: "Nothing leaves your computer: the file is read in the browser.",
    },
  },
  {
    id: "patient-follow-up",
    category: "import",
    keywords: "suivi patient patients cohorte longitudinal visite visites diabète infirmière retard évolution courbe dossier",
    fr: {
      q: "Suivre des patients dans le temps (visites répétées)",
      steps: [
        "Collecte terrain → ouvrez l'enquête de visite → onglet « Suivi ».",
        "« Réglages du suivi » : cochez « Suivi de patients activé », indiquez le rythme (ex. 30 jours) et les variables suivies (glycémie, poids…).",
        "« Importer les patients et leurs visites passées » : déposez votre fichier Excel ou CSV (colonne « code » obligatoire), vérifiez l'aperçu, puis importez.",
        "Sur la tablette, l'infirmière touche « Nouvelle fiche », choisit le patient (ou « Inscrire un nouveau patient ») et voit ses dernières valeurs.",
        "Dans l'onglet « Suivi » : patients en retard, évolution de la cohorte, fiche de chaque patient avec ses courbes.",
      ],
      tip: "Réimporter le même fichier met à jour sans doublon. Une visite d'un patient inconnu ou clos est reçue « à vérifier », jamais perdue.",
    },
    en: {
      q: "Follow patients over time (repeated visits)",
      steps: [
        "Field collection → open the visit survey → “Follow-up” tab.",
        "“Follow-up settings”: tick “Patient follow-up enabled”, set the interval (e.g. 30 days) and the tracked variables (blood sugar, weight…).",
        "“Import patients and their past visits”: drop your Excel or CSV file (“code” column required), check the preview, then import.",
        "On the tablet, the nurse taps “New record”, picks the patient (or “Enrol a new patient”) and sees the latest values.",
        "In the “Follow-up” tab: overdue patients, cohort progress, each patient's record with curves.",
      ],
      tip: "Re-importing the same file updates without duplicates. A visit for an unknown or closed patient is received “to review”, never lost.",
    },
  },
  {
    id: "install-app",
    category: "interface",
    keywords: "installer application ordinateur bureau pc mac windows téléphone tablette icône dock appli télécharger",
    fr: {
      q: "Installer Moko comme une application (ordinateur, tablette, téléphone)",
      steps: [
        "Ordinateur, Chrome ou Edge : bouton « Installer l'application » en bas du menu de gauche, ou icône d'installation au bout de la barre d'adresse.",
        "Mac, Safari : menu Fichier → « Ajouter au Dock ».",
        "Android : menu ⋮ de Chrome → « Installer l'application ». iPhone, iPad : bouton Partager de Safari → « Sur l'écran d'accueil ».",
        "Moko s'ouvre ensuite dans sa propre fenêtre, depuis le bureau, la barre des tâches ou l'écran d'accueil.",
      ],
      tip: "Les enquêteurs installent l'application terrain depuis l'adresse …/collect : elle fonctionne sans réseau.",
    },
    en: {
      q: "Install Moko as an app (computer, tablet, phone)",
      steps: [
        "Computer, Chrome or Edge: “Install the app” button at the bottom of the left menu, or the install icon at the end of the address bar.",
        "Mac, Safari: File menu → “Add to Dock”.",
        "Android: Chrome ⋮ menu → “Install app”. iPhone, iPad: Safari Share button → “Add to Home Screen”.",
        "Moko then opens in its own window, from the desktop, taskbar or home screen.",
      ],
      tip: "Enumerators install the field app from the …/collect address: it works offline.",
    },
  },
  {
    id: "field-collection",
    category: "import",
    keywords: "collecte terrain enquete enqueteur telephone mobile hors ligne pwa questionnaire kobo odk code acces synchroniser sauvegarde",
    fr: {
      q: "Collecter les données sur le terrain avec les téléphones des enquêteurs",
      steps: [
        "Menu « Collecte terrain » : créez l'organisation (mot de passe superviseur), puis une enquête.",
        "Construisez le questionnaire (une question = une variable : type, bornes, réponses, conditions d'affichage), puis « Publier ».",
        "Ajoutez chaque enquêteur : un code d'accès s'affiche UNE fois, remettez-le en main propre.",
        "Sur le téléphone, ouvrez l'adresse indiquée (…/collect), saisissez le code et ajoutez l'application à l'écran d'accueil.",
        "Les fiches se saisissent même sans réseau et partent toutes seules au retour du réseau. Dans l'enquête, onglet « Données reçues », puis « Importer dans un projet ».",
      ],
      tip: "Une fiche reste sur le téléphone tant que le serveur n'a pas confirmé sa réception. En cas de panne, l'enquêteur appuie sur « Sauvegarder » et vous l'importez depuis « Collecte terrain ».",
    },
    en: {
      q: "Collect data in the field with enumerators' phones",
      steps: [
        "“Field collection” menu: create the organisation (supervisor password), then a survey.",
        "Build the questionnaire (one question = one variable: type, bounds, choices, display conditions), then “Publish”.",
        "Add each enumerator: an access code is shown ONCE, hand it over in person.",
        "On the phone, open the address shown (…/collect), enter the code and add the app to the home screen.",
        "Records are entered even without network and are sent automatically when it comes back. In the survey, “Received data” tab, then “Import into a project”.",
      ],
      tip: "A record stays on the phone until the server confirms it. If something fails, the enumerator taps “Back up” and you import it from “Field collection”.",
    },
  },
  {
    id: "field-media",
    category: "import",
    keywords: "photo image signature consentement dessin annoter audio son enregistrement video fichier joint pdf galerie appareil camera kobo odk",
    fr: {
      q: "Demander une photo, une signature, un enregistrement ou un fichier pendant l'enquête",
      steps: [
        "Questionnaire de l'enquête → type de question, groupe « Fichiers joints » : photo, signature au doigt, dessin, photo annotée, enregistrement sonore, vidéo ou fichier joint.",
        "Sur le téléphone : « Prendre une photo » ou « Choisir dans la galerie » ; la signature et le dessin se font au doigt dans le cadre, puis « Valider ».",
        "Après « Envoyer », la fiche part d'abord, ses fichiers ensuite ; sans réseau, ils attendent sur le téléphone (« fichier(s) joint(s) à envoyer »).",
        "Onglet « Données reçues » : vignette de chaque fichier ; touchez-la pour l'ouvrir ou le télécharger.",
      ],
      tip: "Un questionnaire XLSForm (ODK, Kobo) garde ses questions image (signature, draw, annotate), audio, video et file. Les fichiers ne sont visibles que de l'équipe du projet.",
    },
    en: {
      q: "Ask for a photo, a signature, a recording or a file during the survey",
      steps: [
        "Survey questionnaire → question type, “Attached files” group: photo, finger signature, drawing, annotated photo, sound recording, video or attached file.",
        "On the phone: “Take a photo” or “Pick from the gallery”; signature and drawing are made with the finger inside the frame, then “Confirm”.",
        "After “Send”, the record goes first and its files next; without network they wait on the phone (“attached file(s) to send”).",
        "“Received data” tab: a thumbnail for each file; tap it to open or download.",
      ],
      tip: "An XLSForm questionnaire (ODK, Kobo) keeps its image (signature, draw, annotate), audio, video and file questions. Files are only visible to the project team.",
    },
  },
  {
    id: "edit-project",
    category: "import",
    keywords: "renommer modifier nom projet type recherche discipline objectif changer",
    fr: {
      q: "Renommer un projet ou changer son type de recherche",
      steps: [
        "Dans le projet, cliquez « Modifier » à côté du nom (ou l'icône crayon sur la carte du projet dans « Projets »).",
        "Changez le nom, le type de recherche, la discipline ou l'objectif, puis « Enregistrer ».",
        "Le nouveau type change les moteurs recommandés (onglet Règles) et la lecture des graphiques du rapport.",
      ],
      tip: "Vos données, le dictionnaire et les règles déjà en place ne bougent pas ; chaque changement est noté dans l'audit.",
    },
    en: {
      q: "Rename a project or change its type of research",
      steps: [
        "In the project, click “Edit” next to the name (or the pencil icon on the project card in “Projects”).",
        "Change the name, type of research, field or objective, then “Save”.",
        "The new type changes the recommended engines (Rules tab) and the reading of report charts.",
      ],
      tip: "Your data, codebook and existing rules stay as they are; every change is recorded in the audit.",
    },
  },
  {
    id: "import-kobo",
    category: "import",
    keywords: "kobo kobotoolbox odk central formulaire api jeton serveur",
    fr: {
      q: "Importer directement depuis KoboToolbox ou ODK Central",
      steps: [
        "« Nouveau projet » → onglet KoboToolbox ou ODK Central.",
        "Choisissez le serveur (ou « Autre serveur (adresse personnalisée) »), entrez le jeton d'API (Kobo) ou l'e-mail et le mot de passe (ODK), puis « Se connecter ».",
        "Choisissez le « Formulaire à importer » : les réponses arrivent comme un fichier importé.",
      ],
    },
    en: {
      q: "Import straight from KoboToolbox or ODK Central",
      steps: [
        "“New project” → KoboToolbox or ODK Central tab.",
        "Pick the server (or “Other server (custom address)”), enter the API token (Kobo) or the e-mail and password (ODK), then “Connect”.",
        "Pick the “Form to import”: the submissions arrive like an imported file.",
      ],
    },
  },
  {
    id: "merge-base",
    category: "import",
    keywords: "fusionner joindre deux tables bases fichiers merge jointure cle identifiant ajouter colonnes",
    fr: {
      q: "Fusionner deux tables (ajouter les colonnes d'une autre base)",
      steps: [
        "Onglet « Dictionnaire » → bloc « Fusionner une autre base ».",
        "« Choisir la base à fusionner (CSV ou Excel) ».",
        "Choisissez la « Clé dans vos données » et la « Clé dans la base ajoutée » (souvent l'identifiant de l'enfant).",
        "Décidez quoi faire des « Lignes sans correspondance » (les garder ou les retirer) et des colonnes présentes des deux côtés (compléter les vides, remplacer, ou garder les deux avec « _2 »).",
        "Cochez les « Colonnes à apporter », puis validez.",
        "Ensuite, pour ne garder qu'une colonne quand deux disent la même chose (ex. poids et poids_2) : voir « Réunir deux colonnes en une ».",
      ],
    },
    en: {
      q: "Merge two tables (add the columns of another dataset)",
      steps: [
        "“Dictionary” tab → “Merge another dataset” block.",
        "“Choose the dataset to merge (CSV or Excel)”.",
        "Pick the “Key in your data” and the “Key in the added dataset” (often the child identifier).",
        "Decide what to do with “Rows without a match” (keep or remove them) and with columns present on both sides (fill blanks, replace, or keep both with “_2”).",
        "Tick the “Columns to bring”, then confirm.",
        "Then, to keep a single column when two say the same thing (e.g. weight and weight_2): see “Combine two columns into one”.",
      ],
    },
  },
  {
    id: "change-source",
    category: "import",
    keywords: "recharger remplacer source nouvelle version fichier sources",
    fr: {
      q: "Recharger une nouvelle version du fichier",
      steps: [
        "Projet créé depuis KoboToolbox ou ODK : onglet « Sources » → « Synchroniser maintenant ». Tout votre travail est gardé.",
        "Projet créé depuis un fichier : « Importer un autre jeu » crée un nouveau projet ; les règles et corrections de l'ancien n'y sont pas reprises.",
      ],
      tip: "Pour garder une trace du nettoyage d'un fichier à l'autre, téléchargez le script R / Python / Stata (onglet « Traducteur code ») et relancez-le sur le nouveau fichier.",
    },
    en: {
      q: "Reload a new version of the file",
      steps: [
        "Project created from KoboToolbox or ODK: “Sources” tab → “Sync now”. All your work is kept.",
        "Project created from a file: “Import another dataset” creates a new project; the old one's rules and corrections are not carried over.",
      ],
      tip: "To repeat the cleaning on a new file, download the R / Python / Stata script (“Code translator” tab) and run it on the new file.",
    },
  },
  {
    id: "sync-kobo",
    category: "import",
    keywords: "synchroniser synchronisation automatique kobo kobotoolbox odk central nouvelles réponses mise à jour sync",
    fr: {
      q: "Synchroniser automatiquement avec KoboToolbox ou ODK",
      steps: [
        "Créez le projet depuis « Nouveau projet » → KoboToolbox ou ODK Central, et laissez cochée « Garder l'accès sur cet ordinateur, chiffré ».",
        "Onglet « Sources » → bloc « Synchronisation » → « Synchroniser maintenant » récupère les nouvelles réponses.",
        "Cochez « Synchroniser automatiquement toutes les » et choisissez 5, 15, 30 ou 60 minutes.",
        "Gardés à chaque synchronisation : dictionnaire, règles, corrections de la Matrice (rattachées à l'identifiant de la soumission), transformations et rapport. Les nouvelles colonnes du formulaire sont ajoutées au dictionnaire.",
      ],
      tip: "La synchronisation automatique tourne tant que le projet est ouvert dans le navigateur. Un projet fusionné avec un autre fichier ne peut pas être synchronisé.",
    },
    en: {
      q: "Sync automatically with KoboToolbox or ODK",
      steps: [
        "Create the project from “New project” → KoboToolbox or ODK Central, and leave “Keep the access on this computer, encrypted” ticked.",
        "“Sources” tab → “Sync” block → “Sync now” fetches the new responses.",
        "Tick “Sync automatically every” and pick 5, 15, 30 or 60 minutes.",
        "Kept at every sync: dictionary, rules, Data grid corrections (tied to the submission ID), transforms and report. New form columns are added to the dictionary.",
      ],
      tip: "Automatic sync runs while the project is open in the browser. A project merged with another file cannot be synced.",
    },
  },
  {
    id: "token-security",
    category: "import",
    keywords: "jeton token api clé mot de passe sécurité chiffré chiffrement oublier effacer",
    fr: {
      q: "Où est gardé mon jeton Kobo / mot de passe ODK ?",
      steps: [
        "Sur cet ordinateur seulement, chiffré (AES-256) avec une clé créée par le navigateur et impossible à extraire.",
        "Il n'est jamais mis dans le projet, ni dans les exports, ni dans les sauvegardes.",
        "Pour l'effacer : onglet « Sources » → « Oublier le jeton ». Pour le remplacer : « Changer ».",
      ],
      tip: "Toute personne qui utilise cette session de l'ordinateur peut lancer une synchronisation. Sur un ordinateur partagé, décochez « Se souvenir » ou utilisez « Oublier le jeton ».",
    },
    en: {
      q: "Where is my Kobo token / ODK password kept?",
      steps: [
        "On this computer only, encrypted (AES-256) with a key created by the browser that cannot be extracted.",
        "It is never put in the project, the exports or the backups.",
        "To erase it: “Sources” tab → “Forget the token”. To replace it: “Change”.",
      ],
      tip: "Anyone using this computer session can start a sync. On a shared computer, untick “Remember” or use “Forget the token”.",
    },
  },

  // ——— Variables et colonnes
  {
    id: "combine",
    category: "variables",
    keywords: "fusionner reunir combiner deux variables colonnes en une coalesce poids poids_2 doublon colonne",
    fr: {
      q: "Réunir deux colonnes en une (ex. poids et poids_2)",
      steps: [
        "Onglet « Dictionnaire » → bloc « Réunir des colonnes en une ».",
        "Cochez les colonnes dans l'ordre de priorité : pour chaque ligne, la première valeur remplie est gardée.",
        "Donnez un nom à la nouvelle colonne ; l'aperçu indique les lignes remplies, vides et en conflit.",
        "Option « Supprimer ensuite les colonnes d'origine » : l'application vous montre d'abord ce qui sera retiré et attend votre accord.",
      ],
      tip: "Autre méthode, avec une formule : Moteur de règles → Variables de suivi → Formule libre, par ex. coalesce(poids_kg, poids_2), puis « Ajouter la variable ».",
    },
    en: {
      q: "Combine two columns into one (e.g. weight and weight_2)",
      steps: [
        "“Dictionary” tab → “Combine columns into one” block.",
        "Tick the columns in order of priority: for each row, the first filled value is kept.",
        "Name the new column; the preview shows filled, empty and conflicting rows.",
        "Option “Then delete the original columns”: the app first shows what will be removed and waits for your approval.",
      ],
      tip: "Other way, with a formula: Rules engine → Follow-up variables → Free formula, e.g. coalesce(weight_kg, weight_2), then “Add the variable”.",
    },
  },
  {
    id: "delete-variable",
    category: "variables",
    keywords: "supprimer effacer retirer variable colonne poubelle",
    fr: {
      q: "Supprimer une variable",
      steps: [
        "Onglet « Dictionnaire » → icône corbeille au bout de la ligne de la variable.",
        "Une fenêtre liste ce qui part avec elle (règles, variables calculées, corrections, blocs du rapport). Confirmez ou annulez.",
      ],
      tip: "Votre fichier d'origine n'est jamais modifié. Pour seulement la cacher de l'export, décochez-la dans la colonne « Export » (voir plus bas).",
    },
    en: {
      q: "Delete a variable",
      steps: [
        "“Dictionary” tab → bin icon at the end of the variable's row.",
        "A window lists what goes with it (rules, computed variables, corrections, report blocks). Confirm or cancel.",
      ],
      tip: "Your original file is never changed. To only hide it from the export, untick it in the “Export” column (see below).",
    },
  },
  {
    id: "export-columns",
    category: "variables",
    keywords: "choisir colonnes rapport export base propre garder cacher masquer decocher",
    fr: {
      q: "Choisir les colonnes gardées dans la base propre et le rapport",
      steps: [
        "Onglet « Dictionnaire » → première colonne « Export ».",
        "Décochez les variables à laisser de côté (« tout » / « aucune » pour aller vite).",
        "Le CSV, l'Excel, les scripts R / Python / Stata / SPSS et le rapport ne montrent plus que les colonnes cochées.",
      ],
      tip: "Les variables décochées restent utilisables par les règles : elles sont seulement absentes des sorties.",
    },
    en: {
      q: "Choose the columns kept in the clean dataset and the report",
      steps: [
        "“Dictionary” tab → first column “Export”.",
        "Untick the variables to leave out (“all” / “none” to go fast).",
        "The CSV, Excel, R / Python / Stata / SPSS scripts and the report now show only the ticked columns.",
      ],
      tip: "Unticked variables can still be used by rules: they are only left out of the outputs.",
    },
  },
  {
    id: "regroup",
    category: "variables",
    keywords: "regrouper recoder modalites reponses feminin f femme harmoniser categories orthographe",
    fr: {
      q: "Regrouper des réponses (« Feminin », « F », « femme » → « Féminin »)",
      steps: [
        "Onglet « Dictionnaire » → bloc « Regrouper des réponses ».",
        "Choisissez la variable : l'application propose déjà les réponses qui ne diffèrent que par les accents, les majuscules ou les espaces.",
        "Cochez les réponses à regrouper, écrivez la « Réponse finale », puis « Regrouper ».",
        "Chaque regroupement s'annule avec sa croix.",
      ],
    },
    en: {
      q: "Group answers (“Feminin”, “F”, “woman” → “Female”)",
      steps: [
        "“Dictionary” tab → “Regroup answers” block.",
        "Pick the variable: the app already suggests answers that only differ by accents, case or spaces.",
        "Tick the answers to group, type the “Final answer”, then “Regroup”.",
        "Each grouping can be undone with its cross.",
      ],
    },
  },
  {
    id: "rename",
    category: "variables",
    keywords: "renommer nom colonne lot libelle label",
    fr: {
      q: "Renommer des colonnes ou changer leur libellé",
      steps: [
        "Onglet « Dictionnaire » : modifiez le libellé directement dans la ligne.",
        "Pour changer le nom technique de plusieurs colonnes à la fois : bloc « Renommer les colonnes en lot ».",
      ],
    },
    en: {
      q: "Rename columns or change their label",
      steps: [
        "“Dictionary” tab: edit the label directly in the row.",
        "To change the technical name of several columns at once: “Rename columns in bulk” block.",
      ],
    },
  },
  {
    id: "formula",
    category: "variables",
    keywords: "formule calculer nouvelle variable calculee imc age tranche classe",
    fr: {
      q: "Créer une variable calculée (formule, tranches d'âge…)",
      steps: [
        "Onglet « Moteur de règles » → bloc « Variables de suivi ».",
        "Choisissez le calcul (Formule libre, Trancher, Écart entre deux dates…), donnez un nom, puis « Ajouter la variable ».",
        "« Exemples et fonctions » sous la formule montre ce qui est possible.",
      ],
    },
    en: {
      q: "Create a computed variable (formula, age groups…)",
      steps: [
        "“Rules engine” tab → “Follow-up variables” block.",
        "Pick the calculation (Free formula, Cut into classes, Gap between two dates…), give a name, then “Add the variable”.",
        "“Examples and functions” under the formula shows what is possible.",
      ],
    },
  },

  // ——— Nettoyer et corriger
  {
    id: "units",
    category: "cleaning",
    keywords: "unite convertir grammes kg g metre cm mm transformer colonne diviser multiplier arrondir toutes valeurs",
    fr: {
      q: "Convertir toute une colonne (ex. des poids en grammes → kg)",
      steps: [
        "Onglet « Dictionnaire » → bloc « Transformer une colonne (unités, calcul) ».",
        "Si l'application repère des unités suspectes (poids > 100, taille < 3, PB < 30), un bouton « Corriger » le fait en un clic.",
        "Sinon : choisissez la colonne, l'opération (grammes → kg, mètres → cm, années → mois… ou « Autre calcul… »).",
        "« Sur quelles valeurs ? » : toutes, ou seulement au-dessus / en dessous d'un seuil (ex. au-dessus de 100 pour les poids en grammes).",
        "L'aperçu dit combien de valeurs changent ; cliquez « Transformer ». Les z-scores et les contrôles sont recalculés.",
      ],
      tip: "Rien à préparer en CSV. Le fichier d'origine ne change pas ; la croix annule la transformation, et elle est écrite dans les scripts R, Python, Stata et SPSS.",
    },
    en: {
      q: "Convert a whole column (e.g. weights in grams → kg)",
      steps: [
        "“Dictionary” tab → “Transform a column (units, calculation)” block.",
        "If the app spots suspicious units (weight > 100, height < 3, MUAC < 30), a “Fix” button does it in one click.",
        "Otherwise: pick the column and the operation (grams → kg, metres → cm, years → months… or “Other calculation…”).",
        "“On which values?”: all, or only above / below a threshold (e.g. above 100 for weights in grams).",
        "The preview says how many values change; click “Transform”. Z-scores and checks are recomputed.",
      ],
      tip: "No CSV to prepare. The original file does not change; the cross undoes the transform, and it is written into the R, Python, Stata and SPSS scripts.",
    },
  },
  {
    id: "triage",
    category: "cleaning",
    keywords: "anomalies que faire trier corriger exclure manquant ordre methode strategie",
    fr: {
      q: "Que faire des anomalies : corriger, exclure ou mettre en manquant ?",
      steps: [
        "Critère d'exclusion de votre protocole (consentement refusé, âge hors 6–59 mois, enfant non identifiable) → « Exclure ces lignes ».",
        "Erreur d'unité qui touche beaucoup de lignes (poids en grammes, taille en mm, âge en années) → Dictionnaire → « Transformer une colonne ».",
        "Erreur de saisie isolée dont vous connaissez la bonne valeur → cliquez la case dans la Matrice et corrigez.",
        "Valeur aberrante sans bonne valeur connue (z-score hors plage OMS, taille impossible) → « Mettre en manquant » : l'enfant reste, seule la valeur est vidée.",
        "Faites-le dans cet ordre : exclusions, unités, corrections, puis manquants. Beaucoup de z-scores aberrants disparaissent dès que la taille ou le poids est corrigé.",
      ],
      tip: "Tout reste réversible et tracé (Audit trail, scripts).",
    },
    en: {
      q: "What to do with issues: fix, exclude or set to missing?",
      steps: [
        "Exclusion criterion of your protocol (consent refused, age outside 6–59 months, child not identifiable) → “Exclude these rows”.",
        "Unit error on many rows (weight in grams, height in mm, age in years) → Dictionary → “Transform a column”.",
        "Single typing error whose right value you know → click the cell in the Data grid and fix it.",
        "Implausible value with no known right value (z-score outside the WHO range, impossible height) → “Set to missing”: the child stays, only the value is emptied.",
        "Do it in this order: exclusions, units, fixes, then missing values. Many implausible z-scores disappear as soon as height or weight is fixed.",
      ],
      tip: "Everything stays reversible and traced (Audit trail, scripts).",
    },
  },
  {
    id: "treat-type",
    category: "cleaning",
    keywords: "types d anomalies exclure ces lignes mettre en manquant bouton matrice traiter type",
    fr: {
      q: "Traiter tout un type d'anomalie d'un clic",
      steps: [
        "Onglet « Matrice » → liste « Types d'anomalies » : cliquez sur un type (ex. « Âge hors population cible… »).",
        "Un cadre indique la règle qui le produit et combien de lignes elle touche.",
        "Cliquez « Exclure ces lignes », « Mettre en manquant » ou « Supprimer les doublons » selon le cas.",
        "Le message de confirmation propose « Annuler ». Plus tard, le choix se change dans Moteur de règles (menu « Action » de la règle).",
      ],
      tip: "Le choix vaut pour toute la règle : « Âge hors population cible » traite ensemble les âges 4, 60, 71…",
    },
    en: {
      q: "Handle a whole issue type in one click",
      steps: [
        "“Data grid” tab → “Issue types” list: click a type (e.g. “Age outside the target population…”).",
        "A box shows the rule that produces it and how many rows it affects.",
        "Click “Exclude these rows”, “Set to missing” or “Remove duplicates” as appropriate.",
        "The confirmation message offers “Undo”. Later, the choice can be changed in the Rules engine (the rule's “Action” menu).",
      ],
      tip: "The choice applies to the whole rule: “Age outside the target population” handles ages 4, 60, 71… together.",
    },
  },
  {
    id: "exclusion",
    category: "cleaning",
    keywords: "critere exclusion consentement age 6 59 mois hors cible exclure lignes protocole diagramme flux",
    fr: {
      q: "Appliquer les critères d'exclusion (consentement, âge hors 6–59 mois)",
      steps: [
        "Matrice → « Types d'anomalies » → cliquez le type (ex. « Conformité du consentement éclairé ») → « Exclure ces lignes ».",
        "Ou : Moteur de règles → la règle → menu « Action » → « Exclure la ligne ».",
        "La bande des indicateurs affiche « N exclue(s) par les règles » ; l'export « CSV traité » ne contient plus ces lignes.",
      ],
      tip: "Vérifiez d'abord les âges 1 à 5 : s'ils sont saisis en années (2 = 2 ans), convertissez-les au lieu d'exclure.",
    },
    en: {
      q: "Apply the exclusion criteria (consent, age outside 6–59 months)",
      steps: [
        "Data grid → “Issue types” → click the type (e.g. informed consent) → “Exclude these rows”.",
        "Or: Rules engine → the rule → “Action” menu → “Exclude the row”.",
        "The indicator strip shows “N excluded by the rules”; the “Treated CSV” export no longer holds those rows.",
      ],
      tip: "First check ages 1 to 5: if they were entered in years (2 = 2 years), convert them instead of excluding.",
    },
  },
  {
    id: "excluded-count",
    category: "cleaning",
    keywords: "combien exclues diagramme flux flowchart effectifs article lignes retirees",
    fr: {
      q: "Combien de lignes ont été exclues, et pourquoi (diagramme de flux) ?",
      steps: [
        "La bande des indicateurs, en haut du projet, donne le total « exclue(s) par les règles ».",
        "Moteur de règles : chaque règle réglée sur « Exclure la ligne » est un critère, dans l'ordre où il s'applique.",
        "Audit trail : chaque changement d'action est daté. Les scripts R / Python / Stata / SPSS refont les mêmes exclusions.",
      ],
      tip: "Pour compter un critère seul, remettez temporairement les autres sur « Signaler » : le total se recalcule tout de suite.",
    },
    en: {
      q: "How many rows were excluded, and why (flow chart)?",
      steps: [
        "The indicator strip at the top of the project gives the total “excluded by the rules”.",
        "Rules engine: each rule set to “Exclude the row” is a criterion, in the order it applies.",
        "Audit trail: every action change is dated. The R / Python / Stata / SPSS scripts redo the same exclusions.",
      ],
      tip: "To count one criterion alone, temporarily set the others back to “Flag”: the total updates at once.",
    },
  },
  {
    id: "edit-cell",
    category: "cleaning",
    keywords: "modifier valeur matrice crayon case cellule que se passe t il corriger saisie",
    fr: {
      q: "Que se passe-t-il quand je modifie une valeur dans la Matrice ?",
      steps: [
        "La valeur est enregistrée comme une correction (ligne n° + variable + nouvelle valeur) ; votre fichier d'origine ne change pas.",
        "Le nettoyage repart : z-scores recalculés, contrôles revérifiés ; l'anomalie disparaît si la valeur est plausible.",
        "La correction apparaît dans Moteur de règles → « Corrections ligne par ligne » (corbeille pour l'annuler) et dans l'Audit trail.",
      ],
      tip: "Corrigez la mesure (poids, taille, âge), pas le z-score : les z-scores calculés par l'application sont recalculés et écraseraient la saisie.",
    },
    en: {
      q: "What happens when I edit a value in the Data grid?",
      steps: [
        "The value is saved as a correction (row number + variable + new value); your original file does not change.",
        "Cleaning re-runs: z-scores recomputed, checks re-run; the issue disappears if the value is plausible.",
        "The correction shows in Rules engine → “Row-by-row corrections” (bin to undo it) and in the Audit trail.",
      ],
      tip: "Fix the measure (weight, height, age), not the z-score: z-scores computed by the app are recomputed and would overwrite your entry.",
    },
  },
  {
    id: "age-years",
    category: "nutrition",
    keywords: "age annees mois saisi en annees 2 ans 24 mois convertir age_mois",
    fr: {
      q: "Des âges saisis en années au lieu de mois (2 au lieu de 24)",
      steps: [
        "Matrice : filtrez sur la colonne d'âge et regardez taille et poids des âges 1 à 5. Environ 85 cm et 12 kg pour « 2 » : ce sont des années.",
        "Dictionnaire → « Transformer une colonne » → colonne de l'âge → « années → mois (× 12) » → « Seulement les valeurs en dessous de » 6.",
        "Les vrais nourrissons de moins de 6 mois (mesures de bébé) s'excluent ensuite avec « Âge hors population cible ».",
      ],
    },
    en: {
      q: "Ages entered in years instead of months (2 instead of 24)",
      steps: [
        "Data grid: filter on the age column and look at height and weight of ages 1 to 5. About 85 cm and 12 kg for “2”: those are years.",
        "Dictionary → “Transform a column” → age column → “years → months (× 12)” → “Only values below” 6.",
        "Real infants under 6 months (baby measures) are then excluded with “Age outside the target population”.",
      ],
    },
  },
  {
    id: "height-mm",
    category: "nutrition",
    keywords: "taille mm millimetres 778 implausible longueur convertir cm",
    fr: {
      q: "Des tailles en millimètres (778 au lieu de 77,8 cm)",
      steps: [
        "Dictionnaire → « Transformer une colonne » → colonne de taille → « mm → cm (÷ 10) » → « Seulement les valeurs au-dessus de » 300.",
        "Le HAZ, le WHZ et le BMIZ de ces enfants se recalculent : les « hors plage OMS » qui en venaient disparaissent.",
        "Les tailles impossibles dans toute unité (ex. 20) : corrigez-les depuis le questionnaire, sinon « Mettre en manquant ».",
      ],
    },
    en: {
      q: "Heights in millimetres (778 instead of 77.8 cm)",
      steps: [
        "Dictionary → “Transform a column” → height column → “mm → cm (÷ 10)” → “Only values above” 300.",
        "These children's HAZ, WHZ and BMIZ are recomputed: the “outside the WHO range” issues they caused disappear.",
        "Heights impossible in any unit (e.g. 20): fix them from the questionnaire, otherwise “Set to missing”.",
      ],
    },
  },
  {
    id: "who-flags",
    category: "nutrition",
    keywords: "z-score hors plage oms flag smart aberrant haz waz whz bmiz acaz manquant",
    fr: {
      q: "Que faire des z-scores « hors plage OMS » ?",
      steps: [
        "Cherchez d'abord la cause : souvent une taille, un poids ou un âge mal saisi. Corrigez la mesure, le z-score suit.",
        "Pour ceux qui restent : pratique OMS / SMART → mettre le z-score en manquant et garder l'enfant. Matrice → cliquez le type « … hors plage OMS » → « Mettre en manquant ».",
        "Plages utilisées : HAZ [-6 ; 6], WAZ [-6 ; 5], WHZ, BMIZ et ACAZ [-5 ; 5].",
      ],
    },
    en: {
      q: "What to do with z-scores “outside the WHO range”?",
      steps: [
        "First look for the cause: often a mistyped height, weight or age. Fix the measure and the z-score follows.",
        "For those left: WHO / SMART practice → set the z-score to missing and keep the child. Data grid → click the “… outside the WHO range” type → “Set to missing”.",
        "Ranges used: HAZ [-6; 6], WAZ [-6; 5], WHZ, BMIZ and ACAZ [-5; 5].",
      ],
    },
  },
  {
    id: "missing-id",
    category: "cleaning",
    keywords: "identifiant manquant child_id champ obligatoire vide",
    fr: {
      q: "Un identifiant d'enfant manquant (« Champ obligatoire »)",
      steps: [
        "Si vous pouvez le retrouver (questionnaire, autre colonne) : cliquez la case vide dans la Matrice et saisissez-le.",
        "Sinon, pour un suivi (plusieurs visites par enfant), la ligne ne peut pas être reliée : Matrice → le type « Champ obligatoire » → « Exclure ces lignes ».",
      ],
    },
    en: {
      q: "A missing child identifier (“Required field”)",
      steps: [
        "If you can find it (questionnaire, another column): click the empty cell in the Data grid and type it.",
        "Otherwise, for a follow-up study (several visits per child), the row cannot be linked: Data grid → the “Required field” type → “Exclude these rows”.",
      ],
    },
  },
  {
    id: "treated-vs-compliant",
    category: "export",
    keywords: "csv traite conforme difference lignes sans anomalie export choisir",
    fr: {
      q: "« CSV traité » ou « CSV conforme » : lequel prendre ?",
      steps: [
        "« CSV traité » : toutes les lignes après le nettoyage (exclusions faites, valeurs corrigées) ; les lignes encore signalées y restent.",
        "« CSV conforme » : seulement les lignes sans aucune anomalie restante.",
        "Pour l'analyse, le plus courant : traiter les anomalies (exclure / corriger / manquant) jusqu'à ce que les deux soient égaux, puis prendre « CSV traité ».",
      ],
    },
    en: {
      q: "“Treated CSV” or “Compliant CSV”: which one?",
      steps: [
        "“Treated CSV”: every row after cleaning (exclusions done, values fixed); rows still flagged stay in it.",
        "“Compliant CSV”: only rows with no remaining issue.",
        "For analysis, the usual way: handle the issues (exclude / fix / missing) until both are equal, then take “Treated CSV”.",
      ],
    },
  },
  {
    id: "estimate-missing",
    category: "cleaning",
    keywords: "estimer manquants imputation valeurs manquantes remplir",
    fr: {
      q: "Estimer des valeurs manquantes",
      steps: [
        "Onglet « Matrice » → « Estimer les manquants » : les estimations apparaissent en couleur turquoise, à valider.",
        "Acceptez ou refusez-les ; chaque estimation acceptée devient une correction tracée.",
      ],
      tip: "À réserver aux variables secondaires : n'estimez pas une mesure anthropométrique qui sert au diagnostic.",
    },
    en: {
      q: "Estimate missing values",
      steps: [
        "“Data grid” tab → “Estimate missing values”: estimates show in teal, to be reviewed.",
        "Accept or reject them; each accepted estimate becomes a traced correction.",
      ],
      tip: "Keep it for secondary variables: do not estimate an anthropometric measure used for the diagnosis.",
    },
  },
  {
    id: "undo",
    category: "interface",
    keywords: "annuler revenir arriere erreur defaire retablir",
    fr: {
      q: "Annuler une action",
      steps: [
        "Juste après : le message de confirmation propose souvent « Annuler ».",
        "Règle : Moteur de règles → menu « Action » (remettre « Signaler ») ou case « Active ».",
        "Correction : Moteur de règles → « Corrections ligne par ligne » → corbeille. Transformation ou regroupement : la croix dans son bloc du Dictionnaire.",
      ],
      tip: "Votre fichier d'origine n'est jamais modifié : tout se rejoue à partir de lui.",
    },
    en: {
      q: "Undo an action",
      steps: [
        "Right after: the confirmation message often offers “Undo”.",
        "Rule: Rules engine → “Action” menu (back to “Flag”) or the “Active” box.",
        "Correction: Rules engine → “Row-by-row corrections” → bin. Transform or regrouping: the cross in its Dictionary block.",
      ],
      tip: "Your original file is never changed: everything is replayed from it.",
    },
  },
  {
    id: "patch",
    category: "cleaning",
    keywords: "corriger valeur une par une ligne cellule erreur saisie correction manuelle",
    fr: {
      q: "Corriger des valeurs une par une",
      steps: [
        "Onglet « Moteur de règles » → bloc « Corrections ligne par ligne ».",
        "« Si la variable… » (ex. l'identifiant) vaut telle valeur, « alors corriger » telle variable avec la nouvelle valeur. Ajoutez une note si besoin.",
        "Pour beaucoup de corrections : « Importer un CSV de corrections ».",
      ],
      tip: "Les corrections sont rejouées à chaque import et écrites dans les scripts : le travail reste reproductible.",
    },
    en: {
      q: "Fix values one by one",
      steps: [
        "“Rules engine” tab → “Row-by-row corrections” block.",
        "“If the variable…” (e.g. the identifier) equals a value, “then fix” a variable with the new value. Add a note if needed.",
        "For many corrections: “Import a corrections CSV”.",
      ],
      tip: "Corrections are replayed on every import and written into the scripts: the work stays reproducible.",
    },
  },
  {
    id: "rules",
    category: "cleaning",
    keywords: "regle controle plage valeur manquante doublon creer moteur",
    fr: {
      q: "Ajouter un contrôle (plage, valeur manquante, doublon…)",
      steps: [
        "Onglet « Moteur de règles » → « Créer une règle ».",
        "Choisissez le type de règle, la variable, et l'action (signaler, recoder en NA, plafonner, exclure la ligne).",
        "Des moteurs tout prêts sont dans le « Catalogue de moteurs ».",
      ],
    },
    en: {
      q: "Add a check (range, missing value, duplicate…)",
      steps: [
        "“Rules engine” tab → “Create a rule”.",
        "Pick the rule type, the variable and the action (flag, recode to NA, cap, exclude the row).",
        "Ready-made engines are in the “Engine catalogue”.",
      ],
    },
  },
  {
    id: "find-issues",
    category: "cleaning",
    keywords: "voir anomalies lignes problemes matrice filtrer",
    fr: {
      q: "Voir les lignes qui posent problème",
      steps: [
        "Onglet « Matrice » : les cellules signalées sont colorées.",
        "Filtrez par identifiant, valeur ou texte d'anomalie avec le champ de recherche.",
      ],
    },
    en: {
      q: "See the rows with problems",
      steps: [
        "“Data grid” tab: flagged cells are coloured.",
        "Filter by identifier, value or issue text with the search field.",
      ],
    },
  },

  // ——— Malnutrition
  {
    id: "zscores",
    category: "nutrition",
    keywords: "zscore z-score whz haz waz oms 2006 anthro calculer",
    fr: {
      q: "Calculer les z-scores OMS 2006",
      steps: [
        "Onglet « Moteur de règles » → « Variables de suivi » → calcul « Z-scores OMS 2006 ».",
        "Indiquez l'âge, l'unité d'âge, le sexe, le poids, la taille et le PB, puis « Ajouter la variable ».",
      ],
    },
    en: {
      q: "Compute WHO 2006 z-scores",
      steps: [
        "“Rules engine” tab → “Follow-up variables” → “WHO 2006 z-scores” calculation.",
        "Set age, age unit, sex, weight, height and MUAC, then “Add the variable”.",
      ],
    },
  },
  {
    id: "zscore06",
    category: "nutrition",
    keywords: "zscore06 stata methode calcul comparer",
    fr: {
      q: "Obtenir les mêmes z-scores que zscore06 (Stata)",
      steps: [
        "Dans le calcul « Z-scores OMS 2006 », champ « Méthode de calcul » → « zscore06 (Stata, jusqu'à 61 mois) ».",
      ],
    },
    en: {
      q: "Get the same z-scores as zscore06 (Stata)",
      steps: ["In the “WHO 2006 z-scores” calculation, “Calculation method” field → “zscore06 (Stata, up to 61 months)”."],
    },
  },
  {
    id: "cmam",
    category: "nutrition",
    keywords: "mas mam mag gam prevalence statut nutritionnel cmam pb muac oedeme",
    fr: {
      q: "Obtenir le statut MAS / MAM et les prévalences",
      steps: [
        "Onglet « Moteur de règles » → « Variables de suivi » → calcul « Statut nutritionnel MAS / MAM (OMS, CMAM) ».",
        "Les prévalences MAS, MAM et MAG apparaissent ensuite dans le rapport (texte et bloc « Indicateurs »).",
      ],
    },
    en: {
      q: "Get the SAM / MAM status and prevalences",
      steps: [
        "“Rules engine” tab → “Follow-up variables” → “SAM / MAM nutrition status (WHO, CMAM)” calculation.",
        "SAM, MAM and GAM prevalences then appear in the report (text and “Indicators” block).",
      ],
    },
  },

  // ——— Rapport
  {
    id: "chart-reading",
    category: "report",
    keywords: "interpréter lecture graphique histogramme fréquences pourcentage phrase automatique commentaire interprétation",
    fr: {
      q: "Faire écrire la lecture d'un graphique (ex. « 48 % des enfants sont de sexe féminin »)",
      steps: [
        "Onglet « Rédacteur » : sous chaque histogramme, diagramme de fréquences ou tableau croisé, l'encadré « Lecture des données » rédige les chiffres clés.",
        "Les phrases suivent le type de projet : enfants (malnutrition, avec MAS / MAM, PB < 115 mm, z-scores < −2), patients (clinique), personnes enquêtées, échantillons…",
        "« Modifier le texte » copie les phrases dans un paragraphe que vous pouvez réécrire ; « Lecture auto » les masque ou les réaffiche.",
        "Les phrases partent aussi dans Word, PowerPoint, Excel, HTML et PDF.",
      ],
      tip: "Si des valeurs extrêmes faussent la moyenne (ex. poids en grammes), la lecture le signale : corrigez les anomalies avant d'interpréter.",
    },
    en: {
      q: "Have a chart's reading written (e.g. “48% of children are female”)",
      steps: [
        "“Report writer” step: under each histogram, frequency chart or cross table, the “Reading the data” box writes up the key figures.",
        "The sentences follow the project type: children (malnutrition, with SAM / MAM, MUAC < 115 mm, z-scores < −2), patients (clinical), respondents, samples…",
        "“Edit the text” copies the sentences into a paragraph you can rewrite; “Auto reading” hides or shows them again.",
        "The sentences also go into Word, PowerPoint, Excel, HTML and PDF.",
      ],
      tip: "If extreme values distort the mean (e.g. weights in grams), the reading says so: fix the issues before interpreting.",
    },
  },
  {
    id: "kpis",
    category: "report",
    keywords: "indicateurs chiffres cles kpi choisir moyenne mediane pourcentage rapport",
    fr: {
      q: "Choisir les chiffres du bloc « Indicateurs »",
      steps: [
        "Onglet « Rédacteur » → sur le bloc « Indicateurs », bouton « Choisir les indicateurs ».",
        "Cochez les indicateurs du jeu (N, lignes sans anomalie, MAS / MAM / MAG…).",
        "Ou ajoutez-en sur une variable : moyenne, médiane, part d'une réponse (%) ou nombre de valeurs renseignées.",
        "Renommez-les et changez leur ordre avec les flèches. « Par défaut » remet N, P, qualité et règles.",
      ],
      tip: "Le même choix sert à l'écran, à l'aperçu et aux exports PDF, Word, PowerPoint et Excel.",
    },
    en: {
      q: "Choose the figures of the “Indicators” block",
      steps: [
        "“Report writer” tab → on the “Indicators” block, “Choose indicators” button.",
        "Tick dataset indicators (N, rows without issues, SAM / MAM / GAM…).",
        "Or add some on a variable: mean, median, share of an answer (%) or number of filled values.",
        "Rename and reorder them with the arrows. “Default” brings back N, P, quality and rules.",
      ],
      tip: "The same choice is used on screen, in the preview and in PDF, Word, PowerPoint and Excel exports.",
    },
  },
  {
    id: "report-blocks",
    category: "report",
    keywords: "rapport ajouter bloc graphique glisser deposer histogramme tableau croise",
    fr: {
      q: "Ajouter un graphique ou un paragraphe au rapport",
      steps: [
        "Onglet « Rédacteur » : glissez un bloc depuis la colonne de gauche, ou cliquez dessus.",
        "En bas du rapport, des boutons ajoutent un bloc sans remonter.",
        "Réglez la variable du bloc dans sa barre (au survol) ; la corbeille le retire.",
      ],
    },
    en: {
      q: "Add a chart or a paragraph to the report",
      steps: [
        "“Report writer” tab: drag a block from the left column, or click it.",
        "At the bottom of the report, buttons add a block without scrolling back up.",
        "Set the block's variable in its bar (on hover); the bin removes it.",
      ],
    },
  },
  {
    id: "report-preview",
    category: "report",
    keywords: "apercu previsualiser rapport pdf word powerpoint excel exporter imprimer",
    fr: {
      q: "Prévisualiser puis exporter le rapport",
      steps: [
        "Onglet « Rédacteur » → « Aperçu » pour voir le rapport tel qu'il sera exporté.",
        "Puis PDF (impression), Word, PowerPoint ou Excel : les graphiques restent modifiables dans Office.",
      ],
    },
    en: {
      q: "Preview then export the report",
      steps: [
        "“Report writer” tab → “Preview” to see the report as it will be exported.",
        "Then PDF (print), Word, PowerPoint or Excel: charts stay editable in Office.",
      ],
    },
  },

  // ——— Export
  {
    id: "field-report",
    category: "export",
    keywords: "rapport terrain enquêteur enqueteur agent superviseur données aberrantes erreurs fiches corriger base identifiant mise à jour",
    fr: {
      q: "Renvoyer aux enquêteurs les fiches à corriger",
      steps: [
        "Onglet « Export » → bloc « Données à vérifier sur le terrain » → « Afficher ».",
        "Vérifiez la colonne enquêteur (ex. « enqueteur », « submitted_by » de Kobo), la colonne identifiant et la date.",
        "Décochez les problèmes qui ne sont pas des erreurs de saisie (ex. un âge hors 6–59 mois qui est un critère d'exclusion).",
        "« Excel par enquêteur » : une feuille de synthèse puis une feuille par enquêteur, avec l'identifiant, la valeur saisie et quoi vérifier. « CSV » : tout dans un seul tableau.",
      ],
      tip: "Après correction dans Kobo, « Synchroniser maintenant » (onglet « Sources ») recharge les fiches corrigées.",
    },
    en: {
      q: "Send enumerators the forms to fix",
      steps: [
        "“Export” tab → “Data to check in the field” block → “Show”.",
        "Check the enumerator column (e.g. “enqueteur”, Kobo's “submitted_by”), the ID column and the date.",
        "Untick the issues that are not entry errors (e.g. an age outside 6–59 months that is an exclusion criterion).",
        "“Excel by enumerator”: a summary sheet then one sheet per enumerator, with the ID, the value entered and what to check. “CSV”: everything in one table.",
      ],
      tip: "Once fixed in Kobo, “Sync now” (“Sources” tab) reloads the corrected forms.",
    },
  },
  {
    id: "export-data",
    category: "export",
    keywords: "exporter telecharger base propre csv excel nettoye fichier",
    fr: {
      q: "Télécharger la base nettoyée (CSV ou Excel)",
      steps: [
        "Onglet « Export » → « Extraire le fichier nettoyé ».",
        "Choisissez toutes les lignes traitées ou « Uniquement les lignes sans anomalie restante ».",
        "Raccourci : « Extraire CSV » / « Extraire Excel » dans l'onglet « Matrice ».",
      ],
    },
    en: {
      q: "Download the cleaned dataset (CSV or Excel)",
      steps: [
        "“Export” tab → “Extract the cleaned file”.",
        "Choose all processed rows or “Only rows with no remaining issue”.",
        "Shortcut: “Extract CSV” / “Extract Excel” in the “Data grid” tab.",
      ],
    },
  },
  {
    id: "scripts",
    category: "export",
    keywords: "script r python stata spss code reproductible traducteur",
    fr: {
      q: "Obtenir le script R, Python, Stata ou SPSS",
      steps: [
        "Onglet « Traducteur code » → choisissez le langage → « Copier / télécharger ».",
        "Le script refait tout le nettoyage à partir du fichier brut.",
      ],
    },
    en: {
      q: "Get the R, Python, Stata or SPSS script",
      steps: [
        "“Code translator” tab → pick the language → “Copy / download”.",
        "The script redoes the whole cleaning from the raw file.",
      ],
    },
  },
  {
    id: "audit",
    category: "export",
    keywords: "audit trail historique journal tracabilite modifications annuler revenir defaire undo",
    fr: {
      q: "Voir l'historique des modifications et en annuler une",
      steps: [
        "Onglet « Audit trail » : chaque action est datée ; « Afficher les … » montre les plus anciennes.",
        "Cliquez une entrée : la liste de ce qu'elle a changé s'affiche (+ ajouté, − retiré, ~ modifié, avec avant → après).",
        "« Annuler cette modification » remet ces éléments comme avant ; les modifications faites depuis sont gardées.",
      ],
      tip: "L'annulation est notée dans le journal et peut elle-même être annulée. Une modification des lignes ou colonnes (fusion, suppression de variable, synchronisation) ne s'annule que tant que la page n'a pas été rechargée.",
    },
    en: {
      q: "See the history of changes and undo one",
      steps: [
        "“Audit trail” tab: every action is dated; “Show the …” reveals older ones.",
        "Click an entry: the list of what it changed appears (+ added, − removed, ~ changed, with before → after).",
        "“Undo this change” puts those items back as they were; changes made since are kept.",
      ],
      tip: "The undo is recorded in the log and can itself be undone. A change to rows or columns (merge, deleted variable, sync) can only be undone until the page is reloaded.",
    },
  },

  // ——— Affichage et compte
  {
    id: "collapse",
    category: "interface",
    keywords: "replier deplier cacher bloc place ecran",
    fr: {
      q: "Gagner de la place à l'écran",
      steps: [
        "Chaque bloc a un bouton « Replier » en haut à droite ; il reste replié à la prochaine visite.",
        "La bande des indicateurs de qualité se replie aussi sur une ligne.",
      ],
    },
    en: {
      q: "Save space on screen",
      steps: [
        "Every block has a “Collapse” button at the top right; it stays collapsed next time.",
        "The quality indicators strip also collapses to one line.",
      ],
    },
  },
  {
    id: "guide",
    category: "interface",
    keywords: "guide pas a pas didacticiel tutoriel aide",
    fr: {
      q: "Revoir le guide pas à pas",
      steps: ["En haut du projet : « Réafficher le guide pas à pas ». Les (?) à côté des champs expliquent chacun d'eux."],
    },
    en: {
      q: "See the step-by-step guide again",
      steps: ["At the top of the project: “Show the step-by-step guide again”. The (?) next to fields explain each of them."],
    },
  },
  {
    id: "language",
    category: "interface",
    keywords: "langue anglais francais english theme sombre",
    fr: {
      q: "Passer en anglais ou en mode sombre",
      steps: ["En bas du menu de gauche : le sélecteur FR / EN et le bouton de thème (sur téléphone, ouvrez le menu ☰)."],
    },
    en: {
      q: "Switch to French or dark mode",
      steps: ["At the bottom of the left menu: the FR / EN switch and the theme button (on a phone, open the ☰ menu)."],
    },
  },
  {
    id: "logo",
    category: "interface",
    keywords: "logo telecharger image marque svg png",
    fr: {
      q: "Télécharger le logo Moko",
      steps: ["Menu « Compte & RGPD » → bloc du logo → SVG, PNG ou logo + nom (fond clair / sombre)."],
    },
    en: {
      q: "Download the Moko logo",
      steps: ["“Account & GDPR” menu → logo block → SVG, PNG or logo + name (light / dark background)."],
    },
  },
  {
    id: "storage",
    category: "interface",
    keywords: "sauvegarde donnees stockage navigateur perdre proteger",
    fr: {
      q: "Où sont mes données ? Comment éviter de les perdre ?",
      steps: [
        "Tout reste dans ce navigateur, sur cet ordinateur.",
        "Page « Projets » (menu de gauche) → « Protéger mes données » demande au navigateur de ne pas les effacer automatiquement.",
        "Gardez aussi une copie : base nettoyée + script.",
      ],
    },
    en: {
      q: "Where is my data? How do I avoid losing it?",
      steps: [
        "Everything stays in this browser, on this computer.",
        "“Projects” page (left menu) → “Protect my data” asks the browser not to erase it automatically.",
        "Also keep a copy: cleaned dataset + script.",
      ],
    },
  },
];

export function faqEntries(): FaqEntry[] {
  const locale = getLocale() === "en" ? "en" : "fr";
  return SOURCES.filter((source) => source.id !== "patient-follow-up" || isFollowUpEnabled()).map(({ id, category, keywords, ...text }) => ({ id, category, keywords, ...text[locale] }));
}

export function normalizeSearch(text: string) {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

/** Tous les mots tapés doivent apparaître (question, étapes, astuce ou mots-clés), accents ignorés. */
export function searchFaq(entries: FaqEntry[], query: string) {
  const words = normalizeSearch(query).split(/\s+/).filter(Boolean);
  if (!words.length) return entries;
  return entries.filter((entry) => {
    const haystack = normalizeSearch([entry.q, ...entry.steps, entry.tip ?? "", entry.keywords].join(" "));
    return words.every((word) => haystack.includes(word));
  });
}
