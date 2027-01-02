// Your inventory of eight places and the vault in your home (docs/222-inventory-and-vault.md): the rules (docs/city/eight.mjs),
// the pop-up and Q (server/live/vault.mjs), where the vault's door stands (vault-spot.mjs), and saves of 1.3 and 1.4, which
// were made by the code of those games (fixtures save-1.3.json, save-1.4.json).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { gunzipSync } from "node:zlib";

import { PLACES, freeOf, isReal, placesOf, pocketsOf, turnOn } from "../docs/city/eight.mjs";
import { yourHomes } from "../docs/city/homes.mjs";
import { homeListings } from "../docs/city/market.mjs";
import { CityWorld } from "../docs/city/world.mjs";
import { loadCity } from "../server/city/load.mjs";
import { asDrawn } from "../server/live/home-plan.mjs";
import { phoneOf, press } from "../server/live/phone.mjs";
import { isFree, stairsOn, vaultSpots } from "../server/live/vault-spot.mjs";
import { LiveVault, inHand } from "../server/live/vault.mjs";
import { ringOf } from "../server/live/home-plan.mjs";

const { R } = loadCity(), PAGE = loadCity().R; turnOn(R);
const T0 = Date.UTC(2027, 0, 2, 20), DAY = 86_400_000, HOME = { id: "b1", name: "12 Test St", x: 0, z: 0, lon: -122.44, lat: 37.8 }, count = (o) => Object.values(o || {}).reduce((s, n) => s + n, 0);
function at_home(rules = R) { const w = new CityWorld(rules, { now: T0 }); w.submit("me", "join", { name: "Sam", home: HOME, at: { x: 0, z: 0, lon: -122.44, lat: 37.8 } }); const p = w.player("me"); w.ledger.mint(p.account, 5_000_000, "account_grant", { at: T0, key: "t" }); p.vitals.strength = 90; const do_ = (c, a = {}) => w.submit("me", c, a); return { w, p, do: do_, all: () => { const o = { ...p.stored }; for (const [k, n] of Object.entries(p.inventory)) o[k] = (o[k] || 0) + n; return o; } }; }
const EIGHT = ["hammer", "crowbar", "saw", "axe", "wrench", "flashlight", "umbrella", "headphones"];

test("only real things take a place, and the item data says which", () => {
  const real = Object.entries(R.items).filter(([, t]) => t?.real); assert.ok(real.length >= 25);
  for (const [id, t] of real) { assert.ok(["weapon", "tool", "gear", "bag", "valuable"].includes(t.real), id); assert.ok(isReal(R, id)); assert.ok(!t.service && !t.parcel && !(t.use?.stamina > 0) && !["prepared_food", "groceries"].includes(t.kind), `${id} is no odd or end`); }
  for (const [id, t] of Object.entries(R.items)) if (t && (t.tool && t.kg <= 5 || t.weapon || t.strike)) assert.ok(t.real || id === "brick" || t.strike && !t.tool, `${id} is a tool or a weapon`);
  for (const id of ["sandwich", "apple", "bandage", "t_shirt", "nails", "twig", "trash_bag", "stamps"]) assert.equal(isReal(R, id), false, id);
  // (Whatever is pulled out is seen in the hand.)
  for (const [id] of real) if (id !== "watch") assert.ok(inHand(R, id)?.model, `${id} has a model`);
});

test("eight at most: the ninth is refused in the street, brought to the vault when it is sent, and nothing is lost", () => {
  const c = at_home(); for (const i of EIGHT) assert.ok(c.do("buy_online", { item: i }).ok, i); assert.deepEqual(c.p.places.slice().sort(), EIGHT.slice().sort()); assert.equal(freeOf(R, c.p), 0);
  const sent = c.do("buy_online", { item: "drill" }); assert.equal(sent.home, true); assert.equal(c.p.stored.drill, 1); assert.ok(!c.p.inventory.drill);
  const d = c.do("drop", { item: "axe" }); assert.ok(d.ok, d.error); assert.ok(c.do("buy_online", { item: "drill" }).ok); const no = c.do("pick_up", { id: d.dropped }); assert.equal(no.ok, false); assert.match(no.error, /places are taken/);
  // Food and the rest are on you and take none.
  assert.ok(c.do("buy_online", { item: "sandwich" }).ok); assert.ok(c.do("buy_online", { item: "bandage" }).ok); assert.deepEqual(Object.keys(pocketsOf(R, c.p)).sort(), ["bandage", "sandwich"]); assert.ok(c.do("use", { item: "sandwich" }).ok);
});

test("a tool comes out with food on you, and nothing is put down for it", () => {
  const c = at_home(); for (const i of ["hammer", "sandwich"]) assert.ok(c.do("buy_online", { item: i }).ok); const r = c.do("hold", { item: "hammer" }); assert.ok(r.ok, r.error); assert.equal(c.p.hands, "hammer"); assert.equal(c.p.inventory.sandwich, 1); assert.equal(c.w.items.size, 0);
});

test("places are changed over, and stay as they were put through a save", () => {
  const c = at_home(); for (const i of ["hammer", "crowbar", "saw"]) c.do("buy_online", { item: i }); assert.deepEqual(c.p.places.slice(0, 3), ["hammer", "crowbar", "saw"]);
  assert.ok(c.do("place_move", { from: 0, to: 7 }).ok); assert.ok(c.do("place_move", { from: 1, to: 2 }).ok); const want = [null, "saw", "crowbar", null, null, null, null, "hammer"]; assert.deepEqual(c.p.places, want);
  const w = CityWorld.fromJSON(R, JSON.parse(JSON.stringify(c.w.toJSON()))); assert.deepEqual(w.player("me").places, want); assert.equal(c.do("place_move", { from: 0, to: 8 }).ok, false);
});

test("the vault: in and out, changed over on a full place, only at home, and stolen things are yours in it", () => {
  const c = at_home(); for (const i of EIGHT) c.do("buy_online", { item: i }); c.do("buy_online", { item: "drill" }); const before = count(c.all());
  assert.match(c.do("vault_take", { item: "drill" }).error, /places are taken/); const r = c.do("vault_take", { item: "drill", place: 3 }); assert.ok(r.ok, r.error); assert.equal(r.put, "axe"); assert.equal(c.p.places[3], "drill"); assert.equal(c.p.stored.axe, 1); assert.equal(count(c.all()), before);
  assert.ok(c.do("vault_put", { place: 0 }).ok); assert.equal(c.p.places[0], null); assert.equal(c.p.places[3], "drill", "the others stay where they are"); assert.equal(count(c.all()), before);
  c.do("buy_online", { item: "lamp" }); assert.ok(c.do("vault_put", { item: "lamp" }).ok); assert.equal(c.p.stored.lamp, 1); assert.ok(c.do("vault_take", { item: "lamp" }).ok); assert.equal(c.p.inventory.lamp, 1);
  const th = c.w.thingBook().make("necklace", { owner: "npc:x", at: { kind: "held", holder: c.p.account }, t: T0 }); th.hot = { from: "person:x", owner: "npc:x", at: T0, value: 100, home: false }; c.p.inventory.necklace = 1; assert.ok(c.do("vault_put", { item: "necklace" }).ok); assert.equal(th.owner, c.p.account); assert.equal(th.at.kind, "stored");
  c.do("drop", { item: "wrench", home: "b1" }); assert.ok(c.do("vault_open").ok); assert.equal(c.p.stored.wrench, 1, "what was left about the house is in it");
  for (const [cmd, a] of [["vault_open", {}], ["vault_put", { place: 3 }], ["vault_take", { item: "axe", place: 3 }]]) assert.equal(c.do(cmd, { ...a, at: { x: 900, z: 900, lon: -122.43, lat: 37.79 } }).ok, false, `${cmd} from afar`);
});

test("killed, you lose what is on you; the vault is whole. Evicted or moved out, it is kept for your next home", () => {
  const c = at_home(); for (const i of [...EIGHT, "drill"]) c.do("buy_online", { item: i }); c.do("vault_put", { place: 0 }); const kept = { ...c.p.stored }; c.w.loseOnHand(c.p); c.w.settlePlaces(c.p); assert.equal(c.p.places.filter(Boolean).length, 0); assert.deepEqual(c.p.stored, kept);
  c.w.evict(c.p, "evicted"); assert.equal(c.p.home, null); assert.deepEqual(c.p.stored, kept); assert.equal(count(c.p.evicted.lost), 0); c.w.submit("me", "status"); assert.deepEqual(c.p.stored, kept);
  c.w.letRoom(c.p, { ...HOME, id: "b2" }); assert.deepEqual(c.p.stored, kept); assert.ok(c.do("vault_take", { item: Object.keys(kept)[0] }).ok);
  const line = yourHomes(R, c.w, c.p, T0)[0].acts.find((a) => a.cmd === "end_lease").confirm; assert.match(line, /kept for you/); assert.doesNotMatch(line, /lost/); const had = { ...c.p.stored }; assert.ok(c.do("end_lease", { leave: true }).ok); assert.deepEqual(c.p.stored, had);
  // (The page's own city is as it was: what cannot be carried is lost.)
  const q = at_home(PAGE); q.p.stored = { lamp: 3 }; q.w.evict(q.p, "evicted"); assert.equal(q.p.evicted.lost.lamp, 3); assert.equal(q.p.places, undefined);
});

test("the home you own sold, your only one: what is in its vault is kept for the next", () => {
  const places = Array.from({ length: 900 }, (_, i) => ({ id: `q${i}`, name: `${100 + i} Test Street`, use: "residential", tag: i % 2 ? "house" : "apartments", floors: i % 2 ? 2 : 5, area: i % 2 ? 110 : 500, lon: -122.44, lat: 37.8, x: i % 20, z: 0 }));
  const c = at_home(), sale = homeListings(R, places, { week: Math.floor(c.w.time.day / 7) }).find((l) => l.kind === "sale"); c.w.ledger.mint(c.p.account, 900_000_000, "account_grant", { at: T0, key: "h" });
  const b = c.do("buy_home", { listing: sale, mortgage: false }); assert.ok(b.ok, b.error); const own = c.w.registry.owned(c.p.account, "home")[0]; if (c.p.home?.room !== own.id) { const m = c.do("move_home", { home: own.id }); assert.ok(m.ok, m.error); } if (c.p.lease) c.do("end_lease", { leave: true });
  assert.equal(c.p.home.room, own.id); c.p.stored = { lamp: 2, saw: 1 }; const r = c.do("sell_home", { home: own.id }); assert.ok(r.ok, r.error); assert.deepEqual(c.p.stored, { lamp: 2, saw: 1 });
});
test("with no home what there is no place for stays on you", () => {
  const c = at_home(); c.w.evict(c.p, "evicted"); for (const i of [...EIGHT, "drill", "axe"]) c.p.inventory[i] = (c.p.inventory[i] || 0) + 1; c.do("status"); assert.equal(c.p.places.filter(Boolean).length, PLACES); assert.equal(count(c.p.inventory), 10); assert.equal(count(pocketsOf(R, c.p)), 2);
});

for (const v of ["1.3", "1.4"]) test(`a save of ${v}: nothing in it is lost`, () => {
  const text = readFileSync(new URL(`./fixtures/save-${v}.json`, import.meta.url), "utf8"), was = JSON.parse(text).players[0], w = CityWorld.fromJSON(R, JSON.parse(text)), p = [...w.players.values()][0];
  const sum = (q) => { const o = {}; for (const s of [q.inventory, q.stored]) for (const [k, n] of Object.entries(s || {})) o[k] = (o[k] || 0) + n; return o; }; assert.equal(was.places, undefined); assert.ok(count(was.inventory) > PLACES + 4);
  assert.deepEqual(sum(p), sum(was)); assert.equal(p.places.filter(Boolean).length, PLACES); assert.ok(count(p.stored) > count(was.stored), "the rest is in the vault"); assert.deepEqual(p.outfit, was.outfit, "what you have on, you have on"); assert.ok(!Object.keys(p.stored).some((i) => !isReal(R, i) && !was.stored?.[i]), "what is no real thing stays on you");
  for (const i of ["apple", "bandage", "t_shirt"]) assert.equal(p.inventory[i], was.inventory[i]); const again = CityWorld.fromJSON(R, JSON.parse(JSON.stringify(w.toJSON()))).players.get(p.id); assert.deepEqual(again.places, p.places); assert.deepEqual(sum(again), sum(was)); assert.equal(w.ledger.balance(p.account), CityWorld.fromJSON(PAGE, JSON.parse(text)).ledger.balance(p.account));
});

// ---- the pop-up, Q and the phone ------------------------------------------------------------------------

function live({ plan = null, home = { building: "b1", x: 0, z: 0 } } = {}) {
  const c = at_home(), said = [], save = { all: {}, kept: 0, keep() { this.kept += 1; } }, P = { R, at: { x: 0, z: 0, yaw: 0 }, room: "b1", car: {}, courtroom: {}, police: {}, choices: { close() {} }, sounds: { hear() {} }, notify: (s) => said.push(s), self: () => c.p, world: () => c.w, fresh: async () => {}, now: () => T0,
    send: async (cmd, a) => c.do(cmd, { ...a, at: { x: 0, z: 0, lon: -122.44, lat: 37.8 } })   /* (as economy.mjs: where you stand goes with every command) */, crime: { glass: { hand: () => c.p.hands || null }, robbery: { hot: () => [] } } };
  P.vault = new LiveVault(P, { save, home: () => home, plan: async () => plan }); return { ...c, P, V: P.vault, save, said };
}
test("the pop-up: your inventory anywhere, the vault at its door, put away when you walk off", async () => {
  const c = live(), V = c.V; for (const i of [...EIGHT, "drill", "sandwich"]) c.do("buy_online", { item: i }); assert.equal(V.snapshot(), null); assert.ok((await V.act({ act: "bag_open" })).ok); assert.equal(V.snapshot().vault, false);
  let l = await V.act({ act: "things_list" }); assert.equal(l.places.length, PLACES); assert.ok(l.places.every((t) => t.name && t.icon && t.tint)); assert.deepEqual(l.stored, [], "the vault is not seen from here"); assert.deepEqual(l.pockets.map((t) => t.id), ["sandwich"]); assert.equal(l.hand, -1, "nothing in the hand is no place");
  assert.equal((await V.act({ act: "things_take", item: "drill", at: 0 })).ok, false, "nor reached"); l = await V.act({ act: "things_hold", at: 2 }); assert.ok(l.ok, l.error); assert.equal(l.hand, 2); assert.equal(c.p.hands, c.p.places[2]); l = await V.act({ act: "things_hold", at: 2 }); assert.equal(c.p.hands, null);
  c.P.at.x = 5; V.step(); assert.equal(V.open, false); c.P.at.x = 0;
  // The vault.
  await V.act({ act: "vault_door", building: "b1", door: { x: 8, z: 0, nx: -1, nz: 0 } }); assert.equal(c.save.kept, 1); assert.match((await V.act({ act: "vault_open" })).error, /door of your vault/); c.P.at.x = 7; assert.ok((await V.act({ act: "vault_open" })).ok); assert.equal(V.snapshot().vault, true);
  l = await V.act({ act: "things_list" }); assert.deepEqual(l.stored.map((t) => t.id), ["drill"]); l = await V.act({ act: "things_take", item: "drill", at: 1 }); assert.ok(l.ok, l.error); assert.equal(l.places[1].id, "drill"); assert.equal(l.stored[0].id, EIGHT[1]); l = await V.act({ act: "things_put", at: 2 }); assert.ok(l.ok, l.error); assert.equal(l.places[2], null); assert.ok(l.stored.some((t) => t.id === EIGHT[2])); l = await V.act({ act: "things_put", item: "sandwich" }); assert.equal(l.pockets.length, 0);
  assert.equal(V.told()?.open ?? true, true); assert.ok((await V.act({ act: "things_close" })).ok); await null; assert.equal(V.snapshot(), null); assert.equal(V.told().open, false); c.P.police.chase = { on: true }; assert.equal((await V.act({ act: "vault_open" })).ok, false, "not with the police after you");
});
test("the vault opens from its own floor, not from the room below it or above", async () => {
  const { LiveVault, STOREY_M } = await import("../server/live/vault.mjs"), V = Object.create(LiveVault.prototype), at = { x: -1698, z: -671.2 }; assert.ok(STOREY_M < 2.2);
  Object.assign(V, { play: { at }, stood: () => ({ x: -1699.285, y: 9.088, z: -672.1 }) });   // (89 Cervantes Blvd, 2 January 2027)
  for (const [y, can] of [[9.09, true], [9.5, true], [undefined, true], [4.73, false], [12.2, false]]) { at.y = y; assert.equal(V.nearDoor(), can, String(y)); }
});

test("Q takes out your places in their order, then nothing; clothes and food never", async () => {
  const c = live(); for (const i of ["hammer", "flashlight", "pocket_knife", "sandwich", "t_shirt", "watch"]) c.do("buy_online", { item: i }); c.do("place_move", { from: 2, to: 0 }); const seen = []; for (let i = 0; i < 5; i += 1) { await c.V.draw(); seen.push(c.p.hands); }
  assert.deepEqual(seen, ["pocket_knife", "flashlight", "hammer", null, "pocket_knife"]); const none = live(); assert.equal((await none.V.draw()).ok, false); assert.match(none.said[0], /inventory is empty/);
});
test("Home & things opens your inventory and, whenever you are at home, the home editor", async () => {
  const c = live(); c.do("buy_online", { item: "hammer" }); let near = false; c.P.homeEdit = { near: () => near, plan: async () => null, open: async () => ({ ok: true }) };
  const o = () => ({ R, play: c.P, player: c.p, world: c.w, home: { building: "b1", x: 0, z: 0 }, at: c.P.at, now: T0, places: new Map(), status: () => c.w.cmd_status("me") }), page = () => phoneOf({ app: "things" }, o());
  let rows = page().rows; assert.equal(rows[0].id, "inventory"); assert.equal(rows[0].value, `1 of ${PLACES}`); const edit = () => page().rows.find((r) => r.text === "Edit your home"); assert.equal(edit().id, "to|home"); near = true; assert.equal(edit().id, "furnish"); c.P.homeEdit.without = "b1"; assert.equal(edit().id, undefined);
  const go = press({ app: "things" }, "inventory", o()), r = await go.run(c.P); assert.ok(r.ok && r.going); assert.ok(c.V.open); const item = phoneOf({ app: "things", item: "hammer" }, o()); assert.match(item.buttons[0].word, /in your hand/); await press({ app: "things", item: "hammer" }, item.buttons[0].id, o()).run(c.P); assert.equal(c.p.hands, "hammer");
});

// ---- where its door stands ------------------------------------------------------------------------------

test("the vault's door stands where the plan says; in an old plan on a metre of wall with nothing before it", async () => {
  const room = [[0, 0], [4, 0], [4, 3], [0, 3], [0, 0]], poly = (r) => ({ type: "Polygon", coordinates: [r] }), made = { storeys: [{ level: 0, elevation_m: 1, footprint: poly(room), rooms: [{ id: "hall", kind: "hallway", polygon: poly(room) }], walls: [], objects: [], openings: [{ entrance: true, segment: { coordinates: [[0, 1], [0, 2]] } }] }, { level: 1, elevation_m: 4, footprint: poly(room), rooms: [], walls: [], objects: [], openings: [] }],
    vault: { storey: 1, room: "r", a: [3, 0], b: [2, 0], normal: [0, 1], elevation_m: 4, height_m: 2.2, free: poly([[2, 0], [3, 0], [3, 1.1], [2, 1.1], [2, 0]]) } };
  assert.deepEqual(vaultSpots(made), [{ x: 2.5, z: 0, nx: 0, nz: 1, rise: 3, wide: 1, storey: 1, room: "r", named: true }]);
  const V = live({ plan: { base: made, house: made, origin: { x: 100, z: 200 } } }).V; V.spots(); await new Promise((r) => setImmediate(r)); assert.deepEqual(V.told().spots, [[10250, 20000, 0, -1, 300, 100]], "in Unreal's own measure, the city's z south");
  const dir = new URL("../server/live/homes/", import.meta.url); let n = 0;
  for (const f of readdirSync(dir).filter((q) => /^\d+\.json\.gz$/.test(q))) { const h = asDrawn(JSON.parse(gunzipSync(readFileSync(new URL(f, dir))))), s = vaultSpots(h); n += 1; assert.ok(s.length, f); for (const q of s) { const st = h.storeys.find((k) => k.level === q.storey); assert.ok(isFree(st, q, ringOf(st.rooms.find((r) => r.id === q.room).polygon), stairsOn(h, st)), f); } }
  assert.ok(n >= 2);
});
