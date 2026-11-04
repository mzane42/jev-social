# Handoff — `jev-social higgsfield` (study a public Higgsfield project)

Date: 04/11/2026. Origin session: THREAD extraction (`inspi-ai-cinema/_analyse/THREAD-RAW.md`).

## Goal
Extract every prompt from a public Higgsfield project fast, group the takes of the same scene,
analyse ONE representative per scene (plus what changed between takes). No per-take reading.

## What is already known (verified 04/11 in Chrome)
- Project page: `higgsfield.ai/@<user>/projects/<slug>` → "View full project" opens
  `higgsfield.ai/generate?projectId=<uuid>` (read-only for non-owners).
- The grid loads from the web gateway (logged-in Chrome session):
  - `GET https://fnf-api-gw.higgsfield.ai/fnf/folders/<projectId>/info?size=10`
  - `GET https://fnf-api-gw.higgsfield.ai/fnf/folders/<projectId>/items/v2?cursor=<ts>&type=video&include_subfolders=true&size=50`
    (cursor pagination, `type` = video | image | …)
- UNKNOWN: whether `items/v2` already carries the prompt text, refs, model, parent (Extend source).
  If not, capture the request fired when an asset preview opens (`&preview=<assetId>` in the URL).
- `javascript_tool` returned `[BLOCKED: Cookie/query string data]` on that page: reading JSON through
  page JS is filtered. Options: read_network_requests (URLs only, no bodies), or the Higgsfield MCP.
- Higgsfield MCP has `list_project_assets` / `get_project_asset_prompt` / `get_project_publication`.
  NOT tested on someone else's public project. Test first: read-only, 0 credits — ask the user before
  the first call (house rule: no Higgsfield call without saying it).
- MCP TESTED 04/11 on THREAD (read-only, 0 cr): `list_project_assets` works with the USER's
  workspace_id (`9dc06b4f…`); response echoes author workspace `a1ac773e…`. Gives item_id, placement_id,
  type (job | video_input…), model_id, status, created_at. No prompt. `get_project_asset_prompt` with the
  AUTHOR workspace = 403; with the USER workspace = full prompt (`prompt_truncated:false`), parent_id
  (null on the edit job tested). Refs not seen yet. Cost: 1 prompt call per asset (~840) → N+1.
- STEP 1 DONE 04/11 — public gateway, NO login, NO MCP, NO browser (curl = 200). `src/higgsfield.js`,
  `jev-social higgsfield <url> [--types video,image] [--out dir]`, test/higgsfield.test.js.
  Slug → id: page HTML uuids → `/project-publications/<uuid>` whose `.slug` matches → `snapshot_folder_id`
  (NOT `project_id`; `?slug=&username=` ignores its params). `items/v2` carries full `params` (prompt,
  `medias[]` refs with role/id/url, `input_images`, `input_video`, model, `extension_mode`, duration).
  THREAD: 1047 items → 842 kept (237 video, 605 image), 205 audio skipped, 54 unique image refs, 0 error,
  ~2 min. Out: `~/.jev-social/higgsfield/thread/ (study: ressources/higgsfield-thread/)` (assets.jsonl, frames/<id>.png 640 px, refs/<id>.png).
  Frame = Higgsfield thumbnail = FIRST frame of the clip (Extend: = last frame of its source).
  Asset 1 of THREAD-RAW = `90ba4eb7…` (31/08 18:43 UTC, 6 img refs + 1 video) ✓.
- STEP 2 DONE 04/11 — `src/higgsfield-groups.js`, runs inside `jev-social higgsfield` (flag `--sim`, default 0.8),
  writes `groups.json`. One group = same `job_set_id` OR same Extend source+mode OR prompt Jaccard ≥ sim on
  word trigrams (same model), union-find. Per group: count, from/to, first, last, members, refs_added/removed,
  `diff` first→last. Diff is by SENTENCE + `=== TITLE ===` (authors hand-wrap prompts: line diff = 454 lines
  of noise, sentence diff = 193 real edits). THREAD: 842 assets → 175 groups (139 image, 36 video; 23 single).
  Seedance threshold is sensitive (107 groups at 0.9 → 38 at 0.6); 0.8 + shared-source union = 36.
  Biggest image group 44 (generic "wide interior" template chains different scenes: check at step 3).
- STEP 3 DONE 04/11 — `src/higgsfield-sheet.js` (ImageMagick `montage`), runs inside the command:
  `sheet-video-01..02.jpg`, `sheet-image-01..05.jpg` (30 groups/sheet, tile = LAST take of the group, label
  `g155 x11 seedance_2_5`). Checked by eye on the video sheets: groups are coherent scenes (bobbin on the
  street g028–g055, window man g100–g145, birth g150–g155, mirror/baby g158–g168). Not yet checked: image
  group of 44 (sheet-image-*). Mid-frame extraction NOT done (tile = first frame of the last take).
- FILM 04/11: `~/.jev-social/higgsfield/thread/film/THREAD_4k_V3.mp4` (3.5 GB, 3840x1648, 334.9 s, h264+aac) = the only
  file of the project folder `edit`; CDN url `…/3d33d5d7-2076-47ed-b5bf-221d4bead154.mp4` (blob: urls from the
  player are tab-local, cannot be fetched). Use: match final shots to takes (which take the author kept).
- STEP 5 WARNING: Extend sources are author RE-UPLOADS (`video_input`, not in the listing), so
  `source_video_id` never equals a parent job id. Chain must be rebuilt by frame match
  (source video last frame vs candidate job last frame) or by `refs` + time order.
- THREAD: projectId `86e16cb0-e86c-47a2-bfd5-0b484822eaf4`, 1048 assets (200 SFX .wav, ~840 generations).

## Plan (shortest path, stop at first rung that works)
1. Collect → `inspi-ai-cinema/<slug>/_extract/assets.jsonl`, one line per asset:
   id, type, model, created_at, size, prompt, refs[], source/parent id, thumbnail url.
   Source order to try: Higgsfield MCP → gateway JSON via browser → UI scraping (last resort, slow).
2. Group takes (no LLM): normalise prompt (lowercase, collapse spaces) → exact hash = same take;
   then near-duplicates = same model + same refs set + text similarity ≥ 0.9 → same scene.
   Keep per group: count, first, last, and a unified diff first→last (the author's fixes = the lesson).
3. Contact sheet: one thumbnail per group (`ffmpeg`/`magick` tile) → look at it once.
4. Analyse: one LLM pass per group representative → scene card in the THREAD-RAW.md format
   (sections, camera timeline, locks, failure conditions, what changed between takes).
5. Report: `scenes.md` ordered by created_at, with the Extend chain (which clip extends which).

## Where in jev-social
New subcommand `jev-social higgsfield <project-url> [--types video,image] [--out dir]`, same pattern
as `profile` / `media` in `bin/jev-social.js`. Collector = new adapter in `src/profile/adapters/`
(or `src/higgsfield.js` if it stays small). Reuse sqlite repository if useful, else plain JSONL.
No socai involved (GUIDE-LOCAL §2 socai rules unaffected). Rate-limit: sequential, 1 request/s.

## Done when
`jev-social higgsfield https://higgsfield.ai/@pandaproduction/projects/thread` writes assets.jsonl
+ groups + contact sheet + scenes.md, and the THREAD scenes match what THREAD-RAW.md found by hand
(2 × 30 s Extend chain 29/08 → 31/08, reverse-angle plate, head sheets). `npm run check` + `npm test` pass.

## Packaged 04/11 — skill `higgsfield-case-study`
- Skill: `.claude/skills/higgsfield-case-study/` (SKILL.md orchestration, READER.md Sonnet readers, ANALYST.md Opus analyst).
  Trigger: a Higgsfield project link + "case study". Loaded by sessions opened in `jev-social/`.
- CLI now also writes `cards/batches.json` (~110 k chars per reader), `scenes.md` (step 5 table), `<<<image_N>>> = <ref id>`
  in each card input (order of refs per role; verified on g155 vs THREAD-RAW), stops on "No prompt visible", reports the
  film candidate (longest `video_input`); `--film` downloads it (curl, resumable), `--study <dir>` writes the study folder
  (README with file map + manifest, groups.json, scenes.md, `raw/` symlink) in the format of `ressources/CASE-STUDIES.md`.
- THREAD moved: study `ressources/higgsfield-thread/`, raw `~/.jev-social/higgsfield/thread/`.
- Reader defects of the THREAD run fixed in READER.md: no neighbour-group comparison, frames read one by one, ref tokens exact.
- Observed budget (THREAD, 175 groups): 14 Sonnet readers ≈ 1.7 M tokens, 2–4 min; 1 Opus analyst ≈ 350 k tokens, ≈ 17 min.
