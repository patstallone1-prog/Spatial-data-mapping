// The sound starts after the first key even where the page never has an idle moment (docs/city/sound-player.mjs).
import assert from "node:assert/strict";
import test from "node:test";

test("a page too busy to be idle still gets its sound", async () => {
  const heard = {}, asked = [], node = () => new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : node()), set: () => true, apply: () => node() });
  const was = { add: globalThis.addEventListener, remove: globalThis.removeEventListener, idle: globalThis.requestIdleCallback, fetch: globalThis.fetch };
  globalThis.addEventListener = (e, f) => { heard[e] = f; }; globalThis.removeEventListener = (e) => { delete heard[e]; };
  // (Never idle: only a call with a limit is ever made.)
  globalThis.requestIdleCallback = (f, o) => { asked.push(o?.timeout); if (o?.timeout) f({ didTimeout: true, timeRemaining: () => 0 }); };
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ sounds: {} }) });
  try {
    const { createSound } = await import("../docs/city/sound-player.mjs");
    const E = createSound({ base: "http://sound.test/", storage: { getItem: () => null, setItem() {} }, AudioCtx: class { constructor() { this.state = "running"; this.currentTime = 0; this.destination = {}; } createDynamicsCompressor() { return node(); } createGain() { return node(); } } });
    assert.equal(E.on, false, "not before a key or a click");
    heard.keydown();
    assert.equal(E.on, true); assert.ok(asked[0] > 0 && asked[0] <= 2000); assert.equal(heard.pointerdown, undefined, "asked for once");
  } finally { globalThis.addEventListener = was.add; globalThis.removeEventListener = was.remove; globalThis.requestIdleCallback = was.idle; globalThis.fetch = was.fetch; }
});
