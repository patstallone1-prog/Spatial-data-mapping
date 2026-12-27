// The scripts that look at the city's walls and lawns (tools/dev/wall_audit, run by kb_page.mjs --js) parse,
// and ask the page for what it gives.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const AsyncFunction = (async () => {}).constructor;
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("the wall audit's scripts parse as kb_page runs them", () => {
  for (const name of ["audit", "look", "grass"]) assert.ok(new AsyncFunction("kb", read(`tools/dev/wall_audit/${name}.js`)), name);
});

test("look.js stands at the walls audit.js kept", () => {
  assert.match(read("tools/dev/wall_audit/audit.js"), /window\.__walls = .*seen/);
  assert.match(read("tools/dev/wall_audit/look.js"), /window\.__walls\?\.\[window\.__at\]\?\.some/);
});
