// What a crash leaves, for the page: the car's marks as the two bodies' meeting worked them out
// (bodies.mjs meet -> crash.mjs impactOn), what becomes of the thing it hit (left standing, left
// leaning, laid down, broken through, knocked along), and the small stuff that really does come
// off in a crash -- glass dice from a tempered pane, chips of render or brick from a wall, splinters
// from a fence. Never parts: nothing a hand would take for a thing dropped (the owner, 2026-11-28:
// "items are getting dropped when they crash which shouldn't happen").
//
// carMeets and thingFate are pure (tests/city_crash_effects.test.mjs). createShards draws: one
// instanced mesh and one material for every fragment there will ever be, no garbage in a frame.

import { BODIES } from "./bodies.mjs";

//: What becomes of the struck thing, in the page's terms, from the meeting's word for it.
const FATE = {
  holds: "stands", marked: "stands", scratched: "stands", dented: "stands", nothing: "stands", brushed: "stands",
  cracked: "cracked", bowed: "cracked", breached: "breached",
  bent: "leans", leaning: "leans", rocked: "stands",
  folded: "down", torn_out: "down", uprooted: "down", snapped: "down", sheared: "down", torn_off: "down", tipped: "down", flattened: "down",
  shattered: "gone", broken: "gone",
  slid: "moved", rolled: "moved", nudged: "moved", crumpled: "stands",
};
//: What flies from a struck thing of each family of stuff: [kind of shard, how many for a kilogram freed, the most].
const BITS = { glass: ["glass", 60, 90], stone: ["chip", 1.2, 40], ceramic: ["chip", 20, 40], wood: ["splinter", 2.5, 30], polymer: ["chip", 6, 16], metal: ["chip", 0, 0], soil: ["chip", 1, 10] };

//: ``model`` (its ``dims``, mass ``kg``) driven at ``speed`` (m/s) with its ``zone`` leading into
//: ``target`` (a body, or a ref and ``opt`` for B.body). ``bias``: where across that end the thing
//: is (-1 its left .. 1 its right). Returns { r (the meeting), where (for impactOn and the
//: books: zone, bias, at, level, glass, wide, scratched), after_mps (the car's speed after, with
//: its sign: + on, - back), dv_mps (what the people in it felt), fate, tilt_deg, bits, text }.
export function carMeets(B, { model = "sedan", dims = null, kg = null, kind = null, speed = 0, zone = "front", bias = 0, target, opt = null, struck_zone = null, sliding = false } = {}) {
  const P = B.body(`vehicle:${model}`, { dims, kg, kind, moving: true }), Q = typeof target === "string" || !target?.__body ? B.body(target, opt || {}) : target;
  const r = B.meet(P, Q, { speed_mps: Math.abs(speed), zone, struck_zone: struck_zone ?? undefined, sliding });
  const across = zone === "left" || zone === "right" ? P.size.d : P.size.w;
  const facing = Q.wall || Q.post || Q.vehicle ? across : Math.min(across, (Q.size?.w ?? 0.3) + BODIES.spread_m + BODIES.spread_per_m * (r.lead.crush_m || 0));
  const where = { zone, bias: Math.max(-1, Math.min(1, bias)), at: 0, level: +(r.lead.level || 0).toFixed(3), glass: (r.lead.glass || []).map((g) => g.pane), wide: +(facing / across).toFixed(2), scratched: r.lead.whole !== "holds" };
  const fate = FATE[r.struck.whole] || "stands";
  const out = { r, where, after_mps: r.lead.speed_after_mps, dv_mps: Math.abs(speed) - Math.max(0, r.lead.speed_after_mps), decel_g: r.decel_g, fate,
    tilt_deg: fate === "leans" ? r.struck.bend_deg || 12 : fate === "down" ? 86 : 0, moved_m: r.struck.moved_m || 0, hole_m2: r.struck.hole_m2 || 0,
    struck: r.struck.whole, lead: r.lead.whole, releases: r.struck.releases || null, sheds_kg: r.struck.sheds_kg || 0, text: r.text, bits: [] };
  // The small stuff: the car's own glass that went, and what broke off the thing.
  for (const g of r.lead.glass || []) if (g.how === "shattered") out.bits.push({ kind: "glass", n: 70, from: "car", pane: g.pane });
  const frag = r.struck.fragments, fam = frag?.of ? B.body({ name: "x", substance: frag.of, kg: 1, size_m: [0.1, 0.1, 0.1], hold: { kind: "loose" }, form: { shape: "box", section: { b_m: 0.1, h_m: 0.1 }, span_m: 0.1 } }).stats.layers.at(-1).family : null;
  if (frag && BITS[fam] && (frag.kg ?? 0) > 0) { const [k, per, most] = BITS[fam]; const n = Math.min(most, Math.round((frag.kg || 1) * per)); if (n > 0) out.bits.push({ kind: k, n, from: "thing" }); }
  else if (fate === "down" && Q.stats && BITS[Q.stats.layers.at(-1).family]?.[0] === "splinter") out.bits.push({ kind: "splinter", n: 12, from: "thing" });
  return out;
}

//: The harm to those in a car from the change of speed it went through (m/s): none under
//: ``over`` (rules vitals.health.crash_over_ms), ``per`` a point for each m/s past it.
export const crashHarm = (dv, over, per) => Math.max(0, Math.round((dv - over) * per));

// ---- drawn: the fragments ---------------------------------------------------------------------------

const LOOK = { glass: { size: [0.012, 0.03], colour: [0.78, 0.9, 0.86] }, chip: { size: [0.03, 0.09], colour: [0.62, 0.58, 0.52] }, splinter: { size: [0.02, 0.05], colour: [0.6, 0.45, 0.28], long: 5 }, plastic: { size: [0.02, 0.06], colour: [0.12, 0.12, 0.13] },
  // (What a bumped shelf sheds: small packets and tins, by eye.)
  goods: { size: [0.07, 0.13], colour: [0.75, 0.55, 0.35], vary: true } };
//: The fragments: ``max`` of them at most, the oldest lying ones giving way to new. ``groundAt``:
//: the road's height at (x, z).
export function createShards(THREE, { parent, groundAt, max = 360, life_s = 90 } = {}) {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const mesh = new THREE.InstancedMesh(geo, mat, max);
  mesh.name = "city-shards"; mesh.count = 0; mesh.frustumCulled = false; mesh.castShadow = false;
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
  parent.add(mesh);
  // x, y, z, vx, vy, vz, sx, sy, sz, yaw, spin, born (s): flat, no object for a piece.
  const N = 12, S = new Float32Array(max * N), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), SC = new THREE.Vector3(), C = new THREE.Color();
  let n = 0, clock = 0, awake = 0, seed = 1;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const put = (i) => { const o = i * N; E.set(S[o + 9] * 0.7, S[o + 9], S[o + 9] * 0.3); Q.setFromEuler(E); M.compose(V.set(S[o], S[o + 1], S[o + 2]), Q, SC.set(S[o + 6], S[o + 7], S[o + 8])); mesh.setMatrixAt(i, M); };
  //: ``count`` pieces of ``kind`` from (x, y, z), thrown the way (dx, dz) at about ``speed``.
  function burst(kind, x, y, z, dx, dz, speed, count) {
    const L = LOOK[kind] || LOOK.chip;
    for (let k = 0; k < count; k += 1) {
      let i = n;
      if (n < max) n += 1; else i = Math.floor(rnd() * max);   // (full: one already lying is taken)
      const o = i * N, a = Math.atan2(dx, dz) + (rnd() - 0.5) * 1.6, v = speed * (0.15 + 0.5 * rnd());
      S[o] = x + (rnd() - 0.5) * 0.5; S[o + 1] = y + rnd() * 0.3; S[o + 2] = z + (rnd() - 0.5) * 0.5;
      S[o + 3] = Math.sin(a) * v; S[o + 4] = 0.5 + rnd() * 2.2; S[o + 5] = Math.cos(a) * v;
      const s = L.size[0] + rnd() * (L.size[1] - L.size[0]);
      S[o + 6] = s * (L.long || 1); S[o + 7] = s * (kind === "glass" ? 0.9 : 0.5); S[o + 8] = s;
      S[o + 9] = rnd() * 6.28; S[o + 10] = (rnd() - 0.5) * 14; S[o + 11] = clock;
      if (L.vary) mesh.setColorAt(i, C.setHSL(rnd(), 0.5, 0.5));
      else mesh.setColorAt(i, C.setRGB(L.colour[0] * (0.85 + 0.3 * rnd()), L.colour[1] * (0.85 + 0.3 * rnd()), L.colour[2] * (0.85 + 0.3 * rnd())));
      put(i);
    }
    mesh.count = n; awake = n; mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true;
  }
  //: A frame on: those still moving fall, land, skid and lie; those lying cost nothing.
  function step(dt) {
    clock += dt;
    if (!awake) {
      // (Nothing moving: once in a while the old ones are swept up.)
      if (n && clock - S[11] > life_s && Math.floor(clock) !== Math.floor(clock - dt)) { n = 0; mesh.count = 0; }
      return 0;
    }
    let moving = 0;
    for (let i = 0; i < n; i += 1) {
      const o = i * N;
      if (S[o + 3] === 0 && S[o + 4] === 0 && S[o + 5] === 0) continue;
      S[o + 4] -= 9.81 * dt;
      S[o] += S[o + 3] * dt; S[o + 1] += S[o + 4] * dt; S[o + 2] += S[o + 5] * dt; S[o + 9] += S[o + 10] * dt;
      const g = groundAt(S[o], S[o + 2]) + S[o + 7] * 0.5;
      if (S[o + 1] <= g) {
        S[o + 1] = g; S[o + 3] *= 0.45; S[o + 5] *= 0.45; S[o + 10] *= 0.4;
        if (Math.abs(S[o + 4]) > 1.2) S[o + 4] = -S[o + 4] * 0.25; else { S[o + 4] = 0; if (Math.hypot(S[o + 3], S[o + 5]) < 0.25) { S[o + 3] = 0; S[o + 5] = 0; } }
      }
      put(i);
      if (S[o + 3] !== 0 || S[o + 4] !== 0 || S[o + 5] !== 0) moving += 1;
    }
    awake = moving;
    mesh.instanceMatrix.needsUpdate = true;
    return moving;
  }
  return { mesh, material: mat, burst, step, count: () => n, awake: () => awake, clear() { n = 0; awake = 0; mesh.count = 0; }, dispose() { mesh.removeFromParent(); geo.dispose(); mat.dispose(); } };
}
