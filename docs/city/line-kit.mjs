// The kitchen line's appliances as modelled, in place of their drawn boxes: a restaurant's cold
// pantry as a glass-fronted commercial fridge and its ranges' tops as burners (KayKit Restaurant
// Bits, CC0: docs/interior-assets/business-lowpoly, listed in its manifest). restaurant-scene.mjs
// leaves those boxes out and lists where each goes (room.userData.lineSpots); view.mjs dresses the
// room with them here. A model that does not load is drawn as the plain box it stands for.
//
// Each spot: { kind, m } -- ``m`` the room-space matrix of the piece's foot (its middle, on the
// floor or the bench top), front to -z as the room has its fixtures -- and the w x h x d it fills.

//: The models: their files, their size as modelled and the turn that puts their front to -z
//: (KayKit's fronts face +z).
export const LINE_MODELS = {
  fridge: { file: "kay-fridge_b.glb", dims: [1.52, 1.9, 1.702], turn: Math.PI, colour: 0xaab8b7 },
  burners: { file: "kay-stove_multi_countertop.glb", dims: [0.4, 0.062, 0.4], turn: Math.PI, colour: 0x30383a },
  // A bakery's or a café's service counter: the owner's Spawn till (docs/interior-assets/spawn,
  // tools/spawn-kit): panelled cabinets, a stone top, the register and its card terminal, a cake
  // stand. Its drawers and screen are to the staff (+z, behind the counter), so no turn.
  till: { file: "till-1.glb", dir: "interior-assets/spawn/", dims: [2.24, 1.66, 0.78], turn: 0, colour: 0xd8cfb8,
    files: ["till-1.glb", "till-3.glb", "till-6.glb", "till-12.glb"] },
};
const LINE_DIR = "interior-assets/business-lowpoly/";

export function lineKit(THREE, { loadModel, asset = (p) => p }) {
  const cache = new Map();
  const load = (kind, pick = 0) => {
    const spec = LINE_MODELS[kind];
    if (!spec) return Promise.resolve(null);
    // (A kind with several looks: one per place, by the spot's pick.)
    const file = spec.files ? spec.files[Math.abs(pick) % spec.files.length] : spec.file, key = `${kind}|${file}`;
    if (!cache.has(key)) cache.set(key, Promise.resolve(loadModel(asset((spec.dir || LINE_DIR) + file))).then((g) => {
      const scene = g.scene || g;
      scene.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.userData.surface = "furnishing:appliance"; } });
      return scene;
    }).catch(() => null));
    return cache.get(key);
  };
  //: The piece at ``spot`` in ``parent`` (the room's group): a holder at its matrix, filled once
  //: the model is in -- or with the box it stands for.
  function dress(parent, spot) {
    const spec = LINE_MODELS[spot.kind];
    const g = new THREE.Group(); g.name = `line-${spot.kind}`;
    g.matrixAutoUpdate = false; g.matrix.copy(spot.m); g.matrixWorldNeedsUpdate = true;
    parent.add(g);
    g.userData.ready = load(spot.kind, spot.pick || 0).then((scene) => {
      if (!g.parent) return;
      if (!scene) {
        const box = new THREE.Mesh(new THREE.BoxGeometry(spot.w, spot.h, spot.d), new THREE.MeshLambertMaterial({ color: spec?.colour ?? 0x999999 }));
        box.position.y = spot.h / 2; g.add(box); return;
      }
      const o = scene.clone();
      o.rotation.y = spec.turn;
      o.scale.set(spot.w / spec.dims[0], spot.h / spec.dims[1], spot.d / spec.dims[2]);
      g.add(o);
    });
    return g;
  }
  return { dress, load };
}
