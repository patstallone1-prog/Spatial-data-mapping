// The shop fit-outs of the owner's Spawn town (its hotel, bank, clinic, car dealer, bicycle shop, gym, studio, salon, barber,
// laundry, cleaner's and bar), taken apart into what they are made of. That world draws a whole room in one go: its trade
// draws each thing it stands somewhere inside a frame of its own (``A(x, y, z, turn, draw)``). Here every such call at the
// room's own level is a piece: what it drew, in its own frame, and where it stood. So a room comes out as models and a plan
// (docs/178-trade-rooms.md), and Kerbside's own rooms, which are other sizes, are laid out from the same pieces.
//
//   node trades.mjs <world dir> list
//   node trades.mjs <world dir> rooms <out dir> [trade ...]     each room as rows, and its pieces' sizes
//   node trades.mjs <world dir> tree <trade> <plan> [levels]                      a room's pieces and their parts
//   node trades.mjs <world dir> write <docs dir> [name's beginning ...]           the picks (trade_picks.mjs) as models
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PICKS } from "./trade_picks.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(process.env.SPAWN_KIT_MODULES || path.join(here, "../unreal/node_modules"), "x.js"));
const { createCanvas, Path2D } = require("@napi-rs/canvas");
globalThis.Path2D ??= Path2D;
const SCALE = Number(process.env.SPAWN_KIT_SCALE) || 1;
globalThis.OffscreenCanvas = class {
  constructor(w, h) { this.width = w; this.height = h; this.real = createCanvas(Math.round(w * SCALE), Math.round(h * SCALE)); this.ctx = this.real.getContext("2d"); this.ctx.scale(SCALE, SCALE); }
  getContext() { return this.ctx; }
};

const TRADES = { hotel: ["innfit", 0], motel: ["innfit", 3], bank: ["trustfit", 6], clinic: ["carefit", 9], office: ["carefit", 12], dealer: ["drivefit", 15], cycle: ["drivefit", 18],
  gym: ["sportfit", 21], studio: ["sportfit", 24], salon: ["trimfit", 27], barber: ["trimfit", 30], laundry: ["washfit", 33], cleaners: ["washfit", 36], bar: ["pubfit", 39] };

//: The world's files beside our builder, their "lib/" imports pointed at it.
export async function stageWorld(world) {
  const stage = fs.mkdtempSync(path.join(process.env.TMPDIR || "/tmp", "spawn-trades-"));
  fs.copyFileSync(path.join(here, "builder.mjs"), path.join(stage, "builder.mjs"));
  for (const f of fs.readdirSync(world)) {
    if (!f.endsWith(".js")) continue;
    const s = fs.readFileSync(path.join(world, f), "utf8").replace(/from\s*(['"])lib\/mesh\1/g, "from './builder.mjs'").replace(/^import\s+[^;'"]*from\s*(['"])lib\/[^'"]+\1;?/gm, "")
      .replace(/from\s*(['"])\.\/([\w-]+)\.js\1/g, "from './$2.mjs'").replace(/import\s*(['"])\.\/([\w-]+)\.js\1/g, "import './$2.mjs'");
    fs.writeFileSync(path.join(stage, f.replace(/\.js$/, ".mjs")), s);
  }
  process.on("exit", () => fs.rmSync(stage, { recursive: true, force: true }));
  const load = (name) => import(pathToFileURL(path.join(stage, `${name}.mjs`)).href);
  return { load, builder: await load("builder"), joinery: await load("joinery"), decor: await load("decor"), plans: await load("plans") };
}

//: What a draw function draws, from its own words: "()=>bank(F-3.6,s>0)" is a bank.
const nameOf = (f) => (String(f).replace(/^\s*\(\)\s*=>\s*\{?/, "").match(/([A-Za-z_]\w*)\s*\(/)?.[1] || "thing").toLowerCase();
const sizeOf = (buckets) => {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; let n = 0;
  for (const b of buckets) { n += b.positions.length / 9; for (let i = 0; i < b.positions.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], b.positions[i + k]); hi[k] = Math.max(hi[k], b.positions[i + k]); } }
  return { lo, hi, size: hi.map((v, k) => +(v - lo[k]).toFixed(3)), triangles: n };
};
//: A piece with all its parts, as buckets in its own frame.
export function whole(p) {
  return [...p.buckets, ...p.parts.flatMap((q) => whole(q).map((b) => ({ ...b, positions: placed(b.positions, q.at, q.turn) })))];
}
export function placed(P, [x, y, z], turn) {
  const c = Math.cos(turn), s = Math.sin(turn), out = new Array(P.length);
  for (let i = 0; i < P.length; i += 3) { out[i] = P[i] * c + P[i + 2] * s + x; out[i + 1] = P[i + 1] + y; out[i + 2] = P[i + 2] * c - P[i] * s + z; }
  return out;
}
//: The room of ``trade``'s plan ``v`` (0..2): {W, D, H, pieces: [{name, at, turn, buckets, lo, hi, size, triangles}], loose}.
export async function roomOf(world, trade, v, over = {}, deep = 1) {
  const [file, first] = TRADES[trade], id = first + v, { furnish } = await world.load(file);
  const made = { trade, plan: v, pieces: [], loose: [] };
  if (Object.keys(over).length) world.plans.suites[900 + id] = over;
  made.loose = world.builder.collect((g) => {
    const K = world.joinery.joinery(g, id, 0, Object.keys(over).length ? 900 + id : 0), A = K.A;
    // A piece's own parts (what it stands inside itself, in the same way) are kept as well, to ``deep`` levels: one chair
    // and mirror of a salon's row.
    let into = made.pieces, depth = 0;
    K.A = (x, y, z, a, f) => {
      if (depth >= deep) return A(x, y, z, a, f);
      const parts = [], was = into, p = { name: nameOf(f), at: [x, y, z], turn: a, parts };
      into = parts; depth += 1;
      try { p.buckets = g.apart(f); } finally { into = was; depth -= 1; }
      if (p.buckets.length || parts.length) into.push(p);
    };
    Object.assign(made, { W: K.W, D: K.D, H: K.H });
    furnish(K);
  });
  const measure = (list) => list.forEach((p) => { measure(p.parts); Object.assign(p, sizeOf(whole(p))); });
  measure(made.pieces);
  return made;
}

//: The piece at ``path`` in a room: names a "/" apart, "#n" the nth so named; "~name": the first so named at any depth.
export function pieceAt(room, path) {
  const [, name, n] = path.replace(/^~/, "").match(/^([^#]+)(?:#(\d+))?$/) || [];
  if (path.startsWith("~")) { let k = +(n || 0); const seek = (list) => { for (const p of list) { if (p.name === name && k-- === 0) return p; const q = seek(p.parts); if (q) return q; } return null; }; return seek(room.pieces); }
  let list = room.pieces, p = null;
  for (const step of path.split("/")) { const [a, b] = step.split("#"); p = list.filter((q) => q.name === a)[+(b || 0)]; if (!p) return null; list = p.parts; }
  return p;
}
const without = (p, names) => ({ ...p, parts: p.parts.filter((q) => !names.includes(q.name)).map((q) => without(q, names)) });

//: How high Kerbside's shops are inside (tools/unreal/shop_rooms.mjs), less a hand: what stands taller has what is above a
//: counter brought down to it, so that the counter stays the height it is.
const CEILING_M = 3.2, TALLEST_M = 3.12, COUNTER_M = 1.3;
const under = (buckets) => { const { hi } = sizeOf(buckets), k = (TALLEST_M - COUNTER_M) / (hi[1] - COUNTER_M); return hi[1] <= TALLEST_M ? buckets : buckets.map((b) => ({ ...b, positions: b.positions.map((v, i) => (i % 3 === 1 && v > COUNTER_M ? COUNTER_M + (v - COUNTER_M) * k : v)) })); };

//: Models written as glTF, meshopt and WebP: our own surfaces (docs/interior-assets) take the colour a thing was given.
async function writer(world, docs) {
  const sharp = require("sharp"), { Document, NodeIO } = require("@gltf-transform/core"), { ALL_EXTENSIONS, EXTTextureWebP } = require("@gltf-transform/extensions"), F = require("@gltf-transform/functions"), { MeshoptEncoder } = require("meshoptimizer");
  const THREE = require("three"), { mergeVertices, toCreasedNormals } = await import(pathToFileURL(require.resolve("three/examples/jsm/utils/BufferGeometryUtils.js")).href);
  await MeshoptEncoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder });
  //: A surface as the shade it lays on a colour: its own light and dark, even in the mean, with how much of that mean is left.
  const OURS = { oak: "interior-assets/floors/oak/basecolor.jpg", walnut: "interior-assets/floors/walnut/basecolor.jpg", stone: "interior-assets/floors/salonChip/basecolor.jpg" }, shades = new Map();
  const shade = async (name) => {
    if (!shades.has(name)) shades.set(name, !OURS[name] ? null : await (async () => {
      const { data, info } = await sharp(path.join(docs, OURS[name])).resize(512, 512).greyscale().raw().toBuffer({ resolveWithObject: true });
      let mean = 0; for (const v of data) mean += v / data.length;
      const soft = name === "stone" ? 0.45 : 0.75, out = Buffer.from(data.map((v) => Math.max(0, Math.min(255, 205 * (1 + soft * (v / mean - 1))))));
      return { image: await sharp(out, { raw: { width: 512, height: 512, channels: info.channels } }).webp({ quality: 72 }).toBuffer(), left: (205 / 255) ** 2.2 };
    })());
    return shades.get(name);
  };
  const posters = await Promise.all([[0, 0], [1, 0], [0, 1], [1, 1]].map(async ([x, y]) => { const m = sharp(path.join(docs, "interior-assets/textiles/paintings.jpg")), { width: w, height: h } = await m.metadata(), a = Math.floor(w / 2), b = Math.floor(h / 2); return m.extract({ left: x * a, top: y * b, width: a, height: b }).resize(384, 384, { fit: "cover" }).webp({ quality: 80 }).toBuffer(); }));
  const pictures = new Map();
  const picture = async (key) => {
    if (!pictures.has(key)) {
      const [name, n] = key.split("#"), src = name === "posters" ? null : world.textures[name]?.source, c = Array.isArray(src) ? src[+n] : src;
      pictures.set(key, name === "posters" ? posters[+n % 4] : c?.real ? await sharp(c.real.toBuffer("image/png")).resize(name === "jackets" ? 96 : 768, 768, { fit: "inside", withoutEnlargement: true }).webp({ quality: 84 }).toBuffer() : null);
    }
    return pictures.get(key);
  };
  return async (name, buckets, out) => {
    const doc = new Document(), buffer = doc.createBuffer(), root = doc.createNode(name), textures = new Map(); doc.createExtension(EXTTextureWebP).setRequired(true);
    doc.createScene(name).addChild(root);
    const tex = (key, image) => { if (!textures.has(key)) textures.set(key, doc.createTexture(key).setImage(image).setMimeType("image/webp")); return textures.get(key); };
    let triangles = 0;
    for (const b of buckets) {
      const P = new Float32Array(b.positions), sh = b.surface && !b.texture ? await shade(b.surface) : null, C = new Float32Array(b.colors.map((v) => Math.min(1, v / (sh?.left || 1))));
      let geo = new THREE.BufferGeometry(), uv = b.texture ? new Float32Array(b.uvs) : null;
      if (sh) {
        // Laid on from the side a triangle faces, at the surface's own repeat; grain along what is long.
        uv = new Float32Array(P.length / 3 * 2);
        for (let i = 0; i < P.length; i += 9) {
          const e = [0, 1, 2].map((k) => P[i + 3 + k] - P[i + k]), f = [0, 1, 2].map((k) => P[i + 6 + k] - P[i + k]), n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]].map(Math.abs);
          const [a, c] = n[1] >= n[0] && n[1] >= n[2] ? [0, 2] : n[0] >= n[2] ? [2, 1] : [0, 1];
          for (let k = 0; k < 3; k++) { uv[(i / 3 + k) * 2] = P[i + k * 3 + a] / b.meters; uv[(i / 3 + k) * 2 + 1] = P[i + k * 3 + c] / b.meters; }
        }
      }
      geo.setAttribute("position", new THREE.BufferAttribute(P, 3)); geo.setAttribute("color", new THREE.BufferAttribute(C, 3)); if (uv) geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
      geo = b.smooth > 0 ? toCreasedNormals(geo, b.smooth) : (geo.computeVertexNormals(), geo); geo = mergeVertices(geo, 1e-4); triangles += geo.index.count / 3;
      const acc = (arr, type) => doc.createAccessor().setArray(arr).setType(type).setBuffer(buffer);
      const prim = doc.createPrimitive().setAttribute("POSITION", acc(geo.attributes.position.array, "VEC3")).setAttribute("NORMAL", acc(geo.attributes.normal.array, "VEC3")).setAttribute("COLOR_0", acc(geo.attributes.color.array, "VEC3")).setIndices(acc(new Uint32Array(geo.index.array), "SCALAR"));
      if (uv) prim.setAttribute("TEXCOORD_0", acc(geo.attributes.uv.array, "VEC2"));
      const mat = doc.createMaterial(b.texture || b.surface || "").setDoubleSided(true).setRoughnessFactor(b.roughness).setMetallicFactor(b.metalness);
      if (b.emissive) mat.setEmissiveFactor(b.emissive.slice(0, 3).map((v) => Math.min(1, v * Math.min(1, b.emissive[3]))));
      if (b.texture) { const image = await picture(b.texture); if (image) mat.setBaseColorTexture(tex(b.texture, image)); } else if (sh) mat.setBaseColorTexture(tex(b.surface, sh.image));
      if (b.opacity < 1) mat.setAlphaMode("BLEND").setBaseColorFactor([1, 1, 1, b.opacity]);
      root.addChild(doc.createNode().setMesh(doc.createMesh().addPrimitive(prim.setMaterial(mat))));
    }
    await doc.transform(F.dedup(), F.flatten(), F.join(), F.weld(), F.meshopt({ encoder: MeshoptEncoder, level: "medium" }));
    await io.write(out, doc);
    return triangles;
  };
}

const main = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (main) {
  const [worldDir, what, ...rest] = process.argv.slice(2), world = await stageWorld(worldDir);
  if (what === "write") {
    // write <docs dir> [name's beginning ...]: every pick as docs/interior-assets/spawn/trades/<name>.glb, and what they are in pieces.json there.
    const [docs, ...only] = rest, dir = path.join(docs, "interior-assets/spawn/trades"), listed = path.join(dir, "pieces.json"), index = only.length && fs.existsSync(listed) ? JSON.parse(fs.readFileSync(listed)) : {};
    fs.mkdirSync(dir, { recursive: true });
    const machine = await world.load("appliance"), write = await writer({ textures: { ...world.decor.textures, ...machine.textures } }, docs), rooms = new Map();
    for (const [name, pick] of Object.entries(PICKS)) {
      if (only.length && !only.some((o) => name.startsWith(o))) continue;
      try {
        let p;
        if ("appliance" in pick) { const m = { buckets: [] }; machine.mesh(m, 1, { appliance: pick.appliance }); p = { buckets: m.buckets, parts: [] }; }
        else if (pick.floor) {
          // (A stretch of floor two metres square, for its picture and its shine: shop_rooms.mjs lays it.)
          const [surface, meters, color, rough] = pick.floor, o = 2 / meters;
          p = { parts: [], buckets: [{ roughness: rough, metalness: 0, emissive: null, opacity: 1, texture: null, surface, meters, smooth: 0, positions: [-1, 0, 1, 1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, -1, 0, -1], uvs: new Array(12).fill(0), colors: Array(6).fill(world.builder.hexToLinear(color)).flat() }] }; void o;
        } else if (pick.plant) p = { parts: [], buckets: world.builder.collect((g) => world.joinery.joinery(g, 27 + pick.plant[0], 0, 0).plant(0, 0, pick.plant[1])) };
        else {
          const [trade, v, at] = pick.from, key = JSON.stringify([trade, v, pick.over]);
          if (!rooms.has(key)) rooms.set(key, await roomOf(world, trade, v, { plan: v, theme: v, height: CEILING_M, ...pick.over }, 4));
          p = pieceAt(rooms.get(key), at);
          if (!p) throw new Error(`no ${at} in ${trade} ${v}: ${rooms.get(key).pieces.map((q) => q.name).join(", ")}`);
        }
        const all = under(whole(pick.not ? without(p, pick.not) : p)), boards = all.filter((b) => b.texture?.startsWith("marques")), kept = all.filter((b) => !b.texture?.startsWith("marques"));
        const M = sizeOf(kept), mid = [0, 2].map((k) => (M.lo[k] + M.hi[k]) / 2), low = "appliance" in pick ? M.lo[1] : Math.min(0, M.lo[1]);
        const move = (b) => ({ ...b, positions: placed(b.positions, [-mid[0], -low, -mid[1]], 0) }), made = kept.map(move), file = path.join(dir, `${name}.glb`);
        const triangles = await write(name, made, file);
        // (Where the town's own name for a shop was: the shop's own goes there.)
        const signs = boards.map((b) => { const s = sizeOf([move(b)]); return { at: s.lo.map((l, k) => +((l + s.hi[k]) / 2).toFixed(3)), size: [+(s.hi[0] - s.lo[0]).toFixed(3), +(s.hi[1] - s.lo[1]).toFixed(3)] }; }).filter((s) => s.size[0] > 0.3);
        index[name] = { size: M.size, triangles, bytes: fs.statSync(file).size, ...(signs.length ? { signs } : {}) };
        console.log(name, M.size.join("x"), triangles, `${Math.round(index[name].bytes / 1024)} KB`, signs.length ? `sign ${signs[0].size}` : "");
      } catch (e) { console.log(name, "FAILED", e.message.slice(0, 200)); }
    }
    for (const n of Object.keys(index)) if (!PICKS[n]) delete index[n];
    fs.writeFileSync(listed, `${JSON.stringify(Object.fromEntries(Object.entries(index).sort()), null, 1)}\n`);
    // (The page and the city read them as a module.)
    fs.writeFileSync(path.join(docs, "city/trade-pieces.mjs"), `// Written by tools/spawn-kit/trades.mjs (docs/178-trade-rooms.md): the shop pieces from the owner's Spawn town: size [across, up, deep]
// (m), and where the shop's own name goes on it (the middle of the board from its foot, as the model is drawn: its front to +z).
export const TRADE_DIR = "interior-assets/spawn/trades/";
export const TRADE_SIZES = {
${Object.entries(index).sort().map(([n, v]) => `  "${n}": [${v.size.join(", ")}],`).join("\n")}
};
export const TRADE_SIGNS = {
${Object.entries(index).sort().filter(([, v]) => v.signs).map(([n, v]) => `  "${n}": ${JSON.stringify(v.signs)},`).join("\n")}
};
`);
  }
  if (what === "tree") {
    const [trade, v, deep] = rest, R = await roomOf(world, trade, +v || 0, {}, +deep || 3);
    const show = (list, at) => list.forEach((p, i) => { const k = `${at}${i}`; console.log(`${"  ".repeat(k.split(".").length)}${k} ${p.name} ${p.size.map((x) => x.toFixed(2)).join("x")} low ${p.lo.map((x) => x.toFixed(2)).join(",")} at ${p.at.map((x) => x.toFixed(2)).join(",")} turn ${p.turn.toFixed(2)} t ${p.triangles}`); show(p.parts, `${k}.`); });
    show(R.pieces, "");
  }
  if (what === "list" || what === "rooms") {
    const only = what === "rooms" ? rest.slice(1) : rest;
    for (const trade of only.length ? only : Object.keys(TRADES)) for (let v = 0; v < 3; v++) {
      try {
        const R = await roomOf(world, trade, v), kinds = {};
        for (const p of R.pieces) (kinds[`${p.name} ${p.size.map((s) => s.toFixed(1)).join("x")}`] ??= []).push(p.triangles);
        console.log(`${trade} ${v}: ${R.W.toFixed(1)} x ${R.D.toFixed(1)} x ${R.H.toFixed(1)}, ${R.pieces.length} pieces, ${Math.round(R.pieces.reduce((s, p) => s + p.triangles, 0) / 1000)}k triangles, loose ${sizeOf(R.loose).triangles}`);
        if (what === "list" && !process.env.BRIEF) console.log("   " + Object.entries(kinds).map(([k, t]) => `${k}${t.length > 1 ? ` (${t.length})` : ""} ${t[0]}`).join("; "));
        if (what === "rooms") fs.writeFileSync(path.join(rest[0], `${trade}-${v}.json`), JSON.stringify({ ...R, loose: undefined, pieces: R.pieces.map(({ buckets, parts, ...p }) => p) }));
      } catch (e) { console.log(`${trade} ${v}: FAILED ${e.stack.split("\n").slice(0, 3).join(" | ")}`); }
    }
  }
}
