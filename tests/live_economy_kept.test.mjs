// What the Unreal player's world does by itself is kept (server/live/economy.mjs keep): a message written
// between two commands is the same message, by the same number, after the next one.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadCity } from "../server/city/http.mjs";
import { LiveEconomy } from "../server/live/economy.mjs";

test("a message written while nothing was asked is saved, once, and can be answered after other commands", async () => {
  const { R, canon } = loadCity(); let now = Date.UTC(2026, 11, 17, 21, 0); const e = new LiveEconomy({ R, canon, state: null, now: () => now }); e.setPosition(-1443.9, -330.57); assert.ok((await e.ensureJoined()).ok);
  { const { world, player } = await e.read(); player.hotcars = [{ id: "v9", plate: "7ABC123", name: "a sedan", value: 9000, at: world.now }]; now += 21_000; await e.read(); }
  const box = async () => { const { world, player } = await e.read(); return world.inbox(player.id).tabs.npc.find((t) => t.kind === "car_buyer"); };
  for (let i = 0; i < 400 && !(await box()); i += 1) now += 1000; const t = await box(); assert.ok(t, "he writes"); const ids = t.msgs.map((m) => m.id), last = t.last;
  assert.ok(e.authority.cache.state.world.mail.threads.some((q) => q.id === t.id), "saved at once");
  await e.command("stow", {}); now += 1500; const u = await box(); assert.deepEqual(u.msgs.map((m) => m.id), ids); assert.equal(u.last, last, "not written again");
  const r = await e.command("answer", { thread: t.id, message: ids.at(-1), choice: "yes" }); assert.ok(r.result?.ok, r.error || r.result?.error); assert.ok((await e.read()).player.trade.deal);
});
