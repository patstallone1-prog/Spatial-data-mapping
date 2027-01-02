// Your home in the live city: the first minutes (server/live/tutorial.mjs) and what stands in it (home-editor.mjs), on the
// home every new player was given at first, whose plan comes with the game.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { gunzipSync } from "node:zlib";

import { loadCity } from "../server/city/load.mjs";
import { Choices } from "../server/live/choices.mjs";
import { FIRST_HOMES, LiveEconomy } from "../server/live/economy.mjs";
import { CATALOGUE, cardOf, HomeEditor, TEN, changeable, changed, differences } from "../server/live/home-editor.mjs";
import { asDrawn, entranceOf, streetDoor, touch, walkWay } from "../server/live/home-plan.mjs";
import { HomeSave } from "../server/live/home-save.mjs";
import { HomePlans, homeSeats } from "../server/live/seats.mjs";
import { Tutorial } from "../server/live/tutorial.mjs";

const { R } = loadCity(), B = "263347488", FILE = JSON.parse(gunzipSync(readFileSync(new URL(`../server/live/homes/${B}.json.gz`, import.meta.url)))), ORIGIN = { x: 100, z: 200 };
function play(state = null) {
  const save = new HomeSave(state), P = { R, t: 1e6, at: { x: 0, z: 0, y: 0, yaw: 0 }, room: null, hold: null, moment: null, riding: null, screen: null, car: { active: false }, courtroom: { active: false }, said: [], now: () => P.t, notify: (s) => P.said.push(s), self: () => ({ lease: { rent: 135_000 } }),
    live: { F: { toLonLat: (x, z) => [x, z], fromLonLat: () => [ORIGIN.x, ORIGIN.z] }, roster: { places: new Map([[B, { x: 110, z: 190 }]]) } }, asks: { seat: null, rooms: new Map() } };
  P.choices = new Choices(P); const home = () => ({ building: B, x: P.door.x, z: P.door.z, yaw: 0 }); P.door = streetDoor(FILE, ORIGIN);
  const edit = (P.homeEdit = new HomeEditor(P, { save, home, plans: new HomePlans({ dir: null, whole: true, get: () => assert.fail("the first home needs no network") }) }));
  const foot = FILE.storeys[0].footprint.coordinates[0].map(([x, z]) => [ORIGIN.x + x, ORIGIN.z - z]), inside = (x, z) => foot.reduce((s, a, i) => { const b = foot[(i || foot.length) - 1]; return (a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0] ? !s : s; }, false);
  P.tutorial = new Tutorial(P, { save, home, edit, door: () => P.door, free: (x, z) => !inside(x, z), plan: (b) => edit.plan(b) });
  return { P, save, edit, T: P.tutorial, at: async (x, z) => { Object.assign(P.at, { x, z }); for (let i = 0; i < 4; i += 1) { P.t += 500; P.tutorial.step(); P.choices.step(); await new Promise((r) => setImmediate(r)); } } };
}
const ask = (e, body) => e.act({ act: "home_edit", ...body });

test("a new player is led home: the line, the planks, the door, a chair, what the house is, and the offer", async () => {
  const c = play(), { P, T } = c; assert.equal(T.stage, "done", "nobody who has played already"); T.begin(); assert.equal(T.stage, "go");
  const from = T.spot({ x: 1, z: 1 }), w = T.way, far = Math.hypot(from.x - P.door.x, from.z - P.door.z); assert.ok(far > 8 && far < 21, `begins ${far.toFixed(1)} m from the door`);
  await c.at(from.x, from.z); assert.match(T.told().hint, /\bW\b/); assert.equal(T.told().line.length, 3); assert.ok(T.told().planks);
  const to = (k) => [from.x + (w.foot[0] - from.x) * k, from.z + (w.foot[1] - from.z) * k];
  await c.at(...to(0.35)); assert.match(T.told().hint, /Space/); await c.at(...to(0.6)); assert.match(T.told().hint, /\bW\b/); await c.at(...to(1)); assert.match(T.told().hint, /Enter/);
  const plan = await c.edit.plan(B); P.asks.rooms.set(B, homeSeats(plan.house, B, ORIGIN, 0)); P.room = B;
  await c.at(P.door.x + P.door.nx, P.door.z + P.door.nz); assert.equal(T.stage, "sit"); assert.ok(T.told().line.length >= 2, "the line goes on to the chair"); assert.ok(T.seat && !T.seat.bed);
  P.asks.seat = { id: T.seat.id }; await c.at(T.seat.x, T.seat.z); await c.at(T.seat.x, T.seat.z);
  const said = P.choices.snapshot(); assert.match(said.lines.join(" "), /first 2 months you owe rent of .1,350 a month/); assert.match(said.lines.join(" "), /even if you are killed.*stolen goods/);
  await P.choices.choose("next"); await c.at(T.seat.x, T.seat.z); assert.equal(P.choices.snapshot().options[0].id, "edit"); await P.choices.choose("edit"); assert.equal(T.stage, "done"); assert.equal(c.edit.told().open, true);
});
test("it goes on after a quit, is never in the way, and can be skipped", async () => {
  const dir = mkdtempSync(join(tmpdir(), "kerbside-home-")), c = play(dir); c.T.begin(); c.T.to("sit");
  const d = play(dir); assert.equal(d.T.stage, "sit"); d.T.begin(); assert.equal(d.T.stage, "sit", "begun once");
  d.P.car.active = true; await d.at(d.P.door.x, d.P.door.z); assert.equal(d.T.told()?.hint ?? null, null); d.P.car.active = false; await d.at(900, 900); assert.equal(d.T.told()?.hint ?? null, null, "nor away from home");
  d.T.skip(); assert.equal(play(dir).T.stage, "done"); writeFileSync(join(dir, "home.json"), "{"); assert.equal(play(dir).T.stage, "done", "a file that cannot be read stops nothing");
});
test("the rooms from above: ten for each, a kind, a search, and the nearest in size to take another's place", async () => {
  const c = play(), E = c.edit; assert.equal((await ask(E, { op: "add" })).ok, false, "only while it is open"); c.P.room = B; const o = await ask(E, { op: "open" });
  assert.deepEqual(o.floors.map((f) => f.level), [0, 1, 2]); const living = o.floors[0].rooms[0]; assert.equal(living.name, "Living room");
  for (const f of o.floors) for (const r of f.rooms) assert.equal((await ask(E, { op: "offer", room: r.id })).items.length, TEN, r.name);
  const names = async (q) => (await ask(E, { op: "offer", room: living.id, q })).items.map((i) => CATALOGUE.pieces[i.id].kind);
  assert.equal((await names("couch"))[0], "sofa"); assert.equal((await names("fridge"))[0], "refrigerator"); assert.equal((await names("tv"))[0], "television"); assert.deepEqual(await names("xyzzy"), []);
  const sofa = (await ask(E, { op: "room", room: living.id })).items.find((i) => i.kind === "sofa"), others = (await ask(E, { op: "offer", room: living.id, for: sofa.id })).items; assert.equal(others.length, TEN); assert.ok(others.every((i) => CATALOGUE.pieces[i.id].kind === "sofa"));
  c.P.hold = "held"; assert.equal(E.told().open, false, "put away when something has hold of you");
});
test("a change is kept, drawn in place of what was there, and nothing ends up in a door, on the stairs or in another piece", async () => {
  const dir = mkdtempSync(join(tmpdir(), "kerbside-home-")), c = play(dir), E = c.edit; c.P.room = B; const o = await ask(E, { op: "open" }), living = o.floors[0].rooms[0]; const whole = await ask(E, { op: "pieces" }); assert.ok(whole.pieces.length > 240 && whole.pieces.every((q) => q[9] === 1), "all of it, as it was built");
  const room = async () => (await ask(E, { op: "room", room: living.id })).items, sofa = (await room()).find((i) => i.kind === "sofa");
  const p = await E.plan(B), s = p.base.storeys[0], hall = s.openings.find((q) => q.clearance), door = hall.clearance.coordinates[0][0];
  const into = await ask(E, { op: "move", id: sofa.id, x: (ORIGIN.x + door[0]) * 100, y: (ORIGIN.z - door[1]) * 100 }); if (into.ok) { const now = p.house.storeys[0].objects.find((q) => q.id === sofa.id); assert.ok(Math.hypot(now.position_m[0] - door[0], now.position_m[2] - door[1]) > 0.3); await ask(E, { op: "undo" }); }
  assert.ok((await ask(E, { op: "remove", id: sofa.id })).ok); let d = await ask(E, { op: "pieces" }); assert.ok(d.cuts.some((q) => q[0] === sofa.id && Math.hypot(q[1] - sofa.x, q[2] - sofa.y) < 1)); assert.ok(!d.pieces.some((q) => q[0] === sofa.id));
  let n = 0; for (const r of o.floors.flatMap((f) => f.rooms).slice(0, 7)) for (const i of (await ask(E, { op: "offer", room: r.id })).items) n += Boolean((await ask(E, { op: "add", room: r.id, piece: i.id })).ok); assert.ok(n > 30, `${n} put somewhere`);
  for (const f of p.house.storeys) { const mine = f.objects.filter((q) => q.id.startsWith("mine:") && q.support.kind === "floor"); for (const q of mine) for (const k of f.objects) if (k !== q && (k.support?.kind || "floor") === "floor") assert.ok(!touch(q, k, -0.01), `${q.role} in ${k.role}`); }
  d = await ask(E, { op: "pieces" }); assert.ok(d.pieces.filter((q) => q[9] === 0).length >= n && d.pieces.every((q) => q.length === 13 && q.slice(2, 10).every(Number.isFinite) && q[12] > 0));
  const again = play(dir); assert.deepEqual(differences(p.base, (await again.edit.plan(B)).house).set.length, differences(p.base, p.house).set.length, "there after a restart"); again.P.room = B; assert.equal((await ask(again.edit, { op: "pieces" })).pieces.length, d.pieces.length);
  for (let k = 0; k < 30; k += 1) await ask(E, { op: "undo" }); assert.ok(differences(p.base, p.house).set.length < n);
});
test("a rug is stretched, a lamp goes with its table, and one of the same kind takes a sofa's place", async () => {
  const c = play(), E = c.edit; c.P.room = B; const o = await ask(E, { op: "open" }), living = o.floors[0].rooms[0].id, items = (await ask(E, { op: "room", room: living })).items, rug = items.find((i) => i.kind === "rug"), lamp = items.find((i) => i.kind === "table_lamp"), sofa = items.find((i) => i.kind === "sofa");
  assert.ok(rug.size && !sofa.size); assert.ok((await ask(E, { op: "size", id: rug.id, w: rug.w * 1.4, d: rug.d * 1.2 })).ok); assert.ok((await ask(E, { op: "room", room: living })).items.find((i) => i.id === rug.id).w > rug.w * 1.1);
  const p = await E.plan(B), on = p.house.storeys[0].objects.find((q) => q.id === lamp.id).support.id, table = items.find((i) => i.id === on); let went = null; for (const [dx, dy] of [[0, 60], [0, -60], [60, 0], [-60, 0], [90, 90], [-90, 90]]) { went = await ask(E, { op: "move", id: table.id, room: living, x: table.x + dx, y: table.y + dy }); if (went.ok) break; } assert.ok(went.ok, went.error);
  const after = (await ask(E, { op: "room", room: living })).items, t = after.find((i) => i.id === on), l = after.find((i) => i.id === lamp.id); assert.ok(Math.abs(t.x - table.x - l.x + lamp.x) < 0.2 && Math.abs(t.y - table.y - l.y + lamp.y) < 0.2 && Math.hypot(t.x - table.x, t.y - table.y) > 5);
  let r; for (const i of (await ask(E, { op: "offer", room: living, for: sofa.id })).items) { r = await ask(E, { op: "swap", id: sofa.id, piece: i.id }); if (r.ok) break; } assert.ok(r.ok, r.error); const now = (await ask(E, { op: "room", room: living })).items.find((i) => i.id === r.id); assert.equal(now.kind, "sofa"); assert.ok(Math.hypot(now.x - sofa.x, now.y - sofa.y) < 250);
});
test("the plan as it stands: a door on the street and a way through the rooms", () => {
  const h = asDrawn(FILE), e = entranceOf(h); assert.ok(e); const way = walkWay(e.storey, [e.x, e.z], [e.x - 5, e.z - 9]); assert.ok(way && way.length >= 2); assert.ok(Math.hypot(way.at(-1)[0] - e.x + 5, way.at(-1)[1] - e.z + 9) < 2.5);
  assert.equal(changed(h, null), h); assert.ok(h.storeys.flatMap((s) => s.objects).filter((o) => CATALOGUE.pieces[o.asset.id]).length > 240, "nearly all of it can be moved");
});
test("a new player's home is a modest one with its door at the walk, and whoever has a home keeps it", async () => {
  const doors = JSON.parse(readFileSync(new URL("../server/live/home-doors.json", import.meta.url))).homes, { R, canon } = loadCity(), E = () => new LiveEconomy({ R, canon, state: null, now: () => Date.UTC(2027, 0, 1, 20) });
  for (const id of FIRST_HOMES) {
    const p = canon.places.get(id), h = asDrawn(JSON.parse(gunzipSync(readFileSync(new URL(`../server/live/homes/${id}.json.gz`, import.meta.url))))), e = entranceOf(h), rooms = e.storey.rooms.map((r) => r.area_m2); assert.equal(p.use, "residential"); const drawn = doors[id][0]; assert.ok(Math.hypot(drawn[0] - p.x, drawn[1] - p.z) < 15, "its door is the one in the map"); assert.ok(p.area > 60 && p.area < 150, `${id}: ${p.area} m2`);
    assert.ok(Math.max(...rooms) < 40, "no hall"); assert.ok(new Set(e.storey.objects.map((o) => o.room_id)).size >= 5, "furnished"); assert.ok(h.envelope.floor_y_m - h.envelope.shell_base_y_m < 0.5, "no more than a step up");
    assert.ok(e.storey.rooms.find((r) => r.kind === "living")); const missing = h.storeys.flatMap((s) => s.objects).filter((o) => !CATALOGUE.pieces[o.asset.id] && !/^(kiln|procedural):/.test(o.asset.id)); assert.deepEqual(missing.map((o) => o.asset.id), []);
  }
  const e = E(); e.setPosition(-1455, -339); assert.ok((await e.ensureJoined()).ok); assert.equal((await e.wallet()).home, FIRST_HOMES[0]); assert.equal((await e.ensureJoined()).joined, false);
  // (Where one joins does not matter, as long as it is the city; a home that is theirs is never changed here.)
  const far = E(); far.setPosition(-2100, -300); await far.ensureJoined(); assert.equal((await far.wallet()).home, FIRST_HOMES[0]);
});
test("in your own home a picture hangs on a wall, and is a picture", async () => {
  for (const b of FIRST_HOMES) {
    const c = play(), E = c.edit; E.homeAt = () => ({ building: b, x: 0, z: 0 }); c.P.live.roster.places.set(b, { x: 0, z: 0 }); const p = await E.plan(b), hung = p.base.storeys.flatMap((s) => s.objects.filter((o) => o.support?.kind === "wall").map((o) => [s, o])); assert.ok(hung.length >= 8);
    const d = ([x, z], [a, q]) => { const dx = q[0] - a[0], dz = q[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz); };
    for (const [s, o] of hung) { assert.ok(!/^spawn_home_picture/.test(o.asset.id)); for (const q of s.openings) if (q.segment?.coordinates?.length > 1) assert.ok(d([o.position_m[0], o.position_m[2]], [q.segment.coordinates[0], q.segment.coordinates.at(-1)]) > 0.2, `${b}: ${o.id} in the air`); }
    const got = await ask(E, { op: "pieces" }), raw = asDrawn(JSON.parse(gunzipSync(readFileSync(new URL(`../server/live/homes/${b}.json.gz`, import.meta.url))))).storeys.flatMap((s) => s.objects).filter((o) => o.support?.kind === "wall" && CATALOGUE.pieces[o.asset.id]);
    for (const o of raw) { const cut = got.cuts.find((q) => q[0] === o.id), [x, y] = E.at(p, [o.position_m[0], o.position_m[2]]); assert.ok(cut && Math.hypot(cut[1] - x, cut[2] - y) < 0.2, `${o.id} left out of the map where the map has it`); }
  }
});
test("passers-by go round the planks, and nobody further off is moved", () => {
  const c = play(), T = c.T; T.begin(); const w = (T.find(), T.way), p = w.planks, L = Math.hypot(w.foot[0] - w.start[0], w.foot[1] - w.start[1]), u = [(w.foot[0] - w.start[0]) / L, (w.foot[1] - w.start[1]) / L], n = [-w.door.nx, -w.door.nz]; let last = null, least = 9;
  for (let a = -9; a <= 9; a += 0.1) for (const b of [0, 0.3]) {
    const q = { x: p.x + u[0] * a + n[0] * b, z: p.z + u[1] * a + n[1] * b, yaw: Math.atan2(-u[0], -u[1]), speed: 1.3 }, was = { ...q }; T.keepOff([q]); const off = (q.x - p.x) * n[0] + (q.z - p.z) * n[1];
    if (Math.abs(a) > 5.01) assert.deepEqual(q, was); if (Math.abs(a) < 0.75) least = Math.min(least, off); if (b === 0) { if (last !== null) assert.ok(Math.abs(off - last) < 0.06, "a step at a time"); last = off; }
    assert.ok(Math.abs(Math.atan2(Math.sin(q.yaw - was.yaw), Math.cos(q.yaw - was.yaw))) < 0.5);
  }
  assert.ok(least > 0.9, `${least.toFixed(2)} m`); const q = { x: p.x, z: p.z, yaw: 0, speed: 0 }; T.skip(); T.keepOff([q]); assert.equal(q.x, p.x);
});
test("the room's own kinds come first, what stands alone of its kind has relatives, and every card has its picture and a name that tells", async () => {
  const c = play(), E = c.edit; c.P.room = B; const o = await ask(E, { op: "open" }), kitchen = o.floors[0].rooms.find((r) => r.name === "Kitchen"), got = await ask(E, { op: "room", room: kitchen.id });
  assert.deepEqual(got.kinds.slice(0, 4), ["counter", "sink_counter", "cooker", "refrigerator"]); assert.equal(new Set(got.kinds).size, o.kinds.length);
  const sink = got.items.find((i) => i.kind === "sink_counter"), others = (await ask(E, { op: "offer", room: kitchen.id, for: sink.id })).items; assert.equal(others.length, TEN); assert.ok(others.some((i) => CATALOGUE.pieces[i.id].kind === "counter"));
  const shown = Object.values(CATALOGUE.pieces).filter((p) => !p.hidden); for (const p of shown) assert.ok(cardOf(p.mesh)?.startsWith("/9j/"), p.mesh); assert.equal(cardOf("home_none"), null);
  const sofas = (await ask(E, { op: "offer", room: kitchen.id, kind: "sofa" })).items.map((i) => i.name); assert.ok(new Set(sofas).size >= 7, sofas.join()); assert.ok(!sofas.includes("Sofa"));
});

test("furniture and decoration can be changed, small things and ceiling lights cannot: every model that stands in the city's homes", async () => {
  const all = JSON.parse(readFileSync(new URL("./fixtures/home-furnishing.json", import.meta.url))).pieces, kinds = (yes) => [...new Set(all.filter(([kind, , on, size]) => (changeable(kind, size) && on !== "ceiling") === yes).map(([kind]) => kind))].sort();
  assert.ok(all.length > 400); assert.deepEqual(kinds(false), ["basket", "book", "bottle", "bowl", "box", "candle", "ceiling_lamp", "coffee_maker", "computer_monitor", "crate", "cushion", "cutting_board", "fire_extinguisher", "globe", "kettle", "knife_block", "laptop", "microwave", "mug", "pan", "plate", "remote", "table_clock", "teddy_bear", "toaster", "towel", "vase"]);
  for (const [kind, id, on, size] of all) if (on === "floor" && Math.max(...size) > 0.7) assert.ok(changeable(kind, size), `${kind} ${id} is furniture`);
  const c = play(), E = c.edit; c.P.room = B; const o = await ask(E, { op: "open" }), small = /^(mug|plate|bottle|book|kettle|candle|bowl|remote|pan|toaster|laptop|vase|cushion|microwave|towel|ceiling_lamp)$/;
  assert.ok(!o.kinds.some((k) => small.test(k.id)) && o.kinds.length > 30);
  for (const f of o.floors) for (const r of f.rooms) { const room = await ask(E, { op: "room", room: r.id }); assert.ok(!room.items.some((i) => small.test(i.kind) || i.on === "ceiling") && !room.kinds.some((k) => small.test(k))); assert.ok(!(await ask(E, { op: "offer", room: r.id })).items.some((i) => small.test(CATALOGUE.pieces[i.id].kind))); }
  for (const q of ["remote", "mug", "lamp", "book", "kettle"]) assert.ok(!(await ask(E, { op: "offer", room: o.floors[0].rooms[0].id, q })).items.some((i) => small.test(CATALOGUE.pieces[i.id].kind)), q);
  const mug = Object.keys(CATALOGUE.pieces).find((k) => CATALOGUE.pieces[k].kind === "mug"); assert.equal((await ask(E, { op: "add", room: o.floors[0].rooms[0].id, piece: mug })).ok, false);
});
test("what stands on a piece goes with it, and away with it, and what lies on the floor gives way", async () => {
  const c = play(), E = c.edit; c.P.room = B; const o = await ask(E, { op: "open" }), p = await E.plan(B), flat = () => p.house.storeys.flatMap((s) => s.objects), on = (id) => flat().filter((q) => q.support?.id === id);
  const table = flat().find((q) => q.role === "coffee_table" && on(q.id).length), riders = on(table.id).map((q) => q.id), small = flat().find((q) => riders.includes(q.id) && !changeable(q.role, q.size_m)); assert.ok(small, "something small is on it");
  const was = (await ask(E, { op: "room", room: table.room_id })).items.find((i) => i.id === table.id); assert.equal((await ask(E, { op: "move", id: small.id, room: table.room_id, x: was.x, y: was.y })).ok, false, "not by itself"); assert.equal((await ask(E, { op: "remove", id: small.id })).ok, false);
  const turned = await ask(E, { op: "move", id: table.id, room: table.room_id, x: was.x, y: was.y, yaw: was.yaw + 180 }); assert.ok(turned.ok, turned.error); const now = flat().find((q) => q.id === small.id), t = flat().find((q) => q.id === table.id);
  assert.ok(Math.abs(Math.hypot(now.position_m[0] - t.position_m[0], now.position_m[2] - t.position_m[2]) - Math.hypot(small.position_m[0] - table.position_m[0], small.position_m[2] - table.position_m[2])) < 0.01, "as far from its middle, turned with it");
  const flatless = Object.entries(CATALOGUE.pieces).find(([, q]) => q.kind === "ottoman" && !q.hidden)[0], got = await ask(E, { op: "swap", id: table.id, piece: flatless }); assert.ok(got.ok, got.error); assert.ok(!flat().some((q) => riders.includes(q.id)), "no top, nothing on it");
  await ask(E, { op: "undo" }); assert.ok(riders.every((id) => flat().some((q) => q.id === id))); assert.ok((await ask(E, { op: "remove", id: table.id })).ok); assert.ok(!flat().some((q) => riders.includes(q.id)));
  const floor = p.house.storeys[0], r = floor.rooms[0], sofa = floor.objects.find((q) => q.role === "sofa" && q.room_id === r.id), box = { ...structuredClone(sofa), id: "box", role: "box", size_m: [0.4, 0.3, 0.3], position_m: [...sofa.position_m] }; floor.objects.push(box); const at = (await ask(E, { op: "room", room: r.id })).items.find((i) => i.id === sofa.id);
  const moved = await ask(E, { op: "move", id: sofa.id, room: r.id, x: at.x, y: at.y }); assert.ok(moved.ok, moved.error); const b = flat().find((q) => q.id === "box"); assert.ok(!b || !touch(b, flat().find((q) => q.id === sofa.id)), "out of its way");
});
test("a room is looked at from the side that hides least, and along its house's walls", async () => {
  for (const b of [B, ...FIRST_HOMES]) { const c = play(), E = c.edit; if (b !== B) { E.homeAt = () => ({ building: b, x: 0, z: 0 }); c.P.live.roster.places.set(b, { x: 0, z: 0 }); } c.P.room = b; const o = await ask(E, { op: "open" });
    for (const f of o.floors) for (const r of [f, ...f.rooms]) { assert.ok(Math.abs(Math.hypot(...r.from) - 1) < 1e-6); const long = f.rooms.flatMap((q) => q.ring.map((a, i) => [q.ring[(i + 1) % q.ring.length][0] - a[0], q.ring[(i + 1) % q.ring.length][1] - a[1]])).sort((a, d) => Math.hypot(...d) - Math.hypot(...a))[0], k = Math.abs(long[0] * r.from[0] + long[1] * r.from[1]) / Math.hypot(...long); assert.ok(k < 0.01 || k > 0.99); } }
  const ring = [[0, 0], [6, 0], [6, 4], [0, 4], [0, 0]], tall = (z) => ({ room_id: "r", role: "wardrobe", position_m: [3, 0, z], size_m: [5, 2, 0.6], support: { kind: "floor" } }), s = (z) => ({ rooms: [{ id: "r", polygon: { coordinates: [ring] } }], objects: [tall(z)] }), E = play().edit;
  assert.ok(E.side(s(0.3), { id: "r", polygon: { coordinates: [ring] } })[1] > 0.99, "the wardrobe at the south wall is behind"); assert.ok(E.side(s(3.7), { id: "r", polygon: { coordinates: [ring] } })[1] < -0.99, "the one at the north wall too");
});

test("the walls the editor stands up: along the rooms' sides, none across a room, and a way where a door is", async () => {
  const c = play(), E = c.edit; c.P.room = B; const o = await ask(E, { op: "open" }); let ways = 0;
  const off = (q, a, b) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), t = Math.max(0, Math.min(1, ((q[0] - a[0]) * (b[0] - a[0]) + (q[1] - a[1]) * (b[1] - a[1])) / (L * L || 1))); return Math.hypot(q[0] - a[0] - t * (b[0] - a[0]), q[1] - a[1] - t * (b[1] - a[1])); };
  for (const f of o.floors) {
    assert.ok(f.walls.length > 8, `floor ${f.level}`); const sides = f.rooms.flatMap((r) => r.ring.map((a, i) => [a, r.ring[(i + 1) % r.ring.length]]));
    for (const [ax, ay, bx, by, half, way] of f.walls) { ways += way; assert.ok([ax, ay, bx, by].every(Number.isFinite) && half > 2 && half < 20); const m = [(ax + bx) / 2, (ay + by) / 2]; assert.ok(Math.min(...sides.map(([a, b]) => off(m, a, b))) < 17, `a wall at ${m} is beside no room`); }
    // Every room that can be edited has wall on most of its way round, or is open to the next.
    for (const r of f.rooms) assert.ok(f.walls.some(([ax, ay, bx, by]) => r.ring.some((a, i) => off([(ax + bx) / 2, (ay + by) / 2], a, r.ring[(i + 1) % r.ring.length]) < 17)), r.name);
  }
  assert.ok(ways > 0);
});
