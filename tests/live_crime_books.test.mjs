// The crimes' commands through the sidecar's own books: the server's guard, the canon's places, the store.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadCity } from "../server/city/http.mjs";
import { LiveEconomy } from "../server/live/economy.mjs";

const { R, canon } = loadCity();
test("robbing, a till, a shot, a fence and a reload get past the door, and the drawer is saved", async () => {
  const e = new LiveEconomy({ R, canon, state: null, now: () => Date.UTC(2026, 11, 17, 21) }); e.setPosition(-1455, -339); assert.ok((await e.ensureJoined()).ok);
  const go = async (c, a) => { const o = await e.command(c, a), r = o?.result || {}; return { ...r, ok: Boolean(o?.ok) && r.ok !== false, error: r.error || o?.error }; };
  assert.equal((await go("rob", { who: { id: "npc:1", name: "Ana", x: -1454, z: -339 } })).error, "nothing in your hand to frighten anyone with");
  const brick = await go("pick_up", { id: "brick:x", found: { id: "brick:x", item: "crowbar", x: -1455, z: -339 } }); assert.equal(brick.ok, false, "only bricks lie about");
  const w = await e.read(); assert.ok(w.player);
  for (const [c, a, want] of [["hold_up", { place: { id: "26028371", x: -1455, z: -339 } }, /nothing in your hand/], ["shoot", {}, /no pistol/], ["reload", {}, /no pistol/], ["fence_sell", { fence: "fence:park", thing: "thing:1" }, /go to where they are|nothing here/], ["rebuy", { id: "thing:1", place: { id: "26028371" } }, /nothing to buy/], ["buy_pistol", {}, /gun counter|money/]]) { const r = await go(c, a); assert.match(String(r.error), want, `${c}: ${r.error}`); }
  assert.ok((await go("shot_by_police", {})).ok);
});
