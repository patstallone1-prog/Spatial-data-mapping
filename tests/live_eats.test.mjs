// Eating and drinking under R (server/live/play-eat.mjs): what is offered, in what order, and the models it is held by.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { AGAIN_MS, LiveEats, MOUTH_MS, eatable, inTheHand, isDrink } from "../server/live/play-eat.mjs";

const R = JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url), "utf8"));
const play = (inventory, stamina = 50) => {
  const P = { R, t: 1e6, notes: [], sent: [], at: {}, now: () => P.t, self: () => ({ inventory, vitals: { stamina } }), notify: (n) => P.notes.push(n), sounds: { hear() {} }, crime: { work: { busyHands: () => false } },
    async send(op, { item }) { P.sent.push([op, item]); inventory[item] -= 1; return { ok: true, effect: { stamina: 5 } }; } };
  const asks = { meals: [], due: [], seat: null, meal() { return this.meals[0] || null; }, later(ms, run) { this.due.push([P.t + ms, run]); } };
  return { P, asks, eats: new LiveEats(P, asks) };
};
test("only what is eaten as it is, and everything that is has a thing to hold", () => {
  const all = Object.entries(R.items).filter(([id, it]) => eatable(id, it)); assert.ok(all.length > 70, `${all.length}`);
  for (const no of ["flour", "chicken_breast", "bandage", "doctor_visit", "rice"]) assert.ok(!eatable(no, R.items[no]), no);
  for (const [id, it] of all) assert.match(inTheHand(id, it), /^(k_food|imp)_[a-z_]+$/);
  for (const d of ["coffee", "milkshake", "beer", "water", "latte"]) assert.ok(isDrink(d, R.items[d]), d); assert.ok(!isDrink("sandwich", R.items.sandwich));
});
test("what was served goes before the bag; rested, the bag is only on asking; empty, nothing", () => {
  const { eats, asks } = play({ sandwich: 1, coffee: 1 }, 50); assert.match(eats.prompt().id, /^eat:/);
  asks.meals.push({ item: "coffee", ready: 0 }); assert.equal(eats.prompt().id, "eat:coffee"); assert.equal(eats.prompt().word, "Drink the coffee"); assert.ok(eats.prompt().served);
  assert.equal(play({ sandwich: 1 }, 90).eats.prompt(), null); assert.equal(play({ sandwich: 1 }, 90).eats.prompt({ asked: true }).id, "eat:sandwich"); assert.equal(play({}, 10).eats.prompt(), null);
});
test("it does you good when it is at the mouth, and not two at once", async () => {
  const inv = { sandwich: 2 }, { P, asks, eats } = play(inv, 40), w = eats.prompt(); assert.ok((await eats.take(w)).ok); assert.equal(P.sent.length, 0); assert.equal((await eats.take(w)).ok, false); assert.equal(eats.prompt(), null);
  const [at, run] = asks.due[0]; assert.equal(at - P.t, MOUTH_MS.eat); await run(); assert.deepEqual(P.sent, [["use", "sandwich"]]); P.t += AGAIN_MS; assert.equal(eats.prompt().id, "eat:sandwich");
});
