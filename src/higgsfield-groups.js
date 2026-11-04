// Group the takes of one scene (no LLM): same job_set, same Extend source, or near-identical prompt.
// Per group: count, first, last, and the line diff first→last (the author's fixes are the lesson).

const norm = (s) => s.toLowerCase().replace(/\s+/g, " ").trim();

function shingles(text) {
  const w = norm(text).split(" ");
  const set = new Set();
  for (let i = 0; i + 2 < w.length; i++) set.add(w.slice(i, i + 3).join(" "));
  if (!set.size) set.add(w.join(" "));
  return set;
}

function jaccard(a, b) {
  let n = 0;
  for (const t of a) if (b.has(t)) n++;
  return n / (a.size + b.size - n || 1);
}

// Prompts are hand-wrapped, so lines move between takes: compare sentences and "=== TITLE ===" headers instead.
const units = (t) => t.replace(/\s+/g, " ").replace(/(=== [^=]+ ===)/g, "\n$1\n").replace(/([.!?:])\s+(?=[A-Z<"“(])/g, "$1\n").split("\n").map((l) => l.trim()).filter(Boolean);

// Sentences only in `a` (-) and only in `b` (+), in order; LCS, falls back to set difference when huge.
export function lineDiff(a, b) {
  const x = units(a);
  const y = units(b);
  if (x.length * y.length > 4_000_000) {
    const sx = new Set(x), sy = new Set(y);
    return [...x.filter((l) => !sy.has(l)).map((l) => `- ${l}`), ...y.filter((l) => !sx.has(l)).map((l) => `+ ${l}`)].join("\n");
  }
  const dp = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1));
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) {
    dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  }
  const out = [];
  let i = 0, j = 0;
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) { i++; j++; }
    else if (j < y.length && (i === x.length || dp[i][j + 1] >= dp[i + 1][j])) out.push(`+ ${y[j++]}`);
    else out.push(`- ${x[i++]}`);
  }
  return out.join("\n");
}

export function groupAssets(assets, { sim = 0.8 } = {}) {
  const items = assets.filter((a) => a.prompt);
  const parent = items.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (i, j) => { parent[find(i)] = find(j); };

  // exact keys: same batch, same Extend source + mode
  const seen = new Map();
  items.forEach((a, i) => {
    for (const key of [a.job_set_id && `set:${a.job_set_id}`, a.source_video_id && `src:${a.model}:${a.mode}:${a.source_video_id}`]) {
      if (!key) continue;
      if (seen.has(key)) union(i, seen.get(key)); else seen.set(key, i);
    }
  });
  // near-duplicate prompts within one model
  const sets = items.map((a) => shingles(a.prompt));
  for (let i = 0; i < items.length; i++) for (let j = 0; j < i; j++) {
    if (items[i].model === items[j].model && find(i) !== find(j) && jaccard(sets[i], sets[j]) >= sim) union(i, j);
  }

  const byRoot = Object.values(Object.groupBy(items.map((_, i) => i), find));
  const groups = byRoot.map((idx) => {
    const m = idx.map((i) => items[i]).sort((a, b) => a.created_at.localeCompare(b.created_at));
    const first = m[0], last = m.at(-1);
    const ids = (a) => new Set(a.refs.map((r) => r.id));
    const f = ids(first), l = ids(last);
    return {
      model: first.model, mode: first.mode, kind: first.kind, count: m.length,
      from: first.created_at, to: last.created_at,
      first: first.id, last: last.id, members: m.map((a) => a.id),
      refs_added: [...l].filter((id) => !f.has(id)), refs_removed: [...f].filter((id) => !l.has(id)),
      diff: m.length > 1 ? lineDiff(first.prompt, last.prompt) : "",
    };
  });
  return groups.sort((a, b) => a.from.localeCompare(b.from)).map((g, n) => ({ id: `g${String(n + 1).padStart(3, "0")}`, ...g }));
}
