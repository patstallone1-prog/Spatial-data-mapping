// What a meeting leaves in the world, kept by the city (docs/89, Part 2, P-4): one record per
// thing changed -- a crack or a hole in a wall, a post leaning or laid down, a bin or a piece of
// furniture moved or tipped, a run of fence broken through -- so every player sees it, and it is
// still there after a reload, until the city (or the owner) puts it right. The physics decides
// what happened (bodies.mjs, the material laws of doc 62); this only keeps it.
//
// A record: { key, kind, state, archetype, x, z, y?, pose?, face?, marks?, by, at, mend_at }.
//   kind  -- "instance" (one of many drawn together: a meter, a pole, a bin), "whole" (a thing
//            drawn as itself: a street tree, a bench), "merged" (a run of fence drawn as one mesh),
//            "wall" (a building's wall). What furnishes a room is part of the room and is never
//            moved (isPartOfRoom, docs/148), so no change to it is kept.
//   state -- how it was left (STATES, worst last).
//   pose  -- where it now is, for "moved", "tipped", "leaning" and "down": the meeting's own figures
//            ({ fate, tilt_deg, fx, fz, bias, along, across }, or { dx, dz, y, qx, qy, qz, qw }).
//   face  -- where on a wall: { px, pz, nx, nz, y, size }.

//: How a thing can be left, least to worst. A thing is never set back to a lesser state by a later
//: meeting: a hole is not made a crack again.
export const STATES = ["marked", "moved", "cracked", "leaning", "tipped", "breached", "down", "gone"];
export const KINDS = ["instance", "whole", "merged", "wall"];
//: What furnishes a room -- a sofa, the lamp on a table, a picture, a shop's shelf -- stays where
//: the room has it: walking into it, climbing on it or driving at the house never shifts, rocks or
//: lifts it, nor what stands on it. (``fixed``: anything else set the same way; ``loose``: a thing
//: somebody put down in the room, which is not of it.)
export const isPartOfRoom = (o) => Boolean(o?.userData?.fixed || (!o?.userData?.loose && String(o?.userData?.surface || "").startsWith("furnishing:")));
//: Hours until it is put right, by kind and state: the city mends its street things and fences
//: (repair_hours, as broken ones), an owner their walls; marks wear off.
export const MEND_H = {
  instance: { default: 48 }, whole: { default: 72, down: 24 * 30 }, merged: { default: 72 },
  wall: { default: 24 * 5, marked: 24 },
};
//: The most marks kept on one thing; how far from the player (m) a change may be sent; key length.
export const CHANGE = { marks: 12, reach_m: 40, key_max: 120 };

//: The worse of two states.
export const worse = (a, b) => (STATES.indexOf(b) > STATES.indexOf(a) ? b : a);

//: A stable key for a thing changed (so a reload, or another player, finds the same one): by what
//: it is and where it stands, to the decimetre.
export function changeKey(kind, { archetype = "", x = 0, z = 0, place = null } = {}) {
  if (kind === "wall") return `wall:${place}:${Math.round(x * 2)}:${Math.round(z * 2)}`.slice(0, CHANGE.key_max);
  return `${kind}:${archetype}:${Math.round(x * 10)}:${Math.round(z * 10)}`.slice(0, CHANGE.key_max);
}

const num = (v, lo = -1e7, hi = 1e7) => (Number.isFinite(+v) ? Math.max(lo, Math.min(hi, +v)) : null);
const pick = (o, keys, lo, hi) => {
  if (!o || typeof o !== "object") return null;
  const out = {};
  for (const k of keys) { const v = o[k]; if (typeof v === "string" && k === "fate") out[k] = v.slice(0, 16); else { const n = num(v, lo, hi); if (n !== null) out[k] = n; } }
  return Object.keys(out).length ? out : null;
};

//: A change as sent, checked and cut to what is kept (null when it is no change at all).
export function cleanChange(c) {
  if (!c || typeof c !== "object") return null;
  const kind = KINDS.includes(c.kind) ? c.kind : null, state = STATES.includes(c.state) ? c.state : null;
  if (!kind || !state || typeof c.key !== "string" || !c.key || c.key.length > CHANGE.key_max) return null;
  const x = num(c.x), z = num(c.z);
  if (x === null || z === null) return null;
  const out = { key: c.key, kind, state, x, z, archetype: typeof c.archetype === "string" ? c.archetype.slice(0, 80) : null };
  if (num(c.y) !== null) out.y = num(c.y);
  if (kind === "wall") out.place = String(c.place ?? "").slice(0, 60);
  const pose = pick(c.pose, ["fate", "tilt_deg", "fx", "fz", "bias", "along", "across", "dx", "dz", "w", "x", "y", "z", "qx", "qy", "qz", "qw"], -1e7, 1e7);
  if (pose) out.pose = pose;
  const face = pick(c.face, ["px", "pz", "nx", "nz", "y", "size", "half"], -1e7, 1e7);
  if (face) out.face = face;
  if (Array.isArray(c.marks)) out.marks = c.marks.slice(0, CHANGE.marks).map((m) => pick(m, ["px", "pz", "y", "nx", "nz", "size"], -1e7, 1e7)).filter(Boolean);
  return out;
}

//: When a change is put right (ms), from when it was made.
export function mendAt(change, at) {
  const by = MEND_H[change.kind] || { default: 48 };
  return at + (by[change.state] ?? by.default) * 3_600_000;
}

//: The record kept: a new change merged into what was there -- the worse state, the later pose
//: (where it now is), the marks added to (the newest kept), the mending put off to the latest.
export function mergeChange(prior, change, by, at) {
  if (!prior) return { ...change, by, at, mend_at: mendAt(change, at) };
  const out = { ...prior, ...change, state: worse(prior.state, change.state), by, at };
  if (prior.pose && !change.pose) out.pose = prior.pose;
  if (prior.face && !change.face) out.face = prior.face;
  out.marks = [...(prior.marks || []), ...(change.marks || [])].slice(-CHANGE.marks);
  if (!out.marks.length) delete out.marks;
  out.mend_at = Math.max(prior.mend_at || 0, mendAt(out, at));
  return out;
}
