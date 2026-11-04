// Contact sheets: one tile per group (its last take = the author's final version), labelled id ×count model.
import path from "node:path";
import { runProcess } from "./process.js";

const COLS = 6;

export function sheetPlan(groups, perSheet = 30) {
  const plan = [];
  for (const kind of ["video", "image"]) {
    const g = groups.filter((x) => x.kind === kind);
    for (let i = 0; i < g.length; i += perSheet) {
      plan.push({
        name: `sheet-${kind}-${String(i / perSheet + 1).padStart(2, "0")}.jpg`,
        tiles: g.slice(i, i + perSheet).map((x) => ({ file: `${x.last}.png`, label: `${x.id} x${x.count} ${x.model ?? ""}`.trim() })),
      });
    }
  }
  return plan;
}

export async function contactSheets(dir, groups, { perSheet = 30 } = {}) {
  const made = [];
  for (const sheet of sheetPlan(groups, perSheet)) {
    const args = ["-background", "#111", "-fill", "white", "-font", "Helvetica", "-pointsize", "13",
      ...sheet.tiles.flatMap((t) => ["-label", t.label, path.join(dir, "frames", t.file)]),
      "-tile", `${COLS}x`, "-geometry", "320x180+4+4", path.join(dir, sheet.name)];
    const r = await runProcess("montage", args, { timeoutMs: 120_000 });
    if (r.code !== 0) throw new Error(`montage ${sheet.name}: ${r.stderr.trim().slice(0, 200)}`);
    made.push(sheet.name);
  }
  return made;
}
