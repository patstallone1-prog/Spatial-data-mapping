// The city starts: nothing handed to a part of it (createAtms({ group, me, ... })) is made further
// down startCity. Such a name throws as the city starts, and there is then no city at all -- a mistake
// no test of the part itself can see (2026-12-22: the cash machines were made before the group).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("a part of the city is handed only what has been made", () => {
  const lines = readFileSync(new URL("../docs/city/view.mjs", import.meta.url), "utf8").split("\n"), made = new Map(), early = [];
  lines.forEach((l, k) => {
    const one = /^ {2}(?:const|let|var) (\w+)\b/.exec(l), many = /^ {2}(?:const|let|var) [[{]([^=]*)[\]}] =/.exec(l);
    for (const n of one ? [one[1]] : many ? many[1].match(/\w+/g) || [] : []) if (!made.has(n)) made.set(n, k);
  });
  assert.ok(made.size > 200);
  lines.forEach((l, k) => {
    if (!/^ {2}(?:const|let) \w+ = \w+\(/.test(l)) return;
    // Shorthand names alone ("group,"): one inside an arrow is looked up when it is called.
    const flat = l.replace(/\([^()]*\)\s*=>.*?(?=, \w+[:,]|$)/g, "");
    for (const [, n] of flat.matchAll(/(?<=[{,] )(\w+)(?=[,} ])/g)) if (made.has(n) && made.get(n) > k) early.push(`${n} at line ${k + 1}, made at ${made.get(n) + 1}`);
  });
  assert.deepEqual(early, []);
});
