// Police uniforms (wardrobe.mjs DUTY, duty-gear.mjs, npc-figures.mjs): officers in a dark navy
// shirt and trousers and a navy cap, the duty belt round the waist, the badge on the left breast,
// "POLICE" across the back -- generic, no department's insignia.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { GEAR, LETTERS, dutyGear } from "../docs/city/duty-gear.mjs";
import { DUTY, dressFor } from "../docs/city/wardrobe.mjs";
import { crowdLook } from "../docs/city/npc-figures.mjs";

//: A stand-in body: an elliptic column 1.75 m tall facing +z, its left at +x.
function column() {
  const pts = [];
  for (let y = 0; y <= 1.75; y += 0.01) for (let k = 0; k < 48; k += 1) { const a = (k / 48) * 2 * Math.PI; pts.push(Math.cos(a) * 0.17, y, Math.sin(a) * 0.11); }
  return new Float32Array(pts);
}
const BONES = { hips: { index: 1, at: [0, 0.95, 0] }, chest: { index: 3, at: [0, 1.3, 0] }, leftArm: [0.18, 1.45, 0], rightArm: [-0.18, 1.45, 0], foot: [0.1, 0.08, 0], toe: [0.1, 0.02, 0.12] };

test("an officer is dressed in the dark navy duty uniform, long sleeves, no skirt, no tie", () => {
  for (let i = 0; i < 30; i += 1) {
    const o = dressFor({ id: `officer:${i}`, role: "police", age: 30 + i }, { female: i % 2 === 0 }, null);
    assert.equal(o.duty, "police");
    assert.equal(o.topColour, DUTY.police.top);
    assert.equal(o.bottoms, DUTY.police.legs);
    assert.equal(o.sleeves, "long");
    assert.notEqual(o.bottom, "skirt");
    assert.equal(o.tie, null);
  }
  // Navy: dark, and more blue than red.
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  for (const c of [DUTY.police.top, DUTY.police.legs, DUTY.police.cap]) { const [r, g, b] = rgb(c); assert.ok(b > r && r + g + b < 200, c); }
  assert.equal(dressFor({ id: "x", role: "clerk", age: 30 }, {}, null).duty, undefined);
});

test("on the crowd's bodies the uniform is the work suit's shirt and trousers and a navy cap", () => {
  const slots = { male: { top: [{ index: 0, asset: "male_casualsuit01" }, { index: 1, asset: "male_worksuit01" }], bottom: [{ index: 2, asset: "male_casualsuit01" }, { index: 3, asset: "male_worksuit01" }],
    hat: [{ index: 4, asset: "baseball_cap" }, { index: 5, asset: "fedora01" }], hair: [{ index: 6, asset: "short01" }], shoes: [{ index: 7, asset: "shoes01" }] } };
  for (let i = 0; i < 20; i += 1) {
    const look = crowdLook(`officer:${i}`, { top: DUTY.police.top, bottom: DUTY.police.legs, duty: "police", garment: "button_up", legs: "work_trousers", age: 35 }, slots, { female: false });
    const of = (slot) => look.parts.find((p) => p.slot === slot);
    assert.equal(of("top").index, 1); assert.equal(of("bottom").index, 3);
    assert.equal(of("hat")?.index, 4, "a cap every time");
    assert.equal(of("hat").colour, DUTY.police.cap);
  }
});

test("the gear: a belt round the waist above the hips, the badge on the left breast in front, POLICE on the back", () => {
  const g = dutyGear(column(), BONES);
  assert.ok(g.triangles > 100 && g.triangles < 900, `${g.triangles} triangles`);
  const n = g.position.length / 3, P = (i) => [g.position[i * 3], g.position[i * 3 + 1], g.position[i * 3 + 2]];
  const belt = [], badge = [], letters = [];
  for (let i = 0; i < n; i += 1) {
    const aux = g.aux[i * 2];
    if (aux > 0) badge.push(P(i)); else if (aux === GEAR.letters.grey) letters.push(P(i)); else if (aux === GEAR.belt.grey) belt.push(P(i));
  }
  // The belt: all round, at the waist, outside the body.
  const yb = 0.95 + GEAR.belt.above_hips;
  assert.ok(belt.every((p) => Math.abs(p[1] - yb) < 0.15));
  assert.ok(Math.max(...belt.map((p) => p[0])) > 0.17 && Math.min(...belt.map((p) => p[0])) < -0.17);
  assert.ok(Math.max(...belt.map((p) => p[2])) > 0.11 && Math.min(...belt.map((p) => p[2])) < -0.11);
  // The badge: on the left (+x), in front (+z), at the breast.
  assert.ok(badge.length > 0 && badge.every((p) => p[0] > 0.04 && p[2] > 0.1 && p[1] > 1.2 && p[1] < 1.35));
  // The letters: on the back (-z), six of them across, reading to the wearer's right (-x) from behind.
  assert.ok(letters.length >= 4 * 6 && letters.every((p) => p[2] < -0.1));
  const xs = letters.map((p) => p[0]);
  assert.ok(Math.max(...xs) - Math.min(...xs) > 0.18, "spread across the shoulders");
  // (The P, the first letter, is at the wearer's left as seen from behind: +x.)
  const pBars = LETTERS.P.length * 4, firstX = letters.slice(0, pBars).reduce((s, p) => s + p[0], 0) / pBars;
  assert.ok(firstX > 0, `P at ${firstX}`);
  // Each point on its bone: the belt the hips, the badge and letters the chest.
  for (let i = 0; i < n; i += 1) assert.ok([1, 3].includes(g.joint[i]));
});

test("the belt keeps to the waist when the hands hang beside it (no hoop round the hands)", () => {
  const body = [...column()];
  // Two hands at the belt's height, 0.38 m out to each side.
  for (const side of [-1, 1]) for (let y = 0.95; y <= 1.1; y += 0.01) for (let k = 0; k < 12; k += 1) { const a = (k / 12) * 2 * Math.PI; body.push(side * 0.38 + Math.cos(a) * 0.04, y, Math.sin(a) * 0.04); }
  const g = dutyGear(new Float32Array(body), BONES);
  let wide = 0;
  for (let i = 0; i < g.position.length / 3; i += 1) if (g.aux[i * 2] === GEAR.belt.grey) wide = Math.max(wide, Math.abs(g.position[i * 3]));
  assert.ok(wide < 0.17 + GEAR.belt.clear + GEAR.belt.thick + 0.03, `belt reaches ${wide.toFixed(2)} m out`);
});

test("a body facing the other way gets its gear turned with it", () => {
  const flip = column().map((v, i) => (i % 3 === 2 ? -v : i % 3 === 0 ? -v : v));
  const g = dutyGear(flip, { ...BONES, leftArm: [-0.18, 1.45, 0], rightArm: [0.18, 1.45, 0], toe: [0.1, 0.02, -0.12] });
  const badge = []; for (let i = 0; i < g.position.length / 3; i += 1) if (g.aux[i * 2] > 0) badge.push([g.position[i * 3], g.position[i * 3 + 2]]);
  assert.ok(badge.every(([x, z]) => x < -0.04 && z < -0.1));
});

test("the figures draw the gear on anyone dressed for duty, with the phone's material (no shader of its own)", () => {
  const src = readFileSync(new URL("../docs/city/npc-figures.mjs", import.meta.url), "utf8");
  assert.match(src, /q\.look\?\.duty === "police"/);
  assert.match(src, /material\("phone", u, \{\}\)[\s\S]{0,200}duty-gear/);
  const view = readFileSync(new URL("../docs/city/view.mjs", import.meta.url), "utf8");
  assert.match(view, /duty: o\.duty \|\| null/);
});

test("an officer on a body with no work suit wears the long-trousered suit, never shorts", () => {
  const slots = { female: { top: [{ index: 0, asset: "female_casualsuit01" }, { index: 1, asset: "female_casualsuit02" }], bottom: [{ index: 2, asset: "female_casualsuit01" }, { index: 3, asset: "female_casualsuit02" }, { index: 4, asset: "female_sportsuit01" }],
    hat: [{ index: 5, asset: "baseball_cap" }] } };
  for (let i = 0; i < 20; i += 1) {
    const look = crowdLook(`officer:f${i}`, { top: DUTY.police.top, bottom: DUTY.police.legs, duty: "police", age: 35 }, slots, { female: true });
    assert.equal(look.parts.find((p) => p.slot === "bottom").index, 2);
  }
});
