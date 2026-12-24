// The edge of City mode's area, for whatever carries you there (docs/161). The city's own traffic
// goes on past it, as the real streets do; you are not carried out of it. A bus sets you down at the
// last stop inside (transit.mjs boundaryStop) and goes on along its route. A cab pulls up short of
// the edge, you get out, and it goes back the way it came. Your own car or bicycle stops there and
// you get off. Pure (tests/city_area_edge.test.mjs).

//: How far short of the edge a cab pulls up (m), and how far ahead of a vehicle's middle is looked at.
export const EDGE = { short_m: 10, look_m: 7, gone_m: 140 };

//: ``route`` (pts, s, length, and a list a point) cut short of where it first leaves the area: the
//: same route when it stays inside; null when it begins outside; else a new one with ``edge: true``.
//: Looked at every ``step`` metres, so a long straight block is not judged by its two ends.
export function cutAtEdge(route, inArea, { short_m = EDGE.short_m, step = 3 } = {}) {
  if (!route || !inArea || !route.pts?.length) return route || null;
  const { pts, s } = route;
  if (!inArea(pts[0][0], pts[0][1])) return null;
  let out = null;
  for (let i = 1; i < pts.length && out === null; i += 1) {
    const d = s[i] - s[i - 1], n = Math.max(1, Math.ceil(d / step));
    for (let k = 1; k <= n; k += 1) {
      const f = k / n;
      if (!inArea(pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f)) { out = s[i - 1] + d * f; break; }
    }
  }
  if (out === null) return route;
  const L = Math.max(0, out - short_m);
  let i = 1;
  while (i < s.length - 1 && s[i] < L) i += 1;
  const f = s[i] > s[i - 1] ? Math.min(1, (L - s[i - 1]) / (s[i] - s[i - 1])) : 0;
  const end = [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f];
  const cut = { ...route, edge: true, length: L };
  // (Every list that has an entry a point -- widths, classes, lanes -- is cut with them.)
  for (const [k, v] of Object.entries(route)) if (Array.isArray(v) && v.length === pts.length) cut[k] = v.slice(0, i + 1);
  cut.pts[i] = end; cut.s[i] = L;
  return cut;
}

//: Whether a vehicle at {x, z, yaw} (facing -sin yaw, -cos yaw) is at the edge: inside, and out of
//: the area ``look_m`` ahead of it; or already outside.
export function atEdge(v, inArea, look_m = EDGE.look_m) {
  if (!inArea || !v) return false;
  return !inArea(v.x, v.z) || !inArea(v.x - Math.sin(v.yaw || 0) * look_m, v.z - Math.cos(v.yaw || 0) * look_m);
}

//: ``route`` begun from where a car stands, ``at`` {x, z}: that point put before its first, the
//: lists that have an entry a point carried on with it.
export function startFrom(route, at) {
  if (!route?.pts?.length) return null;
  const [x, z] = route.pts[0], d = Math.hypot(x - at.x, z - at.z);
  if (d < 0.5) return route;
  const out = { ...route };
  for (const [k, v] of Object.entries(route)) if (Array.isArray(v) && v.length === route.pts.length) out[k] = [v[0], ...v];
  out.pts[0] = [at.x, at.z]; out.s = [0, ...route.s.map((m) => m + d)]; out.length = route.length + d;
  return out;
}
