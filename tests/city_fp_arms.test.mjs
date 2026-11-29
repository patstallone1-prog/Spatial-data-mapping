// Your arms from your eyes while eating (docs/city/fp-arms.mjs): the walker drawn with its head
// shrunk away, and put back as it was once the eating ends or the view leaves the eyes.
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";
import { createFpArms, EYE_NEAR_M, HEAD_GONE } from "../docs/city/fp-arms.mjs";

function walker() {
  const avatar = new THREE.Group(), body = new THREE.Group(), head = new THREE.Bone();
  head.name = "mixamorigHead"; head.scale.set(1.02, 1.02, 1.02);
  body.add(head); avatar.add(body);
  avatar.visible = false;   // first person: setFirstPerson hides it
  return { avatar, head };
}

test("eating from the eyes: the body drawn, the head gone; after: as it was", () => {
  const { avatar, head } = walker();
  let fp = true, eating = false, near = null;
  const arms = createFpArms({ avatar, firstPerson: () => fp, wanted: () => eating, setNear: (m) => { near = m; } });
  assert.equal(arms.step(), false);
  assert.equal(avatar.visible, false);
  eating = true;
  assert.equal(arms.step(), true);
  assert.equal(avatar.visible, true);
  assert.equal(head.scale.x, HEAD_GONE);
  assert.equal(near, EYE_NEAR_M, "the near plane out past the collar");
  // Something else hid it for a frame: drawn again while still wanted.
  avatar.visible = false; arms.step(); assert.equal(avatar.visible, true);
  eating = false;
  assert.equal(arms.step(), false);
  assert.equal(avatar.visible, false, "not drawn from the eyes again");
  assert.equal(head.scale.x, 1.02, "the head's own scale back");
  assert.equal(near, null, "the near plane as usual");
});

test("the view out of the eyes mid-meal: the walker drawn whole", () => {
  const { avatar, head } = walker();
  let fp = true;
  const arms = createFpArms({ avatar, firstPerson: () => fp, wanted: () => true });
  arms.step();
  fp = false;
  arms.step();
  assert.equal(avatar.visible, true);
  assert.equal(head.scale.y, 1.02);
  // No head bone (a stand-in walker): still drawn, nothing to shrink.
  const bare = new THREE.Group(); bare.visible = false;
  createFpArms({ avatar: bare, firstPerson: () => true, wanted: () => true }).step();
  assert.equal(bare.visible, true);
});
