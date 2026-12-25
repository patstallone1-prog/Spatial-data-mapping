// Dirt that comes off where you point (server/live/work-films.mjs).
import assert from "node:assert/strict";
import { test } from "node:test";
import { doneOf, filmInUnreal, makeFilm, paneFilm, piecesOf, stroke, toldFilm } from "../server/live/work-films.mjs";

const PANE = { x: 10, y: 2, z: 20, nx: 0, nz: 1, w: 1.2, h: 1.6 };
test("a pane's film lies over the pane, and faces out of it in Unreal", () => {
  const f = filmInUnreal(toldFilm(paneFilm("w", PANE))), mid = [f.x + (f.u[0] + f.v[0]) / 2, f.y + (f.u[1] + f.v[1]) / 2, f.z + (f.u[2] + f.v[2]) / 2];
  assert.ok(Math.abs(mid[0] - 1000) < 0.2 && Math.abs(mid[1] - 2001.2) < 0.2 && Math.abs(mid[2] - 200) < 0.2, mid.join());
  const out = [f.u[1] * f.v[2] - f.u[2] * f.v[1], f.u[2] * f.v[0] - f.u[0] * f.v[2]]; assert.ok(out[1] > 0 && Math.abs(out[0]) < 1e-6, "u x v is the way out");
  assert.equal(f.cells.length, f.cols * f.rows); assert.match(f.cells, /^[0-9a-f]+$/);
});
test("it comes off where you point, there alone, and all of it in time", () => {
  const f = paneFilm("w", PANE); let now = 1000; stroke(f, 0.1, 0.1, now); const far = f.cells.at(-1); for (let k = 0; k < 8; k += 1) stroke(f, 0.1, 0.1, (now += 120));
  assert.ok(f.cells[0] < 0.2, `${f.cells[0]}`); assert.equal(f.cells.at(-1), far); assert.equal(piecesOf(f, 4), 0);
  const begun = now; for (let pass = 0; pass < 6 && piecesOf(f, 4) < 4; pass += 1) for (let j = 0; j <= 6; j += 1) for (let i = 0; i <= 8; i += 1) stroke(f, j % 2 ? 1 - i / 8 : i / 8, j / 6, (now += 120));
  assert.equal(piecesOf(f, 4), 4); assert.ok(now - begun < 45_000, `${(now - begun) / 1000} s of wiping`);
});
test("nothing for a stroke off the film, or a flood of them", () => {
  const f = paneFilm("w", PANE); stroke(f, 1.4, 0.5, 1000); stroke(f, NaN, 0.5, 1100); assert.equal(doneOf(f), 0);
  for (let k = 0; k < 500; k += 1) stroke(f, 0.5, 0.5, 2000); assert.ok(doneOf(f) < 0.1);
});
test("what is laid on goes the other way", () => {
  const f = makeFilm({ id: "p", kind: "paint", on: "wall", start: "bare", corner: { x: 0, y: 0, z: 0 }, u: [1, 0, 0], v: [0, 1, 0] }); assert.equal(doneOf(f), 0); let now = 0;
  for (let k = 0; k < 6; k += 1) stroke(f, 0.5, 0.5, (now += 200)); assert.ok(doneOf(f) > 0.02); assert.ok(Math.max(...f.cells) > 0.9);
});
