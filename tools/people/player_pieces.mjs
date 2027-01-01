// player_pieces.mjs <female|male> [piece…]: what a player can wear on the base of player_shapes.mjs: clothes, beards and hair, each
// made by Humanoit on that body (docs/219-player.md). Writes raw/<sex>-<piece>.glb; for hair also raw/<sex>-<piece>.strands.bin.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const P = process.env.KERBSIDE_PLAYER || "/Volumes/HP P700 1/Kerbside/playtest-0101/person"; process.chdir(P);
const { open, say, H } = await import(P + "/tools/hum.mjs"), { unzipSync } = await import(H + "/src/node_modules/fflate/esm/index.mjs");
const book = JSON.parse(readFileSync(new URL("player.json", import.meta.url), "utf8")), [sex, ...only] = process.argv.slice(2);
const all = Object.entries({ ...book.clothes, ...book.beards, ...book.brows, ...book.hair }).filter(([n, p]) => (!p.only || p.only === sex) && (only.length ? only.includes(n) : !(existsSync(`${P}/raw/${sex}-${n}.glb`) || p.of)));
//: Without the meshes not wanted (the body under the clothes is in <sex>.glb), and without their pictures.
function only_of(glb, keep) {
  const n = glb.readUInt32LE(12), j = JSON.parse(glb.subarray(20, 20 + n)), bin = glb.subarray(28 + n), parts = [], map = new Map(); let at = 0;
  for (const nd of j.nodes) if (nd.mesh !== undefined && !keep(nd.name || "")) { delete nd.mesh; delete nd.skin; }
  const meshes = new Set(j.nodes.filter((n) => n.mesh !== undefined).map((n) => n.mesh)), ids = [...meshes], mats = new Set(), acc = new Set(), tex = new Set();
  j.meshes = ids.map((i) => j.meshes[i]); for (const nd of j.nodes) if (nd.mesh !== undefined) nd.mesh = ids.indexOf(nd.mesh);
  for (const m of j.meshes) { delete m.weights; for (const p of m.primitives) { delete p.targets; if (p.material !== undefined) mats.add(p.material); } }
  const M = [...mats]; j.materials = M.map((i) => j.materials[i]); for (const m of j.meshes) for (const p of m.primitives) if (p.material !== undefined) p.material = M.indexOf(p.material);
  const walk = (o) => { if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) if (/Texture$/.test(k) && v && v.index !== undefined) tex.add(v); else walk(v); }; j.materials.forEach(walk);
  const T = [...new Set([...tex].map((t) => t.index))]; for (const t of tex) t.index = T.indexOf(t.index); j.textures = T.map((i) => j.textures[i]);
  const I = [...new Set(j.textures.map((t) => t.source))]; j.images = I.map((i) => j.images[i]); for (const t of j.textures) t.source = I.indexOf(t.source);
  const view = (i) => { if (!map.has(i)) { const v = j.bufferViews[i], d = bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength), pad = (4 - (at % 4)) % 4; if (pad) { parts.push(Buffer.alloc(pad)); at += pad; } map.set(i, map.size); parts.push(d); v.to = at; at += d.length; } return map.get(i); };
  for (const m of j.meshes) for (const p of m.primitives) { for (const a of [...Object.values(p.attributes), ...(p.indices !== undefined ? [p.indices] : [])]) acc.add(a); } for (const s of j.skins || []) if (s.inverseBindMatrices !== undefined) acc.add(s.inverseBindMatrices);
  const A = [...acc]; j.accessors = A.map((i) => j.accessors[i]); for (const a of j.accessors) if (a.bufferView !== undefined) a.bufferView = view(a.bufferView); for (const i of j.images) i.bufferView = view(i.bufferView);
  for (const m of j.meshes) for (const p of m.primitives) { for (const k in p.attributes) p.attributes[k] = A.indexOf(p.attributes[k]); if (p.indices !== undefined) p.indices = A.indexOf(p.indices); } for (const s of j.skins || []) if (s.inverseBindMatrices !== undefined) s.inverseBindMatrices = A.indexOf(s.inverseBindMatrices);
  const old = j.bufferViews; j.bufferViews = [...map.keys()].map((i) => { const { to, ...v } = old[i]; return { ...v, buffer: 0, byteOffset: to }; }); delete j.animations; for (const k of ["textures", "images", "materials"]) if (!j[k].length) delete j[k];
  const B = Buffer.concat([...parts, Buffer.alloc((4 - (at % 4)) % 4)]); j.buffers = [{ byteLength: B.length }]; let s = Buffer.from(JSON.stringify(j)); s = Buffer.concat([s, Buffer.alloc((4 - (s.length % 4)) % 4, 32)]);
  const head = Buffer.alloc(20); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + s.length + B.length, 8); head.writeUInt32LE(s.length, 12); head.writeUInt32LE(0x4e4f534a, 16); const mid = Buffer.alloc(8); mid.writeUInt32LE(B.length, 0); mid.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([head, s, mid, B]);
}
const BODY = /^(Fitted body|Left eye|Right eye|Teeth|Individual brow hairs|Articulated lashes)$/;
const fresh = async (page) => page.evaluate(async (base) => {
  let v = await K.call("list_outfit", {}); for (const l of v.layers || v.items || []) v = await K.call("remove_garment", { id: l.id, version: v.version });
  await K.settle(); return K.set(base);
}, book.bases[sex].set);
const take = async (page, pixels) => Buffer.from(await page.evaluate(async (pixels) => {
  const { glb } = await import("/src/studio/rig-export.js"), { neutralState } = await import("/src/rig/schema.js"), c = K.c, state = neutralState(c.snapshot());
  const m = c.fitIdentity(false, state); c.stage.update(m, { ...state.look, shade: "studio" }, false);
  try { return K.b64(await glb(c.stage, "person", pixels, { state, game: { profile: "mixamoColon" } }, {})); } finally { c.draw(); c.repaint(); }
}, pixels), "base64");
for (const [name, piece] of all) {
  const { page, close } = await open();
  try {
    await fresh(page);
    if (piece.wears) {
      say(name, JSON.stringify(await page.evaluate(async (wears) => {
        const c = K.c, notes = []; let v = (await K.call("list_outfit", {})).version;
        for (const [preset, colour, length] of wears) { try {
          const had = new Set((c.s.wardrobe?.items || []).map((i) => i.id)); v = (await K.call("wear_garment", { preset, version: v })).version; await K.settle();
          const { id, type } = c.s.wardrobe.items.find((i) => !had.has(i.id));
          if (length) { v = (await K.call("adjust_garment", { id, version: v, region: "whole", changes: [{ group: "fit", key: "length", value: length }] })).version; await K.settle(); }
          if (colour) { await K.call("set_garment_color", { garment: id, color: colour }); await K.settle(); v = (await K.call("list_outfit", {})).version; }
          notes.push(type);
        } catch (e) { notes.push(preset + ": " + e.message.slice(0, 200)); } }
        return notes;
      }, piece.wears)));
      const b = await take(page, 2048), names = [], g = only_of(b, (n) => { if (BODY.test(n) || !n || (piece.drops || []).some((d) => n.toLowerCase().includes(d))) return false; names.push(n); return true; });
      writeFileSync(`${P}/raw/${sex}-${name}.glb`, g); say(name, names.join(" | "), (g.length / 1048576).toFixed(1), "MB");
    } else if (piece.beard) {
      say(name, (await page.evaluate((s) => K.set(s), piece.beard)).join(" ")); const names = [], g = only_of(await take(page, 64), (n) => { if (BODY.test(n) || !new RegExp(piece.keeps || "beard|mustache", "i").test(n)) { names.push("-" + n); return false; } names.push(n); return true; });
      writeFileSync(`${P}/raw/${sex}-${name}.glb`, g); say(name, names.join(" | "), (g.length / 1048576).toFixed(1), "MB");
    } else {
      say(name, await page.evaluate(async (d) => { const { proposal } = await K.call("design_hair", { design: d }); await K.call("apply_hair_design", { proposal }); await K.settle(); return "designed"; }, { color: "#8c8c8c", rootColor: "#7a7a7a", ...piece.design }));
      const s = await page.evaluate(async () => { const st = K.c.stage.figure.studio, { out, ids, inner } = st.view.fibers, q = (a) => K.b64(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)); const g = []; st.view.group?.traverse?.((o) => g.push([o.type, o.name])); return { keys: Object.keys(st.view.fibers), types: [out?.constructor.name, ids?.constructor.name, inner?.constructor.name], n: [out?.length, ids?.length, inner?.length], out: q(out), more: Object.keys(st).slice(0, 60) }; });
      say(name, JSON.stringify({ ...s, out: 0 })); writeFileSync(`${P}/raw/${sex}-${name}.strands.bin`, Buffer.from(s.out, "base64"));
      const z = await page.evaluate(async () => { const { packageHair } = await import("/src/hair-studio/locks/package.js"); return K.b64((await packageHair(K.c, "hair", null, undefined, { target: "console", animation: "shake" })).bytes); });
      const files = unzipSync(new Uint8Array(Buffer.from(z, "base64"))); say(name, Object.entries(files).map(([k, v]) => k + " " + (v.length / 1048576).toFixed(1)).join(", "));
      const m = JSON.parse(Buffer.from(files["manifest.json"]).toString()); say(JSON.stringify(m.levels.map((l) => [l.id, l.vertices, l.triangles])));
      writeFileSync(`${P}/raw/${sex}-${name}.glb`, files[(m.levels[0].id) + ".glb"]); writeFileSync(`${P}/raw/${sex}-${name}-near.glb`, files["near.glb"]);
      const shot = await page.evaluate(() => K.shot("head", 1500, 560)); if (shot) writeFileSync(`${P}/pics/hair-${sex}-${name}.png`, Buffer.from(shot.replace(/^data:[^,]*,/, ""), "base64"));
    }
  } catch (e) { say(name, "FAILED", e.message.slice(0, 400)); } finally { await close(); }
}
