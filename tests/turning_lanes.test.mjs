// A turning lane is as wide as the page draws it, for the City's cars too (docs/turning-lanes.mjs, docs/184).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mapHalf, narrowTurningLanes } from "../docs/turning-lanes.mjs";
import { Streets } from "../docs/city/people.mjs";
import { readArea } from "../server/live/district.mjs";

const data = JSON.parse(readFileSync(new URL("../docs/sf-corridor-3d.json", import.meta.url))), b = data.bbox, la = (b.south + b.north) / 2, lo = (b.west + b.east) / 2, k = 111320 * Math.cos(la * Math.PI / 180);
const xy = (lon, lat) => [(lon - lo) * k, (lat - la) * 111320], at = (way) => way.points.map((p) => { const [x, y] = xy(...p); return [x, -y]; });
const module = readFileSync(new URL("../src/smc/renderer/page/module/08-keeping-things-where-they-belong.js", import.meta.url), "utf8");
const cut = (from, to) => { const i = module.indexOf(from), j = module.indexOf(to, i + 1); assert.ok(i >= 0 && j > i, from); return module.slice(i, j); };
//: The thirteen, and the width each has: the five that are measured by nothing are drawn one lane wide, the others get
//: theirs from the walk beside them (looked over 2026-12-27).
const LANES = { 29328570: 4.75, 31779991: 5.0, 294464618: 9.1, 364475235: 8.9, 398133141: 4.75, 398133146: 10.0, 398133151: 10.0, 418389202: 5.9, 738303248: 4.75, 997431146: 12.0, 1051207374: 4.75, 1215355240: 7.8, 1349027887: 4.75 };

//: The page's own statement and its own reading of a drawn width, on ways it has settled so far.
const page = async (DATA) => new Function("DATA", "xy", "TURNING_LANES", `
  const isUndergroundWay = () => false, isRoadTunnel = () => false, halfWidthAt = (way) => way._spans[0][1] / 2, alongDistances = (p) => p.map(() => 0);
  const MIN_RENDER_ROAD_M = 3, onewaySign = (way) => (way.osm_oneway === "yes" ? 1 : 0);
  ${cut("const MAX_RENDER_ROAD_M", "const MIN_RENDER_WALK_M")} ${cut("const SERVICE_ROAD_M = ", "\n")} ${cut("const MEASURED_ROAD_SOURCES", "\n")} ${cut("function laneCountForWay(way) {", "//: Road widths that came")} ${cut("function nominalRoadWidth(way) {", "function renderedRoadWidth(way) {")}
  ${cut("function renderedRoadWidth(way) {", "//: A neighbouring carriageway runs")} ${cut("function drawnHalvesOf(way) {", "function distanceToSegmentSquared")}
  return (async () => { ${cut("const turningLanesNarrowed = ", "for (const way of DATA.ways) {")} return { turningLanesNarrowed, renderedRoadWidth, drawnHalvesOf }; })();`)(DATA, xy, Promise.resolve({ narrowTurningLanes }));

test("each turning lane is one width: the drawn carriageway's and the City's", async () => {
  // (One of them with the city's kerb lines read along it, as the page does before: the boulevard's, too.)
  const ways = data.ways.map((w) => ({ ...w, ...(w.osm_id === 294464618 ? { _spans: [[0, 13.6], [9, 13.6]] } : {}) })), { turningLanesNarrowed, renderedRoadWidth, drawnHalvesOf } = await page({ ways });
  assert.deepEqual(turningLanesNarrowed.map(({ way }) => String(way.osm_id)).sort(), Object.keys(LANES).sort());
  for (const { way } of turningLanesNarrowed) {
    const drawn = renderedRoadWidth(way) / 2, city = new Streets([{ kind: "street", pts: at(way), lanes: way.lanes, name: null, oneway: 1, road_m: way.road_m, id: way.osm_id, halves: drawnHalvesOf(way) }]);
    const halves = city.edges.flat().filter((e) => e.cls).map((e) => e.half);
    assert.ok(Math.abs(2 * drawn - LANES[way.osm_id]) < 0.06, `${way.osm_id} is drawn ${2 * drawn} m wide`);
    assert.ok(halves.length && halves.every((h) => Math.abs(h - drawn) < 0.01), `${way.osm_id}: the City has ${halves[0]}, the page draws ${drawn}`);
  }
});

test("the City's own list of the whole area's streets is put right as it comes in", () => {
  const area = JSON.parse(readFileSync(new URL("../docs/city/area-ways.json", import.meta.url))), text = readFileSync(new URL("../src/smc/renderer/page/module/30-the-living-city.js", import.meta.url), "utf8");
  const i = text.indexOf("const narrowAreaTurningLanes = "), j = text.indexOf("function loadCityAreaWays()"), ways = area.ways;
  new Function("ways", "xy", "lib", `${text.slice(i, j)} narrowAreaTurningLanes(ways, lib);`)(ways, xy, { narrowTurningLanes, mapHalf });
  assert.ok(text.indexOf("narrowAreaTurningLanes(json.ways") < text.indexOf("cityAreaWays = json.ways"));
  const here = ways.filter((w) => w.kind === "street" && LANES[w.osm_id]);
  // (Its points are kept to a tenth of a metre; once a street is drawn round you its drawn width is asked for.)
  assert.ok(here.length >= 9);
  for (const w of here) assert.ok(Math.abs(w.road_m - LANES[w.osm_id]) < 0.12, `${w.osm_id}: ${w.road_m}`);
});

test("the live server gives its cars the same widths", () => {
  const { ways } = readArea({ ways: Object.fromEntries(data.ways.map((w, i) => [i, w])) }, { fromLonLat: (lon, lat) => { const [x, y] = xy(lon, lat); return [x, -y]; } });
  for (const [id, width] of Object.entries(LANES)) { const way = ways.find((w) => w.kind === "street" && String(w.id) === id); assert.ok(Math.abs(way.road_m - width) < 0.06, `${id}: ${way.road_m}`); }
});

test("the width is put right before the carriageway is laid out, and nothing narrows it a second time", () => {
  assert.ok(module.indexOf("narrowTurningLanes(") > module.indexOf("\nclampRoadWidthsToNeighbours(DATA.ways);"));
  assert.ok(module.indexOf("narrowTurningLanes(") < module.indexOf("addCarriagewaySegment(ax, -ay, bx, -by"));
});

test("a named street, a two-way one and one with no footway beside it keep their widths", () => {
  const lane = (o) => ({ kind: "street", points: [[0, 0], [30, 0]], lanes: 1, osm_oneway: "yes", road_m: 14, ...o }), walk = { kind: "sidewalk", points: [[0, 5], [30, 5]] };
  const run = (...ways) => narrowTurningLanes(ways, { at: (w) => w.points, half: (w) => w.road_m / 2, set() {} }).map((c) => c.width);
  assert.deepEqual(run(lane({}), walk), [7]);
  assert.deepEqual(run(lane({ name: "Bay Street" }), walk), []);
  assert.deepEqual(run(lane({ osm_oneway: undefined }), walk), []);
  assert.deepEqual(run(lane({})), []);
  assert.deepEqual(run(lane({ road_m: 4 }), walk), []);
});
