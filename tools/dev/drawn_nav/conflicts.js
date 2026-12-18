// Where a car waiting at a junction stands in the way of another one's path through it, with the
// drawn navigation map on and off (docs/137a). No traffic: every junction of three or more ways
// under the streets drawn, every way in and every lane a car waits in at its stop line
// (Drivers.stopLine), against every movement from the other ways in (right from the kerb lane,
// left from the leftmost, on from each), its path laid by alongRoute as a car's is.
//   node tools/dev/kb_page.mjs --mode city --timeout 900 --settle 3 --wait 30 --js tools/dev/drawn_nav/conflicts.js
const c = window.kerbsideCity(), D = c.district.drivers, S = c.district.streets, info = c.drawnNav?.();
if (!D?.stopLine || !S || !info) return { error: "no drivers, streets or drawn map" };
const P = await import(new URL("city/people.mjs", document.baseURI).href);
const nav = info.nav, LEN = 4.6, WID = 1.9, r1 = (n) => Math.round(n * 10) / 10;
const box = (p) => { const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw); return { x: p.x, z: p.z, f: [fx, fz], s: [-fz, fx], hl: LEN / 2, hw: WID / 2 }; };
const corners = (B) => [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => [B.x + B.f[0] * B.hl * a + B.s[0] * B.hw * b, B.z + B.f[1] * B.hl * a + B.s[1] * B.hw * b]);
const overlap = (A, B) => { const ca = corners(A), cb = corners(B); for (const ax of [A.f, A.s, B.f, B.s]) { const pa = ca.map(([x, z]) => x * ax[0] + z * ax[1]), pb = cb.map(([x, z]) => x * ax[0] + z * ax[1]); if (Math.max(...pa) < Math.min(...pb) + 0.2 || Math.max(...pb) < Math.min(...pa) + 0.2) return false; } return true; };
const sideFor = (lane0) => Object.assign((half, cls, park, i, route) => P.laneOffset(half, cls, park, i, route, i === 0 ? lane0 : P.laneInto(route, i, lane0)), { lead: P.TURN_LEAD.car, bodyLength: LEN, bodyWidth: WID });
const routeVia = (a, j, b) => { const r = S.route?.(a, b, "drive"); return r?.ids && r.ids.length === 3 && r.ids[1] === j ? r : null; };
function measure(on) {
  globalThis.__kerbsideDrawnNav1218 = on ? undefined : false; D.drawnStopsFor = null;
  const out = { junctions: 0, waits: 0, moves: 0, pairs: 0, conflicts: 0, waits_in_conflict: 0, examples: [] };
  for (let j = 0; j < S.nodes.length; j += 1) {
    const J = S.nodes[j], outs = (S.edges[j] || []).filter((e) => e.drive);
    if (outs.length < 3) continue;
    const ins = [];
    for (const e of outs) { const back = (S.edges[e.to] || []).find((q) => q.to === j && q.drive); if (back) ins.push({ from: e.to, e: back }); }
    if (ins.length < 2) continue;
    const A0 = S.nodes[ins[0].from];
    const L0 = Math.hypot(J.x - A0.x, J.z - A0.z) || 1;
    if (!nav.wayAt((A0.x + J.x) / 2, (A0.z + J.z) / 2, (J.x - A0.x) / L0, (J.z - A0.z) / L0, 6)) continue;
    out.junctions += 1;
    // Waiting cars: every lane of every way in, at its stop line.
    const waits = [];
    for (const w of ins) {
      if (!(w.e.length >= 10)) continue;
      const B = S.nodes[w.from], L = w.e.length, u = [(J.x - B.x) / L, (J.z - B.z) / L];
      const r = { pts: [[B.x, B.z], [J.x, J.z]], s: [0, L], length: L, halves: [w.e.half, w.e.half], classes: [w.e.cls, w.e.cls], parks: [w.e.park ?? null, w.e.park ?? null], lanes: [w.e.lanes || 2, w.e.lanes || 2], oneways: [false, false], bikes: [null, null], twins: [null, null], ids: [w.from, j], mode: "drive" };
      r.oneways = [!(S.edges[j] || []).some((q) => q.to === w.from && q.drive), false]; r.oneways[1] = r.oneways[0];
      const stand = L - D.stopLine(j, { length: LEN }, u);
      if (!(stand > 0)) continue;
      for (let k = 0; k < P.laneCount(r, 0); k += 1) { const p = P.alongRoute(r, stand, sideFor(k)); waits.push({ from: w.from, k, b: box(p), at: [r1(p.x), r1(p.z)] }); }
    }
    out.waits += waits.length;
    const hit = new Set();
    for (const a of ins) for (const b of outs) {
      if (b.to === a.from) continue;
      const r = routeVia(a.from, j, b.to);
      if (!r) continue;
      const v = 1, ax = r.pts[1][0] - r.pts[0][0], az = r.pts[1][1] - r.pts[0][1], bx = r.pts[2][0] - r.pts[1][0], bz = r.pts[2][1] - r.pts[1][1];
      const ang = Math.atan2(ax * bz - az * bx, ax * bx + az * bz), n = P.laneCount(r, 0);
      const lanes = Math.abs(ang) < 0.6 ? [...Array(n).keys()] : ang > 0 ? [0] : [n - 1];
      for (const k of lanes) {
        out.moves += 1;
        const side = sideFor(k), path = [];
        for (let d = Math.max(0, r.s[v] - 14); d <= Math.min(r.length, r.s[v] + 14); d += 0.5) path.push(box(P.alongRoute(r, d, side)));
        for (const w of waits) {
          if (w.from === a.from) continue;
          out.pairs += 1;
          if (path.some((q) => overlap(q, w.b))) {
            out.conflicts += 1; hit.add(w);
            if (out.examples.length < 15) out.examples.push({ junction: j, at: [r1(J.x), r1(J.z)], wait: { from: w.from, lane: w.k, at: w.at }, move: { from: a.from, to: b.to, lane: k, turn_deg: Math.round((ang * 180) / Math.PI) } });
          }
        }
      }
    }
    out.waits_in_conflict += hit.size;
  }
  return out;
}
const on = measure(true), off = measure(false);
globalThis.__kerbsideDrawnNav1218 = undefined; D.drawnStopsFor = null;
return { on, off };
