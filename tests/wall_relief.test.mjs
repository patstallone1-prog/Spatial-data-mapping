// Wall relief (docs/105): the patterns (docs/wall-relief.mjs) and the page's shader for them
// (module 02 WALL_RELIEF_SHADER), checked without a browser.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { MAX_SLOPE, PATTERNS, bake, heightAt, sunlit, trace } from "../docs/wall-relief.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MODULE = fs.readFileSync(path.join(ROOT, "src/smc/renderer/page/module/02-reconstructed-world-objects.js"), "utf8");
const SHADER = new Function(`${MODULE.slice(MODULE.indexOf("// wall-relief-shader-begin"), MODULE.indexOf("// wall-relief-shader-end"))}\nreturn WALL_RELIEF_SHADER;`)();
const IDS = Object.keys(PATTERNS);

test("every pattern is a picture of heights, facings and shades within range", () => {
  assert.ok(IDS.length >= 12, "a few patterns a material");
  for (const id of IDS) {
    const b = bake(id);
    assert.equal(b.data.length, b.size * b.size * 4, id);
    assert.ok(b.depth_m > 0.001 && b.depth_m <= 0.04, `${id}: a depth a wall's surface has`);
    assert.ok(b.tile_m[0] >= 1 && b.tile_m[1] >= 0.8, `${id}: a repeat wider than the eye catches at once`);
    let lo = 255, hi = 0;
    for (let i = 2; i < b.data.length; i += 4) { lo = Math.min(lo, b.data[i]); hi = Math.max(hi, b.data[i]); }
    assert.ok(hi - lo > 80, `${id}: uses the depth it claims (${lo}..${hi})`);
    assert.ok(b.mean > 0.2 && b.mean < 0.95, `${id}: mean height ${b.mean}`);
  }
});

test("a pattern is the same picture every time it is worked out", () => {
  for (const id of ["brick-running", "shingle", "stone-rubble"]) {
    const a = bake(id), again = PATTERNS[id];
    for (const [u, v] of [[0.13, 0.71], [0.5, 0.5], [0.98, 0.02]]) {
      assert.deepEqual(again.at(u, v), again.at(u, v), id);
      assert.ok(Math.abs(heightAt(a, u, v) - again.at(u, v)[0]) < 0.35, `${id}: the picture is the pattern`);
    }
  }
});

test("patterns repeat without a seam", () => {
  for (const id of IDS) {
    const p = PATTERNS[id], n = 400, e = 0.2 / p.size;
    // The mean step across a line of the pattern: the repeat's own edge against every line inside.
    const step = (axis, at) => {
      let sum = 0;
      for (let i = 0; i < n; i += 1) {
        const t = (i + 0.37) / n, lo = at - e < 0 ? at - e + 1 : at - e;
        sum += Math.abs((axis ? p.at(t, at + e)[0] : p.at(at + e, t)[0]) - (axis ? p.at(t, lo)[0] : p.at(lo, t)[0]));
      }
      return sum / n;
    };
    for (const axis of [0, 1]) {
      let inside = 0;
      for (let k = 1; k < 96; k += 1) inside = Math.max(inside, step(axis, k / 96));
      for (const n of [5, 6, 7]) inside = Math.max(inside, step(axis, 1 / n));   // (the edges of boards and courses that do not fall on a 96th)
      // No bigger than the steps the pattern has anywhere (a board's edge is a step wherever it falls).
      assert.ok(step(axis, 0) <= inside + 0.03, `${id} axis ${axis}: seam ${step(axis, 0).toFixed(3)} against ${inside.toFixed(3)} inside`);
    }
  }
});

test("the facing recorded at each point is the slope of the heights there", () => {
  for (const id of ["brick-running", "stucco-sand", "stone-ashlar", "lap-narrow"]) {
    const b = bake(id), n = b.size;
    let agree = 0, counted = 0;
    for (let k = 0; k < 4000; k += 1) {
      const x = (k * 7919) % n, y = (k * 104729) % n, i = (y * n + x) * 4;
      const nx = b.data[i] / 255 * 2 - 1, ny = b.data[i + 1] / 255 * 2 - 1;
      assert.ok(nx * nx + ny * ny <= 1.01, `${id}: a unit normal's lean`);
      assert.ok(Math.hypot(nx, ny) <= MAX_SLOPE / Math.hypot(MAX_SLOPE, 1) * Math.SQRT2 + 0.02);
      const hx = b.data[(y * n + (x + 1) % n) * 4 + 2] - b.data[(y * n + (x + n - 1) % n) * 4 + 2];
      if (Math.abs(hx) < 12) continue;
      counted += 1;
      // Rising to the right, the surface faces left.
      if (Math.sign(nx) === -Math.sign(hx)) agree += 1;
    }
    assert.ok(counted > 10 && agree / counted > 0.97, `${id}: ${agree}/${counted}`);
  }
});

test("seen at a slant, a brick hides the joint behind it; seen square on, nothing moves", () => {
  const b = bake("brick-running");
  // Along a line through the middle of a course: only the upright joints between bricks cross it.
  const course = b.tile_m[1] / 18;
  const share = (view) => {
    let joint = 0;
    for (let i = 0; i < 1200; i += 1) if (trace(b, (i + 0.5) / 1200 * b.tile_m[0], course * 4.5, view, 16).depth > 0.72) joint += 1;
    return joint / 1200;
  };
  const square = trace(b, 0.31, 0.47, [0, 0, 1]);
  assert.ok(Math.abs(square.u - 0.31) < 1e-9 && Math.abs(square.v - 0.47) < 1e-9, "square on: the point itself");
  const faceOn = share([0, 0, 1]), slant = share([0.94, 0, 0.342]), other = share([-0.94, 0, 0.342]);
  assert.ok(faceOn > 0.03 && faceOn < 0.07, `face on the joints show, a twentieth of the line (${faceOn})`);
  assert.ok(slant < faceOn * 0.2 && other < faceOn * 0.2, `at 70 degrees the bricks hide them: ${slant}, ${other} against ${faceOn}`);
  // The surface found is never in front of the wall's plane nor behind the pattern's floor.
  for (const view of [[0.5, 0.5, 0.707], [-0.9, 0.2, 0.38]]) {
    const hit = trace(b, 0.2, 0.9, view);
    assert.ok(hit.depth >= 0 && hit.depth <= 1.0001);
  }
});

test("the sun reaches a brick's face and not the joint under the brick above", () => {
  const b = bake("brick-running"), sun = [0.2, 0.8, 0.565];   // high, from the front
  let faces = 0, facesLit = 0, joints = 0, jointsShaded = 0;
  for (let i = 0; i < 80; i += 1) for (let j = 0; j < 80; j += 1) {
    const u = (i + 0.5) / 80 * b.tile_m[0], v = (j + 0.5) / 80 * b.tile_m[1];
    const depth = 1 - heightAt(b, u / b.tile_m[0], v / b.tile_m[1]), lit = sunlit(b, u, v, depth, sun);
    if (depth < 0.25) { faces += 1; if (lit > 0.9) facesLit += 1; }
    if (depth > 0.7) { joints += 1; if (lit < 0.5) jointsShaded += 1; }
  }
  assert.ok(facesLit / faces > 0.9, `faces lit ${facesLit}/${faces}`);
  assert.ok(jointsShaded / joints > 0.12 && jointsShaded / joints < 0.6, `joints shaded ${jointsShaded}/${joints}`);
  // A sun behind the wall shades nothing here: the wall is already unlit.
  assert.equal(sunlit(b, 0.1, 0.1, 0.9, [0, 0.5, -0.8]), 1);
});

test("a clapboard's edge shades the board below it", () => {
  const b = bake("lap-narrow"), sun = [0, 0.8, 0.6];
  // Just under a board's lower edge (the top of the board below): shaded. Mid-board: lit.
  const board = b.tile_m[1] / 8, u = 0.77;
  const under = (row) => row * board - 0.004, mid = (row) => row * board + board * 0.45;
  let shaded = 0, lit = 0;
  for (let row = 1; row < 8; row += 1) {
    const d1 = 1 - heightAt(b, u / b.tile_m[0], under(row) / b.tile_m[1]), d2 = 1 - heightAt(b, u / b.tile_m[0], mid(row) / b.tile_m[1]);
    if (sunlit(b, u, under(row), d1, sun) < 0.6) shaded += 1;
    if (sunlit(b, u, mid(row), d2, sun) > 0.8) lit += 1;
  }
  assert.ok(shaded >= 6 && lit >= 6, `shaded under ${shaded}/7, lit mid-board ${lit}/7`);
});

test("every cladding has its few patterns, and the choice is the wall picture's own variant", () => {
  const claddings = [
    { name: "stucco" }, { name: "painted" }, { name: "wood" }, { name: "concrete" }, { name: "brick" }, { name: "stone" },
    ...Object.keys(SHADER.classes).map((photoLabel) => ({ name: "stucco", photoLabel })),
  ];
  for (const material of claddings) {
    const seen = new Set();
    for (let variant = 0; variant < 5; variant += 1) {
      const spec = SHADER.patternFor(material, variant);
      assert.ok(spec && (PATTERNS[spec.pattern] || SHADER.photos[spec.pattern]), `${material.photoLabel || material.name} ${variant}: ${spec?.pattern}`);
      assert.equal(Boolean(spec.photo), Boolean(SHADER.photos[spec.pattern]));
      assert.deepEqual(spec, SHADER.patternFor(material, variant), "the same wall, the same pattern");
      for (const k of ["shade", "normal", "ao", "mortar"]) assert.ok(spec[k] >= 0 && spec[k] <= 1.2);
      seen.add(spec.pattern);
    }
    assert.ok(seen.size >= 1 && seen.size <= 5, "a few patterns, not one a wall");
  }
  assert.equal(SHADER.patternFor({ name: "glass" }, 0), null);
  assert.equal(SHADER.patternFor({ name: "metal" }, 2).pattern, "metal-panel");
  assert.ok(SHADER.coursed("brick-common") && !SHADER.coursed("stucco-sand"));
  // Every scanned wall is some cladding's; the worked-out patterns that are laid exist.
  const used = new Set(Object.values(SHADER.classes).flatMap(([list]) => list).concat(["ph-roof-clay", "ph-roof-slate", "lap-narrow", "shingle"]));
  for (const id of Object.keys(SHADER.photos)) assert.ok(used.has(id), `${id} is laid on something`);
  for (const id of used) assert.ok(PATTERNS[id] || SHADER.photos[id], id);
});

test("the scanned walls are Poly Haven's, where the page reads them, with the numbers the tool wrote", () => {
  const sources = JSON.parse(fs.readFileSync(path.join(ROOT, "docs/textures/relief/sources.json"), "utf8")).reliefs;
  assert.deepEqual(Object.keys(sources).sort(), Object.keys(SHADER.photos).sort());
  assert.ok(Object.keys(sources).length >= 10, "brick, stone, stucco, concrete and roofs, two or three of each");
  for (const [id, row] of Object.entries(sources)) {
    const p = SHADER.photos[id];
    assert.equal(row.license, "CC0-1.0"); assert.equal(row.source, "Poly Haven"); assert.ok(Object.keys(row.authors).length, id);
    assert.equal(p.source, `polyhaven:${row.asset}`);
    assert.deepEqual(p.tile_m, row.tile_m); assert.equal(p.depth_m, row.depth_m); assert.deepEqual(p.mean, row.mean);
    assert.equal(p.mean_height, row.mean_height); assert.equal(p.shade, row.laid.shade); assert.equal(p.ao, row.laid.ao);
    assert.ok(row.depth_m >= 0.003 && row.depth_m <= 0.04 && row.tile_m[0] >= 1);
    // A painted or rendered wall's picture is grey (its colour is the building's); brick and stone keep theirs.
    const [r, g, b] = row.mean;
    if (row.for.includes("brick") || row.for.includes("stone") || row.for.includes("hero:rooftile")) assert.ok(r - b > 0.02, id); else assert.ok(Math.max(r, g, b) - Math.min(r, g, b) < 0.01, id);
    for (const file of [`${id}-nh.jpg`, `${id}-color.jpg`]) {
      const bytes = fs.readFileSync(path.join(ROOT, "docs/textures/relief", file));
      assert.ok(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes.length > (file.endsWith("nh.jpg") ? 50_000 : 15_000) && bytes.length < 1_200_000, `${file}: ${bytes.length}`);
    }
  }
  // The shader reads height from blue in both kinds of picture, and a scanned wall's colour from its own.
  assert.match(MODULE, /textureGrad\(kbWrMap, kbWrUv, kbWrGx, kbWrGy\)\.b/);
  assert.match(MODULE, /kbWrM\.y > 0\.5 \? clamp\(textureGrad\(kbWrCol, kbWrUv, kbWrGx, kbWrGy\)\.rgb \/ kbWrCm/);
  assert.match(MODULE, /of\(this\)\?\.photo \? null : N\?\.kindOf\(this\)/, "no near photograph over a scanned wall");
});

test("poles are steel laid by the world's three planes, in concrete footings", () => {
  const m21 = fs.readFileSync(path.join(ROOT, "src/smc/renderer/page/module/21-the-electrical-network-poles-towers.js"), "utf8");
  assert.ok((m21.match(/poleMetal\(new THREE\.MeshStandardMaterial/g) || []).length >= 6, "street lights, trolley poles, masts, towers, meters, small cells");
  assert.match(m21, /nearSurface: "metal"/);
  assert.match(m21, /m\.userData\.nearSurface = "concrete"/);
  assert.match(m21, /poleFootings\(shafts\.map/);
  assert.match(MODULE, /metal: \{ tile_m: 1\.2, mean: \[0\.23, 0\.23, 0\.23\], relief: 0\.5, detail: 0\.6, source: "polyhaven:blue_metal_plate" \},/);
  for (const file of ["metal-color.jpg", "metal-normal.jpg"]) assert.ok(fs.existsSync(path.join(ROOT, "docs/textures/near", file)));
});

function fakeShader(near) {
  const vs = "#include <common>\nvoid main() {\n#include <beginnormal_vertex>\n#include <project_vertex>\n}";
  let fs = "#include <common>\nvoid main() {\n#include <map_fragment>\n#include <color_fragment>\n#include <normal_fragment_maps>\n getDirectionalLightInfo( directionalLight, directLight );\n directLight.color *= kbLit;\n}";
  if (near) fs = fs.replace("#include <common>", "#include <common>\nvarying vec3 kbNsW; varying vec3 kbNsN;")
    .replace("#include <color_fragment>", "#include <color_fragment>\nkbNsAt = kbNsUv(kbNsW, KB_NS_N, kbNsT, kbNsB) * kbNsTile.x;")
    .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nvec3 kbNsWN = KB_NS_N;");
  return { uniforms: {}, vertexShader: vs, fragmentShader: fs };
}

test("the shader goes into a wall's program once, with the near photograph or without", () => {
  const plain = fakeShader(false);
  assert.equal(SHADER.patch(plain), true);
  assert.match(plain.vertexShader, /varying vec3 kbWrW; varying vec3 kbWrNv;/);
  assert.match(plain.vertexShader, /kbWrW = \(modelMatrix \* kbWrP\)\.xyz/);
  for (const token of ["textureGrad(kbWrMap", "textureGrad(kbWrCol", "kbWrShift", "kbWrBent", "directLight.color *= kbLit * kbWrSun;", "sampledDiffuseColor.a"]) assert.ok(plain.fragmentShader.includes(token), token);
  // The walk runs before the facing is used, and both after three.js's own chunks.
  assert.ok(plain.fragmentShader.indexOf("#include <color_fragment>") < plain.fragmentShader.indexOf("kbWrF = kbWrOn.x"));
  assert.ok(plain.fragmentShader.indexOf("kbWrF = kbWrOn.x") < plain.fragmentShader.indexOf("#include <normal_fragment_maps>"));
  // No triangles: nothing is moved in the vertex stage and depth is never written.
  assert.ok(!plain.fragmentShader.includes("gl_FragDepth") && !/transformed\s*[+\-*]?=/.test(plain.vertexShader));
  plain.uniforms.kbWrMap = {};
  const before = plain.fragmentShader;
  assert.equal(SHADER.patch(plain), false);
  assert.equal(plain.fragmentShader, before);

  const near = fakeShader(true);
  assert.equal(SHADER.patch(near), true);
  assert.ok(!near.vertexShader.includes("kbWrW"), "the near photograph's own varyings serve");
  assert.match(near.fragmentShader, /#define kbWrW kbNsW/);
  assert.ok(near.fragmentShader.includes("kbNsUv(kbNsW + kbWrShift, KB_NS_N, kbNsT, kbNsB)"), "the photograph moves with the surface");
  assert.ok(near.fragmentShader.includes("vec3 kbNsWN = kbWrF > 0.0 ? kbWrBent : KB_NS_N;"));
  // The walk comes before the photograph is looked up.
  assert.ok(near.fragmentShader.indexOf("kbWrShift = kbWrT") < near.fragmentShader.indexOf("kbNsUv(kbNsW + kbWrShift"));
  // A material three.js cannot light this way is left alone.
  assert.equal(SHADER.patch({ uniforms: {}, vertexShader: "void main(){}", fragmentShader: "void main(){}" }), false);
});

test("the page lays relief on walls only where it may", () => {
  assert.match(MODULE, /enabled: typeof HEADSET === "undefined" \|\| !HEADSET/, "not on the headset");
  assert.match(MODULE, /ranges: \{ low: null, medium: \[0, 0, \d+\]/, "none at Low; no walk at Medium");
  assert.match(MODULE, /globalThis\.__kerbsideWallRelief\?\.patch\(shader, this\)/);
  assert.match(MODULE, /const relief = globalThis\.__kerbsideWallRelief\?\.of\(this\) \? "\|relief" : ""/, "one program family, kept apart from the plain wall's");
  const m07 = fs.readFileSync(path.join(ROOT, "src/smc/renderer/page/module/07-materials.js"), "utf8");
  assert.match(m07, /WALL_RELIEF\.mark\(texture, wallReliefFor\(material, variant\)\)/);
  assert.match(m07, /WALL_RELIEF\.mark\(flat, flatRelief\)/);
});

test("grain and slow breakup (docs/122 section 2.1, 2.2): numbers on a pattern's uniform, never a program", () => {
  const wood = (label, v = 0) => SHADER.patternFor({ name: "wood", photoLabel: label }, v);
  // Bare wood shows its grain, paint fills most of it, a scan has its own; stucco and brick none.
  assert.equal(wood("wood_shingle").grain, 1); assert.equal(wood("wood_shingle").up, 1);
  assert.equal(wood("board_and_batten").up, 1);
  assert.ok(wood("wood_siding", 1).grain > 0 && wood("wood_siding", 1).grain < 0.5 && wood("wood_siding", 1).up === 0, "painted lap: faint, along the boards");
  assert.ok(SHADER.patternFor({ name: "stucco", photoLabel: "stucco_render" }, 0).photo, "a scanned wall has its own fine grain");
  assert.equal(wood("vinyl_siding").grain, 0);
  assert.equal(SHADER.patternFor({ name: "stucco" }, 0).grain, 0);
  // Brick and stone already differ piece by piece: half the breakup of a painted wall.
  assert.equal(SHADER.patternFor({ name: "stucco" }, 4).breakup, 1);
  assert.equal(SHADER.patternFor({ name: "brick" }, 2).breakup, 0.5);
  // In the shader: read from one uniform; the breakup at most 3 % either way about the colour
  // (its noise is centred: "- 0.5"); the grain gone past the walk's reach and where a pixel is
  // wider than the grain.
  const shader = { uniforms: {}, vertexShader: "#include <common>\n#include <project_vertex>", fragmentShader: "#include <common>\n#include <color_fragment>\n#include <normal_fragment_maps>" };
  assert.equal(SHADER.patch(shader), true);
  const fs = shader.fragmentShader;
  assert.match(fs, /uniform vec4 kbWrG;/);
  assert.match(fs, /- 0\.5\) \* 0\.06 \* kbWrG\.z;/);
  assert.match(fs, /kbWrG\.x \* \(1\.0 - smoothstep\(9\.0, 20\.0, kbWrDist\)\) \* \(1\.0 - smoothstep\(0\.003, 0\.011, kbWrPx\)\)/);
  assert.doesNotMatch(fs, /sampler2D kbWrGrain/, "no picture is added");
  // One uniform a setting (WALL_RELIEF.grainOn), and nothing in the program's key.
  assert.match(MODULE, /shader\.uniforms\.kbWrG = WALL_RELIEF\.grainOn\(spec\);/);
  assert.match(MODULE, /const key = `\$\{g\}\|\$\{spec\.up \|\| 0\}\|\$\{b\}\|\$\{spec\.roof \|\| 0\}`, held = WALL_RELIEF\.grained \|\|= new Map\(\);/);
});

test("planks of two designs, and both are painted down into their gaps (docs/183)", () => {
  const list = SHADER.classes.wood_siding[0];
  assert.ok(list.includes("plank-bevel") && list.includes("plank-square"), "sloped edges with a wider gap; square edges, close");
  for (let v = 0; v < 5; v += 1) assert.equal(SHADER.patternFor({ name: "wood", photoLabel: "wood_siding" }, v).mortar, 0, "no grey joint: a gap is the wall's own paint, in shade");
  // Across a board's edge: how far it is from the face to the gap's floor (mm), and how wide the gap's floor is.
  const edge = (id) => {
    const p = PATTERNS[id], H = p.tile_m[1] * 1000, n = Math.round(H * 4);
    let slope = 0, floor = 0, gaps = 0, before = 1;
    for (let i = 0; i < n; i += 1) {
      const h = p.at(0.31, (i + 0.5) / n)[0];
      if (h < 0.12) { floor += 0.25; if (before >= 0.12) gaps += 1; } else if (h < 0.8) slope += 0.25;
      before = h;
    }
    return { slope: slope / gaps, floor: floor / gaps, gaps };
  };
  const bevel = edge("plank-bevel"), square = edge("plank-square");
  assert.ok(bevel.gaps >= 4 && square.gaps >= 4, JSON.stringify({ bevel, square }));
  assert.ok(bevel.slope > square.slope * 2.5, `a diagonal into the gap against a drop: ${bevel.slope} mm, ${square.slope} mm`);
  assert.ok(bevel.floor + bevel.slope > square.floor + square.slope, "and the wider gap of the two");
});

test("each cladding takes light and weather its own way", () => {
  const f = SHADER.finishes;
  for (const [id, x] of Object.entries(f)) {
    assert.ok(x.rough >= 0.06 && x.rough <= 1 && x.wear >= 0 && x.wear < 0.06 && x.grime < 0.3, id);
    assert.equal(x.bare.length, 3);
  }
  // Glaze, then sheet metal, then enamel on wood, then masonry; only what is painted loses paint.
  assert.ok(f.ceramic_tile.rough < f.metal_panel.rough && f.metal_panel.rough < f.wood_siding.rough && f.wood_siding.rough < f.brick.rough);
  for (const id of ["wood_siding", "board_and_batten", "painted_brick", "stucco_render", "concrete"]) assert.ok(f[id].wear > 0, id);
  // A plain smooth wall has only its paint to show: a roller's bumps, more than on wood; brick, stone and glaze none.
  for (const id of ["concrete", "stucco_render"]) assert.ok(f[id].bump >= 0.6 && f[id].grime >= 0.18, id);
  for (const id of ["brick", "stone", "ceramic_tile", "vinyl_siding", "wood_shingle"]) assert.ok(!f[id].bump, id);
  assert.match(MODULE, /uniform float kbWrBump;/); assert.match(MODULE, /shader\.uniforms\.kbWrBump = finish\.bump;/);
  for (const id of ["brick", "stone", "ceramic_tile", "vinyl_siding", "wood_shingle"]) assert.equal(f[id].wear, 0, id);
  for (const label of Object.keys(SHADER.classes)) assert.equal(SHADER.patternFor({ name: "x", photoLabel: label }, 0).finish, f[label], label);
});

test("a pitched roof stands in its own courses; a flat one keeps its picture", () => {
  for (const surface of ["shingle", "tile", "metal"]) for (let v = 0; v < 3; v += 1) {
    const spec = SHADER.roofFor(surface, v);
    assert.equal(spec.roof, 1); assert.ok(PATTERNS[spec.pattern] || SHADER.photos[spec.pattern], spec.pattern); assert.ok(spec.finish);
  }
  assert.ok([0, 1, 2].some((v) => SHADER.roofFor("shingle", v).pattern === "shake"), "some shingle roofs are split wood");
  for (const surface of ["tar", "membrane", "gravel", "concrete"]) assert.equal(SHADER.roofFor(surface, 0), null);
  const m12 = fs.readFileSync(path.join(ROOT, "src/smc/renderer/page/module/12-what-a-roof-is-made.js"), "utf8");
  assert.match(m12, /WALL_RELIEF\.mark\(texture, WALL_RELIEF\.roofFor\(surface,/);
});

test("the weather is one picture for every wall, and what is baked is let go once it is on the card", () => {
  const sources = JSON.parse(fs.readFileSync(path.join(ROOT, "docs/textures/walls/sources.json"), "utf8"));
  assert.ok(JSON.stringify(sources).includes("CC0"));
  assert.ok(fs.statSync(path.join(ROOT, "docs/textures/walls/weather.jpg")).size < 700_000);
  assert.match(MODULE, /WALL_RELIEF\.lib\.forget\?\.\(id\)/);
  const m00 = fs.readFileSync(path.join(ROOT, "src/smc/renderer/page/module/00-boot.js"), "utf8");
  assert.match(m00, /webglcontextrestored[\s\S]{0,240}__kerbsideWallRelief\?\.restore/);
});

test("Unreal's table of what each pattern is made of is the page's (node tools/unreal/skin_table.mjs)", async () => {
  const { table } = await import("../tools/unreal/skin_table.mjs");
  const kept = JSON.parse((await import("node:fs")).readFileSync(new URL("../tools/unreal/skin_table.json", import.meta.url), "utf8"));
  assert.deepEqual({ specs: kept.specs, of: kept.of }, JSON.parse(JSON.stringify(table())));
});
