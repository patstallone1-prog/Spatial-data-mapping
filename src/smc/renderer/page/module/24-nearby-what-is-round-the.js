// ---- nearby: what is round the walker, within the same radius that makes it solid ----------
const NEARBY_VERB = { go_around: "go around", step_over: "step over", climb_over: "climb over or go around",
  walk_under: "walk under", pass_through: "walk through", enter: "enter by its door", walk_on: "walk on", swim: "swim" };
if (!ATTACH && !HEADSET) {
  const panel = document.createElement("div");
  panel.id = "nearby";
  panel.hidden = true;
  document.body.appendChild(panel);
  setInterval(() => {
    if (!objectProximity || !state.firstPerson) { panel.hidden = true; return; }
    const rows = objectProximity.nearby(4);
    if (!rows.length) { panel.hidden = true; return; }
    panel.replaceChildren();
    const head = document.createElement("div");
    head.className = "head";
    head.textContent = `Nearby · within ${objectProximity.radius} m`;
    panel.append(head);
    for (const r of rows) {
      const row = document.createElement("div"), sub = document.createElement("div");
      row.className = "row";
      sub.className = "sub";
      row.textContent = `${r.name} · ${r.distance_m} m · ${NEARBY_VERB[r.traversal] || r.traversal}`;
      sub.textContent = [r.material, r.friction && `grip ${r.friction.dynamic.toFixed(2)} (wet ${r.friction.wet.toFixed(2)})`,
        r.basis].filter(Boolean).join(" · ");
      row.append(sub);
      panel.append(row);
    }
    panel.hidden = false;
  }, 500);
}

// ---- doors -------------------------------------------------------------------------------------
const doorMaterial = new THREE.MeshStandardMaterial({ color: 0x5b3b25, roughness: 0.6, metalness: 0.05 });
const doorwayMaterial = new THREE.MeshBasicMaterial({ color: 0x2a221b, side: THREE.DoubleSide });
// The facade is merged into tiles and has no hole where a door is, so an open doorway is a
// portal: the rooms and the swung leaf are drawn first (INTERIOR_ORDER), then this pane writes
// depth and no colour at the doorway, so the facade behind it fails the depth test and the rooms
// show through. Only while the eye is outside that building -- from inside there is nothing to
// see through (the facade's back faces are not drawn), and the pane would hide the street.
// After the terrain (-2) and the plazas (-1, drawn without a depth test over the coarse
// backdrop), before the buildings (0): anything drawn after the plazas is not painted over by
// them. Groups keep order 0 -- three.js compares a group's order before its members'.
const INTERIOR_ORDER = -0.5;
const portalMaterial = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
const doorGroup = new THREE.Group();
doorGroup.name = "doors";
root.add(doorGroup);
const entryGlassMaterial = new THREE.MeshStandardMaterial({ color: 0x899a99, metalness: .28,
  roughness: .22, transparent: true, opacity: .55, side: THREE.DoubleSide });
// A door's glass is glass (module 02): a little more of it seen face-on than a window's -- it is
// usually patterned or tinted -- and a mirror at a slant.
realGlass(entryGlassMaterial, { face: 0.18 });
const entryFrameMaterial = new THREE.MeshStandardMaterial({ color: 0x414646, roughness: .5 });
const doorsShown = new Set();
//: A plain door is a made door. Where nothing measured a house's door it was drawn as a sheet of
//: glass with four thin strips round it: an outline, seen through, and where the wall behind it
//: had a window the two were one over the other (the owner, 2026-11-29). It is a solid wooden
//: door now, in one of WOOD_DOORS.kinds by the house's own number, in one of a few woods and
//: paints, in a solid casing, with a handle: nothing of it is seen through.
const WOOD_DOORS = { kinds: ["six_panel", "four_panel", "plank", "two_panel"], thick_m: 0.05, casing_m: 0.1, proud_m: 0.012,
  finishes: [0x6b4a2f, 0x4a2f1f, 0x8a6a45, 0x7a2a22, 0x25423a, 0x23324a, 0x2b2b2d], move_step_m: 0.25, move_most_m: 3, clear_m: 0.15 };
//: A door stands in its wall (docs/104): where the house's shell has cut its opening, the leaf is
//: set into the opening (its outer face this far back from the wall's face) and its casing stands
//: only a trim's depth proud, as a window's does -- never a door hung in front of a solid wall.
//: Beyond the shells' reach (the batched wall has no opening) it keeps DOOR_STANDOFF_M, a few
//: pixels at that distance, and is seated as the shell that cuts it is built (out of sight).
const DOOR_SEAT = { leaf_back_m: 0.03, casing_proud_m: 0.012, casing_d_m: 0.09 };
//: Where a door's leaf and casing stand along its wall's normal (n points into the house).
function doorDepths(door) {
  if (door.stoopPlan) return { leaf: door.stoopPlan.depth, casing: door.stoopPlan.depth };
  if (door.entry.homeShell?.cutDoors?.has(door))
    return { leaf: DOOR_SEAT.leaf_back_m + WOOD_DOORS.thick_m / 2, casing: DOOR_SEAT.casing_d_m / 2 - DOOR_SEAT.casing_proud_m };
  return { leaf: -DOOR_STANDOFF_M, casing: -DOOR_STANDOFF_M };
}
//: Puts a shown door's leaf and casing where its wall now is (called as its shell is built or
//: taken down).
function seatDoor(door) {
  if (!door.mesh || door.hingeAt == null) return;
  const { leaf, casing } = doorDepths(door), [hx, hz] = door.hingeAt;
  door.mesh.position.set(hx + door.nx * leaf, door.leafGround, hz + door.nz * leaf);
  door.surround?.position.set(hx + door.nx * casing, door.leafGround, hz + door.nz * casing);
  door.seated = Boolean(door.entry.homeShell?.cutDoors?.has(door));
}
//: One material for every made door, its colours a vertex's own: a door is one draw (its leaf)
//: and another (its casing), not one for each of its panels -- forty doors in sight were sixteen
//: hundred draws when each panel, handle and jamb was its own mesh (measured 2026-11-29).
const woodDoorMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.62, metalness: 0.0 });
const WOOD_DOOR_BRASS = new THREE.Color(0xb08d45);
//: Boxes as one geometry: each [w, h, d, x, y, z, colour (THREE.Color), shade].
function boxesGeometry(boxes) {
  const position = [], normal = [], colour = [];
  for (const [w, h, d, x, y, z, c, shade = 1] of boxes) {
    const g = new THREE.BoxGeometry(w, h, d).toNonIndexed(), P = g.attributes.position, N = g.attributes.normal;
    for (let i = 0; i < P.count; i += 1) { position.push(P.getX(i) + x, P.getY(i) + y, P.getZ(i) + z); normal.push(N.getX(i), N.getY(i), N.getZ(i)); colour.push(c.r * shade, c.g * shade, c.b * shade); }
    g.dispose();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colour, 3));
  return geometry;
}
//: The panels of a door ``width`` by ``height``, as [x, y, w, h] from its middle: what stands
//: proud of its face, by kind. (Pure: tests/wooden_doors.test.mjs.)
function woodDoorPanels(kind, width, height) {
  const stile = Math.min(0.13, width * 0.14), rail = 0.12, out = [];
  const inner = width - 2 * stile, x0 = -width / 2 + stile;
  const rows = (cols, heights) => {
    const gaps = heights.length + 1, free = height - 2 * rail - (heights.length - 1) * rail, total = heights.reduce((a, b) => a + b, 0);
    const colW = (inner - (cols - 1) * stile) / cols;
    let y = -height / 2 + rail;
    for (const share of heights) {
      const h = free * share / total;
      for (let c = 0; c < cols; c += 1) out.push([x0 + c * (colW + stile) + colW / 2, y + h / 2, colW, h]);
      y += h + rail;
    }
    return gaps;
  };
  if (kind === "six_panel") rows(2, [3.2, 3.2, 1.6]);
  else if (kind === "four_panel") rows(2, [3.4, 2.2]);
  else if (kind === "two_panel") rows(1, [2.6, 3.2]);
  else {
    // Boards side by side, and three ledges across them.
    const n = Math.max(4, Math.round(width / 0.19)), w = width / n;
    for (let k = 0; k < n; k += 1) out.push([-width / 2 + (k + 0.5) * w, 0, w - 0.012, height - 0.02]);
    for (const f of [-0.36, 0, 0.36]) out.push([0, f * height, width - 0.04, 0.11]);
  }
  return out;
}
function woodenDoorLeaf(width, height, seed) {
  const W = WOOD_DOORS, kind = W.kinds[seed % W.kinds.length], hex = W.finishes[Math.floor(seed / W.kinds.length) % W.finishes.length];
  const wood = new THREE.Color(hex), plank = kind === "plank";
  const boxes = [[width, height, W.thick_m, 0, 0, 0, wood, plank ? 0.82 : 1]];
  for (const [x, y, w, h] of woodDoorPanels(kind, width, height)) for (const side of [1, -1])
    boxes.push([w, h, W.proud_m, x, y, side * (W.thick_m / 2 + W.proud_m / 2 - 0.001), wood, plank ? 1 : 0.86]);
  for (const side of [1, -1]) {
    boxes.push([0.045, 0.2, 0.012, width / 2 - 0.09, -0.06, side * (W.thick_m / 2 + 0.006), WOOD_DOOR_BRASS, 1]);
    boxes.push([0.05, 0.05, 0.06, width / 2 - 0.09, -0.02, side * (W.thick_m / 2 + 0.036), WOOD_DOOR_BRASS, 1]);
  }
  const leaf = new THREE.Mesh(boxesGeometry(boxes), woodDoorMaterial);
  leaf.userData = { surface: "door:wood", kind, finish: hex };
  return leaf;
}
//: A door is kept clear of the windows its wall is known to have. Every building has a door, so
//: the door stays and the window gives way: the door is moved along its wall to the nearest
//: place clear of every known window, garage and corner (within WOOD_DOORS.move_most_m); where
//: there is none, the windows it stands over are noted (``door.overWindows``) and give way: the
//: house's shell leaves them out of its wall (no patch of wall is hung over them). Once a door:
//: ``door.windowsSettled``.
const doorWindowStats = { clear: 0, moved: 0, covered: 0 };
function doorClearOfWindows(door, bottomY, topY = bottomY) {
  if (door.windowsSettled || door.photoEntry || typeof knownWindowsOnEdge !== "function") return;
  door.windowsSettled = true;
  const entry = door.entry, a = entry.local[door.edge], b = entry.local[door.edge + 1];
  if (!a || !b) return;
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]), W = WOOD_DOORS;
  const windows = knownWindowsOnEdge(entry, door.edge).filter((o) => o.v < topY + DOOR_HEIGHT_M + W.clear_m && o.v + o.h > bottomY + 0.05);
  const hits = (u) => windows.filter((o) => u + door.width / 2 + W.clear_m > o.u && u - door.width / 2 - W.clear_m < o.u + o.w);
  const centre = (door.t0 + door.t1) / 2 * length;
  if (!hits(centre).length) { doorWindowStats.clear += 1; return; }
  const garages = typeof garageSpansOnEdge === "function" ? garageSpansOnEdge(entry, door.edge) : [];
  const others = (entry.doors || []).filter((d) => d !== door && d.edge === door.edge).map((d) => [(d.t0 + d.t1) / 2 * length, d.width]);
  const free = (u) => u >= door.width / 2 + 0.2 && u <= length - door.width / 2 - 0.2 && !hits(u).length
    && garages.every(([g, w]) => Math.abs(u - g) >= w / 2 + door.width / 2 + (typeof DOOR_CLEAR_M === "number" ? DOOR_CLEAR_M : 0.3))
    && others.every(([o, w]) => Math.abs(u - o) >= (w + door.width) / 2 + 0.3);
  let to = null;
  for (let s = W.move_step_m; s <= W.move_most_m + 1e-6 && to === null; s += W.move_step_m) for (const u of [centre + s, centre - s]) if (to === null && free(u)) to = u;
  const moved = to === null ? null : doorOn(entry, door.edge, to / length, door.width, door.source);
  if (moved) {
    Object.assign(door, { t0: moved.t0, t1: moved.t1, cx: moved.cx, cz: moved.cz, nx: moved.nx, nz: moved.nz });
    doorWindowStats.moved += 1;
    return;
  }
  door.overWindows = hits(centre).map((o) => ({ ...o }));
  doorWindowStats.covered += 1;
}
window.kerbsideDoorWindows = () => ({ ...doorWindowStats });   // (for checks)
//: (For checks: every shown door against its wall. ``proud`` -- in a built shell but not in an
//: opening of it (waiting on the shell's rebuild); ``inFront`` -- seated, yet its leaf's face or
//: its casing's further out than a trim; ``windowBehind`` -- a window of the shell under a door;
//: ``patches`` -- anything hung over the wall round a door.)
window.kerbsideDoorFit = () => {
  const out = { shown: 0, seated: 0, farOff: 0, proud: 0, inFront: 0, windowBehind: 0, patches: 0, where: [] };
  for (const door of doorsShown) {
    out.shown += 1;
    door.surround?.traverse((o) => { if (o.userData?.surface === "door:wall_made_good") out.patches += 1; });
    const shell = door.entry.homeShell;
    if (!shell) { out.farOff += 1; continue; }
    if (door.stoopPlan) continue;
    if (!door.seated) { out.proud += 1; if (out.where.length < 6) out.where.push(["proud", door.cx, door.cz]); continue; }
    out.seated += 1;
    const [hx, hz] = door.hingeAt, at = (o) => (o.position.x - hx) * door.nx + (o.position.z - hz) * door.nz;
    if (at(door.mesh) - WOOD_DOORS.thick_m / 2 - WOOD_DOORS.proud_m < -1e-6
      || at(door.surround || door.mesh) - DOOR_SEAT.casing_d_m / 2 < -DOOR_SEAT.casing_proud_m - 1e-6) { out.inFront += 1; if (out.where.length < 6) out.where.push(["front", door.cx, door.cz]); }
    const a = door.entry.local[door.edge], b = door.entry.local[door.edge + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const u0 = door.t0 * L, u1 = door.t1 * L, top = door.leafGround + DOOR_HEIGHT_M;
    for (const w of shell.group.userData?.windows || []) if (w.edge === door.edge && w.u < u1 && w.u + w.w > u0 && w.v < top) out.windowBehind += 1;
  }
  return out;
};
function showDoor(door) {
  if (door.mesh) return;
  const street = terrainGroundAt(door.cx - door.nx * 0.6, door.cz - door.nz * 0.6);
  // A generic doorway inferred from a footprint must not fill a tunnel opening.
  if(typeof pointInTunnelVoid === "function"
      && pointInTunnelVoid(door.cx,street+DOOR_HEIGHT_M/2,door.cz))return;
  // (Clear of its wall's known windows first: where it stands decides its stoop.)
  if (!door.entry.way._hasDesignedFront) doorClearOfWindows(door, Math.min(street, entryFloorY(door.entry)), Math.max(street, entryFloorY(door.entry)));
  const pe = door.photoEntry;
  let ground, stoopPlan, frontStair = null;
  // (A designed shop front is drawn from its pictures with its door at the pavement: no stair is cut
  // into the house behind it. One was, wherever the ground inside the footprint rose -- nine steps
  // behind the glass at the foot of a hill block -- and the walker stood stopped at a front whose
  // door could not be reached: seen 2026-12-22, docs/153. Its rooms are at the street, as shops' are.)
  const shopFront = Boolean(door.entry.way._hasDesignedFront);
  if (shopFront) {
    ground = entryFloorY(door.entry);
    stoopPlan = null;
  } else if (pe) {
    // The photograph says how this door is reached: up a long or a short flight to the
    // threshold it measured, into an alcove at the pavement, or straight in. The rooms are at
    // the threshold.
    const stairs = pe.kind === "long_stair" || pe.kind === "short_stair";
    ground = stairs ? street + Math.max(STEP_RISE_M, pe.threshold_m) : street + 0.02;
    // A house set back behind its stair: the flight runs out to the property line and the house
    // starts where it ends. Only where the front has no such room is the stair cut into it.
    // Where the photographs together placed the flight (multiview): along the front, rising
    // sideways to the door, or straight out from it as far as they measured.
    const measured = pe.stair && pe.stair.basis === "multiview_plane_sweep" ? pe.stair : null;
    if (stairs && measured?.orientation === "sideways") frontStair = planSideStair(door, street, ground, measured);
    if (stairs && !frontStair) {
      frontStair = planFrontStair(door, street, ground, pe.recess_width_m,
        measured?.orientation === "perpendicular" ? measured.run_m : null);
    }
    stoopPlan = pe.kind === "flat_alcove" ? planAlcove(door, street, pe.alcove)
      : stairs && !frontStair ? planInwardStoop(door, street, ground, pe.recess_width_m,
        measured?.orientation === "recessed" ? measured.depth_m : null) : null;
    if (!door.entry.interior) door.entry.floorY = ground;
  } else {
    ground = entryFloorY(door.entry);
    stoopPlan = planInwardStoop(door, street, ground);
  }
  // A guessed door on a flat frontage is not evidence for a flight of stairs.
  // Nor can an observed door be drawn floating above the street when its
  // footprint has no room for an inward flight: leave it unrendered for review.
  // Where the floor is above the street and no inward flight fits the footprint, the door is
  // the street-level entry San Francisco's hillside houses have -- a door at the pavement with
  // the stair behind it. It used to be left out altogether, and on the hills that was most
  // houses: a garage, and no door. It is drawn closed and solid; it does not open onto a floor
  // a storey up.
  door.atGrade = ground - street >= 0.08 && !stoopPlan && !frontStair;
  // Where the floor is only a little above the street, the rooms are brought down to the door:
  // the house is entered at street level and its floor is the street's (the hill inside the
  // footprint is hidden while the walker is in it -- see indoorGroundCut). A house whose floor
  // is a full storey up keeps its closed street door, and says it has no interior.
  if (door.atGrade && ground - street <= (shopFront ? SHOP_LOWERED_MAX_M : ROOMS_LOWERED_MAX_M) && !door.entry.interior && (!pe || shopFront)) {
    // (The door with them: its leaf and casing were left hung at the floor's old height, up to a
    // storey's half over the pavement, with a gap under them: docs/153.)
    ground = door.entry.floorY = street + 0.05;
    door.entry.roomsLowered = true;
    door.atGrade = false;
  }
  if (door.atGrade && ground - street > 4.0) return;
  const leafGround = door.atGrade ? street : ground;
  // A house's door at the pavement with no stair to it, and no photograph of it, stands in a
  // recess (docs/108): the street-level doors of the Marina's houses -- beside the garage, the
  // stair inside -- and the flats entered at grade are set back in an entry with a landing,
  // never flush in the face of the wall. As deep as ENTRY_RECESS asks where the footprint has
  // the room; where it has not, flush as before.
  // A photographed door the photograph saw no reveal beside ("flush") still stands in the wall's
  // thickness: a shallow reveal, no landing.
  let recess = null;
  const flushPhoto = pe?.kind === "flush";
  if (!stoopPlan && !frontStair && (!pe || flushPhoto) && !door.entry.way._hasDesignedFront) {
    recess = flushPhoto
      ? planAlcove(door, street, { width_m: door.width + 0.1, depth_m: ENTRY_RECESS.flush_m })
      : planAlcove(door, street, { width_m: door.width + 2 * ENTRY_RECESS.side_m, depth_m: ENTRY_RECESS.depth_m });
    if (recess && flushPhoto && recess.depth > ENTRY_RECESS.flush_m) recess = null;
    entryRecessStats[recess ? (flushPhoto ? "reveal" : "recessed") : "noRoom"] += 1;
  }
  if (recess) { addStoop(door, street, street, recess); door.inferredRecess = true; }
  else if (!door.atGrade) addStoop(door, street, ground, stoopPlan);
  if (frontStair) (frontStair.side ? addSideStair : addFrontStair)(door, frontStair);
  if (pe?.gate && !shopFront) addGate(door, street);
  // Independent of photo/UI flags: a raised runtime leaf must have a real flight up to it.
  if (!Number.isFinite(leafGround) || !Number.isFinite(street)
      || (leafGround - street > .1524 && !door.stoopPlan && !door.frontStair)) return;
  const hinge = new THREE.Group();
  // Hinged at the t0 end, in its wall's opening (seatDoor).
  const hx = door.entry.local[door.edge][0] + (door.entry.local[door.edge + 1][0] - door.entry.local[door.edge][0]) * door.t0;
  const hz = door.entry.local[door.edge][1] + (door.entry.local[door.edge + 1][1] - door.entry.local[door.edge][1]) * door.t0;
  // A raised entry's leaf belongs at the end of its recessed stair and landing; any other in
  // the opening its house's shell cuts for it (doorDepths).
  door.hingeAt = [hx, hz];
  door.leafGround = leafGround;
  const { leaf: leafDepth, casing: casingDepth } = doorDepths(door);
  hinge.position.set(hx + door.nx * leafDepth, leafGround, hz + door.nz * leafDepth);
  hinge.rotation.y = Math.atan2(-door.uz, door.ux);
  // A made wooden door where nothing drew the house's own (a designed front and a photographed
  // entry show theirs): solid, in its casing, the wall made good over any window it stands on.
  // (A photographed entry once showed its door in the facade photograph; with the photographs
  // not hung (FACADE_PHOTOS), it is a made door like any other -- it had been left with none.)
  const made = !door.entry.way._hasDesignedFront && (!door.photoEntry || (typeof FACADE_PHOTOS !== "undefined" && !FACADE_PHOTOS));
  const doorSeed = Math.abs(Number(door.entry.way.osm_id) || 0);
  const leaf = made ? woodenDoorLeaf(door.width, DOOR_HEIGHT_M, doorSeed) : new THREE.Mesh(new THREE.PlaneGeometry(door.width, DOOR_HEIGHT_M), entryGlassMaterial);
  leaf.position.set(door.width / 2, DOOR_HEIGHT_M / 2, 0);
  leaf.castShadow = true;
  leaf.renderOrder = INTERIOR_ORDER;
  if (!made) leaf.visible = false;
  hinge.add(leaf);
  if (made) {
    // The casing stays in the wall when the leaf swings: jambs and a head round the opening, a
    // trim's depth proud of the wall, in the leaf's own wood a shade darker.
    const surround = new THREE.Group(), C = WOOD_DOORS.casing_m, wood = new THREE.Color(leaf.userData.finish);
    surround.position.set(hx + door.nx * casingDepth, leafGround, hz + door.nz * casingDepth);
    surround.rotation.y = hinge.rotation.y;
    const casing = new THREE.Mesh(boxesGeometry([[-C / 2, (DOOR_HEIGHT_M + C) / 2, C, DOOR_HEIGHT_M + C], [door.width + C / 2, (DOOR_HEIGHT_M + C) / 2, C, DOOR_HEIGHT_M + C], [door.width / 2, DOOR_HEIGHT_M + C / 2, door.width, C]]
      .map(([x, y, w, h]) => [w, h, DOOR_SEAT.casing_d_m, x, y, 0, wood, 0.7])), woodDoorMaterial);
    casing.castShadow = true; casing.userData.surface = "door:wood"; surround.add(casing);
    // (No pad of "wall made good" round it, and none over a window it stands on: the house's own
    // wall runs to its casing, and a window the door could not be moved off is left out of the
    // wall by the shell -- buildHomeShell.)
    doorGroup.add(surround);
    door.surround = surround;
  }
  const portalBottom = door.stoopPlan ? street : ground;
  const portalHeight = ground + DOOR_HEIGHT_M - portalBottom;
  const portal = new THREE.Mesh(new THREE.PlaneGeometry(Math.max(0.1, door.width - 0.04), portalHeight - 0.02), portalMaterial);
  // In front of the facade photograph and its glazing details, so the recess it reveals is
  // not hidden behind a picture of the wall.
  portal.position.set(hx + door.ux * door.width / 2 - door.nx * PORTAL_STANDOFF_M, portalBottom + portalHeight / 2,
    hz + door.uz * door.width / 2 - door.nz * PORTAL_STANDOFF_M);
  portal.rotation.y = Math.atan2(-door.uz, door.ux);
  portal.renderOrder = INTERIOR_ORDER + 0.1;
  portal.visible = false;
  // The opening behind the leaf: dark until the rooms behind it are built.
  const opening = new THREE.Mesh(new THREE.PlaneGeometry(door.width, DOOR_HEIGHT_M), doorwayMaterial);
  opening.position.set(hx + door.ux * door.width / 2 - door.nx * 0.02, ground + DOOR_HEIGHT_M / 2,
    hz + door.uz * door.width / 2 - door.nz * 0.02);
  opening.rotation.y = Math.atan2(-door.uz, door.ux) + Math.PI;
  opening.visible = false;
  doorGroup.add(hinge, opening, portal);
  door.portal = portal;
  door.mesh = hinge;
  door.leaf = leaf;
  door.opening = opening;
  door.inward = 1;
  // Which way round the leaf swings inward depends on which side of the edge is inside.
  const probe = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), hinge.rotation.y);
  door.inward = probe.x * door.nx + probe.z * door.nz > 0 ? 1 : -1;
  doorsShown.add(door);
  door.entry.shellNeedsRebuild = true;
}
const stoopMaterial = new THREE.MeshStandardMaterial({ color: 0x9a948a, roughness: 0.9 });
//: An entry recess where nothing says how the door is reached (docs/108): about 3 ft deep and a
//: foot wider than the door each side, as San Francisco's recessed entries are.
const ENTRY_RECESS = { depth_m: 0.9, side_m: 0.3, flush_m: 0.2 };
const entryRecessStats = { recessed: 0, reveal: 0, noRoom: 0 };
window.kerbsideEntryRecesses = () => ({ ...entryRecessStats });
//: An entry's landing: its floor as San Francisco's are laid -- terrazzo, hexagon tile, red quarry
//: tile or plain concrete -- a mat at the door, and a lamp in the soffit (lit at night by the
//: page's lamps: its emissive). Chosen by the house.
const LANDING_FLOORS = [0xb9b3a8, 0xd8d4cc, 0x9c5b43, 0x8f8a82];
const landingMaterials = LANDING_FLOORS.map((color) => new THREE.MeshStandardMaterial({ color, roughness: 0.7 }));
const doorMatMaterial = new THREE.MeshStandardMaterial({ color: 0x4a3b2c, roughness: 1 });
const entryLampMaterial = new THREE.MeshStandardMaterial({ color: 0xf3e7c9, emissive: 0xffd9a0, emissiveIntensity: 0.6, roughness: 0.4 });
function planInwardStoop(door, street, floor, photographedWidth = null, measuredDepth = null) {
  const rise = floor - street;
  if (rise < 0.08) return null;
  const steps = Math.ceil(rise / STEP_RISE_M);
  if (door.source === 2) {
    const uphill = terrainGroundAt(door.cx + door.nx * 1.2, door.cz + door.nz * 1.2);
    if (steps > 3 || uphill - street < 0.15) return null;
  }
  // A photographed stairwell is as wide as the photo shows it, if the footprint has the room;
  // otherwise as wide as the door's.
  const widths = Number.isFinite(photographedWidth) && photographedWidth > door.width + 0.4
    ? [Math.min(door.width + 2.4, photographedWidth), door.width + 0.4] : [door.width + 0.4];
  // How far into the house the photographs placed the flight's top (multiview) sets its treads,
  // within what treads are; else the standard tread.
  const landingDepth = STEP_LANDING_TREADS * STEP_TREAD_M;
  const tread = Number.isFinite(measuredDepth) && measuredDepth > landingDepth
    ? Math.min(0.42, Math.max(0.24, (measuredDepth - landingDepth) / steps)) : STEP_TREAD_M;
  for (const width of widths) {
    const plan = stoopAtWidth(door, street, floor, rise, steps, width, tread);
    if (plan) return plan;
  }
  return null;
}

function stoopAtWidth(door, street, floor, rise, steps, width, tread = STEP_TREAD_M) {
  const landingDepth = STEP_LANDING_TREADS * STEP_TREAD_M;
  const depth = steps * tread + landingDepth;
  const treads = Array.from({ length: steps }, (_, i) => ({
    near: i * tread,
    far: (i + 1) * tread,
    top: street + rise * (i + 1) / steps,
  }));
  treads.push({ near: steps * STEP_TREAD_M, far: depth, top: floor, landing: true });
  // Sample the whole stairwell, not only four corners: a concave footprint can
  // leave the building and re-enter it before the landing.
  for (const tread of treads) {
    for (let across = 0; across <= Math.ceil(width / 0.2); across += 1) {
      const along = -width / 2 + width * across / Math.ceil(width / 0.2);
      for (let n = 0; n <= Math.ceil((tread.far - tread.near) / 0.2); n += 1) {
        const inward = Math.max(0.03, tread.near + (tread.far - tread.near)
          * n / Math.ceil((tread.far - tread.near) / 0.2));
        const x = door.cx + door.ux * along + door.nx * inward;
        const z = door.cz + door.uz * along + door.nz * inward;
        if (!insideFootprint(door.entry, x, z)) return null;
      }
    }
  }
  return { steps, rise, width, depth, landingDepth, tread, street, floor, treads };
}

//: A flat alcove: a recess at the pavement as wide as the photograph measured it and as deep as
//: the footprint gives it (entry_inference infers the depth; the walls here may make it less),
//: with the door at its back. A stoop with no steps -- the same recess, landing and portal.
function planAlcove(door, street, alcove) {
  const want = Math.max(door.width + 0.2, Math.min(door.width + 2.4, alcove?.width_m || door.width + 0.6));
  for (const depth of [alcove?.depth_m || 1.2, 1.0, 0.8, 0.6]) {
    for (const width of [want, door.width + 0.2]) {
      let fits = true;
      for (let a = 0; a <= 8 && fits; a += 1) {
        for (let n = 0; n <= 6 && fits; n += 1) {
          const along = -width / 2 + width * a / 8, inward = Math.max(0.03, depth * n / 6);
          if (!insideFootprint(door.entry, door.cx + door.ux * along + door.nx * inward,
            door.cz + door.uz * along + door.nz * inward)) fits = false;
        }
      }
      if (fits) return { steps: 0, rise: 0, width, depth, landingDepth: depth, street, floor: street,
        alcove: true, treads: [{ near: 0, far: depth, top: street, landing: true }] };
    }
  }
  return null;
}

//: How far the house's front is set back from its property line: walked out from the door to
//: the road, less the pavement (0 where the front is at the back of the pavement).
function frontSetback(door) {
  for (let s = 0.5; s <= 14; s += 0.25) {
    if (insideCarriageway(door.cx - door.nx * s, door.cz - door.nz * s, 0)) return Math.max(0, s - SIDEWALK_GUESS_M);
  }
  return 0;
}
//: A flight out in front of the house, from the property line up to a landing at its door: the
//: house is set back behind its stair and starts where the stair ends. Null where the front has
//: not the room for the whole flight, or something stands where it would.
function planFrontStair(door, street, floor, photographedWidth = null, measuredRun = null) {
  const rise = floor - street;
  if (rise < 0.08) return null;
  const steps = Math.ceil(rise / STEP_RISE_M);
  const landingDepth = STEP_LANDING_TREADS * STEP_TREAD_M;
  // A run the photographs measured sets the treads (within what a stair's treads are); else the
  // standard tread.
  const tread = Number.isFinite(measuredRun) && measuredRun > landingDepth
    ? Math.min(0.42, Math.max(0.24, (measuredRun - landingDepth) / steps)) : STEP_TREAD_M;
  const run = landingDepth + steps * tread;
  if (run > frontSetback(door) + 0.05) return null;
  const widths = Number.isFinite(photographedWidth) && photographedWidth > door.width + 0.4
    ? [Math.min(door.width + 2.4, photographedWidth), door.width + 0.4] : [door.width + 0.4];
  for (const width of widths) {
    let clear = true;
    for (let a = 0; a <= 8 && clear; a += 1) {
      for (let o = 1; o <= Math.ceil(run / 0.25) && clear; o += 1) {
        const along = -width / 2 + width * a / 8, out = Math.min(run, o * 0.25);
        const x = door.cx + door.ux * along - door.nx * out, z = door.cz + door.uz * along - door.nz * out;
        if (buildingAt(x, z) || insideCarriageway(x, z, 0)) clear = false;
      }
    }
    if (!clear) continue;
    const treads = Array.from({ length: steps }, (_, i) => ({
      near: landingDepth + (steps - 1 - i) * tread, far: landingDepth + (steps - i) * tread,
      top: street + rise * (i + 1) / steps,
    }));
    return { front: true, steps, rise, width, run, landingDepth, tread, street, floor, treads };
  }
  return null;
}
function addFrontStair(door, plan) {
  door.frontStair = plan;
  const { width, street, floor, landingDepth, run, steps, rise } = plan;
  const group = new THREE.Group();
  for (const tread of plan.treads) {
    const box = new THREE.Mesh(new THREE.BoxGeometry(width, tread.top - street + 0.05, tread.far - tread.near),
      stoopMaterial);
    box.position.set(0, (tread.top + street - 0.05) / 2, (tread.near + tread.far) / 2);
    box.castShadow = true;
    box.receiveShadow = true;
    group.add(box);
  }
  const landing = new THREE.Mesh(new THREE.BoxGeometry(width, floor - street + 0.05, landingDepth), stoopMaterial);
  landing.position.set(0, (floor + street - 0.05) / 2, landingDepth / 2);
  landing.castShadow = true;
  landing.receiveShadow = true;
  group.add(landing);
  // Local z points out of the building, toward the street; x along the wall.
  group.position.set(door.cx, 0, door.cz);
  group.rotation.y = Math.atan2(-door.nx, -door.nz);
  group.traverse((o) => { if (o.isMesh) o.renderOrder = INTERIOR_ORDER; });
  group.userData.surface ??= "inferred:stairs";   // (what the Unreal export names it)
  doorGroup.add(group);
  door.frontStairMesh = group;
  const each = rise / steps;
  door.frontStairSurface = (x, z) => {
    const dx = x - door.cx, dz = z - door.cz;
    const along = dx * door.ux + dz * door.uz, out = -(dx * door.nx + dz * door.nz);
    if (Math.abs(along) > width / 2 || out < -0.05 || out > run) return null;
    if (out <= landingDepth) return floor;
    const fromTop = Math.min(steps - 1, Math.floor((out - landingDepth) / (plan.tread || STEP_TREAD_M)));
    return street + each * (steps - fromTop);
  };
  door.frontStairSurface.priority = 1;
  door.frontStairSurface.stairs = true;
  standingSurfaces.add(door.frontStairSurface);
}

//: A flight along the front (multiview measured it: smc.facades.multiview): it rises sideways,
//: parallel to the wall, to a landing in front of the door, as wide out from the wall as the
//: photographs placed its outer side. In front of the house, where there is the room -- not on the
//: pavement, not into a building. Null where it does not fit, and the door is reached as before.
function planSideStair(door, street, floor, stair) {
  const rise = floor - street;
  if (rise < 0.08 || !door.photoTangent || !Number.isFinite(stair.rises_toward)) return null;
  const steps = Math.ceil(rise / STEP_RISE_M);
  const width = Math.min(2.2, Math.max(0.8, stair.width_m || 1.2));
  if (width > frontSetback(door) + 0.05) return null;
  const tread = Number.isFinite(stair.run_m) && steps > 1
    ? Math.min(0.42, Math.max(0.24, stair.run_m / (steps - 1))) : STEP_TREAD_M;
  const run = Math.max(0, steps - 1) * tread;
  const landingLength = door.width + 0.4;
  // The foot is the low end: away from the door, against the way it rises along the fit's wall.
  const [tx, tz] = door.photoTangent;
  const rising = Math.sign(tx * door.ux + tz * door.uz) * stair.rises_toward;
  const footSide = rising >= 0 ? -1 : 1;
  for (let a = 0; a <= Math.ceil((landingLength + run) / 0.25); a += 1) {
    const along = footSide * (-landingLength / 2 + Math.min(landingLength + run, a * 0.25));
    for (let o = 0; o <= Math.ceil(width / 0.25); o += 1) {
      const out = Math.max(0.05, Math.min(width - 0.05, o * 0.25));
      const sx = door.cx + door.ux * along - door.nx * out, sz = door.cz + door.uz * along - door.nz * out;
      if (buildingAt(sx, sz) || insideCarriageway(sx, sz, 0)) return null;
    }
  }
  return { front: true, side: true, steps, rise, width, run: width, flightRun: run, tread,
    landingLength, footSide, street, floor };
}
function addSideStair(door, plan) {
  door.frontStair = plan;
  const { width, street, floor, steps, rise, tread, landingLength, footSide, flightRun } = plan;
  const each = rise / steps;
  const group = new THREE.Group();
  // Local z out of the building, toward the street (as addFrontStair's); local x along the wall,
  // one way or the other -- ``sx`` says which.
  group.position.set(door.cx, 0, door.cz);
  group.rotation.y = Math.atan2(-door.nx, -door.nz);
  const sx = Math.cos(group.rotation.y) * door.ux - Math.sin(group.rotation.y) * door.uz >= 0 ? 1 : -1;
  const box = (along0, along1, top) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(along1 - along0), top - street + 0.05, width), stoopMaterial);
    mesh.position.set(sx * (along0 + along1) / 2, (top + street - 0.05) / 2, width / 2);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  box(-landingLength / 2, landingLength / 2, floor);
  for (let k = 0; k < steps - 1; k += 1) {
    const near = landingLength / 2 + k * tread;
    box(footSide * near, footSide * (near + tread), street + each * (steps - 1 - k));
  }
  group.traverse((o) => { if (o.isMesh) o.renderOrder = INTERIOR_ORDER; });
  group.userData.surface ??= "inferred:stairs";   // (what the Unreal export names it)
  doorGroup.add(group);
  door.frontStairMesh = group;
  door.frontStairSurface = (x, z) => {
    const dx = x - door.cx, dz = z - door.cz;
    const along = dx * door.ux + dz * door.uz, out = -(dx * door.nx + dz * door.nz);
    if (out < -0.05 || out > width) return null;
    if (Math.abs(along) <= landingLength / 2) return floor;
    const past = along * footSide - landingLength / 2;
    if (past < 0 || past > flightRun) return null;
    const k = Math.min(steps - 2, Math.floor(past / tread));
    return street + each * (steps - 1 - k);
  };
  door.frontStairSurface.priority = 1;
  door.frontStairSurface.stairs = true;
  standingSurfaces.add(door.frontStairSurface);
}

function addStoop(door, street, floor, plan = planInwardStoop(door, street, floor)) {
  door.stoopPlan = plan;
  if (!plan) return;
  if (door.entry.interior) {
    removeInterior(door.entry);
    buildInterior(door.entry);
  }
  const { steps, rise, width, depth } = plan;
  const each = rise / steps;
  const group = new THREE.Group();
  for (const tread of plan.treads.filter((item) => !item.landing)) {
    // The lowest tread starts at the facade, then rises *into* the property.
    const box = new THREE.Mesh(new THREE.BoxGeometry(width, tread.top - street + 0.05,
      tread.far - tread.near), stoopMaterial);
    box.position.set(0, (tread.top + street - 0.05) / 2, (tread.near + tread.far) / 2);
    box.castShadow = true;
    box.receiveShadow = true;
    group.add(box);
  }
  // The landing, in its own floor (by the house), a mat at the door, a lamp over it.
  const pick = Math.abs(Number(door.entry.way.osm_id) || 0);
  const landing = new THREE.Mesh(new THREE.BoxGeometry(width, 0.08, plan.landingDepth), landingMaterials[pick % landingMaterials.length]);
  landing.position.set(0, floor - 0.04, depth - plan.landingDepth / 2);
  landing.receiveShadow = true;
  group.add(landing);
  // (A mat and a lamp only where there is a landing to stand on: not in a door's shallow reveal.)
  if (plan.landingDepth >= 0.5) {
    const mat = new THREE.Mesh(new THREE.BoxGeometry(Math.min(door.width, width - 0.1), 0.012, Math.min(0.5, plan.landingDepth - 0.05)), doorMatMaterial);
    mat.position.set(0, floor + 0.006, depth - Math.min(0.5, plan.landingDepth - 0.05) / 2 - 0.03);
    mat.receiveShadow = true;
    group.add(mat);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.06, 0.22), entryLampMaterial);
    lamp.position.set(0, floor + DOOR_HEIGHT_M - 0.03, depth / 2);
    group.add(lamp);
  }
  // The recess's own walls: its two returns from the facade back to the door, the back wall
  // either side of a leaf narrower than the recess, and its soffit. The doorway's portal opens
  // the facade over the recess (updateDoors), and with only the treads behind it the hole showed
  // straight into the building's shell -- the sky through the far walls. A house whose shell is
  // built draws the same walls in its own plaster (buildHomeShell); these stand down for it.
  door.recessWalls = recessRevealWalls(door, plan, entryWallMaterial(door.entry.way));
  group.add(door.recessWalls);
  // Local z points into the building (its inward normal), x along the wall.
  group.position.set(door.cx, 0, door.cz);
  group.rotation.y = Math.atan2(door.nx, door.nz);
  // Drawn before the doorway portal, which reveals it through the facade.
  group.traverse((o) => { if (o.isMesh) o.renderOrder = INTERIOR_ORDER; });
  group.userData.surface ??= "inferred:stairs";   // (what the Unreal export names it)
  doorGroup.add(group);
  door.stoop = group;
  // The walker climbs it: the height at a point is the tread it stands on.
  door.stoopSurface = (x, z) => {
    const dx = x - door.cx, dz = z - door.cz;
    const along = dx * door.ux + dz * door.uz;
    const inward = dx * door.nx + dz * door.nz;
    if (Math.abs(along) > width / 2 || inward < 0 || inward > depth
        || !insideFootprint(door.entry, x, z)) return null;
    if (inward >= steps * (plan.tread || STEP_TREAD_M)) return floor;
    const i = Math.min(steps - 1, Math.max(0, Math.floor(inward / (plan.tread || STEP_TREAD_M))));
    return street + each * (i + 1);
  };
  door.stoopSurface.priority = 1;
  door.stoopSurface.stairs = true;
  standingSurfaces.add(door.stoopSurface);
}

//: The walls of an entrance recess, in the stoop's frame (x along the wall, z into the building,
//: z = 0 at the facade): each a slab RECESS_WALL_T_M thick laid just outside the recess, so its
//: inner face is the recess's side and nothing of it stands in the stairwell the walker climbs.
//: Up to the door's head, as the home shell's are, and down past the street to meet the ground.
const RECESS_WALL_T_M = 0.04;
//: ... and begun this far behind the facade's face, not in it: their front edges lay in the wall's
//: own plane, wider than the doorway cut in it, and showed through it as a pale outline round
//: the door -- two uprights and a head, a little off the opening (the owner, 2026-12-13: "white
//: lines seemingly as a door draw point but slightly misaligned to it").
const RECESS_WALL_INSET_M = 0.015;
const recessWallMaterial = new THREE.MeshStandardMaterial({ color: 0xd9d3c7, roughness: 0.92, metalness: 0 });
//: The same walls on a house whose wall is known (12-23): the house's own cladding, painted light --
//: a white or a beige, or on some the house's own colour (house-detail.mjs entryPaint). One of a kind
//: is shared by every entry like it.
const ENTRY_WALLS = new Map();
function entryWallMaterial(way) {
  const id = String(way?.osm_id), home = HOME_RENDER.get(id), look = BUILDING_WALL_LOOK.get(id);
  const paint = HOUSE_DETAIL?.entryPaint;
  if (!paint || (!home && !look)) return recessWallMaterial;
  const map = home ? bareFacadeTextureFor(home.material, home.seed, true) : null;
  const colour = paint(Math.abs(Number(way.osm_id) || 0), home?.tint ?? look.tint), key = `${colour}|${map?.uuid || ""}`;
  if (!ENTRY_WALLS.has(key)) {
    const made = new THREE.MeshStandardMaterial({ map, color: colour, roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
    ENTRY_WALLS.set(key, made);
  }
  return ENTRY_WALLS.get(key);
}
function recessRevealWalls(door, plan, material = recessWallMaterial) {
  const group = new THREE.Group();
  group.name = "entrance-recess";
  const t = RECESS_WALL_T_M, half = plan.width / 2, depth = plan.depth;
  const bottom = plan.street - 0.05, top = plan.floor + DOOR_HEIGHT_M;
  const slab = (w, h, d, x, y, z, part) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = { surface: "wall", part };
    group.add(mesh);
  };
  // The two returns, from the face of the facade to the back of the recess.
  for (const side of [-1, 1]) {
    slab(t, top - bottom, depth + t - RECESS_WALL_INSET_M, side * (half + t / 2), (top + bottom) / 2, (depth + t + RECESS_WALL_INSET_M) / 2, "return");
  }
  // The back wall either side of the leaf, where the recess is wider than its door.
  const beside = half - door.width / 2;
  if (beside > 0.01) {
    for (const side of [-1, 1]) {
      slab(beside, top - plan.floor, t, side * (door.width / 2 + beside / 2), (top + plan.floor) / 2, depth + t / 2, "back");
    }
  }
  // And its ceiling, at the door's head.
  slab(plan.width + 2 * t, t, depth + t - RECESS_WALL_INSET_M, 0, top + t / 2, (depth + t + RECESS_WALL_INSET_M) / 2, "soffit");
  return group;
}


// ---- the gate in front of an entry -------------------------------------------------------------
//
// An iron gate at the pavement, pickets across a garden, a solid gate in a wall: the photograph
// saw it (entry_inference: style, height, colour) in front of the door. Where the house stands at
// the back of the pavement the gate closes the mouth of its stair or alcove; where it is set back
// behind a garden the gate stands at the property line, the fence the photo saw runs either side,
// and a path leads from the gate to the door. It opens with Enter, inward, like a door.
//: The pavement assumed between the kerb and the property line: San Francisco's usual ten feet.
const SIDEWALK_GUESS_M = 3.0;
const GATE_OPEN_RAD = 1.45;
const gateMaterials = new Map();
function gateMaterial(colour, style) {
  const key = `${style}:${colour}`;
  if (!gateMaterials.has(key)) {
    const iron = style === "bars";
    let hex = iron ? 0x1d1f21 : style === "pickets" ? 0xe9e4d8 : 0x6b4f37;
    if (/^#[0-9a-f]{6}$/i.test(colour || "")) hex = parseInt(colour.slice(1), 16);
    gateMaterials.set(key, new THREE.MeshStandardMaterial({ color: hex, roughness: iron ? 0.45 : 0.8,
      metalness: iron ? 0.6 : 0.0 }));
  }
  return gateMaterials.get(key);
}
//: A panel of fence or a gate leaf, from x = 0 to ``width``, standing on y = 0, in the x/y plane.
function fencePanel(width, height, style, material) {
  const group = new THREE.Group();
  const add = (w, h, d, x, y) => {
    const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    box.position.set(x, y, 0);
    box.castShadow = true;
    group.add(box);
  };
  const frame = style === "bars" ? 0.035 : 0.06;
  add(frame, height, frame, frame / 2, height / 2);
  add(frame, height, frame, width - frame / 2, height / 2);
  add(width, frame, frame, width / 2, height - frame / 2);
  add(width, frame, frame, width / 2, Math.min(0.15, height * 0.1));
  if (style === "bars") {
    const n = Math.max(2, Math.round(width / 0.12));
    for (let i = 1; i < n; i += 1) {
      // (12 mm: at 9 mm a pale gate's bars were under a pixel from the pavement and only its frame showed.)
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, height - 0.04, 6), material);
      bar.position.set(width * i / n, height / 2, 0);
      group.add(bar);
    }
    add(width, frame * 0.7, frame * 0.7, width / 2, height * 0.55);
  } else if (style === "pickets") {
    const pitch = 0.125;
    for (let x = 0.07; x < width - 0.06; x += pitch) add(0.09, height - 0.1, 0.02, x + 0.045, height / 2);
  } else {
    add(width - 2 * frame, height - 0.2, 0.03, width / 2, height / 2);
  }
  return group;
}
//: How far along its line a fence runs looking for a wall to meet.
const FENCE_REACH_M = 9;
//: A fence end this close to a wall meets it.
const FENCE_MEETS_M = 0.06;
const gateStats = { drawn: 0, recessed: 0, refused: 0 };
window.kerbsideGates = () => ({ ...gateStats });
//: Where a gate and its fence go, in the door's frame (along the wall, out from it), and whether
//: they close the entry: the gate stands in the house's entry -- across the mouth of its recess,
//: or out on the property line in front of its door -- and the fence either side ends against a
//: wall, with no gap a person could walk round the gate through. Out on the line, each side runs
//: from the gate to the first wall on that line (a neighbour's front, a bay of its own); where no
//: wall stands before the end of the house's front, it runs to that end and back to the house's
//: corner. A fence never runs across a garage or its driveway: ``keepClear`` (spans along the
//: wall, in the door's frame) turns it back to the wall at the near edge of each.
//: ``solidAt(x, z)`` says whether a point is inside a building.
function gateLayout(door, width, out, recessed, solidAt, keepClear = []) {
  const at = (along, outward) => [door.cx + door.ux * along - door.nx * outward,
    door.cz + door.uz * along - door.nz * outward];
  // The wall beside a point on the fence: a few centimetres further on, in the direction the
  // run was going (or, at the front, just inside it).
  const meets = (along, outward, dAlong, dOut) => solidAt(...at(along + dAlong * FENCE_MEETS_M,
    outward + dOut * FENCE_MEETS_M));
  if (recessed) {
    // Across the mouth of the recess: the front wall stands either side of it.
    const ok = meets(-width / 2, 0, -1, -1) && meets(width / 2, 0, 1, -1);
    return { runs: [], ok, gaps: ok ? [] : ["recess_mouth"] };
  }
  if (solidAt(...at(0, out)) || solidAt(...at(-width / 2, out)) || solidAt(...at(width / 2, out))) {
    return { runs: [], ok: false, gaps: ["gate_inside_a_building"] };
  }
  const a = door.entry.local[door.edge], b = door.entry.local[door.edge + 1];
  const ends = [a, b].map(([px, pz]) => (px - door.cx) * door.ux + (pz - door.cz) * door.uz)
    .sort((p, q) => p - q);
  const runs = [], gaps = [];
  for (const side of [-1, 1]) {
    const from = side * width / 2;
    let corner = side * Math.max(Math.abs(side < 0 ? ends[0] : ends[1]), width / 2);
    for (const [c0, c1] of keepClear) {
      const near = side < 0 ? c1 : c0;
      if (side * (near - from) >= 0 && side * (near - corner) < 0) corner = near;
    }
    let hit = null;
    for (let s = 0; s <= FENCE_REACH_M && side * (from + side * s - corner) <= 0; s += 0.05) {
      if (solidAt(...at(from + side * s, out))) { hit = from + side * Math.max(0, s - 0.05); break; }
    }
    if (hit !== null) {
      if (Math.abs(hit - from) > 0.05) runs.push([from, out, hit, out]);
      if (!meets(hit, out, side, 0)) gaps.push(side < 0 ? "left" : "right");
      continue;
    }
    // No wall on the line before the house's corner: along to the corner, and back to it.
    if (Math.abs(corner - from) > 0.05) runs.push([from, out, corner, out]);
    runs.push([corner, out, corner, 0]);
    if (!meets(corner - side * FENCE_MEETS_M * 2, 0, 0, -1)) gaps.push(side < 0 ? "left" : "right");
  }
  return { runs, ok: !gaps.length, gaps };
}
function addGate(door, street) {
  const pe = door.photoEntry, gate = pe?.gate;
  if (!gate || door.gate) return;
  // How far the front is set back: walked out from the door until the road, less the pavement.
  const setback = frontSetback(door);
  const recessed = Boolean(door.stoopPlan) && setback < 1.0;
  // (Across a recess it stands IN the opening cut in the facade -- the door's own width, under
  // its head -- not the width of the recess behind: wider than the hole, its frame lay on the
  // wall round the doorway, a pale outline a little off the door. The owner, 2026-12-13: "white
  // lines seemingly as a door draw point but slightly misaligned to it".)
  const width = recessed ? Math.max(0.6, Math.min(door.stoopPlan.width, door.width - 0.04)) : Math.min(1.8, Math.max(0.9, gate.w || 1.2));
  const height = Math.min(recessed ? Math.max(1.0, entryFloorY(door.entry) + DOOR_HEIGHT_M - street - 0.06) : 2.4, 2.4, Math.max(1.0, gate.h || 1.6));
  // At the property line -- beyond the foot of a stair that runs out to it.
  const out = recessed ? 0.03 : door.frontStair ? Math.max(door.frontStair.run + 0.05, setback - 0.1)
    : Math.max(0.6, setback - 0.1);
  // The check: in the entry, and closed against the walls either side -- or not drawn at all.
  // The garages on this wall, with a little room either side, in the door's frame.
  const [wallX, wallZ] = door.entry.local[door.edge];
  const doorAlong = (door.cx - wallX) * door.ux + (door.cz - wallZ) * door.uz;
  const keepClear = garageSpansOnEdge(door.entry, door.edge)
    .map(([u, w]) => [u - w / 2 - 0.3 - doorAlong, u + w / 2 + 0.3 - doorAlong]);
  const layout = gateLayout(door, width, out, recessed, (x, z) => Boolean(buildingAt(x, z)), keepClear);
  if (!layout.ok) { gateStats.refused += 1; door.gateRefused = layout.gaps; return; }
  const material = gateMaterial(gate.colour, gate.style || "bars");
  const yaw = Math.atan2(-door.uz, door.ux);
  const at = (along, outward) => [door.cx + door.ux * along - door.nx * outward,
    door.cz + door.uz * along - door.nz * outward];
  const group = new THREE.Group();
  const [hx, hz] = at(-width / 2, out);
  const base = recessed ? street : terrainGroundAt(...at(0, out));
  const hinge = new THREE.Group();
  hinge.position.set(hx, base, hz);
  hinge.rotation.y = yaw;
  hinge.add(fencePanel(width, height, gate.style || "bars", material));
  group.add(hinge);
  const segments = [];
  // The fence the photograph saw beside the gate gives the rest its style and colour.
  const run = (frontageFitFor(door.entry.way)?.entries?.fences || [])[0] || {};
  const style = run.style || gate.style || "bars";
  const fenceMaterial = gateMaterial(run.colour || gate.colour, style);
  for (const [s0, o0, s1, o1] of layout.runs) {
    const [px, pz] = at(s0, o0), [qx, qz] = at(s1, o1);
    const length = Math.hypot(qx - px, qz - pz);
    if (length < 0.05) continue;
    const panel = fencePanel(length, Math.min(2.4, Math.max(0.8, run.h || height)), style, fenceMaterial);
    panel.position.set(px, terrainGroundAt(px, pz), pz);
    panel.rotation.y = Math.atan2(-(qz - pz), qx - px);
    group.add(panel);
    segments.push([px, pz, qx, qz]);
  }
  if (!recessed && !door.frontStair) {
    // The path from the gate to the door.
    const path = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.9, width - 0.2), 0.06, out),
      new THREE.MeshStandardMaterial({ color: 0xb9b4aa, roughness: 0.95 }));
    const [mx, mz] = at(0, out / 2);
    path.position.set(mx, terrainGroundAt(mx, mz) + 0.03, mz);
    path.rotation.y = yaw;
    path.receiveShadow = true;
    group.add(path);
  }
  group.traverse((o) => { if (o.isMesh) o.renderOrder = INTERIOR_ORDER; });
  group.userData.surface ??= "fence:gate";   // (what the Unreal export names it)
  doorGroup.add(group);
  const [ex, ez] = at(width / 2, out);
  gateStats.drawn += 1;
  if (recessed) gateStats.recessed += 1;
  door.gate = { group, hinge, yaw, width, open: false, angle: 0, segments, layout,
    leaf: [hx, hz, ex, ez], cx: (hx + ex) / 2, cz: (hz + ez) / 2 };
}
//: The gate within reach of the walker, if one is nearer than any door.
function nearestGate() {
  const x = avatar.position.x, z = avatar.position.z;
  let best = null, bestD = DOOR_REACH_M;
  for (const door of doorsShown) {
    if (!door.gate) continue;
    const d = Math.hypot(door.gate.cx - x, door.gate.cz - z);
    if (d < bestD) { best = door.gate; bestD = d; }
  }
  return best;
}
function swingGates(dt) {
  for (const door of doorsShown) {
    const gate = door.gate;
    if (!gate) continue;
    const target = gate.open ? GATE_OPEN_RAD : 0;
    if (Math.abs(target - gate.angle) < 1e-3) continue;
    gate.angle += Math.sign(target - gate.angle) * Math.min(Math.abs(target - gate.angle), dt * 2.5);
    // Swings inward, toward the door, like the door does.
    gate.hinge.rotation.y = gate.yaw + door.inward * gate.angle;
  }
}

function hideDoor(door) {
  if (!door.mesh) return;
  if (door.frontStairMesh) {
    doorGroup.remove(door.frontStairMesh);
    door.frontStairMesh.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    standingSurfaces.delete(door.frontStairSurface);
    door.frontStairMesh = null;
    door.frontStair = null;
  }
  if (door.gate) {
    doorGroup.remove(door.gate.group);
    door.gate.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    door.gate = null;
  }
  if (door.stoop) {
    doorGroup.remove(door.stoop);
    door.stoop.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    standingSurfaces.delete(door.stoopSurface);
    door.stoop = null;
    door.recessWalls = null;
  }
  doorGroup.remove(door.mesh, door.opening, door.portal);
  if (door.surround) { doorGroup.remove(door.surround); door.surround.traverse((o) => o.geometry?.dispose()); door.surround.userData.ownMaterial?.dispose(); door.surround = null; }
  door.leaf.traverse(o => o.geometry?.dispose());
  door.opening.geometry.dispose();
  door.portal.geometry.dispose();
  door.mesh = null;
  door.seated = false;
  doorsShown.delete(door);
}

//: Every door drawn at once, not only those near the walker: the Unreal export has no walker,
//: and a house whose door was never drawn has no opening cut for it, no stoop and no door
//: (tools/unreal/export_tiles.mjs). ``near(x, z)`` limits it to the tiles exported.
window.kerbsideDoors = {
  group: doorGroup,
  showAll(near = null) {
    let shown = 0;
    for (const bucket of footprintGrid.values()) {
      for (const entry of bucket) {
        for (const door of entry.doors || []) {
          if (door.mesh || (near && !near(door.cx, door.cz))) continue;
          showDoor(door);
          if (door.mesh) shown += 1;
        }
      }
    }
    return shown;
  },
};
function doorsNear(x, z, reach) {
  const found = [];
  const seen = new Set();
  const span = Math.ceil(reach / FOOTPRINT_CELL);
  for (let ix = -span; ix <= span; ix += 1) {
    for (let iz = -span; iz <= span; iz += 1) {
      const bucket = footprintGrid.get(`${Math.floor(x / FOOTPRINT_CELL) + ix}:${Math.floor(z / FOOTPRINT_CELL) + iz}`);
      if (!bucket) continue;
      for (const entry of bucket) {
        if (seen.has(entry) || !entry.doors) continue;
        seen.add(entry);
        for (const door of entry.doors) {
          const d = Math.hypot(door.cx - x, door.cz - z);
          if (d <= reach) found.push([d, door]);
        }
      }
    }
  }
  return found.sort((a, b) => a[0] - b[0]).map(([, door]) => door);
}

//: The nearest way in within ``reach`` of (x, z): a building's door (its middle) or a fence's
//: gate (the point of its opening nearest), as [x, z, "door" | "gate"], or null. For the walker
//: who has walked into the wall beside one (module 23 nudgeToOpening).
function openingNear(x, z, reach) {
  let best = null, bd = reach;
  for (const door of doorsNear(x, z, reach)) { const d = Math.hypot(door.cx - x, door.cz - z); if (d < bd) { bd = d; best = [door.cx, door.cz, "door"]; } }
  if (typeof fenceLinesNear === "function" && typeof fenceGateGrid !== "undefined") {
    for (const [ax, az, bx, bz] of fenceLinesNear(fenceGateGrid, x, z)) {
      const vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz;
      if (!(L2 > 0)) continue;
      // (Kept a walker's width in from each post: the middle of a narrow gate, the near part of a wide one.)
      const L = Math.sqrt(L2), inset = Math.min(L / 2, 0.45) / L, t = Math.max(inset, Math.min(1 - inset, ((x - ax) * vx + (z - az) * vz) / L2));
      const gx = ax + vx * t, gz = az + vz * t, d = Math.hypot(gx - x, gz - z);
      if (d < bd) { bd = d; best = [gx, gz, "gate"]; }
    }
  }
  return best;
}

const doorHint = document.createElement("div");
doorHint.id = "door-hint";
doorHint.style.cssText = "position:fixed;left:50%;bottom:72px;transform:translateX(-50%);"
  + "background:rgba(20,20,20,.78);color:#fff;font:13px/1.4 system-ui,sans-serif;padding:7px 12px;"
  + "border-radius:6px;pointer-events:none;max-width:min(92vw,520px);text-align:center;z-index:20";
doorHint.hidden = true;
document.body.appendChild(doorHint);

//: The most the rooms are brought down to meet a street door below the house's floor; a shop's, whose
//: door is drawn at the pavement whatever the hill behind it does (m).
const SHOP_LOWERED_MAX_M = 4.0;
const ROOMS_LOWERED_MAX_M = 1.6;
//: Messages over the view fade after this long; the same message is not shown again until
//: something else has been shown or the walker has moved on.
const HINT_SHOW_MS = 4000;
doorHint.style.transition = "opacity .6s";
let hintText = null, hintSince = 0;
function setHint(text) {
  if (!text) {
    doorHint.hidden = true;
    hintText = null;
    return;
  }
  const now = performance.now();
  if (text !== hintText) {
    hintText = text;
    hintSince = now;
    doorHint.textContent = text;
    doorHint.style.opacity = "1";
    doorHint.hidden = false;
  } else if (now - hintSince > HINT_SHOW_MS) {
    doorHint.style.opacity = "0";
  }
}

//: An open door's leaf that comes between the view and you, or that the view is all but inside of, is
//: not drawn from indoors: coming in at 2031 Chestnut the view stopped against the back of the open
//: door and the whole picture was black (2026-12-22). The view itself stays where it is: pulled in
//: past every leaf it would sit on your shoulder in each doorway.
const LEAF_CLEAR_M = 0.35;
const leafLens = new THREE.Vector3(), leafYou = new THREE.Vector3(), leafMatrix = new THREE.Matrix4(), leafBox = new THREE.Box3(), leafRay = new THREE.Ray(), leafHit = new THREE.Vector3();
function leafInView(leaf, angle) {
  if (!state.indoors || state.firstPerson || !(angle > 0.05)) return false;
  // (Not the one the walker has hold of: seen to shut -- unless the view is all but inside it.)
  const held = typeof passingDoor !== "undefined" && passingDoor?.leaf === leaf;
  if (Math.hypot(leaf.parent.position.x - camera.position.x, leaf.parent.position.z - camera.position.z) > 6 && leaf.parent.parent === doorGroup) return false;
  leaf.updateMatrix(); leafMatrix.copy(leaf.matrix);
  for (let p = leaf.parent; p && p !== root; p = p.parent) { p.updateMatrix(); leafMatrix.premultiply(p.matrix); }
  leafMatrix.invert();
  if (!leaf.userData.box) {
    leaf.userData.box = new THREE.Box3();
    const part = new THREE.Matrix4();
    leaf.traverse((o) => {
      if (!o.geometry) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      part.identity();
      for (let q = o; q && q !== leaf; q = q.parent) { q.updateMatrix(); part.premultiply(q.matrix); }
      leaf.userData.box.union(leafBox.copy(o.geometry.boundingBox).applyMatrix4(part));
    });
  }
  const box = leaf.userData.box;
  if (box.isEmpty()) return false;
  leafLens.copy(camera.position).applyMatrix4(leafMatrix);
  if (box.distanceToPoint(leafLens) < LEAF_CLEAR_M) return true;
  if (held) return false;
  leafYou.set(avatar.position.x, walkerFeetY() + 1.2, avatar.position.z).applyMatrix4(leafMatrix);
  leafRay.origin.copy(leafLens); leafRay.direction.copy(leafYou).sub(leafLens);
  const far = leafRay.direction.length(); if (far < 0.05) return false;
  leafRay.direction.divideScalar(far);
  return Boolean(leafRay.intersectBox(box, leafHit)) && leafHit.distanceTo(leafLens) < far;
}
//: (Only what this hid is shown again: a front with its own door keeps this one's leaf undrawn.)
function clearLeafFromView(leaf, angle) {
  const hide = leafInView(leaf, angle);
  if (hide === Boolean(leaf.userData.outOfView)) return;
  if (hide && !leaf.visible) return;
  leaf.userData.outOfView = hide; leaf.visible = !hide;
}

//: ``reach``: how far off it may be. Enter takes one from DOOR_WALK_M where the walker goes up to it on
//: their own feet; where it is only opened, an arm's length and a step (DOOR_REACH_M).
const DOOR_WALK_M = 3.5;
function nearestDoor(reach = DOOR_REACH_M) {
  const x = avatar.position.x, z = avatar.position.z;
  if(typeof occupiedTunnelAt === "function" && occupiedTunnelAt(x,z,walkerFeetY()))return null;
  const near = doorsNear(x, z, DOOR_DRAW_M).filter((d) => d.mesh)
    .map((d) => {
      const depth = d.stoopPlan?.depth || 0;
      return [Math.min(Math.hypot(d.cx - x, d.cz - z),
        Math.hypot(d.cx + d.nx * depth - x, d.cz + d.nz * depth - z)), d];
    }).filter(([distance]) => distance <= reach).sort((a, b) => a[0] - b[0]);
  return near.length ? near[0][1] : null;
}

//: The house the walker went into by Enter at its door: the one footprint it may stand in.
//: Walking in at an open door does the same (passDoorway); a click, a search or GPS does not. It is let go when the walker leaves the footprint or the rooms are taken down.
//: (var: read by the landing and wall checks, which the tests run on their own.)
var enteredEntry = null;
//: How far past the threshold -- or past the top of an inward stoop -- the walker is put down.
const ENTER_STEPS_M = [0.8, 0.55, 1.2, 1.6];

// Where Enter at this door puts the walker: just inside, clear of the partitions, on the floor.
function enterThroughDoor(door) {
  const entry = door.entry;
  if (!entry.interior) buildInterior(entry);
  if (!entry.interior) return null;
  const depth = door.stoopPlan?.depth || 0;
  for (const step of ENTER_STEPS_M) {
    const p = { x: door.cx + door.nx * (depth + step), z: door.cz + door.nz * (depth + step) };
    pushOutOfWalls(p, wallSegmentsNear(p.x, p.z));
    if (insideFootprint(entry, p.x, p.z) && !insideEntranceRecess(entry, p.x, p.z)) return p;
  }
  return null;
}

// Enter at a door: outside, it opens and the walker is put just inside; inside the house it went
// into, the walker steps back out and the door is closed behind. Returns where the walker goes,
// in this world's metres, or null when it stays (no rooms here: the door only swings).
//: ``wait``: the walker's own Enter at the door (operateNearestDoor) -- they go through once it
//: has swung open (enteringDoor). Other callers (the city taking you into a place it knows) are
//: answered at once, as before.
function toggleDoor(door, { wait = false } = {}) {
  const note = typeof noteDoor === "function" ? noteDoor : () => {};   // (the door's log, where this runs in the page)
  if (door.atGrade) return null;           // a street door onto a stair: shown, not walked through
  const x = avatar.position.x, z = avatar.position.z;
  if (enteredEntry === door.entry && insideFootprint(door.entry, x, z)) {
    enteredEntry = null;
    door.open = false;
    return { x: door.cx - door.nx * 1.2, z: door.cz - door.nz * 1.2, yaw: Math.atan2(door.nx, door.nz) };
  }
  const wasOpen = door.open;
  door.open = true; door.npcShut = null;
  // The door swings open first, and the rooms are built while it does: the walker goes through
  // when both are done (updateDoors, enteringDoor). Its rooms were there before you reached the
  // door, and every other house's with them.
  if (wait && typeof entryRoomsPossible === "function" && entryRoomsPossible(door.entry) && (!door.entry.interior || (door.angle ?? 0) < DOOR_ENTER_ANGLE)) {
    if (!door.entry.interior) buildInterior(door.entry);
    if (door.entry.interior || door.entry.generatedInteriorRef) { enteringDoor = { door, since: performance.now() }; note("enter: waiting for the door" + (door.entry.interior ? "" : " and the rooms")); return null; }
  }
  const inside = enterThroughDoor(door);
  if (!inside) {
    door.open = !wasOpen;
    note("enter: no way in (" + (door.entry.interior ? "no clear spot" : "no rooms") + ")");
    return null;
  }
  note("enter: at once");
  enteredEntry = door.entry;
  return { ...inside, yaw: Math.atan2(-door.nx, -door.nz) };
}

// Put the walker down at a door's threshold (see toggleDoor), facing through it.
function placeWalkerAtDoor(at) {
  avatar.position.set(at.x, AVATAR_STAND_Y + walkerGroundAt(at.x, at.z), at.z);
  state.target.copy(avatar.position);
  state.yaw = at.yaw;
  state.look = 0;
  GPS_LEASH.on = false;
  placeCamera();
}

function insideEntranceRecess(entry, x, z) {
  return (entry?.doors || []).some((d) => {
    if (!d.stoopPlan) return false;
    const dx = x - d.cx, dz = z - d.cz;
    const across = dx * d.ux + dz * d.uz, inward = dx * d.nx + dz * d.nz;
    return Math.abs(across) <= d.stoopPlan.width / 2 + 0.1
      && inward >= -0.1 && inward <= d.stoopPlan.depth + 0.1;
  });
}

// Leave walls and shut doors solid. A rendered recess in the front -- an entrance stair, or the
// alcove most houses' doors stand at the back of -- is outdoors: walkable, with body clearance at
// both sides and at its inner end. (An alcove was solid until 2026-12-22: the walker was stopped
// at the wall's face, an arm's length and a half short of the door drawn behind it.)
function stairRecessClear(entry,x,z){
  return (entry?.doors||[]).some(d=>{
    const p=d.stoopPlan;if(!p||!d.stoopSurface?.stairs||d.entry?.way?._hasDesignedFront)return false;
    const dx=x-d.cx,dz=z-d.cz,across=dx*d.ux+dz*d.uz,inward=dx*d.nx+dz*d.nz;
    return Math.abs(across)<=Math.max(.06,p.width/2-WALKER_RADIUS_M)
      && inward>=-WALKER_RADIUS_M-.05 && inward<=p.depth-WALKER_RADIUS_M;
  });
}
//: An open door is a way through the wall (docs/153). The walls either side of it always had the
//: gap (wallSegmentsNear); the building's footprint did not: the sweep (firstBuildingCollision),
//: the depth test (walkerFootprintBlocked) and the frame's own check (keepWalkerOutside) took the
//: whole outline for solid unless the house had been entered by Enter, and stopped the walker in
//: the open doorway at nothing you could see. A doorway is open to the body once its leaf has
//: swung past DOORWAY_CLEAR_RAD, and only where there are rooms behind it to stand in.
const DOORWAY_CLEAR_RAD = 0.95;
//: How far past the leaf's own line the strip runs, and before the wall's face (m); and how far
//: past the leaf the walker's middle is when they are in the house (passDoorway).
const DOORWAY_PAST_M = 1.0, DOORWAY_BEFORE_M = 0.4, DOORWAY_IN_M = 0.12;
//: (``drive``: a hand on the leaf, the walker going through with it: doorPassage. ``cityRoom``:
//: behind it the living city's own room for a shop, not one of the page's.)
function doorwayOpen(d) {
  return ((d.angle ?? 0) >= DOORWAY_CLEAR_RAD || (d.open && Number.isFinite(d.drive))) && !d.atGrade && Boolean(d.entry?.interior || d.cityRoom);
}
//: The open door of ``entry`` whose doorway (x, z) stands in, or null.
function openDoorwayAt(entry, x, z) {
  const doors = entry?.doors;
  if (!doors) return null;
  for (let i = 0; i < doors.length; i += 1) {
    const d = doors[i];
    if (!doorwayOpen(d)) continue;
    const dx = x - d.cx, dz = z - d.cz, across = dx * d.ux + dz * d.uz, inward = dx * d.nx + dz * d.nz;
    const depth = d.stoopPlan?.depth || 0;
    // (In a recess wider than its leaf the recess's width, to the leaf; at the leaf its own.)
    const half = (inward < depth - WALKER_RADIUS_M && d.stoopPlan?.width ? Math.max(d.width, d.stoopPlan.width) : d.width) / 2;
    if (Math.abs(across) <= half && inward >= -DOORWAY_BEFORE_M && inward <= depth + DOORWAY_PAST_M) return d;
  }
  return null;
}
//: The walker has stepped to (x, z), in this world's metres: through an open door, the house is
//: the one they are in, as it is by Enter -- the same frame, before anything puts them out.
//: Returns the door gone through, or null. (Asked by moveWalker; an attached region's own is
//: asked over its doors: kerbsideGuestApi.)
function passDoorway(x, z) {
  const near = footprintGrid.get(`${Math.floor(x / FOOTPRINT_CELL)}:${Math.floor(z / FOOTPRINT_CELL)}`);
  if (!near) return null;
  for (let i = 0; i < near.length; i += 1) {
    const entry = near[i];
    if (entry === enteredEntry) continue;
    const d = openDoorwayAt(entry, x, z);
    if (!d || (x - d.cx) * d.nx + (z - d.cz) * d.nz < (d.stoopPlan?.depth || 0) + DOORWAY_IN_M || !insideFootprint(entry, x, z)) continue;
    // (Behind a shop's door with no rooms of the page's, the living city has a room of its own.)
    if (entry.interior) { enteredEntry = entry; if (typeof noteDoor === "function") noteDoor("walked in at the open door"); }
    return d;
  }
  return null;
}
function walkableStairRecessAt(x,z){
  const guest=typeof guestUnder === "function" ? guestUnder(x,z) : null;
  if(guest?.ready&&guest.api.walkableStairRecessAt)return guest.api.walkableStairRecessAt(...hostToGuest(guest,x,z));
  const entries=footprintGrid.get(`${Math.floor(x/FOOTPRINT_CELL)}:${Math.floor(z/FOOTPRINT_CELL)}`)||[];
  return entries.some(e=>stairRecessClear(e,x,z)||(typeof openDoorwayAt === "function"&&openDoorwayAt(e,x,z)!==null));
}

//: The leaf of ``door`` put at its angle.
function hangLeaf(door) {
  if (door.leaf?.parent) door.leaf.parent.rotation.y = Math.atan2(-door.uz, door.ux) - door.inward * door.angle;
  if (door.entry.way._hasDesignedFront) swingFrontLeaf(door);
}
//: A designed shop front draws its own door (docs/storefront-renderer.mjs), in one with the rest of
//: the front: this door's leaf is not shown, and the drawn one never opened. Each front keeps which
//: of its vertices are which leaf (``userData.doorLeaves``), and those are turned where they are:
//: nothing more to draw, no material of its own. ``frontLeafOf``: the leaf of the drawn door that is
//: this one -- the one hung nearest this door's own hinge -- or null; asked again until there is one
//: (a front may be mounted after its door).
const FRONT_DOOR_NEAR_M = 2.5;
function frontLeafOf(door) {
  if (door.frontLeaf?.leaf.parts[0]?.[0].parent) return door.frontLeaf;   // (not one of a front since drawn afresh)
  const group = typeof storeExteriorDrawn !== "undefined" ? storeExteriorDrawn.get(door.entry.way) : null;
  let found = null, best = FRONT_DOOR_NEAR_M;
  for (const front of group?.children || []) for (const leaf of front.userData.doorLeaves || []) {
    if (leaf.out[0] * door.nx + leaf.out[1] * door.nz > -0.9) continue;
    const x = front.position.x + leaf.hinge[0], z = front.position.z + leaf.hinge[2];
    if (Math.abs((x - door.cx) * door.nx + (z - door.cz) * door.nz) > 1.5) continue;
    const middle = (x + leaf.along[0] * leaf.w / 2 - door.cx) * door.ux + (z + leaf.along[1] * leaf.w / 2 - door.cz) * door.uz;
    if (Math.abs(middle) < best - 0.01) { best = Math.abs(middle); found = { leaf, x, y: front.position.y + leaf.hinge[1], z, middle, angle: 0, rest: null }; }
  }
  return (door.frontLeaf = found);
}
function swingFrontLeaf(door) {
  const angle = door.angle > 0.004 ? door.angle : 0, F = angle || door.frontLeaf ? frontLeafOf(door) : null;
  if (!F || F.angle === angle) return;
  const { leaf } = F, [hx, , hz] = leaf.hinge, [ux, uz] = leaf.along, [ox, oz] = leaf.out;
  // What it was, kept from the first time it is opened: every place it takes is worked from that.
  F.rest ??= leaf.parts.map(([mesh, from, n]) => ({ from, n, span: { start: from * 3, count: n * 3 }, ...Object.fromEntries(["position", "normal"].map((k) =>
    [k, { at: mesh.geometry.attributes[k], was: mesh.geometry.attributes[k].array.slice(from * 3, (from + n) * 3) }])) }));
  F.angle = angle;
  // (A sliding door goes along the front, behind the glass beside it.)
  const c = leaf.sliding ? 1 : Math.cos(angle), k = leaf.sliding ? 0 : Math.sin(angle), slid = leaf.sliding ? Math.min(1, angle / 1.4) : 0;
  const along = -slid * (leaf.w - 0.1), back = -Math.min(1, slid * 6) * 0.07;
  for (const part of F.rest) for (let j = 0; j < 2; j += 1) {
    const { at, was } = j ? part.normal : part.position, to = at.array, bx = j ? 0 : hx, bz = j ? 0 : hz, da = j ? 0 : along, dn = j ? 0 : back;
    for (let i = 0, q = part.from * 3; i < was.length; i += 3, q += 3) {
      const x = was[i] - bx, z = was[i + 2] - bz, a = x * ux + z * uz, o = x * ox + z * oz, a1 = a * c + o * k + da, o1 = o * c - a * k + dn;
      to[q] = bx + a1 * ux + o1 * ox; to[q + 2] = bz + a1 * uz + o1 * oz;
    }
    at.updateRanges.push(part.span); at.needsUpdate = true;
  }
}
//: How near a shutting leaf may come to the walker (m): it stops against them, and a wall is not
//: closed on someone standing in the doorway.
const LEAF_STOPS_M = 0.3;
function leafMeetsWalker(door, angle, x, z) {
  if (door.frontLeaf?.leaf.sliding) return Math.hypot(door.cx - x, door.cz - z) < 0.7;
  const p = door.mesh.position, dx = x - p.x, dz = z - p.z, a = dx * door.ux + dz * door.uz, n = dx * door.nx + dz * door.nz;
  const c = Math.cos(angle), k = Math.sin(angle), t = Math.max(0, Math.min(door.width, a * c + n * k));
  return Math.hypot(a - c * t, n - k * t) < LEAF_STOPS_M;
}
//: The door being gone through on foot (docs/153): the living city's walk (city/through-door.mjs)
//: has the walker and says how far open the leaf is; this has the door. ``doorPassage`` is a door
//: near (x, z) -- of building ``id``, or whichever is nearest within ``reach`` -- as that walk takes
//: it, in this world's metres: the hinge, the way along the leaf and the way in, the handle, the
//: points to pass on the way up to it, and what may be asked of it. Null where there is none.
var passingDoor = null;
function doorPassage(id, x, z, reach) {
  const own = id === null || id === undefined ? null : footprintById.get(String(id))?.doors || [];
  let door = null, best = reach;
  const list = own || doorsNear(x, z, reach + 3);
  for (let i = 0; i < list.length; i += 1) {
    const d = list[i];
    if (own && !d.mesh) showDoor(d);
    if (!d.mesh || !d.leaf?.parent || d.atGrade) continue;
    const deep = d.stoopPlan?.depth || 0;
    const far = Math.min(Math.hypot(d.cx - x, d.cz - z), Math.hypot(d.cx + d.nx * deep - x, d.cz + d.nz * deep - z));
    if (far < best) { best = far; door = d; }
  }
  return door && passageOf(door, x, z);
}
function passageOf(door, x, z) {
  const entry = door.entry, hung = door.mesh.position, deep = Math.max(0, (hung.x - door.cx) * door.nx + (hung.z - door.cz) * door.nz);
  // The leaf there is to see: a designed front's own, where it stands in this doorway.
  const F = entry.way._hasDesignedFront && deep < 0.3 ? frontLeafOf(door) : null, own = F && Math.abs(F.middle) + F.leaf.w / 2 < door.width / 2 + 0.12;
  const p = own ? F : hung, w = own ? F.leaf.w : door.width, way = own ? Math.sign(F.leaf.along[0] * door.ux + F.leaf.along[1] * door.uz) || 1 : 1;
  const ux = door.ux * way, uz = door.uz * way;
  const a = (x - p.x) * ux + (z - p.z) * uz, inward = (x - p.x) * door.nx + (z - p.z) * door.nz;
  // The way up to it from the street: to the mouth of its recess, or to the foot of its steps.
  const before = [], S = door.frontStair, onStair = S && door.frontStairSurface?.(x, z) !== null;
  if (S && !onStair) {
    if (S.side) before.push(w / 2 + S.footSide * (S.landingLength / 2 + S.flightRun + 0.35), -S.width / 2, w / 2, -S.width / 2);
    else before.push(w / 2, -(S.run + 0.4));
  }
  const inHouse = insideFootprint(entry, x, z) && inward > 0, side = Math.abs(a - w / 2);
  // (Beside it, level with it or past it -- round a corner, along a front that stands forward: out to the pavement first.)
  if (!S && !inHouse && (inward > -0.5 ? side > w / 2 + 0.3 : (inward < -(deep + 0.95) || side > w / 2) && (deep > 0.3 || side > -inward))) before.push(w / 2, -(deep + 0.6));
  return {
    id: String(entry.way.osm_id), x: p.x, z: p.z, y: hung.y, ux, uz, nx: door.nx, nz: door.nz,
    w, r: own ? F.leaf.r : w - 0.09, handleY: own ? F.y + F.leaf.handle_y - hung.y : DOOR_HEIGHT_M / 2 - 0.02, sliding: Boolean(own && F.leaf.sliding), before, inside: inHouse, angle: door.angle || 0, drawn: door.leaf,
    //: Whether there will be somewhere to stand past it, and whether there is yet; asked for here.
    possible: () => entryRoomsPossible(entry), ready: () => Boolean(entry.interior || door.cityRoom),
    ask: () => { if (!entry.interior && entryRoomsPossible(entry)) buildInterior(entry); },
    begin: () => { passingDoor = door; door.npcShut = null; enteringDoor = null; },
    //: The leaf at ``angle``, the hand on it: this frame, not the next.
    drive: (angle) => { door.drive = door.angle = angle; door.open = angle > 0.02; hangLeaf(door); },   // (shut, it is a wall again: for the view too)
    //: The living city's own room is behind it (a shop with no rooms of the page's).
    cityRoom: (on) => { door.cityRoom = on; },
    //: Let go of: it stands open, or swings shut by itself.
    finish: (open) => { door.drive = null; door.open = open; door.cityRoom &&= open; if (passingDoor === door) passingDoor = null; noteDoor(open ? "walked: left open" : "walked: shut"); },
  };
}

//: The nearest gate opened or shut ({ said }), or the nearest front door opened and
//: the walker taken through it ({ at }, in this world's metres; see toggleDoor); null where there
//: is none near. An attached region answers for its own (toggleNearestDoor): it had only its
//: front doors, so in a detail window no garden gate ever opened.
//: ``walk``: the walker goes through a front door on its own feet (the living city's walk): the door
//: is handed back as { passage }, nothing about it changed yet.
function operateNearestDoor(walk = false) {
  const gate = nearestGate();
  const door = nearestDoor(walk === true ? DOOR_WALK_M : DOOR_REACH_M);
  const ax = avatar.position.x, az = avatar.position.z;
  if (gate && (!door || Math.hypot(gate.cx - ax, gate.cz - az) < Math.hypot(door.cx - ax, door.cz - az))) {
    gate.open = !gate.open;
    return { said: gate.open ? "Gate opened" : "Gate shut" };
  }
  if (!door) return null;
  // Nothing behind it to walk into, and no shop: it is locked. (It swung open on nothing, and
  // stood open with the wall still across it.)
  if (!door.entry.interior && !entryRoomsPossible(door.entry) && !commercialInterior(door.entry) && !door.open) return { said: "Locked: nobody is in" };
  // An hotel's or an office's: seen into, not gone into (docs/178-trade-rooms.md); the city says what can be had at the door.
  if (typeof cityGame === "function" && cityGame() && typeof livingCity !== "undefined" && livingCity?.shellBuilding?.(String(door.entry.way.osm_id))) return { shopIn: String(door.entry.way.osm_id) };
  // A shop's or restaurant's door: no house rooms behind it. In the game the shop is walked
  // into (the living city's room for it: enterOrLeave); elsewhere the door only swings.
  if (!entryRoomsPossible(door.entry) && commercialInterior(door.entry)) {
    if (typeof cityGame === "function" && cityGame()) return { shopIn: String(door.entry.way.osm_id) };
    door.open = !door.open; door.npcShut = null;
    return { said: door.open ? "Door opened: the shop's own rooms are not drawn yet" : "Door shut" };
  }
  if (walk === true) return { passage: passageOf(door, ax, az) };
  return { at: toggleDoor(door, { wait: true }) };
}
//: Whether the living city walks the walker through doors (not in the headset, whose walker is you).
function walksThroughDoors() { return !HEADSET && typeof livingCity !== "undefined" && Boolean(livingCity?.throughDoor) && !state.explore; }
//: The nearest door, gate or room door opened or shut, and the walker taken through a front door
//: (Enter; X in the headset). What happened, in a few words, or null where there is none near.
function enterOrLeave(walk = walksThroughDoors()) {
  const g = !hostWorldActive && activeGuest && activeGuest.ready ? activeGuest : null;
  let done = g ? g.api.toggleNearestDoor(walk) : operateNearestDoor(walk);
  if (!done) return null;
  if (done.passage) {
    if (livingCity.throughDoor(kbHostPassage(g, done.passage))) return done.passage.inside ? "Outside" : "Inside";
    done = g ? g.api.toggleNearestDoor() : operateNearestDoor();
    if (!done) return null;
  }
  // A shop's door, in the game: into the city's room for the shop there.
  if (done.shopIn) {
    if (typeof livingCity !== "undefined" && livingCity?.enterBuilding?.(done.shopIn)) return "Inside";
    return "Closed";
  }
  if (done.said) return done.said;
  // An attached region says where, in its own metres (mirrored when its sx is negative).
  if (done.at) placeWalkerAtDoor(g ? { x: g.ox + done.at.x * g.sx, z: g.oz + done.at.z, yaw: done.at.yaw * Math.sign(g.sx) } : done.at);
  return done.at ? (state.indoors ? "Inside" : "Outside") : "Door";
}
addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.repeat) return;
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
  if (e.target instanceof HTMLButtonElement) return;   // Enter on a focused button presses it
  // In the game, Enter is in and out first: your car, the bus at the stop, a shop's door, your
  // garage. On the map, your own garage (the living city's, docs/city/view.mjs enterKey).
  if (typeof livingCity !== "undefined" && livingCity?.enterKey?.({ map: !cityGame() })) { e.preventDefault(); return; }
  if (enterOrLeave()) e.preventDefault();
  // Nothing in reach to go in or out of: say so, rather than nothing at all (2026-11-28 audit).
  else if (cityGame() && typeof livingCity !== "undefined") livingCity?.notify?.("Enter: nothing here to go into, get on or open. Walk up to a door, a car, a bus or your bike.");
});

//: The light of the room the walker is in: one lamp, moved to the ceiling light of whichever
//: room that is and out when the walker is outdoors. One light that stays in the scene, not one
//: per house: adding or removing a light recompiles every material in view, and each house the
//: walker came near used to do both.
const INDOOR_LIGHT_CD = 9;
const indoorLight = new THREE.PointLight(0xffe7c4, 0, 9, 2);
indoorLight.name = "indoor-light";
scene.add(indoorLight);
function updateIndoorLight(entry, x, z) {
  let target = null;
  if (state.indoors && entry?.interior) {
    for (const room of entry.interior.rooms || []) {
      if (room.light && pointInRing(x, z, room.pts)) { target = room.light; break; }
    }
    if (!target && entry.interior.lights?.length) {
      target = entry.interior.lights.reduce((best, l) =>
        (!best || Math.hypot(l[0] - x, l[2] - z) < Math.hypot(best[0] - x, best[2] - z) ? l : best), null);
    }
  }
  indoorLight.intensity = target ? INDOOR_LIGHT_CD : 0;
  if (target) indoorLight.position.set(target[0], target[1] - 0.12, target[2]);
}

//: Points the terrain cut at the lowered house the walker is in or at the door of.
let indoorCutEntry = null;
function updateIndoorGroundCut(x, z) {
  // The house the walker is in; or, outside, the one whose walls are nearest. Measured by the
  // boxes round the footprints, as it was, the houses of a terrace on a lot turned off the grid
  // all stood at distance nought -- their boxes overlap -- and the first built won: inside one
  // house the hill was cut out of its neighbour, and stood up through the walker's own floor.
  // A city shop you are in (kbShopFloorCut) is the one, whatever else is near.
  if (shopFloorCut) { setIndoorCut(shopFloorCut.entry, shopFloorCut.floorY); return; }
  let best = null, bestD = 30;
  for (const entry of interiorsBuilt) {
    // (Every building with rooms, not only those brought down to their door: a shop's floor is
    // level at its door on a street that climbs, as real shops' are -- the storefront's base
    // takes up the slope outside, and inside the hill is held back by the wall. The pavement
    // came up over the floor of every shop on a hill, 2026-12-02.)
    if (!Number.isFinite(entry.floorY)) continue;
    const box = Math.hypot(Math.max(entry.minX - x, 0, x - entry.maxX), Math.max(entry.minZ - z, 0, z - entry.maxZ));
    if (box >= bestD) continue;
    let d = 0;
    if (!insideFootprint(entry, x, z)) {
      d = Infinity;
      const ring = entry.local;
      for (let i = 0; i + 1 < ring.length; i += 1) {
        d = Math.min(d, Math.sqrt(distanceToSegmentSquared(x, z, ring[i][0], ring[i][1], ring[i + 1][0], ring[i + 1][1])));
      }
      // Never level with the house one is in.
      d += 1e-3;
    }
    if (d < bestD) { best = entry; bestD = d; }
  }
  setIndoorCut(best, best ? best.floorY : null);
}
//: The cut set to ``entry``'s footprint above ``floorY`` (none: off). A footprint of more points
//: than the shader takes is thinned to them, evenly: a little of the hill left at a corner is
//: better than all of it across the floor.
function setIndoorCut(entry, floorY) {
  if (entry === indoorCutEntry && (!entry || indoorCut.floor.value === floorY)) return;
  indoorCutEntry = entry;
  let ring = entry ? entry.local.slice(0, -1) : [];
  if (!entry || ring.length < 3 || !Number.isFinite(floorY)) { indoorCut.count.value = 0; return; }
  if (ring.length > INDOOR_CUT_MAX) { const n = ring.length; ring = Array.from({ length: INDOOR_CUT_MAX }, (_, i) => ring[Math.floor(i * n / INDOOR_CUT_MAX)]); }
  ring.forEach(([px, pz], i) => indoorCut.ring.value[i].set(px, pz));
  indoorCut.count.value = ring.length;
  indoorCut.floor.value = floorY;
}
//: A city shop's own floor (module 30 floorCut): building ``id`` at ``y``, or none.
let shopFloorCut = null;
function kbShopFloorCut(id, y) {
  const entry = id !== null && id !== undefined && typeof footprintById !== "undefined" ? footprintById.get(String(id)) : null;
  shopFloorCut = entry && Number.isFinite(y) ? { entry, floorY: y } : null;
  if (shopFloorCut) setIndoorCut(entry, y); else { indoorCutEntry = undefined; }
  return Boolean(shopFloorCut);
}

//: Rooms are memory: a house's furnished rooms were built with its shell, for every house within
//: seventy metres of the walk, and almost none of them was ever looked into. Now no house has
//: rooms until you stop -- on foot, standing ``still_s`` -- and then only the ``most`` nearest
//: within ``near_m``; walk on and those further than ``drop_m`` are taken down again. The house
//: you go into has its rooms built as its door swings open (toggleDoor, enteringDoor), and the
//: one you are in keeps them.
//: Walking (on foot, not driving), the nearest ``walk_most`` houses ahead of the camera within
//: ``walk_near_m`` get their real rooms too, one every ``walk_every_ms``, so the rooms seen through
//: the windows going by are the house's own (2026-11-26).
const INTERIOR_ON_STOP = { still_s: 0.6, near_m: 40, most: 4, drop_m: 48, retry_ms: 5000, walk_near_m: 44, walk_most: 4, walk_every_ms: 900 };
const interiorCameraAhead = new THREE.Vector3();
const walkerStill = { x: NaN, z: NaN, since: 0 };
const interiorStats = { built_on_stop: 0, dropped: 0, entered: 0 };
//: The last few things that happened at doors (for kerbsideInteriorsOnStop().log): what, when (ms).
const doorLog = [];
function noteDoor(what) { doorLog.push([Math.round(performance.now()), what]); if (doorLog.length > 40) doorLog.shift(); }
//: How far a door has swung before the walker goes through it (rad), and the door being gone
//: through: {door, since} from Enter until it has opened and its rooms are there.
const DOOR_ENTER_ANGLE = 1.15;
let enteringDoor = null, doorEntryDone = null, enteredAt = -1e9;
const DOOR_ENTER_GRACE_MS = 400;
//: Where the walker now stands inside, once, after a door it went in at has opened (an attached
//: region's, in its own metres): asked each frame by the page (module 27).
function takeDoorEntry() { const at = doorEntryDone; doorEntryDone = null; return at; }
//: Whether ``entry``'s rooms are wanted whatever the walker is doing: they are in it, or going in.
function interiorHeld(entry) {
  return entry === enteredEntry || entry === enteringDoor?.door.entry || entry === passingDoor?.entry || Boolean(entry.capturingEditorBaseline)
    || insideFootprint(entry, avatar.position.x, avatar.position.z);
}
function interiorsOnStop(x, z) {
  const nowMs = performance.now();
  if (!(Math.hypot(x - walkerStill.x, z - walkerStill.z) < 0.04)) { walkerStill.x = x; walkerStill.z = z; walkerStill.since = nowMs; }
  const driving = typeof livingCity !== "undefined" && Boolean(livingCity?.driving);
  const still = !driving && nowMs - walkerStill.since > INTERIOR_ON_STOP.still_s * 1000;
  const off = (entry) => Math.hypot(Math.max(entry.minX - x, 0, x - entry.maxX), Math.max(entry.minZ - z, 0, z - entry.maxZ));
  // Walking on: the rooms left behind are taken down -- out of sight only (rooms vanishing behind
  // a window being looked through is a pop), or far past the drop.
  if (!still) for (const entry of [...interiorsBuilt]) {
    if (interiorHeld(entry) || off(entry) <= INTERIOR_ON_STOP.drop_m) continue;
    if (off(entry) < INTERIOR_ON_STOP.drop_m * 1.6 && typeof entryUnseen === "function" && !entryUnseen(entry)) continue;
    removeInterior(entry); interiorStats.dropped += 1;
  }
  // Stopped: the nearest few houses' rooms, one a frame. Walking: the nearest one or two ahead,
  // now and then.
  const walking = !still && !driving && nowMs - (walkerStill.walkBuiltAt || -1e9) > INTERIOR_ON_STOP.walk_every_ms;
  if ((still || walking) && INTERIORS && typeof homeShells !== "undefined") {
    const near = still ? INTERIOR_ON_STOP.near_m : INTERIOR_ON_STOP.walk_near_m;
    let have = 0, best = null, bestD = near;
    for (const entry of interiorsBuilt) if (off(entry) <= near) have += 1;
    camera.getWorldDirection(interiorCameraAhead);
    // A house's rooms come in place of its plain rooms only where that is not seen: out of view,
    // or far enough that the glass shows the sky more than the room (SWAP_SEEN_FAR_M.rooms). So
    // they are built ahead, while still far, and round about, while looked away from.
    const ahead = (entry) => (typeof entryUnseen === "function" && entryUnseen(entry))
      || off(entry) > SWAP_SEEN_FAR_M.rooms || interiorHeld(entry);
    if (have < (still ? INTERIOR_ON_STOP.most : INTERIOR_ON_STOP.walk_most)) for (const entry of homeShells) {
      if (entry.interior || nowMs - (entry.interiorAskedAt || -1e9) < INTERIOR_ON_STOP.retry_ms) continue;
      const d = off(entry);
      if (d < bestD && ahead(entry) && entryRoomsPossible(entry)) { bestD = d; best = entry; }
    }
    if (best) {
      best.interiorAskedAt = nowMs; buildInterior(best);
      if (still) interiorStats.built_on_stop += 1;
      else { interiorStats.built_walking = (interiorStats.built_walking || 0) + 1; walkerStill.walkBuiltAt = nowMs; }
    }
  }
  return still;
}
function interiorsOnStopReport() { return { ...interiorStats, built: interiorsBuilt.size, still_ms: Math.round(performance.now() - walkerStill.since), entering: Boolean(enteringDoor), entered: enteredEntry?.way?.osm_id ?? null, log: doorLog.slice() }; }
window.kerbsideInteriorsOnStop = interiorsOnStopReport;

function updateDoors(dt) {
  // This page's own region let go for another: the doors are the attached region's (guestFrame).
  if (!hostWorldActive) return;
  const x = avatar.position.x, z = avatar.position.z;
  // Out of the house it went into (or its rooms gone), the walker is held outside again.
  // (Not in the moments after going through a door that had to open first: the walker is put
  // inside by the page that holds them, a frame or two after this region says where.)
  if (enteredEntry && performance.now() - enteredAt > DOOR_ENTER_GRACE_MS && (!enteredEntry.interior || !insideFootprint(enteredEntry, x, z))) { noteDoor(enteredEntry.interior ? "left: outside the footprint" : "left: rooms gone"); enteredEntry = null; }
  // (After that check, not before it: gone through this frame, the walker is put inside after
  // this function, and the check a line up would take the house back from them at once.)
  // Going in at a door (toggleDoor): through it once it has swung open and its rooms are there.
  if (enteringDoor) {
    const { door, since } = enteringDoor;
    if (door.entry.interior && (door.angle ?? 0) >= DOOR_ENTER_ANGLE) {
      enteringDoor = null;
      const inside = enterThroughDoor(door);
      if (inside) {
        enteredEntry = door.entry; enteredAt = performance.now(); interiorStats.entered += 1; noteDoor("enter: through the open door");
        const at = { ...inside, yaw: Math.atan2(-door.nx, -door.nz) };
        // (An attached region hands it to the page that holds the walker: takeDoorEntry.)
        if (ATTACH) doorEntryDone = at; else placeWalkerAtDoor(at);
      }
    } else if (performance.now() - since > 8000 || Math.hypot(door.cx - x, door.cz - z) > DOOR_REACH_M * 2) { noteDoor("enter: given up"); enteringDoor = null; }
  }
  for (const door of doorsNear(x, z, DOOR_DRAW_M)) showDoor(door);
  for (const door of [...doorsShown]) {
    if (Math.hypot(door.cx - x, door.cz - z) > DOOR_DRAW_M * 1.2 && !door.open) hideDoor(door);
  }
  pumpHomeDecals();
  pumpFrontPlanters();
  if (typeof pumpHouseFoundations === "function") pumpHouseFoundations();
  updateHomeShells(x, z);
  if (typeof updatePaintedFrames === "function") updatePaintedFrames(x, z);
  updateShellGlass();
  for (const door of doorsShown) {
    // A door whose leaf was taken off its hinge (a window let go beside this one empties its
    // parts a few a frame, and a part it held can be one drawn here): out of the shown set, not a
    // frame that throws -- the page stopped with "could not finish loading" after City mode's
    // window had moved ten times (2026-12-13).
    if (!door.leaf?.parent) { doorsShown.delete(door); continue; }
    const target = door.open ? Math.PI / 2 * 0.95 : 0;
    // (A hand on it has it: doorPassage's drive. Shutting, it stops against someone in its way.)
    if (!Number.isFinite(door.drive)) {
      const next = door.angle + Math.sign(target - door.angle) * Math.min(Math.abs(target - door.angle), dt * 3.5);
      if (next > door.angle || !(door.angle > 0.05) || !leafMeetsWalker(door, next, x, z)) door.angle = next;
    }
    hangLeaf(door);
    clearLeafFromView(door.leaf, door.angle);
    // (A door seated in its shell's opening shows the house's own rooms through it, not a plane.)
    door.opening.visible = door.angle > 0.05 && !door.entry.interior && !door.seated;
    // A recessed entry is open to the street whether or not its door is: its stair and landing
    // show through the facade always; a flat doorway only once its door stands open.
    door.portal.visible = !door.entry.homeShell
      && (Boolean(door.stoopPlan) || (door.angle > 0.05 && Boolean(door.entry.interior)))
      && !insideFootprint(door.entry, camera.position.x, camera.position.z);
    // The recess's walls, unless the house's shell stands them in its own plaster.
    // (Nor behind a designed shop front: its door stands in the facade, where the front's plan has
    // it, and these pale returns stood behind its glass at the door system's own point, a little
    // off it -- the owner, 2026-12-13: "white lines seemingly as a door draw point but slightly
    // misaligned to it ... only the actual rendered door".)
    if (door.recessWalls) door.recessWalls.visible = !door.entry.homeShell && !door.entry.way?._hasDesignedFront;
  }
  const door = nearestDoor(!HEADSET && typeof cityGame === "function" && cityGame() ? DOOR_WALK_M : DOOR_REACH_M);
  // At a door whose rooms are a file: the file is asked for now (not the rooms).
  if (door?.entry.generatedInteriorRef && !door.entry.interior && !door.entry.generatedInteriorFailed && !door.entry.emptyMarinaShell && typeof generatedInteriorSource === "function") {
    generatedInteriorSource(door.entry.generatedInteriorRef).catch(() => {});
    if (typeof generatedInteriorModules !== "undefined" && !generatedInteriorModules) {
      const base = door.entry.generatedInteriorRef.base;
      generatedInteriorModules = Promise.all([import(new URL("renderer.mjs", base).href), import(new URL("kerbside-adapter.mjs", base).href)]);
    }
  }
  const inPassage=occupiedTunnelAt(x,z,walkerFeetY()) || approachPassageAt(x,z,walkerFeetY());
  const inside = inPassage ? null : buildingAt(x, z);
  const insideEntry = inside && footprintById.get(String(inside.osm_id));
  const insideId = inside && !insideEntranceRecess(insideEntry, x, z) ? String(inside.osm_id) : null;
  // A walker already inside (arrived by search, or a saved position) gets the rooms too.
  if (inside && INTERIORS) {
    const entry = footprintById.get(String(inside.osm_id));
    if (entry && !entry.interior) buildInterior(entry);
  }
  // Inside a house the view stays behind the walker, kept inside the room by its walls, the
  // owner's Spawn way (indoorCamera, module 21, 2026-12-21); the house keeps its roof and its
  // walls. A view put in the walker's eyes before (an old saved state) is given back on leaving.
  if (!insideId && state.autoFirstPerson) setFirstPerson(false);
  state.indoors = Boolean(insideId && insideEntry?.interior);
  swingGates(dt);
  const gateNear = nearestGate();
  if (gateNear && (!door || Math.hypot(gateNear.cx - x, gateNear.cz - z) < Math.hypot(door.cx - x, door.cz - z))) {
    setHint(`Enter — ${gateNear.open ? "close" : "open"} the gate`);
  } else if (door) {
    setHint(door.atGrade ? "No house interior"
      : enteredEntry === door.entry && insideFootprint(door.entry, x, z) ? "Enter — go out"
      : entryRoomsPossible(door.entry) ? (door.entry.interior || !door.entry.generatedInteriorRef ? "Enter — go in" : "Enter — go in (its rooms are on their way)")
      : commercialInterior(door.entry) && typeof cityGame === "function" && cityGame() ? "Enter — go into the shop"
      : `Enter — ${door.open ? "close" : "open"} the door`);
  } else if (inside && footprintById.get(String(inside.osm_id))?.interior) {
    setHint("Inside — rooms laid out from a generic plan fitted to this house");
  } else {
    setHint(null);
  }
  updateIndoorGroundCut(x, z);
  updateIndoorLight(insideEntry, x, z);
  if (modelWaiters.length) releaseNearModels();
  // Interiors nobody is near are taken down again.
  for (const entry of interiorsBuilt) {
    const cx = (entry.minX + entry.maxX) / 2, cz = (entry.minZ + entry.maxZ) / 2;
    if (Math.hypot(cx - x, cz - z) > INTERIOR_KEEP_M + Math.hypot(entry.maxX - entry.minX, entry.maxZ - entry.minZ) / 2) removeInterior(entry);
  }
  // And only the nearest few are built at all, once you stand still (interiorsOnStop).
  interiorsOnStop(x, z);
  // Built within INTERIOR_KEEP_M so a step inside is instant, but drawn only from a few metres
  // off: from the street the rooms are behind dark glass, and eight houses' rooms were a
  // quarter of every frame's draws.
  // (Shown and hidden only out of sight, or far enough off: rooms coming in behind the glass as you
  // walked up to 24 m were a pop -- 2026-12-04. Until they are shown the plain rooms stand.)
  const ex = camera.position.x, ez = camera.position.z;
  for (const entry of interiorsBuilt) {
    if (!entry.interior?.group) continue;
    const dx = Math.max(entry.minX - ex, 0, ex - entry.maxX), dz = Math.max(entry.minZ - ez, 0, ez - entry.maxZ);
    const d = Math.hypot(dx, dz), shown = entry.interior.group.visible, held = interiorHeld(entry);
    const free = held || d > SWAP_SEEN_FAR_M.rooms || (typeof entryUnseen === "function" && entryUnseen(entry));
    if (!shown && (held || (d < INTERIOR_DRAW_M && free))) entry.interior.group.visible = true;
    else if (shown && !held && d > INTERIOR_DRAW_M + 8 && free) entry.interior.group.visible = false;
    if (entry.homeShell?.plain) entry.homeShell.plain.visible = !entry.interior.group.visible;
  }
}

