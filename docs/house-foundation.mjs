// The foundation a house stands on: level courses of concrete along the foot of a wall on a hill (docs/199).
//
// A house has one floor, level, at its front door's ground. The street beside it falls away, so between the floor
// and the pavement the foundation shows: its top is level, and where the hill has fallen a course's depth it steps
// down, as a poured footing does. It stops for a door, a garage and a stair.
//
// Pure: metres along the wall and heights.

export const FOUNDATION = {
  look_m: 0.25,      // the ground is looked at this often along the wall
  course_m: 0.45,    // the tops are this far apart, down from the floor
  show_m: 0.2,       // at least this much of it shows over the ground at its highest
  least_m: 1,      // no piece shorter than this
  under_m: 0.3,      // how far it goes into the ground
  proud_m: 0.035,    // how far it stands out from the wall
  most_m: 12,        // a wall that stands further over its ground than this is on something else
};

/**
 * One wall's courses: [{ u0, u1, top, bottom }]. ``length``: the wall's; ``groundAt(u)``: the ground at its foot (NaN: none
 * to stand it on); ``floor``: the house's; ``gaps``: [[from, to]] along the wall, left open.
 */
export function planFoundation({ length, groundAt, floor, gaps = [] }, F = FOUNDATION) {
  const n = Math.max(1, Math.round(length / F.look_m)), step = length / n, out = [];
  let cur = null;
  const end = () => { if (cur && cur.u1 - cur.u0 >= F.least_m) out.push(cur); cur = null; };
  for (let i = 0; i < n; i += 1) {
    const u0 = i * step, u1 = u0 + step, a = groundAt(u0), b = groundAt(u1), high = Math.max(a, b), low = Math.min(a, b);
    const shut = gaps.some(([p, q]) => p < u1 - 1e-6 && q > u0 + 1e-6);
    if (shut || !Number.isFinite(high) || !Number.isFinite(floor) || floor - low > F.most_m) { end(); continue; }
    // The lowest top that still shows; never over the floor.
    const top = floor - Math.max(0, Math.floor((floor - high - F.show_m) / F.course_m + 1e-6)) * F.course_m;
    if (top - low < 0.03) { end(); continue; }   // (the hill is up to the floor here: nothing shows)
    if (cur && Math.abs(cur.top - top) < 1e-6) { cur.u1 = u1; cur.bottom = Math.min(cur.bottom, low - F.under_m); } else { const from = cur && cur.u1 === u0 ? cur : null; if (from && from.u1 - from.u0 < F.least_m) { from.top = Math.max(from.top, top); from.u1 = u1; from.bottom = Math.min(from.bottom, low - F.under_m); continue; } end(); cur = { u0, u1, top, bottom: low - F.under_m }; }
  }
  end();
  return out;
}
