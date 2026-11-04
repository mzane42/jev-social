// Study folder in the shared case-study format (ressources/CASE-STUDIES.md): light, versioned files here,
// heavy raw data stays in the jev-social dir and is listed in the manifest.
import { copyFile, lstat, mkdir, readdir, stat, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

async function sizeOf(p) {
  const s = await stat(p);
  if (!s.isDirectory()) return { bytes: s.size, files: 1 };
  let bytes = 0, files = 0;
  for (const e of await readdir(p)) { const r = await sizeOf(path.join(p, e)); bytes += r.bytes; files += r.files; }
  return { bytes, files };
}

const human = (b) => (b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b > 1e6 ? `${(b / 1e6).toFixed(0)} MB` : `${Math.ceil(b / 1e3)} KB`);

export function studyReadme({ url, slug, raw, publication, result, manifest }) {
  return `# Étude de cas Higgsfield — ${publication?.name ?? slug}

Source : ${url}${publication ? ` · ${publication.duration_seconds} s (publication.json) · open source : ${publication.is_open_source}` : ""}
Collecte : \`jev-social higgsfield\` (gateway public, aucun appel MCP, aucun crédit). ${result.total} items, ${result.kept} gardés (vidéo + image), ${result.prompts} prompts, ${result.groups} groupes de prises.

| Fichier | Contenu |
|---|---|
| \`ANALYSE.md\` | interprétation (agent analyste) : résumé, carte du film, grammaire des prompts, échecs → règles, pipeline, contradictions avec nos règles, lignes JOURNAL candidates, limites |
| \`cards/gNNN.md\` | une fiche par groupe de prises (agents lecteurs) |
| \`scenes.md\` | groupes dans l'ordre chronologique (généré) |
| \`groups.json\` | groupes : membres, première et dernière prise, refs ajoutées/retirées, diff par phrase (généré) |
| \`raw/\` | lien vers les données brutes (hors dépôt), voir manifeste |

## Manifeste des données brutes (\`raw/\` → \`${raw}\`)

| Chemin | Taille | Fichiers | Contenu |
|---|---|---|---|
${manifest.map((m) => `| \`raw/${m.name}\` | ${human(m.bytes)} | ${m.files} | ${m.what} |`).join("\n")}

Limites de la donnée : \`frames/\` = PREMIÈRE image de chaque asset (Extend : dernière image de sa source) ; sources d'Extend = ré-uploads (pas de lien par id) ; aucun rendu complet sauf le film monté s'il est téléchargé.
`;
}

const WHAT = {
  "assets.jsonl": "une ligne par asset : prompt complet, refs (rôle, id, url), modèle, mode, paramètres",
  "frames": "PNG 640 px, première image de chaque asset",
  "refs": "PNG des images de référence",
  "cards": "entrées des lecteurs (in/) et lots (batches.json)",
  "film": "film monté (upload le plus long du projet)",
  "publication.json": "fiche de publication (titre, slug, durée, open source)",
};

export async function writeStudy(studyDir, { url, slug, raw, publication, result }) {
  await mkdir(path.join(studyDir, "cards"), { recursive: true });
  const link = path.join(studyDir, "raw");
  if (!(await lstat(link).catch(() => null))) await symlink(raw, link);
  for (const f of ["groups.json", "scenes.md"]) await copyFile(path.join(raw, f), path.join(studyDir, f));
  const manifest = [];
  for (const name of Object.keys(WHAT)) {
    const s = await sizeOf(path.join(raw, name)).catch(() => null);
    if (s) manifest.push({ name, ...s, what: WHAT[name] });
  }
  await writeFile(path.join(studyDir, "README.md"), studyReadme({ url, slug, raw, publication, result, manifest }));
  return studyDir;
}
