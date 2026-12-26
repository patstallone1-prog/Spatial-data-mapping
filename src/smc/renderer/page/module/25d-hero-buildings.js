// ---- hero buildings: the city's own landmarks, modelled ------------------------------------------
//
// The owner, 2026-12-23: "convert the files in spawn for hero buildings ... into an unreal readable
// format then put in the buildings to kerbside check for integration errors and you can use a mix of
// textures to make sure it looks clean and can edit to align it with kerbsides drawn streets."
//
// docs/heroes.json (tools/spawn-kit/place_heroes.py) says where each stands: on the footprint the
// city's map has for it, moved off the pavement where the model stood out over it. The houses it
// takes the place of never reach the page (module 00, takeHeroPlaces), so none of their doors,
// windows, garages or rooms are left inside it, and its outline stands in the footprint index
// (module 08) as they would have: solid to the walker, clear of trees and lawns.
//
// A hero's model carries its shape and its own colours and no picture. Each finish is laid with the
// page's own photographs (NEAR_SURFACE) and scanned walls and roofs (WALL_RELIEF), so its brick is
// the brick of the street it stands in, and the Unreal export carries it as it does every wall. Its
// glass is the page's glass (realGlass), and what is seen through it is there: a recess, and a drape
// or a shade in some (tools/spawn-kit/panes.mjs). A pane that lies on a wall, and every pane far
// off, is a dark sheet (``pane``).
const heroRelief = (pattern, shade, normal, ao = 0.4) => ({ pattern, photo: true, shade, normal, ao, mortar: 0, grain: 0, up: 0, breakup: 0.6 });
const HERO_FINISHES = Object.freeze({
  brick: { near: "brick", rough: 0.9, relief: heroRelief("ph-brick-red", 0.8, 1, 0.5) }, clay: { near: "stucco", rough: 0.85 },
  rooftile: { near: "stucco", rough: 0.85, relief: heroRelief("ph-roof-clay", 0.75, 1, 0.6) },
  shingle: { near: "stucco", rough: 0.88, relief: heroRelief("ph-roof-slate", 0.75, 1, 0.5) },
  roofing: { near: "roof-gravel", rough: 0.97 }, gravel: { near: "trail", rough: 1 },
  ashlar: { near: "concrete", rough: 0.82, relief: heroRelief("ph-stone-ashlar", 0.3, 0.55, 0.35) },
  marble: { near: "stucco", rough: 0.5 }, rubble: { near: "stone", rough: 0.92 },
  stone: { near: "concrete", rough: 0.85, relief: heroRelief("ph-concrete-cast", 0.45, 0.8, 0.3) },
  concrete: { near: "concrete", rough: 0.92, relief: heroRelief("ph-concrete-cast", 0.7, 1, 0.4) },
  stucco: { near: "stucco", rough: 0.92, relief: heroRelief("ph-stucco-float", 0.6, 1, 0.3) },
  wood: { near: "wood", rough: 0.78 }, paint: { near: "painted-wood", rough: 0.6 },
  metal: { near: "metal", rough: 0.45, metal: 0.45 }, leaf: { rough: 0.8 }, lawn: { near: "lawn", rough: 1 },
  soil: { near: "soil", rough: 1 }, plain: { rough: 0.6 }, dark: { rough: 1 }, water: { rough: 0.06 },
  glass: { glass: true, rough: 0.05 }, pane: { rough: 0.06, metal: 0.1 }, stained: { rough: 0.18 },
  room: { rough: 1 }, cloth: { rough: 0.95 }, lamp: { rough: 0.35, glow: 0xffe2b0 },
});
//: The model near is drawn (and first fetched) within ``near_m`` of its outline, its plain one
//: beyond; ``slack_m`` keeps a walker on the line from swapping them back and forth.
const HERO_DRAW = Object.freeze({ near_m: 170, slack_m: 25, look_ms: 350 });
const heroStats = { listed: HERO_BUILDINGS.length, standing: 0, far: 0, near: 0, missing: 0, draped_off_road: 0 };
const heroesStanding = [];
const heroMaterials = new Map();
function heroMaterial(finish) {
  if (!heroMaterials.has(finish)) {
    const f = HERO_FINISHES[finish] || HERO_FINISHES.plain;
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: f.rough, metalness: f.metal || 0, side: THREE.DoubleSide });
    if (f.near) material.userData.nearSurface = f.near;
    if (f.relief) material.userData.wallRelief = f.relief;
    if (f.glass) realGlass(material);
    if (f.glow) { material.emissive.setHex(f.glow); material.emissiveIntensity = 0.35; }
    material.name = `hero:${finish}`;
    heroMaterials.set(finish, material);
  }
  return heroMaterials.get(finish);
}
//: A hero's lawns grow the page's own grass (module 18 grassSampleAt; the Unreal export's sods, by the
//: surface ``yard``): the ground of each, in the world, once its near model stands.
// (``var``: the first grass is laid, and asks, before this line is reached.)
var heroLawns = [];
function heroLawnAt(x, z) {
  for (const lawn of heroLawns || []) if (lawn.group.visible && x >= lawn.box.min.x && x <= lawn.box.max.x && z >= lawn.box.min.z && z <= lawn.box.max.z) { const y = lawn.at(x, z); if (y !== null) return y; }
  return null;
}
function growHeroLawn(mesh, group) {
  if (typeof grassLibrary === "undefined" || !grassLibrary?.triangleGroundSampler) return;
  const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrix); geometry.computeBoundingBox();
  heroLawns.push({ group, box: geometry.boundingBox, at: grassLibrary.triangleGroundSampler([{ geometry }]) });
}
//: How high a hero's floor stands: the page's own ground before its front, or the street's level
//: where its front is lower than its street (the Maritime Museum's is on the beach).
function heroFloorY(hero) {
  if (Number.isFinite(hero.floor_y)) return hero.floor_y;   // (reckoned before the hill was let down)
  if (Number.isFinite(hero.level_y)) return hero.level_y;
  const [x, y] = xy(...hero.front);
  return groundLiftAt(x, -y) + (hero.over_m || 0);
}
//: On a pier shed's own paved deck (``deck``: its outline in the model's frame): no lawn there.
function onHeroDeck(x, z) {
  for (const hero of HERO_BUILDINGS) {
    if (!hero.deck) continue;
    const [hx, hy] = xy(...hero.at), a = hero.turn * Math.PI / 180, dx = x - hx, dz = z + hy;
    const u = dx * Math.cos(a) + dz * Math.sin(a), v = -dx * Math.sin(a) + dz * Math.cos(a);
    if (u > hero.deck[0] && u < hero.deck[2] && v > hero.deck[1] && v < hero.deck[3]) return true;
  }
  return false;
}
//: Lombard's beds are laid on the hill the page draws: every corner let down onto it, and no
//: triangle of them on the carriageway as it is drawn here.
function heroDraped(mesh, frame) {
  const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone(), p = g.getAttribute("position"), n = p.count;
  const at = new Float32Array(n * 3), keep = [], v = new THREE.Vector3(), full = frame.clone().multiply(mesh.matrixWorld);
  for (let i = 0; i < n; i += 1) { v.fromBufferAttribute(p, i).applyMatrix4(full); at[i * 3] = v.x; at[i * 3 + 1] = v.y + groundLiftAt(v.x, v.z); at[i * 3 + 2] = v.z; }
  for (let t = 0; t + 2 < n; t += 3) {
    const x = (at[t * 3] + at[t * 3 + 3] + at[t * 3 + 6]) / 3, z = (at[t * 3 + 2] + at[t * 3 + 5] + at[t * 3 + 8]) / 3;
    if (insideCarriageway(x, z, 0)) heroStats.draped_off_road += 1; else keep.push(t, t + 1, t + 2);
  }
  g.setAttribute("position", new THREE.BufferAttribute(at, 3));
  g.setIndex(keep); g.computeVertexNormals();
  return g;
}
//: A model has one floor and stands on a hill: down the slope its walls ended in the air. Each wall that ends near the floor
//: with nothing of the model under it goes on down into the ground, in its own finish and colour. ``parts``: [{finish, at:
//: corners as x, y, z in the world, three to a triangle, tint: their colours or null}]; the same come back, only the new.
//: ``beside``: cells about a foot in which a wall of the model that goes lower makes it no foot (a model made for a whole hill,
//: Ghirardelli Square: the stone trim of its roofs, a hand out from the wall, ran down over the shop fronts).
const HERO_FEET = Object.freeze({ cell_m: 0.5, above_floor_m: 1, gap_m: 0.08, into_m: 0.3, step_m: 2, most_m: 14 });
const HERO_FEET_OF = new Set(["brick", "clay", "stucco", "stone", "concrete", "ashlar", "marble", "rubble", "wood", "paint", "plain", "shingle"]);
function heroFeet(parts, floor, groundAt, beside = 0) {
  const F = HERO_FEET, low = new Map(), cell = (x, z) => `${Math.round(x / F.cell_m)},${Math.round(z / F.cell_m)}`;
  const seen = (x, y, z) => { const k = cell(x, z); if (!(low.get(k) <= y)) low.set(k, y); };
  for (const { at } of parts) for (let t = 0; t + 8 < at.length; t += 9) for (let k = 0; k < 3; k += 1) {
    const a = t + k * 3, b = t + ((k + 1) % 3) * 3;
    seen(at[a], at[a + 1], at[a + 2]); seen((at[a] + at[b]) / 2, (at[a + 1] + at[b + 1]) / 2, (at[a + 2] + at[b + 2]) / 2);
  }
  const made = [];
  for (const { finish, at, tint } of parts) {
    if (!HERO_FEET_OF.has(finish)) continue;
    const out = [], colours = [], done = new Set();
    for (let t = 0; t + 8 < at.length; t += 9) for (let k = 0; k < 3; k += 1) {
      const a = t + k * 3, b = t + ((k + 1) % 3) * 3, c = t + ((k + 2) % 3) * 3;
      const ax = at[a], ay = at[a + 1], az = at[a + 2], bx = at[b], by = at[b + 1], bz = at[b + 2], run = Math.hypot(bx - ax, bz - az);
      if (run < 0.05 || Math.abs(ay - by) > 0.03 || at[c + 1] < ay + 0.15 || ay > floor + F.above_floor_m) continue;
      // (Upright: its third corner stands over the line of the other two.)
      if (Math.abs((at[c] - ax) * (bz - az) - (at[c + 2] - az) * (bx - ax)) / run > 0.2 * (at[c + 1] - ay)) continue;
      if ((low.get(cell((ax + bx) / 2, (az + bz) / 2)) ?? Infinity) < ay - 0.1) continue;
      let lower = false;
      for (let u = -beside; u <= beside && !lower; u += 1) for (let v = -beside; v <= beside && !lower; v += 1) lower = (low.get(cell((ax + bx) / 2 + u * F.cell_m, (az + bz) / 2 + v * F.cell_m)) ?? Infinity) < ay - 0.5;
      if (lower) continue;
      const key = [ax, az, bx, bz].map((v) => v.toFixed(2)).join(), back = [bx, bz, ax, az].map((v) => v.toFixed(2)).join();
      if (done.has(key) || done.has(back)) continue;
      const n = Math.max(1, Math.ceil(run / F.step_m)), feet = [];
      for (let i = 0; i <= n; i += 1) { const u = i / n, x = ax + (bx - ax) * u, z = az + (bz - az) * u; feet.push([x, z, groundAt(x, z)]); }
      if (!feet.some((p) => ay - p[2] > F.gap_m)) continue;
      done.add(key);
      for (let i = 0; i < n; i += 1) {
        const [x0, z0, g0] = feet[i], [x1, z1, g1] = feet[i + 1];
        const y0 = Math.max(ay - F.most_m, Math.min(ay, g0 - F.into_m)), y1 = Math.max(ay - F.most_m, Math.min(ay, g1 - F.into_m));
        out.push(x0, ay, z0, x0, y0, z0, x1, y1, z1, x0, ay, z0, x1, y1, z1, x1, ay, z1);
        if (tint) for (let q = 0; q < 6; q += 1) colours.push(tint[a], tint[a + 1], tint[a + 2]);
      }
    }
    if (out.length) made.push({ finish, at: out, tint: tint ? colours : null });
  }
  return made;
}
//: Those walls as meshes, for one model stood in the world (a draped one, and a shed on piles in the bay, have none).
function heroFootMeshes(hero, group) {
  const parts = [], v = new THREE.Vector3();
  for (const mesh of group.children) {
    const p = mesh.geometry.getAttribute("position"), c = mesh.geometry.getAttribute("color"), ix = mesh.geometry.index, n = ix ? ix.count : p.count;
    const at = new Float32Array(n * 3), tint = c ? new Float32Array(n * 3) : null;
    for (let i = 0; i < n; i += 1) {
      const j = ix ? ix.getX(i) : i;
      v.fromBufferAttribute(p, j).applyMatrix4(mesh.matrix); at[i * 3] = v.x; at[i * 3 + 1] = v.y; at[i * 3 + 2] = v.z;
      if (tint) { tint[i * 3] = c.getX(j); tint[i * 3 + 1] = c.getY(j); tint[i * 3 + 2] = c.getZ(j); }
    }
    parts.push({ finish: mesh.userData.finish, at, tint });
  }
  return [...(hero.fill ? heroFill(hero.fill, heroFloorY(hero), groundLiftAt) : []), ...heroFeet(parts, heroFloorY(hero), groundLiftAt, hero.terraced ? 2 : 0)].map(({ finish, at, tint }) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
    if (tint) g.setAttribute("color", new THREE.Float32BufferAttribute(tint, 3));
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, heroMaterial(finish));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData = { surface: `hero:${finish}`, hero: hero.id, liftedOntoGround: true, noSolid: true, basis: "modelled", finish };
    return mesh;
  });
}
//: What a terraced hero leaves open between its floors, paved, with a wall under each level's edge (``fill``, reckoned by
//: tools/spawn-kit/hero_terraces.mjs): [{finish, at, tint}], corners in the world as heroFeet has them.
const HERO_FILL_INTO = 0.4;
function heroFill(fill, floor, groundAt) {
  const C = fill.cell, made = new Map(), of = (n) => { const [finish, ...rgb] = fill.looks[n]; return { part: made.get(finish) || made.set(finish, { finish, at: [], tint: [] }).get(finish), rgb }; };
  const quad = ({ part, rgb }, a, b, c, d) => { part.at.push(...a, ...b, ...c, ...a, ...c, ...d); for (let k = 0; k < 6; k += 1) part.tint.push(...rgb); };
  for (const [i, j, w, d, cm, n] of fill.pave) {
    const x0 = (i - 0.5) * C, z0 = (j - 0.5) * C, x1 = x0 + w * C, z1 = z0 + d * C, y = floor + cm / 100;
    quad(of(n), [x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0]);
  }
  for (const [i, j, long, along, top, foot, n] of fill.walls) {
    const x0 = (i - 0.5) * C, z0 = (j - 0.5) * C, y = floor + top / 100, steps = foot === null ? Math.max(1, Math.ceil(long * C / 2)) : 1;
    for (let s = 0; s < steps; s += 1) {
      const a = long * C * s / steps, b = long * C * (s + 1) / steps, p = along ? [x0, z0 + a] : [x0 + a, z0], q = along ? [x0, z0 + b] : [x0 + b, z0];
      const low = ([x, z]) => (foot === null ? Math.min(y, groundAt(x, z) - HERO_FILL_INTO) : floor + foot / 100);
      if (y - Math.min(low(p), low(q)) > 0.01) quad(of(n), [p[0], y, p[1]], [p[0], low(p), p[1]], [q[0], low(q), q[1]], [q[0], y, q[1]]);
    }
  }
  return [...made.values()];
}
//: One model of a hero, stood where it goes: a group of a mesh a finish, or null.
function heroGroup(hero, model) {
  return streetModelFile(`heroes/${model}`).then((gltf) => {
    if (!gltf) return null;
    gltf.scene.updateMatrixWorld(true);
    const [x, y] = xy(...hero.at), group = new THREE.Group(), frame = new THREE.Matrix4();
    // (Turned clockwise as a bird sees it; at 0 its front looks south, down the page's +z.)
    frame.compose(new THREE.Vector3(x, hero.drape ? 0 : heroFloorY(hero), -y), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -hero.turn * Math.PI / 180), new THREE.Vector3(1, 1, 1));
    gltf.scene.traverse((node) => {
      if (!node.isMesh) return;
      const finish = String(node.material?.name || "").replace(/^hero:/, ""), draped = hero.drape;
      const mesh = new THREE.Mesh(draped ? heroDraped(node, frame) : node.geometry, heroMaterial(HERO_FINISHES[finish] ? finish : "plain"));
      if (!draped) { mesh.matrixAutoUpdate = false; mesh.matrix.multiplyMatrices(frame, node.matrixWorld); mesh.matrixWorldNeedsUpdate = true; }
      mesh.castShadow = !["glass", "room", "cloth"].includes(finish); mesh.receiveShadow = true;
      const lawn = finish === "lawn" && !model.endsWith("-far");
      if (lawn && !draped) growHeroLawn(mesh, group);
      mesh.userData = { surface: lawn ? "yard" : `hero:${finish}`, hero: hero.id, liftedOntoGround: true, noSolid: true, basis: "modelled", finish };
      group.add(mesh);
    });
    if (!hero.drape && !hero.deck) for (const mesh of heroFootMeshes(hero, group)) { group.add(mesh); heroStats.feet = (heroStats.feet || 0) + 1; }
    group.name = `hero:${model}`;
    return group;
  });
}
function heroGap(entry, x, z) {
  return Math.max(0, Math.hypot(Math.max(entry.minX - x, 0, x - entry.maxX), Math.max(entry.minZ - z, 0, z - entry.maxZ)));
}
async function standHeroNear(entry) {
  entry.near ??= heroGroup(entry.hero, entry.hero.id).then((group) => {
    if (group) { group.visible = false; groups.mapped3d.add(group); entry.nearGroup = group; heroStats.near += 1; if (typeof grassStrands !== "undefined") grassStrands?.invalidate?.(); } else heroStats.missing += 1;
    return group;
  });
  return entry.near;
}
function lookAtHeroes() {
  // (The headset keeps the plain models: their houses are gone from its world too.)
  if (!heroesStanding.length || typeof camera === "undefined" || (typeof HEADSET !== "undefined" && HEADSET)) return;
  const at = groups.mapped3d.worldToLocal(camera.getWorldPosition(new THREE.Vector3()));
  for (const entry of heroesStanding) {
    const gap = heroGap(entry, at.x, at.z), near = gap < HERO_DRAW.near_m + (entry.shown ? HERO_DRAW.slack_m : 0);
    if (near) standHeroNear(entry);
    entry.shown = near && Boolean(entry.nearGroup);
    if (entry.nearGroup) entry.nearGroup.visible = entry.shown;
    if (entry.farGroup) entry.farGroup.visible = !entry.shown;
  }
}
async function standHeroes() {
  // (A page built round one place stands only the heroes in it, as it does its houses.)
  await Promise.all(HERO_BUILDINGS.filter((hero) => !(typeof BUILD_WINDOW !== "undefined" && BUILD_WINDOW) || BUILD_WINDOW.near([hero.at])).map(async (hero) => {
    const pts = (hero.rings.length ? hero.rings.flat() : [hero.at]).map((p) => { const [x, y] = xy(p[0], p[1]); return [x, -y]; });
    const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
    const entry = { hero, minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs), shown: false };
    entry.farGroup = await heroGroup(hero, `${hero.id}-far`);
    if (!entry.farGroup) { heroStats.missing += 1; return; }
    groups.mapped3d.add(entry.farGroup);
    heroStats.far += 1; heroStats.standing += 1; heroesStanding.push(entry);
  }));
  lookAtHeroes();
}
if (HERO_BUILDINGS.length) {
  const heroesUp = standHeroes().catch((error) => console.warn("kerbside: a hero building did not stand", error));
  setInterval(() => { try { lookAtHeroes(); } catch { /* the camera is not up yet */ } }, HERO_DRAW.look_ms);
  //: Every hero near, its plain model taken away: the Unreal export has no walker to come near.
  window.kerbsideHeroes = {
    stats: heroStats, standing: heroesStanding,
    async showAll() {
      await heroesUp;
      await Promise.all(heroesStanding.map(async (entry) => {
        const group = await standHeroNear(entry);
        if (!group) return;
        group.visible = true; entry.shown = true;
        entry.farGroup?.removeFromParent(); entry.farGroup = null;
      }));
      return heroStats;
    },
  };
}
