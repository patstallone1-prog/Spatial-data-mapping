// The tool that draws damaged cars (tools/dev/car_damage.mjs), by what it writes without a browser: the rows of cars Unreal reads in
// its picture tour (Kerbside.Hurt, KerbsidePlay.cpp).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { ROW } from "../docs/city/car-dents.mjs";

const TOOL = fileURLToPath(new URL("../tools/dev/car_damage.mjs", import.meta.url)), run = (...args) => spawnSync(process.execPath, [TOOL, ...args], { encoding: "utf8" });

test("a line for each car and case: its model, paint, turn and marks; a car as new has no marks", () => {
  const dir = mkdtempSync(join(tmpdir(), "car-rows-")), file = join(dir, "rows.txt");
  try {
    const r = run("--rows", file, "--ids", "civic,bus", "--cases", "new,wall,shot", "--colour", "#8e1f1c", "--turn", "90"); assert.equal(r.status, 0, r.stderr);
    const lines = readFileSync(file, "utf8").split("\n").map((l) => l.split(" ")); assert.equal(lines.length, 6);
    assert.deepEqual(lines.map((l) => l.slice(0, 3).join(" ")), ["civic", "bus"].flatMap((id) => Array(3).fill(`${id} #8e1f1c 90`)));
    for (const [i, l] of lines.entries()) { if (i % 3 === 0) { assert.equal(l.length, 3); continue; } const bytes = Buffer.from(l[3], "base64"); assert.equal(bytes.length, ROW.wide * ROW.high * 8); assert.ok(bytes.some((b) => b)); }
    assert.notEqual(lines[1][3], lines[4][3], "a bus is not bent as a small car is");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("without a place to write to it says so", () => { const r = run("--ids", "civic"); assert.notEqual(r.status, 0); assert.match(r.stderr, /--out is needed/); });
