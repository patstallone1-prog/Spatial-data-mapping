// The round of docs/108: fences that differ from one property to the next and catch the light
// (docs/fence-looks.mjs, module 17), the sign inventory's records read as the plates that stand
// (module 20), and the street-level doors set back in an entry (module 24).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FENCE_LOOKS, fenceLook, fenceRunKey, patternHeight, normalsFromHeights } from "../docs/fence-looks.mjs";

const read = (n) => readFileSync(new URL(`../src/smc/renderer/page/module/${n}`, import.meta.url), "utf8");
const signs = read("20-station-entrances-a-stair-down.js");
const plates = (() => {
  const src = signs.slice(signs.indexOf("const MUNI_FLAG_LABEL"), signs.indexOf("function wrapLegend"));
  return new Function(`${src}; return { plateStyleFor, plateAssetKind, signRecordStands, plateLegend };`)();
})();

test("a block's fences are not all one fence: patterns, finishes and heights vary by property", () => {
  for (const kind of ["board", "picket", "wall", "chainlink"]) {
    const looks = Array.from({ length: 300 }, (_, i) => fenceLook(kind, fenceRunKey(kind, i * 13.7, i * -9.1)));
    const patterns = new Set(looks.map((l) => l.pattern)), finishes = new Set(looks.map((l) => l.finish));
    assert.equal(patterns.size, FENCE_LOOKS[kind].patterns.length, kind);
    assert.ok(finishes.size >= Math.min(3, FENCE_LOOKS[kind].finishes.length), kind);
    const j = FENCE_LOOKS[kind].heightJitter / 2;
    for (const l of looks) assert.ok(l.heightScale >= 1 - j - 1e-9 && l.heightScale <= 1 + j + 1e-9);
  }
  // The same fence, the same look, every load; a fence's next panel (within 2 m) is the same run.
  assert.deepEqual(fenceLook("board", "board:3:4"), fenceLook("board", "board:3:4"));
  assert.equal(fenceRunKey("board", 10.2, 4.1), fenceRunKey("board", 10.9, 4.4));
});

test("each pattern has relief the light can find, and pickets and lattice let the yard through", () => {
  for (const pattern of ["vertical", "horizontal", "shadowbox", "lattice_top", "picket", "brick", "block", "stucco"]) {
    const w = 64, h = 64, heights = new Float32Array(w * h);
    for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) heights[y * w + x] = patternHeight(pattern, x / w, 1 - y / h);
    const n = normalsFromHeights(heights, w, h, 3);
    let tilted = 0;
    for (let i = 0; i < w * h; i += 1) if (Math.abs(n[i * 4] - 128) > 8 || Math.abs(n[i * 4 + 1] - 128) > 8) tilted += 1;
    assert.ok(tilted > w * h * 0.02, `${pattern}: ${tilted} tilted texels`);
    assert.ok(n.every((v, i) => i % 4 !== 2 || v >= 128), pattern);
  }
  const holes = (p) => { let k = 0; for (let i = 0; i < 400; i += 1) if (patternHeight(p, (i % 20) / 20, Math.floor(i / 20) / 20) === 0) k += 1; return k; };
  assert.ok(holes("picket") > 50 && holes("lattice_top") > 5 && holes("stucco") === 0);
  // The page draws each pattern once, the finish a vertex colour; chain link tinted the same way.
  const fences = read("17-trees-a-trunk-limbs-and.js");
  assert.ok(fences.includes('await import(sharedAsset("fence-looks.mjs"))') && fences.includes("vertexColors: true"));
  assert.ok(fences.includes("chainlinkMaterial(true)") && fences.includes("look.heightScale"));
});

test("sign records that are not standing signs are not drawn, and their legends read as plates", () => {
  const S = (label, category = "", extra = {}) => ({ label, tags: { SIGN_CATEGORY: category, ...extra } });
  for (const label of ["TANSAT (TOW-AWAY NO STOPPING)", "NO PARKING OBSOLETE", "PROVISIONAL"]) assert.equal(plates.signRecordStands(S(label)), false, label);
  assert.equal(plates.signRecordStands(S("NPRK 2AM-6AM TUE STCL", "STREET CLEANING")), true);
  assert.equal(plates.plateLegend("NPRK 2AM-6AM TUE THUR STCL"), "NO PARKING 2AM-6AM TUE THUR STREET CLEANING");
  assert.equal(plates.plateLegend("NO RIGHT TURN (RA-RA-VA)"), "NO RIGHT TURN →→↑");
  assert.equal(plates.plateLegend("ONE WAY (45 LA-DN)"), "ONE WAY ↙");
  assert.equal(plates.plateLegend("\"P\" (WHITE ON BLUE)"), "P");
  assert.equal(plates.plateLegend("ARROW RA TSUNAMI"), "TSUNAMI EVACUATION ROUTE →");
  assert.ok(!/ETC|¿/.test(plates.plateLegend("NO STOPPING ETC¿")));
  assert.equal(plates.plateStyleFor(S("OBJECT MARKER TYPE 3")), "object_marker");
  assert.equal(plates.plateStyleFor(S("TSUNAMI EVACUATION ROUTE")), "blue_guide");
  assert.equal(plates.plateStyleFor(S("SPEED BUMP")), "warning");
  // Plates within 3 m on one stretch of pavement share a post (it was 1.2 m: corners of poles);
  // islands read the same filter.
  assert.ok(signs.includes("const PLATE_SAME_POST_M = 3.0;") && signs.includes("samePostGround("));
  assert.ok(read("15-interchanges-every-deck-s-height.js").includes("signRecordStands(item)"));
});

test("a street-level door with no stair or photograph stands in a recess with a landing, and has a leaf", () => {
  const doors = read("24-nearby-what-is-round-the.js");
  assert.ok(/const ENTRY_RECESS = \{ depth_m: 0\.9, side_m: 0\.3, flush_m: 0\.2 \};/.test(doors));
  assert.ok(doors.includes("planAlcove(door, street, { width_m: door.width + 2 * ENTRY_RECESS.side_m"));
  assert.ok(doors.includes("window.kerbsideEntryRecesses"));
  // A photographed entry with its photograph not hung gets a made leaf (it had none).
  assert.ok(doors.includes("(!door.photoEntry || (typeof FACADE_PHOTOS !== \"undefined\" && !FACADE_PHOTOS))"));
  assert.ok(doors.includes("doorMatMaterial") && doors.includes("entryLampMaterial"));
});

test("far windows are a draw per design and cell: trim colour per window, bars snapped", () => {
  const src = read("10-what-is-actually-standing-there.js"), shell = read("25-one-physical-visual-shell-shared.js");
  const start = src.indexOf("const homeBarSnap"), end = src.indexOf("function homeDesignTintMaterial");
  const { homeDesignKey } = new Function(`${src.slice(start, end)}; return { homeDesignKey };`)();
  // Windows of different widths with the same muntins, painted different colours: one design.
  const a = { vertical_bars: [0.5013], horizontal_bars: [0.333], trim: { colour: "#ffffff" }, glass_colour: "#2a3740" };
  const b = { vertical_bars: [0.4987], horizontal_bars: [0.3349], trim: { colour: "#3a2b20" }, glass_colour: "#101820" };
  assert.equal(homeDesignKey(a), homeDesignKey(b));
  assert.notEqual(homeDesignKey(a), homeDesignKey({ vertical_bars: [0.25, 0.5, 0.75] }));
  assert.equal(homeDesignKey(null), "default");
  assert.ok(shell.includes("const designKey = homeDesignKey(o.design);") && shell.includes("mesh.setColorAt(i,"));
  assert.ok(shell.includes("const HOME_DECAL_CELL_M = 500;"));
});
