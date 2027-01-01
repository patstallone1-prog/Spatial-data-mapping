// Windows whole on one face of a bay, windows a photograph's reader passed over, and rows of houses with no slot between
// them (docs/177): the page's own rules, lifted out of it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import vm from "node:vm";

const page = (file) => readFileSync(new URL(`../src/smc/renderer/page/module/${file}`, import.meta.url), "utf8");
const shell = page("25-one-physical-visual-shell-shared.js"), boot = page("00-boot.js"), index = page("08-keeping-things-where-they-belong.js");
const fn = (source, name) => source.match(new RegExp(`function ${name}\\([^]*?\\n}`))[0];
const constant = (source, name) => source.match(new RegExp(`const ${name} = [^;]+;`))[0];

function front(ring, openings, extra = {}) {
  const fit = { a: [0, 0], b: [ring.width, 0], front_normal_enu: [0, -1], height_m: 9, width_m: ring.width, openings, ...extra };
  const c = vm.createContext({ frontageFitFor: () => fit, xy: (x, y) => [x, y] });
  vm.runInContext([constant(shell, "MISSED_WINDOW"), constant(shell, "BAY_WINDOW"), fn(shell, "completedFrontOpenings"), fn(shell, "frontFaces"),
    fn(shell, "windowsOnFaces"), fn(boot, "frontageNormalFor"), fn(shell, "frontageWindowsOnEdge")].join("\n"), c);
  const entry = { way: {}, local: ring.points };
  return ring.points.slice(0, -1).flatMap((a, i) => {
    const b = ring.points[i + 1], length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return (c.frontageWindowsOnEdge(entry, a, b, length, 0) || []).map((o) => ({ ...o, edge: i, length }));
  });
}
// (The street is at +z of the front here: the outline runs so that the front's outside is +z.) A bay of three sides on a flat wall.
const flat = { width: 10, points: [[0, 0], [10, 0], [10, -10], [0, -10], [0, 0]].reverse() };
const bay = { width: 10, points: [[0, 0], [3, 0], [4, 0.8], [6, 0.8], [7, 0], [10, 0], [10, -10], [0, -10], [0, 0]].reverse() };
const w = (id, u, width, v = 3, h = 1.4) => ({ id, kind: "window", u, v, w: width, h });

test("a window over a bay's corner stands whole on the side it is most on", () => {
  const out = front(bay, [w("a", 3.1, 0.6), w("b", 3.8, 1.0), w("c", 5.2, 1.1)]);
  assert.deepEqual(out.map((o) => o.id).sort(), ["a", "b", "c"]);
  for (const o of out) {
    assert.ok(o.frameLeft && o.frameRight, `${o.id} is whole`);
    assert.ok(o.u >= 0.099 && o.u + o.w <= o.length - 0.099, `${o.id} clears its corners`);
  }
  const face = out.filter((o) => o.id !== "a").sort((p, q) => p.u - q.u);
  assert.equal(face[0].edge, face[1].edge);
  assert.ok(face[1].u - face[0].u - face[0].w > 0.1, "wall between the two");
});

test("windows that do not fit a side are all made narrower alike", () => {
  const out = front(bay, [w("a", 3.9, 1.0), w("b", 5.05, 1.0)]);
  assert.equal(out.length, 2);
  assert.ok(Math.abs(out[0].w - out[1].w) < 1e-9 && out[0].w < 1.0 && out[0].w > 0.75);
});

test("one read as a single window across a whole bay is a window on each side of it", () => {
  const out = front(bay, [w("wide", 3.05, 3.9)]);
  assert.equal(new Set(out.map((o) => o.edge)).size, 3);
  assert.ok(out.every((o) => o.frameLeft && o.frameRight));
});

test("a window clear of its corners is where the photograph has it", () => {
  const out = front(bay, [w("a", 4.5, 1.0), w("flat", 1, 1.2)]);
  assert.ok(out.every((o) => !o.fittedToFace));
  assert.ok(Math.abs(out.find((o) => o.id === "flat").w - 1.2) < 1e-9);
});

test("two over one, in line and even: the missed one is put back", () => {
  const out = front(flat, [w("t1", 2, 1.2, 6), w("t2", 6.8, 1.2, 6), w("b1", 2.05, 1.2, 3)]);
  const made = out.filter((o) => o.inferredMissed);
  assert.equal(made.length, 1);
  assert.ok(Math.abs(made[0].v - 3) < 1e-9 && made[0].grade === "inferred_from_alignment");
});

test("nothing is added where the rows do not line up, the row is not even, or a door stands there", () => {
  const top = [w("t1", 2, 1.2, 6), w("t2", 6.8, 1.2, 6)];
  assert.equal(front(flat, [...top, w("b1", 3.2, 1.2, 3)]).filter((o) => o.inferredMissed).length, 0, "out of line");
  assert.equal(front(flat, [...top, w("b1", 2, 1.2, 1), { id: "d", kind: "door", u: 6.9, v: 0, w: 1, h: 2.2 }]).filter((o) => o.inferredMissed).length, 0, "a door");
  // A stair's small window beside a bay, on one storey only.
  const row = (v) => [w(`${v}a`, 4, 0.8, v), w(`${v}b`, 5, 0.8, v), w(`${v}c`, 6, 0.8, v)];
  assert.equal(front(flat, [...row(6), ...row(3), w("stair", 1, 0.45, 3, 0.8)]).filter((o) => o.inferredMissed).length, 0, "a stair window");
});

test("a window missing between one over it and one under it is put back, with no twin needed", () => {
  const top = [w("t1", 1, 1.2, 6.4), w("t2", 6.5, 1.0, 6.4)], low = [w("b1", 1, 1.2, 0.8), w("b2", 6.55, 1.0, 0.8)];
  const made = front(flat, [...top, w("m1", 1, 1.2, 3.6), ...low]).filter((o) => o.inferredMissed);
  assert.equal(made.length, 1);
  assert.ok(Math.abs(made[0].v - 3.6) < 1e-9 && Math.abs(made[0].h - 1.4) < 1e-9);
  // On one storey only (a stair's window), or over it alone: not enough.
  assert.equal(front(flat, [w("t1", 1, 1.2, 6.4), w("m1", 1, 1.2, 3.6), w("stair", 6.5, 0.5, 3.6, 0.8), w("b1", 1, 1.2, 0.8)]).filter((o) => o.inferredMissed).length, 0);
  assert.equal(front(flat, [w("t0", 3.6, 1, 6.4), ...top, w("m1", 1, 1.2, 3.6), w("b1", 1, 1.2, 0.8)]).filter((o) => o.inferredMissed).length, 0);
});

test("a photographed window straight over a door stays; a guessed one keeps its distance", () => {
  const c = vm.createContext({});
  vm.runInContext([constant(shell, "WINDOW_CLEAR_OF"), fn(shell, "windowTooNear"), "globalThis.near = windowTooNear;"].join("\n"), c);
  // 1547 Francisco: the door's reserved height ends 3.04 m up, the window's sill is at 3.12.
  const door = [{ u: 5.4, w: 1.9, v: 0, h: 3.04, kind: "door" }], pane = { u: 5.58, w: 2.17, v: 3.12, h: 2.5 };
  assert.equal(c.near({ ...pane, grade: "image_on_prior_geometry" }, door), false);
  assert.equal(c.near(pane, door), true);
  assert.equal(c.near({ ...pane, v: 2.6, grade: "image_on_prior_geometry" }, door), true, "not in the door itself");
  assert.equal(c.near({ ...pane, grade: "image_on_prior_geometry" }, [{ ...door[0], kind: "garage" }]), true, "a garage's rule is as it was");
});

test("every photographed front: no window folded round a corner of its house", () => {
  const data = JSON.parse(readFileSync(new URL("../docs/sf-corridor-3d.json", import.meta.url))), box = data.bbox;
  const lon = (box.west + box.east) / 2, lat = (box.south + box.north) / 2, fits = {};
  const folder = new URL("../docs/fits/sf-photo-fronts/", import.meta.url);
  for (const f of readdirSync(folder)) if (f.endsWith(".json")) Object.assign(fits, JSON.parse(readFileSync(new URL(f, folder))).buildings);
  const c = vm.createContext({ FRONTAGE_FITS: { schema: "kerbside.facade_fits/1", buildings: fits }, xy: (x, y) => [(x - lon) * 111320 * Math.cos(lat * Math.PI / 180), (y - lat) * 111320] });
  vm.runInContext([constant(shell, "MISSED_WINDOW"), constant(shell, "BAY_WINDOW"), fn(shell, "completedFrontOpenings"), fn(shell, "frontFaces"),
    fn(shell, "windowsOnFaces"), fn(boot, "frontageNormalFor"), fn(boot, "frontageFitFor"), fn(shell, "frontageWindowsOnEdge")].join("\n"), c);
  let houses = 0, split = 0;
  for (const way of data.ways) {
    if (way.kind !== "building" || !fits[way.osm_id]) continue;
    const local = way.points.map((p) => { const [x, y] = c.xy(...p); return [x, -y]; }), faces = [];
    for (let i = 0; i + 1 < local.length; i += 1) {
      const a = local[i], b = local[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.2) continue;
      for (const o of c.frontageWindowsOnEdge({ way, local }, a, b, L, 0) || []) faces.push({ ...o, way: [(b[0] - a[0]) / L, (b[1] - a[1]) / L] });
    }
    if (!faces.length) continue;
    houses += 1;
    // (Two lengths of one straight wall may share a window; two sides of a bay may not.)
    const byId = new Map(); for (const o of faces) byId.set(String(o.id), [...(byId.get(String(o.id)) || []), o]);
    if ([...byId.values()].some((parts) => parts.some((p) => p.way[0] * parts[0].way[0] + p.way[1] * parts[0].way[1] < 0.98))) split += 1;
  }
  assert.ok(houses > 800); assert.equal(split, 0);
});

// ---- houses wall to wall ----
function gaps(ways) {
  const from = index.indexOf("const FOOTPRINT_CELL = 60;"), to = index.indexOf("//: How far from a facade the pavement stops");
  const c = vm.createContext({ DATA: { ways }, PARK_STRUCTURES: [], HERO_BUILDINGS: [], mappedTubePortalBuilding: () => false, xy: (x, y) => [x, y] });
  vm.runInContext(`${index.slice(from, to)};globalThis.gaps = PARTY_GAPS; globalThis.at = buildingAt;`, c);
  return { list: [...c.gaps.values()].flat(), at: c.at };
}
const house = (id, x, width, extra = {}) => ({ kind: "building", osm_id: id, height_m: 9, points: [[x, 0], [x + width, 0], [x + width, 15], [x, 15], [x, 0]], ...extra });

test("a slot between two houses side by side is closed, and nothing goes into it", () => {
  const { list, at } = gaps([house(1, 0, 8), house(2, 8.7, 8)]);
  assert.equal(list.length, 1);
  assert.equal(at(8.35, -7)?.kind, "party_gap");
  assert.equal(at(4, -7)?.osm_id, 1);
});

test("a way between two houses stays: a wide one, one with a path mapped in it, and beside a car port", () => {
  assert.equal(gaps([house(1, 0, 8), house(2, 9.5, 8)]).list.length, 0);
  assert.equal(gaps([house(1, 0, 8), house(2, 9, 8), { kind: "path", points: [[8.5, -5], [8.5, 20]] }]).list.length, 0);
  assert.equal(gaps([house(1, 0, 8), house(2, 8.7, 8, { tags: { building: "carport" } })]).list.length, 0);
});

test("houses that touch have no slot to close", () => assert.equal(gaps([house(1, 0, 8), house(2, 8, 8)]).list.length, 0));
