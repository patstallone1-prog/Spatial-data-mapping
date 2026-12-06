// San Francisco's fog and sea breeze on the game's date (docs/sf-fog.mjs, docs/111).
import assert from "node:assert/strict";
import { test } from "node:test";
import { FOG_MONTHS, FOG_VISIBILITY, fogAt, localParts, seaBreeze } from "../docs/sf-fog.mjs";

const at = (y, m, d, h) => new Date(Date.UTC(y, m, d, h + 7));   // local daylight time (PDT)

test("a day is foggy or not as a whole, the same for every player", () => {
  const a = fogAt(new Date("2026-07-14T13:00:00Z")), b = fogAt(new Date("2026-07-14T13:00:00Z"));
  assert.deepEqual(a, b);
  const hours = Array.from({ length: 23 }, (_, h) => fogAt(at(2026, 6, 14, h)).foggyDay);
  assert.ok(hours.every((f) => f === hours[0]));
});

test("summer is the marine layer's, most days; winter's is radiation fog, a few", () => {
  const days = (y, m) => Array.from({ length: 28 }, (_, d) => fogAt(at(y, m, d + 1, 6)).foggyDay).filter(Boolean).length;
  const july = days(2026, 6), march = days(2026, 2);
  assert.ok(july >= 10 && july <= 24, `July ${july}`);
  assert.ok(march <= 8, `March ${march}`);
  assert.equal(FOG_MONTHS[6].kind, "advection");
  assert.equal(FOG_MONTHS[0].kind, "radiation");
});

test("the marine layer is thick at dawn, burnt off by early afternoon", () => {
  let day = null;
  for (let d = 1; d <= 31 && !day; d += 1) if (fogAt(at(2026, 6, d, 6)).foggyDay) day = d;
  assert.ok(day);
  const dawn = fogAt(at(2026, 6, day, 6)), noon = fogAt(at(2026, 6, day, 13));
  assert.ok(dawn.density > 0.4 && dawn.visibility_m < 600, JSON.stringify(dawn));
  assert.ok(noon.density < dawn.density);
  assert.ok(dawn.visibility_m >= FOG_VISIBILITY.thick_m);
  // Rain clears it.
  assert.equal(fogAt(at(2026, 6, day, 6), { rain: true }).density, 0);
});

test("the sea breeze builds in the afternoon from the west-north-west", () => {
  const morning = seaBreeze(at(2026, 6, 14, 8), { wind: 3, windFrom: 180 });
  const afternoon = seaBreeze(at(2026, 6, 14, 16), { wind: 3, windFrom: 180 });
  assert.ok(afternoon.wind > morning.wind + 3);
  assert.ok(Math.abs(afternoon.windFrom - 290) < Math.abs(morning.windFrom - 290));
  assert.equal(localParts(new Date("2026-07-14T23:30:00Z")).hour, 16.5);
});
