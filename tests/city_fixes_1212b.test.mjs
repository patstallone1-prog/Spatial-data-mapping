// 12-12 (b): bus stops on the kerb of their own street, the shops a plan left out given fronts,
// signs read on a wall hidden by an awning put on the awning, no shop glass on the pavement, and
// leaves thinned between the eye and the walker.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as S from "../docs/storefront-renderer.mjs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const cut = (src, from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a + from.length); assert.ok(a >= 0 && b > a, `${from} .. ${to}`); return src.slice(a, b); };
const M19 = read("src/smc/renderer/page/module/19-the-dropped-kerb-at-every.js");
const M17 = read("src/smc/renderer/page/module/17-trees-a-trunk-limbs-and.js");
const collection = JSON.parse(read("docs/storefront-exteriors.json"));

test("a stop is on the street it is named for, whatever the agency's spelling", () => {
  const src = cut(M19, "const STREET_SUFFIXES", "function nearestKerbAt");
  const { kerbStreetKey, stopStreetKey } = new Function(`${src}\nreturn { kerbStreetKey, stopStreetKey };`)();
  assert.equal(stopStreetKey("Laguna St & Chestnut St"), "laguna");
  assert.equal(stopStreetKey("Chestnut St & Laguna St"), "chestnut");
  assert.equal(kerbStreetKey("Laguna Street"), "laguna");
  assert.equal(kerbStreetKey("LAGUNA ST"), "laguna");
  assert.equal(stopStreetKey("Van Ness Ave / Lombard St"), "van ness");
  assert.equal(kerbStreetKey("Avenue"), "avenue", "a name that is only a suffix is kept");
  assert.equal(kerbStreetKey(null), null);
  // Snapped by name first, the nearest kerb only where none of that name is in reach; and no
  // shelter on top of another's.
  const stops = cut(M19, "function addTransitStops", "if (stop.painted)");
  assert.match(stops, /nearestKerbAt\(x, z, 25, null, null, street\)/);
  assert.match(stops, /streetSquareKerb\(named \|\| nearestKerbAt\(x, z, 25\)\)/);
  assert.match(stops, /!shelters\.some\(\(o\) => Math\.hypot\(o\.x - sx, o\.z - sz\) < STOP_SHELTER\.length \+ 1\)/);
  assert.match(cut(M19, "function nearestKerbAt", "function kerbRunsFor"), /if \(street && kerbStreetKey\(way\?\.name\) !== street\) continue;/);
});

test("the Apple Store on Chestnut gets a front on its open wall; a plan with every shop is untouched", () => {
  const plan = collection.buildings["272604446"];
  const tenants = [{ name: "Apple Store", category: "shop" }, { name: "SusieCakes", category: "bakery" },
    { name: "California Wine Merchant", category: "bar" }, { name: "World Wrapps", category: "restaurant" }];
  const opened = S.openFronts(plan, tenants, "restaurant");
  assert.equal(opened.opened_fronts, 2);
  const apple = opened.facades.find((f) => f.name === "Apple Store");
  assert.ok(apple && apple.edge === 0 && apple.u1 - apple.u0 > 10, "on the 11 m of Chestnut wall beside the wine merchant");
  assert.ok(apple.signs.some((s) => s.text === "Apple Store"));
  assert.ok(apple.openings.some((o) => o.component_kind === "door"));
  // Not over a front that is there, and on the street side only (the walls carrying fronts and
  // those running on from them).
  for (const f of opened.facades.slice(plan.facades.length)) {
    for (const g of plan.facades) if (g.edge === f.edge) assert.ok(f.u1 <= g.u0 || f.u0 >= g.u1, `${f.name} over ${g.name}`);
    assert.ok(f.normal[1] > 0.9, `${f.name} faces Chestnut Street`);
  }
  assert.equal(S.openFronts(plan, tenants.slice(1, 3), "restaurant"), plan, "nothing missing: the same plan");
  const seen = { ...plan, evidence: { observed: true } };
  assert.equal(S.openFronts(seen, tenants), seen, "a front seen in photographs is as it was seen");
  assert.equal(S.openFronts(plan, [{ name: "Storefront" }, { name: "2109 Chestnut Street" }]).facades.length, plan.facades.length, "no stand-in or address");
  // Composed like any other.
  const c = S.composePlan(opened);
  assert.ok(c.facades.every((f) => f.body));
});

test("a name read on a wall behind an awning is drawn on the awning", () => {
  const wg = collection.buildings["197423597"].facades.find((f) => f.brand === "walgreens");
  const front = S.awningFront(wg.observed.awnings, wg.observed.extra_signs[0], wg.band_height_m);
  assert.equal(front.on, "valance");
  assert.ok(front.n > 1.5, "out on the canopy's face, not on the wall 1.6 m behind it");
  // Not under a flat canopy; not where most of the sign shows under the awning; on the slope
  // where the valance already carries lettering.
  const s = { u: 1, w: 2, v: 2.6, h: 0.4 };
  assert.equal(S.awningFront([{ kind: "flat_canopy", u0: 0, u1: 4, v: 3, depth_m: 1.2 }], s, 3.4), null);
  assert.equal(S.awningFront([{ kind: "box", u0: 0, u1: 4, v: 3.4, depth_m: 1.2, valance_h: 0.4 }], { ...s, v: 2.5 }, 3.4), null);
  assert.equal(S.awningFront([{ kind: "shed", u0: 0, u1: 4, v: 3.4, drop_m: 0.8, depth_m: 1.2, valance_h: 0.3, valance_text: "EST 1920" }], s, 3.4).on, "slope");
  // Every flat sign over the corridor: none left where an awning's blank valance hides it.
  let hidden = 0;
  for (const b of Object.values(collection.buildings)) for (const f of b.facades) for (const x of f.observed?.extra_signs || []) {
    if (x.kind === "blade" || x.kind === "window_vinyl") continue;
    const at = S.awningFront(f.observed.awnings, x, f.band_height_m);
    if (at) hidden += 1;
  }
  assert.ok(hidden >= 9, `the corridor's hidden signs found (${hidden})`);
  const draw = cut(read("docs/storefront-renderer.mjs"), "export function drawObserved", "for (const l of o.lights || [])");
  assert.match(draw, /const front = s\.kind === 'window_vinyl' \? null : awningFront\(o\.awnings, s, band\);/);
});

test("no shop glass stands on the pavement: a timber base under it, a timber rail on a door", () => {
  assert.equal(S.GLASS_BASE_M, 0.6);
  assert.equal(S.GLASS_BASE_SINK_M, 0.3);
  assert.ok(S.TIMBER_TONES.length >= 3);
  const body = cut(read("docs/storefront-renderer.mjs"), "export function drawBody", "export function drawObserved");
  assert.match(body, /raw\.v < GLASS_BASE_M \+ 0\.1/);
  assert.match(body, /if \(lowGlass\) box\(S, o\.u \+ o\.w \/ 2, \(baseFrom \+ glassFrom\) \/ 2/);
  assert.match(body, /box\(fm === X \? S : fm, \(r0 \+ r1\) \/ 2, o\.v \+ 0\.1, 0\.06, r1 - r0, 0\.6, 0\.035, f\.door_style === 'timber_glazed' \? '#76523b' : wood\)/);
  // (Laid leaf by leaf since the leaves open, docs/153: together, from jamb to jamb.)
  assert.match(body, /const r0 = a \+ \(first \? t : 0\), r1 = b - \(last \? t : 0\);/);
  // Read fronts with windows to the ground exist: they are what this is for.
  const low = Object.values(collection.buildings).flatMap((b) => b.facades).filter((f) => f.openings.some((o) => o.component_kind === "window" && o.v < 0.28 && o.h > 0.7));
  assert.ok(low.length > 20, `fronts with glass to the ground (${low.length})`);
});

test("leaves thin between the eye and the walker: one set of uniforms, no program change as they fade", () => {
  const see = cut(M17, "const LEAF_SEE_IN_PER_S", "window.kerbsideLeafSee");
  assert.match(see, /material\.customProgramCacheKey = \(\) => `\$\{key\}:leaf-see`;/);
  assert.match(see, /if \(kbNoise < kbGone && diffuseColor\.a > 0\.62\) discard;/);
  assert.match(M17, /foliageMotion\?\.apply\(streetTreeLeaves, "leaves"\);\n  leafSeeThrough\(streetTreeLeaves\);/);
  assert.match(M17, /foliageMotion\?\.apply\(leafMesh\.material, "leaves"\);\n  leafSeeThrough\(leafMesh\.material\);/);
  // The step: a crown on the line in, eased in fast and out slower.
  const THREE = { Vector3: class { constructor() { this.x = 0; this.y = 0; this.z = 0; } set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } copy(v) { return this.set(v.x, v.y, v.z); } distanceTo(v) { return Math.hypot(this.x - v.x, this.y - v.y, this.z - v.z); } }, Matrix4: class { copy() { return this; } } };
  const window = {};
  const make = new Function("THREE", "window", "treeNear", `${see}\nreturn { step: leafSeeThroughStep, LEAF_SEE };`);
  const grid = new Map([["0:0", [{ x: 5, z: 0, tree: { h: 8 }, across: 6 }]]]);
  const { step, LEAF_SEE } = make(THREE, window, { CELL: 32, grid });
  // Eye behind and above the walker, the crown between: fades in within a few frames.
  let now = 1000;
  for (let i = 0; i < 6; i += 1) step({ x: 12, y: 6, z: 0 }, { x: 0, y: 0, z: 0 }, (now += 33));
  assert.equal(LEAF_SEE.want, 1);
  assert.ok(LEAF_SEE.fade.value > 0.99, `faded (${LEAF_SEE.fade.value})`);
  // The eye moved round to where no crown is: back in over half a second, not at once.
  step({ x: -12, y: 6, z: 0 }, { x: 0, y: 0, z: 0 }, (now += 33));
  assert.equal(LEAF_SEE.want, 0);
  assert.ok(LEAF_SEE.fade.value > 0.85 && LEAF_SEE.fade.value < 1);
  for (let i = 0; i < 20; i += 1) step({ x: -12, y: 6, z: 0 }, { x: 0, y: 0, z: 0 }, (now += 33));
  assert.equal(LEAF_SEE.fade.value, 0);
});

test("the walk is laid from the kerb to the city's lot line, where the parcels say where it is", () => {
  const M08 = read("src/smc/renderer/page/module/08-keeping-things-where-they-belong.js");
  const M09 = read("src/smc/renderer/page/module/09-where-openstreetmap-says-there-is.js");
  const fn = cut(M08, "function lotLineDistance", "window.kerbsideLotLines");
  // One lot line, x = 5, from z = -20 to z = 20, in one 16 m cell column.
  const grid = new Map();
  const seg = [5, -20, 5, 20];
  for (const cz of [-2, -1, 0, 1]) grid.set(0 * 1048576 + cz, [seg]);
  const lotLineDistance = new Function("lotLineGrid", "LOT_LINE_CELL_M", `${fn}\nreturn lotLineDistance;`)(grid, 16);
  assert.ok(Math.abs(lotLineDistance(0, 0, 1, 0, 12) - 5) < 1e-9, "straight across");
  assert.equal(lotLineDistance(0, 0, -1, 0, 12), null, "away from it");
  assert.equal(lotLineDistance(0, 0, 1, 0, 4), null, "past the reach");
  assert.ok(Math.abs(lotLineDistance(0, 0, Math.SQRT1_2, Math.SQRT1_2, 12) - 5 * Math.SQRT2) < 1e-9, "slanting");
  // The walk takes it, within LOT_WALK_MORE_M of its recorded width, and a facade still clips it.
  const lay = cut(M09, "let target = walk, toLot = false;", "walkAt.push(target);");
  assert.match(lay, /lotLineDistance\(sx, -sy, -side \* nx, -side \* nz/);
  assert.match(lay, /room > walk \+ LOT_WALK_MORE_M/);
  assert.match(lay, /if \(room < target - 0\.6\) target = /);
  assert.match(M08, /const LOT_LINES_OFF = \/\[\?&\]lotlines=0\\b\//);
  const lots = JSON.parse(read("docs/lot-lines.json"));
  assert.equal(lots.schema, "kerbside.lot_lines/1");
  assert.ok(lots.rings.length > 500 && lots.rings.every((r) => r.length >= 8 && r.length % 2 === 0));
});

test("a fence along a street is where the public walk stops, whatever is beyond it", () => {
  const fences = cut(M17, "const FENCE_WALK_OFF", "function cutPavingAtFences");
  assert.match(fences, /most_m: 6\.5/);
  const across = cut(M17, "function fenceLinesAcross", "function cutPavingAtFences");
  // The side cut is the one away from the road, not the smaller one; not the road itself.
  assert.match(across, /const away = left > right \? 1 : -1/);
  assert.match(across, /if \(insideCarriageway\(mx - uz \* away \* 0\.6, mz \+ ux \* away \* 0\.6, 0\)\) continue;/);
  assert.match(M17, /const FENCE_WALK_SURFACES = \/\^\(walk\|walk_underlay\|walk_fill_underlay\)\$\//);
  assert.match(M17, /fenceLinesAcross\(V, lawnAt, walk\)/);
});

test("a box on a house wall never shares the wall's plane: flush backs sink into it, fronts stay", () => {
  const M25 = read("src/smc/renderer/page/module/25-one-physical-visual-shell-shared.js");
  const src = cut(M25, "const WALL_BOX_SINK_M", "//: A flat quad on a wall");
  const made = [];
  const THREE = { Mesh: class { constructor(g) { this.g = g; this.position = { set: (x, y, z) => { this.p = [x, y, z]; } }; this.rotation = {}; } },
    BoxGeometry: class { constructor(w, h, d) { this.d = d; } } };
  const wallBox = new Function("THREE", `${src}\nreturn wallBox;`)(THREE);
  // A belt: 0.035 deep, centred half its depth out (n is inward): its back lay on the wall at 0.
  const belt = wallBox([0, 0], 1, 0, 0, 1, { u: 0, v: 3, w: 4, h: 0.09, d: 0.035, n: -0.0175 }, null);
  const back = belt.p[2] + belt.g.d / 2, front = belt.p[2] - belt.g.d / 2;
  assert.ok(back > 0.01, `back face inside the wall (${back})`);
  assert.ok(Math.abs(front + 0.035) < 1e-9, "front where it was");
  // A box standing off the wall is left as it was.
  const lamp = wallBox([0, 0], 1, 0, 0, 1, { u: 0, v: 2, w: 0.1, h: 0.2, d: 0.08, n: -0.1 }, null);
  assert.equal(lamp.g.d, 0.08); assert.equal(lamp.p[2], -0.1);
  made.push(belt, lamp);
});
