// Attributes, skills and condition (docs/city/abilities.mjs, docs/221-abilities.md): where everybody starts, what
// practice is worth, what it changes, and that nobody can send "+1".
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { abilitiesOf, ableOf, breathMost, breathStep, effectsOf, formOf, gainOf, levelsOf, newBreath, practise, unlockedOf } from "../docs/city/abilities.mjs";
import { loadRules } from "../docs/city/core.mjs";
import { CityWorld } from "../docs/city/world.mjs";

const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url)))), A = R.abilities, T0 = Date.UTC(2026, 11, 17, 21, 0), HOUR = 3_600_000;
const all = Object.fromEntries([...Object.keys(A.attributes), ...Object.keys(A.skills)].map((k) => [k, 100]));
function world() {
  const w = new CityWorld(R, { now: T0, seed: "able" }); w.submit("me", "join", { name: "Sam Lee", at: { x: 0, z: 0, lon: -122.4346, lat: 37.8003, county: "county:san-francisco" } });
  const p = w.player("me"), go = (c, a = {}) => w.submit("me", c, a), on = (s) => w.step(w.clock.game(w.clock.real(w.now) + s * 1000)); on(5); return { w, p, go, on };
}
const person = () => ({ vitals: { health: 100, stamina: 90, strength: 20 }, injuries: [] });

test("a new player does everything as before there were skills", () => {
  const { fx, can, form } = ableOf(R, person(), T0); assert.equal(form.form, 1); assert.deepEqual(can, {});
  for (const [k, E] of Object.entries(A.effects)) assert.equal(fx[k], E.at[0], k);
  assert.equal(fx.reach_cm, 0);
});
test("the rules are whole: every effect, feed and axis names something there is, and each group is an axis", () => {
  const known = new Set(Object.keys(all));
  for (const [k, E] of Object.entries(A.effects)) { let w = 0; for (const [a, s] of Object.entries(E.of)) { assert.ok(known.has(a), `${k}: ${a}`); w += s; } assert.ok(Math.abs(w - 1) < 1e-9, k); }
  for (const [k, S] of Object.entries(A.skills)) { assert.ok(A.axes[S.group].includes(k)); for (const a of Object.keys(S.feeds)) assert.ok(A.attributes[a]); assert.ok(Object.values(A.effects).some((E) => E.of?.[k]), `${k} changes something`); }
  assert.equal(A.axes.attributes.length, 5); assert.equal(A.axes.physical.length + A.axes.practical.length, Object.keys(A.skills).length);
  for (const list of Object.values(A.unlocks)) for (const u of list) assert.ok(u.name && u.does && u.at > A.start.skill);
  // (Attributes influence skills and do not replace them: a skill's own part is the larger one.)
  for (const E of Object.values(A.effects)) if (Object.keys(E.of).some((a) => A.skills[a])) assert.ok(Object.entries(E.of).filter(([a]) => A.skills[a]).reduce((s, [, w]) => s + w, 0) >= 0.3);
});
test("at the most: 8 to 40 % more, never as loud as a run at a walk, never over the height fences are built for", () => {
  const fx = effectsOf(R, all), walk = 3.22 * fx.run_pace; assert.ok(walk < R.law.senses.noise.run_ms, `${walk}`);
  assert.ok(4.29 * fx.sprint_pace < 5.2); assert.ok(fx.jump <= 1.12); assert.ok(262 + ableOf(R, { ...person(), abilities: { attr: {}, skill: { climbing: 100 }, best: {}, used: {}, same: {}, news: [], n: 0 } }, T0).fx.reach_cm <= 285);
});
test("practice: harder and better done is worth more, the same again less, and the day softens without an end", () => {
  const g = (o) => gainOf(R, { work: 1, level: 10, ...o }), one = g({});
  assert.ok(g({ hard: 1.8 }) > one * 1.5); assert.ok(g({ well: 0.35 }) < one * 0.4); assert.ok(g({ been: 3, again: 1 }) < one * 0.3); assert.ok(g({ level: 80 }) < one * 0.35); assert.ok(g({ level: 80, hard: 2 }) > g({ level: 80 }) * 2);
  assert.ok(g({ got: 3 }) < one * 0.55 && g({ got: 12 }) > 0); assert.ok(g({ times: 1.6 }) > one * 1.5);
  const a = person(), b = person(); let same = 0, fresh = 0;
  for (let i = 0; i < 10; i += 1) { same += practise(R, a, "climbing", 1, { place: "wall", day: 1 }); fresh += practise(R, b, "climbing", 1, { place: `wall${i}`, day: 1 }); }
  assert.ok(fresh > same * 1.8, `${fresh} ${same}`); assert.ok(a.abilities.attr.balance > 20 && a.vitals.strength > 20);
  for (let i = 0; i < 300; i += 1) practise(R, b, "climbing", 1, { place: `w${i}`, day: 1 }); const day1 = b.abilities.skill.climbing; assert.ok(day1 < 30, `${day1}`); assert.ok(b.abilities.same.climbing.length <= A.gain.places);
  assert.ok(practise(R, b, "climbing", 1, { place: "new", day: 1 }) > 0); assert.ok(practise(R, b, "climbing", 1, { place: "new2", day: 2 }) > 0.1);
});
test("what it came to is told once a whole point, and an unlock by its name", () => {
  const p = person(); for (let d = 0; d < 40; d += 1) for (let i = 0; i < 30; i += 1) practise(R, p, "climbing", 1, { place: `${d}:${i}`, hard: 1.8, day: d });
  const a = p.abilities; assert.ok(a.skill.climbing > 30); assert.ok(a.news.length <= 12 && a.news.every((q, i, l) => !i || q.n > l[i - 1].n));
  const q = person(); abilitiesOf(R, q).skill.climbing = 29.95; practise(R, q, "climbing", 1, { place: "x", hard: 1.8, day: 1 });
  assert.deepEqual(q.abilities.news.map(({ n, ...r }) => r).filter((r) => r.id === "climbing"), [{ id: "climbing", up: 1, value: 30 }, { id: "climbing", unlock: "high_reach" }]); assert.equal(ableOf(R, q, T0).fx.reach_cm, 12);
  const c = person(); abilitiesOf(R, c).skill.cooking = 34.99; practise(R, c, "cooking", 1, { place: "x", day: 1 }); assert.equal(c.career.skill.kitchen, 10);
});
test("hurt and tired: less well done, and nothing forgotten", () => {
  const p = person(), was = ableOf(R, p, T0); p.injuries = [{ type: "broken leg", severity: 4, at: T0 }]; p.vitals.stamina = 10;
  const now = ableOf(R, p, T0 + HOUR); assert.ok(now.form.form < 0.9 && now.form.form >= A.form.least); assert.ok(now.fx.sprint_pace < was.fx.sprint_pace); assert.equal(now.fx.ball_shoot, was.fx.ball_shoot); assert.deepEqual(now.levels, was.levels);
  assert.equal(formOf(R, p.vitals, [{ severity: 1 }]).hurt, 0, "a scratch is nothing");
});
test("the breath: gone in three and a half minutes of sprinting, back in under a minute, shorter when the day is long", () => {
  const run = (o, s, b = newBreath()) => { let t = 0; while (t < s && !b.spent) { b = { ...b, ...breathStep(R, b, 0.1, { doing: "sprint", ...o }) }; t += 0.1; } return [b, t]; };
  const [out, first] = run({}, 999), best = ableOf(R, { ...person(), vitals: { ...person().vitals, strength: 100 } }, T0), [, last] = run({ fx: effectsOf(R, all), can: unlockedOf(R, all) }, 999);
  assert.ok(first >= 210 && first < 240, `as long as before there were three bars: ${first}`); assert.ok(last > first * 1.5, `${last}`); assert.ok(best);
  let b = out, t = 0; while (b.breath < 100 && t < 200) { b = breathStep(R, b, 0.1, { doing: "still" }); t += 0.1; if (b.spent) assert.ok(b.breath < A.breath.again); } assert.ok(t < 60, `${t}`); assert.equal(b.spent, false);
  assert.ok(breathMost(R, 10) < 70 && breathMost(R, 60) === 100); assert.ok(run({ energy: 5 }, 999)[1] < first * 0.7);
  const dive = (can, fx = {}) => { let q = newBreath(), s = 0; while (!q.spent) { q = breathStep(R, q, 0.1, { doing: "dive", can, fx }); s += 0.1; } return s; }; assert.ok(dive({}) > 60 && dive({ long_dive: 1 }) > dive({}) * 1.45); assert.ok(Math.abs(dive({}) - 83) < 4, "about eighty seconds under water at the start");
  let up = { breath: 5, spent: false }; for (let s = 0; s < 60; s += 1) up = breathStep(R, up, 1, { doing: "swim" }); assert.ok(up.breath >= 49 && up.breath <= 51, "at the surface you breathe again");
});
test("told to the world: held to the time that has gone, whatever is said", () => {
  const { w, p, go, on } = world(); const r = go("exert", { run_m: 12, sprint_s: 2, seconds: 4, energy: 0.2 }); assert.ok(r.ok, r.error); assert.ok(p.abilities.skill.running > 10 && p.abilities.skill.sprinting > 10);
  const was = { ...p.abilities.skill }; for (let i = 0; i < 200; i += 1) go("exert", { run_m: 1e6, sprint_s: 60, swim_s: 60, dive_s: 60, bike_m: 1e6, drive_m: 1e6, climbs: Array(99).fill({ rise: 99, key: `k${i}` }), ball: { s: 60, made: 99, won: 1 }, seconds: 60, energy: 0 });
  const d = (k) => p.abilities.skill[k] - was[k]; for (const k of ["running", "cycling", "sprinting", "driving"]) assert.ok(d(k) < 2.6, `${k} ${d(k)}`);
  assert.ok(!go("exert", { skill: "running", up: 5, seconds: 1, energy: 0 }).skill); on(10);
  const energy = p.vitals.stamina; go("exert", { walked_m: 0, seconds: 4, energy: 999 }); assert.ok(energy - p.vitals.stamina < 4);
  assert.ok(w);
});
test("driving is learned clean: a crash and the stretch before it is not counted", () => {
  const { p, go, on } = world(), drive = () => { on(10); go("exert", { drive_m: 300, seconds: 10, energy: 0 }); };
  drive(); drive(); const one = p.abilities.skill.driving; assert.ok(one > 10); drive(); go("collision", { kind: "hit_vehicle", speed: 4, vehicle: { id: "v9", x: 0, z: 0 } }); drive(); assert.equal(p.abilities.skill.driving, one);
});
test("kept with the world, and a world from before has everybody at the start with what they had", () => {
  const { w, p, go } = world(); go("exert", { run_m: 20, seconds: 5, energy: 0.1 }); const again = CityWorld.fromJSON(R, JSON.parse(JSON.stringify(w.toJSON()))); assert.deepEqual(levelsOf(R, again.player("me")), levelsOf(R, p));
  const old = JSON.parse(JSON.stringify(w.toJSON())), me = old.players.find((q) => q.id === "me"); delete me.abilities; me.vitals.strength = 47; me.vitals.stamina = 61; me.experience = { kitchen: 80, clerk: 20 };
  const o = CityWorld.fromJSON(R, old), q = o.player("me"), L = o.able(q).levels; assert.equal(L.strength, 47); assert.equal(Math.round(q.vitals.stamina), 61); assert.ok(L.cooking > 20 && L.service > 20); assert.equal(L.running, 10); assert.equal(q.abilities.news.length, 0);
});
test("attributes fade a little when unused, never under six tenths of the best; skills never", () => {
  const { w, p } = world(); const a = abilitiesOf(R, p); a.attr.endurance = 70; a.best.endurance = 70; a.used.endurance = w.now; a.skill.running = 55; p.vitals.strength = 60;
  w.step(w.now + 2 * 24 * HOUR); assert.equal(a.attr.endurance, 70); w.step(w.now + 10 * 24 * HOUR); assert.ok(a.attr.endurance < 69 && a.attr.endurance > 66); w.step(w.now + 900 * 24 * HOUR); assert.equal(a.attr.endurance, 50); assert.equal(a.skill.running, 55); assert.ok(p.vitals.strength >= 44 && p.vitals.strength < 60);
});
test("a lesson at the gym: faster for a day, and a class trains by itself", () => {
  const { w, p } = world(), g = () => { const was = p.abilities.skill.jumping; w.practise(p, "jumping", 1, { place: String(Math.random()) }); return p.abilities.skill.jumping - was; }; abilitiesOf(R, p);
  const before = g(); w.useEffect(p, R.items.training); assert.ok(g() > before * 1.4); w.useEffect(p, R.items.yoga_class); assert.ok(p.abilities.attr.balance > 20); w.step(w.now + 25 * HOUR); assert.ok(g() < before * 1.1);
});
