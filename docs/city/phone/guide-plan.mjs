// The way there, once the phone is put away (phone-guide.mjs draws it): the route as pieces, each
// with its street's name; where you are along it; the next turn, which way and onto what; how far
// is left. Pure; tested in tests/city_phone_guide.test.mjs.
//
// The world: x east, z south (north is -z). Seen from above with north up, x runs right and z
// down, so a turn whose cross product (a × b) is positive turns right.

const TURN_MIN = 35 * Math.PI / 180;

//: The plan for ``pts`` ([[x, z]]), with ``names`` (one a piece, or null). ``s``: the distance
//: along to each point. ``turns``: [{k, s, dir, angle, onto}] at the points where the way bends.
export function guidePlan(pts, names = []) {
  const s = [0];
  for (let i = 1; i < pts.length; i += 1) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const turns = [];
  for (let k = 1; k + 1 < pts.length; k += 1) {
    // The way in and the way out, each over a few metres at least (a kerb's jog is not a turn).
    const a = back(pts, k, 6), b = ahead(pts, k, 6);
    if (!a || !b) continue;
    const cross = a[0] * b[1] - a[1] * b[0], dot = a[0] * b[0] + a[1] * b[1];
    const angle = Math.atan2(cross, dot);
    if (Math.abs(angle) < TURN_MIN) continue;
    const onto = names[k] ?? null;
    // Two bends close together on one corner (a crossing's two kerbs): one turn.
    const last = turns[turns.length - 1];
    if (last && s[k] - last.s < 10 && Math.sign(last.angle) === Math.sign(angle)) { last.angle += angle; last.onto = onto ?? last.onto; continue; }
    turns.push({ k, s: s[k], angle, dir: angle > 0 ? "right" : "left", onto });
  }
  for (const t of turns) t.sharp = Math.abs(t.angle) > 2.2;
  return { pts, names, s, length: s[s.length - 1] || 0, turns };
}
function back(pts, k, min) {
  for (let j = k - 1; j >= 0; j -= 1) { const dx = pts[k][0] - pts[j][0], dz = pts[k][1] - pts[j][1], L = Math.hypot(dx, dz); if (L >= min || j === 0) return L > 0.01 ? [dx / L, dz / L] : null; }
  return null;
}
function ahead(pts, k, min) {
  for (let j = k + 1; j < pts.length; j += 1) { const dx = pts[j][0] - pts[k][0], dz = pts[j][1] - pts[k][1], L = Math.hypot(dx, dz); if (L >= min || j === pts.length - 1) return L > 0.01 ? [dx / L, dz / L] : null; }
  return null;
}

//: Where (x, z) is along ``plan``, looking from piece ``from`` on (you do not go back along a
//: route): {i, along, off, left, next: turn | null, toNext, arrived, lost}.
export function guideStep(plan, x, z, from = 0, { arrive = 12, lostAt = 60 } = {}) {
  const P = plan.pts;
  let best = null;
  const lo = Math.max(0, from - 2), hi = Math.min(P.length - 2, from + 40);
  for (let i = lo; i <= hi; i += 1) {
    const [ax, az] = P[i], [bx, bz] = P[i + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
    const t = L2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)) : 0;
    const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz);
    if (!best || d < best.d - 0.5) best = { i, d, along: plan.s[i] + Math.sqrt(L2) * t };
  }
  if (!best) return { i: 0, along: 0, off: Infinity, left: plan.length, next: null, toNext: null, arrived: false, lost: true };
  const left = Math.max(0, plan.length - best.along);
  const next = plan.turns.find((t) => t.s > best.along + 2) || null;
  return { i: best.i, along: best.along, off: best.d, left, next, toNext: next ? next.s - best.along : null, arrived: left < arrive, lost: best.d > lostAt };
}

//: The names of a streets route's pieces (people.mjs Streets: route.ids its nodes, each edge's
//: name), set into the pieces of ``pts`` -- which are the route's points with the start before
//: them and the end after (routes.mjs streetRoute): the first and last pieces have no name.
export function namesFor(streets, route, pts) {
  const out = new Array(Math.max(0, pts.length - 1)).fill(null);
  if (!streets || !route?.ids) return out;
  for (let i = 0; i + 1 < route.ids.length; i += 1) {
    const e = streets.edges?.[route.ids[i]]?.find((x) => x.to === route.ids[i + 1]);
    if (e?.name && i + 1 < out.length) out[i + 1] = e.name;
  }
  return out;
}

//: The words for a step: "Turn right onto Chestnut St in 60 m", "Arriving", "Go on 300 m".
export function guideWords(step, { short = (t) => t } = {}) {
  if (step.arrived) return "You are there";
  if (step.lost) return "Off the route: head back to the blue line";
  const m = (d) => (d < 1000 ? `${Math.max(5, Math.round(d / 5) * 5)} m` : `${(d / 1000).toFixed(1)} km`);
  if (step.next && step.toNext < 400) {
    const how = step.next.sharp ? `Turn sharp ${step.next.dir}` : `Turn ${step.next.dir}`;
    return `${how}${step.next.onto ? ` onto ${short(step.next.onto)}` : ""} ${step.toNext < 12 ? "now" : `in ${m(step.toNext)}`}`;
  }
  return `Go on ${m(step.next ? step.toNext : step.left)}`;
}
