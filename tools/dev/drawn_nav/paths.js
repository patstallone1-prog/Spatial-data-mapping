// Every car's path ahead as the sim would lay it, with the drawn navigation map on and off
// (docs/137a): where it doubles back on itself (a spin), turns a full circle in a few metres, or
// leaves the carriageway drawn -- and where two cars' paths through the same junction cross.
//   node tools/dev/kb_page.mjs --mode city --timeout 900 --settle 3 --wait 60 --js tools/dev/drawn_nav/paths.js
// For each car under way (not a bike): a copy of its lane state, its route from where it is for
// AHEAD_M, sampled every STEP_M with alongRoute and a fresh laneSide; once with the switch on and
// once with it off, the same cars.
const AHEAD_M = Number(window.__pathsAhead || 160), STEP_M = 0.5;
const c = window.kerbsideCity(), D = c.district.drivers, info = c.drawnNav?.();
if (!D?.cars || !info) return { error: "no drivers or drawn map" };
const base = document.baseURI;
const P = await import(new URL("city/people.mjs", base).href), F = await import(new URL("city/fleet.mjs", base).href);
const nav = info.nav, roadAt = (x, z) => (nav.roadAt ? nav.roadAt(x, z) : undefined);
const r1 = (n) => Math.round(n * 10) / 10;
const segOf = (R, d) => { let i = 0; while (i < R.s.length - 2 && R.s[i + 1] <= d) i += 1; return i; };
const turnAt = (R, v) => { if (v <= 0 || v >= R.pts.length - 1) return null; const P0 = R.pts[v - 1], P1 = R.pts[v], P2 = R.pts[v + 1]; const ax = P1[0] - P0[0], az = P1[1] - P0[1], bx = P2[0] - P1[0], bz = P2[1] - P1[1]; return Math.round((Math.atan2(ax * bz - az * bx, ax * bx + az * bz) * 180) / Math.PI); };
const where = (R, i) => ({ lens: [i - 1, i, i + 1].map((k) => (k >= 0 && k + 1 < R.s.length ? r1(R.s[k + 1] - R.s[k]) : null)), bends: [i, i + 1].map((v) => turnAt(R, v)), ids: [R.ids?.[i], R.ids?.[i + 1]], cls: R.classes?.[i], lanes: [i - 1, i, i + 1].map((k) => (k >= 0 && k + 1 < R.s.length ? P.laneCount(R, k) : null)) });
function walk(st, R) {
  const copy = { ...st, stopped: new Set(), dodge: 0, lt: 1 };
  const side = F.laneSide(copy), out = { n: 0, back: [], circle: [], off: 0, offKnown: 0, pts: [] };
  let prev = null, prevYaw = null, turned = [], d0 = st.d;
  for (let d = d0; d <= Math.min(R.length, d0 + AHEAD_M); d += STEP_M) {
    copy.d = d;
    const p = P.alongRoute(R, d, side);
    if (!Number.isFinite(p.x)) continue;
    out.n += 1;
    if (out.pts.length < 400) out.pts.push([r1(p.x), r1(p.z)]);
    if (prev) {
      const dx = p.x - prev.x, dz = p.z - prev.z, m = Math.hypot(dx, dz);
      // (The step's heading against the route's own heading here: backwards is a spin.)
      const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
      if (m > 0.05 && (dx * fx + dz * fz) / m < -0.3) out.back.push({ d: r1(d), x: r1(p.x), z: r1(p.z), ...where(R, segOf(R, d)) });
      if (prevYaw !== null) { let dy = p.yaw - prevYaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI; turned.push(dy); if (turned.length > 24) turned.shift(); const sum = Math.abs(turned.reduce((a, b) => a + b, 0)); if (sum > (200 * Math.PI) / 180) { out.circle.push({ d: r1(d), x: r1(p.x), z: r1(p.z), ...where(R, segOf(R, d)) }); turned = []; } }
    }
    const r = roadAt(p.x, p.z);
    if (r !== undefined && !nav.junctionAt?.(p.x, p.z)) { out.offKnown += 1; if (r === false) out.off += 1; }
    prev = p; prevYaw = p.yaw;
  }
  return out;
}
const run = (on) => {
  globalThis.__kerbsideDrawnNav1218 = on ? undefined : false;
  const res = { cars: 0, samples: 0, back_cars: 0, back: 0, circle_cars: 0, circle: 0, off: 0, offKnown: 0, spots: {}, paths: new Map() };
  for (const [id, st] of D.cars) {
    const car = D.byId?.get?.(id) || null, R = st.segRoute || st.route || car?.route;
    if (!R?.pts || st.bike || !(st.d >= 0) || R.length - st.d < 10) continue;
    const w = walk(st, R);
    res.cars += 1; res.samples += w.n; res.off += w.off; res.offKnown += w.offKnown;
    if (w.back.length) { res.back_cars += 1; res.back += w.back.length; }
    if (w.circle.length) { res.circle_cars += 1; res.circle += w.circle.length; }
    for (const b of [...w.back.slice(0, 1), ...w.circle.slice(0, 1)]) { const k = `${Math.round(b.x / 5) * 5},${Math.round(b.z / 5) * 5}`; const s = (res.spots[k] ||= { n: 0, ex: b }); s.n += 1; }
    res.paths.set(id, w.pts);
  }
  return res;
};
// Where the first car at each junction approach waits, on against off (metres back from the node:
// positive = further back with the map on).
const stops = { approaches: 0, nearer: 0, same: 0, further: 0, nearest: [], sum: 0 }, S = c.district.streets;
const stopAt = (on, node, u) => { globalThis.__kerbsideDrawnNav1218 = on ? undefined : false; D.drawnStopsFor = null; return D.stopLine(node, { length: 4.6 }, u); };
for (let a = 0; a < S.nodes.length && D.stopLine; a += 1) for (const e of S.edges[a] || []) {
  if (!e.drive || !(e.length >= 12) || (S.edges[e.to] || []).filter((q) => q.drive).length < 3) continue;
  const A = S.nodes[a], B = S.nodes[e.to], u = [(B.x - A.x) / e.length, (B.z - A.z) / e.length];
  if (!nav.wayAt((A.x + B.x) / 2, (A.z + B.z) / 2, u[0], u[1])) continue;
  const m1 = stopAt(true, e.to, u), m0 = stopAt(false, e.to, u), g = m1 - m0;
  stops.approaches += 1; stops.sum += g;
  if (g < -0.3) { stops.nearer += 1; if (stops.nearest.length < 12) stops.nearest.push({ at: [Math.round(B.x), Math.round(B.z)], on: r1(m1), off: r1(m0) }); } else if (g > 0.3) stops.further += 1; else stops.same += 1;
}
globalThis.__kerbsideDrawnNav1218 = undefined; D.drawnStopsFor = null;
const on = run(true), off = run(false);
globalThis.__kerbsideDrawnNav1218 = undefined;
// Where the on and off paths of a car part by more than 2.5 m away from its lane (a different line
// through a corner), the spots most often.
const parted = {};
for (const [id, a] of on.paths) { const b = off.paths.get(id); if (!b) continue; for (let k = 0; k < Math.min(a.length, b.length); k += 4) { const g = Math.hypot(a[k][0] - b[k][0], a[k][1] - b[k][1]); if (g > 4) { const key = `${Math.round(a[k][0] / 10) * 10},${Math.round(a[k][1] / 10) * 10}`; parted[key] = (parted[key] || 0) + 1; break; } } }
const top = (o, n) => Object.entries(o).sort((x, y) => (y[1].n ?? y[1]) - (x[1].n ?? x[1])).slice(0, n);
const summary = (r) => ({ cars: r.cars, samples: r.samples, back_cars: r.back_cars, back: r.back, circle_cars: r.circle_cars, circle: r.circle, off_share: r.offKnown ? +(r.off / r.offKnown).toFixed(4) : null, spots: top(r.spots, 12) });
return { on: summary(on), off: summary(off), parted: top(parted, 10), stops: { ...stops, mean_m: stops.approaches ? r1(stops.sum / stops.approaches) : null } };
