// Hurt, healing, dying and revived, treated at a clinic, held in custody (injury.mjs; the owner,
// 12-06).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadRules, vitalsStep } from "../docs/city/core.mjs";
import { CityWorld, PLAYER_COMMANDS } from "../docs/city/world.mjs";
import { INJURY, INJURY_COMMANDS, deltaVWith, healed, injuryCap, mendingInjuries, occupantFatalChance, occupantInjury, pedestrianFatalChance, treatmentQuote, vehicleKg } from "../docs/city/injury.mjs";
import { cardFee } from "../docs/city/wallet.mjs";

const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url))));
const NOON = Date.UTC(2026, 10, 18, 20, 0, 0), HOUR = 3_600_000;
const world = () => { const w = new CityWorld(R, { now: NOON, seed: "i" }); w.submit("me", "join", { name: "Pat", at: { x: 0, z: 0, lon: -122.437, lat: 37.80 } }); return w; };

test("injuries mend by how bad they are, and hold health down while they do", () => {
  for (const c of INJURY_COMMANDS) assert.ok(PLAYER_COMMANDS.includes(c), c);
  const list = [{ type: "sprain", severity: 2, at: 0 }, { type: "broken arm", severity: 4, at: 0 }];
  assert.equal(mendingInjuries(list, 5 * HOUR).length, 2);
  assert.equal(mendingInjuries(list, (INJURY.mend_h[2] + 1) * HOUR).length, 1, "the sprain mended first");
  assert.equal(injuryCap(list, 0), 100 - 6 * INJURY.cap_per_severity);
  assert.equal(injuryCap([], 0), 100);
  assert.ok(healed(50, 2, { resting: true }) > healed(50, 2), "faster resting");
  assert.equal(healed(70, 100, { cap: 72 }), 72, "never past what the injuries leave");
  // The bars as lived: health comes back by itself, to the cap.
  const v = vitalsStep(R, { health: 40, stamina: 80, strength: 20, at: NOON }, NOON + 4 * HOUR, { injury_cap: 60 });
  assert.ok(v.health > 40 && v.health <= 60, `${v.health}`);
});

test("health at nothing is death: revived where you came in, the fee owed, the injuries treated", () => {
  const w = world(), p = w.players.get("me");
  w.submit("me", "hurt", { amount: 30, cause: "a fall" });
  w.submit("me", "hurt", { amount: 30, cause: "a fall" });
  w.submit("me", "hurt", { amount: 30, cause: "a fall" });
  assert.ok(!p.died, "chipped away, not yet");
  assert.equal(p.injuries.at(-1).type, "a fall", "each hurt kept, with how bad");
  const owed = w.billing.owed(p.account);
  w.submit("me", "hurt", { amount: 30, cause: "a fall" });
  assert.ok(p.died, "dead at nothing");
  assert.equal(p.died.fee, R.vitals.health.revive_bill);
  assert.equal(w.billing.owed(p.account) - owed, R.vitals.health.revive_bill, "owed, not taken");
  assert.equal(p.vitals.health, INJURY.revive_health);
  assert.ok(w.submit("me", "acknowledge_death", {}).ok);
  assert.ok(!p.died);
  // One big crash does it at once.
  const w2 = world();
  w2.players.get("me").vitals.health = 20;
  const hit = w2.submit("me", "collision", { kind: "hit_by_car", speed: 18, vehicle: { id: "veh:x", x: 0, z: 0, yaw: 0 } });
  assert.ok(hit.ok && hit.died && !hit.admitted);
});

test("a clinic's treatment: an estimate first, then healed whole for it -- paid, or billed when short", () => {
  const w = world(), p = w.players.get("me");
  assert.equal(w.submit("me", "treatment", {}).ok, false, "nothing to treat");
  p.vitals.health = 55;
  p.injuries.push({ type: "cut hand", severity: 2, at: w.now });
  const q = w.submit("me", "treatment_quote", {});
  assert.ok(q.ok);
  const T = R.vitals.health.treatment;
  assert.equal(q.quote.fee, T.base + T.per_point * 45 + T.per_severity * 2);
  assert.equal(q.quote.injuries[0].type, "cut hand");
  const before = w.ledger.balance(p.account);
  const r = w.submit("me", "treatment", { fee: q.quote.fee });
  assert.ok(r.ok, r.error);
  assert.equal(p.vitals.health, 100);
  assert.equal(before - w.ledger.balance(p.account), q.quote.fee + cardFee(R, q.quote.fee), "paid, with the card's fee");
  assert.equal(mendingInjuries(p.injuries, w.now).length, 0, "treated");
  // Short: billed instead.
  p.vitals.health = 10;
  w.ledger.transfer(p.account, "business:hospital", w.ledger.balance(p.account), { memo: "test" });
  const r2 = w.submit("me", "treatment", {});
  assert.ok(r2.ok && r2.billed > 0 && r2.paid === 0);
  assert.deepEqual(treatmentQuote(T, 100, []).fee, T.base);
});

test("arrested: held until arraignment, told as what happened inside, with the booking's fines", () => {
  const w = world(), p = w.players.get("me");
  const o = w.offence(p, "battery", { memo: "a punch", npc: { id: "npc:1", name: "Lee" }, x: 0, z: 0 });
  const r = w.submit("me", "police_stop", { offences: [o.id], outcome: "arrest", officer: { name: "Diaz" } });
  assert.ok(r.ok, r.error);
  const c = r.custody;
  assert.ok(c && c.days >= INJURY.custody_days[0] && c.days <= INJURY.custody_days[1]);
  assert.ok(c.events.length >= 1 && c.events.every((e) => e.text && e.day >= 1));
  assert.equal(c.total, r.total);
  assert.ok(c.before && c.after && Number.isFinite(c.after.owed));
  assert.ok(p.custody);
  assert.ok(w.submit("me", "acknowledge_custody", {}).ok);
  assert.ok(!p.custody);
});

const MS = (mph) => mph / 2.23694;
test("the death risks: tougher than the average person, but bad crashes kill", () => {
  // In a car (Joksch, belted, D 78 mph): none in a bump, rare at 30, likely at 70 and certain past 78.
  assert.equal(occupantFatalChance(MS(15)), 0);
  assert.ok(occupantFatalChance(MS(30)) < 0.03);
  const avg45 = (45 / 71) ** 4;
  assert.ok(occupantFatalChance(MS(45)) < avg45, "less than the average belted occupant");
  assert.ok(occupantFatalChance(MS(45)) > 0.08);
  assert.ok(occupantFatalChance(MS(70)) > 0.6);
  assert.equal(occupantFatalChance(MS(80)), 1);
  // On foot (Tefft 2011, shifted): none at a jog's bump, under the average pedestrian's 10% at 23 mph, likely at 55.
  assert.equal(pedestrianFatalChance(MS(15)), 0);
  assert.ok(pedestrianFatalChance(MS(23)) < 0.1);
  assert.ok(pedestrianFatalChance(MS(42)) < 0.5);
  assert.ok(pedestrianFatalChance(MS(55)) > 0.6);
  // The injuries by change of speed: named, worse as it rises.
  assert.equal(occupantInjury(MS(3)), null, "a bump hurts no one");
  const sev = [8, 15, 25, 40, 60].map((mph) => occupantInjury(MS(mph), "s").severity);
  assert.deepEqual(sev, [1, 2, 3, 4, 5]);
  assert.ok(/concussion|ribs|wrist|collarbone/.test(occupantInjury(MS(25), "s").type));
  // Of many crashes at 80 mph into a wall, all kill; of many at 15, none.
  let dead80 = 0, dead15 = 0, dead45 = 0;
  for (let i = 0; i < 400; i += 1) { dead80 += occupantInjury(MS(80), `k${i}`).fatal; dead15 += occupantInjury(MS(15), `k${i}`).fatal; dead45 += occupantInjury(MS(45), `k${i}`).fatal; }
  assert.equal(dead80, 400); assert.equal(dead15, 0);
  assert.ok(dead45 > 15 && dead45 < 90, `${dead45} of 400 at 45 mph`);
  // A bus barely slows; the car it meets takes nearly all of the closing speed.
  assert.ok(deltaVWith(20, vehicleKg(R, "car"), vehicleKg(R, "bus")) > 17);
  assert.ok(deltaVWith(20, vehicleKg(R, "bus"), vehicleKg(R, "car")) < 3);
});

test("a hard crash into a wall can kill you; a light one only hurts", () => {
  let died = 0, hurt = 0;
  for (let i = 0; i < 40; i += 1) {
    const w = new CityWorld(R, { now: NOON + i * 1000, seed: `c${i}` });
    w.submit("me", "join", { name: "Pat", at: { x: 0, z: 0, lon: -122.437, lat: 37.80 } });
    const r = w.submit("me", "occupant_hurt", { dv: MS(75) });
    if (r.died) died += 1;
    const w2 = new CityWorld(R, { now: NOON + i * 1000, seed: `d${i}` });
    w2.submit("me", "join", { name: "Pat", at: { x: 0, z: 0, lon: -122.437, lat: 37.80 } });
    const r2 = w2.submit("me", "occupant_hurt", { dv: MS(12) });
    assert.ok(!r2.died); if (r2.hurt) hurt += 1;
    assert.ok(r2.injury && r2.injury.severity === 2);
  }
  assert.ok(died >= 25, `${died} of 40 died at a 75 mph delta-v`);
  assert.equal(hurt, 40);
});

test("hit on foot: a slow car bruises, a fast one can kill", () => {
  const w = world();
  const slow = w.submit("me", "collision", { kind: "hit_by_car", speed: MS(8), vehicle: { id: "car:a", x: 0, z: 0 } });
  assert.ok(!slow.died && slow.injury.severity <= 2);
  let died = 0;
  for (let i = 0; i < 30; i += 1) {
    const w2 = new CityWorld(R, { now: NOON + i * 7000, seed: `p${i}` });
    w2.submit("me", "join", { name: "Pat", at: { x: 0, z: 0, lon: -122.437, lat: 37.80 } });
    if (w2.submit("me", "collision", { kind: "hit_by_car", speed: MS(65), vehicle: { id: "car:b", x: 0, z: 0 } }).died) died += 1;
  }
  assert.ok(died >= 20, `${died} of 30 at 65 mph`);
});
