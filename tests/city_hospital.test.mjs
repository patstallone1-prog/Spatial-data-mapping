// Hit hard by a car: down, carried (player-casualty.mjs on the page's side), and the stay told
// (hospital.mjs) -- hours, health part mended, the insurer's bill, weeks of mending.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadRules } from "../docs/city/core.mjs";
import { CityWorld, PLAYER_COMMANDS } from "../docs/city/world.mjs";
import { HOSPITAL_COMMANDS, STAY, stayOf } from "../docs/city/hospital.mjs";
import { CASUALTY, YOU, createPlayerCasualty, nearestClinicDoor } from "../docs/city/player-casualty.mjs";

const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url))));
const NOON = Date.UTC(2026, 10, 18, 20, 0, 0);

test("a stay is told by how bad the injury is, never lower than you came in", () => {
  for (const sev of [3, 4, 5]) assert.ok(STAY[sev].story.length >= 4);
  const s = stayOf({ severity: 4, type: "broken leg", hospital_h: 48 }, 30);
  assert.equal(s.hours, 48);
  assert.ok(s.story.some((t) => t.includes("broken leg")));
  assert.equal(stayOf({ severity: 3, type: "x", hospital_h: 6 }, 90).health, 90);
  assert.equal(stayOf({ severity: 5, type: "x", hospital_h: 0 }, 0).hours, 48);
  for (const c of HOSPITAL_COMMANDS) assert.ok(PLAYER_COMMANDS.includes(c), c);
});

test("hit hard by a car: admitted, then the stay -- health, story, the insurer pays, let out at the door", () => {
  const w = new CityWorld(R, { now: NOON, seed: "h" });
  w.submit("me", "join", { name: "Pat", at: { x: 0, z: 0, lon: -122.437, lat: 37.80 } });
  const hit = w.submit("me", "collision", { kind: "hit_by_car", speed: 9, vehicle: { id: "veh:h", plate: "1HHH111", x: 0, z: 0, yaw: 0 } });
  assert.ok(hit.ok, hit.error);
  assert.ok(hit.injury.hospital_h > 0);
  assert.ok(hit.admitted && hit.admitted.hospital_h >= hit.injury.hospital_h);
  assert.ok(w.players.get("me").vitals.health > 0, "down, not dead");
  const bills = [...w.billing.bills.values()].length;
  const r = w.submit("me", "hospital_stay", { at: { x: 40, z: -12 } });
  assert.ok(r.ok, r.error);
  const d = r.discharged, p = w.players.get("me");
  assert.equal(d.injury, hit.injury.type);
  assert.ok(d.story.length >= 4 && d.hours >= hit.injury.hospital_h);
  assert.equal(d.paid_by, "the driver's insurer");
  assert.equal([...w.billing.bills.values()].length, bills, "no bill of yours: the insurer pays");
  assert.ok(p.vitals.health >= STAY[d.severity].health);
  assert.deepEqual([p.x, p.z], [40, -12]);
  assert.ok(p.mending && p.mending.until > w.now);
  assert.equal(w.submit("me", "hospital_stay", {}).ok, false, "only once");
  assert.ok(w.submit("me", "acknowledge_hospital", {}).ok);
  assert.equal(w.players.get("me").discharged, null);
  // A light knock is no stay.
  const bump = w.submit("me", "collision", { kind: "hit_by_car", speed: 2, vehicle: { id: "veh:h2", x: 0, z: 0, yaw: 0 } });
  assert.ok(bump.ok && !bump.admitted);
});

test("the nearest clinic door in reach is where you are let out", () => {
  const places = [{ door: { x: 100, z: 0 }, kind: "clinic", name: "A" }, { door: { x: 30, z: 0 }, kind: "cafe" }, { door: { x: 60, z: 0 }, kind: "clinic", name: "B" }, { door: { x: 5000, z: 0 }, kind: "clinic" }];
  const isClinic = (pl) => pl.kind === "clinic";
  assert.equal(nearestClinicDoor(places, isClinic, { x: 0, z: 0 }).name, "B");
  assert.equal(nearestClinicDoor(places, isClinic, { x: 5000 + CASUALTY.clinic_m + 50, z: 9000 }), null);
});

test("on the page: down, on the scene's list, carried, and in -- then the stay asked for", async () => {
  const sent = [], notes = [], avatar = { position: { y: 0.9 }, rotation: { x: 0, y: 0, order: "XYZ" }, children: [{ userData: { teamRing: true }, visible: true }] };
  let pose = null, has = true, visible = true;
  const listed = [];
  const scenes = { casualty: (q, now) => listed.push([q.id, now]), casualtyPose: () => pose, has: () => has, report: () => [{ ambulance: "coming" }] };
  const hurt = createPlayerCasualty({ scenes, notify: (t) => notes.push(t), me: () => ({ x: 0, z: 0 }), groundAt: () => 0,
    send: async (c, a) => { sent.push([c, a]); return c === "hospital_stay" ? { ok: true, discharged: { hours: 48, injury: "broken leg", story: ["One.", "Two."], bill: 18000, paid_by: "the driver's insurer", mending_h: 240 } } : { ok: true }; },
    placeAvatar: (x, y, z) => { avatar.position.y = y + 0.9; avatar.at = [x, z]; }, avatarVisible: (on) => { visible = on; }, avatar, exitAt: () => ({ x: 9, z: 9 }) });
  assert.equal(hurt.down({ admitted: null }, { x: 0, z: 0 }), false, "not hurt enough: no casualty");
  assert.ok(hurt.down({ injury: { type: "broken leg" }, admitted: { hospital_h: 48 } }, { x: 1, z: 2, yaw: 0 }));
  assert.ok(hurt.locked);
  hurt.step(100);
  assert.deepEqual(listed[0], [YOU, 100]);
  assert.ok(hurt.pose() && avatar.rotation.x === -Math.PI / 2 && avatar.rotation.order === "YXZ", "on its back");
  assert.equal(avatar.children[0].visible, false, "the ring round your feet hidden while you lie");
  pose = { x: 3, z: 4, lift: 0.9, yaw: 1 };
  hurt.step(200);
  assert.deepEqual(avatar.at, [3, 4]);
  assert.ok(hurt.state().carried);
  // In: the crew have slid the stretcher in (crash-scene.mjs casualtyPose hidden).
  pose = { hidden: true };
  hurt.step(300);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(sent[0], ["hospital_stay", { at: { x: 9, z: 9 } }]);
  assert.equal(hurt.locked, false);
  assert.equal(visible, true);
  assert.equal(avatar.rotation.x, 0);
  assert.equal(avatar.children[0].visible, true, "and back when you are up");
  assert.deepEqual(avatar.at, [9, 9]);
  assert.ok(notes.at(-1).includes("2 days in hospital") && notes.at(-1).includes("driver's insurer"));
  assert.equal(sent[1][0], "acknowledge_hospital");
  // The scene's clearing leaves you out of what the books are told.
  assert.deepEqual(hurt.cleared(["npc:a", YOU]), ["npc:a"]);
});
