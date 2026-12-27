// Every window with its glass, its frame and its moulding (the owner, 2026-12-22), and none of them only
// painted on its wall (2026-12-23): built where the wall's bays put them or a photograph saw them (module 25b).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { insideTrim, DETAIL } from "../docs/house-detail.mjs";
import { paintedWindowPicture, windowAudit, windowSources } from "../tools/unreal/window_audit.mjs";

const page = (n) => readFileSync(new URL(`../src/smc/renderer/page/module/${n}`, import.meta.url), "utf8");
const M7 = page("07-materials.js"), M25b = page("25b-painted-window-frames.js"), M25 = page("25-one-physical-visual-shell-shared.js"), M11 = page("11-storefronts.js");
// The painting rule and the reading of it, lifted out of the page together.
const cut = (s, from, to) => { const i = s.indexOf(from), j = s.indexOf(to, i); assert.ok(i >= 0 && j > i, from); return s.slice(i, j); };
const lib = vm.runInNewContext(`const random = (s) => { const x = Math.sin(s * 12.9898) * 43758.5453; return x - Math.floor(x); };
${cut(M7, "let PANE_SINK", "function trimCourse")}
${cut(M7, "const WINDOW_STYLES", "//: The photographed materials")}
${cut(M25b, "const PAINTED_FRAMES", "//: A shop's fronts, a photograph's windows")}
${cut(M11, "const STOREFRONT_LIGHTS", "function addStorefronts")}
({ builtWindowFaces, BUILT_WINDOW, storefrontGlazing, paintedPanesOf, paintedWallRuns, paintedWindowsOn, paintedWindowParts, paintedBox, styles: WINDOW_STYLES.length, PAINTED_FRAMES })`, { Math, Proxy, Map, Number });
const plain = (v) => JSON.parse(JSON.stringify(v));

//: A wall ``w`` by ``h`` metres along +x, pictured as FACADE_UV does: a bay a unit along, a storey a unit up.
const wall = (w, h, bay, storey, style = 0) => {
  const c = [[0, 0], [w, 0], [w, h], [0, h]].map(([x, y]) => ({ p: [x, y, 5], t: [x / bay, y / storey] }));
  return [[0, 1, 2], [0, 2, 3]].map((t) => ({ style, p: t.map((i) => c[i].p), t: t.map((i) => c[i].t) }));
};

test("every style's panes are read back from what paints them", () => {
  for (let s = 0; s < lib.styles; s += 1) {
    const panes = plain(lib.paintedPanesOf(s));
    assert.ok(panes.length >= 1, `style ${s}`);
    for (const p of panes) assert.ok(p.u0 >= 0 && p.u1 <= 1 && p.u1 > p.u0 && p.v0 >= 0 && p.v1 <= 1 && p.v1 > p.v0);
  }
  assert.ok(plain(lib.paintedPanesOf(0))[0].bars.length, "a sash pair has its meeting rail");
});

test("a painted wall's windows are found where the picture has them, and only whole ones", () => {
  const runs = lib.paintedWallRuns(wall(12.5, 9, 4, 3));
  assert.equal(runs.length, 1);
  const got = plain(lib.paintedWindowsOn(runs[0]));
  assert.equal(got.length, 3 * 3 * 2, "three bays, three storeys, two windows each; the cut bay has none");
  const first = got[0];
  assert.ok(Math.abs(first.u - 9 / 64 * 4) < 1e-6 && Math.abs(first.w - 18 / 64 * 4) < 1e-6);
  assert.ok(Math.abs(first.v - (1 - 44 / 64) * 3) < 1e-6 && Math.abs(first.h - 32 / 64 * 3) < 1e-6);
  // Two walls meeting are two runs, and a roof's or a bare wall's triangle is none.
  assert.equal(lib.paintedWallRuns([...wall(8, 6, 4, 3), ...wall(8, 6, 4, 3).map((t) => ({ ...t, p: t.p.map(([x, y, z]) => [0, y, z + x]) }))]).length, 2);
  assert.equal(lib.paintedWallRuns([{ style: 0, p: [[0, 5, 0], [4, 5, 0], [4, 5, 4]], t: [[0, 0], [1, 0], [1, 1]] }]).length, 0);
});

test("each has a whole frame, a casing and a sill, all out from the wall", () => {
  for (const o of [{ u: 1, v: 1, w: 1.1, h: 1.6, bars: [{ vertical: false, at: 0.5 }] }, { u: 1, v: 1, w: 1.1, h: 1.6, bars: [], arched: true }]) {
    const parts = plain(lib.paintedWindowParts(o)), of = (k) => parts.filter((p) => p.kind === k);
    assert.ok(of("frame").length >= 4 && of("casing").length >= 3 && of("sill").length === 1);
    assert.equal(of("bar").length, o.bars.length);
    for (const p of parts) assert.ok(p.d > 0 && p.w > 0 && p.h > 0);
    const top = Math.max(...parts.map((p) => p.v + (p.turn === undefined ? p.h / 2 : 0)));
    assert.ok(top > o.v + o.h - 0.1 && top < o.v + o.h + 0.2);
    assert.ok(of("sill")[0].v < o.v && of("sill")[0].w > o.w);
  }
});

test("a box on the wall faces out on every side, whichever way the wall runs", () => {
  for (const [ux, uz, nx, nz, turn] of [[1, 0, 0, 1, 0], [1, 0, 0, -1, 0], [0.6, 0.8, -0.8, 0.6, 0.7], [0.6, 0.8, 0.8, -0.6, 2.1]]) {
    const out = { pos: [], nor: [], uv: [], ix: [] };
    lib.paintedBox(out, { x: 3, y: 2, z: 5, ux, uz, nx, nz, w: 1, h: 0.4, d: 0.05, turn });
    assert.equal(out.ix.length / 3, 10);
    const P = (i) => out.pos.slice(i * 3, i * 3 + 3), mid = [3 + nx * 0.025, 2, 5 + nz * 0.025];
    for (let k = 0; k < out.ix.length; k += 3) {
      const [a, b, c] = [0, 1, 2].map((j) => P(out.ix[k + j])), e = b.map((v, i) => v - a[i]), f = c.map((v, i) => v - a[i]);
      const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], said = out.nor.slice(out.ix[k] * 3, out.ix[k] * 3 + 3);
      assert.ok(n[0] * said[0] + n[1] * said[1] + n[2] * said[2] > 0, "wound to its normal");
      const o = a.map((v, i) => (v + b[i] + c[i]) / 3 - mid[i]);
      assert.ok(o[0] * said[0] + o[1] * said[1] + o[2] * said[2] > 0, "and its normal is outward");
    }
    for (let i = 0; i < out.pos.length; i += 3) { const d = (out.pos[i] - 3) * nx + (out.pos[i + 2] - 5) * nz; assert.ok(d > -1e-9 && d < 0.05 + 1e-9); }
  }
});

test("a built window is trimmed in the room: casing, stool and apron, on the lining and into the room", () => {
  const o = { u: 2, v: 1, w: 1.2, h: 1.5 }, parts = insideTrim(o, 0.08, DETAIL.glass_back_m), of = (k) => parts.filter((p) => p.kind === k);
  assert.equal(of("inside_casing").length, 3); assert.ok(of("stool").length >= 1); assert.equal(of("inside_apron").length, 1);
  for (const p of parts) assert.ok(p.n - p.d / 2 >= DETAIL.glass_back_m, "never through the glass");
  for (const p of of("inside_casing")) assert.ok(p.n + p.d / 2 > 0.08 + 0.02 && (p.u + p.w / 2 <= o.u + 1e-9 || p.u - p.w / 2 >= o.u + o.w - 1e-9 || p.v - p.h / 2 >= o.v + o.h - 1e-9), "clear of the pane");
  assert.equal(insideTrim(o, 0.08, 0.062, { arched: true }).filter((p) => p.kind === "inside_casing").length, 0, "an arch's casing follows it");
  assert.match(M25, /D\.insideTrim\(o, depth, glassBack/);
});

const area = (pts) => Math.abs(pts.reduce((n, [x, y], i) => { const [p, q] = pts[(i + 1) % pts.length]; return n + x * q - p * y; }, 0)) / 2;
const boxOf = (o) => [o.u - lib.PAINTED_FRAMES.casing_w, o.v - lib.PAINTED_FRAMES.sill_h, o.u + o.w + lib.PAINTED_FRAMES.casing_w];

test("a built window is glass in its own plane, what is behind it, bars and trim, none over another", () => {
  for (const o of [{ u: 1, v: 1, w: 1.1, h: 1.6, bars: [{ vertical: false, at: 0.5 }, { vertical: true, at: 0.5 }] }, { u: 1, v: 1, w: 1.1, h: 1.7, bars: [], arched: true }, { u: 0, v: 0.4, w: 3, h: 2.4, bars: [], shop: true }]) for (const pick of [0.1, 0.45, 0.9]) {
    const faces = plain(lib.builtWindowFaces(o, pick)), of = (k) => faces.filter((f) => f.kind === k), sum = (k) => of(k).reduce((n, f) => n + area(f.pts), 0);
    assert.ok(of("glass").length && of("back").length && of("trim").length >= 4);
    assert.ok(Math.abs(sum("glass") - sum("back")) < 1e-6, "something stands behind every bit of the glass");
    for (const g of of("glass")) for (const b of [...of("back")]) assert.ok(g.d - b.d > 0.005, "the glass stands clear of it");
    const B = lib.BUILT_WINDOW, P = lib.PAINTED_FRAMES;
    assert.ok(B.back < B.glass && B.glass < B.bar && B.bar < P.bar_out && B.trim < P.casing_out && B.trim < P.frame_out && B.trim < P.sill_out && B.trim < P.head_out, "the flat trim is inside the trim in the round");
    const [x0, y0, x1] = boxOf(o);
    for (const f of faces) for (const [u, v] of f.pts) assert.ok(u >= x0 - 1e-9 && u <= x1 + 1e-9 && v >= y0 - 1e-9);
    if (!o.arched) assert.ok(Math.abs(sum("trim") + sum("glass") - (x1 - x0) * (o.h + P.sill_h + P.casing_w + P.head_h)) < 1e-6, "trim and glass meet with no gap and no overlap");
    // Faces outward: every face winds the same way as its wall's (u, v).
    for (const f of faces) assert.ok(f.pts.reduce((n, [x, y], i) => { const [p, q] = f.pts[(i + 1) % 4]; return n + x * q - p * y; }, 0) > 0);
  }
  assert.ok(plain(lib.builtWindowFaces({ u: 0, v: 0, w: 1, h: 1, bars: [], shop: true }, 0.1)).filter((f) => f.kind === "back").length === 1, "a shop's glass has no bedroom blind");
});

test("a shop's glazing stands clear of its doors, off the pavement and under its band", () => {
  for (const trade of ["shop", "bar", "bank", "office", "grocery"]) for (const variant of [0, 4]) for (const doors of [[], [[3, 4]], [[-1, 0.9]]]) {
    const got = plain(lib.storefrontGlazing(trade, variant, 0, 7.5, 3.8, false, doors));
    assert.ok(got.length >= 1, trade);
    for (const o of got) {
      assert.ok(o.u >= 0 && o.u + o.w <= 7.5 && o.v > 0.1 && o.v + o.h < 3.8 && o.w > 0.3);
      for (const [a, b] of doors) assert.ok(o.u >= b + 0.15 || o.u + o.w <= a - 0.15, `${trade}: over a door`);
    }
  }
});

test("no wall wears a picture of windows, and the places they stand are still kept", () => {
  const M5 = page("05-near-the-walker-whole-blocks.js"), M7b = M7, M10 = page("10-what-is-actually-standing-there.js"), M12 = page("12-what-a-roof-is-made.js"), M29 = page("29-one-world-a-region-built.js");
  // The only wall pictures are bare claddings, and the skins of glass and metal buildings.
  assert.doesNotMatch(M12, /[^l]facadeTextureFor\(/, "walls ask for wallTextureFor or bareFacadeTextureFor");
  assert.match(M7b, /const wallTextureFor = \(material, seed\) => \(wallIsSkin\(material\) \? facadeTextureFor\(material, seed\) : bareFacadeTextureFor\(material, seed\)\);/);
  assert.match(M7b, /if \(panes\.length\) texture\.paintedWindows = true;/);
  for (const m of [M7b, M11]) assert.doesNotMatch(m, /southWindowTexture|storefrontTexture\(/);
  assert.equal(M12.match(/noteWindowWalls\(windowWalls/g).length, 2, "the whole wall, and a photographed front's other walls");
  assert.match(M5, /style: bare \? -1 : record\.style/);
  // A photograph's windows are built where it measured them, not drawn as flat pictures.
  assert.match(M10, /feature\._photoWindows \|\|= [^\n]+design: o\.design \|\| null \}\);\n\s+continue;/);
  assert.equal(M29.match(/PAINTED_WALLS\.clear\(\)/g).length, 2, "let go with the region");
});

//: Module 25b run whole on one made-up building: 12 by 9 m, 9 m high, street to the south (+z).
const M5 = page("05-near-the-walker-whole-blocks.js");
async function building({ photo = null, read = null, door = null, shop = null, neighbour = null, skin = false } = {}) {
  const THREE = await import("../docs/vendor/three-0.160.0/three.module.min.js"), local = [[0, 0], [0, 9], [12, 9], [12, 0], [0, 0]].map(([x, z]) => [x + 100, z + 200]);
  const way = { osm_id: 7, points: local, _photoWindows: photo }, entry = { way, local, minX: 100, maxX: 112, minZ: 200, maxZ: 209, doors: door ? [door] : [] };
  const inside = (x, z) => x > 100 && x < 112 && z > 200 && z < 209;
  const ctx = { THREE, Math, Map, Set, Proxy, Number, String, Object, Float32Array, Uint16Array, Uint32Array, Infinity, performance: { now: () => 0 }, setTimeout: () => {}, way, entry, shop,
    random: (v) => { const x = Math.sin(v * 12.9898) * 43758.5453; return x - Math.floor(x); }, window: {}, groups: { mapped3d: new THREE.Group() }, root: new THREE.Group(),
    footprintById: new Map([["7", entry]]), insideFootprint: (e, x, z) => inside(x, z), buildingAt: (x, z) => (inside(x, z) ? way : neighbour && neighbour(x, z) ? { osm_id: 8 } : null),
    terrainGroundAt: () => 3, entryFloorY: () => 3, DOOR_HEIGHT_M: 2.1, wallPoint: (w) => ({ x: w.x, z: w.z }), HOME_OPENINGS: { buildings: read ? { 7: { walls: read } } : {} },
    INTERIORS_SETTLED: true, HOME_OPENINGS_SETTLED: true, WINDOW_GLASS: { tint: 0x5c6468, opacity: 0.4, roughness: 0.1, envMapIntensity: 0.7 }, paneGlassTexture: () => null, realGlass: (m) => m, nightWindows: (m) => m,
    BUILDING_VISUAL_RANGES: new Map(), BATCH_HIDDEN: new Set(), HOME_RENDER: new Map(), footprintGrid: new Map(), FOOTPRINT_CELL: 16, entryDistance: () => 0, frontageFitFor: () => null, MATERIAL_ASSIGNMENTS: {}, homeWindowLayout: () => null };
  return vm.runInNewContext(`(() => { ${cut(M5, "const PAINTED_WALLS", "const HOME_RENDER")}
${cut(M7, "//: What hangs in a building's windows", "function facadeTexture")}
${cut(M7, "let PANE_SINK", "function trimCourse")}
${cut(M7, "const WINDOW_STYLES", "//: The photographed materials")}
${cut(M11, "const STOREFRONT_LIGHTS", "function addStorefronts")}
    const record = windowWallsOf(way, 11, 9), ring = way.points;
    // Its walls as ExtrudeGeometry leaves them: a bay 4 m, a storey 3 m, standing at 3 m.
    for (let e = 0; e < 4; e += 1) { const [ax, az] = ring[e], [bx, bz] = ring[e + 1], L = Math.hypot(bx - ax, bz - az), c = [[0, 0], [L, 0], [L, 9], [0, 9]];
      const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(c.flatMap(([u, v]) => [ax + (bx - ax) * u / L, 3 + v, az + (bz - az) * u / L]), 3));
      g.setAttribute("uv", new THREE.Float32BufferAttribute(c.flatMap(([u, v]) => [u / 4, v / 3]), 2)); g.setIndex([0, 1, 2, 0, 2, 3]); g.computeVertexNormals();
      noteWindowWalls(record, g, [0, 1, 2, 0, 2, 3], ${skin} || (way._photoWindows !== null && e === 1)); }
    record.shop = shop;
    ${M25b}
    window.kerbsideWallWindows.build();
    return { record, group: builtWindowGroup, stats: builtWindowStats, trim: [...window.kerbsideWallWindows.trim()], sources: [...window.kerbsideWallWindows.sources()], ranges: BUILDING_VISUAL_RANGES }; })()`, ctx);
}
const outside = (mesh, reach = 0.11) => {
  const p = mesh.geometry.getAttribute("position"), n = mesh.geometry.getAttribute("normal"), ix = mesh.geometry.getIndex().array;
  for (let i = 0; i < p.count; i += 1) { const x = p.getX(i) - 100, z = p.getZ(i) - 200, off = Math.max(-x, x - 12, -z, z - 9); assert.ok(off > 0.005 - 1e-3 && off < reach || off > -1e-3 && reach > 0.1, `${off} m off the walls`); }
  for (let k = 0; k < ix.length; k += 3) { const [a, b, c] = [0, 1, 2].map((j) => [p.getX(ix[k + j]), p.getY(ix[k + j]), p.getZ(ix[k + j])]), e = b.map((v, i) => v - a[i]), f = c.map((v, i) => v - a[i]);
    assert.ok((e[1] * f[2] - e[2] * f[1]) * n.getX(ix[k]) + (e[2] * f[0] - e[0] * f[2]) * n.getY(ix[k]) + (e[0] * f[1] - e[1] * f[0]) * n.getZ(ix[k]) > 0, "wound to face out"); }
};

test("a wall's windows stand out from it, face the street and are two draws, whatever the building", async () => {
  const { record, group, stats, trim, ranges } = await building();
  assert.ok(stats.windows >= 30 && stats.laid === stats.windows, `${stats.windows}`);
  assert.deepEqual([...group.children].map((m) => m.userData.surface), ["window_frame", "window"]);
  for (const m of group.children) outside(m, 0.05);
  assert.equal(trim.length, 1); outside(trim[0], 0.11); assert.equal(trim[0].userData.grade, "procedural_not_measured");
  assert.equal(new Set(record.walls.map((w) => `${Math.round(w.nx)},${Math.round(w.nz)}`)).size, 4, "all four walls");
  assert.equal(ranges.get("7").length, 2, "put out of sight with their building");
  assert.ok(stats.triangles / stats.windows < 34, `${stats.triangles / stats.windows} triangles a window`);
  assert.equal(record.tris, null, "the walls' triangles are let go");
});

test("measured windows stand where they were measured, and the laid out ones are not on that wall", async () => {
  const fit = { x: 100, z: 209, tx: 1, tz: 0, nx: 0, nz: 1, lift: 3, list: [{ u: 2, v: 4, w: 1.4, h: 1.7, design: { vertical_bars: [0.5], trim: { colour: "#224466" } } }] };
  const { record, stats } = await building({ photo: fit }), south = record.walls.filter((w) => w.nz > 0.9);
  assert.equal(stats.measured, 1); assert.equal(south.length, 1); assert.equal(south[0].grade, "measured");
  const o = south[0].windows[0]; assert.deepEqual([o.u, o.v, o.w, o.h, o.bars.length, o.frame], [2, 4, 1.4, 1.7, 1, "#224466"]); assert.ok(Math.abs(south[0].z - 209) < 1e-6);
  const seen = await building({ read: { 1: [[3, 4, 1.2, 1.5, 0.8]] } });
  assert.equal(seen.stats.read, 1); assert.equal(seen.record.walls.filter((w) => w.nz > 0.9).length, 1); assert.ok(seen.stats.laid > 10);
});

test("none over a door, none against the next building, none on a glass tower's skin", async () => {
  const at = (b) => b.record.walls.flatMap((w) => w.windows.map((o) => [w.x + w.ux * (o.u + o.w / 2), w.y + o.v, w.z + w.uz * (o.u + o.w / 2)])), all = at(await building());
  const [x] = all.find(([, y, z]) => z > 208.9 && y < 5), doored = at(await building({ door: { cx: x, cz: 209, width: 1, nx: 0, nz: -1 } }));
  assert.ok(doored.length < all.length && !doored.some(([px, y, z]) => z > 208.9 && y < 5 && Math.abs(px - x) < 0.6));
  assert.ok(!at(await building({ neighbour: (px) => px > 112 })).some(([px]) => px > 111.9));
  assert.equal(at(await building({ skin: true })).length, 0);
});

test("the export fails on a painted window, and not on a bare wall or a glass tower's skin", () => {
  const painted = { userData: { style: 3, material: { name: "stucco" } } }, bare = { userData: { style: 0, bare: true, material: { name: "brick" } } };
  assert.ok(paintedWindowPicture(painted) && paintedWindowPicture({ paintedWindows: true, userData: {} }));
  for (const map of [null, bare, { userData: { flat: true } }, { userData: { style: 2, material: { name: "glass" } } }, { userData: {} }]) assert.ok(!paintedWindowPicture(map));
  const audit = windowAudit();
  audit.note("building", { map: bare }, 100); audit.note("window", { map: null }, 40); audit.note("window_frame", {}, 60);
  assert.deepEqual(audit.failures(), []); assert.deepEqual(audit.count, { glass: 40, frames: 60 });
  audit.note("building", { map: painted }, 12); audit.note("window", {}, 2, true);
  assert.equal(audit.failures().length, 2);
  const X = readFileSync(new URL("../tools/unreal/export_tiles.mjs", import.meta.url), "utf8");
  assert.match(X, /windows\.note\(bucket\.surface, bucket\.material/); assert.match(X, /if \(paintedOn\.length\) throw new Error/); assert.match(X, /of wallWindows\.trim\(/);
});

test("the count tells a measured window from a laid out one", () => {
  const rows = [{ home: true, fit: true, fit_windows: 4, measured: 4, laid: 6 }, { home: true, read: true, read_windows: 3 }, { was_painted: true, laid: 20 }, { was_painted: true, fit: true, fit_windows: 5, measured: 5, laid: 8, wall_reading: "opus_wall_reading" }, { skin: true }];
  const { homes, others } = windowSources(rows);
  assert.deepEqual([homes.buildings, homes.with_accepted_fit, homes.windows_measured, homes.windows_read, homes.windows_laid_out], [2, 1, 4, 3, 6]);
  assert.deepEqual([others.were_painted, others.were_painted_with_any_measured, others.windows_laid_out, others.wall_material_read, others.skins], [2, 1, 28, 1, 1]);
});

test("going into a shop waits for its rooms, and never says you are in when you are not", () => {
  const M29 = page("29-one-world-a-region-built.js"), body = cut(M29, "function kbEnterFittedShop", "window.kerbsideGuestApi");
  const run = ({ interior, clear = true, far = false, waits = true }) => {
    const door = { cx: far ? 60 : 1, cz: 0, open: false }, entry = { interior, doors: [door] };
    const ctx = { entry, door, Math, enteringDoor: null };
    return vm.runInNewContext(`let enteredEntry = null, enteringDoor = null; const DOOR_REACH_M = 3, insideFootprint = () => false, kbFittedShopEntry = () => entry;
      const toggleDoor = (d, { wait = false } = {}) => { d.open = true; if (wait) { if (${waits}) enteringDoor = { door: d }; return null; } return ${interior && clear} ? { x: 0, z: 0 } : null; };
      ${body}; kbEnterFittedShop("1", 0, 0)`, ctx);
  };
  assert.ok(run({ interior: true }).at);
  assert.equal(run({ interior: false }).waiting, true);
  assert.equal(run({ interior: false, waits: false }), null, "no rooms coming: the city's own room");
  assert.equal(run({ interior: true, clear: false }), null, "no clear spot: the same");
  assert.equal(run({ interior: false, far: true }), null);
});
