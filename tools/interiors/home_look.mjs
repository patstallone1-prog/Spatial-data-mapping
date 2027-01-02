#!/usr/bin/env node
// Standing in a home's rooms, without the city or Unreal: every room from its way in and back from its far corner, at the eye's
// height, and each floor's plan, on one sheet a floor (docs/221-homes.md).
//
//     node tools/interiors/home_look.mjs --out DIR house.json[.gz] ... [--rooms living,kitchen] [--raw]
//
// --raw: as the file has it, without the page's layout rules. The furniture's models are fetched once and kept in KB_LOOK_STORE.
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."), DOCS = path.join(ROOT, "docs"), STORE = "https://djllcgon03ax2.cloudfront.net";
const KEPT = process.env.KB_LOOK_STORE || path.join(ROOT, "build/room-editor-store"), PIECES = process.env.KB_LOOK_PIECES || "";
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".glb": "model/gltf-binary", ".gltf": "model/gltf+json", ".wasm": "application/wasm" };
const args = process.argv.slice(2), opt = { out: "", rooms: null, raw: false, files: [] };
for (let i = 0; i < args.length; i++) { const a = args[i]; if (a === "--out") opt.out = args[++i]; else if (a === "--rooms") opt.rooms = args[++i].split(","); else if (a === "--raw") opt.raw = true; else opt.files.push(a); }
if (!opt.out || !opt.files.length) { console.error("home_look.mjs --out DIR house.json ..."); process.exit(2); }
fs.mkdirSync(opt.out, { recursive: true });

const coming = new Map();
async function fromStore(rel) {
  const own = PIECES && path.join(PIECES, `home_${path.basename(rel)}`), file = path.join(KEPT, rel);
  for (const f of [own, file]) if (f && fs.existsSync(f)) return fs.readFileSync(f);
  if (!coming.has(rel)) coming.set(rel, fetch(STORE + "/" + rel, { headers: { "user-agent": "asset-fetch/1.0" } }).then(async (a) => {
    if (!a.ok) throw new Error(`store ${a.status} ${rel}`); const b = Buffer.from(await a.arrayBuffer());
    fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, b); return b; }));
  return coming.get(rel);
}
const server = http.createServer(async (q, a) => {
  try {
    const p = decodeURIComponent(new URL(q.url, "http://x").pathname), type = TYPES[path.extname(p)] || "application/octet-stream";
    if (p.startsWith("/store/")) { const b = await fromStore(p.slice(7)); a.writeHead(200, { "content-type": type }).end(b); return; }
    const f = path.join(DOCS, p); if (!f.startsWith(DOCS) || !fs.existsSync(f)) { a.writeHead(404).end(); return; }
    a.writeHead(200, { "content-type": type }).end(fs.readFileSync(f));
  } catch (e) { a.writeHead(502).end(String(e.message)); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));

const profile = fs.mkdtempSync(path.join(os.tmpdir(), "home-look-")), chromePath = process.env.KB_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const chrome = spawn(chromePath, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--hide-scrollbars", "--window-size=980,640", "--use-angle=metal", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const ws = await new Promise((done, fail) => { let s = ""; chrome.stderr.on("data", (d) => { s += d; const m = /DevTools listening on (ws:\S+)/.exec(s); if (m) done(m[1]); }); chrome.on("exit", () => fail(new Error("chrome ended: " + s.slice(-400)))); });
const socket = new WebSocket(ws); await new Promise((r) => socket.addEventListener("open", r));
let n = 0; const waiting = new Map(); socket.addEventListener("message", (m) => { const d = JSON.parse(m.data); if (d.id) { waiting.get(d.id)?.(d); waiting.delete(d.id); } else if (d.method === "Runtime.exceptionThrown") console.error("page:", d.params.exceptionDetails.exception?.description?.slice(0, 500)); });
const send = (method, params = {}, sessionId) => new Promise((done, fail) => { const id = ++n; waiting.set(id, (d) => (d.error ? fail(new Error(d.error.message)) : done(d.result))); socket.send(JSON.stringify({ id, method, params, sessionId })); });
const { targetId } = await send("Target.createTarget", { url: "about:blank" }), { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
await send("Runtime.enable", {}, sessionId); await send("Page.enable", {}, sessionId);
const run = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || "page error"); return r.result.value; };
await send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/inferred-interiors/look.html` }, sessionId);
for (let i = 0; i < 100 && !(await run("Boolean(window.ready)")); i++) await new Promise((r) => setTimeout(r, 100));

//: A floor's plan as a picture (SVG drawn in the page).
const COLOURS = { living: "#f4dfb8", dining: "#f0cfa0", kitchen: "#cfe3c6", hallway: "#e6e6e6", foyer: "#e6e6e6", stair: "#c9b79c", bedroom: "#c9d8ef", primary_bedroom: "#b5c8ea", full_bathroom: "#bfe5ea", toilet: "#bfe5ea", closet: "#ddd0e6", utility: "#d8d8c0", office: "#f0c9c9", garage: "#bbb" };
const svgOf = (h, f) => {
  const c = f.footprint.coordinates[0], xs = c.map((p) => p[0]), zs = c.map((p) => p[1]), x0 = Math.min(...xs) - .5, z0 = Math.min(...zs) - .5, w = Math.max(...xs) - x0 + .5, d = Math.max(...zs) - z0 + .5;
  const P = (g) => g.coordinates.map((r) => "M" + r.map((p) => p.map((v) => v.toFixed(3)).join(",")).join("L") + "Z").join("");
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${z0} ${w} ${d}" width="${Math.round(w * 60)}" height="${Math.round(d * 60)}"><rect x="${x0}" y="${z0}" width="${w}" height="${d}" fill="#fff"/><path d="${P(f.footprint)}" fill="#999"/>`;
  for (const r of f.rooms) s += `<path d="${P(r.polygon)}" fill="${COLOURS[r.kind] || "#eee"}"/>`;
  for (const st of h.stairs) if (st.from_level === f.level) for (const q of st.steps) s += `<path d="${P(q.footprint)}" fill="none" stroke="#765" stroke-width=".02"/>`;
  for (const w2 of f.walls) { const g = w2.segment.coordinates; s += `<path d="M${g.map((p) => p.join(",")).join("L")}" stroke="#222" stroke-width="${w2.thickness_m || .1}" fill="none"/>`; }
  for (const o of f.openings) { const g = o.segment.coordinates; s += `<path d="M${g.map((p) => p.join(",")).join("L")}" stroke="${o.entrance ? "#d00" : o.type === "full_access" ? "#fff8" : "#fff"}" stroke-width=".13" fill="none"/>`; }
  for (const o of (h.envelope?.windows || [])) { if (o.v > f.elevation_m + f.height_m - .2 || o.v + o.h < f.elevation_m + .2) continue; const a = c[o.edge], b = c[o.edge + 1]; if (!a || !b) continue; const L = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; s += `<path d="M${a[0] + u[0] * o.u},${a[1] + u[1] * o.u}L${a[0] + u[0] * (o.u + o.w)},${a[1] + u[1] * (o.u + o.w)}" stroke="#29f" stroke-width=".16"/>`; }
  for (const o of f.objects) { const k = o.support?.kind; if (!o.footprint || o.role === "ceiling_lamp") continue; const t = (o.rotation_deg || 0) * Math.PI / 180, x = o.position_m[0], z = o.position_m[2]; s += `<path d="${P(o.footprint)}" fill="${o.role === "rug" ? "#a5532233" : k === "floor" ? "#8b5e3c99" : "#fff9"}" stroke="#432" stroke-width=".015"/>`; if (k === "floor" && o.role !== "rug") s += `<path d="M${x},${z}l${-Math.sin(t) * o.size_m[2] * .5},${Math.cos(t) * o.size_m[2] * .5}" stroke="#c00" stroke-width=".03"/>`; if (k === "floor" && o.size_m[0] > .4) s += `<text x="${x}" y="${z}" font-size=".16" text-anchor="middle" font-family="sans-serif">${o.role.replaceAll("_", " ")}</text>`; }
  for (const r of f.rooms) { const q = r.polygon.coordinates[0].slice(0, -1), x = q.reduce((t, p) => t + p[0], 0) / q.length, z = q.reduce((t, p) => t + p[1], 0) / q.length; s += `<text x="${x}" y="${z}" font-size=".26" font-weight="bold" text-anchor="middle" fill="#036" font-family="sans-serif">${r.kind} ${r.area_m2.toFixed(1)}</text>`; }
  return s + "</svg>";
};
//: Pictures put together on one sheet, in the page.
const sheet = (cells, across) => run(`(async()=>{const cells=${JSON.stringify(cells)},A=${across},w=640,h=400,c=document.createElement('canvas'),R=Math.ceil(cells.length/A);c.width=w*A;c.height=(h+22)*R;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.font='15px sans-serif';
for(const [i,q] of cells.entries()){const im=new Image();im.src=q.svg?'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(q.svg):q.jpg;await im.decode();const x=(i%A)*w,y=Math.floor(i/A)*(h+22),k=Math.min(w/im.width,h/im.height);g.drawImage(im,x+(w-im.width*k)/2,y+22,im.width*k,h===0?0:im.height*k);g.fillStyle='#000';g.fillText(q.title,x+6,y+16);}
return c.toDataURL('image/jpeg',.82);})()`);
const write = (f, url) => fs.writeFileSync(f, Buffer.from(url.split(",")[1], "base64"));

let failed = 0;
try {
  for (const file of opt.files) {
    const raw = fs.readFileSync(file), house = JSON.parse(raw[0] === 0x1f ? gunzipSync(raw) : raw), name = path.basename(file).replace(/\.json(\.gz)?$/, "");
    const made = await run(`look.load(${JSON.stringify(house)},${opt.raw ? "{rules:false,swap:false}" : "{}"})`);
    if (made.errors.length) { console.error(`${name}: ${made.errors.length} models failed: ${made.errors.slice(0, 3).map((e) => e.id + " " + e.message).join("; ")}`); failed++; }
    for (const level of [...new Set(made.rooms.map((r) => r.level))]) {
      const { f, house: shown } = await run(`look.plan(${level})`), cells = [{ svg: svgOf(shown, f), title: `${name} floor ${level}` }];
      for (const r of made.rooms.filter((q) => q.level === level && q.kind !== "stair" && (!opt.rooms || opt.rooms.includes(q.kind)))) {
        const v = await run(`look.views(${level},${JSON.stringify(r.id)})`);
        for (const [i, l] of v.looks.entries()) cells.push({ jpg: await run(`look.shot(${JSON.stringify({ ...l, y: v.y })})`), title: `${r.kind} ${r.area.toFixed(1)} m2 ${i ? "back" : "in"}${v.stuck ? " NO PLACE TO STAND" : ""}` });
      }
      write(path.join(opt.out, `${name}-f${level}.jpg`), await sheet(cells, 3)); console.log(path.join(opt.out, `${name}-f${level}.jpg`), cells.length);
    }
  }
} finally { socket.close(); chrome.kill(); server.close(); await new Promise((r) => setTimeout(r, 300)); fs.rmSync(profile, { recursive: true, force: true }); }
process.exit(failed ? 1 : 0);
