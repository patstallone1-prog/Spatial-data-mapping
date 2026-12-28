// The cracks in the sidewalks' squares: the page's shader (module 02 concreteCracks) and Unreal's
// copy of it (tools/unreal/ground_setup.py CRACK_HLSL) are one text, and the uvs Unreal cuts the
// squares from keep a point to the millimetre in Nanite's 14 bits.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { placeIn } from "../tools/unreal/pavement_squares.mjs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const M02 = read("src/smc/renderer/page/module/02-reconstructed-world-objects.js"), GROUND = read("tools/unreal/ground_setup.py");
const NS = Function("NEAR_SURFACE", `${M02.slice(M02.indexOf("NEAR_SURFACE.concreteWeather ||="), M02.indexOf("//: The weather's layers for a scored kind"))}\nreturn NEAR_SURFACE;`)({});
const inHlsl = (glsl) => glsl.replace(/\bvec([234])\b/g, "float$1").replace(/\bmix\b/g, "lerp").replace(/\bfract\b/g, "frac").replace(/\bmod\(/g, "fmod(");

test("Unreal's cracks are the page's, word for word", () => {
  const theirs = GROUND.slice(GROUND.indexOf("struct FKbCracks {") + 18, GROUND.indexOf("} ck;"));
  assert.equal(theirs.trim(), inHlsl(NS.concreteCracks).trim());
  // What HLSL has no word for, or keeps for itself.
  assert.doesNotMatch(NS.concreteCracks, /\bvec[234]\([\d.]+\)|\bmat[234]\b|\b(line|point|triangle|sample|half)\b(?! follows)(?=\s*[=,;)])/);
  assert.match(GROUND, /ck\.kbCracks\(Id, Fr \* M, P, PxG, M, Hurt\)/);
  const X = NS.concreteWeather.crack;
  assert.ok(GROUND.includes(`C *= (1.0 - ${X.dark} * Crack.x) * (1.0 - ${X.stain} * Crack.y);`));
});

test("a few squares are cracked, more where the concrete is old, never most of them", () => {
  // The number a side has, as the shader has it.
  const fr = (v) => v - Math.floor(v);
  const H = (x, y) => { let a = fr(x * 0.1031), b = fr(y * 0.1030), c = fr(x * 0.0973); const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33); a += d; b += d; c += d; return fr((a + b) * c); };
  const X = NS.concreteWeather.crack;
  const share = (hurt) => {
    const p = X.share[0] + (X.share[1] - X.share[0]) * hurt; let cracked = 0; const kinds = new Set();
    for (let i = 0; i < 100; i += 1) for (let j = 0; j < 100; j += 1) {
      const on = [H(i, j + 1031), H(i + 1, j + 1031), H(i + 1031, j), H(i + 1031, j + 1)].map((h) => h >= 1 - p);
      if (on.some(Boolean)) { cracked += 1; kinds.add(on.map(Number).join("")); }
    }
    return [cracked / 1e4, kinds.size];
  };
  const [sound] = share(0), [worn, kinds] = share(1);
  assert.ok(sound > 0.02 && sound < 0.09, `sound ${sound}`);
  assert.ok(worn > 0.35 && worn < 0.6, `worn ${worn}`);
  assert.ok(kinds >= 10, `${kinds} different sets of sides`);
});

test("the squares' uvs stay small enough for Nanite, and say the same square", () => {
  const src = read("tools/unreal/export_tiles.mjs"), from = src.indexOf("function squaresUv(g"), to = src.indexOf("//: A pavement's geometry cut by its squares' frames");
  const attribute = (array) => ({ array, count: array.length / 3, getX: (i) => array[i * 3], getZ: (i) => array[i * 3 + 2] });
  const run = Function("THREE_REAL", "SQUARES_BLOCK", "SQUARES_WRAP", "placeIn", `${src.slice(from, to)}\nreturn squaresUv;`)({ BufferAttribute: class { constructor(a) { this.array = a; } } }, 32, 1024, placeIn);
  const slab = 0.9144, at = [[-1500.3, 0, 812.4], [-1498.1, 0, 812.9], [-1500.0, 0, 815.2], [-29.4, 0, -0.2], [-29.1, 0, 0.3], [-29.2, 0, 1.1]];
  const out = {};
  run({ getAttribute: () => attribute(Float32Array.from(at.flat())), setAttribute: (n, a) => { out[n] = a.array; } }, { slab_m: slab });
  const nanite = (v) => { if (!v) return 0; const step = 2 ** (Math.floor(Math.log2(Math.abs(v))) - 14); return Math.round(v / step) * step; };
  at.forEach(([x, , z], i) => {
    [[x, 0], [z, 1]].forEach(([w, c]) => {
      assert.ok(Math.abs(out.uv[i * 2 + c]) < 64 && Number.isInteger(out.uv1[i * 2 + c]) && out.uv1[i * 2 + c] >= 0 && out.uv1[i * 2 + c] < 32);
      const got = nanite(out.uv[i * 2 + c]) + out.uv1[i * 2 + c] * 32, want = w / slab;
      const off = ((got - want + 512) % 1024 + 1024) % 1024 - 512;
      assert.ok(Math.abs(off * slab) < 0.003, `${off * slab} m out`);
    });
  });
  assert.match(GROUND, /UV \+ round\(Block\) \* 32\.0/);
  assert.match(src, /NEAR_FIELDS = \[[^\]]*"scored"\]/);
});
