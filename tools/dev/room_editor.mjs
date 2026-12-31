// The Interior Studio on this machine, with what is made in it kept as files (docs/interior-lab):
//   node tools/dev/room_editor.mjs [--port 8794] [--out data/room-modules]
// Serves docs/, and /room-designs: GET the list, GET one, PUT one (only from the studio's own page, only on this machine).
// Each design is <id>.json; what it was before goes to history/ at most every five minutes, twenty of a room.
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(import.meta.url), "../../..");
const ID = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,120}$/, MOST = 6_000_000, EVERY_MS = 5 * 60_000, KEPT = 20;
// The shared furniture library is in the public store: a model is fetched the first time a page asks for it, then kept.
const STORE = "https://djllcgon03ax2.cloudfront.net", KEEP = join(ROOT, "build/room-editor-store"), MODEL = /^\/store(\/interior-library\/[a-f0-9]+\/(?:kiln\/)?[a-z0-9_-]+\.glb)$/, coming = new Map();
async function storeModel(path) {
  const file = join(KEEP, path);
  if (existsSync(file)) return readFileSync(file);
  if (!coming.has(path)) coming.set(path, fetch(STORE + path, { headers: { "user-agent": "asset-fetch/1.0" } }).then(async (a) => {
    if (!a.ok) throw new Error(`the store answered ${a.status}`);
    const bytes = Buffer.from(await a.arrayBuffer());
    mkdirSync(join(file, ".."), { recursive: true }); writeFileSync(`${file}.part`, bytes); renameSync(`${file}.part`, file);
    return bytes;
  }).finally(() => coming.delete(path)));
  return coming.get(path);
}
const TYPES = { ".html": "text/html; charset=utf-8", ".mjs": "text/javascript", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".gltf": "model/gltf+json",
  ".glb": "model/gltf-binary", ".bin": "application/octet-stream", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".wasm": "application/wasm" };

export function keepDesign(out, id, design, now = Date.now()) {
  if (!ID.test(id) || design?.schema !== "kerbside.room_design/1" || design.house?.id !== id || !Array.isArray(design.house.storeys)) throw new Error("not a room design");
  mkdirSync(join(out, "history"), { recursive: true });
  const file = join(out, `${id}.json`), old = () => readdirSync(join(out, "history")).filter((f) => f.startsWith(`${id}@`)).sort();
  if (existsSync(file)) {
    const last = old().at(-1), at = last ? Number(last.slice(id.length + 1, -5)) : 0;
    if (now - at >= EVERY_MS) writeFileSync(join(out, "history", `${id}@${now}.json`), readFileSync(file));
    for (const f of old().slice(0, -KEPT)) rmSync(join(out, "history", f));
  }
  writeFileSync(`${file}.part`, JSON.stringify({ ...design, savedAt: new Date(now).toISOString() }) + "\n");
  renameSync(`${file}.part`, file);
}
export function designs(out) {
  if (!existsSync(out)) return [];
  return readdirSync(out).filter((f) => f.endsWith(".json")).map((f) => { const d = JSON.parse(readFileSync(join(out, f), "utf8")); return { id: d.house.id, name: d.house.name, savedAt: d.savedAt, valid: d.valid, changes: d.changes }; });
}
export function roomEditor({ docs = join(ROOT, "docs"), out = join(ROOT, "data/room-modules") } = {}) {
  return createServer((req, res) => {
    const say = (code, body, type = "application/json") => { res.writeHead(code, { "content-type": type, "cache-control": "no-store" }); res.end(body); };
    try {
      const path = decodeURIComponent(new URL(req.url, "http://local").pathname), host = req.headers.host || "";
      if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) return say(403, "{}");
      const one = path.match(/^\/room-designs\/([^/]+)$/)?.[1];
      if (path === "/") { res.writeHead(302, { location: "/interior-lab/?rooms=1" }); return res.end(); }
      if (path === "/room-designs") return say(200, JSON.stringify({ designs: designs(out) }));
      if (one && req.method === "GET") return ID.test(one) && existsSync(join(out, `${one}.json`)) ? say(200, readFileSync(join(out, `${one}.json`))) : say(404, "{}");
      if (one && req.method === "PUT") {
        if (req.headers.origin !== `http://${host}` || !/^application\/json/.test(req.headers["content-type"] || "")) return say(403, "{}");
        const parts = []; let size = 0;
        req.on("data", (c) => { size += c.length; if (size > MOST) req.destroy(); else parts.push(c); });
        req.on("end", () => { try { keepDesign(out, one, JSON.parse(Buffer.concat(parts).toString("utf8"))); say(200, JSON.stringify({ kept: one })); } catch (error) { say(400, JSON.stringify({ error: error.message })); } });
        return undefined;
      }
      if (req.method !== "GET" && req.method !== "HEAD") return say(405, "{}");
      const model = path.match(MODEL)?.[1];
      if (model) { storeModel(model).then((bytes) => say(200, bytes, "model/gltf-binary"), (error) => say(502, JSON.stringify({ error: error.message }))); return undefined; }
      let file = resolve(docs, `.${path}`);
      if (file !== docs && !file.startsWith(docs + sep)) return say(403, "{}");
      if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
      if (!existsSync(file)) return say(404, "not found", "text/plain");
      return say(200, readFileSync(file), TYPES[extname(file).toLowerCase()] || "application/octet-stream");
    } catch (error) { return say(400, JSON.stringify({ error: error.message })); }
  });
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (name, usual) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : usual; };
  const port = Number(arg("port", process.env.PORT || 8794)), out = resolve(ROOT, arg("out", "data/room-modules"));
  roomEditor({ out }).listen(port, "127.0.0.1", () => console.log(`Interior Studio: http://127.0.0.1:${port}/interior-lab/?rooms=1   kept in ${out}`));
}
