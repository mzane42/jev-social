// Collect every asset of a public Higgsfield project: prompt, refs, model, one PNG per asset.
// Public gateway, no login, no credits. Sequential, 1 gateway request per second.
import { mkdir, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { runProcess } from "./process.js";
import { groupAssets } from "./higgsfield-groups.js";
import { writeCardInputs } from "./higgsfield-cards.js";
import { contactSheets } from "./higgsfield-sheet.js";
import { writeStudy } from "./higgsfield-study.js";

const GW = "https://fnf-api-gw.higgsfield.ai/fnf";
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url, fetchImpl) {
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error(`GET ${url} → ${res.status}`);
  return res.json();
}

// `generate?projectId=<uuid>` is already the folder id; `@user/projects/<slug>` goes through the publication.
export async function resolveFolder(url, fetchImpl = fetch) {
  const direct = new URL(url).searchParams.get("projectId");
  if (direct) return { folderId: direct, slug: direct.slice(0, 8), publication: null };
  const slug = new URL(url).pathname.split("/").filter(Boolean).at(-1);
  const html = await (await fetchImpl(url)).text();
  for (const id of new Set(html.match(UUID) ?? [])) {
    const pub = await fetchImpl(`${GW}/project-publications/${id}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (pub?.slug === slug && pub.snapshot_folder_id) return { folderId: pub.snapshot_folder_id, slug, publication: pub };
  }
  throw new Error(`No public publication with slug "${slug}" found on ${url}`);
}

export async function* pages(folderId, { fetchImpl = fetch, delayMs = 1000 } = {}) {
  let cursor = null;
  for (;;) {
    const q = `include_subfolders=true&size=50${cursor ? `&cursor=${cursor}` : ""}`;
    const body = await getJson(`${GW}/folders/${folderId}/items/v2?${q}`, fetchImpl);
    if (!body.items?.length) return;
    yield body.items;
    if (!body.cursor || String(body.cursor) === String(cursor)) return;
    cursor = body.cursor;
    await sleep(delayMs);
  }
}

const iso = (s) => (s ? new Date(s * 1000).toISOString() : null);

export function toAsset(item) {
  if (item.type !== "job") {
    const i = item.input ?? {};
    const kind = { media_input: "image", video_input: "video", audio_input: "audio" }[i.type] ?? "unknown";
    return { id: i.id, type: item.type, kind, model: null, created_at: iso(i.uploaded_at ?? i.created_at), filename: i.filename ?? null, size_bytes: i.size_bytes ?? null,
      prompt: null, refs: [], source_video_id: null, url: i.url ?? null, thumbnail_url: i.thumbnail_url ?? (kind === "image" ? i.url : null) ?? null,
      width: i.width ?? null, height: i.height ?? null, duration: i.duration ?? null };
  }
  const j = item.job;
  const p = j.params ?? {};
  const raw = j.results?.raw ?? {};
  const medias = p.medias ?? [];
  // image jobs list refs in input_images instead of medias
  const refs = [...medias.map((m) => ({ id: m.data?.id, role: m.role, type: m.data?.type, url: m.data?.url })),
    ...(p.input_images ?? []).map((m) => ({ id: m.id ?? m.data?.id, role: "image", type: m.type ?? m.data?.type, url: m.url ?? m.data?.url })),
    ...(p.input_video ? [{ id: p.input_video.id, role: "video", type: p.input_video.type ?? "video_input", url: p.input_video.url }] : [])];
  return {
    id: j.id, type: "job", kind: raw.type ?? "unknown", model: j.job_set_type, mode: p.model ?? null, created_at: iso(j.created_at),
    prompt: p.prompt ?? null, refs, source_video_id: refs.find((r) => r.role === "video")?.id ?? null,
    job_set_id: j.job_set_id, job_set_parent_id: j.job_set_parent_id, url: raw.url ?? null,
    // upscale jobs (topaz) have no thumbnail: ffmpeg takes the first frame of the mp4
    thumbnail_url: raw.thumbnail_url ?? (raw.type === "image" ? j.results?.min?.url : null) ?? raw.url ?? null,
    width: p.width ?? null, height: p.height ?? null, duration: p.duration ?? null, params: p,
  };
}

const exists = (f) => stat(f).then(() => true, () => false);

// ffmpeg reads the remote webp/png/jpg (or first mp4 frame) and writes a 640 px PNG; no full download.
// Ids and URLs come from the gateway: untrusted, so ids must be plain and URLs https.
async function toPng(url, dir, id) {
  if (!url) return;
  if (!/^[A-Za-z0-9_-]+$/.test(id ?? "")) throw new Error(`bad id ${id}`);
  if (new URL(url).protocol !== "https:") throw new Error(`bad url ${url}`);
  const out = path.join(dir, `${id}.png`);
  if (await exists(out)) return;
  const r = await runProcess("ffmpeg", ["-loglevel", "error", "-protocol_whitelist", "https,tls,tcp", "-y", "-i", url, "-frames:v", "1", "-vf", "scale='min(640,iw)':-2", out], { timeoutMs: 60_000 });
  if (r.code !== 0) throw new Error(`ffmpeg ${url}: ${r.stderr.trim().slice(0, 200)}`);
}

export function safeName(name, fallback) {
  const n = String(name ?? "").replace(/[^A-Za-z0-9._-]/g, "_").replace(/^\.+/, "");
  return n || fallback;
}

async function downloadFilm(asset, dir) {
  if (new URL(asset.url).protocol !== "https:") throw new Error(`bad url ${asset.url}`);
  await mkdir(dir, { recursive: true });
  const out = path.join(dir, safeName(asset.filename, `${asset.id}.mp4`));
  // curl resumes a partial file (-C -); a 3.5 GB film takes minutes
  const r = await runProcess("curl", ["-sSL", "--proto", "=https", "-C", "-", "-o", out, asset.url], { timeoutMs: 60 * 60_000 });
  if (r.code !== 0) throw new Error(`curl ${asset.url}: ${r.stderr.trim().slice(0, 200)}`);
  return out;
}

export async function collectProject(url, { out, types = ["video", "image"], sim = 0.8, film = false, study, fetchImpl = fetch, log = () => {} } = {}) {
  const { folderId, slug, publication } = await resolveFolder(url, fetchImpl);
  const dir = out ?? path.join(os.homedir(), ".jev-social", "higgsfield", slug);
  await mkdir(path.join(dir, "frames"), { recursive: true });
  await mkdir(path.join(dir, "refs"), { recursive: true });
  log(`folder ${folderId}${publication?.is_open_source ? " (open source)" : ""} → ${dir}`);

  const assets = [];
  let seen = 0;
  for await (const items of pages(folderId, { fetchImpl })) {
    seen += items.length;
    for (const it of items) assets.push(toAsset(it));
    log(`${seen} items`);
  }
  const kept = assets.filter((a) => types.includes(a.kind)).sort((a, b) => (a.created_at ?? "").localeCompare(b.created_at ?? ""));
  // a project that is not open source lists its items without prompts: stop instead of writing an empty study
  const prompts = kept.filter((a) => a.prompt).length;
  if (!prompts) throw new Error(`No prompt visible in ${url} (is_open_source: ${publication?.is_open_source ?? "unknown"}). Nothing written.`);
  const projectIds = new Set(assets.map((a) => a.id));
  for (const a of kept) for (const r of a.refs) r.in_project = projectIds.has(r.id);

  const errors = [];
  const refs = new Map(kept.flatMap((a) => a.refs.filter((r) => r.role === "image").map((r) => [r.id, r.url])));
  let n = 0;
  for (const a of kept) {
    await toPng(a.thumbnail_url, path.join(dir, "frames"), a.id).catch((e) => errors.push(e.message));
    if (++n % 50 === 0) log(`frames ${n}/${kept.length}`);
  }
  for (const [id, u] of refs) await toPng(u, path.join(dir, "refs"), id).catch((e) => errors.push(e.message));

  await writeFile(path.join(dir, "assets.jsonl"), kept.map((a) => JSON.stringify(a)).join("\n") + "\n");
  const groups = groupAssets(kept, { sim });
  await writeFile(path.join(dir, "groups.json"), JSON.stringify(groups, null, 1));
  const sheets = await contactSheets(dir, groups).catch((e) => { errors.push(e.message); return []; });
  const batches = await writeCardInputs(dir, kept, groups);
  // the edit = the longest uploaded video (THREAD: the 4K film in folder "edit"); downloaded only on request
  const cut = kept.filter((a) => a.type === "video_input").sort((a, b) => (b.duration ?? 0) - (a.duration ?? 0))[0];
  const filmInfo = cut && { id: cut.id, filename: cut.filename, size_bytes: cut.size_bytes, duration: cut.duration, url: cut.url };
  if (film && cut) filmInfo.path = await downloadFilm(cut, path.join(dir, "film"));
  if (publication) await writeFile(path.join(dir, "publication.json"), JSON.stringify(publication, null, 2));
  const byKind = Object.groupBy(assets, (a) => a.kind);
  const result = { dir, folderId, total: assets.length, kept: kept.length, prompts, groups: groups.length, batches: batches.length, film: filmInfo ?? null, sheets, refs: refs.size, errors,
    counts: Object.fromEntries(Object.entries(byKind).map(([k, v]) => [k, v.length])) };
  if (study) result.study = await writeStudy(study, { url, slug, raw: dir, publication, result });
  return result;
}
