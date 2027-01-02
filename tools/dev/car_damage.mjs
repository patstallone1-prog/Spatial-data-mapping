#!/usr/bin/env node
// Pictures of damaged cars, drawn by the text of Unreal's own materials (tools/unreal/car_damage.hlsl) in one headless Chrome:
//
//     node tools/dev/car_damage.mjs --out <folder> [--cases crash,pole,side] [--ids civic,glk] [--views front,side,high,rear]
//
// The cases are crashes as the city's rules have them (docs/city/car-dents.mjs). Each picture is <out>/<id>-<case>.jpg.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { addMarks, WHEELS } from "../../docs/city/car-dents.mjs";
import * as V from "../../docs/city/vehicles.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."), args = Object.fromEntries(process.argv.slice(2).reduce((out, a, i, all) => (a.startsWith("--") ? [...out, [a.slice(2), all[i + 1]]] : out), []));
if (!args.out && !args.rows) throw new Error("--out is needed");
const list = (v, d) => String(v ?? d).split(",").filter(Boolean), dimsOf = (id) => V.CAR_MODELS[id]?.dims || V.VEHICLE_DIMS[Object.entries(V.FLEET_FOR).find(([, f]) => f === id)[0]];
const CASES = {
  new: () => null,
  nudge: ([w, , l]) => ({ marks: [["d", -w * 0.3, 0.5, -l / 2, 0, 0, 1, 0.09, 0.35, 0.3, 0.75], ["s", -w / 2 + 0.1, 0.52, -l / 2 + 0.1, 0, 0.54, -l / 2, 0.06, 0.4]] }),
  wall: ([, , l]) => ({ glass: [1, 0, 0, 0], marks: [["d", 0, 0.5, -l / 2, 0.1, 0, 0.995, 0.5, 0, 0, 9], ["s", -0.6, 0.5, -l / 2, 0.6, 0.52, -l / 2, 0.12, 1]] }),
  pole: ([w, , l]) => ({ marks: [["d", w * 0.18, 0.5, -l / 2, 0, 0, 1, 0.42, 0.1, 0, 9]] }),
  side: ([w, , l]) => ({ glass: [0, 0, 0, 1], marks: [["d", w / 2, 0.55, 0.15, -1, 0, 0, 0.26, 0.75, 0.3, 0.95], ["s", w / 2, 0.6, -l * 0.3, w / 2, 0.64, l * 0.25, 0.09, 0.9], ["s", w / 2, 0.82, -l * 0.38, w / 2, 0.8, -l * 0.05, 0.03, 0.3]] }),
  rear: ([, , l]) => ({ glass: [0, 1, 0, 0], marks: [["d", 0.3, 0.55, l / 2, 0, 0, -1, 0.36, 0.85, 0.2, 1]] }),
  shot: ([w, , l]) => ({ glass: [0, 0, 0, 0], marks: [...Array.from({ length: 7 }, (_, i) => ["h", w / 2, 0.55 + 0.11 * (i % 3), -0.9 + i * 0.27, -1, 0, 0.1]), ["h", 0.2, 1.1, -l * 0.18, -0.1, -0.2, 0.97], ["h", -0.3, 1.18, -l * 0.16, 0.1, -0.2, 0.97]] }),
};
const ids = list(args.ids, "civic"), cases = list(args.cases, "nudge,wall,pole,side,rear,shot"), views = { side: ["flank", "side"], rear: ["rear", "side"], shot: ["flank", "high"], street: ["street"] };
// --rows <file>: no pictures, but the same cars as a file for Unreal's own row of them (Kerbside.Hurt, KerbsidePlay.cpp).
if (args.rows) {
  const { halfOf, rowOf } = await import("../../docs/city/car-dents.mjs"), lines = ids.flatMap((id) => cases.map((name) => { const dims = dimsOf(id), d = CASES[name]([2 * WHEELS[id][3], ...dims.slice(1)]); return [id, args.colour || "#1f4f8c", args.turn || "150", ...(d ? [Buffer.from(halfOf(rowOf({ ...d, marks: addMarks([], d.marks, dims, id), scratch: 0.4 }, dims, id)).buffer).toString("base64")] : [])].join(" "); }));
  fs.writeFileSync(args.rows, lines.join("\n")); console.log(args.rows, lines.length); process.exit(0);
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "car-damage-")), jobs = ids.flatMap((id) => cases.map((name) => ({ id, name }))), steps = jobs.flatMap(({ id, name }, i) => {
  const d = CASES[name]([2 * WHEELS[id][3], ...dimsOf(id).slice(1)]), damage = d && { ...d, marks: addMarks([], d.marks, dimsOf(id), id), scratch: 0.4 }, file = path.join(tmp, `${i}.js`);
  fs.writeFileSync(file, `try { return { id: ${JSON.stringify(id)}, name: ${JSON.stringify(name)}, ...(await window.shoot(${JSON.stringify({ id, damage, views: args.views ? list(args.views) : views[name] || ["front", "high", "close", "side"], ...(args.colour ? { colour: args.colour } : {}) })})) }; } catch (e) { return { error: String(e.stack || e) }; }`);
  return ["--js", file];
});
const init = path.join(tmp, "out.json"), fd = fs.openSync(init, "w"), hlsl = `window.__HLSL = ${JSON.stringify(fs.readFileSync(path.join(ROOT, "tools/unreal/car_damage.hlsl"), "utf8"))}`;
spawnSync(process.execPath, [path.join(ROOT, "tools/dev/kb_page.mjs"), "--page", "city/car-damage.html", "--init", hlsl, "--ready", "window.__ready", "--settle", "0", "--timeout", "120", "--no-store", "--console", ...steps], { stdio: ["ignore", fd, "inherit"] });
fs.closeSync(fd); fs.mkdirSync(args.out, { recursive: true });
for (const s of JSON.parse(fs.readFileSync(init, "utf8")).steps.map((q) => q.value || { error: q.error })) {
  if (s.error) { console.log("ERROR", s.error); continue; }
  const file = path.join(args.out, `${s.id}-${s.name}.jpg`); fs.writeFileSync(file, Buffer.from(s.png.split(",")[1], "base64")); console.log(file, s.info.join(" "), ...(s.errors.length ? ["\n", ...s.errors] : []));
}
fs.rmSync(tmp, { recursive: true, force: true });
