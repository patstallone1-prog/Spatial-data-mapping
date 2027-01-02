// Who crosses a street in the living city, and whether there are stripes under them (docs/226).
//
//   node tools/unreal/crossings_count.mjs [--minutes 3] [--hours 8,12.5,17.5,21] [--at x:z,x:z] [--json file]
//
// The city is stepped ten times a second as the game steps it, round each place at each hour (game's
// clock: an hour of the day is two to three real minutes). Everybody on foot within sight is followed;
// each time one has been in a street's roadway, the ground that was under them is looked at. (A driveway's or a
// parking lot's mouth is not a street: the sidewalk goes on over it.)
import { writeFileSync } from "node:fs";
import { clockOf } from "../../docs/city/clock.mjs";
import { loadCity } from "../../server/city/http.mjs";
import { frameOf, loadDistrict } from "../../server/live/district.mjs";
import { GROUND_DIR, readGround } from "../../server/live/ground.mjs";
import { LiveCity } from "../../server/live/sim.mjs";
import { LOOK, readStripes } from "../../server/live/stripes.mjs";
import { readWalks } from "../../server/live/block-walks.mjs";

const arg = (name, otherwise) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? otherwise : process.argv[i + 1]; };
const MINUTES = Number(arg("minutes", 3)), HOURS = arg("hours", "8,12.5,17.5,21").split(",").map(Number), OUT = arg("json", null);
//: Chestnut and Fillmore; Van Ness and Lombard way; Pacific Heights; by the piers.
const AT = arg("at", "-1457:-357,-880:-620,-620:620,-330:-870").split(",").map((q) => q.split(":").map(Number));
const { R, canon } = loadCity(), ground = readGround(GROUND_DIR, frameOf(canon.projection)), stripes = readStripes(), ways = readWalks(undefined, { stripes, onRoad: ground.onRoad }), clock = clockOf(R);
//: Who stands on their way this long without a step is stuck (s).
const STUCK_S = 75;
//: How far from the nearest sidewalk a place in a street is, up to 3 m: one who brushes the curb's edge in passing is not one who crosses.
const deep = (x, z) => { for (let r = 0.25; r < 3; r += 0.25) for (let a = 0; a < 16; a += 1) if (ways.street(x + Math.cos(a * Math.PI / 8) * r, z + Math.sin(a * Math.PI / 8) * r) !== true) return r; return 3; };
const rows = [];
for (const hour of HOURS) for (const [x, z] of AT) {
  const noon = clock.game(Date.UTC(2026, 11, 17, 19, 0)), day = new Date(noon - 8 * 3_600_000); day.setUTCHours(0, 0, 0, 0);
  let ms = clock.real(day.getTime() + 8 * 3_600_000 + hour * 3_600_000);
  const city = new LiveCity({ R, district: loadDistrict({ R, canon, area: "built", ground }), now: () => ms, ground, log: () => {} });
  city.setPlayer({ x, z });
  const row = { hour, x, z, people: 0, crossed: 0, bare: 0, edge: 0, worst: 0, stuck: 0, cut: 0, arrived: 0, walked_km: 0, step_ms: 0, slow_ms: 0, who: [] }, on = new Map(), seen = new Set(), took = [];
  for (let n = 0; n < MINUTES * 600; n += 1, ms += 100) {
    const t0 = performance.now();
    city.step(ms);
    if (n > 20) took.push(performance.now() - t0);
    // Whose walk ended, and where: at its end, or gone from the middle of the sidewalk.
    const here = new Map(city.people.map(({ e, pos }) => [e.p.id, pos]));
    for (const [id, q] of on) {
      if (!q.walk || q.ms !== ms - 100 || Math.hypot(q.x - x, q.z - z) > 130) continue;
      const pos = here.get(id), on2 = pos?.walk?.key === q.walk.key && Math.hypot(pos.x - q.x, pos.z - q.z) < 3;
      if (on2 || (pos && Math.hypot(pos.x - q.x, pos.z - q.z) < 3)) continue;
      const end = q.walk.pave.pts[q.walk.dir < 0 ? 0 : q.walk.pave.pts.length - 1];
      if (Math.hypot(end[0] - q.x, end[1] - q.z) > 8) { row.cut += 1; row.who.push({ id, cut: [Math.round(q.x), Math.round(q.z)], left: Math.round(Math.hypot(end[0] - q.x, end[1] - q.z)), to: pos?.activity ?? "gone", why: q.why }); } else row.arrived += 1;
    }
    for (const { e, pos } of city.people) {
      if (pos.indoors || pos.down) continue;
      const id = e.p.id, road = ways.street(pos.x, pos.z) === true;
      seen.add(id);
      let q = on.get(id);
      if (!q || ms - q.ms > 500 || Math.hypot(pos.x - q.x, pos.z - q.z) > 2) on.set(id, q = { x: pos.x, z: pos.z, still: 0, run: 0, worst: 0, in: 0, at: null });
      const d = Math.hypot(pos.x - q.x, pos.z - q.z);
      row.walked_km += d / 1000;
      q.still = d > 0.02 || !pos.walk ? 0 : q.still + 0.1;
      if (q.still > STUCK_S && !q.told) { q.told = true; row.stuck += 1; row.who.push({ id, stuck: [Math.round(pos.x), Math.round(pos.z)], why: pos.activity }); }
      if (road) {
        q.in += d; q.out = 0;
        if (stripes.near(pos.x, pos.z) === false) { q.run += d; q.deep = Math.max(q.deep || 0, deep(pos.x, pos.z)); if (q.run > q.worst) { q.worst = q.run; q.at = [Math.round(pos.x * 10) / 10, Math.round(pos.z * 10) / 10]; } } else q.run = 0;
      } else if (q.in > 0 && (q.out = (q.out || 0) + d) > 0.5) {
        if (q.in > 2.5) { row.crossed += 1; if (q.worst > LOOK.bare_m) { row.bare += 1; if (q.deep < 1) row.edge += 1; row.worst = Math.max(row.worst, q.worst); row.who.push({ id, at: q.at, deep: q.deep, m: Math.round(q.worst * 10) / 10, of: Math.round(q.in * 10) / 10, why: pos.activity, off: pos.offStreet || undefined, walk: Boolean(pos.walk) }); } }
        q.in = 0; q.run = 0; q.worst = 0; q.deep = 0;
      }
      q.x = pos.x; q.z = pos.z; q.ms = ms; q.walk = pos.walk || null; q.why = pos.activity;
    }
  }
  took.sort((a, b) => a - b);
  row.people = seen.size; row.step_ms = Math.round(took.reduce((s, v) => s + v, 0) / took.length * 10) / 10; row.slow_ms = Math.round(took[Math.floor(took.length * 0.99)] * 10) / 10; row.walked_km = Math.round(row.walked_km * 10) / 10;
  rows.push(row);
  console.log(`${String(hour).padStart(5)} h at ${x}:${z}: ${row.people} people, ${row.walked_km} km; ${row.crossed} crossings, ${row.bare} without stripes (${row.edge} of them only brushed the curb, worst ${row.worst.toFixed(1)} m); ${row.stuck} stuck; ${row.arrived} arrived, ${row.cut} gone on the way; step ${row.step_ms} ms, 1 in 100 over ${row.slow_ms}`);
}
const sum = (k) => rows.reduce((s, r) => s + r[k], 0);
console.log(`in all: ${sum("crossed")} crossings, ${sum("bare")} without stripes (${sum("edge")} only brushed the curb); ${sum("stuck")} stuck; ${sum("arrived")} arrived, ${sum("cut")} gone on the way; ${sum("walked_km").toFixed(1)} km`);
if (OUT) writeFileSync(OUT, JSON.stringify(rows, null, 1));
