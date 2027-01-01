// Your home in the live city: the first minutes (server/live/tutorial.mjs) and what stands in it (home-editor.mjs), on the
// home every new player is given, whose plan comes with the game.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { gunzipSync } from "node:zlib";

import { loadCity } from "../server/city/load.mjs";
import { Choices } from "../server/live/choices.mjs";
import { CATALOGUE, HomeEditor, TEN, changed, differences } from "../server/live/home-editor.mjs";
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
  const from = T.spot({ x: 1, z: 1 }), w = T.way, far = Math.hypot(from.x - P.door.x, from.z - P.door.z); assert.ok(far > 8 && far < 20, `begins ${far.toFixed(1)} m from the door`);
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
  const dir = mkdtempSync(join(tmpdir(), "kerbside-home-")), c = play(dir), E = c.edit; c.P.room = B; const o = await ask(E, { op: "open" }), living = o.floors[0].rooms[0]; const whole = await ask(E, { op: "pieces" }); assert.ok(whole.pieces.length > 240 && whole.pieces.every((q) => q.at(-1) === 1), "all of it, as it was built");
  const room = async () => (await ask(E, { op: "room", room: living.id })).items, sofa = (await room()).find((i) => i.kind === "sofa");
  const p = await E.plan(B), s = p.base.storeys[0], hall = s.openings.find((q) => q.clearance), door = hall.clearance.coordinates[0][0];
  const into = await ask(E, { op: "move", id: sofa.id, x: (ORIGIN.x + door[0]) * 100, y: (ORIGIN.z - door[1]) * 100 }); if (into.ok) { const now = p.house.storeys[0].objects.find((q) => q.id === sofa.id); assert.ok(Math.hypot(now.position_m[0] - door[0], now.position_m[2] - door[1]) > 0.3); await ask(E, { op: "undo" }); }
  assert.ok((await ask(E, { op: "remove", id: sofa.id })).ok); let d = await ask(E, { op: "pieces" }); assert.ok(d.cuts.some((q) => q[0] === sofa.id && Math.hypot(q[1] - sofa.x, q[2] - sofa.y) < 1)); assert.ok(!d.pieces.some((q) => q[0] === sofa.id));
  let n = 0; for (const r of o.floors.flatMap((f) => f.rooms).slice(0, 7)) for (const i of (await ask(E, { op: "offer", room: r.id })).items) n += Boolean((await ask(E, { op: "add", room: r.id, piece: i.id })).ok); assert.ok(n > 30, `${n} put somewhere`);
  for (const f of p.house.storeys) { const mine = f.objects.filter((q) => q.id.startsWith("mine:") && q.support.kind === "floor"); for (const q of mine) for (const k of f.objects) if (k !== q && (k.support?.kind || "floor") === "floor") assert.ok(!touch(q, k, -0.01), `${q.role} in ${k.role}`); }
  d = await ask(E, { op: "pieces" }); assert.ok(d.pieces.filter((q) => q.at(-1) === 0).length >= n && d.pieces.every((q) => q.length === 10 && q.slice(2).every(Number.isFinite)));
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
