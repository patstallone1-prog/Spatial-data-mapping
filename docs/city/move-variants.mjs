// Variations of the game's moves (docs/85-animation-variations.md): Kimodo's takes of each move
// (models/moves/variants, tools/avatars/kimodo_moves.py), and which of them to play each time, mixed
// with which and how much -- so no two punches, no two people standing at a stop, move alike. Pure:
// the walker (module 22) and the crowd (npc-figures.mjs) ask it, and play what it says.

//: Where the variations are published (one GLB per body, and variants.json beside them).
export const VARIANTS_DIR = "city/models/moves/variants";

//: How each kind of move's variations are played (kimodo_moves.py says which a move is):
//:  ``mix``   a one-off: one take at random (never the last one played), a second under it at
//:            ``under`` weight, fitted to its length, and the tempo moved a little;
//:  ``pick``  a one-off whose phases differ too much to average (a fall, a throw): one take, alone;
//:  ``chain`` a held loop: a take per time round, the next chosen as one comes round, faded into
//:            over ``seam`` s, a second under it at ``under`` weight;
//:  ``gait``  a step cycle: Kimodo's takes all start on the left heel coming down, so two blend in
//:            step; never one of them with the original clip, whose stride starts elsewhere.
export const BLEND = {
  mix: { under: [0.2, 0.45], bare: 0.15, tempo: [0.93, 1.07] },
  pick: { under: null, bare: 1, tempo: [0.95, 1.05] },
  chain: { under: [0.15, 0.3], bare: 0.25, tempo: [0.95, 1.05], seam: 0.35 },
  gait: { under: [0.1, 0.3], bare: 0.3, tempo: [1, 1] },
};

//: The small things people do while they stand about (docs/85 section 3.2), and how often:
//: one now and then, after ``after`` seconds idle (a range, chosen anew each time).
export const FIDGETS = { moves: ["ShiftWeight", "LookAround", "CheckWatch", "ScratchHead", "Stretch", "Cough", "Yawn", "TieShoe"],
  weights: [5, 5, 3, 3, 2, 1.5, 1, 0.4], after: [7, 22], night: { Yawn: 4, Stretch: 3 } };

//: A small seeded stream (mulberry32 on a string's hash): the same person, the same draws.
export function seeded(text) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i += 1) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  let s = h >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

//: The variations of every move for one body, from variants.json: {move: {blend, loops, takes:
//: [{name, duration, reach, original}]}}. ``originals``: the clips the body already has (the walker's
//: actions, the crowd's baked table), so a move's own clip is take 0 where there is one. ``clipName``
//: maps a move's name to its name among ``originals`` (the crowd's ``Move:X``).
export function variantTable(manifest, body, originals = [], clipName = (n) => n) {
  const target = manifest?.targets?.[body];
  const out = {};
  if (!target) return out;
  const have = new Set(originals);
  for (const [name, c] of Object.entries(target.clips || {})) {
    const e = out[c.move] ||= { blend: c.blend, loops: c.loops, takes: [] };
    if (have.size && !have.has(clipName(name))) continue;
    e.takes.push({ name, k: c.k, duration: c.duration_s, reach: c.reach || null, original: false });
  }
  for (const [move, e] of Object.entries(out)) {
    e.takes.sort((a, b) => a.k - b.k);
    const own = clipName(move);
    if (have.has(own)) e.takes.unshift({ name: move, k: 0, duration: null, reach: null, original: true });
    if (!e.takes.length) delete out[move];
  }
  return out;
}

const between = (r, [a, b]) => a + (b - a) * r();

//: What to play for ``move`` this time: {take, under, weight (of ``under``), tempo}. ``last``: the
//: take played last time (not played twice running where there is another). ``durationOf(name)``
//: gives a take's length where the table has none (the original's).
export function chooseTakes(entry, rng, last = null) {
  if (!entry || !entry.takes.length) return null;
  const how = BLEND[entry.blend] || BLEND.mix;
  const takes = entry.takes;
  const pool = takes.length > 1 ? takes.filter((t) => t.name !== last) : takes;
  const take = pool[Math.floor(rng() * pool.length) % pool.length];
  let under = null, weight = 0;
  if (how.under && rng() >= how.bare) {
    // (In step only among takes that start on the same footfall: Kimodo's, for a gait.)
    const others = takes.filter((t) => t.name !== take.name && !(entry.blend === "gait" && (t.original || take.original)));
    if (others.length) { under = others[Math.floor(rng() * others.length) % others.length]; weight = between(rng, how.under); }
  }
  return { take: take.name, under: under?.name || null, weight, tempo: between(rng, how.tempo), reach: take.reach, seam: how.seam || 0 };
}

//: The rate the take laid under plays at, so it starts and ends with the one over it.
export const underRate = (overDuration, underDuration) => (overDuration > 0 && underDuration > 0 ? underDuration / overDuration : 1);

//: A fidget to do now, after ``idleFor`` seconds standing (``due``: the idle time it was due at,
//: drawn by ``fidgetDue``), or null. ``has(move)``: whether the body can play it; ``night``: more
//: yawning and stretching.
export function chooseFidget(rng, has, { night = false } = {}) {
  const list = FIDGETS.moves.map((m, i) => [m, FIDGETS.weights[i] * (night ? FIDGETS.night[m] || 1 : 1)]).filter(([m]) => has(m));
  const total = list.reduce((a, [, w]) => a + w, 0);
  if (!total) return null;
  let x = rng() * total;
  for (const [m, w] of list) { x -= w; if (x <= 0) return m; }
  return list[list.length - 1][0];
}
//: How long to stand before the next fidget (s).
export const fidgetDue = (rng) => between(rng, FIDGETS.after);
