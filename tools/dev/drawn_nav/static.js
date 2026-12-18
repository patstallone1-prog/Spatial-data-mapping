// The drawn city's navigation map, the lines the sim lays checked against what the page drew
// (docs/137a) -- no traffic, the same answer every run, so once with the map in use and once
// with it off is enough:
//   node tools/dev/kb_page.mjs --mode city --timeout 900 --settle 3 [--init "globalThis.__kerbsideDrawnNav1218 = false"] \
//     --js tools/dev/drawn_nav/static.js > static.json
//   bikes    at every painted bike-lane band, the bike's line on the street there (people.mjs
//            BIKE_LANE along a route of that edge, the way the band runs): inside the band?
//   walks    on every street side drawn (each drive edge's two sides), the pavement line walkers
//            keep (City.walkOffset): on the pavement as laid?
//   stops    at every junction approach with a stop bar drawn across it: where the first car's
//            nose stops (Drivers.stopLine) against the bar -- 0 to 2 m short of it?
const c = window.kerbsideCity(), K = window.kerbside;
const G = typeof K.activeGuest === "function" ? K.activeGuest() : K.activeGuest, H = G?.window?.kerbsideIslandHooks?.();
const info = c.drawnNav?.(), S = c.district.streets, city = c.district.city, D = c.district.drivers;
if (!info || !H || !S) return { error: "no drawn navigation map, hooks or streets" };
const nav = info.nav, P = await import(new URL("city/people.mjs", document.baseURI).href);
const g = (x, z) => [(x - G.ox) / G.sx, z - G.oz];
const walkAt = (x, z) => { const [a, b] = g(x, z); return H.pavementTopAt(a, b) !== undefined; };
const roadAt = (x, z) => { const [a, b] = g(x, z); return Boolean(H.insideCarriageway(a, b, 0)); };
const r3 = (n) => Math.round(n * 1000) / 1000;
const routeOf = (a, e) => { const A = S.nodes[a], B = S.nodes[e.to]; const ow = !(S.edges[e.to] || []).some((r) => r.to === a && r.drive);
  return { pts: [[A.x, A.z], [B.x, B.z]], s: [0, e.length], length: e.length, halves: [e.half, e.half], classes: [e.cls, e.cls], parks: [e.park ?? null, e.park ?? null], lanes: [e.lanes || 2, e.lanes || 2], oneways: [ow, ow], bikes: [e.bike || null, e.bike || null], twins: [null, null], ids: [a, e.to], mode: "drive" }; };
const out = { on: info.on };
// Bikes.
{
  const B = { bands: 0, matched: 0, in_band: 0, sum: 0 };
  const seen = new Set();
  for (const list of nav.bikeGrid.map.values()) for (const b of list) {
    if (seen.has(b)) continue; seen.add(b);
    B.bands += 1;
    const n = S.nearestDriveEdge?.(b.x, b.z, 12, [b.ux, b.uz]);
    if (!n) continue;
    // (The way of the band: the edge driven with the band on its right -- a band's own direction is
    // its line's as laid, either way.)
    const A = S.nodes[n.a], Bn = S.nodes[n.b], La = Math.hypot(Bn.x - A.x, Bn.z - A.z) || 1;
    const ab = ((b.x - A.x) * -(Bn.z - A.z) + (b.z - A.z) * (Bn.x - A.x)) / La > 0;
    const a = ab ? n.a : n.b, e = (S.edges[a] || []).find((q) => q.to === (ab ? n.b : n.a) && q.drive);
    if (!e || e.length < 4) continue;
    const r = routeOf(a, e), ux = (r.pts[1][0] - r.pts[0][0]) / e.length, uz = (r.pts[1][1] - r.pts[0][1]) / e.length;
    const t = (b.x - r.pts[0][0]) * ux + (b.z - r.pts[0][1]) * uz;
    if (t < 2 || t > e.length - 2) continue;
    const at = P.alongRoute(r, t, P.BIKE_LANE), d = Math.hypot(at.x - b.x, at.z - b.z);
    B.matched += 1; B.sum += d;
    if (d <= b.across + 0.1) B.in_band += 1;
  }
  B.in_band_share = r3(B.in_band / Math.max(1, B.matched)); B.mean_from_band_m = r3(B.sum / Math.max(1, B.matched));
  out.bikes = B;
}
// Walks and stops, over the drive edges along a street drawn.
{
  const W = { sides: 0, known: 0, on_walk: 0, in_road: 0 }, T = { approaches: 0, with_bar: 0, nose_0_2: 0, nose_past: 0, nose_far: 0, sum: 0 };
  for (let a = 0; a < S.nodes.length; a += 1) for (const e of S.edges[a] || []) {
    if (!e.drive || !(e.length >= 12) || !(e.half > 0)) continue;
    const A = S.nodes[a], B = S.nodes[e.to], ux = (B.x - A.x) / e.length, uz = (B.z - A.z) / e.length;
    if (!nav.wayAt((A.x + B.x) / 2, (A.z + B.z) / 2, ux, uz)) continue;
    if (a < e.to && city?.walkOffset) for (const side of [1, -1]) {
      const o = city.walkOffset(e.half, { x: A.x, z: A.z, ux, uz, len: e.length, side }), nx = -uz * side, nz = ux * side;
      W.sides += 1;
      let k = 0, on = 0, road = 0;
      for (let t = e.length * 0.25; t <= e.length * 0.75; t += 4) { const x = A.x + ux * t + nx * o, z = A.z + uz * t + nz * o; if (walkAt(x, z)) on += 1; else if (roadAt(x, z)) road += 1; k += 1; }
      if (!k) continue;
      W.known += 1; W.on_walk += on / k; W.in_road += road / k;
      // (And the walkers' own lines across it -- City.walkerLine, nearest the kerb, middle, furthest out.)
      if (city.walkerLine) for (const kk of [0.55, 1, 1.45]) {
        const w = city.walkerLine(e.half, { x: A.x, z: A.z, ux, uz, len: e.length, side }, kk, o);
        let n2 = 0, on2 = 0;
        for (let t = e.length * 0.25; t <= e.length * 0.75; t += 4) { const x = A.x + ux * t + nx * w, z = A.z + uz * t + nz * w; if (walkAt(x, z)) on2 += 1; n2 += 1; }
        if (n2) { W.spread_n = (W.spread_n || 0) + 1; W.spread_on = (W.spread_on || 0) + on2 / n2; }
      }
    }
    // The approach into e.to along e.
    const back = nav.stopBefore(B.x, B.z, ux, uz, e.half);
    if (D?.stopLine && (S.edges[e.to] || []).filter((q) => q.drive).length > 2) {
      T.approaches += 1;
      const bar = nav.stops && [...nav.barGrid.near(B.x, B.z, 40, [])].some((q) => Math.abs(((q.bx - q.ax) * ux + (q.bz - q.az) * uz) / (Math.hypot(q.bx - q.ax, q.bz - q.az) || 1)) < 0.57 && -((q.x - B.x) * ux + (q.z - B.z) * uz) > 1.5 && -((q.x - B.x) * ux + (q.z - B.z) * uz) < 40 && Math.abs((q.x - B.x) * -uz + (q.z - B.z) * ux) < e.half + 2);
      if (!bar || back === null) continue;
      T.with_bar += 1;
      const len = 4.6, mid = D.stopLine(e.to, { length: len }, [ux, uz]), nose = mid - len / 2, short = nose - back;
      T.sum += short;
      if ((T.list ||= []).length < 30) T.list.push({ at: [Math.round(B.x), Math.round(B.z)], bar_back_m: +back.toFixed(1), nose_back_m: +nose.toFixed(1), half: +e.half.toFixed(1) });
      if (short < -0.2) T.nose_past += 1; else if (short <= 2) T.nose_0_2 += 1; else T.nose_far += 1;
      // (Whether the bar is within the stop line's reach of the junction: fleet.mjs stopLine uses it only then.)
      const own = D.acrossOf ? D.acrossOf(e.to, [ux, uz]) - 1.5 + 1.6 + 1.6 : null;
      if (own !== null && back + 0.8 - own >= -3 && back + 0.8 - own <= 8) T.bar_used = (T.bar_used || 0) + 1;
    }
  }
  W.on_walk_share = r3(W.on_walk / Math.max(1, W.known)); W.spread_on_walk_share = r3((W.spread_on || 0) / Math.max(1, W.spread_n || 0)); W.in_road_share = r3(W.in_road / Math.max(1, W.known));
  T.nose_0_2_share = r3(T.nose_0_2 / Math.max(1, T.with_bar)); T.nose_past_share = r3(T.nose_past / Math.max(1, T.with_bar)); T.mean_short_of_bar_m = r3(T.sum / Math.max(1, T.with_bar));
  out.walks = W; out.stops = T;
}
return out;
