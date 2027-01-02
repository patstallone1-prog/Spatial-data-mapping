// The cars by name: what each one is called, costs, weighs and does (rules.json vehicles.cars, the one
// table; docs/220-cars.md). A car is a kind (fleet.mjs's ``model``: economy, sedan, suv ...) drawn with one
// of the bodies that kind has (vehicles.mjs bodyOf, by its own number ``shade``), and it is the body that
// makes it what it is: a hatchback with a wing on its tail goes like one whether its owner bought it as an
// economy car or a sedan. So the table is by kind and body: "sedan.civic" and "sedan.sonata" are two cars.
//
// The same figures drive it (car-control.mjs on the page, AKerbsideCar in Unreal) and are shown where it is
// bought, looked at or stolen: nothing here is said of a car that it does not do.
//
// Pure (tests/city_cars.test.mjs).
import { bodyOf } from "./vehicles.mjs";

const MPH = 2.2369, G = 9.81;

//: Which car of the table a car of ``model`` whose number is ``shade`` is.
export const carId = (model, shade = 0) => `${model}.${bodyOf(model, shade).id}`;
//: Its row: {id, maker, name (maker and model), price, top_kmh, push, power, brake, grip, lock, wheel, kg, ...}.
//: A kind with one row only, or a body this kind has no row for, has the kind's first. Null: not a car (a bicycle).
export function carOf(R, model, shade = 0) {
  const T = R.vehicles?.cars || {}, own = T[carId(model, shade)];
  return own || T[R.vehicles?.models?.[model]?.car] || Object.values(T).find((c) => c.id.startsWith(`${model}.`)) || null;
}
export const carName = (R, model, shade = 0) => carOf(R, model, shade)?.name || R.vehicles?.models?.[model]?.name || "Car";
//: What is on a dealer's list: one you can buy, cheapest first.
export const forSale = (R) => Object.values(R.vehicles.cars).filter((c) => c.sold !== false).sort((a, b) => a.price - b.price);
//: A number (``shade``) that is drawn with this car's body, its paint by ``u`` (0..1): what a bought one is given.
export function shadeFor(id, u = 0.5) {
  const [model] = String(id).split(".");
  for (let i = 0; i < 400; i += 1) { const s = (u + i * 0.00731) % 1; if (carId(model, s) === id) return s; }
  return u;
}

// ---- what it does ------------------------------------------------------------------------------------

//: What the driving is done with (car-control.mjs DRIVE's own names), this car's in place of everybody's.
export function driveOf(car, D) {
  if (!car) return D;
  const wheel = car.wheel ?? 1;
  return { ...D, accel0: car.push, power: car.power, brakeMax: car.brake, grip: car.grip, maxWheel: car.lock, steerRate: D.steerRate * wheel, steerReturn: D.steerReturn * Math.sqrt(wheel) };
}
//: The same for Unreal (KerbsidePlay.h FKerbsideCarDrive): [{id, name, top, push, power, brake, grip, lock, wheel, back, nose, high, kg, mph}] in metres and seconds.
export const drivenBy = (R) => Object.values(R.vehicles.cars).map((c) => ({ id: c.id, name: c.name, top: Math.round(c.top_kmh / 3.6 * 1000) / 1000, push: c.push, power: c.power, brake: c.brake, grip: c.grip, lock: c.lock, wheel: c.wheel ?? 1, back: c.back ?? 0, nose: c.nose ?? 0.58, high: c.high ?? 0.54, kg: c.kg, mph: topMph(c) }));
//: How hard it pulls at ``v`` m/s, on the level with the pedal down: the same law as Unreal's (KerbsidePlay.cpp Pedals).
export function pullAt(car, v, D = { rolling: 0.12, drag: 0.00042 }) {
  const top = car.top_kmh / 3.6;
  return Math.min(car.push, car.power / Math.max(1, v)) * Math.max(0, Math.min(1, (top + 0.9 - v) / 1.5)) - D.rolling - D.drag * v * v;
}
//: Seconds from a stand to ``kmh`` with the pedal going down in 0.67 s; Infinity where it never gets there.
export function secondsTo(car, kmh) {
  const goal = kmh / 3.6; let v = 0, t = 0;
  for (; v < goal && t < 60; t += 0.02) { const gas = Math.min(1, t * 1.5); v += (gas * (pullAt(car, v) + 0.12 + 0.00042 * v * v) - 0.12 - 0.00042 * v * v) * 0.02; if (v < 0) v = 0; }
  return v >= goal ? t : Infinity;
}
//: Metres to a stand from ``kmh``, the pedal hard down.
export const metresToStop = (car, kmh) => (kmh / 3.6) ** 2 / (2 * car.brake);
//: The tightest circle it turns in at a crawl (m, its diameter).
export const circle = (car, length) => 2 * Math.max(2.2, length * 0.6) / Math.tan(car.lock);

//: The four things one feels, each 0..10 over the whole table: {speed, pull, brakes, corners}.
export function marks(R, car) {
  const all = Object.values(R.vehicles.cars), of = (k, f) => { const v = all.map(f), lo = Math.min(...v), hi = Math.max(...v); return Math.round((1 + 9 * (f(car) - lo) / Math.max(1e-9, hi - lo)) * 10) / 10; };
  return { speed: of("speed", (c) => c.top_kmh), pull: of("pull", (c) => 1 / secondsTo(c, 48)), brakes: of("brakes", (c) => c.brake), corners: of("corners", (c) => c.grip * Math.sqrt(c.wheel ?? 1)) };
}
//: One number for how well it goes: what dearer must be better at (the test).
export const goes = (R, car) => { const m = marks(R, car); return (m.speed + m.pull + m.brakes + m.corners) / 4; };

//: Said of it on a page: [[what, value]].
export function figures(car) {
  return [
    ["Top speed", `${Math.round(car.top_kmh / 3.6 * MPH)} mph`],
    ["0 to 30 mph", `${secondsTo(car, 30 * 1.60934).toFixed(1)} s`],
    ["Stops from 30 mph", `${Math.round(metresToStop(car, 30 * 1.60934) * 3.2808)} ft`],
    ["Holds in a bend", `${(car.grip / G).toFixed(2)} g`],
    ["Weighs", `${Math.round(car.kg * 2.20462 / 10) * 10} lb`.replace(/(\d)(?=(\d{3})+ )/g, "$1,")],
  ];
}
export const topMph = (car) => Math.round(car.top_kmh / 3.6 * MPH);

// ---- the table, as the rules give it -------------------------------------------------------------------

//: rules.json as it is loaded (core.mjs): each row told its own id and whole name, its price in minor units, and
//: each kind (vehicles.models) given its first car's figures: what asks by kind alone gets a real car's.
export function readCars(V, money = (v) => v) {
  if (!V?.cars) return V;
  for (const [id, c] of Object.entries(V.cars)) { c.id = id; c.name = `${c.maker} ${c.model}`; c.price = money(c.price); }
  for (const [kind, m] of Object.entries(V.models)) {
    const c = V.cars[m.car]; if (!c) continue;
    for (const k of ["price", "top_kmh", "kg", "fuel", "l_per_100km", "kwh_per_100km", "seats"]) if (c[k] !== undefined) m[k] = c[k]; else delete m[k];
  }
  for (const k of ["hour", "glass", "paint", "works", "round"]) if (V.repair) V.repair[k] = money(V.repair[k]);
  return V;
}
