// How many lanes each way the sim drives on every street drawn, with the drawn navigation map on
// and off, and how close the lanes painted are (docs/137a): more lanes than before means cars side
// by side where they were in single file.
//   node tools/dev/kb_page.mjs --mode city --timeout 900 --settle 3 --wait 30 --js tools/dev/drawn_nav/lanes.js
const c = window.kerbsideCity(), S = c.district.streets, info = c.drawnNav?.();
if (!S || !info) return { error: "no streets or drawn map" };
const P = await import(new URL("city/people.mjs", document.baseURI).href);
const nav = info.nav, out = { edges: 0, metres: 0, same: 0, more: 0, fewer: 0, more_m: 0, fewer_m: 0, by: {}, spacing: { n: 0, under_2_6: 0, under_2_8: 0, min: 99 }, short_more: 0, examples: [] };
const routeOf = (a, e) => { const A = S.nodes[a], B = S.nodes[e.to], ow = !(S.edges[e.to] || []).some((r) => r.to === a && r.drive);
  return { pts: [[A.x, A.z], [B.x, B.z]], s: [0, e.length], length: e.length, halves: [e.half, e.half], classes: [e.cls, e.cls], parks: [e.park ?? null, e.park ?? null], lanes: [e.lanes || 2, e.lanes || 2], oneways: [ow, ow], bikes: [e.bike || null, e.bike || null], twins: [null, null], ids: [a, e.to], mode: "drive" }; };
for (let a = 0; a < S.nodes.length; a += 1) for (const e of S.edges[a] || []) {
  if (!e.drive || !(e.length >= 1)) continue;
  const A = S.nodes[a], B = S.nodes[e.to], ux = (B.x - A.x) / e.length, uz = (B.z - A.z) / e.length;
  if (!nav.wayAt((A.x + B.x) / 2, (A.z + B.z) / 2, ux, uz)) continue;
  globalThis.__kerbsideDrawnNav1218 = false; const n0 = P.laneCount(routeOf(a, e), 0);
  globalThis.__kerbsideDrawnNav1218 = undefined; const r = routeOf(a, e), n1 = P.laneCount(r, 0), seg = P.drawnSeg(r, 0);
  out.edges += 1; out.metres += e.length;
  const k = `${n0}->${n1}`; out.by[k] = (out.by[k] || 0) + 1;
  if (n1 > n0) { out.more += 1; out.more_m += e.length; if (e.length < 14) out.short_more += 1; if (out.examples.length < 12) out.examples.push({ at: [Math.round(A.x), Math.round(A.z)], len: Math.round(e.length), cls: e.cls, osm: e.lanes, off: n0, on: n1, lanes: seg?.lanes?.map((q) => Math.round(q * 10) / 10), src: seg?.src }); }
  else if (n1 < n0) { out.fewer += 1; out.fewer_m += e.length; } else out.same += 1;
  if (seg && seg.lanes.length > 1) for (let j = 1; j < seg.lanes.length; j += 1) { const g = Math.abs(seg.lanes[j] - seg.lanes[j - 1]); out.spacing.n += 1; if (g < 2.6) out.spacing.under_2_6 += 1; if (g < 2.8) out.spacing.under_2_8 += 1; out.spacing.min = Math.min(out.spacing.min, Math.round(g * 100) / 100); }
}
// Jogs: a link under 8 m between two turns the opposite ways (an offset junction), driven both
// ways in every lane: does a path fold back on itself, and does it come within a car's width of a
// path the other way?
const jogs = { n: 0, on: { fold: 0, close: 0 }, off: { fold: 0, close: 0 }, examples: [] };
const sideK = (k) => Object.assign((half, cls, park, i, route) => P.laneOffset(half, cls, park, i, route, k), { lead: P.TURN_LEAD.car, bodyLength: 4.6, bodyWidth: 1.9 });
const turn = (a, b, c2) => { const ax = b.x - a.x, az = b.z - a.z, bx = c2.x - b.x, bz = c2.z - b.z; return Math.atan2(ax * bz - az * bx, ax * bx + az * bz); };
const lay = (r) => { const all = []; for (let k = 0; k < Math.max(P.laneCount(r, 0), P.laneCount(r, 1), P.laneCount(r, 2)); k += 1) { const pts = []; for (let d = Math.max(0, r.s[1] - 8); d <= Math.min(r.length, r.s[2] + 8); d += 0.5) { const p = P.alongRoute(r, d, sideK(k)); pts.push([p.x, p.z, p.yaw]); } all.push(pts); } return all; };
const folds = (pts) => { for (let i = 1; i < pts.length; i += 1) { const dx = pts[i][0] - pts[i - 1][0], dz = pts[i][1] - pts[i - 1][1], m = Math.hypot(dx, dz); if (m > 0.05 && (dx * -Math.sin(pts[i][2]) + dz * -Math.cos(pts[i][2])) / m < -0.3) return true; } return false; };
for (let j1 = 0; j1 < S.nodes.length; j1 += 1) for (const link of S.edges[j1] || []) {
  if (!link.drive || !(link.length < 8) || j1 > link.to) continue;
  const j2 = link.to, N1 = S.nodes[j1], N2 = S.nodes[j2];
  if (!nav.wayAt(N1.x, N1.z, (N2.x - N1.x) / link.length, (N2.z - N1.z) / link.length, 12) && !nav.segment) continue;
  for (const ea of S.edges[j1] || []) for (const eb of S.edges[j2] || []) {
    if (!ea.drive || !eb.drive || ea.to === j2 || eb.to === j1 || !(ea.length >= 10) || !(eb.length >= 10)) continue;
    const A = S.nodes[ea.to], B = S.nodes[eb.to], t1 = turn(A, N1, N2), t2 = turn(N1, N2, B);
    if (!(Math.abs(t1) > 0.8 && Math.abs(t2) > 0.8 && t1 * t2 < 0)) continue;
    const fw = S.route?.(ea.to, eb.to, "drive"), bw = S.route?.(eb.to, ea.to, "drive");
    if (!fw?.ids || fw.ids.join() !== [ea.to, j1, j2, eb.to].join() || !bw?.ids || bw.ids.join() !== [eb.to, j2, j1, ea.to].join()) continue;
    if (!nav.wayAt((A.x + N1.x) / 2, (A.z + N1.z) / 2, (N1.x - A.x) / ea.length, (N1.z - A.z) / ea.length, 6)) continue;
    jogs.n += 1;
    for (const mode of ["on", "off"]) {
      globalThis.__kerbsideDrawnNav1218 = mode === "on" ? undefined : false;
      for (const r of [fw, bw]) { r._dn = null; r._fits = null; }
      const F = lay(fw), Bk = lay(bw);
      if ([...F, ...Bk].some(folds)) jogs[mode].fold += 1;
      let close = 99; for (const f of F) for (const b of Bk) for (const p of f) for (const q of b) close = Math.min(close, Math.hypot(p[0] - q[0], p[1] - q[1]));
      if (close < 2.2) jogs[mode].close += 1;
      if (jogs.examples.length < 16) jogs.examples.push({ mode, at: [Math.round(N1.x), Math.round(N1.z)], link: Math.round(link.length * 10) / 10, turns: [Math.round(t1 * 57.3), Math.round(t2 * 57.3)], lanes: [P.laneCount(fw, 0), P.laneCount(fw, 1), P.laneCount(fw, 2)], kerb: [0, 1, 2].map((i) => Math.round(P.laneOffset(fw.halves[i], fw.classes[i], fw.parks[i], i, fw, 0) * 10) / 10), close: Math.round(close * 10) / 10, fold: [...F, ...Bk].some(folds) });
    }
  }
}
out.jogs = jogs;
globalThis.__kerbsideDrawnNav1218 = undefined;
out.metres = Math.round(out.metres); out.more_m = Math.round(out.more_m); out.fewer_m = Math.round(out.fewer_m);
return out;
