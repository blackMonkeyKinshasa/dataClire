import type { DerivedKind, RuleAction, RuleKind, VariableRole, VariableType } from "@/types";

export const HELP = {
  engines: {
    catalog:
      "Un moteur propose un lot de règles prêtes à l’emploi (tension, dates, OMS…). Cliquez « Ajouter », choisissez les colonnes concernées, puis validez ; vous pourrez les désactiver une par une ensuite.",
    search:
      "Filtre les moteurs et les règles déjà créées. Utile pour retrouver z-score OMS, RUTF, EI, tension, etc.",
    idVar:
      "Colonne qui identifie le même sujet d’une visite à l’autre (ID, uuid, participant). Obligatoire pour les moteurs de suivi panel.",
    orderVar:
      "Colonne qui ordonne les visites (numéro de visite ou date). Sert aux gains, lags et deltas entre passages.",
  },
  patches: {
    section:
      "Corrige une cellule quand une clé égale une valeur (ex. uuid erroné → ID corrigé). À utiliser pour des patches ponctuels, pas pour une règle générale.",
    matchVar: "Variable lue pour trouver la ligne (souvent uuid ou ID sujet).",
    matchValue: "Valeur exacte à chercher. Respectez la casse et les zéros.",
    setVar: "Colonne qui sera modifiée quand la condition est vraie.",
    setValue: "Nouvelle valeur écrite dans la colonne corrigée.",
    note: "Mémo pour l’audit (ex. « correction terrain vague 2 »). N’affecte pas le calcul.",
    csv: "CSV avec colonnes match_var, match_value, set_var, set_value, note. Importez un lot de corrections d’un coup.",
  },
  derived: {
    section:
      "Crée des colonnes calculées (gain, lag, z-scores OMS, tranches…). Elles s’ajoutent au codebook et au pipeline.",
    name: "Nom technique de la nouvelle variable (sans espaces). Ex. wgain_w, haz.",
    label: "Libellé affiché dans le rapport et le dictionnaire.",
    kind: "Type de calcul. Choisissez selon le besoin : écart vs visite précédente, gain g/kg/j, z-scores OMS, découpage en classes…",
    source: "Variable numérique ou date servant de base au calcul.",
    scale: "Multiplicateur d’unité (ex. 1000 pour passer kg → g dans un lag).",
    gainDays:
      "Si aucune date n’est fournie, intervalle fixe entre deux visites (souvent 7 jours en nutrition).",
    gainDate: "Date réelle de mesure. Préférez-la à l’intervalle fixe pour un gain g/kg/jour précis.",
    cuts: "Seuils de classes séparés par des virgules (ex. 18, 25, 40 pour l’IMC).",
    whoSex: "Sexe pour les tables LMS OMS (1/2, M/F, masculin/féminin…). Obligatoire.",
    whoAge: "Âge de l’enfant. L’unité (jours/mois/années) doit correspondre aux données.",
    whoAgeUnit: "Unité de la colonne âge. Les tables OMS 2006 sont jour par jour en interne.",
    whoWeight: "Poids en kg. Nécessaire pour waz, whz, bmiz.",
    whoHeight: "Taille/longueur en cm. Nécessaire pour haz, whz, bmiz.",
    whoMuac: "Périmètre brachial (cm). Optionnel ; produit acaz si renseigné.",
  },
  rule: {
    name: "Nom lisible dans la liste et l’audit trail.",
    target: "Colonne inspectée par la règle.",
    kind: "Famille de contrôle. Chaque type demande des paramètres différents (sentinelles, plage, skip logic…).",
    action:
      "Que faire si la règle est vraie : signaler (recommandé), recoder en manquant, exclure la ligne, winsoriser ou dédupliquer.",
    sentinel:
      "Codes « manquant » saisis à la place d’une vraie valeur (souvent -99, 999, 88). À lister séparés par des virgules.",
    range: "Plage de plausibilité. Hors min/max → anomalie (ex. âge 0–120).",
    equals: "Valeur exacte attendue ou à signaler (ex. consentement = 0).",
    threshold: "Écart maximum toléré entre deux mesures répétées.",
    panelDelta: "Variation autorisée entre deux visites du même sujet (gain/perte de poids, etc.).",
    skipLogic:
      "Si la condition filtre est vraie, le détail (variable cible) doit rester vide — sinon incohérence.",
    digits: "Derniers chiffres à signaler (ex. 0 et 5 = arrondis fréquents en anthropométrie).",
    lod: "Seuil analytique : valeurs en dessous (ou notées « < seuil ») sont signalées.",
  },
  codebook: {
    section:
      "Éditez le dictionnaire sans toucher aux données tout de suite. Synchroniser applique type, plages, sentinelles et suppressions au pipeline. Le rôle sert surtout à classer la variable dans l’analyse et le rapport.",
    remove:
      "Retire la variable du dictionnaire. À la synchronisation, la colonne disparaît aussi des données, règles et dérivées liées.",
    mapping:
      "Renomme des colonnes en lot via CSV/Excel (actuel → nouveau). Utile après export Kobo pour des noms propres.",
    label: "Libellé humain affiché dans les tableaux et le rapport (peut différer du nom technique).",
    type: "Nature de la colonne : numeric pour les calculs, categorical/binary pour les fréquences, date pour les ordres, id pour le suivi.",
    role:
      "À quoi sert cette variable dans l’étude (identité, démographie, résultat…). Ce n’est pas le type de données : ça range la colonne pour le rapport, l’export codebook et quelques contrôles (ID, éthique). Ça ne change pas les calculs numériques.",
    minMax: "Bornes de validité pour les numériques. Hors plage → signalé si une règle de plage est active.",
    sentinels:
      "Valeurs à traiter comme manquantes (ex. -99, 999, NA). Séparez par des virgules.",
  },
  report: {
    title: "Titre principal du document exporté (Word, PPT, PDF…). ",
    subtitle: "Contexte court : vague, site, période.",
    authors: "Noms ou équipe qui apparaîtront en couverture.",
    groups:
      "Regroupe des dizaines de variables sous un nom (ex. « Profil socio-démographique ») pour alléger le rapport — ce n’est pas automatique.",
    blocks:
      "Chaque bloc (KPI, histogramme, texte…) s’insère dans le document. Glissez ou cliquez « + ».",
  },
  onboarding: {
    name: "Nom du projet dans le tableau de bord et les exports.",
    discipline: "Domaine de recherche (affiche un badge ; aide à classer vos études).",
    description: "Objectif ou protocole en une phrase — repris dans le rapport.",
    file: "CSV ou Excel. Colonnes attendues : âge en mois, sexe, poids (kg), taille (cm), PB/MUAC (mm), œdèmes. Sans fichier, le jeu démo de dépistage est chargé.",
  },
  workbench: {
    eda: "Exploration visuelle : complétude, distributions, tableaux croisés — avant de figer les règles.",
    data: "Matrice des lignes après pipeline (anomalies et flags visibles).",
    codebook: "Dictionnaire : types, rôles, sentinelles, mapping de colonnes.",
    rules: "Moteurs et règles de nettoyage opt-in. Rien ne s’applique sans activation.",
    script: "Génère le code R / Stata / Python / SPSS équivalent aux règles actives.",
    audit: "Historique des actions sur le projet (provenance).",
    report: "Composez et exportez un rapport Word, PowerPoint, Excel, HTML ou PDF.",
    export: "Téléchargez les fichiers propres et le codebook.",
    import: "Revoir la source du fichier (CSV, Excel, jeu démo de dépistage…).",
  },
  eda: {
    completeness:
      "Pourcentage de lignes avec une valeur renseignée (non vide). Un manquant n’est une anomalie que si une règle « Champ obligatoire » est active — sinon c’est juste une cellule vide (souvent normale en enquête).",
    sources:
      "Fichier actuellement chargé et connecteurs prévus. Pour changer de jeu, créez un nouveau projet.",
    numeric:
      "Histogramme et résumé (moyenne, médiane, écart-type, quartiles) pour une variable numérique. Utile pour repérer asymétrie et extrêmes avant les règles d’outliers.",
    frequencies:
      "Effectifs par modalité d’une variable catégorielle ou binaire. Les barres longues = modalités dominantes ; les très petites peuvent être des erreurs de saisie.",
    crosstab:
      "Compte croisé de deux variables catégorielles (lignes × colonnes). Sert à voir les associations brutes avant analyse plus poussée.",
  },
} as const;

export const RULE_KIND_HELP: Record<RuleKind, string> = {
  required:
    "Champ obligatoire : signale (ou exclut) les lignes où la variable est vide / NA. À utiliser pour « non null », pas la sentinelle.",
  sentinel:
    "Codes manquants explicites (−99, 999, 88…) à traiter comme NA. Ne détecte pas les cellules déjà vides — pour ça, choisissez « Champ obligatoire ».",
  range: "Vérifie qu’une mesure reste dans une plage plausible (âge, tension, IMC…).",
  equals: "Cherche une valeur exacte (ex. code erreur = 88).",
  outlier_iqr: "Détecte les extrêmes via l’écart interquartile. Utile en premier passage exploratoire.",
  outlier_z: "Extrêmes via Z-score. Plus sensible que l’IQR sur petits échantillons.",
  duplicate: "Repère les lignes en double sur la/les colonnes choisies.",
  consent: "Contrôle éthique : consentement manquant ou refusé.",
  repeat_diff: "Compare deux mesures du même item (double saisie, retest).",
  panel_delta: "Variation entre deux visites du même ID (gain/perte).",
  logic_if: "Cohérence conditionnelle : si A alors B doit être vrai.",
  who_flag: "Flags sur z-scores OMS déjà calculés (hors bornes OMS).",
  cross_compare: "Compare deux colonnes (A > B, A ≤ B…).",
  diff_range: "L’écart A−B doit rester dans une fourchette.",
  date_order: "Une date doit précéder / suivre une autre (naissance ≤ visite).",
  date_window: "Écart en jours entre deux dates (fenêtre de visite).",
  skip_logic: "Si le filtre est actif, le détail doit être vide (questionnaire skip).",
  digit_heaping: "Préférence pour 0/5 en fin de mesure (anthropométrie).",
  below_lod: "Valeurs sous la limite de détection analytique.",
};

export const RULE_ACTION_HELP: Record<RuleAction, string> = {
  flag: "Marque l’anomalie sans modifier la valeur — recommandé pour auditer.",
  recode_missing: "Remplace la valeur fautive par manquant (NA).",
  drop: "Retire toute la ligne du jeu nettoyé. À utiliser avec prudence.",
  winsorize: "Ramène la valeur à la borne min/max au lieu de la supprimer.",
  dedupe: "Conserve une seule ligne parmi les doublons détectés.",
};

export const DERIVED_KIND_HELP: Record<DerivedKind, string> = {
  lag_delta: "Écart vs la visite précédente du même sujet (ex. poids actuel − précédent).",
  lag_pct: "Variation en % vs la visite précédente.",
  gain_kgd: "Gain pondéral en g/kg/jour (nutrition / CMAM). Prévoir date ou intervalle en jours.",
  first_by_id: "Valeur à la première visite (baseline).",
  last_by_id: "Valeur à la dernière visite (sortie).",
  cut_bin: "Découpe une numérique en classes selon vos seuils.",
  date_diff: "Durée entre deux dates (âge, séjour, délai).",
  who_zscore: "Calcule haz, waz, whz, bmiz (± acaz) avec les tables LMS OMS 2006.",
  cmam_status:
    "Statut nutritionnel OMS/CMAM : MAS si PB < 115 mm, WHZ < −3 ou œdèmes ; MAM si PB 115–124 mm ou WHZ entre −3 et −2 ; sinon Normal.",
};

export const VARIABLE_TYPE_HELP: Record<VariableType, string> = {
  numeric: "Nombres pour stats, outliers, gains, z-scores.",
  categorical: "Modalités (pays, groupe). Fréquences et tableaux croisés.",
  text: "Texte libre. Peu de règles numériques.",
  date: "Dates pour ordres, fenêtres et durées.",
  id: "Identifiant sujet / observation. Sert au panel et aux patches.",
  binary: "Oui/non ou 0/1 (consentement, exposition).",
};

export const VARIABLE_ROLE_LABEL: Record<VariableRole, string> = {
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

export const VARIABLE_ROLE_HELP: Record<VariableRole, string> = {
  ID: "Clé qui relie les lignes d’un même sujet (panel, corrections, dérivées).",
  Anthropometry: "Mesures nutritionnelles de l’enfant : poids (kg), taille (cm), PB/MUAC (mm), œdèmes, z-scores.",
  Demographic: "Profil des personnes : âge, sexe, ménage, lieu…",
  Economic: "Revenus, dépenses, actifs, consommation.",
  Socioeconomic: "Éducation, statut social, indices composites.",
  Outcome: "Ce que l’étude cherche à mesurer ou expliquer (indicateur principal).",
  Experimental: "Bras, dose, intervention, exposition assignée.",
  Ethics: "Consentement, confidentialité — utile aux contrôles éthiques.",
  Other: "Pas encore classée, ou hors des catégories ci-dessus.",
};
