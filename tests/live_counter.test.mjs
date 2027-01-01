// Whoever is at the till in the Unreal city's shops, when nobody robs them (server/live/play-counter.mjs):
// the shop's own words at the moments the page has them.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { CLERK_KINDS } from "../docs/city/clerk.mjs";
import { CityWorld } from "../docs/city/world.mjs";
import { loadCity } from "../server/city/http.mjs";
import { loadDistrict } from "../server/live/district.mjs";
import { AGAIN_MS, WAITS_MS } from "../server/live/play-counter.mjs";
import { LivePlay } from "../server/live/play.mjs";
import { LiveCity } from "../server/live/sim.mjs";

const SCRIPT = JSON.parse(readFileSync(new URL("../docs/city/npc-script.json", import.meta.url)));
const { R, canon } = loadCity(), CACHE = join(mkdtempSync(join(tmpdir(), "kerbside-counter-")), "district.json"), BLOCKS = [37.7990, -122.4392, 37.8026, -122.4334], T0 = Date.UTC(2026, 11, 17, 21, 0);
function city(item = null) {
  const at = { ms: T0 }, w = new CityWorld(R, { now: T0 }); w.submit("me", "join", { name: "Sam" }); const p = w.player("me"); if (item) { p.inventory[item] = 1; p.hands = item; }
  const live = new LiveCity({ R, district: loadDistrict({ R, canon, cachePath: CACHE, area: BLOCKS }), now: () => at.ms, transit: false });
  const play = (live.play = new LivePlay({ R, live, now: () => at.ms, random: () => 0.4, self: () => p, world: () => w, home: () => ({ x: live.player.x, z: live.player.z, yaw: 0 }), send: async () => ({ ok: true }) }));
  const step = async (n = 1) => { for (let i = 0; i < n; i += 1) { live.step(at.ms); at.ms += 100; await null; } };
  const to = (x, z) => { Object.assign(play.at, { x, z }); Object.assign(live.player, { x, z }); };
  const told = [], tell = play.bar.tell; play.bar.tell = (id, who, line, ...a) => { const r = tell(id, who, line, ...a); if (r) told.push({ id, line }); return r; };
  return { at, p, live, play, step, to, told };
}
//: Stood at the till of the first shop that has somebody to stand at it.
async function atTill(c) {
  await c.play.bar.loading; await c.step(2);
  for (const pl of c.live.roster.places.values()) {
    if (!pl.shops?.length || !pl.door) continue;
    c.to(pl.door.x + pl.door.nx * 1.2, pl.door.z + pl.door.nz * 1.2); await c.step(2);
    if (c.play.counter.visit) return pl;
  }
  return null;
}
const moment = (kind, l) => Object.entries(SCRIPT.clerk[kind]).find(([, q]) => q.some((x) => x.id === l.id))?.[0];

test("the clerk greets you once, hurries you once, wants ID over a bottle and says goodbye", async () => {
  const c = city(), pl = await atTill(c); assert.ok(pl, "somebody is at a till");
  const v = c.play.counter.visit; assert.ok(CLERK_KINDS[v.kind], v.kind);
  assert.deepEqual(c.told.map((t) => moment(v.kind, t.line)), ["greet"]); assert.equal(c.told[0].id, v.c.person.id);
  const drawn = c.play.crime.robbery.people().find((q) => q.id === v.c.person.id); assert.equal(drawn.act, "Talk");
  await c.step(WAITS_MS / 100 + 20); assert.deepEqual(c.told.map((t) => moment(v.kind, t.line)), ["greet", "hurry"]);
  await c.step(WAITS_MS / 100 + 20); assert.equal(c.told.length, 2, "once");
  v.kind = "liquor"; const adult = Object.keys(R.items).find((k) => R.items[k].adult);
  c.play.counter.paying([{ id: "bread" }]); assert.equal(c.told.length, 2, "nobody asks over bread");
  c.play.counter.paying([{ id: adult }]); assert.equal(moment("liquor", c.told[2].line), "id");
  v.kind = "books"; c.play.counter.paying([{ id: adult }]); assert.equal(c.told.length, 3, "nor in a bookshop");
  c.play.counter.paid(); assert.equal(moment("books", c.told[3].line), "bye");
});
test("talked to, there is small talk, help, a complaint and a way out, in their shop's words", async () => {
  const c = city(); assert.ok(await atTill(c)); const v = c.play.counter.visit, id = v.c.person.id; await c.step(60);
  const r = await c.play.act({ act: "talk", id }); assert.ok(r.ok, JSON.stringify(r)); assert.equal(c.play.bar.talkingTo, id);
  const T = c.play.bar.state.conv, words = () => T.options().map((o) => o.word), by = (w) => T.all().find((o) => o.word === w).id;
  assert.ok(["Say thanks", "Small talk", "Ask help", "Leave", "Complain"].every((w) => by(w))); assert.ok(!T.all().some((o) => ["Check out", "Rob"].includes(o.word)), "nothing to pay for, no weapon out: neither is offered");
  // (Which three stand there first goes by who it is; all of them are there to be had, which is asked above.)
  assert.ok(words().length <= 4 && words().includes("Leave") && words().every((w) => by(w)), words().join());
  for (const [pick, want] of [["Ask help", "how"], ["Small talk", "chat"], ["Complain", "complain"], ["Leave", "bye"]]) assert.equal(moment(v.kind, T.pick(by(pick)).line), want);
});
test("with a weapon out nobody says hello; and gone a while, you are greeted again", async () => {
  const armed = city("crowbar"); await atTill(armed); assert.equal(armed.told.length, 0);
  const c = city(), pl = await atTill(c); assert.ok(pl); c.to(pl.door.x - pl.door.nx * 30, pl.door.z - pl.door.nz * 30); await c.step(AGAIN_MS / 100 + 20); assert.equal(c.play.counter.visit, null);
});
