// What a click near several things means: the one the player most likely meant (docs/81). Pure
// (tests/city_pick.test.mjs); the page (view.mjs) gathers what is near and puts each on the screen.
//
// A click is not a ray that has to touch the thing. Everything the click could be for -- a product
// on a shelf, a thing on the ground, a seat, someone serving, a plate on a table, the ground to set
// down on -- is a candidate with where it is on the screen and how big it is there. The pointer
// chooses among those within a generous radius of it (PICK.radius_px), weighted:
//   - by how far off the thing the pointer is on the screen (inside its outline counts as on it);
//   - by reach: a thing at hand before one across the room (the walk over to it is the click's too);
//   - by what the action can apply to now: what is in the hand (carrying something, the ground to
//     set it down on; empty-handed, things to take), and an action that cannot be done comes last;
//   - by the action's own standing (a product before the shelf it is on, a person before the floor).
// The same choice is made as the pointer moves (at most one pass a move), so the hint strip says
// what a click there will do before it is pressed.

//: The pointer reaches this far round itself (CSS px) for something to click, and a thing this
//: near the pointer in metres of reach is "at hand". Far: past this a thing is not chosen at all.
export const PICK = { radius_px: 64, at_hand_m: 1.6, far_m: 14, screen_share: 0.72, reach_share: 0.28, cannot: 0.6 };

//: Each kind of thing a click can be for, and its standing (higher first among equals): a weight
//: on its score. ``ground`` kinds are the fallback under everything else (a click on the floor).
export const KINDS = {
  take: { verb: "Take", weight: 1.15 },             // a product off a shelf or a hook
  pick_up: { verb: "Pick up", weight: 1.1 },         // a thing on the ground
  plate: { verb: "Eat", weight: 1.12 },              // your meal on its plate at a table
  seat: { verb: "Sit", weight: 0.95 },
  staff: { verb: "Ask", weight: 1.0 },               // someone at work here: they come over
  person: { verb: "Talk to", weight: 0.9 },
  player: { verb: "See", weight: 0.9 },
  shelf: { verb: "Put on the shelf", weight: 0.8 },  // a board to set what you carry on
  push: { verb: "Push", weight: 0.55 },              // a loose object of the street's
  gather: { verb: "Take", weight: 0.5, ground: true },   // a blade of grass, a handful of dirt
  set_down: { verb: "Set down", weight: 0.45, ground: true },
  // A shop's baskets and carts (shop-floor.mjs): one off the stack by the door; the product in
  // your hand into yours (any part of it), one out of it into your hand, yours taken hold of again;
  // a product set down on the floor, and picked up off it.
  grab_stack: { verb: "Take", weight: 1.05 },
  into_carrier: { verb: "Put in", weight: 1.2 },
  from_carrier: { verb: "Take out", weight: 1.05 },
  hold_carrier: { verb: "Take hold of", weight: 1.0 },
  take_dropped: { verb: "Pick up", weight: 1.1 },
  put_down: { verb: "Set down", weight: 0.45, ground: true },
};

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

//: How well ``c`` fits a click at (px, py): lower is better; Infinity when it is out of the
//: pointer's reach. ``c``: {kind, sx, sy (its centre on the screen, px), rpx (its radius there),
//: d (metres from you), ok (true, or why not)}.
export function pickScore(c, px, py, { radius_px = PICK.radius_px, far_m = PICK.far_m, at_hand_m = PICK.at_hand_m } = {}) {
  if (!c || !Number.isFinite(c.sx) || !Number.isFinite(c.sy) || c.behind) return Infinity;
  if (Number.isFinite(c.d) && c.d > far_m) return Infinity;
  const k = KINDS[c.kind] || { weight: 0.5 };
  // A ground spot is where the pointer is: it fits only by its own kind's standing.
  const off = Math.max(0, Math.hypot(c.sx - px, c.sy - py) - Math.max(0, c.rpx || 0));
  if (off > radius_px) return Infinity;
  const screen = off / radius_px;
  const reach = Number.isFinite(c.d) ? clamp01((c.d - at_hand_m) / Math.max(0.1, far_m - at_hand_m)) : 0.5;
  let s = PICK.screen_share * screen + PICK.reach_share * reach;
  if (c.ok !== undefined && c.ok !== true) s += PICK.cannot;
  // The kind's standing: a better kind closes the gap (a ground spot always trails a thing). A
  // candidate may carry its own (``weight``): the empty place a product in the hand came from.
  return (s + 0.02) / (c.weight || k.weight) + (k.ground ? 0.5 : 0);
}

//: The candidate a click at (px, py) is for, and the rest in order: { best, ranked: [{c, score}] }.
//: ``held``: what is in the hand ({ carry } when it was picked up by a click, to be set down next),
//: which keeps set_down from losing to nothing and gathering from a full hand.
export function choosePick(cands, px, py, { held = null, ...opts } = {}) {
  const ranked = [];
  for (const c of cands || []) {
    if (!c) continue;
    if (c.kind === "set_down" && !held?.carry) continue;
    if (c.kind === "gather" && held?.carry) continue;
    const score = pickScore(c, px, py, opts);
    if (score < Infinity) ranked.push({ c, score });
  }
  ranked.sort((a, b) => a.score - b.score || (a.c.depth ?? 0) - (b.c.depth ?? 0));
  return { best: ranked[0]?.c || null, ranked };
}

//: The words for what a click will do on ``c`` (the hint strip's chip): "Take the cereal".
export function pickLabel(c) {
  if (!c) return null;
  if (c.label) return c.label;
  const verb = KINDS[c.kind]?.verb || "Use";
  return c.name ? `${verb} the ${String(c.name).toLowerCase()}` : verb;
}

//: A point (x, y, z) on a screen ``w`` x ``h`` px from a camera's view-projection: {sx, sy, depth,
//: behind}. ``m``: the 16 numbers of camera.projectionMatrix x camera.matrixWorldInverse
//: (column-major, as three.js keeps them); ``out`` is filled and returned (no allocation).
export function toScreen(m, x, y, z, w, h, out = {}) {
  const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
  const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
  const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
  out.behind = !(cw > 1e-6);
  out.depth = cw;
  out.sx = out.behind ? NaN : ((cx / cw) * 0.5 + 0.5) * w;
  out.sy = out.behind ? NaN : (-(cy / cw) * 0.5 + 0.5) * h;
  return out;
}
//: A thing ``r`` m across its middle, ``depth`` m in front of a camera of vertical field ``fovDeg``,
//: on a screen ``h`` px high: its radius in px.
export const radiusPx = (r, depth, fovDeg, h) => (depth > 1e-3 ? (r * h) / (2 * Math.tan((fovDeg * Math.PI) / 360) * depth) : 0);
