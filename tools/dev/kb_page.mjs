#!/usr/bin/env node
// Open this checkout's page in a fresh headless Chrome with the real GPU, wait until the world (or
// Kerbside City's Marina) is built, then run steps against it: scripts, key presses, clicks,
// pictures, and a memory and frame measurement. One run at a time on the machine (heavy_lock.mjs).
//
//     node tools/dev/kb_page.mjs --mode city --js look.js --shot out.png --measure
//
// Options (steps run in the order given):
//   --mode city|explore     which mode the page starts in (default city)
//   --page app-model.html   page under docs/ (default app-model.html)
//   --query "at=...&x=1"    extra URL parameters (home=0 is always added: no lobby)
//   --docs <dir>            the folder served (default: this checkout's docs/)
//   --size 1440x872         viewport
//   --settle 20             seconds to wait after the world is ready
//   --timeout 600           seconds to wait for the world before giving up
//   --init "<js>"           run in every frame before the page's own scripts (a kill switch to
//                           compare against: --init "globalThis.__kerbsideLanes1217 = false")
//   --ready "<expression>"  what "ready" means instead of "the world is built": for the light
//                           one-feature sheets, e.g. --page city/car-sheet.html --ready "window.sheetReady"
//   --no-store              answer /store/* with 404 instead of fetching it from the live site
//   (env KB_STORE_LOCAL=<dir>: files under it answer /store/* first -- an unpublished build)
//   (env KB_STORE_CACHE=<dir>: every /store/ answer is kept there and given from there the next
//   time, so that two runs compared are not two moods of the network. Kept for good, pointers such
//   as current.json too: for measuring, not for seeing what is live. Empty the folder to renew.)
//   (env KB_LOCK_WAIT_S=<s>: how long to wait for the machine; an hour otherwise, and then its place in the line is lost)
//   --timeline <file>       write when each phase, request and long task of the load was (JSON)
//   --profile-load <file>   CPU profile of the whole load (4 ms samples), first byte to ready
//   --heap-sample <file>    what the script heap still holds at the end, by the function that made it
//   --console               print the page's console lines and exceptions to stderr
//   --js <file>             STEP: evaluate the file as the body of an async function in the page;
//                           its return value (JSON) is printed. `kb.sleep(ms)` is available.
//   --eval "<expression>"   STEP: the same, from the command line
//   --shot <png>            STEP: a picture of the page as it is now
//   --key "ArrowUp:1500"    STEP: hold a key for that many ms (modifiers: "Shift+ArrowUp:1500")
//   --click "720,430"       STEP: a left click at that point ("right:720,430" for a right click)
//   --wait 5                STEP: wait that many seconds
//   --measure               STEP: heap after a collection, GPU objects, triangles drawn, frame times
//   --profile-start         STEP: start the page's CPU profiler (1 ms samples)
//   --profile-stop <file>   STEP: stop it and write the .cpuprofile (open in Chrome's DevTools)
//
// Prints one JSON object: { ready, loadS, steps: [...], failedRequests, exceptions }.
// The static server answers /store/* from the deployed site, since the bucket is not local.

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { acquireHeavyLock, requireDisk } from "./heavy_lock.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const LIVE = "https://spatial-data-mapping.vercel.app";
// A /store/ request to the live site: how long one try may take (ms), and how many tries.
const STORE_TRY_MS = 90000, STORE_TRIES = 3;
// How long one step may go without an answer (ms).
const STEP_MOST_MS = 900000;
const STEP_FLAGS = new Set(["js", "eval", "shot", "key", "click", "wait", "measure", "profile-stop"]);
const VALUE_FLAGS = new Set(["mode", "page", "query", "docs", "size", "settle", "timeout", "max", "ready", "init", "timeline", "profile-load", "heap-sample"]);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

export function parseArgs(argv) {
  const options = { mode: "city", page: "app-model.html", query: "", docs: path.join(ROOT, "docs"), size: "1440x872", settle: 20, timeout: 600, max: 2400, ready: "", init: "", store: true, console: false, steps: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i].replace(/^--/, "");
    if (!argv[i].startsWith("--")) throw new Error(`unexpected argument ${argv[i]}`);
    if (flag === "no-store") options.store = false;
    else if (flag === "console") options.console = true;
    else if (flag === "measure") options.steps.push({ measure: true });
    else if (flag === "profile-start") options.steps.push({ "profile-start": true });
    else if (STEP_FLAGS.has(flag)) options.steps.push({ [flag]: argv[++i] });
    else if (VALUE_FLAGS.has(flag)) options[flag] = argv[++i];
    else throw new Error(`unknown option --${flag}`);
  }
  for (const key of ["settle", "timeout", "max"]) options[key] = Number(options[key]);
  if (!["city", "explore"].includes(options.mode)) throw new Error("--mode is city or explore");
  const [width, height] = options.size.split("x").map(Number);
  if (!(width > 0 && height > 0)) throw new Error("--size is WIDTHxHEIGHT");
  return { ...options, width, height };
}

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".css": "text/css",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json", ".wasm": "application/wasm", ".webmanifest": "application/manifest+json", ".ico": "image/x-icon" };

//: Where a /store/ answer is kept under ``dir``: by a hash of its address, a query's answer its own.
export const storeCacheFile = (dir, address) => { const h = createHash("sha256").update(address).digest("hex"); return path.join(dir, h.slice(0, 2), h); };

//: docs/ as a static site on a free local port; /store/* fetched from the deployed site (or 404).
export function staticServer(docs, { store = true, live = LIVE } = {}) {
  const root = path.resolve(docs);
  const server = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, "http://x");
      if (url.pathname.startsWith("/store/")) {
        if (!store) { response.writeHead(404).end(); return; }
        // (KB_STORE_LOCAL: a folder laid out as the store -- a build not yet published, e.g. its
        // crowd/current.json and crowd/<build>/ -- answers first where it has the file.)
        const rel = decodeURIComponent(url.pathname.slice("/store/".length));
        const local = process.env.KB_STORE_LOCAL && [rel, rel.replace(/^[^/]+\//, "")].map((r) => path.join(process.env.KB_STORE_LOCAL, r)).find((f) => fs.statSync(f, { throwIfNoEntry: false })?.isFile());
        if (local) {
          response.writeHead(200, { "content-type": TYPES[path.extname(local).toLowerCase()] || "application/octet-stream", "cache-control": "no-store" }).end(fs.readFileSync(local));
          return;
        }
        const kept = process.env.KB_STORE_CACHE && storeCacheFile(process.env.KB_STORE_CACHE, url.pathname + url.search);
        if (kept && fs.existsSync(kept)) {
          response.writeHead(200, { "content-type": TYPES[path.extname(url.pathname).toLowerCase()] || "application/octet-stream", "cache-control": "no-store" }).end(fs.readFileSync(kept));
          return;
        }
        // (Each try is given STORE_TRY_MS and tried again a few times: a request to the live site
        // that never answered held a City load at "Fetching the streets" or "Building the
        // streets" for the whole run -- 12-18, a dozen runs lost.)
        let upstream = null, body = null, lastError = null;
        for (let attempt = 0; attempt < STORE_TRIES && !body; attempt += 1) {
          try {
            upstream = await fetch(live + url.pathname + url.search, { signal: AbortSignal.timeout(STORE_TRY_MS) });
            body = Buffer.from(await upstream.arrayBuffer());
          } catch (error) { lastError = error; upstream = null; body = null; }
        }
        if (!body) throw lastError || new Error("store fetch failed");
        if (kept && upstream.status === 200) {
          fs.mkdirSync(path.dirname(kept), { recursive: true });
          fs.writeFileSync(`${kept}.${process.pid}`, body); fs.renameSync(`${kept}.${process.pid}`, kept);
        }
        response.writeHead(upstream.status, { "content-type": upstream.headers.get("content-type") || "application/octet-stream", "cache-control": "no-store" }).end(body);
        return;
      }
      let file = path.join(root, decodeURIComponent(url.pathname));
      if (file !== root && !file.startsWith(root + path.sep)) { response.writeHead(403).end(); return; }
      let stat = fs.statSync(file, { throwIfNoEntry: false });
      if (stat?.isDirectory()) { file = path.join(file, "index.html"); stat = fs.statSync(file, { throwIfNoEntry: false }); }
      if (!stat?.isFile()) { response.writeHead(404).end(); return; }
      response.writeHead(200, { "content-type": TYPES[path.extname(file).toLowerCase()] || "application/octet-stream", "content-length": stat.size, "cache-control": "no-store" });
      if (request.method === "HEAD") { response.end(); return; }
      fs.createReadStream(file).pipe(response);
    } catch (error) {
      response.writeHead(502).end(String(error.message || error));
    }
  });
  return new Promise((done, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => done({ server, port: server.address().port }));
  });
}

//: A DevTools protocol session over one websocket: send(method, params) and on(event, handler).
function cdpSession(wsUrl) {
  const socket = new WebSocket(wsUrl);
  const waiting = new Map(), handlers = new Map();
  let next = 0;
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id && waiting.has(message.id)) {
      const { done, fail } = waiting.get(message.id);
      waiting.delete(message.id);
      if (message.error) fail(new Error(`${message.error.message}`)); else done(message.result);
    } else if (message.method) for (const handler of handlers.get(message.method) || []) handler(message.params);
  });
  const opened = new Promise((done, fail) => { socket.addEventListener("open", done); socket.addEventListener("error", () => fail(new Error("DevTools socket failed"))); });
  return {
    opened,
    send: (method, params = {}) => new Promise((done, fail) => { const id = ++next; waiting.set(id, { done, fail }); socket.send(JSON.stringify({ id, method, params })); }),
    on: (event, handler) => { handlers.set(event, [...(handlers.get(event) || []), handler]); },
    close: () => socket.close(),
  };
}

const KEY_CODES = { ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, Enter: 13, Escape: 27, " ": 32, Space: 32, Shift: 16, Delete: 46, Tab: 9 };
export function keyStep(text) {
  const at = String(text).lastIndexOf(":");
  const combo = at > 0 ? String(text).slice(0, at) : String(text), ms = at > 0 ? String(text).slice(at + 1) : "80";
  const parts = combo.split("+"), last = parts.pop();
  const key = last === "Space" ? " " : last;
  const code = key === " " ? "Space" : key.length === 1 ? (/[0-9]/.test(key) ? `Digit${key}` : `Key${key.toUpperCase()}`) : key;
  const modifiers = (parts.includes("Alt") ? 1 : 0) | (parts.includes("Ctrl") ? 2 : 0) | (parts.includes("Meta") ? 4 : 0) | (parts.includes("Shift") ? 8 : 0);
  const windowsVirtualKeyCode = KEY_CODES[key] ?? key.toUpperCase().charCodeAt(0);
  return { key, code, modifiers, windowsVirtualKeyCode, holdMs: Number(ms) };
}

// What the page reports about itself while it loads.
const STATE = `(() => { const s = typeof kerbsideLoadState === "function" ? kerbsideLoadState() : null;
  const c = typeof kerbsideCity === "function" ? kerbsideCity() : null; let g = null;
  try { const held = window.kerbside?.activeGuest, a = typeof held === "function" ? held() : held; g = a ? { ready: Boolean(a.ready), strip: a.stripKey || "" } : null; } catch {}
  const text = (id) => { const e = document.getElementById(id); return e && !e.hidden ? e.textContent.trim().slice(0, 80) : ""; };
  return JSON.stringify({ loaded: Boolean(s?.loaded), waiting: s?.waiting ?? null, city: Boolean(c), guest: g, step: text("city-loading-step") || text("progress") }); })()`;

// Frame times over a few seconds, GPU object counts and what the scene draws.
const MEASURE = `(async () => {
  const frames = []; let last = performance.now();
  await new Promise((done) => { const end = last + 6000; const tick = (now) => { frames.push(now - last); last = now; if (now < end) requestAnimationFrame(tick); else done(); }; requestAnimationFrame(tick); setTimeout(done, 9000); });
  frames.shift(); const sorted = [...frames].sort((a, b) => a - b);
  const r = window.kerbside?.renderer, info = r?.info;
  let meshes = 0, triangles = 0, instanced = 0;
  const count = (scene) => scene?.traverseVisible?.((o) => { if (!o.isMesh || !o.geometry) return; meshes += 1; const g = o.geometry, n = (g.index ? g.index.count : g.attributes.position?.count || 0) / 3; triangles += n * (o.isInstancedMesh ? o.count : 1); if (o.isInstancedMesh) instanced += o.count; });
  count(window.kerbside?.scene);
  let memory = null; try { memory = typeof kerbsideMemory === "function" ? kerbsideMemory() : null; } catch {}
  let city = null; try { const c = kerbsideCity?.(); city = c ? { people: c.peopleNow?.().length ?? null } : null; } catch {}
  return JSON.stringify({
    heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null,
    gpu: info ? { geometries: info.memory.geometries, textures: info.memory.textures, programs: info.programs?.length ?? null } : null,
    scene: { visibleMeshes: meshes, visibleTriangles: Math.round(triangles), instances: instanced },
    frames: frames.length ? { n: frames.length, fps: +(1000 / (frames.reduce((a, b) => a + b, 0) / frames.length)).toFixed(1), p95ms: +sorted[Math.floor(sorted.length * 0.95)].toFixed(1), worstMs: +sorted.at(-1).toFixed(1), over250ms: frames.filter((f) => f > 250).length } : null,
    governor: memory ? { live: memory.live ?? null, heap: memory.heap ?? null } : null, city });
})()`;

async function run(options) {
  requireDisk(3);
  const release = await acquireHeavyLock({ what: `kb_page ${options.mode} (${path.basename(path.dirname(path.resolve(options.docs)))})`, waitS: Number(process.env.KB_LOCK_WAIT_S) || 3600 });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "kb-page-"));
  const { server, port } = await staticServer(options.docs, { store: options.store });
  const chromePath = process.env.KERBSIDE_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const chrome = spawn(chromePath, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--use-angle=metal", "--enable-gpu",
    "--ignore-gpu-blocklist", "--enable-precise-memory-info", "--no-first-run", "--no-default-browser-check", "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "--hide-scrollbars", `--window-size=${options.width},${options.height}`, "about:blank"],
  { stdio: "ignore" });
  const awake = spawn("caffeinate", ["-i", "-w", String(process.pid)], { stdio: "ignore" });
  awake.on("error", () => {});
  let session = null, keepFront = null, finished = false;
  const cleanup = () => {
    if (finished) return;
    finished = true;
    clearInterval(keepFront);
    try { session?.close(); } catch { /* already closed */ }
    try { chrome.kill("SIGKILL"); } catch { /* already gone */ }
    try { awake.kill(); } catch { /* already gone */ }
    server.close();
    // Chrome may still be writing as it dies: remove the profile once it has.
    for (let i = 0; i < 5; i += 1) { try { fs.rmSync(profile, { recursive: true, force: true }); break; } catch { /* retry */ } }
    release();
  };
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => { cleanup(); process.exit(130); });
  const watchdog = setTimeout(() => { console.error(`kb_page: stopped after ${options.max}s`); cleanup(); process.exit(124); }, options.max * 1000);
  const out = { ready: false, loadS: null, steps: [], failedRequests: [], exceptions: [] };
  try {
    let devtools = null;
    for (let i = 0; i < 100 && !devtools; i += 1) {
      await sleep(200);
      try { devtools = Number(fs.readFileSync(path.join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]); } catch { /* not up yet */ }
    }
    if (!devtools) throw new Error("Chrome did not start (KERBSIDE_CHROME points at its binary)");
    const targets = await (await fetch(`http://127.0.0.1:${devtools}/json/list`)).json();
    session = cdpSession(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
    await session.opened;
    const { send, on } = session;
    const evaluate = async (expression) => {
      const result = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return result.result.value;
    };
    // (A tab that ran out of memory, or a page going round in one loop, answers nothing: said, not waited for.)
    let crashed = null;
    on("Inspector.targetCrashed", () => { crashed = "the tab crashed (out of memory, as a rule)"; });
    on("Debugger.paused", (p) => { console.error("kb_page: the page was at", p.callFrames.slice(0, 8).map((f) => `${f.functionName || "?"} ${String(f.url).split("/").pop().slice(0, 40)}:${f.location.lineNumber + 1}`).join(" < ")); });
    const answers = async (asked, ms) => {
      const none = Symbol("none"); let tick;
      // (Counted in its own ticks: a Mac asleep with its lid shut is not a page that hangs. 2026-12-27.)
      const wait = new Promise((done) => { let left = ms; tick = setInterval(() => { left -= 500; if (crashed || left < 0) done(none); }, 500); });
      const got = await Promise.race([asked, wait]).finally(() => clearInterval(tick));
      if (got !== none) return got;
      if (!crashed) { send("Debugger.enable").catch(() => {}); send("Debugger.pause").catch(() => {}); await sleep(4000); }
      throw Object.assign(new Error(crashed || `the page has not answered for ${Math.round(ms / 1000)} s`), { gone: true });
    };
    await send("Inspector.enable");
    await send("Page.enable");
    await send("Network.enable");
    await send("Performance.enable");
    await send("Network.setCacheDisabled", { cacheDisabled: true });
    await send("Network.clearBrowserCache");
    const urls = new Map();
    const timeline = options.timeline ? { phases: [], requests: [], long: [] } : null, asked = new Map();
    let zero = 0;
    const since = () => Date.now() - zero;
    if (timeline) {
      on("Network.requestWillBeSent", (p) => asked.set(p.requestId, { url: p.request.url.replace(`http://127.0.0.1:${port}`, "").slice(0, 220), at: since() }));
      on("Network.loadingFinished", (p) => { const r = asked.get(p.requestId); if (r) { asked.delete(p.requestId); timeline.requests.push({ ...r, ms: since() - r.at, bytes: p.encodedDataLength }); } });
      await send("Page.addScriptToEvaluateOnNewDocument", { source: `try { window.__kbLong = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__kbLong.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ entryTypes: ["longtask"] });
        window.__kbPhases = []; let said = ""; setInterval(() => { const t = (i) => document.getElementById(i)?.textContent?.trim() || "", c = document.getElementById("city-loading"), line = (c && !c.hidden && t("city-loading-step") || t("progress")).replace(/:? *[0-9]+%/, "").slice(0, 80);
          if (line && line !== said) { said = line; window.__kbPhases.push([Math.round(performance.now()), line, Math.round((performance.memory?.usedJSHeapSize || 0) / 1048576)]); } }, 100); } catch {}` });
    }
    on("Network.requestWillBeSent", (p) => urls.set(p.requestId, p.request.url));
    on("Network.responseReceived", (p) => { if (p.response.status >= 400 && out.failedRequests.length < 40) out.failedRequests.push(`${p.response.status} ${p.response.url.replace(`http://127.0.0.1:${port}`, "")}`); });
    on("Network.loadingFailed", (p) => { if (!p.canceled && out.failedRequests.length < 40) out.failedRequests.push(`${p.errorText} ${(urls.get(p.requestId) || "").replace(`http://127.0.0.1:${port}`, "")}`); });
    // (Always: with the Log alone neither an exception nor a console line reached this check.)
    await send("Runtime.enable");
    if (options.console) {
      on("Runtime.consoleAPICalled", (p) => console.error(`[page ${p.type}]`, p.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 400)));
    }
    await send("Log.enable");
    on("Runtime.exceptionThrown", (p) => { const text = p.exceptionDetails.exception?.description || p.exceptionDetails.text; if (out.exceptions.length < 20) out.exceptions.push(String(text).slice(0, 400)); });
    // (A shader the card refuses throws nothing: three.js says so on the console and the thing is not drawn.)
    on("Runtime.consoleAPICalled", (p) => { const text = (p.args || []).map((x) => x.value ?? x.description ?? "").join(" "); if (p.type === "error" && /THREE\.WebGLProgram|Shader Error/.test(text) && out.exceptions.length < 20) out.exceptions.push(text.slice(0, 1500)); });
    on("Log.entryAdded", (p) => { if (p.entry.level === "error" && p.entry.source === "javascript" && out.exceptions.length < 20) out.exceptions.push(String(p.entry.text).slice(0, 400)); });
    await send("Emulation.setDeviceMetricsOverride", { width: options.width, height: options.height, deviceScaleFactor: 1, mobile: false });
    // A headless tab nobody is looking at stops drawing frames, and the Marina never finishes.
    const front = () => Promise.all([send("Emulation.setFocusEmulationEnabled", { enabled: true }), send("Page.bringToFront")]).catch(() => {});
    await front();
    keepFront = setInterval(front, 4000);
    await send("Page.addScriptToEvaluateOnNewDocument", { source: `try { localStorage.setItem("kerbside:mode", ${JSON.stringify(options.mode)}); localStorage.setItem("kerbside:mode-chosen", ${JSON.stringify(options.mode)}); } catch {}
      window.kb = { sleep: (ms) => new Promise((done) => setTimeout(done, ms)) };
      ${options.init ? `try { ${options.init} } catch {}` : ""}` });
    const query = ["home=0", options.query].filter(Boolean).join("&");
    if (options["profile-load"]) { await send("Profiler.enable"); await send("Profiler.setSamplingInterval", { interval: 4000 }); await send("Profiler.start"); }
    if (options["heap-sample"]) await send("HeapProfiler.startSampling", { samplingInterval: 131072 });
    const started = zero = Date.now();
    await send("Page.navigate", { url: `http://127.0.0.1:${port}/${options.page}?${query}` });
    let state = null, said = "";
    let spent = 0, last = Date.now(), slept = 0;
    while (spent < options.timeout * 1000) {
      await sleep(2000);
      // (Only time awake counts; a gap far longer than the wait is the Mac asleep.)
      { const now = Date.now(), gap = now - last; last = now; if (gap > 60000) slept += gap; else spent += gap; }
      if (options.ready) {
        try { if (await evaluate(`Boolean(${options.ready})`)) { out.ready = true; break; } } catch { /* not there yet */ }
        continue;
      }
      try { state = JSON.parse(await answers(evaluate(STATE), 150000)); } catch (error) { if (!error.gone) continue; out.exceptions.push(error.message); console.error(`kb_page: ${error.message}`); break; }
      const line = state.loaded ? (state.guest?.ready ? "loaded" : "loaded; waiting for the City area") : state.step;
      if (line && line !== said) { said = line; console.error(`[${Math.round((Date.now() - started) / 1000)}s] ${line}`); }
      if (state.loaded && (options.mode !== "city" || (state.city && state.guest?.ready))) { out.ready = true; break; }
    }
    out.loadS = Math.round((Date.now() - started - slept) / 1000);
    if (slept) { out.sleptS = Math.round(slept / 1000); console.error(`kb_page: the Mac slept ${out.sleptS} s of this`); }
    out.state = state;
    const writeTo = (file, value) => { fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true }); fs.writeFileSync(file, JSON.stringify(value)); };
    if (options["profile-load"]) { try { writeTo(options["profile-load"], (await send("Profiler.stop")).profile); } catch (error) { console.error(`kb_page: no load profile: ${error.message}`); } }
    if (timeline) {
      try { Object.assign(timeline, JSON.parse(await evaluate(`JSON.stringify({ phases: window.__kbPhases, long: window.__kbLong })`))); } catch (error) { console.error(`kb_page: no phases: ${error.message}`); }
      timeline.unanswered = [...asked.values()]; timeline.loadS = out.loadS;
      writeTo(options.timeline, timeline);
    }
    if (out.ready) await sleep(options.settle * 1000);
    for (const step of options.steps) {
      const result = { ...step };
      try {
        if (step.js || step.eval) {
          const body = step.js ? fs.readFileSync(step.js, "utf8") : `return (${step.eval});`;
          // (A tab that dies in a step answers nothing, ever: it held the lock for the whole of --max. 2026-12-27.)
          result.value = await answers(evaluate(`(async () => { ${body}\n})()`), STEP_MOST_MS);
        } else if (step.shot) {
          const { data } = await send("Page.captureScreenshot", { format: "png" });
          fs.mkdirSync(path.dirname(path.resolve(step.shot)), { recursive: true });
          fs.writeFileSync(step.shot, Buffer.from(data, "base64"));
        } else if (step.key) {
          const { holdMs, ...key } = keyStep(step.key);
          await send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...key });
          for (let held = 0; held < holdMs; held += 50) { await sleep(Math.min(50, holdMs - held)); if (held + 50 < holdMs) await send("Input.dispatchKeyEvent", { type: "rawKeyDown", autoRepeat: true, ...key }); }
          await send("Input.dispatchKeyEvent", { type: "keyUp", ...key });
        } else if (step.click) {
          const right = step.click.startsWith("right:"), [x, y] = step.click.replace("right:", "").split(",").map(Number);
          const mouse = { x, y, button: right ? "right" : "left", clickCount: 1 };
          await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
          await send("Input.dispatchMouseEvent", { type: "mousePressed", ...mouse });
          await send("Input.dispatchMouseEvent", { type: "mouseReleased", ...mouse });
        } else if (step.wait) await sleep(Number(step.wait) * 1000);
        else if (step["profile-start"]) {
          await send("Profiler.enable");
          await send("Profiler.setSamplingInterval", { interval: 1000 });
          await send("Profiler.start");
        } else if (step["profile-stop"]) {
          const { profile } = await send("Profiler.stop");
          fs.mkdirSync(path.dirname(path.resolve(step["profile-stop"])), { recursive: true });
          fs.writeFileSync(step["profile-stop"], JSON.stringify(profile));
        }
        else if (step.measure) {
          await send("HeapProfiler.collectGarbage");
          result.value = JSON.parse(await answers(evaluate(MEASURE), STEP_MOST_MS));
          const metrics = (await send("Performance.getMetrics")).metrics;
          result.value.v8HeapMB = Math.round((metrics.find((m) => m.name === "JSHeapUsedSize")?.value || 0) / 1048576);
        }
      } catch (error) { result.error = String(error.message || error).slice(0, 600); }
      out.steps.push(result);
      if (crashed) break;
    }
    if (options["heap-sample"]) {
      await send("HeapProfiler.collectGarbage");
      writeTo(options["heap-sample"], (await send("HeapProfiler.stopSampling")).profile);
    }
  } finally {
    clearTimeout(watchdog);
    cleanup();
  }
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  let options;
  try { options = parseArgs(process.argv.slice(2)); } catch (error) { console.error(String(error.message || error)); process.exit(2); }
  run(options).then((out) => { console.log(JSON.stringify(out, null, 1)); process.exit(out.ready ? 0 : 3); },
    (error) => { console.error(String(error.stack || error)); process.exit(1); });
}
