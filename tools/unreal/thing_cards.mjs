// The pictures of what you own, on the tiles of your inventory and your vault (docs/222-inventory-and-vault.md): every thing of
// rules.json that has a model in the web version (docs/city/objects.json), taken as the home editor's cards are
// (tools/unreal/home_cards.mjs), and kept in one file, server/live/homes/things.bin: the length of its list in four bytes,
// {thing: [from, bytes]}, the JPEGs. Things of one model share a picture. (Clothes have theirs in the game: Garments/Cards.)
//
//   node tools/unreal/thing_cards.mjs
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { bindingOf } from "../../docs/city/objects.mjs";
import { PAGE } from "./home_cards.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url)), OUT = join(ROOT, "server/live/homes/things.bin"), MODELS = join(ROOT, "docs/city/models/objects"), CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const read = (f) => JSON.parse(readFileSync(join(ROOT, f), "utf8")), O = read("docs/city/objects.json"), R = read("docs/city/rules.json"), things = {};
//: (A plain carton that only its label tells apart, as the box of nails is, has no picture but its sign.)
for (const [id, it] of Object.entries(R.items)) { if (!it?.name || it.service || (it.wear && !it.real)) continue; const b = bindingOf(O, id), a = b?.asset; if (a && b.status !== "label_required" && existsSync(join(MODELS, O.assets[a]?.file || "-"))) things[id] = a; }
const list = [...new Set(Object.values(things))].map((mesh) => ({ mesh, look: "stands" })), got = new Map();
// (Its models are packed, and each has its plainer selves for further off in it: the nearest alone is taken.)
const page = PAGE.replace('const small = ', 'import { MeshoptDecoder } from "/meshopt.js"; const small = ').replace("load = new GLTFLoader();", "load = new GLTFLoader(); load.setMeshoptDecoder(MeshoptDecoder);")
  .replace('".glb")).scene, box', '".glb")).scene.clone(), _ = (() => { const far = []; g.traverse((n) => { if (/^(far|low|mid)(_\\d+)?$/.test(n.name)) far.push(n); }); for (const n of far) n.removeFromParent(); g.updateMatrixWorld(true); })(), box');
if (!page.includes("setMeshoptDecoder") || !page.includes("removeFromParent(); g.updateMatrixWorld")) throw new Error("home_cards.mjs has another page now");
let end; const ended = new Promise((r) => { end = r; });
const server = createServer((q, a) => {
  const u = decodeURIComponent(q.url.split("?")[0]);
  if (q.method === "POST") { let b = ""; q.on("data", (c) => { b += c; }); q.on("end", () => { a.end("ok"); if (u === "/done") return end(); const c = JSON.parse(b); got.set(c.mesh, c); }); return; }
  if (u === "/") { a.setHeader("content-type", "text/html"); return a.end(page); } if (u === "/list") return a.end(JSON.stringify(list));
  const m = /^\/glb\/([A-Za-z0-9_.-]+)\.glb$/.exec(u), t = /^\/three\/([a-zA-Z0-9_./-]+\.js)$/.exec(u), f = u === "/meshopt.js" ? join(ROOT, MESHOPT()) : m && O.assets[m[1]] ? join(MODELS, O.assets[m[1]].file) : t && !t[1].includes("..") ? join(ROOT, "docs/vendor/three-0.160.0", t[1]) : null;
  if (!f || !existsSync(f)) { a.statusCode = 404; return a.end(); } a.setHeader("content-type", f.endsWith(".js") ? "text/javascript" : "application/octet-stream"); a.end(readFileSync(f));
});
function MESHOPT() { return "docs/vendor/three-0.160.0/examples/jsm/libs/meshopt_decoder.module.js"; }
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const own = mkdtempSync(join(tmpdir(), "thing-cards-")), chrome = spawn(CHROME, ["--headless=new", "--use-angle=metal", "--no-first-run", "--disable-extensions", `--user-data-dir=${own}`, `http://127.0.0.1:${server.address().port}/`], { stdio: "ignore" }), late = setTimeout(end, 240_000);
await ended; clearTimeout(late); chrome.kill(); server.close(); await new Promise((r) => { chrome.once("exit", r); setTimeout(r, 3000); }); rmSync(own, { recursive: true, force: true, maxRetries: 5 });
const where = new Map(), parts = [], at = {}; let n = 0;
for (const [mesh, c] of got) if (c.jpg) { const b = Buffer.from(c.jpg, "base64"); where.set(mesh, [n, b.length]); parts.push(b); n += b.length; } else console.error(mesh, c.error);
for (const [id, mesh] of Object.entries(things)) if (where.has(mesh)) at[id] = where.get(mesh);
if (!parts.length) throw new Error("no pictures");
const head = Buffer.from(JSON.stringify(at)), size = Buffer.alloc(4); size.writeUInt32LE(head.length); writeFileSync(OUT, Buffer.concat([size, head, ...parts]));
console.log(JSON.stringify({ things: Object.keys(at).length, pictures: parts.length, of: list.length, bytes: n }));
