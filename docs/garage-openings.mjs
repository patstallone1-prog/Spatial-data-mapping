// A garage in its wall (docs/104): the door stands in the wall's own plane, in an opening cut
// right through it, and behind the opening is the garage -- not a door hung in front of a solid
// wall. One frame for every garage, which the door, the wall's cut and the bay behind it share,
// so the three cannot drift apart.
//
// Pure: plan x/y in metres (east, north: the page's xy()), heights in metres. The page turns plan
// y into its z (z = -y).

export const GARAGE = {
  bay_m: 6.0,          // a one-car garage's depth, where the building has it
  bay_min_m: 1.2,      // shallower than this behind the door and no bay is built (no opening either)
  bay_side_m: 0.15,    // the bay's walls stand this far inside the opening's sides from the building's other walls
  bay_back_m: 0.25,    // and its back stops this short of the building's far wall (a wall's thickness)
  plane_m: 0.015,      // a wall triangle within this of the door's line is the wall the door is in (a building drawn as its parts can be a centimetre off its outline; the shopfront inside faces are 3 cm in)
  // The door is set back in its opening this far behind the wall's face, with the wall's own
  // finish returned into the reveal (docs/108): a San Francisco garage door hangs on its jambs
  // inside the wall, about 10 in back on a stucco front -- never flush with the face. Flush, no
  // garage in the Marina read as recessed (the owner, 2026-12-05).
  recess_m: 0.25,
};

//: A garage's frame on its wall, from the city's record ({a, b} the wall's ends in plan x/y, t
//: along it, w wide, h tall, n the bearing it faces, degrees from north): its middle (cx, cy) on
//: the wall's line, along the wall (ux, uy), out of the building (nx, ny), its width (no wider
//: than 0.9 of the wall, kept off the wall's ends) and height, and where along the wall (u0..u1).
export function garageFrame(g, defaultHeight = 2.7) {
  const [ax, ay] = g.a, [bx, by] = g.b;
  const length = Math.hypot(bx - ax, by - ay);
  if (!(length > 0.5)) return null;
  const width = Math.min(g.w, length * 0.9);
  const ux = (bx - ax) / length, uy = (by - ay) / length;
  const half = width / 2;
  const along = Math.min(Math.max(g.t * length, half), Math.max(half, length - half));
  const bearing = (g.n || 0) * Math.PI / 180;
  // Out of the building: the bearing's direction in plan (east = sin, north = cos).
  let nx = Math.sin(bearing), ny = Math.cos(bearing);
  // Square to the wall, whichever side the bearing put it.
  const side = Math.sign(nx * -uy + ny * ux) || 1;
  nx = -uy * side; ny = ux * side;
  return { cx: ax + ux * along, cy: ay + uy * along, ux, uy, nx, ny, width,
    height: Number.isFinite(g.h) ? g.h : defaultHeight, along, length, u0: along - half, u1: along + half, a: [ax, ay] };
}

//: Where (x, y) lies against a frame: along its wall from the wall's start, and out from its line.
export function onFrame(f, x, y) {
  const dx = x - f.a[0], dy = y - f.a[1];
  return { u: dx * f.ux + dy * f.uy, out: dx * f.nx + dy * f.ny };
}

//: How deep the garage can run in behind its door: the furthest the door's whole width, stepped in,
//: stays inside the building (``inside(x, y)``) with a wall's thickness to spare behind it, up to
//: GARAGE.bay_m. 0 where it cannot. (Its back never reaches the building's far wall: in a
//: building no deeper than a garage, a bay run to the far wall stood in the opening of the
//: garage on that side.)
export function bayDepth(f, inside, G = GARAGE) {
  let depth = 0;
  const half = f.width / 2 - G.bay_side_m;
  for (let d = 0.25; d <= G.bay_m + 1e-9; d += 0.25) {
    const ok = [-half, 0, half].every((s) => inside(f.cx + f.ux * s - f.nx * (d + G.bay_back_m), f.cy + f.uy * s - f.ny * (d + G.bay_back_m)));
    if (!ok) break;
    depth = d;
  }
  return depth >= G.bay_min_m ? depth : 0;
}

//: The plan outline of a frame's garage (its depth ``f.depth``): four plan points.
export function bayOutline(f, depth = f.depth) {
  const w = f.width / 2, at = (s, d) => [f.cx + f.ux * s - f.nx * d, f.cy + f.uy * s - f.ny * d];
  return [at(-w, 0), at(w, 0), at(w, depth), at(-w, depth)];
}
function quadsMeet(A, B) {
  for (const P of [A, B]) for (let i = 0; i < P.length; i += 1) {
    const a = P[i], b = P[(i + 1) % P.length], nx = -(b[1] - a[1]), ny = b[0] - a[0];
    const span = (Q) => Q.reduce(([lo, hi], q) => { const v = q[0] * nx + q[1] * ny; return [Math.min(lo, v), Math.max(hi, v)]; }, [Infinity, -Infinity]);
    const [a0, a1] = span(A), [b0, b1] = span(B), tol = 1e-6 * Math.hypot(nx, ny);
    if (a1 <= b0 + tol || b1 <= a0 + tol) return false;
  }
  return true;
}
//: One building's garages, their bays kept apart (two garages back to back, or side by side at a
//: corner): the deeper of two that meet is made shallower, a step at a time, until they do not;
//: one that cannot be GARAGE.bay_min_m deep and clear has none (depth 0). Sets each ``f.depth``.
export function separateBays(frames, G = GARAGE) {
  const live = () => frames.filter((f) => f.depth > 0);
  for (let guard = 0; guard < 400; guard += 1) {
    let changed = false;
    const L = live();
    for (let i = 0; i < L.length && !changed; i += 1) for (let j = i + 1; j < L.length && !changed; j += 1) {
      const A = L[i], B = L[j];
      if (!quadsMeet(bayOutline(A), bayOutline(B))) continue;
      const deeper = A.depth >= B.depth ? A : B;
      deeper.depth = deeper.depth - 0.25 >= G.bay_min_m - 1e-9 ? deeper.depth - 0.25 : 0;
      changed = true;
    }
    if (!changed) break;
  }
  return frames;
}

const cross2 = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

//: A polygon (points { p: [x, y, z] (page), ...rest }) cut by the opening: the pieces outside it.
//: ``project(q)`` -> [u along the wall, v height]; the opening is u0..u1 by v0..v1. ``lerp(a, b, t)``
//: makes the point between two (carrying every attribute). A polygon not in the wall's plane is
//: the caller's to leave whole.
export function outsideOpening(poly, project, [u0, u1, v0, v1], lerp) {
  const out = [];
  let cur = poly;
  // Each side of the rectangle in turn: what lies beyond it is kept, the rest goes on to the next.
  const sides = [(q) => u0 - project(q)[0], (q) => project(q)[0] - u1, (q) => v0 - project(q)[1], (q) => project(q)[1] - v1];
  for (const beyond of sides) {
    if (cur.length < 3) break;
    const keep = [], rest = [];
    for (let k = 0; k < cur.length; k += 1) {
      const P = cur[k], Q = cur[(k + 1) % cur.length], sp = beyond(P), sq = beyond(Q);
      if (sp > 0) keep.push(P); else rest.push(P);
      if ((sp > 0) !== (sq > 0)) { const m = lerp(P, Q, sp / (sp - sq)); keep.push(m); rest.push(m); }
    }
    if (keep.length >= 3 && Math.abs(area2(keep, project)) > 1e-8) out.push(keep);
    cur = rest;
  }
  return out;   // (cur, what is left, is the opening itself: taken out)
}
function area2(poly, project) {
  let s = 0;
  for (let i = 0; i < poly.length; i += 1) { const a = project(poly[i]), b = project(poly[(i + 1) % poly.length]); s += a[0] * b[1] - b[0] * a[1]; }
  return s / 2;
}

//: Whether a triangle (three page points [x, y, z]) lies in the frame's wall plane, over the
//: opening's span: the wall the door is in.
export function inWallPlane(f, tri, G = GARAGE) {
  let lo = Infinity, hi = -Infinity;
  for (const [x, , z] of tri) {
    const { u, out } = onFrame(f, x, -z);
    if (Math.abs(out) > G.plane_m) return false;
    lo = Math.min(lo, u); hi = Math.max(hi, u);
  }
  return hi > f.u0 && lo < f.u1;
}

//: The garage behind the door, as quads facing into it (page [x, y, z] corners, wound to face the
//: inside): its floor, its two sides, its back wall and its ceiling. ``v0`` is the floor (the
//: door's foot), the ceiling at the door's head.
export function garageBay(f, v0, depth) {
  if (!(depth > 0)) return [];
  const P = (s, d, v) => [f.cx + f.ux * s - f.nx * d, v, -(f.cy + f.uy * s - f.ny * d)];
  const h = v0 + f.height, w = f.width / 2;
  const mid = P(0, depth / 2, v0 + f.height / 2);
  // Each wound to face the middle of the garage, whichever way the wall runs.
  const facingIn = (q) => {
    const n = quadNormal(q), c = q.reduce((s, p) => s.map((v, i) => v + p[i] / 4), [0, 0, 0]);
    return n[0] * (mid[0] - c[0]) + n[1] * (mid[1] - c[1]) + n[2] * (mid[2] - c[2]) > 0 ? q : q.slice().reverse();
  };
  return [
    { kind: "floor", q: [P(-w, 0, v0), P(-w, depth, v0), P(w, depth, v0), P(w, 0, v0)] },
    { kind: "ceiling", q: [P(-w, 0, h), P(w, 0, h), P(w, depth, h), P(-w, depth, h)] },
    { kind: "side", q: [P(-w, 0, v0), P(-w, 0, h), P(-w, depth, h), P(-w, depth, v0)] },
    { kind: "side", q: [P(w, 0, v0), P(w, depth, v0), P(w, depth, h), P(w, 0, h)] },
    { kind: "back", q: [P(-w, depth, v0), P(-w, depth, h), P(w, depth, h), P(w, depth, v0)] },
  ].map(({ kind, q }) => ({ kind, q: facingIn(q) }));
}

//: A quad's facing (its normal, by its winding: a, b, c counter-clockwise seen from the front).
export function quadNormal(q) {
  const [a, b, c] = q;
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const L = Math.hypot(...n) || 1;
  return n.map((k) => k / L);
}

//: (Re-exported for the checks: whether a point is inside a polygon of plan points.)
export function inRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export { cross2 };
