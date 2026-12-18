// The drawn city's navigation map (docs/137a). The page hands the sim what it drew, once, as the
// district is built (view.mjs buildDistrict -> people.mjs setDrawnNav): each street's lanes as the
// paint laid them (module 09 laneMarkingProfile: the travel span between the parking lanes, the
// lanes in it, the centre line), the painted lines themselves (module 05 KB_PAINTED_LINES), the
// bike lanes' bands as laid (module 06 paintedBikeBands), the stop bars (module 21's legends), the
// crossings as drawn (module 06 mappedCrossingCover), and the ground tests (carriageway, pavement,
// junction box). From them it answers, for any stretch of a street a car, a bike, a bus or a
// walker takes, where its lanes, its bike lane, its parking lane, its kerb and its walk are -- as
// metres to the right of that stretch's line, which is all the sim's lane functions need
// (people.mjs laneOffset, DRIVE_LANE, BIKE_LANE; fleet.mjs PARK_LANE, walkOffset, stopLine).
//
// The street network (which street meets which) is still the map's; every place a vehicle or a
// walker is put along it is read from here. Where nothing is drawn (past the City area's built
// window) it answers null and the old offsets stand. Pure: no DOM, no THREE; node tests in
// tests/city_drawn_nav.test.mjs. Kill switch: globalThis.__kerbsideDrawnNav1218 = false.

//: ``station_m``: stations along a stretch, this far apart; ``ends_m``: none this close to a
//: stretch's ends (a junction's mouth); ``way_reach_m``: how far a drawn street's line may lie
//: from a stretch to be its street; ``line_reach_m``: how far past a lane's own edge a painted
//: line is still its line; ``refine_max_m``: the most a lane is moved to sit between its lines;
//: ``lane_min_m``/``lane_max_m``: a lane between two lines is this wide; ``lane_gap_m``: the least
//: two lanes' middles are apart (people.mjs LANE_SPACING_MIN_M); ``park_min_m``: a band
//: this wide by the kerb is a parking lane; ``scan_m``/``scan_step_m``: how far and how finely the
//: carriageway and the walk are stepped across where the paint says nothing.
export const DRAWN_NAV = {
  station_m: 4, ends_m: 3, way_reach_m: 2.5, parallel: 0.9, line_reach_m: 1.2, refine_max_m: 1.5,
  lane_min_m: 2.4, lane_max_m: 5.5, lane_gap_m: 2.5, park_min_m: 1.8, scan_m: 14, scan_step_m: 0.25,
  bike_reach_m: 7, bike_clear_m: 0.15, walk_reach_m: 9, walk_min_m: 0.9, walk_keep_m: 0.5, walk_most_m: 2.6,
  bar_reach_m: 40, bar_lateral_m: 9, bar_gap_m: 0.8, bar_nearer_m: 3, bar_further_m: 8, crossing_shift_m: 4, bend_m: 0.3, bend_fade_m: 6, retry_ms: 15000, warm_ms: 4,
};
//: Whether any two of ``lanes`` (kerb lane first) are nearer than ``lane_gap_m``.
const tooClose = (lanes) => { for (let k = 1; k < lanes.length; k += 1) if (lanes[k - 1] - lanes[k] < DRAWN_NAV.lane_gap_m) return true; return false; };
const LINE_KINDS = new Set(["lane", "centre", "median-edge", "edge", "transition", "fill"]);

class Grid {
  constructor(cell) { this.cell = cell; this.map = new Map(); }
  key(i, j) { return (i + 32768) * 65536 + (j + 32768); }
  addBox(x0, z0, x1, z1, item) {
    const C = this.cell;
    for (let i = Math.floor(Math.min(x0, x1) / C); i <= Math.floor(Math.max(x0, x1) / C); i += 1)
      for (let j = Math.floor(Math.min(z0, z1) / C); j <= Math.floor(Math.max(z0, z1) / C); j += 1) {
        const k = this.key(i, j);
        let list = this.map.get(k);
        if (!list) this.map.set(k, list = []);
        list.push(item);
      }
  }
  near(x, z, r, out = []) {
    const C = this.cell;
    out.length = 0;
    for (let i = Math.floor((x - r) / C); i <= Math.floor((x + r) / C); i += 1)
      for (let j = Math.floor((z - r) / C); j <= Math.floor((z + r) / C); j += 1) {
        const list = this.map.get(this.key(i, j));
        if (list) for (const it of list) out.push(it);
      }
    return out;
  }
}
const median = (a) => { if (!a.length) return null; const s = a.slice().sort((p, q) => p - q); return s[s.length >> 1]; };

//: ``raw`` (module 30 ctx.drawnNav, all in the sim's x/z):
//:   ways      [{id, pts: [[x, z]...], profile: {oneway, total, forward, backward, opposing, road,
//:             left, right}, oneway: 1 | -1 | 0 (the way of travel along pts)}] -- offsets in the
//:             profile are the paint's: metres LEFT of the way's line as its points run;
//:   lines     [{kind, xz: [x0, z0, x1, z1, ...]}] the painted lines (lane, centre, edge...);
//:   bikeBands [{x, z, ux, uz, along, across}] the bike lanes' bands as laid;
//:   bars      [{x, z, ax, az, bx, bz}] the stop bars (their middle line a to b);
//:   crossings [{x, z, ux, uz, length, width}] the crossings as drawn (u: the way across);
//:   roadAt(x, z) -> true / false / null (not built), walkAt(x, z) -> bool, junctionAt(x, z) -> bool.
export class DrawnNav {
  constructor(raw = {}) {
    const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    this.roadAt = typeof raw.roadAt === "function" ? raw.roadAt : null;
    this.walkAt = typeof raw.walkAt === "function" ? raw.walkAt : null;
    this.junctionAt = typeof raw.junctionAt === "function" ? raw.junctionAt : null;
    this.ways = [];
    this.wayGrid = new Grid(16);
    for (const w of raw.ways || []) {
      const pts = w?.pts, P = w?.profile;
      if (!Array.isArray(pts) || pts.length < 2 || !P || !(P.road > 0)) continue;
      const idx = this.ways.length;
      this.ways.push({ id: w.id ?? null, pts, profile: P, oneway: w.oneway || 0 });
      for (let k = 0; k + 1 < pts.length; k += 1) {
        const [ax, az] = pts[k], [bx, bz] = pts[k + 1];
        if (Math.hypot(bx - ax, bz - az) < 0.05) continue;
        this.wayGrid.addBox(ax - 4, az - 4, bx + 4, bz + 4, [idx, k]);
        this.wayGrid.addBox(ax + 4, az + 4, bx - 4, bz - 4, [idx, k]);
      }
    }
    this.lineGrid = new Grid(4);
    this.lineSegs = 0;
    for (const L of raw.lines || []) {
      const kind = String(L?.kind || "").replace(/^marking:/, "").split(":")[0];
      if (!LINE_KINDS.has(kind) || !L.xz || L.xz.length < 4) continue;
      for (let i = 0; i + 3 < L.xz.length; i += 2) {
        const s = [L.xz[i], L.xz[i + 1], L.xz[i + 2], L.xz[i + 3], kind];
        if (Math.hypot(s[2] - s[0], s[3] - s[1]) < 0.01) continue;
        this.lineGrid.addBox(s[0], s[1], s[2], s[3], s);
        this.lineSegs += 1;
      }
    }
    this.bikeGrid = new Grid(16);
    for (const b of raw.bikeBands || []) if (Number.isFinite(b?.x) && Number.isFinite(b?.ux)) this.bikeGrid.addBox(b.x - (b.along || 4), b.z - (b.along || 4), b.x + (b.along || 4), b.z + (b.along || 4), b);
    this.barGrid = new Grid(16);
    this.barCount = 0;
    this.addBars(raw.bars);
    // (What the page lays after the district is built -- its stop bars: asked again, every few
    // seconds, until it has some.)
    this.later = typeof raw.later === "function" ? raw.later : null;
    this.laterAt = 0;
    this.crossGrid = new Grid(16);
    for (const c of raw.crossings || []) if (Number.isFinite(c?.x) && Number.isFinite(c?.ux)) this.crossGrid.addBox(c.x, c.z, c.x, c.z, c);
    this.segs = new Map(); this.walks = new Map(); this.stops = new Map();
    this.stats = { ways: this.ways.length, lineSegs: this.lineSegs, bikeBands: (raw.bikeBands || []).length, bars: (raw.bars || []).length, crossings: (raw.crossings || []).length,
      build_ms: 0, segments: 0, by: { paint: 0, profile: 0, carriageway: 0, none: 0 }, bike: 0, park: 0, walks: 0, walk_drawn: 0, stops: 0, stop_bar: 0, stop_crossing: 0, crossings_moved: 0 };
    this._near = [];
    this.stats.build_ms = Math.round(((typeof performance !== "undefined" ? performance.now() : Date.now()) - t0) * 10) / 10;
  }
  addBars(bars) {
    for (const b of bars || []) if (Number.isFinite(b?.x)) { this.barGrid.addBox(b.x, b.z, b.x, b.z, b); this.barCount += 1; }
    if (this.stats) this.stats.bars = this.barCount;
  }
  //: The stop bars, if none were laid when the map was made: asked for again (at most every 5 s).
  pullLater(now = Date.now()) {
    if (this.barCount || !this.later || now - this.laterAt < 5000) return;
    this.laterAt = now;
    let more = null;
    try { more = this.later(); } catch { more = null; }
    if (more?.bars?.length) { this.addBars(more.bars); this.stops.clear(); }
  }
  //: The drawn street whose line runs along (x, z) in direction (ux, uz): {w, k, s (1 the same
  //: way as its points, -1 against), shift (how far right of (x, z) its line is)}, or null.
  wayAt(x, z, ux, uz, reach = DRAWN_NAV.way_reach_m) {
    let best = null, bd = reach;
    const rx = -uz, rz = ux;
    for (const [idx, k] of this.wayGrid.near(x, z, reach, this._near)) {
      const W = this.ways[idx], [ax, az] = W.pts[k], [bx, bz] = W.pts[k + 1];
      const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
      const wx = dx / L, wz = dz / L, dot = wx * ux + wz * uz;
      if (Math.abs(dot) < DRAWN_NAV.parallel) continue;
      const t = (x - ax) * wx + (z - az) * wz;
      if (t < -1 || t > L + 1) continue;
      const px = ax + wx * t, pz = az + wz * t, perp = Math.hypot(px - x, pz - z);
      if (perp >= bd) continue;
      bd = perp;
      best = { w: W, k, s: dot > 0 ? 1 : -1, shift: (px - x) * rx + (pz - z) * rz };
    }
    return best;
  }
  //: The painted lines crossed going across from (x, z) to the right (rx, rz) between ``lo`` and
  //: ``hi`` metres: their offsets, sorted.
  linesAcross(x, z, rx, rz, lo, hi) {
    const out = [], mx = x + rx * (lo + hi) / 2, mz = z + rz * (lo + hi) / 2, r = (hi - lo) / 2 + 1;
    const ex = x + rx * hi, ez = z + rz * hi, sx = x + rx * lo, sz = z + rz * lo;
    const seen = new Set();
    for (const s of this.lineGrid.near(mx, mz, r, this._near)) {
      if (seen.has(s)) continue;
      seen.add(s);
      // Segment s against the cast sx,sz -> ex,ez (a line along the street: not a cross street's,
      // nor a stop bar's).
      const ax = s[0], az = s[1], dx = s[2] - ax, dz = s[3] - az, cx = ex - sx, cz = ez - sz;
      if (Math.abs(dx * rz - dz * rx) < 0.7 * Math.hypot(dx, dz)) continue;
      const den = cx * dz - cz * dx;
      if (Math.abs(den) < 1e-9) continue;
      const qx = ax - sx, qz = az - sz;
      const t = (qx * dz - qz * dx) / den, u = (qx * cz - qz * cx) / den;
      if (t < 0 || t > 1 || u < 0 || u > 1) continue;
      out.push(lo + t * (hi - lo));
    }
    out.sort((p, q) => p - q);
    // (A double line is one: its two strokes a hand apart.)
    const merged = [];
    for (const o of out) { if (merged.length && o - merged[merged.length - 1].hi < 0.45) { merged[merged.length - 1].hi = o; } else merged.push({ lo: o, hi: o }); }
    return merged.map((m) => (m.lo + m.hi) / 2);
  }
  //: The drawn cross-section at (x, z) for travel along (ux, uz), as metres right of (x, z):
  //: {lanes (kerb lane first), w (their width), div (the left edge of this way's travel), kerb,
  //: park (a parking lane's middle) | null, bike (the bike lane's middle) | null, src} -- or null
  //: where nothing is drawn. ``hint``: {lanes (this way), twoWay} for the carriageway fallback.
  sectionAt(x, z, ux, uz, hint = null) {
    const L0 = Math.hypot(ux, uz) || 1;
    ux /= L0; uz /= L0;
    const rx = -uz, rz = ux, N = DRAWN_NAV;
    const hit = this.wayAt(x, z, ux, uz, hint?.reach ?? N.way_reach_m);
    let sec = null;
    if (hit) sec = this.fromProfile(hit);
    // (The paint's lanes only where they lie on the carriageway as drawn: a layout read off a
    // street whose drawn line is not this one's -- a parallel carriageway, a slip -- is not used.)
    if (sec && this.roadAt && sec.lanes.some((q) => this.roadAt(x + rx * q, z + rz * q) === false)) sec = null;
    if (!sec) sec = this.fromCarriageway(x, z, rx, rz, hint);
    if (!sec) return null;
    // The bike lane as laid, on this way's right, between its middle and its kerb.
    sec.bike = null;
    let bestB = Infinity;
    for (const b of this.bikeGrid.near(x, z, N.bike_reach_m, this._near)) {
      if (Math.abs(b.ux * ux + b.uz * uz) < N.parallel) continue;
      const along = (b.x - x) * ux + (b.z - z) * uz;
      if (Math.abs(along) > (b.along || 4) + 1) continue;
      const q = (b.x - x) * rx + (b.z - z) * rz;
      if (q <= sec.div + 0.5 || q > sec.kerb + 0.3) continue;
      const d = sec.kerb - q;
      if (d < bestB) { bestB = d; sec.bike = q; sec.bikeHalf = b.across || 0.8; }
    }
    if (sec.bike !== null) {
      // The cars' lanes kept off it: spread over what is left between this way's middle and the
      // bike lane's inner line, where they had run over it.
      const inner = sec.bike - (sec.bikeHalf + N.bike_clear_m), n = sec.lanes.length;
      const kerbLaneEdge = sec.lanes[0] + sec.w / 2;
      if (kerbLaneEdge > inner + 0.2 && (inner - sec.div) / n >= N.lane_gap_m) {
        const w = (inner - sec.div) / n;
        for (let j = 0; j < n; j += 1) sec.lanes[j] = inner - (j + 0.5) * w;
        sec.w = w;
      }
    }
    // Between the painted lines: each lane moved to the middle of the two lines either side of it,
    // or kept its own distance from the one line found -- the lines as laid round an island, a
    // transition, a nose.
    const lines = this.linesAcross(x, z, rx, rz, sec.div - 2.5, sec.kerb + 0.5), laid = sec.lanes.slice(), laidSrc = sec.src;
    if (lines.length) {
      let moved = false;
      for (let j = 0; j < sec.lanes.length; j += 1) {
        const c = sec.lanes[j], half = sec.w / 2, reach = half + N.line_reach_m;
        let l = null, r = null;
        for (const o of lines) { if (o < c && c - o <= reach) l = o; if (o > c && o - c <= reach && r === null) r = o; }
        let c2 = c;
        if (l !== null && r !== null && r - l >= N.lane_min_m && r - l <= N.lane_max_m) c2 = (l + r) / 2;
        else if (l !== null) c2 = l + half;
        else if (r !== null && j > 0) c2 = r - half;
        if (Math.abs(c2 - c) > 0.05 && Math.abs(c2 - c) <= N.refine_max_m) { sec.lanes[j] = c2; moved = true; }
      }
      if (moved) sec.src = "paint";
    }
    sec.lanes.sort((p, q) => q - p);
    // (Never two lanes closer than a car and its room, ``lane_gap_m``: moved to the lines either
    // side, two lanes could come out 1.2 m apart -- two cars side by side "in their lanes" on top
    // of each other, measured 2026-12-18 (3% of the lanes drawn). Then the layout as it was, and
    // where that is as close, the inner of the two dropped -- as the map's own lanes are fitted.)
    if (tooClose(sec.lanes)) { sec.lanes = laid.sort((p, q) => q - p); sec.src = laidSrc; }
    while (sec.lanes.length > 1 && tooClose(sec.lanes)) {
      let j = 1, g = Infinity;
      for (let k = 1; k < sec.lanes.length; k += 1) { const d = sec.lanes[k - 1] - sec.lanes[k]; if (d < g) { g = d; j = k; } }
      sec.lanes.splice(j, 1);
    }
    return sec;
  }
  //: From the paint's own lane layout (the street's profile).
  fromProfile(hit) {
    const P = hit.w.profile, s = hit.s, shift = hit.shift, road = P.road;
    let left = Number.isFinite(P.left) ? P.left : road / 2, right = Number.isFinite(P.right) ? P.right : -road / 2;
    if (!(left - right > 1.5)) { left = road / 2; right = -road / 2; }
    const oneway = Boolean(P.oneway) || Boolean(hit.w.oneway);
    let total = Math.max(0, Math.round(P.total || 0)), nb = Math.round(P.backward || 0), nf = Math.round(P.forward || 0);
    if (oneway) {
      // (Against a one-way's traffic -- a few metres off a kerb at its wrong end: no lanes.)
      const travel = hit.w.oneway || 1;
      if (s !== travel) return null;
      total = Math.max(1, total);
    } else if (total < 2) { total = 2; nb = 1; nf = 1; }
    else if (!(nb >= 1 && nf >= 1 && nb + nf === total)) { nb = Math.floor(total / 2); nf = total - nb; }
    const W = (left - right) / total;
    // The paint's offsets are metres left of the way as its points run; here, right of travel.
    const q = (o) => shift + (s > 0 ? -o : o);
    const lanes = [];
    if (oneway) for (let i = 0; i < total; i += 1) lanes.push(q(left - (i + 0.5) * W));
    else if (s > 0) for (let i = nb; i < total; i += 1) lanes.push(q(left - (i + 0.5) * W));
    else for (let i = 0; i < nb; i += 1) lanes.push(q(left - (i + 0.5) * W));
    lanes.sort((a, b) => b - a);
    const kerb = shift + road / 2;
    const div = oneway ? (s > 0 ? q(left) : q(right)) : q(left - nb * W);
    // The parking lane: the band between the travel lanes and the kerb, where it is a car wide.
    const edge = s > 0 ? q(right) : q(left);
    const park = kerb - edge >= DRAWN_NAV.park_min_m ? (edge + kerb) / 2 : null;
    return { lanes, w: W, div: Math.min(div, lanes[lanes.length - 1] - W / 2), kerb, park, src: "profile" };
  }
  //: From the carriageway as drawn (where the paint has no layout for it): stepped across from
  //: the line to each kerb, split by the lanes the map says it has.
  fromCarriageway(x, z, rx, rz, hint) {
    if (!this.roadAt) return null;
    const N = DRAWN_NAV, at = this.roadAt(x, z);
    // (Only where the street's line is on the carriageway drawn: from a line off it -- through a
    // corner's fill, a street the map draws across a block -- the nearest roadway was another
    // street's, and the cars were sent along it, six and nine metres off their own way.)
    if (!at) return null;
    const edge = (sg) => {
      let last = 0;
      for (let d = N.scan_step_m; d <= N.scan_m; d += N.scan_step_m) {
        if (this.roadAt(x + rx * d * sg, z + rz * d * sg)) last = d; else if (d - last > 0.6) break;
      }
      return last;
    };
    const R = edge(1), Lf = edge(-1);
    if (R + Lf < 3 || R >= N.scan_m - 1 || Lf >= N.scan_m - 1) return null;
    const twoWay = hint ? hint.twoWay !== false : true;
    const kerb = R, leftKerb = -Lf, mid = (kerb + leftKerb) / 2;
    const div = twoWay ? mid : leftKerb;
    const n = Math.max(1, Math.min(4, hint?.lanes || 1));
    let w = (kerb - div) / n;
    const lanes = [];
    for (let j = 0; j < n; j += 1) lanes.push(kerb - (j + 0.5) * w);
    return { lanes, w, div, kerb, park: null, src: "carriageway" };
  }
  //: A stretch from (ax, az) to (bx, bz) as drawn: the cross-sections at stations along it, made
  //: one (the stations' lane count most seen, each lane's middle its median). Kept by stretch.
  segment(ax, az, bx, bz, hint = null, now = Date.now()) {
    // (Kept by the stretch alone: the paint's answer is the same whatever the lanes hinted; the
    // carriageway's split only for the hint it was made with. Nothing found is asked again after a
    // while -- the region round you is built again as you go, and is not all there at once.)
    const key = `${Math.round(ax * 4)},${Math.round(az * 4)},${Math.round(bx * 4)},${Math.round(bz * 4)}`, hk = `${hint?.lanes || 0},${hint?.twoWay === false ? 1 : 0}`;
    const kept = this.segs.get(key);
    if (kept !== undefined && (kept.out ? kept.out.src !== "carriageway" || kept.hk === hk : now - kept.at < DRAWN_NAV.retry_ms)) return kept.out;
    const N = DRAWN_NAV, L = Math.hypot(bx - ax, bz - az);
    let out = null;
    if (L >= 0.5) {
      const ux = (bx - ax) / L, uz = (bz - az) / L, ends = Math.min(N.ends_m, L / 4), span = L - 2 * ends;
      const n = Math.max(1, Math.min(12, Math.round(span / N.station_m) + 1));
      const secs = [];
      let inBox = [];
      for (let k = 0; k < n; k += 1) {
        const t = n === 1 ? L / 2 : ends + (span * k) / (n - 1), x = ax + ux * t, z = az + uz * t;
        const sec = this.sectionAt(x, z, ux, uz, hint);
        if (!sec) continue;
        sec.t = t;
        if (this.junctionAt && this.junctionAt(x, z)) { inBox.push(sec); continue; }
        secs.push(sec);
      }
      if (!secs.length) secs.push(...inBox);
      if (secs.length) {
        const count = new Map();
        for (const s of secs) count.set(s.lanes.length, (count.get(s.lanes.length) || 0) + 1);
        const nl = [...count].sort((p, q) => q[1] - p[1] || q[0] - p[0])[0][0], use = secs.filter((s) => s.lanes.length === nl);
        const lanes = [];
        for (let j = 0; j < nl; j += 1) lanes.push(median(use.map((s) => s.lanes[j])));
        const parks = use.map((s) => s.park).filter((v) => v !== null), bikes = use.map((s) => s.bike).filter((v) => v !== null && v !== undefined);
        const src = use.some((s) => s.src === "paint") ? "paint" : use[0].src;
        out = { lanes, w: median(use.map((s) => s.w)), div: median(use.map((s) => s.div)), kerb: median(use.map((s) => s.kerb)),
          // (A bike lane or a parking lane counts where most of the stretch has one.)
          park: parks.length * 2 >= use.length ? median(parks) : null, bike: bikes.length * 2 >= use.length ? median(bikes) : null, src, len: L, bends: null };
        // Where the lanes bend along it (the lines laid round an island, a nose, a widening): each
        // station's lanes as the step from the stretch's own, for a vehicle to follow
        // (people.mjs drawnBend) -- only where some lane moves more than ``bend_m``.
        if (use.length > 1 && use.some((s) => s.lanes.some((q, j) => Math.abs(q - lanes[j]) > N.bend_m))) out.bends = use.map((s) => [s.t, s.lanes.map((q, j) => q - lanes[j])]).sort((p, q) => p[0] - q[0]);
      }
    }
    this.stats.segments += 1;
    this.stats.by[out ? out.src : "none"] += 1;
    if (out?.bike !== null && out?.bike !== undefined) this.stats.bike += 1;
    if (out?.park !== null && out?.park !== undefined) this.stats.park += 1;
    if (this.segs.size > 60000) this.segs.clear();
    this.segs.set(key, { out, hk, at: now });
    return out;
  }
  //: The middle of the walk as drawn beside a stretch (``where``: {x, z, ux, uz, len, side}, side 1
  //: the right of the stretch's way): metres out from its line, or null where no walk is drawn.
  //: The walk is found stepping out from the kerb (the carriageway's edge) over the pavement as
  //: laid, at three points along the stretch; its middle, held ``walk_keep_m`` off the kerb and
  //: at most ``walk_most_m`` out from it (a wide plaza's middle is not the pavement's line).
  walkLine(where, kerbOff = null) { return this.walkBand(where, kerbOff)?.mid ?? null; }
  //: The walk as laid beside a stretch: {a, b} its near and far edges and ``mid`` its line (as
  //: walkLine), metres out from the stretch's line; null where none is drawn. Walkers keep to it
  //: across its width (fleet.mjs paveFor), not a share of the way from the kerb to its line.
  walkBand(where, kerbOff = null) {
    if (!this.walkAt || !where || !(where.len > 0)) return null;
    const key = `${Math.round(where.x * 2)}:${Math.round(where.z * 2)}:${Math.round(where.ux * 64)}:${Math.round(where.uz * 64)}:${Math.round(where.len)}:${where.side}:${kerbOff === null ? "-" : Math.round(kerbOff * 4)}`;
    const kept = this.walks.get(key), now = Date.now();
    if (kept !== undefined && (kept.out !== null || now - kept.at < DRAWN_NAV.retry_ms)) return kept.out;
    const N = DRAWN_NAV, nx = -where.uz * where.side, nz = where.ux * where.side;
    const ends = Math.min(4, where.len * 0.25), span = where.len - 2 * ends, found = [];
    for (let k = 0; k < 3; k += 1) {
      const t = ends + span * (k + 0.5) / 3, x = where.x + where.ux * t, z = where.z + where.uz * t;
      if (this.junctionAt && this.junctionAt(x, z)) continue;
      // The kerb: where the road as drawn ends (or the one given).
      let kerb = kerbOff;
      if (kerb === null && this.roadAt) {
        for (let d = 0; d <= N.walk_reach_m; d += N.scan_step_m) { const r = this.roadAt(x + nx * d, z + nz * d); if (r === null || r === undefined) break; if (!r) { kerb = d; break; } }
      }
      if (kerb === null) continue;
      let a = null, b = null;
      for (let d = kerb; d <= kerb + N.walk_reach_m; d += N.scan_step_m) {
        const on = this.walkAt(x + nx * d, z + nz * d);
        if (on) { if (a === null) a = d; b = d; } else if (a !== null && d - b > 0.5) break;
        if (a === null && d - kerb > 1.5) break;
      }
      if (a === null || b - a < N.walk_min_m - N.scan_step_m) continue;
      const lo = Math.max(a, kerb + N.walk_keep_m), mid = Math.min((a + b) / 2, kerb + N.walk_most_m);
      found.push([Math.max(lo, Math.min(mid, b - 0.3)), a, b]);
    }
    const out = found.length ? { mid: median(found.map((f) => f[0])), a: median(found.map((f) => f[1])), b: median(found.map((f) => f[2])) } : null;
    this.stats.walks += 1;
    if (out !== null) this.stats.walk_drawn += 1;
    if (this.walks.size > 60000) this.walks.clear();
    this.walks.set(key, { out, at: now });
    return out;
  }
  //: How far back from a junction's node at (x, z), coming in along (ux, uz), the stop bar drawn
  //: across the way in is (m) -- or, with no bar, the near edge of the crossing drawn there; null
  //: where neither is drawn. ``half``: the street's half width, for which bar is across it.
  stopBefore(x, z, ux, uz, half = 6) {
    this.pullLater();
    const key = `${Math.round(x * 2)}:${Math.round(z * 2)}:${Math.round(Math.atan2(ux, uz) * 16)}`;
    if (this.stops.has(key)) return this.stops.get(key);
    const N = DRAWN_NAV;
    let best = null, how = null;
    for (const b of this.barGrid.near(x, z, N.bar_reach_m, this._near)) {
      const bdx = b.bx - b.ax, bdz = b.bz - b.az, bl = Math.hypot(bdx, bdz) || 1;
      // (Across the way in: its line square to it, within 35 degrees.)
      if (Math.abs((bdx * ux + bdz * uz) / bl) > 0.57) continue;
      const along = -((b.x - x) * ux + (b.z - z) * uz), lat = (b.x - x) * -uz + (b.z - z) * ux;
      // (On the way-in's side of the middle, within the street.)
      if (along < 1.5 || along > N.bar_reach_m || lat < -1.5 || lat > Math.max(N.bar_lateral_m, half + 2)) continue;
      if (best === null || along < best) { best = along; how = "bar"; }
    }
    if (best === null) {
      for (const c of this.crossGrid.near(x, z, 30, this._near)) {
        // (A crossing across the way in: walked across it, square to the cars.)
        if (Math.abs(c.ux * ux + c.uz * uz) > 0.57) continue;
        const along = -((c.x - x) * ux + (c.z - z) * uz), lat = (c.x - x) * -uz + (c.z - z) * ux;
        if (along < 1.5 || along > 30 || Math.abs(lat) > half + 3) continue;
        const near = along + (c.width || 3) / 2;
        if (best === null || near < best) { best = near; how = "crossing"; }
      }
    }
    this.stats.stops += 1;
    if (how === "bar") this.stats.stop_bar += 1; else if (how === "crossing") this.stats.stop_crossing += 1;
    if (this.stops.size > 20000) this.stops.clear();
    this.stops.set(key, best);
    return best;
  }
  //: Every drive edge of ``streets`` along a street drawn (its middle within ``way_reach_m`` of a
  //: drawn street's line), each way it is driven, read now -- while the region the map was made
  //: from is still the one drawn -- a slice at a time: call the function returned until it says
  //: it is done (true); each call works for at most ``ms``.
  warm(streets, ms = DRAWN_NAV.warm_ms) {
    const todo = [];
    for (let a = 0; a < (streets?.nodes?.length || 0); a += 1) for (const e of streets.edges[a] || []) {
      if (!e.drive || !(e.length >= 2)) continue;
      const A = streets.nodes[a], B = streets.nodes[e.to], L = e.length;
      if (!this.wayAt((A.x + B.x) / 2, (A.z + B.z) / 2, (B.x - A.x) / L, (B.z - A.z) / L)) continue;
      const ow = !(streets.edges[e.to] || []).some((r) => r.to === a && r.drive);
      todo.push([A.x, A.z, B.x, B.z, { lanes: ow ? e.lanes || 1 : Math.max(1, Math.floor((e.lanes || 2) / 2)), twoWay: !ow }]);
    }
    this.stats.warm = { edges: todo.length, done: 0, ms: 0 };
    let k = 0;
    return () => {
      const t0 = typeof performance !== "undefined" ? performance.now() : Date.now(), clock = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
      while (k < todo.length && clock() - t0 < ms) { const [ax, az, bx, bz, hint] = todo[k++]; this.segment(ax, az, bx, bz, hint); }
      this.stats.warm.done = k; this.stats.warm.ms += clock() - t0;
      return k >= todo.length;
    };
  }
  //: The crossing drawn nearest a walk's way over a street from p0 to p1 (within
  //: ``crossing_shift_m`` either side of it, square-ish to the street it crosses): the shift that
  //: puts the walk's crossing on its middle line, as [dx, dz], or null.
  crossingShift(p0, p1) {
    const dx = p1[0] - p0[0], dz = p1[1] - p0[1], L = Math.hypot(dx, dz);
    if (!(L > 1)) return null;
    const ux = dx / L, uz = dz / L, mx = (p0[0] + p1[0]) / 2, mz = (p0[1] + p1[1]) / 2, N = DRAWN_NAV;
    let best = null, bd = N.crossing_shift_m;
    for (const c of this.crossGrid.near(mx, mz, N.crossing_shift_m + 4, this._near)) {
      if (Math.abs(c.ux * ux + c.uz * uz) < 0.8) continue;
      const off = (c.x - mx) * -uz + (c.z - mz) * ux, along = (c.x - mx) * ux + (c.z - mz) * uz;
      if (Math.abs(along) > L / 2 + 2 || Math.abs(off) >= bd) continue;
      bd = Math.abs(off); best = [-uz * off, ux * off];
    }
    if (best) this.stats.crossings_moved += 1;
    return best;
  }
}
