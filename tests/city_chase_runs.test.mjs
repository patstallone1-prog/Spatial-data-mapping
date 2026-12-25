// A few chases played through on the Marina's own streets (scripts/chase_runs.mjs plays more of each).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { runs, town } from "../scripts/chase_runs.mjs";

const cache = new URL("../server/live/cache/district.json", import.meta.url), skip = existsSync(cache) ? false : "no district made yet (server/live/cache)";
test("a chase goes as it goes: whoever they reach is held, however soon; whoever they do not see is looked for as long as it was grave, and then let be", { skip }, async () => {
  const T = town(); T.at = { x: -1500, z: -300, r: 420 }; const look = T.R.law.chase.by_severity["5"].most_s / 60;
  const ran = await runs(T, "runs", 5, 5), drove = await runs(T, "drives", 4, 5), swayed = await runs(T, "shuffles", 3, 5), all = [...ran, ...drove, ...swayed];
  for (const q of all) { assert.notEqual(q.ending, "surrender"); if (q.ending === "got away") assert.ok(q.minutes >= look - 0.02, `${q.kind} ${q.seed}: they gave up after ${q.minutes.toFixed(1)}`); }
  assert.ok(swayed.every((q) => q.ending === "held down" && q.minutes < 2), JSON.stringify(swayed));
  assert.ok(ran.some((q) => q.ending === "held down") && ran.some((q) => q.ending !== "held down"), `neither is certain on foot: ${ran.map((q) => q.ending)}`);
  // (Out of sight they part: somebody at the ways out, somebody ahead, the rest over the streets between.)
  for (const k of ["last place", "exit", "sweep", "head off"]) assert.ok(all.some((q) => q.heads[k] > 1), k);
});
