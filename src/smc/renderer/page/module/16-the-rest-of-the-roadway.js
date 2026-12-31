// ---- the rest of the roadway ----
//
// Everything above draws a street as a ribbon of one width on OpenStreetMap's centreline, and
// the city's kerbs are where they are. Where the two disagree -- a centreline off the middle
// of its road, a street that widens for a turn pocket, a transit way drawn as three parallel
// ways, a median island -- the ground between the drawn carriageway and the kerb showed
// through as a black strip down the middle of the street. The roadway is the whole of the
// space between the kerbs. What no carriageway, pavement or median covers is filled here:
// asphalt at road level; a raised concrete island where the city's island kerbs bound the
// strip, which is where a walker stands halfway across; and a line where two carriageways
// meet across the strip -- a double yellow between opposing one-way ways, white otherwise.
const ROAD_FILL_STATION_M = 2.0;
const ROAD_FILL_STEP_M = 0.25;
const ROAD_FILL_MIN_M = 0.4;
const ROAD_FILL_ISLAND_MIN_M = 0.6;
//: A strip wider than this between two kerbs is a plaza or a lot the kerb file also bounds.
const ROAD_FILL_MAX_SPAN_M = 34.0;

function fillKey(x, z) { return `${Math.floor(x / ROAD_FILL_CELL_M)}:${Math.floor(z / ROAD_FILL_CELL_M)}`; }
function stampFill(ax, az, bx, bz) {
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / (ROAD_FILL_CELL_M * 0.5)));
  for (let i = 0; i <= n; i += 1) {
    roadFillGrid.add(fillKey(ax + (bx - ax) * i / n, az + (bz - az) * i / n));
  }
}
function filledAt(x, z) { return roadFillGrid.has(fillKey(x, z)); }
//: The asphalt the fill lays, each strip's outline by 8 m cell: the roadway between the kerbs no
//: carriageway covers (a turn lane drawn on no way of its own, the lanes round an island laid
//: off the line its ring gave). The roadway as drawn is the carriageways, the junctions' boxes
//: and these (module 15 kbRoadwayAt, docs/135a).
const ROAD_FILL_AREA_CELL_M = 8;
var roadFillAreas = new Map();
function fileRoadFillArea(ring) {
  const C = ROAD_FILL_AREA_CELL_M, xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
  for (let ix = Math.floor(Math.min(...xs) / C); ix <= Math.floor(Math.max(...xs) / C); ix += 1)
    for (let iz = Math.floor(Math.min(...zs) / C); iz <= Math.floor(Math.max(...zs) / C); iz += 1) {
      const key = ix * 1048576 + iz;
      if (!roadFillAreas.has(key)) roadFillAreas.set(key, []);
      roadFillAreas.get(key).push(ring);
    }
}
function roadFillAreaAt(x, z) {
  if (!roadFillAreas) return false;   // (asked before the fill is laid)
  const list = roadFillAreas.get(Math.floor(x / ROAD_FILL_AREA_CELL_M) * 1048576 + Math.floor(z / ROAD_FILL_AREA_CELL_M));
  return Boolean(list && list.some((ring) => pointInRing(x, z, ring)));
}

function carriagewaySourceAt(x, z, slack = 0.1) {
  const cx = Math.floor(x / CARRIAGEWAY_CELL);
  const cz = Math.floor(z / CARRIAGEWAY_CELL);
  let best = null;
  for (let dx = -1; dx <= 1; dx += 1) {
    for (let dz = -1; dz <= 1; dz += 1) {
      const bucket = carriagewayGrid.get((cx + dx) * 1048576 + (cz + dz));
      if (!bucket) continue;
      for (const [ax, az, bx, bz, half, bearing, source] of bucket) {
        const d = Math.sqrt(distanceToSegmentSquared(x, z, ax, az, bx, bz));
        if (d <= half + slack && (!best || d < best.d)) best = { d, bearing, source };
      }
    }
  }
  return best;
}

function roadwayCovered(x, z) {
  return insideCarriageway(x, z, 0.05) || insideJunctionBox(x, z)
    || (pavementTopAt(x, z) || 0) > 0 || filledAt(x, z);
}

//: The way a one-way ``way`` carries traffic at (x, z), as a unit x/z vector; null on a two-way
//: way or one with no points near.
function travelAlong(way, x, z) {
  const sign = onewaySign(way);
  if (!sign || !way.points || way.points.length < 2) return null;
  let best = null, bestD = Infinity;
  for (let i = 1; i < way.points.length; i += 1) {
    const [ax, ay] = xy(way.points[i - 1][0], way.points[i - 1][1]), [bx, by] = xy(way.points[i][0], way.points[i][1]);
    const d = distanceToSegmentSquared(x, z, ax, -ay, bx, -by);
    if (d < bestD) { bestD = d; const len = Math.hypot(bx - ax, by - ay) || 1; best = [sign * (bx - ax) / len, sign * -(by - ay) / len]; }
  }
  return best;
}

//: (fillRoadwayToKerbs' lines, held for emitFillLines.)
let KB_FILL_LINES_PENDING = null;
function fillRoadwayToKerbs() {
  if (!officialCurbGrid.size) return { asphalt: 0, islands: 0, lines: 0 };
  const asphalt = { positions: [], uvs: [], index: [] };
  const island = { positions: [], uvs: [], index: [] };
  const lines = { yellow: [], white: [] };
  let counts = { asphalt: 0, islands: 0, lines: 0 };
  const quad = (sink, ring, y, scale) => {
    // Faces up: the ring is ordered so its signed area in x/z is positive.
    let area = 0;
    for (let i = 0; i < 4; i += 1) {
      const [x0, z0] = ring[i]; const [x1, z1] = ring[(i + 1) % 4];
      area += x0 * z1 - x1 * z0;
    }
    const ordered = area > 0 ? ring : [ring[0], ring[3], ring[2], ring[1]];
    const base = sink.positions.length / 3;
    for (const [x, z] of ordered) { sink.positions.push(x, y, z); sink.uvs.push(x / scale, z / scale); }
    sink.index.push(base, base + 2, base + 1, base, base + 3, base + 2);
  };
  const face = (sink, a, b, top, bottom) => {
    const base = sink.positions.length / 3;
    for (const [x, y, z] of [[a[0], bottom, a[1]], [a[0], top, a[1]], [b[0], top, b[1]], [b[0], bottom, b[1]]]) {
      sink.positions.push(x, y, z); sink.uvs.push(x / 4, y / 4);
    }
    sink.index.push(base, base + 2, base + 1, base, base + 3, base + 2);
  };
  // A strip is drawn from station to station, its edges following the kerbs either side,
  // rather than as one rectangle per station squared to the local tangent: on a curve those
  // rectangles fanned open on the outside and overlapped on the inside, a sawtooth along
  // every bend. Two runs at consecutive stations that cover the same part of the cross-
  // section are one strip; a run with no partner at the station before or after gets a
  // half-station cap so the strip still starts and ends where the gap does.
  const drawStrip = (prev, cur) => {
    const ring = [prev.a, cur.a, cur.b, prev.b];
    if (cur.island && prev.island) {
      const top = ROAD_TOP_M + MEDIAN_KERB_M;
      // The walk's own three-foot squares (WALK_UV_M a repeat), not metre ones.
      quad(island, ring, top, WALK_UV_M);
      stampPavedRing(ring, top);
      face(island, prev.a, cur.a, top, ROAD_TOP_M);
      face(island, cur.b, prev.b, top, ROAD_TOP_M);
      counts.islands += 1;
    } else {
      quad(asphalt, ring, ROAD_TOP_M - JUNCTION_BOX_DROP_M, 8);
      fileRoadFillArea(ring);
      counts.asphalt += 1;
      if (cur.line && prev.line && cur.line.sink === prev.line.sink) {
        for (let k2 = 0; k2 < cur.line.points.length; k2 += 1) {
          cur.line.sink.push([prev.line.points[k2], cur.line.points[k2]]);
        }
        counts.lines += 1;
      }
    }
  };
  for (const way of DATA.ways) {
    if (way.kind !== "street" || !way.points || way.points.length < 2) continue;
    if (isTunnelWay(way) || isUnmarkedService(way)) continue;
    const dense = densifyWay(way.points, ROAD_FILL_STATION_M);
    let previous = [];
    for (let i = 0; i < dense.length; i += 1) {
      const before = dense[Math.max(0, i - 1)];
      const after = dense[Math.min(dense.length - 1, i + 1)];
      const [bx, by] = xy(before[0], before[1]);
      const [ax, ay] = xy(after[0], after[1]);
      const [hx, hy] = xy(dense[i][0], dense[i][1]);
      const dx = ax - bx, dz = -(ay - by);
      const span = Math.hypot(dx, dz) || 1;
      const ux = dx / span, uz = dz / span;                       // along
      const nx = dz / span, nz = -dx / span;                      // left, in x/z
      const x = hx, z = -hy;
      const halfStep = Math.min(ROAD_FILL_STATION_M, span / 2) / 2 + 0.06;
      const at = (t, s) => [x + nx * t + ux * s, z + nz * t + uz * s];
      const current = [];
      const hits = rayCurbIntersections(x, z, nx, nz, 22, officialCurbGrid);
      const neg = hits.filter((v) => v < -0.8).pop();
      const pos = hits.find((v) => v > 0.8);
      if (neg !== undefined && pos !== undefined && pos - neg <= ROAD_FILL_MAX_SPAN_M) {
        const islands = rayCurbIntersections(x, z, nx, nz, 22, officialIslandCurbGrid)
          .filter((v) => v > neg && v < pos);
        // Walk the cross-section, gathering the runs nothing covers.
        let runStart = null;
        const runs = [];
        for (let t = neg + 0.15; t <= pos - 0.15 + 1e-6; t += ROAD_FILL_STEP_M) {
          const sx = x + nx * t, sz = z + nz * t;
          const covered = roadwayCovered(sx, sz);
          if (!covered && runStart === null) runStart = t;
          if ((covered || t + ROAD_FILL_STEP_M > pos - 0.15) && runStart !== null) {
            const end = covered ? t - ROAD_FILL_STEP_M / 2 : t + ROAD_FILL_STEP_M / 2;
            if (end - runStart >= ROAD_FILL_MIN_M) runs.push([runStart - ROAD_FILL_STEP_M / 2, Math.min(end, pos)]);
            runStart = null;
          }
        }
        for (const [t0, t1] of runs) {
          const width = t1 - t0;
          const kerbed = (t) => islands.some((v) => Math.abs(v - t) <= 0.45);
          const run = { t0, t1, a: at(t0, 0), b: at(t1, 0), halfStep, at,
                        island: !KB_ISLANDS.length && width >= ROAD_FILL_ISLAND_MIN_M && kerbed(t0) && kerbed(t1), line: null };
          if (!run.island) {
            // A line where two carriageways meet across the strip.
            const left = carriagewaySourceAt(...at(t0 - 0.35, 0));
            const right = carriagewaySourceAt(...at(t1 + 0.35, 0));
            // (None where an island the survey has stands between them: the island parts them.)
            const parted = typeof surveyedIslandAcross === "function" && surveyedIslandAcross(...at(t0 - 1.0, 0), ...at(t1 + 1.0, 0));
            if (left && right && left.source !== right.source && width <= 3.5 && !parted) {
              const mid = (t0 + t1) / 2;
              // Opposing: the two run opposite ways. Parallel was asked, and two one-way ways the
              // same way -- Fillmore's southbound lanes and its right-turn lane at Chestnut -- had
              // a double yellow between them.
              const lx = left.source && travelAlong(left.source, ...at(t0 - 0.35, 0));
              const rx = right.source && travelAlong(right.source, ...at(t1 + 0.35, 0));
              // (By the way each one's traffic goes where it is known: two halves of a street drawn
              // each the way its traffic runs -- Fillmore's either side of its islands -- had a
              // white line between them, as if both ran north. docs/136a.)
              const opposing = globalThis.__kerbsideLanes1217 !== false && lx && rx
                ? lx[0] * rx[0] + lx[1] * rx[1] < -0.5
                : onewaySign(left.source) !== 0
                && onewaySign(right.source) !== 0
                && Math.abs(((left.bearing - right.bearing) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI) < Math.PI / 3
                && !(lx && rx && lx[0] * rx[0] + lx[1] * rx[1] > 0);
              const offsets = opposing ? [-(MARK_W + DOUBLE_GAP_M) / 2, (MARK_W + DOUBLE_GAP_M) / 2] : [0];
              run.line = { sink: opposing ? lines.yellow : lines.white, points: offsets.map((off) => at(mid + off, 0)) };
            }
          }
          current.push(run);
          stampFill(...run.a, ...run.b);
        }
      }
      // Join each run to the one at the station before that covers the same ground.
      const matched = new Set();
      for (const run of current) {
        const partner = previous.find((p) => !matched.has(p) && p.island === run.island
          && Math.min(p.t1, run.t1) - Math.max(p.t0, run.t0) > 0.3);
        if (partner) {
          matched.add(partner);
          drawStrip(partner, run);
        } else {
          // A strip beginning here: capped back half a station.
          const cap = { ...run, a: run.at(run.t0, -run.halfStep), b: run.at(run.t1, -run.halfStep),
                        line: run.line && { sink: run.line.sink, points: run.line.points.map(([px2, pz2]) => [px2 - ux * run.halfStep, pz2 - uz * run.halfStep]) } };
          drawStrip(cap, run);
        }
      }
      for (const p of previous) {
        if (matched.has(p)) continue;
        // A strip ending at the station before: capped forward half a station.
        const cap = { ...p, a: p.at(p.t0, p.halfStep), b: p.at(p.t1, p.halfStep),
                      line: p.line && { sink: p.line.sink, points: p.line.points.map(([px2, pz2]) => [px2 + ux * p.halfStep, pz2 + uz * p.halfStep]) } };
        drawStrip(p, cap);
      }
      previous = current;
    }
    for (const p of previous) {
      const cap = { ...p, a: p.at(p.t0, p.halfStep), b: p.at(p.t1, p.halfStep),
                    line: p.line && { sink: p.line.sink, points: p.line.points.map(([px2, pz2]) => [px2, pz2]) } };
      drawStrip(p, cap);
    }
  }
  const emit = (sink, material, surface, key) => {
    if (!sink.positions.length) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(sink.positions, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(sink.uvs, 2));
    geometry.setIndex(sink.index);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.userData.surface = surface;
    addMerged(key, mesh, surface);
  };
  emit(asphalt, surfaceMaterial("road", 0xffffff, 1.0), "road", "junction:box");
  emit(island, surfaceMaterial("walk", 0xffffff, 1.0), "median", "median");
  // (Painted once every island is laid -- emitFillLines, after the twin dividers: laid later than
  // this, they had the lines running down the middle of Marina Boulevard's median.)
  KB_FILL_LINES_PENDING = lines;
  return counts;
}
if (performance.now() - lastYieldAt > sliceBudget()) await yieldFrame();   // between whole steps too (a hop's longest task)
const roadwayFilled = fillRoadwayToKerbs();

//: What laying the islands did (for checks: window.kerbsideIslands). The islands themselves are
//: decided once in module 15 (KB_ISLANDS, docs/98): nothing here trims, joins or reshapes them.
const islandStats = { islands: 0, shapes: 0, sidesMost: 0, dividers: 0, twinCovered: 0, twinShapes: 0, skirts: 0 };
//: Every island shape laid, x/z rings: what the living city's lanes keep clear of (people.mjs leftOf).
const KB_ISLAND_RINGS_LAID = [];
//: (A var, so module 15 can ask before this has run whether the list is there: kbLaidDividerShapes.)
var kbRingsListed = true;

//: Whether ``ring`` is a median: lying along the carriageway nearest its middle, between
//: ISLAND_MEDIAN_WIDTH_M wide and at least ISLAND_MEDIAN_LONG times as long as it is wide.
const ISLAND_MEDIAN_WIDTH_M = [0.9, 4.5], ISLAND_MEDIAN_LONG = 3;
function islandMedianAxis(ring) {
  if (typeof nearestCarriagewaySegment !== "function") return null;
  let cx = 0, cz = 0;
  for (const [x, z] of ring) { cx += x; cz += z; }
  cx /= ring.length; cz /= ring.length;
  const seg = nearestCarriagewaySegment(cx, cz);
  if (!seg) return null;
  const len = Math.hypot(seg[2] - seg[0], seg[3] - seg[1]) || 1, ux = (seg[2] - seg[0]) / len, uz = (seg[3] - seg[1]) / len;
  let a0 = Infinity, a1 = -Infinity, c0 = Infinity, c1 = -Infinity;
  for (const [x, z] of ring) {
    const a = (x - cx) * ux + (z - cz) * uz, c = -(x - cx) * uz + (z - cz) * ux;
    a0 = Math.min(a0, a); a1 = Math.max(a1, a); c0 = Math.min(c0, c); c1 = Math.max(c1, c);
  }
  const L = a1 - a0, W = c1 - c0;
  return W >= ISLAND_MEDIAN_WIDTH_M[0] && W <= ISLAND_MEDIAN_WIDTH_M[1] && L >= ISLAND_MEDIAN_LONG * W ? { ux, uz, L, W, cx, cz, street: seg[6]?.name || null } : null;
}
//: A divider laid: ``ring`` cut back out of the junction's box and DIVIDER_NOSE_CLEAR_M short of
//: each crosswalk (dividerNoseCut), each piece left a strip with a rounded nose at each end (a
//: half circle across its width), read along ``axis`` every DIVIDER_STEP_M. The pieces' rings
//: ([] where nothing is left); each piece's bed is noted for its hedge (DIVIDER_BEDS).
const DIVIDER_STEP_M = 0.25, DIVIDER_PIECE_MIN_M = 1.5, DIVIDER_NOSE_SIDES = 8;
function dividerPieces(ring, axis, source = "island") {
  const { ux, uz, cx, cz } = axis, vx = -uz, vz = ux;
  const A = ring.map(([x, z]) => [(x - cx) * ux + (z - cz) * uz, (x - cx) * vx + (z - cz) * vz]);
  let a0 = Infinity, a1 = -Infinity;
  for (const [a] of A) { a0 = Math.min(a0, a); a1 = Math.max(a1, a); }
  // The ring across at ``a``: its nearest and furthest edge, or null.
  const across = (a) => {
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < A.length; i += 1) {
      const [p0, q0] = A[i], [p1, q1] = A[(i + 1) % A.length];
      if ((p0 - a) * (p1 - a) > 0) continue;
      const q = p1 === p0 ? null : q0 + (q1 - q0) * (a - p0) / (p1 - p0);
      for (const v of q === null ? [q0, q1] : [q]) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    }
    return hi - lo > 0.2 ? [lo, hi] : null;
  };
  const at = (a, c) => [cx + ux * a + vx * c, cz + uz * a + vz * c];
  const stations = [];
  for (let a = a0 + DIVIDER_STEP_M / 2; a <= a1 - DIVIDER_STEP_M / 2 + 1e-6; a += DIVIDER_STEP_M) {
    const c = across(a);
    if (!c) { stations.push(null); continue; }
    const cut = [c[0] + 0.05, (c[0] + c[1]) / 2, c[1] - 0.05].some((q) => dividerNoseCut(...at(a, q)));
    stations.push(cut ? null : { a, lo: c[0], hi: c[1] });
  }
  const pieces = [];
  let run = [];
  for (const st of stations.concat([null])) {
    if (st) { run.push(st); continue; }
    if (run.length && run[run.length - 1].a - run[0].a >= DIVIDER_PIECE_MIN_M) pieces.push(run);
    run = [];
  }
  const out = [];
  for (const piece of pieces) {
    const first = piece[0], last = piece[piece.length - 1];
    const s0 = first.a - DIVIDER_STEP_M / 2, s1 = last.a + DIVIDER_STEP_M / 2;
    const mid = (st) => (st.lo + st.hi) / 2, half = (st) => (st.hi - st.lo) / 2;
    // The noses: a half circle of the end's half-width, its tip at the piece's end.
    const r0 = Math.min(half(first), (s1 - s0) / 2), r1 = Math.min(half(last), (s1 - s0) / 2);
    const body = piece.filter((st) => st.a > s0 + r0 && st.a < s1 - r1);
    const left = [], right = [];
    for (let k = 0; k <= DIVIDER_NOSE_SIDES; k += 1) {
      const th = (Math.PI / 2) * (k / DIVIDER_NOSE_SIDES);   // from the tip round to the side
      const a = s0 + r0 - r0 * Math.cos(th), w = r0 * Math.sin(th);
      if (k === 0) { left.push(at(a, mid(first))); continue; }
      left.push(at(a, mid(first) + w)); right.push(at(a, mid(first) - w));
    }
    for (const st of body) { left.push(at(st.a, st.hi)); right.push(at(st.a, st.lo)); }
    for (let k = DIVIDER_NOSE_SIDES; k >= 0; k -= 1) {
      const th = (Math.PI / 2) * (k / DIVIDER_NOSE_SIDES);
      const a = s1 - r1 + r1 * Math.cos(th), w = r1 * Math.sin(th);
      if (k === 0) { left.push(at(a, mid(last))); continue; }
      left.push(at(a, mid(last) + w)); right.push(at(a, mid(last) - w));
    }
    out.push(left.concat(right.reverse()));
    DIVIDER_BEDS.push({ street: axis.street, source, top: ROAD_TOP_M + MEDIAN_KERB_M + 0.006,
      pts: [at(s0, mid(first)), ...body.map((st) => at(st.a, mid(st))), at(s1, mid(last))],
      half: [0, ...body.map(half), 0], noses: [r0, r1] });
  }
  islandStats.dividers = (islandStats.dividers || 0) + out.length;
  return out;
}
//: An island's way: its long axis through its middle (the spread of its sides, weighed by length).
function islandAxis(ring) {
  let cx = 0, cz = 0, w = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i], b = ring[(i + 1) % ring.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    cx += (a[0] + b[0]) / 2 * l; cz += (a[1] + b[1]) / 2 * l; w += l;
  }
  cx /= w || 1; cz /= w || 1;
  let sxx = 0, sxz = 0, szz = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i], b = ring[(i + 1) % ring.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]), x = (a[0] + b[0]) / 2 - cx, z = (a[1] + b[1]) / 2 - cz;
    sxx += x * x * l; sxz += x * z * l; szz += z * z * l;
  }
  const th = Math.atan2(2 * sxz, sxx - szz) / 2;
  return { cx, cz, ux: Math.cos(th), uz: Math.sin(th) };
}
//: The islands' one material: the walk's concrete, laid as NEAR_SURFACE "median".
let islandTopMaterial = null;
function ISLAND_TOP_MATERIAL() {
  if (!islandTopMaterial) {
    islandTopMaterial = surfaceMaterial("walk", 0xffffff, 1.0);
    islandTopMaterial.userData.nearSurface = "median";
  }
  return islandTopMaterial;
}
//: The road under the loose ground beside an island (module 15 kbLoosePlaces, docs/170): laid as the
//: skirts are, a hair under the junction boxes, over each patch and half a metre past its edge, so
//: that what is taken off it (module 18 cutLooseGround) leaves roadway.
function layLooseGroundRoad() {
  const c = KB_LOOSE.cell_m, top = ROAD_TOP_M - JUNCTION_BOX_DROP_M - 0.003, position = [], uv = [], index = [];
  let m2 = 0;
  for (const { x0, z0, W, H, cells } of kbLoosePlaces()) for (let j = 0; j < H; j += 1) for (let i = 0; i < W; i += 1) {
    if (!cells[j * W + i]) continue;
    let e = i;
    while (e + 1 < W && cells[j * W + e + 1]) e += 1;
    const ax = x0 + i * c - c, bx = x0 + (e + 1) * c + c, az = z0 + j * c - c, bz = z0 + (j + 1) * c + c, base = position.length / 3;
    position.push(ax, top, az, bx, top, az, bx, top, bz, ax, top, bz);
    uv.push(ax / 8, az / 8, bx / 8, az / 8, bx / 8, bz / 8, ax / 8, bz / 8);
    index.push(base, base + 2, base + 1, base, base + 3, base + 2);
    m2 += (e - i + 1) * c * c; i = e;
  }
  if (!index.length) return 0;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, surfaceMaterial("road", 0xffffff, 1.0));
  mesh.userData.surface = "road";
  addMerged("junction:box", mesh, "road");
  return Math.round(m2);
}
//: An island's kerb: how far its corners are turned (m; a hollow one less), in how many steps, and
//: how its top edge is eased (a kerb's half-inch arris).
const ISLAND_KERB = { fillet_m: 0.75, fillet_in_m: 0.4, arc_steps: 5, edge_m: 0.02, edge_steps: 2 };
function addClosedOfficialIslandSurfaces() {
  let laid = 0;
  // The islands as decided (module 15 kbBuildIslands): each of its shapes raised as it is.
  const rings = KB_ISLANDS.flatMap((island) => island.shapes);
  islandStats.islands = KB_ISLANDS.length;
  // The dividers between divided streets' halves (addDividedMedians), where no island stands:
  // cut short of their crosswalks with rounded noses (dividerPieces), each piece then through the
  // same shape fitting as every island -- under ten sides a shape, a whole side shared between
  // shapes.
  for (const { ring, street } of TWIN_DIVIDER_RINGS) {
    const n = ring.length / 2;
    const probes = [0.2, 0.4, 0.6, 0.8].map((f) => { const i = Math.min(n - 1, Math.floor(f * n)), a = ring[i], b = ring[ring.length - 1 - i]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; });
    if (probes.some(([x, z]) => surveyedIslandAt(x, z))) { islandStats.twinCovered += 1; continue; }
    const axis = islandMedianAxis(ring);
    const [a, b] = [ring[0], ring[n - 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    let cx = 0, cz = 0;
    for (const [x, z] of ring) { cx += x; cz += z; }
    for (const piece of dividerPieces(ring, axis ? { ...axis, street } : { ux: (b[0] - a[0]) / L, uz: (b[1] - a[1]) / L, cx: cx / ring.length, cz: cz / ring.length, street }, "twin")) {
      for (const made of kbIslandsFrom([{ kind: "ring", ring: piece }])) { rings.push(...made.shapes); islandStats.twinShapes += made.shapes.length; }
    }
  }
  islandStats.shapes = rings.length;
  KB_ISLAND_RINGS_LAID.push(...rings.filter((r) => r && r.length >= 3));
  islandStats.sidesMost = rings.reduce((m, r) => Math.max(m, r.length), 0);
  // (Kept for measuring: the shapes as laid, each island's evidence outline, and the counts.)
  globalThis.__kerbsideIslandsLaid = { rings, raw: KB_ISLANDS.map((i) => i.outline), islands: KB_ISLANDS, stats: islandStats };
  // (Each corner of an island turned as a kerb is, and its top edge eased, docs/170: the few sides a
  // shape is fitted to stood as facets, a cut-out on the road. A corner two shapes share is left, so
  // they still meet.)
  const corners = new Map(), cornerKey = ([x, z]) => `${Math.round(x * 50)}:${Math.round(z * 50)}`;
  for (const r of rings) if (r) for (const p of r) corners.set(cornerKey(p), (corners.get(cornerKey(p)) || 0) + 1);
  for (const ring of rings) {
    if (!ring || ring.length < 3) continue;
    const shape = new THREE.Shape();
    const round = globalThis.__kerbsideRoundIslands1224 === false ? ring : cpFillet(ring, ISLAND_KERB, (p) => corners.get(cornerKey(p)) > 1);
    islandStats.rounded = (islandStats.rounded || 0) + (round.length > ring.length ? 1 : 0);
    round.forEach(([x, z], i) => { if (i) shape.lineTo(x, -z); else shape.moveTo(x, -z); });
    shape.closePath();
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth: MEDIAN_KERB_M + 0.006 - ISLAND_KERB.edge_m, steps: 1,
      bevelEnabled: true, bevelThickness: ISLAND_KERB.edge_m, bevelSize: ISLAND_KERB.edge_m, bevelOffset: -ISLAND_KERB.edge_m, bevelSegments: ISLAND_KERB.edge_steps,
    });
    geometry.rotateX(-Math.PI / 2);
    geometry.translate(0, ROAD_TOP_M, 0);
    // Its UVs in metres along the island and across it (NEAR_SURFACE "median": one pour along it).
    const axis = islandAxis(ring), pos = geometry.getAttribute("position"), uv = geometry.getAttribute("uv");
    for (let k = 0; k < pos.count; k += 1) {
      const dx = pos.getX(k) - axis.cx, dz = pos.getZ(k) - axis.cz;
      uv.setXY(k, dx * axis.ux + dz * axis.uz, -dx * axis.uz + dz * axis.ux);
    }
    uv.needsUpdate = true;
    const mesh = new THREE.Mesh(geometry, ISLAND_TOP_MATERIAL());
    mesh.userData.surface = "median";
    addMerged("median:official-closed-island", mesh, "median");
    // Stood on at its top, as the tree islands are: without it the walker stood at the road's
    // height inside the slab, its feet 13 cm into the island (Fillmore and Bay, 2026-11-14).
    stampPavedRing(ring, ROAD_TOP_M + MEDIAN_KERB_M + 0.006);
    // (Filed as an island's: the ground beside it in the roadway is the road's, not a walk's --
    // module 16b layKerbsideFill. Docs/135a.)
    if (typeof pavedSegmentGrid !== "undefined") {
      const C = PAVED_SEGMENT_CELL_M, xs = ring.map((q) => q[0]), zs = ring.map((q) => q[1]);
      for (let ix = Math.floor(Math.min(...xs) / C); ix <= Math.floor(Math.max(...xs) / C); ix += 1)
        for (let iz = Math.floor(Math.min(...zs) / C); iz <= Math.floor(Math.max(...zs) / C); iz += 1)
          for (const r of pavedSegmentGrid.get(ix * 1048576 + iz) || []) if (r.ring === ring) r.island = true;
    }
    laid += 1;
  }
  addSurveyedIslandSkirts(KB_ISLANDS.map((i) => i.outline));
  try { islandStats.looseM2 = layLooseGroundRoad(); } catch (error) { islandStats.looseError = String(error?.stack || error).slice(0, 300); }
  return laid;
}
// A short island the survey has in the gap between two carriageways stands where the inferred
// median would have been raised. With that median not raised, the road ribbons either side did not
// meet round the island's ends, and the ground showed through: a bluish hole at the south nose of
// Fillmore's bus island (docs/73). Under each short island, road surface is laid out to
// ISLAND_SKIRT_M round it. It is laid only where it is within reach of a carriageway, and a little
// below the junction boxes, so it shows only where nothing else is drawn.
// (A skirt point is kept within ISLAND_SKIRT_REACH_M of a carriageway: the gap between a slip
// lane and the lanes beside it is not in either, and showed the ground at the island's nose.)
const ISLAND_SKIRT_M = 2.5, ISLAND_SKIRT_MAX_M = 45, ISLAND_SKIRT_REACH_M = 3;
function addSurveyedIslandSkirts(surveyed) {
  let skirts = 0;
  const top = ROAD_TOP_M - JUNCTION_BOX_DROP_M - 0.003;
  for (const ring of surveyed) {
    if (!ring || ring.length < 3) continue;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    if (Math.hypot(x1 - x0, z1 - z0) > ISLAND_SKIRT_MAX_M) continue;   // (a long median has its halves either side)
    const points = ring.map(([x, z]) => [x, z]);
    let near = 0;
    for (const [x, z] of ring) {
      for (let k = 0; k < 8; k += 1) {
        const a = (k * Math.PI) / 4;
        for (const r of [ISLAND_SKIRT_M / 2, ISLAND_SKIRT_M]) {
          const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
          if (insideCarriageway(px, pz, -ISLAND_SKIRT_REACH_M)) { points.push([px, pz]); near += 1; }
        }
      }
    }
    if (!near) continue;
    const hull = convexHull(points);
    if (hull.length < 3) continue;
    const position = [], uv = [], index = [];
    for (const [x, z] of hull) { position.push(x, top, z); uv.push(x / 8, z / 8); }
    for (let i = 1; i + 1 < hull.length; i += 1) index.push(0, i + 1, i);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    if (geometry.attributes.normal.getY(0) < 0) { index.reverse(); geometry.setIndex(index); geometry.computeVertexNormals(); }
    const mesh = new THREE.Mesh(geometry, surfaceMaterial("road", 0xffffff, 1.0));
    mesh.userData.surface = "road";
    addMerged("junction:box", mesh, "road");
    skirts += 1;
  }
  islandStats.skirts = skirts;
}
//: The islands laid as joined shapes (their outlines, and a bike lane's channel through one), for
//: what settles the street's shapes afterwards (module 18 settleStreetShapes): an island there is
//: trimmed to "the survey's own kerb", and a joined island's kerb is its joined outline -- trimmed
//: to the survey's pieces it was shards again. On one, or within ``slack`` of its edge.
const JOINED_ISLANDS = KB_ISLANDS.map((island) => ({ ring: island.outline, box: island.box }));
function joinedIslandAt(x, z, slack = 0.35) {
  for (const { ring, box } of JOINED_ISLANDS) {
    if (x < box[0] - slack || x > box[2] + slack || z < box[1] - slack || z > box[3] + slack) continue;
    if (pointInRing(x, z, ring)) return true;
    for (let i = 0; i < ring.length; i += 1) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz || 1e-9;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L));
      if (Math.hypot(x - ax - dx * t, z - az - dz * t) <= slack) return true;
    }
  }
  return false;
}
const officialIslandsLaid = addClosedOfficialIslandSurfaces();
//: The lines across the roadway filled to the kerbs (fillRoadwayToKerbs), painted now that every
//: island is laid -- the survey's and module 15's, and the dividers between twin halves laid here --
//: and cut where they run over one (module 15 kbSegmentsOffIslands).
function emitFillLines() {
  const lines = KB_FILL_LINES_PENDING;
  KB_FILL_LINES_PENDING = null;
  if (!lines) return;
  const laid = KB_ISLAND_RINGS_LAID.map((ring) => ({ ring, x0: Math.min(...ring.map((p) => p[0])), x1: Math.max(...ring.map((p) => p[0])),
    z0: Math.min(...ring.map((p) => p[1])), z1: Math.max(...ring.map((p) => p[1])) }));
  for (const [color, all, y] of [[0xd8a92e, lines.yellow, 0.02], [0xdfe3e0, lines.white, 0.015]]) {
    // (Cut where they run over an island: module 15 kbSegmentsOffIslands.)
    // (Clear of the junctions and the streets across them, as the lanes' lines are: module 15
    // kbFillLinesClearOfJunctions.)
    const clear = typeof kbFillLinesClearOfJunctions === "function" ? kbFillLinesClearOfJunctions(all) : all;
    const cutAll = typeof kbSegmentsOffIslands === "function" ? kbSegmentsOffIslands(clear, 0.1, [...SURVEYED_ISLANDS, ...laid]) : clear;
    // (And the pieces the cut left asked again for the median openings: kbFillLinesOutOfOpenings.)
    const cut = typeof kbFillLinesOutOfOpenings === "function" ? kbFillLinesOutOfOpenings(cutAll) : cutAll;
    // (Each run's ends carried on to the island's nose it heads for: module 15 kbFillLinesToNoses.)
    const list = typeof kbFillLinesToNoses === "function" ? kbFillLinesToNoses(cut) : cut;
    if (!list.length) continue;
    if (typeof kbNotePaintedLine === "function") for (const seg of list) kbNotePaintedLine(`marking:fill:${color.toString(16)}`, seg, false);
    const positions = [];
    const index = [];
    for (const [a, b] of list) {
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const len = Math.hypot(dx, dz) || 1;
      const px = -dz / len * MARK_W / 2, pz = dx / len * MARK_W / 2;
      const base = positions.length / 3;
      const h = ROAD_TOP_M + y;
      positions.push(a[0] + px, h, a[1] + pz, a[0] - px, h, a[1] - pz,
                     b[0] - px, h, b[1] - pz, b[0] + px, h, b[1] + pz);
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
      color, roughness: 0.8, metalness: 0.0, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
    }));
    mesh.userData.surface = "marking";
    addMerged(`marking:fill:${color.toString(16)}`, mesh, "marking");
  }
}
emitFillLines();
window.kerbsideIslands = islandStats;   // (for checks: how many were kept, trimmed off the roadway, dropped)
window.kerbsideMedianKinds = medianKindStats;   // (refuges and dividers, and why: medianKind)
window.kerbsideBikeLanes = bikeLaneStats;   // (lanes laid along their kerbs, and far joins)
window.kerbsideDividerBeds = () => DIVIDER_BEDS;
window.kerbsideMedianAt = (x, z, ux, uz) => medianStripAt(x, z, ux, uz);   // (for checks)

//: The pavement out to the property line. The city surveys each street's sidewalk width, kerb to
//: property line, but the pavement is laid at the widest strip that fits the whole side -- often
//: a metre or two -- and the underlay beyond it at whatever its ladder of widths allowed, a
//: few centimetres below the ground. What was left between the pavement and the house fronts was
//: bare ground, a step down from the kerbside, all along the block. Each street side is walked
//: a metre at a time: from the outer edge of the pavement actually laid there out to the
//: surveyed width, stopping at a house front or another carriageway, the same paving is laid at
//: the same height (marked inferred: the survey says it is pavement, not what it looks like).
//: A side whose width was never surveyed is left as it is.
//: A strip of fill along a street side between two places (s0, s1: metres along from a station),
//: its near and far edges where ``edgesAt(s)`` finds them ([near, far] out from the kerb, or null
//: where there is nothing to lay). Where the edges run straight between the two -- a house front
//: at a slant to the street, the back of a pavement that widens -- the strip is one four-sided
//: piece with slanted edges; where they jump -- one house set back from the next -- it is cut at
//: the jump into square-ended pieces. It was one square-ended slab a station, each as deep as
//: its own station found: along a slanted front the slabs' ends stood out as a row of teeth, the
//: same shape every metre, and each slab's overhang lay on the pavement beside it (2026-12-07).
function frontageStrips(edgesAt, s0, s1, emit) {
  const lays = (e) => e && e[1] - e[0] >= FRONTAGE_MIN_M;
  const strip = (a, ea, b, eb, level) => {
    const m = (a + b) / 2, em = edgesAt(m);
    if (!lays(ea) && !lays(eb) && !lays(em)) return;
    const straight = lays(ea) && lays(eb) && lays(em)
      && Math.abs(em[0] - (ea[0] + eb[0]) / 2) < 0.06 && Math.abs(em[1] - (ea[1] + eb[1]) / 2) < 0.06;
    if (straight) { emit(a, ea, b, eb); return; }
    if (b - a <= 0.13 || level >= 4) {
      if (lays(ea)) emit(a, ea, m, ea);
      if (lays(eb)) emit(m, eb, b, eb);
      return;
    }
    strip(a, ea, m, em, level + 1);
    strip(m, em, b, eb, level + 1);
  };
  strip(s0, edgesAt(s0), s1, edgesAt(s1), 0);
}
//: Where ``blocked(d)`` first turns true between ``open`` (not blocked) and ``shut`` (blocked), to
//: a centimetre or two: a probe every ten centimetres left an edge on a slant in ten-centimetre steps.
function frontageEdge(blocked, open, shut) {
  for (let k = 0; k < 3; k += 1) { const m = (open + shut) / 2; if (blocked(m)) shut = m; else open = m; }
  return open;
}
function addFrontageFill() { return runSteps(addFrontageFillSteps()); }
//: A side of a street at a time (a city's frontage, filled in one go, was a fifth of a second).
function* addFrontageFillSteps() {
  for (const { way, renderPoints, side, inner, walk, roadTop, color, opacity } of frontageSides) {
    yield;
    // Not a divided half's median side: what it finds at that kerb is the median, not a footway,
    // and carried out to the "frontage" it paved the roadway between the halves (Fillmore north of
    // Chestnut: its angled parking).
    if (typeof isDividedHalf === "function" && isDividedHalf(way) && side === -(way.walk_sides?.[0] ?? 0)) {
      frontageStats.skipped.median = (frontageStats.skipped.median || 0) + 1;
      continue;
    }
    // As far as the surveyed sidewalk reaches, or where it was not surveyed the width drawn.
    if (!(way.walk_m > 0)) frontageStats.unsurveyed += 1;
    const reach = inner + Math.max(walk, way.walk_m || 0);
    const spine = densifyWay(renderPoints, FRONTAGE_STEP_M).map(([lon, lat]) => { const [x, y] = xy(lon, lat); return [x, -y]; });
    if (spine.length < 2) continue;
    // Out from `start` to the first building, carriageway, junction or other pavement, or to the
    // reach of the footway.
    const outTo = (point, start) => {
      let to = start;
      const blocked = (d) => {
        const [px, pz] = point(d);
        if (buildingAt(px, pz) || insideCarriageway(px, pz, 0) || insideJunctionBox(px, pz)) return true;
        return pavementSurfaceAt(px, pz) !== null && d > start + 2 * FRONTAGE_PROBE_M;   // a footway beyond
      };
      while (to + FRONTAGE_PROBE_M <= reach) {
        if (blocked(to + FRONTAGE_PROBE_M)) return frontageEdge(blocked, to, to + FRONTAGE_PROBE_M);
        to += FRONTAGE_PROBE_M;
      }
      return to;
    };
    // What is at each station along this side: pavement (with the strip between its outer edge
    // and the frontage), nothing, or something that is not this side's to fill.
    const stations = spine.map((here, i) => {
      const a = spine[Math.max(0, i - 1)], b = spine[Math.min(spine.length - 1, i + 1)];
      const run = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      // Outward on this side, in page x, z (offsetWay's sense: +side is to the left of travel).
      const nx = side * (b[1] - a[1]) / run, nz = -side * (b[0] - a[0]) / run;
      const point = (d) => [here[0] + nx * d, here[1] + nz * d];
      frontageStats.stations += 1;
      if (insideJunctionBox(...point(inner))) { frontageStats.skipped.junction += 1; return { kind: "junction" }; }
      let from = inner + 0.05, top = null;
      while (from < reach) {
        const t = pavementSurfaceAt(...point(from));
        if (t === null) break;
        top = top === null ? t : Math.max(top, t);
        from += FRONTAGE_PROBE_M;
      }
      // (Nor from an island the survey has: an island is not a footway to carry out.)
      if (top !== null && typeof surveyedIslandAt === "function" && surveyedIslandAt(...point(inner + 0.3))) {
        frontageStats.skipped.island = (frontageStats.skipped.island || 0) + 1;
        return { kind: "blocked" };
      }
      if (top === null) {
        const [px, pz] = point(inner + 0.05);
        if (insideCarriageway(px, pz, 0) || buildingAt(px, pz)) return { kind: "blocked" };
        frontageStats.skipped.noPavement += 1;
        return { kind: "bare", point };
      }
      const to = outTo(point, from);
      { const [wx, wz] = point(to + 0.12);
        if (to - from > 0.3 && typeof FRONT_PLANTER_STATIONS !== "undefined" && buildingAt(wx, wz)) FRONT_PLANTER_STATIONS.push({ point, from, to, top, ux: (b[0] - a[0]) / run, uz: (b[1] - a[1]) / run }); }
      // Stopped by the survey's reach rather than by a house front: the setback beyond, if any,
      // is the ground pass's to pave (addFrontageSetbacks), once it knows where the lawns are.
      if (to + FRONTAGE_PROBE_M > reach)
        frontageSetbacks.push({ point, from: to, top: top - FRONTAGE_BELOW_M, ux: (b[0] - a[0]) / run, uz: (b[1] - a[1]) / run, color, opacity });
      if (to - from < FRONTAGE_MIN_M) { frontageStats.skipped.noRoom += 1; return { kind: "paved", top, edge: point(inner) }; }
      // From the footway's drawn outer edge exactly (inner + walk), where that is the edge the
      // probe found: laid over the footway's last few centimetres, at its height, the two
      // surfaces fought along the join.
      const edge = inner + walk, fillFrom = Math.abs(from - edge) <= 0.15 ? edge : from - 0.05;
      return { kind: "paved", top, edge: point(inner), fill: { from: fillFrom, to, point, top: top - FRONTAGE_BELOW_M } };
    });
    // A bare stretch between two paved stations: the footway carried through from the kerb, at
    // the height of the pavement either side of it.
    for (let i = 0; i < stations.length; i += 1) {
      if (stations[i].kind !== "bare") continue;
      let j = i;
      while (j + 1 < stations.length && stations[j + 1].kind === "bare") j += 1;
      const before = stations[i - 1], after = stations[j + 1];
      if (before && after && before.kind === "paved" && after.kind === "paved"
          && (j - i + 1) * FRONTAGE_STEP_M <= FRONTAGE_BRIDGE_M) {
        for (let k = i; k <= j; k += 1) {
          const share = (k - i + 1) / (j - i + 2);
          const top = before.top + (after.top - before.top) * share;
          const { point } = stations[k];
          const to = outTo(point, inner);
          if (to - inner < FRONTAGE_MIN_M) continue;
          stations[k] = { kind: "bridged", top, edge: point(inner),
            fill: { from: inner, to, point, top: top - FRONTAGE_BELOW_M } };
          frontageStats.bridged_m += FRONTAGE_STEP_M;
        }
      }
      i = j;
    }
    const position = [], uv = [], index = [];
    let filledHere = 0;
    // Textured square to the kerb, as the ribbons are: `u` along the street (ux, uz), `v` across
    // it, or for a kerb face (`upright`) up it.
    const quad = (q, y, ux, uz, upright = false) => {
      const base = position.length / 3;
      for (const [k, v] of q.entries()) {
        position.push(v[0], y[k], v[1]);
        uv.push((v[0] * ux + v[1] * uz) / WALK_UV_M, (upright ? y[k] : v[1] * ux - v[0] * uz) / WALK_UV_M);
      }
      // Up, whichever way round this side runs (for a kerb face, out of the road).
      const ex = q[1][0] - q[0][0], ez = q[1][1] - q[0][1];
      const fx = q[3][0] - q[0][0], fz = q[3][1] - q[0][1];
      if (ez * fx - ex * fz > 0) index.push(base, base + 1, base + 2, base, base + 2, base + 3);
      else index.push(base, base + 2, base + 1, base, base + 3, base + 2);
    };
    // One square-ended slab per station, so that where the frontage steps -- one house set back
    // from the next -- the pavement steps with it instead of being drawn across the corner in a
    // slant. Each is half as long again as the step: where a run of pavement ends between two
    // stations the slab still reaches it, and where neighbours overlap they are one plane and
    // one texture, so the join cannot be seen. (What overhangs a shorter neighbour is inside the
    // building that made it shorter.) Toward a station with nothing laid, only to the middle.
    // (Now each station's strip follows the edges it lies between -- frontageStrips -- from half
    // a step behind it to half a step ahead, a hair over its neighbours' so no line shows.)
    const edge = inner + walk, lap = 0.02, stamps = [];
    for (let i = 0; i < stations.length; i += 1) {
      const { fill } = stations[i], bridged = stations[i].kind === "bridged";
      if (!fill) continue;
      const here = spine[i], a = spine[Math.max(0, i - 1)], b = spine[Math.min(spine.length - 1, i + 1)];
      const run = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const ux = (b[0] - a[0]) / run, uz = (b[1] - a[1]) / run;
      const nx = side * uz, nz = -side * ux;
      const at = (s, d) => [here[0] + ux * s + nx * d, here[1] + uz * s + nz * d];
      // The pavement's own outer edge and the frontage beside this place along the strip.
      const edgesAt = (s) => {
        const point = (d) => at(s, d);
        let from = inner;
        if (!bridged) {
          from = inner + 0.05;
          if (pavementSurfaceAt(...point(from)) === null) return null;
          while (from < reach && pavementSurfaceAt(...point(from + FRONTAGE_PROBE_M)) !== null) from += FRONTAGE_PROBE_M;
          if (from < reach) from = frontageEdge((d) => pavementSurfaceAt(...point(d)) === null, from, from + FRONTAGE_PROBE_M);
          from = Math.abs(from - edge) <= 0.15 ? edge : from - lap;
        }
        const to = outTo(point, Math.max(from, inner + 0.05));
        return [from, to];
      };
      const half = FRONTAGE_STEP_M / 2 + lap;
      frontageStrips(edgesAt, i === 0 ? 0 : -half, i === stations.length - 1 ? 0 : half, (s0, e0, s1, e1) => {
        const ring = [at(s0, e0[0]), at(s0, e0[1]), at(s1, e1[1]), at(s1, e1[0])];
        quad(ring, [fill.top, fill.top, fill.top, fill.top], ux, uz);
        // (Marked as paved once the whole side is laid: a strip marked at once was "pavement" to
        // the next strip's own edge-finding, which then laid nothing where the two meet.)
        stamps.push([ring, fill.top + FRONTAGE_BELOW_M]);
        filledHere += (s1 - s0) * ((e0[1] - e0[0]) + (e1[1] - e1[0])) / 2;
      });
    }
    for (const [ring, top] of stamps) stampPavedRing(ring, top);
    // Where the footway was carried to the kerb, the kerb's face down to the road, to the kerb
    // of the pavement it was carried from.
    for (let i = 1; i < stations.length; i += 1) {
      const p = stations[i - 1], q = stations[i];
      if ((p.kind === "bridged" || q.kind === "bridged") && p.edge && q.edge) {
        const run = Math.hypot(q.edge[0] - p.edge[0], q.edge[1] - p.edge[1]) || 1;
        quad([p.edge, q.edge, q.edge, p.edge], [roadTop, roadTop, q.top - FRONTAGE_BELOW_M, p.top - FRONTAGE_BELOW_M],
             (q.edge[0] - p.edge[0]) / run, (q.edge[1] - p.edge[1]) / run, true);
      }
    }
    if (!index.length) continue;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, surfaceMaterial("walk", color, opacity));
    mesh.userData.surface = "walk";
    mesh.userData.basis = "inferred";
    addMerged("walk:frontage-fill", mesh, "walk");
    frontageStats.sides += 1;
    frontageStats.filled_m2 += filledHere;
    frontageStats.ways[way.osm_id] = (frontageStats.ways[way.osm_id] || 0) + Math.round(filledHere);
  }
  frontageStats.filled_m2 = Math.round(frontageStats.filled_m2);
  return frontageStats;
}

//: The house set back a little behind the footway's surveyed width, with nothing laid between
//: but the property-line underlay: 23 cm under the pavement and in the same concrete, so the
//: pavement's back edge read as a kerb down the middle of the sidewalk (Mallorca Way, Greenwich,
//: Chestnut by Fillmore, 2026-11-22). Where a house front stands within this of the footway's
//: outer edge, and no lawn, park or planted lot lies between, the footway is carried on to it at
//: its own height -- the paved entry and garage apron a Marina house has there.
//: And with no house front within reach, as far as the underlay itself reaches: wherever it would
//: show it is covered at the pavement's height, so the sidewalk by the houses is one level with the
//: rest of it, never a lower strip (docs/98: 16,763 of 39,266 stations were left at the underlay's
//: height when only a front within 4 m was paved to).
const FRONTAGE_SETBACK_M = typeof PROPERTY_LINE_PAVEMENT_WIDTH_M === "number" ? PROPERTY_LINE_PAVEMENT_WIDTH_M : 8.6;
const FRONTAGE_SETBACK_PROBE_M = 0.2;
//: Whether (x, z) lies in any of `rings` ([lon, lat] outlines): a 16 m grid of their page-space
//: outlines.
function ringCover(rings) {
  const grid = new Map();
  for (const raw of rings) {
    if (!raw || raw.length < 3) continue;
    const local = raw.map(([lon, lat]) => { const [x, y] = xy(lon, lat); return [x, -y]; });
    const xs = local.map((p) => p[0]), zs = local.map((p) => p[1]);
    for (let ix = Math.floor(Math.min(...xs) / 16); ix <= Math.floor(Math.max(...xs) / 16); ix += 1)
      for (let iz = Math.floor(Math.min(...zs) / 16); iz <= Math.floor(Math.max(...zs) / 16); iz += 1) {
        const key = `${ix}:${iz}`;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(local);
      }
  }
  return (x, z) => (grid.get(`${Math.floor(x / 16)}:${Math.floor(z / 16)}`) || []).some((ring) => pointInRing(x, z, ring));
}
//: Paves each recorded setback (frontageSetbacks) out to its house front. `coveredAt(x, z)` is
//: true on a lawn, park or planted lot, which is never paved over. Returns the meshes, by
//: material, for the ground group.
//: A front that climbs from the back of the walk is a garden's bank (module 1 levelStreetFronts), not
//: paving: one rising or falling more than this from its near edge to its far one is planted. In concrete
//: it read as the walk heaving up before the house (docs/193).
//: Nor is anything steeper than a walk may lie (1 in 12 across) laid in its squares, once that is more
//: than a hand's breadth (2026-12-30).
const FRONTAGE_BANK_RISE_M = 0.45;
const FRONTAGE_FALL = 1 / 12;
const FRONTAGE_FALL_LEAST_M = 0.12;
function addFrontageSetbacks(coveredAt) {
  const sinks = new Map(), setbackStamps = [];
  // (Nor into the asphalt the fill laid between the kerbs where no carriageway reaches: the roadway
  // of a corner's mouth, which the carriageways and the junction's box leave out -- a setback carried
  // out over it stood as a slab in the road at the corner. Docs/136b.)
  const roadFill = (x, z) => !(typeof corners1217Off === "function" && corners1217Off("setbacks")) && typeof roadFillAreaAt === "function" && Boolean(roadFillAreaAt(x, z));
  for (const s of frontageSetbacks.splice(0)) {
    frontageSetbackStats.stations += 1;
    // From the footway's drawn outer edge, which can lie a little past the survey's reach.
    let start = s.from;
    while (start < s.from + FRONTAGE_SETBACK_M / 2 && pavementSurfaceAt(...s.point(start + FRONTAGE_PROBE_M)) !== null)
      start += FRONTAGE_PROBE_M;
    s.from = start;
    // Only where the underlay is what shows behind the footway.
    if (!parkPavementAt(...s.point(s.from + 2 * FRONTAGE_PROBE_M))) { frontageSetbackStats.bare += 1; continue; }
    let d = s.from, front = false, lawn = false, under = true;
    while (d + FRONTAGE_SETBACK_PROBE_M <= s.from + FRONTAGE_SETBACK_M) {
      const [px, pz] = s.point(d + FRONTAGE_SETBACK_PROBE_M);
      // (To the probe that found the wall, so no strip of the underlay shows at its foot.)
      if (buildingAt(px, pz)) { front = true; d += FRONTAGE_SETBACK_PROBE_M; break; }
      if (coveredAt(px, pz)) { lawn = true; break; }
      if (insideCarriageway(px, pz, 0) || insideJunctionBox(px, pz) || roadFill(px, pz)) break;
      if (d > s.from + 2 * FRONTAGE_SETBACK_PROBE_M && pavementSurfaceAt(px, pz) !== null) break;   // a footway beyond
      if (!parkPavementAt(px, pz)) { under = false; break; }   // the underlay ends: nothing low shows past here
      d += FRONTAGE_SETBACK_PROBE_M;
    }
    frontageSetbackStats[front ? "front" : lawn ? "lawn" : under ? "open" : "underlayEnd"] = (frontageSetbackStats[front ? "front" : lawn ? "lawn" : under ? "open" : "underlayEnd"] || 0) + 1;
    if (front && typeof FRONT_PLANTER_STATIONS !== "undefined") FRONT_PLANTER_STATIONS.push({ point: s.point, from: s.from, to: d - FRONTAGE_SETBACK_PROBE_M, top: s.top + FRONTAGE_BELOW_M, ux: s.ux, uz: s.uz });
    if (d - s.from < FRONTAGE_MIN_M) continue;
    const key = `${s.color}|${s.opacity}`;
    if (!sinks.has(key)) sinks.set(key, { color: s.color, opacity: s.opacity, position: [], uv: [], index: [] });
    const { ux, uz } = s, far0 = s.from + FRONTAGE_SETBACK_M;
    // The strip's edges beside this place along it (frontageStrips): from the footway's back to
    // the house front, the lawn, the car park or the underlay's end found there.
    const edgesAt = (off) => {
      const point = (q) => { const [x, z] = s.point(q); return [x + ux * off, z + uz * off]; };
      let start = s.from;
      if (pavementSurfaceAt(...point(start + FRONTAGE_PROBE_M)) !== null) {
        while (start < s.from + FRONTAGE_SETBACK_M / 2 && pavementSurfaceAt(...point(start + FRONTAGE_PROBE_M)) !== null) start += FRONTAGE_PROBE_M;
        start = frontageEdge((q) => pavementSurfaceAt(...point(q)) === null, start, start + FRONTAGE_PROBE_M);
      }
      if (!parkPavementAt(...point(start + 2 * FRONTAGE_PROBE_M))) return null;
      const wall = (q) => Boolean(buildingAt(...point(q)));
      const stop = (q) => { const [px, pz] = point(q); return coveredAt(px, pz) || insideCarriageway(px, pz, 0) || insideJunctionBox(px, pz) || roadFill(px, pz)
        || (q > start + 3 * FRONTAGE_SETBACK_PROBE_M && pavementSurfaceAt(px, pz) !== null) || !parkPavementAt(px, pz); };
      let q = start;
      while (q + FRONTAGE_SETBACK_PROBE_M <= far0) {
        const next = q + FRONTAGE_SETBACK_PROBE_M;
        // (To just past where the wall is found, so no strip of the underlay shows at its foot.)
        if (wall(next)) { q = frontageEdge(wall, q, next) + 0.04; break; }
        if (stop(next)) { q = frontageEdge(stop, q, next); break; }
        q = next;
      }
      return [start - 0.03, q];
    };
    const half = FRONTAGE_STEP_M / 2 + 0.02;
    let laid = 0;
    frontageStrips(edgesAt, -half, half, (s0, e0, s1, e1) => {
      const P = (off, q) => { const [x, z] = s.point(q); return [x + ux * off, z + uz * off]; };
      const ring = [P(s0, e0[0]), P(s0, e0[1]), P(s1, e1[1]), P(s1, e1[0])];
      const climbs = (a, b) => Math.abs(groundLiftAt(...ring[a]) - groundLiftAt(...ring[b]))
        > Math.min(FRONTAGE_BANK_RISE_M, Math.max(FRONTAGE_FALL_LEAST_M, FRONTAGE_FALL * Math.hypot(ring[a][0] - ring[b][0], ring[a][1] - ring[b][1])));
      // (At a corner on a hill the strip behind one street's walk lies along the other's, and climbs with that street: it is that
      // street's pavement, not a bank. With the streets shaped, docs/199, what a street has shaped is known.)
      const shaped = typeof STREET_GRADES !== "undefined" && STREET_GRADES && ring.filter(([x, z]) => (STREET_GRADES.ground.at(x, z)?.q ?? 0) > 0.9).length > 2;
      const bank = !shaped && climbs(0, 1) && climbs(3, 2);
      if (bank && !sinks.has("bank")) sinks.set("bank", { bank, position: [], uv: [], index: [] });
      const sink = sinks.get(bank ? "bank" : key), base = sink.position.length / 3;
      for (const [x, z] of ring) {
        sink.position.push(x, s.top, z);
        if (bank) sink.uv.push(x / 8, -z / 8); else sink.uv.push((x * ux + z * uz) / WALK_UV_M, (z * ux - x * uz) / WALK_UV_M);
      }
      const ex = ring[1][0] - ring[0][0], ez = ring[1][1] - ring[0][1];
      const fx = ring[3][0] - ring[0][0], fz = ring[3][1] - ring[0][1];
      if (ez * fx - ex * fz > 0) sink.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
      else sink.index.push(base, base + 2, base + 1, base, base + 3, base + 2);
      if (bank) { frontageSetbackStats.bank_m2 = (frontageSetbackStats.bank_m2 || 0) + (s1 - s0) * ((e0[1] - e0[0]) + (e1[1] - e1[0])) / 2; return; }
      setbackStamps.push([ring, s.top + FRONTAGE_BELOW_M]);
      laid += (s1 - s0) * ((e0[1] - e0[0]) + (e1[1] - e1[0])) / 2;
    });
    if (laid > 0) { frontageSetbackStats.paved += 1; frontageSetbackStats.paved_m2 += laid; }
  }
  for (const [ring, top] of setbackStamps) stampPavedRing(ring, top);
  frontageSetbackStats.paved_m2 = Math.round(frontageSetbackStats.paved_m2);
  const meshes = [];
  for (const sink of sinks.values()) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(sink.position, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(sink.uv, 2));
    geometry.setIndex(sink.index);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, sink.bank
      ? new THREE.MeshStandardMaterial({ map: grassTexture("yard", 0), color: 0xffffff, roughness: 0.98, metalness: 0.0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 })
      : surfaceMaterial("walk", sink.color, sink.opacity));
    mesh.userData.basis = "inferred";
    mesh.userData.bank = Boolean(sink.bank);
    meshes.push(mesh);
  }
  return meshes;
}

//: A street tree at least this far inside a carriageway's edge stands on an island nobody has
//: mapped -- a planted median, a pedestrian refuge -- and the island is drawn, marked inferred,
//: instead of the tree in the asphalt (the tree filter in the ground build). The island is
//: TREE_ISLAND_WIDTH_M across the street and runs TREE_ISLAND_END_M past its first and last
//: tree; trees in a line along one street within TREE_ISLAND_JOIN_M of each other share one.
const TREE_ISLAND_DEPTH_M = 1.2;
const TREE_ISLAND_WIDTH_M = 1.5;
const TREE_ISLAND_END_M = 1.5;
const TREE_ISLAND_JOIN_M = 12;
const treeIslandStats = { islands: 0, trees: 0, junction: 0, list: [] };
function nearestCarriagewaySegment(x, z) {
  let best = null, bestD = Infinity;
  const cx = Math.floor(x / CARRIAGEWAY_CELL), cz = Math.floor(z / CARRIAGEWAY_CELL);
  for (let dx = -1; dx <= 1; dx += 1) for (let dz = -1; dz <= 1; dz += 1) {
    for (const segment of carriagewayGrid.get((cx + dx) * 1048576 + (cz + dz)) || []) {
      const d = distanceToSegmentSquared(x, z, segment[0], segment[1], segment[2], segment[3]);
      if (d < bestD) { bestD = d; best = segment; }
    }
  }
  return best;
}
//: The city's tree list puts records it has no surveyed spot for at the property's address
//: point: several trees on one exact coordinate, and that point is often in the middle of the lot
//: -- one stood alone in the middle of Marina Middle School's yard (2026-11-12), 1,233 such
//: stacks across the corridor. Of a stack, one tree is kept (the largest), and only where it is
//: on the street (within TREE_STACK_STREET_M of a carriageway, where street trees are); a stack
//: further in is an address, not a tree. ``streetDistance(tree)``: metres to the nearest
//: carriageway. Returns the Set of records to leave out.
const TREE_STACK_STREET_M = 9;
function stackedTreesToDrop(trees, streetDistance) {
  const stacks = new Map();
  for (const tree of trees) {
    const key = `${tree.p[0]},${tree.p[1]}`;
    if (!stacks.has(key)) stacks.set(key, []);
    stacks.get(key).push(tree);
  }
  const drop = new Set();
  for (const stack of stacks.values()) {
    if (stack.length < 2) continue;
    const keep = stack.reduce((a, b) => ((b.d || 0) > (a.d || 0) ? b : a));
    const onStreet = streetDistance(keep) <= TREE_STACK_STREET_M;
    for (const tree of stack) if (tree !== keep || !onStreet) drop.add(tree);
  }
  return drop;
}
function addTreeIslands(list) {
  for (const t of list) {
    const segment = nearestCarriagewaySegment(t.x, t.z);
    if (!segment) continue;
    const len = Math.hypot(segment[2] - segment[0], segment[3] - segment[1]) || 1;
    t.ux = (segment[2] - segment[0]) / len;
    t.uz = (segment[3] - segment[1]) / len;
  }
  const trees = list.filter((t) => t.ux !== undefined);
  // In a line along one street, near enough: one island.
  const owner = trees.map((_, i) => i);
  const root = (i) => (owner[i] === i ? i : (owner[i] = root(owner[i])));
  for (let i = 0; i < trees.length; i += 1) for (let j = i + 1; j < trees.length; j += 1) {
    const a = trees[i], b = trees[j], dx = b.x - a.x, dz = b.z - a.z;
    if (Math.hypot(dx, dz) > TREE_ISLAND_JOIN_M || Math.abs(a.ux * b.ux + a.uz * b.uz) < 0.95) continue;
    if (Math.abs(-dx * a.uz + dz * a.ux) > 1.0) continue;
    owner[root(j)] = root(i);
  }
  const clusters = new Map();
  trees.forEach((t, i) => { const r = root(i); if (!clusters.has(r)) clusters.set(r, []); clusters.get(r).push(t); });
  const top = ROAD_TOP_M + MEDIAN_KERB_M;
  for (const members of clusters.values()) {
    const { x: x0, z: z0, ux, uz } = members[0];
    const nx = -uz, nz = ux;
    const along = members.map((t) => (t.x - x0) * ux + (t.z - z0) * uz);
    const across = members.map((t) => (t.x - x0) * nx + (t.z - z0) * nz);
    const mid = across.reduce((sum, c) => sum + c, 0) / across.length;
    const at = (a, c) => [x0 + ux * a + nx * c, z0 + uz * a + nz * c];
    let a0 = Math.min(...along) - TREE_ISLAND_END_M, a1 = Math.max(...along) + TREE_ISLAND_END_M;
    // Its ends stop short of a junction: the box is roadway.
    while (a1 - a0 > 1.0 && insideJunctionBox(...at(a0, mid))) a0 += 0.25;
    while (a1 - a0 > 1.0 && insideJunctionBox(...at(a1, mid))) a1 -= 0.25;
    const w = TREE_ISLAND_WIDTH_M / 2;
    const ring = [at(a0, mid - w), at(a1, mid - w), at(a1, mid + w), at(a0, mid + w)];
    const mesh = squarePavementMesh(ring.map(([x, z]) => [x, -z]), [[0, 1], [1, 2], [2, 3], [3, 0]], () => top,
      ROAD_TOP_M - 0.02, (q) => (q[0] * ux - q[1] * uz) / WALK_UV_M, (q) => (q[0] * nx - q[1] * nz) / WALK_UV_M,
      0xffffff, 1.0);
    if (!mesh) continue;
    mesh.userData.surface = "median";
    mesh.userData.basis = "inferred";
    mesh.userData.from = "street_trees";
    addGround(mesh, "median");
    stampPavedRing(ring, top);
    treeIslandStats.islands += 1;
    treeIslandStats.trees += members.length;
    treeIslandStats.list.push({ x: +x0.toFixed(1), z: +z0.toFixed(1), trees: members.length,
      length: +(a1 - a0).toFixed(1), basis: "inferred" });
  }
}

// Ground. Everything that is not a road, a footway or a building stands on something -- back
// yards, light wells, car parks, the middle of a block -- and none of it is mapped. Without a
// surface under them those became holes onto the background, which reads as black voids
// punched through the city. A dark neutral says "ground we have not described" rather than
// "nothing is here".
// Removed: a second full-bbox plate sat a centimetre above the first and did the same job in a
// different colour. Two backdrops is one too many, and this was the one showing through Aquatic
// Park as a dark wedge over the cove.

// ---- what is on the ground ----
//
// A third of this corridor had nothing drawn on it: back gardens, light wells, car parks, the
// middles of blocks, and the parks. It rendered as holes onto the background, which is where
// the black patches came from.
//
// None of it needed inventing. San Francisco maps its parks, and it maps every parcel, so the
// ground between a house and its property line is a polygon the city already holds. The trees
// are the part that would otherwise have been made up -- five procedural variants scattered at
// random would have looked like a city, while twenty-seven thousand real positions with a
// species and a trunk diameter each is this city.
//
// Everything here is merged or instanced. Thirty-three thousand separate meshes is thirty-three
// thousand draw calls and no frame rate; merged, it is four.
// The stack between the base plane (0) and the top of the carriageway (0.06). Everything on the
// ground goes in here, in the order a survey would find it: earth, then the surface laid on it,
// then the paint on that surface.
//
// Every layer names its own height. They used to be written as offsets from each other --
// the paved frontage went in at ``YARD_Y + 0.004`` -- and that arithmetic landed it on exactly
// PARK_Y, so wherever a parcel and a park overlapped, two large flat polygons occupied the same
// plane and the depth buffer had to choose between them per pixel. Over Joe DiMaggio Playground
// that came out as green tearing through grey in stripes, which is what a coincidence of two
// constants looks like from the street. GROUND_STACK below is checked at load, so a future
// collision stops the build rather than reappearing as a glitch nobody can place.
const INFERRED_Y = 0.011;      // ground no record describes, inferred from what surrounds it
const PLAZA_Y = 0.014;         // the paved remainder of a commercial or public lot
const YARD_Y = 0.016;          // a parcel's grass remainder
const SERVICE_YARD_Y = 0.019;  // the neutral slivers between buildings
const PARK_Y = 0.022;          // mapped public green
const FRONT_WALK_Y = 0.025;    // paving between a stoop and the pavement
const COURT_Y = 0.030;         // asphalt and turf laid inside a park
const PLAYGROUND_Y = 0.034;    // a playground's safety surface, a skatepark's concrete
const COURT_LINE_Y = 0.042;    // the paint on the courts
// PARKING_Y and PARKING_LINE_Y are declared with the car-park renderer, which the street loop
// reaches before this block runs; they are still checked in GROUND_STACK below.

//: No two of these may be equal, and none may reach the carriageway's own top at 0.06.
const GROUND_STACK = {
  YARD_Y, SERVICE_YARD_Y, PARK_Y, FRONT_WALK_Y, COURT_Y, PLAYGROUND_Y, COURT_LINE_Y, PARKING_Y, PARKING_LINE_Y, PIER_DECK_Y, PLAZA_Y,
};
{
  const seen = new Map();
  for (const [name, y] of Object.entries(GROUND_STACK)) {
    if (seen.has(y)) {
      throw new Error(`ground stack: ${name} and ${seen.get(y)} are both at ${y} m, `
        + "which is two surfaces in one plane and a depth fight wherever they overlap");
    }
    if (y >= 0.06) throw new Error(`ground stack: ${name} at ${y} m is up in the carriageway`);
    seen.set(y, name);
  }
}

//: How far above the pavement's own top the pit sits: enough that the two do not fight for the
//: same plane, and little enough that it still reads as an opening cut in it.
const PIT_LIFT_M = 0.004;

function soilTexture() {
  // Bare soil in a tree pit: dark, damp, uneven, with grit and leaf litter in it. Flat brown
  // reads as a painted square, which is the failure this has to avoid -- what makes it ground is
  // that no two square inches of it are the same colour.
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#3b2c1e";
  ctx.fillRect(0, 0, size, size);
  // Damp and dry patches first, so the grit below sits on something uneven.
  for (let i = 0; i < 60; i += 1) {
    const r = 6 + random(i * 17) * 26;
    ctx.fillStyle = random(i * 5) < 0.5 ? "rgba(26,18,11,0.45)" : "rgba(96,74,50,0.35)";
    ctx.beginPath();
    ctx.arc(random(i * 3) * size, random(i * 7) * size, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Grit, bark and the odd leaf.
  const grains = [
    ["rgba(20,14,9,0.60)", 2600, 1.5],
    ["rgba(74,56,36,0.50)", 2000, 1.2],
    ["rgba(120,96,64,0.45)", 1200, 1.0],
    ["rgba(150,128,86,0.35)", 500, 0.9],
  ];
  let n = 0;
  for (const [colour, count, radius] of grains) {
    ctx.fillStyle = colour;
    for (let i = 0; i < count; i += 1) {
      n += 1;
      ctx.beginPath();
      ctx.arc(random(n * 2.9) * size, random(n * 4.7) * size,
              radius * (0.5 + random(n * 6.3) * 0.9), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // The kerb of the pit: the cut edge of the pavement round it, which is what says "opening".
  ctx.strokeStyle = "rgba(150,150,142,0.55)";
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, size - 4, size - 4);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return NEAR_SURFACE.mark(texture, "soil");   // (near: crumbs and clods, Poly Haven's dirt, docs/86)
}

const GRASS_TEXTURES = new Map();
//: Every window's lawns, painted once for the page (grassTexture). Not disposed with a window.
const SHARED_GRASS = globalThis.__kerbsideGrass ??= new Map();
//: A dozen kinds of lawn, told apart by how the grass grows on them rather than by a palette:
//: how long the blades are, how many, how thick, how green, and how much of the ground shows
//: through as straw and soil. Every lawn polygon draws one of these, chosen by a hash of its
//: own ring, so neighbouring yards differ and the same yard is the same on every load.
//: (Their greens are the scanned grass's, about a hue of 85: it stands on them and ends on them 28 m
//: off. At a hue of 112 the walker stood in a disc of olive grass on a mint-green park, docs/183.)
const GRASS_KINDS = [
  { name: "mown fine",     hue: 88, sat: 0.38, light: 0.27, blades: 9000, len: 1.6, width: 1.0, brown: 0.02 },
  { name: "mown coarse",   hue: 85, sat: 0.36, light: 0.28, blades: 7000, len: 2.2, width: 1.2, brown: 0.03 },
  { name: "medium",        hue: 86, sat: 0.35, light: 0.27, blades: 6500, len: 3.2, width: 1.1, brown: 0.03 },
  { name: "medium dense",  hue: 91, sat: 0.38, light: 0.25, blades: 9500, len: 3.0, width: 1.0, brown: 0.015 },
  { name: "long wispy",    hue: 79, sat: 0.31, light: 0.29, blades: 4200, len: 6.5, width: 0.9, brown: 0.03 },
  { name: "long thick",    hue: 87, sat: 0.36, light: 0.25, blades: 5200, len: 5.5, width: 1.5, brown: 0.02 },
  { name: "tufted",        hue: 82, sat: 0.33, light: 0.27, blades: 3600, len: 4.5, width: 1.3, brown: 0.03, tufts: 160 },
  { name: "dry",           hue: 74,  sat: 0.27, light: 0.31, blades: 5000, len: 3.4, width: 1.0, brown: 0.06 },
  { name: "lush dark",     hue: 95, sat: 0.40, light: 0.235, blades: 8800, len: 2.8, width: 1.1, brown: 0.01 },
  { name: "lush light",    hue: 90, sat: 0.39, light: 0.3, blades: 8000, len: 2.6, width: 1.0, brown: 0.01 },
  { name: "worn",          hue: 77,  sat: 0.26, light: 0.29, blades: 3000, len: 2.4, width: 1.0, brown: 0.05 },
  { name: "clover",        hue: 94, sat: 0.36, light: 0.26, blades: 2400, len: 1.8, width: 1.0, brown: 0.02, leaves: 5000 },
];
const GRASS_VARIANTS = GRASS_KINDS.length;

function hslToBytes(h, s, l, out, at) {
  // Plain HSL to 8-bit sRGB, for a quarter of a million pixels per texture: cheaper than a
  // THREE.Color round trip through linear light for each.
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (t) => {
    t = ((t % 1) + 1) % 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  out[at] = Math.round(channel(h + 1 / 3) * 255);
  out[at + 1] = Math.round(channel(h) * 255);
  out[at + 2] = Math.round(channel(h - 1 / 3) * 255);
}

function grassTexture(kind = "yard", variant = 0) {
  const key = `${kind}:${variant}`;
  if (GRASS_TEXTURES.has(key)) return GRASS_TEXTURES.get(key);
  // The same lawn in every window: each painted its own (a quarter of a million pixels and a
  // few thousand blades a texture, a freeze of a walking frame each) and held its own on the GPU.
  if (SHARED_GRASS.has(key)) { GRASS_TEXTURES.set(key, SHARED_GRASS.get(key)); return SHARED_GRASS.get(key); }
  // No pattern at any scale. This used to be a base green with a hundred soft patches, a set
  // of mowing lines and a field of blades, tiled every four metres -- and a patch or a mowing
  // line is a feature, so from any height the eye found the same feature every four metres
  // and the lawn was a grid. Now every pixel takes its own shade of green, a few per hundred
  // its own brown of soil or straw, and the blades go over that; nothing in the tile is
  // larger than a blade, so the repeat has nothing to show. What varies from lawn to lawn is
  // the kind of grass, one of GRASS_KINDS, and that is chosen per polygon.
  const spec = GRASS_KINDS[Math.abs(variant) % GRASS_VARIANTS];
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  const seed = (variant + 1) * 991 + (kind === "park" ? 17 : 0);
  // Parks are kept a shade fuller than back yards.
  const light = spec.light + (kind === "park" ? 0.03 : 0);
  const image = ctx.createImageData(size, size);
  const data = image.data;
  const colour = new THREE.Color();
  let n = 0;
  for (let i = 0; i < size * size; i += 1) {
    n += 1;
    const r1 = random(seed + n * 1.7);
    const r2 = random(seed + n * 2.3);
    const r3 = random(seed + n * 3.9);
    let h;
    let sat;
    let lit;
    if (r1 < spec.brown) {
      // Soil, or straw: a warm brown, sometimes pale.
      h = (28 + r2 * 18) / 360; sat = 0.35 + r3 * 0.2; lit = 0.22 + r2 * 0.22;
    } else {
      h = (spec.hue + (r2 - 0.5) * 22) / 360; sat = spec.sat + (r3 - 0.5) * 0.24;
      lit = light + (r1 - 0.5) * 0.22;
    }
    hslToBytes(h, sat, lit, data, i * 4);
    data[i * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  // The blades: strokes of the kind's own length and thickness, dark to light so the field
  // has depth, leaning every way.
  const passes = [
    [0.18, 0.38, 0.9],
    [0.26, 0.30, 0.8],
    [0.42, 0.22, 0.6],
    [0.58, 0.10, 0.4],
  ];
  ctx.lineCap = "round";
  for (const [lightness, share, alpha] of passes) {
    const count = Math.round(spec.blades * share);
    for (let i = 0; i < count; i += 1) {
      n += 1;
      const x = random(seed + n * 3.1) * size;
      const y = random(seed + n * 5.7) * size;
      const angle = random(seed + n * 7.3) * Math.PI * 2;
      const l = spec.len * (0.6 + random(seed + n * 11.9) * 0.9);
      colour.setHSL((spec.hue + (random(seed + n * 4.4) - 0.5) * 20) / 360,
                    spec.sat + 0.1, lightness + (random(seed + n * 6.1) - 0.5) * 0.12, THREE.SRGBColorSpace);
      ctx.strokeStyle = `rgba(${Math.round(colour.r * 255)},${Math.round(colour.g * 255)},${Math.round(colour.b * 255)},${alpha})`;
      ctx.lineWidth = spec.width * (0.7 + random(seed + n * 2.2) * 0.6);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(angle) * l, y + Math.sin(angle) * l);
      ctx.stroke();
    }
  }
  // Tufts, where the kind has them: a knot of longer blades from one root.
  for (let t = 0; t < (spec.tufts || 0); t += 1) {
    n += 1;
    const x = random(seed + n * 3.3) * size;
    const y = random(seed + n * 5.1) * size;
    for (let b = 0; b < 9; b += 1) {
      n += 1;
      const angle = random(seed + n * 7.7) * Math.PI * 2;
      const l = spec.len * (1.2 + random(seed + n * 9.1));
      ctx.strokeStyle = `rgba(76,102,42,0.75)`;
      ctx.lineWidth = spec.width;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(angle) * l, y + Math.sin(angle) * l);
      ctx.stroke();
    }
  }
  // Leaves, where the kind has them: clover's round ones.
  for (let t = 0; t < (spec.leaves || 0); t += 1) {
    n += 1;
    ctx.fillStyle = random(seed + n * 2.9) < 0.5 ? "rgba(84,122,56,0.55)" : "rgba(118,150,78,0.45)";
    ctx.beginPath();
    ctx.arc(random(seed + n * 3.7) * size, random(seed + n * 5.3) * size, 0.9 + random(seed + n * 7.9) * 0.9, 0, Math.PI * 2);
    ctx.fill();
  }
  // The whole of it in the owner's grass (GRASS_LOOK, docs/191), as the strands that stand on it are. The change is
  // a straight mix of the three colours, so what it makes of each alone is enough: tables, for no wait as you walk.
  if (grassLibrary) {
    const done = ctx.getImageData(0, 0, size, size), px = done.data, [R, G, B] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((c) => grassLibrary.lookColour(c.map((v) => v + 1)));
    const none = grassLibrary.lookColour([1, 1, 1]), mix = [0, 1, 2].map((k) => [R, G, B].map((c) => c[k] - none[k]));
    const inLight = Float32Array.from({ length: 256 }, (_, v) => colour.setRGB(v / 255, 0, 0, THREE.SRGBColorSpace).r);
    const drawn = Uint8ClampedArray.from({ length: 4097 }, (_, v) => colour.setRGB(v / 4096, 0, 0, THREE.LinearSRGBColorSpace).convertLinearToSRGB().r * 255);
    const byte = (v) => drawn[v <= 0 ? 0 : v >= 1 ? 4096 : Math.round(v * 4096)];
    for (let i = 0; i < px.length; i += 4) {
      const r = inLight[px[i]], g = inLight[px[i + 1]], b = inLight[px[i + 2]];
      for (let k = 0; k < 3; k += 1) px[i + k] = byte(r * mix[k][0] + g * mix[k][1] + b * mix[k][2]);
    }
    ctx.putImageData(done, 0, 0);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  // The ground meshes carry their own UVs at one tile per eight metres, and the tile is left
  // at that: eight metres of lawn at a centimetre and a half a pixel, with nothing in it that
  // could be recognised from one repeat to the next.
  texture.repeat.set(1, 1);
  texture.anisotropy = 8;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.userData.shared = true;
  GRASS_TEXTURES.set(key, texture);
  SHARED_GRASS.set(key, texture);
  // (Near, the blades and thatch of Poly Haven's grass over it: NEAR_SURFACE "lawn", docs/86.)
  return NEAR_SURFACE.mark(texture, "lawn");
}

function grassVariantForRing(ring, count) {
  if (!ring || !ring.length || count <= 1) return 0;
  let sx = 0;
  let sy = 0;
  for (const point of ring) {
    sx += point[0] || 0;
    sy += point[1] || 0;
  }
  const seed = Math.abs(Math.sin(sx * 1289.17 + sy * 2371.31 + ring.length * 19.7));
  return Math.floor(seed * count) % count;
}

//: How small a ground-cover triangle that straddles a kerb line is cut before it is judged.
const RING_CLIP_M = 3.0;
//: A ground-cover ring is cut to the region's box, this far past it. The Presidio's park
//: polygon runs kilometres past the corridor; lifted onto the ground at its corners, the
//: corner inside the box on a hill and the corner outside on nothing, it was a green
//: triangle a kilometre long tilted seventy metres into the air over the apron.
const RING_BOX_MARGIN_M = 40.0;
function clipRingToBox(ring) {
  const b=typeof BUILD_WINDOW!=="undefined" && BUILD_WINDOW
    ? {west:BUILD_WINDOW.box[0],south:BUILD_WINDOW.box[1],east:BUILD_WINDOW.box[2],north:BUILD_WINDOW.box[3]} : bbox;
  const [bw, bs] = xy(b.west, b.south), [be, bn] = xy(b.east, b.north);
  const west = bw - RING_BOX_MARGIN_M, east = be + RING_BOX_MARGIN_M, south = bs - RING_BOX_MARGIN_M, north = bn + RING_BOX_MARGIN_M;
  let poly = ring.map(([lon, lat]) => xy(lon, lat));
  // Sutherland-Hodgman against each of the four edges.
  for (const [inside, cut] of [
    [(p) => p[0] >= west, (a, b) => { const t0 = (west - a[0]) / (b[0] - a[0]); return [west, a[1] + (b[1] - a[1]) * t0]; }],
    [(p) => p[0] <= east, (a, b) => { const t0 = (east - a[0]) / (b[0] - a[0]); return [east, a[1] + (b[1] - a[1]) * t0]; }],
    [(p) => p[1] >= south, (a, b) => { const t0 = (south - a[1]) / (b[1] - a[1]); return [a[0] + (b[0] - a[0]) * t0, south]; }],
    [(p) => p[1] <= north, (a, b) => { const t0 = (north - a[1]) / (b[1] - a[1]); return [a[0] + (b[0] - a[0]) * t0, north]; }],
  ]) {
    const out = [];
    for (let i = 0; i < poly.length; i += 1) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const ia = inside(a), ib = inside(b);
      if (ia) out.push(a);
      if (ia !== ib) out.push(cut(a, b));
    }
    poly = out;
    if (poly.length < 3) return null;
  }
  return poly.map(([x, y]) => lonLatFromXZ(x, -y));
}
// The source polygons for parks and parcels can overlap paved paths and mapped sport pitches.
// Elevation alone cannot establish precedence: the grass may bridge a steep 2 m terrain cell
// while the narrow path follows it. Keep hard surfaces out of grass triangulation altogether.
const HARD_GROUND_CELL_M = 16.0;
function hardGroundExclusion(ground) {
  const grid = new Map();
  const rows = [
    ...(ground.front_walks || []), ...(ground.plazas || []), ...(ground.service_yards || []),
    ...(DATA.ways||[]).filter(w=>w.kind==="parking_lot").map(w=>({p:w.points})),
    ...(ground.pitches || []).filter((p) => COURT_STYLE[p.s] && COURT_STYLE[p.s].surround !== null),
    // The pad between a block's courts is asphalt too, not grass showing between them.
    ...(ground.court_complexes || []).filter((c) => c.surface === "hard"),
    // Exclude the surface we actually draw, not only the source pitch: an oriented playing
    // rectangle (including its paint bleed) can extend beyond an irregular mapped outline.
    ...(!HEADSET ? hardCourtFootprints(ground) : []),
    // A playground's safety surface and a skatepark's concrete: no grass under them to show
    // through where the hill bulges between the surface's own vertices.
    ...((typeof PARK_EVIDENCE === "undefined" ? null : PARK_EVIDENCE)?.areas || []).filter((a) => (a.kind === "playground" && a.surface?.material !== "grass")
      || a.kind === "skatepark").map((a) => ({ p: a.p })),
  ];
  for (const row of rows) {
    const clipped = clipRingToBox(row.p);
    if (!clipped) continue;
    const ring = clipped.map(([lon, lat]) => xy(lon, lat));
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const [x, y] of ring) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    for (let ix = Math.floor(minX / HARD_GROUND_CELL_M);
         ix <= Math.floor(maxX / HARD_GROUND_CELL_M); ix += 1) {
      for (let iy = Math.floor(minY / HARD_GROUND_CELL_M);
           iy <= Math.floor(maxY / HARD_GROUND_CELL_M); iy += 1) {
        const key = `${ix}:${iy}`;
        let bucket = grid.get(key);
        if (!bucket) grid.set(key, bucket = []);
        bucket.push(ring);
      }
    }
  }
  return (x, z) => {
    if (pavementTopAt(x, z) !== undefined) return true;
    const bucket = grid.get(`${Math.floor(x / HARD_GROUND_CELL_M)}:${Math.floor(-z / HARD_GROUND_CELL_M)}`);
    return Boolean(bucket && bucket.some((ring) => pointInRing(x, -z, ring)));
  };
}

function hardCourtFootprints(ground) {
  return (ground.courts || []).flatMap(court => {
    const style = COURT_STYLE[court.s];
    if (!style || style.surround === null) return [];
    const paint = courtPainter(court, null), bleed = style.bleed ?? 1.2;
    const l = (court.l + bleed) / 2, w = (court.w + bleed) / 2;
    const p = [[-l,-w],[l,-w],[l,w],[-l,w],[-l,-w]].map(([a,b]) => {
      const [x,z] = paint.at(a,b); return lonLatFromXZ(x,z);
    });
    return [{p}];
  });
}

// A triangle can cover a narrow path entirely between its vertices, so vertex/centroid
// clipping alone cannot guarantee that grass stays off paving. Rasterize the same hard-surface
// footprint once at one metre and discard grass fragments there on the GPU. The CPU clip above
// still shapes its boundary, but does not need to subdivide whole parks to path-pixel scale.
function grassRasterRows(rings, west, south, width, height, step) {
  const rows = Array.from({ length: height }, () => []);
  for (const ring of rings) {
    const local = ring.map((p) => xy(...p));
    if (!local.length) continue;
    const x0 = Math.max(0, Math.floor((Math.min(...local.map((p) => p[0])) - west) / step) - 1);
    const x1 = Math.min(width, Math.ceil((Math.max(...local.map((p) => p[0])) - west) / step) + 1);
    const y0 = Math.max(0, Math.floor((Math.min(...local.map((p) => p[1])) - south) / step) - 1);
    const y1 = Math.min(height, Math.ceil((Math.max(...local.map((p) => p[1])) - south) / step) + 1);
    if (x1 <= x0) continue;
    for (let y = y0; y < y1; y += 1) rows[y].push([x0, x1]);
  }
  return rows.map((ranges) => {
    const merged = [];
    for (const range of ranges.sort((a, b) => a[0] - b[0])) {
      const last = merged[merged.length - 1];
      if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
      else merged.push(range.slice());
    }
    return merged;
  });
}

//: Async: a row at a time between frames -- the whole window in one go held a walking frame for
//: 0.2-0.4 s (2026-11-05).
async function grassHardMask(excludeAt, rings = null) {
  const b=typeof BUILD_WINDOW!=="undefined" && BUILD_WINDOW
    ? {west:BUILD_WINDOW.box[0],south:BUILD_WINDOW.box[1],east:BUILD_WINDOW.box[2],north:BUILD_WINDOW.box[3]} : bbox;
  const [bw, bs] = xy(b.west, b.south), [be, bn] = xy(b.east, b.north);
  // Three-quarter-metre cells retain the old two-channel mask's memory budget while
  // resolving narrow paths and stair-step edges more faithfully. One channel encodes
  // hard surface (0), park-only underlay (128), or grass (255).
  const step = 0.75;
  const west = bw - RING_BOX_MARGIN_M, south = bs - RING_BOX_MARGIN_M;
  const width = Math.ceil((be + RING_BOX_MARGIN_M - west) / step);
  const height = Math.ceil((bn + RING_BOX_MARGIN_M - south) / step);
  const east = west + width * step, north = south + height * step;
  const data = new Uint8Array(width * height).fill(255);
  // Test only conservative grass bounds. Roads and water miles outside any
  // grass mesh cannot contribute a fragment; querying them dominated startup.
  const rows = rings ? grassRasterRows(rings, west, south, width, height, step) : null;
  for (let iy = 0; iy < height; iy += 1) {
    await maybeYield();
    const y = south + (iy + 0.5) * step;
    for (const [first, end] of rows ? rows[iy] : [[0, width]]) for (let ix = first; ix < end; ix += 1) {
      const x = west + (ix + 0.5) * step, z = -y;
      const hard = excludeAt(x, z) || insideCarriageway(x, z, 0.15);
      data[iy * width + ix] = hard ? 0 : parkPavementAt(x, z) ? 128 : 255;
    }
  }
  const texture = new THREE.DataTexture(data, width, height, THREE.RedFormat);
  texture.magFilter = texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return { texture, west, east, south, north };
}

function maskedGrassMaterial(map, hardMask, roughness, park = false) {
  // GLSL ES does not implicitly divide floats by integer literals. Cell extents can be
  // exact metres (e.g. 3420), so force every injected coordinate to a float literal.
  const glslFloat = (value) => Number(value).toFixed(8);
  const material = new THREE.MeshStandardMaterial({
    map, color: 0xffffff, roughness, metalness: 0.0, side: THREE.DoubleSide, depthTest: false,
  });
  material.onBeforeCompile = (shader) => {
    // (The plain light first, or the sky's dome lights the lawn a second time: docs/183.)
    globalThis.__kerbsidePlainLight?.patch?.(shader, material);
    globalThis.__kerbsideProxyLight?.patch?.(shader, material);
    // (Its own hook, so the near photographs are laid here: the lawn's, docs/86.)
    const near = globalThis.__kerbsideNearSurface, kind = near?.kindOf(material);
    if (kind) near.patch(shader, kind);
    shader.uniforms.groundHardMask = { value: hardMask.texture };
    shader.vertexShader = shader.vertexShader.replace("#include <common>",
      "#include <common>\nvarying vec2 vGroundHardUv;");
    shader.vertexShader = shader.vertexShader.replace("#include <begin_vertex>",
      `#include <begin_vertex>\nvGroundHardUv = vec2((position.x - ${glslFloat(hardMask.west)}) / ${glslFloat(hardMask.east - hardMask.west)}, `
      + `(-position.z - ${glslFloat(hardMask.south)}) / ${glslFloat(hardMask.north - hardMask.south)});`);
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>",
      "#include <common>\nvarying vec2 vGroundHardUv;\nuniform sampler2D groundHardMask;");
    shader.fragmentShader = shader.fragmentShader.replace("#include <clipping_planes_fragment>",
      `#include <clipping_planes_fragment>\nif (texture2D(groundHardMask, vGroundHardUv).r < ${park ? "0.75" : "0.25"}) discard;`);
  };
  // These extents are baked into the shader above. A shared key reused the
  // previous window/city's UV transform with the new mask, exposing random patches.
  material.customProgramCacheKey = () => `ground-hard-mask-v5${globalThis.__kerbsidePlainLight?.on?.(material) ? "|plain-light" : ""}-${park ? "park" : "yard"}-${globalThis.__kerbsideNearSurface?.kindOf(material) || ""}-`
    + [hardMask.west,hardMask.east,hardMask.south,hardMask.north].map(glslFloat).join(":");
  return material;
}

//: ``slabs``: the ring is poured concrete (a forecourt, a plaza, a front path, the paving
//: fill on a lot), drawn with the sidewalk's own map. Its UVs then score the same three-foot
//: squares as the walk beside it (WALK_UV_M a repeat, SLAB_BLOCK squares), laid square to the
//: ring's longest side -- its frontage, so the joints run with the street -- and in the frontage
//: fill's own phase (module 16 quad), so the two meet joint to joint. In metres over 8 they were
//: two-metre squares square to the map instead: a second, larger pavement showing from under
//: the walk's three-foot squares.
function ringGeometry(rings, y, clipToRoad = true, excludeAt = null, slabs = false) {
  // One geometry for every ring handed in, triangulated by ear clipping through THREE.Shape.
  const positions = [];
  const uvs = [];
  const indices = [];
  for (const raw of rings) {
    const ring = clipRingToBox(raw);
    if (!ring) continue;
    const shape = new THREE.Shape();
    let started = false;
    for (const [lon, lat] of ring) {
      const [x, z] = xy(lon, lat);
      if (!started) { shape.moveTo(x, z); started = true; } else shape.lineTo(x, z);
    }
    if (!started) continue;
    // The squares' frame (in the shape's own x, y): along the ring's longest side.
    let fu = 1, fv = 0;
    if (slabs) {
      let best = 0;
      for (let i = 0; i < ring.length; i += 1) {
        const [ax, ay] = xy(...ring[i]), [bx, by] = xy(...ring[(i + 1) % ring.length]);
        const len = Math.hypot(bx - ax, by - ay);
        if (len > best) { best = len; fu = (bx - ax) / len; fv = (by - ay) / len; }
      }
    }
    const uvAt = slabs
      ? (x, yy) => [(x * fu + yy * fv) / WALK_UV_M, (yy * fu - x * fv) / WALK_UV_M]
      : (x, yy) => [x / 8, yy / 8];
    let geom;
    try {
      geom = new THREE.ShapeGeometry(shape);
    } catch (err) {
      continue;                        // a self-intersecting ring; skip it rather than throw
    }
    const base = positions.length / 3;
    const pos = geom.attributes.position;
    for (let i = 0; i < pos.count; i += 1) {
      // ShapeGeometry lays the shape in XY; this is a ground plane, so its y becomes -z.
      positions.push(pos.getX(i), y, -pos.getY(i));
      uvs.push(...uvAt(pos.getX(i), pos.getY(i)));
    }
    const index = geom.getIndex();
    if (clipToRoad) {
      // The backstop. Ground cover is laid from parcels and park polygons, and a parcel
      // boundary is surveyed to the property line rather than to the kerb -- so a thousand of
      // these rings reach into the carriageway, and 753 of them are front paths that draw with
      // the pavement texture. Drawn unclipped they are the concrete slabs in the middle of the
      // road. A triangle whose centre is on the carriageway is not laid.
      // The centre alone is not enough, and neither are the corners. A park is a handful of
      // very large triangles, and one of those can have its centre over a road that clips a
      // corner of the park while the park itself is nowhere near it; a parcel's triangle can
      // have every corner on dry land and still lie across the alley between them -- Grenard
      // Terrace was a lawn. So a triangle whose corners and centre do not all agree is cut along
      // its longest edge, and cut again, until its pieces are under RING_CLIP_M or agree; a
      // piece with its centre and two corners on the carriageway is not laid. Only the
      // triangles that straddle the kerb line are cut, so a park stays a handful of triangles.
      const px = (i) => pos.getX(i), py = (i) => pos.getY(i);
      const local = new Map();            // extra vertices made by the cuts, keyed by pair
      let extra = 0;
      const extraPos = [];
      const gx = (i) => i < pos.count ? px(i) : extraPos[(i - pos.count) * 2];
      const gy = (i) => i < pos.count ? py(i) : extraPos[(i - pos.count) * 2 + 1];
      // Keep road-edge clipping here. Sidewalks, paths and courts are removed
      // by the sub-metre grass shader mask; rejecting a whole boundary triangle
      // for one hard-surface corner left jagged bare patches in the lawn.
      const blockedAt = (x, y) => insideCarriageway(x, -y, 0.15);
      const blockedCache = new Map();
      const road = (i) => {
        if (!blockedCache.has(i)) blockedCache.set(i, blockedAt(gx(i), gy(i)));
        return blockedCache.get(i);
      };
      const cutAt = (a, b) => {
        const key = a < b ? `${a}:${b}` : `${b}:${a}`;
        let m = local.get(key);
        if (m !== undefined) return m;
        m = pos.count + extra;
        extra += 1;
        extraPos.push((gx(a) + gx(b)) / 2, (gy(a) + gy(b)) / 2);
        local.set(key, m);
        return m;
      };
      const kept = [];
      const stack = [];
      const count = index ? index.count : pos.count;
      for (let t = 0; t + 2 < count; t += 3) {
        stack.push(index ? index.getX(t) : t, index ? index.getX(t + 1) : t + 1, index ? index.getX(t + 2) : t + 2);
        while (stack.length) {
          const c = stack.pop(), b = stack.pop(), a = stack.pop();
          const ra = road(a), rb = road(b), rc = road(c);
          const centre = blockedAt((gx(a) + gx(b) + gx(c)) / 3, (gy(a) + gy(b) + gy(c)) / 3);
          const agree = ra === rb && rb === rc && rc === centre;
          const ab = Math.hypot(gx(a) - gx(b), gy(a) - gy(b));
          const bc = Math.hypot(gx(b) - gx(c), gy(b) - gy(c));
          const ca = Math.hypot(gx(c) - gx(a), gy(c) - gy(a));
          const longest = Math.max(ab, bc, ca);
          if (agree || longest < RING_CLIP_M) {
            // (Paving that straddles the edge is kept: recutGroundOffRoads trims it to a hand's
            // breadth. Dropped here, 3 m at a time, it left teeth of bare ground down an alley.)
            if (!(centre && (ra + rb + rc) >= (slabs ? 3 : 2))) kept.push(a, b, c);
            continue;
          }
          if (longest === ab) { const m = cutAt(a, b); stack.push(a, m, c, m, b, c); }
          else if (longest === bc) { const m = cutAt(b, c); stack.push(a, b, m, a, m, c); }
          else { const m = cutAt(c, a); stack.push(a, b, m, m, b, c); }
        }
      }
      for (let k = 0; k < extra; k += 1) {
        positions.push(extraPos[k * 2], y, -extraPos[k * 2 + 1]);
        uvs.push(...uvAt(extraPos[k * 2], extraPos[k * 2 + 1]));
      }
      for (let k = 0; k < kept.length; k += 1) indices.push(base + kept[k]);
    } else if (index) {
      for (let i = 0; i < index.count; i += 1) indices.push(base + index.getX(i));
    } else {
      // A non-indexed geometry lists its triangles as consecutive vertices. Only handling the
      // indexed case meant every ring contributed vertices and no faces, the merged geometry
      // came out with an empty index, and the whole thing returned null -- so the parks and
      // the gardens were built, found to be empty, and silently dropped. Which is why Moscone
      // and every yard were still black holes after the ground cover said it had filled them.
      for (let i = 0; i < pos.count; i += 1) indices.push(base + i);
    }
    geom.dispose();
  }
  if (!indices.length) return null;
  const merged = new THREE.BufferGeometry();
  merged.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  merged.setIndex(indices);
  merged.computeVertexNormals();
  return merged;
}

//: (For tools/dev/sidewalk_audit: the street sides as the frontage fill walks them, the
//: carriageways as the page tests them, and the tests themselves -- read after the page is built.)
window.kerbsideSidewalkHooks = () => {
  const segs = new Map();
  for (const bucket of carriagewayGrid.values()) for (const s of bucket) segs.set(`${s[0]},${s[1]},${s[2]},${s[3]},${s[4]}`, s);
  const wayInfo = (w) => (w ? { id: w.osm_id ?? null, name: w.name || null, kind: w.kind || null, service: w.service || null,
    junction: Boolean(w._junctionInternal), tunnel: typeof isTunnelWay === "function" ? Boolean(isTunnelWay(w)) : false,
    unmarked: typeof isUnmarkedService === "function" ? isUnmarkedService(w) : false, walk_m: w.walk_m || null, walk_sides: w.walk_sides ?? null,
    divided: typeof isDividedHalf === "function" ? Boolean(isDividedHalf(w)) : false, twin: w._twin === true } : null);
  const infos = new Map();
  const info = (w) => { if (!w) return null; if (!infos.has(w)) infos.set(w, wayInfo(w)); return infos.get(w); };
  return {
    segments: [...segs.values()].map((s) => ({ a: [s[0], s[1]], b: [s[2], s[3]], half: s[4], halfA: s[7], halfB: s[8], way: info(s[6]) })),
    sides: frontageSides.map((f) => ({ way: info(f.way), side: f.side, inner: f.inner, walk: f.walk, drawn: f.drawn !== false, round: Boolean(f.round),
      points: f.renderPoints.map(([lon, lat]) => { const [x, y] = xy(lon, lat); return [x, -y]; }) })),
    frontageStats, streetShapes: typeof streetShapeStats !== "undefined" ? streetShapeStats : null,
    insideCarriageway, insideJunctionBox, buildingAt, pavementTopAt, pavementSurfaceAt,
    insideStreetCarriageway: typeof insideStreetCarriageway === "function" ? insideStreetCarriageway : insideCarriageway,
    roadFillAreaAt: typeof roadFillAreaAt === "function" ? roadFillAreaAt : () => false,
    builtIslandAt: typeof kbBuiltIslandAt === "function" ? kbBuiltIslandAt : () => false,
    staleIslandAt: typeof kbStaleIslandAt === "function" ? kbStaleIslandAt : () => false,
    betweenRoads: typeof betweenRoads === "function" ? betweenRoads : () => false,
    lonLat: typeof lonLatFromXZ === "function" ? lonLatFromXZ : null,
    mappedWalkNear: typeof mappedWalkNear === "function" ? mappedWalkNear : () => false,
    layLog: typeof kerbsideLayLog !== "undefined" ? kerbsideLayLog : [],
    shapeCutsAt: (x, z) => (typeof STREET_SHAPE_CUTS !== "undefined" ? STREET_SHAPE_CUTS.get(Math.floor(x) * 1048576 + Math.floor(z)) || null : null),
    corners: sidewalkHookCorners(),
    // (The ground each vertex is lifted by, and the terrain's own, for the kerb audit's probes: docs/137b.)
    groundLiftAt: typeof groundLiftAt === "function" ? groundLiftAt : null,
    terrainHeightAt: typeof terrainHeightAt === "function" ? terrainHeightAt : null,
    // (The kerb let down on purpose -- each driveway's drop, module 19 -- for the kerb audit.)
    kerbDrops: typeof KERB_RULES !== "undefined" ? KERB_RULES.drops.map((d) => [d.x, d.z, d.ox, d.oz, d.half, d.depth]) : [],
    apronFlare: typeof APRON_FLARE_M === "number" ? APRON_FLARE_M : 0.35,
    // (Every way with a segment within r of (x, z): its plain fields, for a probe.)
    waysNear: (x, z, r = 3) => DATA.ways.filter((w) => w.points && w.points.some((p, i) => {
      if (!i) return false;
      const [ax, ay] = xy(w.points[i - 1][0], w.points[i - 1][1]), [bx, by] = xy(p[0], p[1]);
      return distanceToSegmentSquared(x, z, ax, -ay, bx, -by) < r * r;
    })).map((w) => Object.fromEntries(Object.entries(w).filter(([, v]) => v === null || typeof v !== "object"))),
    squareLog: typeof junctionSquareLog !== "undefined" ? junctionSquareLog : [],
    walkKerbFit: typeof walkKerbFitStats !== "undefined" ? { ...walkKerbFitStats, ms: Math.round(walkKerbFitStats.ms) } : null,
    cornerFit: typeof cornerFitStats !== "undefined" ? { ...cornerFitStats, ms: Math.round(cornerFitStats.ms) } : null,
    // (What the pavement guard, pavementRunsOutsideCarriageway, asks of a walk's middle at (x, z).)
    walkGuardAt: (x, z, width = 3) => ({ street: insideStreetCarriageway(x, z, 0.3), box: insideJunctionBox(x, z),
      surrounded: typeof pavementSurroundedByStreet === "function" ? pavementSurroundedByStreet(x, z, width) : null }),
    root: groups.streets.parent,
  };
};

//: (The street corners for the sidewalk audit: every wedge between two neighbouring legs of a
//: junction turned 20 to 160 degrees -- where their kerb lines meet, or the node where they do not
//: meet in front of it -- with whether a square corner piece was decided and laid there.)
function sidewalkHookCorners() {
  const out = { kerbs: [] };
  if (typeof cornerLegs === "undefined" || typeof cornerLegsAt !== "function" || typeof cornerFrame !== "function") return out;
  const done = new Set();
  for (const leg of cornerLegs) {
    if (leg.way._junctionInternal) continue;
    for (const side of [1, -1]) {
      let B = null, best = Infinity;
      for (const other of cornerLegsAt(leg)) {
        if (other === leg || other.way._junctionInternal) continue;
        let turn = other.bearing - leg.bearing;
        turn = ((turn % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
        if (side < 0) turn = (2 * Math.PI - turn) % (2 * Math.PI);
        if (turn > 1e-6 && turn < best) { best = turn; B = other; }
      }
      const deg = best * 180 / Math.PI;
      if (!B || deg < 20 || deg > 160) continue;
      const key = `${leg.id}:${side}`, pair = `${B.id}:${-side}`;
      if (done.has(key) || done.has(pair)) continue;
      done.add(key); done.add(pair);
      try {
        const frame = cornerFrame(leg, B, side);
        let x = leg.nx, y = leg.ny;
        if (frame) {
          const [tK, uK] = frame.meet(legInner(leg, side), legInner(B, -side));
          if (tK > 0 && uK > 0 && tK < 40 && uK < 40) [x, y] = frame.alongA(tK, legInner(leg, side));
        }
        const cut = typeof pavementCornerCuts !== "undefined" ? pavementCornerCuts.get(key) : null;
        const piece = typeof pavementCornerPieces !== "undefined" && (pavementCornerPieces.has(key) || pavementCornerPieces.has(pair));
        out.kerbs.push({ x, z: -y, deg: Math.round(deg), valid: Boolean(cut && cut.valid), laid: piece, a: leg.way.name || leg.way.kind || null, b: B.way.name || B.way.kind || null });
      } catch { /* a corner with no frame: none */ }
    }
  }
  return out;
}
