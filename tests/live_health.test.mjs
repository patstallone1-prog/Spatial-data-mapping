// The phone's Health (server/live/phone-health.mjs, docs/221-abilities.md): how you are, and the three figures.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { link } from "../server/live/phone-parts.mjs";
import { effectSaid, inHours } from "../server/live/phone-health.mjs";
import { phoneOf, press } from "../server/live/phone.mjs";
import { useLine } from "../server/live/phone-shop.mjs";
import { ICON, LiveAble } from "../server/live/able.mjs";
import { ableOf } from "../docs/city/abilities.mjs";
import { loadRules } from "../docs/city/core.mjs";

const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url), "utf8"))), A = R.abilities, T0 = Date.UTC(2026, 11, 17, 21, 0), HOUR = 3_600_000;
const person = (more = {}) => ({ id: "me", name: "Sam Lee", account: "a", vitals: { health: 100, stamina: 90, strength: 20 }, injuries: [], inventory: {}, ...more });
const O = (player, more = {}) => ({ R, player, world: null, now: T0, at: { x: 0, z: 0 }, places: new Map(), streets: { nodes: [], edges: [] }, toXZ: () => ({}), ...more });
const words = (p) => JSON.stringify([p.card, p.rows, p.chips]);

test("Condition: three bars, no injuries, and nothing needed when you are well", () => {
  const p = phoneOf({ app: "health" }, O(person({ vitals: { health: 100, stamina: 96, strength: 20 } }))); assert.deepEqual(p.rows.filter((r) => r.bar !== undefined).map((r) => [r.text, r.value]), [["Health", "100 of 100"], ["Stamina", "100 of 100"], ["Energy", "96 of 100"]]);
  assert.equal(p.card.big, "In good shape"); assert.ok(p.rows.some((r) => r.text === "You need nothing just now")); assert.deepEqual(p.chips.map((c) => [c.word, c.on]), [["Condition", true], ["Abilities", false]]); assert.ok(!/undefined|NaN|stamina_|null/.test(words(p).replace(/"card":null/, "")));
});
test("hurt and tired: each injury with how long it still takes, what it costs, and what helps", () => {
  const me = person({ vitals: { health: 52, stamina: 12, strength: 20 }, injuries: [{ type: "broken_arm", severity: 4, at: T0 - 24 * HOUR }, { type: "bruised ribs", severity: 2, at: T0 - 5 * HOUR }, { type: "old cut", severity: 1, at: T0 - 90 * HOUR }] });
  const p = phoneOf({ app: "health" }, O(me)), by = (t) => p.rows.find((r) => r.text === t); assert.equal(p.card.big, "Injured"); assert.equal(by("Broken arm").sub, "Mended in about 3 days"); assert.equal(by("Bruised ribs").sub, "Mended in about 5 hours"); assert.equal(by("Old cut"), undefined);
  assert.match(by("Health").sub, /^Up to \d+ until/); assert.ok(p.rows.some((r) => /^You do \d+% less well$/.test(r.text))); for (const t of ["Eat or drink something", "Medicine", "See a doctor"]) { const r = by(t); assert.ok(r, t); assert.ok(press({ app: "health" }, r.id, O(me)).s, t); }
});
test("Abilities: a figure for five attributes, one physical and one practical, every axis opens", () => {
  const me = person(), p = phoneOf({ app: "health", part: "able" }, O(me)), F = p.rows.filter((r) => r.figure); assert.deepEqual(F.map((r) => r.figure.axes.length), [5, A.axes.physical.length, A.axes.practical.length]); assert.ok(F.every((r) => r.tint));
  for (const r of F) for (const a of r.figure.axes) {
    const to = press({ app: "health", part: "able" }, a.id, O(me)).s, q = phoneOf(to, O(me)); assert.equal(q.title, a.name); assert.equal(q.card.big, `${a.value} of 100`); assert.equal(q.rows[0].figure.axes.filter((x) => x.on).length, 1); assert.ok(q.rows.filter((x) => x.value && /%$/.test(x.value)).length || a.name === "Strength", a.name); assert.ok(!/undefined|NaN/.test(words(q)), a.name); assert.ok(ICON[to.axis]);
    const next = press(to, q.chips[1].id, O(me)).s; assert.notEqual(next.axis, to.axis); assert.equal(press(next, phoneOf(next, O(me)).chips[0].id, O(me)).s.axis, to.axis); assert.equal(press(next, "back", O(me)).s.part, "able", "back from beside it is the three figures");
  }
});
test("what you have learned is shown as what it gives", () => {
  const me = person(); ableOf(R, me, T0); me.abilities.skill.climbing = 45.6; const q = phoneOf({ app: "health", axis: "climbing" }, O(me)), by = (t) => q.rows.find((r) => r.text === t); assert.equal(q.card.big, "45 of 100"); assert.equal(by("High reach").value, "Yours"); assert.equal(by("Higher reach").value, "At 60"); assert.match(by("Climbing").value, /^\+\d+%$/); assert.match(by("Stamina a climb costs").value, /^−\d+%$/);
  assert.equal(effectSaid(R, "sprint_pace", 1), "+0%"); assert.equal(effectSaid(R, "jump_keeps", 0.75), "75%"); assert.equal(inHours(0.4), "within the hour"); assert.equal(inHours(1.2), "in about 1 hour");
});
test("the one bar is called Energy wherever food is offered, and the health is said in one place only", () => {
  assert.match(useLine(R.items.meal), /^\+40 energy/); const h = phoneOf({ app: "help" }, O(person())); assert.ok(!/of 100/.test(words(h))); assert.ok(h.rows.some((r) => r.id === link("health")));
  const L = new LiveAble({ R, self: () => person(), send: async () => ({}) }); assert.equal(phoneOf({ app: "health" }, O(person(), { play: { able: L } })).rows[1].value, "100 of 100");
});
