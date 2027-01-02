// House detail (docs/house-detail.mjs, docs/100 part 5): what is added sits on or in the measured
// walls and never moves an opening, the footprint or the height.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DETAIL, clearSpans, frontBands, frontFixtures, houseStyle, rectOutline, revealQuads, sashMembers, trimKind,
  weathering, windowDressing, windowTrim,
} from "../docs/house-detail.mjs";

const win = { u: 1.2, v: 3.4, w: 0.9, h: 1.6 };

test("a window's reveal returns the wall's thickness into the opening, side by side", () => {
  const q = revealQuads(rectOutline(win), 0.08);
  assert.equal(q.length, 4);
  for (const quad of q) {
    assert.deepEqual(quad.map((p) => p[2]), [0, 0, 0.08, 0.08]);
    for (const [u, v] of quad) assert.ok(u >= win.u - 1e-9 && u <= win.u + win.w + 1e-9 && v >= win.v - 1e-9 && v <= win.v + win.h + 1e-9, "on the opening's own outline");
  }
});

test("trim stands out from the wall round the opening, never over it", () => {
  for (const kind of ["full", "thin"]) {
    const t = windowTrim(win, kind);
    assert.ok(t.some((b) => b.kind === "sill"));
    for (const b of t) {
      assert.ok(b.n + b.d / 2 <= 0.011 + 1e-9, `${b.kind} stands out of the wall, not in it`);
      const overGlass = b.u + b.w / 2 > win.u + 1e-6 && b.u - b.w / 2 < win.u + win.w - 1e-6 && b.v + b.h / 2 > win.v + 1e-6 && b.v - b.h / 2 < win.v + win.h - 1e-6;
      assert.ok(!overGlass, `${kind} ${b.kind} would cover the glass`);
    }
  }
  assert.equal(windowTrim(win, "none").length, 0);
  assert.equal(trimKind("stucco"), "thin"); assert.equal(trimKind("brick"), "full"); assert.equal(trimKind("glass"), "none");
});

test("a double-hung window: the meeting rail at the middle bar, the upper sash proud of the lower", () => {
  const s = sashMembers(win, DETAIL.glass_back_m, { horizontal: [0.5], vertical: [0.5] });
  const meeting = s.filter((m) => m.kind === "meeting");
  assert.equal(meeting.length, 2);
  const [lower, upper] = meeting.sort((a, b) => a.v - b.v);
  assert.ok(upper.n < lower.n - 0.02, "the upper sash stands nearer the street");
  for (const m of s) assert.ok(m.n + m.d / 2 < DETAIL.glass_back_m, `${m.kind} in front of the glass`);
  assert.ok(s.some((m) => m.kind === "muntin"), "the vertical bar is a muntin");
  const casement = sashMembers(win, DETAIL.glass_back_m, {});
  assert.ok(!casement.some((m) => m.kind === "meeting"), "no bar: no meeting rail");
});

test("bands run between the openings, and only a flat roof gets a parapet cap", () => {
  const cuts = [{ u: 1, w: 1, v: 2.6, h: 1.6 }, { u: 3, w: 1.2, v: 0, h: 2.2 }];
  assert.deepEqual(clearSpans(6, cuts, 2.5, 2.7).map((s) => s.map((x) => +x.toFixed(2))), [[0, 0.97], [2.03, 6]]);
  const flat = frontBands(6, cuts, { floors: [2.6, 5.4], top: 8, flat: true });
  assert.ok(flat.some((b) => b.kind === "cap")); assert.ok(flat.filter((b) => b.kind === "belt").length >= 3);
  assert.ok(!frontBands(6, cuts, { floors: [], top: 8, flat: false }).some((b) => b.kind === "cap"));
});

test("a front's fixtures: downspouts at its ends, number and mailbox by the door, meters, vents on a raised floor", () => {
  const f = frontFixtures({ length: 7.5, bottom: 0, top: 9, doors: [{ u: 5.2, w: 1, v: 1.2, h: 2.1 }], garages: [{ u: 0.6, w: 2.6 }], windows: [{ u: 1, w: 1, v: 4, h: 1.6 }], raised: 1.2, units: 2, number: "2341" }, 7, { ...houseStyle(7), lamp: "pair", downspouts: "both", camera: "none" });
  const kinds = f.map((b) => b.kind);
  assert.equal(kinds.filter((k) => k === "downspout").length, 4, "two downspouts and their shoes");
  for (const k of ["number", "mailbox", "lamp", "gas_meter", "electric_meter", "vent"]) assert.ok(kinds.includes(k), k);
  assert.equal(f.find((b) => b.kind === "number").text, "2341");
  for (const b of f) assert.ok(b.u - b.w / 2 >= -0.01 && b.u + b.w / 2 <= 7.51, `${b.kind} on the front`);
  // Nothing over the door.
  for (const b of f) if (b.kind !== "downspout" && b.kind !== "conduit") assert.ok(!(b.u + b.w / 2 > 5.2 && b.u - b.w / 2 < 6.2 && b.v + b.h / 2 > 1.2 && b.v - b.h / 2 < 3.3), `${b.kind} over the door`);
  const flatFloor = frontFixtures({ length: 7.5, bottom: 0, top: 9, doors: [{ u: 3, w: 1, v: 0, h: 2.1 }], raised: 0.1 }, 7);
  assert.ok(!flatFloor.some((b) => b.kind === "vent"), "no crawlspace without a raised floor");
});

test("weathering: grime at the foot of each panel, a streak under each upper sill", () => {
  const w = weathering([[0, 0, 3, 9], [3.5, 2.2, 6, 9]], [win, { u: 4, w: 1, v: 0.2, h: 1.5 }], { bottom: 0, seed: 3 });
  assert.equal(w.filter((x) => x.kind === "grime").length, 1, "only a panel that reaches the foot");
  const streaks = w.filter((x) => x.kind === "streak");
  assert.equal(streaks.length, 1);
  assert.ok(streaks[0].v + streaks[0].h / 2 <= win.v, "below the sill");
});

test("what hangs inside a window is seeded, and stays inside the opening's width", () => {
  const seen = new Set();
  for (let n = 0; n < 1024; n += 1) { const d = windowDressing(win, n / 1024); if (!d) { seen.add("none"); continue; } seen.add(d.open); assert.equal(d.kind, "curtains"); for (const p of d.panels) { assert.ok(p.v - p.h / 2 > win.v + 0.02 && p.v - p.h / 2 < win.v + 0.08, "a finger's breadth over the sill"); assert.ok(p.u - p.w / 2 > win.u - 0.35 && p.u + p.w / 2 < win.u + win.w + 0.35); } }
  assert.deepEqual([...seen].sort(), [0, 0.2, 0.35, 0.5, 0.7, 1, "none"].sort());
  assert.deepEqual(windowDressing(win, 0.3), windowDressing(win, 0.3));
});

test("each house is trimmed its own way: heads, belts, cornices, trim tones and door lamps differ", () => {
  const styles = Array.from({ length: 200 }, (_, i) => houseStyle(1000 + i * 37, i % 2 ? "stucco" : "wood"));
  for (const k of ["head", "belt", "cornice", "trimTone", "lamp", "camera", "downspouts"]) {
    const seen = new Set(styles.map((s) => s[k]));
    assert.ok(seen.size >= 3, `${k}: ${[...seen]}`);
  }
  // Not every house has a lamp at its door; some have a camera.
  const lamps = styles.filter((s) => s.lamp !== "none").length / styles.length, cams = styles.filter((s) => s.camera !== "none").length / styles.length;
  assert.ok(lamps > 0.6 && lamps < 0.92, `lamps on ${lamps}`);
  assert.ok(cams > 0.25 && cams < 0.7, `cameras on ${cams}`);
  // The same house, the same style.
  assert.deepEqual(houseStyle(4242, "stucco"), houseStyle(4242, "stucco"));
});

test("a style's trim still stands out from the wall round the opening, never over it", () => {
  for (let i = 0; i < 60; i += 1) {
    const style = houseStyle(i * 101 + 3, i % 3 ? "wood" : "stucco"), kind = i % 3 ? "full" : "thin";
    for (const b of windowTrim(win, kind, { style })) {
      assert.ok(b.n <= 0, `${b.kind} out from the wall`);
      const over = b.u + b.w / 2 > win.u + 0.001 && b.u - b.w / 2 < win.u + win.w - 0.001 && b.v + b.h / 2 > win.v + 0.001 && b.v - b.h / 2 < win.v + win.h - 0.001;
      assert.ok(!over, `${b.kind} (${style.head}) over the glass`);
    }
  }
});

test("door lamps by style: none, one, two, a lantern, a downlight; cameras where the style has them", () => {
  const front = { length: 7.5, bottom: 0, top: 9, doors: [{ u: 3.2, w: 1, v: 1.2, h: 2.1 }], windows: [], raised: 0.2 };
  const kinds = (style) => frontFixtures(front, 7, { ...houseStyle(7), ...style }).map((b) => b.kind);
  assert.equal(kinds({ lamp: "none" }).filter((k) => k === "lamp" || k === "lantern" || k === "downlight").length, 0);
  assert.equal(kinds({ lamp: "single" }).filter((k) => k === "lamp").length, 1);
  assert.equal(kinds({ lamp: "pair" }).filter((k) => k === "lamp").length, 2);
  assert.ok(kinds({ lamp: "lantern" }).includes("lantern"));
  assert.ok(kinds({ lamp: "downlight" }).includes("downlight"));
  assert.ok(kinds({ camera: "doorbell" }).includes("doorbell_camera"));
  assert.ok(kinds({ camera: "eave" }).includes("camera"));
  assert.ok(!kinds({ camera: "none" }).some((k) => /camera/.test(k)));
});

test("quoins and dentils keep clear of the openings; brackets only under a flat roof's cornice", () => {
  const cuts = [{ u: 0.1, w: 1, v: 2.6, h: 1.6 }, { u: 3, w: 1.2, v: 0, h: 2.2 }];
  const style = { ...houseStyle(5, "stucco"), quoins: true, belt: "dentil", cornice: "brackets" };
  const bands = frontBands(6, cuts, { floors: [2.6, 5.4], top: 8, flat: true, style });
  assert.ok(bands.some((b) => b.kind === "quoin") && bands.some((b) => b.kind === "dentil") && bands.some((b) => b.kind === "bracket"));
  for (const b of bands) if (b.kind === "quoin" || b.kind === "dentil") for (const c of cuts)
    assert.ok(!(b.u + b.w / 2 > c.u && b.u - b.w / 2 < c.u + c.w && b.v + b.h / 2 > c.v && b.v - b.h / 2 < c.v + c.h), `${b.kind} over an opening`);
  assert.ok(!frontBands(6, cuts, { floors: [], top: 8, flat: false, style }).some((b) => b.kind === "bracket"));
  assert.ok(!frontBands(6, cuts, { floors: [2.6], top: 8, flat: false, style: { ...style, belt: "none" } }).some((b) => b.kind === "belt"));
});

test("the shell: trim casts no shadow (no black line under a belt), no weathering on the walls", async () => {
  const { readFileSync } = await import("node:fs");
  const M25 = readFileSync(new URL("../src/smc/renderer/page/module/25-one-physical-visual-shell-shared.js", import.meta.url), "utf8");
  assert.match(M25, /batchHomeShell\(group, new Set\(\[material, \.\.\.bandMaterials, shellPlaster, entryWalls\]\)\);/);
  assert.match(M25, /mesh\.castShadow = !material\.transparent && \(!casting \|\| casting\.has\(material\)\);/);
  assert.ok(!M25.includes("D.weathering(") && !M25.includes("HOUSE_WEATHER"), "no grime band, no streaks under the sills");
  // Each house its own style; lamps, lanterns, downlights and cameras drawn.
  assert.match(M25, /const style = D\?\.houseStyle \? D\.houseStyle\(seed, spec\.material\?\.name\) : null;/);
  for (const k of ["lantern", "downlight", "camera", "doorbell_camera"]) assert.ok(M25.includes(`b.kind === "${k}"`), k);
});

test("an entry is painted light: mostly whites and beiges, on some houses the house's own colour", async () => {
  const { entryPaint, ENTRY_WHITES } = await import("../docs/house-detail.mjs");
  const blue = 0x4a6d92, n = 4000;
  let own = 0;
  for (let seed = 1; seed <= n; seed += 1) {
    const hex = entryPaint(seed, blue), [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    assert.ok(Math.min(r, g, b) >= 140 && (Math.max(r, g, b) + Math.min(r, g, b)) / 2 >= 183, `${hex} is dark`);
    if (!ENTRY_WHITES.includes(hex)) { own += 1; assert.ok(b > r, "a blue house's own colour is blue"); }
    assert.equal(hex, entryPaint(seed, blue), "the same each time");
  }
  assert.ok(own / n > 0.2 && own / n < 0.4, `${own / n}`);
  assert.ok(ENTRY_WHITES.includes(entryPaint(2, 0xdddddd)));
});

test("nothing is hung across a garage's door", () => {
  // The Marina's house: a garage right beside the front door, a lot line the other side.
  const garages = [{ u: 4.3, w: 2.9, v: -0.4, h: 2.9 }], door = { u: 3.1, w: 1, v: 0, h: 2.1 };
  for (let seed = 1; seed < 60; seed += 1) for (const b of frontFixtures({ length: 7.5, bottom: 0, top: 9, doors: [door], garages, units: 2, number: "12", raised: 0.6 }, seed, houseStyle(seed)))
    for (const g of garages) assert.ok(b.u + b.w / 2 <= g.u + 1e-9 || b.u - b.w / 2 >= g.u + g.w - 1e-9 || b.v - b.h / 2 >= g.v + g.h, `${b.kind} at ${b.u} (seed ${seed})`);
  // The letter box goes to the door's other side, not away.
  assert.ok(frontFixtures({ length: 7.5, bottom: 0, top: 9, doors: [door], garages }, 5).some((b) => b.kind === "mailbox" && b.u < door.u));
});
