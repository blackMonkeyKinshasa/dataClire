import { bilingual } from "@/lib/i18n";
import {
  DERIVED_KIND_HELP_EN,
  ENGINE_HELP_EN,
  REPORT_BLOCK_HELP_EN,
  HELP_EN,
  RULE_ACTION_HELP_EN,
  RULE_KIND_HELP_EN,
  VARIABLE_ROLE_HELP_EN,
  VARIABLE_ROLE_LABEL_EN,
  VARIABLE_TYPE_HELP_EN,
} from "@/lib/help/copy-en";
import type { DerivedKind, ReportBlockKind, RuleAction, RuleEngineId, RuleKind, VariableRole, VariableType } from "@/types";

/**
 * Textes des bulles d'aide « ? ».
 * Règle d'écriture : des mots simples, pas de jargon sans explication.
 * Une aide dit 1) à quoi ça sert, 2) quand l'utiliser, 3) un exemple.
 * Les retours à la ligne (\n) sont affichés tels quels.
 */
export const HELP_FR = {
  engines: {
    researchType:
      "Le type d’étude que vous menez.\nDataClira place en premier les moteurs utiles pour ce type. Vous pouvez en changer à tout moment : les règles déjà ajoutées restent en place.",
    catalog:
      "Un moteur ajoute d’un coup plusieurs contrôles prêts à l’emploi.\nExemple : le moteur « Z-scores OMS » calcule les z-scores et signale les valeurs impossibles.\nCliquez « Ajouter », vérifiez les colonnes proposées, puis validez. Vous pourrez ensuite couper chaque contrôle un par un.",
    search:
      "Tapez un mot pour retrouver un moteur ou une règle déjà créée.\nExemples : « PB », « OMS », « tension », « doublon ».",
    idVar:
      "La colonne qui permet de reconnaître le même enfant (ou patient) d’une visite à l’autre.\nExemple : child_id, numéro de dossier.\nNécessaire seulement pour les données de suivi (plusieurs visites par personne).",
    orderVar:
      "La colonne qui donne l’ordre des visites : numéro de visite ou date.\nSert à comparer une visite avec la précédente (gain de poids, par exemple).",
  },
  patches: {
    section:
      "Corriger une valeur précise, ligne par ligne.\nExemple : l’identifiant « ENF-0O7 » a été mal saisi → le remplacer par « ENF-007 ».\nPour une erreur qui revient souvent, créez plutôt une règle.",
    matchVar: "La colonne qui sert à retrouver la ligne à corriger (souvent l’identifiant).",
    matchValue: "La valeur exacte à chercher dans cette colonne. Attention aux majuscules et aux zéros.",
    setVar: "La colonne à corriger sur cette ligne.",
    setValue: "La bonne valeur, qui remplacera l’ancienne.",
    note: "Un mot pour vous souvenir de la raison (ex. « erreur de saisie, vérifié avec l’équipe »). Apparaît dans l’historique.",
    csv: "Pour importer beaucoup de corrections d’un coup : un fichier CSV avec les colonnes match_var, match_value, set_var, set_value, note.\nFacultatif : match_var2 et match_value2 pour une seconde condition (ex. id ET date) ; expand = n pour dupliquer la ligne n fois (comme expand dans Stata), le numéro de copie (0, 1, 2…) allant dans set_var.",
  },
  derived: {
    section:
      "Créer une nouvelle colonne calculée à partir des autres.\nExemples : z-scores OMS, statut MAS / MAM, gain de poids entre deux visites, classes d’âge.",
    name: "Le nom court de la nouvelle colonne, sans espace ni accent.\nExemple : whz, gain_poids.",
    label: "Le nom lisible affiché dans les tableaux et le rapport.\nExemple : « Poids-pour-taille (z-score) ».",
    kind: "Le calcul à faire. Chaque choix est expliqué dans la liste.\nLe plus courant en nutrition : « Z-scores OMS » puis « Statut MAS / MAM ».",
    source: "La colonne de départ du calcul (un nombre ou une date).",
    scale: "Pour changer d’unité. Exemple : 1000 pour passer des kg aux grammes. Laissez 1 sinon.",
    gainDays:
      "Le nombre de jours entre deux visites, si vous n’avez pas de colonne date.\nSouvent 7 jours en suivi nutritionnel.",
    gainDate: "La date de chaque mesure. Plus précis que le nombre de jours fixe : à préférer.",
    cuts: "Les limites des classes, séparées par des virgules.\nExemple : 6, 12, 24, 36, 48 pour des classes d’âge en mois.",
    whoSex: "La colonne du sexe de l’enfant (1/2, M/F, garçon/fille… sont reconnus). Obligatoire.",
    whoAge: "La colonne de l’âge de l’enfant.",
    whoAgeUnit: "L’unité de cet âge : jours, mois ou années. Vérifiez-la : une erreur fausse tous les z-scores.",
    whoWeight: "Le poids en kg. Nécessaire pour poids-pour-âge et poids-pour-taille.",
    whoHeight: "La taille (ou longueur couchée) en cm. Nécessaire pour taille-pour-âge et poids-pour-taille.",
    whoMuac: "Le périmètre brachial (PB). Facultatif : donne en plus le z-score du PB.",
    whoMethod:
      "Comment calculer les z-scores.\n• OMS anthro (conseillé) : la méthode du logiciel de l’OMS. Taille-pour-âge et poids-pour-âge s’arrêtent à 60 mois.\n• zscore06 (Stata) : donne les mêmes chiffres que la commande Stata zscore06, utile pour comparer avec une ancienne analyse. Elle va jusqu’à 61 mois.\nLà où zscore06 écrit 99 (calcul impossible), DataClira laisse la case vide pour ne pas fausser les moyennes.",
    formula:
      "Écrivez le calcul comme dans Excel ou Stata, avec les noms de colonnes.\nExemples : poids * 1000 · if(pb < 115, \"MAS\", \"non MAS\") · date_sortie - date_admission · poids - lag(poids).\nLes fonctions lag, lead, first, last, rank et group_… travaillent par enfant (identifiant et visite choisis plus haut).",
  },
  rule: {
    name: "Un nom clair pour reconnaître la règle dans la liste et dans le rapport.\nExemple : « PB trop petit ou trop grand ».",
    target: "La colonne à vérifier.",
    kind: "Le type de contrôle : une plage de valeurs, un code de non-réponse, un doublon, une condition…\nLes champs à remplir changent selon ce choix.",
    action:
      "Ce qui se passe quand une valeur pose problème.\n« Signaler » est le plus sûr : la valeur reste, mais elle est marquée pour vérification.",
    sentinel:
      "Les codes saisis à la place d’une vraie réponse, séparés par des virgules.\nExemple : -99, 999, 88. Ils seront traités comme « pas de valeur ».",
    range: "La plus petite et la plus grande valeur possibles.\nExemple : PB entre 70 et 230 mm. En dehors, la valeur est signalée.",
    equals: "La valeur exacte à repérer.\nExemple : consentement = 0 (refus).",
    threshold: "L’écart maximum accepté entre deux mesures du même enfant.\nExemple : 0,5 cm entre deux mesures de taille.",
    panelDelta: "La variation maximum acceptée entre deux visites du même enfant.\nExemple : un poids qui change de plus de 2 kg en une semaine.",
    skipLogic:
      "Quand une question ne doit pas être remplie.\nExemple : si « a reçu un traitement = non », la colonne « type de traitement » doit rester vide.",
    digits: "Les chiffres de fin à surveiller.\nExemple : 0 et 5. Trop de PB finissant par 0 ou 5 = mesures arrondies.",
    lod: "La limite de détection du laboratoire. Les valeurs en dessous (ou notées « < 0,5 ») sont signalées.",
  },
  codebook: {
    transform:
      "Change toutes les valeurs d’une colonne : grammes → kg, mètres → cm, années → mois, ou un calcul (÷, ×, +, arrondi). Limitez-la aux valeurs au-dessus ou en dessous d’un seuil (ex. seuls les poids > 100 sont en grammes). Appliquée avant les corrections, les z-scores et les contrôles ; annulable et reprise dans les scripts.",
    regroup:
      "Réunir plusieurs façons d’écrire la même réponse en une seule.\nExemple : « Feminin », « F » et « femme » deviennent « Féminin ».\nCochez les réponses, écrivez la réponse finale, puis cliquez « Regrouper ». Chaque réponse reste annulable, et le regroupement est repris dans les scripts Stata, R, Python et SPSS.",
    combine:
      "Réunir deux colonnes (ou plus) en une seule : pour chaque ligne, la première valeur remplie est gardée.\nExemple : le poids est dans « poids_kg » pour certains enfants et dans « poids_2 » pour d’autres → une seule colonne « poids ».\nÀ la fin, vous pouvez supprimer les colonnes d’origine (une confirmation est demandée).",
    export:
      "Cochée : la colonne fait partie de la base propre (export CSV / Excel) et peut apparaître dans le rapport.\nDécochée : elle reste dans le projet et sert toujours aux règles et aux calculs, mais elle n’est ni exportée ni montrée dans le rapport.",
    section:
      "Le dictionnaire décrit chaque colonne : son nom lisible, son type, ses limites et ses codes de non-réponse.\nModifiez-le, puis cliquez « Synchroniser » pour appliquer vos changements aux données.",
    remove:
      "Supprimer cette variable du projet. Une fenêtre vous dit d’abord ce qui sera retiré avec elle (règles, calculs, corrections) ; rien n’est fait sans votre confirmation.",
    mapping:
      "Renommer plusieurs colonnes d’un coup avec un fichier (ancien nom → nouveau nom).\nPratique après un export KoboToolbox aux noms très longs.\nLe fichier (CSV ou Excel) a deux colonnes : « actuel » et « nouveau » (from/to ou old/new marchent aussi). Les majuscules du nouveau nom sont gardées.",
    label: "Le nom lisible de la colonne, affiché dans les tableaux et le rapport.\nExemple : « PB / MUAC (mm) » au lieu de pb_mm.",
    type: "Ce que contient la colonne :\n• nombre (pour les calculs)\n• catégorie (pour compter les réponses)\n• oui/non\n• date\n• identifiant.",
    role:
      "À quoi sert la colonne dans l’étude : identifiant, mesure de l’enfant, profil (âge, sexe), résultat…\nCela range la colonne dans le rapport. Les calculs ne changent pas.",
    minMax: "La plus petite et la plus grande valeur possibles.\nUne valeur en dehors est signalée (si la règle de plage est active).",
    sentinels:
      "Les codes qui veulent dire « pas de réponse », séparés par des virgules.\nExemple : -99, 999, NA.",
  },
  report: {
    kpiPicker:
      "Choisissez les chiffres du bloc : cochez ceux du jeu (N, lignes sans anomalie, MAS / MAM / MAG…) ou ajoutez une moyenne, une médiane ou le % d’une réponse pour une variable. Renommez-les et changez leur ordre ; le rapport exporté suit ce choix.",
    title: "Le titre du rapport, en haut de la première page.",
    subtitle: "Une précision courte : lieu, période, tour d’enquête.",
    authors: "Les noms ou l’équipe, affichés sous le titre.",
    groups:
      "Rassembler plusieurs colonnes sous un même titre pour raccourcir le rapport.\nExemple : « Profil de l’enfant » pour âge, sexe et village.",
    blocks:
      "Le rapport est fait de blocs : chiffres clés, graphiques, tableaux, texte.\nCliquez « + » pour en ajouter un, glissez-les pour changer l’ordre.",
  },
  onboarding: {
    researchType:
      "Le type d’étude que vous menez.\nDataClira prépare alors les bons contrôles et met en avant les moteurs utiles. Par défaut : « Autre type de données » (contrôles généraux) ; choisissez votre domaine pour des contrôles adaptés.",
    name: "Le nom de votre projet. Il apparaît dans la liste des projets et sur les fichiers exportés.",
    discipline: "Le domaine de l’étude, en quelques mots. Sert seulement à classer vos projets.",
    description: "L’objectif de l’étude en une phrase. Il sera repris dans le rapport.\nExemple : « Enquête de couverture vaccinale des ménages, district de Kasongo, mars 2026 ».",
    file: "Votre fichier de données : CSV ou Excel, une ligne par enfant.\nColonnes utiles : âge en mois, sexe, poids (kg), taille (cm), PB (mm), œdèmes.\nSans fichier, le projet est créé vide. Pour essayer, choisissez la source « Jeu d’exemple ».",
  },
  connectors: {
    source:
      "D’où viennent vos données.\n• Fichier : un CSV ou un Excel téléchargé.\n• KoboToolbox ou ODK Central : DataClira récupère directement les réponses du formulaire, sans export manuel.",
    koboServer:
      "Le serveur où votre formulaire est publié. La plupart des comptes sont sur le serveur mondial (kf.kobotoolbox.org). Choisissez « Europe » si votre adresse commence par eu., ou « Autre » pour le serveur de votre organisation.",
    koboToken:
      "Une clé secrète qui permet à DataClira de lire vos réponses.\nOù la trouver : dans KoboToolbox, cliquez sur votre profil → « Paramètres du compte » → « Sécurité » → « Clé API » (API key), puis copiez-la ici.",
    odkServer: "L’adresse de votre ODK Central, comme dans votre navigateur.\nExemple : https://central.mon-organisation.org",
    odkAccount:
      "Le compte avec lequel vous vous connectez à ODK Central. Il doit avoir le droit de voir les soumissions du formulaire.",
    form: "Le formulaire dont vous voulez récupérer les réponses. Le nombre de soumissions est indiqué à côté du nom.",
  },
  workbench: {
    eda: "Regarder les données avant de les corriger : colonnes vides, répartition des valeurs, tableaux croisés.",
    data: "Le tableau complet. Les cases à vérifier sont colorées ; passez la souris dessus pour savoir pourquoi.",
    codebook: "Le dictionnaire : le nom lisible, le type et les limites de chaque colonne.",
    rules: "Les contrôles appliqués aux données. Vous pouvez en ajouter, en couper ou choisir quoi faire des erreurs.",
    script: "Le même nettoyage écrit en R, Stata, Python ou SPSS, pour le refaire ou le montrer à un relecteur.",
    audit: "La liste de tout ce qui a été fait sur le projet, avec la date. Utile pour justifier vos choix.",
    report: "Composer le rapport puis l’exporter en Word, PowerPoint, Excel, HTML ou PDF.",
    export: "Télécharger le tableau propre et le dictionnaire.",
    import: "Le fichier d’origine du projet.",
  },
  eda: {
    completeness:
      "Le pourcentage de lignes où la colonne est remplie.\nUne case vide n’est une erreur que si vous avez rendu la colonne obligatoire (règle « Champ obligatoire »).",
    numeric:
      "La répartition des valeurs d’une colonne de nombres, en barres.\n• Moyenne : la valeur moyenne\n• Médiane : la moitié des enfants est en dessous, l’autre moitié au-dessus\n• Écart-type : plus il est grand, plus les valeurs sont dispersées\n• Boîte (Q1 · Q3) : la moitié des enfants a une valeur entre ces deux nombres.\nUne barre isolée, loin des autres, signale souvent une erreur de saisie.",
    frequencies:
      "Combien de fois chaque réponse apparaît.\nUne réponse très rare peut être une faute de frappe (ex. « Feminin » au lieu de « Féminin »).",
    crosstab:
      "Croiser deux colonnes pour compter les combinaisons.\nExemple : statut MAS / MAM / Normal selon le sexe.",
  },
  kpi: {
    rows:
      "Le nombre de lignes (enfants ou visites) dans le tableau propre.\nSi des règles « Exclure » ont retiré des lignes, leur nombre est indiqué en dessous.",
    variables: "Le nombre de colonnes décrites dans le dictionnaire, y compris les colonnes calculées (z-scores, statut…).",
    completeness:
      "En moyenne, la part des cases remplies dans chaque colonne.\n• 95 % ou plus : correct\n• 80 à 95 % : à surveiller\n• moins de 80 % : beaucoup de cases vides.\nUne colonne vide par nature (ex. « préciser » quand la réponse est « non ») fait baisser ce chiffre sans être une erreur.",
    clean:
      "La part des lignes où aucune règle active ne signale de problème.\nCe n’est pas une note de qualité finale : une ligne signalée peut être juste. Ouvrez la Matrice pour voir pourquoi.",
    anomalies:
      "Le nombre de valeurs signalées par les règles actives (plages, codes, doublons, z-scores impossibles…).\nChaque signalement est à vérifier : corrigez la valeur, ou gardez-la si elle est vraie.",
  },
  panels: {
    importTitle:
      "Créer un projet à partir de vos données.\n1. Choisissez d’où viennent les données (fichier, KoboToolbox ou ODK).\n2. Donnez un nom et le type d’étude.\n3. Cliquez « Créer et ouvrir le workbench » : DataClira devine le dictionnaire et ajoute les contrôles de base.\nVotre fichier n’est jamais modifié : tout le travail se fait sur une copie.",
    importIssues:
      "Les problèmes trouvés dans le fichier tel qu’il a été importé : valeurs hors limites, codes de non-réponse, doublons…\nLes cases colorées dans le tableau sont celles à vérifier. Passez la souris dessus pour lire la raison.",
    pendingEstimates:
      "Des valeurs proposées par DataClira pour remplacer des cases vides ou fausses (imputation).\nRien n’est écrit tant que vous n’avez pas accepté. Refusez si vous n’êtes pas sûr.",
    script:
      "Le nettoyage fait dans DataClira, écrit en code R, Stata, Python ou SPSS.\nÀ quoi ça sert : refaire exactement le même travail dans un autre logiciel, ou le montrer à un relecteur.\nComment : choisissez le langage, téléchargez le script et le fichier data_raw.csv, puis lancez le script dans le même dossier.",
    audit:
      "Le journal de tout ce qui a été fait sur le projet : import, règles ajoutées ou coupées, corrections, fusions, exports, avec la date.\nOn ne peut pas l’effacer : c’est la preuve de votre démarche (utile pour un mémoire, un comité d’éthique ou un bailleur).\nCliquez une entrée pour voir ce qu’elle a changé ; « Annuler cette modification » remet les éléments comme avant (l’annulation est elle-même notée).",
    exportQuality:
      "Un dernier contrôle avant de télécharger : combien de lignes, combien de problèmes restent ouverts.\nS’il reste des problèmes, ce n’est pas bloquant, mais vérifiez-les d’abord dans la Matrice.",
    exportFile:
      "Télécharger le tableau propre.\n• CSV traité : le tableau nettoyé, à ouvrir dans Excel, Stata, R…\n• Dictionnaire : la description de chaque colonne.\nLe fichier brut d’origine reste inchangé.",
    sources:
      "Le fichier d’où vient ce projet, et sa taille.\nPour travailler sur un autre fichier, créez un nouveau projet. Pour ajouter des colonnes venant d’un autre fichier, utilisez « Fusionner une autre base » dans le Dictionnaire.",
    fieldReport:
      "Liste des fiches à corriger, pour les enquêteurs et superviseurs.\n• Une ligne par problème : identifiant, enquêteur, date, valeur saisie, quoi vérifier.\n• Excel : une feuille de synthèse et une feuille par enquêteur ; colonne « Corrigé » à remplir.\n• Choisissez les problèmes à envoyer : un critère d'exclusion (ex. âge hors 6–59 mois) n'est pas toujours une erreur à corriger.\nLe fichier ne contient pas les noms des enfants, seulement l'identifiant choisi.",
    sync:
      "Pour un projet créé depuis KoboToolbox ou ODK Central : récupère les nouvelles réponses du formulaire sans rien perdre.\n• Gardés : dictionnaire, règles, corrections de la Matrice (rattachées à l’identifiant de la soumission), transformations, rapport.\n• Le jeton peut rester sur cet ordinateur, chiffré (AES-256). Il n’est jamais mis dans le projet ni dans les exports.\n• Automatique : toutes les 5 à 60 minutes, tant que le projet est ouvert dans ce navigateur.",
    reportWriter:
      "Composer le rapport final avec des blocs : chiffres clés, graphiques, tableaux et texte.\nAjoutez un bloc avec « + », glissez-le pour changer l’ordre, écrivez vos interprétations dans les paragraphes, puis exportez en Word, PowerPoint, Excel, HTML ou PDF.",
  },
  matrix: {
    treatType:
      "Choisissez un type d’anomalie, puis : « Exclure ces lignes » pour un critère d’exclusion (consentement refusé, âge hors 6–59 mois, identifiant introuvable) ; « Mettre en manquant » pour une valeur aberrante (z-score hors plage OMS, taille implausible) : la valeur est vidée et l’enfant reste. Le choix vaut pour toute la règle, se change dans Moteur de règles et figure dans les scripts. Pour corriger une erreur de saisie, cliquez plutôt sur la case.",
  },
  ruleList: {
    item:
      "Une règle vérifie une colonne à chaque nettoyage.\nLe nom dit ce qu’elle contrôle ; « Cible » est la colonne vérifiée.",
    action:
      "Ce que fait la règle quand une valeur pose problème :\n• Signaler seulement : la valeur reste, elle est marquée (le plus sûr)\n• Recoder en NA : la valeur est vidée\n• Plafonner : remplacée par le minimum ou le maximum permis\n• Exclure la ligne : la ligne entière est retirée du tableau propre\n• Supprimer le doublon : une seule ligne est gardée parmi les doublons.",
    active:
      "Cochée : la règle est appliquée.\nDécochée : la règle est mise de côté sans être supprimée. Utile pour voir l’effet d’une règle.",
  },
  guide: {
    intro:
      "Les étapes conseillées pour passer d’un fichier brut à un rapport. Cliquez sur une étape pour y aller. Vous pouvez masquer ce guide et le rouvrir avec le bouton « Guide ».",
  },
};

const RULE_KIND_HELP_FR: Record<RuleKind, string> = {
  required:
    "Champ obligatoire : signale les lignes où la colonne est vide.\nExemple : le PB doit toujours être mesuré.",
  sentinel:
    "Codes de non-réponse (−99, 999, 88…) remplacés par « pas de valeur ».\nPour repérer les cases vides, choisissez plutôt « Champ obligatoire ».",
  range: "Valeur trop petite ou trop grande pour être vraie.\nExemple : âge entre 6 et 59 mois, PB entre 70 et 230 mm.",
  equals: "Repère une valeur précise.\nExemple : consentement = 0.",
  outlier_iqr: "Repère les valeurs très éloignées des autres (méthode des quartiles). Bon premier tri.",
  outlier_z: "Repère les valeurs très éloignées de la moyenne (z-score). Plus sensible sur un petit échantillon.",
  duplicate: "Repère les lignes en double.\nExemple : le même child_id saisi deux fois.",
  consent: "Contrôle éthique : consentement absent ou refusé.",
  repeat_diff: "Compare deux mesures du même enfant (double mesure) : un écart trop grand est signalé.",
  panel_delta: "Compare deux visites du même enfant : une variation trop forte est signalée.",
  logic_if: "Condition « si… alors… ».\nExemple : si œdèmes = oui, alors le statut doit être MAS.",
  who_flag: "Signale les z-scores impossibles selon l’OMS (ex. WHZ en dessous de −5 ou au-dessus de 5).",
  cross_compare: "Compare deux colonnes.\nExemple : la date de sortie doit être après la date d’admission.",
  diff_range: "L’écart entre deux colonnes doit rester dans une fourchette.",
  date_order: "Une date doit venir avant une autre.\nExemple : naissance avant visite.",
  date_window: "Le nombre de jours entre deux dates doit rester dans une fourchette.\nExemple : visite de suivi 5 à 9 jours après la précédente.",
  skip_logic: "Une question qui devait être sautée a quand même une réponse.",
  digit_heaping: "Trop de mesures finissant par 0 ou 5 : signe de valeurs arrondies.",
  below_lod: "Valeur sous la limite de détection du laboratoire.",
};

const RULE_ACTION_HELP_FR: Record<RuleAction, string> = {
  flag: "Signaler : la valeur reste, mais elle est marquée pour vérification. Le choix le plus sûr.",
  recode_missing: "Vider : la valeur fausse est remplacée par « pas de valeur ».",
  drop: "Exclure : toute la ligne est retirée du tableau propre. À utiliser avec prudence.",
  winsorize: "Ramener à la limite : une valeur trop grande devient la valeur maximum permise (et pareil pour le minimum).",
  dedupe: "Garder une seule ligne parmi les doublons.",
};

const DERIVED_KIND_HELP_FR: Record<DerivedKind, string> = {
  lag_delta: "Différence avec la visite précédente du même enfant.\nExemple : poids aujourd’hui − poids la semaine dernière.",
  lag_pct: "Variation en % par rapport à la visite précédente.",
  gain_kgd: "Gain de poids en grammes par kg et par jour (suivi CMAM). Il faut une date ou un nombre de jours entre les visites.",
  first_by_id: "La valeur à la première visite (admission).",
  last_by_id: "La valeur à la dernière visite (sortie).",
  cut_bin: "Range les valeurs dans des classes.\nExemple : âge en 6–11, 12–23, 24–59 mois.",
  date_diff: "Le nombre de jours entre deux dates (durée de séjour, délai).",
  who_zscore: "Calcule les z-scores OMS 2006 : taille-pour-âge (HAZ), poids-pour-âge (WAZ), poids-pour-taille (WHZ), IMC (BMIZ) et PB (ACAZ).",
  cmam_status:
    "Statut nutritionnel :\n• MAS si PB < 115 mm, WHZ < −3 ou œdèmes\n• MAM si PB entre 115 et 124 mm, ou WHZ entre −3 et −2\n• sinon Normal.",
  formula: "Un calcul que vous écrivez vous-même (comme gen / egen dans Stata).\nExemple : if(missing(poids_sortie), 0, 1).",
};

const VARIABLE_TYPE_HELP_FR: Record<VariableType, string> = {
  numeric: "Nombre : pour les calculs, les plages et les z-scores.",
  categorical: "Catégorie : une réponse parmi une liste (village, sexe…). Sert à compter.",
  text: "Texte libre (commentaires). Peu de contrôles possibles.",
  date: "Date : pour l’ordre des visites et les durées.",
  id: "Identifiant : reconnaît chaque enfant ou chaque questionnaire.",
  binary: "Oui / non (ou 0 / 1) : consentement, œdèmes…",
};

const VARIABLE_ROLE_LABEL_FR: Record<VariableRole, string> = {
  ID: "Identifiant",
  Anthropometry: "Anthropométrie",
  Demographic: "Démographie",
  Economic: "Économie",
  Socioeconomic: "Socio-économie",
  Outcome: "Résultat (outcome)",
  Experimental: "Expérimental",
  Ethics: "Éthique",
  Other: "Autre",
};

const VARIABLE_ROLE_HELP_FR: Record<VariableRole, string> = {
  ID: "Ce qui reconnaît chaque enfant : sert à relier les visites et à corriger une ligne.",
  Anthropometry: "Les mesures de l’enfant : poids (kg), taille (cm), PB (mm), œdèmes, z-scores.",
  Demographic: "Le profil : âge, sexe, village, ménage…",
  Economic: "Revenus, dépenses, biens du ménage.",
  Socioeconomic: "Éducation, statut social, indices.",
  Outcome: "Ce que l’étude veut mesurer. Exemple : le statut MAS / MAM.",
  Experimental: "Le groupe ou le traitement reçu (bras d’étude, dose).",
  Ethics: "Consentement, confidentialité.",
  Other: "Pas encore classée.",
};

/** Aide détaillée de chaque moteur : à quoi il sert, quand l'ajouter, ce qu'il produit. */
const ENGINE_HELP_FR: Record<RuleEngineId, string> = {
  who_zscore:
    "À quoi ça sert : savoir si un enfant est maigre, petit pour son âge ou trop léger, en le comparant aux enfants de référence de l’OMS.\nCe qu’il faut : sexe, âge, poids (kg), taille (cm) ; PB et œdèmes si vous les avez.\nCe qu’il ajoute : les colonnes haz (taille-âge), waz (poids-âge), whz (poids-taille), bmiz, acaz, le statut MAS / MAM, et des contrôles qui signalent les z-scores impossibles (ex. WHZ < −5).\nComment lire : un z-score sous −2 = forme modérée, sous −3 = forme sévère.",
  nutrition:
    "À quoi ça sert : suivre un enfant vu plusieurs fois (programme CMAM, cohorte).\nCe qu’il faut : l’identifiant de l’enfant et la visite (ou la date), choisis en haut du catalogue.\nCe qu’il ajoute : contrôle des doubles mesures (poids, taille, PB mesurés deux fois), variation entre deux visites, gain de poids en g/kg/jour, valeurs à l’admission et à la sortie.",
  program_outcomes:
    "À quoi ça sert : classer chaque enfant et vérifier la fin de sa prise en charge.\nCe qu’il ajoute : le statut MAS (PB < 115 mm, WHZ < −3 ou œdèmes), MAM (PB 115–124 mm ou WHZ entre −3 et −2) ou Normal, et des contrôles de sortie : sortie avant l’admission, durée de séjour au-delà de 180 jours, issue « guéri » avec une date de décès…",
  rutf:
    "À quoi ça sert : contrôler les sachets d’aliment thérapeutique (ATPE / RUTF / Plumpy’Nut).\nCe qu’il ajoute : nombre de sachets plausible (0 à 150), sachets consommés jamais supérieurs aux sachets donnés, pas de sachets notés si l’enfant n’a pas reçu d’ATPE.",
  adverse_events:
    "À quoi ça sert : pour les essais cliniques. Si un événement indésirable (maladie, réaction…) est noté, tout doit être rempli : description, date, gravité. La date doit venir après l’inclusion.",
  id_corrections:
    "À quoi ça sert : corriger une valeur précise sur une ligne précise, par exemple un identifiant mal tapé.\nRien n’est deviné : vous dites quelle ligne (par sa valeur dans une colonne) et quelle nouvelle valeur. Vous pouvez aussi importer une liste de corrections en CSV.",
  vitals:
    "À quoi ça sert : repérer les constantes impossibles (pouls, tension, température, saturation SpO₂, respiration, IMC).\nUne valeur hors des limites est signalée, pas effacée.",
  blood_pressure:
    "À quoi ça sert : vérifier la tension artérielle. La tension haute (systolique) doit être plus grande que la basse (diastolique), avec un écart normal de 20 à 80 mmHg.",
  clinical_dates:
    "À quoi ça sert : vérifier l’ordre des dates (naissance avant la visite, admission avant la sortie) et calculer l’âge à partir des dates quand c’est possible.",
  skip_logic:
    "À quoi ça sert : dans un questionnaire, quand la réponse à une question filtre est « Non », les questions qui suivent doivent rester vides.\nExemple : « A reçu un traitement ? = Non » → « Quel traitement ? » doit être vide. Une réponse à cet endroit est signalée.",
  survey_likert:
    "À quoi ça sert : contrôler les notes d’accord ou de satisfaction. Elles doivent rester entre 1 et 5 (ou 1 et 7 si le nom de la colonne le dit).",
  digit_heaping:
    "À quoi ça sert : repérer les mesures arrondies. Si trop de PB ou de tailles finissent par 0 ou 5, l’enquêteur a sans doute arrondi au lieu de lire la mesure exacte.\nÀ utiliser pour juger la qualité du travail de terrain.",
  lab_lod:
    "À quoi ça sert : pour les résultats de laboratoire. Repère les résultats notés « < seuil » ou plus petits que la limite de détection, qui ne sont pas de vrais nombres.",
};

/** Aide de chaque bloc du rapport. */
const REPORT_BLOCK_HELP_FR: Record<ReportBlockKind, string> = {
  heading: "Un titre pour séparer les parties du rapport (ex. « Résultats »).",
  text: "Un paragraphe que vous écrivez : contexte, méthode, interprétation des chiffres.",
  kpis: "Les chiffres clés, au choix : N, colonnes, lignes sans problème, MAS / MAM / MAG, ou une moyenne ou un % sur la variable de votre choix (bouton « Choisir les indicateurs »). À mettre en début de rapport.",
  completeness:
    "Pour chaque colonne, la part des cases remplies. Montre au lecteur la qualité de la collecte.",
  histogram:
    "La répartition d’une mesure (âge, PB, WHZ…) en barres. Utile pour voir si les valeurs sont normales ou si beaucoup d’enfants sont sous un seuil.",
  frequencies:
    "Combien d’enfants par réponse, en nombre et en %. Exemple : statut MAS / MAM / Normal, village, sexe.",
  crosstab:
    "Croise deux colonnes. Exemple : statut nutritionnel selon le sexe ou le village. Montre où la malnutrition est la plus forte.",
  stacked: "La part de chaque réponse dans chaque groupe, chaque barre faisant 100 %. Exemple : MAS / MAM / normal par village.",
  boxplot: "Compare une mesure entre groupes : médiane, quartiles et valeurs isolées. Exemple : poids selon le bras d’essai.",
  means: "La moyenne d’une mesure par groupe avec son intervalle de confiance à 95 %. Exemple : glycémie selon le traitement.",
  scatter: "Le lien entre deux mesures, avec la droite de tendance et le coefficient r. Exemple : taille et poids.",
  timeline: "Le nombre de fiches par jour, semaine ou mois, et si vous voulez la moyenne d’une mesure. Exemple : avancement de la collecte.",
  pyramid: "La répartition par âge et par sexe de l’échantillon.",
  map: "Les fiches placées par leurs coordonnées GPS, arrondies pour protéger les ménages.",
  zscore: "La distribution d’un z-score (WHZ, HAZ, WAZ) comparée à la courbe de référence OMS.",
  survival: "La part de sujets encore sans événement au fil du suivi (Kaplan-Meier). Pour les essais cliniques et les cohortes.",
  correlation: "Les coefficients de corrélation entre plusieurs mesures, en carte de chaleur.",
  codebook: "La liste des colonnes avec leur nom lisible et leur type. Sert d’annexe au rapport.",
  rules: "La liste des contrôles appliqués aux données. Prouve au lecteur que les données ont été nettoyées et comment.",
};

/** Textes bilingues : chaque lecture renvoie la langue choisie (voir lib/i18n). */
export const HELP = bilingual(HELP_FR, HELP_EN);
export const RULE_KIND_HELP = bilingual(RULE_KIND_HELP_FR, RULE_KIND_HELP_EN);
export const RULE_ACTION_HELP = bilingual(RULE_ACTION_HELP_FR, RULE_ACTION_HELP_EN);
export const DERIVED_KIND_HELP = bilingual(DERIVED_KIND_HELP_FR, DERIVED_KIND_HELP_EN);
export const VARIABLE_TYPE_HELP = bilingual(VARIABLE_TYPE_HELP_FR, VARIABLE_TYPE_HELP_EN);
export const VARIABLE_ROLE_LABEL = bilingual(VARIABLE_ROLE_LABEL_FR, VARIABLE_ROLE_LABEL_EN);
export const VARIABLE_ROLE_HELP = bilingual(VARIABLE_ROLE_HELP_FR, VARIABLE_ROLE_HELP_EN);
export const ENGINE_HELP = bilingual(ENGINE_HELP_FR, ENGINE_HELP_EN);
export const REPORT_BLOCK_HELP = bilingual(REPORT_BLOCK_HELP_FR, REPORT_BLOCK_HELP_EN);
