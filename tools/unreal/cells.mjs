// A tile's surfaces cut into squares (docs/157): Unreal streams, culls and lights a mesh whole, and
// one 250 m wide was loaded, collider and all, by anyone who stood a street away from its corner.
import * as THREE from "three";

export const CELL_M = 125;
//: A surface of fewer triangles than this in a tile stays one mesh: cutting it saves nothing and
//: costs an actor.
export const CELL_LEAST = 1500;

//: ``mesh`` as one mesh a square of ``cell`` metres (by each triangle's middle), its material shared
//: and only the vertices it uses kept; itself alone when it is small or all in one square.
export function cellsOf(mesh, { cell = CELL_M, least = CELL_LEAST } = {}) {
  const g = mesh.geometry, index = g.index, pos = g.getAttribute("position");
  if (!index || index.count / 3 < least) return [mesh];
  const cells = new Map();
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2);
    const key = `${Math.floor((pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3 / cell)}_${Math.floor((pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3 / cell)}`;
    let list = cells.get(key);
    if (!list) cells.set(key, list = []);
    list.push(a, b, c);
  }
  if (cells.size < 2) return [mesh];
  return [...cells.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, list]) => {
    const to = new Map(), from = [], ix = new Uint32Array(list.length);
    list.forEach((v, i) => { let n = to.get(v); if (n === undefined) { to.set(v, n = from.length); from.push(v); } ix[i] = n; });
    const part = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(g.attributes)) {
      const n = attribute.itemSize, out = new attribute.array.constructor(from.length * n);
      from.forEach((v, i) => { for (let k = 0; k < n; k += 1) out[i * n + k] = attribute.array[v * n + k]; });
      part.setAttribute(name, new THREE.BufferAttribute(out, n, attribute.normalized));
    }
    part.setIndex(new THREE.BufferAttribute(ix, 1));
    part.userData = g.userData;
    const m = new THREE.Mesh(part, mesh.material);
    m.name = mesh.name ? `${mesh.name}@${key}` : "";
    m.userData = mesh.userData;
    m.matrix.copy(mesh.matrix); m.matrixAutoUpdate = mesh.matrixAutoUpdate; m.position.copy(mesh.position); m.quaternion.copy(mesh.quaternion); m.scale.copy(mesh.scale);
    return m;
  });
}
