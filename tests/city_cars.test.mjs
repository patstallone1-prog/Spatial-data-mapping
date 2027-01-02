// The one table of cars (docs/city/rules.json vehicles.cars, docs/city/cars.mjs, docs/220-cars.md): every
// body the game draws has its own name and figures, no two alike, and within a class the dearer goes better.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { carId, carOf, circle, driveOf, drivenBy, figures, forSale, goes, marks, metresToStop, pullAt, secondsTo, shadeFor, topMph } from "../docs/city/cars.mjs";
import { DRIVE, carState, maxCurvature, stepCar } from "../docs/city/car-control.mjs";
import { loadRules } from "../docs/city/core.mjs";
import { BODY_MIX, CAR_MODELS, FLEET_DIMS, FLEET_FOR, VEHICLE_DIMS, bodyOf } from "../docs/city/vehicles.mjs";

const RAW = JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url), "utf8")), R = loadRules(RAW), T = R.vehicles.cars, all = Object.values(T);
const long = (c) => { const b = c.id.split(".")[1]; return (CAR_MODELS[b]?.dims || FLEET_DIMS[b])[2]; };

test("every body the game draws a kind with is a car of the table, and nothing else is", () => {
  const drawn = new Set();
  for (const kind of Object.keys(VEHICLE_DIMS)) for (let i = 0; i < 400; i += 1) if (BODY_MIX[kind] || FLEET_FOR[kind]) drawn.add(`${kind}.${bodyOf(kind, i / 400).id}`);
  assert.deepEqual([...drawn].sort(), Object.keys(T).sort());
  for (const m of Object.values(R.vehicles.models)) assert.ok(T[m.car], "a kind's first car is there");
  for (let i = 0; i < 50; i += 1) assert.equal(carOf(R, "sedan", i / 50).id, carId("sedan", i / 50));
  assert.equal(carOf(R, "bike", 0.2), null);
});

test("no two are alike in anything, and no real maker or model is named", () => {
  for (const of of [(c) => c.name, (c) => c.price, (c) => c.top_kmh, topMph, (c) => c.push, (c) => c.power, (c) => c.brake, (c) => c.grip, (c) => c.lock, (c) => c.wheel, (c) => c.kg, (c) => c.look]) {
    const v = all.map(of); assert.equal(new Set(v).size, v.length, `${of}: ${v.join(", ")}`);
  }
  const real = /acura|alfa|aston|astra|audi|bentley|bmw|buick|cadillac|chevrolet|chrysler|citro|civic|corolla|corsa|corvette|cuore|daihatsu|dacia|dodge|ferrari|fiat|ford|genesis|gmc|honda|hyundai|infiniti|isuzu|jaguar|jeep|kia|lancia|lexus|lincoln|lotus|lucid|mazda|mercedes|mini|mitsubishi|nissan|opel|peugeot|polestar|pontiac|porsche|ram\b|renault|rivian|rolls|saab|seat|skoda|sonata|subaru|suzuki|tesla|toyota|vauxhall|volkswagen|volvo|type r|interceptor/i;
  for (const c of all) assert.ok(!real.test(c.name), c.name);
});

test("within a class the dearer goes better; among those that work, it weighs more", () => {
  for (const cls of ["sport", "family", "country"]) {
    const row = all.filter((c) => c.class === cls).sort((a, b) => a.price - b.price); assert.ok(row.length > 1);
    for (let i = 1; i < row.length; i += 1) assert.ok(goes(R, row[i]) > goes(R, row[i - 1]) + 0.3, `${row[i].name} against ${row[i - 1].name}`);
  }
  const work = all.filter((c) => c.class === "work").sort((a, b) => a.price - b.price);
  for (let i = 1; i < work.length; i += 1) { assert.ok(work[i].kg > work[i - 1].kg * 1.1); assert.ok(circle(work[i], long(work[i])) > circle(work[i - 1], long(work[i - 1]))); }
  // Over everything you would buy to drive, from the cheapest to the sports car.
  const cars = forSale(R).filter((c) => !["work", "country"].includes(c.class) && c.fuel !== "electric");
  for (let i = 1; i < cars.length; i += 1) assert.ok(goes(R, cars[i]) > goes(R, cars[i - 1]), `${cars[i].name} against ${cars[i - 1].name}`);
});

test("each goes as it looks", () => {
  const C = (id) => T[id], fast = C("sports.porsche"), tiny = C("economy.cuore"), pick = C("pickup.frontier"), gt = C("sedan.civic");
  for (const c of all) if (c !== fast) { assert.ok(fast.top_kmh > c.top_kmh && fast.grip > c.grip && fast.brake > c.brake && secondsTo(fast, 48) < secondsTo(c, 48), c.name); }
  assert.ok(circle(tiny, long(tiny)) < Math.min(...all.filter((c) => c !== tiny).map((c) => circle(c, long(c)))), "the little one turns tightest");
  assert.ok(circle(pick, long(pick)) > 1.3 * circle(gt, long(gt)), "the pickup turns wide");
  assert.equal(all.reduce((a, b) => (b.kg > a.kg ? b : a)).id, "bus.bus");
  assert.ok(marks(R, fast).corners === 10 && marks(R, C("bus.bus")).speed === 1);
});

test("what is said of a car is what it does: driven on the page it gets there, stops there and goes no faster", () => {
  for (const c of all) {
    const D = driveOf(c, DRIVE), top = c.top_kmh / 3.6, st = carState({ length: long(c) });
    let t = 0, half = null;
    for (; t < 60; t += 0.02) { stepCar(st, { up: true }, 0.02, { top }, D); if (half === null && st.v >= 30 / 2.2369) half = t; }
    assert.ok(Math.abs(st.v - top) < 0.3, `${c.name}: ${st.v} of ${top}`);
    assert.ok(pullAt(c, top - 0.05) > 0, `${c.name} still pulls at its top`);
    assert.ok(Math.abs(half - secondsTo(c, 48.28)) < 0.8, `${c.name}: ${half} s, said ${secondsTo(c, 48.28)}`);
    assert.ok(Math.abs(maxCurvature(20, 2.7, D) - c.grip / 400) < 1e-9);
    assert.ok(metresToStop(c, 48.28) > 5 && metresToStop(c, 48.28) < 20);
    assert.equal(figures(c)[0][1], `${topMph(c)} mph`);
  }
});

test("one bought is drawn as the one bought, whatever its paint", () => {
  for (const c of forSale(R)) for (const u of [0.02, 0.4, 0.77]) assert.equal(carId(c.id.split(".")[0], shadeFor(c.id, u)), c.id);
  assert.ok(!forSale(R).some((c) => ["bus", "patrol", "taxi", "ambulance", "tow_truck"].includes(c.id.split(".")[0])));
  assert.equal(drivenBy(R).length, all.length);
});
