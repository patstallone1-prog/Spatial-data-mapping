// The code to change any home, and the new homes in the editor (server/live/home-editor.mjs, docs/230-homes.md).
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { gunzipSync } from "node:zlib";

import { CATALOGUE, HomeEditor, cardOf, changeable } from "../server/live/home-editor.mjs";
import { HomeSave } from "../server/live/home-save.mjs";

const read = (p) => JSON.parse(gunzipSync(readFileSync(new URL(p, import.meta.url)))), THEIRS = "262746395", MINE = "263347488";
const PLANS = { [THEIRS]: read("./fixtures/home-own-262746395.json.gz"), [MINE]: read("../server/live/homes/263347488.json.gz") };
function play(state = null, at = { x: 300, z: 0 }) {
  const P = { t: 1e6, at, room: null, hold: null, moment: null, riding: null, car: { active: false }, courtroom: { active: false }, now: () => P.t, asks: { reseat: async () => {} },
    live: { F: { toLonLat: (x, z) => [x, z], fromLonLat: (x, z) => [x, z] }, roster: { places: new Map([[MINE, { x: 0, z: 0 }], [THEIRS, { x: 300, z: 4 }], ["77", { x: 600, z: 0 }]]) } } };
  const save = new HomeSave(state), plans = { of: async (id) => (PLANS[id] ? { house: structuredClone(PLANS[id]), origin: id === MINE ? [0, 0] : [300, 4] } : null) };
  P.homeEdit = new HomeEditor(P, { save, home: () => ({ building: MINE, x: 0, z: 0 }), plans }); return { P, E: P.homeEdit, save };
}
const ask = (E, body) => E.act({ act: "home_edit", ...body });

test("any home opens, yours or not, from inside it or at its door, and only where there is one", async () => {
  const { P, E } = play(); assert.equal((await ask(E, { op: "open" })).ok, false, "your own is far off");
  const got = await ask(E, { op: "any" }); assert.deepEqual([got.ok, got.building], [true, THEIRS]); assert.equal(E.told().building, THEIRS); assert.equal(E.told().open, true);
  assert.ok((await ask(E, { op: "open" })).floors.length >= 3);
  Object.assign(P.at, { x: 600, z: 0 }); assert.match((await ask(play(null, { x: 600, z: 0 }).E, { op: "any" })).error, /no home/); assert.match((await ask(play(null, { x: 450, z: 300 }).E, { op: "any" })).error, /Stand in a home/);
  P.hold = "held"; assert.equal((await ask(E, { op: "any" })).ok, false, "not while something has hold of you");
});
test("the phone offers it in another's home, never in place of your own", () => {
  const { P, E } = play(); assert.equal(E.other().building, THEIRS); P.room = MINE; assert.equal(E.other(), null); P.room = THEIRS; assert.equal(E.other().building, THEIRS); P.room = null; Object.assign(P.at, { x: 450, z: 0 }); assert.equal(E.other(), null);
});
test("what was changed there is kept, is there again the next time you come by, and your own home is yours again when you are home", async () => {
  const dir = mkdtempSync(join(tmpdir(), "kerbside-any-")), { P, E } = play(dir); await ask(E, { op: "any" });
  const o = await ask(E, { op: "open" }), rooms = o.floors.flatMap((f) => f.rooms); let sofa = null, room = null; for (const r of rooms) { const i = (await ask(E, { op: "room", room: r.id })).items?.find((q) => q.kind === "sofa"); if (i) { sofa = i; room = r; break; } }
  assert.ok(sofa, "a sofa to take out"); assert.equal((await ask(E, { op: "remove", id: sofa.id })).ok, true); await ask(E, { op: "close" });
  const gone = async (e) => !(await ask(e, { op: "pieces" })).pieces.some((p) => p[0] === sofa.id);
  const next = play(dir); assert.equal(next.E.told().building, THEIRS, "the changed home near you is the one drawn"); assert.ok(await gone(next.E)); assert.equal((await ask(next.E, { op: "room", room: room.id })).items.some((i) => i.id === sofa.id), false);
  Object.assign(next.P.at, { x: 2, z: 2 }); assert.equal(next.E.told().building, MINE); Object.assign(P.at, { x: 2, z: 2 }); assert.equal(E.told().building, MINE);
});
test("a new home is drawn whole, piece by piece, nothing cut out of the map, each piece as its plan has it", async () => {
  const { E } = play(); await ask(E, { op: "any" }); const got = await ask(E, { op: "pieces" }), all = PLANS[THEIRS].storeys.flatMap((s) => s.objects);
  assert.equal(got.own, true); assert.deepEqual(got.cuts, []); assert.equal(got.pieces.length, all.length);
  for (const p of got.pieces) assert.ok(Math.abs(Math.abs(p[6]) - 1) < 0.01 || !CATALOGUE.pieces[all.find((o) => o.id === p[0]).asset.id].own, `${p[1]} keeps its size`);
  const flipped = (role) => got.pieces.find((p) => p[0] === all.find((o) => o.role === role).id)[7] < 0; assert.equal(flipped("sofa"), true); assert.equal(flipped("wall_art"), false, "words on a picture are read from left to right");
});
test("new pieces can be had, put down, turned over and taken back", async () => {
  const { E } = play(); await ask(E, { op: "any" }); const o = await ask(E, { op: "open" }), room = o.floors.flatMap((f) => f.rooms).find((r) => /Living/.test(r.name)) || o.floors[0].rooms.find((r) => r.can);
  const offer = (await ask(E, { op: "offer", room: room.id, q: "armchair" })).items; assert.equal(CATALOGUE.pieces[offer[0].id].own, 2, "the new ones first"); assert.ok(offer[0].picture);
  const n = (await ask(E, { op: "pieces" })).pieces.map((p) => p[0]).sort(); let put = null; for (const i of [...offer, ...(await ask(E, { op: "offer", room: room.id, kind: "plant" })).items]) { const r = await ask(E, { op: "add", room: room.id, piece: i.id }); if (r.ok) { put = r; break; } }
  assert.ok(put, "something fits"); const is = (await ask(E, { op: "pieces" })).pieces.map((p) => p[0]); assert.ok(is.includes(put.id) && !n.includes(put.id));
  assert.equal((await ask(E, { op: "undo" })).ok, true); assert.deepEqual((await ask(E, { op: "pieces" })).pieces.map((p) => p[0]).sort(), n, "all as it was");
});
test("every new piece to choose from has a picture", () => { for (const c of Object.values(CATALOGUE.pieces)) if (c.own && !c.hidden && changeable(c.kind, c.size)) assert.ok(cardOf(c.mesh), c.mesh); });
