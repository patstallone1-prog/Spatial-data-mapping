// The pictures on the home editor's cards (docs/217-home-editor.md): each piece of tools/unreal/home-pieces.json from a little
// above and to one side, on light plain ground. Drawn here once by three.js in a headless Chrome and kept in one file,
// server/live/homes/cards.bin (its length in four bytes, {mesh: [from, bytes]}, the JPEGs), which the helper reads from
// (server/live/home-editor.mjs cardOf). While each is looked at, the colour most of it has is found, and where many pieces of a
// kind are called the same they are told apart by it: "Red sofa", "Grey three-seat sofa".
//
//   node tools/unreal/home_cards.mjs <folder of the new homes' pieces> --own      (docs/230-homes.md: home-pieces-2.json, cards-2.bin)
//   node tools/unreal/home_cards.mjs <folder of home_*.glb> [--names]      --names: only the names again, from the colours kept
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url)), OWN = process.argv.includes("--own"), LIST = join(ROOT, `tools/unreal/home-pieces${OWN ? "-2" : ""}.json`), OUT = join(ROOT, `server/live/homes/cards${OWN ? "-2" : ""}.bin`);
const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
export const WIDE = 288, HIGH = 240;
//: Hung on a wall: seen nearly from the front. Lying on the floor: from higher up. Hanging from the ceiling: no ground under it.
//: Not to choose, though some stand in the city's homes: frames with nothing in them (the kit's prints did not come with it), and what
//: turned out, looked at, to be another thing than its maker called it (a hood for a cooker, a wall lamp for a ceiling's), broken, or a maker's advertisement.
const EMPTY = /^(spawn_home_picture_|ecoforms|objaverse:(bf00dec4|e9d8ae0a|ab9d2fc6|ae0cd279|aae4f51f|bc547563|088a66f7|f8578c4d|91913b6a|8f7645b3|e3182c14|7aefb536|8e183b51|da2ad3a1|cb486920|1052ae99|07fb4d36|0fc91c47|2ee2bc87|b3eeaeb0|96a418be|edc8c38a|25a6a801|76c39141|da5bab90|004fb4d7|ca51728a|0641e66e|ca0cbf64|116f49c2|f24594ec|0b4d3857|1631526a|b7e148b7|61fb8d4e|0febe1e7|cafbd477|1efc1cbd|0a7d1c7f|812e6f81|1034cd8e|0c51ccb7|d4a1d090|a06b6613))/, LONGEST_M = 3.2;
const HUNG = ["wall_art", "mirror", "wall_clock", "towel"], LAID = ["rug", "remote", "cutting_board", "book", "plate"], OVERHEAD = ["ceiling_lamp"];

export const PAGE = `<!doctype html><script type="importmap">{"imports":{"three":"/three/three.module.min.js"}}</script><script type="module">
import * as T from "three"; import { GLTFLoader } from "/three/examples/jsm/loaders/GLTFLoader.js";
const W = ${WIDE} * 2, H = ${HIGH} * 2, r = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); r.setSize(W, H); r.shadowMap.enabled = true; r.shadowMap.type = T.PCFSoftShadowMap; r.toneMapping = T.NoToneMapping;
const scene = new T.Scene(), ground = new T.Color("#e6e3dc"), cam = new T.PerspectiveCamera(20, W / H, 0.01, 200), sun = new T.DirectionalLight(0xffffff, 2.1), sky = new T.HemisphereLight(0xffffff, 0xcfc8bd, 1.9), floor = new T.Mesh(new T.PlaneGeometry(1, 1), new T.ShadowMaterial({ opacity: 0.2 }));
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.radius = 5; scene.add(sun, sun.target, sky, floor);
const small = Object.assign(document.createElement("canvas"), { width: W / 2, height: H / 2 }), pen = small.getContext("2d", { willReadFrequently: true }), load = new GLTFLoader();
const word = (R, G, B) => { const a = Math.max(R, G, B) / 255, b = Math.min(R, G, B) / 255, s = a ? (a - b) / a : 0, d = a - b; let h = 0; if (d) { const q = [R / 255, G / 255, B / 255]; h = a === q[0] ? ((q[1] - q[2]) / d + 6) % 6 : a === q[1] ? (q[2] - q[0]) / d + 2 : (q[0] - q[1]) / d + 4; h *= 60; }
  if (a < 0.2) return "black"; if (s < 0.14) return a > 0.82 ? "white" : a < 0.34 ? "dark grey" : "grey"; if (h < 12 || h >= 345) return s < 0.35 ? (a > 0.7 ? "pink" : "brown") : a < 0.42 ? "dark red" : "red";
  if (h < 46) return s < 0.34 ? (a > 0.72 ? "cream" : "grey-brown") : a < 0.4 ? "dark brown" : h < 26 && s > 0.7 && a > 0.7 ? "orange" : a > 0.78 && s < 0.55 ? "light brown" : a > 0.85 && h > 38 ? "yellow" : "brown"; if (h < 68) return s < 0.3 ? "cream" : a < 0.5 ? "olive" : "yellow"; if (h < 165) return "green"; if (h < 195) return "turquoise"; if (h < 255) return a < 0.4 ? "dark blue" : "blue"; if (h < 300) return "purple"; return "pink"; };
const list = await (await fetch("/list")).json();
for (const q of list) {
  let out = { mesh: q.mesh };
  try {
    const g = (await load.loadAsync("/glb/" + q.mesh + ".glb")).scene, box = new T.Box3().setFromObject(g), c = box.getCenter(new T.Vector3()), size = box.getSize(new T.Vector3());
    g.traverse((m) => { if (m.isMesh) { m.castShadow = true; for (const k of [m.material].flat()) { k.metalness = Math.min(k.metalness ?? 0, 0.15); k.roughness = Math.max(k.roughness ?? 1, 0.55); k.side = T.DoubleSide; k.emissive?.set(0); k.emissiveMap = null; if (k.map) k.map.anisotropy = 8; } } }); scene.add(g);
    const from = new T.Vector3(...(q.look === "hung" ? [0.35, 0.12, 1] : q.look === "laid" ? [0.35, 1.25, 1] : q.look === "over" ? [0.5, 0.05, 1] : [0.72, 0.62, 1])).normalize();
    // As near as shows all of it, in the middle.
    const at = c.clone(); let far = 1; cam.up.set(0, 1, 0);
    for (let k = 0; k < 24; k += 1) { cam.position.copy(at).addScaledVector(from, far * size.length() * 2.4); cam.lookAt(at); cam.updateMatrixWorld(); let x0 = 9, x1 = -9, y0 = 9, y1 = -9; for (let i = 0; i < 8; i += 1) { const v = new T.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(cam); x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); }
      far *= Math.max((x1 - x0) / 2, (y1 - y0) / 2) / 0.86; const d = far * size.length() * 2.4 * Math.tan(Math.PI / 18), R = new T.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), U = new T.Vector3().setFromMatrixColumn(cam.matrixWorld, 1); at.addScaledVector(R, ((x0 + x1) / 2) * d * (W / H)).addScaledVector(U, ((y0 + y1) / 2) * d); }
    // What colour most of it is, by its pictures alone.
    const own = new Map(); floor.visible = false; g.traverse((m) => { if (m.isMesh) { own.set(m, m.material); const f = (k) => new T.MeshBasicMaterial({ map: k.map, color: k.color, side: T.DoubleSide, vertexColors: k.vertexColors, alphaTest: k.alphaTest }); m.material = Array.isArray(m.material) ? m.material.map(f) : f(m.material); } });
    scene.background = new T.Color(1, 0, 1); r.render(scene, cam); pen.imageSmoothingEnabled = false; pen.drawImage(r.domElement, 0, 0, W / 2, H / 2); const px = pen.getImageData(0, 0, W / 2, H / 2).data, n = {}; let all = 0; for (let i = 0; i < px.length; i += 4) { if (px[i] > 250 && px[i + 1] < 5 && px[i + 2] > 250) continue; const w = word(px[i], px[i + 1], px[i + 2]); n[w] = (n[w] || 0) + 1; all += 1; }
    out.colours = Object.entries(n).map(([w, k]) => [w, Math.round((k / all) * 100)]).sort((a, b) => b[1] - a[1]).slice(0, 3); { const t = Object.assign(document.createElement("canvas"), { width: 16, height: 14 }).getContext("2d"); t.drawImage(small, 0, 0, 16, 14); out.tiny = [...t.getImageData(0, 0, 16, 14).data].filter((_, i) => i % 4 < 3); } for (const [m, k] of own) m.material = k;
    const L = size.length(); floor.visible = q.look === "stands" || q.look === "laid"; floor.scale.setScalar(L * 12); floor.position.set(c.x, box.min.y - 0.001, c.z); sun.position.copy(c).add(new T.Vector3(-0.55 * L * 2, 1.5 * L * 2, 0.9 * L * 2)); sun.target.position.copy(c); const s = sun.shadow.camera; s.left = s.bottom = -L; s.right = s.top = L; s.near = 0.01; s.far = L * 7; s.updateProjectionMatrix(); sun.shadow.normalBias = L * 0.004;
    scene.background = ground; r.render(scene, cam); pen.imageSmoothingEnabled = true; pen.imageSmoothingQuality = "high"; pen.drawImage(r.domElement, 0, 0, W / 2, H / 2); out.jpg = small.toDataURL("image/jpeg", 0.82).split(",")[1];
    scene.remove(g); g.traverse((m) => { if (m.isMesh) { m.geometry.dispose(); for (const k of [m.material].flat()) { k.map?.dispose(); k.dispose(); } } });
  } catch (e) { out.error = String(e); }
  await fetch("/card", { method: "POST", body: JSON.stringify(out) });
}
await fetch("/done", { method: "POST" });
</script>`;

//: ``pieces`` named so that those of a kind can be told apart: by colour, then by how many sit or sleep on it, then by its size.
export function named(pieces, called, kinds) {
  const list = Object.entries(pieces), up = (s) => s[0].toUpperCase() + s.slice(1), HUES = /\b(black|white|blue|red|green|yellow|pink|brown|grey|gray|orange|purple|cream|beige|turquoise|olive|wooden|dark|light|leather)\b/i;
  const seats = ([, p]) => (p.kind === "sofa" ? (p.size[0] < 1.3 ? "" : p.size[0] < 1.75 ? "two-seat" : p.size[0] < 2.45 ? "three-seat" : "long") : p.kind === "bed" ? (p.size[0] < 1.25 ? "single" : "double") : p.kind === "bench" && p.size[0] > 1.5 ? "long" : "");
  for (const e of list) { const p = e[1], own = called(e), kind = kinds[p.kind], low = /^TV/.test(kind) ? kind : kind.toLowerCase(), before = own.slice(0, own.length - kind.length).trim().toLowerCase(), c = (["bed", "dining_chair", "desk", "bookshelf"].includes(p.kind) && p.colours?.find((q) => q[1] >= 20 && !/brown|cream|white|grey|black/.test(q[0]))?.map((v, i) => (i ? 100 : v))) || p.colours?.[0]; p.name = up([HUES.test(own) || !c || c[1] < 45 ? (p.kind === "rug" && c ? "patterned" : "") : c[0], before, seats(e), low].filter(Boolean).join(" ")); }
  // (Still the same: the widest, highest or smallest of them says so.)
  const SMALL = /^small /i; const same = new Map(); for (const [, p] of list) { const k = p.name; if (!same.has(k)) same.set(k, []); same.get(k).push(p); }
  for (const all of same.values()) if (all.length > 1) {
    const big = (p) => p.size[0] * p.size[1] * p.size[2], tall = (p) => p.size[1] / Math.max(p.size[0], p.size[2]), put = (p, w) => { if (!p.said && !SMALL.test(kinds[p.kind])) { p.said = true; p.name = up(`${w} ${p.name[0].toLowerCase()}${p.name.slice(1)}`.replace(/ tV/, " TV")); } }, by = [...all].sort((a, b) => big(a) - big(b));
    if (big(by.at(-1)) > big(by.at(-2)) * 1.25) put(by.at(-1), "large"); if (by.length > 1 && big(by[0]) * 1.25 < big(by[1])) put(by[0], "small"); const t = all.filter((p) => !p.said).sort((a, b) => tall(a) - tall(b)); if (t.length > 1) { if (tall(t.at(-1)) > tall(t.at(-2)) * 1.15) put(t.at(-1), "tall"); if (tall(t[0]) * 1.15 < tall(t[1]) && !t[0].said) put(t[0], "low"); }
  }
  for (const [, p] of list) delete p.said; return pieces;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const folder = process.argv[2], only = process.argv.includes("--names"), doc = JSON.parse(readFileSync(LIST, "utf8")), { called } = await import("./home_pieces.mjs");
  if (!folder) { console.error("home_cards.mjs <folder of home_*.glb> [--names]"); process.exit(2); }
  if (!only) {
    const look = (k) => (HUNG.includes(k) ? "hung" : LAID.includes(k) ? "laid" : OVERHEAD.includes(k) ? "over" : "stands"), list = Object.values(doc.pieces).filter((p) => !OWN || !p.hidden).map((p) => ({ mesh: p.mesh, look: look(p.kind) })), got = new Map(); let end; const ended = new Promise((r) => { end = r; });
    const type = (f) => (f.endsWith(".js") ? "text/javascript" : "application/octet-stream"), server = createServer((q, a) => {
      const u = decodeURIComponent(q.url.split("?")[0]); if (q.method === "POST") { let b = ""; q.on("data", (c) => { b += c; }); q.on("end", () => { a.end("ok"); if (u === "/done") return end(); const c = JSON.parse(b); got.set(c.mesh, c); if (c.error) console.log(c.mesh, c.error); if (got.size % 50 === 0) console.log(got.size, list.length); }); return; }
      if (u === "/") { a.setHeader("content-type", "text/html"); return a.end(PAGE); } if (u === "/list") return a.end(JSON.stringify(list));
      const m = /^\/glb\/((?:home|piece)_[a-z0-9_]+\.glb)$/.exec(u), t = /^\/three\/([a-zA-Z0-9_./-]+\.js)$/.exec(u), f = m ? join(folder, OWN ? basename(Object.values(doc.pieces).find((p) => `${p.mesh}.glb` === m[1])?.model || "none") : m[1]) : t && !t[1].includes("..") ? join(ROOT, "docs/vendor/three-0.160.0", t[1]) : null; if (!f || !existsSync(f)) { a.statusCode = 404; return a.end(); } a.setHeader("content-type", type(f)); a.end(readFileSync(f));
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r)); const own = mkdtempSync(join(tmpdir(), "home-cards-")), chrome = spawn(CHROME, ["--headless=new", "--use-angle=metal", "--no-first-run", "--disable-extensions", `--user-data-dir=${own}`, `http://127.0.0.1:${server.address().port}/`], { stdio: "ignore" });
    const late = setTimeout(end, 600_000); await ended; clearTimeout(late); chrome.kill(); server.close(); await new Promise((r) => { chrome.once("exit", r); setTimeout(r, 3000); }); rmSync(own, { recursive: true, force: true, maxRetries: 5 });
    const at = {}, parts = [], tiny = new Map(); let n = 0; for (const p of Object.values(doc.pieces)) { const c = got.get(p.mesh); if (c?.colours) p.colours = c.colours; if (c?.tiny) tiny.set(p, c.tiny); if (!c?.jpg) continue; const b = Buffer.from(c.jpg, "base64"); at[p.mesh] = [n, b.length]; parts.push(b); n += b.length; }
    // (Twins: of several that look the same only the first is offered. So with what nobody would want: EMPTY.)
    const seen = []; if (!OWN) for (const [id, p] of Object.entries(doc.pieces)) { const t = tiny.get(p); delete p.hidden; if (EMPTY.test(id) || Math.max(...p.size) > LONGEST_M || seen.some((q) => q.kind === p.kind && tiny.get(q).reduce((s, v, i) => s + Math.abs(v - t[i]), 0) / t.length < 2.2)) p.hidden = true; else if (t) seen.push(p); }
    const head = Buffer.from(JSON.stringify(at)), size = Buffer.alloc(4); size.writeUInt32LE(head.length); writeFileSync(OUT, Buffer.concat([size, head, ...parts])); console.log(JSON.stringify({ pictures: parts.length, of: list.length, bytes: n }));
  }
  if (OWN) {
    // (By what one sees most of, and a number where several are called the same.)
    const said = new Map(); for (const p of Object.values(doc.pieces)) { const c = p.colours?.[0]?.[0]; delete p.colours; if (p.hidden || !c) continue; const word = p.name.replace(/ \d+$/, "").match(/(corner sofa|single bed)$/)?.[0] || (doc.kinds[p.kind] || JSON.parse(readFileSync(join(ROOT, "tools/unreal/home-pieces.json"), "utf8")).kinds[p.kind] || p.kind).toLowerCase(), name = `${c[0].toUpperCase()}${c.slice(1).replace("grey", "gray")} ${word}`.replace("Grey", "Gray"), n = (said.get(name) || 0) + 1; said.set(name, n); p.name = n > 1 ? `${name} ${n}` : name; }
    writeFileSync(LIST, `{\n  "v": 2,\n  "kinds": ${JSON.stringify(doc.kinds)},\n  "pieces": {\n${Object.entries(doc.pieces).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(",\n")}\n  }\n}\n`);
  } else named(doc.pieces, ([id, p]) => called({ id, attribution: p.by }, p.kind), doc.kinds);
  if (!OWN) writeFileSync(LIST, `${JSON.stringify(doc).replace(/("(?:[^"\\]|\\.)*":\{"kind")/g, "\n$1")}\n`);
}
