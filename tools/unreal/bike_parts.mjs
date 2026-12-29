// The bicycle put together for Unreal (tools/unreal/unpack_models.mjs). In its file each part lies
// about its own pivot -- both wheels, the crank and the pedals at the bicycle's origin -- and the page
// puts them where they go as it draws them (docs/city/view.mjs, vehicles.mjs BIKE.pivots). Unreal
// draws the parts as they lie: the two wheels were one wheel, half in the ground, under a frame with
// none (the owner, 2026-12-28: "bikes were in the ground and missing a wheel").
import { BIKE } from "../../docs/city/vehicles.mjs";

const PIVOT = { wheel_front: "front_axle", wheel_rear: "rear_axle", crank: "crankset", pedal_left: "left_pedal", pedal_right: "right_pedal" };

/** Each part moved to its pivot; the pedals made one with the crank, which carries them round. What
 *  turns, as a car's wheels are told (car_wheels.mjs): { its name: [hub x, y, z, radius] }, metres.
 *  The crank turns once to the wheels' BIKE.gear: a wheel that many times as large. */
export function bikeTogether(doc) {
  const root = doc.getRoot(), nodes = new Map(root.listNodes().map((n) => [n.getName(), n]));
  for (const [name, pivot] of Object.entries(PIVOT)) {
    const node = nodes.get(name);
    if (!node) throw new Error(`the bicycle has no ${name}`);
    const at = node.getTranslation(), to = BIKE.pivots[pivot];
    node.setTranslation(at.map((v, i) => v + to[i]));
  }
  // (Their corners written where they stand, in the bicycle's own frame: a part's middle is its hub.)
  for (const name of Object.keys(PIVOT)) flatten(doc, nodes.get(name));
  const crank = nodes.get("crank").getMesh();
  for (const side of ["pedal_left", "pedal_right"]) {
    const node = nodes.get(side), mesh = node.getMesh();
    for (const part of mesh.listPrimitives()) { mesh.removePrimitive(part); crank.addPrimitive(part); }
    node.dispose(); mesh.dispose();
  }
  return {
    wheel_front: [...BIKE.pivots.front_axle, BIKE.wheel_radius], wheel_rear: [...BIKE.pivots.rear_axle, BIKE.wheel_radius],
    crank: [...BIKE.pivots.crankset, BIKE.wheel_radius * BIKE.gear],
  };
}

function flatten(doc, node) {
  const m = node.getMatrix(), moved = new Map(), e = [];
  for (const part of node.getMesh().listPrimitives()) {
    const P = part.getAttribute("POSITION");
    if (!moved.has(P)) {
      const to = new Float32Array(P.getCount() * 3);
      // (Its scale is one number and it is not turned: its normals stand.)
      for (let i = 0; i < P.getCount(); i += 1) { P.getElement(i, e); for (let a = 0; a < 3; a += 1) to[i * 3 + a] = m[a] * e[0] + m[4 + a] * e[1] + m[8 + a] * e[2] + m[12 + a]; }
      moved.set(P, doc.createAccessor().setType("VEC3").setBuffer(P.getBuffer()).setArray(to));
    }
    part.setAttribute("POSITION", moved.get(P));
  }
  node.setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]).setScale([1, 1, 1]);
}

/** White on every part that has no colour of its own in a mesh where another has one. Unreal keeps
 *  one list of colours a mesh, and its glTF material multiplies by it: a lamp's red beside a body
 *  that said nothing is not left to the importer. Returns how many parts. */
export function colourAll(doc) {
  let made = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    const parts = mesh.listPrimitives();
    if (!parts.some((p) => p.getAttribute("COLOR_0"))) continue;
    for (const part of parts) {
      if (part.getAttribute("COLOR_0")) continue;
      const P = part.getAttribute("POSITION");
      part.setAttribute("COLOR_0", doc.createAccessor().setType("VEC4").setBuffer(P.getBuffer()).setArray(new Float32Array(P.getCount() * 4).fill(1)));
      made += 1;
    }
  }
  return made;
}
