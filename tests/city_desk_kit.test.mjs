// Desks and what is on them (docs/city/desk-kit.mjs): Poly Haven's CC0 desk, laptop, papers, pad,
// notes, notebook, clipboard and arm lamp in place of a slab desk with a box screen and keyboard,
// laid out differently on every desk, nothing over another or over the edge.
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { test } from "node:test";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";

import { DESK_ITEMS, DESKS, OFFICE_DIR, deskKit, deskSpread } from "../docs/city/desk-kit.mjs";
import { planStore, storeFixtures } from "../docs/city/store-room.mjs";

const MAN = JSON.parse(readFileSync(new URL("../docs/city/models/office/models.json", import.meta.url))).models;

test("every desk thing is a fitted CC0 model of the size the layout uses", () => {
  for (const [name, it] of Object.entries({ ...DESK_ITEMS, ...DESKS })) {
    const row = MAN[name];
    assert.ok(row, name);
    assert.equal(row.license, "CC0-1.0");
    assert.equal(OFFICE_DIR + row.file, `city/models/office/${it.file}`);
    const f = new URL(`../docs/${OFFICE_DIR}${it.file}`, import.meta.url);
    assert.equal(readFileSync(f).subarray(0, 4).toString(), "glTF");
    assert.ok(statSync(f).size < 200_000, `${name} small`);
    assert.ok(row.triangles <= 3000, `${name} triangles`);
    // size_m is [across, up, deep].
    assert.ok(Math.abs(row.size_m[0] - it.w) < 0.005 && Math.abs(row.size_m[2] - it.d) < 0.005 && Math.abs(row.size_m[1] - it.h) < 0.005, name);
  }
});

test("a desk's things: a laptop for the worker, a lamp at the back, papers where they fit; none over another or the edge", () => {
  const seen = new Set();
  for (let seed = 1; seed < 80; seed += 1) {
    const w = 1.1 + (seed % 5) * 0.1, d = 0.6 + (seed % 3) * 0.05;
    const s = deskSpread(seed, w, d);
    assert.deepEqual(deskSpread(seed, w, d), s, "the same seed, the same desk");
    const laptop = s.find((t) => t.item === "laptop");
    assert.ok(laptop, `seed ${seed}: a laptop`);
    assert.ok(laptop.z > 0, "before the worker (+z)");
    assert.ok(s.length >= 3, `seed ${seed}: ${s.length} things`);
    const boxes = s.map((t) => { const it = DESK_ITEMS[t.item], c = Math.abs(Math.cos(t.yaw)), n = Math.abs(Math.sin(t.yaw)); return { ...t, hx: (it.w * c + it.d * n) / 2, hz: (it.w * n + it.d * c) / 2 }; });
    for (const b of boxes) assert.ok(Math.abs(b.x) + b.hx <= w / 2 && Math.abs(b.z) + b.hz <= d / 2, `${b.item} on the desk`);
    for (let i = 0; i < boxes.length; i += 1) for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i], b = boxes[j];
      assert.ok(Math.abs(a.x - b.x) >= a.hx + b.hx || Math.abs(a.z - b.z) >= a.hz + b.hz, `seed ${seed}: ${a.item} clear of ${b.item}`);
    }
    seen.add(s.map((t) => t.item).sort().join(","));
  }
  assert.ok(seen.size >= 8, `variety: ${seen.size} different desks`);
  assert.ok(!deskSpread(3, 0.6, 0.5).some((t) => t.item === "laptop" || t.item === "desk-lamp"), "a small table: papers only");
});

test("a service shop's desk is left to the kit (no box screen), and the kit puts the desk and its things there", async () => {
  const plan = planStore({ width: 8, depth: 10, doorX: 0, name: "Bank" }, "bank");
  const plain = storeFixtures(THREE, plan, { seed: 5 });
  assert.equal(plain.userData.desks.length, 0, "without models: the box desk");
  const fx = storeFixtures(THREE, plan, { seed: 5, deskModels: true });
  assert.ok(fx.userData.desks.length >= 1, "a desk spot");
  const spot = fx.userData.desks[0];
  assert.ok(spot.desk && spot.w > 1 && spot.d > 0.5);
  const urls = [];
  const kit = deskKit(THREE, { loadModel: async (url) => { urls.push(url); const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1))); return { scene: g }; }, asset: (p) => `/${p}` });
  const g = kit.dress(fx, spot);
  await g.userData.ready;
  const names = g.children.map((c) => c.name);
  assert.ok(names.some((n) => /^desk-(office|school)-desk$/.test(n)), names.join());
  assert.ok(names.includes("desk-laptop"));
  const desk = g.children.find((c) => /desk$/.test(c.name));
  assert.ok(Math.abs(desk.scale.x * DESKS[desk.name.slice(5)].w - spot.w) < 1e-6, "the desk sized to its spot");
  const lap = g.children.find((c) => c.name === "desk-laptop");
  assert.ok(Math.abs(lap.position.y - DESKS[desk.name.slice(5)].h) < 1e-6, "on the desk's top");
  assert.ok(urls.every((u) => u.startsWith("/city/models/office/")));
  // Each file loaded once however many desks.
  kit.dress(fx, { ...spot, seed: 99 });
  assert.equal(new Set(urls).size, urls.length);
});

test("the restaurant manager's desk gives up its box screen and keyboard to the kit", () => {
  const src = readFileSync(new URL("../docs/city/restaurant-scene.mjs", import.meta.url), "utf8");
  assert.match(src, /if\(deskModels\)desks\.push\(\{m:frame\.clone\(\),w:f\.w,d:f\.d,h:\.74,user:-1/);
  const view = readFileSync(new URL("../docs/city/view.mjs", import.meta.url), "utf8");
  assert.match(view, /for\(const spot of room\.userData\.desks\|\|\[\]\)desks\.dress\(room,spot\)/);
  assert.match(view, /for \(const spot of fx\.userData\.desks\) desks\.dress\(fx, spot\)/);
});
