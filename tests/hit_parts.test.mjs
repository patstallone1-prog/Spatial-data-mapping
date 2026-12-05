// What a blow does depends on the part it met (docs/city/hit-reaction.mjs BODY_PARTS, docs/100):
// the head stuns, the belly winds, a raised forearm blocks, a shin buckles the leg, and a bare
// fist on a skull can break its own bones.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { BODY_PARTS, blowOn, victimOf, zoneOfPart } from "../docs/city/hit-reaction.mjs";
import { PERSON_PARTS } from "../docs/city/hit-volumes.mjs";
import { createMechanics } from "../docs/city/mechanics.mjs";

const catalogue = JSON.parse(readFileSync(new URL("../docs/object-catalogue.json", import.meta.url), "utf8"));
const M = createMechanics(catalogue);
const victim = victimOf({ age: 30, figure: { weight: 0.45, muscle: 0.3, height: 1 } });

test("every part a fist can meet is a body part with its own layers, bone and zone", () => {
  for (const p of PERSON_PARTS) {
    assert.ok(BODY_PARTS[p.part], p.part);
    assert.ok(["head", "chest", "belly", "arm", "leg"].includes(zoneOfPart(p.part)));
  }
});

test("the same blow does different things on different parts", () => {
  const at = (part, joules = 45, extra = {}) => blowOn(M, { joules, tool: "fist", part, y: 1.2, ...extra }, victim);
  const head = at("head", 60, { y: 1.65 });
  assert.equal(head.part, "head"); assert.ok(head.stunned, "a hard blow to the head stuns"); assert.equal(head.kind, "fall");
  const belly = at("belly", 30, { y: 1.05 });
  assert.ok(belly.winded, "the belly is winded"); assert.notEqual(belly.kind, "stumble", "winded, they fold where they stand");
  const chest = at("chest", 30, { y: 1.3 }), guard = at("forearm_r", 30, { y: 1.3 });
  assert.ok(guard.blocked, "a forearm in the way blocks");
  assert.ok(guard.dv_mps < chest.dv_mps * 0.6, `a guard takes most of the push: ${guard.dv_mps} vs ${chest.dv_mps}`);
  const shin = at("shin_l", 40, { y: 0.4 });
  assert.ok(shin.buckled, "a shin struck hard buckles the leg"); assert.ok(shin.steps >= 1);
  assert.equal(shin.take, "leg"); assert.equal(head.take, "head"); assert.equal(guard.take, "guard");
  // From the side (the jaw) it takes less to stun.
  const front = at("head", 40, { y: 1.65 }), side = at("head", 40, { y: 1.65, side: 1 });
  assert.ok(!front.stunned && side.stunned, "the side of the jaw stuns sooner");
});

test("a bare fist on bone can break the striker's hand; on the belly it cannot", () => {
  const hard = blowOn(M, { joules: 120, tool: "fist", part: "head", y: 1.65 }, victim);
  const soft = blowOn(M, { joules: 120, tool: "fist", part: "belly", y: 1.05 }, victim);
  assert.ok(hard.force_n > soft.force_n, "bone pushes back harder than the belly");
  assert.equal(soft.striker_hurt, false);
  assert.equal(typeof hard.striker_hurt, "boolean");
});

test("the old callers still work: an aimed height, or a zone", () => {
  const old = blowOn(M, { joules: 30, tool: "fist", aimY: 1.3, seed: "x" }, victim);
  assert.ok(["chest", "arm", "head", "belly"].includes(old.zone));
  const z = blowOn(M, { joules: 30, tool: "fist", zone: "leg" }, victim);
  assert.equal(z.zone, "leg");
});
