import { bilingual } from "@/lib/i18n";
import {
  DERIVED_KIND_HELP_EN,
  HELP_EN,
  RULE_ACTION_HELP_EN,
  RULE_KIND_HELP_EN,
  VARIABLE_ROLE_HELP_EN,
  VARIABLE_ROLE_LABEL_EN,
  VARIABLE_TYPE_HELP_EN,
} from "@/lib/help/copy-en";
import type { DerivedKind, RuleAction, RuleKind, VariableRole, VariableType } from "@/types";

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
    section:
      "Le dictionnaire décrit chaque colonne : son nom lisible, son type, ses limites et ses codes de non-réponse.\nModifiez-le, puis cliquez « Synchroniser » pour appliquer vos changements aux données.",
    remove:
      "Retire la colonne du projet. Après « Synchroniser », elle disparaît aussi des données, des règles et des calculs qui l’utilisent.",
    mapping:
      "Renommer plusieurs colonnes d’un coup avec un fichier (ancien nom → nouveau nom).\nPratique après un export KoboToolbox aux noms très longs.",
    label: "Le nom lisible de la colonne, affiché dans les tableaux et le rapport.\nExemple : « PB / MUAC (mm) » au lieu de pb_mm.",
    type: "Ce que contient la colonne :\n• nombre (pour les calculs)\n• catégorie (pour compter les réponses)\n• oui/non\n• date\n• identifiant.",
    role:
      "À quoi sert la colonne dans l’étude : identifiant, mesure de l’enfant, profil (âge, sexe), résultat…\nCela range la colonne dans le rapport. Les calculs ne changent pas.",
    minMax: "La plus petite et la plus grande valeur possibles.\nUne valeur en dehors est signalée (si la règle de plage est active).",
    sentinels:
      "Les codes qui veulent dire « pas de réponse », séparés par des virgules.\nExemple : -99, 999, NA.",
  },
  report: {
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
      "Le type d’étude que vous menez.\nDataClira prépare alors les bons contrôles et met en avant les moteurs utiles. Par défaut : malnutrition des enfants de 6 à 59 mois.",
    name: "Le nom de votre projet. Il apparaît dans la liste des projets et sur les fichiers exportés.",
    discipline: "Le domaine de l’étude, en quelques mots. Sert seulement à classer vos projets.",
    description: "L’objectif de l’étude en une phrase. Il sera repris dans le rapport.\nExemple : « Dépistage PB des enfants de 6 à 59 mois, district de Kasongo, mars 2026 ».",
    file: "Votre fichier de données : CSV ou Excel, une ligne par enfant.\nColonnes utiles : âge en mois, sexe, poids (kg), taille (cm), PB (mm), œdèmes.\nSans fichier, un exemple de 16 enfants est chargé pour essayer.",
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
    sources:
      "Le fichier utilisé par ce projet. Pour travailler sur un autre fichier, créez un nouveau projet.",
    numeric:
      "La répartition des valeurs d’une colonne de nombres : moyenne, médiane, plus petite et plus grande valeur.\nUtile pour voir les valeurs bizarres avant de créer des règles.",
    frequencies:
      "Combien de fois chaque réponse apparaît.\nUne réponse très rare peut être une faute de frappe (ex. « Feminin » au lieu de « Féminin »).",
    crosstab:
      "Croiser deux colonnes pour compter les combinaisons.\nExemple : statut MAS / MAM / Normal selon le sexe.",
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

/** Textes bilingues : chaque lecture renvoie la langue choisie (voir lib/i18n). */
export const HELP = bilingual(HELP_FR, HELP_EN);
export const RULE_KIND_HELP = bilingual(RULE_KIND_HELP_FR, RULE_KIND_HELP_EN);
export const RULE_ACTION_HELP = bilingual(RULE_ACTION_HELP_FR, RULE_ACTION_HELP_EN);
export const DERIVED_KIND_HELP = bilingual(DERIVED_KIND_HELP_FR, DERIVED_KIND_HELP_EN);
export const VARIABLE_TYPE_HELP = bilingual(VARIABLE_TYPE_HELP_FR, VARIABLE_TYPE_HELP_EN);
export const VARIABLE_ROLE_LABEL = bilingual(VARIABLE_ROLE_LABEL_FR, VARIABLE_ROLE_LABEL_EN);
export const VARIABLE_ROLE_HELP = bilingual(VARIABLE_ROLE_HELP_FR, VARIABLE_ROLE_HELP_EN);
