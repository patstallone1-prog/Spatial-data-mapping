// Every car as Unreal gets it is whole (the owner, 2 January 2027: "a deformed fender on a car model"): nothing of it is seen from behind where Unreal
// leaves the back of a sheet out, the street does not show through a wheel arch, no lamp is pierced by the body under it, and a dark place of a car's
// picture keeps its color. tools/unreal/unpack_models.mjs is run over all eleven, as the import does.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { after, before, test } from "node:test";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url))), TOOLS = path.join(ROOT, "tools/unreal"), MODELS = JSON.parse(fs.readFileSync(path.join(TOOLS, "live_models.json"), "utf8")).models, OUT = fs.mkdtempSync(path.join(os.tmpdir(), "cars-whole-"));
const IDS = Object.keys(MODELS).filter((id) => id !== "bike"), cars = new Map(); let sides, wells, sharp, missing = null;
before(async () => {
  const need = createRequire(path.join(TOOLS, "unpack_models.mjs"));
  try { for (const n of ["@gltf-transform/core", "@napi-rs/canvas", "meshoptimizer", "three"]) need.resolve(n); sharp = (await import(pathToFileURL(need.resolve("sharp")).href)).default; } catch { missing = "the exporter's packages are not installed"; return; }
  // (Four at a time: a minute and more in a row.)
  await Promise.all([0, 1, 2, 3].map((k) => new Promise((good, bad) => { const run = spawn(process.execPath, [path.join(TOOLS, "unpack_models.mjs"), OUT, ...IDS.filter((_, i) => i % 4 === k).map((id) => path.join(ROOT, MODELS[id].file))], { stdio: ["ignore", "ignore", "pipe"], env: { ...process.env, KERBSIDE_UNCUT: "1" } }); let said = ""; run.stderr.on("data", (d) => { said += d; }); run.on("close", (code) => (code ? bad(new Error(said)) : good())); })));
  const look = await import("../tools/unreal/car_look.mjs"); sides = await import("../tools/unreal/car_sides.mjs"); wells = await import("../tools/unreal/car_wells.mjs");
  for (const id of IDS) { const file = path.join(OUT, path.basename(MODELS[id].file)); cars.set(id, { doc: await look.readModel(file), hubs: JSON.parse(fs.readFileSync(file.replace(/\.glb$/, ".json"), "utf8")).wheels }); }
});
after(() => fs.rmSync(OUT, { recursive: true, force: true }));

test("no part of a car is seen from behind only: it would not be there in Unreal", (t) => {
  if (missing) return t.skip(missing);
  for (const [id, { doc, hubs }] of cars) {
    // (From where a player looks: the body's paint has two sides, the rest one.)
    const { P, of } = sides.allOf(doc), { front, back } = sides.seenFrom(P, sides.closely(Object.values(hubs), 0.8), 420, 6); let bad = 0, all = 0;
    for (const [i, [part]] of of.entries()) { all += front[i] + back[i]; if (!sides.TWO_SIDED.test(part.getMaterial()?.getName() || "")) bad += back[i]; }
    assert.ok(bad / all < 0.006, `${id}: ${(100 * bad / all).toFixed(2)} % of what is seen of it is the back of a sheet`);
  }
});
test("the street does not show through a wheel arch", (t) => {
  if (missing) return t.skip(missing);
  for (const [id, { doc, hubs }] of cars) {
    const list = Object.values(hubs), tris = wells.sheetsOf(doc.getRoot()), out = wells.standOut(list);
    for (const axle of wells.axlesOf(list)) for (const side of [-1, 1]) {
      const arch = wells.archOf(tris, axle[0], side, out); if (!arch || Math.max(...arch.run.map((p) => p.d)) > wells.WELL.arch * axle[0][3]) continue;   // (the truck's stand under its floor)
      assert.ok(arch.free <= wells.WELL.free, `${id}, axle at ${axle[0][2]}: open at ${arch.free} places`);
    }
  }
});
test("no lamp we made is pierced by the body", async (t) => {
  if (missing) return t.skip(missing);
  const { LAMPS } = await import("../docs/city/vehicles.mjs"), { outermost } = await import("../tools/unreal/car_lamps.mjs");
  for (const [id, end, name] of [["jeep", -1, "head"], ["cuore", -1, "head"], ["porsche", -1, "head"], ["jeep", 1, "tail"], ["glk", 1, "tail"], ["e450", 1, "tail"]]) {
    const lamp = [], rest = [], [out, up, wide, tall] = LAMPS[id][name], { P, of } = sides.allOf(cars.get(id).doc);
    for (const [i, [part]] of of.entries()) { const q = [0, 1, 2].map((j) => [P[i * 9 + j * 3], P[i * 9 + j * 3 + 1], P[i * 9 + j * 3 + 2]]); if (q.every((p) => p[2] * end < 0)) continue; if ([-1, 1].every((c) => q.every((p) => p[0] < c * out - wide) || q.every((p) => p[0] > c * out + wide)) || q.every((p) => p[1] < up - tall) || q.every((p) => p[1] > up + tall)) continue; (part.getMaterial()?.getName() === "lamp" ? lamp : rest).push(q); }
    let through = 0, all = 0;
    for (const side of [-1, 1]) for (let a = -0.66; a <= 0.67; a += 0.04) for (let b = -0.66; b <= 0.67; b += 0.04) { const x = side * out + a * wide / 2, y = up + b * tall / 2, l = outermost(lamp, x, y, end), r = outermost(rest, x, y, end); if (l === null) continue; all += 1; if (r !== null && r * end > l * end + 1e-4) through += 1; }
    // (Nor has it teeth: all of the round it is meant to fill is there.)
    let gaps = 0, whole = 0; for (const side of [-1, 1]) for (let a = -0.9; a <= 0.91; a += 0.05) for (let b = -0.9; b <= 0.91; b += 0.05) { if (Math.hypot(a, b) > 0.9) continue; const x = side * out + a * wide / 2, y = up + b * tall / 2; if (outermost(rest, x, y, end) === null) continue; whole += 1; if (outermost(lamp, x, y, end) === null) gaps += 1; }
    assert.ok(gaps / whole < 0.006, `${id} ${name}: ${gaps} of ${whole} places of it are missing`);
    // (The Jeep's is round: no corner of it stands out, below and towards the middle of the car. The other way is its side marker.)
    if (id === "jeep" && name === "head") for (let k = 9; k < 36; k += 1) for (let q = 1.1; q < 1.6; q += 0.02) assert.equal(outermost(lamp, out + q * Math.cos(k * Math.PI / 18) * wide / 2, up + q * Math.sin(k * Math.PI / 18) * tall / 2, end), null, `the Jeep's lamp stands out at ${k * 10} degrees`);
    assert.ok(all > 1000, `${id} ${name}: a lamp is there (${all})`); assert.ok(through / all < 0.01, `${id} ${name}: the body comes through at ${through} of ${all}`);
  }
});
test("the sports car has no police lamps on its roof, and the bar in the Sonata's rear door is black", async (t) => {
  if (missing) return t.skip(missing);
  const pieces = (id, [lo, hi]) => { const { P, of } = sides.allOf(cars.get(id).doc); return of.filter((_, i) => [0, 1, 2].every((j) => [0, 1, 2].every((k) => { const q = k ? P[i * 9 + j * 3 + k] : Math.abs(P[i * 9 + j * 3 + k]); return q >= lo[k] && q <= hi[k]; }))).map(([part]) => part.getMaterial().getName()); };
  const { BITS } = await import("../tools/unreal/car_bits.mjs");
  assert.ok(!pieces("porsche", BITS.porsche.out[0]).some((n) => n !== "body"), "only the roof itself is left there"); assert.ok(pieces("sonata", BITS.sonata.black[0]).filter((n) => n === "trim-black").length >= 15, "the left one; on the right the painted pillar is before it");
});
test("the dark of the Jeep's windows and tires comes through as it is, in all its shades", async (t) => {
  if (missing) return t.skip(missing);
  const raw = async (doc) => (await sharp(Buffer.from(doc.getRoot().listTextures()[0].getImage())).ensureAlpha().raw().toBuffer()), look = await import("../tools/unreal/car_look.mjs");
  const was = await raw(await look.readModel(path.join(ROOT, MODELS.jeep.file))), is = await raw(cars.get("jeep").doc); assert.equal(is.length, was.length);
  let off = 0; for (let i = 0; i < is.length; i += 1) off = Math.max(off, Math.abs(is[i] - was[i])); assert.ok(off <= 1, `${off} of 255 off`);
});
