import { getLocale } from "@/lib/i18n";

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
        "Onglet « Sources » → « Importer un autre jeu ».",
        "Vos règles, corrections et rapport sont gardés et rejoués sur les nouvelles données.",
      ],
    },
    en: {
      q: "Reload a new version of the file",
      steps: [
        "“Sources” tab → “Import another dataset”.",
        "Your rules, corrections and report are kept and replayed on the new data.",
      ],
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
    keywords: "audit trail historique journal tracabilite modifications",
    fr: {
      q: "Retrouver l'historique des modifications",
      steps: ["Onglet « Audit trail » : chaque action est datée ; « Afficher les … » montre les plus anciennes."],
    },
    en: {
      q: "Find the history of changes",
      steps: ["“Audit trail” tab: every action is dated; “Show the …” reveals older ones."],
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
      steps: ["En haut de l'écran : le sélecteur FR / EN et le bouton de thème."],
    },
    en: {
      q: "Switch to French or dark mode",
      steps: ["At the top of the screen: the FR / EN switch and the theme button."],
    },
  },
  {
    id: "logo",
    category: "interface",
    keywords: "logo telecharger image marque svg png",
    fr: {
      q: "Télécharger le logo DataClira",
      steps: ["Menu « Compte & RGPD » → bloc du logo → SVG, PNG ou logo + nom (fond clair / sombre)."],
    },
    en: {
      q: "Download the DataClira logo",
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
  return SOURCES.map(({ id, category, keywords, ...text }) => ({ id, category, keywords, ...text[locale] }));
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
