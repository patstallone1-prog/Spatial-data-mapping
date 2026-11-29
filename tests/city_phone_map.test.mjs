// The Maps app's pure parts: the view's fit, metres to the screen and back, zoom about a point,
// where street names go, the pin under a tap.
import test from "node:test";
import assert from "node:assert/strict";
import { PIN, boxOf, fitView, pinAt, pinOf, shortName, streetLabels, toScreen, toWorld, zoomAt } from "../docs/city/phone/map-layers.mjs";

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} ≉ ${b}`);

test("fitView shows the whole box and centres it", () => {
  const v = fitView([-100, -50, 300, 150], 400, 800);
  near(v.cx, 100); near(v.cz, 50);
  const [ax, ay] = toScreen(v, -100, -50), [bx, by] = toScreen(v, 300, 150);
  assert.ok(ax >= 0 && bx <= 400 && ay >= 0 && by <= 800);
  // The narrow side is the one that binds: 400 px across 400 m less the padding.
  near(v.s, (400 / 400) * 0.92);
});

test("toWorld undoes toScreen; north (-z) is up", () => {
  const v = { cx: 12, cz: -40, s: 2.5, W: 390, H: 700 };
  const [px, py] = toScreen(v, 50, -90);
  const [x, z] = toWorld(v, px, py);
  near(x, 50); near(z, -90);
  assert.ok(toScreen(v, 12, -100)[1] < toScreen(v, 12, 0)[1]);
});

test("zoomAt keeps the point under the finger and clamps the scale", () => {
  const v = { cx: 0, cz: 0, s: 1, W: 400, H: 800 };
  const before = toWorld(v, 100, 200);
  const z = zoomAt(v, 2, 100, 200);
  near(z.s, 2);
  const after = toWorld(z, 100, 200);
  near(after[0], before[0]); near(after[1], before[1]);
  assert.equal(zoomAt(v, 100, 0, 0).s, 6);
  assert.equal(zoomAt(v, 0.001, 0, 0).s, 0.08);
});

test("streetLabels: one a street, on its longest piece, never upside down", () => {
  const labels = streetLabels([
    { name: "Chestnut Street", pts: [[0, 0], [50, 0], [250, 0]] },
    { name: "Chestnut Street", pts: [[300, 0], [350, 0]] },
    { name: "Fillmore Street", pts: [[0, 0], [0, -120]] },
    { name: "Short", pts: [[0, 0], [10, 0]] },
    { pts: [[0, 0], [500, 0]] },
  ]);
  assert.deepEqual(labels.map((l) => l.name), ["Chestnut Street", "Fillmore Street"]);
  near(labels[0].x, 150); near(labels[0].len, 200);
  for (const l of labels) assert.ok(l.angle <= Math.PI / 2 && l.angle >= -Math.PI / 2);
  // Drawn right to left it is still read left to right.
  const back = streetLabels([{ name: "Bay Street", pts: [[200, 0], [0, 0]] }]);
  near(Math.abs(back[0].angle), 0);
  assert.equal(shortName("Marina Boulevard"), "Marina Blvd");
  assert.equal(shortName("Lombard Street"), "Lombard St");
});

test("pinAt finds the pin under a tap and nothing far away; every kind has a picture", () => {
  const v = { cx: 0, cz: 0, s: 1, W: 400, H: 400 };
  const pins = [{ id: "a", x: 0, z: 0 }, { id: "b", x: 100, z: 0 }];
  // Pins stand above their spot: the tap is a little above the point.
  assert.equal(pinAt(v, pins, 200, 190)?.id, "a");
  assert.equal(pinAt(v, pins, 300, 192)?.id, "b");
  assert.equal(pinAt(v, pins, 250, 100), null);
  for (const k of Object.keys(PIN)) assert.ok(PIN[k].name && /^#/.test(PIN[k].colour) && PIN[k].path);
  assert.equal(pinOf("nonsense"), PIN.place);
  assert.deepEqual(boxOf([[[1, 2], [5, -3]], [[0, 9]]]), [0, -3, 5, 9]);
  assert.deepEqual(boxOf([]), [-500, -500, 500, 500]);
});

test("streetLabels all: every long piece a spot, for writing the name where the street is in sight", () => {
  const all = streetLabels([{ name: "Bay Street", pts: [[0, 0], [100, 0], [200, 0], [210, 0]] }], { all: true });
  assert.equal(all.length, 2);
  assert.deepEqual(all.map((l) => l.x).sort((a, b) => a - b), [50, 150]);
});
