// A blow on a car from someone on foot: a fist, or what they swing. Where on the car the fist
// meets it (its side glass above the waist line, its bodywork below it and at its ends), and what
// the blow does there -- the material engine's strike (mechanics.mjs) on the catalogue's own car
// parts (object-catalogue.json mechanics.forms: vehicle.glass, 4 mm tempered, which goes all at
// once into dice; vehicle.body, 0.8 mm painted steel, which a fist does not dent).
//
// The owner, 12-04: "i just want correct collisions whether punching a car window or a person".
// A car was not something a punch could be aimed at: X went for the nearest person or street
// thing and passed a car by. Pure: no three.js, no clock (tests/car_strike.test.mjs).
import { impactZone } from "./crash.mjs";

export const CAR_STRIKE = Object.freeze({
  //: The waist line and the roof as shares of the car's height: glass between them, metal below.
  belt: 0.62, roof: 0.95,
  //: The side glass stands in from the widest of the body at its middle (m): the tumblehome.
  inset_m: 0.07,
  //: The side glass runs from this share of the length ahead of the middle to this share behind
  //: it (the A pillar to the C pillar); ahead of and behind that, the sides are metal.
  cabin: [-0.22, 0.3],
  //: How near the fist must come to the surface to have met it (m).
  touch_m: 0.04,
});

//: (x, z) in a car's own frame: ``lx`` to its right, ``lz`` to its rear (crash.mjs impactZone).
export function carFrame(v, x, z) {
  const fx = -Math.sin(v.yaw || 0), fz = -Math.cos(v.yaw || 0), dx = x - v.x, dz = z - v.z;
  return { lx: dx * -fz + dz * fx, lz: -(dx * fx + dz * fz) };
}
//: Back to the world from the car's frame.
export function carToWorld(v, lx, lz) {
  const fx = -Math.sin(v.yaw || 0), fz = -Math.cos(v.yaw || 0);
  // right = (-fz, fx), rear = (-fx, -fz)
  return { x: v.x + lx * -fz + lz * -fx, z: v.z + lx * fx + lz * -fz };
}

//: The part of a car at a point of its surface, ``y`` metres above the ground it stands on:
//: {part: "glass" | "body", pane: "left" | "right" | null, zone}. Only the side glass is within
//: a fist's reach of someone standing by a car; the windscreen and the rear window lie back over
//: the bonnet and the boot.
export function carPart(dims, lx, lz, y) {
  const [w, h, l] = dims, Z = impactZone(lx, lz, dims);
  const side = Z.zone === "left" || Z.zone === "right";
  const s = lz / l, glass = side && y >= CAR_STRIKE.belt * h && y <= CAR_STRIKE.roof * h && s >= CAR_STRIKE.cabin[0] && s <= CAR_STRIKE.cabin[1];
  return { part: glass ? "glass" : "body", pane: glass ? Z.zone : null, zone: Z.zone, bias: Z.bias, at: Z.at };
}

//: How far a point is from a car's surface (m: + outside, - inside), at height ``y``: the box of
//: its width and length, the glass ``inset_m`` in from the body's side above the waist line.
//: Also the part there and the nearest point of the surface in the world.
export function carGap(v, dims, x, z, y) {
  const [w, h, l] = dims, { lx, lz } = carFrame(v, x, z);
  const glassBand = y >= CAR_STRIKE.belt * h && y <= CAR_STRIKE.roof * h;
  const hw = w / 2 - (glassBand && Math.abs(lz / l - (CAR_STRIKE.cabin[0] + CAR_STRIKE.cabin[1]) / 2) <= (CAR_STRIKE.cabin[1] - CAR_STRIKE.cabin[0]) / 2 ? CAR_STRIKE.inset_m : 0);
  const hl = l / 2, ax = Math.abs(lx), az = Math.abs(lz);
  const ex = ax - hw, ez = az - hl;
  const gap = ex > 0 || ez > 0 ? Math.hypot(Math.max(0, ex), Math.max(0, ez)) : Math.max(ex, ez);
  // The nearest point of the surface: clamped onto the box, or out to its nearer face from inside.
  let sx = Math.max(-hw, Math.min(hw, lx)), sz = Math.max(-hl, Math.min(hl, lz));
  if (!(ex > 0 || ez > 0)) { if (ex > ez) sx = Math.sign(lx || 1) * hw; else sz = Math.sign(lz || 1) * hl; }
  const at = carToWorld(v, sx, sz);
  return { gap, lx, lz, sx, sz, x: at.x, z: at.z, ...carPart(dims, sx, sz, y) };
}

//: What a blow does to the part it meets (mechanics.mjs strike, with the catalogue's form of it):
//: {outcome, broke, cracked, force_n, body}. ``tool``: an engine implement (M.tool), ``joules``
//: the blow's energy, ``part`` carGap's, ``prior`` that pane's body after earlier blows (they add
//: up: strength_left), ``forms`` the catalogue's mechanics.forms, ``bodySubstance`` the steel's.
//: Tempered glass does not hold a crack: what cracks it, breaks it into dice.
export function carBlow(M, { tool, joules, part, prior = null, forms = {}, bodySubstance = "mild_steel" }) {
  const glass = part.part === "glass";
  const f = forms[glass ? "vehicle.glass" : "vehicle.body"] || {};
  const body = prior || M.body({ substance: glass ? f.substance || "glass_tempered" : bodySubstance, shape: "plate",
    thickness_m: f.section?.h_m ?? (glass ? 0.004 : 0.0008), span_m: f.span_m ?? (glass ? 0.8 : 0.6), fixed: true });
  const r = M.strike(tool, body, { feature: "face", energy_j: Math.max(0, joules), mode: "swing" });
  const broke = glass && (r.outcome === "shatter" || r.outcome === "crack" || r.outcome === "through" || Boolean(r.broken));
  return { outcome: r.outcome, broke, dented: !glass && r.outcome === "dent", dent_m: !glass && r.outcome === "dent" ? r.depth_m || 0 : 0, force_n: Math.round(r.force_n || 0), body: r.body };
}
