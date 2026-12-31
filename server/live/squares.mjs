// Which part of the city is built in Unreal: the 250 m squares that are in its map (tools/unreal/city-tiles.json,
// "x:z" of each square's corner in the page's metres / 250). The living city is as large as they are: until
// 30 December 2026 it was the Marina's box alone, and from Fillmore Street eastward and up the hill nobody lived,
// parked or traded in streets that had long been built.
import { readFileSync } from "node:fs";

export const SQUARE_M = 250;
export const BUILT = new Set(JSON.parse(readFileSync(new URL("../../tools/unreal/city-tiles.json", import.meta.url), "utf8")));
export const inSquares = (x, z, squares = BUILT) => squares.has(`${Math.floor(x / SQUARE_M)}:${Math.floor(z / SQUARE_M)}`);
//: The box round them all ({x0, z0, x1, z1}), ``margin`` m wider: the streets between two parts are in it, for whoever drives across.
export function roundSquares(squares = BUILT, margin = 60) {
  const b = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
  for (const s of squares) { const [i, j] = s.split(":").map(Number); b.x0 = Math.min(b.x0, i * SQUARE_M); b.z0 = Math.min(b.z0, j * SQUARE_M); b.x1 = Math.max(b.x1, (i + 1) * SQUARE_M); b.z1 = Math.max(b.z1, (j + 1) * SQUARE_M); }
  return { x0: b.x0 - margin, z0: b.z0 - margin, x1: b.x1 + margin, z1: b.z1 + margin };
}
