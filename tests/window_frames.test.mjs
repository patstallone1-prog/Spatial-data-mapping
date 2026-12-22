// Every window with its glass, its frame and its moulding (the owner, 2026-12-22): the painted ones
// (module 25b) given frames where their picture has them, the built ones trimmed inside too.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { insideTrim, DETAIL } from "../docs/house-detail.mjs";

const page = (n) => readFileSync(new URL(`../src/smc/renderer/page/module/${n}`, import.meta.url), "utf8");
const M7 = page("07-materials.js"), M25b = page("25b-painted-window-frames.js"), M25 = page("25-one-physical-visual-shell-shared.js");
// The painting rule and the reading of it, lifted out of the page together.
const cut = (s, from, to) => { const i = s.indexOf(from), j = s.indexOf(to, i); assert.ok(i >= 0 && j > i, from); return s.slice(i, j); };
const lib = vm.runInNewContext(`const random = (s) => { const x = Math.sin(s * 12.9898) * 43758.5453; return x - Math.floor(x); };
${cut(M7, "let PANE_SINK", "function trimCourse")}
${cut(M7, "const WINDOW_STYLES", "//: The photographed materials")}
${cut(M25b, "const PAINTED_FRAMES", "//: A building's painted walls as the runs")}
({ paintedPanesOf, paintedWallRuns, paintedWindowsOn, paintedWindowParts, paintedBox, styles: WINDOW_STYLES.length, PAINTED_FRAMES })`, { Math, Proxy, Map, Number });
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

test("every painted wall is on record, and only painted ones: a house's bare walls are not", () => {
  const M5 = page("05-near-the-walker-whole-blocks.js"), M12 = page("12-what-a-roof-is-made.js"), M29 = page("29-one-world-a-region-built.js");
  assert.match(M12, /const windowsPainted = kind === "building" && !isHome && !oneStoreyShop;/);
  assert.equal(M12.match(/paintedId: feature\.osm_id/g).length, 2);
  assert.match(M5, /PAINTED_WALLS\.set\(id, list = \[\]\)/);
  assert.equal(M29.match(/PAINTED_WALLS\.clear\(\)/g).length, 2, "let go with the region");
  assert.match(M25b, /!\(PAINTED_WALLS\.has\(id\) \|\| e\.way\._photoWindows\)/);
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
