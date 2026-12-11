// The dogs as modelled animals (2026-12-10, the owner: the old dogs "look like cardboard cutouts
// being dragged"). Two rigged models -- a husky and a shiba inu, Quaternius's Ultimate Animated
// Animals, public domain (CC0), made rounder and given one material by
// tools/blender/build_city_dogs.py -- each with its own clips: walk, gallop, idle, sniffing with
// the head low, eating, a hit taken, death.
//
// Every dog near you (animal-figures.mjs's full and moderate tiers) is one of these, posed by its
// own mixer: the clip from what it is doing and how fast, played at the pace its legs need for
// that speed, faded from one clip to the next. A dog further off, or any while the models are on
// their way, is the lofted figure as before.
//
// The coat: the models' coats are marked (main coat red, second coat green) and painted here in
// each breed's own colours (animals.mjs SPECIES.dog.breeds), one geometry a breed, one material
// for them all. THREE is passed in; nothing here touches the page but what ``add`` is given.

export const DOG_MODELS = {
  husky: { file: "city/models/dogs/husky.glb", withers: 1.71 },
  shiba: { file: "city/models/dogs/shiba.glb", withers: 1.709 },
};
//: Which model each breed is drawn on: the prick-eared, heavy-coated on the husky, the rest on
//: the shiba (its lighter build, recoloured).
export const BREED_MODEL = { husky: "husky", shepherd: "husky", terrier: "shiba", spaniel: "shiba", retriever: "shiba", bulldog: "shiba" };
//: The reference dog's length over its height at the withers (animal-figures.mjs: 0.7 / 0.5).
const REF_RATIO = 1.4;
//: How many are drawn as models at once (the nearest).
export const DOG_MODEL_CAP = 24;

//: The clip for ``state`` at ``v`` m/s, for a dog ``shoulder`` m high, and the rate to play it at:
//: {clip, rate, once}. A walk's step is about one and a half times the withers a cycle (the clip
//: is 1.04 s), a gallop's bound about four times (0.54 s): played faster or slower to match the
//: ground covered, never so far off that it skates.
export function dogClip(state, v, shoulder = 0.5) {
  const s = Math.max(0.2, shoulder);
  if (state === "dead") return { clip: "Death", rate: 1, once: true };
  if (state === "hit") return { clip: "Idle_HitReact_Left", rate: 1, once: true };
  if (state === "eat") return { clip: "Eating", rate: 1 };
  if (state === "sniff") return { clip: "Idle_2_HeadLow", rate: 1 };
  if (state === "attack" || state === "growl") return { clip: "Attack", rate: 1 };
  const walkV = (1.5 * s) / 1.04, runV = (4 * s) / 0.54;
  if (v > 0.15) {
    const run = state === "run" || state === "flee" || v > walkV * 2.1;
    const rate = run ? v / runV : v / walkV;
    return { clip: run ? "Gallop" : "Walk", rate: Math.max(0.55, Math.min(run ? 1.8 : 2.2, rate)) };
  }
  if (state === "sit") return { clip: "Idle_2", rate: 0.8 };
  return { clip: "Idle", rate: 1 };
}

export function dogModels({ THREE, add, loadModel = null, asset = (path) => path, breeds = {} }) {
  const models = new Map();   // model -> undefined | null (coming) | false (failed) | {scene, clips, geo: Map(breed -> geometry)}
  const pool = new Map();     // dog id -> {root, mesh, mixer, actions, playing, model, breed, used}
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0 });
  const stats = { drawn: 0, loaded: 0 };
  let last = 0, dt = 0, frame = 0;

  function want(name) {
    const have = models.get(name);
    if (have !== undefined || !loadModel) return have || null;
    models.set(name, null);
    let asked; try { asked = Promise.resolve(loadModel(asset(DOG_MODELS[name].file))); } catch (error) { asked = Promise.reject(error); }
    asked.then((gltf) => {
      let skinned = null;
      gltf.scene.traverse((o) => { if (o.isSkinnedMesh && !skinned) skinned = o; });
      if (!skinned) throw new Error("no skinned mesh");
      const colour = skinned.geometry.getAttribute("color");
      // Which vertices are coat (1: main, 2: second), from the build's marks.
      const coat = new Uint8Array(colour.count);
      for (let i = 0; i < colour.count; i += 1) {
        const r = colour.getX(i), g = colour.getY(i), b = colour.getZ(i);
        coat[i] = r > 0.95 && g < 0.05 && b < 0.05 ? 1 : g > 0.95 && r < 0.05 && b < 0.05 ? 2 : 0;
      }
      models.set(name, { scene: gltf.scene, skinned, clips: gltf.animations || [], coat, geo: new Map() });
      stats.loaded += 1;
    }).catch((error) => { models.set(name, false); console.warn("kerbside: a dog model did not load", name, error); });
    return null;
  }

  //: The model's geometry in ``breed``'s coat: shares everything but its colours.
  function geometryFor(M, breed) {
    let g = M.geo.get(breed);
    if (g) return g;
    const base = M.skinned.geometry, src = base.getAttribute("color");
    g = new THREE.BufferGeometry();
    for (const [k, a] of Object.entries(base.attributes)) if (k !== "color") g.setAttribute(k, a);
    if (base.index) g.setIndex(base.index);
    g.boundingSphere = base.boundingSphere; g.boundingBox = base.boundingBox;
    const B = breeds[breed], c1 = new THREE.Color(B?.coat?.[0] ?? 0x8a6a48), c2 = new THREE.Color(B?.coat?.[1] ?? 0xe8dcc6);
    const out = new Float32Array(src.count * 3);
    for (let i = 0; i < src.count; i += 1) {
      const c = M.coat[i] === 1 ? c1 : M.coat[i] === 2 ? c2 : null;
      out[i * 3] = c ? c.r : src.getX(i); out[i * 3 + 1] = c ? c.g : src.getY(i); out[i * 3 + 2] = c ? c.b : src.getZ(i);
    }
    g.setAttribute("color", new THREE.BufferAttribute(out, 3));
    M.geo.set(breed, g);
    return g;
  }

  //: A clone of the model with its own skeleton (what SkeletonUtils.clone does, for one mesh).
  function cloneOf(M, breed) {
    const root = M.scene.clone(true);
    const bones = new Map();
    root.traverse((o) => { if (o.isBone) bones.set(o.name, o); });
    let mesh = null;
    root.traverse((o) => { if (o.isSkinnedMesh && !mesh) mesh = o; });
    const sk = M.skinned.skeleton;
    const skeleton = new THREE.Skeleton(sk.bones.map((b) => bones.get(b.name)), sk.boneInverses.map((m) => m.clone()));
    mesh.geometry = geometryFor(M, breed);
    mesh.material = material;
    mesh.bind(skeleton, M.skinned.bindMatrix);
    // (Culled when out of view: its bind pose's sphere, widened for a stride or a gallop.)
    mesh.computeBoundingSphere?.(); if (mesh.boundingSphere) mesh.boundingSphere.radius *= 1.6;
    mesh.frustumCulled = Boolean(mesh.boundingSphere); mesh.castShadow = true; mesh.receiveShadow = false;
    root.traverse((o) => { if (o.isMesh && o !== mesh) o.visible = false; });
    const holder = new THREE.Group();
    holder.name = "city-dog-model";
    holder.add(root);
    add(holder);
    const mixer = new THREE.AnimationMixer(root), actions = new Map();
    for (const clip of M.clips) actions.set(clip.name, mixer.clipAction(clip));
    return { holder, mesh, mixer, actions, playing: null, at: 0 };
  }

  //: Drawn as a model, if it can be: {id, x, y, z, yaw, breed, state, v, tier}. False if not.
  function draw(a) {
    if (!a.id || a.tier > 1) return false;
    const name = BREED_MODEL[a.breed] || "shiba", M = want(name);
    if (!M) return false;
    let e = pool.get(a.id);
    if (e && (e.model !== name || e.breed !== a.breed)) { drop(a.id); e = null; }
    if (!e) {
      if (stats.drawn >= DOG_MODEL_CAP) return false;
      let spare = null;
      for (const [id, q] of pool) if (q.at < frame - 1 && q.model === name && q.breed === a.breed) { spare = id; break; }
      if (spare) { e = pool.get(spare); pool.delete(spare); }
      else e = cloneOf(M, a.breed);
      e.model = name; e.breed = a.breed; e.playing = null;
      pool.set(a.id, e);
    }
    if (stats.drawn >= DOG_MODEL_CAP) return false;
    const B = breeds[a.breed] || { shoulder: 0.5, length: 0.7 }, s = B.shoulder / DOG_MODELS[name].withers;
    const kz = (B.length / B.shoulder) / REF_RATIO;
    e.holder.position.set(a.x, a.y, a.z);
    // (The model's head is toward +z; ours toward -z.)
    e.holder.rotation.set(0, (a.yaw || 0) + Math.PI, 0);
    e.holder.scale.set(s, s, s * kz);
    e.holder.visible = true;
    const want2 = dogClip(a.state, a.v || 0, B.shoulder);
    const act = e.actions.get(want2.clip) || e.actions.get("Idle");
    if (act && e.playing !== act) {
      act.reset();
      act.setLoop(want2.once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
      act.clampWhenFinished = Boolean(want2.once);
      // (Each dog's loop started at its own point: not every dog in step.)
      if (!want2.once) act.time = ((a.id.length * 7919 + a.id.charCodeAt(a.id.length - 1) * 31) % 100) / 100 * act.getClip().duration;
      act.play();
      if (e.playing) e.playing.crossFadeTo(act, 0.25, false); else act.setEffectiveWeight(1);
      e.playing = act;
    }
    if (act) act.timeScale = want2.rate;
    // (The models far into the moderate tier are posed every other frame.)
    if (a.tier === 0 || frame % 2 === 0) e.mixer.update(a.tier === 0 ? dt : dt * 2);
    e.at = frame;
    stats.drawn += 1;
    return true;
  }
  function drop(id) {
    const e = pool.get(id); if (!e) return;
    e.mixer.stopAllAction(); e.holder.removeFromParent(); pool.delete(id);
  }
  function begin(t) {
    dt = last ? Math.min(0.1, Math.max(0, t - last)) : 0; last = t; frame += 1;
    stats.drawn = 0;
  }
  function end() {
    // Not drawn this frame: hidden, kept a while for the next dog of its breed; more than a few
    // spare, or long unused, gone.
    let spare = 0;
    for (const [id, e] of pool) {
      if (e.at === frame) continue;
      e.holder.visible = false;
      spare += 1;
      if (spare > 8 || e.at < frame - 1800) drop(id);
    }
  }
  return { draw, begin, end, stats: () => ({ ...stats, pool: pool.size, models: Object.fromEntries([...models].map(([k, v]) => [k, v ? "loaded" : v === null ? "loading" : "failed"])) }) };
}
