#!/usr/bin/env node
// Single models of the Amazon Berkeley Objects set (Amazon.com, CC BY 4.0) made ready for homes:
//   node tools/interiors/abo_pieces.mjs --out DIR [id ...]      (docs/230-homes.md)
// One file is fetched at a time a worker, made small (normalize_glb.mjs) and the original deleted.
// Writes DIR/<id>.glb and DIR/pieces.json {id: {kind, name, size, triangles, bytes, path}}.
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const run = promisify(execFile), HERE = path.dirname(new URL(import.meta.url).pathname), args = process.argv.slice(2), out = args.splice(args.indexOf("--out"), 2)[1];
const index = JSON.parse(fs.readFileSync(path.join(out, "../abo/models.json")));
const jobs = fs.readFileSync(path.join(HERE, "abo-picks.txt"), "utf8").split("\n").filter((l) => l && !l.startsWith("#")).flatMap((l) => { const [kind, tris, ...ids] = l.trim().split(/\s+/); return ids.map((id) => ({ kind, tris, id })); });
fs.mkdirSync(out, { recursive: true });
const file = path.join(out, "pieces.json"), done = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : {};
const todo = jobs.filter((j) => (!args.length || args.includes(j.id)) && !(fs.existsSync(path.join(out, `${j.id}.glb`)) && done[j.id]));
for (const j of jobs) if (done[j.id]) done[j.id].kind = j.kind;
async function worker() {
  for (let j = todo.shift(); j; j = todo.shift()) {
    const m = index[j.id], raw = path.join(out, `${j.id}.raw`);
    if (!m) { console.log(j.id, j.kind, "not in the set"); continue; }
    try {
      await run("curl", ["-sSf", "-A", "asset-fetch/1.0", "-m", "150", "-o", raw, `https://amazon-berkeley-objects.s3.amazonaws.com/3dmodels/original/${m.path}`]);
      const big = Math.max(...m.size) > 1.2 ? 1024 : 512;
      const { stdout } = await run(process.execPath, [path.join(HERE, "normalize_glb.mjs"), raw, path.join(out, `${j.id}.glb`), "--size", m.size.join(","), "--tris", j.tris, "--tex", String(["rug", "wall_art", "bed", "sofa"].includes(j.kind) ? 1024 : big)]);
      const r = JSON.parse(stdout.trim().split("\n").pop());
      done[j.id] = { kind: j.kind, name: m.n, size: r.size_m, triangles: r.triangles, bytes: r.bytes, path: m.path };
      fs.writeFileSync(file, JSON.stringify(done, null, 1));
    } catch (e) { console.log(j.id, j.kind, String(e.stderr || e.message).slice(0, 160)); }
    fs.rmSync(raw, { force: true });
  }
}
await Promise.all([worker(), worker(), worker(), worker(), worker()]);
fs.writeFileSync(file, JSON.stringify(done, null, 1));
console.log(Object.keys(done).length, "ready", (Object.values(done).reduce((n, p) => n + p.bytes, 0) / 1e6).toFixed(1), "MB");
