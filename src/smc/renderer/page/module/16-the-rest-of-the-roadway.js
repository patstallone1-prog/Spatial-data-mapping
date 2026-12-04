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

//: The islands the aerial photographs decided (scripts/build_ortho_islands.py), as x/z rings:
//: the survey's ring where the photograph saw it raised, the photograph's own outline where the
//: survey left only pieces, and a ring the survey closed that the photograph could not see. Where
//: there are such islands, they are the region's islands: the fill no longer strings ragged
//: strips between fragments of kerb.
const ISLAND_RINGS = ORTHO_ISLANDS?.schema === "kerbside.islands/1" ? (ORTHO_ISLANDS.islands || [])
  // (And those confirmed from a photograph: module 15 CONFIRMED_SURVEY_ISLAND_LINES.)
  .filter((island) => (typeof surveyedIslandKept === "function" ? surveyedIslandKept(island)
    : island.basis !== "survey_unconfirmed" || island.closed_in_survey))
  .map((island) => {
    const ring = island.p.map(([lon, lat]) => { const [x, y] = xy(lon, lat); return [x, -y]; });
    // (Confirmed from a photograph by the owner: laid whole, over whatever roadway the street
    // centre lines put there -- islandRingOffRoadway.)
    if (typeof CONFIRMED_SURVEY_ISLAND_LINES !== "undefined" && (island.lines || []).some((id) => CONFIRMED_SURVEY_ISLAND_LINES.has(id))) ring.confirmed = true;
    return ring;
  })
  .filter((ring) => ring.length >= 4) : null;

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
                        island: !ISLAND_RINGS && width >= ROAD_FILL_ISLAND_MIN_M && kerbed(t0) && kerbed(t1), line: null };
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
              const opposing = onewaySign(left.source) !== 0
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
  for (const [color, list, y] of [[0xd8a92e, lines.yellow, 0.02], [0xdfe3e0, lines.white, 0.015]]) {
    if (!list.length) continue;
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
  return counts;
}
if (performance.now() - lastYieldAt > sliceBudget()) await yieldFrame();   // between whole steps too (a hop's longest task)
const roadwayFilled = fillRoadwayToKerbs();

//: An island ring ([x, z] points) as far as it is off the roadway this page draws -- the
//: carriageways the traffic drives and the junction boxes. The survey and the photograph put an
//: island where the kerbs are; the page's streets come from OpenStreetMap, and where the two
//: disagree the island lay across lanes the cars drove through: Fillmore's centre median ran its
//: nose (and a 7 m² refuge beside it) into the page's Chestnut and Fillmore crossroads, white
//: concrete across the lanes at the bus stop, and a 27 cm "island" 119 m long lay down the middle
//: of a lane near Lombard (2026-11-21). An island mostly on the roadway (ISLAND_ROAD_MAX of its
//: area) is not drawn; one partly on it loses the part that is (its outline densified to
//: ISLAND_TRIM_STEP_M and the points on the roadway dropped). Null where less than
//: ISLAND_TRIM_MIN_M2 is left.
const ISLAND_TRIM_STEP_M = 0.5, ISLAND_TRIM_MIN_M2 = 1.0, ISLAND_ROAD_MAX = 0.35;
const islandStats = { kept: 0, trimmed: 0, dropped: 0, medians: 0 };
//: Where a drawn crossing ends on an island, the island is kept under it: its ramps' yellow paint
//: stood on the bare road beside a refuge trimmed back out of the junction box (2026-11-25, Bay and
//: Fillmore). Within ISLAND_LANDING_M of a crossing's end and its half-width across.
const ISLAND_LANDING_M = 2.0;
function islandCrossingLanding(x, z) {
  if (typeof crossingDrawGrid === "undefined") return false;
  const cell = typeof CROSSING_DEDUPE_CELL_M === "number" ? CROSSING_DEDUPE_CELL_M : 4;
  const cx = Math.floor(x / cell), cz = Math.floor(z / cell), reach = Math.ceil(30 / cell);
  for (let dx = -reach; dx <= reach; dx += 1) for (let dz = -reach; dz <= reach; dz += 1) {
    for (const p of crossingDrawGrid.get(`${cx + dx}:${cz + dz}`) || []) {
      const ux = Math.cos(p.bearing), uz = Math.sin(p.bearing), half = (p.length || 0) / 2;
      const a = (x - p.x) * ux + (z - p.z) * uz, c = Math.abs(-(x - p.x) * uz + (z - p.z) * ux);
      if (c <= (p.width || 3.7) / 2 + 0.5 && Math.abs(Math.abs(a) - half) <= ISLAND_LANDING_M) return true;
    }
  }
  return false;
}
function islandRingOffRoadway(ring, plan = null) {
  const onRoad = (x, z) => (insideCarriageway(x, z, 0) || insideJunctionBox(x, z)) && !islandCrossingLanding(x, z);
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  let inside = 0, road = 0;
  for (let x = x0 + 0.25; x < x1; x += 0.5) for (let z = z0 + 0.25; z < z1; z += 0.5) {
    if (!pointInRing(x, z, ring)) continue;
    inside += 1;
    if (onRoad(x, z)) road += 1;
  }
  // An island the owner has confirmed is there whole, whatever roadway the page's streets lay over
  // it (the triangle at Fillmore, Cervantes and Bay was mostly "on the roadway" and dropped to a
  // stub: 2026-12-03).
  if (!road || ring.confirmed) { islandStats.kept += 1; if (ring.confirmed) islandStats.confirmed = (islandStats.confirmed || 0) + 1; if (plan) { plan.push({ ring, out: null }); return null; } return ring; }
  // A median: long and narrow down the street it divides. The page's carriageway is laid from the
  // street's centre line and covers it, but it is the street's own island, its sections either
  // side of each crossing one line of kerb (2026-11-25: Fillmore's, between Chestnut and Bay, was
  // dropped and left only its crossings' yellow paint and a trimmed piece, unconnected). It is
  // cut back out of the junction box only, where cars turn across it.
  const along = islandMedianAxis(ring);
  if (along) {
    // A divider (medianKind: too thin to wait on, or long and thin, with no bus stop) ends short
    // of each crosswalk, its noses rounded, and the crosswalk crosses the street there; a refuge
    // keeps the ground under the crossing's ends, as before.
    const kind = countMedianKind(medianKind({ width: along.W, length: along.L, busStop: busStopOnMedian(along.cx, along.cz) }));
    if (kind.kind === "divider") return dividerPieces(ring, along);
    const box = (x, z) => insideJunctionBox(x, z) && !islandCrossingLanding(x, z);
    if (plan) { plan.push({ ring, out: box, stat: "medians" }); return null; }
    return islandOutOf(ring, box, "medians");
  }
  if (road > inside * ISLAND_ROAD_MAX) { islandStats.dropped += 1; return null; }
  // (With a ``plan``: not cut here, point by point, but noted with what is cut from it, and laid
  // with its neighbours as one shape -- joinIslandShapes.)
  if (plan) { plan.push({ ring, out: onRoad, stat: "trimmed" }); return null; }
  return islandOutOf(ring, onRoad, "trimmed");
}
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
//: ``ring`` with what lies where ``out(x, z)`` cut away (densified, then the points kept), or null
//: for a sliver; counted under ``stat`` when anything was cut.
function islandOutOf(ring, out, stat) {
  const dense = [];
  for (let i = 0; i < ring.length; i += 1) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / ISLAND_TRIM_STEP_M));
    for (let k = 0; k < n; k += 1) dense.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]);
  }
  const kept = dense.filter(([x, z]) => !out(x, z));
  if (kept.length === dense.length) { islandStats[stat === "medians" ? "medians" : "kept"] += 1; return ring; }
  let area = 0;
  for (let i = 0; i < kept.length; i += 1) {
    const [ax, az] = kept[i], [bx, bz] = kept[(i + 1) % kept.length];
    area += ax * bz - bx * az;
  }
  if (kept.length < 3 || Math.abs(area) / 2 < ISLAND_TRIM_MIN_M2) { islandStats.dropped += 1; return null; }
  islandStats[stat] += 1;
  return kept;
}
//: An island's outline tidied before it is raised (tidyIslandRing). The rings come from the
//: survey, from the aerial photographs' traced outlines (a staircase of 0.25-0.5 m pixel steps),
//: from trimming off the roadway (kept points of a 0.5 m densified edge) and from dividerPieces (a
//: pair of points every 0.25 m down each side): drawn as given, their edges were a sawtooth, their
//: tips a bunch of slivers. Each is simplified within ISLAND_TIDY.tol_m of where it was:
//: - a side is at least ``side_min_m`` long, except round a curve: a short side between two
//:   vertices that turn the same way, each by less than ``curve_turn_max_deg``, is part of an
//:   arc (a divider's rounded nose, an island's radius) and is kept down to ``curve_side_min_m``;
//: - a short side elsewhere is closed up to where its two neighbours meet (a sharp end becomes
//:   one clean point, a triangle's tip), or to its middle if they meet far off;
//: - at most ``sides_base`` sides, plus one for every ``curve_deg_per_side`` degrees an island's
//:   arcs turn through, up to ``sides_max``: the least of its corners go first (the smallest
//:   triangle each makes with its neighbours);
//: - and the result is used only if it is a simple ring and its area is within ``area_change``
//:   of the original's; otherwise the original.
const ISLAND_TIDY = {
  // (?islands=raw: as given, for comparing.)
  on: !/[?&]islands=raw\b/.test(globalThis.location?.search || ""),
  tol_m: 0.2, tol_of_width: 0.15, side_min_m: 0.6, curve_side_min_m: 0.08, curve_turn_max_deg: 40, curve_run_min_deg: 30, arc_sagitta_m: 0.04, arc_side_max_m: 1.5,
  meet_max_m: 0.6, sides_base: 10, curve_deg_per_side: 12, sides_max: 64, area_change: 0.15,
  side_of_size: 0.12, drop_area_max_m2: 0.6, drop_area_share: 0.01,
  smooth_m: 3.0, dense_side_m: 0.5, dense_smooth_m: 1.2, jog_deg: 15, jogs_min: 14, strip_long: 3, strip_step_m: 0.5, strip_median_m: 6, strip_mean_m: 3.0, strip_area_gain: 0.15, strip_min_m: 12, corner_deg: 50, corner_leg_m: 1.2, corner_tol_m: 0.35, step_m: 0.25,
};
function islandRingArea(r) {
  let a = 0;
  for (let i = 0; i < r.length; i += 1) { const [x0, z0] = r[i], [x1, z1] = r[(i + 1) % r.length]; a += x0 * z1 - x1 * z0; }
  return a / 2;
}
function islandRingSimple(r) {
  const n = r.length;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  for (let i = 0; i < n; i += 1) for (let j = i + 2; j < n; j += 1) {
    if (i === 0 && j === n - 1) continue;
    const a = r[i], b = r[(i + 1) % n], c = r[j], d = r[(j + 1) % n];
    const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
    if (((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0)) && d1 && d2 && d3 && d4) return false;
  }
  return true;
}
//: Douglas and Peucker's simplification of a closed ring, within ``tol``.
function islandRingDP(r, tol) {
  const n = r.length;
  if (n < 5) return r.slice();
  // Split at the vertex furthest from the first, so both halves are open polylines.
  let far = 0, fd = -1;
  for (let i = 1; i < n; i += 1) { const d = Math.hypot(r[i][0] - r[0][0], r[i][1] - r[0][1]); if (d > fd) { fd = d; far = i; } }
  const keep = new Uint8Array(n); keep[0] = keep[far] = 1;
  const stack = [[0, far], [far, n]];
  while (stack.length) {
    const [i, j] = stack.pop();
    const a = r[i], b = r[j % n], dx = b[0] - a[0], dz = b[1] - a[1], ll = dx * dx + dz * dz;
    let worst = -1, wd = tol;
    for (let k = i + 1; k < j; k += 1) {
      const p = r[k], t = ll ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / ll)) : 0;
      const d = Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t);
      if (d > wd) { wd = d; worst = k; }
    }
    if (worst >= 0) { keep[worst] = 1; stack.push([i, worst], [worst, j]); }
  }
  return r.filter((_, i) => keep[i]);
}
//: The turn at each vertex (radians, + left), for a ring.
function islandRingTurns(r) {
  const n = r.length;
  return r.map((b, i) => {
    const a = r[(i + n - 1) % n], c = r[(i + 1) % n];
    return Math.atan2((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]));
  });
}
//: Which vertices lie on an arc: runs of vertices turning the same way, each by less than the
//: limit, through at least ``curve_run_min_deg`` in all. With the arcs' total turn.
function islandRingArcs(r, T = ISLAND_TIDY) {
  const n = r.length, turns = islandRingTurns(r), lim = T.curve_turn_max_deg * Math.PI / 180;
  const arc = new Uint8Array(n);
  // (An arc is of short sides: a vertex between a long straight side and the next is not on one.)
  const side = r.map((p, i) => Math.hypot(r[(i + 1) % n][0] - p[0], r[(i + 1) % n][1] - p[1]));
  const small = turns.map((t, i) => Math.abs(t) > 0.02 && Math.abs(t) < lim && side[i] <= T.arc_side_max_m && side[(i + n - 1) % n] <= T.arc_side_max_m);
  let total = 0;
  for (let i = 0; i < n; i += 1) {
    if (!small[i] || (small[(i + n - 1) % n] && Math.sign(turns[(i + n - 1) % n]) === Math.sign(turns[i]))) continue;
    // A run starts here.
    let j = i, sum = 0, len = 0;
    while (small[j % n] && Math.sign(turns[j % n]) === Math.sign(turns[i]) && len < n) { sum += Math.abs(turns[j % n]); j += 1; len += 1; }
    // (And it bows: a centimetre's wobble down a straight side turns as much, but is no arc.)
    const a = r[(i + n - 1) % n], b = r[j % n], dx = b[0] - a[0], dz = b[1] - a[1], ll = Math.hypot(dx, dz) || 1;
    let bow = 0;
    for (let k = i; k < j; k += 1) { const p = r[k % n]; bow = Math.max(bow, Math.abs((p[0] - a[0]) * dz - (p[1] - a[1]) * dx) / ll); }
    if (sum * 180 / Math.PI >= T.curve_run_min_deg && len >= 3 && bow >= T.arc_sagitta_m) { for (let k = i; k < j; k += 1) arc[k % n] = 1; total += sum; }
  }
  // (A ring all of one arc -- a circle -- has no start: every vertex is on it.)
  if (!arc.some(Boolean) && small.every(Boolean) && turns.every((t) => Math.sign(t) === Math.sign(turns[0]))) { arc.fill(1); total = turns.reduce((s, t) => s + Math.abs(t), 0); }
  return { arc, total };
}
//: The outline's steps smoothed out (a traced photograph's pixel staircase, a trim's notches),
//: its true corners and arcs kept: each point moved to the mean of the outline within
//: ``smooth_m`` of it along the edge, the mean taken no further than the next kept point. A true
//: corner turns ``corner_deg`` or more between two sides ``corner_leg_m`` long, as the outline
//: is within ``corner_tol_m`` (so a pixel step is no corner).
//: How ragged an outline is: how often its turns (those of ``jog_deg`` or more) change hands.
//: A drawn island turns one way round, with a reverse at each notch (an L: 2, a zigzag median:
//: 10); a photograph's traced staircase reverses at every step (18 to 100 in the Marina).
function islandRingJogs(r, T = ISLAND_TIDY) {
  const lim = T.jog_deg * Math.PI / 180, t = islandRingTurns(r).filter((x) => Math.abs(x) >= lim);
  let flips = 0;
  for (let i = 0; i < t.length; i += 1) if (Math.sign(t[i]) !== Math.sign(t[(i + 1) % t.length])) flips += 1;
  return flips;
}
function islandRingSmooth(r, T = ISLAND_TIDY) {
  const n = r.length;
  const pin = new Uint8Array(n);
  const { arc } = islandRingArcs(r, T);
  for (let i = 0; i < n; i += 1) if (arc[i]) pin[i] = 1;
  const coarse = islandRingDP(r, T.corner_tol_m), cn = coarse.length, at = new Map(r.map((p, i) => [p, i]));
  for (let k = 0; k < cn; k += 1) {
    const a = coarse[(k + cn - 1) % cn], b = coarse[k], c = coarse[(k + 1) % cn];
    const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const t = Math.abs(Math.atan2((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])));
    if (t * 180 / Math.PI >= T.corner_deg && Math.min(l1, l2) >= T.corner_leg_m) pin[at.get(b)] = 1;
  }
  // Densified, each point knowing whether it is kept.
  const pts = [], kept = [];
  for (let i = 0; i < n; i += 1) {
    const a = r[i], b = r[(i + 1) % n], m = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / T.step_m));
    for (let k = 0; k < m; k += 1) { pts.push([a[0] + (b[0] - a[0]) * k / m, a[1] + (b[1] - a[1]) * k / m]); kept.push(k === 0 && pin[i] ? 2 : k === 0 && pin[(i + n - 1) % n] && arc[i] ? 2 : 0); }
  }
  // (Points along an arc's own sides are the arc: kept.)
  for (let i = 0, j = 0; i < n; i += 1) {
    const a = r[i], b = r[(i + 1) % n], m = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / T.step_m));
    if (arc[i] && arc[(i + 1) % n]) for (let k = 0; k < m; k += 1) kept[j + k] = Math.max(kept[j + k], 1);
    j += m;
  }
  const N = pts.length, half = Math.max(1, Math.round(T.smooth_m / 2 / T.step_m));
  if (!kept.some(Boolean) && N < 2 * half + 2) return r;
  const out = pts.map((p, i) => {
    if (kept[i]) return p;
    let sx = p[0], sz = p[1], sw = 1;
    for (const dir of [1, -1]) for (let k = 1; k <= half; k += 1) {
      const j = (i + dir * k + N) % N;
      if (kept[j] === 2) break;
      const w = 1 - k / (half + 1);
      sx += pts[j][0] * w; sz += pts[j][1] * w; sw += w;
    }
    return [sx / sw, sz / sw];
  });
  return out;
}
//: A ragged outline that is a strip -- ``strip_long`` times as long as it is wide down its own
//: axis, one span across it at every station -- rebuilt as one: its two edges read across every
//: ``strip_step_m``, each the running mean of the middle half of ``strip_median_m`` of edge (a notch in the traced
//: photograph -- a car, a tree's shadow -- is not the island's), then a ``strip_mean_m`` mean, so
//: each side is one continuous edge. Null where it is not a strip.
function islandStripRing(r, T = ISLAND_TIDY) {
  const n = r.length;
  let cx = 0, cz = 0, w = 0;
  for (let i = 0; i < n; i += 1) {
    const a = r[i], b = r[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    cx += (a[0] + b[0]) / 2 * l; cz += (a[1] + b[1]) / 2 * l; w += l;
  }
  cx /= w; cz /= w;
  let sxx = 0, sxz = 0, szz = 0;
  for (let i = 0; i < n; i += 1) {
    const a = r[i], b = r[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]), x = (a[0] + b[0]) / 2 - cx, z = (a[1] + b[1]) / 2 - cz;
    sxx += x * x * l; sxz += x * z * l; szz += z * z * l;
  }
  const th = Math.atan2(2 * sxz, sxx - szz) / 2, ux = Math.cos(th), uz = Math.sin(th), vx = -uz, vz = ux;
  const A = r.map(([x, z]) => [(x - cx) * ux + (z - cz) * uz, (x - cx) * vx + (z - cz) * vz]);
  let a0 = Infinity, a1 = -Infinity, c0 = Infinity, c1 = -Infinity;
  for (const [a, c] of A) { a0 = Math.min(a0, a); a1 = Math.max(a1, a); c0 = Math.min(c0, c); c1 = Math.max(c1, c); }
  const across = (a) => {
    const hits = [];
    for (let i = 0; i < n; i += 1) {
      const [p0, q0] = A[i], [p1, q1] = A[(i + 1) % n];
      if ((p0 - a) * (p1 - a) > 0 || p0 === p1) continue;
      hits.push(q0 + (q1 - q0) * (a - p0) / (p1 - p0));
    }
    // (A notch cuts the station four times: its outermost two are the island's sides.)
    return hits.length >= 2 ? [Math.min(...hits), Math.max(...hits)] : null;
  };
  const st = [];
  for (let a = a0 + T.strip_step_m / 2; a < a1; a += T.strip_step_m) { const c = across(a); if (!c) return null; st.push({ a, lo: c[0], hi: c[1] }); }
  if (st.length < 4) return null;
  const width = st.map((s) => s.hi - s.lo).sort((x, y) => x - y)[st.length >> 1];
  if (a1 - a0 < T.strip_long * width || a1 - a0 < T.strip_min_m) return null;
  const run = (vals, half, f) => vals.map((_, i) => f(vals.slice(Math.max(0, i - half), i + half + 1)));
  // (The middle half's mean: a notch here and there is out of it; a side stepping in and out
  // evenly is read down its middle.)
  const mean = (v) => v.reduce((s, x) => s + x, 0) / v.length;
  const med = (v) => { const o = v.slice().sort((x, y) => x - y), q = Math.floor(o.length / 4); return mean(o.slice(q, o.length - q)); };
  const hm = Math.max(1, Math.round(T.strip_median_m / 2 / T.strip_step_m)), hn = Math.max(1, Math.round(T.strip_mean_m / 2 / T.strip_step_m));
  const lo = run(run(st.map((s) => s.lo), hm, med), hn, mean), hi = run(run(st.map((s) => s.hi), hm, med), hn, mean);
  const at = (a, c) => [cx + ux * a + vx * c, cz + uz * a + vz * c];
  const left = st.map((s, i) => at(s.a, hi[i])), right = st.map((s, i) => at(s.a, lo[i]));
  // Its two ends square across where the outline's were (a narrow end closes to a point by the
  // short-side rule, as any).
  const m = lo.length - 1;
  const strip = [at(a0, lo[0]), ...right, at(a1, lo[m]), at(a1, hi[m]), ...left.reverse(), at(a0, hi[0])];
  // (Not a strip after all -- a bend, filled across -- if it is much more than the outline was.)
  const was = Math.abs(islandRingArea(r)), now = Math.abs(islandRingArea(strip));
  return now <= was * (1 + T.strip_area_gain) && now >= was * (1 - T.strip_area_gain) ? strip : null;
}
function tidyIslandRing(ring, T = ISLAND_TIDY) {
  if (!ring || ring.length < 4) return ring;
  let r = [];
  for (const p of ring) if (!r.length || Math.hypot(p[0] - r[r.length - 1][0], p[1] - r[r.length - 1][1]) > 0.01) r.push([p[0], p[1]]);
  if (r.length > 1 && Math.hypot(r[0][0] - r[r.length - 1][0], r[0][1] - r[r.length - 1][1]) <= 0.01) r.pop();
  if (r.length < 4) return ring;
  const area0 = Math.abs(islandRingArea(r));
  let perim = 0;
  for (let i = 0; i < r.length; i += 1) perim += Math.hypot(r[(i + 1) % r.length][0] - r[i][0], r[(i + 1) % r.length][1] - r[i][1]);
  // A small island's sides may be shorter: at most ``side_of_size`` of its size (the square root of
  // its area), so a two-metre refuge keeps its shape.
  const sideMin = Math.min(T.side_min_m, T.side_of_size * Math.sqrt(area0));
  // And a narrow one is held closer: within ``tol_of_width`` of its width (twice its area over
  // its perimeter), so a metre-wide median keeps its metre.
  T = { ...T, tol_m: Math.min(T.tol_m, Math.max(0.04, T.tol_of_width * 2 * area0 / perim)) };
  // Arcs (on the outline as given) keep their own vertices: Douglas and Peucker would flatten a
  // small radius to a chord.
  const arcs0 = islandRingArcs(r, T), key = (p) => `${p[0]},${p[1]}`;
  const onArc = new Set(r.filter((_, i) => arcs0.arc[i]).map(key));
  // (Smoothed only where it steps: a surveyed or drawn outline's corners are its own.)
  const ragged = islandRingJogs(r, T) >= T.jogs_min;
  // (A dense trace -- a point every few centimetres, each a little off -- is smoothed lightly,
  // so its sides run down the middle of its noise and not between its outermost points.)
  const sides0 = r.map((p, i) => Math.hypot(r[(i + 1) % r.length][0] - p[0], r[(i + 1) % r.length][1] - p[1])).sort((x, y) => x - y);
  const dense = sides0[sides0.length >> 1] < T.dense_side_m;
  const sm = ragged ? (islandStripRing(r, T) || islandRingSmooth(r, T)) : dense ? islandRingSmooth(r, { ...T, smooth_m: T.dense_smooth_m }) : r;
  const kept = new Set(islandRingDP(sm, T.tol_m));
  let at = sm.map((p, i) => i).filter((i) => kept.has(sm[i]) || onArc.has(key(sm[i])));
  // A vertex left on a straight side goes, where every point of the outline between its two
  // neighbours is within ``tol_m`` of the side that joins them (Douglas and Peucker keep one
  // there when the whole side lay off their first chord).
  const within = (i0, i1) => {
    const a = sm[i0], b = sm[i1], dx = b[0] - a[0], dz = b[1] - a[1], ll = dx * dx + dz * dz;
    for (let k = (i0 + 1) % sm.length; k !== i1; k = (k + 1) % sm.length) {
      const p = sm[k], t = ll ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / ll)) : 0;
      if (Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t) > T.tol_m) return false;
    }
    return true;
  };
  for (let changed = true; changed && at.length > 4;) {
    changed = false;
    for (let k = 0; k < at.length && at.length > 4; k += 1) {
      if (onArc.has(key(sm[at[k]]))) continue;
      if (within(at[(k + at.length - 1) % at.length], at[(k + 1) % at.length])) { at.splice(k, 1); changed = true; k -= 1; }
    }
  }
  r = at.map((i) => sm[i]);
  // Short sides, closed up.
  for (let pass = 0; pass < 200 && r.length > 3; pass += 1) {
    const { arc } = islandRingArcs(r, T), n = r.length;
    let worst = -1, wl = Infinity;
    for (let i = 0; i < n; i += 1) {
      const b = r[(i + 1) % n], len = Math.hypot(b[0] - r[i][0], b[1] - r[i][1]);
      // (A side to or from an arc's vertex is the arc's: its first and last sides are short too.)
      const min = arc[i] || arc[(i + 1) % n] ? T.curve_side_min_m : sideMin;
      if (len < min && len < wl) { wl = len; worst = i; }
    }
    if (worst < 0) break;
    const i = worst, a = r[(i + n - 1) % n], p = r[i], q = r[(i + 1) % n], b = r[(i + 2) % n];
    // Where the sides either side meet, if they meet near.
    const d1 = [p[0] - a[0], p[1] - a[1]], d2 = [q[0] - b[0], q[1] - b[1]], den = d1[0] * d2[1] - d1[1] * d2[0];
    const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    let at = mid;
    if (Math.abs(den) > 1e-9) {
      // On a's side through p at t (1 is p), on b's through q at u (1 is q): they meet past both.
      const t = ((b[0] - a[0]) * d2[1] - (b[1] - a[1]) * d2[0]) / den;
      const u = ((b[0] - a[0]) * d1[1] - (b[1] - a[1]) * d1[0]) / den;
      const m = [a[0] + d1[0] * t, a[1] + d1[1] * t];
      if (t >= 1 && u >= 1 && Math.hypot(m[0] - mid[0], m[1] - mid[1]) <= T.meet_max_m) at = m;
    }
    // (The short side's two ends become the one point.)
    r[i] = at; r.splice((i + 1) % n, 1);
  }
  // The number of sides, by the arcs it has.
  const { total } = islandRingArcs(r, T);
  const most = Math.min(T.sides_max, T.sides_base + Math.ceil(total * 180 / Math.PI / T.curve_deg_per_side));
  // (Only corners that cost little: one whose triangle with its neighbours is under
  // ``drop_area_max_m2``, and whose going leaves the ring simple. An island that needs more sides
  // than the limit to keep its shape keeps them.)
  while (r.length > Math.max(3, most)) {
    const order = r.map((b, i) => {
      const a = r[(i + r.length - 1) % r.length], c = r[(i + 1) % r.length];
      return [Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2, i];
    }).sort((x, y) => x[0] - y[0]);
    let dropped = false;
    for (const [area, i] of order) {
      if (area > Math.min(T.drop_area_max_m2, T.drop_area_share * area0)) break;
      const next = r.filter((_, k) => k !== i);
      if (islandRingSimple(next)) { r = next; dropped = true; break; }
    }
    if (!dropped) break;
  }
  if (r.length < 3 || !islandRingSimple(r)) return ring;
  const area1 = Math.abs(islandRingArea(r));
  // (Its area kept: within ``area_change`` of it, or what moving the outline ``tol_m`` would make.)
  if (Math.abs(area1 - area0) > Math.max(T.area_change * area0, T.tol_m * perim * 0.5)) return ring;
  return r;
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
function addClosedOfficialIslandSurfaces() {
  let laid = 0;
  // (A divider comes back as its pieces, each with its noses: dividerPieces.)
  const surveyed = (ISLAND_RINGS || (OFFICIAL_GEOMETRY.curb_lines || []).map(closedOfficialIslandRing)).filter(Boolean);
  // (A refuge and a junction island are noted on ``plan`` with what is cut from them, and laid
  // below as one shape with their neighbours: joinIslandShapes.)
  const plan = [];
  const rings = surveyed
    .flatMap((ring) => { const r = islandRingOffRoadway(ring, plan); return !r ? [] : !r.length ? [] : Array.isArray(r[0][0]) ? r : [r]; });
  // The mapped traffic islands (module 15): the same islands as the survey's, or ones it has not.
  if (typeof DIVIDER_ISLAND_RINGS !== "undefined") for (const ring of DIVIDER_ISLAND_RINGS) plan.push({ ring, out: null, rough: true });
  // A crossing's pad left on the bare road by an island cut from under it: the islands beside it
  // are joined out to it.
  if (typeof tactileWarningPads !== "undefined") for (const c of tactileWarningPads) {
    const mx = (c[0][0] + c[1][0] + c[2][0] + c[3][0]) / 4, mz = (c[0][1] + c[1][1] + c[2][1] + c[3][1]) / 4;
    if (!(insideCarriageway(mx, mz, 0.3) || insideJunctionBox(mx, mz))) continue;
    plan.push({ ring: c.map(([x, z]) => [mx + (x - mx) * ISLAND_PAD_GROW, mz + (z - mz) * ISLAND_PAD_GROW]), out: null, seed: true });
  }
  const joined = joinIslandShapes(plan, { channel: typeof insideBikeLane === "function" ? (x, z) => insideBikeLane(x, z, 0) : null });
  window.kerbsideIslandJoins = () => ({ plan: plan.map((it) => ({ ring: it.ring, cut: Boolean(it.out), seed: Boolean(it.seed), rough: Boolean(it.rough), stat: it.stat || null })), rings: joined.rings, changed: joined.changed, channels: joined.channels });   // (for checks)
  islandStats.planned = plan.length; islandStats.joined = joined.joined; islandStats.filled_m2 = joined.filled_m2; islandStats.channels = joined.channels.length; islandStats.slivers = joined.slivers;
  rings.push(...joined.rings);
  for (const ring of joined.changed.concat(joined.channels)) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const [x, z] of ring) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
    JOINED_ISLANDS.push({ ring, box: [x0, z0, x1, z1] });
  }
  // A bike lane through an island: the lane's own width of concrete at the road's height, the
  // island's kerbs either side of it.
  for (const ring of joined.channels) {
    const shape = new THREE.Shape();
    ring.forEach(([x, z], i) => { if (i) shape.lineTo(x, -z); else shape.moveTo(x, -z); });
    shape.closePath();
    const geometry = new THREE.ShapeGeometry(shape);
    geometry.rotateX(-Math.PI / 2);
    geometry.translate(0, ROAD_TOP_M + ISLAND_CHANNEL_LIFT_M, 0);
    const mesh = new THREE.Mesh(geometry, surfaceMaterial("walk", 0xffffff, 1.0));
    mesh.userData.surface = "median";
    addMerged("median:bike-channel", mesh, "median");
  }
  // The dividers between divided streets' halves (addDividedMedians), where no surveyed island
  // already lies: laid the same way.
  const boxes = surveyed.map((ring) => { let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } return [x0, z0, x1, z1, ring]; });
  const surveyedAt = (x, z) => boxes.some(([x0, z0, x1, z1, ring]) => x >= x0 && x <= x1 && z >= z0 && z <= z1 && pointInRing(x, z, ring));
  for (const { ring, street } of TWIN_DIVIDER_RINGS) {
    const n = ring.length / 2;
    const probes = [0.2, 0.4, 0.6, 0.8].map((f) => { const i = Math.min(n - 1, Math.floor(f * n)), a = ring[i], b = ring[ring.length - 1 - i]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; });
    if (probes.some(([x, z]) => surveyedAt(x, z))) { islandStats.twinCovered = (islandStats.twinCovered || 0) + 1; continue; }
    const axis = islandMedianAxis(ring);
    const [a, b] = [ring[0], ring[n - 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    let cx = 0, cz = 0;
    for (const [x, z] of ring) { cx += x; cz += z; }
    rings.push(...dividerPieces(ring, axis ? { ...axis, street } : { ux: (b[0] - a[0]) / L, uz: (b[1] - a[1]) / L, cx: cx / ring.length, cz: cz / ring.length, street }, "twin"));
  }
  // Each outline tidied (tidyIslandRing): no slivers at a sharp end, no sawtooth down a side.
  const shaped = rings.filter(Boolean).map((ring) => ({ raw: ring, ring: ISLAND_TIDY.on ? tidyIslandRing(ring) : ring }));
  islandStats.tidied = shaped.filter((l) => l.ring !== l.raw).length;
  // (Kept for measuring: the rings as given and as laid, and the counts.)
  globalThis.__kerbsideIslandsLaid = { rings: shaped.map((l) => l.ring), raw: shaped.map((l) => l.raw), stats: islandStats };
  for (const { ring } of shaped) {
    if (!ring) continue;
    // The closed official curb is the physical evidence. Do not reject it using
    // the approximate OSM carriageway ribbon, which can miss small junction islands.
    const shape = new THREE.Shape();
    ring.forEach(([x, z], i) => { if (i) shape.lineTo(x, -z); else shape.moveTo(x, -z); });
    shape.closePath();
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth: MEDIAN_KERB_M + 0.006, bevelEnabled: false, steps: 1,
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
    laid += 1;
  }
  addSurveyedIslandSkirts(surveyed.concat(joined.changed));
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
//: Islands laid as whole shapes. The survey has a junction's island as its kerbs, often in
//: pieces, and the page cuts each piece back off the roadway it draws: what was left was shards --
//: a nose here, a sliver there, a crossing's pad on the bare road between them, an outline with a
//: bite out of it where points on the road were dropped one by one (Cervantes at Fillmore and at
//: Marina Boulevard, 2026-11-29). Here the pieces within ISLAND_JOIN_M of each other are laid as
//: one: each drawn on a grid (ISLAND_JOIN_CELL_M) less what is cut from it, the gaps between them
//: narrower than ISLAND_JOIN_M closed with inferred concrete (no lane is that narrow), anything
//: thinner than ISLAND_SLIVER_M taken off, pieces under ISLAND_JOIN_MIN_M2 dropped, holes filled,
//: and the outline read back smooth (ISLAND_OUTLINE_TOL_M). Where a bike lane (``channel``) runs
//: through, its width is taken out of the island at full width and given back as ``channels``:
//: concrete at the road's height, the island's kerbs either side.
//: ``items``: [{ ring, out(x, z) or null, seed }] (a ``seed`` is a crossing's pad: joined to an
//: island near it, never an island by itself; ``rough``: an outline always read back from the
//: grid, its needle noses taken off). An island nothing was done to comes back as its
//: own ring, exactly. Returns { rings, channels, changed, joined, filled_m2, slivers }.
const ISLAND_JOIN_M = 2.5, ISLAND_JOIN_CELL_M = 0.25, ISLAND_SLIVER_M = 0.6, ISLAND_JOIN_MIN_M2 = 1.0, ISLAND_OUTLINE_TOL_M = 0.2;
const ISLAND_PAD_GROW = 1.5, ISLAND_CHANNEL_LIFT_M = 0.008;
function joinIslandShapes(items, opt = {}) {
  const cell = opt.cell ?? ISLAND_JOIN_CELL_M, join = opt.join ?? ISLAND_JOIN_M, sliver = opt.sliver ?? ISLAND_SLIVER_M;
  const minArea = opt.minArea ?? ISLAND_JOIN_MIN_M2, tol = opt.tol ?? ISLAND_OUTLINE_TOL_M, channel = opt.channel || null;
  const result = { rings: [], channels: [], changed: [], joined: 0, filled_m2: 0, slivers: 0 };
  const boxes = items.map(({ ring }) => { let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } return [x0, z0, x1, z1]; });
  // Neighbours: boxes within ``join`` of each other (the grid decides what truly joins).
  const parent = items.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  for (let i = 0; i < items.length; i += 1) for (let j = i + 1; j < items.length; j += 1) {
    const A = boxes[i], B = boxes[j];
    if (A[0] - B[2] > join || B[0] - A[2] > join || A[1] - B[3] > join || B[1] - A[3] > join) continue;
    parent[find(i)] = find(j);
  }
  const groups = new Map();
  items.forEach((_, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(i); });
  // A square's worth of growing (``r`` cells each way), and of shrinking.
  const grow = (src, W, H, r) => {
    const mid = new Uint8Array(W * H), out = new Uint8Array(W * H);
    for (let y = 0; y < H; y += 1) { let last = -1e9; for (let x = 0; x < W; x += 1) { if (src[y * W + x]) last = x; if (x - last <= r) mid[y * W + x] = 1; } last = 1e9; for (let x = W - 1; x >= 0; x -= 1) { if (src[y * W + x]) last = x; if (last - x <= r) mid[y * W + x] = 1; } }
    for (let x = 0; x < W; x += 1) { let last = -1e9; for (let y = 0; y < H; y += 1) { if (mid[y * W + x]) last = y; if (y - last <= r) out[y * W + x] = 1; } last = 1e9; for (let y = H - 1; y >= 0; y -= 1) { if (mid[y * W + x]) last = y; if (last - y <= r) out[y * W + x] = 1; } }
    return out;
  };
  const shrink = (src, W, H, r) => { const inv = new Uint8Array(W * H); for (let i = 0; i < inv.length; i += 1) inv[i] = src[i] ? 0 : 1; const g = grow(inv, W, H, r); for (let i = 0; i < g.length; i += 1) g[i] = g[i] ? 0 : 1; return g; };
  // The pieces of a grid (4-joined), each a list of cells.
  const pieces = (src, W, H) => {
    const seen = new Uint8Array(W * H), out = [];
    for (let i = 0; i < src.length; i += 1) {
      if (!src[i] || seen[i]) continue;
      const list = [i]; seen[i] = 1;
      for (let k = 0; k < list.length; k += 1) {
        const c = list[k], x = c % W, y = (c - x) / W;
        for (const n of [x > 0 ? c - 1 : -1, x < W - 1 ? c + 1 : -1, y > 0 ? c - W : -1, y < H - 1 ? c + W : -1]) if (n >= 0 && src[n] && !seen[n]) { seen[n] = 1; list.push(n); }
      }
      out.push(list);
    }
    return out;
  };
  // A piece's outline (its outer edge, corner to corner), smoothed to ``tol``.
  const outline = (list, W, H, x0, z0) => {
    const on = new Uint8Array(W * H); for (const c of list) on[c] = 1;
    const at = (x, y) => x >= 0 && y >= 0 && x < W && y < H && on[y * W + x] === 1;
    // Each edge with the piece on its left, from its corner (corners are (W + 1) across).
    const next = new Map(), key = (x, y) => y * (W + 1) + x;
    const add = (ax, ay, bx, by) => { const k = key(ax, ay); if (!next.has(k)) next.set(k, []); next.get(k).push([bx, by]); };
    for (const c of list) {
      const x = c % W, y = (c - x) / W;
      if (!at(x, y - 1)) add(x + 1, y, x, y);
      if (!at(x + 1, y)) add(x + 1, y + 1, x + 1, y);
      if (!at(x, y + 1)) add(x, y + 1, x + 1, y + 1);
      if (!at(x - 1, y)) add(x, y, x, y + 1);
    }
    let best = null;
    while (next.size) {
      const [k0] = next.keys(), loop = [];
      let x = k0 % (W + 1), y = (k0 - x) / (W + 1), dx = 0, dy = 0;
      for (let guard = 0; guard < 4 * W * H + 8; guard += 1) {
        const k = key(x, y), outs = next.get(k);
        if (!outs) break;
        // At a corner two edges leave (pieces meeting at a point): the one turning tightest.
        let pick = 0;
        if (outs.length > 1) { let most = -Infinity; outs.forEach(([bx, by], i) => { const cr = dx * (by - y) - dy * (bx - x); if (cr > most) { most = cr; pick = i; } }); }
        const [bx, by] = outs.splice(pick, 1)[0];
        if (!outs.length) next.delete(k);
        loop.push([x, y]); dx = bx - x; dy = by - y; x = bx; y = by;
        if (key(x, y) === k0) break;
      }
      let area = 0;
      for (let i = 0; i < loop.length; i += 1) { const a = loop[i], b = loop[(i + 1) % loop.length]; area += a[0] * b[1] - b[0] * a[1]; }
      if (!best || Math.abs(area) > Math.abs(best.area)) best = { loop, area };
    }
    if (!best || best.loop.length < 4) return null;
    // (The middle of each edge, not its corners: a slanting kerb read off the grid is a stair,
    // and through the middles of its steps it is the straight line it was.)
    const pts = best.loop.map(([x, y], i) => { const [nx, ny] = best.loop[(i + 1) % best.loop.length]; return [x0 + (x + nx) / 2 * cell, z0 + (y + ny) / 2 * cell]; });
    // Smoothed: the furthest point from the first, the two halves each thinned (Douglas-Peucker).
    let far = 0, fd = -1;
    for (let i = 1; i < pts.length; i += 1) { const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]); if (d > fd) { fd = d; far = i; } }
    const thin = (run) => {
      const keep = new Uint8Array(run.length); keep[0] = keep[run.length - 1] = 1;
      const stack = [[0, run.length - 1]];
      while (stack.length) {
        const [a, b] = stack.pop(), [ax, az] = run[a], [bx, bz] = run[b], L = Math.hypot(bx - ax, bz - az) || 1e-9;
        let worst = -1, wd = tol;
        for (let i = a + 1; i < b; i += 1) { const d = Math.abs((run[i][0] - ax) * (bz - az) - (run[i][1] - az) * (bx - ax)) / L; if (d > wd) { wd = d; worst = i; } }
        if (worst > 0) { keep[worst] = 1; stack.push([a, worst], [worst, b]); }
      }
      return run.filter((_, i) => keep[i]);
    };
    const one = thin(pts.slice(0, far + 1)), two = thin(pts.slice(far).concat([pts[0]]));
    const ring = one.concat(two.slice(1, -1));
    return ring.length >= 3 ? ring : null;
  };
  const rj = Math.max(1, Math.round(join / 2 / cell)), ro = Math.max(1, Math.round(sliver / 2 / cell));
  for (const group of groups.values()) {
    if (group.every((i) => items[i].seed)) continue;                       // pads alone: as they were
    if (group.length === 1 && !items[group[0]].out && !items[group[0]].rough && !channel) { result.rings.push(items[group[0]].ring); continue; }
    const pad = rj + ro + 3;
    let bx0 = Infinity, bz0 = Infinity, bx1 = -Infinity, bz1 = -Infinity;
    for (const i of group) { bx0 = Math.min(bx0, boxes[i][0]); bz0 = Math.min(bz0, boxes[i][1]); bx1 = Math.max(bx1, boxes[i][2]); bz1 = Math.max(bz1, boxes[i][3]); }
    const x0 = Math.floor(bx0 / cell) * cell - pad * cell, z0 = Math.floor(bz0 / cell) * cell - pad * cell;
    const W = Math.ceil((bx1 - x0) / cell) + pad, H = Math.ceil((bz1 - z0) / cell) + pad;
    const kept = new Uint8Array(W * H), own = new Int32Array(W * H), solid = new Uint8Array(W * H);
    const raw = new Map(); let touched = group.some((i) => items[i].rough);
    for (const i of group) {
      const { ring, out, seed } = items[i];
      let n = 0;
      // The ring's cells, row by row (a cell is the ring's where its middle is inside).
      for (let y = 0; y < H; y += 1) {
        const z = z0 + (y + 0.5) * cell, xs = [];
        for (let k = 0; k < ring.length; k += 1) { const a = ring[k], b = ring[(k + 1) % ring.length]; if ((a[1] > z) !== (b[1] > z)) xs.push(a[0] + (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1])); }
        xs.sort((p, q) => p - q);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          const c0 = Math.max(0, Math.ceil((xs[k] - x0) / cell - 0.5)), c1 = Math.min(W - 1, Math.floor((xs[k + 1] - x0) / cell - 0.5));
          for (let x = c0; x <= c1; x += 1) {
            const c = y * W + x;
            if (out && out(x0 + (x + 0.5) * cell, z)) { touched = true; continue; }
            kept[c] = 1; n += 1;
            if (!seed) { solid[c] = 1; own[c] = own[c] && own[c] !== i + 1 ? -1 : i + 1; }
          }
        }
      }
      raw.set(i + 1, n);
    }
    // The gaps closed; a pad that reached no island let go.
    let J = shrink(grow(kept, W, H, rj), W, H, rj);
    for (let c = 0; c < J.length; c += 1) if (kept[c]) J[c] = 1;
    for (const list of pieces(J, W, H)) if (!list.some((c) => solid[c])) for (const c of list) J[c] = 0;
    // The bike lane through it, at its full width.
    const C = new Uint8Array(W * H); let cut = 0;
    if (channel) for (let c = 0; c < J.length; c += 1) { if (!J[c]) continue; const x = c % W, y = (c - x) / W; if (channel(x0 + (x + 0.5) * cell, z0 + (y + 0.5) * cell)) { J[c] = 0; C[c] = 1; cut += 1; } }
    let filled = 0;
    for (let c = 0; c < J.length; c += 1) if (J[c] && !solid[c]) filled += 1;
    const plain = !touched && !cut && !filled;
    if (plain) { for (const i of group) if (!items[i].seed) result.rings.push(items[i].ring); continue; }
    // Slivers off, holes filled.
    const opened = grow(shrink(J, W, H, ro), W, H, ro);
    for (let c = 0; c < J.length; c += 1) if (J[c] && !opened[c]) { J[c] = 0; result.slivers += 1; }
    {
      const inv = new Uint8Array(W * H); for (let c = 0; c < J.length; c += 1) inv[c] = J[c] || C[c] ? 0 : 1;
      for (const list of pieces(inv, W, H)) { const edge = list.some((c) => { const x = c % W, y = (c - x) / W; return x === 0 || y === 0 || x === W - 1 || y === H - 1; }); if (!edge) for (const c of list) J[c] = 1; }
    }
    for (const list of pieces(J, W, H)) {
      if (list.length * cell * cell < minArea) continue;
      // A piece that is one island whole, untouched: its own ring.
      const first = own[list[0]];
      if (first > 0 && !items[first - 1].out && !items[first - 1].rough && list.length === raw.get(first) && list.every((c) => own[c] === first)) { result.rings.push(items[first - 1].ring); continue; }
      const ring = outline(list, W, H, x0, z0);
      if (!ring) continue;
      result.rings.push(ring); result.changed.push(ring);
      const made = new Set(list.map((c) => own[c]).filter((o) => o > 0));
      if (made.size > 1 || list.some((c) => !solid[c])) result.joined += 1;
    }
    result.filled_m2 += filled * cell * cell;
    // The lane's concrete: where the island stood either side of it (a lane that only brushed
    // the island's edge is the road's).
    if (cut) {
      const near = grow(J, W, H, 1);
      for (const list of pieces(C, W, H)) {
        if (list.length * cell * cell < 0.5 || !list.some((c) => near[c])) continue;
        const ring = outline(list, W, H, x0, z0);
        if (ring) result.channels.push(ring);
      }
    }
  }
  result.filled_m2 = +result.filled_m2.toFixed(1);
  return result;
}
//: The islands laid as joined shapes (their outlines, and a bike lane's channel through one), for
//: what settles the street's shapes afterwards (module 18 settleStreetShapes): an island there is
//: trimmed to "the survey's own kerb", and a joined island's kerb is its joined outline -- trimmed
//: to the survey's pieces it was shards again. On one, or within ``slack`` of its edge.
const JOINED_ISLANDS = [];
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
      while (to + FRONTAGE_PROBE_M <= reach) {
        const [px, pz] = point(to + FRONTAGE_PROBE_M);
        if (buildingAt(px, pz) || insideCarriageway(px, pz, 0) || insideJunctionBox(px, pz)) break;
        if (pavementSurfaceAt(px, pz) !== null && to > start + FRONTAGE_PROBE_M) break;   // a footway beyond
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
    const reachAlong = (other) => FRONTAGE_STEP_M * (other && other.fill ? 0.75 : 0.52);
    for (let i = 0; i < stations.length; i += 1) {
      const { fill } = stations[i];
      if (!fill) continue;
      const [nearX, nearZ] = fill.point(fill.from), [farX, farZ] = fill.point(fill.to);
      const a = spine[Math.max(0, i - 1)], b = spine[Math.min(spine.length - 1, i + 1)];
      const run = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const ux = (b[0] - a[0]) / run, uz = (b[1] - a[1]) / run;
      const back = reachAlong(stations[i - 1]), ahead = reachAlong(stations[i + 1]);
      const ring = [[nearX - ux * back, nearZ - uz * back], [farX - ux * back, farZ - uz * back],
                    [farX + ux * ahead, farZ + uz * ahead], [nearX + ux * ahead, nearZ + uz * ahead]];
      quad(ring, [fill.top, fill.top, fill.top, fill.top], ux, uz);
      stampPavedRing(ring, fill.top + FRONTAGE_BELOW_M);
      filledHere += FRONTAGE_STEP_M * (fill.to - fill.from);   // (each step counted once)
    }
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
const FRONTAGE_SETBACK_M = 4;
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
function addFrontageSetbacks(coveredAt) {
  const sinks = new Map();
  for (const s of frontageSetbacks.splice(0)) {
    frontageSetbackStats.stations += 1;
    // From the footway's drawn outer edge, which can lie a little past the survey's reach.
    let start = s.from;
    while (start < s.from + FRONTAGE_SETBACK_M / 2 && pavementSurfaceAt(...s.point(start + FRONTAGE_PROBE_M)) !== null)
      start += FRONTAGE_PROBE_M;
    s.from = start;
    // Only where the underlay is what shows behind the footway.
    if (!parkPavementAt(...s.point(s.from + 2 * FRONTAGE_PROBE_M))) { frontageSetbackStats.bare += 1; continue; }
    let d = s.from, front = false, lawn = false;
    while (d + FRONTAGE_PROBE_M <= s.from + FRONTAGE_SETBACK_M) {
      const [px, pz] = s.point(d + FRONTAGE_PROBE_M);
      if (buildingAt(px, pz)) { front = true; break; }
      if (coveredAt(px, pz)) { lawn = true; break; }
      if (insideCarriageway(px, pz, 0) || insideJunctionBox(px, pz)) break;
      if (d > s.from + 2 * FRONTAGE_PROBE_M && pavementSurfaceAt(px, pz) !== null) break;   // a footway beyond
      d += FRONTAGE_PROBE_M;
    }
    if (!front) { frontageSetbackStats[lawn ? "lawn" : "open"] += 1; continue; }
    if (d - s.from < FRONTAGE_MIN_M) continue;
    const key = `${s.color}|${s.opacity}`;
    if (!sinks.has(key)) sinks.set(key, { color: s.color, opacity: s.opacity, position: [], uv: [], index: [] });
    const sink = sinks.get(key);
    const [nearX, nearZ] = s.point(s.from - 0.05), [farX, farZ] = s.point(d);
    const half = FRONTAGE_STEP_M * 0.6, { ux, uz } = s;
    const ring = [[nearX - ux * half, nearZ - uz * half], [farX - ux * half, farZ - uz * half],
                  [farX + ux * half, farZ + uz * half], [nearX + ux * half, nearZ + uz * half]];
    const base = sink.position.length / 3;
    for (const [x, z] of ring) {
      sink.position.push(x, s.top, z);
      sink.uv.push((x * ux + z * uz) / WALK_UV_M, (z * ux - x * uz) / WALK_UV_M);
    }
    const ex = ring[1][0] - ring[0][0], ez = ring[1][1] - ring[0][1];
    const fx = ring[3][0] - ring[0][0], fz = ring[3][1] - ring[0][1];
    if (ez * fx - ex * fz > 0) sink.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    else sink.index.push(base, base + 2, base + 1, base, base + 3, base + 2);
    stampPavedRing(ring, s.top + FRONTAGE_BELOW_M);
    frontageSetbackStats.paved += 1;
    frontageSetbackStats.paved_m2 += FRONTAGE_STEP_M * (d - s.from);
  }
  frontageSetbackStats.paved_m2 = Math.round(frontageSetbackStats.paved_m2);
  const meshes = [];
  for (const sink of sinks.values()) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(sink.position, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(sink.uv, 2));
    geometry.setIndex(sink.index);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, surfaceMaterial("walk", sink.color, sink.opacity));
    mesh.userData.basis = "inferred";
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
const GRASS_KINDS = [
  { name: "mown fine",     hue: 112, sat: 0.42, light: 0.28, blades: 9000, len: 1.6, width: 1.0, brown: 0.02 },
  { name: "mown coarse",   hue: 106, sat: 0.40, light: 0.29, blades: 7000, len: 2.2, width: 1.2, brown: 0.03 },
  { name: "medium",        hue: 110, sat: 0.38, light: 0.27, blades: 6500, len: 3.2, width: 1.1, brown: 0.03 },
  { name: "medium dense",  hue: 116, sat: 0.45, light: 0.25, blades: 9500, len: 3.0, width: 1.0, brown: 0.015 },
  { name: "long wispy",    hue: 100, sat: 0.32, light: 0.30, blades: 4200, len: 6.5, width: 0.9, brown: 0.03 },
  { name: "long thick",    hue: 108, sat: 0.40, light: 0.24, blades: 5200, len: 5.5, width: 1.5, brown: 0.02 },
  { name: "tufted",        hue: 104, sat: 0.36, light: 0.28, blades: 3600, len: 4.5, width: 1.3, brown: 0.03, tufts: 160 },
  { name: "dry",           hue: 86,  sat: 0.28, light: 0.32, blades: 5000, len: 3.4, width: 1.0, brown: 0.06 },
  { name: "lush dark",     hue: 120, sat: 0.48, light: 0.22, blades: 8800, len: 2.8, width: 1.1, brown: 0.01 },
  { name: "lush light",    hue: 114, sat: 0.45, light: 0.33, blades: 8000, len: 2.6, width: 1.0, brown: 0.01 },
  { name: "worn",          hue: 98,  sat: 0.26, light: 0.28, blades: 3000, len: 2.4, width: 1.0, brown: 0.05 },
  { name: "clover",        hue: 118, sat: 0.40, light: 0.27, blades: 2400, len: 1.8, width: 1.0, brown: 0.02, leaves: 5000 },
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
      ctx.strokeStyle = `rgba(40,110,38,0.75)`;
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
    ctx.fillStyle = random(seed + n * 2.9) < 0.5 ? "rgba(70,150,60,0.55)" : "rgba(110,180,80,0.45)";
    ctx.beginPath();
    ctx.arc(random(seed + n * 3.7) * size, random(seed + n * 5.3) * size, 0.9 + random(seed + n * 7.9) * 0.9, 0, Math.PI * 2);
    ctx.fill();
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
    globalThis.__kerbsideProxyLight?.patch?.(shader);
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
  material.customProgramCacheKey = () => `ground-hard-mask-v4-${park ? "park" : "yard"}-${globalThis.__kerbsideNearSurface?.kindOf(material) || ""}-`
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
            if (!(centre && (ra + rb + rc) >= 2)) kept.push(a, b, c);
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

