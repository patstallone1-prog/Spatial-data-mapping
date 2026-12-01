// No kerb level with the street (docs/91): every way the page lays a kerb's edge -- a block's
// pavement and its lip, a corner piece laid on the fallback, a mapped footway's own -- stands at
// least KERB_MIN_REVEAL_M above the road's top beside it. Run on the page's own numbers and its
// own ribbon (module 05), so a change that flattens a kerb (a height of nothing, a band laid at
// the road's own level, a top pulled down to meet the street) fails here.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const dir = new URL("../src/smc/renderer/page/module/", import.meta.url);
const read = (name) => fs.readFileSync(new URL(fs.readdirSync(dir).find((f) => f.startsWith(name)), dir), "utf8");
const M01 = read("01-"), M05 = read("05-"), M09 = read("09-"), M14 = read("14-"), M19 = read("19-");
const KERB_MIN_REVEAL_M = 0.05;
const num = (src, name) => { const m = src.match(new RegExp(`const ${name} = ([^;]+);`)); assert.ok(m, name); return m[1]; };

// The page's own constants: the road's top, the fallback kerb, the most a kerb is drawn, and how
// far a corner laid on the fallback sits under a mapped footway.
const ROAD_TOP_M = Number(num(M14, "ROAD_TOP_M"));
const KERB_RENDER_MAX_M = Number(num(M01, "KERB_RENDER_MAX_M"));
const KERB_FALLBACK = Number(num(M01, "KERB_FALLBACK").replace(/^DATA\.kerb_height_m \|\| /, ""));
const BELOW = Number(num(M14, "KERBSIDE_BELOW_MAPPED_M").match(/: ([\d.]+)$/)[1]);
const renderedKerbHeight = new Function("KERB_FALLBACK", "KERB_RENDER_MAX_M", "KERB_RENDER_UNIFORM",
  `${M01.slice(M01.indexOf("const KERB_RENDER_MIN_M"), M01.indexOf("const root = new THREE.Group();"))}; return renderedKerbHeight;`);

test("every kerb height the page draws stands clear of the road", () => {
  assert.ok(ROAD_TOP_M > 0 && KERB_FALLBACK >= 0.1 && KERB_RENDER_MAX_M >= KERB_FALLBACK);
  for (const uniform of [true, false]) {
    const h = renderedKerbHeight(KERB_FALLBACK, KERB_RENDER_MAX_M, uniform);
    // Ways with no measured kerb, a measured one, a zero (a flush kerb in the data is not drawn
    // flush: a dropped kerb is its own piece, module 19), and an absurd one.
    for (const way of [null, {}, { kerb_m: 0.15 }, { kerb_m: 0 }, { kerb_m: 0.02 }, { kerb_m: 3 }]) {
      const k = h(way);
      assert.ok(k - BELOW >= KERB_MIN_REVEAL_M, `kerb ${k} m for ${JSON.stringify(way)} (uniform ${uniform})`);
      assert.ok(k <= KERB_RENDER_MAX_M);
    }
  }
});

test("the pavement and its lip are laid with their top a kerb's height over the road's top", () => {
  // Where the pavement takes its height: from the kerb (y the band's middle, thickness the kerb).
  assert.match(M09, /y: ROAD_TOP_M \+ kerb \/ 2, thickness: kerb/);
  // The corner laid on the fallback, a hair under a mapped footway.
  assert.match(M09, /y: ROAD_TOP_M \+ KERB_FALLBACK \/ 2 - KERBSIDE_BELOW_MAPPED_M, thickness: KERB_FALLBACK/);
  const kerb = renderedKerbHeight(KERB_FALLBACK, KERB_RENDER_MAX_M, true)(null);
  for (const [y, thickness] of [[ROAD_TOP_M + kerb / 2, kerb], [ROAD_TOP_M + KERB_FALLBACK / 2 - BELOW, KERB_FALLBACK]]) {
    const top = y + thickness / 2;
    assert.ok(top - ROAD_TOP_M >= KERB_MIN_REVEAL_M, `top ${top} over the road ${ROAD_TOP_M}`);
  }
  // And the ribbon puts a kerb's whole running top at that height, its street side going down
  // from it (KERB_PROFILE): nothing of the top is laid at the road's level.
  assert.match(M05, /const top = y \+ thickness \/ 2;/);
  assert.match(M05, /topRow\.push\(\[\s*push\(left\[i\]\[0\] \+ wx \* lIn, left\[i\]\[1\] \+ wz \* lIn, top,/);
});

test("the page measures it on what is drawn: kerbsideKerbReveal", () => {
  assert.match(M19, /function kerbRevealReport\(\{ x = 0, z = 0, r = 200, step = 2, walk_m = 0\.3, road_m = 0\.45, min = 0\.05, most = 80, stations = 600, explain = false \} = \{\}\)/);
  assert.match(M19, /window\.kerbsideKerbReveal = \(o\) => globalThis\.__kerbsideKerbReveals\.map/);
});
