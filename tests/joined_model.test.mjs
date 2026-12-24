// A furniture model's parts joined (docs/joined-model.mjs): as few meshes as its looks, the same
// shape in the same place, plain colours kept in the corners.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { joinedModel } from "../docs/joined-model.mjs";

const at = new URL("../tools/unreal/node_modules/three/build/three.module.js", import.meta.url), skip = !existsSync(at);
const THREE = skip ? null : await import(at);

test("a rug's fringe is one mesh, in place and in its colours", { skip }, () => {
  const root = new THREE.Group(); root.position.set(1, 0, 2); root.scale.setScalar(2);
  for (let i = 0; i < 40; i += 1) {
    const o = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.01, 0.1), new THREE.MeshStandardMaterial({ color: i % 2 ? 0xff0000 : 0x00ff00, roughness: 0.9 }));
    o.position.x = i * 0.05; if (i === 7) o.scale.x = -1; root.add(o);
  }
  const map = new THREE.Texture(), wool = new THREE.MeshStandardMaterial({ map });
  root.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 1), wool), new THREE.Mesh(new THREE.PlaneGeometry(1, 1), wool));
  const was = new THREE.Box3().setFromObject(root), got = joinedModel(THREE, root), now = new THREE.Box3().setFromObject(got);
  assert.equal(got.children.length, 2);
  assert.ok(was.min.distanceTo(now.min) < 1e-5 && was.max.distanceTo(now.max) < 1e-5);
  const plain = got.children.find((o) => !o.material.map), c = plain.geometry.attributes.color;
  assert.ok(plain.material.vertexColors && plain.userData.joined === 40);
  assert.deepEqual([c.getX(0), c.getY(0), c.getX(24), c.getY(24)].map(Math.round), [0, 1, 1, 0]);
  assert.ok(got.children.find((o) => o.material === wool).geometry.attributes.uv);
  // Every face still looks outward, the mirrored box's too.
  const p = plain.geometry.attributes.position, n = plain.geometry.attributes.normal, ix = plain.geometry.index;
  const [a, b, d, u, w, m] = Array.from({ length: 6 }, () => new THREE.Vector3());
  for (let k = 0; k < ix.count; k += 3) {
    a.fromBufferAttribute(p, ix.getX(k)); b.fromBufferAttribute(p, ix.getX(k + 1)); d.fromBufferAttribute(p, ix.getX(k + 2)); m.fromBufferAttribute(n, ix.getX(k));
    assert.ok(u.subVectors(b, a).cross(w.subVectors(d, a)).dot(m) > 0);
  }
});

test("what moves, or gains nothing, is left as it came", { skip }, () => {
  const one = new THREE.Group(); one.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
  assert.equal(joinedModel(THREE, one), one);
  const morph = new THREE.Group();
  for (let i = 0; i < 9; i += 1) { const g = new THREE.BoxGeometry(); if (!i) g.morphAttributes.position = [g.attributes.position]; morph.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial())); }
  assert.equal(joinedModel(THREE, morph), morph);
});
