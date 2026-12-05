// A plain door is a made wooden door (module 24): solid, in a few kinds, its panels inside its
// face; and a window is held to its own storey (module 25, windowInItsStorey).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const M24 = readFileSync(new URL("../src/smc/renderer/page/module/24-nearby-what-is-round-the.js", import.meta.url), "utf8");
const M25 = readFileSync(new URL("../src/smc/renderer/page/module/25-one-physical-visual-shell-shared.js", import.meta.url), "utf8");
const cut = (src, from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a); assert.ok(a >= 0 && b > a, `${from} .. ${to}`); return src.slice(a, b); };
const { woodDoorPanels, WOOD_DOORS } = new Function(`${cut(M24, "const WOOD_DOORS", "//: One material for every made door")}\n${cut(M24, "function woodDoorPanels", "function woodenDoorLeaf")}\nreturn { woodDoorPanels, WOOD_DOORS };`)();
const windowInItsStorey = new Function(`${cut(M25, "function windowInItsStorey", "//: The windows a wall is known to have")}\nreturn windowInItsStorey;`)();

test("every kind of door has panels that lie inside its face and do not overlap", () => {
  assert.ok(WOOD_DOORS.kinds.length >= 3, "a few different doors");
  for (const kind of WOOD_DOORS.kinds) for (const width of [0.9, 1.05]) {
    const panels = woodDoorPanels(kind, width, 2.1);
    assert.ok(panels.length >= 2, kind);
    for (const [x, y, w, h] of panels) {
      assert.ok(w > 0 && h > 0, kind);
      assert.ok(x - w / 2 >= -width / 2 - 1e-9 && x + w / 2 <= width / 2 + 1e-9 && y - h / 2 >= -1.05 - 1e-9 && y + h / 2 <= 1.05 + 1e-9, `${kind}: inside the leaf`);
    }
    if (kind !== "plank") for (let i = 0; i < panels.length; i += 1) for (let j = i + 1; j < panels.length; j += 1) {
      const [ax, ay, aw, ah] = panels[i], [bx, by, bw, bh] = panels[j];
      assert.ok(Math.abs(ax - bx) >= (aw + bw) / 2 - 1e-9 || Math.abs(ay - by) >= (ah + bh) / 2 - 1e-9, `${kind}: panels apart`);
    }
  }
});

test("the made door is solid: no glass, no outline of strips", () => {
  const leaf = cut(M24, "function woodenDoorLeaf", "//: A door is kept clear of the windows");
  assert.match(leaf, /const boxes = \[\[width, height, W\.thick_m, 0, 0, 0, wood/, "a slab the door's own size");
  assert.match(leaf, /new THREE\.Mesh\(boxesGeometry\(boxes\), woodDoorMaterial\)/, "one mesh a leaf");
  assert.doesNotMatch(leaf, /transparent|opacity|entryGlassMaterial/);
  const show = cut(M24, "function showDoor", "const stoopMaterial");
  assert.match(show, /const leaf = made \? woodenDoorLeaf\(/);
  assert.doesNotMatch(show, /entryFrameMaterial/);
  // A window the door could not be moved off is not covered by a patch hung on the wall: the
  // shell leaves it out (below).
  assert.doesNotMatch(show, /door:wall_made_good|BoxGeometry\(o\.w \+ 0\.16/);
});

test("a door stands in its wall: seated in the opening its shell cuts, nothing hung in front", () => {
  const { doorDepths, DOOR_SEAT } = new Function("WOOD_DOORS", "DOOR_STANDOFF_M",
    `${cut(M24, "const DOOR_SEAT", "//: Puts a shown door's leaf")}\nreturn { doorDepths, DOOR_SEAT };`)(WOOD_DOORS, 0.09);
  const door = { entry: {} };
  door.entry.homeShell = { cutDoors: new Set([door]) };
  const { leaf, casing } = doorDepths(door);
  // n points into the house: the leaf's outer face (and its raised panels) behind the wall's face.
  assert.ok(leaf - WOOD_DOORS.thick_m / 2 - WOOD_DOORS.proud_m >= 0, `leaf face ${leaf}`);
  // Its casing no further out than a window's casing (docs/house-detail.mjs casing_out 0.019).
  assert.ok(casing - DOOR_SEAT.casing_d_m / 2 >= -0.019, `casing ${casing}`);
  // Every shown door has its opening cut through the shell's wall -- a street-level door on a hill
  // too -- and is seated in it as the shell is built; no window is left behind a door.
  assert.match(M25, /\(entry\.doors \|\| \[\]\)\.filter\(\(d\) => d\.edge === edge && d\.mesh\);/);
  assert.doesNotMatch(M25, /d\.mesh && !d\.atGrade/);
  assert.match(M25, /for \(const d of cutDoors\) seatDoor\(d\)/);
  assert.match(M25, /windows = windows\.filter\(\(o\) => !windowTooNear\(o, cuts/);
  // The far stand-off is only for a door with no opening behind it.
  const far = doorDepths({ entry: {} });
  assert.equal(far.leaf, -0.09);
});

test("a window is held to its storey: its head cut below the floor above, its width kept", () => {
  const o = { u: 2, v: 1.0, w: 1.2, h: 2.6 };                     // floor 0, storeys of 3 m: head at 3.6
  const cutW = windowInItsStorey(o, 0, 3, 9);
  assert.equal(cutW.w, 1.2); assert.equal(cutW.u, 2); assert.equal(cutW.v, 1.0);
  assert.ok(Math.abs(cutW.v + cutW.h - 2.9) < 1e-9, "a few inches under the next floor");
  // Wholly in its storey: as it was.
  const fine = { u: 0, v: 3.9, w: 1, h: 1.6 };
  assert.equal(windowInItsStorey(fine, 0, 3, 9), fine);
  // Its sill below its own storey's floor: raised to it.
  const low = windowInItsStorey({ u: 0, v: 2.7, w: 1, h: 2.0 }, 0, 3, 9);
  assert.ok(Math.abs(low.v - 3.1) < 1e-9 && Math.abs(low.v + low.h - 4.7) < 1e-9);
  // The top storey runs to the wall's top.
  const topW = { u: 0, v: 6.8, w: 1, h: 2.0 };
  assert.equal(windowInItsStorey(topW, 0, 3, 9), topW);
  // Nothing left of it: gone.
  assert.equal(windowInItsStorey({ u: 0, v: 2.85, w: 1, h: 0.4 }, 0, 3, 9), null);
});
