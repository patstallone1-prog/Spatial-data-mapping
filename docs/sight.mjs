// What the buildings hide from where you stand (docs/158-seen-and-unseen.md).
//
// Three's own test keeps out what is outside the camera's view. Down in the street that still
// leaves every street behind the houses in front of you, drawn whole and then painted over. This
// is the second test, for what has passed the first: is it wholly behind buildings?
//
// It is asked of a **skyline**: in each of 2048 directions round the eye, how high the buildings
// stand (as a slope), kept once for each of a few distances -- the skyline made by the buildings
// within 12 m, within 20 m ... within 400 m. A thing is hidden when, in every direction it takes
// up, the skyline of the buildings *nearer than it* stands higher than its top. So:
//
//   - It goes by where the eye **is**, not where it looks: turning round asks nothing new of it.
//     What comes into view by a turn was already known to be hidden or not.
//   - It holds for ``slack_m`` round the place it was made for, so it is made again only when you
//     have walked that far, a part of it a frame, and what it says meanwhile is still true.
//   - It never hides what could be seen: a building hides only what is beyond the whole of it (its
//     own rooms and front stand), it counts as lower than it is, and what cannot be told is drawn.
//   - Nothing is rebuilt, moved or let go by it. A thing hidden is only not drawn this frame, and
//     only by the main camera: the shadows and the light off the street are drawn from elsewhere
//     and still have everything.
//
// Pure (tests/sight.test.mjs); the page's part is at the end (watchCamera).

export const SIGHT = Object.freeze({
  bins: 2048,
  shells_m: [12, 20, 32, 50, 80, 125, 200, 400],
  slack_m: 1.6,          // the skyline holds this far round where it was made
  again_m: 0.6,          // ... and is made again once you are this far from there
  edges_a_frame: 6000,   // walls put into the next skyline in one frame
  lower_m: 0.7,          // a building counts as this much lower (parapets, a sloped top)
  least_h_m: 2.6,        // lower than this hides nothing
  most_eye_m: 60,        // from higher than this over the ground it is not asked
  near_m: 6,             // nearer than this is always drawn
});

const TAU = Math.PI * 2;

//: The buildings that hide, from their outlines: ``list`` of { pts: [[x, z] ...], base, top }.
//: Flat arrays, so the skyline is made without making anything.
export function makeBlockers(list, S = SIGHT) {
  const use = list.filter((b) => b.pts?.length >= 3 && b.top - b.base - S.lower_m >= S.least_h_m && Number.isFinite(b.top + b.base));
  let n = 0;
  for (const b of use) n += b.pts.length;
  const x = new Float32Array(n), z = new Float32Array(n), from = new Uint32Array(use.length + 1);
  const top = new Float32Array(use.length), cx = new Float32Array(use.length), cz = new Float32Array(use.length), r = new Float32Array(use.length);
  let k = 0;
  use.forEach((b, i) => {
    from[i] = k; top[i] = b.top - S.lower_m;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [px, pz] of b.pts) { x[k] = px; z[k] = pz; k += 1; x0 = Math.min(x0, px); x1 = Math.max(x1, px); z0 = Math.min(z0, pz); z1 = Math.max(z1, pz); }
    cx[i] = (x0 + x1) / 2; cz[i] = (z0 + z1) / 2; r[i] = Math.hypot(x1 - x0, z1 - z0) / 2;
  });
  from[use.length] = k;
  return { count: use.length, x, z, from, top, cx, cz, r };
}

const blank = (S) => S.shells_m.map(() => new Float32Array(S.bins));

export function createSight(S = SIGHT) {
  let blockers = null, now = null, next = null, spare = null, stamp = 0;
  const scratch = new Float32Array(S.bins * 3), queue = new Int32Array(S.bins * 3);
  const stats = { made: 0, asked: 0, hidden: 0, edges: 0 };

  const newSkyline = (x, y, z) => {
    const s = spare || { slope: blank(S), x: 0, y: 0, z: 0, i: 0 };
    spare = null;
    for (const a of s.slope) a.fill(-Infinity);
    s.x = x; s.y = y; s.z = z; s.i = 0;
    return s;
  };
  function insideOf(i, x, z) {
    const b = blockers; let inside = false;
    for (let a = b.from[i], end = b.from[i + 1], c = end - 1; a < end; c = a, a += 1)
      if ((b.z[a] > z) !== (b.z[c] > z) && x < ((b.x[c] - b.x[a]) * (z - b.z[a])) / (b.z[c] - b.z[a]) + b.x[a]) inside = !inside;
    return inside;
  }
  // One building's walls into the skyline of the first distance that has the whole of it.
  function put(s, i) {
    const b = blockers, dx = b.cx[i] - s.x, dz = b.cz[i] - s.z, away = Math.hypot(dx, dz), last = S.shells_m[S.shells_m.length - 1];
    if (away + b.r[i] > last || b.top[i] <= s.y - 40) return 0;
    if (away < b.r[i] + 1 && insideOf(i, s.x, s.z)) return 0;         // the eye is in it
    let far = 0;
    for (let a = b.from[i]; a < b.from[i + 1]; a += 1) far = Math.max(far, Math.hypot(b.x[a] - s.x, b.z[a] - s.z));
    let k = 0;
    while (k < S.shells_m.length && S.shells_m[k] < far + S.slack_m) k += 1;
    if (k === S.shells_m.length) return 0;
    const slope = s.slope[k], rise = b.top[i] - s.y - 0.2, N = S.bins, per = N / TAU;
    for (let a = b.from[i], end = b.from[i + 1], c = end - 1; a < end; c = a, a += 1) {
      const ax = b.x[c] - s.x, az = b.z[c] - s.z, ex = b.x[a] - b.x[c], ez = b.z[a] - b.z[c];
      const cross = ax * ez - az * ex;                                // the line's distance times its length
      if (Math.abs(cross) < 1e-4) continue;
      let t0 = Math.atan2(az, ax), t1 = Math.atan2(b.z[a] - s.z, b.x[a] - s.x), d = t1 - t0;
      if (d > Math.PI) d -= TAU; else if (d < -Math.PI) d += TAU;
      if (d < 0) { t0 = t1; d = -d; }
      // The rays (one down the middle of each bin) that meet the wall.
      for (let j = Math.ceil(t0 * per - 0.5), stop = (t0 + d) * per - 0.5; j <= stop; j += 1) {
        const t = (j + 0.5) / per, den = Math.cos(t) * ez - Math.sin(t) * ex, dist = cross / den;
        if (!(dist > 0)) continue;
        const v = rise / (rise > 0 ? dist + S.slack_m : Math.max(0.3, dist - S.slack_m)), bin = ((j % N) + N) % N;
        if (v > slope[bin]) slope[bin] = v;
      }
    }
    return b.from[i + 1] - b.from[i];
  }
  // Each distance's skyline narrowed by what ``slack_m`` aside would open up, then the nearer
  // distances' put into the farther.
  function finish(s) {
    const N = S.bins, per = N / TAU;
    for (let k = 0; k < s.slope.length; k += 1) {
      const a = s.slope[k], near = k ? S.shells_m[k - 1] * 0.5 : 3;   // (a building's near side is nearer than its far one)
      const w = Math.min(N / 4 | 0, Math.max(1, Math.ceil((S.slack_m / near) * per)));
      // The least of the 2w+1 round each bin (a sliding minimum).
      let head = 0, tail = 0;
      for (let j = -w; j < N + w; j += 1) {
        const v = a[(j + N) % N]; scratch[j + w] = v;
        while (tail > head && scratch[queue[tail - 1]] >= v) tail -= 1;
        queue[tail++] = j + w;
        const at = j - w;
        if (at < 0) continue;
        while (queue[head] < j + w - 2 * w) head += 1;
        scratch[N + 2 * w + at < scratch.length ? N + 2 * w + at : 0] = scratch[queue[head]];
      }
      for (let j = 0; j < N; j += 1) a[j] = scratch[N + 2 * w + j];
      if (k) { const b = s.slope[k - 1]; for (let j = 0; j < N; j += 1) if (b[j] > a[j]) a[j] = b[j]; }
    }
  }

  return {
    //: The buildings standing (makeBlockers), or null for none: nothing is hidden till a skyline
    //: has been made of them.
    setBlockers(b) { blockers = b?.count ? b : null; now = next = null; stamp += 1; },
    //: Each frame, where the eye is. Makes the next skyline a part at a time.
    step(x, y, z) {
      if (!blockers) return;
      if (now && (Math.hypot(x - now.x, z - now.z) > S.slack_m || Math.abs(y - now.y) > 1.2)) { spare = now; now = null; stamp += 1; }
      if (next && (Math.hypot(x - next.x, z - next.z) > S.slack_m * 0.75 || Math.abs(y - next.y) > 0.8)) { spare ||= next; next = null; }
      if (!next) {
        if (now && Math.hypot(x - now.x, z - now.z) < S.again_m && Math.abs(y - now.y) < 0.25) return;
        next = newSkyline(x, y, z);
      }
      let edges = 0;
      // (With none in use the whole of it is made at once: the first, and after a jump.)
      while (next.i < blockers.count && (!now || edges < S.edges_a_frame)) edges += put(next, next.i++);
      stats.edges = edges;
      if (next.i < blockers.count) return;
      finish(next);
      if (now) spare = now;
      now = next; next = null; stamp += 1; stats.made += 1;
    },
    //: Whether the upright box is wholly behind buildings, from anywhere the skyline holds.
    hides(x0, y0, z0, x1, y1, z1) {
      if (!now) return false;
      const px = Math.max(x0 - now.x, 0, now.x - x1), pz = Math.max(z0 - now.z, 0, now.z - z1), near = Math.hypot(px, pz) - S.slack_m;
      if (near < S.near_m) return false;
      let k = S.shells_m.length - 1;
      while (k >= 0 && S.shells_m[k] > near) k -= 1;
      if (k < 0) return false;
      const rise = y1 - now.y + 0.2;
      const fx = Math.max(Math.abs(x0 - now.x), Math.abs(x1 - now.x)), fz = Math.max(Math.abs(z0 - now.z), Math.abs(z1 - now.z));
      const top = rise > 0 ? rise / near : rise / (Math.hypot(fx, fz) + S.slack_m);
      // The directions it takes up: its corners', round the one to its middle.
      const mid = Math.atan2((z0 + z1) / 2 - now.z, (x0 + x1) / 2 - now.x), c = Math.cos(mid), s = Math.sin(mid);
      let lo = 0, hi = 0;
      for (let i = 0; i < 4; i += 1) {
        const dx = (i & 1 ? x1 : x0) - now.x, dz = (i & 2 ? z1 : z0) - now.z, t = Math.atan2(dz * c - dx * s, dx * c + dz * s);
        if (t < lo) lo = t; if (t > hi) hi = t;
      }
      const N = S.bins, per = N / TAU, a = now.slope[k];
      for (let j = Math.floor((mid + lo) * per) - 1, end = Math.ceil((mid + hi) * per) + 1; j <= end; j += 1)
        if (!(a[((j % N) + N) % N] > top)) return false;
      return true;
    },
    //: Changes whenever what ``hides`` says may have.
    get stamp() { return stamp; },
    get ready() { return Boolean(now); },
    stats,
  };
}

// ---- the page's part ----

//: A mesh's upright box in the world, kept on it, worked out again only when it has moved or its
//: shape changed. A shape with no box of its own yet is not read for it here (that can mean
//: unpacking it, docs/recoverable-geometry.mjs): it goes by its ball until ``measure`` has a turn.
function boxOf(o, box, m, waiting) {
  const e = o.matrixWorld.elements;
  let w = o.__sight;
  if (!w) o.__sight = w = { stamp: -1, hidden: false, ball: true, geometry: null, version: -1, count: -1, m: new Float32Array(16), b: new Float32Array(6) };
  const inst = o.isInstancedMesh, version = inst ? o.instanceMatrix.version : 0, count = inst ? o.count : 0;
  let same = w.geometry === o.geometry && w.version === version && w.count === count && !(w.ball && (inst ? o.boundingBox : o.geometry.boundingBox));
  if (same) for (let i = 0; i < 16; i += 1) if (w.m[i] !== Math.fround(e[i])) { same = false; break; }
  if (same) return w;
  for (let i = 0; i < 16; i += 1) w.m[i] = e[i];
  const changedShape = w.geometry !== o.geometry || w.version !== version || w.count !== count;
  w.geometry = o.geometry; w.version = version; w.count = count; w.stamp = -1;
  if (inst && changedShape && o.boundingBox && w.version !== -1) o.boundingBox = null;
  const own = inst ? o.boundingBox : o.geometry.boundingBox;
  if (own) { box.copy(own); w.ball = false; }
  else {
    const ball = inst ? o.boundingSphere : o.geometry.boundingSphere;
    if (!ball || !(ball.radius > 0)) { w.b[0] = NaN; w.ball = true; return w; }
    box.min.copy(ball.center).addScalar(-ball.radius); box.max.copy(ball.center).addScalar(ball.radius);
    if (!w.ball || changedShape) waiting.push(o);
    w.ball = true;
  }
  box.applyMatrix4(m.fromArray(e));
  w.b[0] = box.min.x; w.b[1] = box.min.y; w.b[2] = box.min.z; w.b[3] = box.max.x; w.b[4] = box.max.y; w.b[5] = box.max.z;
  return w;
}

//: The skyline asked for every mesh the main camera's own test lets through, by standing in
//: front of three's Frustum.intersectsObject. Only between ``begin`` and ``end``, and only for the
//: first view made in between (the camera's: a shadow's view made in the same drawing is its own).
export function watchCamera(THREE, sight) {
  const proto = THREE.Frustum.prototype, plain = proto.intersectsObject, set = proto.setFromProjectionMatrix;
  const box = new THREE.Box3(), m = new THREE.Matrix4(), waiting = [];
  let on = false, view = null, asked = 0, hidden = 0;
  // A shape's box taken when its ball is: its points are read then anyway, and may be packed away
  // afterwards.
  const G = THREE.BufferGeometry.prototype, I = THREE.InstancedMesh.prototype, ballOf = G.computeBoundingSphere, ballOfMany = I.computeBoundingSphere;
  G.computeBoundingSphere = function () { ballOf.call(this); if (!this.boundingBox && this.attributes.position) this.computeBoundingBox(); };
  if (ballOfMany && I.computeBoundingBox) I.computeBoundingSphere = function () { ballOfMany.call(this); if (!this.boundingBox) this.computeBoundingBox(); };
  proto.setFromProjectionMatrix = function (...a) { if (on && !view) view = this; return set.apply(this, a); };
  proto.intersectsObject = function (o) {
    if (!plain.call(this, o)) return false;
    if (!on || this !== view || !o.isMesh || o.isSkinnedMesh || o.userData.alwaysSeen) return true;
    const w = boxOf(o, box, m, waiting);
    asked += 1;
    if (w.stamp !== sight.stamp) { w.stamp = sight.stamp; const b = w.b; w.hidden = b[0] === b[0] && sight.hides(b[0], b[1], b[2], b[3], b[4], b[5]); }
    if (w.hidden) hidden += 1;
    return !w.hidden;
  };
  return {
    begin() { on = sight.ready; view = null; asked = hidden = 0; },
    end() { on = false; sight.stats.asked = asked; sight.stats.hidden = hidden; },
    //: The boxes still to be taken, for ``ms`` of this frame at most.
    measure(ms, now = () => performance.now()) {
      const until = now() + ms;
      while (waiting.length && now() < until) {
        const o = waiting.shift();
        if (o.isInstancedMesh) { if (!o.boundingBox && o.computeBoundingBox) o.computeBoundingBox(); }
        else if (!o.geometry.boundingBox && o.geometry.attributes.position) o.geometry.computeBoundingBox();
      }
      return waiting.length;
    },
    undo() { proto.intersectsObject = plain; proto.setFromProjectionMatrix = set; G.computeBoundingSphere = ballOf; if (ballOfMany) I.computeBoundingSphere = ballOfMany; },
  };
}
