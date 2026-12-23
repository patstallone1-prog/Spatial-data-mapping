// ---------------------------------------------------------------------------------------------
// Street models: a piece of street furniture drawn as a model where one is listed
// (docs/city/models/street/models.json), in place of the boxes drawn for it. The boxes are drawn
// first, so a street is never empty while a file comes in or if it never does, and are hidden
// once the model stands at every spot of them. The models are instanced a cell at a time
// (STREET_MODEL_CELL_M), so each cell's batch is culled on its own by the detail ranges
// (DETAIL_RANGE_M of its surface) -- a model of a few thousand triangles at a few hundred spots
// is drawn only where it is near enough to see.
// ---------------------------------------------------------------------------------------------

//: A glTF loader that reads meshopt-compressed files (the converted models are).
function meshoptGltfLoader() { const loader = new GLTFLoader(); loader.setMeshoptDecoder?.(MeshoptDecoder); return loader; }
//: How big a cell of one model's instances is.
const STREET_MODEL_CELL_M = 90;
//: Each model's file, loaded once (a promise of its glTF, or null when it did not load).
const STREET_MODEL_FILES = new Map();
function streetModelFile(model) {
  if (!STREET_MODEL_FILES.has(model)) {
    // (A name with a folder, "spawn/hydrant", is in that folder of city/models; a bare one in street/.
    // Whatever the loader does -- throws, or answers without a promise where there is no network --
    // the answer is a promise of the glTF or null.)
    const url = sharedAsset(`city/models/${model.includes("/") ? model : `street/${model}`}.glb`);
    STREET_MODEL_FILES.set(model, Promise.resolve().then(() => {
      const loader = new GLTFLoader();
      loader.setMeshoptDecoder?.(MeshoptDecoder);
      return loader.loadAsync(url);
    }).then((gltf) => (gltf?.scene ? gltf : null))
      .catch((error) => { console.warn(`kerbside: the ${model} model did not load; the drawn one stays`, error); return null; }));
  }
  return STREET_MODEL_FILES.get(model);
}
//: A model's glTF if it is already in, or null -- and its file asked for, so the next build of
//: what draws it has it (a house shell, rebuilt as you come near, draws its lamps from it).
const STREET_MODELS_IN = new Map();
function streetModelNow(model) {
  if (typeof HEADSET !== "undefined" && HEADSET) return null;
  if (!STREET_MODELS_IN.has(model)) {
    STREET_MODELS_IN.set(model, null);
    streetModelFile(model).then((gltf) => { if (gltf) { gltf.scene.updateMatrixWorld(true); STREET_MODELS_IN.set(model, gltf); } });
  }
  return STREET_MODELS_IN.get(model);
}
//: The model at each of ``spots`` ({ x, y, z, yaw, scale? }: where its origin -- the middle of its
//: foot -- stands, and the turn about the vertical from its own +x), into ``group``, with
//: ``surface`` on every batch; ``hide``, the meshes it stands in for, hidden once it is in.
//: Returns a promise of the meshes added (none on the headset, which keeps the drawn ones).
function placeStreetModels(model, spots, { group, surface, hide = [], castShadow = false, from = 0, extra = null, part = null, cell = STREET_MODEL_CELL_M } = {}) {
  if (!spots.length || (typeof HEADSET !== "undefined" && HEADSET)) return Promise.resolve([]);
  return streetModelFile(model).then((gltf) => {
    if (!gltf) return [];
    gltf.scene.updateMatrixWorld(true);
    const cells = new Map();
    for (const spot of spots) {
      const key = `${Math.floor(spot.x / cell)}:${Math.floor(spot.z / cell)}`;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(spot);
    }
    const at = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    const p = new THREE.Vector3(), s = new THREE.Vector3(), added = [];
    for (const list of cells.values()) {
      let first = true;
      gltf.scene.traverse((node) => {
        if (!node.isMesh || (part && node.name !== part && node.parent?.name !== part)) return;   // (one variant of a file that holds several)
        const mesh = new THREE.InstancedMesh(node.geometry, node.material, list.length);
        list.forEach((spot, i) => {
          const k = spot.scale || 1;
          at.compose(p.set(spot.x, spot.y, spot.z), q.setFromAxisAngle(up, spot.yaw || 0), s.set(k, k, k)).multiply(node.matrixWorld);
          mesh.setMatrixAt(i, at);
        });
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
        mesh.castShadow = castShadow;
        mesh.userData = { surface, model: `street:${model}`, liftedOntoGround: true, ...(extra || {}) };
        // (One solid per model: the first part stands for the whole in the walker's index. A far
        // model is drawn only, its near one being the solid.)
        if (!first || from > 0) mesh.userData.noSolid = true;
        first = false;
        if (from > 0) mesh.userData.detailFrom = from;
        group.add(mesh);
        added.push(mesh);
      });
    }
    // (Marked, not only hidden: the detail cull shows a batch again by its distance, and leaves
    // a batch that has a model in its place hidden.)
    for (const mesh of hide) { mesh.visible = false; mesh.userData.modelInstead = true; }
    try { cullForced = true; } catch { /* the cull not yet defined: it indexes these when it is */ }
    return added;
  });
}
//: A model near and its far version beyond ``swapM`` ("<name>-far" beside it): the near batch
//: drawn to the swap, the far one from it out to the surface's own range. Both in each cell.
function placeStreetModelPair(model, spots, opts = {}) {
  const swap = opts.swapM || 40;
  return Promise.all([placeStreetModels(model, spots, { ...opts, extra: { ...(opts.extra || {}), detailTo: swap } }),
    placeStreetModels(`${model}-far`, spots, { ...opts, castShadow: false, from: swap, hide: [] })]);
}
//: The turn about the vertical that takes a model's +x along (dx, dz).
function streetModelYaw(dx, dz) { return Math.atan2(-dz, dx); }
