---
name: higgsfield-case-study
description: Étude de cas d'un projet Higgsfield PUBLIC à partir de son lien (higgsfield.ai/@<compte>/projects/<slug> ou generate?projectId=<uuid>) — collecte jev (prompts, refs, une image par asset, groupes de prises), lecture par agents Sonnet, analyse par un agent Opus, dossier au format commun cinema/ressources/. Use when the user gives a Higgsfield project link and says "case study", "étude de cas", "analyse ce projet", "décortique ce film Higgsfield", "comment il a fait".
---

# Étude de cas Higgsfield

Une étude = collecte déterministe (commande jev) → une fiche par groupe de prises (agents **Sonnet**, en parallèle) → analyse transversale (un agent **Opus**) → dossier `cinema/ressources/higgsfield-<slug>/` au format de `cinema/ressources/CASE-STUDIES.md`. Méthode validée sur THREAD le 04/11/2026 (`ressources/higgsfield-thread/`).

Chemins : `JEV` = ce dépôt (`jev-social/`), `CINEMA` = son dossier parent ; toutes les commandes se lancent depuis `JEV`. Brut : `~/.jev-social/higgsfield/<slug>/` (hors dépôt). Étude : `CINEMA/ressources/higgsfield-<slug>/`.

## Garde-fous

- **Lecture seule, 0 crédit.** Jamais de génération, jamais d'appel au MCP Higgsfield (1 appel par asset, et 403 avec le workspace de l'auteur). Tout passe par le gateway public via la commande.
- Projet **public seulement** : si la commande échoue en 401/403 ou dit « No prompt visible », arrêter et le dire. Ne pas contourner (pas de navigateur, pas de login).
- Coût en tokens, à annoncer **avant** les agents : THREAD (842 assets, 175 groupes) = 14 lecteurs Sonnet ≈ 1,7 M tokens (2 à 4 min en parallèle) + 1 analyste Opus ≈ 350 k tokens (≈ 17 min). Proportionnel au nombre de groupes. Attendre l'accord de l'utilisateur.
- Le film monté (`--film`) peut peser plusieurs Go : annoncer taille et durée, télécharger seulement avec accord.
- Ne jamais modifier les règles (`skills-library/`, `template-serie/`) ni `JOURNAL.md` : l'étude propose, l'utilisateur décide.

## Étapes

1. **Collecte** (2 à 5 min, sans LLM) :
   ```bash
   cd JEV && node bin/jev-social.js higgsfield <lien> --study ../ressources/higgsfield-<slug>
   ```
   `<slug>` = dernier segment du lien ; pour un lien `generate?projectId=<uuid>` (pas de publication), `<slug>` = les 8 premiers caractères de l'uuid et le titre du README aussi. Lire le JSON de sortie : `kept`, `prompts`, `groups`, `batches`, `errors`, `film` (upload le plus long : nom, taille, durée). Si `errors` > 0, les lister. Écrit dans le brut : `assets.jsonl`, `frames/`, `refs/`, `groups.json`, `scenes.md`, `cards/in/gNNN.md`, `cards/batches.json`, `sheet-*.jpg`. Écrit dans l'étude : `README.md` (carte + manifeste), `groups.json`, `scenes.md`, `cards/` vide, lien `raw/`.
2. **Regarder les planches** `raw/sheet-video-*.jpg` (une vignette par groupe = dernière prise) pour vérifier que les groupes sont des scènes cohérentes. Si un groupe mélange plusieurs scènes, relancer l'étape 1 avec `--sim 0.85` (défaut 0,8 ; plus haut = plus de groupes).
3. **Annoncer** à l'utilisateur : nombre de groupes et de lots, budget tokens (voir garde-fous), taille du film. Attendre le go. Si go pour le film : relancer l'étape 1 avec `--film` (les PNG déjà faits sont sautés).
4. **Lecteurs Sonnet**, un agent par lot de `raw/cards/batches.json`, tous dans un seul message, en arrière-plan :
   - `subagent_type: general-purpose`, `model: sonnet`, `run_in_background: true`.
   - Prompt : « Lis `JEV/.claude/skills/higgsfield-case-study/READER.md`. RAW = `~/.jev-social/higgsfield/<slug>`, STUDY = `CINEMA/ressources/higgsfield-<slug>`. Traite exactement ces ids (type VIDÉO|IMAGE) : <ids du lot>. »
   - À chaque fin de lot : noter les réserves du lecteur pour l'analyste, ne rien corriger soi-même sauf une faute de frappe signalée.
5. **Contrôle** quand tous les lots sont finis :
   ```bash
   node -e 'const fs=require("fs"),[s]=process.argv.slice(1),g=require(s+"/groups.json");const m=g.filter(x=>!fs.existsSync(`${s}/cards/${x.id}.md`)||!fs.readFileSync(`${s}/cards/${x.id}.md`,"utf8").startsWith(`# ${x.id}`));console.log(g.length,"groupes, manquants ou invalides :",m.map(x=>x.id).join(" ")||"aucun")' CINEMA/ressources/higgsfield-<slug>
   ```
   Relancer un lecteur seulement pour les ids manquants.
6. **Analyste Opus** : un agent, `subagent_type: general-purpose`, `model: opus`, en arrière-plan. Prompt : « Lis `JEV/.claude/skills/higgsfield-case-study/ANALYST.md`. RAW = …, STUDY = …, PRIOR = <extraction faite à la main, s'il y en a une, sinon "aucune">. Réserves des lecteurs : <liste courte>. »
7. **Vérifier avant de relayer** : recalculer au moins 5 chiffres de `ANALYSE.md` avec `node -e` sur `raw/assets.jsonl` et `groups.json` (nombre de prises par modèle, secondes générées, tailles des plus gros groupes, une phrase citée présente dans le prompt du groupe annoncé). Un chiffre faux = le signaler à l'utilisateur, le corriger dans `ANALYSE.md` avec la valeur recalculée.
8. **Indexer** : ajouter une ligne à `CINEMA/ressources/CASE-STUDIES.md` (colonnes de la table existante ; État = « Analysé, rien versé dans les règles »). Si une autre session gère ce fichier, la prévenir d'abord par `SendMessage`.
9. **Rendre compte** : chemin de l'étude, 5 constats avec preuve (id de groupe), contradictions avec nos règles, ce qui n'a pas pu être vérifié. Proposer les lignes JOURNAL de la section G ; ne les ajouter qu'avec accord.

## Limites connues de la donnée (à rappeler dans l'étude)

- `frames/` = **première** image de chaque asset ; pour un Extend, c'est la dernière image de sa source : les prises soeurs se ressemblent, et le rendu final d'un plan n'est pas visible (sauf dans le film monté).
- Sources d'Extend = ré-uploads de l'auteur : la chaîne se reconstitue par dates et contenu, jamais par id.
- La prise montée n'est pas toujours la dernière du groupe (THREAD g160) : un diff dit ce que l'auteur a essayé, pas ce qu'il a gardé.
- Groupes d'images : surtout des lots de variantes (diff vide), pas des corrections.
