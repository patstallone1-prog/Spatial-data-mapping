// The Assets app's figures (docs/city/phone/assets-book.mjs): a car's value by its age, miles and
// damage, its fees and fuel a year; a home at the neighbourhood's market price, taxed on what was
// paid; and goods of value. (Its jobs page reads careers.mjs: tests/city_careers.test.mjs.)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { loadRules, vehicleFees } from "../docs/city/core.mjs";
import { assetBook, carValue, usedShare } from "../docs/city/phone/assets-book.mjs";

const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url))));
const m = R.money;

test("a car's share of its new price falls with age, between the rule's points", () => {
  assert.equal(usedShare(R, 0), 1);
  assert.equal(usedShare(R, 1), 0.8);
  assert.ok(Math.abs(usedShare(R, 2) - 0.675) < 1e-9);
  assert.equal(usedShare(R, 40), R.vehicles.used_share_by_age.at(-1)[1]);
});

test("a car's value: its age, more kilometres than usual, and damage take from it", () => {
  const spec = R.vehicles.models.sedan;
  assert.equal(carValue(R, { model: "sedan", year: 2026, odometer_km: 0 }, 2026), spec.price, "new: its price, never more");
  const usual = carValue(R, { model: "sedan", year: 2023, odometer_km: 42000 }, 2026);
  assert.equal(usual, Math.round(spec.price * usedShare(R, 3)));
  assert.ok(carValue(R, { model: "sedan", year: 2023, odometer_km: 90000 }, 2026) < usual, "driven hard");
  assert.ok(carValue(R, { model: "sedan", year: 2023, odometer_km: 42000, condition: 60 }, 2026) < usual, "dented");
});

test("the book: a car's fees and fuel, a home taxed on its price paid, goods of value, dearest first", () => {
  const st = {
    vehicles: [{ id: "v1", attrs: { model: "sedan", year: 2024, odometer_km: 28000, value: m(25000), plate: "8ABC123" }, custody: "owner" }],
    homes: [{ id: "home:w1:101", attrs: { label: "#101", address: "3301 Pierce St", type: "apartment", sqft: 800, beds: 1, lon: -122.4368, lat: 37.8003, county: "county:san-francisco", assessed: m(900000) } }],
    inventory: { hammer: 1, coffee: 3 },
  };
  const book = assetBook(R, st, { year: 2026 });
  const car = book.find((a) => a.kind === "vehicle"), home = book.find((a) => a.kind === "home");
  assert.ok(car && home);
  assert.equal(book[0], home, "dearest first");
  assert.equal(car.paid, m(25000));
  assert.equal(car.tax, vehicleFees(R, car.value).license);
  assert.ok(car.upkeep > vehicleFees(R, car.value).total, "fees and fuel");
  assert.ok(car.change < 0, "a car loses value");
  assert.ok(home.value > 0 && home.value !== home.paid, "at the market's price");
  assert.ok(home.tax > home.paid * 0.01 && home.tax < home.paid * 0.02, "about 1.2% of the price paid");
  assert.ok(home.change > 0, "a home's value rising");
  assert.equal(book.some((a) => a.sku === "coffee"), false, "a coffee is not an asset");
});
