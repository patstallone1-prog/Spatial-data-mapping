// How loud a thing is where you stand, whether it is heard at all, and which few are played
// (docs/164-sound.md). Pure: no audio, no clock (tests/city_sound.test.mjs).
//
// The owner's rule (2026-12-23): a sound comes in by how near it is to you, and plays only if it
// comes to at least one notch of the volume. A source has a loudness ``db`` one metre from it. At
// your ear it is less by the distance and by any wall between. The volume has ten notches of
// NOTCH_DB each: at volume 10 a source of FULL_DB at your ear plays at all ten, and every NOTCH_DB
// under that is a notch less; each notch you turn the volume down takes one off everything.

export const NOTCHES = 10, NOTCH_DB = 4, FULL_DB = 75;
//: A wall or a closed door between you and it, and what is left of the high notes behind one (Hz).
export const WALL_DB = 16, WALL_HZ = 750, OPEN_HZ = 20000;
//: The most voices at once, and of each group; the seconds a steady sound takes to come in and go.
export const VOICES_MAX = 24;
export const GROUP_MAX = Object.freeze({ engine: 6, pass: 3, steps: 6, voice: 3, siren: 2, life: 4, horn: 2, bed: 6, room: 4, hit: 5, you: 6, other: 5 });
export const FADE_IN_S = 0.9, FADE_OUT_S = 0.7, CUT_S = 0.05, GLIDE_S = 0.12;
//: One that is playing keeps its place until it is this many notches under the line (no flutter
//: on and off at the edge of hearing).
const HOLD_NOTCH = 0.35;

//: The loudness at your ear of a source of ``db`` (at 1 m) ``d`` metres off.
export function levelAt(db, d, { walls = 0, near = 1 } = {}) {
  const m = Math.max(near, d, 0.5);
  return db - 20 * Math.log10(m) - 0.012 * m - walls * WALL_DB;
}
//: The notches a loudness comes to at a volume (0 to 10): under 1, it is not heard.
export function notchesOf(level, volume) {
  if (!(volume > 0)) return 0;
  return Math.max(0, Math.min(NOTCHES, volume - (FULL_DB - level) / NOTCH_DB));
}
//: The gain a recording (all levelled alike) is played at for its notches.
export const gainOf = (notches) => (notches <= 0 ? 0 : 10 ** ((-(NOTCHES - Math.min(NOTCHES, notches)) * NOTCH_DB) / 20));
//: How far a source of ``db`` carries at a volume: where it falls to its last notch.
export function reachOf(db, volume, walls = 0) {
  if (notchesOf(levelAt(db, 0.5, { walls }), volume) < 1) return 0;
  let a = 0.5, b = 3000;
  for (let i = 0; i < 40; i += 1) { const m = (a + b) / 2; if (notchesOf(levelAt(db, m, { walls }), volume) >= 1) a = m; else b = m; }
  return a;
}
//: Left (-1) to right (1): by its bearing from where you face, less the nearer it is (a thing at
//: your feet is on both sides). ``yaw``: the city's (0 looks along -z).
export function panOf(you, x, z) {
  const dx = x - you.x, dz = z - you.z, d = Math.hypot(dx, dz);
  if (d < 0.05) return 0;
  const rx = Math.cos(you.yaw || 0), rz = -Math.sin(you.yaw || 0);
  return Math.max(-1, Math.min(1, ((dx * rx + dz * rz) / d) * (d / (d + 2.5)) * 0.9));
}

//: What is played, from what there is to hear.
//:   ``sources``: [{key, group, db, x, z, walls, mix}] -- no x: all round you (the wind, a room).
//:   ``you``: {x, z, yaw}; ``volume``: 0..10; ``mixes``: {street, people, you}: 0..10 each, a
//:   part's own notches (10: as it is). ``playing``: the keys already heard.
//: Returns Map key -> {notches, gain, pan, hz}, the loudest first.
export function choose(sources, { you, volume = 7, mixes = null, playing = null, max = VOICES_MAX } = {}) {
  const heard = [];
  for (const s of sources) {
    const d = Number.isFinite(s.x) ? Math.hypot(s.x - you.x, s.z - you.z) : 1;
    const own = mixes?.[s.mix] ?? NOTCHES;
    if (own <= 0) continue;
    const n = notchesOf(levelAt(s.db, d, { walls: s.walls || 0 }), volume - (NOTCHES - own));
    const was = playing?.has(s.key);
    if (n < (was ? 1 - HOLD_NOTCH : 1)) continue;
    heard.push({ s, n: n + (was ? 0.4 : 0), notches: n });
  }
  heard.sort((a, b) => b.n - a.n);
  const out = new Map(), groups = {};
  for (const { s, notches } of heard) {
    if (out.size >= max) break;
    const g = s.group || "other", cap = GROUP_MAX[g] ?? GROUP_MAX.other;
    if ((groups[g] || 0) >= cap || out.has(s.key)) continue;
    groups[g] = (groups[g] || 0) + 1;
    out.set(s.key, { notches, gain: gainOf(notches), pan: Number.isFinite(s.x) ? panOf(you, s.x, s.z) : 0, hz: s.walls ? WALL_HZ : OPEN_HZ });
  }
  return out;
}
