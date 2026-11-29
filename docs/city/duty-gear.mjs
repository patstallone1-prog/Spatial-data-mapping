// A police officer's gear on the crowd's MakeHuman bodies (npc-figures.mjs): the duty belt round
// the waist -- black leather, a buckle, a holster on the right hip and a radio on the left -- the
// badge on the left breast, and "POLICE" across the back of the shoulders. Generic: no real
// department's insignia. The rest of the uniform (the dark navy shirt and trousers, the cap) is
// the wardrobe's (wardrobe.mjs DUTY).
//
// Made once per body from the body as it was bound: its points (where the waist is and how round,
// where the chest and the back are) and its bones (the hips carry the belt, the chest the badge
// and the lettering), as one rigid piece per bone, in the body's bound frame -- drawn as the phone
// is (the crowd's "phone" material: no shader of its own). Each point's ``aux`` is its colour as
// the phone's are: above 0 the person's colour (the badge, gold), below 0 a grey (the leather,
// the buckle's steel, the lettering's white).

//: The gear's sizes (m) and greys (as the phone material reads them: -grey).
export const GEAR = {
  belt: { above_hips: 0.075, height: 0.052, clear: 0.03, thick: 0.012, grey: -0.03, waist_max: 0.24 },
  buckle: { w: 0.055, h: 0.04, d: 0.008, grey: -0.55 },
  holster: { w: 0.06, h: 0.17, d: 0.055, grey: -0.025, at_deg: 100 },
  radio: { w: 0.05, h: 0.1, d: 0.035, grey: -0.05, at_deg: -80 },
  badge: { w: 0.05, h: 0.06, d: 0.004, below_arm: 0.16, aside: 0.095, clear: 0.02 },
  letters: { text: "POLICE", h: 0.042, gap: 0.011, below_arm: 0.1, clear: 0.022, grey: -0.92 },
  badge_colour: "#c9a54a",
};

//: Block letters on a 3 x 5 grid: each a list of [x0, y0, x1, y1] bars.
export const LETTERS = {
  P: [[0, 0, 1, 5], [1, 4, 3, 5], [1, 2, 3, 3], [2, 3, 3, 4]],
  O: [[0, 0, 1, 5], [2, 0, 3, 5], [1, 4, 2, 5], [1, 0, 2, 1]],
  L: [[0, 0, 1, 5], [1, 0, 3, 1]],
  I: [[1, 0, 2, 5], [0, 4, 3, 5], [0, 0, 3, 1]],
  C: [[0, 0, 1, 5], [1, 4, 3, 5], [1, 0, 3, 1]],
  E: [[0, 0, 1, 5], [1, 4, 3, 5], [1, 0, 3, 1], [1, 2, 2.4, 3]],
};

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

//: The gear for one body. ``points``: the body's points as bound (a flat [x, y, z, ...] array);
//: ``bones``: { hips, chest } each { index, at: [x, y, z] }, and { leftArm, rightArm, foot, toe }
//: each [x, y, z]. Returns { position, normal, aux, joint (one bone a point), index, triangles }.
export function dutyGear(points, bones, G = GEAR) {
  const out = { position: [], normal: [], aux: [], joint: [], index: [] };
  const front = Math.sign(bones.toe[2] - bones.foot[2]) || 1;      // the body faces +z or -z
  const left = Math.sign(bones.leftArm[0] - bones.rightArm[0]) || 1; // its left: +x or -x
  // A flat four-sided face (a, b, c, d round its edge) facing ``n``.
  const quad = (a, b, c, d, n, aux, joint) => {
    const base = out.position.length / 3;
    for (const p of [a, b, c, d]) { out.position.push(...p); out.normal.push(...n); out.aux.push(aux, 0); out.joint.push(joint); }
    const flip = dot(cross(sub(b, a), sub(c, a)), n) < 0;
    out.index.push(...(flip ? [base, base + 2, base + 1, base, base + 3, base + 2] : [base, base + 1, base + 2, base, base + 2, base + 3]));
  };
  //: A box at ``c`` with axes u (across), v (up), w (out), half-sizes hu, hv, hw: its faces but the
  //: one against the body (-w).
  const box = (c, u, v, w, hu, hv, hw, aux, joint) => {
    const P = (su, sv, sw) => [0, 1, 2].map((k) => c[k] + u[k] * hu * su + v[k] * hv * sv + w[k] * hw * sw);
    const neg = (x) => x.map((y) => -y);
    quad(P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1), w, aux, joint);
    quad(P(-1, 1, -1), P(1, 1, -1), P(1, 1, 1), P(-1, 1, 1), v, aux, joint);
    quad(P(-1, -1, -1), P(1, -1, -1), P(1, -1, 1), P(-1, -1, 1), neg(v), aux, joint);
    quad(P(1, -1, -1), P(1, 1, -1), P(1, 1, 1), P(1, -1, 1), u, aux, joint);
    quad(P(-1, -1, -1), P(-1, 1, -1), P(-1, 1, 1), P(-1, -1, 1), neg(u), aux, joint);
  };
  const near = (y, band, fx = null, xband = 0) => {
    const at = [];
    for (let i = 0; i < points.length; i += 3) {
      if (Math.abs(points[i + 1] - y) > band) continue;
      if (fx !== null && Math.abs(points[i] - fx) > xband) continue;
      at.push([points[i], points[i + 1], points[i + 2]]);
    }
    return at;
  };

  // ---- the belt: round the waist, a little above the hip joint, clear of the trousers ------------
  // (Round the hips bone, and only the body's own waist: the hands hang at this height, and a
  // ring taken round them stood out from the body like a hoop -- crowd sheet, 2026-11-28.)
  const B = G.belt, yb = bones.hips.at[1] + B.above_hips;
  const cx = bones.hips.at[0], cz = bones.hips.at[2];
  const slice = near(yb, 0.02).filter((p) => Math.hypot(p[0] - cx, p[2] - cz) < B.waist_max);
  const N = 32, r = new Array(N).fill(0);
  for (const p of slice) { const a = Math.atan2(p[2] - cz, p[0] - cx), k = ((Math.round((a / (2 * Math.PI)) * N) % N) + N) % N; r[k] = Math.max(r[k], Math.hypot(p[0] - cx, p[2] - cz)); }
  // (Bins the slice missed take their neighbours'; then smoothed, so the band runs round evenly.)
  for (let pass = 0; pass < N; pass += 1) for (let k = 0; k < N; k += 1) if (!r[k]) r[k] = Math.max(r[(k + 1) % N], r[(k + N - 1) % N]);
  const R = r.map((_, k) => (r[(k + N - 1) % N] + 2 * r[k] + r[(k + 1) % N]) / 4 + B.clear + B.thick);
  const ring = (k, y, dr = 0) => { const a = (k / N) * 2 * Math.PI; return [cx + Math.cos(a) * (R[k % N] + dr), y, cz + Math.sin(a) * (R[k % N] + dr)]; };
  const hipsJ = bones.hips.index, chestJ = bones.chest.index;
  for (let k = 0; k < N; k += 1) {
    const a0 = ring(k, yb - B.height / 2), a1 = ring(k + 1, yb - B.height / 2), b1 = ring(k + 1, yb + B.height / 2), b0 = ring(k, yb + B.height / 2);
    const mid = (k + 0.5) / N * 2 * Math.PI, n = [Math.cos(mid), 0, Math.sin(mid)];
    quad(a0, a1, b1, b0, n, B.grey, hipsJ);
    // (Its top and bottom edges, the leather's thickness.)
    quad(ring(k, yb + B.height / 2, -B.thick), ring(k + 1, yb + B.height / 2, -B.thick), b1, b0, [0, 1, 0], B.grey, hipsJ);
    quad(ring(k, yb - B.height / 2, -B.thick), ring(k + 1, yb - B.height / 2, -B.thick), a1, a0, [0, -1, 0], B.grey, hipsJ);
  }
  // The buckle in front, the holster on the right hip, the radio on the left.
  // (``deg`` from straight ahead round to the wearer's right: 90 the right hip, -90 the left.)
  const onBelt = (deg) => {
    const t = deg * Math.PI / 180, dx = -left * Math.sin(t), dz = front * Math.cos(t);
    const k = ((Math.round((Math.atan2(dz, dx) / (2 * Math.PI)) * N) % N) + N) % N, p = ring(k, yb);
    return { p, w: norm([p[0] - cx, 0, p[2] - cz]) };
  };
  const up = [0, 1, 0];
  const across = (w) => norm(cross(up, w));
  { const { p, w } = onBelt(0), U = G.buckle; box(p, across(w), up, w, U.w / 2, U.h / 2, U.d / 2 + 0.004, U.grey, hipsJ); }
  { const H = G.holster, { p, w } = onBelt(H.at_deg); box([p[0] + w[0] * H.d / 2, yb - H.h / 2 + B.height / 2, p[2] + w[2] * H.d / 2], across(w), up, w, H.w / 2, H.h / 2, H.d / 2, H.grey, hipsJ); }
  { const H = G.radio, { p, w } = onBelt(H.at_deg); box([p[0] + w[0] * H.d / 2, yb + 0.01, p[2] + w[2] * H.d / 2], across(w), up, w, H.w / 2, H.h / 2, H.d / 2, H.grey, hipsJ); }

  // ---- the badge, on the left breast -------------------------------------------------------------
  const armY = (bones.leftArm[1] + bones.rightArm[1]) / 2;
  {
    const S = G.badge, y = armY - S.below_arm, x = cx + left * S.aside;
    const chest = near(y, 0.025, x, 0.03);
    const z = chest.length ? (front > 0 ? Math.max(...chest.map((p) => p[2])) : Math.min(...chest.map((p) => p[2]))) : cz + front * 0.12;
    const c = [x, y, z + front * (S.clear + S.d / 2)], w = [0, 0, front], u = norm(cross(up, w));
    // A shield: a box, its corners cut at the foot by a point below.
    box(c, u, up, w, S.w / 2, S.h / 2 * 0.75, S.d / 2, 1, chestJ);
    const tip = [c[0], c[1] - S.h / 2, c[2] + w[2] * S.d / 2], l = [c[0] - u[0] * S.w / 2, c[1] - S.h * 0.375, c[2] + w[2] * S.d / 2], rr = [c[0] + u[0] * S.w / 2, c[1] - S.h * 0.375, c[2] + w[2] * S.d / 2];
    quad(l, rr, tip, tip, w, 1, chestJ);
  }

  // ---- "POLICE" across the back --------------------------------------------------------------------
  {
    const T = G.letters, y = armY - T.below_arm, back = near(y, 0.025, cx, 0.05);
    const z = back.length ? (front > 0 ? Math.min(...back.map((p) => p[2])) : Math.max(...back.map((p) => p[2]))) : cz - front * 0.12;
    const n = [0, 0, -front];
    // (Read from behind: the letters run to the wearer's right, as the one behind sees them.)
    const run = [-left, 0, 0], cell = T.h / 5, width = T.text.length * 3 * cell + (T.text.length - 1) * T.gap;
    let x0 = cx - run[0] * width / 2;
    const zz = z - front * T.clear;
    for (const ch of T.text) {
      for (const [a, b, c, d] of LETTERS[ch] || []) {
        const P = (gx, gy) => [x0 + run[0] * gx * cell, y - T.h / 2 + gy * cell, zz];
        quad(P(a, b), P(c, b), P(c, d), P(a, d), n, T.grey, chestJ);
      }
      x0 += run[0] * (3 * cell + T.gap);
    }
  }
  return { ...out, triangles: out.index.length / 3 };
}
