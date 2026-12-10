import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { parsePage, pickOutliers, validateHandle, watchShop } from "../src/shop-watch.js";

// The day file is the contract with veille-stock (atelier_posts_qui_explosent reads it).
// test/fixtures/shop/watch-day.json is the fixed sample: change it only together with veille-stock.
const SAMPLE = new URL("./fixtures/shop/watch-day.json", import.meta.url);
const now = () => new Date("2026-12-10T08:00:00.000Z");
const ts = (daysAgo) => Math.floor(now().getTime() / 1000) - daysAgo * 86_400;
const entry = (id, daysAgo, views, carrousel = false) => ({ id, timestamp: ts(daysAgo), view_count: views, uploader_id: "7254480216084612123", thumbnails: [{ url: carrousel ? "https://cdn/tos-photomode-x/a.jpeg" : "https://cdn/tos-video/a.jpeg" }] });

const listing = [
  entry("7715000000000000009", 0.5, 90_000), // too young
  entry("7715000000000000001", 3, 48_900, true),
  entry("7715000000000000002", 4, 2_500), // video: an outlier only once the two extremes are out
  entry("7715000000000000003", 5, 1_000), // under 3×
  entry("7715000000000000008", 9, 70_000), // too old
  entry("7715000000000000004", 10, 400),
  entry("7715000000000000005", 12, 330),
  entry("7715000000000000006", 15, 0), // 0 views: out of the median
  entry("7715000000000000007", 20, 300),
];

const anchors = [{ type: 35, extra: JSON.stringify([{ type: 33, component_key: "anchor_shop", id: "1729524993543673884", keyword: "Projecteur", extra: '{"product_id":1729524993543673884,"title":"Niklok Projecteur Portable","price":0,"market_price":0}' }]) }];
const page = (item) => `<html><script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify({ __DEFAULT_SCOPE__: { "webapp.video-detail": { statusCode: 0, itemInfo: { itemStruct: item } } } })}</script></html>`;
const pages = {
  "7715000000000000001": page({ id: "7715000000000000001", desc: "#TikTokShopBlackFriday", createTime: String(ts(3)), isAd: false, anchors, statsV2: { playCount: "48900", diggCount: "973", commentCount: "16", collectCount: "351" }, imagePost: { images: [{ imageURL: { urlList: ["https://cdn/1.jpeg"] } }, { imageURL: { urlList: ["https://cdn/2.jpeg"] } }] } }),
  "7715000000000000002": page({ id: "7715000000000000002", desc: "", createTime: String(ts(4)), isAd: true, stats: { playCount: 2500, diggCount: 12, commentCount: 0, collectCount: "3" }, video: { duration: 22, cover: "https://cdn/cover.jpeg" } }),
};

function deps(home, over = {}) {
  const calls = { list: [], pages: [], sleeps: [] };
  return {
    calls,
    accounts: ["monsieurbonplan9"],
    home,
    now,
    sleep: async (ms) => { calls.sleeps.push(ms); },
    list: async (handle, since) => { calls.list.push([handle, since]); return listing; },
    readPage: async (handle, id, opts) => { calls.pages.push([id, opts.video]); return { html: pages[id], video: opts.video ? "/tmp/video.mp4" : null }; },
    download: async () => {},
    frames: async (video, dir) => [path.join(dir, "01.jpg"), path.join(dir, "02.jpg")],
    ...over,
  };
}

test("pickOutliers: 30-day median without 0-view posts, 2 to 7 days old, at least 3×, best first", () => {
  const got = pickOutliers(listing, { now: now() });
  assert.equal(got.medianViews30d, 1750); // 300 330 400 1000 | 2500 48900 70000 90000
  assert.equal(got.posts30d, 9);
  assert.deepEqual(got.outliers.map((e) => e.id), ["7715000000000000001"]);
  assert.equal(pickOutliers(listing, { now: now(), top: 0 }).outliers.length, 0);
  assert.deepEqual(pickOutliers([], { now: now() }), { medianViews30d: 0, posts30d: 0, uploaderId: null, outliers: [] });
});

test("parsePage refuses a page without the post data", () => {
  assert.throws(() => parsePage("<html>Verify to continue</html>"), /captcha or login/);
  assert.throws(() => parsePage(page(undefined).replace('"statusCode":0', '"statusCode":10204')), /page refused/);
});

test("validateHandle keeps handles safe for a path and a URL", () => {
  assert.equal(validateHandle("@monsieur.bonplan9"), "monsieur.bonplan9");
  assert.throws(() => validateHandle("../etc"), /Invalid TikTok handle/);
});

test("watchShop writes the day file in the format veille-stock reads", async () => {
  const home = await mkdtemp(path.join(tmpdir(), "jev-watch-test-"));
  const d = deps(home, { list: async () => listing.filter((e) => e.id !== "7715000000000000009" && e.id !== "7715000000000000008") });
  const { file, day } = await watchShop(d);
  assert.equal(file, path.join(home, "shop", "watch", "2026-12-10.json"));
  assert.deepEqual(d.calls.pages, [["7715000000000000001", false], ["7715000000000000002", true]]);
  assert.deepEqual(d.calls.sleeps, [10_000]); // one page every 10 s
  const written = (await readFile(file, "utf8")).replaceAll(home, "<home>");
  if (process.env.UPDATE_SAMPLE) await writeFile(SAMPLE, written);
  assert.equal(written, await readFile(SAMPLE, "utf8"));
  assert.equal(day.partial, false);
});

test("watchShop stops at the first block, keeps what it read and marks the file partial", async () => {
  const home = await mkdtemp(path.join(tmpdir(), "jev-watch-test-"));
  const d = deps(home, { accounts: ["monsieurbonplan9", "lacavernedantoine"], list: async (handle) => { d.calls.list.push(handle); return listing.slice(1, 3).concat(listing.slice(5)); } });
  d.readPage = async (handle, id) => { d.calls.pages.push(id); return { html: id.endsWith("2") ? "<html>captcha</html>" : pages[id], video: null }; };
  const { file, day } = await watchShop(d);
  assert.equal(day.partial, true);
  assert.match(day.errors[0], /captcha or login/);
  assert.deepEqual(d.calls.list, ["monsieurbonplan9"]); // the second account is never requested
  assert.deepEqual(day.accounts[0].outliers.map((o) => o.id), ["7715000000000000001"]);
  assert.equal(JSON.parse(await readFile(file, "utf8")).partial, true);
});
