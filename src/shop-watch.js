import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { localDate, shopAnchors } from "./shop.js";

// TikTok Shop competitor watch (veille-stock): posts that make at least 3× their account's usual.
// Collection only: no sales, no analysis. yt-dlp lists each account once, then the top outliers'
// pages are opened one every 10 s. No socai, no TikTok session. Any block stops the whole run.
// The day file is a contract with veille-stock: test/shop-watch.test.js pins its format.

const exec = promisify(execFile);
const DAY = 86_400_000;
const MEDIAN_DAYS = 30;
const MIN_AGE_DAYS = 2;
const FACTOR = 3;
const PAGE_PAUSE_MS = 10_000;
const FRAMES = 6;
const HANDLE = /^[\w.]{1,40}$/;
const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const validateHandle = (value) => {
  const handle = String(value).trim().replace(/^@/, "");
  if (!HANDLE.test(handle)) throw new Error(`Invalid TikTok handle: ${value}`);
  return handle;
};

const median = (values) => {
  const s = [...values].sort((a, b) => a - b);
  if (!s.length) return 0;
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

/** Flat yt-dlp entries of one account → its 30-day usual and the posts that beat it. */
export function pickOutliers(entries, { now, days = 7, top = 5 }) {
  const t = now.getTime();
  const recent = entries.filter((e) => e?.id && e.timestamp && e.timestamp * 1000 >= t - MEDIAN_DAYS * DAY && e.timestamp * 1000 <= t);
  const medianViews30d = median(recent.map((e) => e.view_count).filter((v) => v > 0));
  const outliers = medianViews30d
    ? recent
        .filter((e) => {
          const age = t - e.timestamp * 1000;
          return age >= MIN_AGE_DAYS * DAY && age <= days * DAY && e.view_count >= FACTOR * medianViews30d;
        })
        .sort((a, b) => b.view_count - a.view_count)
        .slice(0, top)
    : [];
  return { medianViews30d, posts30d: recent.length, uploaderId: recent[0]?.uploader_id ? String(recent[0].uploader_id) : null, outliers };
}

/** yt-dlp --write-pages dump (the post's HTML) → itemStruct. Throws when TikTok served anything else. */
export function parsePage(html) {
  const script = /<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>(.*?)<\/script>/s.exec(html)?.[1];
  if (!script) throw new Error("page without data (captcha or login wall?)");
  const detail = JSON.parse(script)?.__DEFAULT_SCOPE__?.["webapp.video-detail"];
  const item = detail?.itemInfo?.itemStruct;
  if (!item?.id || detail.statusCode !== 0) throw new Error(`page refused (statusCode ${detail?.statusCode ?? "?"} ${detail?.statusMsg ?? ""})`.trim());
  return item;
}

const count = (value) => Number(value) || 0;

/** itemStruct → one outlier of the day file. Ids stay strings (19 digits). */
export function outlierRow(item, { handle, medianViews30d, media }) {
  const [anchor] = shopAnchors(item);
  const stats = item.statsV2 ?? item.stats ?? {};
  const views = count(stats.playCount);
  return {
    id: String(item.id),
    url: `https://www.tiktok.com/@${handle}/${item.imagePost ? "photo" : "video"}/${item.id}`,
    type: item.imagePost ? "carrousel" : "video",
    createdAt: new Date(Number(item.createTime) * 1000).toISOString(),
    views,
    ratio: Math.round((views / medianViews30d) * 10) / 10,
    likes: count(stats.diggCount),
    saves: count(stats.collectCount),
    comments: count(stats.commentCount),
    isAd: Boolean(item.isAd),
    caption: item.desc || "",
    // The anchor carries price 0 (spike S0): null until a real price shows up.
    product: anchor ? { productId: anchor.productId, title: anchor.title, price: anchor.price || null } : null,
    media,
  };
}

// A slide without a URL stops the run: a renumbered carrousel would look complete.
const slideUrls = (item) => (item.imagePost?.images ?? []).map((image, i) => {
  const urls = image?.imageURL?.urlList ?? [];
  if (!urls.length) throw new Error(`${item.id}: slide ${i + 1} has no image URL`);
  return urls;
});

// --- real adapters (injected in tests) ---

/** One listing per account, cut at `sinceTs`: the list is newest first, so yt-dlp stops at the first older post (exit 101). */
async function ytdlpList(handle, sinceTs) {
  const args = ["--flat-playlist", "-j", "--no-warnings", "--extractor-retries", "0", "--break-match-filters", `timestamp>=?${sinceTs}`, "--", `https://www.tiktok.com/@${handle}`];
  const { stdout } = await exec("yt-dlp", args, { maxBuffer: 256 * 1024 * 1024, timeout: 600_000 }).catch((error) => {
    if (error.code === 101) return error; // break-match-filters reached the cutoff: stdout holds the kept posts
    throw new Error(`yt-dlp list: ${String(error.stderr || error.message).trim().split("\n").pop().slice(0, 300)}`);
  });
  return stdout.split("\n").filter(Boolean).map((line) => JSON.parse(line));
}

/** Opens one post page. Videos are downloaded in the same call (frames need the file). Returns { html, video }. */
async function ytdlpPage(handle, id, { video }) {
  const dir = await mkdtemp(path.join(tmpdir(), "jev-watch-"));
  const args = ["--write-pages", "--no-warnings", "--extractor-retries", "0", ...(video ? ["-o", "video.%(ext)s"] : ["--skip-download"]), "--", `https://www.tiktok.com/@${handle}/video/${id}`];
  // yt-dlp exits 1 on carrousels (no video format) after writing the page: judge on the files, not the exit code.
  const failure = await exec("yt-dlp", args, { cwd: dir, maxBuffer: 64 * 1024 * 1024, timeout: 180_000 }).then(() => null, (error) => error);
  const names = await readdir(dir);
  let html = null;
  for (const name of names.filter((n) => n.endsWith(".dump"))) {
    const text = await readFile(path.join(dir, name), "utf8");
    if (text.includes("__UNIVERSAL_DATA_FOR_REHYDRATION__")) html = text;
  }
  const file = names.find((n) => n.startsWith("video.") && !n.endsWith(".part"));
  if (!html) {
    await rm(dir, { recursive: true, force: true });
    throw new Error(`yt-dlp page: ${String(failure?.stderr || failure?.message || "no page written").trim().split("\n").pop().slice(0, 300)}`);
  }
  return { html, video: file ? path.join(dir, file) : null, dir };
}

async function fetchFile(urls, file) {
  let last;
  for (const url of urls) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await writeFile(file, Buffer.from(await res.arrayBuffer()));
      return;
    } catch (error) { last = error; }
  }
  throw new Error(`image download: ${last?.message ?? "no url"}`);
}

async function ffmpegFrames(video, dir, duration) {
  const files = [];
  for (let i = 0; i < FRAMES; i += 1) {
    const file = path.join(dir, `${String(i + 1).padStart(2, "0")}.jpg`);
    const second = ((duration || FRAMES) * (i + 0.5)) / FRAMES;
    await exec("ffmpeg", ["-y", "-loglevel", "error", "-ss", second.toFixed(2), "-i", video, "-frames:v", "1", "-vf", "scale=540:-2", "-q:v", "4", file]).catch(() => {});
    files.push(file);
  }
  const written = new Set(await readdir(dir));
  return files.filter((file) => written.has(path.basename(file)));
}

export async function watchShop({ accounts, days = 7, top = 5, home, now = () => new Date(), sleep = defaultSleep, log = () => {}, list = ytdlpList, readPage = ytdlpPage, download = fetchFile, frames = ffmpegFrames }) {
  const started = now();
  const day = { runAt: started.toISOString(), partial: false, errors: [], accounts: [] };
  const sinceTs = Math.floor((started.getTime() - MEDIAN_DAYS * DAY) / 1000);
  let pages = 0;

  try {
    for (const handle of accounts) {
      const entries = await list(handle, sinceTs);
      const { medianViews30d, posts30d, uploaderId, outliers } = pickOutliers(entries, { now: started, days, top });
      // An empty listing of a tracked account is treated as a block, not as "no posts".
      if (!posts30d) throw new Error(`@${handle}: empty listing`);
      const account = { handle, uploaderId, medianViews30d, posts30d, outliers: [] };
      day.accounts.push(account);
      log(`watch: @${handle} ${posts30d} posts over 30 days, median ${medianViews30d} views, ${outliers.length} outliers`);

      for (const entry of outliers) {
        if (pages++) await sleep(PAGE_PAUSE_MS);
        const isCarrousel = JSON.stringify(entry.thumbnails ?? "").includes("photomode");
        const page = await readPage(handle, String(entry.id), { video: !isCarrousel });
        try {
          const item = parsePage(page.html);
          const dir = path.join(home, "etudes", handle, item.imagePost ? "slides" : "frames", String(item.id));
          await mkdir(dir, { recursive: true });
          const media = [];
          if (item.imagePost) {
            for (const [i, urls] of slideUrls(item).entries()) {
              const file = path.join(dir, `${String(i + 1).padStart(2, "0")}.jpg`);
              await download(urls, file);
              media.push(file);
            }
          } else {
            if (!page.video) throw new Error(`@${handle}/${item.id}: video not downloaded`);
            const cover = path.join(dir, "cover.jpg");
            await download([item.video?.cover, item.video?.originCover].filter(Boolean), cover);
            media.push(cover, ...(await frames(page.video, dir, Number(item.video?.duration) || 0)));
          }
          const row = outlierRow(item, { handle, medianViews30d, media });
          account.outliers.push(row);
          log(`watch:   ${row.type} ${row.id} ${row.views} views (×${row.ratio}), ${media.length} files`);
        } finally {
          if (page.dir) await rm(page.dir, { recursive: true, force: true });
        }
      }
    }
  } catch (error) {
    // Captcha, forced login, any error: stop here, never work around it. What was read is still written.
    day.partial = true;
    day.errors.push(error.message);
  }

  const outDir = path.join(home, "shop", "watch");
  await mkdir(outDir, { recursive: true, mode: 0o700 });
  const file = path.join(outDir, `${localDate(started)}.json`);
  await writeFile(file, `${JSON.stringify(day, null, 2)}\n`, { mode: 0o600 });
  return { file, day };
}
