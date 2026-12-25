// Breaking glass (docs/city/glass.mjs).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { blowOnPane, cleared, cutFor, due, fits, implementFor, kindOf } from "../docs/city/glass.mjs";
import { throwOf } from "../docs/city/handling.mjs";
import { createMechanics } from "../docs/city/mechanics.mjs";
import { CityWorld } from "../docs/city/world.mjs";
import { loadCity } from "../server/city/http.mjs";

const { R } = loadCity(), M = createMechanics(JSON.parse(readFileSync(new URL("../docs/object-catalogue.json", import.meta.url))));
const HOME = { id: "a", x: 0, y: 2, z: 0, w: 1, h: 1.4, nx: 1, nz: 0, sill: 0.8, gap: null, floor: 1.2 }, DOOR = { ...HOME, id: "b", w: 0.9, h: 2, sill: 0.1 }, SHOP = { ...HOME, id: "c", w: 2.4, h: 2.4, sill: 0.4 };
const brick = implementFor(M, "brick", 2.5), J = throwOf(R, "brick", 50).energy, hit = (pane, was, kind, joules = J, tool = brick) => blowOnPane(M, R, pane, was, { tool, joules, kind, u: 0.1, v: 0 });

test("which glass is where", () => {
  assert.deepEqual([kindOf(HOME), kindOf(DOOR), kindOf(SHOP, "retail"), kindOf(SHOP), kindOf(HOME, "retail")], ["home", "door", "shop", "home", "shop"]);
});
test("force decides: a tap bounces, a brick goes through a home's window and leaves shards", () => {
  assert.equal(hit(HOME, null, "home", 6).outcome, "bounce"); assert.equal(hit(DOOR, null, "door", 20).outcome, "bounce");
  const r = hit(HOME, null, "home"); assert.equal(r.outcome, "broken"); assert.ok(r.now.ragged > 0.5); assert.deepEqual(fits(R, HOME, r.now), { ok: true });
  const weak = hit(HOME, null, "home", 35); assert.equal(weak.outcome, "broken"); assert.match(fits(R, HOME, weak.now).why, /too small. Break more/);
  assert.deepEqual(fits(R, HOME, cleared(HOME, weak.now)), { ok: true });
});
test("a door's glass falls in dice and leaves nothing", () => { const r = hit(DOOR, null, "door"); assert.equal(r.outcome, "broken"); assert.equal(r.now.ragged, 0); assert.equal(r.now.hole.u1 - r.now.hole.u0, DOOR.w); assert.equal(cutFor(R, r.now, 5), 0); });
test("a shop front crazes and holds for more than one blow", () => {
  let r = hit(SHOP, null, "shop"); assert.equal(r.outcome, "crazed"); assert.match(fits(R, SHOP, r.now).why, /holds/);
  r = hit(SHOP, r.now, "shop"); assert.equal(r.outcome, "crazed"); r = hit(SHOP, r.now, "shop"); assert.equal(r.outcome, "broken"); assert.ok(fits(R, SHOP, r.now).ok);
  assert.equal(hit(SHOP, r.now, "shop").outcome, "through", "a brick through the hole meets nothing");
});
test("a brick thrown by anyone cracks a shop front, and hard blows add up on any glass", () => {
  const weak = throwOf(R, "brick", 20).energy; assert.ok(weak < 90); assert.equal(hit(SHOP, null, "shop", weak).outcome, "crazed");
  const at = (tired) => blowOnPane(M, R, DOOR, null, { tool: brick, joules: 50, kind: "door", tired }).outcome; assert.equal(at(0), "bounce"); assert.equal(at(50), "broken");
});
test("who gets through, and what it costs", () => {
  const now = hit(HOME, null, "home").now;
  assert.match(fits(R, { ...HOME, gap: 0.2 }, now).why, /wall/); assert.match(fits(R, { ...HOME, sill: 3 }, now).why, /high/);
  assert.match(fits(R, { ...HOME, w: 0.4 }, blowOnPane(M, R, { ...HOME, w: 0.4 }, null, { tool: brick, joules: J, kind: "home" }).now).why, /Too small to get/);
  assert.equal(cutFor(R, now, 9), 18); assert.ok(cutFor(R, now, 0.5) >= 4 && cutFor(R, now, 0.5) < 11); assert.equal(cutFor(R, cleared(HOME, now), 9), 0);
});
test("the world keeps it: an offence, boards only unseen and in time, whole again", () => {
  const w = new CityWorld(R, { now: Date.UTC(2026, 11, 17, 20) }), out = []; w.submit("p1", "join", { name: "Ada" }); w.on("glass", (e) => out.push(e.state));
  const now = hit(HOME, null, "home").now, r = w.submit("p1", "glass", { do: "hit", now });
  assert.equal(r.ok, true, r.error); assert.equal(r.offence.crime, "vandalism"); assert.equal(w.submit("p1", "glass", { do: "hit", now }).offence, undefined, "one window, one offence");
  assert.equal(w.submit("p1", "glass", { do: "turn", id: "a", to: "boarded" }).ok, false);
  assert.equal(w.submit("p1", "glass", { do: "unseen", id: "a" }).ok, true);
  const c = CityWorld.fromJSON(R, JSON.parse(JSON.stringify(w))); assert.equal(c.panes.get("a").state, "broken");
  const through = c.submit("p1", "glass", { do: "through", id: "a", speed: 1 }); assert.equal(through.ok, true, through.error); assert.ok(through.hurt >= 4); assert.equal(through.offence.crime, "burglary");
  w.now = w.clock.after(w.now, 3 * 60_000); assert.equal(due(w, w.panes.get("a")), null);
  w.now = w.clock.after(w.now, 1.2 * 60_000); assert.equal(w.submit("p1", "glass", { do: "turn", id: "a", to: "whole" }).ok, false); assert.equal(w.submit("p1", "glass", { do: "turn", id: "a", to: "boarded" }).ok, true);
  assert.equal(due(w, w.panes.get("a")), null);
  w.now += 2 * 86_400_000; assert.equal(w.submit("p1", "glass", { do: "turn", id: "a", to: "whole" }).ok, true); assert.equal(w.panes.size, 0);
  assert.deepEqual(out, ["broken", "boarded", "whole"]);
});
