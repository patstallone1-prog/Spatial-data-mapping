// The page's ground is painted blue where the map has water, and lies two centimetres under the sea: in
// Unreal, whose water is drawn over it, that was a painted floor one stood on, not a bay. The blue
// ground goes down to a sea bed (3 m under) in the colour of wet sand; the shore runs down to it.
import * as THREE from "three";

export const BED_M = 3, SHORE_M = 0.6;
export const waterBlue = (r, g, b) => b > r * 1.25 && b >= g * 0.98;
export const bedColour = (g) => [g * 0.8, g * 0.8, g * 0.55];

//: The geometry itself where it has no water; else a copy with its own heights and colours. `lift` is what its place adds to y.
export function seabed(geometry, lift = 0) {
  const at = geometry.getAttribute("position"), colour = geometry.getAttribute("color");
  if (!colour) return geometry;
  const wet = [];
  for (let i = 0; i < at.count; i += 1) if (at.getY(i) + lift < SHORE_M && waterBlue(colour.getX(i), colour.getY(i), colour.getZ(i))) wet.push(i);
  if (!wet.length) return geometry;
  const out = geometry.clone(), p = new THREE.Float32BufferAttribute(at.count * 3, 3), c = new THREE.Float32BufferAttribute(at.count * 3, 3);
  for (let i = 0; i < at.count; i += 1) { p.setXYZ(i, at.getX(i), at.getY(i), at.getZ(i)); c.setXYZ(i, colour.getX(i), colour.getY(i), colour.getZ(i)); }
  for (const i of wet) { p.setY(i, at.getY(i) - BED_M); c.setXYZ(i, ...bedColour(colour.getY(i))); }
  out.setAttribute("position", p); out.setAttribute("color", c);
  return out;
}

//: A pier's deck and a quay's paving are draped on the ground, and dipped with it to the sea's level: what lies under
//: DECK_M in the world is brought up to it (UKerbsideWaterWaves.LiftDeck does the same to a finished map).
export const DECKS = { pier: 0.42, plaza: 0.46 };
export function dryDeck(geometry, named, lift = 0) {
  const least = DECKS[named], at = geometry.getAttribute("position");
  if (!least) return geometry;
  // (Only what is at the sea's own level: a plaza by a beach, a hand over it, is left.)
  const low = []; for (let i = 0; i < at.count; i += 1) if (at.getY(i) + lift < 0.05) low.push(i);
  if (!low.length) return geometry;
  const out = geometry.clone(), p = new THREE.Float32BufferAttribute(at.count * 3, 3);
  for (let i = 0; i < at.count; i += 1) p.setXYZ(i, at.getX(i), at.getY(i), at.getZ(i));
  for (const i of low) p.setY(i, least - lift);
  out.setAttribute("position", p);
  return out;
}
