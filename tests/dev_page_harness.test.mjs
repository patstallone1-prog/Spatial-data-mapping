// The development page harness (tools/dev/kb_page.mjs) and the one-heavy-job lock it takes.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { acquireHeavyLock, freeDiskGiB, lockOwner } from "../tools/dev/heavy_lock.mjs";
import { keyStep, parseArgs, staticServer, storeCacheFile } from "../tools/dev/kb_page.mjs";

test("steps keep the order they were given in", () => {
  const options = parseArgs(["--mode", "explore", "--js", "a.js", "--shot", "a.png", "--key", "Shift+ArrowUp:900", "--measure", "--size", "800x600", "--no-store"]);
  assert.equal(options.mode, "explore");
  assert.deepEqual(options.steps, [{ js: "a.js" }, { shot: "a.png" }, { key: "Shift+ArrowUp:900" }, { measure: true }]);
  assert.deepEqual([options.width, options.height, options.store], [800, 600, false]);
  assert.equal(parseArgs(["--page", "city/car-sheet.html", "--ready", "window.sheetReady"]).ready, "window.sheetReady");
  assert.throws(() => parseArgs(["--mode", "moon"]), /city or explore/);
  assert.throws(() => parseArgs(["--nope"]), /unknown option/);
});

test("a key step names the key, its code and how long it is held", () => {
  assert.deepEqual(keyStep("Shift+ArrowUp:900"), { key: "ArrowUp", code: "ArrowUp", modifiers: 8, windowsVirtualKeyCode: 38, holdMs: 900 });
  assert.deepEqual(keyStep("x"), { key: "x", code: "KeyX", modifiers: 0, windowsVirtualKeyCode: 88, holdMs: 80 });
  assert.equal(keyStep("Space:200").code, "Space");
  assert.equal(keyStep("3").code, "Digit3");
});

test("only one heavy job holds the lock, and a dead owner's lock is taken over", async () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "kb-lock-")), "lock");
  const release = await acquireHeavyLock({ what: "first", dir });
  assert.equal(lockOwner(dir).pid, process.pid);
  await assert.rejects(acquireHeavyLock({ what: "second", dir, waitS: 0.2, pollMs: 50, log: () => {} }), /still held/);
  release();
  assert.equal(lockOwner(dir), null);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, "owner.json"), JSON.stringify({ pid: 2 ** 22 + 12345, what: "gone", since: "" }));
  fs.utimesSync(dir, new Date(Date.now() - 60000), new Date(Date.now() - 60000));
  const again = await acquireHeavyLock({ what: "third", dir, waitS: 5, pollMs: 50, log: () => {} });
  assert.equal(lockOwner(dir).what, "third");
  again();
  assert.ok(freeDiskGiB("/") > 0);
});

test("the static server serves the folder and nothing outside it", async () => {
  const docs = fs.mkdtempSync(path.join(os.tmpdir(), "kb-docs-"));
  fs.writeFileSync(path.join(docs, "a.mjs"), "export const a = 1;");
  const { server, port } = await staticServer(docs, { store: false });
  try {
    const ok = await fetch(`http://127.0.0.1:${port}/a.mjs`);
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get("content-type"), "text/javascript");
    assert.equal(await ok.text(), "export const a = 1;");
    assert.equal((await fetch(`http://127.0.0.1:${port}/missing.json`)).status, 404);
    assert.equal((await fetch(`http://127.0.0.1:${port}/store/avatars/catalogue.json`)).status, 404);
    assert.notEqual((await fetch(`http://127.0.0.1:${port}/%2e%2e/%2e%2e/etc/hosts`)).status, 200);
  } finally { server.close(); }
});

test("the heavy lock goes to whoever has waited longest", async () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "kb-lock-")), "lock");
  const release = await acquireHeavyLock({ what: "holder", dir });
  const order = [];
  // Two waiters, the second arriving later but polling far more often: the first still goes first.
  const first = acquireHeavyLock({ what: "first", dir, waitS: 20, pollMs: 300, log: () => {} }).then((free) => { order.push("first"); return free; });
  await new Promise((done) => setTimeout(done, 30));
  const second = acquireHeavyLock({ what: "second", dir, waitS: 20, pollMs: 5, log: () => {} }).then((free) => { order.push("second"); return free; });
  await new Promise((done) => setTimeout(done, 60));
  release();
  (await first)();
  (await second)();
  assert.deepEqual(order, ["first", "second"]);
  assert.deepEqual(fs.readdirSync(`${dir}.queue`), []);
});

test("waiters who find no lock clear nothing away from the one taking it", async () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "kb-lock-")), "lock");
  // Another process's ticket is older but it is slow to take the lock: the waiter polls an empty place.
  fs.mkdirSync(`${dir}.queue`, { recursive: true });
  const older = path.join(`${dir}.queue`, `${"0".repeat(15)}-${process.pid}`);
  fs.writeFileSync(older, "");
  const waiting = acquireHeavyLock({ what: "waiter", dir, waitS: 20, pollMs: 20, log() {} });
  for (let i = 0; i < 12; i += 1) {
    fs.mkdirSync(dir);                                             // made, and not signed yet
    await new Promise((done) => setTimeout(done, 40));
    assert.ok(fs.existsSync(dir), "still there to be signed");
    fs.rmSync(dir, { recursive: true });
    await new Promise((done) => setTimeout(done, 40));
  }
  fs.rmSync(older);
  (await waiting)();
  assert.equal(lockOwner(dir), null);
});

test("a store answer is kept by its whole address, a query's apart from another's", () => {
  const a = storeCacheFile("/keep", "/store/crowd/current.json"), b = storeCacheFile("/keep", "/store/crowd/current.json?v=2");
  assert.notEqual(a, b);
  assert.match(a, /^\/keep\/[0-9a-f]{2}\/[0-9a-f]{64}$/);
  assert.equal(a, storeCacheFile("/keep", "/store/crowd/current.json"));
  const o = parseArgs(["--timeline", "t.json", "--profile-load", "p.cpuprofile", "--heap-sample", "h.json"]);
  assert.deepEqual([o.timeline, o["profile-load"], o["heap-sample"]], ["t.json", "p.cpuprofile", "h.json"]);
});

test("the memory by owner counts each array once, a packed one at what it holds", async () => {
  const source = fs.readFileSync(new URL("../tools/dev/memory/owners.js", import.meta.url), "utf8");
  const run = new (Object.getPrototypeOf(async () => {}).constructor)("window", "HTMLCanvasElement", "kb", source);
  const MB = 1048576, positions = { array: new Uint8Array(4 * MB) }, packed = { recoverableType: Float32Array, recoverableHeld: 1 * MB, recoverableLength: MB, get array() { throw new Error("read"); } };
  const objects = [
    { name: "walls", visible: true, geometry: { attributes: { position: positions }, index: null } },
    { name: "walls", visible: true, geometry: { attributes: { position: positions }, index: null } },   // (the same array again)
    { name: "trees", visible: false, geometry: { attributes: { position: packed }, index: null } },
  ];
  const scene = { traverse: (f) => objects.forEach(f) };
  for (const o of objects) o.parent = scene;
  scene.visible = true;
  const told = await run({ kerbside: { scene, renderer: { properties: null } } }, class {}, { sleep: async () => {} });
  assert.deepEqual([told.sceneMB.js, told.sceneMB.gpu, told.sceneMB.packed, told.sceneMB.hiddenGpu], [5, 8, 1, 4]);
  assert.match(told.owners[0], /^walls: page 4 card 4 MB, 1$/);
});
