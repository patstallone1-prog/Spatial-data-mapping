// The question at a door with work behind it (docs/city/portal-door.mjs, docs/150): what each way
// in says, when the employee's is closed and why, and that the page asks it, on every way to a door.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { loadRules } from "../docs/city/core.mjs";
import { portalWays } from "../docs/city/portal-door.mjs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const R = loadRules(JSON.parse(read("../docs/city/rules.json")));
const m = R.money;
const next = { title: "Line cook", pay: m(23.98), need: 5, have: 1.25, what: "cooking", text: "" };
const cook = { kind: "kitchen", role: "cook", title: "Dishwasher and prep cook", pay: m(19.66), shut: null, leaves: null, next };

test("a newcomer at a restaurant: customer first, the job and its pay, and how far to the next", () => {
  const { ways, next: up } = portalWays(R, cook);
  assert.deepEqual(ways.map((w) => w.id), ["customer", "employee"]);
  assert.equal(ways[1].title, "Employee: Dishwasher and prep cook"); assert.equal(ways[1].pay, `${R.fmt(m(19.66))}/h`);
  assert.equal(ways[1].off, false); assert.match(ways[1].sub, /kitchen, on the clock\. No interview/);
  assert.equal(up.text, `Next: Line cook, ${R.fmt(m(23.98))}/h. Needs 5 hours of cooking; you have 1.2.`); assert.equal(up.share, 0.25);
});

test("why not, when not; what you leave; an owner; a job there that is not the game's", () => {
  const shut = portalWays(R, { ...cook, shut: "opens at 11:00" }).ways[1];
  assert.equal(shut.off, true); assert.match(shut.sub, /closed, opens at 11:00/);
  assert.match(portalWays(R, { ...cook, leaves: { title: "Mechanic", place: "Lombard Auto" } }).ways[1].sub, /You leave your job as mechanic at Lombard Auto/);
  const own = portalWays(R, { kind: "workshop", owner: true, next });
  assert.equal(own.ways[1].off, false); assert.match(own.ways[1].sub, /Your repair bay/); assert.equal(own.next, null);
  const both = portalWays(R, { kind: "room", role: "server", title: "Server", pay: m(20.51), held: true, next: null }, cook).ways;
  assert.deepEqual(both.map((w) => w.id), ["customer", "employee", "game"]);
  assert.match(both[2].sub, /You leave your job as server/);
});

test("the page asks at every way in, ends the shift with the game, and has no interviews or job tab left", () => {
  const view = read("../docs/city/view.mjs");
  assert.ok(view.includes("return intoShop(place);"), "the page's door");
  assert.ok(view.includes("intoShop(place); } });"), "Enter");
  assert.ok(view.includes("intoShop(shopAt); } });"), "the action's button");
  assert.equal(view.match(/onClose: \(\) => endPortalShift\(\)/g).length, 2, "the kitchen and the bay");
  assert.ok(!/apply_job|\["jobs", "Jobs"\]|interview/i.test(view));
  for (const f of ["messages.mjs", "messages-panel.mjs", "npc-script.mjs", "phone/app-assets.mjs", "phone/map-layers.mjs", "phone/app-maps.mjs"]) assert.ok(!/apply_job|mail_interview|interviewStep|askNext|questionById/.test(read(`../docs/city/${f}`)), f);
  assert.equal(R.messages.interview, undefined);
});
