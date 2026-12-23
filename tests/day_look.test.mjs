// The daylight's four parts and how its light runs through them (docs/day-look.mjs, docs/156).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PARTS, KEYS, NIGHT_KEYS, partAt, dayLook, daylightAt, kelvinColour } from "../docs/day-look.mjs";
import { makeClock, CLOCK_SPEC } from "../docs/city/clock.mjs";
import { solarState } from "../docs/sky-clock.mjs";

test("the daylight is a morning, a late morning, an afternoon and an evening, 20/20/25/35", () => {
  assert.deepEqual(PARTS.map((p) => [p.name, p.share]), [["morning", 0.2], ["late morning", 0.2], ["afternoon", 0.25], ["evening", 0.35]]);
  assert.ok(Math.abs(PARTS.reduce((s, p) => s + p.share, 0) - 1) < 1e-9);
  const count = {};
  for (let i = 0; i < 2000; i += 1) { const n = partAt((i + 0.5) / 2000).name; count[n] = (count[n] || 0) + 1; }
  assert.deepEqual(count, { morning: 400, "late morning": 400, afternoon: 500, evening: 700 });
});

test("the day keeps its length: two thirds light, one third dark, and the sun its real path", () => {
  const c = makeClock(CLOCK_SPEC);
  assert.equal(c.dayReal, 2 * c.nightReal);
  // Half way through the light in real time is half way through the sun's own daylight.
  const at = c.epoch + 5 * c.cycle + c.dayReal * 0.65, s = c.sun(5);
  assert.ok(Math.abs(daylightAt(c.game(at), s) - 0.65) < 1e-6);
});

test("the light runs on without a step, from sunrise to sunset", () => {
  let was = null;
  for (let i = 0; i <= 2000; i += 1) {
    const l = dayLook(i / 2000, 0.6);
    const now = [l.sun, l.fill, l.exposure, ...l.sunColour, ...l.sky, ...l.haze];
    if (was) now.forEach((v, k) => assert.ok(Math.abs(v - was[k]) < 0.006, `u ${i / 2000}, value ${k}`));
    was = now;
  }
});

test("the evening is warm for most of its length, and warmer as it goes; noon is near white", () => {
  const warm = (u) => { const c = dayLook(u, 0.5).sunColour; return c[0] / c[2]; };
  assert.ok(warm(0.45) < 1.35);
  assert.ok(warm(0.75) > 1.5);
  for (let u = 0.66; u < 0.99; u += 0.03) assert.ok(warm(u + 0.03) >= warm(u));
  assert.ok(warm(1) > warm(0), "the last light is redder than the first");
});

test("the shade is cooler than the sun at every hour, and darker than it", () => {
  for (let u = 0; u <= 1; u += 0.05) {
    const l = dayLook(u, 0.5);
    assert.ok(l.sky[2] / l.sky[0] > l.sunColour[2] / l.sunColour[0], `u ${u}`);
    assert.ok(l.sun / l.fill > 1.9, `u ${u}: ${l.sun / l.fill}`);
    assert.ok(l.exposure > 0.9 && l.exposure < 1.4, "the exposure moves a little: the shade of a low sun was black without (seen 2026-12-22)");
  }
});

test("the sun's strength follows its height: gone once it is under the horizon", () => {
  assert.equal(dayLook(1, -0.05).sun, 0);
  assert.ok(dayLook(1, 0.03).sun > 0.2 && dayLook(1, 0.03).sun < 0.9);
  assert.equal(dayLook(0.5, 0.5).sun, KEYS[3].sun);
});

test("no key looks the same as a light bulb: colours are linear and the brightest channel is 1", () => {
  for (const k of [2700, 4300, 5800]) { const c = kelvinColour(k); assert.equal(Math.max(...c), 1); assert.ok(c[0] >= c[1] && c[1] >= c[2]); }
});

test("night: under the old one's fill, with more of it the moon's", () => {
  assert.ok(NIGHT_KEYS.fill < 1.35 && NIGHT_KEYS.fill > 0.5);
  assert.ok(NIGHT_KEYS.moon > 0.44);
});

test("the sky is set from it, and never the sun's place", () => {
  const src = readFileSync(new URL("../docs/environment-runtime.mjs", import.meta.url), "utf8");
  assert.match(src, /dayLook\(u,s\.altitude,look\)/);
  assert.match(src, /u\.sunPosition\.value\.fromArray\(s\.direction\)/);
  // (The sun's real place at the solstice's noon, whatever the look.)
  const noon = solarState(new Date("2026-12-21T20:10:00Z"), 37.8, -122.43);
  assert.ok(Math.abs(noon.altitude * 180 / Math.PI - 28.8) < 0.5);
});

test("the city's clock is right either side of both clock changes", async () => {
  const { cityTime } = await import("../docs/city/core.mjs");
  const at = (...u) => { const t = cityTime(Date.UTC(...u)); return [t.label, t.date]; };
  assert.deepEqual(at(2026, 2, 8, 9, 59, 59), ["Sun 01:59", 8]);
  assert.deepEqual(at(2026, 2, 8, 10, 0, 0), ["Sun 03:00", 8]);
  assert.deepEqual(at(2026, 10, 1, 8, 59, 59), ["Sun 01:59", 1]);
  assert.deepEqual(at(2026, 10, 1, 9, 0, 0), ["Sun 01:00", 1]);
  assert.deepEqual(at(2026, 11, 23, 7, 30, 0), ["Tue 23:30", 22]);
});
