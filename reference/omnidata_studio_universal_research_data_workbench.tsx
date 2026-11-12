import React, { useState, useMemo } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle,
  Database,
  FileCode,
  FileSpreadsheet,
  Filter,
  Plus,
  RefreshCw,
  Search,
  Sliders,
  Trash2,
  Edit,
  Upload,
  Download,
  TrendingUp,
  X,
  FileText,
  ChevronRight,
  ShieldAlert,
  Info,
  Check,
  Code2,
  BarChart3,
  History,
  FileCheck2,
  Brain,
  Globe,
  Settings,
  Sparkles,
  Zap,
  SlidersHorizontal,
  Table
} from 'lucide-react';

// --- INITIAL MULTI-DISCIPLINARY SAMPLE DATASET ---
const INITIAL_DATASET = [
  {
    _id: 1,
    uuid: "a8f92b31-4c12-4e89-9a21-8271a001102f",
    subject_id: "PART-1001",
    country: "Kenya",
    age: 34,
    gender: "Female",
    income_usd: 450.50,
    education_years: 12,
    score_satisfaction: 4.2,
    treatment_group: "Control",
    consent_given: 1,
    survey_date: "2026-01-10",
    missing_flags: [],
    anomalies: []
  },
  {
    _id: 2,
    uuid: "c3d4e5f6-7a8b-9c0d-1e2f-3a4b5c6d7e8f",
    subject_id: "PART-1002",
    country: "Senegal",
    age: -99, // Sentinel Value for Missing
    gender: "Male",
    income_usd: 1250.00,
    education_years: 16,
    score_satisfaction: 4.8,
    treatment_group: "Treatment A",
    consent_given: 1,
    survey_date: "2026-01-12",
    missing_flags: ["age"],
    anomalies: ["Valeur sentinelle (-99) sur variable 'age'"]
  },
  {
    _id: 3,
    uuid: "f1e2d3c4-b5a6-9f8e-7d6c-5b4a3f2e1d0c",
    subject_id: "PART-1003",
    country: "Colombia",
    age: 142, // Outlier
    gender: "Non-binary",
    income_usd: 99999.00, // Potential Outlier / Out of range
    education_years: 8,
    score_satisfaction: 1.5,
    treatment_group: "Treatment B",
    consent_given: 1,
    survey_date: "2026-01-15",
    missing_flags: [],
    anomalies: ["Âge hors plage biologique (142)", "Revenu hors-norme (Outlier IQR)"]
  },
  {
    _id: 4,
    uuid: "9a8b7c6d-5e4f-3a2b-1c0d-9e8f7a6b5c4d",
    subject_id: "PART-1004",
    country: "India",
    age: 28,
    gender: "Female",
    income_usd: 620.00,
    education_years: 14,
    score_satisfaction: 3.9,
    treatment_group: "Control",
    consent_given: 0, // Ethics issue if response recorded
    survey_date: "2026-01-20",
    missing_flags: [],
    anomalies: ["Incohérence éthique: Consentement = 0 mais données renseignées"]
  },
  {
    _id: 5,
    uuid: "2b3c4d5e-6f7a-8b9c-0d1e-2f3a4b5c6d7e",
    subject_id: "PART-1005",
    country: "Kenya",
    age: 45,
    gender: "Male",
    income_usd: 510.00,
    education_years: 10,
    score_satisfaction: 3.5,
    treatment_group: "Treatment A",
    consent_given: 1,
    survey_date: "2026-01-22",
    missing_flags: [],
    anomalies: []
  }
];

// --- CODEBOOK DEFINITION (VARIABLE DICTIONARY) ---
const INITIAL_CODEBOOK = [
  { name: "subject_id", label: "Identifiant du Participant", type: "string", role: "ID", missingValues: ["NA", ""] },
  { name: "country", label: "Pays d'étude", type: "factor", role: "Demographic", missingValues: ["NA", "Unknown"] },
  { name: "age", label: "Âge révolu (années)", type: "numeric", role: "Demographic", min: 0, max: 120, missingValues: [-99, 999] },
  { name: "gender", label: "Genre déclaré", type: "factor", role: "Demographic", missingValues: ["NA"] },
  { name: "income_usd", label: "Revenu mensuel estimé ($)", type: "numeric", role: "Economic", min: 0, max: 20000, missingValues: [-999] },
  { name: "education_years", label: "Années de scolarité", type: "numeric", role: "Socioeconomic", min: 0, max: 30, missingValues: [] },
  { name: "score_satisfaction", label: "Echelle de Likert (1-5)", type: "numeric", role: "Outcome", min: 1, max: 5, missingValues: [] },
  { name: "treatment_group", label: "Bras d'intervention", type: "factor", role: "Experimental", missingValues: [] },
  { name: "consent_given", label: "Consentement éclairé signale", type: "binary", role: "Ethics", missingValues: [] }
];

// --- INITIAL CLEANING RULES ---
const INITIAL_RULES = [
  {
    id: "RULE-01",
    name: "Standardisation des valeurs manquantes",
    targetVar: "age",
    condition: "age == -99 | age == 999",
    action: "Recoder en NA / NaN",
    stata: "replace age = . if inlist(age, -99, 999)",
    r: "df <- df %>% mutate(age = ifelse(age %in% c(-99, 999), NA, age))",
    python: "df['age'] = df['age'].replace([-99, 999], np.nan)",
    spss: "RECODE age (-99, 999 = SYSMIS).",
    active: true
  },
  {
    id: "RULE-02",
    name: "Plafonnement et validation biologique de l'âge",
    targetVar: "age",
    condition: "age < 0 | age > 120",
    action: "Signaler comme valeur aberrante et flaguer",
    stata: "gen age_outlier = (age < 0 | age > 120) if !missing(age)",
    r: "df <- df %>% mutate(age_outlier = ifelse(age < 0 | age > 120, 1, 0))",
    python: "df['age_outlier'] = np.where((df['age'] < 0) | (df['age'] > 120), 1, 0)",
    spss: "COMPUTE age_outlier = (age < 0 OR age > 120).",
    active: true
  },
  {
    id: "RULE-03",
    name: "Vérification de la conformité éthique du consentement",
    targetVar: "consent_given",
    condition: "consent_given == 0",
    action: "Exclure ou marquer l'observation non valide",
    stata: "drop if consent_given == 0",
    r: "df <- df %>% filter(consent_given == 1)",
    python: "df = df[df['consent_given'] == 1]",
    spss: "SELECT IF (consent_given = 1).",
    active: true
  }
];

export default function App() {
  // Navigation
  const [activeTab, setActiveTab] = useState('eda'); // 'eda' | 'data' | 'codebook' | 'rules' | 'script' | 'audit' | 'export'
  const [dataset, setDataset] = useState(INITIAL_DATASET);
  const [codebook, setCodebook] = useState(INITIAL_CODEBOOK);
  const [rules, setRules] = useState(INITIAL_RULES);
  const [auditLog, setAuditLog] = useState([
    { timestamp: "2026-02-28 14:00", user: "Lead_PI", action: "Importation du dataset initial (ODK/Kobo Server)", details: "5 lignes, 11 variables importées." },
    { timestamp: "2026-02-28 14:05", user: "Data_Manager", action: "Exécution du contrôle Z-score sur 'income_usd'", details: "1 outlier potentiel identifié." }
  ]);

  // Selected Target Language for Script Translation
  const [targetLang, setTargetLang] = useState('r'); // 'r' | 'stata' | 'python' | 'spss'
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedRow, setSelectedRow] = useState(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isRuleModalOpen, setIsRuleModalOpen] = useState(false);

  // Form State
  const [formData, setFormData] = useState({});
  const [newRule, setNewRule] = useState({
    name: '',
    targetVar: 'age',
    condition: '',
    action: 'Recoder en NA',
    stata: '',
    r: '',
    python: '',
    spss: ''
  });

  // Toast Notification
  const [toast, setToast] = useState(null);
  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  };

  // Analytics Computation
  const stats = useMemo(() => {
    const totalRows = dataset.length;
    const totalVars = codebook.length;
    const totalAnomalies = dataset.reduce((acc, row) => acc + (row.anomalies ? row.anomalies.length : 0), 0);
    const validRows = dataset.filter(r => (!r.anomalies || r.anomalies.length === 0)).length;
    const completenessRate = totalRows ? ((validRows / totalRows) * 100).toFixed(1) : 0;

    return { totalRows, totalVars, totalAnomalies, validRows, completenessRate };
  }, [dataset, codebook]);

  // Filtered dataset
  const filteredDataset = useMemo(() => {
    return dataset.filter(row => {
      const query = searchTerm.toLowerCase();
      return (
        (row.subject_id && row.subject_id.toLowerCase().includes(query)) ||
        (row.country && row.country.toLowerCase().includes(query)) ||
        (row.uuid && row.uuid.toLowerCase().includes(query))
      );
    });
  }, [dataset, searchTerm]);

  // Auto-generate Open Science Code Snippet based on active rules
  const generatedScript = useMemo(() => {
    const activeRules = rules.filter(r => r.active);
    if (targetLang === 'r') {
      return `# ========================================================\n# SCRIPT DE NETTOYAGE GENERATE PAR OMNIDATA BENCHWORK (R)\n# Standards Open Science & Reproductibilité\n# ========================================================\nlibrary(tidyverse)\nlibrary(janitor)\n\n# 1. Chargement des données brutes\nraw_data <- read_csv("data_raw.csv") %>%\n  clean_names()\n\n# 2. Pipeline de nettoyage & validation\nclean_data <- raw_data %>%\n` +
        activeRules.map(r => `  # ${r.name}\n  ${r.r}`).join("\n\n") +
        `\n\n# 3. Sauvegarde du jeu de données propre\nwrite_rds(clean_data, "data_cleaned.rds")\nwrite_csv(clean_data, "data_cleaned.csv")`;
    } else if (targetLang === 'stata') {
      return `* ========================================================\n* SCRIPT DE NETTOYAGE GENERATE PAR OMNIDATA BENCHWORK (STATA)\n* ========================================================\nversion 17\nclear all\nimport delimited "data_raw.csv", bindquote(strict)\n\n` +
        activeRules.map(r => `* ${r.name}\n${r.stata}`).join("\n\n") +
        `\n\nsave "data_cleaned.dta", replace`;
    } else if (targetLang === 'python') {
      return `# ========================================================\n# SCRIPT DE NETTOYAGE GENERATE PAR OMNIDATA BENCHWORK (PYTHON)\n# ========================================================\nimport pandas as pd\nimport numpy as np\n\ndf = pd.read_csv("data_raw.csv")\n\n` +
        activeRules.map(r => `# ${r.name}\n${r.python}`).join("\n\n") +
        `\n\ndf.to_csv("data_cleaned.csv", index=False)\nprint("Processing Complete. Rows remaining:", len(df))`;
    } else {
      return `* ========================================================\n* SCRIPT DE NETTOYAGE GENERATE PAR OMNIDATA BENCHWORK (SPSS)\n* ========================================================\nGET DATA  /TYPE=TXT\n  /FILE="data_raw.csv"\n  /DELIMITERS=",".\n\n` +
        activeRules.map(r => `* ${r.name}.\n${r.spss}`).join("\n\n") +
        `\nSAVE OUTFILE='data_cleaned.sav'.\nEXECUTE.`;
    }
  }, [rules, targetLang]);

  // Add rule submit
  const handleAddRule = (e) => {
    e.preventDefault();
    const createdRule = {
      id: `RULE-0${rules.length + 1}`,
      ...newRule,
      active: true
    };
    setRules([...rules, createdRule]);
    setAuditLog([
      { timestamp: new Date().toISOString().replace('T', ' ').substring(0, 16), user: "Research_User", action: `Ajout Règle: ${newRule.name}`, details: `Cible: ${newRule.targetVar}` },
      ...auditLog
    ]);
    setIsRuleModalOpen(false);
    showToast("Nouvelle règle de nettoyage enregistrée et intégrée aux scripts.");
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans">
      {/* Toast Notification */}
      {toast && (
        <div className={`fixed top-5 right-5 z-50 flex items-center gap-3 px-4 py-3 rounded-xl shadow-2xl border text-sm font-medium transition-all duration-300 ${
          toast.type === 'warning' ? 'bg-amber-950/90 border-amber-600/50 text-amber-200' : 'bg-teal-950/90 border-teal-600/50 text-teal-200'
        }`}>
          {toast.type === 'warning' ? <AlertTriangle className="w-5 h-5 text-amber-400" /> : <CheckCircle className="w-5 h-5 text-teal-400" />}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Main Studio Navigation Header */}
      <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="p-2 bg-gradient-to-tr from-cyan-500 to-indigo-600 rounded-xl shadow-lg shadow-cyan-500/20">
              <Brain className="w-6 h-6 text-white" />
            </div>
            <div>
              <h1 className="font-extrabold text-base tracking-tight text-white flex items-center gap-2">
                OmniData Workbench <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 font-mono">Open Science v2.5</span>
              </h1>
              <p className="text-[11px] text-slate-400">Plateforme Universelle de Traitement & Nettoyage de Données de Recherche</p>
            </div>
          </div>

          {/* Core Navigation Tabs */}
          <nav className="flex space-x-1 bg-slate-950 p-1.5 rounded-xl border border-slate-800 text-xs">
            <button
              onClick={() => setActiveTab('eda')}
              className={`flex items-center space-x-2 px-3 py-1.5 rounded-lg font-medium transition-all ${
                activeTab === 'eda' ? 'bg-cyan-500 text-slate-950 font-bold shadow-md' : 'text-slate-400 hover:text-white'
              }`}
            >
              <BarChart3 className="w-4 h-4" />
              <span>Exploration (EDA)</span>
            </button>
            <button
              onClick={() => setActiveTab('data')}
              className={`flex items-center space-x-2 px-3 py-1.5 rounded-lg font-medium transition-all ${
                activeTab === 'data' ? 'bg-cyan-500 text-slate-950 font-bold shadow-md' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Table className="w-4 h-4" />
              <span>Matrice ({dataset.length})</span>
            </button>
            <button
              onClick={() => setActiveTab('codebook')}
              className={`flex items-center space-x-2 px-3 py-1.5 rounded-lg font-medium transition-all ${
                activeTab === 'codebook' ? 'bg-cyan-500 text-slate-950 font-bold shadow-md' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Database className="w-4 h-4" />
              <span>Dictionnaire</span>
            </button>
            <button
              onClick={() => setActiveTab('rules')}
              className={`flex items-center space-x-2 px-3 py-1.5 rounded-lg font-medium transition-all ${
                activeTab === 'rules' ? 'bg-cyan-500 text-slate-950 font-bold shadow-md' : 'text-slate-400 hover:text-white'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span>Moteur de Règles</span>
            </button>
            <button
              onClick={() => setActiveTab('script')}
              className={`flex items-center space-x-2 px-3 py-1.5 rounded-lg font-medium transition-all ${
                activeTab === 'script' ? 'bg-cyan-500 text-slate-950 font-bold shadow-md' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Code2 className="w-4 h-4" />
              <span>Traducteur Code</span>
            </button>
            <button
              onClick={() => setActiveTab('audit')}
              className={`flex items-center space-x-2 px-3 py-1.5 rounded-lg font-medium transition-all ${
                activeTab === 'audit' ? 'bg-cyan-500 text-slate-950 font-bold shadow-md' : 'text-slate-400 hover:text-white'
              }`}
            >
              <History className="w-4 h-4" />
              <span>Audit Trail</span>
            </button>
            <button
              onClick={() => setActiveTab('export')}
              className={`flex items-center space-x-2 px-3 py-1.5 rounded-lg font-medium transition-all ${
                activeTab === 'export' ? 'bg-cyan-500 text-slate-950 font-bold shadow-md' : 'text-slate-400 hover:text-white'
              }`}
            >
              <FileCheck2 className="w-4 h-4" />
              <span>Rapport & Export</span>
            </button>
          </nav>
        </div>
      </header>

      {/* Main Workspace Layout */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* KPI DASHBOARD STRIP */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-4">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Observations (N)</p>
            <h3 className="text-2xl font-black text-white mt-1">{stats.totalRows}</h3>
            <span className="text-[10px] text-slate-500">Lignes de données</span>
          </div>
          <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-4">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Variables (P)</p>
            <h3 className="text-2xl font-black text-cyan-400 mt-1">{stats.totalVars}</h3>
            <span className="text-[10px] text-slate-500">Colonnes dictionnaire</span>
          </div>
          <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-4">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Complétude Global</p>
            <h3 className="text-2xl font-black text-emerald-400 mt-1">{stats.completenessRate}%</h3>
            <span className="text-[10px] text-slate-500">Données conformes</span>
          </div>
          <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-4">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Anomalies Détectées</p>
            <h3 className="text-2xl font-black text-amber-400 mt-1">{stats.totalAnomalies}</h3>
            <span className="text-[10px] text-slate-500">Outliers & Sentinelles</span>
          </div>
          <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-4">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Règles Actives</p>
            <h3 className="text-2xl font-black text-indigo-400 mt-1">{rules.filter(r => r.active).length}</h3>
            <span className="text-[10px] text-slate-500">Pipeline de nettoyage</span>
          </div>
        </div>

        {/* TAB 1: EXPLORATORY DATA ANALYSIS (EDA) */}
        {activeTab === 'eda' && (
          <div className="space-y-6 animate-fadeIn">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Quality & Integrity Heatmap Card */}
              <div className="lg:col-span-2 bg-slate-900/50 border border-slate-800 rounded-2xl p-6 backdrop-blur-sm">
                <h3 className="text-sm font-bold text-white mb-4 flex items-center gap-2">
                  <BarChart3 className="w-5 h-5 text-cyan-400" />
                  Profil de Qualité des Variables (Matrice de Complétude)
                </h3>
                <div className="space-y-4">
                  {codebook.map(v => {
                    const nonMissingCount = dataset.filter(r => r[v.name] !== undefined && r[v.name] !== null && r[v.name] !== -99 && r[v.name] !== '').length;
                    const pct = Math.round((nonMissingCount / dataset.length) * 100);

                    return (
                      <div key={v.name} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="font-mono text-slate-200 font-semibold">{v.name} <span className="text-[10px] text-slate-500 font-normal">({v.label})</span></span>
                          <span className={`font-mono font-bold ${pct < 80 ? 'text-amber-400' : 'text-emerald-400'}`}>{pct}% complétude</span>
                        </div>
                        <div className="w-full bg-slate-800 h-2 rounded-full overflow-hidden flex">
                          <div className={`h-full transition-all duration-500 ${pct < 80 ? 'bg-amber-500' : 'bg-cyan-500'}`} style={{ width: `${pct}%` }}></div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Data Sources Integration Box */}
              <div className="bg-slate-900/50 border border-slate-800 rounded-2xl p-6 backdrop-blur-sm flex flex-col justify-between">
                <div>
                  <h3 className="text-sm font-bold text-white mb-3 flex items-center gap-2">
                    <Globe className="w-5 h-5 text-indigo-400" />
                    Sources d'Importation Connectées
                  </h3>
                  <p className="text-xs text-slate-400 mb-4">Support d'ingestion directe des serveurs de collecte de terrain.</p>
                  
                  <div className="space-y-2">
                    {['KoboToolbox Server API', 'ODK Central Instance', 'REDCap API Connector', 'Fichiers CSV / XLSX / Stata (.dta)'].map((src, i) => (
                      <div key={i} className="flex items-center justify-between p-3 bg-slate-950 rounded-xl border border-slate-800 text-xs">
                        <span className="text-slate-300 font-medium">{src}</span>
                        <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 text-[10px] font-mono border border-emerald-500/20">Prêt</span>
                      </div>
                    ))}
                  </div>
                </div>

                <button
                  onClick={() => setActiveTab('data')}
                  className="w-full mt-6 py-2.5 bg-gradient-to-r from-cyan-500 to-blue-600 text-slate-950 font-bold rounded-xl text-xs flex items-center justify-center gap-2"
                >
                  <span>Explorer les données brutes</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: DATA TABLE GRID */}
        {activeTab === 'data' && (
          <div className="space-y-4 animate-fadeIn">
            {/* Control Bar */}
            <div className="bg-slate-900/60 border border-slate-800 p-4 rounded-2xl flex flex-wrap gap-4 items-center justify-between">
              <div className="relative flex-1 min-w-[240px]">
                <Search className="w-4 h-4 absolute left-3 top-1/2 transform -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Filtrer par ID, Pays, UUID..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-4 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => showToast("Détection automatique des Outliers (IQR/Z-Score) relancée.")}
                  className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-cyan-400 rounded-xl text-xs font-semibold flex items-center gap-2 border border-slate-700"
                >
                  <Zap className="w-4 h-4" />
                  <span>Scanner Outliers</span>
                </button>
              </div>
            </div>

            {/* Table */}
            <div className="bg-slate-900/40 border border-slate-800 rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-slate-300">
                  <thead className="bg-slate-950 uppercase text-slate-400 font-semibold border-b border-slate-800">
                    <tr>
                      <th className="py-3.5 px-4 font-mono">subject_id</th>
                      <th className="py-3.5 px-4">country</th>
                      <th className="py-3.5 px-4 font-mono">age</th>
                      <th className="py-3.5 px-4">gender</th>
                      <th className="py-3.5 px-4 font-mono">income_usd</th>
                      <th className="py-3.5 px-4">treatment_group</th>
                      <th className="py-3.5 px-4">consent</th>
                      <th className="py-3.5 px-4">Anomalies / Flags</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {filteredDataset.map((row) => (
                      <tr key={row._id} className="hover:bg-slate-800/40 transition-colors">
                        <td className="py-3 px-4 font-bold text-white font-mono">{row.subject_id}</td>
                        <td className="py-3 px-4">{row.country}</td>
                        <td className={`py-3 px-4 font-mono ${row.age < 0 || row.age > 120 ? 'text-amber-400 font-bold' : ''}`}>
                          {row.age}
                        </td>
                        <td className="py-3 px-4">{row.gender}</td>
                        <td className="py-3 px-4 font-mono">${row.income_usd}</td>
                        <td className="py-3 px-4">
                          <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-mono text-[10px]">
                            {row.treatment_group}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          {row.consent_given === 1 ? (
                            <span className="text-emerald-400 font-bold">Oui</span>
                          ) : (
                            <span className="text-rose-400 font-bold">Non</span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          {row.anomalies && row.anomalies.length > 0 ? (
                            <div className="flex items-center gap-1.5 text-amber-400 text-[10px]">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              <span>{row.anomalies[0]}</span>
                            </div>
                          ) : (
                            <span className="text-emerald-400 text-[10px] flex items-center gap-1">
                              <Check className="w-3.5 h-3.5" /> Valide
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: CODEBOOK / DATA DICTIONARY */}
        {activeTab === 'codebook' && (
          <div className="space-y-4 animate-fadeIn">
            <div className="bg-slate-900/60 border border-slate-800 p-5 rounded-2xl flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-white">Dictionnaire des Variables (Codebook & Metadata)</h3>
                <p className="text-xs text-slate-400">Spécification des types de variables, plages de validité et sentinelles.</p>
              </div>
              <button
                onClick={() => showToast("Exportation du Codebook en PDF/Excel.")}
                className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-semibold flex items-center gap-2 border border-slate-700"
              >
                <Download className="w-4 h-4" />
                <span>Exporter le Dictionnaire</span>
              </button>
            </div>

            <div className="bg-slate-900/40 border border-slate-800 rounded-2xl overflow-hidden">
              <table className="w-full text-left text-xs text-slate-300">
                <thead className="bg-slate-950 uppercase text-slate-400 font-semibold border-b border-slate-800">
                  <tr>
                    <th className="py-3.5 px-4 font-mono">Nom Variable</th>
                    <th className="py-3.5 px-4">Libellé / Description</th>
                    <th className="py-3.5 px-4">Type Stata/R</th>
                    <th className="py-3.5 px-4">Rôle Métier</th>
                    <th className="py-3.5 px-4">Valeurs Manquantes / Sentinelles</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {codebook.map((varItem) => (
                    <tr key={varItem.name} className="hover:bg-slate-800/40">
                      <td className="py-3.5 px-4 font-mono font-bold text-cyan-400">{varItem.name}</td>
                      <td className="py-3.5 px-4 text-slate-200">{varItem.label}</td>
                      <td className="py-3.5 px-4 font-mono text-indigo-300">{varItem.type}</td>
                      <td className="py-3.5 px-4">
                        <span className="px-2.5 py-1 rounded-full bg-slate-800 text-slate-300 text-[10px]">
                          {varItem.role}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-amber-400">
                        {varItem.missingValues && varItem.missingValues.length > 0
                          ? varItem.missingValues.join(', ')
                          : 'Aucune'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 4: RULES ENGINE */}
        {activeTab === 'rules' && (
          <div className="space-y-6 animate-fadeIn">
            <div className="flex items-center justify-between bg-slate-900/60 p-5 rounded-2xl border border-slate-800">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <SlidersHorizontal className="w-5 h-5 text-cyan-400" />
                  Moteur Dynamique de Règles de Nettoyage
                </h3>
                <p className="text-xs text-slate-400">Définissez des règles logiques appliquées dynamiquement sur le jeu de données.</p>
              </div>
              <button
                onClick={() => setIsRuleModalOpen(true)}
                className="bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold px-4 py-2 rounded-xl text-xs flex items-center gap-2 transition-all shadow-lg shadow-cyan-500/20"
              >
                <Plus className="w-4 h-4 stroke-[3]" />
                <span>Créer une Règle</span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4">
              {rules.map((rule) => (
                <div key={rule.id} className="bg-slate-900/40 border border-slate-800 rounded-2xl p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <span className="px-2.5 py-1 rounded-lg bg-cyan-500/10 text-cyan-400 font-mono text-xs font-bold border border-cyan-500/20">
                        {rule.id}
                      </span>
                      <div>
                        <h4 className="font-bold text-white text-sm">{rule.name}</h4>
                        <p className="text-xs text-slate-400">Cible: <span className="font-mono text-slate-200">{rule.targetVar}</span> | Action: {rule.action}</p>
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs font-mono bg-slate-950 p-3 rounded-xl border border-slate-800">
                    <div className="text-indigo-300"><span className="text-slate-500">R:</span> {rule.r}</div>
                    <div className="text-cyan-300"><span className="text-slate-500">Stata:</span> {rule.stata}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 5: MULTI-LANGUAGE SCRIPT GENERATOR */}
        {activeTab === 'script' && (
          <div className="space-y-4 animate-fadeIn">
            <div className="bg-slate-900/60 border border-slate-800 p-5 rounded-2xl flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Code2 className="w-5 h-5 text-indigo-400" />
                  Générateur Open Science Multi-Langages (R, Stata, Python, SPSS)
                </h3>
                <p className="text-xs text-slate-400">Traduisez automatiquement vos actions de nettoyage en code natif pour la réplicabilité.</p>
              </div>

              {/* Language Switcher */}
              <div className="flex bg-slate-950 p-1 rounded-xl border border-slate-800">
                {['r', 'stata', 'python', 'spss'].map((lang) => (
                  <button
                    key={lang}
                    onClick={() => setTargetLang(lang)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-mono uppercase font-bold transition-all ${
                      targetLang === lang ? 'bg-indigo-600 text-white shadow-md' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {lang}
                  </button>
                ))}
              </div>
            </div>

            {/* Code Output Box */}
            <div className="bg-slate-950 border border-slate-800 rounded-2xl p-4 relative font-mono text-xs text-emerald-400 overflow-x-auto">
              <button
                onClick={() => {
                  navigator.clipboard.writeText(generatedScript);
                  showToast("Code copié dans le presse-papier !");
                }}
                className="absolute top-4 right-4 bg-slate-800 hover:bg-slate-700 text-slate-200 px-3 py-1.5 rounded-lg text-[10px] font-sans font-bold border border-slate-700 flex items-center gap-1.5"
              >
                Copier le script
              </button>
              <pre className="pt-8 pb-4">{generatedScript}</pre>
            </div>
          </div>
        )}

        {/* TAB 6: AUDIT TRAIL */}
        {activeTab === 'audit' && (
          <div className="space-y-4 animate-fadeIn">
            <div className="bg-slate-900/60 border border-slate-800 p-5 rounded-2xl">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <History className="w-5 h-5 text-cyan-400" />
                Journal de Traçabilité & Audit Trail (Open Science Provenance)
              </h3>
              <p className="text-xs text-slate-400">Historique complet immuable de toutes les actions de modification des données.</p>
            </div>

            <div className="bg-slate-900/40 border border-slate-800 rounded-2xl p-4 space-y-3">
              {auditLog.map((log, index) => (
                <div key={index} className="flex items-start justify-between p-3 bg-slate-950 rounded-xl border border-slate-800 text-xs">
                  <div className="space-y-0.5">
                    <span className="font-bold text-slate-200">{log.action}</span>
                    <p className="text-[11px] text-slate-400">{log.details}</p>
                  </div>
                  <div className="text-right font-mono text-[10px] text-slate-500">
                    <div>{log.timestamp}</div>
                    <div className="text-cyan-400 font-semibold">{log.user}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 7: REPORT & EXPORT */}
        {activeTab === 'export' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 animate-fadeIn">
            <div className="bg-slate-900/40 border border-slate-800 rounded-2xl p-6 space-y-4">
              <h3 className="font-bold text-white text-base flex items-center gap-2">
                <FileCheck2 className="w-5 h-5 text-emerald-400" />
                Rapport d'Audit de Qualité des Données
              </h3>
              <p className="text-xs text-slate-400">Générez un rapport formel destiné aux comités de relecture (Peer Reviewers).</p>

              <div className="p-4 bg-slate-950 rounded-xl border border-slate-800 space-y-2 text-xs">
                <div className="flex justify-between text-slate-300">
                  <span>Taux de complétude globale :</span>
                  <strong className="text-emerald-400 font-mono">{stats.completenessRate}%</strong>
                </div>
                <div className="flex justify-between text-slate-300">
                  <span>Incohérences éthiques :</span>
                  <strong className="text-rose-400 font-mono">1 cas</strong>
                </div>
                <div className="flex justify-between text-slate-300">
                  <span>Statut de validité Open Science :</span>
                  <strong className="text-cyan-400 font-mono">Conforme</strong>
                </div>
              </div>

              <button
                onClick={() => showToast("Rapport de qualité des données généré au format PDF/HTML.")}
                className="w-full py-2.5 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold rounded-xl text-xs flex items-center justify-center gap-2"
              >
                <Download className="w-4 h-4" />
                <span>Télécharger le Rapport de Qualité (.pdf)</span>
              </button>
            </div>

            <div className="bg-slate-900/40 border border-slate-800 rounded-2xl p-6 space-y-4">
              <h3 className="font-bold text-white text-base flex items-center gap-2">
                <Download className="w-5 h-5 text-cyan-400" />
                Exportation Multi-Formats Prête à l'Analyse
              </h3>
              <p className="text-xs text-slate-400">Téléchargez le jeu de données nettoyé dans votre format habituel.</p>

              <div className="space-y-2.5">
                {[
                  { name: "Format R (.rds / .RData)", desc: "Pour analyse statistique sous R tidyverse" },
                  { name: "Format Stata Data (.dta)", desc: "Dataset étiqueté prêt pour Stata SE/MP" },
                  { name: "Format CSV Universel (.csv)", desc: "Encodage UTF-8 compatible tout logiciel" },
                  { name: "Format SPSS Dataset (.sav)", desc: "Fichier avec métadonnées et labels" }
                ].map((item, idx) => (
                  <button
                    key={idx}
                    onClick={() => showToast(`Exportation du jeu de données au format ${item.name}`)}
                    className="w-full p-3 bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded-xl flex items-center justify-between text-left transition-all"
                  >
                    <div>
                      <div className="font-bold text-slate-200 text-xs">{item.name}</div>
                      <div className="text-[10px] text-slate-500">{item.desc}</div>
                    </div>
                    <Download className="w-4 h-4 text-cyan-400" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* CREATE RULE MODAL */}
      {isRuleModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl">
            <div className="flex justify-between items-center px-6 py-4 border-b border-slate-800">
              <h3 className="font-bold text-white text-base flex items-center gap-2">
                <Plus className="w-5 h-5 text-cyan-400" />
                Ajouter une Règle Personnalisée
              </h3>
              <button onClick={() => setIsRuleModalOpen(false)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddRule} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1">Nom de la Règle</label>
                <input
                  type="text"
                  required
                  placeholder="ex: Incohérence âge et statut"
                  value={newRule.name}
                  onChange={(e) => setNewRule({ ...newRule, name: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-400 mb-1">Variable Cible</label>
                  <select
                    value={newRule.targetVar}
                    onChange={(e) => setNewRule({ ...newRule, targetVar: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
                  >
                    {codebook.map(v => (
                      <option key={v.name} value={v.name}>{v.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-400 mb-1">Action Automatique</label>
                  <input
                    type="text"
                    required
                    placeholder="ex: Recoder en NA"
                    value={newRule.action}
                    onChange={(e) => setNewRule({ ...newRule, action: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1">Code R (`tidyverse` equivalent)</label>
                <input
                  type="text"
                  required
                  placeholder="df %>% mutate(...)"
                  value={newRule.r}
                  onChange={(e) => setNewRule({ ...newRule, r: e.target.value })}
                  className="w-full bg-slate-950 font-mono text-cyan-300 border border-slate-800 rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1">Code Stata (`.do` syntax equivalent)</label>
                <input
                  type="text"
                  required
                  placeholder="replace var = . if ..."
                  value={newRule.stata}
                  onChange={(e) => setNewRule({ ...newRule, stata: e.target.value })}
                  className="w-full bg-slate-950 font-mono text-cyan-300 border border-slate-800 rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div className="pt-4 flex justify-end space-x-3">
                <button
                  type="button"
                  onClick={() => setIsRuleModalOpen(false)}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold rounded-xl text-xs"
                >
                  Enregistrer Règle
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}