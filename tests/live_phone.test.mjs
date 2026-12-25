// The phone in Unreal (server/live/phone.mjs): its pages, the map's streets, a message answered.
import assert from "node:assert/strict";
import { test } from "node:test";
import { APPS, MAP_REACH_M, messagesOf, numbers, phoneOf, press, streetLines, todoOf } from "../server/live/phone.mjs";
import { playInUnreal } from "../server/live/serve.mjs";

const O = { R: { fmt: (c) => `$${(c / 100).toFixed(2)}`, vitals: { stamina: { low: 25 } }, items: { apple: { name: "Apple" } } }, world: null, player: null, streets: { nodes: [], edges: [] }, at: { x: 0, z: 0 }, now: 0, home: { x: 30, z: 40 } };

test("the phone opens on its five apps, and each press leads somewhere and back", () => {
  let s = { app: "home" };
  assert.deepEqual(phoneOf(s, O).apps.map((a) => a.name), ["Messages", "Maps", "Shop", "Finances", "Settings"]);
  assert.equal(press({ app: "finances" }, "own", O).s.app, "own"); assert.equal(press({ app: "own" }, "back", O).s.app, "finances", "what you own is out of Finances, and back to it");
  s = press(s, "app|maps", O).s;
  const map = phoneOf(s, O);
  assert.equal(map.rows[0].id, "to|home"); assert.equal(map.rows[0].value, "50 m");
  s = press(s, "to|home", O).s;
  assert.equal(phoneOf(s, { ...O, routes: () => [{ mode: "walk", pts: [{ x: 0, z: 0 }, { x: 30, z: 40 }], metres: 50, seconds: 40 }] }).map.route.length, 2);
  s = press(s, "back", O).s;
  assert.equal(s.app, "maps"); assert.equal(s.to, null);
  s = press(s, "back", O).s;
  assert.equal(s.app, "home");
  assert.equal(press(s, "home", O).s, null, "the bar at its foot, on the home screen, puts it away");
  assert.equal(press(s, "app|nothing", O), null); assert.equal(press(s, "rubbish", O), null);
  assert.deepEqual(press({ app: "shop", item: "apple" }, "buy|apple", O).send, ["buy_online", { item: "apple" }]);
  for (const [app] of APPS) if (app !== "shop") assert.equal(phoneOf({ app }, O).back, true, app);
});

test("a straight street is one line on the map, however many points it has", () => {
  const nodes = Array.from({ length: 9 }, (_, i) => ({ x: i * 10, z: 0 })), edge = (to) => ({ to, cls: "arterial", drive: true });
  nodes.push({ x: 80, z: 30 });
  const edges = nodes.map((_, i) => (i === 9 ? [edge(8)] : [...(i ? [edge(i - 1)] : []), edge(i === 8 ? 9 : i + 1)]));
  assert.deepEqual(streetLines({ nodes, edges }, 0, 0).map((l) => l.join()).sort(), ["0,0,80,0,1", "80,0,80,30,1"]);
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

test("the thread that waits for an answer is first, and opened has its words under it", () => {
  const row = (id, last, data, msgs) => ({ id, name: id, tag: null, last, unread: 1, preview: "x", data, msgs });
  const tabs = { npc: [row("boss", 1, { hints: [{ id: "h1", word: "Sorry" }] }, [{ id: 3, from: "npc", text: "Where are you?" }]), row("mum", 9, {}, [])], players: [], system: [] };
  const o = { world: { inbox: () => ({ tabs, unread: { players: 0, npc: 2, system: 0 } }) }, player: { id: "me" } }, list = messagesOf(o);
  assert.deepEqual(list.rows.map((q) => [q.id, q.value]), [["thread|boss", "Answer"], ["thread|mum", "1"]]); assert.equal(list.unread, 2);
  const m = messagesOf(o, "boss");
  assert.equal(m.thread, "boss"); assert.deepEqual(m.buttons, [{ id: "text|boss|h1", word: "Sorry" }]);
  assert.equal(phoneOf({ app: "messages" }, O).rows[0].text, "No messages yet");
});

test("in Unreal's centimetres", () => {
  const phone = { page: "map", title: "Map", rows: [], map: { reach: 260, lines: [[1, 2, 3, 4, 1]], pins: [{ x: 1, z: 2, name: "Home", kind: "home" }], route: [[1, 2]] } };
  const p = playInUnreal({ you: {}, boxes: [], sounds: { steady: [], once: [] }, say: [], court: null, phone }).phone.map;
  assert.deepEqual(p.lines, [100, 200, 300, 400, 1]); assert.equal(p.pins[0].y, 200); assert.equal(p.reach, 26000); assert.deepEqual(p.route, [100, 200]);
});

test("a row of house numbers is read as a range", () => {
  assert.equal(numbers("2106;2108;2110 Chestnut Street"), "2106–2110 Chestnut Street");
  assert.equal(numbers("131;133 Alhambra Street"), "131–133 Alhambra Street");
  assert.equal(numbers("Starbucks"), "Starbucks");
});
