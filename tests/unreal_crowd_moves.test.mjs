// How Unreal's people stand, walk and turn (tools/unreal/build_crowd_outfits.mjs): as the page has
// them, not as the soldier the clips were captured from.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

const at = (p) => new URL(`../${p}`, import.meta.url);
const script = readFileSync(at("tools/unreal/build_crowd_outfits.mjs"), "utf8");
const page = readFileSync(at("docs/city/npc-figures.mjs"), "utf8");

test("the arms swing by the page's own numbers", () => {
  const swing = (text) => text.match(/const SWING = (\{[^}]+\});/)[1];
  assert.equal(swing(script), swing(page));
});

test("an outfit is made with each: a civilian's stand and walk, flat soles, both turns, then planted", () => {
  const made = script.slice(script.indexOf("if (addTurns(doc, moves)"));
  const order = ["addTurns(doc, moves)", "standAs(doc, moves, n)", "civilWalk(doc)", "flatSoles(doc)", "plantFeet(doc)"].map((q) => made.indexOf(q));
  assert.ok(order.every((v, i) => v >= 0 && (!i || v > order[i - 1])), String(order));
  assert.match(script, /was\.planted && was\.civil/, "outfits made before are made again");
});

test("those built stand on the ground in every clip", { skip: !existsSync(at("build/unreal-crowd/outfits.json")) }, () => {
  const { outfits, civil } = JSON.parse(readFileSync(at("build/unreal-crowd/outfits.json"), "utf8"));
  if (!civil) return;
  for (const o of outfits) {
    assert.deepEqual(Object.keys(o.feet_cm).sort(), ["Idle", "Run", "TurnLeft", "TurnRight", "Walk"], o.name);
    for (const [clip, [, now]] of Object.entries(o.feet_cm)) assert.ok(Math.abs(now) < 0.5, `${o.name} ${clip} ${now} cm`);
  }
});
