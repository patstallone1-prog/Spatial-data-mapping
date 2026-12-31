#!/usr/bin/env node
// The floors of rooms that reach over their square's line into the next one, for ground_mend.mjs --floors (docs/202):
//   node tools/unreal/floors_over_line.mjs <out.json> <export> [<export> ...]
// A house over the line is built in the square its middle is in; the ground of its other half is the next square's, and an
// export takes that ground out by the list of floors it was given (house-floors.json), not by the floor it then builds.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { Ground, floorsOf, housesFrom, roomFloors } from "./ground_mend.mjs";
import { readTile } from "./recut_squares.mjs";

const HOUSES = new URL("../../docs/sf-corridor-3d.json", import.meta.url).pathname;
const [out, ...folders] = process.argv.slice(2), floors = [], done = new Set();
for (const d of folders) for (const t of JSON.parse(readFileSync(`${d}/manifest.json`)).tiles) {
  const key = `${t.ix}_${t.iz}`, rooms = `${d}/rooms/tile_${key}.glb`, doors = `${d}/doors/tile_${key}.json`;
  if (done.has(key) || !existsSync(rooms) || !existsSync(doors)) continue;
  done.add(key);
  const of = roomFloors(readTile(rooms), floorsOf(doors), housesFrom(HOUSES, [t.x0 - 60, t.z0 - 60, t.x1 + 60, t.z1 + 60])), seen = new Set(); let n = 0;
  if (of instanceof Ground) for (const list of of.cells.values()) for (const row of list) { if (seen.has(row) || row[4] !== "boards") continue; seen.add(row); const v = row.slice(0, 3); if (v.some((q) => q[0] < t.x0 || q[0] > t.x1 || q[2] < t.z0 || q[2] > t.z1)) { floors.push(v.map((q) => q.map((x) => +x.toFixed(3)))); n += 1; } }
  console.log(`${key}: ${n} faces of floor over the line`);
}
writeFileSync(out, JSON.stringify({ schema: "kerbside.floors-over-line/1", squares: [...done].sort(), floors }));
