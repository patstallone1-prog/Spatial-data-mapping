// The words of the way over the street in Unreal ("Turn right onto Chestnut St in 60 m") out of the very line that is drawn
// (docs/198-corner-map.md). Pure. The page: x east, z south; a heading ``yaw`` faces (-sin yaw, -cos yaw); an angle here grows
// to the right.
//
//   A corner is where the line has really changed its way: bends within CORNER_M are one (a crossing's kerbs), and
//   a jog that goes on as it came is none. Nor is what gets you onto the way (its first few metres), or off it to the door.
//   Far from a corner its side is the line's own bend. At a corner, and until you have once faced along the way, it is the side
//   on which the way goes on from the way you face: that is what you see on the map, whichever way you happened to stand.

//: Bends this near each other are one corner, as long as it is not longer than SPAN_M (a curve that
//: goes on bending the same way: CURVE_M); a stretch's direction is taken over
//: so much of it, and its last LAST_M are only up to the door; one that goes back does so within BACK_M, a road's breadth;
//: what lies within WIGGLE_M of a straight line is one (m).
export const CORNER_M = 12, SPAN_M = 16, CURVE_M = 35, LOOK_M = 12, LAST_M = 10, BACK_M = 26, WIGGLE_M = 3.5;
//: At a corner (m) on foot, in a car; the first piece is only the way onto the way when it is no longer than this.
export const NEAR_M = { foot: 12, car: 20 }, ONTO_M = 19;
const RAD = Math.PI / 180, BEND = 35 * RAD, CURVE = 60 * RAD, OFF = 60 * RAD, ROUND = 140 * RAD, SHARP = 126 * RAD;
export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

//: A way with the points left out that lie on the line between the others (to ``off`` metres): {pts, at: each one's place in the whole}.
export function thinned(pts, off = 0.8) {
  const keep = new Set([0, pts.length - 1]), todo = [[0, pts.length - 1]];
  while (todo.length) {
    const [a, b] = todo.pop(); if (b - a < 2) continue;
    const [ax, az] = pts[a], dx = pts[b][0] - ax, dz = pts[b][1] - az, L2 = dx * dx + dz * dz; let most = off, k = -1;
    for (let i = a + 1; i < b; i += 1) { const px = pts[i][0] - ax, pz = pts[i][1] - az, t = L2 > 0 ? Math.max(0, Math.min(1, (px * dx + pz * dz) / L2)) : 0, d = Math.hypot(px - dx * t, pz - dz * t); if (d > most) { most = d; k = i; } }
    if (k > 0) { keep.add(k); todo.push([a, k], [k, b]); }
  }
  const at = [...keep].sort((p, q) => p - q);
  return { pts: at.map((i) => pts[i]), at };
}

//: The point ``d`` metres along the plan, and the way it goes from there (null where there is nothing left of it).
function pointAt({ pts, s }, d) {
  for (let i = 1; i < pts.length; i += 1) if (s[i] >= d) { const t = Math.max(0, (d - s[i - 1]) / Math.max(1e-6, s[i] - s[i - 1])); return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t]; }
  return pts[pts.length - 1];
}
export function headingAt(plan, d, look = LOOK_M) { const a = pointAt(plan, d), b = pointAt(plan, d + look), x = b[0] - a[0], z = b[1] - a[1]; return Math.hypot(x, z) < 2 ? null : Math.atan2(z, x); }

//: The plan's corners (guide-plan.mjs guidePlan: {pts, names, s, length}): [{k, s: its biggest bend, from, end, angle,
//: dir: "left" | "right" | "round", sharp, onto}], and ``jogs``: where one is over that goes on as it came.
export function cornersOf(plan) {
  // (From where you are on the way: what gets you onto it has no turn of its own.)
  const { pts, s, length, names = [] } = plan, base = pts.length > 2 && s[1] <= ONTO_M ? 1 : 0, at = thinned(pts.slice(base), WIGGLE_M).at.map((i) => i + base), all = [];
  const dir = (a, b) => Math.atan2(pts[b][1] - pts[a][1], pts[b][0] - pts[a][0]);
  for (let i = 1; i + 1 < at.length; i += 1) {
    const k = at[i], bend = wrap(dir(k, at[i + 1]) - dir(at[i - 1], k)), c = all[all.length - 1], on = c && Math.sign(bend) === Math.sign(c.angle);
    if (Math.abs(bend) < 10 * RAD || length - s[k] < LAST_M) continue;
    if (c && s[k] - c.end < (on ? LOOK_M * 1.5 : CORNER_M) && s[k] - c.from < (on ? CURVE_M : SPAN_M)) { c.angle += bend; c.end = s[k]; c.last = k; if (Math.abs(bend) > Math.abs(c.most) * 1.2) Object.assign(c, { k, s: s[k], most: bend }); }
    else all.push({ k, last: k, s: s[k], from: s[k], end: s[k], angle: bend, most: bend });
  }
  const out = [], jogs = [];
  for (const c of all) {
    // Seen from a little further off it must be the same: small bends that add up to a corner by chance are none.
    const a = headingAt(plan, Math.max(s[base], c.from - SPAN_M), Math.min(SPAN_M, c.from - s[base])), b = headingAt(plan, c.end, SPAN_M), seen = a === null || b === null ? null : wrap(b - a);
    if (seen !== null && (Math.abs(wrap(seen - c.angle)) > 60 * RAD || (Math.abs(c.angle) > 150 * RAD && Math.abs(seen) < ROUND))) c.angle = Math.abs(c.angle) > ROUND && seen * c.angle < 0 ? Math.sign(c.angle) * ROUND : seen;   // (a tight loop is still to the side it bends)
    if (Math.abs(c.angle) < (c.end - c.from > SPAN_M ? CURVE : BEND)) { if (c.end > c.from) jogs.push(c.end); continue; }
    let onto = null; for (let i = c.last; i < names.length && s[i] < c.end + LOOK_M && !onto; i += 1) onto = names[i];
    out.push({ k: c.k, s: c.s, from: c.from, end: c.end, angle: c.angle, dir: Math.abs(c.angle) > 150 * RAD && c.end - c.from < BACK_M ? "round" : c.angle > 0 ? "right" : "left", sharp: Math.abs(c.angle) > SHARP, onto });
  }
  return Object.assign(out, { jogs });
}

//: What is to be done now: {next: the corner to speak of | null, toNext, turn: "left" | "right" | "round" | null, faced}. ``along``: how far
//: along the plan you are; ``faced``: that you have once faced along it since the last corner (handed back for the next time).
export function nextOf(plan, corners, { along, piece = 0, yaw = 0, car = false, faced = false }) {
  const facing = Math.atan2(-Math.cos(yaw), -Math.sin(yaw)), ahead = corners.filter((c) => c.end > along + 0.5);
  const onto = piece === 0 && plan.s[1] <= ONTO_M ? plan.s[1] : 0, side = (a) => (Math.abs(a) > ROUND ? "round" : a > 0 ? "right" : "left");
  const first = ahead[0], here = first && first.s - Math.max(along, onto) <= (car ? NEAR_M.car : NEAR_M.foot) ? first : null;
  if (corners.jogs?.some((q) => Math.abs(q - along) < 5)) faced = false;
  // From where the way is a way: past the corner you are at, or past what gets you onto it.
  const h = headingAt(plan, here ? Math.max(along, Math.min(here.end, here.s + SPAN_M)) : Math.max(along, onto)), off = h === null ? 0 : wrap(h - facing);
  if (here ? Math.abs(off) > BEND : !faced && Math.abs(off) > OFF) {
    const turn = side(off), own = here && here.dir === turn;
    return { turn, faced: false, toNext: own ? Math.max(0, here.s - along) : 0, next: { ...(here || {}), dir: turn, sharp: Boolean(own && here.sharp), onto: here?.onto || null } };
  }
  const next = here ? ahead[1] || null : first || null;
  // (Not faced before you are on it, nor while it soon goes another way: what gets you there may be a corner of its own.)
  const later = headingAt(plan, Math.max(along, onto) + LOOK_M);
  return { turn: null, faced: faced || (along >= onto - 0.5 && (later === null || Math.abs(wrap(later - facing)) < OFF)), next, toNext: next ? next.s - along : null };
}

//: Those words, for what guide-plan.mjs guideWords has none: a way that goes back beside itself (round the middle of a road).
export function roundWords(toNext) { return toNext < 12 ? "Turn round" : `Turn round in ${Math.round(toNext / 5) * 5} m`; }
