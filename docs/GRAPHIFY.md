# Graphe de connaissances du code (graphify) et coffre Obsidian

[graphify](https://github.com/Graphify-Labs/graphify) transforme le dépôt en graphe :
fichiers, composants, fonctions, tables et fonctions SQL des migrations, et leurs liens
(imports, appels, références). L'analyse du code est **locale** (arbres syntaxiques
tree-sitter) : aucune clé d'API, rien ne quitte la machine.

## Installer (une fois par machine)

```bash
uv tool install "graphifyy[sql]"
```

Python 3.11 ou plus et [uv](https://docs.astral.sh/uv/) sont nécessaires (ou
`pipx install "graphifyy[sql]"`). L'extra `sql` ajoute le schéma Supabase (migrations).

Déjà versionné dans le dépôt : la skill `.claude/skills/graphify/`, les hooks de
`.claude/settings.json` (ils ne font rien si graphify n'est pas installé) et la section
« graphify » d'`AGENTS.md`.

## Construire le graphe

```bash
npm run graph
```

Écrit `graphify-out/` (ignoré par git, environ 25 Mo) :

- `graph.html` : graphe interactif, à ouvrir dans un navigateur (recherche, filtres) ;
- `GRAPH_REPORT.md` : nœuds centraux, communautés, liens inattendus ;
- `graph.json` : le graphe complet, interrogé par `graphify query`, `graphify path`,
  `graphify explain`, `graphify callers NOM`…

Relancer après des changements (incrémental, sans coût). Pour le garder à jour à chaque
commit : `graphify hook install` (hooks git locaux, non versionnés).

## Ouvrir dans Obsidian

```bash
npm run graph:obsidian
```

Puis, dans [Obsidian](https://obsidian.md) : « Ouvrir un dossier comme coffre » →
`graphify-out/obsidian/`. Une note par nœud (liens `[[…]]` entre eux), la vue Graphe
d'Obsidian montre les dépendances, et `graph.canvas` donne la carte d'ensemble.

## Dans Claude Code

- `/graphify .` : construit le graphe en ajoutant une passe sémantique sur la
  documentation (`docs/`, ADR), faite par le modèle de l'assistant.
- Ensuite, les questions sur le code passent d'abord par le graphe (règles d'`AGENTS.md`),
  ce qui évite de relire des fichiers entiers.
