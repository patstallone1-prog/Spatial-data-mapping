// The owner's sidewalk (tools/dev/sidewalk_tuner, 2026-12-28): one set of numbers in the page (module 02
// walkLook) and in Unreal (ground_setup.py SQUARES_HLSL), and only the squares take it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const M02 = read("src/smc/renderer/page/module/02-reconstructed-world-objects.js"), GROUND = read("tools/unreal/ground_setup.py");
const from = M02.indexOf("NEAR_SURFACE.walkSquares ||="), to = M02.indexOf("//: The way the squares run over the ground");
const NS = Function("NEAR_SURFACE", `${M02.slice(from, to)}\n${M02.slice(M02.indexOf("NEAR_SURFACE.concreteWeather ||="), M02.indexOf("NEAR_SURFACE.scoredNormal ||="))}\nreturn NEAR_SURFACE;`)({});
const S = NS.walkLook.squares, W = NS.walkLook.weather, has = (text) => assert.ok(GROUND.includes(text), text);

test("Unreal's squares have the page's numbers", () => {
  const v3 = (a) => `float3(${a.map((x) => (Number.isInteger(x) ? x.toFixed(1) : x)).join(", ")})`;
  has(`lerp(lerp(${S.grey.lo}, ${S.grey.hi}, T), lerp(${S.buff.lo}, ${S.buff.hi}, T), Buff)`);
  has(`lerp(${v3(S.grey.tint)}, ${v3(S.buff.tint)}, Buff)`);
  has(`step(${S.grey.share}, lerp(H4, Kin, ${+(S.kin * 0.6).toFixed(4)}))`);
  has(`(H5 - 0.5) * ${2 * S.warm};`);
  has(`2.2) * ${+(0.74 * S.level).toFixed(4)};`);
  has(`(${S.joint} + 0.14 * (D.x`);
  has(`(PxG + ${S.soft_m})`);
  has(`* 1.3 + ${W.age}), Old`);
  has(`wx.F(P * ${W.blotch_per_m[0]}) * 0.55 + wx.N(P * ${W.blotch_per_m[1]} + 31.7)`);
  has(`min(${W.blotch} * Blotch + ${W.spill} * Spill + ${W.joint_dirt} * Joint + ${W.grime[1]} * Grime, ${W.dirt_most})`);
  has(`lerp(${W.tone[0]}, ${W.tone[1]}, smoothstep`);
  has(`${W.grey_old} * Old);`);
  has(`${v3(W.spill_tint)}, Spill)`);
  has(`(1.0 + ${W.square * 2} * (wx.H(Id + 63.1) - 0.5))`);
  for (const spot of [W.spot, W.speck]) has(`${spot.r_m.join(", ")}, lerp(${spot.share.join(", ")}, Age), px)`);
  has(`C *= 1.0 + ${W.sand_grain} * (wx.H(floor(P * 260.0))`);
  has(`.xxx, C, ${W.colour});`);
  const kind = M02.match(/ sidewalk: \{ tile_m: ([\d.]+), .*? relief: ([\d.]+), detail: ([\d.]+)/);
  has(`SQUARES_NEAR = ("concrete", ${kind[1]}, (0.566, 0.532, 0.451), ${kind[3]}, ${kind[2]})`);
});

test("the kerbs, islands, aprons and the gutter strip keep theirs", () => {
  for (const mode of ["lip", "median", "gutter"]) {
    const text = NS.scoredColor(mode);
    assert.doesNotMatch(text, /0\.8972|0\.3400|0\.7325|0\.0390/);
    assert.match(text, /0\.62(00)?\)/);
  }
  const walk = NS.scoredColor("walk");
  assert.match(walk, /mix\(0\.3400, -0\.1500, kbSwPlain\)/);
  assert.match(walk, /mix\(0\.9200, 1\.0, kbSwPlain\)/);
  assert.doesNotMatch(walk, /undefined|NaN/);
});
