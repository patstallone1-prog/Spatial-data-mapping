// The city's one fresh start (server/city/reset.mjs, docs/155): once, after the record is kept, every
// player there loses their things and keeps their money, and is asked again how they want to play.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { CityWorld } from "../docs/city/world.mjs";
import { loadRules } from "../docs/city/core.mjs";
import { CityAuthority } from "../server/city/authority.mjs";
import { Canon } from "../server/city/canon.mjs";
import { MemoryStore } from "../server/city/storage.mjs";
import { RESET_ID, backupId, resetDue, resetPlayers } from "../server/city/reset.mjs";

const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url), "utf8")));
const canon = new Canon(JSON.parse(readFileSync(new URL("../server/city/canon/marina.json", import.meta.url), "utf8")), R);
const NOW = Date.parse("2026-12-22T20:00:00Z");
const house = [...canon.places.values()].filter((p) => p.use === "residential");
function old() {
  const w = new CityWorld(R, { seed: "marina", now: NOW });
  for (const [i, id] of ["ana", "ben"].entries()) { const p = house[i]; w.submit(id, "join", { name: id, home: { ...p }, at: { x: p.x, z: p.z, lon: p.lon, lat: p.lat } }); }
  const a = w.players.get("ana");
  a.goal = "life"; a.inventory = { hammer: 2, bread: 3 }; a.stored = { hammer: 1 }; a.worn = {};
  w.ledger.mint(a.account, R.money(4321), "external_trade");
  w.registry.register("car:x", "vehicle", a.account, { model: Object.keys(R.vehicles.models)[0], plate: "1" }, w.now);
  return w;
}

test("things go; money, cars and the job stay; the home is asked for again", () => {
  const w = old(), a = w.players.get("ana"), had = w.ledger.balance(a.account);
  const did = resetPlayers(w);
  assert.equal(did.players, 2);
  assert.equal(did.things, 6);
  assert.deepEqual([a.inventory, a.stored, a.worn, a.hands, a.goal], [{}, {}, {}, null, null]);
  assert.equal(w.ledger.balance(a.account), had);
  assert.equal(w.registry.get("car:x").owner, a.account);
  assert.ok(a.lease?.starter && a.home, "somewhere to be until they choose");
  const r = w.submit("ana", "choose_start", { goal: "career", places: house.slice(0, 60).map((p) => ({ ...p })) });
  assert.equal(r.ok, true, r.error);
  assert.ok(r.placed && a.home.room === a.lease.home, "a home as a newcomer gets one");
  assert.equal(w.ledger.balance(a.account), had, "its first month free");
  w.ledger.check();
});

test("on the server: the record kept first, everyone reset once, and never again", async () => {
  const store = new MemoryStore(), w = old();
  store.worlds.set("marina", { version: 7, state: { world: JSON.parse(JSON.stringify(w.toJSON())), server: { pos: {}, rate: {}, found: {}, reqs: {}, stepped: 0 } } });
  const make = () => new CityAuthority({ R, canon, store, secret: "a-secret-for-tests-only-000000000000", worldId: "marina", now: () => NOW });
  const city = make();
  await city.freshStart();
  const kept = await store.load(backupId("marina"));
  assert.deepEqual(kept.state.world.players.find((p) => p.id === "ana").inventory, { hammer: 2, bread: 3 }, "as it was");
  const now = await store.load("marina");
  assert.equal(now.version, 8);
  assert.deepEqual(now.state.server.resets, [RESET_ID]);
  assert.deepEqual(now.state.world.players.find((p) => p.id === "ana").inventory, {});
  // What they come by after is theirs: another server, and the same one again, do nothing.
  const s = await store.load("marina");
  s.state.world.players.find((p) => p.id === "ana").inventory = { bread: 1 };
  await store.commit("marina", 8, s.state);
  await make().freshStart(); await city.freshStart();
  const last = await store.load("marina");
  assert.equal(last.version, 9);
  assert.deepEqual(last.state.world.players.find((p) => p.id === "ana").inventory, { bread: 1 });
});

test("a world that begins now has nothing to reset", async () => {
  const store = new MemoryStore(), city = new CityAuthority({ R, canon, store, secret: "a-secret-for-tests-only-000000000000", worldId: "marina", now: () => NOW });
  await city.freshStart();
  assert.equal(await store.version("marina"), 0);
  assert.equal(await store.version(backupId("marina")), 0);
  assert.equal(resetDue({ resets: [RESET_ID] }, 3), false);
});
