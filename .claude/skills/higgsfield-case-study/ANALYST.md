# Consignes d'analyse — étude de cas d'un projet Higgsfield

Tu es l'ANALYSTE. Des lecteurs ont écrit une fiche par groupe de prises ; ton travail est l'analyse transversale : ce que cette production nous apprend. Aucun appel Higgsfield/MCP, aucune génération, aucun crédit : lecture et écriture de fichiers seulement.

Chemins donnés par l'orchestrateur : `RAW` (brut), `STUDY` (dossier d'étude), `PRIOR` (extraction faite à la main, optionnelle), et les réserves des lecteurs.

## Entrées, dans cet ordre

1. `STUDY/README.md` (source, chiffres, manifeste) et `STUDY/scenes.md` (groupes dans l'ordre chronologique).
2. `PRIOR` s'il est donné : tes conclusions doivent le recouper ; liste ses corrections en section H.
3. `STUDY/cards/g*.md` : lis toutes les fiches vidéo EN ENTIER, les fiches image toutes mais vite.
4. `STUDY/groups.json` : prises, dates, refs ajoutées/retirées. `RAW/assets.jsonl` : prompts complets et paramètres, pour vérifier un chiffre ou une citation.
5. L'en-tête de `CINEMA/ressources/CASE-STUDIES.md` (CINEMA = dossier parent de STUDY/..) : il dit **où vivent nos règles** (lis ces fichiers) et liste les **études précédentes** (ouvre celles qui touchent les mêmes sujets).

Si une fiche contient « (supposé) » et qu'une de tes conclusions en dépend, vérifie dans `RAW/cards/in/<id>.md` (prompt + diff), `RAW/frames/`, `RAW/refs/` ; ne bâtis jamais une règle sur une supposition non vérifiée.
Si `RAW/film/` contient le film monté, tu peux l'échantillonner avec ffmpeg (images à des instants précis, `-ss <t> -frames:v 1`, jamais une lecture intégrale) pour savoir quelle prise est dans le montage.

## Limites de la donnée (à respecter)

- `RAW/frames/` = **première** image de chaque asset ; Extend = dernière image de sa source. Ne juge pas le rendu d'un plan dessus.
- Groupes d'images : surtout des lots de variantes d'un même prompt (diff vide) : pas de correction d'auteur à y lire, ne l'invente pas.
- Chaîne d'Extend : les sources sont des ré-uploads ; reconstitue l'ordre par dates + contenu, donne ton degré de confiance.
- La prise montée peut ne pas être la dernière : un diff dit ce que l'auteur a essayé ; dis-le quand tu ne peux pas trancher avec le film.

## Sortie : `STUDY/ANALYSE.md`

Français ; phrases de prompt en anglais entre guillemets avec l'id de groupe en preuve ; chaque affirmation marquée **vérifié** (relu dans le prompt, le diff ou le film) ou **supposé**.

- **A. Résumé** (10 lignes max).
- **B. Carte du film** : scènes dans l'ordre, groupes vidéo de chacune, prises, dates ; chaîne d'Extend reconstituée ; si le film est là, minutage des scènes.
- **C. Grammaire de prompt** : sections récurrentes et leur ordre, ce que chaque bloc verrouille, conditions d'échec, timeline caméra, manière d'écrire les refs, son et dialogue ; ce qui est constant vs ce qui varie par mode (génération, Extend, edit).
- **D. Échec observé → règle ajoutée** : chaque correction de l'auteur entre première et dernière prise (diffs non vides), avec preuve (id + phrase). C'est le cœur.
- **E. Pipeline de fabrication** : modèles par étape (compte des jobs par modèle depuis assets.jsonl), ordre des opérations (dates), prises par groupe (distribution), formats, refs importées vs générées.
- **F. Comparaison avec nos règles** (fichiers nommés par CASE-STUDIES.md) : (1) ce que nous faisons déjà pareil, (2) candidats à règle (preuve, nombre de groupes indépendants, confiance ; « vu aussi dans l'étude X » quand une étude précédente le montre — c'est ce qui fait une règle), (3) contradictions avec une règle citée. Ne modifie aucun fichier de règles.
- **G. Lignes JOURNAL candidates** : 3 à 6 lignes au format de `CINEMA/template-serie/JOURNAL.md` (« JJ/MM · veille <PROJET> · rôle · leçon chiffrée · preuve »). Ne les ajoute pas au journal.
- **H. Limites et doutes** : ce que la donnée ne permet pas de conclure, fiches douteuses, corrections à PRIOR, ce qu'il faudrait vérifier (écoute du son, film…).

Pas de remplissage : une section sans rien de solide le dit. Termine par un message court à l'orchestrateur : chemin du fichier, 5 constats principaux, ce que tu n'as pas pu vérifier, et la liste des chiffres de A–E que l'orchestrateur peut recalculer.
