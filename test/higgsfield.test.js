import assert from "node:assert/strict";
import test from "node:test";
import { pages, resolveFolder, toAsset } from "../src/higgsfield.js";

const extendJob = {
  type: "job",
  job: {
    id: "e0be1870-b526-48f3-9d5f-3b7fe2c3f3a0", created_at: 1788206266.94, job_set_type: "seedance_2_5",
    job_set_id: "6285a9bf", job_set_parent_id: null,
    results: { raw: { type: "video", url: "https://cdn/x.mp4", thumbnail_url: "https://cdn/x_thumbnail.webp" } },
    params: {
      prompt: "=== CONTINUATION ===", model: "video_extension", width: 1280, height: 720, duration: 30,
      medias: [
        { role: "image", data: { id: "a4a7", type: "media_input", url: "https://cdn/a4a7.jpg" } },
        { role: "video", data: { id: "src1", type: "video_input", url: "https://cdn/src1.mp4" } },
      ],
    },
  },
};
const imageJob = {
  type: "job",
  job: { id: "6e7f", created_at: 1788000000, job_set_type: "nano_banana_2",
    results: { raw: { type: "image", url: "https://cdn/6e7f.png" }, min: { type: "image", url: "https://cdn/6e7f_min.webp" } },
    params: { prompt: "One close-up photograph", input_images: [{ id: "r1", type: "image_job", url: "https://cdn/r1.png" }] } },
};
const upload = { type: "video_input", input: { id: "3d33", type: "video_input", filename: "THREAD_4k_V3.mp4", uploaded_at: 1789426617, thumbnail_url: "https://cdn/t.webp", duration: 334.875 } };

test("toAsset maps an Extend job: refs, source video, thumbnail", () => {
  const a = toAsset(extendJob);
  assert.equal(a.kind, "video");
  assert.equal(a.model, "seedance_2_5");
  assert.equal(a.mode, "video_extension");
  assert.equal(a.source_video_id, "src1");
  assert.deepEqual(a.refs.map((r) => [r.id, r.role]), [["a4a7", "image"], ["src1", "video"]]);
  assert.equal(a.thumbnail_url, "https://cdn/x_thumbnail.webp");
  assert.equal(a.created_at, "2026-08-31T19:57:46.940Z");
});

test("toAsset reads image-job refs from input_images and uses the min image as thumbnail", () => {
  const a = toAsset(imageJob);
  assert.equal(a.kind, "image");
  assert.deepEqual(a.refs, [{ id: "r1", role: "image", type: "image_job", url: "https://cdn/r1.png" }]);
  assert.equal(a.thumbnail_url, "https://cdn/6e7f_min.webp");
});

test("toAsset maps an upload without prompt", () => {
  const a = toAsset(upload);
  assert.equal(a.kind, "video");
  assert.equal(a.prompt, null);
  assert.equal(a.filename, "THREAD_4k_V3.mp4");
});

test("toAsset links an upscale job to its input video and falls back to the mp4 for the frame", () => {
  const a = toAsset({ type: "job", job: { id: "b3c5", created_at: 1, job_set_type: "topaz_video",
    results: { raw: { type: "video", url: "https://cdn/b3c5.mp4" } }, params: { input_video: { id: "d26b", url: "https://cdn/d26b.mp4" } } } });
  assert.equal(a.source_video_id, "d26b");
  assert.equal(a.thumbnail_url, "https://cdn/b3c5.mp4");
});

const jsonFetch = (bodies) => async (url) => {
  const body = bodies.shift();
  return { ok: true, json: async () => body, text: async () => body, url };
};

test("pages stops on empty items, null cursor and an unchanged cursor", async () => {
  const collect = async (bodies) => { const out = []; for await (const p of pages("f", { fetchImpl: jsonFetch(bodies), delayMs: 0 })) out.push(p.length); return out; };
  assert.deepEqual(await collect([{ items: [1, 2], cursor: "c1" }, { items: [3], cursor: null }]), [2, 1]);
  assert.deepEqual(await collect([{ items: [1], cursor: "c1" }, { items: [] }]), [1]);
  assert.deepEqual(await collect([{ items: [1], cursor: "c1" }, { items: [2], cursor: "c1" }]), [1, 1]);
});

test("resolveFolder takes projectId directly, else the publication whose slug matches", async () => {
  assert.equal((await resolveFolder("https://higgsfield.ai/generate?projectId=86e16cb0-e86c-47a2-bfd5-0b484822eaf4")).folderId, "86e16cb0-e86c-47a2-bfd5-0b484822eaf4");
  const other = "11111111-1111-1111-1111-111111111111";
  const pub = "c0a6f883-4523-4b07-b32f-aa2f78e1a1df";
  const fetchImpl = async (url) => {
    if (url.includes("/projects/")) return { ok: true, text: async () => `<a ${other}> <b ${pub}>` };
    const slug = url.endsWith(pub) ? "thread" : "other";
    return { ok: true, json: async () => ({ slug, snapshot_folder_id: `folder-of-${slug}` }) };
  };
  const r = await resolveFolder("https://higgsfield.ai/@pandaproduction/projects/thread", fetchImpl);
  assert.equal(r.folderId, "folder-of-thread");
});
