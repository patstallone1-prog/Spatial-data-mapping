// The helper's step goes on whatever one part of the game does (docs/233-helper-faults.md): a start as the game makes it, a quarter of an hour of it by the city's clock,
// and then each part broken in turn.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_CACHE } from "../server/live/district.mjs";
import { FAULT, Faults, PARTS, partOf, plain, standIn } from "../server/live/parts.mjs";
import { LiveSidecar } from "../server/live/serve.mjs";
import { clockOf } from "../docs/city/clock.mjs";
import { loadCity } from "../server/city/load.mjs";

const quiet = () => {}, HOME = { x: -169530, y: -66970, z: 560.2 }, STREET = { x: -143900, y: -35350, z: 1095.7 };
function begin(more = {}) {
  // (Lunch time, the whole street read in one go: in slices it fills by the speed of the machine.)
  const clock = clockOf(loadCity().R), day = new Date(clock.game(Date.UTC(2026, 11, 17, 19)) - 8 * 3_600_000); day.setUTCHours(20, 30, 0, 0); const at = { ms: clock.real(day.getTime()) }, S = new LiveSidecar({ cachePath: DEFAULT_CACHE, state: null, economy: false, area: "marina", now: () => at.ms, log: quiet, ...more }); S.load(); S.city.sliced = false;
  S.faults.now = () => at.ms; S.readyAt = at.ms;
  const say = (o) => S.command(o), stand = (p) => say({ op: "player", ue: { ...p, yaw: 120, speed: 0, vx: 0, vy: 0, did: { jumps: 0, leaps: 0, climbs: 0, rise: 0 } }, driving: false });
  const run = async (seconds, where = STREET) => { for (let k = 0; k < seconds * 4; k += 1) { at.ms += 250; await stand(where); try { S.step(); } catch (error) { S.skipped(error); } if (k % 4 === 0) JSON.parse(S.liveText("ue")); } return JSON.parse(S.liveText("ue")); };
  return { S, at, say, run };
}
const moved = (a, b, kind) => { const was = new Map(a[kind].map((q) => [q.id, q])); return b[kind].filter((q) => { const w = was.get(q.id); return w && Math.hypot(w.x - q.x, w.y - q.y) > 20; }).length; };
//: (One city for all of them: it takes seconds to fill.)
const city = begin();
// (Its basketball has a worker of its own: left running, this file never ended, and nine of them stood here, some for 44 minutes, 2 January 2027.)
after(() => { city.S.stop(); assert.equal(city.S.hoops, null); });
const goes = (a, b, what) => { assert.ok(b.t > a.t && b.clock.game_ms > a.clock.game_ms, `${what}: the clock goes`); assert.ok(moved(a, b, "people") > 2, `${what}: people walk (${moved(a, b, "people")})`); assert.ok(moved(a, b, "vehicles") > 0, `${what}: cars drive`); };

test("a start as the game makes it, and a quarter of an hour of the city's time: clock, people and cars go, and nothing is at fault", async () => {
  const { S, say, run } = city; await run(2, HOME);
  for (const o of [{ act: "cars", crash: 1 }, { act: "tutorial", stage: "done" }, { act: "vault_door", building: "263401190", doorUe: { x: -169929, y: -67210, z: 908.8, nx: 0.83741, ny: 0.54657 } }, { act: "phone", open: true }, { act: "bag_open" }, { act: "things_list" }, { act: "things_close" }, { act: "phone", open: false }, { act: "draw" }, { act: "ask_person" }]) { assert.equal((await say(o)).status, 200, o.act); await run(0.5, HOME); }
  let was = await run(20); for (let k = 0; k < 2; k += 1) { const is = await run(20); goes(was, is, `after ${20 * (k + 2)} s`); was = is; }
  assert.deepEqual([...S.faults.kinds.keys()], []); const h = S.health(); assert.equal(h.ok, true); assert.ok(h.step_ago_s < 1); assert.equal(h.last_error, null); assert.deepEqual(h.off, []);
});

test("a fault of the city's own: its clock and its cars go on, and /health says that it does not go as it should", async () => {
  const { S, run } = city, was = await run(1), people = S.city.framePeople; S.city.framePeople = () => { throw new Error("nobody knows why"); };
  const is = await run(8); assert.ok(is.clock.game_ms > was.clock.game_ms); assert.ok(moved(was, is, "vehicles") > 0); assert.ok(is.people.length > 0, "they stand, but they are there");
  const h = S.health(); assert.equal(h.ok, false); assert.ok(h.step_ago_s >= 5); assert.match(h.last_error.text, /nobody knows why/); assert.equal(h.last_error.where, "people"); S.city.framePeople = people; await run(1); assert.equal(S.health().ok, true, "and well again once it is"); S.faults.kinds.clear();
});

test("one part that throws is put out after three steps, and the city goes on", async () => {
  const { S, run } = city, P = S.city.play, still = await run(1);
  // (2 January 2027: a newer sim.mjs asked an older play-race.mjs for what it never had.)
  P.race.cars = undefined;
  const error = (() => { try { P.race.cars(); } catch (e) { return e; } })(); assert.equal(partOf(error), "race");
  await run(3); assert.deepEqual(S.faults.off, ["race"]); assert.match(S.faults.last.text, /cars is not a function/);
  assert.deepEqual([...P.race.cars()], []); assert.match((await P.race.act({ act: "race_quit" })).error, /^Racing stopped working\. Quit and start the game again/);
  assert.ok(P.notes.some((n) => /^Racing stopped working/.test(n.text))); S.faults.kinds.clear(); goes(still, await run(3), "without racing"); assert.equal(S.health().ok, true); assert.deepEqual(S.health().off, ["race"]);
});

test("whichever part it is: broken, it is put out, and clock, people and cars go on", async () => {
  const { S, run } = city, P = S.city.play; let was = await run(1);
  for (const name of Object.keys(PARTS)) {
    assert.ok(P[name], name); P[name] = standIn(P[name], PARTS[name][0]); const is = await run(1); goes(was, is, name); was = is;
    assert.deepEqual([...S.faults.kinds.keys()], [], `with ${name} out nothing else is at fault`);
  }
});

test("the log: each different fault once, where it was in the code, and nothing of this Mac", () => {
  const dir = mkdtempSync(join(tmpdir(), "parts-")); try {
    const F = new Faults({ file: join(dir, "helper.log") }), e = new TypeError("cannot open /Users/somebody/Library/x.json"); e.stack = "TypeError: no\n    at Walkers.step (file:///Users/somebody/game/repo/server/live/walkers.mjs:156:39)\n    at f (/Volumes/A B/repo/docs/city/police.mjs:9:1)";
    for (let k = 0; k < 50; k += 1) F.note(e, "people"); const text = readFileSync(join(dir, "helper.log"), "utf8");
    assert.equal(text.match(/FAULT/g).length, 1); assert.match(text, /server\/live\/walkers\.mjs:156/); assert.doesNotMatch(text, /Users|somebody|Volumes/); assert.equal(F.told().faults, 50); assert.equal(partOf(e), "police"); assert.ok(plain(e).at.length === 2 && FAULT.times === 3);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
