// The owner's Spawn furniture in the inferred houses (docs/interior-assets/spawn/home-kit.mjs).
//
// A house keeps the plan the interior engine made: every piece where it was put, its size. What
// changes is the model drawn in it. For each piece whose role the Spawn kit has, a Spawn model is
// drawn instead when its proportions suit the piece's box (the renderer stretches a model to the
// box exactly, so only a near fit looks right), the same design for a role all through the house
// as the engine does. A piece no Spawn model fits keeps its own model, and so, for variety, does
// a share of the houses' pieces of each role (KEEP_SHARE), unless it was only the engine's
// own drawn stand-in (``procedural``), which a Spawn model always replaces where one fits.
import { HOME_KIT } from "../interior-assets/spawn/home-kit.mjs";

//: Per role: the most the model may be stretched out of its own proportions (the largest axis
//: scale over the smallest), and how far it may be scaled overall. Thin axes (a picture's depth,
//: a rug's height) are not compared.
export const FIT = { stretch: 1.32, scale: [0.6, 1.55], thin_m: 0.14,
  scaleFor: { wall_art: [0.25, 1.6], rug: [0.45, 1.8], table_lamp: [0.5, 1.8], ceiling_lamp: [0.5, 1.6] } };
//: Of a house's roles, how many keep the engine's own model (the owner: "keep any good quality
//: preexisting furniture for variety").
export const KEEP_SHARE = 0.2;
//: Roles a house mixes piece by piece (each picture its own); the rest keep one design a house.
const MIXED = new Set(["wall_art", "rug", "table_lamp"]);

const byRole = new Map();
for (const piece of HOME_KIT) { if (!byRole.has(piece.role)) byRole.set(piece.role, []); byRole.get(piece.role).push(piece); }

function hash(text) { let h = 2166136261; for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

//: Whether a kit piece suits a box [w, h, d] (the renderer's order: width, height, depth).
//: Pieces nothing stands on, fitted by their footprint alone and drawn at the Spawn model's own
//: height (scaled with it): a plan's bed box is the frame and mattress, 0.85 m, where a Spawn
//: bed stands 1.35 m to the top of its headboard. Everything else keeps the plan's height, so
//: what stands on it (a lamp, a plate) stays on it.
export const OWN_HEIGHT = new Set(["bed", "sofa", "armchair", "dining_chair"]);
export function fits(piece, size, role) {
  const [kw, kh, kd] = piece.dimensions_m, [w, h, d] = size;
  const scales = [];
  const axes = OWN_HEIGHT.has(role) ? [[w, kw], [d, kd]] : [[w, kw], [h, kh], [d, kd]];
  for (const [mine, theirs] of axes) if (mine > FIT.thin_m && theirs > FIT.thin_m) scales.push(mine / theirs);
  if (!scales.length) return false;
  const lo = Math.min(...scales), hi = Math.max(...scales), [a, b] = FIT.scaleFor[role] || FIT.scale;
  return hi / lo <= FIT.stretch && lo >= a && hi <= b;
}

export function spawnAssetFor(o, houseId) {
  const pieces = byRole.get(o.role);
  if (!pieces || !o.size_m) return null;
  const seed = MIXED.has(o.role) ? `${houseId}:${o.id}` : `${houseId}:${o.role}`;
  if (!o.asset?.procedural && (hash(seed + ":keep") % 1000) / 1000 < KEEP_SHARE) return null;
  const suit = pieces.filter((p) => fits(p, o.size_m, o.role));
  if (!suit.length) return null;
  // (The nearest in size, two to choose between: a king-size plan gets a suite's bed.)
  const gap = (p) => Math.abs(Math.log(p.dimensions_m[0] / o.size_m[0])) + Math.abs(Math.log(p.dimensions_m[2] / o.size_m[2]));
  const near = [...suit].sort((a, b) => gap(a) - gap(b) || a.id.localeCompare(b.id));
  const best = gap(near[0]), close = near.filter((p) => gap(p) <= best + 0.06);
  const piece = close[hash(seed) % close.length];
  // (Its own height, in the scale its footprint is drawn at.)
  const height = OWN_HEIGHT.has(o.role) ? +(piece.dimensions_m[1] * Math.sqrt(o.size_m[0] / piece.dimensions_m[0] * o.size_m[2] / piece.dimensions_m[2])).toFixed(3) : null;
  // (In the Unreal export every building's rooms are held to a triangle budget, and its heap to a
  // district's: the far model, a tenth of the near one, is what is cut there.)
  const far = Boolean(globalThis.__kerbsideRoomFarModels);
  return { height, id: piece.id, role: piece.role, model: far ? piece.far_model : piece.model, far_model: piece.far_model, license: "project",
    source: "https://www.spawn.co/", attribution: "the owner's Spawn world", dimensions_m: piece.dimensions_m, kit: "spawn-home", was: o.asset?.id || null };
}

//: The house with Spawn models drawn where they fit (a copy: the stored house is not changed).
export function withSpawnFurniture(house) {
  if (!house?.storeys) return house;
  const houseId = String(house.id || "");
  let swapped = 0;
  const storeys = house.storeys.map((f) => ({ ...f, objects: (f.objects || []).map((o) => {
    // (A piece the engine draws itself -- its parametric bed or sofa -- is offered the Spawn one too.)
    const asset = spawnAssetFor(o, houseId);
    if (!asset) return o;
    swapped++;
    const { height, ...rest } = asset;
    return { ...o, asset: rest, size_m: height ? [o.size_m[0], height, o.size_m[2]] : o.size_m };
  }) }));
  const out = { ...house, storeys };
  Object.defineProperty(out, "spawnSwapped", { value: swapped, enumerable: false });
  return out;
}
