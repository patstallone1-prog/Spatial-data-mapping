import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GARAGE, garageFrame, onFrame, bayDepth, outsideOpening, inWallPlane, garageBay, quadNormal, inRing, separateBays, bayOutline } from "../docs/garage-openings.mjs";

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
