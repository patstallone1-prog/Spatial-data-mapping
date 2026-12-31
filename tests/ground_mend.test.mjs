// A finished export's ground and nets put right without the page (tools/unreal/ground_mend.mjs, docs/202).
import assert from "node:assert/strict";
import { test } from "node:test";
import { MENDED, Ground, sodsLeft, climbOf, cutUnder, lowCabinets, wallLines, asNet, standOn, backEdges, footDown, gentle, hang, letDown, mendTile, offLots, sidesOf, outOfLawns, outOfRooms, panelsOf, raise, rampOf, refine, runsOf } from "../tools/unreal/ground_mend.mjs";

//: A flat rectangle at height y(x, z), as the tool holds a mesh.
const sheet = (x0, z0, x1, z1, y, step = 2) => {
  const soup = { names: ["POSITION", "NORMAL"], sizes: [3, 3], starts: [0, 3], at: 0, V: [], T: [] }, h = typeof y === "function" ? y : () => y, nx = Math.max(1, Math.round((x1 - x0) / step)), nz = Math.max(1, Math.round((z1 - z0) / step));
  for (let i = 0; i <= nx; i += 1) for (let j = 0; j <= nz; j += 1) { const x = x0 + (x1 - x0) * i / nx, z = z0 + (z1 - z0) * j / nz; soup.V.push([x, h(x, z), z, 0, 1, 0]); }
  for (let i = 0; i < nx; i += 1) for (let j = 0; j < nz; j += 1) { const a = i * (nz + 1) + j, b = a + nz + 1; soup.T.push([a, b, b + 1], [a, b + 1, a + 1]); } return soup;
};
const area = (s) => s.T.reduce((m, [a, b, c]) => { const [p, q, r] = [a, b, c].map((v) => s.V[v]); return m + Math.abs((q[0] - p[0]) * (r[2] - p[2]) - (q[2] - p[2]) * (r[0] - p[0])) / 2; }, 0);
const world = (parts) => { const g = new Ground(); for (const [n, s] of parts) g.add(n, s); return g; };

test("split triangles keep the ground whole and leave no crack", () => {
  const s = sheet(0, 0, 8, 8, 0); refine(s, 0.5, (x, z, r) => x - r < 3); assert.ok(Math.abs(area(s) - 64) < 1e-9);
  const n = new Map(); for (const t of s.T) for (let k = 0; k < 3; k += 1) { const e = [t[k], t[(k + 1) % 3]].sort((a, b) => a - b).join(); n.set(e, (n.get(e) || 0) + 1); }
  const rim = [...n].filter(([, c]) => c === 1).every(([e]) => { const [p, q] = e.split(",").map((v) => s.V[v]); return [0, 8].some((v) => (p[0] === v && q[0] === v) || (p[2] === v && q[2] === v)); }); assert.ok(rim, "an edge inside has one face only");
});
test("a car park's way out: the walk level with the gutter, a finger over the asphalt behind the kerb, through its whole depth, up again either side", () => {
  const s = sheet(-10, 0, 10, 3, 0.18); letDown(s, [{ x: 0, z: 0, ox: 0, oz: 1, w: 5, depth: 3.3 }], () => 0);
  for (const [x, y, z] of s.V) { if (Math.abs(x) <= 2.5) assert.ok(Math.abs(y - 0.062 - 0.02 * Math.min(1, z / 0.3)) < 1e-6); if (Math.abs(x) >= 3.5) assert.equal(y, 0.18); }
});
test("paving a hand below the walk comes up to it, a lawn's does not, and none in a house", () => {
  const walk = sheet(0, 0, 10, 3, 0.18), under = sheet(0, 0, 10, 12, 0.01), lawn = sheet(6, 3, 10, 12, 0.02), g = world([["walk", walk], ["walk_fill_underlay", under], ["yard", lawn]]);
  const edges = backEdges([walk], g); assert.ok(edges.length); raise(under, edges, g, { inHouse: (x, z) => x < 2 && z > 4 });
  const top = world([["walk_fill_underlay", under]]); assert.ok(Math.abs(top.top(4, 4, -1, 1)[0] - 0.18) < 0.005); assert.ok(top.top(8, 5, -1, 1)[0] < 0.02); assert.ok(top.top(1, 6, -1, 1)[0] < 0.02);
  assert.ok(Math.abs(top.top(4, 11, -1, 1)[0] - 0.01) < 0.005, "far from the walk it lies where it lay");
  // What does not rise stays as coarse as it was, and no wall stands between two raised pieces.
  assert.ok(under.T.length < 1600, `${under.T.length} faces`); const upright = under.T.filter((t) => { const [p, q, r] = t.map((v) => under.V[v]); return Math.abs((q[0] - p[0]) * (r[2] - p[2]) - (q[2] - p[2]) * (r[0] - p[0])) < 1e-9; });
  for (const t of upright) { const x = t.reduce((m, v) => m + under.V[v][0], 0) / 3, z = t.reduce((m, v) => m + under.V[v][2], 0) / 3; assert.ok(!(x > 3 && x < 5 && z > 3.7 && z < 6), "a wall inside the raised paving"); }
});
//: A square's file with these meshes, as readTile gives it.
const file = (meshes) => {
  const doc = { nodes: [], meshes: [], accessors: [], materials: [], bufferViews: [{}], scenes: [{ nodes: [] }] }, data = [], put = (type, list, Kind = Float32Array) => { data.push(new Kind(list)); return doc.accessors.push({ bufferView: 0, componentType: Kind === Float32Array ? 5126 : 5125, count: list.length / { SCALAR: 1, VEC3: 3 }[type], type }) - 1; };
  for (const [surface, s] of meshes) { const primitives = [{ attributes: { POSITION: put("VEC3", s.V.flatMap((v) => v.slice(0, 3))), NORMAL: put("VEC3", s.V.flatMap((v) => v.slice(3, 6))) }, indices: put("SCALAR", s.T.flat(), Uint32Array), material: doc.materials.push({ name: surface, pbrMetallicRoughness: {} }) - 1 }];
    doc.scenes[0].nodes.push(doc.nodes.push({ mesh: doc.meshes.push({ primitives }) - 1, extras: { surface, material_key: surface } }) - 1); }
  return { doc, data };
};
const fence = (x0, x1, h) => { const s = { V: [], T: [] }; for (let i = 0; i <= 4; i += 1) { const x = x0 + (x1 - x0) * i / 4; s.V.push([x, 0, 0, 0, 0, 1], [x, h, 0, 0, 0, 1]); if (i) s.T.push([i * 2 - 2, i * 2, i * 2 + 1], [i * 2 - 2, i * 2 + 1, i * 2 - 1]); } return s; };
test("a square with a net and no metal gets posts and bars; the holes in a net and in a board fence are closed in their own make", () => {
  const f = file([["terrain", sheet(-2, -4, 30, 4, 0)], ["fence:chainlink", fence(0, 4, 2)], ["fence:board", fence(20, 24, 1.8)]]), faces = (n) => f.doc.nodes.filter((q) => q.extras.surface === n && q.mesh !== undefined).reduce((m, q) => m + f.doc.accessors[f.doc.meshes[q.mesh].primitives[0].indices].count / 3, 0);
  const { stats } = mendTile(f, { holes: [{ a: [4, 0], b: [6.5, 0], y: 0, h: 2, net: true, to: "wall" }, { a: [24, 0], b: [26, 0], y: 0, h: 1.8, net: false, to: "wall" }, { a: [60, 9], b: [62, 9], y: 0, h: 2, net: true, to: "end" }] });
  assert.equal(stats.closed, 2); assert.equal(stats.not_found, 1, "no net put up where none stands"); assert.ok(faces("fence:chainlink") > 8 && faces("fence:board") > 8); assert.ok(faces("fence:chainlink_post") > 0 && stats.posts >= 5);
  assert.ok(f.doc.scenes[0].nodes.includes(f.doc.nodes.findIndex((q) => q.extras.surface === "fence:chainlink_post")), "it is in the scene");
});
test("the walk's squares under a lawn go, those beside it stay", () => {
  const walk = sheet(0, 0, 10, 4, 0.1, 1), lawn = sheet(4, 0, 10, 4, 0.11); const gone = outOfLawns(walk, world([["yard", lawn]])); assert.ok(gone > 20 && gone <= 24.001); assert.ok(Math.abs(area(walk) - (40 - gone)) < 1e-9);
});
test("a net's foot goes into the ground drawn there; its bar lies on its top; its posts stand at even distances", () => {
  const hill = (x) => Math.sin(x / 4), net = { names: ["POSITION", "NORMAL"], sizes: [3, 3], starts: [0, 3], at: 0, V: [], T: [], fresh: [0, 0, 0, 0, 0, 0] };
  for (let i = 0; i <= 16; i += 1) net.V.push([i * 0.75, hill(i * 0.75), 0, 0, 0, 1], [i * 0.75, hill(i * 0.75) + 2, 0, 0, 0, 1]); for (let i = 0; i < 16; i += 1) net.T.push([i * 2, i * 2 + 2, i * 2 + 3], [i * 2, i * 2 + 3, i * 2 + 1]);
  const ground = world([["terrain", sheet(-2, -2, 14, 2, (x) => hill(x) - 0.4, 0.5)]]), runs = runsOf(panelsOf(net).panels); assert.equal(runs.length, 1); assert.equal(runs[0].length, 17);
  assert.equal(footDown(net, ground), 17); for (let i = 0; i <= 16; i += 1) assert.ok(net.V[i * 2][1] <= hill(i * 0.75) - 0.45);
  const metal = { ...net, V: [], T: [] }, stats = { rails: 0, posts: 0 }; hang(metal, runs, stats); assert.equal(stats.posts, 6); assert.ok(stats.rails > 2);
  for (const [x, y] of metal.V.filter((v) => v[1] > hill(v[0]) + 1.9 && v[1] < hill(v[0]) + 2.05)) assert.ok(Math.abs(y - hill(x) - 2) < 0.05);
});
test("ground over a room's boards goes, inside its house only; what lies under the boards or over a slab alone stays", () => {
  const boards = world([["boards", sheet(0, 0, 6, 6, 1)], ["slab", sheet(8, 0, 12, 6, 1)]]), inHouse = (x) => x < 5;
  const over = sheet(-2, 0, 12, 6, 1.05); const gone = outOfRooms(over, boards, inHouse), left = world([["walk", over]]);
  assert.ok(gone > 26 && gone < 30.5, `${gone} m2`); assert.equal(left.top(3, 3, 0, 2), null); for (const x of [-1, 5.5, 10]) assert.ok(left.top(x, 3, 0, 2), `at ${x}`);
  const under = sheet(0, 0, 6, 6, 0.9), n = under.T.length; assert.equal(outOfRooms(under, boards), 0); assert.equal(under.T.length, n);
});
test("a lot that falls away below the street stays as it is: on steep ground raised paving would only be steeper", () => {
  const fall = (x, z) => (z <= 3 ? 0.08 : 0.08 - (z - 3)), walk = sheet(0, 0, 10, 3, 0.18), lot = sheet(0, 0, 10, 12, fall, 1), g = world([["walk", walk], ["inferred:paving", lot]]);
  const all = backEdges([walk], g), edges = gentle([lot], all, g, { inHouse: () => false }); assert.ok(all.length); assert.equal(edges.length, 0); raise(lot, edges, g, { inHouse: () => false });
  const top = world([["inferred:paving", lot]]); for (const z of [3.02, 4.1, 5, 6, 9]) assert.ok(Math.abs(top.top(5, z, -20, 1)[0] - fall(5, z)) < 0.02, `${z} m out it lies where it lay`);
  const flat = sheet(0, 0, 10, 12, 0.03, 1), h = world([["walk", walk], ["inferred:paving", flat]]); assert.equal(gentle([flat], backEdges([walk], h), h, { inHouse: () => false }).length, backEdges([walk], h).length, "on even ground every edge is mended");
});
test("the patch's surfaces are known by the export's names and by Unreal's, which has an underscore for the colon", () => {
  const keep = new RegExp(MENDED); for (const s of ["fence:chainlink", "fence:board_tall", "fence:court", "park:garden_fence", "park:playground_fence", "inferred:paving", "walk_underlay", "yard", "kerb"]) assert.ok(keep.test(s) && keep.test(s.replace(":", "_")), s);
  for (const s of ["fence:gate", "inferred:stairs", "inferred_storefront", "building", "yard_light"]) assert.ok(!keep.test(s), s);
});
test("the net over a court's way in stays up: only a foot near the ground is let down to it", () => {
  const over = fence(0, 4, 2), low = fence(6, 10, 2); for (const v of over.V) v[1] += 2.2; for (const v of low.V) v[1] += 0.4; const g = world([["terrain", sheet(-2, -4, 12, 4, 0)]]); Object.assign(over, { names: ["POSITION", "NORMAL"], sizes: [3, 3], starts: [0, 3], at: 0 }); Object.assign(low, { names: ["POSITION", "NORMAL"], sizes: [3, 3], starts: [0, 3], at: 0 });
  assert.equal(footDown(over, g), 0); assert.ok(Math.min(...over.V.map((v) => v[1])) > 2.1); assert.equal(footDown(low, g), 5); assert.ok(Math.min(...low.T.flat().map((i) => low.V[i][1])) < 0);
});
test("the walk's squares over a car park's edge are cut back to its line; a walk a car park lies under for good stays", () => {
  // Whole squares of 1 m along a line that runs across them: the car park begins at z = 3 + 0.05 x and is under the walk only there.
  const edge = (x) => 3 + 0.05 * x, lot = { names: ["POSITION", "NORMAL"], sizes: [3, 3], starts: [0, 3], at: 0, V: [[0, 0, edge(0), 0, 1, 0], [10, 0, edge(10), 0, 1, 0], [10, 0, 12, 0, 1, 0], [0, 0, 12, 0, 1, 0]], T: [[0, 2, 1], [0, 3, 2]] };
  const walk = sheet(0, 0, 10, 4, 0.1, 1); walk.T = walk.T.filter((t) => { const at = (k) => t.reduce((m, i) => m + walk.V[i][k], 0) / 3; return at(2) < 3 || Math.floor(at(0)) % 2; });
  const g = world([["walk", walk], ["parking_lot", lot]]), alone = new Ground(1); alone.add("lot", lot); const cut = offLots(walk, alone, sidesOf(lot), g, () => false);
  assert.ok(Math.abs(cut - 3.6) < 0.15, `${cut} m2 of 3.6`); const left = world([["walk", walk]]); for (let x = 1.03; x < 10; x += 0.13) { if (Math.floor(x) % 2) assert.ok(left.top(x, edge(x) - 0.03, 0, 1), `walk up to the line at ${x}`); assert.equal(left.top(x, edge(x) + 0.03, 0, 1), null, `none past it at ${x}`); }
  const wide = sheet(0, 0, 10, 4, 0.1, 1), under = sheet(0, -6, 10, 12, 0), h = world([["walk", wide], ["parking_lot", under]]), all = new Ground(1); all.add("lot", under); assert.equal(offLots(wide, all, sidesOf(under), h, () => false), 0);
});
test("a lowered walk stays over the asphalt laid under it", () => {
  const s = sheet(-10, 0, 10, 3, 0.18); letDown(s, [{ x: 0, z: 0, ox: 0, oz: 1, w: 5, depth: 3.3 }], () => 0, 0, (x) => (Math.abs(x) < 1 ? 0.125 : null)); for (const [x, y] of s.V) if (Math.abs(x) < 0.9) assert.ok(y > 0.12 && y < 0.13); else if (Math.abs(x) > 1 && Math.abs(x) <= 2.5) assert.ok(y < 0.09);
});
test("a straight edge over a car park stays, and so does one with too little walk behind it", () => {
  const lot = sheet(0, 3, 10, 9, 0), dug = () => { const g = new Ground(1); g.add("lot", lot); return g; };
  for (const [name, walk] of [["straight, 1 m over the car park", sheet(0, 0, 10, 4, 0.1, 1)], ["a saw, but 1 m of walk behind the line", (() => { const s = sheet(0, 2, 10, 2, 0.1, 1); s.T = s.T.filter((t) => { const x = t.reduce((m, i) => m + s.V[i][0], 0) / 3, z = t.reduce((m, i) => m + s.V[i][2], 0) / 3; return z < 3 || Math.floor(x) % 2; }); return s; })()]]) assert.equal(offLots(walk, dug(), sidesOf(lot), world([["walk", walk], ["parking_lot", lot]]), () => false), 0, name);
});
test("a way out is one even ramp from the street's own height, from where its kerb really begins, over what is laid behind it", () => {
  // The street 6 cm over the soil, the kerb a metre before the noted point, a car park's asphalt under the walk from 2 m on, 14 cm over the soil.
  const top = (x, z) => (z < -1 ? [0.06, "road"] : [0.2, "walk"]), m = { x: 0, z: 0, ox: 0, oz: 1, w: 5, depth: 4 }, ramp = { ...m, ...rampOf(m, top, () => 0.06, () => 0, (x, z) => (z > 2 ? 0.16 : null)) };
  assert.ok(ramp.front < -0.9 && ramp.front > -1.15); const s = sheet(-6, -1, 6, 4, 0.2); letDown(s, [ramp], () => 0, 0, (x, z) => (z > 2 ? 0.16 : null)); const rows = s.V.filter(([x]) => Math.abs(x) < 0.3).sort((a, b) => a[2] - b[2]);
  assert.ok(rows[0][1] < 0.075, `at the kerb it is down at the street: ${rows[0][1]}`); for (let i = 1; i < rows.length; i += 1) { const run = rows[i][2] - rows[i - 1][2]; assert.ok(run < 0.05 || (rows[i][1] - rows[i - 1][1]) / run < 0.12, `no step at ${rows[i][2]}`); assert.ok(rows[i][1] > rows[i - 1][1] - 1e-6 || run < 0.05, "no pit"); }
});
const strips = (x0, x1, y0, y1, dv = 1) => ({ names: ["POSITION", "NORMAL", "TEXCOORD_0"], sizes: [3, 3, 2], starts: [0, 3, 6], at: 0, V: [[x0, y0, 0, 0, 0, 1, 0, 0], [x1, y0, 0, 0, 0, 1, (x1 - x0) / 0.6, 0], [x1, y1, 0, 0, 0, 1, (x1 - x0) / 0.6, dv], [x0, y1, 0, 0, 0, 1, 0, dv]], T: [[0, 1, 2], [0, 2, 3]] });
test("a fence of strips that floats is let down whole into the ground, its height kept; one on something high is left", () => {
  const g = world([["terrain", sheet(-1, -3, 6, 3, 0)]]), low = strips(0, 2, 0.4, 1.5), high = strips(3, 5, 1.6, 2.7); assert.deepEqual(standOn(low, g), [2, 0]); assert.deepEqual(standOn(high, g), [0, 2]);
  for (const [, y, , , , , , v] of low.V) assert.ok(v ? Math.abs(y - 1.07) < 1e-9 : Math.abs(y + 0.03) < 1e-9, `${y}`); assert.equal(high.V[0][1], 1.6);
});
test("a playground's strips become net with the net's own picture, to the metre", () => {
  const net = strips(0, 2, 0, 2, 4), play = strips(10, 13, 0, 1.2), n = net.T.length; assert.ok(Math.abs(asNet(play, net) - 3) < 1e-9); assert.equal(play.T.length, 0); assert.equal(net.T.length, n + 2);
  const rows = net.V.slice(4); assert.ok(Math.abs(Math.max(...rows.map((r) => r[6])) - 5) < 1e-9); assert.ok(Math.abs(Math.max(...rows.map((r) => r[7])) - 2.4) < 1e-9);
});
test("a lawn goes six centimetres under a path laid on it, ends at the path's edge, and leaves no slot there", () => {
  const lawn = sheet(0, 0, 10, 10, 0.1, 2.5), path = sheet(0, 4, 10, 6, 0.05), was = area(lawn); const m2 = cutUnder(lawn, [path]); assert.ok(Math.abs(m2 - 20) < 1e-6, `${m2}`); assert.ok(Math.abs(was - area(lawn)) < 1e-6, 'a narrow path is all rim'); const wide = sheet(0, 0, 30, 30, 0.1, 1); cutUnder(wide, [sheet(0, 5, 30, 25, 0.05)]); assert.ok(area(wide) < 900 - 450, 'under the middle of a wide one nothing is left');
  const g = world([["park", lawn]]); for (let x = 0.31; x < 10; x += 0.7) for (let z = 0.13; z < 10; z += 0.21) { const y = g.top(x, z, -9, 9)?.[0]; if (z > 4 && z < 6) assert.ok(y === undefined || Math.abs(y + 0.01) < 1e-9, `${x},${z}: ${y}`); else assert.ok(Math.abs(y - 0.1) < 1e-9, `${x},${z}: ${y}`); }
  for (const x of [0.2, 5, 9.8]) assert.ok(Math.abs(g.top(x, 4.05, -9, 9)[0] + 0.01) < 1e-9, "its rim is there still"); const upright = lawn.T.map((t) => t.map((i) => lawn.V[i])).filter((v) => v.every((q) => Math.abs(q[2] - v[0][2]) < 1e-9)); assert.ok(Math.abs(upright.reduce((m, [a, b, c]) => m + Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2, 0) - 2 * 10 * 0.11) < 1e-6);
  for (const [a, b, c] of upright) { const nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); assert.ok(a[2] < 5 ? nz > 0 : nz < 0, "it looks at the path"); }
  const deep = sheet(0, 0, 10, 10, -0.2), n = deep.T.length; assert.equal(cutUnder(deep, [path]), 0); assert.equal(deep.T.length, n);
});
test("a car park's sheet stays in the plane of its stalls up to a wall, but not at a door", () => {
  const up = (x, z) => 5 + 0.01 * x + (z > 16 ? (z - 16) * 0.3 : 0), lot = new Ground(); lot.add("lot", sheet(0, 0, 20, 20, up, 1)); const wall = { V: [[0, 4, 20], [20, 4, 20], [20, 12, 20], [0, 12, 20]], T: [[0, 1, 2], [0, 2, 3]], at: 0 }, lines = wallLines([wall]); assert.ok(lines.length);
  const down = climbOf(lot, lines); for (const [x, z] of [[4, 19.5], [10, 18], [15, 19.9]]) assert.ok(Math.abs(up(x, z) + down(x, z, up(x, z)) - 5 - 0.01 * x) < 0.02, `${x},${z}`); assert.ok(Math.abs(down(10, 12, up(10, 12))) < 1e-9); assert.ok(Math.abs(climbOf(lot, lines, [[10, 20]])(10, 19.5, up(10, 19.5))) < 1e-9);
});
test("a cabinet as high as the houses beside it is pressed to a cabinet's height, a low one stays", () => {
  const box = (x, h) => [[x, 1, 0], [x + 1, 1, 0], [x + 1, 1 + h, 0], [x, 1 + h, 0]], s = { at: 0, V: [...box(0, 9.3), ...box(5, 2.6)], T: [[0, 1, 2], [0, 2, 3], [4, 5, 6], [4, 6, 7]] }; assert.equal(lowCabinets(s).length, 1); assert.ok(s.V.every((r) => Math.abs(r[1] - 1) < 1e-9 || Math.abs(r[1] - 3.6) < 1e-9));
});
test("no sod stands on what is laid, nor where its lawn went down", () => {
  const sod = (i, j, y) => { const b = Buffer.alloc(16); b.writeInt16LE(i, 0); b.writeInt16LE(j, 2); b.writeFloatLE(y, 4); return b; }, was = world([["park", sheet(0, 0, 10, 10, 0.1)]]), now = world([["park", sheet(0, 0, 10, 4, 0.1)], ["park", sheet(0, 4, 10, 6, 0)], ["walk", sheet(0, 4.5, 10, 6, 0.06)], ["park", sheet(0, 6, 10, 10, 0.1)]]);
  const left = sodsLeft(Buffer.concat([sod(3, 3, 0.1), sod(3, 8, 0.1), sod(3, 10, 0.1), sod(3, 15, 0.1)]), was, now); assert.deepEqual([0, 1].map((k) => left.readInt16LE(k * 16 + 2)), [3, 15]); assert.equal(left.length, 32);
});
test("where the driveway goes on under the walk, the way in comes down to it behind the walk as well", () => {
  // The school at Marina: the drive rises 6 cm in the first half metre, then slowly; the walk lies 13 cm over it all the way.
  const drive = (z) => 0.06 + Math.min(z, 0.6) * 0.1 + Math.max(0, z - 0.6) * 0.025, top = (x, z) => (z < 0 || z > 4 ? [drive(Math.max(0, z)), "road"] : [drive(z) + 0.13, "walk"]), m = { x: 0, z: 0, ox: 0, oz: 1, w: 5, depth: 4 }, ramp = { ...m, ...rampOf(m, top, () => 0.06, () => -0.3, (x, z) => (z > 0 ? drive(z) + 0.02 : null)) };
  const s = sheet(-6, 0, 6, 4, 0); for (const r of s.V) r[1] = drive(r[2]) + 0.13; letDown(s, [ramp], () => 0, 0, (x, z) => drive(z) + 0.02); const rows = s.V.filter(([x]) => Math.abs(x) < 0.3).sort((a, b) => a[2] - b[2]); assert.ok(rows[0][1] < 0.09, `${rows[0][1]}`);
  for (const [, y, z] of rows) assert.ok(y - drive(z) > 0.015 && y - drive(z) < 0.045, `${z}: ${(y - drive(z)).toFixed(3)} over the drive`);
});
