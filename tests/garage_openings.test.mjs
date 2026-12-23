import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { GARAGE, garageFrame, onFrame, bayDepth, outsideOpening, inWallPlane, garageBay, quadNormal, inRing, separateBays, bayOutline, clearOfGarages, behindFront, DOOR_CLEAR_M } from "../docs/garage-openings.mjs";

//: The tests that need three run where the exporter is installed (tools/unreal, npm install); CI has not got it.
const skip = !existsSync(new URL("../tools/unreal/node_modules/three", import.meta.url));

// A house 8 m wide (x) and 10 m deep (y, plan north), its street wall along y = 0 facing south.
const ring = [[0, 0], [8, 0], [8, 10], [0, 10]];
const inside = (x, y) => inRing(x, y, ring);
const record = { a: [0, 0], b: [8, 0], t: 0.4, w: 2.74, h: 2.7, n: 180 };
const lerp = (a, b, t) => ({ p: a.p.map((v, i) => v + (b.p[i] - v) * t) });
// The street wall as the extrusion draws it: two triangles, page [x, y, z] (z = -plan y).
const H = 6;
const wall = [[[0, 0, 0], [8, 0, 0], [8, H, 0]], [[0, 0, 0], [8, H, 0], [0, H, 0]]];

test("the door stands exactly in its wall's plane, square to it, facing the street", () => {
  const f = garageFrame(record);
  assert.ok(f);
  // On the wall's line: no stand-off in front of it.
  assert.ok(Math.abs(onFrame(f, f.cx, f.cy).out) < 1e-12);
  assert.ok(Math.abs(f.cy - 0) < 1e-12);
  // Out of the building, which lies to the north.
  assert.ok(f.ny < -0.999 && Math.abs(f.nx) < 1e-9);
  assert.ok(Math.abs(f.u1 - f.u0 - f.width) < 1e-12 && f.u0 >= 0 && f.u1 <= 8);
  // A bearing a few degrees off the wall's normal still gives a door square to the wall.
  const g = garageFrame({ ...record, n: 187 });
  assert.ok(Math.abs(g.nx * g.ux + g.ny * g.uy) < 1e-12);
});

test("no wall is left behind the door: the opening is cut right through, and only the opening", () => {
  const f = garageFrame(record);
  const project = (q) => [onFrame(f, q.p[0], -q.p[2]).u, q.p[1]];
  const pieces = [];
  for (const tri of wall) {
    assert.ok(inWallPlane(f, tri));
    pieces.push(...outsideOpening(tri.map((p) => ({ p })), project, [f.u0, f.u1, 0, f.height], lerp));
  }
  const area = (P) => Math.abs(P.reduce((s, q, i) => { const r = P[(i + 1) % P.length]; const [a, b] = project(q), [c, d] = project(r); return s + a * d - c * b; }, 0)) / 2;
  const total = pieces.reduce((s, P) => s + area(P), 0);
  assert.ok(Math.abs(total - (8 * H - f.width * f.height)) < 1e-6, `wall left ${total}`);
  // Behind the door's middle, and anywhere in its opening, there is no wall.
  const covers = (u, v) => pieces.some((P) => {
    const Q = P.map(project);
    let s = 0;
    for (let i = 0; i < Q.length; i += 1) { const a = Q[i], b = Q[(i + 1) % Q.length]; const c = (b[0] - a[0]) * (v - a[1]) - (b[1] - a[1]) * (u - a[0]); if (c > 1e-9) s |= 1; else if (c < -1e-9) s |= 2; }
    return s !== 3;
  });
  for (const [du, dv] of [[0.5, 0.5], [0.05, 0.05], [0.95, 0.95], [0.5, 0.02]]) assert.ok(!covers(f.u0 + du * f.width, dv * f.height), `wall at ${du},${dv}`);
  // ... and the wall either side of it and above it is still there.
  assert.ok(covers(f.u0 - 0.3, 1) && covers(f.u1 + 0.3, 1) && covers(f.along, f.height + 0.3));
});

test("behind the opening is the garage: floor, sides, back and ceiling, inside the building, facing in", () => {
  const f = garageFrame(record);
  const depth = bayDepth(f, inside);
  assert.equal(depth, GARAGE.bay_m);
  const bay = garageBay(f, 0, depth);
  assert.deepEqual(bay.map((q) => q.kind).sort(), ["back", "ceiling", "floor", "side", "side"]);
  for (const { kind, q } of bay) {
    for (const [x, , z] of q) assert.ok(inRing(x + (x === 0 ? 1e-6 : 0), -z + 1e-6, ring) || Math.abs(z) < 1e-9, `${kind} corner outside`);
    // Facing into the garage: towards its middle.
    const n = quadNormal(q), mid = [f.cx - f.nx * depth / 2, f.height / 2, -(f.cy - f.ny * depth / 2)];
    const c = q.reduce((s, p) => s.map((v, i) => v + p[i] / 4), [0, 0, 0]);
    assert.ok(n[0] * (mid[0] - c[0]) + n[1] * (mid[1] - c[1]) + n[2] * (mid[2] - c[2]) > 0, `${kind} faces out`);
  }
  // A building too shallow to hold one has no opening cut (the door is drawn on the wall).
  assert.equal(bayDepth(f, (x, y) => inRing(x, y, [[0, 0], [8, 0], [8, 0.8], [0, 0.8]])), 0);
});

test("a garage's bay never reaches the far wall, nor another garage's opening", () => {
  // A building 6 m deep with a garage on each face, back to back.
  const deep = [[0, 0], [8, 0], [8, 6], [0, 6]], within = (x, y) => inRing(x, y, deep);
  const front = garageFrame({ a: [0, 0], b: [8, 0], t: 0.5, w: 2.7, h: 2.7, n: 180 });
  const back = garageFrame({ a: [8, 6], b: [0, 6], t: 0.5, w: 2.7, h: 2.7, n: 0 });
  for (const f of [front, back]) { f.depth = bayDepth(f, within); assert.ok(f.depth <= 6 - GARAGE.bay_back_m + 1e-9, `back at ${f.depth}`); }
  separateBays([front, back]);
  // Each other's opening is clear: no bay comes within a wall of the other face.
  for (const [f, other] of [[front, back], [back, front]]) {
    const far = Math.max(...bayOutline(f).map(([x, y]) => -onFrame(other, x, y).out));
    assert.ok(f.depth === 0 || -far < 0 || Math.min(...bayOutline(f).map(([x, y]) => -onFrame(other, x, y).out)) > 0.2, "clear of the other face");
  }
  const [A, B] = [bayOutline(front), bayOutline(back)];
  const yA = Math.max(...A.map((p) => p[1])), yB = Math.min(...B.map((p) => p[1]));
  assert.ok(yA <= yB + 1e-9, `bays overlap: ${yA} > ${yB}`);
  assert.ok(front.depth >= GARAGE.bay_min_m && back.depth >= GARAGE.bay_min_m, "both keep a garage");
});

test("the page draws every garage door from this frame, in the wall, and cuts its wall and builds its bay", () => {
  const read = (n) => readFileSync(new URL(`../src/smc/renderer/page/module/${n}`, import.meta.url), "utf8");
  const streets = read("09-where-openstreetmap-says-there-is.js"), roofs = read("12-what-a-roof-is-made.js");
  const facades = read("13-photographed-facades.js"), shell = read("25-one-physical-visual-shell-shared.js");
  const opens = read("31-garage-doors-that-open.js");
  // Set back in its opening (docs/108), as far as the shared frame says; the shell's reveal and the
  // fit check measure from the same recess.
  assert.ok(facades.includes("const GARAGE_RECESS_M = 0.25;") && facades.includes("const GARAGE_STANDOFF_M = -GARAGE_RECESS_M;"));
  assert.ok(shell.includes("GARAGE_RECESS_M") && opens.includes("Math.abs(off - GARAGE_RECESS_M) <= 0.01"));
  assert.ok(streets.includes("GARAGE_OPENINGS.garageFrame("));
  assert.ok(roofs.includes("cutGarageOpenings(") && roofs.includes("GARAGE_OPENINGS.garageBay("));
  assert.ok(shell.includes('kind: "garage"') && shell.includes("garageCutsOnEdge("));
  // An open door shows the garage itself: its merged copy is folded away, no dark plane painted on.
  assert.ok(opens.includes("setBatchedHomeVisible(`garage:${") && !opens.includes("PlaneGeometry(door.w * 0.97"));
});

test("a house's rooms stay behind its garage door: what stood in the recess is cut away, and nothing else", { skip }, async () => {
  const THREE = await import(new URL("../tools/unreal/node_modules/three/build/three.module.js", import.meta.url));
  const f = garageFrame(record); f.base = 0.2;
  const area = (g, keep = () => true) => {
    const p = g.getAttribute("position"), at = (k) => new THREE.Vector3().fromBufferAttribute(p, g.index ? g.index.getX(k) : k), n = g.index ? g.index.count : p.count;
    let s = 0;
    for (let k = 0; k < n; k += 3) { const t = new THREE.Triangle(at(k), at(k + 1), at(k + 2)); if (keep(t.getMidpoint(new THREE.Vector3()))) s += t.getArea(); }
    return s;
  };
  // (The street is south: page +z. The rooms lie at -z, and ran to 3 cm from the wall's face.)
  const deep = GARAGE.recess_m + DOOR_CLEAR_M;
  const floor = new THREE.PlaneGeometry(8, 5).rotateX(-Math.PI / 2).translate(4, 0.6, -0.03 - 2.5);
  const cut = clearOfGarages(THREE, floor, new THREE.Matrix4().elements, [f]);
  assert.ok(cut);
  assert.ok(Math.abs(area(cut) - (40 - f.width * (deep - 0.03))) < 1e-4, `floor left ${area(cut)}`);
  assert.equal(area(cut, (m) => m.x > f.u0 && m.x < f.u1 && m.z > -deep), 0);
  assert.equal(cut.getAttribute("uv").count, cut.getAttribute("position").count);
  // Where the new corners fall, the picture is where it was: u runs along x, 8 m of it.
  const p = cut.getAttribute("position"), uv = cut.getAttribute("uv");
  for (let i = 0; i < p.count; i += 1) assert.ok(Math.abs(uv.getX(i) - p.getX(i) / 8) < 1e-5);
  // A sideboard against that wall, set down by its own place: its back 25 cm goes, no more.
  const box = new THREE.BoxGeometry(1.2, 0.8, 0.5), at = new THREE.Matrix4().makeTranslation(f.cx, 1, -0.05 - 0.25);
  const left = clearOfGarages(THREE, box, at.elements, [f]).applyMatrix4(at); left.computeBoundingBox();
  assert.ok(Math.abs(left.boundingBox.max.z + deep) < 1e-5 && Math.abs(left.boundingBox.min.z + 0.55) < 1e-5);
  assert.deepEqual(clearOfGarages(THREE, box, at.elements, [f]).groups.map((g) => g.materialIndex), [0, 1, 2, 3, 5]);
  // Clear of the door, over its head or beside it: left alone.
  for (const [x, y, z] of [[f.cx, 1, -2], [f.cx, 4, -0.3], [f.u1 + 1, 1, -0.3]]) assert.equal(clearOfGarages(THREE, box, new THREE.Matrix4().makeTranslation(x, y, z).elements, [f]), null);
});

test("a garage goes where a shop front stands across it, and stays beside one", () => {
  const f = garageFrame(record);
  assert.ok(behindFront(f, [0, 0], [f.u0 + 0.5, 0]));
  assert.ok(!behindFront(f, [f.u1 + 0.05, 0], [8, 0]));
  assert.ok(!behindFront(f, [0, 10], [8, 10]));
});

test("a garage door is one door from both sides, its panels proud of both, its sign clear of them", () => {
  const page = (n) => readFileSync(new URL(`../src/smc/renderer/page/module/${n}`, import.meta.url), "utf8");
  assert.match(page("09-where-openstreetmap-says-there-is.js"), /MeshStandardMaterial\(\{ map, color: 0xffffff, roughness: 0.78, metalness: 0.0, side: THREE.DoubleSide/);
  assert.match(page("31-garage-doors-that-open.js"), /side: THREE.DoubleSide/);
  assert.match(page("25-one-physical-visual-shell-shared.js"), /\* g\.h, 0, \(u1 - u0\) \* g\.w, \(v1 - v0\) \* g\.h, 0\.024, mat/);
  assert.match(page("25c-front-planters-and-garage-signs.js"), /-GARAGE_RECESS_M \+ 0\.022/);
});

test("a garage that gets no opening has no door either: two at one corner, only one has its garage", { skip }, async () => {
  const THREE = await import(new URL("../tools/unreal/node_modules/three/build/three.module.js", import.meta.url));
  const G = await import(new URL("../docs/garage-openings.mjs", import.meta.url));
  const source = readFileSync(new URL("../src/smc/renderer/page/module/12-what-a-roof-is-made.js", import.meta.url), "utf8");
  const from = source.indexOf("const garageCutStats = "), to = source.indexOf("//: The garage behind an opening:");
  const make = new Function("THREE", "GARAGE_OPENINGS", "xy", "garageFrameFor", "window", `${source.slice(from, to)}; return cutGarageOpenings;`);
  // A narrow corner house, 3.4 m by 8 m: a door on its short front and one on its side, at the corner.
  const ring = [[0, 0], [3.4, 0], [3.4, 8], [0, 8]];
  const front = { a: ring[0], b: ring[1], t: 0.5, w: 2.4, n: 180 }, side = { a: ring[1], b: ring[2], t: 0.2, w: 2.4, n: 90 };
  const frameFor = (g) => { if (!g._frame) { g._frame = G.garageFrame(g); g._frame.base = 0; } return g._frame; };
  const cut = make(THREE, G, (x, y) => [x, y], frameFor, {});
  const walls = () => {
    const shape = new THREE.Shape(ring.map(([x, y]) => new THREE.Vector2(x, y)));
    return new THREE.ExtrudeGeometry(shape, { depth: 9, bevelEnabled: false }).rotateX(-Math.PI / 2);
  };
  const corner = { points: ring, garages: [front, side] };
  const got = cut(walls(), corner);
  assert.equal(got.frames.length, 1);
  assert.deepEqual(corner.garages.map((g) => g._frame), got.frames, "the doors left are the ones with an opening");
  // Too shallow a house for a garage: no opening, and no door on its solid wall.
  const thin = { points: ring.map(([x, y]) => [x, y / 8]), garages: [{ ...front, _frame: undefined }] };
  assert.equal(cut(walls(), thin), null);
  assert.deepEqual(thin.garages, []);
});

test("nothing is planted or fenced in the two metres before a garage door, cut in the kerb or not", async () => {
  const G = await import(new URL("../docs/garage-openings.mjs", import.meta.url));
  const source = readFileSync(new URL("../src/smc/renderer/page/module/13-photographed-facades.js", import.meta.url), "utf8");
  const from = source.indexOf("const GARAGE_APRON_M = "), to = source.indexOf("//: Beyond a driveway's side");
  const run = new Function("garageFrameFor", "DRIVEWAY_ZONES", "pointInRing", `${source.slice(from, to)}; return { noteGarageAprons, inDriveway };`);
  const { noteGarageAprons, inDriveway } = run((g) => G.garageFrame(g), [], () => false);
  // A house by a cell's corner, its door 2.4 m wide at x 8, facing south (page +z).
  noteGarageAprons([{ kind: "building", garages: [{ a: [4, 0], b: [12, 0], t: 0.5, w: 2.4, n: 180 }] }]);
  for (const [x, z] of [[8, 0.1], [6.7, 1], [9.3, 1.9]]) assert.ok(inDriveway(x, z), `${x},${z}`);
  for (const [x, z] of [[8, 2.4], [6.3, 1], [8, -1]]) assert.ok(!inDriveway(x, z), `${x},${z}`);
});
