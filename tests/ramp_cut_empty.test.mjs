// A ramp's cut asked of a mesh with nothing laid in it: nothing is cut, and nothing thrown (docs/191).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
const src = readFileSync(new URL("../src/smc/renderer/page/module/19-the-dropped-kerb-at-every.js", import.meta.url), "utf8");
const from = src.indexOf("function* crossingRampCutSteps("), body = src.slice(from, src.indexOf("\n}\n", from) + 2);
test("a mesh with no points is left as it is", () => {
  const cut = new Function(`${body}\nreturn crossingRampCutSteps;`)();
  assert.deepEqual(cut({ attributes: {}, getAttribute: () => undefined, getIndex: () => null }, new Map([["0:0", []]]), 6).next(), { value: null, done: true });
});
