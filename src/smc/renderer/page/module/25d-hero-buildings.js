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
// page's own photographs (NEAR_SURFACE), so its brick is the brick of the street it stands in, and
// the Unreal export carries it as it does every wall. Glass is a plain pane: no picture of a room.
const HERO_FINISHES = Object.freeze({
  brick: { near: "brick", rough: 0.9 }, clay: { near: "stucco", rough: 0.85 }, stone: { near: "concrete", rough: 0.85 },
  concrete: { near: "concrete", rough: 0.92 }, stucco: { near: "stucco", rough: 0.92 }, wood: { near: "wood", rough: 0.78 },
  metal: { near: "metal", rough: 0.5, metal: 0.45 }, leaf: { near: "lawn", rough: 0.95 }, lawn: { near: "lawn", rough: 1 },
  soil: { near: "soil", rough: 1 }, plain: { rough: 0.6 }, dark: { rough: 1 }, water: { rough: 0.06 },
  glass: { rough: 0.08, metal: 0.1 }, lamp: { rough: 0.35, glow: 0xffe2b0 },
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
    if (f.glow) { material.emissive.setHex(f.glow); material.emissiveIntensity = 0.35; }
    material.name = `hero:${finish}`;
    heroMaterials.set(finish, material);
  }
  return heroMaterials.get(finish);
}
//: How high a hero's floor stands: the page's own ground before its front, or the street's level
//: where its front is lower than its street (the Maritime Museum's is on the beach).
function heroFloorY(hero) {
  if (Number.isFinite(hero.level_y)) return hero.level_y;
  const [x, y] = xy(...hero.front);
  return groundLiftAt(x, -y);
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
      mesh.castShadow = finish !== "glass"; mesh.receiveShadow = true;
      mesh.userData = { surface: `hero:${finish}`, hero: hero.id, liftedOntoGround: true, noSolid: true, basis: "modelled" };
      group.add(mesh);
    });
    group.name = `hero:${model}`;
    return group;
  });
}
function heroGap(entry, x, z) {
  return Math.max(0, Math.hypot(Math.max(entry.minX - x, 0, x - entry.maxX), Math.max(entry.minZ - z, 0, z - entry.maxZ)));
}
async function standHeroNear(entry) {
  entry.near ??= heroGroup(entry.hero, entry.hero.id).then((group) => {
    if (group) { group.visible = false; groups.mapped3d.add(group); entry.nearGroup = group; heroStats.near += 1; } else heroStats.missing += 1;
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
