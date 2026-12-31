// ---- rooms laid out as rooms: what goes against which wall, facing which way ----------------
//
// A room used to hold one piece of furniture wherever it fitted, turned whichever way fitted: a
// sofa could stand in the middle of the floor facing a wall. Each room is now laid out by the
// rules a room is furnished by. A sofa's back is to a wall and it faces into the room; the
// television is on the wall opposite, facing it, at a viewing distance, with a coffee table
// between and a rug under that; an armchair beside them turns to the table. A bed's head is to
// a wall, with a nightstand either side and a chest of drawers on another wall. Dining chairs
// face their table. Every piece is tested whole against the room, the building, the doorways,
// the stair and everything placed before it; what does not fit is left out, not squeezed in.
//
// The models are Poly Haven's (CC0) and scans from Google Scanned Objects (CC BY 4.0), listed in
// interior-assets/manifest.json. Each piece is drawn as a plain block until its model arrives.
// A piece's front is its local +z: a model is turned so its back (a sofa's or bed's tall side)
// is at -z.
const ROOM_DOOR_CLEAR_M = 0.8;
let interiorManifestPromise = null;
function interiorAssetBase() {
  const registry = document.querySelector('meta[name="kerbside-regions"]')?.content || "regions.json";
  return new URL("interior-assets/", new URL(registry, location.href));
}
function interiorManifest() {
  if (!interiorManifestPromise) {
    interiorManifestPromise = fetch(new URL("manifest.json", interiorAssetBase()).href)
      .then((r) => (r.ok ? r.json() : { assets: [] })).catch(() => ({ assets: [] }));
  }
  return interiorManifestPromise;
}
const interiorModelPromises = new Map();
//: Glass in a model (a bulb, a lamp's shade) is drawn as plain see-through glass, not as
//: three.js's transmission: one transmissive material anywhere in view makes the renderer draw
//: the whole scene a second time, every frame, into a buffer for it to refract -- the city twice
//: over for a light bulb, and every building material's shader looked up again for each pass.
const modelGlass = new THREE.MeshStandardMaterial({ color: 0xfff6e8, transparent: true, opacity: 0.35,
  roughness: 0.05, metalness: 0, emissive: 0xffe2b0, emissiveIntensity: 0.6, depthWrite: false });
function plainGlass(scene) {
  scene.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    const swap = (m) => (m && (m.transmission > 0 || m.isMeshPhysicalMaterial && m.thickness > 0) ? modelGlass : m);
    o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
  });
  return scene;
}
//: The furniture's models are fetched only for a house the walker is at: the rooms of a house
//: seen through its windows from the street stand as plain blocks, and the eight or so houses
//: round the starting point no longer each pull a sofa, a bed and their textures in while the
//: city is still being built. MODEL_NEAR_M from the house, or inside it, the models come.
const MODEL_NEAR_M = 30;
const modelWaiters = [];
let modelEntry = null;
function nearModelEntry(entry) {
  if (!entry || typeof avatar === "undefined") return false;
  const x = avatar.position.x, z = avatar.position.z;
  return Math.hypot(Math.max(entry.minX - x, 0, x - entry.maxX), Math.max(entry.minZ - z, 0, z - entry.maxZ)) < MODEL_NEAR_M;
}
function whenNear(entry, run) {
  if (!entry || nearModelEntry(entry)) return run();
  return new Promise((resolve) => modelWaiters.push({ entry, go: () => resolve(run()) }));
}
function releaseNearModels() {
  for (let i = modelWaiters.length - 1; i >= 0; i -= 1) {
    const waiter = modelWaiters[i];
    if (!waiter.entry.interior) { modelWaiters.splice(i, 1); continue; }
    if (nearModelEntry(waiter.entry)) { modelWaiters.splice(i, 1); waiter.go(); }
  }
}
//: The model for a role, chosen by seed among those the manifest has for it.
function interiorModel(role, seed) {
  if (modelEntry) { const entry = modelEntry; return whenNear(entry, () => loadInteriorModel(role, seed)); }
  return loadInteriorModel(role, seed);
}
//: The same piece's light stand-in (the row's ``far_model``: some 1,500 triangles and small
//: textures, tools/interiors far versions), drawn at once for a house further than MODEL_NEAR_M,
//: whose rooms are seen through its windows -- in place of the plain block until you are near
//: enough for the full model. Null when the row has none, or the house is near anyway.
function interiorFarModel(role, seed) {
  if (!modelEntry || nearModelEntry(modelEntry)) return Promise.resolve(null);
  return interiorRow(role, seed).then((row) => (row?.far_model ? interiorModelFile(row, row.far_model) : null));
}
function interiorRow(role, seed) {
  return interiorManifest().then((manifest) => {
    const rows = (manifest.assets || []).filter((row) => (row.role || row.kind) === role);
    if (rows.length) return rows[Math.floor(random(seed) * rows.length) % rows.length];
    if (!LIBRARY_PICKS[role]) return null;
    return interiorLibrary().then((library) => {
      const picks = (library.assets || []).filter((row) => row.store && LIBRARY_PICKS[role].includes(row.id.split(":").pop().slice(0, 8)));
      return picks.length ? picks[Math.floor(random(seed) * picks.length) % picks.length] : null;
    });
  });
}
//: The bathroom's and the kitchen's pieces the manifest has none of, from the shared library
//: (interior-assets/library.json, served from the store): the ones that look the part, picked by
//: eye (2026-12-20) -- white and beige toilets, a vanity and a pedestal basin, a built-in bath and
//: freestanding ones, fridges with their doors shut, gas and electric ranges. (Not the open-door
//: fridges, the rusted baths or a smelter filed as a cooker.) By the first eight of each id.
const LIBRARY_PICKS = {
  toilet: ["132a8ee2", "4c016736", "adb3b931"],
  bath_sink: ["b0272780", "32e1808f"],
  bathtub: ["800d3c55", "ab3f548d", "d419bf8f", "536dbfc2"],
  refrigerator: ["9566a7ad", "d2d06c12", "c9ffff9e"],
  cooker: ["9a4b89d7", "63cdb278", "24853c12"],
};
let interiorLibraryPromise = null;
function interiorLibrary() {
  if (!interiorLibraryPromise) {
    interiorLibraryPromise = fetch(new URL("library.json", interiorAssetBase()).href)
      .then((r) => (r.ok ? r.json() : { assets: [] })).catch(() => ({ assets: [] }));
  }
  return interiorLibraryPromise;
}
function loadInteriorModel(role, seed) {
  return interiorRow(role, seed).then((row) => (row ? interiorModelFile(row, row.model) : null));
}
function interiorModelFile(row, file) {
  const key = `${row.id}|${file}`;
  if (!interiorModelPromises.has(key)) {
    const url = new URL(file, interiorAssetBase()).href;
    // (Meshopt: the converted models -- the far versions, the Spawn pieces -- are compressed.)
    interiorModelPromises.set(key, Promise.resolve().then(() => meshoptGltfLoader().loadAsync(url)).then((gltf) => {
      const scene = joinedModel(THREE, plainGlass(gltf.scene));
      scene.userData.row = row;
      return scene;
    }).catch(() => null));
  }
  return interiorModelPromises.get(key);
}
//: Which way a model's back is: the side its tallest parts are on (a sofa's back, a bed's head,
//: a chair's back). Returns true when that side is +z, so the model must be turned round.
function modelBackIsPlusZ(template) {
  if (template.userData.backPlusZ !== undefined) return template.userData.backPlusZ;
  template.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(template);
  const cut = box.min.y + (box.max.y - box.min.y) * 0.75;
  const centre = (box.min.z + box.max.z) / 2;
  let sum = 0, n = 0;
  const v = new THREE.Vector3();
  template.traverse((o) => {
    if (!o.isMesh || !o.geometry?.attributes?.position) return;
    const pos = o.geometry.attributes.position;
    const step = Math.max(1, Math.floor(pos.count / 4000));
    for (let i = 0; i < pos.count; i += step) {
      v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
      if (v.y >= cut) { sum += v.z - centre; n += 1; }
    }
  });
  template.userData.backPlusZ = n > 0 && sum / n > 0.02 * (box.max.z - box.min.z);
  return template.userData.backPlusZ;
}
//: A piece: a holder at its place on the floor, drawn as a block until its model is in, the
//: model then scaled to sit inside the w x d x h the layout gave it.
function furniturePiece(group, role, seed, cx, cz, yaw, floorY, w, d, h, block, opts = {}) {
  const holder = new THREE.Group();
  holder.position.set(cx, floorY + (opts.lift || 0), cz);
  holder.rotation.y = yaw;
  holder.userData = { surface: `furnishing:${role}`, grade: "inferred_from_room_type",
    source: "fitted_external_floor_plan", editorFurnishing: { role, size: [w * 0.92, h, d * 0.92] } };
  const placeholder = new THREE.Mesh(new THREE.BoxGeometry(w * 0.92, h, d * 0.92), block);
  placeholder.position.y = h / 2;
  placeholder.castShadow = true;
  holder.add(placeholder);
  group.add(holder);
  // What stands in the holder now: the block, then the far stand-in, then the model.
  let shown = placeholder, full = false;
  const place = (template, far) => {
    if (!template || !holder.parent || full) return;
    if (!far) full = true;
    const model = template.clone(true);
    const turn = opts.orient && modelBackIsPlusZ(template) ? Math.PI : 0;
    model.rotation.y = turn;
    model.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(model);
    const size = bounds.getSize(new THREE.Vector3());
    const scale = Math.min(opts.grow || 1, w / Math.max(size.x, 0.01), d / Math.max(size.z, 0.01),
      (opts.maxH || h * 1.6) / Math.max(size.y, 0.01));
    const centre = bounds.getCenter(new THREE.Vector3());
    model.scale.multiplyScalar(scale);
    model.position.set(-centre.x * scale, -bounds.min.y * scale, -centre.z * scale);
    model.traverse((o) => { if (o.isMesh) {
      o.castShadow = o.receiveShadow = true;
      o.userData.sharedInteriorAsset = true;
    } });
    holder.remove(shown);
    if (shown === placeholder) placeholder.geometry.dispose();
    shown = model;
    holder.add(model);
    holder.userData.assetLicense = template.userData.row?.license;
    holder.userData.assetSource = template.userData.row?.attribution;
    holder.userData.topY = size.y * scale;
    holder.userData.editorFurnishing = { role, size: [size.x * scale, size.y * scale, size.z * scale], asset: { ...template.userData.row, procedural: false } };
    // The top's footprint: the model's own, as scaled into the piece's place.
    if (opts.onModel && !far) opts.onModel(holder, size.y * scale, { w: size.x * scale, d: size.z * scale });
  };
  interiorFarModel(role, seed).then((template) => place(template, true));
  interiorModel(role, seed).then((template) => place(template, false));
  return holder;
}

//: The room as walls with inward normals, and a test for whether a w x d piece at (cx, cz)
//: turned to yaw stands clear of everything.
function roomLayout(entry, pts, doorsInPlan) {
  const walls = [];
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.6) continue;
    const ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
    let nx = -uz, nz = ux;
    const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
    if (!pointInRing(mx + nx * 0.3, mz + nz * 0.3, pts)) { nx = -nx; nz = -nz; }
    walls.push({ a, b, len, ux, uz, nx, nz, index: i });
  }
  walls.sort((p, q) => q.len - p.len);
  const placed = [];
  const corners = (cx, cz, yaw, w, d) => {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    // Local x is along (cos, -sin) and local z along (sin, cos) for a rotation.y of yaw.
    return [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]]
      .map(([lx, lz]) => [cx + c * lx + s * lz, cz - s * lx + c * lz]);
  };
  const clear = (x, z, ignorePlaced) => pointInRing(x, z, pts) && insideFootprint(entry, x, z)
    && !(entry.accessZones || []).some((zone) => pointInRing(x, z, zone))
    && !doorsInPlan.some(([dx, dz]) => Math.hypot(dx - x, dz - z) < ROOM_DOOR_CLEAR_M)
    && (ignorePlaced || !placed.some((ring) => pointInRing(x, z, ring)));
  const fits = (cx, cz, yaw, w, d, ignorePlaced = false) => {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const nxs = Math.max(2, Math.ceil(w / 0.2)), nzs = Math.max(2, Math.ceil(d / 0.2));
    for (let i = 0; i <= nxs; i += 1) {
      for (let j = 0; j <= nzs; j += 1) {
        const lx = -w / 2 + w * i / nxs, lz = -d / 2 + d * j / nzs;
        if (!clear(cx + c * lx + s * lz, cz - s * lx + c * lz, ignorePlaced)) return false;
      }
    }
    return true;
  };
  const occupy = (cx, cz, yaw, w, d) => placed.push(corners(cx, cz, yaw, w, d));
  //: Places along a wall for a w x d piece backed onto it, middle of the wall first.
  const alongWall = (wall, w, d) => {
    const spots = [];
    for (let t = w / 2 + 0.06; t <= wall.len - w / 2 - 0.06; t += 0.2) spots.push(t);
    spots.sort((p, q) => Math.abs(p - wall.len / 2) - Math.abs(q - wall.len / 2));
    return spots.map((t) => ({
      cx: wall.a[0] + wall.ux * t + wall.nx * (d / 2 + 0.06),
      cz: wall.a[1] + wall.uz * t + wall.nz * (d / 2 + 0.06),
      yaw: Math.atan2(wall.nx, wall.nz), wall, t,
    }));
  };
  const centroid = pts.reduce((p, q) => [p[0] + q[0] / pts.length, p[1] + q[1] / pts.length], [0, 0]);
  return { walls, placed, fits, occupy, alongWall, centroid, clear };
}

//: A ceiling light: a fitting from the library at the ceiling, a lit bulb in it.
const bulbMaterial = new THREE.MeshBasicMaterial({ color: 0xfff1d0 });
const cordMaterial = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.6 });
function addCeilingLight(group, layout, seed, floorY, height, kind) {
  let [x, z] = layout.centroid;
  if (!layout.clear(x, z, true)) {
    const found = layout.walls.length ? (() => {
      for (const wall of layout.walls) {
        const px = (wall.a[0] + wall.b[0]) / 2 + wall.nx * 1.0, pz = (wall.a[1] + wall.b[1]) / 2 + wall.nz * 1.0;
        if (layout.clear(px, pz, true)) return [px, pz];
      }
      return null;
    })() : null;
    if (!found) return null;
    [x, z] = found;
  }
  const ceiling = floorY + height;
  const fixture = new THREE.Group();
  fixture.position.set(x, ceiling, z);
  fixture.userData = { surface: "furnishing:ceiling_light", grade: "inferred_from_room_type" };
  const pendant = ["living", "dining", "bedroom"].includes(kind);
  // Close to the ceiling: a seven-foot walker's eyes are near two metres up, and a shade hung
  // lower filled the view in every room.
  const drop = pendant ? 0.16 : 0.2;
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, drop, 6), cordMaterial);
  cord.position.y = -drop / 2;
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 10), bulbMaterial);
  bulb.position.y = -drop - 0.05;
  fixture.add(cord, bulb);
  group.add(fixture);
  // The shade (or, in a hall or bathroom, the bulb's own glass) from the library, hung on the cord.
  interiorModel(pendant ? "ceiling_lamp" : "bulb", seed).then((template) => {
    if (!template || !fixture.parent) return;
    const model = template.clone(true);
    const bounds = new THREE.Box3().setFromObject(model);
    const size = bounds.getSize(new THREE.Vector3());
    const target = pendant ? 0.4 : 0.12;
    const scale = Math.min(target / Math.max(size.x, size.z, 0.01), (pendant ? 0.32 : 0.16) / Math.max(size.y, 0.01));
    const centre = bounds.getCenter(new THREE.Vector3());
    model.scale.multiplyScalar(scale);
    // Hung by its top from the end of the cord.
    model.position.set(-centre.x * scale, -drop - bounds.max.y * scale + (pendant ? 0.05 : 0.04), -centre.z * scale);
    model.traverse((o) => { if (o.isMesh) o.userData.sharedInteriorAsset = true; });
    fixture.add(model);
  });
  return [x, ceiling - drop - 0.05, z];
}

//: How far a small thing on a surface stays in from the surface's edge.
const SURFACE_EDGE_M = 0.03;
//: The scale a small thing (w x d) takes on a surface (surfaceW x surfaceD): its real size, an
//: outsized one brought down to 35 cm, and any that would overhang brought down to fit inside the
//: surface's edge. It stands at the surface's middle. Null when the surface holds nothing.
function itemOnSurface(w, d, surfaceW, surfaceD) {
  const roomW = surfaceW - 2 * SURFACE_EDGE_M, roomD = surfaceD - 2 * SURFACE_EDGE_M;
  if (!(roomW > 0.05 && roomD > 0.05)) return null;
  return Math.min(1, 0.35 / Math.max(w, d, 0.01), roomW / Math.max(w, 0.01), roomD / Math.max(d, 0.01));
}
//: A small scanned thing set on a surface once the surface's model (and so its height and its
//: footprint) is in: centred on it and wholly on it, never hanging off its side.
function setOnTop(role, seed) {
  return (h, top, surface) => {
    interiorModel(role, seed).then((template) => {
      if (!template || !h.parent) return;
      const model = template.clone(true);
      const bounds = new THREE.Box3().setFromObject(model);
      const size = bounds.getSize(new THREE.Vector3());
      const scale = itemOnSurface(size.x, size.z, surface.w, surface.d);
      if (!scale) return;
      const centre = bounds.getCenter(new THREE.Vector3());
      model.scale.multiplyScalar(scale);
      model.position.set(-centre.x * scale, top - bounds.min.y * scale + 0.002, -centre.z * scale);
      model.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.userData.sharedInteriorAsset = true; } });
      h.add(model);
    });
  };
}

//: A flat-screen television: a thin black panel in a bezel on a foot. Drawn, not a model: the
//: library's sets are old cathode-ray boxes.
const tvMaterials = {
  screen: new THREE.MeshStandardMaterial({ color: 0x0b0d10, roughness: 0.18, metalness: 0.4 }),
  bezel: new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.5 }),
};
function addTelevision(holder, width) {
  const tv = new THREE.Group();
  const h = width * 0.5625;
  const panel = new THREE.Mesh(new THREE.BoxGeometry(width, h, 0.045), tvMaterials.bezel);
  panel.position.y = 0.07 + h / 2;
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(width - 0.03, h - 0.03), tvMaterials.screen);
  screen.position.set(0, 0.07 + h / 2, 0.0235);
  const foot = new THREE.Mesh(new THREE.BoxGeometry(width * 0.35, 0.02, 0.22), tvMaterials.bezel);
  foot.position.y = 0.01;
  const neck = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.03), tvMaterials.bezel);
  neck.position.set(0, 0.05, -0.01);
  tv.add(panel, screen, foot, neck);
  tv.userData = { surface: "furnishing:television", grade: "inferred_from_room_type" };
  holder.add(tv);
  return tv;
}

function furnishLiving(group, entry, layout, seed, floorY) {
  let sofa = null;
  for (const width of [2.1, 1.7]) {
    for (const wall of layout.walls) {
      for (const spot of layout.alongWall(wall, width, 0.95)) {
        if (layout.fits(spot.cx, spot.cz, spot.yaw, width, 0.95)) { sofa = { ...spot, w: width }; break; }
      }
      if (sofa) break;
    }
    if (sofa) break;
  }
  if (!sofa) return false;
  layout.occupy(sofa.cx, sofa.cz, sofa.yaw, sofa.w, 0.95);
  furniturePiece(group, "sofa", seed + 1, sofa.cx, sofa.cz, sofa.yaw, floorY, sofa.w, 0.95, 0.85,
    furnishingMaterials.fabric, { orient: true, grow: 1.05 });
  const nx = sofa.wall.nx, nz = sofa.wall.nz;
  // The television: on the wall the sofa faces, square to it and across a viewing distance.
  let tv = null;
  for (const wall of layout.walls) {
    if (wall.nx * nx + wall.nz * nz > -0.85) continue;
    const spots = layout.alongWall(wall, 1.5, 0.48).map((spot) => {
      const dx = spot.cx - sofa.cx, dz = spot.cz - sofa.cz;
      return { ...spot, distance: dx * nx + dz * nz, lateral: Math.abs(dx * -nz + dz * nx) };
    }).filter((spot) => spot.distance >= 1.9 && spot.distance <= 5.8)
      .sort((p, q) => p.lateral - q.lateral);
    for (const spot of spots) {
      if (spot.lateral > 1.2) break;
      if (layout.fits(spot.cx, spot.cz, spot.yaw, 1.5, 0.48)) { tv = spot; break; }
    }
    if (tv) break;
  }
  if (!tv) {
    // No wall opposite: the set stands free in front of the sofa, its back to the room's middle.
    for (const distance of [2.8, 2.4, 3.2, 2.1]) {
      const cx = sofa.cx + nx * distance, cz = sofa.cz + nz * distance;
      const yaw = Math.atan2(-nx, -nz);
      if (layout.fits(cx, cz, yaw, 1.5, 0.48)) { tv = { cx, cz, yaw }; break; }
    }
  }
  if (tv) {
    layout.occupy(tv.cx, tv.cz, tv.yaw, 1.5, 0.48);
    const stand = furniturePiece(group, "tv_stand", seed + 2, tv.cx, tv.cz, tv.yaw, floorY, 1.5, 0.48, 0.55,
      furnishingMaterials.wood, { maxH: 0.75, onModel: (holder, top) => { set.position.y = top; } });
    const set = addTelevision(stand, 1.25);
    set.position.y = 0.55;
  }
  // The coffee table, in front of the sofa; the rug under it and the sofa's front feet.
  const ctD = 0.6, gap = 0.42;
  const tableX = sofa.cx + nx * (0.95 / 2 + gap + ctD / 2), tableZ = sofa.cz + nz * (0.95 / 2 + gap + ctD / 2);
  if (layout.fits(tableX, tableZ, sofa.yaw, 1.1, ctD)) {
    layout.occupy(tableX, tableZ, sofa.yaw, 1.1, ctD);
    furniturePiece(group, "coffee_table", seed + 3, tableX, tableZ, sofa.yaw, floorY, 1.1, ctD, 0.42,
      furnishingMaterials.wood, { onModel: setOnTop("table_item", seed + 31) });
    // The rug: under the table and the sofa's front feet, woven (textiles.mjs), over any carpet.
    if (textiles && random(seed + 41) < LIVING_RUG_SHARE) {
      const rug = textiles.rugMesh(THREE, interiorAssetBase().href, Math.floor(random(seed + 43) * 4), 2.0, 1.4);
      const holder = new THREE.Group();
      holder.position.set(tableX - nx * 0.2, floorY + 0.024, tableZ - nz * 0.2);
      holder.rotation.y = sofa.yaw;
      holder.userData = { surface: "furnishing:carpet", grade: "inferred_from_room_type", rug: true };
      holder.add(rug);
      group.add(holder);
    }
  }
  // An armchair against a side wall, turned to the coffee table.
  for (const wall of layout.walls) {
    if (Math.abs(wall.nx * nx + wall.nz * nz) > 0.35) continue;
    let done = false;
    for (const spot of layout.alongWall(wall, 0.85, 0.85)) {
      if (Math.hypot(spot.cx - tableX, spot.cz - tableZ) > 2.6) continue;
      const yaw = Math.atan2(tableX - spot.cx, tableZ - spot.cz);
      if (!layout.fits(spot.cx, spot.cz, yaw, 0.85, 0.85)) continue;
      layout.occupy(spot.cx, spot.cz, yaw, 0.85, 0.85);
      furniturePiece(group, "armchair", seed + 5, spot.cx, spot.cz, yaw, floorY, 0.85, 0.85, 0.85,
        furnishingMaterials.fabric, { orient: true, grow: 1.05 });
      done = true;
      break;
    }
    if (done) break;
  }
  addCornerPlant(group, layout, seed + 6, floorY);
  // A picture over the sofa.
  const picture = new THREE.Group();
  picture.position.set(sofa.wall.a[0] + sofa.wall.ux * sofa.t + nx * 0.03, floorY + 1.55,
    sofa.wall.a[1] + sofa.wall.uz * sofa.t + nz * 0.03);
  picture.rotation.y = sofa.yaw;
  // A framed picture, its painting made here: the library's frames were modelled with the art
  // on the side that turned out to face the wall.
  const frameMaterial = furnishingMaterials.wood;
  const pw = 0.9, ph = 0.62;
  for (const [w, h, x, y] of [[pw + 0.08, 0.04, 0, ph / 2 + 0.02], [pw + 0.08, 0.04, 0, -ph / 2 - 0.02],
                              [0.04, ph, -pw / 2 - 0.02, 0], [0.04, ph, pw / 2 + 0.02, 0]]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.03), frameMaterial);
    bar.position.set(x, y, 0.015);
    picture.add(bar);
  }
  const art = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), paintingMaterial(seed + 7));
  art.position.z = 0.012;
  picture.add(art);
  picture.userData = { surface: "furnishing:picture", grade: "inferred_from_room_type" };
  group.add(picture);
  return true;
}
//: Abstract paintings, a few dozen of them: fields of colour, a horizon, blocks, in these colourings.
const PAINTING_PALETTES = [
  ["#8e2a2a", "#1f2d4a", "#e8dcc2", "#c9a24a"], ["#24345a", "#e9e0cc", "#b5552f", "#7a8a9a"],
  ["#7f8f6a", "#efe6d2", "#c06a45", "#4a5a3a"], ["#3b3d40", "#8a8c8f", "#e7e7e2", "#5f6266"],
  ["#c49a2c", "#1f6f6f", "#f1e9d6", "#7a4b2a"], ["#d8a7a0", "#6b3a52", "#f3ebe1", "#a86a6a"],
  ["#4a6a8f", "#22314f", "#eef0f2", "#9bb0c8"], ["#d7c9ad", "#6a4a32", "#2b2622", "#a68b67"],
];
const paintingMaterials = new Map();
//: How many living rooms have a rug under the coffee table.
const LIVING_RUG_SHARE = 0.7;
function paintingMaterial(seed) {
  // A real painting where the sheet is in (textiles.mjs); the drawn abstracts otherwise.
  if (textiles) return textiles.textileMaterial(THREE, interiorAssetBase().href, "paintings", Math.floor(random(seed) * 4));
  const key = Math.floor(random(seed) * 24);
  if (paintingMaterials.has(key)) return paintingMaterials.get(key);
  const canvas = document.createElement("canvas");
  canvas.width = 192; canvas.height = 132;
  const ctx = canvas.getContext("2d");
  const palette = PAINTING_PALETTES[key % PAINTING_PALETTES.length];
  ctx.fillStyle = palette[2]; ctx.fillRect(0, 0, 192, 132);
  const style = key % 3;
  if (style === 0) {
    // A horizon: sky and ground in two bands, a sun.
    ctx.fillStyle = palette[1]; ctx.fillRect(0, 70 + (key % 20), 192, 80);
    ctx.fillStyle = palette[3]; ctx.beginPath(); ctx.arc(40 + key * 5 % 110, 40, 14, 0, Math.PI * 2); ctx.fill();
  } else if (style === 1) {
    // Blocks of colour.
    for (let i = 0; i < 6; i += 1) {
      ctx.fillStyle = palette[i % 4];
      ctx.fillRect(random(key * 13 + i) * 150, random(key * 7 + i) * 100, 30 + random(key + i) * 60, 20 + random(key * 3 + i) * 50);
    }
  } else {
    // Soft vertical fields.
    for (let i = 0; i < 4; i += 1) { ctx.fillStyle = palette[i]; ctx.globalAlpha = 0.85; ctx.fillRect(i * 48, 0, 48, 132); }
    ctx.globalAlpha = 1;
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshStandardMaterial({ map, roughness: 0.85 });
  paintingMaterials.set(key, material);
  return material;
}

function addCornerPlant(group, layout, seed, floorY) {
  for (const wall of layout.walls) {
    for (const t of [0.4, wall.len - 0.4]) {
      const cx = wall.a[0] + wall.ux * t + wall.nx * 0.4, cz = wall.a[1] + wall.uz * t + wall.nz * 0.4;
      if (!layout.fits(cx, cz, 0, 0.5, 0.5)) continue;
      layout.occupy(cx, cz, 0, 0.5, 0.5);
      furniturePiece(group, "plant", seed, cx, cz, random(seed) * Math.PI * 2, floorY, 0.5, 0.5, 1.0,
        furnishingMaterials.fabric, { grow: 1.0, maxH: 1.3 });
      return true;
    }
  }
  return false;
}

function furnishBedroom(group, entry, layout, seed, floorY) {
  let bed = null;
  for (const [w, d] of [[1.6, 2.1], [1.4, 2.05], [1.0, 2.0]]) {
    for (const wall of layout.walls) {
      for (const spot of layout.alongWall(wall, w, d)) {
        if (layout.fits(spot.cx, spot.cz, spot.yaw, w, d)) { bed = { ...spot, w, d }; break; }
      }
      if (bed) break;
    }
    if (bed) break;
  }
  if (!bed) return false;
  layout.occupy(bed.cx, bed.cz, bed.yaw, bed.w, bed.d);
  const frame = furniturePiece(group, "bed", seed + 1, bed.cx, bed.cz, bed.yaw, floorY, bed.w, bed.d, 0.6,
    furnishingMaterials.wood, { orient: true, grow: 1.05, maxH: 1.4, onModel: (holder, top) => {
      // A frame is a frame: the mattress and the bedding go on it.
      const mattress = new THREE.Mesh(new THREE.BoxGeometry(bed.w * 0.9, 0.2, bed.d * 0.86), furnishingMaterials.linen);
      mattress.position.set(0, Math.min(top, 0.62) - 0.02, 0.04);
      const pillow = new THREE.Mesh(new THREE.BoxGeometry(bed.w * 0.7, 0.12, 0.34), furnishingMaterials.linen);
      pillow.position.set(0, Math.min(top, 0.62) + 0.13, -bed.d * 0.36);
      holder.add(mattress, pillow);
    } });
  frame.userData.bed = true;
  const { wall, t } = bed;
  for (const side of [-1, 1]) {
    const along = t + side * (bed.w / 2 + 0.3);
    if (along < 0.25 || along > wall.len - 0.25) continue;
    const cx = wall.a[0] + wall.ux * along + wall.nx * 0.26, cz = wall.a[1] + wall.uz * along + wall.nz * 0.26;
    if (!layout.fits(cx, cz, bed.yaw, 0.45, 0.4)) continue;
    layout.occupy(cx, cz, bed.yaw, 0.45, 0.4);
    furniturePiece(group, "nightstand", seed + 2, cx, cz, bed.yaw, floorY, 0.45, 0.4, 0.55,
      furnishingMaterials.wood, { maxH: 0.7 });
  }
  // The chest of drawers on another wall, the one facing the bed first.
  const others = layout.walls.filter((w) => w !== wall)
    .sort((p, q) => (p.nx * wall.nx + p.nz * wall.nz) - (q.nx * wall.nx + q.nz * wall.nz));
  for (const other of others) {
    let done = false;
    for (const spot of layout.alongWall(other, 1.1, 0.5)) {
      if (!layout.fits(spot.cx, spot.cz, spot.yaw, 1.1, 0.5)) continue;
      layout.occupy(spot.cx, spot.cz, spot.yaw, 1.1, 0.5);
      furniturePiece(group, "dresser", seed + 3, spot.cx, spot.cz, spot.yaw, floorY, 1.1, 0.5, 0.9,
        furnishingMaterials.wood, { maxH: 1.3, onModel: setOnTop("shelf_item", seed + 41) });
      done = true;
      break;
    }
    if (done) break;
  }
  return true;
}

function furnishDining(group, entry, layout, seed, floorY, doorsInPlan, pts) {
  const placement = furnishingPlacement(entry, pts, [1.6, 1.0], doorsInPlan)
    || furnishingPlacement(entry, pts, [1.2, 0.8], doorsInPlan);
  if (!placement) return false;
  const { cx, cz, yaw } = placement;
  layout.occupy(cx, cz, yaw, 1.5, 0.9);
  furniturePiece(group, "dining_table", seed + 1, cx, cz, yaw, floorY, 1.5, 0.9, 0.75,
    furnishingMaterials.wood, { grow: 1.0, onModel: setOnTop("table_item", seed + 51) });
  const c = Math.cos(yaw), s = Math.sin(yaw);
  for (const side of [-1, 1]) {
    for (const lx of [-0.4, 0.4]) {
      const lz = side * 0.78;
      const x = cx + c * lx + s * lz, z = cz - s * lx + c * lz;
      const face = Math.atan2(cx + c * lx - x, cz - s * lx - z);
      if (!layout.fits(x, z, face, 0.48, 0.5)) continue;
      layout.occupy(x, z, face, 0.48, 0.5);
      furniturePiece(group, "dining_chair", seed + 2, x, z, face, floorY, 0.48, 0.5, 0.9,
        furnishingMaterials.wood, { orient: true, maxH: 1.1 });
    }
  }
  return true;
}

function furnishOffice(group, entry, layout, seed, floorY) {
  let desk = null;
  for (const wall of layout.walls) {
    for (const spot of layout.alongWall(wall, 1.3, 0.65)) {
      if (layout.fits(spot.cx, spot.cz, spot.yaw, 1.3, 0.65)) { desk = spot; break; }
    }
    if (desk) break;
  }
  if (!desk) return false;
  layout.occupy(desk.cx, desk.cz, desk.yaw, 1.3, 0.65);
  // A desk is worked at facing the wall: its back is to the wall, the chair on the room side.
  furniturePiece(group, "desk", seed + 1, desk.cx, desk.cz, desk.yaw, floorY, 1.3, 0.65, 0.75,
    furnishingMaterials.wood, { maxH: 0.85 });
  const chairX = desk.cx + desk.wall.nx * 0.68, chairZ = desk.cz + desk.wall.nz * 0.68;
  const chairYaw = Math.atan2(-desk.wall.nx, -desk.wall.nz);
  if (layout.fits(chairX, chairZ, chairYaw, 0.55, 0.55)) {
    layout.occupy(chairX, chairZ, chairYaw, 0.55, 0.55);
    furniturePiece(group, "dining_chair", seed + 2, chairX, chairZ, chairYaw, floorY, 0.55, 0.55, 0.9,
      furnishingMaterials.wood, { orient: true, maxH: 1.1 });
  }
  for (const wall of layout.walls) {
    if (wall === desk.wall) continue;
    let done = false;
    for (const spot of layout.alongWall(wall, 0.9, 0.35)) {
      if (!layout.fits(spot.cx, spot.cz, spot.yaw, 0.9, 0.35)) continue;
      layout.occupy(spot.cx, spot.cz, spot.yaw, 0.9, 0.35);
      furniturePiece(group, "bookshelf", seed + 3, spot.cx, spot.cz, spot.yaw, floorY, 0.9, 0.35, 1.8,
        furnishingMaterials.wood, { maxH: 2.0 });
      done = true;
      break;
    }
    if (done) break;
  }
  return true;
}

//: A piece of ``role`` against the first wall with room for it (w along the wall, d out from it),
//: modelled (furniturePiece); its holder, or null where none fits.
function pieceAgainstWall(group, layout, role, seed, floorY, w, d, h, block, opts = {}) {
  for (const wall of layout.walls) {
    for (const spot of layout.alongWall(wall, w, d)) {
      if (!layout.fits(spot.cx, spot.cz, spot.yaw, w, d)) continue;
      layout.occupy(spot.cx, spot.cz, spot.yaw, w, d);
      return furniturePiece(group, role, seed, spot.cx, spot.cz, spot.yaw, floorY, w, d, h, block, opts);
    }
  }
  return null;
}
//: A bathroom: a basin on its unit, a toilet beside it, and a bath where there is the room --
//: each modelled (LIBRARY_PICKS), a plain block until its model is in. (Before, the basin was one
//: box and nothing else stood in the room.)
function furnishBathroom(group, entry, layout, seed, floorY) {
  // (What stands on the basin goes on its model's own top once that is in.)
  const onBasin = setOnTop("bath_item", seed + 71);
  const basin = pieceAgainstWall(group, layout, "bath_sink", seed + 3, floorY, 0.65, 0.5, 0.85, furnishingMaterials.appliance,
    { orient: true, onModel: (holder, top, surface) => onBasin(holder, top, { w: surface.w * 0.5, d: surface.d * 0.4 }) });
  if (!basin) return false;
  pieceAgainstWall(group, layout, "toilet", seed + 5, floorY, 0.5, 0.68, 0.8, furnishingMaterials.appliance, { orient: true });
  pieceAgainstWall(group, layout, "bathtub", seed + 7, floorY, 1.55, 0.72, 0.6, furnishingMaterials.appliance);
  return true;
}
//: A fixture that goes against a wall (a kitchen's counters, a laundry's machines, a bathroom's
//: basin) is drawn as before (addRoomFurnishing), backed onto the longest wall that takes it.
function furnishAgainstWall(group, entry, layout, kind, pts, floorY, doorsInPlan, seed) {
  if (kind === "bathroom") return furnishBathroom(group, entry, layout, seed, floorY);
  const sizes = { kitchen: [1.8, 0.75], storage: [1.4, 0.75], bathroom: [0.75, 0.65] };
  const [w, d] = sizes[kind];
  for (const wall of layout.walls) {
    for (const spot of layout.alongWall(wall, w, d)) {
      if (!layout.fits(spot.cx, spot.cz, spot.yaw, w, d)) continue;
      layout.occupy(spot.cx, spot.cz, spot.yaw, w, d);
      const before = group.children.length;
      addRoomFurnishing(group, entry, kind, pts, floorY, doorsInPlan, spot);
      const holder = group.children[before];
      // On the counter between the sink and the hob; on the basin unit's top (0.655 m), not above it.
      if (holder && kind === "kitchen") setOnTop("counter_item", seed + 61)(holder, 0.89, { w: 0.42, d: 0.72 });
      if (holder && kind === "bathroom") setOnTop("bath_item", seed + 71)(holder, 0.655, { w: 0.7, d: 0.55 });
      // The kitchen's fridge and range, modelled, along the walls beside the counter run.
      if (kind === "kitchen") {
        pieceAgainstWall(group, layout, "refrigerator", seed + 63, floorY, 0.8, 0.75, 1.8, furnishingMaterials.appliance, { orient: true });
        pieceAgainstWall(group, layout, "cooker", seed + 65, floorY, 0.76, 0.65, 0.9, furnishingMaterials.appliance, { orient: true });
      }
      return true;
    }
  }
  return false;
}

//: Lays a room out by its kind; returns where its light hangs, if it has one.
function furnishRoom(group, entry, room, floorY, height, doorsInPlan, index) {
  modelEntry = entry;
  try { return furnishRoomFor(group, entry, room, floorY, height, doorsInPlan, index); }
  finally { modelEntry = null; }
}
function furnishRoomFor(group, entry, room, floorY, height, doorsInPlan, index) {
  const { kind, pts } = room;
  const seed = (Math.abs(Number(entry.way.osm_id) || 0) * 31 + index * 7919) | 0;
  const layout = roomLayout(entry, pts, doorsInPlan);
  if (!layout.walls.length) return null;
  let furnished = false;
  if (kind === "living") furnished = furnishLiving(group, entry, layout, seed, floorY);
  else if (kind === "bedroom") furnished = furnishBedroom(group, entry, layout, seed, floorY);
  else if (kind === "dining") furnished = furnishDining(group, entry, layout, seed, floorY, doorsInPlan, pts);
  else if (kind === "office") furnished = furnishOffice(group, entry, layout, seed, floorY);
  else if (["kitchen", "storage", "bathroom"].includes(kind))
    furnished = furnishAgainstWall(group, entry, layout, kind, pts, floorY, doorsInPlan, seed);
  if (!furnished && ["living", "bedroom", "dining", "office"].includes(kind))
    addRoomFurnishing(group, entry, kind, pts, floorY, doorsInPlan);
  // Carpet is fitted to the room it is in (buildInterior), not laid as a rug.
  if (["balcony", "shaft", "elevator", "outdoor"].includes(kind)) return null;
  return addCeilingLight(group, layout, seed + 21, floorY, height, kind);
}

//: One floor through a house: a wood, chosen per house, under every room and the slab between
//: them. Floors by room kind laid concrete, tile and three woods side by side in one flat, and
//: where a room's plan stopped short of the walls the bare slab showed as a different ground.
//: The rooms differ by their carpets and their paint, not by what the floor is made of.
const HOUSE_FLOORS = [
  { base: "#b48a5e", line: "#8c6a45" }, { base: "#c9a57a", line: "#a3825b" },
  { base: "#8a6040", line: "#664530" }, { base: "#d8c3a0", line: "#b49e7c" },
  { base: "#a0714a", line: "#7a5436" }, { base: "#c2b39a", line: "#9c8d74" },
];
const houseFloorMaterials = new Map();
//: The floors laid in real wood (floor-finish.mjs: the owner's own surfaces, cut into staggered
//: boards in the shader) once that module is in: each of the six drawn floors takes the wood
//: nearest its colour, in place, so a house already built has its boards too. (Not in the
//: headset, which keeps the drawn planks and their one small texture.)
let floorFinish = null;
if (typeof sharedAsset === "function" && !(typeof HEADSET !== "undefined" && HEADSET))
  import(sharedAsset("floor-finish.mjs")).then((m) => {
    floorFinish = m;
    for (const [index, material] of houseFloorMaterials) layHouseFloor(index, material);
  }).catch((error) => console.warn("kerbside: the floors stay drawn", error));
//: The wood each drawn floor is laid in (by HOUSE_FLOORS index: the light ones oak, tinted to
//: their colour; the darkest walnut; a red one mahogany; a deep one the dark beam wood).
const HOUSE_WOODS = ["oak", "oak", "walnut", "oak", "mahogany", "beamwood"];
//: The rugs and paintings (textiles.mjs: the owner's own, four of each), once that module is in.
let textiles = null;
if (typeof sharedAsset === "function" && !(typeof HEADSET !== "undefined" && HEADSET))
  import(sharedAsset("textiles.mjs")).then((m) => { textiles = m; }).catch((error) => console.warn("kerbside: no woven rugs", error));
function layHouseFloor(index, material) {
  floorFinish.layFloor(THREE, material, HOUSE_WOODS[index] || "oak", new URL("floors/", interiorAssetBase()).href, { tint: HOUSE_FLOORS[index].base });
}
function houseFloorMaterial(houseSeed) {
  const index = Math.floor(random(houseSeed * 3 + 17) * HOUSE_FLOORS.length) % HOUSE_FLOORS.length;
  if (!houseFloorMaterials.has(index)) {
    const { base, line } = HOUSE_FLOORS[index];
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 128, 128);
    // Planks: a row every 16 px, joints staggered, a little grain in each.
    for (let i = 0; i < 900; i += 1) {
      ctx.fillStyle = random(index * 1000 + i) < 0.5 ? "rgba(0,0,0,0.06)" : "rgba(255,255,255,0.05)";
      ctx.fillRect(random(index * 7 + i * 3) * 128, random(index * 11 + i * 5) * 128, 6 + random(i) * 18, 1);
    }
    ctx.strokeStyle = line;
    ctx.lineWidth = 1;
    for (let y = 0; y < 128; y += 16) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(128, y); ctx.stroke();
      const x = ((y / 16) % 2) * 64 + 20;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 16); ctx.stroke();
    }
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(0.5, 0.5);
    houseFloorMaterials.set(index, new THREE.MeshStandardMaterial({ map, roughness: 0.7 }));
    if (floorFinish) layHouseFloor(index, houseFloorMaterials.get(index));
  }
  return houseFloorMaterials.get(index);
}

function stoopCutRing(door) {
  if (!door.stoopPlan) return null;
  const half = door.stoopPlan.width / 2;
  const start = 0.03;
  const end = door.stoopPlan.steps * STEP_TREAD_M + 0.02;
  return [[-half, start], [half, start], [half, end], [-half, end]]
    .map(([along, inward]) => [door.cx + door.ux * along + door.nx * inward,
                               door.cz + door.uz * along + door.nz * inward]);
}

function floorShapeWithStairCuts(ring, cuts) {
  const shape = new THREE.Shape(ring.map(([x, z]) => new THREE.Vector2(x, -z)));
  for (const cut of cuts) {
    const hole = new THREE.Path();
    hole.moveTo(cut[0][0], -cut[0][1]);
    for (const [x, z] of cut.slice(1)) hole.lineTo(x, -z);
    hole.closePath();
    shape.holes.push(hole);
  }
  return shape;
}

// A segment clipped to the inside of a footprint (inset by `inset`): the pieces between its
// crossings of the outline whose middles lie inside.
function clipToFootprint(entry, ax, az, bx, bz) {
  const ts = [0, 1];
  const ring = entry.local;
  const sx = bx - ax, sz = bz - az;
  for (let i = 0; i + 1 < ring.length; i += 1) {
    const [cx, cz] = ring[i];
    const [dx, dz] = ring[i + 1];
    const ex = dx - cx, ez = dz - cz;
    const den = sx * ez - sz * ex;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((cx - ax) * ez - (cz - az) * ex) / den;
    const u = ((cx - ax) * sz - (cz - az) * sx) / den;
    if (t > 0 && t < 1 && u >= 0 && u <= 1) ts.push(t);
  }
  ts.sort((p, q) => p - q);
  const out = [];
  for (let i = 0; i + 1 < ts.length; i += 1) {
    const tm = (ts[i] + ts[i + 1]) / 2;
    if (ts[i + 1] - ts[i] < 1e-4) continue;
    if (insideFootprint(entry, ax + sx * tm, az + sz * tm)) {
      out.push([ax + sx * ts[i], az + sz * ts[i], ax + sx * ts[i + 1], az + sz * ts[i + 1]]);
    }
  }
  return out;
}

// The rooms' woodwork (docs/room-trim.mjs, docs/154-room-trim.md): baseboard, crown, cased doorways
// and corner guards. Null until it has arrived (a house waits for it), false if it cannot.
let ROOM_TRIM = null;
if (typeof sharedAsset === "function") import(sharedAsset("room-trim.mjs")).then((m) => { ROOM_TRIM = m; })
  .catch((error) => { ROOM_TRIM = false; console.warn("kerbside: no room trim", error); });
else ROOM_TRIM = false;

//: A fitted plan's walls and trim, a storey's worth. The plan gives rooms with the walls' depth left
//: between them; drawn as a face to a room, a wall was a sheet with nothing at its ends and a slot
//: of nothing in every doorway. ``walls`` ({ s: a room's side, out: away from the room, depth,
//: ends }) are put together as solid ones, each face in the paint of the room it looks into, a wall
//: over every doorway, and the trim over that.
function fittedWalls(entry, { walls, openings, rooms, floorY, up, height, look, faces }) {
  const lining = ROOM_TRIM.liningOf(entry, (p) => [...p], floorY + up, entry.homeShell ? null : liningGlass(entry));
  const outline = [...lining.rings, ...lining.bays.filter((b) => b.y0 < 0.12 && b.y1 > 0.5).map((b) => b.ring)];
  const plan = ROOM_TRIM.trimPlan({ outline, outlineTop: [...lining.rings, ...lining.bays.filter((b) => b.y0 < height - 0.3 && b.y1 >= height - 0.05).map((b) => b.ring)],
    gaps: lining.gaps.filter((g) => g.y1 > 0 && g.y0 < height), doors: lining.doors.filter((d) => Math.abs(d.y0) < 0.9 && d.y1 > 1.2).map((d) => ({ ...d, h: d.y1 })), openings, ceiling: height,
    walls: walls.map(({ s, out, depth, ends }) => ({ a: [s[0] + out[0] * depth / 2, s[1] + out[1] * depth / 2], b: [s[2] + out[0] * depth / 2, s[3] + out[1] * depth / 2], thick: depth, ea: ends[0], eb: ends[1] })) }, look);
  if (!plan) return null;
  const meshes = ROOM_TRIM.trimMeshes(THREE, plan, look, { y: floorY });
  if (faces) {
    const byPaint = new Map(), middle = (r) => r.pts.reduce((p, q) => [p[0] + q[0] / r.pts.length, p[1] + q[1] / r.pts.length], [0, 0]);
    const paintAt = (x, z) => (rooms.find((r) => pointInRing(x, z, r.pts))
      || rooms.reduce((best, r) => { const m = middle(r), d = Math.hypot(m[0] - x, m[1] - z); return d < best.d ? { d, paint: r.paint } : best; }, { d: Infinity, paint: 0 })).paint;
    const face = (a, b, nx, nz, y0, y1) => {
      const paint = paintAt((a[0] + b[0]) / 2 + nx * 0.15, (a[1] + b[1]) / 2 + nz * 0.15);
      if (!byPaint.has(paint)) byPaint.set(paint, new ROOM_TRIM.TrimFaces());
      byPaint.get(paint).quad([a[0], floorY + y0, a[1]], [b[0], floorY + y0, b[1]], [b[0], floorY + y1, b[1]], [a[0], floorY + y1, a[1]], [nx, 0, nz]);
    };
    const onOutline = (x, z) => outline.some((ring) => ring.some((a, i) => {
      const b = ring[(i + 1) % ring.length], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1, t = ((x - a[0]) * dx + (z - a[1]) * dz) / (L * L);
      return t > -0.01 && t < 1.01 && Math.abs((x - a[0]) * dz - (z - a[1]) * dx) / L < 0.006;
    }));
    for (const loop of plan.loops) for (const s of loop.sides) if (!onOutline((s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2)) face(s.a, s.b, s.nx, s.nz, 0, height);
    for (const h of plan.headers) {
      const L = Math.hypot(h.b[0] - h.a[0], h.b[1] - h.a[1]) || 1, nx = -(h.b[1] - h.a[1]) / L, nz = (h.b[0] - h.a[0]) / L, d = h.thick / 2;
      for (const k of [1, -1]) face([h.a[0] + nx * d * k, h.a[1] + nz * d * k], [h.b[0] + nx * d * k, h.b[1] + nz * d * k], nx * k, nz * k, h.y0, height);
    }
    for (const [paint, F] of byPaint) {
      const wall = new THREE.Mesh(ROOM_TRIM.facesGeometry(THREE, F), paintMaterial(paint));
      wall.castShadow = wall.receiveShadow = true; wall.userData.surface = "interior_partition";
      meshes.push(wall);
    }
  }
  return { plan, meshes };
}

function wallQuads(segments, bottom, height) {
  const positions = [], uv = [];
  for (const [ax, az, bx, bz] of segments) {
    const y0 = bottom, y1 = bottom + height;
    positions.push(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y0, az, bx, y1, bz, ax, y1, az);
    const length = Math.hypot(bx - ax, bz - az);
    uv.push(0, 0, length, 0, length, height, 0, 0, length, height, 0, height);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  return geometry;
}

function clipOutsideZones(segment, zones) {
  const [ax, az, bx, bz] = segment, dx = bx - ax, dz = bz - az;
  const ts = [0, 1];
  for (const ring of zones) for (let i = 0; i < ring.length; i += 1) {
    const c = ring[i], d = ring[(i + 1) % ring.length];
    const ex = d[0] - c[0], ez = d[1] - c[1], den = dx * ez - dz * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((c[0] - ax) * ez - (c[1] - az) * ex) / den;
    const u = ((c[0] - ax) * dz - (c[1] - az) * dx) / den;
    if (t > 0 && t < 1 && u >= 0 && u <= 1) ts.push(t);
  }
  ts.sort((a, b) => a - b);
  const pieces = [];
  for (let i = 0; i + 1 < ts.length; i += 1) {
    const m = (ts[i] + ts[i + 1]) / 2;
    if (ts[i + 1] - ts[i] > 1e-6
        && !zones.some((ring) => pointInRing(ax + dx * m, az + dz * m, ring)))
      pieces.push([ax + dx * ts[i], az + dz * ts[i], ax + dx * ts[i + 1], az + dz * ts[i + 1]]);
  }
  return pieces;
}

function entryAccessZones(entry, rooms) {
  const zones = [];
  const rect = (a, b, half) => {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 0.1) return null;
    const nx = -(b[1] - a[1]) / length * half, nz = (b[0] - a[0]) / length * half;
    const ring = [[a[0] + nx, a[1] + nz], [b[0] + nx, b[1] + nz],
      [b[0] - nx, b[1] - nz], [a[0] - nx, a[1] - nz]];
    const samples = Math.ceil(length / 0.2);
    for (let t = 0; t <= samples; t += 1) for (const sign of [-1, 0, 1]) {
      if (!insideFootprint(entry, a[0] + (b[0] - a[0]) * t / samples + nx * sign,
        a[1] + (b[1] - a[1]) * t / samples + nz * sign)) return null;
    }
    return ring;
  };
  for (const door of entry.doors || []) {
    // (One just moved off a bathroom has lost its leaf and its recess until it is hung again: passed over, its way in had
    // the bath across it, 7 of 110 doors round Clay Street, 2026-12-30.)
    if (!door.mesh && !door.offBath) continue;
    const depth = door.stoopPlan?.depth ?? (door.offBath ? 0.9 : 0), narrow = Math.max(0.65, door.width / 2 + 0.12);
    const a = [door.cx + door.nx * 0.05, door.cz + door.nz * 0.05];
    const b = [door.cx + door.nx * (depth + 2.8), door.cz + door.nz * (depth + 2.8)];
    // (Where the house is too shallow or too narrow there for a hall, the doorway itself and a stride past it.)
    const doorway = () => { const c = [door.cx + door.nx * (depth + 1), door.cz + door.nz * (depth + 1)], h = door.width / 2 + 0.12, px = -door.nz * h, pz = door.nx * h; return [[a[0] + px, a[1] + pz], [c[0] + px, c[1] + pz], [c[0] - px, c[1] - pz], [a[0] - px, a[1] - pz]]; };
    const foyer = (door.offBath ? null : rect(a, b, 1.4)) || rect(a, b, narrow) || doorway();
    zones.push(foyer);
    const targets = rooms.filter((r) => ["living", "dining", "corridor"].includes(r.kind))
      .map((r) => r.pts.reduce((p, q) => [p[0] + q[0] / r.pts.length, p[1] + q[1] / r.pts.length], [0, 0]))
      .sort((p, q) => Math.hypot(p[0] - b[0], p[1] - b[1]) - Math.hypot(q[0] - b[0], q[1] - b[1]));
    for (const target of targets) {
      const link = rect(b, target, 0.65);
      if (link) { zones.push(link); break; }
    }
  }
  return zones;
}

function entryTunnelConflict(entry) {
  // Never fit a generic home/door to a headhouse arch. Keep its clipped exterior
  // until there is real interior evidence. Cache after the bores have been built.
  if(entry._tunnelConflictCount===tunnelBores.length)return entry._tunnelConflict;
  entry._tunnelConflictCount=tunnelBores.length;entry._tunnelConflict=false;
  for(const bore of tunnelBores)for(const st of bore.stations) {
    if(st.x<entry.minX || st.x>entry.maxX || st.z<entry.minZ || st.z>entry.maxZ)continue;
    if(insideFootprint(entry,st.x,st.z)
        && pointInTunnelVoid(st.x,groundLiftAt(st.x,st.z)+1,st.z)) {
      entry._tunnelConflict=true;return true;
    }
  }
  return false;
}
//: The inside face of a building's outside walls, INTERIOR_WALL_INSET_M in from the facade and
//: drawn from both sides, with each door's opening, head and reveals; added to ``group`` (none
//: when it is null) from ``floorY`` up ``height``. The thresholds at the doors are returned
//: either way, for the floor.
//
// The city's batched facade is drawn one-sided, from the street: from inside a building it is
// not there at all. Rooms behind a facade with nothing standing in for its inside face showed
// the street through every outside wall, while the footprint the walker collides with held:
// walked up to, the wall that could be seen through stopped the walker at its line
// (2026-11-12, an engine restaurant entered in the Marina). Every interior without a shell of
// its own -- the fitted plans and the engine's houses and restaurants alike -- stands in one.
//: The storefront's glass on each outside wall (the designed front's windows, which are real holes
//: in the facade: cutExteriorWallBands), as {edge: [[t0, t1, sill, head], ...]} -- fractions along
//: the footprint's edge, heights over the floor. The lining is cut there: a restaurant's lining
//: was solid plaster behind every window, a blank white wall from inside and from the street
//: (docs/84-buildings.md).
function liningGlass(entry) {
  return glassOnRing(entry.local, typeof storeExteriorFor === "function" ? storeExteriorFor(entry.way) : null);
}
//: The same for any footprint ring (page metres, [x, z]) and designed front ``plan``.
function glassOnRing(ring, plan) {
  const out = new Map();
  if (!plan?.origin_lon_lat || !ring?.length) return out;
  const [ox, north] = xy(...plan.origin_lon_lat);
  for (const f of plan.facades || []) {
    const ax = ox + f.a[0], az = -(north + f.a[1]), bx = ox + f.b[0], bz = -(north + f.b[1]);
    const flen = Math.hypot(bx - ax, bz - az);
    if (flen < 0.3) continue;
    // The footprint edge this facade stands on: both its ends within 0.35 m of that edge's line.
    let edge = -1, best = Infinity;
    for (let i = 0; i + 1 < ring.length; i += 1) {
      const [px, pz] = ring[i], [qx, qz] = ring[i + 1], len = Math.hypot(qx - px, qz - pz);
      if (len < 0.3) continue;
      const off = (x, z) => Math.abs((x - px) * (qz - pz) - (z - pz) * (qx - px)) / len;
      const d = Math.max(off(ax, az), off(bx, bz));
      if (d < 0.35 && d < best) { best = d; edge = i; }
    }
    if (edge < 0) continue;
    const [px, pz] = ring[edge], [qx, qz] = ring[edge + 1], len2 = (qx - px) ** 2 + (qz - pz) ** 2;
    const tOf = (x, z) => ((x - px) * (qx - px) + (z - pz) * (qz - pz)) / len2;
    for (const o of f.openings || []) {
      if (o.kind !== "window" || !(o.w > 0.2) || !(o.h > 0.2)) continue;
      const at = (u) => [ax + (bx - ax) * (u / flen), az + (bz - az) * (u / flen)];
      const t0 = tOf(...at(o.u)), t1 = tOf(...at(o.u + o.w));
      const lo = Math.max(0, Math.min(t0, t1)), hi = Math.min(1, Math.max(t0, t1));
      if (hi - lo < 1e-3) continue;
      if (!out.has(edge)) out.set(edge, []);
      out.get(edge).push([lo, hi, Math.max(0, o.v || 0), Math.max(0, (o.v || 0) + o.h)]);
    }
  }
  return out;
}
//: A lining's colour: the house's own first wall colour where its layout gives one (the engine's
//: restaurants and shops have a palette), else the plaster.
const LINING_PAINT = new Map();
function liningMaterial(paint) {
  if (!paint) return plasterMaterial;
  if (!LINING_PAINT.has(paint)) LINING_PAINT.set(paint, new THREE.MeshStandardMaterial({ color: new THREE.Color(paint), roughness: 0.92, side: THREE.DoubleSide }));
  return LINING_PAINT.get(paint);
}
function outsideWallLining(entry, group, floorY, height, paint = null) {
  const lining = [], glass = group ? liningGlass(entry) : new Map(), cut = [], trimmed = [];
  // A run of lining from t = from to t = to on edge i, cut round the storefront's glass: full
  // height between the windows, and under the sill and over the head of each.
  const run = (i, from, to, ax, az, bx, bz, ox, oz) => {
    const p = (t) => [ax + (bx - ax) * t + ox, az + (bz - az) * t + oz];
    const panes = (glass.get(i) || []).filter(([a, b]) => b > from && a < to).sort((m, n) => m[0] - n[0]);
    let t = from;
    // (Quads as four [x, y, z] corners, y over the floor; the reveals close the lining's gap to
    // the facade round each window, as the doors' do, so no cavity shows past the glass.)
    const q = (t0, t1, y0, y1) => { const [x0, z0] = p(t0), [x1, z1] = p(t1); cut.push([[x0, y0, z0], [x1, y0, z1], [x1, y1, z1], [x0, y1, z0]]); };
    const r = (t0, t1, y0, y1) => { const [x0, z0] = p(t0), [x1, z1] = p(t1); cut.push([[x0 - ox, y0, z0 - oz], [x1 - ox, y0, z1 - oz], [x1, y1, z1], [x0, y1, z0]]); };
    for (const [a0, b0, sill0, head0] of panes) {
      const a = Math.max(from, a0), b = Math.min(to, b0);
      if (b <= t) continue;
      const sill = Math.min(sill0, height), head = Math.min(head0, height);
      if (a > t) lining.push([...p(t), ...p(a)]);
      if (sill > 0.02) q(a, b, 0, sill);
      if (head < height - 0.02) q(a, b, head, height);
      if (head - sill > 0.05) for (const at of [a, b]) {
        const [x, z] = p(at); cut.push([[x - ox, sill, z - oz], [x, sill, z], [x, head, z], [x - ox, head, z - oz]]);
      }
      r(a, b, sill, sill); r(a, b, head, head);
      const L = Math.hypot(bx - ax, bz - az), N = Math.hypot(ox, oz);
      if (head - sill > 0.3 && (b - a) * L > 0.25) trimmed.push({ a: [ax, az], ux: (bx - ax) / L, uz: (bz - az) / L, nx: ox / N, nz: oz / N, low: sill < 0.2, o: { u: a * L, v: floorY + sill, w: (b - a) * L, h: head - sill } });
      t = Math.max(t, b);
    }
    if (to > t) lining.push([...p(t), ...p(to)]);
  };
  // The doorway through the wall's depth: its two sides and its head, from the facade to the
  // lining, and its threshold over the floor's edge. The lining stands INTERIOR_WALL_INSET_M
  // inside the facade and the floor stops at it, so every outside door had a hollow either
  // side of it and over it, open to the windows and the gaps along the storey, and a slot in
  // the floor at the step: light showed through all of them, a shaft at every door's edge.
  const reveals = [], thresholds = [];
  const ring = entry.local;
  for (let i = 0; i + 1 < ring.length; i += 1) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 1e-6) continue;
    let nxI = -(bz - az) / len, nzI = (bx - ax) / len;
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    if (!insideFootprint(entry, mx + nxI * 0.3, mz + nzI * 0.3)) { nxI = -nxI; nzI = -nzI; }
    const ox = nxI * INTERIOR_WALL_INSET_M, oz = nzI * INTERIOR_WALL_INSET_M;
    // Its ends mitred to the linings round the corners (liningMitre), as fractions of the edge.
    const [mitreStart, mitreEnd] = liningMitre(entry, i, INTERIOR_WALL_INSET_M).map((m) => m / len);
    let from = mitreStart;
    for (const door of (entry.doors || []).filter((d) => d.edge === i).sort((p, q) => p.t0 - q.t0)) {
      if (door.t0 > from) run(i, from, door.t0, ax, az, bx, bz, ox, oz);
      // Above the doorway.
      lining.push(null, [ax + (bx - ax) * door.t0 + ox, az + (bz - az) * door.t0 + oz, ax + (bx - ax) * door.t1 + ox, az + (bz - az) * door.t1 + oz]);
      // From a hair outside the facade to a hair inside the lining, so both seams are covered.
      const at = (t, o) => [ax + (bx - ax) * t + nxI * o, az + (bz - az) * t + nzI * o];
      const outer = -0.02, inner = INTERIOR_WALL_INSET_M + 0.02;
      for (const t of [door.t0, door.t1]) reveals.push({ kind: "side", a: at(t, outer), b: at(t, inner) });
      reveals.push({ kind: "head", corners: [at(door.t0, outer), at(door.t1, outer), at(door.t1, inner), at(door.t0, inner)] });
      thresholds.push([at(door.t0, outer - 0.03), at(door.t1, outer - 0.03), at(door.t1, inner), at(door.t0, inner)]);
      from = door.t1;
    }
    const to = 1 - mitreEnd;
    if (from < to) run(i, from, to, ax, az, bx, bz, ox, oz);
  }
  if (!group) return { thresholds };
  const full = [], lintels = [];
  for (let k = 0; k < lining.length; k += 1) {
    if (lining[k] === null) { lintels.push(lining[k + 1]); k += 1; } else full.push(lining[k]);
  }
  const paintMaterial = liningMaterial(paint);
  group.add(new THREE.Mesh(wallQuads(full, floorY, height), paintMaterial));
  if (lintels.length) group.add(new THREE.Mesh(wallQuads(lintels, floorY + DOOR_HEIGHT_M, Math.max(0.05, height - DOOR_HEIGHT_M)), paintMaterial));
  // Under each window's sill and over its head, and its reveals (the glass itself is the facade's).
  if (cut.length) {
    const position = [];
    for (const [a, b, c, d] of cut) for (const [x, y, z] of [a, b, c, a, c, d]) position.push(x, floorY + y, z);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
    geometry.computeVertexNormals();
    const panes = new THREE.Mesh(geometry, paintMaterial);
    panes.userData.surface = "interior_window_reveal";
    group.add(panes);
  }
  // Each window's trim in the room, as a house's has (insideTrim, docs/152); no stool under glass
  // that comes down to the floor.
  if (trimmed.length && HOUSE_DETAIL?.insideTrim) {
    const boxes = [];
    for (const t of trimmed) for (const b of HOUSE_DETAIL.insideTrim(t.o, INTERIOR_WALL_INSET_M, 0.02)) {
      if (t.low && b.kind !== "inside_casing") continue;
      const box = wallBox(t.a, t.ux, t.uz, t.nx, t.nz, b, entry.trimMaterial || HOUSE_FIXTURE_MATERIALS.inside);
      box.updateMatrix(); box.geometry.applyMatrix4(box.matrix); boxes.push(box.geometry);
    }
    const geometry = boxes.length ? mergeParts(boxes) : null;
    if (geometry) {
      const trim = new THREE.Mesh(geometry, entry.trimMaterial || HOUSE_FIXTURE_MATERIALS.inside);
      trim.receiveShadow = true; trim.userData.surface = "interior_window_reveal";
      group.add(trim);
    }
  }
  if (reveals.length) {
    const position = [];
    const quad = (p, q, r, s) => position.push(...p, ...q, ...r, ...p, ...r, ...s);
    for (const reveal of reveals) {
      if (reveal.kind === "side") {
        const [px, pz] = reveal.a, [qx, qz] = reveal.b;
        quad([px, floorY, pz], [qx, floorY, qz], [qx, floorY + DOOR_HEIGHT_M, qz], [px, floorY + DOOR_HEIGHT_M, pz]);
      } else {
        const y = floorY + DOOR_HEIGHT_M;
        const [p, q, r, s] = reveal.corners.map(([x, z]) => [x, y, z]);
        quad(p, q, r, s);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
    geometry.computeVertexNormals();
    const revealMesh = new THREE.Mesh(geometry, plasterMaterial);
    revealMesh.userData.surface = "interior_door_reveal";
    group.add(revealMesh);
  }
  return { thresholds };
}
//: Whether a building's door leads into rooms: the same rules buildInterior keeps. The door's
//: hint and Enter both ask this -- they asked only for a fitted plan, so a shop or restaurant
//: (whose rooms are not drawn without its own layout) said "Enter -- go in", opened its door and
//: left the walker on the step, looking in at a wall it could not walk through (2026-11-12).
function entryRoomsPossible(entry) {
  if (!entry || entry.way.parkFacility || entry.way._structure) return false;
  if (entryTunnelConflict(entry)) return false;
  if (entry.generatedInteriorRef && !entry.generatedInteriorFailed) return true;
  if (!entry.customInteriorFailed && (entry.customInteriorEnabled || homeEditorBridge?.access.designs.some(d=>d.target.buildingId===String(entry.way.osm_id)))) return true;
  if(emptyMarinaLegacy(entry))return !entry.emptyMarinaFailed;
  if (!HEADSET && commercialInterior(entry)) return false;
  return Boolean(INTERIORS && entry.fit);
}
//: A fitted floor plan laid out in its house: { plan, nx, ny, sx, sy, storeys, storeyM, place(u, v, i, j), rooms: [{ kind, pts }] }, or null.
function fittedPlan(entry) {
  if (!INTERIORS || !entry.fit) return null;
  const [ti, rotated, nx, ny, lon, lat, yawDeg, L, W, storeys, storeyM] = entry.fit;
  const plan = INTERIORS.library[ti];
  if (!plan) return null;
  const [cxE, cyN] = xy(lon, lat);
  const yaw = (yawDeg * Math.PI) / 180;
  const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
  const along = rotated ? plan.w : plan.l, across = rotated ? plan.l : plan.w;
  const sx = L / (nx * along), sy = W / (ny * across);
  // A plan point (u, v), in tile (i, j), to page x, z.
  const place = (u, v, i, j) => {
    const pu = rotated ? v : u, pv = rotated ? -u : v;
    const U = -L / 2 + (i + 0.5) * (L / nx) + pu * sx;
    const V = -W / 2 + (j + 0.5) * (W / ny) + pv * sy;
    const east = cxE + U * cosY - V * sinY;
    const north = cyN + U * sinY + V * cosY;
    return [east, -north];
  };
  const rooms = [];
  for (let i = 0; i < nx; i += 1) for (let j = 0; j < ny; j += 1)
    for (const [kindIndex, flat] of plan.rooms) {
      const pts = [];
      for (let k = 0; k + 1 < flat.length; k += 2) pts.push(place(flat[k] / 100, flat[k + 1] / 100, i, j));
      rooms.push({ kind: INTERIORS.kinds[kindIndex], pts });
    }
  return { plan, nx, ny, sx, sy, storeys, storeyM, place, rooms };
}
//: The doors of a house with a fitted plan put where they stay (none into a bathroom), before anything is hung or cut for them:
//: the Unreal export hangs its doors and cuts the shell first and furnishes after, and a door moved only then left its old opening
//: in front of the bath, its clear way in beside it (seven doors round Clay Street, 2026-12-30). How many were moved.
function settleFittedDoors(entry) {
  if (entry.generatedInteriorRef || (!HEADSET && commercialInterior(entry)) || typeof doorsOffBathrooms !== "function") return 0;
  const laid = fittedPlan(entry); if (!laid) return 0;
  return doorsOffBathrooms(entry, (x, z) => (laid.rooms.find((r) => pointInRing(x, z, r.pts)) || {}).kind || null);
}
function buildInterior(entry) {
  if (entry.way.parkFacility || entry.way._structure) return;
  if(entryTunnelConflict(entry))return;
  if ((entry.customInteriorEnabled || homeEditorBridge?.access.designs.some(d => d.target.buildingId === String(entry.way.osm_id))) && !entry.customInteriorFailed && !entry.capturingEditorBaseline) { requestGeneratedInterior(entry); return; }
  if (entry.generatedInteriorRef && !entry.generatedInteriorFailed) {
    if (!entry.interior) requestGeneratedInterior(entry);
    return;
  }
  if(emptyMarinaLegacy(entry)){if(!INTERIORS||!entry.fit||!INTERIORS_SETTLED||!HOME_OPENINGS_SETTLED)return;if(!entry.emptyMarinaFailed){entry.emptyMarinaShell=true;requestGeneratedInterior(entry);}return;}
  // Without an accepted tenant-specific layout keep a shop's shell, not domestic bedrooms,
  // baths and sofas behind its sign. Residential upper floors require a separate envelope.
  if (!HEADSET && commercialInterior(entry)) return;
  if (entry.interior || !INTERIORS || !entry.fit) return;
  if (typeof ROOM_TRIM !== "undefined" && ROOM_TRIM === null) return;   // on its way
  const laid = fittedPlan(entry);
  if (!laid) return;
  const { plan, nx, ny, sx, sy, storeys, storeyM, place } = laid;
  const centreX = (entry.minX + entry.maxX) / 2, centreZ = (entry.minZ + entry.maxZ) / 2;
  const floorY = entryFloorY(entry);
  const homeSpec = HOME_RENDER.get(String(entry.way.osm_id));
  const visibleHeight = homeSpec ? homeSpec.base + homeSpec.height - floorY : null;
  // The ceiling at the first storey line, not the roof.
  const storeyStep = entry.homeShell && visibleHeight > 2.3 ? homeStoreyHeight(entry, visibleHeight) : null;
  const height = storeyStep
    ? Math.min(storeyStep - 0.06, visibleHeight - ROOF_OVER_CEILING_M)
    : Math.max(2.4, Math.min(storeyM || 3.0, 4.5)) - 0.06;
  const group = new THREE.Group();
  group.name = `interior:${entry.way.osm_id}`;
  const segments = [];
  const colouredSegments = new Map();
  const drawnPartitions = new Set(), solidWalls = [];
  const doorsInPlan = [];
  const interiorDoorSpecs = new Map();
  const roomSpecs = [];
  const theme = Math.abs(Number(entry.way.osm_id) || 0) % INTERIOR_WALL_PALETTES.length;
  const stairCuts = (entry.doors || []).map(stoopCutRing).filter(Boolean);
  const accessRooms = laid.rooms;
  entry.accessZones = entryAccessZones(entry, accessRooms);
  const houseSeed = Math.abs(Number(entry.way.osm_id) || 0);
  const roomKindAt = (x, z) => (accessRooms.find((r) => pointInRing(x, z, r.pts)) || {}).kind || null;
  // No street door into a bathroom (module 23 doorsOffBathrooms): before the walls are cut for the doors.
  if (typeof doorsOffBathrooms === "function" && doorsOffBathrooms(entry, roomKindAt)) entry.accessZones = entryAccessZones(entry, accessRooms);
  // Which rooms a line between two rooms divides (sampled a little either side of its middle).
  const sidesOf = (ax, az, bx, bz) => {
    const len = Math.hypot(bx - ax, bz - az) || 1;
    const nx = -(bz - az) / len * 0.3, nz = (bx - ax) / len * 0.3;
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    return [roomKindAt(mx + nx, mz + nz), roomKindAt(mx - nx, mz - nz)];
  };
  let roomCounter = 0, lastPaint = -1;
  for (let i = 0; i < nx; i += 1) {
    for (let j = 0; j < ny; j += 1) {
      for (const [x, y, w] of plan.doors) {
        const [px, pz] = place(x, y, i, j);
        doorsInPlan.push([px, pz, w * Math.max(sx, sy)]);
      }
      for (const [kindIndex, flat] of plan.rooms) {
        const kind = INTERIORS.kinds[kindIndex];
        const pts = [];
        for (let k = 0; k + 1 < flat.length; k += 2) pts.push(place(flat[k] / 100, flat[k + 1] / 100, i, j));
        if (pts.length < 3) continue;
        // The room's floor, where the room lies inside the building.
        const inside = pts.filter(([px, pz]) => insideFootprint(entry, px, pz)).length;
        const edgesInside = pts.every((a, edge) => {
          const b = pts[(edge + 1) % pts.length];
          const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.2));
          for (let t = 1; t < n; t += 1)
            if (!insideFootprint(entry, a[0] + (b[0] - a[0]) * t / n,
              a[1] + (b[1] - a[1]) * t / n)) return false;
          return true;
        });
        if (inside === pts.length && edgesInside) {
          // A room polygon that meets the recessed entry cannot paint across
          // the open stairwell. The common slab below it carries the rest.
          const intersectsStair = stairCuts.some((cut) => cut.some(([px, pz]) => pointInRing(px, pz, pts))
            || pts.some(([px, pz]) => pointInRing(px, pz, cut)));
          if (!intersectsStair) {
            const shape = new THREE.Shape(pts.map(([px, pz]) => new THREE.Vector2(px, -pz)));
            const floor = new THREE.Mesh(new THREE.ShapeGeometry(shape), houseFloorMaterial(houseSeed));
            floor.rotation.x = -Math.PI / 2;
            floor.position.y = floorY + 0.01;
            floor.receiveShadow = true;
            group.add(floor);
            // Fitted carpet in some rooms: the room's own shape, the pattern at its own size.
            const carpetSeed = houseSeed * 7 + roomCounter * 31;
            if (random(carpetSeed) < (CARPET_SHARE[kind] || 0)) {
              const style = CARPET_STYLES[Math.floor(random(carpetSeed + 3) * CARPET_STYLES.length) % CARPET_STYLES.length];
              const colour = Math.floor(random(carpetSeed + 9) * CARPET_COLOURS.length) % CARPET_COLOURS.length;
              const carpet = new THREE.Mesh(new THREE.ShapeGeometry(shape), carpetMaterial(style, colour));
              carpet.rotation.x = -Math.PI / 2;
              carpet.position.y = floorY + 0.022;
              carpet.receiveShadow = true;
              carpet.userData = { surface: "furnishing:carpet", carpet: style, colour };
              group.add(carpet);
            }
          }
        }
        // A partly clipped room can still hold a safe furnishing. Placement
        // tests the entire object's bounds against both room and footprint.
        const paint = roomPaint(houseSeed, roomCounter, lastPaint);
        lastPaint = paint;
        roomCounter += 1;
        roomSpecs.push({ kind, pts, paint, tile: [i, j] });
        // Its walls, clipped to the footprint, with the plan's doorways left open.
        for (let k = 0; k < pts.length; k += 1) {
          const [ax, az] = pts[k];
          const [bx, bz] = pts[(k + 1) % pts.length];
          const len = Math.hypot(bx - ax, bz - az);
          if (len < 0.2) continue;
          let pieces = [[0, 1]];
          for (const [dx, dz, dw] of doorsInPlan) {
            const t = ((dx - ax) * (bx - ax) + (dz - az) * (bz - az)) / (len * len);
            const off = Math.abs((dx - ax) * (bz - az) - (dz - az) * (bx - ax)) / len;
            if (off > 0.45 || t < 0 || t > 1) continue;
            const doorKey = `${Math.round(dx * 10)}:${Math.round(dz * 10)}`;
            if (!interiorDoorSpecs.has(doorKey) && insideFootprint(entry, dx, dz)) {
              const sides = sidesOf(ax, az, bx, bz);
              interiorDoorSpecs.set(doorKey, { lines: [], x: dx, z: dz, width: Math.min(1.25, Math.max(0.75, dw)),
                yaw: -Math.atan2(bz - az, bx - ax),
                // An open way through, cased in wood: the only doors are those to the street
                // (docs/154-room-trim.md). Between the open rooms not even a casing.
                kind: sides.every((k) => OPEN_PLAN.has(k)) ? "open_plan" : "doorway" });
            }
            // Where this room's side of the wall is, from the door's own line (the wall's depth there).
            const spec = interiorDoorSpecs.get(doorKey);
            if (spec) spec.lines.push((ax - dx) * Math.sin(spec.yaw) + (az - dz) * Math.cos(spec.yaw));
            const half = Math.max(0.45, dw / 2) / len;
            pieces = pieces.flatMap(([p, q]) => (t - half > q || t + half < p) ? [[p, q]]
              : [[p, Math.max(p, t - half)], [Math.min(q, t + half), q]].filter(([r, s]) => s - r > 1e-3));
          }
          for (const [p, q] of pieces) {
            for (const s of clipToFootprint(entry, ax + (bx - ax) * p, az + (bz - az) * p,
                                            ax + (bx - ax) * q, az + (bz - az) * q)
              .flatMap((s) => clipOutsideZones(s, entry.accessZones))) {
              const mx = (s[0] + s[2]) / 2, mz = (s[1] + s[3]) / 2;
              // Template perimeter walls must not re-cover canonical window holes.
              if (entry.local.slice(0, -1).some((a, edge) => {
                const b = entry.local[edge + 1], dx = b[0] - a[0], dz = b[1] - a[1];
                const len = Math.hypot(dx, dz);
                const t = ((mx - a[0]) * dx + (mz - a[1]) * dz) / (len * len);
                return t >= 0 && t <= 1 && Math.abs((mx - a[0]) * dz - (mz - a[1]) * dx) / len < 0.25;
              })) continue;
              // Open plan: no wall between the kitchen, the living room and the dining room.
              const [sideA, sideB] = sidesOf(s[0], s[1], s[2], s[3]);
              if (OPEN_PLAN.has(sideA) && OPEN_PLAN.has(sideB)) continue;
              segments.push(s);
              // As deep as the plan leaves between this room and the next; at a room's corner run
              // on by as much, so the two walls there close it.
              {
                const L = Math.hypot(s[2] - s[0], s[3] - s[1]) || 1; let ox = -(s[3] - s[1]) / L, oz = (s[2] - s[0]) / L;
                if (pointInRing(mx + ox * 0.06, mz + oz * 0.06, pts)) { ox = -ox; oz = -oz; }
                let depth = 0.1;
                for (const r of accessRooms) for (let m = 0; m < r.pts.length; m += 1) {
                  const a = r.pts[m], b = r.pts[(m + 1) % r.pts.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 0.3) continue;
                  const vx = (b[0] - a[0]) / l, vz = (b[1] - a[1]) / l; if (Math.abs(vx * ox + vz * oz) > 0.1) continue;
                  const t = (mx - a[0]) * vx + (mz - a[1]) * vz, d = (a[0] - mx) * ox + (a[1] - mz) * oz;
                  if (t > 0 && t < l && d > 0.02 && d < 0.5 && (depth === 0.1 || d < depth)) depth = d;
                }
                // (Not where the room itself goes on past the corner.)
                const ux = (s[2] - s[0]) / L * 0.05, uz = (s[3] - s[1]) / L * 0.05;
                const corner = (x, z, k) => (pts.some((v) => Math.hypot(v[0] - x, v[1] - z) < 0.02) && !pointInRing(x + ux * k - ox * 0.03, z + uz * k - oz * 0.03, pts) ? Math.min(depth, 0.15) : 0);
                solidWalls.push({ s, out: [ox, oz], depth, ends: [corner(s[0], s[1], -1), corner(s[2], s[3], 1)] });
              }
              const aKey = `${Math.round(s[0] * 100)}:${Math.round(s[1] * 100)}`;
              const bKey = `${Math.round(s[2] * 100)}:${Math.round(s[3] * 100)}`;
              const segmentKey = aKey < bKey ? `${aKey}|${bKey}` : `${bKey}|${aKey}`;
              if (drawnPartitions.has(segmentKey)) continue;
              drawnPartitions.add(segmentKey);
              if (!colouredSegments.has(paint)) colouredSegments.set(paint, []);
              colouredSegments.get(paint).push(s);
            }
          }
        }
      }
    }
  }
  // The outside walls' inner face in the paint of the room it bounds. The plan's own perimeter
  // walls are not drawn (they would cover the windows), so every room's outside wall was the
  // shell's lining, one colour for the whole house, beside partitions in each room's own: the
  // house's wall colour seen from inside, wherever a room met the outside. Each room paints its
  // stretch of each outside wall instead, a hair inside the lining and from the lining's own
  // panels, so the doors and windows stay open through it.
  // Where no room of the plan runs along a stretch of wall (a footprint the plan does not fill),
  // the room beside it carries its paint along.
  if (entry.homeShell?.liningFaces) {
    const skins = new Map();
    for (const face of entry.homeShell.liningFaces) {
      const off = (v) => (v[0] - face.a[0]) * face.nx + (v[1] - face.a[1]) * face.nz;
      const u = (v) => (v[0] - face.a[0]) * face.ux + (v[1] - face.a[1]) * face.uz;
      const lined = face.inset ?? INTERIOR_WALL_INSET_M;
      const [mitreStart, mitreEnd] = face.edge === null ? [0, 0] : liningMitre(entry, face.edge, lined + ROOM_SKIN_INSET_M * 2);
      const stretches = [];
      for (const { pts, paint } of roomSpecs) {
        for (let k = 0; k < pts.length; k += 1) {
          const p = pts[k], q = pts[(k + 1) % pts.length];
          if (Math.abs(off(p)) > ROOM_SKIN_REACH_M || Math.abs(off(q)) > ROOM_SKIN_REACH_M) continue;
          const u0 = Math.max(Math.min(u(p), u(q)), mitreStart), u1 = Math.min(Math.max(u(p), u(q)), face.length - mitreEnd);
          if (u1 - u0 >= 0.05) stretches.push([u0, u1, paint]);
        }
      }
      if (!stretches.length) {
        // A wall no room's edge runs along -- a recess in the footprint -- in the paint of the
        // room just inside it, or of the nearest.
        const mid = face.length / 2, inward = 0.5;
        const x = face.a[0] + face.ux * mid + face.nx * inward, z = face.a[1] + face.uz * mid + face.nz * inward;
        let nearest = roomSpecs.find(({ pts }) => pointInRing(x, z, pts)), best = Infinity;
        if (!nearest) for (const room of roomSpecs) {
          const cx = room.pts.reduce((t, v) => t + v[0], 0) / room.pts.length, cz = room.pts.reduce((t, v) => t + v[1], 0) / room.pts.length;
          const d = Math.hypot(cx - x, cz - z);
          if (d < best) { best = d; nearest = room; }
        }
        if (!nearest) continue;
        stretches.push([mitreStart, face.length - mitreEnd, nearest.paint]);
      }
      stretches.sort((p, q) => p[0] - q[0]);
      // End to end along the wall: each stretch to where the next begins, the first from the
      // wall's start and the last to its end.
      stretches[0][0] = mitreStart;
      for (let i = 0; i + 1 < stretches.length; i += 1) stretches[i][1] = Math.max(stretches[i][1], stretches[i + 1][0]);
      stretches[stretches.length - 1][1] = Math.max(stretches[stretches.length - 1][1], face.length - mitreEnd);
      stretches.forEach(([u0, u1, paint], i) => {
        const inset = lined + ROOM_SKIN_INSET_M * (1 + (i % 2));
        const panels = face.panels.map(([x0, y0, x1, y1]) => [Math.max(x0, u0), Math.max(y0, floorY), Math.min(x1, u1), Math.min(y1, floorY + height + 0.06)])
          .filter(([x0, y0, x1, y1]) => x1 > x0 + 1e-3 && y1 > y0 + 1e-3);
        if (!panels.length) return;
        if (!skins.has(paint)) skins.set(paint, []);
        skins.get(paint).push(homeWallGeometry(face.a, face.ux, face.uz, panels, face.nx * inset, face.nz * inset));
      });
    }
    for (const [paint, pieces] of skins) {
      const geometry = mergeParts(pieces);
      if (!geometry) continue;
      const skin = new THREE.Mesh(geometry, paintMaterial(paint));
      skin.receiveShadow = true;
      skin.userData.surface = "interior_wall_paint";
      group.add(skin);
    }
  }
  // The house's way with its woodwork: its windows' trim in the rooms is of it too.
  const trim = typeof ROOM_TRIM !== "undefined" && ROOM_TRIM ? ROOM_TRIM : null;
  const houseWay = trim && HOUSE_DETAIL ? HOUSE_DETAIL.houseStyle(houseSeed, homeSpec?.material?.name) : null;
  const look = trim?.trimLook({ id: houseSeed, style: houseWay && (houseWay.casing === "bead" || houseWay.cornice === "brackets") ? "traditional" : null });
  if (trim) ROOM_TRIM.dressWindows(THREE, entry, look.tone);
  // The outside walls' inner face, inset, with the building's own doors open through it; and
  // the threshold at each door. (A house drawn as its own shell has no lining, and its shell
  // has its own reveals.)
  const { thresholds } = outsideWallLining(entry, entry.homeShell ? null : group, floorY, height);
  const ring = entry.local;
  if (thresholds.length) {
    const position = [];
    for (const corners of thresholds) {
      const [p, q, r, s] = corners.map(([x, z]) => [x, floorY + 0.004, z]);
      position.push(...p, ...q, ...r, ...p, ...r, ...s);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
    geometry.computeVertexNormals();
    const sill = new THREE.Mesh(geometry, houseFloorMaterial(houseSeed));
    sill.userData.surface = "interior_threshold";
    group.add(sill);
  }
  // The rooms' walls and their trim, together (fittedWalls); the bare faces without it.
  const doorways = [...interiorDoorSpecs.values()].filter((spec) => spec.kind !== "open_plan").map((spec) => {
    const near = spec.lines.filter((v) => Math.abs(v) < 0.45), lo = near.length ? Math.min(...near) : -0.05, hi = near.length ? Math.max(...near) : 0.05;
    const v = (lo + hi) / 2, thick = Math.max(0.1, hi - lo), ux = Math.cos(spec.yaw), uz = -Math.sin(spec.yaw), x = spec.x + Math.sin(spec.yaw) * v, z = spec.z + Math.cos(spec.yaw) * v, half = spec.width / 2;
    return { a: [x - ux * half, z - uz * half], b: [x + ux * half, z + uz * half], width: spec.width, height: DOOR_HEIGHT_M, thick, type: "doorway" };
  });
  const storeyWalls = (up, tall, faces) => fittedWalls(entry, { walls: solidWalls, openings: doorways, rooms: roomSpecs, floorY, up, height: tall, look, faces });
  const ground = trim ? storeyWalls(0, height, true) : null;
  if (ground) { for (const mesh of ground.meshes) if (mesh.userData.surface !== "room_trim") group.add(mesh); }
  else for (const [paint, roomSegments] of colouredSegments) {
    const partitions = new THREE.Mesh(wallQuads(roomSegments, floorY, height), paintMaterial(paint));
    partitions.castShadow = true;
    group.add(partitions);
  }
  // Share static wall/floor batches before repeating storeys; furniture
  // stays apart for asset replacement.
  batchHomeShell(group);
  const lights = [];
  roomSpecs.forEach((room, index) => {
    room.light = furnishRoom(group, entry, room, floorY, height, doorsInPlan, index);
    if (room.light) lights.push(room.light);
  });
  // Floor and ceiling over the whole footprint.
  // The floors and ceilings stop at the lining, INTERIOR_WALL_INSET_M inside the outer wall:
  // run out to the footprint, their edges lay in the wall's own plane and showed through it
  // from the street as a dashed white line along every storey.
  const slabRing = insetRing(entry, ring.slice(0, -1), INTERIOR_WALL_INSET_M);
  const outline = floorShapeWithStairCuts(slabRing, stairCuts);
  const slab = new THREE.Mesh(new THREE.ShapeGeometry(outline), houseFloorMaterial(houseSeed));
  slab.rotation.x = -Math.PI / 2;
  slab.position.y = floorY;
  slab.receiveShadow = true;
  slab.userData.surface = "interior_base_floor";
  const ceilingOutline = new THREE.Shape(slabRing.map(([px, pz]) => new THREE.Vector2(px, -pz)));
  const ceiling = new THREE.Mesh(new THREE.ShapeGeometry(ceilingOutline), ceilingMaterial);
  ceiling.rotation.x = -Math.PI / 2;
  ceiling.position.y = floorY + height;
  ceiling.userData.surface = "interior_ceiling";
  group.add(slab, ceiling);
  if (storeyStep) {
    const groundObjects = [...group.children];   // (the trim is laid for each storey: the street door is the ground's)
    // A floor on each storey line with a storey's room above it; the top one runs to the roof.
    for (let level = 1; level * storeyStep + 2.3 <= visibleHeight + 1e-6; level += 1) {
      const upperHeight = Math.min(storeyStep - 0.06, visibleHeight - level * storeyStep - ROOF_OVER_CEILING_M);
      const stretch = upperHeight / height;
      const upper = new THREE.Group();
      upper.position.y = level * storeyStep;
      upper.userData = { surface: "interior_storey", level, height: upperHeight, grade: "repeated_fitted_plan_not_measured" };
      for (const original of groundObjects) {
        if (original === slab) continue;
        const copy = original.clone(true);
        copy.traverse((o) => { if (o.isMesh) o.userData.sharedInteriorAsset = true; });
        // Its ceiling and lights at its own storey line; its walls the storey's height.
        if (original === ceiling || original.userData.surface === "furnishing:ceiling_light")
          copy.position.y = original.position.y + upperHeight - height;
        else if (original.isMesh) { copy.scale.y = stretch; copy.position.y = floorY * (1 - stretch); }
        upper.add(copy);
      }
      // External entrance recesses belong only to the ground floor.
      const upperFloor = new THREE.Mesh(new THREE.ShapeGeometry(ceilingOutline), houseFloorMaterial(houseSeed));
      upperFloor.rotation.x = -Math.PI / 2;
      upperFloor.position.y = floorY;
      upperFloor.receiveShadow = true;
      upper.add(upperFloor);
      if (trim) for (const mesh of storeyWalls(upper.position.y, upperHeight, false)?.meshes || []) upper.add(mesh);
      group.add(upper);
    }
  }
  if (ground) for (const mesh of ground.meshes) if (mesh.userData.surface === "room_trim") group.add(mesh);
  group.traverse((o) => { if (o.isMesh) o.renderOrder = entry.homeShell ? 0 : INTERIOR_ORDER; });
  group.userData = { surface: "interior", grade: "inferred", plan: plan.id, source: plan.src,
    attribution: (INTERIORS.sources[plan.src] || {}).attribution, storeys, stretch: [entry.fit[11], entry.fit[12]] };
  if (typeof clearRoomsOfGarages === "function") clearRoomsOfGarages(entry, group);
  interiorGroup.add(group);
  const source = INTERIORS.sources[plan.src] || {};
  const floorSurface = (x, z) => (insideFootprint(entry, x, z) ? floorY : null);
  standingSurfaces.add(floorSurface);
  if (typeof syncPlainRooms === "function") queueMicrotask(() => syncPlainRooms(entry));
  entry.interior = { group, segments, floorSurface, rooms: roomSpecs, lights, floorY, height, trimPlan: ground?.plan || null,
    doorSpecs: [...interiorDoorSpecs.values()].map((spec) => ({ ...spec })),
    plan: `${plan.src === "resplan" ? "ResPlan dwelling" : "Swiss Dwellings building"} ${plan.id}${nx * ny > 1 ? ` ×${nx * ny}` : ""} (${source.license || ""})` };
  interiorsBuilt.add(entry);
  kbRoomsBackdrop(entry);
}

//: The house's rooms kept behind its garage doors (GARAGE_OPENINGS.clearOfGarages): a door stands
//: GARAGE_RECESS_M back in its wall, and the rooms run to the wall's face. Each mesh is looked at
//: once; what is loaded later (the furniture's models) when it is in: ``later``.
const garageClearedMeshes = new WeakSet();
function clearRoomsOfGarages(entry, group, later = [4000, 15000]) {
  const frames = (entry.way.garages || []).map((g) => garageFrameFor(g)).filter((f) => f && f.depth > 0);
  if (!frames.length || !group) return 0;
  let n = 0;
  root.updateWorldMatrix(true, false); group.updateWorldMatrix(true, true);
  const home = root.matrixWorld.clone().invert(), m = new THREE.Matrix4(), box = new THREE.Box3();
  const mids = frames.map((f) => ({ x: f.cx, z: -f.cy, r: f.width / 2 + 0.4, y0: f.base, y1: f.base + f.height }));
  group.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || !o.geometry?.attributes?.position || garageClearedMeshes.has(o)) return;
    garageClearedMeshes.add(o);
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    m.multiplyMatrices(home, o.matrixWorld);
    box.copy(o.geometry.boundingBox).applyMatrix4(m);
    if (!mids.some((d) => box.max.y > d.y0 && box.min.y < d.y1 && box.max.x > d.x - d.r && box.min.x < d.x + d.r && box.max.z > d.z - d.r && box.min.z < d.z + d.r)) return;
    const got = GARAGE_OPENINGS.clearOfGarages(THREE, o.geometry, m.elements, frames);
    if (!got) return;
    // (A shared model's file stays as it is: this one mesh has a cut copy, its own.)
    if (!o.userData.sharedInteriorAsset) o.geometry.dispose();
    got.userData.garageCut = true; o.geometry = got; n += 1;
    if (!got.index.count) { o.visible = false; o.userData = { ...o.userData, exportSkip: true }; }   // (all of it stood there)
  });
  for (const ms of later) setTimeout(() => { if (entry.interior?.group === group) clearRoomsOfGarages(entry, group, []); }, ms);
  return n;
}

//: The stand-in room a storefront has behind its glass (storefront-renderer.mjs drawBackdrop: a
//: counter, white stands with boxes on them) is there only while the building has no rooms of its
//: own, nor one of the city's (``cityRoom``): it stood among the real ones, a row of coloured
//: boxes in the middle of a living room (docs/148).
function kbRoomsBackdrop(entry) {
  entry.way._roomsIn = Boolean(entry.interior || entry.cityRoom);
  const back = typeof storeExteriorDrawn !== "undefined" ? storeExteriorDrawn.get(entry.way)?.getObjectByName("store-backdrop") : null;
  if (back) back.visible = !entry.way._roomsIn;
  return Boolean(back);
}

// Captured on opening the editor, never on the render loop. The snapshot stays
// stable even if deferred furniture model downloads finish afterwards.
function fittedInteriorSnapshot(entry) {
  if (entry.fittedEditorSnapshot) return structuredClone(entry.fittedEditorSnapshot);
  const interior = entry.interior;
  if (!entry.fit || !interior || interior.generated || !Array.isArray(interior.rooms)
      || !Array.isArray(entry.local) || !Array.isArray(interior.doorSpecs))
    throw new Error("The fitted interior is not ready for editing");
  const [,, nx, ny, lon, lat] = entry.fit;
  const origin = xy(lon, lat), id = String(entry.way.osm_id), floorY = interior.floorY;
  const windows = (entry.homeShell?.group.userData.windows || []).map((w) => ({
    edge:w.edge, u:w.u, v:w.v-floorY, w:w.w, h:w.h,
  })).filter((w) => Number.isInteger(w.edge) && [w.u,w.v,w.w,w.h].every(Number.isFinite));
  const roleFor = (kind) => ({living:"sofa",bedroom:"bed",dining:"dining_table",office:"desk",kitchen:"counter",bathroom:"bath_sink",storage:"washing_machine"}[kind] || kind);
  const objectsIn = (parent, offset) => {
    const objects = [];
    for (const item of parent.children) {
      const surface = item.userData?.surface || "";
      if (!surface.startsWith("furnishing:") || ["furnishing:ceiling_light","furnishing:picture","furnishing:carpet"].includes(surface)) continue;
      const details = item.userData.editorFurnishing;
      let size = details?.size;
      if (!size) {
        // Older procedural room furniture has no model record. Measure the
        // existing meshes in the holder's local axes, including its rotation.
        item.updateWorldMatrix(true, true);
        const inverse = new THREE.Matrix4().copy(item.matrixWorld).invert(), bounds = new THREE.Box3();
        item.traverse((mesh) => {
          if (!mesh.isMesh || !mesh.geometry) return;
          if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
          if (!mesh.geometry.boundingBox) return;
          bounds.union(mesh.geometry.boundingBox.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse,mesh.matrixWorld)));
        });
        if (bounds.isEmpty()) continue;
        const v = bounds.getSize(new THREE.Vector3()); size = [v.x,v.y,v.z];
      }
      if (!size.every((v) => Number.isFinite(v) && v > .001)) continue;
      const role = details?.role || roleFor(surface.slice("furnishing:".length));
      const object = { role, position:[item.position.x,item.position.y+offset,item.position.z],size:[...size],yaw:item.rotation.y };
      if (details?.asset) { const a=details.asset; object.asset={id:a.id,role:a.role||role,model:a.model,license:a.license,source:a.source,attribution:a.attribution,dimensions_m:a.dimensions_m,procedural:false}; }
      objects.push(object);
    }
    return objects;
  };
  const roomSnapshots = () => interior.rooms.map((r) => ({kind:r.kind,pts:r.pts.map((p)=>[...p]),
    color:`#${WALL_PAINTS[r.paint].toString(16).padStart(6,"0")}`,tile:r.tile ? [...r.tile] : null}));
  const segments = () => interior.segments.map((s) => ({coordinates:[...s],structural_status:"unverified_game_partition"}));
  const doorSnapshot = (d) => {
    const dx=Math.cos(d.yaw)*d.width/2, dz=-Math.sin(d.yaw)*d.width/2;
    return {segment:[[d.x-dx,d.z-dz],[d.x+dx,d.z+dz]],type:"doorway",leaf_count:0};
  };
  const nativeDoors = (entry.doors || []).filter((d)=>[d.cx,d.cz,d.ux,d.uz,d.width].every(Number.isFinite)).map((d)=>({
    segment:[[d.cx-d.ux*d.width/2,d.cz-d.uz*d.width/2],[d.cx+d.ux*d.width/2,d.cz+d.uz*d.width/2]],
    type:"entrance",entrance:true,leaf_count:0,
  }));
  const levels=[{level:0,elevation:0,height:interior.height,rooms:roomSnapshots(),segments:segments(),
    openings:[...interior.doorSpecs.map(doorSnapshot),...nativeDoors],objects:objectsIn(interior.group,0)}];
  for(const upper of interior.group.children.filter((o)=>o.userData?.surface==="interior_storey")) {
    levels.push({level:upper.userData.level,elevation:upper.position.y,height:upper.userData.height,
      rooms:roomSnapshots(),segments:segments(),openings:interior.doorSpecs.map(doorSnapshot),objects:objectsIn(upper,upper.position.y)});
  }
  const snapshot={id,origin,footprint:entry.local.map((p)=>[...p]),floorY,levels,windows,
    metadata:{source:"fitted_plan_not_measured",stairs:"unknown",decor:"some decorative items are not editable",
      ownership_scope:nx*ny>1||levels.length>1?"unknown_multi_unit":"single_fitted_plan"}};
  entry.fittedEditorSnapshot=structuredClone(snapshot);
  return snapshot;
}

function removeInterior(entry) {
  entry.customWindowShell?.restore();entry.customWindowShell=null;
  if (!entry.interior) return;
  if (typeof noteDoor === "function" && typeof enteredEntry !== "undefined" && entry === enteredEntry) noteDoor("rooms taken down under the walker: " + String(new Error().stack).split("\n").slice(2, 5).map((l) => l.trim().split(" ")[1]).join(" < "));
  interiorGroup.remove(entry.interior.group);
  standingSurfaces.delete(entry.interior.floorSurface);
  // Its own geometry, and the textures drawn for it alone (a shop's shelf labels, a menu board:
  // canvases, one per label) -- the shared furniture files and shared finishes stay.
  entry.interior.group.traverse((o) => {
    if (o.geometry?.userData.garageCut) o.geometry.dispose();   // (a shared model's own cut copy)
    if (o.userData.sharedInteriorAsset) return;
    if (o.geometry) o.geometry.dispose();
    for (const m of o.material ? [].concat(o.material) : []) if (m?.map?.isCanvasTexture) m.map.dispose();
  });
  entry.interior = null;
  interiorsBuilt.delete(entry);
  if (typeof kbRoomsBackdrop === "function") kbRoomsBackdrop(entry);
  if (typeof syncPlainRooms === "function") syncPlainRooms(entry);
  // The furniture files no house draws now are let go a little later (module 23).
  if (typeof sweepGeneratedInteriorAssets === "function" && !removeInterior.sweep)
    removeInterior.sweep = setTimeout(() => { removeInterior.sweep = null; sweepGeneratedInteriorAssets(); }, 20000);
}
window.kerbsideInteriors = () => ({ loaded: Boolean(INTERIORS), built: [...interiorsBuilt].map((e) => e.way.osm_id),
  summary: INTERIORS && INTERIORS.summary, shells: [...homeShells].map((e) => ({
    id: e.way.osm_id, windows: e.homeShell.group.userData.windows,
    drawMeshes: e.homeShell.group.children.length, doors: (e.doors || []).map((d) => ({
      source: DOOR_SOURCE[d.source], rendered: Boolean(d.mesh), recessed: Boolean(d.stoopPlan),
      steps: d.stoopPlan?.steps, landingDepth: d.stoopPlan?.landingDepth })) })) });
//: For the tile exporter (tools/unreal/export_tiles.mjs): every house's windowed shell and every
//: building's rooms built with the same builders the street uses, so a world exported for Unreal
//: or downloaded for the app has the rooms behind its windows the page has. (A shell folds its
//: house's batched block away, which the exporter drops as zero-area triangles.)
window.kerbsideRoomBuild = {
  clearOfGarages: (e, group) => clearRoomsOfGarages(e, group, []),
  settleDoors: settleFittedDoors,
  buildHomeShell, buildInterior, removeHomeShell, removeInterior, syncPlainRooms: (e) => (typeof syncPlainRooms === "function" ? syncPlainRooms(e) : null),
  // A shop's stand-in room behind its glass (storefront-renderer.mjs), hidden where its real room is shown.
  shopBackdrop: (e) => (typeof storeExteriorDrawn !== "undefined" ? storeExteriorDrawn.get(e.way)?.getObjectByName("store-backdrop") || null : null),
  homeShellGroup, interiorGroup, isHome: (e) => HOME_RENDER.has(String(e.way.osm_id)), commercial: (e) => commercialInterior(e),
  ready: () => Boolean(INTERIORS) && INTERIORS_SETTLED,
};
requestInteriors();

// An opt-in development inspector exercises the same entrance and swept
// collision path as normal walking. It never opens a wall or substitutes data.
if (new URLSearchParams(location.search).get("inspect") === "interiors") {
  const inspector = document.createElement("details");
  inspector.id = "interior-inspector";
  inspector.open = true;
  inspector.style.cssText = "position:fixed;right:8px;top:64px;z-index:30;background:#fff;"
    + "color:#222;padding:8px;max-width:300px;max-height:70vh;overflow:auto;font:12px system-ui";
  inspector.innerHTML = '<summary>Interior inspection</summary><button id="inspect-entrance">Visit nearby house entrance</button>'
    + '<button id="inspect-door">Toggle entrance door</button><button id="inspect-step">Walk forward 0.25 m</button>'
    + '<button id="inspect-back">Look behind</button>'
    + '<button id="inspect-room">Inspect next furnished room</button>'
    + '<pre id="inspect-state" style="white-space:pre-wrap"></pre>';
  document.body.appendChild(inspector);
  for (const button of inspector.querySelectorAll("button"))
    button.style.cssText = "display:block;background:#f4f1e8;color:#222;margin:4px 0;border:1px solid #aaa";
  document.getElementById("inspect-entrance").onclick = () => {
    const candidates = doorsNear(avatar.position.x, avatar.position.z, 500)
      .filter((d) => HOME_RENDER.has(String(d.entry.way.osm_id)))
      .filter((d) => !buildingAt(d.cx - d.nx * 1.5, d.cz - d.nz * 1.5));
    const residential = candidates.filter((d) => d.entry.way.archetype === "residential"
      || d.entry.way.address || /RESIDENTIAL|HOUSE|DWELLING/i.test(d.entry.way.land_use || ""));
    const choices = residential.length ? residential : candidates;
    const d = choices.find((d) => d.source !== 2) || choices[0];
    if (!d) return;
    state.yaw = Math.atan2(-d.nx, -d.nz); state.look = 0;
    goTo(new THREE.Vector3(d.cx - d.nx * 1.5, 0, d.cz - d.nz * 1.5), { travel: true, zoom: true });
    setFirstPerson(false);
  };
  document.getElementById("inspect-door").onclick = () => { const d = nearestDoor(); if (d) toggleDoor(d); };
  document.getElementById("inspect-step").onclick = () => {
    moveWalker(-Math.sin(state.yaw) * 0.25, -Math.cos(state.yaw) * 0.25);
    avatar.position.y = AVATAR_STAND_Y + walkerGroundAt(avatar.position.x, avatar.position.z);
    state.target.copy(avatar.position); placeCamera();
  };
  document.getElementById("inspect-back").onclick = () => { state.yaw += Math.PI; placeCamera(); };
  let inspectedRoom = 0;
  document.getElementById("inspect-room").onclick = () => {
    const b = buildingAt(avatar.position.x, avatar.position.z);
    const entry = b && footprintById.get(String(b.osm_id));
    const furnishings = entry?.interior?.group.children
      .filter((o) => o.userData.surface?.startsWith("furnishing:")) || [];
    for (let n = 0; n < furnishings.length; n += 1) {
      const item = furnishings[inspectedRoom++ % furnishings.length];
      const { x, z } = item.position;
      const ring = item.userData.roomRing;
      if (!ring) continue;
      for (let angle = 0; angle < 8; angle += 1) {
        const px = x + Math.cos(angle * Math.PI / 4) * 1.4;
        const pz = z + Math.sin(angle * Math.PI / 4) * 1.4;
        if (!pointInRing(px, pz, ring) || !insideFootprint(entry, px, pz)
            || insideEntranceRecess(entry, px, pz)) continue;
        if (entry.interior.segments.some(([ax, az, bx, bz]) =>
          distanceToSegmentSquared(px, pz, ax, az, bx, bz) < 0.35 ** 2)) continue;
        avatar.position.set(px, AVATAR_STAND_Y + walkerGroundAt(px, pz), pz);
        state.target.copy(avatar.position);
        state.yaw = Math.atan2(px - x, pz - z); state.look = -0.12;
        setFirstPerson(true);
        return;
      }
    }
  };
  setInterval(() => {
    const b = buildingAt(avatar.position.x, avatar.position.z);
    const e = b && footprintById.get(String(b.osm_id));
    const d = nearestDoor();
    const report = { loaded: Boolean(INTERIORS), firstPerson: state.firstPerson,
      building: b?.osm_id, door: d && { building: d.entry.way.osm_id, source: DOOR_SOURCE[d.source],
        open: d.open, steps: d.stoopPlan?.steps || 0, landing: d.stoopPlan?.landingDepth || 0 },
      shells: homeShells.size, windows: [...homeShells].reduce((n, h) => n + h.homeShell.group.userData.windows.length, 0),
      rooms: e?.interior?.group.userData, furniture: e?.interior?.group.children
        .filter((o) => o.userData.surface?.startsWith("furnishing:")).length,
      ground: walkerGroundAt(avatar.position.x, avatar.position.z),
      streetFurniture: document.getElementById("furniturenote")?.userData };
    if (d) report.entranceDepth = (avatar.position.x - d.cx) * d.nx + (avatar.position.z - d.cz) * d.nz;
    document.getElementById("inspect-state").textContent = JSON.stringify(report, null, 2);
  }, 500);
}

let previous = performance.now();
//: The arrows turn the walker round a curve whose radius grows with its speed: this many metres
//: of radius for each metre a second -- tight at a stroll, wider at a run -- and held between
//: WALK_TURN_RADIUS_MIN_M and WALK_TURN_RADIUS_MAX_M. A sprinter still takes a few steps to come
//: round, but fewer than it did (0.45 s of radius, up to 3 m, at most 2.2 rad/s: a sprint's turn
//: was a wide sweep, 2026-11-22).
const WALK_TURN_RADIUS_S = 0.3;
const WALK_TURN_RADIUS_MIN_M = 0.4;
const WALK_TURN_RADIUS_MAX_M = 2.0;
//: The fastest a walker's facing turns on a curve (radians a second). Where the curve at its
//: speed would turn it faster, it slows on the curve instead: the radius holds, as a runner's does.
const WALK_TURN_RATE_MAX = 3.3;
//: Left or Right alone walks round the curve at WALK_SIDE_PACE of the walking pace.
const WALK_SIDE_PACE = 0.7;
//: Standing, or with less way on than WALK_STEP_TURN_BELOW (metres a second), Left or Right is a
//: step turn: the feet step round where you stand -- a quarter turn is one step (a third of a
//: second) -- carrying you on only WALK_STEP_TURN_PACE of the pace. Not a spin on a turntable:
//: the legs step it (stepTurn), and not a loop round a curve either.
const WALK_STEP_TURN_BELOW = 1.1;
const WALK_STEP_TURN_RATE = 4.7;
const WALK_STEP_TURN_PACE = 0.06;
//: Down turns the walker round to face back, a pivot, then walks back. Slow, it is one step: half
//: a turn at WALK_BACK_TURN_RATE_SLOW (0.4 s), on the spot. At a sprint it is two: planted, at
//: WALK_BACK_TURN_RATE_SPRINT (0.75 s), the way on carrying it a little (WALK_BACK_PACE_SPRINT).
//: Between, by the way on, from WALK_STEP_TURN_BELOW to WALK_BACK_SPRINT_M_S.
const WALK_BACK_TURN_RATE_SLOW = 7.8;
const WALK_BACK_TURN_RATE_SPRINT = 4.2;
const WALK_BACK_PACE_SLOW = 0.04;
const WALK_BACK_PACE_SPRINT = 0.32;
const WALK_BACK_SPRINT_M_S = 4.5;
//: How much way the walker has on (a share of the speed asked for): it builds while you walk
//: (WALK_WAY_ON_S to come up to speed) and goes when you stop or step round (WALK_WAY_OFF_S).
const WALK_WAY_ON_S = 0.55;
const WALK_WAY_OFF_S = 0.25;
let walkWayOn = 0;
//: How quickly the view swings round behind a walker on the move (a share a second), and the
//: fastest it swings (radians a second): it follows the turn, behind it, rather than wheeling
//: round with the body. Seen from the walker's eyes it follows closer (the way ahead has to be
//: in view), and as fast as the body can turn, so it never falls further and further behind.
const WALK_VIEW_FOLLOW = 0.9;
const WALK_VIEW_MAX_RATE = 1.4;
const WALK_VIEW_FOLLOW_EYES = 6;
const WALK_VIEW_MAX_RATE_EYES = 3;
let walkTurnBack = null, walkTurnBackRate = WALK_BACK_TURN_RATE_SLOW, walkTurnBackPace = WALK_BACK_PACE_SLOW;
//: The curve a walker at ``speed`` (metres a second) turns on: { rate } in radians a second, and
//: { pace }, the share of the speed it keeps on it (less than all only where WALK_TURN_RATE_MAX
//: holds it back).
function walkTurn(speed) {
  const v = Math.max(0.1, speed);
  const radius = Math.min(WALK_TURN_RADIUS_MAX_M, Math.max(WALK_TURN_RADIUS_MIN_M, WALK_TURN_RADIUS_S * v));
  const rate = v / radius;
  return rate > WALK_TURN_RATE_MAX ? { rate: WALK_TURN_RATE_MAX, pace: WALK_TURN_RATE_MAX * radius / v } : { rate, pace: 1 };
}
//: One frame of steering from the arrows held (``held``) at ``speed`` (metres a second): the
//: walker's facing turned, and { way, pace } -- the unit way to walk this frame (a Vector3) and
//: the share of the walking speed -- or null when it stands.
//: A step turn on the spot stepped as Kimodo has it (TurnLeft / TurnRight, docs/85; the clips' own
//: whole-body turn taken out in prep, ``spin``: the page turns the walker at its rate): played
//: while the turn is held, again each time it comes round, let go when the turn ends. ``side``:
//: 1 right, -1 left, 0 none. Only over the standing body (a fidget it takes over; nothing else).
const WALK_TURN_MOVE_SPEED = 1.5;
function walkerTurnMove(side) {
  if (typeof playWalkerMove !== "function" || typeof WALKER_MOVES === "undefined") return;
  const playing = WALKER_MOVES.active?.name || null, turning = /^Turn(Left|Right)$/.test(playing || "");
  const name = side > 0 ? "TurnRight" : side < 0 ? "TurnLeft" : null;
  // (A turn's own steps are no setting off or coming to a stand: WalkStart/Stop wait a moment.)
  if (!name) { if (turning) { stopWalkerMove(playing); WALKER_MOVES.gaitAt = performance.now(); } return; }
  if (playing === name || state.firstPerson || !walkerHasMove(name)) return;
  const fidget = playing && WALKER_MOVES.lib?.FIDGETS?.moves?.includes(playing);
  if (playing && !turning && !fidget) return;
  if (playWalkerMove(name, { fade: 0.12, out: 0.2, speed: WALK_TURN_MOVE_SPEED })) WALKER_MOVES.gaitAt = performance.now();
}
function walkSteer(dt, speed = 1.4) {
  const turn = (held.has("ArrowRight") ? 1 : 0) - (held.has("ArrowLeft") ? 1 : 0);
  const up = held.has("ArrowUp"), down = held.has("ArrowDown");
  // The way the walker faces (rotation.y is atan2 of the way it walks), and right of it as the
  // walk has always had it.
  let h = avatar.rotation.y;
  const dirOf = (a) => [Math.sin(a), Math.cos(a)];
  const turnBy = (a, by) => {
    const [dx, dz] = dirOf(a), rx = dz, rz = -dx, c = Math.cos(by), s = Math.sin(by);
    return Math.atan2(dx * c + rx * s, dz * c + rz * s);
  };
  // The way on now (m/s): what the speed asked for is, as far as the walker has got up to it.
  const wayOn = speed * walkWayOn;
  // Down: round to face back the way you came (the shorter way, or with the arrow held), then on.
  if (down && !up) {
    if (walkTurnBack === null) {
      // One step slow, two at a sprint: the rate and the carry fixed for the turn by the way on
      // when it began.
      const k = Math.max(0, Math.min(1, (wayOn - WALK_STEP_TURN_BELOW) / (WALK_BACK_SPRINT_M_S - WALK_STEP_TURN_BELOW)));
      walkTurnBack = h + Math.PI;
      walkTurnBackRate = WALK_BACK_TURN_RATE_SLOW + (WALK_BACK_TURN_RATE_SPRINT - WALK_BACK_TURN_RATE_SLOW) * k;
      walkTurnBackPace = WALK_BACK_PACE_SLOW + (WALK_BACK_PACE_SPRINT - WALK_BACK_PACE_SLOW) * k;
    }
  } else walkTurnBack = null;
  let walking = up, pace = 1, stepTurn = false;
  if (walkTurnBack !== null) {
    let gap = Math.atan2(Math.sin(walkTurnBack - h), Math.cos(walkTurnBack - h));
    const step = walkTurnBackRate * dt;
    if (Math.abs(gap) <= step) { h = walkTurnBack; walking = true; }
    else {
      // Which way round: the arrow held, or the right.
      const right = turnBy(h, step), left = turnBy(h, -step);
      const towards = (a) => Math.abs(Math.atan2(Math.sin(walkTurnBack - a), Math.cos(walkTurnBack - a)));
      h = turn > 0 ? right : turn < 0 ? left : Math.abs(gap) > Math.PI - 1e-3 ? right : (towards(right) < towards(left) ? right : left);
      walking = true;
      pace = walkTurnBackPace;
      stepTurn = true;
    }
  } else if (turn && wayOn < WALK_STEP_TURN_BELOW) {
    // Standing or slow: a step turn where you stand (Up held too, you set off the new way once
    // round, as the way on builds).
    h = turnBy(h, turn * WALK_STEP_TURN_RATE * dt);
    walking = true;
    pace = up ? Math.max(WALK_STEP_TURN_PACE, walkWayOn) : WALK_STEP_TURN_PACE;
    stepTurn = !up;
  } else if (turn) {
    // Up with Left or Right, or Left or Right alone (on round at WALK_SIDE_PACE): round the
    // curve the speed sets (walkTurn).
    const share = up ? 1 : WALK_SIDE_PACE, curve = walkTurn(speed * share);
    h = turnBy(h, turn * curve.rate * dt);
    walking = true;
    pace = share * curve.pace;
  }
  // The way on builds walking ahead, and goes standing or stepping round.
  const goal = walking && !stepTurn ? Math.min(1, pace) : 0;
  walkWayOn += (goal - walkWayOn) * Math.min(1, dt / (goal > walkWayOn ? WALK_WAY_ON_S : WALK_WAY_OFF_S));
  avatar.userData.stepTurn = stepTurn;
  if (typeof walkerTurnMove === "function") walkerTurnMove(stepTurn && walkTurnBack === null ? Math.sign(turn) : 0);
  avatar.rotation.y = h;
  if (!walking) {
    animateAvatar(0, new THREE.Vector3(), false);
    return null;
  }
  // The view comes round behind, easing after the turn and no faster than its own most (unless
  // it is being dragged; seen from the walker's eyes, forward is always the way the head goes).
  const [dx, dz] = dirOf(h);
  // (A view set by hand a moment ago is kept as set: magicViewKept, module 32.)
  // (From the walker's eyes the view is the body's own: firstPersonFollow, not eased after it.)
  // (Under the camera rig the view's turn is the rig's: its anchor follows you, module 32.)
  if (!state.firstPerson && !dragging && !(typeof magicViewKept === "function" && magicViewKept()) && !(typeof cameraRigOn === "function" && cameraRigOn())) {
    const eyes = state.firstPerson;
    const gap = Math.atan2(Math.sin(h + Math.PI - state.yaw), Math.cos(h + Math.PI - state.yaw));
    // The magic camera (module 32) comes round faster the further you have turned from it: turned
    // right round, it swings behind you in a second or so, so you are not walking toward it.
    const urgent = !eyes && typeof magicCameraOn === "function" && magicCameraOn() ? Math.min(1, Math.max(0, (Math.abs(gap) - 0.6) / 1.6)) : 0;
    // (Under the plain views, the quicker the faster you go: plainViewRound, module 32.)
    const round = typeof plainViewRound === "function" ? plainViewRound() : 1;
    const most = ((eyes ? WALK_VIEW_MAX_RATE_EYES : WALK_VIEW_MAX_RATE) * round + 2.2 * urgent) * dt;
    const next = state.yaw + Math.max(-most, Math.min(most, gap * Math.min(1, dt * ((eyes ? WALK_VIEW_FOLLOW_EYES : WALK_VIEW_FOLLOW) * round + 2.6 * urgent))));
    // (Coming round into a wall it slows and stops at it, as a turn by hand does: module 32.)
    state.yaw = typeof wallTurnStep === "function" ? wallTurnStep(state.yaw, next) : next;
  }
  return { way: new THREE.Vector3(dx, 0, dz), pace, stepTurn };
}
//: First person, the view is the body's (2026-11-28, the owner: "the way you are looking always
//: the direction you are pointing"): forward on the screen is the way the walker faces, whatever
//: turned it -- the arrows, a step turn, a click's walk over to a thing, a seat, a door. A drag
//: still looks about: the head turns up to FP_HEAD_MAX_RAD either way, and past it the body turns
//: with the drag; once the walker moves the look eases back ahead (FP_HEAD_RETURN_S). A view set
//: by the page (a door, a pin, a seat) turns the body to it.
const FP_HEAD_MAX_RAD = 1.45;
const FP_HEAD_RETURN_S = 0.3;
//: A change of the view this soon after a drag (ms) is still the drag's.
const FP_DRAG_TAIL_MS = 160;
var fpLastAt = null, fpHead = 0, fpViewWas = null, fpDragAt = -1e9;
//: The head's turn from the body for a view yaw ``viewYaw`` and a body rotation ``bodyY``, held
//: within the most a head turns: {head, bodyY} (the body turned on where the drag went past it).
function fpHeadTurn(viewYaw, bodyY, max = FP_HEAD_MAX_RAD) {
  const ahead = bodyY + Math.PI;
  const head = Math.atan2(Math.sin(viewYaw - ahead), Math.cos(viewYaw - ahead));
  if (Math.abs(head) <= max) return { head, bodyY };
  const over = head - Math.sign(head) * max;
  return { head: Math.sign(head) * max, bodyY: bodyY + over };
}
//: One frame of it: the view's yaw set from the body's and the head's turn. ``moved``: whether the
//: walker went anywhere this frame (or the arrows are walking it); ``drag``: a drag is on;
//: ``now``: ms.
function firstPersonFollow(dt, moved, drag, now = 0) {
  if (!state.firstPerson || state.explore || typeof avatar === "undefined") { fpViewWas = null; fpHead = 0; return false; }
  if (drag) fpDragAt = now;
  const changed = fpViewWas !== null && Math.abs(state.yaw - fpViewWas) > 1e-9;
  if (changed && now - fpDragAt <= FP_DRAG_TAIL_MS) {
    // Looked about by hand: the head turns to it; past its most, the body turns too.
    const turned = fpHeadTurn(state.yaw, avatar.rotation.y);
    avatar.rotation.y = turned.bodyY; fpHead = turned.head;
  } else if (changed) {
    // Set by the page (a door, a pin, a seat): the body faces the way the view was set.
    avatar.rotation.y = state.yaw - Math.PI; fpHead = 0;
  } else if (fpViewWas === null) fpHead = 0;   // just into the eyes: looking ahead
  else if (moved && !drag) { fpHead *= Math.exp(-Math.max(0, dt) / FP_HEAD_RETURN_S); if (Math.abs(fpHead) < 1e-4) fpHead = 0; }
  state.yaw = avatar.rotation.y + Math.PI + fpHead;
  fpViewWas = state.yaw;
  return true;
}
function animateAvatar(distance, direction, moving) {
  avatar.userData.lastMoving=moving;
  if (moving && direction.lengthSq()) {
    avatar.rotation.y = Math.atan2(direction.x, direction.z);
    avatar.userData.lastMove = [direction.x, direction.z, performance.now()];
    avatar.userData.walkPhase += distance * 4.8;
  }
  const swing = moving ? Math.sin(avatar.userData.walkPhase) : 0;
  // Keep the contact plane on the sampled surface.  Limbs and the imported walk
  // clip carry the gait; lifting the whole rig made both feet hover each step.
  // (In the air: the city's jump, avatar.userData.lift.) In the water (module 33) the feet are
  // on the bottom, or the walker is afloat.
  // (On street ground the height is perfected from the picture of what is drawn there, within a
  // hand of the rule's: module 27 kbGroundSnap. Stairs, floors, decks and jumps are the rule's.)
  const groundInfo = walkerGroundInfo(avatar.position.x, avatar.position.z);
  const groundY = typeof kbGroundSnap !== "undefined" && kbGroundSnap && kbSnapKinds.has(groundInfo.kind) && !state.indoors
    ? kbGroundSnap.walker(avatar.position.x, avatar.position.z, groundInfo.y, 1 / 40) : groundInfo.y;
  const wet = typeof walkerWaterAt === "function" ? walkerWaterAt(avatar.position.x, avatar.position.z, groundY) : null;
  avatar.userData.water = wet;
  avatar.position.y = AVATAR_STAND_Y + (wet ? wet.feet : groundY) + (wet?.mode === "swim" ? 0 : (avatar.userData.lift || 0));
  walkerStepShown(groundY, moving);
  const climbing=moving&&avatar.userData.onStairs;
  avatar.userData.leftLeg.rotation.x = swing * (climbing?.85:.58);
  avatar.userData.rightLeg.rotation.x = -swing * (climbing?.85:.58);
  avatar.userData.leftArm.rotation.x = -swing * 0.48;
  avatar.userData.rightArm.rotation.x = swing * 0.48;
  avatar.userData.leftArm.rotation.z = 0.10;
  avatar.userData.rightArm.rotation.z = -0.10;
  // Up a hill or a flight of steps the walker walks, and its stride slows with the pace.
  const pace = moving ? (avatar.userData.pace ?? 1) : 1;
  // Afloat the stroke is the living city's (view.mjs afterPose) over the standing clip; wading
  // through the water is a walk.
  if (wet?.mode === "swim") setAvatarAction("Idle");
  // A step turn is stepped at a walk, quickly: a step a quarter turn.
  // Up or down a flight of steps: the stair clip (motion capture), stepping onto each tread.
  else if (climbing && !wet && avatarActions.StairsUp) setAvatarAction((avatar.userData.grade || 0) >= 0 ? "StairsUp" : "StairsDown");
  else setAvatarAction(moving ? ((climbing || pace < 0.7 || wet || avatar.userData.stepTurn) && avatarActions.Walk ? "Walk" : "Run") : "Idle");
  if (avatarActiveAction) avatarActiveAction.timeScale = moving ? (avatar.userData.stepTurn ? 1.35 : climbing ? Math.max(0.7, Math.min(1.3, pace * 1.9)) : Math.max(0.5, Math.min(1.15, pace))) : 1;
}
function updateAvatarMixer(dt) {
  if (avatarMixer) {
    if (typeof walkerMoveStep === "function") walkerMoveStep();
    avatarMixer.update(dt);
    const model=avatar.getObjectByName("imported-realistic-demo-character");
    if(model)model.rotation.x=avatar.userData.lastMoving
      ? Math.max(-.12,Math.min(.12,-(avatar.userData.grade||0)*.18)) : 0;
    // In the water: laid down to swim, upright to tread water (module 33).
    if (typeof swimBodyPose === "function") swimBodyPose(model, dt);
    // Carried up or down a kerb over a stride, not in a frame (walkerStepShown).
    if (model) walkerStepLift(model);
  }
  // Over the clip: how the city's walker holds, lifts, swings and throws (view.mjs).
  avatar.userData.afterPose?.(dt);
}
function firstBuildingCollision(fromX, fromZ, toX, toZ) {
  // Sweep the whole movement segment so zoom-scaled steps cannot tunnel through a building.
  const dx = toX - fromX, dz = toZ - fromZ;
  if (dx * dx + dz * dz < 1e-12) return null;
  const seen = new Set();
  let first = null;
  const minX = Math.floor(Math.min(fromX, toX) / FOOTPRINT_CELL) - 1;
  const maxX = Math.floor(Math.max(fromX, toX) / FOOTPRINT_CELL) + 1;
  const minZ = Math.floor(Math.min(fromZ, toZ) / FOOTPRINT_CELL) - 1;
  const maxZ = Math.floor(Math.max(fromZ, toZ) / FOOTPRINT_CELL) + 1;
  for (let ix = minX; ix <= maxX; ix += 1) {
    for (let iz = minZ; iz <= maxZ; iz += 1) {
      for (const entry of footprintGrid.get(`${ix}:${iz}`) || []) {
        if (seen.has(entry)) continue;
        seen.add(entry);
        if (insideFootprint(entry, fromX, fromZ)) continue;
        if (Math.max(fromX, toX) < entry.minX || Math.min(fromX, toX) > entry.maxX
            || Math.max(fromZ, toZ) < entry.minZ || Math.min(fromZ, toZ) > entry.maxZ) continue;
        const ring = entry.local;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
          const [ax, az] = ring[j], [bx, bz] = ring[i];
          const ex = bx - ax, ez = bz - az;
          const denominator = dx * ez - dz * ex;
          if (Math.abs(denominator) < 1e-9) continue;
          const qx = ax - fromX, qz = az - fromZ;
          const along = (qx * ez - qz * ex) / denominator;
          const onEdge = (qx * dz - qz * dx) / denominator;
          if (along < 0 || along > 1 || onEdge < 0 || onEdge > 1) continue;
          if(typeof stairRecessClear === "function" && stairRecessClear(entry,fromX+dx*along,fromZ+dz*along))continue;
          if (typeof openDoorwayAt === "function" && openDoorwayAt(entry, fromX + dx * along, fromZ + dz * along)) continue;
          if (first === null || along < first) first = along;
        }
      }
    }
  }
  return first;
}
//: Where you are (navigator.geolocation), when you are in this region: the walker stands there and
//: walks and turns with you. Your position stays in this browser; it leaves it only as the start
//: of directions you ask for. Off in settings.
const GPS_KEY = "kerbside-gps";
const GPS_JUMP_M = 60;
const GPS_WALK_SPEED_MS = 4;
const gps = { fix: null, target: null, heading: null, watch: null, follow: true, placed: false,
  enabled: (() => { try { return localStorage.getItem(GPS_KEY) !== "off"; } catch { return true; } })() };
function startGps() {
  if (ATTACH || gps.watch !== null || !gps.enabled || !navigator.geolocation) return;
  gps.watch = navigator.geolocation.watchPosition((position) => {
    const { longitude: lon, latitude: lat, heading } = position.coords;
    gps.fix = { lon, lat, accuracy: position.coords.accuracy, at: position.timestamp };
    // Anywhere the map has a region, not only the one this page was opened on: where you are is
    // where you start (unless you have set a spawn point, which goTo has already put you at).
    const b = DATA.bbox, region = typeof regionAt === "function" ? regionAt(lon, lat) : null;
    if (!region && (lon < b.west || lon > b.east || lat < b.south || lat > b.north)) { gps.target = null; return; }
    const [x, y] = xy(lon, lat);
    // City mode is played in its own area: a location outside it does not take the walker out.
    if (typeof cityLock !== "undefined" && cityLock && !cityAreaHolds(x, -y)) { gps.target = null; return; }
    const first = !gps.placed;
    if (first && GPS_LEASH.on && typeof tileOwnGround === "function" && !tileOwnGround(lon, lat)) window.kerbsideOpenFullRegionAt?.(lon, lat);
    // Indoors (at home), or before the houses round you are in: the street outside, or the spot.
    const exterior = walkerExteriorAt(x, -y) || (first ? { x, z: -y } : null);
    if (!exterior) return;
    gps.target = new THREE.Vector3(exterior.x, 0, exterior.z);
    gps.heading = Number.isFinite(heading) ? heading : null;
    if (first && GPS_LEASH.on) {
      // The first fix: the walker stands where you are and the view comes to it -- unless you
      // have already walked it somewhere yourself.
      gps.placed = true;
      avatar.position.set(gps.target.x, AVATAR_STAND_Y + walkerGroundAt(gps.target.x, gps.target.z,
        groundLiftAt(gps.target.x,gps.target.z)), gps.target.z);
      state.indoors = false;
      state.target.copy(avatar.position);
      placeCamera();
    }
  }, () => {}, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
}
//: R: back to where you are -- the walker to your device's location, following it again.
function returnToGps() {
  GPS_LEASH.on = true;
  if (!gps.target) return false;
  const exterior = walkerExteriorAt(gps.target.x, gps.target.z);
  if (!exterior) return false;
  gps.target.set(exterior.x, 0, exterior.z);
  avatar.position.set(gps.target.x, AVATAR_STAND_Y + walkerGroundAt(gps.target.x, gps.target.z,
    groundLiftAt(gps.target.x,gps.target.z)), gps.target.z);
  state.indoors = false;
  gps.follow = true;
  state.target.copy(avatar.position);
  placeCamera();
  return true;
}
addEventListener("keydown", (e) => {
  if (ATTACH || e.repeat || e.metaKey || e.ctrlKey || e.altKey || (e.key !== "r" && e.key !== "R")) return;
  if (typingIn(e.target) || typingIn(document.activeElement)) return;
  if (cityGame()) return;   // the game keeps you where you are
  e.preventDefault();
  // A sky set to another hour (the compass box) goes back to live San Francisco time first.
  if (sunDial.date || environmentController?.snapshot()?.live === false) {
    resetSkyToLive();
    if (!gps.enabled) { pinSay("Sky back on live San Francisco time"); return; }
  }
  if (returnToGps()) pinSay("Back where you are");
  else pinSay(gps.enabled ? "Waiting for your location" : "Turn on “Show me at my location” in settings");
});
function stopGps() {
  if (gps.watch !== null) navigator.geolocation.clearWatch(gps.watch);
  gps.watch = null; gps.target = null;
}
//: One frame's walk toward where you are; true when the walker moved.
function followGps(dt) {
  if (!gps.target || held.size || !GPS_LEASH.on) return false;
  // The footprint window may have loaded after the original fix was recorded.
  const exterior = walkerExteriorAt(gps.target.x, gps.target.z);
  if (!exterior) return false;
  gps.target.set(exterior.x, 0, exterior.z);
  const dx = gps.target.x - avatar.position.x, dz = gps.target.z - avatar.position.z, d = Math.hypot(dx, dz);
  if (d > GPS_JUMP_M) {
    if (typeof cityLock !== "undefined" && cityLock && !cityAreaHolds(gps.target.x, gps.target.z)) return false;
    avatar.position.set(gps.target.x, AVATAR_STAND_Y + walkerGroundAt(gps.target.x, gps.target.z,
      groundLiftAt(gps.target.x,gps.target.z)), gps.target.z);
    return true;
  }
  if (d < 0.4) {
    if (gps.heading !== null) avatar.rotation.y = Math.PI - gps.heading * Math.PI / 180;
    return false;
  }
  // Faster the further behind, so a walker never trails a moving phone for long.
  const step = Math.min(d, Math.max(GPS_WALK_SPEED_MS, d) * dt);
  const move = new THREE.Vector3(dx / d * step, 0, dz / d * step);
  // GPS may drift into a house; its visual walker obeys the same walls as manual movement.
  const moved = moveWalker(move.x, move.z);
  avatar.position.y = AVATAR_STAND_Y + walkerGroundAt(avatar.position.x, avatar.position.z);
  avatar.userData.lastMove = [move.x, move.z, performance.now()];
  avatar.userData.pace = 1;
  animateAvatar(moved, move, moved > 0);
  if (gps.follow) { state.target.copy(avatar.position); placeCamera(); }
  return true;
}
//: The pace of walking on a slope, relative to the level: quicker downhill the steeper it is --
//: half as fast again at DOWNHILL_FULL_GRADE and steeper -- and slower uphill the steeper it is,
//: in proportion, to UPHILL_PACE_MIN at UPHILL_FULL_GRADE (a San Francisco hill: 30%, 17
//: degrees) and no slower past it. Tobler's hiking function had a ten per cent street at a
//: walker's 59% and Fillmore at 35%: a crawl for a map walked at a jog.
const DOWNHILL_PACE_MAX = 1.5;
const DOWNHILL_FULL_GRADE = 0.35;
const UPHILL_PACE_MIN = 0.6;
const UPHILL_FULL_GRADE = 0.3;
function toblerPace(grade) {
  // Past MAX_DROP_GRADE down, and MAX_WALK_GRADE up, the ground is not walked at all (walkPace).
  if (grade < 0) return 1 + (DOWNHILL_PACE_MAX - 1) * Math.min(1, -grade / DOWNHILL_FULL_GRADE);
  return 1 - (1 - UPHILL_PACE_MIN) * Math.min(1, grade / UPHILL_FULL_GRADE);
}
//: Steeper than this, plain ground is a cliff or a wall: not walked up, or off.
const MAX_WALK_GRADE = 0.85;
const MAX_DROP_GRADE = 1.2;
//: A flight of steps is climbed at this share of the walking pace, up or down.
const STAIR_PACE = 0.55;
const PACE_PROBE_M = 0.6;
//: A kerb, a doorstep, a step: a rise of more than STEP_MIN_M and up to STEP_UP_MAX_M (down:
//: STEP_DOWN_MAX_M), level again just beyond it (within STEP_LEVEL_M), is stepped up or down in a
//: stride -- never a slope too steep to walk, never a jump (2026-11-25: the user had to jump onto
//: a pavement). The walker slows to STEP_PACE for the stride, the body is carried up from
//: STEP_LIFT_FROM_M before the edge (the leading foot on the kerb) and eased over STEP_EASE_S,
//: and a stride of the stair clip plays (walkerStepAhead, walkerStepLift).
const STEP_MIN_M = 0.05, STEP_UP_MAX_M = 0.55, STEP_DOWN_MAX_M = 0.7, STEP_LEVEL_M = 0.1;
const STEP_PACE = 0.65, STEP_EASE_S = 0.22, STEP_LIFT_FROM_M = 0.35;
//: On a hill the walker goes at its own pace (SLOPE_BASE_SPEED, the first-person walk) times the
//: slope's, however far out the view is zoomed: zoom changes how fast the map is crossed, not how
//: fast a body climbs. It was the whole speed that was held to 2.2 m/s on any slope past 8%,
//: after the slope's factor, so up and down every hill were the same slow walk.
const SLOPE_BASE_SPEED = 4.29;
function walkSurfaceSpeed(base,pace){
  if(pace.stairs)return Math.min(1.35,base*pace.factor);
  if(Math.abs(pace.grade||0)>.08)return Math.min(base,SLOPE_BASE_SPEED)*pace.factor;
  return base*pace.factor;
}
//: How the ground ahead lets the walker go: the pace (``factor``) and, where the way ahead is
//: a cliff of plain ground, the move turned along the slope instead (``move`` is changed in
//: place, to nothing where there is no way along). Stairs, floors and stoops are walked as they
//: are; far out from the street the walker is crossing the map, not climbing it.
function walkPace(move) {
  const x = avatar.position.x, z = avatar.position.z;
  const here = walkerGroundInfo(x, z);
  const probe = (dx, dz) => walkerGroundInfo(x + dx * PACE_PROBE_M, z + dz * PACE_PROBE_M);
  let ahead = probe(move.x, move.z);
  const stairs = here.kind === "stairs" || ahead.kind === "stairs";
  const crossing = avatarMoveSpeed(true) > STREET_SPEED * 3 || state.indoors;
  let grade = (ahead.y - here.y) / PACE_PROBE_M;
  const step = !crossing && !stairs ? stepAhead(x, z, move, here, ahead) : null;
  if (step) return { factor: STEP_PACE, stairs: false, grade: 0, step };
  const plain = here.kind === "terrain" && ahead.kind === "terrain";
  const cliff = (g) => g > MAX_WALK_GRADE || g < -MAX_DROP_GRADE;
  // Sunk in the ground, or left on a spike of it (a ground read that was missing a moment, a
  // tile not built yet), every way is a cliff: the walker walks out, never held there frozen
  // (2026-11-27). A cliff keeps a walker standing on level ground from going over it, no more.
  if (plain && !crossing && cliff(grade)
      && [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([dx, dz]) => cliff((probe(dx, dz).y - here.y) / PACE_PROBE_M))) {
    return { factor: 1, stairs: false, grade: 0, escape: true };
  }
  if (plain && !crossing && cliff(grade)) {
    // Along the slope instead: the contour, the way that is level here.
    const e = probe(1, 0).y - here.y, n = probe(0, 1).y - here.y;
    const g = Math.hypot(e, n);
    if (g > 1e-6) {
      const cx = -n / g, cz = e / g, along = move.x * cx + move.z * cz;
      move.set(cx * along, 0, cz * along);
    }
    if (move.lengthSq() < 0.04) { move.set(0, 0, 0); return { factor: 0, blocked: true }; }
    move.normalize();
    ahead = probe(move.x, move.z);
    grade = (ahead.y - here.y) / PACE_PROBE_M;
    if (cliff(grade)) { move.set(0, 0, 0); return { factor: 0, blocked: true }; }
  }
  let factor = crossing ? 1 : toblerPace(grade);
  if (stairs && !crossing) factor = Math.min(factor, STAIR_PACE);
  return { factor, stairs, grade };
}
//: A step in the way ``move`` goes (see STEP_UP_MAX_M): {rise, edge} -- how high, and how far
//: ahead its edge is -- or null where the ground ahead is level, a slope, or too high a step.
function stepAhead(x, z, move, here, ahead) {
  const rise = ahead.y - here.y;
  if (!(rise > STEP_MIN_M ? rise <= STEP_UP_MAX_M : rise < -STEP_MIN_M && rise >= -STEP_DOWN_MAX_M)) return null;
  // Level again beyond: a step, not a hillside.
  const beyond = walkerGroundInfo(x + move.x * PACE_PROBE_M * 1.8, z + move.z * PACE_PROBE_M * 1.8);
  if (Math.abs(beyond.y - ahead.y) > STEP_LEVEL_M) return null;
  // Where the edge is: the first tenth of the probe already up (or down) most of the way.
  let edge = PACE_PROBE_M;
  for (let t = 0.1; t < PACE_PROBE_M; t += 0.1) {
    const y = walkerGroundInfo(x + move.x * t, z + move.z * t).y;
    if (Math.abs(y - here.y) > Math.abs(rise) * 0.6) { edge = t; break; }
  }
  return { rise, edge };
}
//: A stride of the stair clip as a step is taken, blended over the walk at a weight that goes with
//: the step's height (STEP_BLEND: a kerb is a small version of a stair's stride, not a stair's
//: high knee), once a stride; faded out again by walkerStepShown.
const STEP_BLEND = { per_m: 2.6, least: 0.25, most: 0.8 };
function walkerStepAhead(step) {
  const ud = avatar.userData, now = performance.now();
  ud.stepAhead = { ...step, at: now };
  if (step.edge > STEP_LIFT_FROM_M + 0.1 || (ud.stepClipUntil && now < ud.stepClipUntil)) return;
  if (typeof WALKER_MOVES !== "undefined" && WALKER_MOVES.active) return;
  const a = avatarActions[step.rise > 0 ? "StairsUp" : "StairsDown"];
  if (!a || !avatarMixer) return;
  const length = step.rise > 0 ? 0.6 : 0.45, blend = Math.max(STEP_BLEND.least, Math.min(STEP_BLEND.most, Math.abs(step.rise) * STEP_BLEND.per_m));
  a.reset(); a.setLoop(THREE.LoopRepeat, Infinity); a.timeScale = 1.15; a.setEffectiveWeight(blend); a.fadeIn(0.08).play();
  ud.stepClip = { action: a, end: now + (length / 1.15) * 1000 };
  ud.stepClipUntil = ud.stepClip.end + 250;
}
//: The figure carried up (or down) a step over STEP_EASE_S rather than in a frame -- the figure
//: only: the walker's feet, for everything else, are where the ground is. Up, it rises from
//: STEP_LIFT_FROM_M before the edge, as the leading foot lands on the kerb.
function walkerStepShown(groundY, moving) {
  const ud = avatar.userData, now = performance.now();
  const dt = Math.min(0.1, (now - (ud.feetShownAt ?? now)) / 1000);
  ud.feetShownAt = now;
  let target = groundY;
  const ahead = ud.stepAhead;
  if (moving && ahead && now - ahead.at < 120 && ahead.rise > 0 && ahead.edge < STEP_LIFT_FROM_M) {
    const u = 1 - ahead.edge / STEP_LIFT_FROM_M;
    target = groundY + ahead.rise * u * u * (3 - 2 * u);
  }
  const was = ud.feetShown ?? groundY, gap = target - was;
  if (ud.water || ud.lift > 0 || Math.abs(gap) > STEP_DOWN_MAX_M + 0.05 || Math.abs(gap) < 0.002) ud.feetShown = target;
  else ud.feetShown = was + gap * (1 - Math.exp(-dt / (STEP_EASE_S / 3)));
  ud.stepOffset = ud.feetShown - groundY;
  // The step's stride over: its clip let go, the walk carries on.
  // (Unless the stairs have taken that clip up as the walk itself.)
  if (ud.stepClip && now >= ud.stepClip.end) { if (ud.stepClip.action !== avatarActiveAction) ud.stepClip.action.fadeOut(0.15); ud.stepClip = null; }
}
//: Each frame after the mixer: the figure moved by the step's offset (undone in the water, where
//: the swim sets its height).
function walkerStepLift(model) {
  const ud = avatar.userData;
  const want = ud.water ? 0 : ud.stepOffset || 0;
  if (ud.stepModel !== model.uuid) { ud.stepModel = model.uuid; ud.stepApplied = 0; }
  const scale = model.parent ? model.parent.getWorldScale(STEP_SCALE).y || 1 : 1;
  const local = want / scale;
  if (Math.abs(local - (ud.stepApplied || 0)) < 1e-5) return;
  model.position.y += local - (ud.stepApplied || 0);
  ud.stepApplied = local;
}
const STEP_SCALE = new THREE.Vector3();
function stepAvatar(now) {
  const dt = Math.min((now - previous) / 1000, 0.1);   // clamped: a backgrounded tab returns
  previous = now;                                       // with a huge delta and would teleport
  if (state.explore) { exploreStep(dt); return; }
  // First person: the view turned with the body (whatever turned it last frame), eased back
  // ahead from a look about once the walker moves (firstPersonFollow).
  const fpOwnBody = !(typeof livingCity !== "undefined" && (livingCity?.driving || livingCity?.riding || livingCity?.entering));
  if (state.firstPerson && fpOwnBody) {
    const p = avatar.position, was = fpLastAt;
    const moved = held.size > 0 || Boolean(was && Math.hypot(p.x - was.x, p.z - was.z) > 0.002);
    fpLastAt = fpLastAt || new THREE.Vector3(); fpLastAt.copy(p);
    if (firstPersonFollow(dt, moved, dragging, now)) placeCamera();
  }
  if (typeof magicCameraStep === "function") magicCameraStep(dt);
  // At the wheel the arrows are the pedals and the wheel (docs/city/view.mjs); riding in a party
  // member's car, the walker goes where that car goes.
  // Getting into the car or out of it: the city walks the walker to the door and sits it down.
  if (typeof livingCity !== "undefined" && livingCity?.entering) { livingCity.stepEntry(dt); updateAvatarMixer(dt); return; }
  if (typeof livingCity !== "undefined" && livingCity?.driving) { livingCity.drive(dt, held); updateAvatarMixer(dt); return; }
  if (typeof livingCity !== "undefined" && livingCity?.riding) { updateAvatarMixer(dt); return; }
  // Inside a shop (its room is the city's own): the walk is kept to the room.
  if (typeof livingCity !== "undefined" && livingCity?.inside) { livingCity.walkInside(dt, held); updateAvatarMixer(dt); return; }
  // On a wall, a fence or its top (the arrows climb it), and in the air (a jump carries on by
  // itself, a little steered): the city's climb has the body (docs/city/climb-play.mjs).
  if (typeof livingCity !== "undefined" && livingCity?.climbing) { livingCity.stepClimb(dt, held); updateAvatarMixer(dt); return; }
  if (typeof livingCity !== "undefined" && livingCity?.airborne) { livingCity.stepAir(dt, held); updateAvatarMixer(dt); return; }
  keepWalkerOutside();
  updateDoors(dt);
  // The city walking you somewhere (over to a thing G picks up) has the legs this frame; an
  // arrow pressed takes them back.
  if (typeof livingCity !== "undefined" && livingCity?.autoWalk) {
    if (held.size && !livingCity.walkOn?.(held)) livingCity.cancelAutoWalk?.();
    else if (livingCity.autoWalk(dt)) { updateAvatarMixer(dt); return; }
  }
  if (!held.size) {
    if (!followGps(dt)) animateAvatar(0, new THREE.Vector3(), false);
    updateAvatarMixer(dt);
    return;
  }
  // The arrows steer the walker as you would walk: Up goes the way you face, Left and Right turn
  // you (round a curve as wide as your speed, walkTurn -- Up with Left walks a curve, and letting
  // go of Left carries on straight the way you now face), Down turns you round in two steps and
  // walks back. Left or Right alone walks the curve slower. The view eases round behind.
  // The living city's bars: slowed when spent, faster sprinting (Shift) while stamina lasts.
  const vitalsPace = typeof livingCity !== "undefined" && livingCity?.walkFactor ? livingCity.walkFactor() : 1;
  // (A sprint keeps the speed it had: the walk alone is the slower -- avatarMoveSpeed.)
  const scaled = avatarMoveSpeed(vitalsPace > 1);
  const steered = walkSteer(dt, scaled * vitalsPace);
  if (!steered) { updateAvatarMixer(dt); return; }
  const move = steered.way;
  move.normalize();
  // Hills and stairs set the pace, and a cliff is not walked up (walkPace).
  const pace = walkPace(move);
  avatar.userData.pace = pace.factor;
  avatar.userData.onStairs=pace.stairs;
  avatar.userData.grade=pace.grade;
  if (pace.step) walkerStepAhead(pace.step);
  if (!move.lengthSq()) { animateAvatar(0, new THREE.Vector3(), false); updateAvatarMixer(dt); return; }
  // Zoom changes flat-ground travel, not the rate at which a body climbs risers.
  let surfaceSpeed=walkSurfaceSpeed(scaled,pace)*vitalsPace*steered.pace;
  // In the water (module 33): wading slows with the depth; afloat it is the stroke's speed (the
  // living city's stamina sets it: a swim, a sprint, or treading water).
  const wet = avatar.userData.water;
  if (wet?.mode === "wade") surfaceSpeed *= Math.max(0.35, 1 - 0.55 * Math.min(1, wet.depth / WATER_WADE.swimDepth));
  else if (wet?.mode === "swim") surfaceSpeed = (avatar.userData.swim?.speed ?? 0.9) * steered.pace;
  move.multiplyScalar(surfaceSpeed * dt);
  GPS_LEASH.on = false;   // walking yourself: the walker is yours until R or Reset view
  requestInteriors();
  // Canonical footprints stay solid for the walker, but for an open door (docs/153).
  const moved = moveWalker(move.x, move.z);
  const lon = midLon + avatar.position.x / metersPerLon;
  const lat = midLat - avatar.position.z / metersPerLat;
  if (window.kerbsideOpenFullRegionAt && window.kerbsideOpenFullRegionAt(lon, lat)) return;
  avatar.userData.lastMoving=moved>0;
  if (typeof livingCity !== "undefined") livingCity?.walked?.(moved, dt);
  // (Stepping round where you stand is moving, though the feet carry you a hand's breadth.)
  animateAvatar(moved, move, moved>0 || steered.stepTurn);
  updateAvatarMixer(dt);
  state.target.copy(avatar.position);
  placeCamera();
}

//: The resolution is set by the frame time, measured, not by what the GPU is called. The first
//: FRAME_SAMPLE frames after loading are timed; if their median is over the budget and the
//: canvas is drawn at more than one device pixel per CSS pixel, the ratio is halved and the
//: sample taken again. A Retina display at 2x is four times the pixels of 1x; a laptop that
//: cannot fill them in forty milliseconds gets a sharp-enough picture that moves instead.
const FRAME_BUDGET_MS = 40;
const FRAME_SAMPLE = 90;
let frameSamples = [];
let lastFrameAt = 0;
function adaptResolution(now) {
  if (!frameSamples) return;
  const dt = lastFrameAt ? now - lastFrameAt : 0;
  lastFrameAt = now;
  // The first frame, and a frame after the tab was hidden, measure nothing.
  if (dt <= 0 || dt > 1000) return;
  frameSamples.push(dt);
  if (frameSamples.length < FRAME_SAMPLE) return;
  const sorted = frameSamples.slice().sort((a, b) => a - b);
  const median = sorted[sorted.length >> 1];
  const ratio = renderer.getPixelRatio();
  if (median > FRAME_BUDGET_MS && ratio > 1) {
    const next = Math.max(1, ratio / 2);
    renderer.setPixelRatio(next);
    resize();
    console.info(`kerbside: median frame ${median.toFixed(0)} ms at ${ratio}x over ${FRAME_SAMPLE} frames; drawing at ${next}x`);
    frameSamples = [];
    return;
  }
  console.info(`kerbside: median frame ${median.toFixed(0)} ms at ${ratio}x over ${FRAME_SAMPLE} frames`);
  frameSamples = null;
}
window.kerbsideFrameStats = () => ({ samples: frameSamples ? frameSamples.length : null, pixelRatio: renderer.getPixelRatio() });

//: How far a fine surface is drawn from the camera, by its class. A kerb is twelve centimetres
//: tall and a lane line ten wide: past a few hundred metres neither covers a pixel, and at eye
//: level the blocks in between hide them anyway -- but the frustum test cannot know that, and
//: a first-person view down the Embarcadero drew every kerb to the far end of the corridor.
//: Culled by distance a tile at a time, on top of the frustum, scaled by the zoom. Surfaces
//: not listed -- the roadway, the pavement, the buildings, the ground -- are drawn to the fog.
const DETAIL_RANGE_M = {
  kerb: 500, marking: 400, crossing_edges: 400, crossing: 700, walk_underlay: 600, footprint: 600,
  wall: 800, front_walk: 700, tree_pit: 400, "tree:street": 1200, "tree:broad": 1500, "tree:columnar": 1200, "tree:model:round": 1500, "tree:model:gnarled": 1200, "tree:model:slender": 1200,
  // A warning pad is under a metre across and a ramp not much more: past these they are under
  // a pixel. A court's lines are five centimetres; a bike lane's green reads further off.
  tactile_warning: 300, curb_ramp: 350, court_line: 500, bike: 900, house_window: 900,
  "furniture:post": 500, "furniture:sign_plate": 400, "furniture:sign_back": 400, "furniture:bike_rack": 300,
  "furniture:shelter": 900, "furniture:curb_zone": 500, "furniture:bus_zone": 700, "furniture:road_legend": 600, sign: 400, detail: 700,
  roof_furniture: 600,
  // Poles and wires, lamps and signals: a wire is a pixel wide at a few hundred metres.
  "furniture:utility_pole": 900, "furniture:overhead_wire": 700, "furniture:trolley_wire": 700,
  "furniture:trolley_pole": 900, "furniture:street_light": 900, "furniture:traffic_signal": 700,
  "furniture:small_cell": 500, "furniture:bench": 400, street_cafe: 400, "furniture:planter": 300, planter: 260, planter_plants: 140, planter_soil: 40, garage_sign: 160, "furniture:a_board": 120, "furniture:hanging_basket": 250, "furniture:wall_lantern": 150, "furniture:litter_bin": 300, "furniture:hydrant": 350, "furniture:post_box": 350, "furniture:drinking_fountain": 300, "furniture:bollard": 250, "furniture:phone_box": 400, "furniture:news_rack": 300, "furniture:tree_grate": 220, tree_pit_soil: 110, pebbles: 45, planter: 130, planter_plants: 70, garage_sign: 60, house_trim: 260, "furniture:parking_meter": 400, "furniture:bus_stop": 500,
  storefront_sign: 400, "furniture:blank_ad": 500, "furniture:billboard": 1500, "furniture:station_entrance": 900,
  "furniture:power_tower": 5000, "furniture:comm_tower": 5000, "furniture:floodlight": 2500, window: 900,
};
let detailTiles = [];
let detailTilesFrame = 0;
//: The detail index walks the whole scene; it is rebuilt every few seconds, for what has loaded.
const DETAIL_REINDEX_FRAMES = 240;
const detailCentre = new THREE.Vector3();
