// The sidewalk's gaps (docs/135b): a street side OpenStreetMap leaves to a mapped footway is laid
// as any side is unless it faces the other half of its street (module 09 walkSidesToDraw,
// sideFacesRoadway), and what settleStreetShapes takes out of a scrap is only what lies on the
// roadway (module 18 shapeRoadwayAt).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (name) => readFileSync(new URL(`../src/smc/renderer/page/module/${name}`, import.meta.url), "utf8");
const M08 = read("08-keeping-things-where-they-belong.js"), M09 = read("09-where-openstreetmap-says-there-is.js");
const M15 = read("15-interchanges-every-deck-s-height.js"), M16 = read("16-the-rest-of-the-roadway.js");
const M18 = read("18-inside-the-parks-playgrounds-dog.js");
//: The source of ``function name(...) {...}`` at the top level of a module.
function fn(source, name) {
  const start = source.indexOf(`\nfunction ${name}(`) + 1;
  assert.ok(start > 0, `${name} is in the page`);
  let depth = 0, i = source.indexOf("{", start);
  for (; i < source.length; i += 1) { if (source[i] === "{") depth += 1; else if (source[i] === "}") { depth -= 1; if (!depth) break; } }
  return source.slice(start, i + 1);
}

// walkSidesToDraw with the page round it stubbed: ``off`` is the switch for the old rule, ``near``
// what mappedWalkNear answers (a footway within eleven metres of the side's sample points).
const sides = (way, { off = false, near = true } = {}) => new Function("off", "near", `
  function sidewalk1216Off() { return off; }
  function isUnmarkedService(w) { return Boolean(w.service); }
  function isTunnelWay() { return false; }
  function isDividedHalf(w) { return Boolean(w.divided); }
  function medianSideSurveyed() { return false; }
  function offsetWay(points) { return points; }
  function xy(lon, lat) { return [lon, lat]; }
  function mappedWalkNear() { return near; }
  var walkSideStats = {};
  ${fn(M09, "walkSidesToDraw")}
  const drawn = walkSidesToDraw(${JSON.stringify(way)}, ${JSON.stringify(way.points)}, 4);
  return { drawn: [...drawn], round: [...(drawn.round || [])], stats: walkSideStats };`)(off, near);

const line = [[0, 0], [10, 0], [20, 0], [30, 0], [40, 0], [50, 0], [60, 0]];

test("a side the tag leaves to a mapped footway is laid, as any side is", () => {
  // sidewalk=left with a footway near: the right side used to get nothing at all.
  const now = sides({ points: line, walk_sides: [1] });
  assert.deepEqual(now.drawn.sort(), [-1, 1]);
  assert.deepEqual(now.round, [-1], "marked as the tag's, for the audit");
  // The old rule (the audit's "before"): believed for the whole side once half its six points
  // had any footway within eleven metres.
  assert.deepEqual(sides({ points: line, walk_sides: [1] }, { off: true }).drawn, [1]);
  assert.deepEqual(sides({ points: line, walk_sides: [1] }, { off: true, near: false }).drawn.sort(), [-1, 1]);
  // No tag: both sides, none of them the tag's.
  const plain = sides({ points: line });
  assert.deepEqual(plain.drawn.sort(), [-1, 1]);
  assert.deepEqual(plain.round, []);
});

test("a divided half's median side, a service way and a tunnel are still not laid", () => {
  assert.deepEqual(sides({ points: line, walk_sides: [1], divided: true, _twin: true }).drawn, [1]);
  assert.deepEqual(sides({ points: line, service: "driveway" }).drawn, []);
});

// shapeRoadwayAt with a carriageway grid of capsules.
const roadway = (roads, { fill = () => false, stale = () => false, box = () => false } = {}) => new Function("roads", "fill", "stale", "box", `
  function insideCarriageway(x, z, slack = 0.4) {
    for (const [ax, az, bx, bz, half] of roads) {
      const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz, t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L)) : 0;
      if (Math.hypot(x - ax - dx * t, z - az - dz * t) < Math.max(0, half - slack)) return true;
    }
    return false;
  }
  const insideJunctionBox = box, roadFillAreaAt = fill, kbStaleIslandAt = stale;
  ${fn(M18, "shapeRoadwayAt")}
  return shapeRoadwayAt();`)(roads, fill, stale, box);

test("what a scrap loses is only what lies on the roadway", () => {
  // One street along x, 8 m wide; its pavement from z = 4 out.
  const one = roadway([[-50, 0, 50, 0, 4]]);
  assert.equal(one(0, 2), true, "the carriageway");
  assert.equal(one(0, 4.05), false, "just past the kerb line");
  assert.equal(one(0, 6), false, "the pavement beyond the kerb");
  assert.equal(one(60, 30), false, "nowhere near a street");
  // Two carriageways 3 m apart (a divided street's halves): the strip between them is roadway.
  const twin = roadway([[-50, 0, 50, 0, 4], [-50, -11, 50, -11, 4]]);
  assert.equal(twin(0, -5.5), true, "between two carriageways within 8 m");
  assert.equal(twin(0, 6), false, "the frontage is not between them");
  // A junction's box, the fill's asphalt and where an island was said to be are roadway too.
  assert.equal(roadway([], { box: (x) => x > 0 })(1, 50), true);
  assert.equal(roadway([], { fill: (x) => x > 0 })(1, 50), true);
  assert.equal(roadway([], { stale: (x) => x > 0 })(1, 50), true);
  assert.equal(roadway([], {})(1, 50), false);
});

test("the cut keeps what is off the roadway, the switch puts the old rule back, the audit has its hooks", () => {
  const settle = fn(M18, "settleStreetShapes");
  assert.ok(settle.includes("const roadwayAt = shapeRoadwayAt();"));
  assert.ok(settle.includes('if (!roadwayAt(x, z)) { streetShapeStats.offRoadKept = (streetShapeStats.offRoadKept || 0) + 1; return false; }'));
  assert.ok(settle.includes('if (clipped.has(l)) return onIsland() ? false : "clip";'));
  assert.ok(fn(M18, "shapeRoadwayAt").includes('if (typeof sidewalk1216Off === "function" && sidewalk1216Off("scraps")) return () => true;'));
  assert.ok(fn(M08, "sidewalk1216Off").includes('SIDEWALK_1216_PARTS.includes("off") || SIDEWALK_1216_PARTS.includes(part)'));
  // The street lays its sides as walkSidesToDraw says, and the frontage fill learns which.
  assert.ok(M15.includes("const drawnSides = walkSidesToDraw(way, renderPoints, inner);"));
  assert.ok(M15.includes("round: Boolean(drawnSides.round?.has(side))"));
  // tools/dev/sidewalk_audit reads the page through these.
  assert.ok(M16.includes("window.kerbsideSidewalkHooks = () => {"));
  assert.ok(M09.includes("const kerbsideLayLog = [];"));
  assert.ok(M18.includes("const STREET_SHAPE_CUTS = new Map();"));
});

// sideFacesRoadway and carriagewayAlongAt over a carriageway grid of the page's own.
const facing = (ways, buildings = () => false) => new Function("ways", "buildingAt", `
  const CARRIAGEWAY_CELL = 30, carriagewayGrid = new Map();
  ${fn(M08, "addCarriagewaySegment")}
  ${fn(M08, "carriagewayHalfAt")}
  ${fn(M09, "carriagewayAlongAt")}
  ${fn(M09, "sideFacesRoadway")}
  function xy(lon, lat) { return [lon, -lat]; }
  for (const w of ways) for (let i = 1; i < w.points.length; i += 1) addCarriagewaySegment(...w.points[i - 1], ...w.points[i], w.half, w);
  return (w, side) => sideFacesRoadway(w, w.points, side, w.half);`)(ways, buildings);

test("a side facing the other half of its street across a strip is its divide; a cross street is not", () => {
  const along = (z, half = 4) => ({ half, points: [[-60, z], [-20, z], [20, z], [60, z]] });
  const a = along(0), twin = along(-13), cross = { half: 5, points: [[0, -40], [0, -10]] };
  const faces = facing([a, twin, cross]);
  // Travelling +x the left (side 1) is toward -z: the twin's kerb is 5 m out from a's.
  assert.equal(faces(a, 1), true, "toward the twin");
  assert.equal(faces(a, -1), false, "the frontage");
  // A cross street ending at the kerb, met square on: no divide.
  const alone = along(0);
  assert.equal(facing([alone, cross])(alone, 1), false);
  // A house between: the frontage of a block, with a street behind it.
  const b = along(0), behind = along(-13);
  assert.equal(facing([b, behind], (x, z) => z < -5 && z > -7)(b, 1), false);
});
