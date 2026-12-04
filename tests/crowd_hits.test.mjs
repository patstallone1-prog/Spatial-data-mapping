// A blow on someone in the crowd, as it is drawn (12-04, the owner: "the arm goes out then they
// react but you dont really see the impact or immediate reaction"). Two causes, held here against
// the clips themselves (docs/city/models/moves): a stumble back played UAL's Hit_Knockback, which
// throws the body to the floor, one time in four; and Kimodo's takes of a blow stand still for a
// tenth to a third of a second before the head moves, so the take is started where it does.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const src = readFileSync(new URL("../docs/city/npc-figures.mjs", import.meta.url), "utf8");
function glb(path) {
  const b = readFileSync(new URL(`../docs/city/models/moves/${path}`, import.meta.url));
  const jl = b.readUInt32LE(12), J = JSON.parse(b.subarray(20, 20 + jl).toString()), bin = 20 + jl + 8;
  const acc = (i) => {
    const a = J.accessors[i], v = J.bufferViews[a.bufferView], n = { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type];
    const o = b.byteOffset + bin + (v.byteOffset || 0) + (a.byteOffset || 0);
    if (a.componentType === 5122) return Float32Array.from(new Int16Array(b.buffer.slice(o, o + a.count * n * 2)), (x) => Math.max(-1, x / 32767));
    return new Float32Array(b.buffer.slice(o, o + a.count * n * 4));
  };
  const track = (clip, bone, path) => {
    const an = J.animations.find((a) => a.name === clip);
    const ch = an?.channels.find((c) => c.target.path === path && J.nodes[c.target.node].name.endsWith(bone));
    return ch ? { t: acc(an.samplers[ch.sampler].input), v: acc(an.samplers[ch.sampler].output) } : null;
  };
  return { track, names: J.animations.map((a) => a.name) };
}
const lowestHips = (G, clip) => { const h = G.track(clip, "Hips", "translation"); let lo = Infinity; for (let i = 0; i < h.t.length; i++) lo = Math.min(lo, h.v[i * 3 + 1]); return lo; };
const headOnset = (G, clip) => {
  const h = G.track(clip, "Head", "rotation"), q = h.v;
  for (let i = 0; i < h.t.length; i++) {
    const deg = (2 * Math.acos(Math.min(1, Math.abs(q[0] * q[i * 4] + q[1] * q[i * 4 + 1] + q[2] * q[i * 4 + 2] + q[3] * q[i * 4 + 3]))) * 180) / Math.PI;
    if (deg >= 6) return h.t[i];
  }
  return null;
};

test("a stumble back is drawn on its feet: Kimodo's takes, never UAL's knock to the floor", () => {
  for (const sex of ["male", "female"]) {
    assert.ok(lowestHips(glb(`${sex}.glb`), "Knockback") < 0.2, "UAL's Hit_Knockback ends on the floor");
    const V = glb(`variants/crowd-${sex}.glb`);
    const takes = V.names.filter((n) => /^Knockback~\d+$/.test(n));
    assert.ok(takes.length >= 1);
    for (const t of takes) assert.ok(lowestHips(V, t) > 0.6, `${sex} ${t} stays standing`);
  }
  assert.match(src, /BASE_NOT_THE_MOVE = \{ Knockback: "HitChest" \}/);
  assert.match(src, /out = out\.filter\(\(c\) => c !== `Move:\$\{move\}`\)/);
});

test("a take of a blow starts where the head first moves", () => {
  const V = glb("variants/crowd-male.glb");
  const late = V.names.filter((n) => /^(HitChest|HitHead|Knockback)~\d+$/.test(n)).filter((n) => (headOnset(V, n) ?? 0) > 0.08);
  assert.ok(late.length > 0, "Kimodo's takes stand still before the blow shows");
  assert.match(src, /if \(hit\) Object\.assign\(table\[job\.name\], \{ lead:/);
  assert.match(src, /ONCE\.test\(want\) \? table\[want\]\?\.lead \|\| 0/);
  assert.match(src, /a\.t = table\[want\]\?\.lead \|\| 0; a\.fade = 0;/);
});

test("hit back is a blow thrown and landed, not a knock the moment yours lands", () => {
  const view = readFileSync(new URL("../docs/city/view.mjs", import.meta.url), "utf8");
  // The one who hits back has a captured cross to throw (the crowd's bake), played once.
  assert.match(src, /export const CROWD_MOVES = \[[^\]]*"PunchCross"/);
  assert.match(src, /const ONCE_MOVES = new Set\(\[[^\]]*"PunchCross"/);
  // Your punch landing no longer knocks you back where they will hit back: it is scheduled.
  assert.match(view, /if \(coming\) reacting\.get\(q\.id\)\.counter = \{/);
  assert.match(view, /else if \(r\.response === "hit back"\) \{ knockBack\(dx, dz, 1\.5\); send\("hit_back", \{ npc: q\.id \}\); \}/);
  // Thrown in reach, after their stumble, and landed at the cross's reach time.
  assert.match(view, /if \(!C\.thrown && !going && steady && L - re\.off <= COUNTER\.reach_m \+ 0\.15\) C\.thrown = now;/);
  assert.match(view, /if \(now - C\.thrown >= C\.at_s \* 1000\) \{ C\.landed = true; counterLands\(/);
  const cross = glb("male.glb").track("PunchCross", "RightHand", "rotation");
  assert.ok(cross && cross.t[cross.t.length - 1] > 0.29, "the cross is in the crowd's moves");
});
