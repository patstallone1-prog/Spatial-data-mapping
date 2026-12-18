// Clean sidewalks (docs/137b): every post, pole, meter, bench or box beside the street on a piece
// of walk or an island (module 19 furnitureWalkSpot, used by furnitureAnchor and the meters' own
// kerb spot), and the switch that puts it back (module 08 walks1218Off).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (name) => readFileSync(new URL(`../src/smc/renderer/page/module/${name}`, import.meta.url), "utf8");
const M08 = read("08-keeping-things-where-they-belong.js"), M19 = read("19-the-dropped-kerb-at-every.js");
const M21 = read("21-the-electrical-network-poles-towers.js"), M16 = read("16-the-rest-of-the-roadway.js");
//: The source of ``function name(...) {...}`` at the top level of a module.
function fn(source, name) {
  let start = source.indexOf(`\nfunction ${name}(`) + 1;
  if (!start) start = source.indexOf(`\nasync function ${name}(`) + 1;
  assert.ok(start > 0, `${name} is in the page`);
  let depth = 0, i = source.indexOf("{", start);
  for (; i < source.length; i += 1) { if (source[i] === "{") depth += 1; else if (source[i] === "}") { depth -= 1; if (!depth) break; } }
  return source.slice(start, i + 1);
}
//: A const declaration's line.
const line = (source, name) => source.split("\n").find((l) => l.startsWith(`const ${name} =`));

// A street's carriageway from z = -5 to z = 5 (any x); a walk laid from its kerb at z = 5 out to
// z = 8, raised; a junction's box round x = 40; a building from z = 12.
const world = `
  const ROAD_TOP_M = 0.06, FURNITURE_KERB_CLEAR_M = 0.3;
  const insideCarriageway = (x, z, slack = 0.4) => Math.abs(z) < 5 - slack;
  const insideJunctionBox = (x, z) => Math.abs(x - 40) < 6 && Math.abs(z) < 9;
  const buildingAt = (x, z) => z > 12;
  const pavementSurfaceAt = (x, z) => (z >= 5 && z <= 8 && Math.abs(x - 40) >= 6 ? 0.18 : null);
  const surveyedIslandAt = () => false;
  const kbBuiltIslandAt = () => false;
  const kbStaleGround = () => false;
  ${line(M19, "FURNITURE_WALK_REACH_M")}
  ${line(M19, "furnitureWalkStats")}
  ${fn(M19, "furnitureOnWalkAt")}
  ${fn(M19, "furnitureWalkSpot")}`;
const spot = new Function(`${world}; return (x, z) => ({ at: furnitureWalkSpot(x, z), stats: { ...furnitureWalkStats } });`)();

test("a post on the walk stays where it is", () => {
  const { at, stats } = spot(0, 6.5);
  assert.deepEqual(at, [0, 6.5]);
  assert.equal(stats.kept, 1);
});

test("a post in the road or at the kerb's foot is carried onto the walk, behind the kerb", () => {
  for (const z of [4.2, 4.9, 5.1]) {
    const [x, z2] = spot(0, z).at;
    assert.ok(z2 >= 5.3 && z2 <= 8, `from z ${z} to ${z2}: on the walk, 0.3 m or more behind the kerb`);
    assert.ok(Math.hypot(x, z2 - z) <= 4.0001, "within reach");
  }
});

test("a post on the roadway with no walk within reach is left out; one in a yard stays", () => {
  assert.equal(spot(0, -2).at, null, "the middle of the street, the walk 7 m off: none in reach");
  assert.equal(spot(40, 3).at, null, "a junction's box with no walk in reach");
  assert.deepEqual(spot(0, 10.5).at, [0, 10.5], "a yard, 5.5 m from the carriageway: nothing asked");
});

test("the anchor and the meters ask it, and the switch puts them back", () => {
  const anchor = fn(M19, "furnitureAnchor");
  assert.ok(anchor.includes("furnitureWalkSpot(x, z)") && anchor.includes('walks1218Off("furniture")'));
  assert.ok(anchor.includes('typeof furnitureWalkSpot === "function"'));
  const meter = fn(M21, "meterSpot");
  assert.ok(meter.includes("furnitureWalkSpot(mx, mz)") && meter.includes('walks1218Off("furniture")'));
  const off = (v, part) => new Function("v", "part", `globalThis.__kerbsideWalks1218 = v; ${fn(M08, "walks1218Off")}; const r = walks1218Off(part); delete globalThis.__kerbsideWalks1218; return r;`)(v, part);
  assert.equal(off(undefined, "furniture"), false);
  assert.equal(off(false, "furniture"), true);
  assert.equal(off("furniture", "furniture"), true);
  assert.equal(off("other", "furniture"), false);
});

test("the sidewalk hooks give the kerb audit the drops and the ground's lift", () => {
  const body = M16.slice(M16.indexOf("window.kerbsideSidewalkHooks"));
  assert.ok(body.includes("kerbDrops:") && body.includes("KERB_RULES.drops") && body.includes("groundLiftAt:"));
});
