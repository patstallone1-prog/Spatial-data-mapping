// Crashes worked out by the helper (docs/city/car-crash.mjs, as server/live/car-crashes.mjs puts them together), one line each for crush.cpp, and
// what each leaves on both cars: {lines, want: [[mine, theirs or null]...]} with each car's whole line of the drawing (car-dents.mjs rowOf).
import { readFileSync } from "node:fs";
import { blowOn, bodyFor, crushOf, CRUSH, damaged, metBy, outOfCar, shellOf, THINGS, wayInCar, zoneOfWay } from "../../docs/city/car-crash.mjs";
import { drivenBy, shadeFor } from "../../docs/city/cars.mjs";
import { rowOf } from "../../docs/city/car-dents.mjs";
import { loadRules } from "../../docs/city/core.mjs";
const read = (f) => JSON.parse(readFileSync(new URL(`../../docs/${f}`, import.meta.url), "utf8")), C = read("object-catalogue.json"), R = loadRules(read("city/rules.json"));
let k = 5; const r = () => ((k = (k * 48271) % 2147483647) / 2147483647), rows = drivenBy(R), lines = [], want = [];
const kin = (row) => ({ model: row.id.split(".")[0], shade: shadeFor(row.id) }), shell = (row) => { const s = shellOf(R, C, row); return [...s.dims, ...s.wheels, ...s.front, ...s.rear, ...s.side, s.bumper, s.edge, row.kg].join(" "); };
for (let i = 0; i < 160; i += 1) {
  // (The same two cars run into each other, or into something, three times: each blow on what the last left.)
  const ma = rows[i % rows.length], mb = i % 4 ? rows[(i * 7 + 3) % rows.length] : null, va = kin(ma), vb = mb && kin(mb), A = bodyFor(R, C, va), B = mb && bodyFor(R, C, vb); let da = null, db = null; const text = [shell(ma), mb ? shell(mb) : "-"];
  for (let n = 0; n < 3; n += 1) {
    const a = { x: r() * 40, z: r() * 40, yaw: r() * 6 }, face = Math.floor(r() * 4), side = (r() - 0.5) * 1.6, [x, z] = face < 2 ? outOfCar(a, side * A.half, (face ? 1 : -1) * A.dims[2] / 2) : outOfCar(a, (face === 2 ? -1 : 1) * A.half, side * A.dims[2] / 2), turn = a.yaw + (r() - 0.5) * 0.9 + [0, Math.PI, -Math.PI / 2, Math.PI / 2][face];
    const w = { x: Math.sin(turn), z: Math.cos(turn) }, o = { x: x - w.x * 2, z: z - w.z * 2, yaw: r() * 6 }, hard = r() < 0.2 ? r() * 2 : r() * 26, rub = r() < 0.5 ? r() * 12 : 0, s = { x: -w.z * rub, z: w.x * rub }, at = { x, z, y: 0.35 + r() * 0.6 }, post = !mb && i % 8 === 0;
    text.push([at.x, at.z, w.x, w.z, s.x, s.z, at.y, hard, a.x, a.z, a.yaw, o.x, o.z, o.yaw, post ? 1 : 0].join(" "));
    if (hard < CRUSH.touch_ms && rub < 1.5) continue;
    const za = zoneOfWay(...wayInCar(a, w.x, w.z)), lost = 0.5 * hard * hard * (1 - CRUSH.e ** 2);
    if (B) {
      const zb = zoneOfWay(...wayInCar(o, -w.x, -w.z)), deep = crushOf(A, za, B, zb, (A.kg * B.kg) / (A.kg + B.kg) * lost, Math.min(2 * metBy(A, za).half, 2 * metBy(B, zb).half));
      da = damaged(da, blowOn(a, A, { at, way: w, crush: deep[0], by: metBy(B, zb), slip: { x: -s.x, z: -s.z }, hard }), { ...va, speed: hard }); db = damaged(db, blowOn(o, B, { at, way: { x: -w.x, z: -w.z }, crush: deep[1], by: metBy(A, za), slip: s, hard }), { ...vb, speed: hard });
    } else da = damaged(da, blowOn(a, A, { at, way: w, crush: crushOf(A, za, null, "front", A.kg * lost, post ? 0.55 : 2 * metBy(A, za).half)[0], by: post ? THINGS.post : THINGS.wall, slip: { x: -s.x, z: -s.z }, hard }), { ...va, speed: hard });
  }
  const line = (d, b) => (b ? Array.from(rowOf(d || {}, b.dims, b.body), (q) => Math.round(q * 1e5) / 1e5) : null);
  lines.push(text.join("\n")); want.push([line(da, A), line(db, B)]);
}
console.log(JSON.stringify({ lines, want }));
