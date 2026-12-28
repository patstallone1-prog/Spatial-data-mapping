// The near finish (module 02 NEAR_SURFACE: the photographed asphalt and concrete, and on the
// walks San Francisco's broomed, scored squares) is on all the ground you can see, from every
// camera the City allows, out to the City's far plane: with the horizon in view the fade lies
// past the haze, so there is no ring on the ground to see. And it is on every kind of paved
// ground the page draws near you.
//
// The ring had been 32 m full and gone by 58 m from the camera whatever the camera did: from the
// City's own camera (45 m back) the walk round you was half faded, and pulled out to 72 m none of
// it had the finish; then the fade was put at the ground seen ten degrees down, which pulled out
// showed as a circle round you (2026-11-21).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";

const MOD = (n) => readFileSync(new URL(`../src/smc/renderer/page/module/${n}`, import.meta.url), "utf8");
const M02 = MOD("02-reconstructed-world-objects.js"), M04 = MOD("04-the-bay-s-bridges-built.js"), M05 = MOD("05-near-the-walker-whole-blocks.js");
const M07 = MOD("07-materials.js"), M09 = MOD("09-where-openstreetmap-says-there-is.js"), M21 = MOD("21-the-electrical-network-poles-towers.js");
const M22 = MOD("22-explore-the-view-without-the.js"), M27 = MOD("27-detail-by-zoom-the-city.js");
const num = (src, name) => { const m = new RegExp(`const ${name} = ([0-9.]+)`).exec(src); assert.ok(m, name); return Number(m[1]); };

// NEAR_SURFACE as the page makes it: its object and its reach, run here on three.js itself.
function nearSurface() {
  const from = M02.indexOf("const NEAR_SURFACE = globalThis.__kerbsideNearSurface ||= {");
  const to = M02.indexOf("NEAR_SURFACE.mark ||=");
  const src = M02.slice(from, to).replace("const NEAR_SURFACE = globalThis.__kerbsideNearSurface ||=", "const NEAR_SURFACE =");
  return new Function("THREE", `${src}\nreturn NEAR_SURFACE;`)(THREE);
}
const N = nearSurface();

// The City's cameras: out of the walker's eyes, and the follow view round the walker.
// (The lowest pitch: the plain views' own, lower than the orbit's, since 2026-12-04.)
const CITY_MAX_ORBIT_M = num(M21, "CITY_MAX_ORBIT_M"), ORBIT_MIN_PITCH = Math.min(num(M21, "ORBIT_MIN_PITCH"), num(M21, "PLAIN_MIN_PITCH"));
const ORBIT_MAX_PITCH = Number(/state\.pitch = Math\.max\(orbitMinPitch\(\), Math\.min\(([0-9.]+), v\)\)/.exec(M21)[1]);
const FOV = Number(/new THREE\.PerspectiveCamera\(([0-9.]+), innerWidth/.exec(MOD("01-settings-frame-rate-quality-and.js"))[1]);
const EYE = 1.62, CITY_FAR_M = Number(/farM: ([0-9.]+), fogNear: ([0-9.]+)/.exec(MOD("30-the-living-city.js"))[1]);
const CITY_FOG_NEAR_M = Number(/farM: ([0-9.]+), fogNear: ([0-9.]+)/.exec(MOD("30-the-living-city.js"))[2]);
const SCREENS = [16 / 9, 4 / 3, 9 / 19.5];
function poses() {
  const out = [];
  for (const aspect of SCREENS) {
    // In the eyes: looking down at your feet to up at the roofs.
    for (let look = -1.2; look <= 0.61; look += 0.15) out.push({ aspect, first: true, look });
    // The follow view: every distance and pitch it allows.
    for (const dist of [8, 20, 45, CITY_MAX_ORBIT_M]) for (let pitch = ORBIT_MIN_PITCH; pitch <= ORBIT_MAX_PITCH + 1e-9; pitch += (ORBIT_MAX_PITCH - ORBIT_MIN_PITCH) / 8) out.push({ aspect, first: false, dist, pitch });
  }
  return out;
}
function cameraFor(pose) {
  const cam = new THREE.PerspectiveCamera(FOV, pose.aspect, 0.5, 20000);
  const target = new THREE.Vector3(0, 0, 0), yaw = 0.7;
  if (pose.first) {
    cam.position.set(0, EYE, 0);
    const f = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)).negate();
    cam.lookAt(cam.position.clone().add(f.multiplyScalar(10 * Math.cos(pose.look))).add(new THREE.Vector3(0, Math.sin(pose.look) * 10, 0)));
  } else {
    cam.position.set(Math.sin(yaw) * Math.cos(pose.pitch) * pose.dist, Math.sin(pose.pitch) * pose.dist, Math.cos(yaw) * Math.cos(pose.pitch) * pose.dist);
    cam.lookAt(target);
  }
  cam.updateMatrixWorld(true); cam.updateProjectionMatrix();
  return cam;
}

test("the ring is worked out each frame from the camera, before the frame is drawn", () => {
  assert.match(M27, /NEAR_SURFACE\.follow\(camera,[^\n]*\n(?:\s*(?:if \(!xrFrame\) kbSightStep|if \(kbSightOn|kbFirstDraw\?\.begin|FRAME_JOBS)[^\n]*\n){0,5}\s*(?:try \{ )?renderer\.render\(scene, camera\)/);
  assert.ok(N.reach.flat_deg <= 3, "the horizon in view takes the ring to the far plane");
  assert.ok(N.reach.most_m >= CITY_FAR_M, "out to the City's far plane");
  assert.ok(N.reach.most_m >= CITY_FOG_NEAR_M * 2, "the fade is deep in the haze");
  assert.ok(N.reach.full_min_m >= 30);
});

test("from every City camera, all the ground in view has the near finish", () => {
  const ray = new THREE.Raycaster(), ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3();
  let checked = 0, widest = 0;
  for (const pose of poses()) {
    const cam = cameraFor(pose);
    const full = N.follow(cam, 0);
    widest = Math.max(widest, full);
    assert.equal(N.near.value.x, full);
    assert.ok(N.near.value.y > full, "faded out past the full ring, not cut");
    for (let i = 0; i <= 48; i += 1) for (let j = 0; j <= 32; j += 1) {
      ray.setFromCamera(new THREE.Vector2(i / 24 - 1, j / 16 - 1), cam);
      if (!ray.ray.intersectPlane(ground, hit)) continue;
      const d = hit.distanceTo(cam.position), dep = Math.asin(cam.position.y / d);
      if (d > CITY_FAR_M) continue;   // past the far plane: not drawn
      checked += 1;
      assert.ok(d <= full + 1e-6, `${JSON.stringify(pose)}: ground ${d.toFixed(1)} m off at ${(dep * 180 / Math.PI).toFixed(1)} deg, the finish only to ${full.toFixed(1)} m`);
    }
  }
  assert.ok(checked > 20000, `${checked} ground points checked`);
  assert.ok(widest <= N.reach.most_m);
});

test("with the horizon in view the ring is the far plane; looking down it is the ground in view", () => {
  const eyes = N.follow(cameraFor({ aspect: 16 / 9, first: true, look: 0 }), 0);
  assert.equal(eyes, N.reach.most_m);
  const down = N.follow(cameraFor({ aspect: 16 / 9, first: true, look: -1.2 }), 0);
  assert.ok(down < 60, `looking at your feet the ring is ${down.toFixed(0)} m`);
  const out = N.follow(cameraFor({ aspect: 16 / 9, first: false, dist: CITY_MAX_ORBIT_M, pitch: 1.1 }), 0);
  assert.ok(out > 80, `pulled right out, the ring reaches ${out.toFixed(0)} m`);
});

test("the scored finish thins to what a pixel can show as the ring reaches further, rather than flickering", () => {
  const glsl = N.scoredColor ? N.scoredColor("walk", 4) : null;
  // (scoredColor is defined after the object; read it from the source.)
  const src = M02.slice(M02.indexOf("NEAR_SURFACE.scoredColor ||="), M02.indexOf("NEAR_SURFACE.scoredNormal ||="));
  assert.equal(glsl, null);
  assert.match(src, /float kbSwPx = max\(length\(fwidth\(kbNsW\.xz\)\), 1e-5\);/, "a pixel measured in metres of ground");
  // The joints stay crisp lines at every distance: their own width close to, edged to the pixel,
  // and never thinner than a pixel further off (they blended out up close).
  // Each joint measured by the pixel's footprint across it (a constant width, not a wedge at an angle).
  // (From the ground, not from the grid's own numbers: those jump where one run's squares end.)
  assert.match(src, /vec2 kbSwPxG = max\(vec2\(abs\(dot\(kbSwPx1, kbSwDir\)\) \+ abs\(dot\(kbSwPx2, kbSwDir\)\), abs\(dot\(kbSwPx1, kbSwAc\)\) \+ abs\(dot\(kbSwPx2, kbSwAc\)\)\), vec2\(1e-5\)\);/);
  assert.doesNotMatch(src, /fwidth\(kbSwG\)/);
  assert.match(src, /vec2 kbSwHalfG = max\(vec2\(0\.0055\), kbSwPxG \* 0\.75\);/);
  // (The walk's edge a millimetre softer than a pixel: NEAR_SURFACE.walkLook, the owner's, 2026-12-28.)
  assert.match(src, /vec2 kbSwGrG = clamp\(\(kbSwHalfG - kbSwD\) \/ \$\{Q\.soft_m \? `\(kbSwPxG \+ \$\{f\(Q\.soft_m\)\}\)` : "kbSwPxG"\} \+ 0\.5, 0\.0, 1\.0\)/);
  assert.match(src, /float kbSwGroove = kbSwJ > 8\.0 \? 0\.0 : \$\{median \? "kbSwGrG\.x" : "max\(kbSwGrG\.x, kbSwGrG\.y\)"\};/);
  assert.doesNotMatch(src, /kbSwHalf - kbSwJ\) \/ kbSwPx/);
  assert.match(src, /kbSwBroom = .*\(1\.0 - smoothstep\(0\.002, 0\.01, kbSwPx\)\)/);
  // The squares' frame from walkGrid, by a turn the triangle's own (docs/walk-turns.mjs, tests/walk_turns.test.mjs).
  assert.match(src, /vec4 kbSwF0 = texelFetch\(kbSwGrid, ivec2\(kbSwGc\), 0\);/);
  assert.match(src, /kbSwG = kbSwFrame\(kbNsW\.xz, kbSwF0, kbSwK\.a, \$\{M\}, kbSwDir\);/);
  // Where no walk is near: the mesh's own way, from the world's origin.
  assert.match(src, /kbSwG = vec2\(dot\(kbNsW\.xz, kbSwDir\), dot\(kbNsW\.xz, vec2\(-kbSwDir\.y, kbSwDir\.x\)\)\) \/ \$\{M\};/);
  assert.doesNotMatch(src, /vMapUv \* \$\{Number\(slabs\)/, "no walk's own UV grid");
  // The curb's six-inch top has no squares: only the joint behind it.
  assert.match(src, /float kbSwJ = \$\{walk\}\.0 > 0\.5 && kbSwUp > 0\.5 && kbSwLip < 0\.5 \?/);
  assert.match(src, /kbSwLipJ = abs\(kbSwLipD - \$\{f\(Q\.lip_m\)\}\)/);
});

test("each square its own shade, greys mostly, middle tones common, near its neighbours', its own roughness", () => {
  const src = M02.slice(M02.indexOf("NEAR_SURFACE.walkSquares ||="), M02.indexOf("NEAR_SURFACE.scoredNormal ||="));
  const q = Function(`return ${src.slice(src.indexOf("{"), src.indexOf("};") + 1)}`)();
  const hex = (l, t) => t.map((c) => Math.round(Math.min(1, l * c) * 255));
  // Greys warm and low in saturation, #9E9990..#BEB7AB: the review the owner passed on (2026-12-03),
  // made warmer at the owner's ask (2026-12-20); the buff an accent about #C4B9A5..#D1C7B5.
  assert.ok(q.grey.share > 0.7 && q.grey.share < 0.9);
  for (const l of [q.grey.lo, q.grey.hi]) for (const v of hex(l, q.grey.tint)) assert.ok(v >= 0x8c && v <= 0xc4, `grey ${v}`);
  for (const l of [q.grey.lo, q.grey.hi]) { const [r, , b] = hex(l, q.grey.tint); assert.ok(r - b >= 8 && r - b <= 20, `warm, not tan: ${r - b}`); }
  const buff = hex((q.buff.lo + q.buff.hi) / 2, q.buff.tint), sample = [0xca, 0xc0, 0xad];
  assert.ok(buff.every((v, i) => Math.abs(v - sample[i]) <= 14) && buff[0] > buff[2] + 15, `buff ${buff}`);
  assert.ok(q.rough[0] >= 0.6 && q.rough[1] <= 0.92 && q.kin > 0 && q.kin < 1 && q.joint_rough >= 0.93);
  assert.ok(q.warm > 0.01 && q.warm <= 0.04 && q.damp > 0 && q.damp <= 0.1 && Math.abs(q.lip_m - 0.1524) < 1e-9);
  assert.match(src, /\(kbSwH1 \+ kbSwH2 \+ kbSwH3\) \/ 3\.0/, "the mean of three draws: middle tones common");
  assert.match(src, /mix\(\(kbSwH1 \+ kbSwH2 \+ kbSwH3\) \/ 3\.0, kbSwKin,/, "part its neighbourhood's");
  // The roughness reaches the light and the sun's glint.
  assert.match(M02, /roughnessFactor = kbSwRough;/);
  assert.match(M02, /#ifdef KB_SW_ROUGH\n  \/\/ [^\n]*\n  kbSR = clamp\(roughnessFactor, 0\.08, 1\.0\);/);
  // The canvas no longer draws joints of its own: the shader's are the only cuts.
  const slab = M09.slice(M09.indexOf("function sidewalkSlab("), M09.indexOf("function sidewalkTexture("));
  assert.doesNotMatch(slab, /fillRect\(0, 0, size, 2\)|lineTo\(size - 1, size - 1\)/);
  assert.match(M05, /NEAR_SURFACE\.walkGrid\?\.add\(left\.map/);
  assert.match(M05, /\{ left, right, street: surface === "walk_underlay" \? 0 : kerbStreetSide\(left, right\),/);
});

test("every kind of paved ground drawn near you is one of the near finishes", () => {
  // The walks, the narrow walks, the curbs and the carriageways (module 09 and 07).
  assert.match(M09, /const SIDEWALK = NEAR_SURFACE\.mark\(sidewalkTexture\(\), "sidewalk"\)/);
  assert.match(M09, /const NARROW_SIDEWALK = NEAR_SURFACE\.mark\(sidewalkTexture\("narrow"\), "narrow-walk"\)/);
  assert.match(M09, /const KERB_CONCRETE = NEAR_SURFACE\.mark\(sidewalkTexture\("curb"\), "curb"\)/);
  assert.match(M07, /const ROAD = NEAR_SURFACE\.mark\(roadTexture\(\), "asphalt"\)/);
  // A tile's own roads and pavements, where a street has no ribbon over the tile.
  assert.match(M04, /TILE_ROAD_MATERIAL\.userData\.nearSurface = "asphalt"/);
  assert.match(M04, /TILE_WALK_MATERIAL\.userData\.nearSurface = "concrete"/);
  // Each of those is a kind the shader knows, and the walks are scored at their own slab.
  for (const k of ["sidewalk", "narrow-walk", "curb", "asphalt", "concrete"]) assert.ok(N.kinds[k], k);
  assert.equal(N.kinds["narrow-walk"].scored, "walk");
  assert.ok(Math.abs(N.kinds["narrow-walk"].slabs - Number(/const NARROW_SLAB_M = ([0-9.]+)/.exec(M09)[1]) / Number(/const SLAB_M = ([0-9.]+)/.exec(M09)[1])) < 1e-9);
  assert.equal(N.kinds.sidewalk.slabs, Number(/const SLAB_BLOCK = ([0-9]+)/.exec(M09)[1]));
  // And the walker's eye height the test stands at is the page's own (within a few cm).
  assert.match(M22, /const AVATAR_EYE_Y = AVATAR_HEIGHT \* AVATAR_SCALE \* 0\.93/);
});
