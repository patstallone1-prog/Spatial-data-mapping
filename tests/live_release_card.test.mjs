// The card you are let out under ("Released after 1 day in custody", or out of the hospital): behind it nobody hits, robs
// or arrests you and your own blows do nothing; it goes with 1, when you walk, or by itself (docs/201-court.md).
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { bookedFor, plain } from "../docs/city/joined-case.mjs";
import { loadRules } from "../docs/city/core.mjs";
import { CityWorld } from "../docs/city/world.mjs";
import { loadCity } from "../server/city/http.mjs";
import { loadDistrict } from "../server/live/district.mjs";
import { LivePlay } from "../server/live/play.mjs";
import { LiveCity } from "../server/live/sim.mjs";

const { R, canon } = loadCity(), CACHE = join(mkdtempSync(join(tmpdir(), "kerbside-card-")), "district.json"), T0 = Date.UTC(2026, 11, 17, 19, 0);
function city() {
  const at = { ms: T0 }, sent = [], self = { id: "me", hands: null, inventory: {}, account: "a", vitals: { strength: 50, health: 100, stamina: 80 } };
  const live = new LiveCity({ R, district: loadDistrict({ R, canon, cachePath: CACHE, area: [37.7990, -122.4392, 37.8026, -122.4334] }), now: () => at.ms, transit: false });
  const P = (live.play = new LivePlay({ R, live, now: () => at.ms, random: () => 0.4, self: () => self, home: () => ({ x: 0, z: 0, yaw: 0 }), send: async (c, a) => { sent.push([c, a]); return { ok: true, injury: { type: "sore jaw", severity: 1, health: 2 }, response: "hit back", hurt: 4 }; } }));
  live.step(at.ms);
  const go = (s, speed = 0) => { for (let t = 0; t < s; t += 0.5) { at.ms += 500; live.setPlayer({ x: 0, z: 0, speed }); P.cardStep(); } };
  const card = () => { P.card("arrested", "Released after 1 day in custody", ["x"], [{ id: "ok", word: "Continue", run: () => P.send("acknowledge_custody", {}) }]); sent.length = 0; };
  return { P, live, at, sent, go, card, said: () => sent.filter(([c]) => c === "acknowledge_custody").length };
}
const man = { id: "npc:7", x: 0, z: -1.2, yaw: 0, person: { id: "npc:7", name: "Sam Hill", role: "clerk", sex: "m", age: 34, height: 1.8 } };

test("while the card is up nobody is struck, you are not, and nobody arrests you", async () => {
  const c = city(); c.P.people = [man]; Object.assign(c.P.at, { x: 0, z: 0, yaw: 0 }); c.card();
  await c.P.act({ act: "blow", who: man.id, end: "hit", zone: "head" }); await c.P.act({ act: "blow", who: man.id, by: "them", end: "hit" }); await c.P.act({ act: "punch" }); await c.P.act({ act: "r" });
  c.P.carHit({ player: true, speed: 9, car: "v", x: 0, z: 0, yaw: 0 }, []); assert.deepEqual(c.sent, []);
  c.P.police.arrestNow({ id: "o1", crime: "assault", severity: 3 }, { x: 1, z: 1 }); assert.equal(c.P.police.locked, false); assert.equal(c.P.police.units().length, 0);
  await c.P.act({ act: "pick", id: "ok" }); assert.equal(c.P.moment, null); assert.equal(c.said(), 1);
  await c.P.act({ act: "blow", who: man.id, end: "hit", zone: "head" }); assert.ok(c.sent.some(([k]) => k === "strike_person"), "and afterwards all is as ever");
  c.P.police.arrestNow({ id: "o2", crime: "assault", severity: 3 }, { x: 1, z: 1 }); assert.equal(c.P.police.locked, true);
});
test("whoever was fighting you gives up as it comes up; a police car on its way to you waits", () => {
  const c = city(); c.P.people = [man]; Object.assign(c.P.at, { x: 0, z: 0 }); c.P.fight.start(man, { does: "fight" }); assert.equal(c.P.fight.foes.size, 1); c.card(); c.P.fight.step(0.1); assert.equal(c.P.fight.foes.size, 0);
  c.P.moment = null; c.P.police.arrestNow({ id: "o3", crime: "assault", severity: 3 }, { x: 1, z: 1 }); const was = JSON.stringify(c.P.police.units()); c.card(); for (let i = 0; i < 50; i += 1) c.P.police.frame(0.1); assert.equal(JSON.stringify(c.P.police.units()), was);
});
test("it goes by itself after 12 s, or when you walk; not at once if you were walking already", async () => {
  const c = city(); c.card(); c.go(11.5); assert.ok(c.P.moment); c.go(1); assert.equal(c.P.moment, null); assert.equal(c.said(), 1, "and the world is told, once");
  c.card(); c.go(2); c.go(0.5, 1.4); assert.equal(c.P.moment, null);
  c.card(); c.go(4, 1.4); assert.ok(c.P.moment, "time to read it"); c.go(1.5, 1.4); assert.equal(c.P.moment, null);
  c.P.card("arrested", "ARRESTED", [], [], 9000); c.go(3, 1.4); assert.ok(c.P.moment, "the one before it is not yours to put away");
});
test("names keep their capitals and are said once", () => {
  assert.equal(bookedFor([{ memo: "Battery on Sarah Murphy (Sarah Murphy)" }, { memo: "Hitting Ryan Lee with your car at 20 mph: sore_leg (7ABC123)" }, { kind: "hit_and_run" }]), "battery on Sarah Murphy, hitting Ryan Lee with your car at 20 mph: sore leg (7ABC123), hit and run");
  assert.equal(plain("battery on Sarah Murphy (Sarah Murphy)"), "Battery on Sarah Murphy"); assert.equal(bookedFor(null), "");
  const read = (f) => JSON.parse(readFileSync(new URL(`../docs/city/${f}`, import.meta.url))), RR = loadRules(read("rules.json")), w = new CityWorld(RR, { now: Date.UTC(2026, 11, 28, 20), seed: "names" });
  w.submit("me", "join", { name: "Pat", at: { x: 0, z: 0, lon: -122.437, lat: 37.80 } }); const p = w.players.get("me"), npc = { id: "n1", name: "Sarah Murphy" };
  const a = w.offence(p, "battery", { npc, memo: "battery on Sarah Murphy" }), b = w.offence(p, "theft", { npc }), s = w.submit("me", "police_stop", { offences: [a.id, b.id], outcome: "arrest" }); assert.ok(s.ok, s.error);
  const memos = [...w.billing.bills.values()].map((q) => q.memo).filter((m) => /Sarah/.test(m)); assert.equal(memos.length, 2); for (const m of memos) assert.equal(m.split("Sarah Murphy").length, 2, m);
  for (const e of RR.business.jail_story) assert.doesNotMatch(e.text, /--/);
});
