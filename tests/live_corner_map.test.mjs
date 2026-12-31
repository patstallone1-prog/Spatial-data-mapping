// The map in the corner of Unreal's screen (server/live/corner-map.mjs, landmarks.mjs; docs/198): which three places are on
// it and that they do not take turns, that one is chosen and let go of, and that its way is the phone's and the street's.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { CornerMap, GROWS, HALF_M } from "../server/live/corner-map.mjs";
import { thinned } from "../server/live/way-words.mjs";
import { SIGHTS, chooseMarks, steady } from "../server/live/landmarks.mjs";
import { trimmed } from "../server/live/phone-maps.mjs";
import { phoneOf, press } from "../server/live/phone.mjs";
import { DEFAULT_CACHE } from "../server/live/district.mjs";
import { LiveSidecar, mapInUnreal, playInUnreal } from "../server/live/serve.mjs";

const read = (f) => JSON.parse(readFileSync(new URL(`../docs/${f}`, import.meta.url), "utf8"));
const place = (id, x, z, weight = 1) => ({ id, x, z, weight, name: id });
const ids = (l) => l.map((q) => q.id);

test("the sights are the game's own, where it has them and by the names it gives them", async () => {
  const heroes = read("heroes.json").heroes, parks = read("sf-corridor-parks.json").parks.map((p) => p.name), { WEEKEND_EVENTS } = await import("../docs/city/events.mjs");
  const near = ([a, b], [c, d]) => Math.hypot((a - c) * 88000, (b - d) * 111320) < 60;
  for (const s of SIGHTS) {
    const h = heroes.find((q) => near(q.front || q.at, s.at)), w = s.name.split(" ").filter((t) => t.length > 3);
    const says = [h?.name, ...parks, ...WEEKEND_EVENTS.map((e) => e.name)].filter(Boolean).some((n) => w.every((t) => n.includes(t)));
    assert.ok(says, `${s.name} is a name of the game's`);
    assert.ok(s.weight >= 1 && s.near > 10, s.name);
  }
  assert.equal(new Set(ids(SIGHTS)).size, SIGHTS.length);
});

test("two places nearly as near as each other do not take turns as you go to and fro between them", () => {
  const A = place("a", -100, 0), B = place("b", 100, 0); let had = new Set(), swaps = 0, last = null;
  for (let i = 0; i < 200; i += 1) { const q = steady([A, B], 1, { x: Math.sin(i / 3) * 18, z: 0 }, had)[0]; if (last && q.id !== last) swaps += 1; last = q.id; had = new Set([q.id]); }
  assert.equal(swaps, 0);
  // Gone right over to the other one, it is that one.
  assert.equal(steady([A, B], 1, { x: 90, z: 0 }, new Set(["a"]))[0].id, "b");
});

test("three at most: the chosen one always, what is yours first, and one of the city's that changes as you go", () => {
  const mine = [place("home", 3000, 0), place("car:1", 50, 0), place("car:2", 900, 0)], sights = [place("s1", 100, 200), place("s2", 700, 200), place("s3", 1500, 200)], at = { x: 0, z: 0 };
  assert.deepEqual(ids(chooseMarks({ mine, sights, at })), ["car:1", "car:2", "s1"]);
  assert.deepEqual(ids(chooseMarks({ mine: [mine[0]], sights, at: { x: 1400, z: 0 } })), ["home", "s3"], "far ones are not near you; your home is yours wherever it is");
  assert.deepEqual(ids(chooseMarks({ mine, sights: [], at })), ["car:1", "car:2", "home"], "nothing of the city's near: all three are yours");
  const goal = { ...sights[2] };
  assert.deepEqual(ids(chooseMarks({ mine, sights, goal, at })), ["s3", "car:1", "car:2"]);
  assert.deepEqual(ids(chooseMarks({ mine, sights, goal: { ...mine[0] }, at })), ["home", "car:1", "s1"]);
  // Along a street, one after another.
  let had = new Set(); const seen = []; for (let x = 0; x < 1600; x += 20) { const m = chooseMarks({ sights, at: { x, z: 0 }, had }); had = new Set(ids(m)); assert.ok(m.length <= 3); if (!seen.includes(m[0]?.id) && m[0]) seen.push(m[0].id); }
  assert.deepEqual(seen, ["s1", "s2", "s3"]);
  // Your car beside a sight is still shown.
  assert.deepEqual(ids(chooseMarks({ mine: [place("car:1", 110, 200)], sights, at })), ["car:1"]);
});

test("a way is told in as few points as it needs", () => {
  const { pts, at } = thinned([[0, 0], [10, 0.1], [20, -0.1], [30, 0], [30, 15], [30, 40]]);
  assert.deepEqual(pts, [[0, 0], [30, 0], [30, 40]]); assert.deepEqual(at, [0, 3, 5]);
  assert.deepEqual(thinned([[0, 0], [5, 5]]).pts, [[0, 0], [5, 5]]);
});

test("a way begins where you are and ends where you go, not past them and back", () => {
  const P = [[0, 0], [30, 2], [-40, 2], [-40, 90], [-90, 90], [-60, 88]], N = [null, "A St", "B St", "C St", null];
  const t = trimmed(P, N); assert.deepEqual(t.pts, [[0, 0], [-40, 2], [-40, 90], [-60, 88]]); assert.deepEqual(t.names, ["A St", "B St", "C St"]);
  assert.deepEqual(trimmed([[0, 0], [30, 2], [80, 2], [90, 2]], [null, "A St", null]).pts.length, 4, "straight on nothing is left out");
  assert.deepEqual(trimmed([[0, 0], [5, 5]]).pts, [[0, 0], [5, 5]]);
});

async function city() {
  let ms = Date.UTC(2026, 11, 17, 21); const s = new LiveSidecar({ cachePath: DEFAULT_CACHE, state: null, area: "marina", log: () => {}, now: () => ms });
  s.state = null; s.load(); s.hoops?.stop?.(); s.hoops = null;
  const go = (x, z, more = {}) => { s.city.setPlayer({ x, z, y: 0.9, yaw: 0, speed: 0, driving: false, ...more }); ms += 600; s.step(); };
  go(-1700, -330); s.economy.setPosition(-1700, -330); await s.refreshWallet();
  const play = s.city.play; play.fresh = () => s.refreshWallet(); play.now = () => ms; go(-1700, -330);
  return { s, play, go };
}

test("in the real city: chosen on the map, on the phone and over the street it is one way", async () => {
  const { s, play, go } = await city(), map = () => play.snapshot().map, m = map();
  assert.ok(m.marks.length && m.marks.length <= 3, JSON.stringify(m.marks)); assert.equal(m.lock, null); assert.equal(m.marks[0].id, "home"); assert.ok(m.marks[0].mine);
  assert.ok(m.marks.some((q) => /^sight:/.test(q.id)), "and something of the city's");
  assert.ok(JSON.stringify(m).length < 700, `small, for it is sent ten times a second: ${JSON.stringify(m).length}`);
  const whole = await play.act({ act: "map", have: -1 });
  assert.ok(whole.map.lines.length % 5 === 0 && whole.map.lines.length > 200); assert.ok(whole.map.lines.every(Number.isInteger)); assert.deepEqual(whole.map.route, [], "no way without a place chosen");
  assert.ok(JSON.stringify(whole).length < 9000); assert.equal((await play.act({ act: "map", have: whole.map.n })).map.lines, undefined, "what it has is not told again");

  // Clicked: chosen, and the way is the Guide's.
  const sight = m.marks.find((q) => /^sight:/.test(q.id)), on = await play.act({ act: "map", press: sight.id, have: m.n });
  assert.equal(play.guide.goal.id, sight.id); assert.ok(on.map.route.length >= 4); assert.ok(on.map.r > whole.map.r);
  const now = play.snapshot(); assert.equal(now.map.lock, sight.id); assert.ok(now.map.marks.find((q) => q.id === sight.id).on); assert.equal(now.way.name, sight.name); assert.equal(now.map.left, now.way.left); assert.equal(now.map.r, on.map.r);
  assert.equal(now.way.icon, sight.icon);
  // The phone has that same line, on its first page and on the place's own.
  const last = play.guide.plan.pts.at(-1), end = (p) => p.map.route.at(-1);
  for (const page of [{ app: "maps" }, { app: "maps", to: sight.id }]) { const p = phoneOf(page, play.phoneWorld()); assert.deepEqual(end(p), last); assert.deepEqual(p.map.route, play.guide.ahead()); assert.ok(p.map.pins.some((q) => q.id === sight.id)); }
  assert.ok(phoneOf({ app: "maps", to: sight.id }, play.phoneWorld()).buttons.some((b) => b.id === "guide|off"));
  // Set off with your back to it you are told to turn round, until you have; a look over your shoulder later says nothing.
  const [a, b] = play.guide.plan.pts, along = Math.atan2(-(b[0] - a[0]), -(b[1] - a[1])), words = (yaw) => { go(-1700, -330, { yaw }); return play.snapshot().way; };
  play.guide.replan(); assert.deepEqual([words(along + Math.PI)].map((q) => [q.words, q.turn])[0], ["Turn round", "back"]); assert.notEqual(words(along).words, "Turn round"); assert.notEqual(words(along + Math.PI).words, "Turn round");
  // Two steps on it stays; another click switches; a click on the chosen one lets go.
  go(-1690, -330); assert.equal(map().lock, sight.id);
  await play.act({ act: "map", press: "home" }); assert.equal(map().lock, "home"); assert.equal(map().marks.filter((q) => q.on).length, 1);
  const off = await play.act({ act: "map", press: "home" }); assert.equal(play.guide.goal, null); assert.deepEqual(off.map.route, []); assert.equal(map().lock, null); assert.equal(play.snapshot().way, null);
  assert.equal((await play.act({ act: "map", press: "shop:nothing" })).ok, false);
  // Set off on the phone: chosen here.
  const far = phoneOf({ app: "maps", q: "safeway" }, play.phoneWorld()).rows.find((r) => r.id)?.id.slice(3), did = press({ app: "maps", to: far }, "guide|on", play.phoneWorld());
  play.guide.start(did.guide); const shown = map(); assert.equal(shown.lock, far); assert.equal(shown.marks[0].id, far);
  // Unreal's own frame.
  const ue = playInUnreal(play.snapshot()).map; assert.equal(ue.half, HALF_M.foot * 100); assert.ok(Math.abs(ue.marks[0].y - shown.marks[0].z * 100) < 1);
  play.guide.stop(); s.close?.();
});

test("in the real city: streets are told anew only now and then, further in a car; nothing indoors; a car left on the road is yours", async () => {
  const { s, play, go } = await city(), map = () => play.snapshot().map; const n0 = map().n;
  go(-1690, -330); go(-1680, -330); assert.equal(map().n, n0, "a few steps change nothing");
  go(-1500, -330); assert.ok(map().n > n0);
  go(-1500, -330, { driving: true, speed: 9 }); const car = map(); assert.equal(car.half, HALF_M.car);
  let told = 0, was = car.n; for (let x = -1500; x < -900; x += 6) { go(x, -330, { driving: true, speed: 10 }); const n = map().n; if (n !== was) { told += 1; was = n; } } assert.ok(told >= 2 && told <= 6, `${told} times in 600 m`);
  await play.act({ act: "map", size: 9 }); assert.equal(play.corner.size, GROWS); assert.ok(map().n > was, "pulled larger it needs more of them");
  const big = await play.act({ act: "map", have: -1, size: 2 }); assert.ok(JSON.stringify(big).length < 24000, `${JSON.stringify(big).length}`);
  go(-1700, -330); play.room = "a shop"; assert.equal(play.snapshot().map, null); assert.equal((await play.act({ act: "map" })).map, null); play.room = null; assert.ok(map());
  const p = play.self(), id = "car:test"; play.world().registry.held = ((was2) => function held(a) { return [...was2.call(this, a), { id, kind: "vehicle", owner: p.account, custody: "owner", attrs: { model: "sedan", plate: "8ABC123", x: -1650, z: -335 } }]; })(play.world().registry.held);
  go(-1700, -330); assert.ok(map().marks.some((q) => q.id === `car:${id}` && q.mine), JSON.stringify(map().marks));
  s.close?.();
});

test("the police: only those after you, the officer and not the empty car, and where they look once they have lost you", () => {
  const A = { most_m: 700, foot_ms: 3.6, car_ms: 14, ring_m: 110 }, S = { on: true, found: true, unseen_s: 0, t: 40, about: { x: 0, z: 0 }, net: { x: 30, z: 10, t: 38, driving: false } };
  const units = [{ id: "a", phase: "coming", x: 5, z: 6 }, { id: "b", phase: "coming", x: 1, z: 2, officer: { x: 3, z: 4 } }, { id: "c", phase: "leaving", x: 0, z: 0 }, { id: "d", phase: "check", x: 0, z: 0 }, { id: "e", phase: "coming", x: 0, z: 0 }];
  const D = { chase: S, afterYou: true, units: () => units, vehicles: () => units.filter((u) => u.id !== "e").map((u) => ({ id: u.id })) }, M = new CornerMap({ police: D, R: { law: { senses: { area: A } } } });
  assert.deepEqual(M.police(), { cops: [{ id: "a", x: 5, z: 6, car: true }, { id: "b", x: 3, z: 4 }] }, "in sight of you: no search");
  S.unseen_s = 12; S.t = 52; let q = M.police(); assert.equal(q.search.x, 30); assert.ok(Math.abs(q.search.r - (14 * 3.6 + 110)) < 1e-9); S.t = 900; assert.equal(M.police().search.r, 700, "no further than they look");
  const u = mapInUnreal({ half: 190, marks: [], ...q }); assert.deepEqual(u.cops[0], { id: "a", x: 500, car: true, y: 600 }); assert.equal(u.search.x, 3000);
  S.on = false; D.afterYou = false; assert.deepEqual(M.police(), {}, "nobody is after you: nothing");
});
