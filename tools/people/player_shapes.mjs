// player_shapes.mjs <female|male> [shape…]: the base a player starts from, and what each slider does to it, as Humanoit
// makes them (docs/217-player.md). Writes raw/<sex>.glb (the base, no clothes, no hair) and raw/<sex>-shapes/<name>.<p|n>.bin: every point of
// skin, eyes, teeth and joints at the slider's two ends. Humanoit's editor must be up (serve_humanoit.sh).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
const P = process.env.KERBSIDE_PLAYER || "/Volumes/HP P700 1/Kerbside/playtest-0101/person"; process.chdir(P);
const { open, say } = await import(P + "/tools/hum.mjs");
const book = JSON.parse(readFileSync(new URL("player.json", import.meta.url), "utf8")), [sex, ...only] = process.argv.slice(2), base = book.bases[sex].set;
mkdirSync(`${P}/raw/${sex}-shapes`, { recursive: true });
const { page, close } = await open(undefined, async (page) => {
  // (Bare, Humanoit draws the seams of its fitting set on the skin; a player always wears clothes, and wants none on arms and neck.)
  await page.route(/studio\/fabric\.js/, async (r) => { const a = await r.fetch(), t = await a.text(), to = t.replace(/seam\*=suit;/, "suit=0.;seam=0.;"); if (to === t) console.log("the fitting set's seams were not found"); await r.fulfill({ response: a, body: to }); });
});
const KIND = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }, WIDE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
function points(glb) {
  const n = glb.readUInt32LE(12), j = JSON.parse(glb.subarray(20, 20 + n)), bin = glb.subarray(28 + n), out = {};
  const read = (i) => { const a = j.accessors[i], v = j.bufferViews[a.bufferView], w = WIDE[a.type], K = KIND[a.componentType], at = (v.byteOffset || 0) + (a.byteOffset || 0), step = v.byteStride || w * K.BYTES_PER_ELEMENT; if (step === w * K.BYTES_PER_ELEMENT) return new K(bin.buffer.slice(bin.byteOffset + at, bin.byteOffset + at + a.count * step)); const o = new K(a.count * w); for (let k = 0; k < a.count; k++) o.set(new K(bin.buffer.slice(bin.byteOffset + at + k * step, bin.byteOffset + at + k * step + w * K.BYTES_PER_ELEMENT)), k * w); return o; };
  for (const nd of j.nodes) if (nd.mesh !== undefined) out[nd.name] = read(j.meshes[nd.mesh].primitives[0].attributes.POSITION);
  const over = {}; j.nodes.forEach((nd, i) => (nd.children || []).forEach((c) => (over[c] = i)));
  return { out, joints: j.nodes.map((nd, i) => ({ name: nd.name, over: over[i] ?? -1, t: nd.translation || [0, 0, 0], r: nd.rotation || [0, 0, 0, 1], s: nd.scale || [1, 1, 1], joint: j.skins[0].joints.includes(i) })) };
}
const take = async (pixels) => Buffer.from(await page.evaluate(async (pixels) => {
  const { glb } = await import("/src/studio/rig-export.js"), { neutralState } = await import("/src/rig/schema.js"), c = K.c, state = neutralState(c.snapshot()); state.look.clothing = true;
  const m = c.fitIdentity(false, state); c.stage.update(m, { ...state.look, shade: "studio" }, false);
  try { return K.b64(await glb(c.stage, "person", pixels, { state, game: { profile: "mixamoColon" } }, {})); } finally { c.draw(); c.repaint(); }
}, pixels), "base64");
try {
  say(JSON.stringify(await page.evaluate(async (base) => {
    let v = await K.call("list_outfit", {}); for (const l of v.layers || v.items || []) v = await K.call("remove_garment", { id: l.id, version: v.version });
    await K.settle(); const notes = await K.set(base);
    K.was = {}; for (const [id, e] of K.catalog()) if (/^(body|face)\./.test(id)) K.was[id] = e.info.value;
    return { notes, left: K.c.s.wardrobe?.items.length, hair: K.c.s.look.hair, groom: !!K.c.s.look.groom };
  }, base)));
  // (Hair is made in a frame of its own; where the base's head has that frame.)
  const at = await page.evaluate(() => { const g = K.c.stage.figure.portrait.group; g.updateWorldMatrix(true, false); return { matrix: g.matrixWorld.toArray(), origin: [0, 1.61, 0.01] }; });
  writeFileSync(`${P}/raw/${sex}.hair_at.json`, JSON.stringify(at));
  // (And the face's own movements, for the jaw that talks and the lids that blink.)
  if (!only.length || only[0] === "face") {
    const b = Buffer.from(await page.evaluate(async () => { const { exportGame } = await import("/src/rig/local.js"); K.c.resolution = 64; return K.b64(await exportGame(K.c, "person", null, { profile: "mixamoColon" })); }), "base64");
    writeFileSync(`${P}/raw/${sex}.face.glb`, b); say("face", (b.length / 1048576).toFixed(1), "MB");
  }
  if (!only.length) { const b = await take(4096); writeFileSync(`${P}/raw/${sex}.glb`, b); const q = points(b); say("base", (b.length / 1048576).toFixed(1), "MB", JSON.stringify(Object.fromEntries(Object.entries(q.out).map(([k, v]) => [k, v.length / 3])))); }
  for (const [name, by] of [["Base", {}], ...Object.entries(book.shapes)]) {
    if (only.length && !only.includes(name)) continue;
    for (const [end, k] of name === "Base" ? [["p", 1]] : [["p", 1], ["n", -1]]) {
      const file = `${P}/raw/${sex}-shapes/${name}.${end}`; if (!only.length && existsSync(file + ".json")) continue;
      const told = await page.evaluate(async ([by, k]) => { const to = {}; for (const [id, v] of Object.entries(by)) to[id] = K.was[id] + v * k; return K.set(to); }, [by, k]);
      const q = points(await take(64)), all = [], parts = {}; let at = 0;
      for (const [part, v] of Object.entries(q.out)) { parts[part] = [at, v.length / 3]; all.push(Buffer.from(Float32Array.from(v).buffer)); at += v.length / 3; }
      writeFileSync(file + ".bin", Buffer.concat(all)); writeFileSync(file + ".json", JSON.stringify({ parts, joints: q.joints }));
      say(name, end, at, told.join(" "));
      await page.evaluate(async (by) => { const to = {}; for (const id of Object.keys(by)) to[id] = K.was[id]; await K.set(to); }, by);
    }
  }
} finally { await close(); }
