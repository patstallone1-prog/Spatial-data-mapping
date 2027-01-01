// What of a room's furniture goes into the tiles (tools/unreal/export_tiles.mjs). A home keeps to a number
// of triangles, the smallest pieces left out first -- but never its floors and walls, and never what one
// eats at, sleeps in or sits on (a kitchen without its table, docs/175). A store or a restaurant keeps
// everything: one is meant to look round in it, and from the street only what the glass shows is drawn.
const NEEDED = /\b(bed|bunk|crib|table|desk|chair|armchair|sofa|couch|seat|stool|bench|ottoman|banquette|booth|counter|toilet|bathtub|shower|sink|cooker|stove|fridge|refrigerator)s?\b/i;
//: The most triangles one needed piece keeps past the budget: thinned to it, not left out.
const NEEDED_TRIANGLES = 1500;
//: Whether a piece is one a home is not a home without: by what it, or what it is part of, is called.
export function needed(o, root) {
  for (let p = o; p && p !== root.parent; p = p.parent) {
    const role = String(p.userData?.surface || "").match(/^furnishing:(.+)$/)?.[1];
    if (role) return NEEDED.test(role.replace(/_/g, " ").replace(/(table|desk) (lamp|clock|decor)/g, ""));
  }
  return false;
}
//: The potted plant a piece is part of, or null.
function plantOf(o, root) {
  for (let p = o; p && p !== root.parent; p = p.parent) if (/^furnishing:plant(_small)?$/.test(String(p.userData?.surface || ""))) return p;
  return null;
}
//: ``geometry`` with about ``most`` triangles, its vertices as they were (``S``: meshoptimizer's simplifier).
const THINNED = new WeakMap();
function thinned(THREE, S, geometry, most) {
  if (THINNED.has(geometry)) return THINNED.get(geometry);
  const P = geometry.getAttribute("position"), at = new Float32Array(P.count * 3);
  for (let i = 0; i < P.count; i += 1) { at[i * 3] = P.getX(i); at[i * 3 + 1] = P.getY(i); at[i * 3 + 2] = P.getZ(i); }
  const index = geometry.index ? Uint32Array.from(geometry.index.array) : Uint32Array.from({ length: P.count }, (_, i) => i);
  let [out] = S.simplify(index, at, 3, most * 3, 0.05, ["LockBorder"]);
  if (out.length > most * 4.5) [out] = S.simplify(index, at, 3, most * 3, 0.1);
  const g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(geometry.attributes)) g.setAttribute(name, a);
  g.setIndex(new THREE.BufferAttribute(out, 1)); g.userData = { ...geometry.userData };
  THINNED.set(geometry, g);
  return g;
}
//: Marks what is left out (userData.exportSkip) and returns how many pieces were. ``holds(o)``: whether a
//: piece carries or stops a walker. ``simplify``: meshoptimizer's MeshoptSimplifier, ready. ``everything``: a store's room.
export function roomBudget(THREE, group, { budget = 12000, holds = () => false, simplify = null, everything = false } = {}) {
  if (everything) return 0;
  const box = new THREE.Box3(), size = new THREE.Vector3(), pieces = [];
  group.updateMatrixWorld(true);
  group.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    const pos = o.geometry.getAttribute("position"); if (!pos) return;
    const tris = (o.geometry.index ? o.geometry.index.count : pos.count) / 3 * (o.isInstancedMesh ? o.count : 1);
    box.setFromObject(o).getSize(size);
    const held = holds(o), need = !held && needed(o, group);
    // (A potted plant goes or stays whole: its pot, the smaller part, was left out and the leaves hung in the air, 119 times.)
    const pot = plantOf(o, group), with_ = pot && pieces.find((p) => p.pot === pot);
    if (with_) { with_.all.push(o); with_.tris += tris; box.union(with_.box).getSize(size); with_.box.copy(box); with_.volume = Math.max(size.x, 0.01) * Math.max(size.y, 0.01) * Math.max(size.z, 0.01); return; }
    pieces.push({ o, all: [o], pot, box: box.clone(), tris, held, need, rank: held ? 2 : need ? 1 : 0, volume: Math.max(size.x, 0.01) * Math.max(size.y, 0.01) * Math.max(size.z, 0.01) });
  });
  pieces.sort((a, b) => b.rank - a.rank || b.volume - a.volume);
  let used = 0, out = 0;
  for (const p of pieces) {
    const over = used + p.tris > budget && used > 0 && !p.held;
    if (over && !p.need) { for (const o of p.all) o.userData.exportSkip = true; out += p.all.length; continue; }
    const n = p.o.isInstancedMesh ? p.o.count : 1;
    if (over && simplify && !p.o.geometry.groups?.length && p.tris / n > NEEDED_TRIANGLES) { p.o.geometry = thinned(THREE, simplify, p.o.geometry, NEEDED_TRIANGLES); used += p.o.geometry.index.count / 3 * n; } else used += p.tris;
  }
  return out;
}
