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
