// A page of docs/ in a headless Chrome of its own, for the small looking tools (home_look.mjs, shelf_sheet.mjs). Models named /store/...
// are fetched once and kept; KB_LOOK_PIECES: a folder with the pieces as the game has them (tools/unreal/home_pieces.mjs), taken first.
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DOCS = path.join(ROOT, "docs"), STORE = "https://djllcgon03ax2.cloudfront.net";
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".glb": "model/gltf-binary", ".gltf": "model/gltf+json", ".wasm": "application/wasm" };

export async function openPage(address) {
  const kept = process.env.KB_LOOK_STORE || path.join(ROOT, "build/room-editor-store"), pieces = process.env.KB_LOOK_PIECES || "", coming = new Map();
  const fromStore = async (rel) => {
    const file = path.join(kept, rel); if (fs.existsSync(file)) return fs.readFileSync(file);
    if (!coming.has(rel)) coming.set(rel, fetch(`${STORE}/${rel}`, { headers: { "user-agent": "asset-fetch/1.0" } }).then(async (a) => { if (!a.ok) throw new Error(`store ${a.status} ${rel}`); const b = Buffer.from(await a.arrayBuffer()); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, b); return b; }));
    return coming.get(rel);
  };
  const server = http.createServer(async (q, a) => {
    try {
      const p = decodeURIComponent(new URL(q.url, "http://x").pathname), type = TYPES[path.extname(p)] || "application/octet-stream";
      const own = p.startsWith("/store/homes/") && pieces ? path.join(pieces, path.basename(p)) : ""; if (own && fs.existsSync(own)) { a.writeHead(200, { "content-type": type }).end(fs.readFileSync(own)); return; }
      if (p.startsWith("/store/")) { const b = await fromStore(p.slice(7)); a.writeHead(200, { "content-type": type }).end(b); return; }
      const f = p.startsWith("/pieces/") ? path.join(pieces, path.basename(p)) : path.join(DOCS, p);
      if (!fs.existsSync(f)) { a.writeHead(404).end(); return; } a.writeHead(200, { "content-type": type }).end(fs.readFileSync(f));
    } catch (e) { a.writeHead(502).end(String(e.message)); }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "home-look-")), program = process.env.KB_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const chrome = spawn(program, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--hide-scrollbars", "--window-size=980,640", "--use-angle=metal", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  const ws = await new Promise((done, fail) => { let s = ""; chrome.stderr.on("data", (d) => { s += d; const m = /DevTools listening on (ws:\S+)/.exec(s); if (m) done(m[1]); }); chrome.on("exit", () => fail(new Error("chrome ended: " + s.slice(-400)))); });
  const socket = new WebSocket(ws); await new Promise((r) => socket.addEventListener("open", r));
  process.on("exit", () => chrome.kill()); for (const s of ["SIGTERM", "SIGINT"]) process.on(s, () => process.exit(1));
  let n = 0; const waiting = new Map();
  //: A line that broke answers everybody who waits, rather than nobody.
  let shut = null; socket.addEventListener("close", (e) => { shut = `the page is gone (${e.code} ${e.reason})`; for (const f of waiting.values()) f({ error: { message: shut } }); waiting.clear(); });
  socket.addEventListener("message", (m) => { const d = JSON.parse(m.data); if (d.id) { waiting.get(d.id)?.(d); waiting.delete(d.id); } else if (d.method === "Runtime.exceptionThrown") console.error("page:", d.params.exceptionDetails.exception?.description?.slice(0, 500)); });
  const send = (method, params = {}, sessionId) => new Promise((done, fail) => { const id = ++n; waiting.set(id, (d) => (d.error ? fail(new Error(d.error.message)) : done(d.result))); socket.send(JSON.stringify({ id, method, params, sessionId })); });
  const { targetId } = await send("Target.createTarget", { url: "about:blank" }), { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  await send("Runtime.enable", {}, sessionId); await send("Page.enable", {}, sessionId);
  const run = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || "page error"); return r.result.value; };
  await send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/${address}` }, sessionId);
  for (let i = 0; i < 100 && !(await run("Boolean(window.ready)")); i++) await new Promise((r) => setTimeout(r, 100));
  const close = async () => { socket.close(); chrome.kill(); server.close(); await new Promise((r) => setTimeout(r, 300)); fs.rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }); };
  return { run, close };
}
export const writeJpeg = (file, url) => fs.writeFileSync(file, Buffer.from(url.split(",")[1], "base64"));
