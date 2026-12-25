import assert from "node:assert/strict";
import { test } from "node:test";
import { EVENTS, bus, hotMark, installCrime } from "../docs/city/crime.mjs";

test("the robbery and glass events have the agreed shape, and no other", () => {
  assert.deepEqual(EVENTS.robbery({ stage: "open_till", who: { id: "npc:1", name: "Ana", x: 3 }, by: { id: "p" }, cash: 120.4 }), { stage: "open_till", who: { id: "npc:1", name: "Ana" }, by: { id: "p", name: null }, cash: 120 });
  assert.throws(() => EVENTS.robbery({ stage: "shout", who: { id: 1 }, by: { id: 2 } }), /no stage/);
  assert.throws(() => EVENTS.glass({ pane: { id: "a" }, state: "cracked" }), /no state/);
  assert.equal(EVENTS.glass({ pane: { id: 7, w: 1 }, state: "boarded" }).pane.id, "7");
  assert.deepEqual(hotMark({ from: "shop:1", owner: "business:1", at: 5, value: 10 }), { from: "shop:1", owner: "business:1", at: 5, value: 10, home: false });
});

test("what a command emits comes back with its answer; a refused one says nothing", () => {
  class World { submit(pid, command) { this.emit("glass", { pane: { id: "a" }, state: "broken" }); return command === "no" ? { ok: false } : { ok: true }; } }
  installCrime(World);
  const w = new World(); w.now = 9; const heard = []; const off = w.on("glass", (e) => heard.push(e.state));
  assert.equal(w.submit("p", "yes").emitted[0].kind, "glass");
  assert.equal(w.submit("p", "no").emitted, undefined);
  off(); w.submit("p", "yes");
  assert.equal(heard.length, 2);
});

test("one listener's fault is not another's", () => {
  const b = bus(); let n = 0; b.on("robbery", () => { throw new Error("x"); }); b.on("robbery", () => { n += 1; }); b.tell({ kind: "robbery" });
  assert.equal(n, 1);
});
