import assert from "node:assert/strict";
import test from "node:test";
import { groupAssets, lineDiff } from "../src/higgsfield-groups.js";

const base = "A wide shot of the room with two candles and a mirror on the right wall.\nThe husband kneels by the bed.\nNo doors anywhere in the frame.";
const mk = (id, t, extra = {}) => ({ id, created_at: `2026-08-29T10:0${t}:00Z`, model: "seedance_2_5", mode: "video_extension", kind: "video", prompt: base, refs: [], ...extra });

test("near-identical prompts of one model form one group, first → last diff shows the fix", () => {
  const g = groupAssets([
    mk("a", 1),
    mk("b", 2, { prompt: base.replace("No doors anywhere in the frame.", "No doors anywhere in the frame.\nThe mirror is mandatory.") }),
    mk("c", 3, { model: "other" }),
  ]);
  assert.equal(g.length, 2);
  const big = g.find((x) => x.count === 2);
  assert.deepEqual([big.first, big.last], ["a", "b"]);
  assert.equal(big.diff, "+ The mirror is mandatory.");
});

test("a batch (job_set_id) and a shared Extend source group even when prompts differ", () => {
  const g = groupAssets([
    mk("a", 1, { job_set_id: "s1", prompt: "alpha beta gamma delta" }),
    mk("b", 2, { job_set_id: "s1", prompt: "totally different words here now" }),
    mk("c", 3, { source_video_id: "v1", prompt: "one two three four five six" }),
    mk("d", 4, { source_video_id: "v1", prompt: "red green blue yellow orange pink" }),
  ]);
  assert.deepEqual(g.map((x) => x.members), [["a", "b"], ["c", "d"]]);
});

test("refs added and removed between first and last take; assets without prompt are skipped", () => {
  const r = (id) => ({ id, role: "image" });
  const g = groupAssets([mk("a", 1, { refs: [r("x"), r("y")] }), mk("b", 2, { refs: [r("y"), r("z")] }), { id: "u", kind: "image", prompt: null, refs: [] }]);
  assert.equal(g.length, 1);
  assert.deepEqual([g[0].refs_added, g[0].refs_removed], [["z"], ["x"]]);
});

test("lineDiff compares sentences, so re-wrapped lines are not changes", () => {
  assert.equal(lineDiff("The man kneels by\r\nthe bed. He waits.", "The man kneels\nby the bed.\nHe waits."), "");
  assert.equal(lineDiff("One. Two. Three.", "One. Three."), "- Two.");
});

import { sheetPlan } from "../src/higgsfield-sheet.js";

test("sheetPlan splits by kind, pages of N groups, last take as tile, label with count", () => {
  const g = (n, kind) => ({ id: `g${n}`, kind, count: n, model: "m", last: `L${n}` });
  const plan = sheetPlan([g(1, "image"), g(2, "video"), g(3, "image"), g(4, "image")], 2);
  assert.deepEqual(plan.map((p) => [p.name, p.tiles.length]), [["sheet-video-01.jpg", 1], ["sheet-image-01.jpg", 2], ["sheet-image-02.jpg", 1]]);
  assert.deepEqual(plan[0].tiles[0], { file: "L2.png", label: "g2 x2 m" });
});

import { cardInput } from "../src/higgsfield-cards.js";

test("cardInput carries last-take prompt, refs with local paths, and the diff", () => {
  const a = { id: "a", prompt: "First.", refs: [], created_at: "x" };
  const b = { id: "b", prompt: "First. Second.", duration: 30, params: { model: "m" }, refs: [{ id: "r1", role: "image", type: "media_input", in_project: false }] };
  const g = { id: "g001", kind: "video", model: "seedance_2_5", mode: "video_extension", count: 2, from: "f", to: "t", first: "a", last: "b", refs_added: ["r1"], refs_removed: [], diff: "+ Second." };
  const md = cardInput(g, new Map([["a", a], ["b", b]]), "/d");
  assert.match(md, /Representative = LAST take b/);
  assert.match(md, /<<<image_1>>> = r1 · media_input \(imported\) · \/d\/refs\/r1\.png/);
  assert.match(md, /\+ Second\./);
});

import { batches, refTokens, scenesMd } from "../src/higgsfield-cards.js";
import { safeName } from "../src/higgsfield.js";

test("refTokens numbers refs per role in list order, like <<<image_N>>> in the prompt", () => {
  const t = refTokens([{ id: "a", role: "image" }, { id: "v", role: "video" }, { id: "b", role: "image" }]);
  assert.deepEqual(t.map((r) => [r.id, r.token]), [["a", "image_1"], ["v", "video_1"], ["b", "image_2"]]);
});

test("batches split each kind by input size, videos first", () => {
  const g = [{ id: "i1", kind: "image" }, { id: "v1", kind: "video" }, { id: "v2", kind: "video" }, { id: "v3", kind: "video" }];
  const sizes = new Map([["v1", 60], ["v2", 60], ["v3", 10], ["i1", 5]]);
  assert.deepEqual(batches(g, sizes, 100), [{ kind: "video", ids: ["v1"] }, { kind: "video", ids: ["v2", "v3"] }, { kind: "image", ids: ["i1"] }]);
});

test("scenesMd lists groups with the first prompt section as title", () => {
  const md = scenesMd([{ id: "g001", kind: "video", model: "m", mode: null, count: 2, from: "2026-08-29T10:00:00Z", to: "2026-08-29T11:00:00Z", last: "b" }],
    new Map([["b", { prompt: "=== ONE SHOT | NO CUTS ===\nbody" }]]));
  assert.match(md, /\| g001 \| video \| m \| - \| 2 \| 2026-08-29T10:00 → 2026-08-29T11:00 \| ONE SHOT \/ NO CUTS \|/);
});

test("safeName keeps a plain filename and neutralises path tricks", () => {
  assert.equal(safeName("THREAD_4k_V3.mp4", "x.mp4"), "THREAD_4k_V3.mp4");
  assert.equal(safeName("../../etc/passwd", "x.mp4"), "_.._etc_passwd");
  assert.equal(safeName(null, "x.mp4"), "x.mp4");
});

import { studyReadme } from "../src/higgsfield-study.js";

test("studyReadme maps files and lists raw data with sizes", () => {
  const md = studyReadme({ url: "u", slug: "s", raw: "/r", publication: { name: "THREAD", duration_seconds: 344, is_open_source: true },
    result: { total: 10, kept: 8, prompts: 7, groups: 3 }, manifest: [{ name: "film", bytes: 3.5e9, files: 1, what: "film" }] });
  assert.match(md, /# Étude de cas Higgsfield — THREAD/);
  assert.match(md, /\| `raw\/film` \| 3\.5 GB \| 1 \| film \|/);
});
