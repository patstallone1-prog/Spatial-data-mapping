// Potted plants indoors: which real plant stands in a pot, and how large (the owner, 1 January 2027: "make sure none of
// the decorative bushes in stores are those single shape green blobs but are all actual bushes").
//
// The plants are scans and models (docs/interior-assets/house-plants/, put together by tools/plants/house_plants.mjs).
// A plant keeps its own shape: it is made larger or smaller, at most STRETCH taller than wide, until it fills the
// place it is given without leaning into what stands round it. Used by the page and tools/unreal/room_plants.mjs.

export const FILE = "house-plants/house-plants.glb";
//: node: [its height, how far its leaves reach from the stem], metres, as it lies in the file (tests/house_plants.test.mjs).
export const SIZES = Object.freeze({
  "fern-0": [0.428, 0.757], "fern-1": [0.349, 0.509], "fern-2": [0.287, 0.349], "fern-3": [0.213, 0.399], "gazania-0": [0.1, 0.141],
  "ursinia-0": [0.148, 0.14], "ursinia-1": [0.132, 0.106], "empodium-0": [0.168, 0.121], "lavender-0": [0.384, 0.257], "lavender-1": [0.391, 0.261],
  "hydrangea-0": [0.481, 0.325], "hydrangea-1": [0.477, 0.311], "dracaena-0": [1.032, 0.401], "dracaena-1": [0.845, 0.328], "dracaena-2": [1.188, 0.461],
  "bush-0": [0.22, 0.153], "bush-1": [0.228, 0.123], "pot": [0.155, 0.084], "soil": [0.154, 0.082],
});
//: What stands on a floor and what on a shelf, and how often each is seen. (No clipped box: a ball of leaves is a green ball again from across a shop.)
const TALL = [["dracaena", 32], ["bush", 30], ["fern", 20], ["hydrangea", 10], ["lavender", 8]];
const SMALL = [["fern-2", 24], ["fern-3", 24], ["gazania-0", 18], ["ursinia-1", 12], ["ursinia-0", 10], ["empodium-0", 12]];
const ON_A_FLOOR = ["fern-0", "fern-1", "bush-0", "bush-1", "dracaena-0", "dracaena-1", "dracaena-2", "hydrangea-0", "hydrangea-1", "lavender-0", "lavender-1"];
//: The pots' colours over the scan's own grey, linear.
export const POTS = Object.freeze([[0.86, 0.42, 0.26], [1, 1, 1], [0.1, 0.11, 0.12]]);
const SHELF_M = 0.45, STRETCH = 1.3;
//: How much of a plant's height is its pot, and the pot's width by the plant's.
const POT = { high: 0.32, wide: 0.64 };
//: A plant shorter than this share of the room over its pot looks lost in it; another kind is taken.
const LEAST = 0.35;

export function hashOf(text) {
  let h = 2166136261;
  for (const c of String(text)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}
//: [across, up] for a plant with ``room`` over its pot and ``reach`` to each side.
function fitted(node, room, reach) {
  const [tall, wide] = SIZES[node], across = Math.min(reach / wide, room / tall), up = Math.min(room / tall, across * STRETCH);
  return [across, up];
}
/** The plant named ``id`` in a place ``w`` wide, ``h`` high and ``d`` deep: {node, scale: [x, y, z], y, yaw, pot: {scale, colour}}
 *  (the file's ``soil``, the stones in the pot, wears the pot's scale).
 *  ``reach``: how far its leaves may go from the middle (m), where that is known. */
export function housePlant(id, [w, h, d], reach = Math.max(w, d) * 0.58) {
  const small = h < SHELF_M, potHigh = h * POT.high, potWide = Math.min(w, d) * POT.wide, room = h - potHigh, all = [];
  for (const [kind, share] of small ? SMALL : TALL) {
    const nodes = small ? [kind] : ON_A_FLOOR.filter((n) => n.startsWith(`${kind}-`));
    for (const node of nodes) all.push({ node, share: share / nodes.length, high: fitted(node, room, reach)[1] * SIZES[node][0] / room });
  }
  const tallest = Math.max(...all.map((a) => a.high)), may = all.filter((a) => a.high >= Math.min(LEAST, tallest));
  let x = hashOf(`${id}:plant`) * may.reduce((a, b) => a + b.share, 0), node = may.at(-1).node;
  for (const a of may) { x -= a.share; if (x <= 0) { node = a.node; break; } }
  const [across, up] = fitted(node, room * (0.9 + 0.1 * hashOf(`${id}:tall`)), reach), [ph, pr] = SIZES.pot, k = potWide / 2 / pr;
  return { node, scale: [across, up, across], y: potHigh * 0.9, yaw: hashOf(`${id}:turn`) * Math.PI * 2, pot: { scale: [k, potHigh / ph, k], colour: POTS[Math.floor(hashOf(`${id}:pot`) * POTS.length)] } };
}

const TONED = new WeakMap();
//: The pot, the stones in it and the plant as the page draws them, out of the file's ``scene``; its geometry is every room's.
export function plantGroup(THREE, scene, got) {
  const g = new THREE.Group(), put = (name, scale, y, yaw, tone) => {
    const from = scene.getObjectByName(name); if (!from) throw new Error(`${FILE} has no ${name}`);
    const holder = new THREE.Group(); holder.scale.set(...scale); holder.position.y = y; holder.rotation.y = yaw; holder.add(from.clone(true)); g.add(holder);
    holder.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = o.receiveShadow = true; o.userData.sharedInteriorAsset = true;
      if (!tone || tone.every((v) => v === 1)) return;
      const key = tone.join(), all = TONED.get(o.material) || TONED.set(o.material, new Map()).get(o.material);
      if (!all.has(key)) { const m = o.material.clone(); m.color.setRGB(...tone); all.set(key, m); }
      o.material = all.get(key);
    });
  };
  put("pot", got.pot.scale, 0, 0, got.pot.colour); put("soil", got.pot.scale, 0, got.yaw); put(got.node, got.scale, got.y, got.yaw);
  return g;
}
