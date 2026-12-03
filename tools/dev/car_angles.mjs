#!/usr/bin/env node
// Pictures of the bought-in cars from every side (docs/city/car-angles.html), written as PNGs:
// one headless Chrome (tools/dev/kb_page.mjs, under the heavy lock) for the whole set.
//
//     node tools/dev/car_angles.mjs --out /tmp/cars [--ids civic,glk] [--lods full,npc,mid]
//          [--sets round,close] [--ao 1] [--light 1] [--flat 1] [--tag before]
//
// Each picture is <out>/<id>-<lod>-<set>[-<tag>].png; a line per picture is printed.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const args = Object.fromEntries(process.argv.slice(2).reduce((out, a, i, all) => (a.startsWith("--") ? [...out, [a.slice(2), all[i + 1]]] : out), []));
if (!args.out) throw new Error("--out is needed");
const list = (v, d) => String(v ?? d).split(",").filter(Boolean);
const ids = list(args.ids, "civic,sonata,glk,frontier,promaster,e450"), lods = list(args.lods, "full,npc,mid"), sets = list(args.sets, "round,close");
const jobs = ids.flatMap((id) => lods.flatMap((lod) => sets.map((set) => ({ id, lod, set, ao: +(args.ao ?? 1), light: +(args.light ?? 1), flat: +(args.flat ?? 0) }))));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "car-angles-"));
// One step a picture: a whole set returned at once (tens of megabytes over the DevTools socket)
// never arrived.
const steps = jobs.flatMap((job, i) => {
  const file = path.join(tmp, `step-${i}.js`);
  fs.writeFileSync(file, `try { const r = await window.shoot(${JSON.stringify(job)}); return { ...${JSON.stringify(job)}, png: r.png, info: r.info, size: r.size }; } catch (e) { return { ...${JSON.stringify(job)}, error: String(e) }; }`);
  return ["--js", file];
});
// (Its answer into a file: kb_page exits as soon as it has printed, and a pipe would be cut short.)
const answer = path.join(tmp, "out.json"), fd = fs.openSync(answer, "w");
const run = spawnSync(process.execPath, [path.join(ROOT, "tools/dev/kb_page.mjs"), "--page", "city/car-angles.html", "--ready", "window.__angles && window.__angles.ready", "--settle", "0", "--timeout", "120", "--no-store", ...steps],
  { stdio: ["ignore", fd, "inherit"], encoding: "utf8", env: process.env });
fs.closeSync(fd);
let result;
const text = fs.readFileSync(answer, "utf8");
try { result = JSON.parse(text); } catch { process.stderr.write(text.slice(0, 2000)); process.exit(1); }
const shots = (result.steps || []).map((s) => s.value || { error: s.error || "no answer" });
fs.mkdirSync(args.out, { recursive: true });
for (const s of shots) {
  if (s.error) { console.log(s.id, s.lod, s.set, "ERROR", s.error); continue; }
  const file = path.join(args.out, `${s.id}-${s.lod}-${s.set}${args.tag ? `-${args.tag}` : ""}.png`);
  fs.writeFileSync(file, Buffer.from(s.png.split(",")[1], "base64"));
  console.log(file, s.info.map((p) => `${p.name}:${p.tris}${p.shade ? "*" : ""}`).join(" "), s.size.map((v) => v.toFixed(3)).join("x"));
}
fs.rmSync(tmp, { recursive: true, force: true });
