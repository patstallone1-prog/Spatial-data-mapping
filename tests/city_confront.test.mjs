// What your words cost you, settled by the world (docs/city/confront.mjs, docs/179 section 10).
import assert from "node:assert/strict";
import { test } from "node:test";
import { cashAccount } from "../docs/city/wallet.mjs";
import { CityWorld } from "../docs/city/world.mjs";
import { loadCity } from "../server/city/http.mjs";

const { R } = loadCity(), NPC = { id: "npc:1", name: "Ana Diaz", x: 1, z: 0 };
const world = () => { const w = new CityWorld(R, { now: 1_800_000_000_000 }); w.submit("p1", "join", { name: "Sam" }); const p = w.player("p1"); p.x = 0; p.z = 0; return { w, p, go: (c, a) => w.submit("p1", c, a) }; };

test("they swing: the blow is owed, and lands or misses as one hit back with does", () => {
  const { w, p, go } = world(), r = go("confront", { npc: NPC, kind: "insult", does: "swing" });
  assert.ok(r.ok, r.error); assert.ok(r.hurt >= R.harm.retaliate_health[0] && r.hurt <= R.harm.retaliate_health[1]); assert.equal(r.offence, undefined, "no law against an insult");
  const h = go("hit_back", { npc: NPC.id }); assert.ok(h.ok, h.error); assert.equal(h.hurt, r.hurt); assert.equal(go("hit_back", { npc: NPC.id }).hurt || 0, 0, "once"); assert.equal(p.counter ?? null, null);
  assert.ok(w.player("p1"));
});
test("a threat is an offence that can be reported; nonsense and shouting from afar are not", () => {
  const { go } = world(), r = go("confront", { npc: NPC, kind: "threaten", does: "call" });
  assert.equal(r.offence.crime, "threat"); assert.equal(r.offence.severity, 2); assert.equal(r.hurt, undefined);
  assert.equal(go("confront", { npc: NPC, kind: "kiss", does: "run" }).ok, false); assert.equal(go("confront", { npc: NPC, does: "explode" }).ok, false); assert.equal(go("confront", { npc: { ...NPC, x: 60 }, does: "run" }).ok, false);
});
test("cash in somebody's hand: out of yours, once, never more than you have or than a street sum", () => {
  const { w, p, go } = world(), purse = () => w.ledger.balance(cashAccount(p.account));
  if (purse()) w.loseCash(p); assert.equal(go("give_cash", { npc: NPC, amount: 11 }).ok, false, "nothing in your pocket");
  w.ledger.transfer(p.account, w.cashOf(p), R.money(15), { at: w.now, kind: "tip" }); const r = go("give_cash", { npc: NPC, amount: 11 }); assert.ok(r.ok, r.error); assert.equal(r.given, R.money(11)); assert.equal(purse(), R.money(4));
  for (const amount of [11, 0, -5, 500, "x"]) assert.equal(go("give_cash", { npc: NPC, amount }).ok, false, `${amount}`); assert.equal(purse(), R.money(4));
});
