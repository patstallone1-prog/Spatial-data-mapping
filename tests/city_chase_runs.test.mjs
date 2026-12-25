// A few chases played through on the Marina's own streets (scripts/chase_runs.mjs plays fifty of each).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { runs, town } from "../scripts/chase_runs.mjs";

const cache = new URL("../server/live/cache/district.json", import.meta.url), skip = existsSync(cache) ? false : "no district made yet (server/live/cache)";
test("a chase is a chase: whoever runs or drives has minutes of it, and whoever only shuffles about is held down, never taken as giving up", { skip }, async () => {
  const T = town(); T.at = { x: -1500, z: -300, r: 420 };
  const ran = await runs(T, "runs", 5, 5), drove = await runs(T, "drives", 3, 5), swayed = await runs(T, "shuffles", 3, 5);
  // (As it goes in Unreal on a busy machine: 4.4 m/s, and steps of 0.1 to 0.3 s. Whoever keeps moving has his three minutes.)
  Object.assign(T, { sprint: 4.4, steps: [0.1, 0.3] }); const slow = (await Promise.all(["runs", "drives", "hides"].map((k) => runs(T, k, 6, 5)))).flat(), most = T.R.law.chase.most_s / 60;
  for (const q of slow) assert.ok((q.minutes >= 3 - 0.02 || q.going < 0.7) && q.minutes <= most + 0.02, `${q.kind} ${q.seed}: ${q.ending} after ${q.minutes.toFixed(1)} minutes, going ${q.going.toFixed(1)}`);
  // (And stopped short now and then by a pole, a car or a corner, for up to three seconds: measured in Unreal, 2026-12-25.)
  T.snags = 3; const stuck = [...await runs(T, "runs", 6, 5), ...await runs(T, "hides", 6, 5)]; T.snags = 0;
  for (const q of stuck) assert.ok(q.minutes >= 3 - 0.02 && q.minutes <= most + 0.02, `stuck now and then, ${q.kind} ${q.seed}: ${q.ending} after ${q.minutes.toFixed(1)}`);
  // (And pushing between cars and people at a walk, stopped short as well: he was taken in his first minute, docs/172.)
  Object.assign(T, { sprint: 2, snags: 3 }); const pushing = await runs(T, "runs", 5, 5); Object.assign(T, { sprint: 5.36, snags: 0 });
  for (const q of pushing) assert.ok(q.minutes >= 3 - 0.02 && q.minutes <= most + 0.02, `at a walk, ${q.seed}: ${q.ending} after ${q.minutes.toFixed(1)}`);
  const mid = (list) => list.map((q) => q.minutes).sort((a, b) => a - b)[list.length >> 1];
  assert.ok(mid(ran) >= 2 && Math.max(...ran.map((q) => q.minutes)) >= 3, `on foot: ${ran.map((q) => q.minutes.toFixed(1))}`);
  assert.ok(mid(drove) >= 3, `driving: ${drove.map((q) => q.minutes.toFixed(1))}`);
  for (const q of [...ran, ...drove, ...swayed]) { assert.ok(q.minutes <= T.R.law.chase.most_s / 60 + 0.01); assert.notEqual(q.ending, "surrender"); if (q.ending === "got away") assert.ok(q.minutes >= 3 - 0.01, "not lost before three minutes are up"); }
  assert.ok(swayed.every((q) => q.ending === "held down"), JSON.stringify(swayed));
  assert.ok([...ran, ...drove, ...slow].some((q) => q.ending === "got away") && [...ran, ...slow].some((q) => q.ending === "held down"), "neither is certain");
});
