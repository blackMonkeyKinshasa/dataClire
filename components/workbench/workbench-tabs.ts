import {
  BarChart3,
  Code2,
  Database,
  FileCheck2,
  FileText,
  History,
  SlidersHorizontal,
  Table,
  Upload,
} from "lucide-react";
import { HELP } from "@/lib/help/copy";
import { tr } from "@/lib/i18n";
import type { WorkbenchTab } from "@/types";

export interface WorkbenchTabItem {
  id: WorkbenchTab;
  label: string;
  icon: typeof Table;
  help: string;
  tip: string;
}

/** Étapes du projet (cf. docs/ARCHITECTURE.md). */
export function workbenchTabs(): WorkbenchTabItem[] {
  return [
    { id: "eda", label: tr("Exploration (EDA)", "Exploration (EDA)"), icon: BarChart3, help: HELP.workbench.eda, tip: tr("Voir un aperçu de chaque variable : valeurs manquantes, répartitions, graphiques", "See an overview of each variable: missing values, distributions, charts") },
    { id: "codebook", label: tr("Dictionnaire", "Dictionary"), icon: Database, help: HELP.workbench.codebook, tip: tr("Décrire et renommer les variables (type, unité, libellé)", "Describe and rename the variables (type, unit, label)") },
    { id: "rules", label: tr("Moteur de règles", "Rules engine"), icon: SlidersHorizontal, help: HELP.workbench.rules, tip: tr("Choisir les contrôles de qualité et de cohérence appliqués aux données", "Choose the quality and consistency checks applied to the data") },
    { id: "data", label: tr("Matrice", "Data grid"), icon: Table, help: HELP.workbench.data, tip: tr("Parcourir le tableau et corriger les anomalies une à une", "Browse the table and fix issues one by one") },
    { id: "report", label: tr("Rédacteur", "Report writer"), icon: FileText, help: HELP.workbench.report, tip: tr("Composer le rapport final et l'exporter (Word, PowerPoint, Excel, PDF)", "Build the final report and export it (Word, PowerPoint, Excel, PDF)") },
    { id: "script", label: tr("Traducteur code", "Code translator"), icon: Code2, help: HELP.workbench.script, tip: tr("Obtenir le même nettoyage en code R, Python, Stata ou SPSS", "Get the same cleaning as R, Python, Stata or SPSS code") },
    { id: "audit", label: tr("Audit trail", "Audit trail"), icon: History, help: HELP.workbench.audit, tip: tr("Voir l'historique de chaque modification faite aux données", "See the history of every change made to the data") },
    { id: "export", label: tr("Export", "Export"), icon: FileCheck2, help: HELP.workbench.export, tip: tr("Télécharger le fichier nettoyé et le rapport d'audit", "Download the cleaned file and the audit report") },
    { id: "import", label: tr("Sources", "Sources"), icon: Upload, help: HELP.workbench.import, tip: tr("Changer ou recharger la source de données", "Change or reload the data source") },
  ];
}

/** Les étapes regroupées dans le menu latéral : comprendre → nettoyer → livrer → suivre. */
export function workbenchGroups(): Array<{ id: string; label: string; tabs: WorkbenchTab[] }> {
  return [
    { id: "explore", label: tr("Comprendre", "Understand"), tabs: ["eda", "codebook"] },
    { id: "clean", label: tr("Nettoyer", "Clean"), tabs: ["rules", "data"] },
    { id: "deliver", label: tr("Livrer", "Deliver"), tabs: ["report", "export", "script"] },
    { id: "follow", label: tr("Suivre", "Follow up"), tabs: ["audit", "import"] },
  ];
}
