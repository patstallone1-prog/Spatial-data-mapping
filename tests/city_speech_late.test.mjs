// A line whose recording comes late is said only while its words are still up (sound-player.mjs, talk-bar.mjs).
import assert from "node:assert/strict";
import test from "node:test";

const node = () => new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : node()), set: () => true, apply: () => node() });

test("late, it is said while it is wanted, and never after", async () => {
  const was = { add: globalThis.addEventListener, idle: globalThis.requestIdleCallback, fetch: globalThis.fetch }, heard = {}, files = new Map(), started = [];
  globalThis.addEventListener = (e, f) => { heard[e] = f; }; globalThis.removeEventListener ||= () => {}; globalThis.requestIdleCallback = (f) => f({});
  globalThis.fetch = (url) => (/sounds\.json/.test(url) ? Promise.resolve({ ok: true, json: async () => ({ sounds: {} }) }) : new Promise((done) => files.set(String(url), () => done({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }))));
  try {
    const { createSound } = await import("../docs/city/sound-player.mjs");
    const E = createSound({ base: "http://sound.test/", storage: { getItem: () => null, setItem() {} }, AudioCtx: class {
      constructor() { this.state = "running"; this.currentTime = 0; this.destination = {}; } createDynamicsCompressor() { return node(); } createGain() { return node(); } createBiquadFilter() { return node(); }
      createBufferSource() { return { playbackRate: { value: 1 }, connect() {}, disconnect() {}, stop() {}, start: (...a) => started.push(a) }; }
      async decodeAudioData() { return { duration: 90, length: 90, numberOfChannels: 1 }; } } });
    heard.keydown();
    let up = true, begun = 0; const say = (key, url) => E.say({ key, url, offset: 3, length: 2, at: { x: 0, z: 1 }, wanted: () => up, onstart: () => { begun += 1; } }), come = async (url) => { files.get(url)(); await new Promise((r) => setTimeout(r, 5)); };
    assert.ok(say("a", "http://v.test/1.webm")); await come("http://v.test/1.webm");
    assert.deepEqual(started.map((a) => a.slice(1)), [[3, 2]]); assert.equal(begun, 1);
    say("b", "http://v.test/2.webm"); up = false; await come("http://v.test/2.webm");
    assert.equal(started.length, 1, "its words had gone"); assert.equal(E.stat.late, 1); assert.equal(E.playing().some((p) => p.key === "say:b"), false);
    up = true; say("c", "http://v.test/2.webm"); assert.equal(started.length, 2, "the file is here now: at once");
  } finally { globalThis.addEventListener = was.add; globalThis.requestIdleCallback = was.idle; globalThis.fetch = was.fetch; }
});
