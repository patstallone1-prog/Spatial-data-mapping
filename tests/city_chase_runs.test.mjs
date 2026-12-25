// A few chases played through on the Marina's own streets (scripts/chase_runs.mjs plays fifty of each).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { runs, town } from "../scripts/chase_runs.mjs";

const cache = new URL("../server/live/cache/district.json", import.meta.url), skip = existsSync(cache) ? false : "no district made yet (server/live/cache)";
test("a chase is a chase: whoever runs or drives has minutes of it, and whoever only shuffles about is held down, never taken as giving up", { skip }, async () => {
  const T = town(); T.at = { x: -1500, z: -300, r: 420 };
  const ran = await runs(T, "runs", 5, 5), drove = await runs(T, "drives", 3, 5), swayed = await runs(T, "shuffles", 3, 5);
  const mid = (list) => list.map((q) => q.minutes).sort((a, b) => a - b)[list.length >> 1];
  assert.ok(mid(ran) >= 2 && Math.max(...ran.map((q) => q.minutes)) >= 3, `on foot: ${ran.map((q) => q.minutes.toFixed(1))}`);
  assert.ok(mid(drove) >= 3, `driving: ${drove.map((q) => q.minutes.toFixed(1))}`);
  for (const q of [...ran, ...drove, ...swayed]) { assert.ok(q.minutes <= T.R.law.chase.most_s / 60 + 0.01); assert.notEqual(q.ending, "surrender"); if (q.ending === "got away") assert.ok(q.minutes >= 3 - 0.01, "not lost before three minutes are up"); }
  assert.ok(swayed.every((q) => q.ending === "held down"), JSON.stringify(swayed));
  assert.ok([...ran, ...drove].some((q) => q.ending === "got away") && ran.some((q) => q.ending === "held down"), "neither is certain");
});
