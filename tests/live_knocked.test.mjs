// Knocked down by a car, in Unreal (server/live/play.mjs down and lie, play-fight.mjs knock): what the game is told, so that whoever is hit falls.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadCity } from "../server/city/http.mjs";
import { loadDistrict } from "../server/live/district.mjs";
import { LivePlay } from "../server/live/play.mjs";
import { yawToUe } from "../server/live/serve.mjs";
import { LiveCity } from "../server/live/sim.mjs";

const { R, canon } = loadCity(), CACHE = join(mkdtempSync(join(tmpdir(), "kerbside-knocked-")), "district.json"), T0 = Date.UTC(2026, 11, 17, 19, 0);
function city() {
  const at = { ms: T0 }, self = { id: "me", hands: null, inventory: {}, account: "a", vitals: { strength: 50, health: 100, stamina: 80 } };
  const live = new LiveCity({ R, district: loadDistrict({ R, canon, cachePath: CACHE, area: [37.7990, -122.4392, 37.8026, -122.4334] }), now: () => at.ms, transit: false });
  const P = (live.play = new LivePlay({ R, live, now: () => at.ms, random: () => 0.4, self: () => self, home: () => ({ x: 0, z: 0, yaw: 0 }), send: async () => ({ ok: true, injury: { type: "bruised_ribs", health: 6, severity: 1 } }) }));
  live.step(at.ms); return { P, at };
}
const along = (yaw) => ({ x: -Math.sin(yaw), z: -Math.cos(yaw) });   // (the page's heading)

test("someone a car runs into is put down facing it, further on the way it was going, and is falling for as long as a fall takes", () => {
  for (const yaw of [0, 0.8, 2.5, -1.9]) {
    const { P } = city(), q = { id: "npc:hit", x: 5, z: 5, yaw: 0.3, person: { id: "npc:hit", name: "Sam Hill" } }; P.lastCityCrash = -Infinity;
    P.carHit({ kind: "person", who: q.id, car: "v1", speed: 12, x: 5, z: 5, yaw }, [q]);
    const d = P.downs.get(q.id), go = along(yaw), faces = along(d.yaw); assert.ok(d, "down");
    assert.ok((d.x - q.x) * go.x + (d.z - q.z) * go.z > 1, "the way the car went"); assert.ok(faces.x * go.x + faces.z * go.z < -0.99, "facing the car, so thrown on to the back");
    const act = (s) => { const list = []; d.carried = false; P.lie(q.id, { ...d, t: d.t - s * 1000 }, performance.now(), list); return list[0]?.act; };
    assert.equal(act(0.1), "Fall"); assert.equal(act(2), "Fall", "it was over after .9 s, in the air"); assert.equal(act(3), "LieHurt");
  }
});
test("you, hit by a car of the city's, are told to fall the way it was going, once", () => {
  const { P, at } = city(); assert.equal(P.fight.snapshot().knocked, null);
  P.carHit({ player: true, car: "v1", speed: 7, x: 0, z: 0, yaw: 1.1 }, []);
  const k = P.fight.snapshot().knocked; assert.ok(k, "told"); assert.equal(k.speed, 7);
  const off = ((k.way - yawToUe(1.1) + 540) % 360) - 180; assert.ok(Math.abs(off) < 1e-6, `${off}`); assert.equal(P.fight.snapshot().knocked.n, k.n, "the same one while it is told");
  at.ms += 5000; assert.equal(P.fight.snapshot().knocked, null, "and no longer than a moment");
});
