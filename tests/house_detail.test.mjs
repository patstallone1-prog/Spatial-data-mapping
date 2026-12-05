// House detail (docs/house-detail.mjs, docs/100 part 5): what is added sits on or in the measured
// walls and never moves an opening, the footprint or the height.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DETAIL, clearSpans, frontBands, frontFixtures, rectOutline, revealQuads, sashMembers, trimKind,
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
  const f = frontFixtures({ length: 7.5, bottom: 0, top: 9, doors: [{ u: 5.2, w: 1, v: 1.2, h: 2.1 }], garages: [{ u: 0.6, w: 2.6 }], windows: [{ u: 1, w: 1, v: 4, h: 1.6 }], raised: 1.2, units: 2, number: "2341" }, 7);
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
  for (let i = 0; i < 40; i += 1) { const d = windowDressing(win, 11, i); seen.add(d?.kind || "none"); if (d?.kind === "blinds") assert.ok(d.slats.w <= win.w); }
  assert.ok(seen.has("blinds") && seen.has("curtains") && seen.has("none"));
  assert.deepEqual(windowDressing(win, 11, 3), windowDressing(win, 11, 3));
});
