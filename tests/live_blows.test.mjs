// X in the live city (server/live/play-blows.mjs): it always does something, and says or sounds it.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { VEHICLE_DIMS } from "../docs/city/vehicles.mjs";
import { loadCity } from "../server/city/http.mjs";
import { loadDistrict } from "../server/live/district.mjs";
import { readPanes } from "../server/live/panes.mjs";
import { MISS } from "../server/live/play-blows.mjs";
import { LivePlay } from "../server/live/play.mjs";
import { LiveCity } from "../server/live/sim.mjs";

const { R, canon } = loadCity(), CACHE = join(mkdtempSync(join(tmpdir(), "kerbside-blows-")), "district.json"), T0 = Date.UTC(2026, 11, 17, 19, 0);
function city(hands = null) {
  const at = { ms: T0 }, sent = [], heard = [], self = { id: "me", hands, inventory: hands ? { [hands]: 1 } : {}, account: "a", vitals: { strength: 50, health: 100, stamina: 80 } };
  const live = new LiveCity({ R, district: loadDistrict({ R, canon, cachePath: CACHE, area: [37.7990, -122.4392, 37.8026, -122.4334] }), now: () => at.ms, transit: false });
  const P = (live.play = new LivePlay({ R, live, now: () => at.ms, random: () => 0.4, self: () => self, home: () => ({ x: 0, z: 0, yaw: 0 }), send: async (c, a) => { sent.push([c, a]); return { ok: true, ...(c === "strike_person" ? { injury: { type: "a bruise" }, response: "flee" } : {}) }; } }));
  live.step(at.ms); const hear = P.sounds.hear.bind(P.sounds); P.sounds.hear = (k, ...a) => { heard.push(k); return hear(k, ...a); };
  Object.assign(P.at, { x: 5000, z: 5000, y: 0, yaw: 0 }); P.people = []; live.vehicles = []; P.crime.glass.panes = readPanes(null, { schema: "kerbside.panes/1", fields: [], panes: [] });
  return { P, live, sent, heard, x: () => P.act({ act: "punch" }), said: () => P.notes.map((n) => n.text).join(" | ") };
}
const pane = (P, off) => { P.crime.glass.panes = readPanes(null, { schema: "kerbside.panes/1", fields: ["x", "y", "z", "nx", "nz", "w", "h", "sill", "gap", "floor"], panes: [[P.at.x, 1.4, P.at.z - off, 0, 1, 1.1, 1.4, 0.7, null, 0.1]] }); };

test("into the air: a sound all the same, with the fist and with a hammer", async () => { for (const h of [null, "hammer"]) { const c = city(h), r = await c.x(); assert.ok(r.ok && r.missed); assert.deepEqual(c.heard, [MISS]); assert.equal(c.sent.length, 0); } });
test("somebody in front is struck, somebody behind is not, and a tool reaches further than the fist", async () => {
  const who = (z) => [{ id: "home:1:0", x: 5000, z: 5000 + z, yaw: 0, person: { id: "home:1:0", name: "Ana", role: "clerk" } }];
  for (const [h, z, hit] of [[null, -1.4, true], [null, 1, false], [null, -1.7, false], ["hammer", -1.7, true]]) { const c = city(h); c.P.people = who(z); const r = await c.x(); assert.equal(r.hit === "person", hit, `${h} ${z}`); assert.equal(c.sent.some(([k]) => k === "strike_person"), hit); assert.ok(c.heard.length); }
});
test("a window: a hammer breaks it, a fist does not, and out of reach neither", async () => {
  let c = city("hammer"); pane(c.P, 1.2); let r = await c.x(); for (let i = 0; i < 6 && r.outcome === "bounce"; i += 1) r = await c.x(); assert.equal(r.hit, "glass"); assert.notEqual(r.outcome, "bounce"); assert.ok(c.sent.some(([k, a]) => k === "glass" && a.do === "hit"));
  c = city(); pane(c.P, 0.8); r = await c.x(); assert.equal(r.hit, "glass"); assert.ok(c.heard.length); c = city("hammer"); pane(c.P, 2.5); assert.ok((await c.x()).missed);
});
test("a parked car: struck from its side, and told to the world", async () => {
  const c = city("crowbar"), w = VEHICLE_DIMS.sedan[0]; c.live.vehicles = [{ id: "v1", model: "sedan", plate: "7ABC123", x: 5000, z: 5000 - w / 2 - 0.8, yaw: Math.PI / 2, speed: 0, parked: true }]; const r = await c.x(); assert.equal(r.hit, "car"); assert.equal(c.sent[0][0], "strike_vehicle"); assert.ok(["left", "right"].includes(c.sent[0][1].part.zone)); assert.match(c.said(), /window breaks|You hit the car/);
});
test("what cannot be swung says so and what to do with it", async () => { const c = city("bread"); const r = await c.x(); assert.equal(r.ok, false); assert.match(c.said(), /Hold Q to throw it\.$/); assert.ok(c.heard.length); });
