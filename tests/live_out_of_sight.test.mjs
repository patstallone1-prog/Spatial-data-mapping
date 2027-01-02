// Trips out of sight begin and end where you do not look (docs/city/fleet.mjs walkedInSight, drivenInSight; server/live/sim.mjs watched).
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadCity } from "../server/city/http.mjs";
import { loadDistrict } from "../server/live/district.mjs";
import { playerFrom, yawFromUe } from "../server/live/serve.mjs";
import { LiveCity } from "../server/live/sim.mjs";

const { R, canon } = loadCity(), DIR = mkdtempSync(join(tmpdir(), "kerbside-sight-")), T0 = Date.UTC(2026, 11, 17, 21, 0);
const district = loadDistrict({ R, canon, cachePath: join(DIR, "d.json"), area: [37.7990, -122.4392, 37.8026, -122.4334] }); canon.extend(district.places);

test("two minutes in the street: nobody near you, and nobody ahead of you, is gone or comes from nowhere by a trip out of sight", () => {
  let ms = T0; const live = new LiveCity({ R, district, now: () => ms, transit: false }), c = live.city, me = { x: -1491.4, z: -332.1, yaw: 0.6 }; live.sliced = false; live.setPlayer(me);
  // (By its own measure here, so that the older code is asked the same: 80 m round you, 150 degrees of 145 m before you; people are drawn within 150.)
  const inView = (q) => { const dx = q.x - me.x, dz = q.z - me.z, d = Math.hypot(dx, dz); return d < 79 || (d < 145 && dx * -Math.sin(me.yaw) + dz * -Math.cos(me.yaw) > d * Math.cos(74 * Math.PI / 180)); };
  const gone = [], came = []; let was = null, people = 0, n = 0; const last = new Map();
  for (let k = 0; k < 1500; k += 1) {
    live.setPlayer(me); live.step(ms); ms += 100; const tt = live.fleetAt(ms), now = new Map(); for (const v of live.vehicles) now.set(v.id, v); for (const { e, pos } of live.people) now.set(e.p.id, { x: pos.x, z: pos.z, p: e.p });
    if (k > 300) {
      people += live.people.length; n += 1;
      for (const [id, q] of was) if (!now.has(id) && inView(q)) { const g = q.p ? c.segNow(q.p, tt, c.planOf(q.p, tt)) : q.vehicle && c.vehicleAt(q.vehicle, tt)?.leg; if (g?.unseen) gone.push({ id, k, q }); }
      for (const [id, q] of now) if (!was.has(id) && !(k - last.get(id) < 12) && !q.p && q.vehicle?.visitor && q.parked && inView(q)) came.push(`${id} at ${Math.round(Math.hypot(q.x - me.x, q.z - me.z))} m`);
    }
    for (const id of now.keys()) last.set(id, k); was = now;
  }
  // (Gone for good, not for the moment in which a way is worked out.)
  const lost = gone.filter((g) => !(last.get(g.id) > g.k)).map((g) => `${g.id} at ${Math.round(Math.hypot(g.q.x - me.x, g.q.z - me.z))} m`);
  assert.ok(people / n > 15, `a street with people in it: ${people / n}`);
  assert.deepEqual(lost, [], "gone where they stood"); assert.deepEqual(came, [], "a car stood there all at once");
});
test("before you is the way you look, not the way you stand", () => {
  const see = (q) => LiveCity.prototype.watched.call({ player: { x: 0, z: 0, yaw: 0, look: Math.PI } }, ...q);
  assert.equal(see([0, 120]), true, "120 m, where you look"); assert.equal(see([0, -120]), false, "120 m behind your eyes, though you stand that way"); assert.equal(see([0, -70]), true); assert.equal(see([0, 170]), false);
  const ue = playerFrom({ op: "player", ue: { x: 0, y: 0, yaw: 10, look: 100 } }); assert.equal(ue.look, yawFromUe(100)); assert.equal(playerFrom({ op: "player", ue: { x: 0, y: 0, yaw: 10 } }).look, null, "an older game does not say: the way you stand");
});
test("the game stood still for a minute, or for three seconds: the cars parked round you are still there", () => {
  for (const gap of [3000, 60_000]) {
    let ms = T0; const live = new LiveCity({ R, district, now: () => ms, transit: false }), me = { x: -1491.4, z: -332.1, yaw: 0.6 }; live.sliced = false;
    const run = (n) => { for (let k = 0; k < n; k += 1) { live.setPlayer(me); live.step(ms); ms += 100; } }, parked = () => live.vehicles.filter((v) => v.parked && Math.hypot(v.x - me.x, v.z - me.z) < 75).length;
    run(60); const before = parked(); ms += gap; run(40); const after = parked(); assert.ok(before > 5, `${before} parked near`); assert.ok(after >= before * 0.8, `after ${gap / 1000} s: ${before} parked, then ${after}`);
  }
});
