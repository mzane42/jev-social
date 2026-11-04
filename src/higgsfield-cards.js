// Step 4 input: one markdown file per group (representative prompt, diff, refs, frame path),
// so a reader agent never has to parse assets.jsonl; plus the reader batches and a scene index.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

// Prompts name refs as <<<image_N>>> / <<<video_N>>>: N follows the order of refs of that role.
export function refTokens(refs) {
  const n = {};
  return refs.map((r) => ({ ...r, token: `${r.role}_${(n[r.role] = (n[r.role] ?? 0) + 1)}` }));
}

export function cardInput(group, byId, dir) {
  const last = byId.get(group.last);
  const first = byId.get(group.first);
  const refs = refTokens(last.refs).map((r) => `- <<<${r.token}>>> = ${r.id} · ${r.type}${r.in_project ? " (generated in this project)" : " (imported)"}${r.role === "image" ? ` · ${path.join(dir, "refs", `${r.id}.png`)}` : ""}`);
  const lines = [
    `# ${group.id} — ${group.kind} — ${group.model}${group.mode ? ` / ${group.mode}` : ""}`,
    "",
    `Takes: ${group.count} (${group.from} → ${group.to}). Representative = LAST take ${group.last}.`,
    `Frame (first image of the last take): ${path.join(dir, "frames", `${group.last}.png`)}`,
    `Duration: ${last.duration ?? "-"} s · ${last.width ?? "?"}x${last.height ?? "?"} · seed/bitrate/audio in params below`,
    `Params: ${JSON.stringify({ ...last.params, prompt: undefined, medias: undefined })}`,
    "",
    "## Refs of the last take (token in the prompt = file)", ...(refs.length ? refs : ["(none)"]),
    ...(group.refs_added.length || group.refs_removed.length ? ["", `Refs added first→last: ${group.refs_added.join(", ") || "-"} · removed: ${group.refs_removed.join(", ") || "-"}`] : []),
    "",
    "## Prompt of the last take", "```", last.prompt, "```",
  ];
  if (group.count > 1) lines.push("", `## Diff first take (${first.id}) → last take, by sentence (- removed, + added)`, "```", group.diff || "(identical text)", "```");
  return lines.join("\n") + "\n";
}

// One reader agent per batch: groups of one kind, in time order, ~maxChars of input each.
export function batches(groups, sizes, maxChars = 110_000) {
  const out = [];
  for (const kind of ["video", "image"]) {
    let cur = [], size = 0;
    for (const g of groups.filter((x) => x.kind === kind)) {
      const s = sizes.get(g.id) ?? 0;
      if (cur.length && size + s > maxChars) { out.push({ kind, ids: cur }); cur = []; size = 0; }
      cur.push(g.id); size += s;
    }
    if (cur.length) out.push({ kind, ids: cur });
  }
  return out;
}

const title = (prompt) => (prompt.match(/=== ([^=]+?) ===/)?.[1] ?? prompt.replace(/\s+/g, " ").slice(0, 80)).replace(/\|/g, "/");

export function scenesMd(groups, byId) {
  const rows = groups.map((g) => `| ${g.id} | ${g.kind} | ${g.model ?? "-"} | ${g.mode ?? "-"} | ${g.count} | ${g.from.slice(0, 16)} → ${g.to.slice(0, 16)} | ${title(byId.get(g.last).prompt)} |`);
  return ["# Groupes de prises, ordre chronologique (UTC)", "", "| Groupe | Type | Modèle | Mode | Prises | Première → dernière | 1re section du prompt |", "|---|---|---|---|---|---|---|", ...rows, ""].join("\n");
}

export async function writeCardInputs(dir, assets, groups) {
  const byId = new Map(assets.map((a) => [a.id, a]));
  await mkdir(path.join(dir, "cards", "in"), { recursive: true });
  const sizes = new Map();
  for (const g of groups) {
    const md = cardInput(g, byId, dir);
    sizes.set(g.id, md.length);
    await writeFile(path.join(dir, "cards", "in", `${g.id}.md`), md);
  }
  const b = batches(groups, sizes);
  await writeFile(path.join(dir, "cards", "batches.json"), JSON.stringify(b, null, 1));
  await writeFile(path.join(dir, "scenes.md"), scenesMd(groups, byId));
  return b;
}
