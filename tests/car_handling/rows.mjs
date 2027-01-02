// The city's cars as the helper sends them to the game (server/live/play.mjs "cars"), a line each for drive.cpp.
import { readFileSync } from "node:fs";
import { drivenBy, readCars } from "../../docs/city/cars.mjs";
import { CAR_MODELS } from "../../docs/city/vehicles.mjs";
//: (Long, in meters: those whose bodies are not in that table.)
const LONG = { cuore: 3.7, jeep: 4.2, porsche: 4.5, truck: 7.1, bus: 12.2 };
const R = JSON.parse(readFileSync(new URL("../../docs/city/rules.json", import.meta.url)));
readCars(R.vehicles);
for (const c of drivenBy(R)) console.log([c.id, c.top, c.push, c.power, c.brake, c.grip, c.lock, c.wheel, c.kg, c.back, c.nose, c.high, (CAR_MODELS[c.id.split(".")[1]]?.dims[2] ?? LONG[c.id.split(".")[1]]) * 0.6].join(" "));
