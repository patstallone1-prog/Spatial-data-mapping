// The phone in Unreal (server/live/phone.mjs): its pages, the map's streets, a message answered.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MAP_REACH_M, messagesOf, nextPage, phoneOf, streetLines, todoOf } from "../server/live/phone.mjs";
import { playInUnreal } from "../server/live/serve.mjs";

test("the phone's key goes round its pages and shuts", () => {
  const seen = []; let page = null;
  for (let i = 0; i < 4; i += 1) { page = nextPage(page); seen.push(page); }
  assert.deepEqual(seen, ["map", "messages", "todo", null]);
});

test("the map has each street driven on once, near you alone", () => {
  const nodes = [{ x: 0, z: 0 }, { x: 80, z: 0 }, { x: 80, z: 60 }, { x: 5000, z: 0 }, { x: 5060, z: 0 }], edge = (to, cls, drive = true) => ({ to, cls, drive });
  const edges = [[edge(1, "arterial")], [edge(0, "arterial"), edge(2, "residential")], [edge(1, "residential", false)], [edge(4, "arterial")], []];
  assert.deepEqual(streetLines({ nodes, edges }, 10, 10), [[0, 0, 80, 0, 1], [80, 0, 80, 60, 0]]);
  assert.ok(MAP_REACH_M >= 200);
});

test("what there is to do: the court first, then the rent, then the work", () => {
  const R = { fmt: (c) => `$${(c / 100).toFixed(2)}`, vitals: { stamina: { low: 25 } } };
  const world = { cases: new Map([["c", { id: "c", pid: "me", charge: "petty_theft", court: 5, closed: null }], ["d", { id: "d", pid: "them", charge: "arson" }]]), billing: { bills: new Map([["b", { status: "open", owed: 120000 }]]), owed: () => 120000 } };
  const list = todoOf({ R, world, now: 10, player: { id: "me", account: "a", lease: { bill: "b", deadline: 90_000_000 }, vitals: { health: 90, stamina: 80 } } });
  assert.deepEqual(list.map((t) => t.text), ["Court today: petty theft", "Pay the rent: $1200.00", "Find a job"]);
});

test("the thread that waits for an answer is the one open, its words under it", () => {
  const row = (id, last, data, msgs) => ({ id, name: id, tag: null, last, unread: 1, preview: "x", data, msgs });
  const tabs = { npc: [row("boss", 1, { hints: [{ id: "h1", word: "Sorry" }] }, [{ id: 3, from: "npc", text: "Where are you?" }]), row("mum", 9, {}, [])], players: [], system: [] };
  const m = messagesOf({ world: { inbox: () => ({ tabs, unread: { players: 0, npc: 2, system: 0 } }) }, player: { id: "me" } });
  assert.equal(m.thread, "boss"); assert.deepEqual(m.hints, [{ id: "text|boss|h1", word: "Sorry" }]); assert.equal(m.unread, 2);
  assert.equal(phoneOf("messages", { world: null, player: null }).rows[0].text, "No messages yet");
});

test("in Unreal's centimetres", () => {
  const phone = { page: "map", title: "Map", rows: [], map: { reach: 260, lines: [[1, 2, 3, 4, 1]], pins: [{ x: 1, z: 2, name: "Home", kind: "home" }] } };
  const p = playInUnreal({ you: {}, boxes: [], sounds: { steady: [], once: [] }, say: [], court: null, phone }).phone.map;
  assert.deepEqual(p.lines, [100, 200, 300, 400, 1]); assert.equal(p.pins[0].y, 200); assert.equal(p.reach, 26000);
});
