// The name the player chose once (KerbsideWho.h) is theirs: joined under it, or from then on (server/live/economy.mjs setName).
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadCity } from "../server/city/http.mjs";
import { LiveEconomy, PLAYER_NAME } from "../server/live/economy.mjs";

const { R, canon } = loadCity(), AT = [-1443.9, -330.57];
test("a name is letters, digits and what stands in names", () => {
  assert.equal(LiveEconomy.nameFrom("  Zoë   O'Neil-Smith Jr. "), "Zoë O'Neil-Smith Jr.");
  assert.equal(LiveEconomy.nameFrom('<b>"x"</b>'), "bxb"); assert.equal([...LiveEconomy.nameFrom("a".repeat(90))].length, 20);
});
test("told before they join, they join under it", async () => {
  const e = new LiveEconomy({ R, canon, state: null }); e.setPosition(...AT);
  assert.ok((await e.setName("Robin")).ok); assert.ok((await e.ensureJoined()).ok); assert.equal((await e.wallet()).name, "Robin");
});
test("a life that has begun takes the name, keeps it through commands and over a new start, and is the same life", async () => {
  const state = mkdtempSync(join(tmpdir(), "kb-name-"));
  try {
    const e = new LiveEconomy({ R, canon, state }); e.setPosition(...AT); await e.ensureJoined();
    const was = await e.wallet(); assert.equal(was.name, PLAYER_NAME);
    assert.ok(!(await e.setName(" x ")).ok, "one letter is no name"); assert.ok((await e.setName("Robin")).ok);
    await e.command("stow", {}); assert.equal((await e.wallet()).name, "Robin");
    const next = new LiveEconomy({ R, canon, state }); next.setPosition(...AT); await next.ensureJoined();
    const now = await next.wallet(); assert.equal(now.name, "Robin"); assert.equal(now.balance, was.balance); assert.equal(now.home, was.home); assert.equal(next.pid, e.pid);
  } finally { rmSync(state, { recursive: true, force: true }); }
});
