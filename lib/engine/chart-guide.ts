/**
 * Mode d'emploi de chaque graphique du rapport : à quoi il sert, ce qu'il demande,
 * ses limites et ce que deviennent ses exports. Affiché dans le menu « Graphiques »
 * et sous chaque graphique (jamais imprimé).
 */
import { tr } from "@/lib/i18n";
import type { ReportBlockKind } from "@/types";

export type ChartGuide = {
  label: string;
  hint: string;
  use: string;
  needs: string;
  limits: string[];
  exports: string;
};

const nativeExport = () =>
  tr(
    "Word et PowerPoint : graphique natif, modifiable, avec ses données. PDF / HTML : dessin vectoriel. Excel : le tableau.",
    "Word and PowerPoint: native, editable chart with its data. PDF / HTML: vector drawing. Excel: the table.",
  );
const imageExport = () =>
  tr(
    "Word, PowerPoint, PDF et HTML : image du graphique (non modifiable) et son tableau de chiffres. Excel : le tableau.",
    "Word, PowerPoint, PDF and HTML: picture of the chart (not editable) and its table of figures. Excel: the table.",
  );

export function chartGuide(kind: ReportBlockKind): ChartGuide | null {
  switch (kind) {
    case "completeness":
      return {
        label: tr("Complétude", "Completeness"),
        hint: tr("Cases remplies par variable", "Filled cells per variable"),
        use: tr("Montrer la qualité de la collecte : part des cases remplies, variable par variable ou par groupe condensé.", "Show collection quality: share of filled cells, variable by variable or per condensed group."),
        needs: tr("Les variables de votre choix (toutes par défaut).", "The variables of your choice (all by default)."),
        limits: [
          tr("Une case remplie n'est pas une case juste : la complétude ne dit rien de la qualité des valeurs.", "A filled cell is not a correct cell: completeness says nothing about the quality of values."),
          tr("Une question non posée (saut conditionnel) compte comme vide ici.", "A question not asked (skip logic) counts as empty here."),
          tr("Word / PowerPoint : 30 barres au plus.", "Word / PowerPoint: 30 bars at most."),
        ],
        exports: nativeExport(),
      };
    case "histogram":
      return {
        label: tr("Histogramme", "Histogram"),
        hint: tr("Répartition d'une mesure", "Distribution of a measurement"),
        use: tr("Voir comment se répartit une mesure (âge, poids, revenu…) : forme, étendue, regroupements, valeurs isolées.", "See how a measurement is spread (age, weight, income…): shape, range, clusters, isolated values."),
        needs: tr("Une variable numérique.", "One numeric variable."),
        limits: [
          tr("La forme dépend de la largeur des classes (choisie automatiquement, « ronde »).", "The shape depends on the class width (chosen automatically, “round”)."),
          tr("Ne compare pas des groupes : utilisez la boîte à moustaches.", "Does not compare groups: use the box plot."),
        ],
        exports: nativeExport(),
      };
    case "frequencies":
      return {
        label: tr("Fréquences", "Frequencies"),
        hint: tr("Effectif par réponse", "Count per answer"),
        use: tr("Compter les réponses d'une question à choix : sexe, village, statut…", "Count the answers to a choice question: sex, village, status…"),
        needs: tr("Une variable catégorielle ou oui / non.", "One categorical or yes / no variable."),
        limits: [
          tr("8 modalités au plus (les plus fréquentes) ; les autres ne sont pas montrées.", "8 categories at most (the most frequent); the others are not shown."),
          tr("Les cases vides apparaissent comme « Manquant ».", "Empty cells appear as “Missing”."),
        ],
        exports: nativeExport(),
      };
    case "crosstab":
      return {
        label: tr("Tableau croisé", "Cross table"),
        hint: tr("Deux variables catégorielles", "Two categorical variables"),
        use: tr("Croiser deux questions à choix (statut × sexe, réponse × village) en effectifs.", "Cross two choice questions (status × sex, answer × village) as counts."),
        needs: tr("Deux variables catégorielles différentes.", "Two different categorical variables."),
        limits: [
          tr("Effectifs bruts, pas de pourcentages ni de test statistique : pour comparer des proportions, voyez « Barres empilées à 100 % ».", "Raw counts, no percentages nor statistical test: to compare proportions, see “100% stacked bars”."),
          tr("Au-delà de 6 colonnes ou 20 lignes, Word / PowerPoint reçoivent le tableau seul.", "Beyond 6 columns or 20 rows, Word / PowerPoint get the table only."),
        ],
        exports: nativeExport(),
      };
    case "stacked":
      return {
        label: tr("Barres empilées à 100 %", "100% stacked bars"),
        hint: tr("Parts par groupe", "Shares per group"),
        use: tr("Comparer la composition de groupes de tailles différentes : part de MAS / MAM / normal par village, de réponses par région.", "Compare the make-up of groups of different sizes: share of SAM / MAM / normal per village, of answers per region."),
        needs: tr("Deux variables catégorielles : une barre par modalité de la première, découpée selon la seconde.", "Two categorical variables: one bar per category of the first, split by the second."),
        limits: [
          tr("Chaque barre fait 100 % : les effectifs disparaissent (ils restent dans le tableau). Un groupe de 5 fiches pèse autant qu'un groupe de 500.", "Each bar is 100%: counts disappear (they stay in the table). A group of 5 records weighs as much as a group of 500."),
          tr("12 barres et 8 parts au plus ; le reste est regroupé dans « Autres ».", "12 bars and 8 shares at most; the rest is grouped as “Other”."),
          tr("Pas de test : une différence visible n'est pas forcément significative.", "No test: a visible difference is not necessarily significant."),
        ],
        exports: imageExport(),
      };
    case "boxplot":
      return {
        label: tr("Boîte à moustaches", "Box plot"),
        hint: tr("Comparer une mesure entre groupes", "Compare a measurement across groups"),
        use: tr("Comparer la distribution d'une mesure entre groupes (bras d'essai, villages, sexes) : médiane, quartiles, valeurs isolées.", "Compare the distribution of a measurement across groups (trial arms, villages, sexes): median, quartiles, isolated values."),
        needs: tr("Une variable numérique ; une variable catégorielle pour les groupes (facultative).", "One numeric variable; one categorical variable for groups (optional)."),
        limits: [
          tr("Les points isolés sont au-delà de 1,5 × l'écart interquartile : à vérifier, pas forcément des erreurs.", "Isolated points lie beyond 1.5 × the interquartile range: to check, not necessarily errors."),
          tr("Groupes de moins de 5 valeurs non dessinés ; 12 groupes au plus.", "Groups with fewer than 5 values not drawn; 12 groups at most."),
          tr("Ne montre pas les effectifs (voir le tableau) ni de test de différence.", "Does not show counts (see the table) nor a difference test."),
        ],
        exports: imageExport(),
      };
    case "means":
      return {
        label: tr("Moyennes et IC à 95 %", "Means with 95% CI"),
        hint: tr("Comparer des moyennes avec leur précision", "Compare means with their precision"),
        use: tr("Comparer la moyenne d'une mesure entre groupes en montrant sa précision (intervalle de confiance à 95 %, loi de Student).", "Compare the mean of a measurement across groups, showing its precision (95% confidence interval, Student's t)."),
        needs: tr("Une variable numérique et une variable catégorielle.", "One numeric variable and one categorical variable."),
        limits: [
          tr("Des intervalles qui se chevauchent ne prouvent pas l'absence de différence (et l'inverse) : ce n'est pas un test.", "Overlapping intervals do not prove there is no difference (nor the reverse): this is not a test."),
          tr("Suppose des observations indépendantes ; ne tient pas compte d'un plan en grappes ou d'une pondération.", "Assumes independent observations; does not account for a cluster design or weights."),
          tr("Moyenne sensible aux valeurs extrêmes : regardez aussi la boîte à moustaches. Groupes d'une seule valeur exclus.", "Mean is sensitive to extreme values: also look at the box plot. Single-value groups left out."),
        ],
        exports: imageExport(),
      };
    case "scatter":
      return {
        label: tr("Nuage de points", "Scatter plot"),
        hint: tr("Relation entre deux mesures", "Link between two measurements"),
        use: tr("Voir le lien entre deux mesures (taille et poids, dose et réponse) avec la droite de tendance et le coefficient r de Pearson.", "See the link between two measurements (height and weight, dose and response) with the trend line and Pearson's r."),
        needs: tr("Deux variables numériques différentes ; une variable catégorielle pour la couleur (facultative).", "Two different numeric variables; one categorical variable for colour (optional)."),
        limits: [
          tr("Une corrélation ne prouve pas une cause.", "A correlation does not prove a cause."),
          tr("r ne mesure que les liens en ligne droite ; il est très sensible aux valeurs extrêmes. Peu fiable sous 30 points.", "r only measures straight-line links; it is very sensitive to extreme values. Unreliable under 30 points."),
          tr(`Au-delà de 3 000 points, une partie seulement est dessinée (les calculs portent sur tous).`, `Beyond 3,000 points, only part is drawn (the figures use all of them).`),
        ],
        exports: imageExport(),
      };
    case "timeline":
      return {
        label: tr("Courbe dans le temps", "Over time"),
        hint: tr("Fiches par jour, semaine ou mois", "Records per day, week or month"),
        use: tr("Suivre l'avancement de la collecte (fiches par période) ou l'évolution d'une moyenne dans le temps.", "Follow collection progress (records per period) or how a mean changes over time."),
        needs: tr("Une variable de type date ; une variable numérique dont suivre la moyenne (facultative).", "One date variable; one numeric variable whose mean to follow (optional)."),
        limits: [
          tr("Dates lues : AAAA-MM-JJ ou JJ/MM/AAAA ; les autres sont ignorées et comptées.", "Dates read: YYYY-MM-DD or DD/MM/YYYY; others are ignored and counted."),
          tr("400 périodes au plus : élargissez le regroupement si besoin.", "400 periods at most: widen the grouping if needed."),
          tr("Une moyenne sur une période de peu de fiches varie beaucoup.", "A mean over a period with few records swings a lot."),
        ],
        exports: imageExport(),
      };
    case "pyramid":
      return {
        label: tr("Pyramide des âges", "Age pyramid"),
        hint: tr("Âge × sexe", "Age × sex"),
        use: tr("Décrire la structure d'un échantillon par âge et sexe.", "Describe the age and sex structure of a sample."),
        needs: tr("Une variable numérique d'âge et une variable à exactement 2 modalités.", "A numeric age variable and a variable with exactly 2 categories."),
        limits: [
          tr("Refusée si la seconde variable n'a pas exactement 2 modalités.", "Refused if the second variable does not have exactly 2 categories."),
          tr("Effectifs, pas des taux : ne se compare pas à une population de référence sans pondération.", "Counts, not rates: cannot be compared with a reference population without weighting."),
          tr("40 tranches au plus ; âges négatifs ignorés.", "40 bands at most; negative ages ignored."),
        ],
        exports: imageExport(),
      };
    case "map":
      return {
        label: tr("Carte des fiches", "Map of records"),
        hint: tr("Points GPS", "GPS points"),
        use: tr("Voir où les fiches ont été collectées : couverture, zones oubliées, points aberrants.", "See where records were collected: coverage, missed areas, aberrant points."),
        needs: tr("Deux variables numériques : latitude et longitude (degrés décimaux) ; une variable de couleur (facultative).", "Two numeric variables: latitude and longitude (decimal degrees); one colour variable (optional)."),
        limits: [
          tr("Données personnelles : coordonnées arrondies à 2 décimales (≈ 1 km) par défaut. Plus précis, un point peut désigner un ménage.", "Personal data: coordinates rounded to 2 decimals (≈ 1 km) by default. More precise, a point can identify a household."),
          tr("Pas de fond de carte (aucune donnée envoyée à un service de cartes) : repères de latitude et longitude seulement.", "No base map (no data sent to a map service): latitude and longitude marks only."),
          tr("Points (0 ; 0) et hors limites ignorés.", "Points at (0; 0) and out of range ignored."),
        ],
        exports: imageExport(),
      };
    case "correlation":
      return {
        label: tr("Matrice de corrélations", "Correlation matrix"),
        hint: tr("Liens entre plusieurs mesures", "Links between several measurements"),
        use: tr("Repérer d'un coup d'œil quelles mesures varient ensemble (carte de chaleur des coefficients de Pearson).", "Spot at a glance which measurements move together (heat map of Pearson coefficients)."),
        needs: tr("De 2 à 12 variables numériques.", "From 2 to 12 numeric variables."),
        limits: [
          tr("Liens linéaires seulement ; pas de test de significativité ; une corrélation n'est pas une cause.", "Linear links only; no significance test; a correlation is not a cause."),
          tr("Chaque case utilise les fiches où les deux variables sont remplies : les effectifs varient d'une case à l'autre.", "Each cell uses the records where both variables are filled: counts vary from cell to cell."),
          tr("« — » sous 10 paires.", "“—” under 10 pairs."),
        ],
        exports: imageExport(),
      };
    case "zscore":
      return {
        label: tr("Z-scores vs référence OMS", "Z-scores vs WHO reference"),
        hint: tr("Nutrition : WHZ, HAZ, WAZ", "Nutrition: WHZ, HAZ, WAZ"),
        use: tr("Comparer la distribution d'un z-score anthropométrique à la courbe de référence OMS (moyenne 0, écart-type 1).", "Compare the distribution of an anthropometric z-score with the WHO reference curve (mean 0, SD 1)."),
        needs: tr("Une variable de z-score (WHZ, HAZ, WAZ…), par exemple calculée par les moteurs nutrition.", "One z-score variable (WHZ, HAZ, WAZ…), for example computed by the nutrition engines."),
        limits: [
          tr("Valeurs hors de [−5 ; 5] exclues (« flags » OMS).", "Values outside [−5; 5] left out (WHO “flags”)."),
          tr("Écart-type hors de 0,8 – 1,2 : signe de mesures ou d'âges imprécis (critère SMART).", "SD outside 0.8 – 1.2: a sign of imprecise measurements or ages (SMART criterion)."),
          tr("Refusé si la variable ne ressemble pas à un z-score. Ne remplace pas une enquête SMART pondérée.", "Refused if the variable does not look like a z-score. Does not replace a weighted SMART survey."),
        ],
        exports: imageExport(),
      };
    case "survival":
      return {
        label: tr("Courbe de survie (Kaplan-Meier)", "Survival curve (Kaplan-Meier)"),
        hint: tr("Essais cliniques, cohortes", "Clinical trials, cohorts"),
        use: tr("Suivre la part de sujets encore sans événement (décès, rechute, guérison…) au fil du suivi, par groupe.", "Follow the share of subjects still free of the event (death, relapse, recovery…) over follow-up, by group."),
        needs: tr("Une durée de suivi numérique, une variable d'événement (1 / 0, oui / non) et des groupes (facultatifs).", "A numeric follow-up time, an event variable (1 / 0, yes / no) and groups (optional)."),
        limits: [
          tr("Suppose une censure non informative (les perdus de vue ressemblent aux suivis).", "Assumes non-informative censoring (those lost to follow-up resemble those followed)."),
          tr("Pas de test du log-rank ni de modèle de Cox : comparer des courbes à l'œil ne suffit pas pour conclure.", "No log-rank test nor Cox model: comparing curves by eye is not enough to conclude."),
          tr("La fin de courbe repose sur peu de sujets ; 6 groupes au plus.", "The end of the curve rests on few subjects; 6 groups at most."),
        ],
        exports: imageExport(),
      };
    default:
      return null;
  }
}
