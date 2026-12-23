// The rooms' woodwork and the open doorways (docs/room-trim.mjs, docs/154-room-trim.md).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";
import { TRIM_LOOKS, liningOf, trimGeometry, trimLook, trimMaterial, trimMeshes, trimPlan } from "../docs/room-trim.mjs";
import { buildInferredHouse } from "../docs/inferred-interiors/renderer.mjs";
import { applyLayoutRules } from "../docs/inferred-interiors/layout-rules.mjs";
import { canShopStore, canWalkStore, storeFixtures } from "../docs/city/store-room.mjs";

globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => ({ addColorStop() {} })), set: (t, k, v) => { t[k] = v; return true; } }) }) };

const LOOK = { shape: "painted", tone: "linen", floorTone: null };
// Two rooms, 8 by 6, a wall across the middle with a doorway in it.
const two = (over = {}) => trimPlan({ outline: [[[0, 0], [8, 0], [8, 6], [0, 6]]], ceiling: 2.6,
  walls: [{ a: [4, 0], b: [4, 2], thick: 0.1, ea: 0.05, eb: 0 }, { a: [4, 3], b: [4, 6], thick: 0.1, ea: 0, eb: 0.05 }],
  openings: [{ a: [4, 2], b: [4, 3], width: 1, height: 2.1, thick: 0.1, type: "doorway" }], ...over }, LOOK);
const runs = (plan, kind) => plan.runs.filter((r) => r.kind === kind);

test("a doorway is cased on both sides, lined through the wall, with the wall closed over it", () => {
  const p = two();
  assert.equal(p.openings.length, 1); assert.equal(p.headers.length, 1);
  const [d] = p.openings;
  assert.ok(Math.abs(d.lo - 0.5) < 1e-6 && Math.abs(d.hi - 0.5) < 1e-6);
  for (const j of d.jambs) for (const leg of j.legs) assert.ok(leg > 0.07, "a casing leg on each face of each side");
  const G = trimGeometry(p), at = [];
  for (let i = 0; i < G.wood.position.length; i += 3) at.push(G.wood.position.slice(i, i + 3));
  // Past both faces of the wall, and nothing left standing in the way itself.
  assert.ok(at.some(([x, y, z]) => x < 3.94 && y > 2 && y < 2.3 && z > 1.8 && z < 3.2) && at.some(([x, y, z]) => x > 4.06 && y > 2 && y < 2.3 && z > 1.8 && z < 3.2));
  assert.ok(!at.some(([x, y, z]) => Math.abs(x - 4) < 0.2 && z > 2.05 && z < 2.95 && y < 2.0), "the way through is clear");
});

test("the base stops under the casing and not across the doorway; the crown runs on over it", () => {
  const p = two();
  for (const r of runs(p, "base")) for (const { s, p: u0, q } of r.pieces) for (const u of [u0, q]) {
    const x = s.a[0] + s.ux * u, z = s.a[1] + s.uz * u;
    if (Math.abs(x - 4) < 0.06) assert.ok(z < 2 - 0.05 || z > 3 + 0.05, `base ends at ${z}`);
  }
  const crowns = runs(p, "crown");
  assert.equal(crowns.length, 2, "one round each room");
  assert.ok(crowns.every((r) => r.closed));
});

test("pieces meet at every corner in one mitre, with no gap", () => {
  const p = two();
  for (const r of runs(p, "crown")) r.pieces.forEach((a, i) => {
    const b = r.pieces[(i + 1) % r.pieces.length];
    assert.ok(Math.hypot(a.s.b[0] - b.s.a[0], a.s.b[1] - b.s.a[1]) < 1e-9);
    assert.deepEqual(a.mb, b.ma, "the same mitre from both sides");
    // It is the corner's own: each face carried out by one, they cross there.
    assert.ok(Math.abs(a.mb[0] * a.s.nx + a.mb[1] * a.s.nz - 1) < 1e-6 && Math.abs(b.ma[0] * b.s.nx + b.ma[1] * b.s.nz - 1) < 1e-6);
  });
});

test("nothing is laid across floor-length glass, a bay's opening or the street door", () => {
  const p = two({ gaps: [{ p: [1, 0], q: [3, 0], y0: 0, y1: 2.2 }, { p: [5, 0], q: [7, 0], y0: 0.8, y1: 2 }], doors: [{ p: [0, 4], q: [0, 5], h: 2.1 }] });
  const on = (kind, x, z) => runs(p, kind).some((r) => r.pieces.some(({ s, p: a, q: b }) => { const u = (x - s.a[0]) * s.ux + (z - s.a[1]) * s.uz; return Math.abs((x - s.a[0]) * s.nx + (z - s.a[1]) * s.nz) < 0.01 && u > a && u < b; }));
  assert.ok(!on("base", 2, 0) && on("crown", 2, 0));
  assert.ok(on("base", 6, 0), "under a window with a sill it goes on");
  assert.ok(!on("base", 0, 4.5) && on("base", 0, 3.5) && p.doors.length === 1);
});

test("a wall's end is wrapped in wood, a corner that stands out is guarded, and a half wall capped", () => {
  const p = trimPlan({ outline: [[[0, 0], [8, 0], [8, 6], [0, 6]]], walls: [{ a: [4, 0], b: [4, 2], thick: 0.1, ea: 0.05, eb: 0 }, { a: [6, 6], b: [6, 4], thick: 0.1, ea: 0.05, eb: 0, top: 1.1 }], ceiling: 2.6 }, LOOK);
  assert.equal(p.ends.length, 2);
  assert.deepEqual(p.ends.map((e) => e.h).sort(), [1.1, 2.6]);
  assert.deepEqual(p.caps.map((w) => w.top), [1.1]);
  const L = trimPlan({ outline: [[[0, 0], [8, 0], [8, 3], [4, 3], [4, 6], [0, 6]]], ceiling: 2.6 }, LOOK);
  assert.equal(L.corners.filter((c) => !c.inside).length, 1);
  assert.equal(L.corners.filter((c) => c.inside).length, 5);
});

test("each home one look, by its style and number; shops a plainer one; one material a tone", () => {
  const homes = new Set(); for (let i = 0; i < 60; i += 1) homes.add(JSON.stringify(trimLook({ id: `osm-${100000 + i * 37}`, style: i % 2 ? "traditional" : "contemporary" })));
  assert.ok(homes.size >= 7, `${homes.size} looks`);
  assert.deepEqual(trimLook({ id: "osm-123456", style: "traditional" }), trimLook({ id: "osm-123456", style: "traditional" }));
  const shop = trimLook({ id: "retail-osm-219058329", usage: "retail" });
  assert.equal(shop.shape, "shop"); assert.ok(shop.floorTone);
  assert.ok(Math.max(...TRIM_LOOKS.shop.crown.map((q) => q[1])) < 0.04, "no ornate crown in a shop");
  assert.equal(trimMaterial(THREE, "linen"), trimMaterial(THREE, "linen"));
  assert.ok(trimMaterial(THREE, "oak").userData.kbIndoor);
  assert.equal(trimMeshes(THREE, two(), LOOK).length, 1, "a storey's trim is one mesh");
  assert.equal(trimMeshes(THREE, two(), shop).length, 2, "and one more for a rubber base");
});

// A spread of the stored layouts, every kind there is.
const DIR = new URL("../docs/", import.meta.url);
const files = ["inferred-interiors", "inferred-restaurants", "inferred-residential", "inferred-stores"].flatMap((d) => {
  const all = fs.readdirSync(new URL(d, DIR), { recursive: true }).filter((f) => f.endsWith(".json")).sort(), step = Math.max(1, Math.floor(all.length / 14));
  return all.filter((_, i) => i % step === 0).map((f) => new URL(`${d}/${f}`, DIR));
});
test("the stored houses, flats, shops and restaurants: no door leaf in any, every doorway open, walkable and cased", () => {
  let houses = 0, ways = 0, cased = 0, blocked = 0;
  for (const file of files) {
    let house = JSON.parse(fs.readFileSync(file, "utf8")); if (!house.storeys) continue;
    house = applyLayoutRules(house); for (const f of house.storeys) f.objects = [];
    houses += 1;
    const built = buildInferredHouse(THREE, house, { wallHeight: 4.5, exterior: false, ceilings: true, entranceDoors: false });
    assert.equal(built.doors.length, 0, `${house.id}: a door leaf inside`);
    built.group.traverse((o) => { assert.notEqual(o.userData?.surface, "detailed_door"); if (o.userData?.surface === "room_trim") for (const v of o.geometry.attributes.position.array) if (!Number.isFinite(v)) assert.fail(`${house.id}: a broken face`); });
    assert.equal(built.trims.length, house.storeys.length);
    for (const [k, f] of house.storeys.entries()) {
      const p = built.trims[k], lines = built.segments.filter((s) => s.level === f.level).map((s) => s.line);
      for (const o of f.openings) {
        if (o.entrance || !(o.leaf_count || o.type === "doorway")) continue;
        ways += 1;
        const [a, b] = [o.segment.coordinates[0], o.segment.coordinates.at(-1)], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], L = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L;
        // Straight through its middle, 40 cm either side: no wall across the way.
        const p0 = [m[0] - nx * 0.4, m[1] - nz * 0.4], p1 = [m[0] + nx * 0.4, m[1] + nz * 0.4];
        const side = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
        if (lines.some(([x, z, xx, zz]) => side(p0, p1, [x, z]) !== side(p0, p1, [xx, zz]) && side([x, z], [xx, zz], p0) !== side([x, z], [xx, zz], p1))) blocked += 1;
        if (p.openings.some((d) => { const x = m[0] - d.c[0], z = m[1] - d.c[1], u = x * d.ux + z * d.uz; return Math.abs(x * d.vx + z * d.vz) < 0.13 && u > -d.lo && u < d.hi; })) cased += 1;
      }
    }
  }
  assert.ok(houses > 40 && ways > 200, `${houses} houses, ${ways} ways`);
  assert.ok(blocked <= ways * 0.01, `${blocked} of ${ways} ways have a wall across them`);
  assert.ok(cased >= ways * 0.98, `${cased} of ${ways} ways are cased`);
});

test("a house's own lining: its windows, garage and street door are holes in the trim's walls", () => {
  const local = [[0, 0], [10, 0], [10, 8], [0, 8], [0, 0]];
  const face = { edge: 0, a: [0, 0], length: 10, ux: 1, uz: 0, nx: 0, nz: 1, panels: [[0, 0, 2, 3], [2, 0, 4, 1], [2, 2.2, 4, 3], [4, 0, 7, 3], [8, 0, 10, 3], [7, 2.1, 8, 3]] };
  const entry = { local, doors: [{ edge: 0, t0: 0.7, t1: 0.8, nx: 0, nz: 1, leafGround: 0 }], homeShell: { liningFaces: [face] } };
  const L = liningOf(entry, (p) => p, 0);
  assert.ok(L.rings[0].every(([x, z]) => x > 0.07 && z > 0.07 && x < 9.93 && z < 7.93));
  assert.equal(L.doors.length, 1);
  assert.ok(L.gaps.every((g) => Math.abs(g.p[1] - 0.08) < 1e-9), "on the lining's own face");
  const open = (x, y) => L.gaps.some((g) => x > g.p[0] && x < g.q[0] && y > g.y0 && y < g.y1);
  assert.ok(open(3, 1.5) && !open(3, 0.5) && !open(3, 2.5), "the window, not its sill or head");
  assert.ok(open(7.5, 1.2) && !open(7.5, 2.5) && !open(1, 1.2) && !open(9, 1.2), "the door, not the wall beside it");
});

test("a shop's stock room is through an open way, cased; you may walk in, shoppers do not", () => {
  const plan = { width: 10, depth: 16, doorX: 0, floorEnd: 12, program: "grocery", shelves: [], fixtures: [{ role: "partition", x: 0, z: 12, w: 10, d: 0.12, door: 3 }] };
  const g = storeFixtures(THREE, plan, {});
  const trim = []; g.traverse((o) => { if (o.userData?.surface === "room_trim") trim.push(o); });
  assert.equal(trim.length, 1, "one mesh, its two colours in it"); assert.ok(trim[0].userData.count.casing > 40);
  for (let z = 11; z < 13; z += 0.1) assert.ok(canWalkStore(plan, 3, z), `through at ${z}`);
  assert.ok(!canWalkStore(plan, 0, 12) && !canShopStore(plan, 3, 13) && canShopStore(plan, 3, 11));
  // Nothing stands in it to be bumped into.
  g.traverse((o) => { if (o.userData?.store_fixture === "partition") assert.ok(Math.abs(o.position.x - 3) > o.userData.size_m[0] / 2 + 0.4); });
});

test("outside walls meet at any corner without standing into the room, and a stairwell's edges share no plane", () => {
  const house = applyLayoutRules(JSON.parse(fs.readFileSync(new URL("../docs/inferred-residential/residential-osm-259928418.json", import.meta.url), "utf8")));
  for (const f of house.storeys) f.objects = [];
  const T = 0.16, built = buildInferredHouse(THREE, house, { wallHeight: 4.5, exterior: true, ceilings: true, exteriorThickness: T }); built.group.updateMatrixWorld(true);
  const ring = house.storeys[0].footprint.coordinates[0].slice(0, -1), n = ring.length;
  const reach = ring.map((c, i) => { const p = ring[(i - 1 + n) % n], q = ring[(i + 1) % n], a = Math.atan2(c[1] - p[1], c[0] - p[0]), b = Math.atan2(q[1] - c[1], q[0] - c[0]), turn = Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a))); return T / 2 * Math.tan(turn / 2); });
  let seen = 0;
  built.group.traverse((o) => {
    const t = o.userData?.editorTarget; if (t?.type !== "exterior" || t.level !== 0 || !o.isMesh || !o.geometry.parameters?.width) return;
    const { width, depth } = o.geometry.parameters;
    for (const x of [-width / 2, width / 2]) for (const z of [-depth / 2, depth / 2]) {
      // (How far past its own edge's nearer end, along the edge.)
      const p = new THREE.Vector3(x, 0, z).applyMatrix4(o.matrixWorld), c = ring[t.edge], q = ring[(t.edge + 1) % n], L = Math.hypot(q[0] - c[0], q[1] - c[1]), u = ((p.x - c[0]) * (q[0] - c[0]) + (p.z - c[1]) * (q[1] - c[1])) / L;
      const i = u < 0 ? t.edge : u > L ? (t.edge + 1) % n : -1; if (i < 0) continue;
      seen += 1; assert.ok(Math.max(-u, u - L) <= reach[i] + 0.002, `corner ${i}: ${Math.max(-u, u - L).toFixed(3)} past, ${reach[i].toFixed(3)} is enough`);
    }
  });
  assert.ok(seen > 8, `${seen} wall ends looked at`);
  const holes = (surface, k) => { const out = []; built.group.traverse((o) => { if (o.userData?.surface === surface) out.push(o.geometry.parameters.shapes.holes.map((h) => h.getPoints().map((p) => [p.x, p.y]))); }); return out[k]; };
  const over = holes("subfloor", 1)[0], under = holes("ceiling", 0)[0]; assert.ok(over && under);
  const box = (r) => [0, 1].map((k) => Math.max(...r.map((p) => p[k])) - Math.min(...r.map((p) => p[k])));
  assert.ok(box(over)[0] > box(under)[0] + 0.015 && box(over)[1] > box(under)[1] + 0.015);
});
