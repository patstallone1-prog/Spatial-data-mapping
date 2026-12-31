// Room for new squares in the far city that stands (tools/unreal/far_open.mjs).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Piece, glb } from "../tools/unreal/far_city.mjs";
import { opened, standing } from "../tools/unreal/far_open.mjs";
import { readGlb } from "../tools/unreal/far_shore.mjs";

const v = (x, z, y = 1) => [x, y, z, 0.5, 0.5, 0.5, 0, 0], quad = (x0, z0, x1, z1) => [[v(x0, z0), v(x0, z1), v(x1, z0)], [v(x1, z0), v(x0, z1), v(x1, z1)]];
const area = (ts) => ts.reduce((n, [a, b, c]) => n + Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2])) / 2, 0);

test("what lies on a new square goes, exactly at its lines; what lies beside it is the very same triangle", () => {
  const ts = [...quad(-300, 0, 800, 200), ...quad(600, 300, 700, 400)], { kept, cut } = opened(ts, new Set(["0:0"]));
  assert.equal(cut, 2); assert.ok(Math.abs(area(ts) - area(kept) - 250 * 200) < 1e-6); assert.ok(kept.includes(ts[2]) && kept.includes(ts[3]));
  for (const t of kept) { const x = (t[0][0] + t[1][0] + t[2][0]) / 3; assert.ok(x < 0 || x > 250); }
  assert.equal(opened(quad(600, 300, 700, 400), new Set(["0:0"])), null, "a piece it does not touch is left alone");
});

const put = (dir, pieces) => { fs.mkdirSync(dir, { recursive: true }); const rows = Object.entries(pieces).map(([name, ts]) => { const p = new Piece(); for (const t of ts) p.add(t); const b = glb(p, [0, 0, 0], name, name.split("_").slice(0, 2).join("_")); fs.writeFileSync(path.join(dir, `${name}.glb`), b); return { file: `${name}.glb`, material: name.split("_").slice(0, 2).join("_"), size: 500, origin: [0, 0, 0], triangles: ts.length, bytes: b.length }; }); fs.writeFileSync(path.join(dir, "far_city.json"), JSON.stringify({ schema: "kerbside.far_city/1", tiles: ["9:9"], tile_m: 250, pieces: rows })); };

test("only the pieces that change are written, one that is empty is named, and a later folder stands for its sorts", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "far-open-")), at = (n) => path.join(dir, n);
  put(at("first"), { far_plain_500_0_0: quad(-100, 0, 100, 100), far_plain_500_5_5: quad(2500, 2500, 2600, 2600), far_house_500_0_0: quad(10, 10, 20, 20), far_land_8000_0_0: quad(-1000, -1000, 1000, 1000) });
  put(at("shore"), { far_land_8000_0_1: quad(-50, -50, 50, 50) });
  assert.deepEqual([...standing([at("first"), at("shore")]).keys()].sort(), ["far_house_500_0_0.glb", "far_land_8000_0_1.glb", "far_plain_500_0_0.glb", "far_plain_500_5_5.glb"]);
  execFileSync(process.execPath, ["tools/unreal/far_open.mjs", "0:0", at("out"), at("first"), at("shore")]);
  const m = JSON.parse(fs.readFileSync(at("out/far_city.json")));
  assert.deepEqual(m.pieces.map((p) => p.file).sort(), ["far_land_8000_0_1.glb", "far_plain_500_0_0.glb"]); assert.deepEqual(m.gone, ["far_house_500_0_0"]); assert.deepEqual(m.tiles, ["9:9", "0:0"]);
  assert.ok(Math.abs(area(readGlb(fs.readFileSync(at("out/far_plain_500_0_0.glb"))).triangles) - 100 * 100) < 1);
  // A house of the new square that stands over its outer line is whole there: its far half goes too.
  put(at("houses"), { far_house_500_m1_0: [...quad(-8, 10, 5, 20), ...quad(-60, 10, -50, 20)] }); fs.writeFileSync(at("list.json"), JSON.stringify({ houses: [{ id: "a", square: "0:0", ring: [[-8, 10], [5, 10], [5, 20], [-8, 20]] }] }));
  execFileSync(process.execPath, ["tools/unreal/far_open.mjs", "0:0", at("edge"), at("first"), at("houses"), "--houses", at("list.json"), "--whole", "far_house"]);
  assert.ok(Math.abs(area(readGlb(fs.readFileSync(at("edge/far_house_500_m1_0.glb"))).triangles) - 100) < 0.1);
  fs.rmSync(dir, { recursive: true });
});
