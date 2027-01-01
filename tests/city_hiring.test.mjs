// Asking for work (docs/city/hiring.mjs): the answer on your phone half a minute to a minute later, whatever happens in between.
import assert from "node:assert/strict";
import { loadCity } from "../server/city/http.mjs";
import { test } from "node:test";
import { ANSWER_S, TIPPED } from "../docs/city/hiring.mjs";
import { CityWorld } from "../docs/city/world.mjs";

const { R } = loadCity(), T0 = Date.UTC(2026, 11, 17, 21, 0);
const CAFE = { id: "77", x: 0, z: 0, name: "Corner Cafe, 1 A St", keys: ["shop:cafe"] }, SHOP = { id: "78", x: 5, z: 0, name: "Pins", keys: ["shop:hardware"] };
function city() {
  const w = new CityWorld(R, { now: T0 }); w.submit("me", "join", { name: "Sam Lee" }); const p = w.player("me"); Object.assign(p, { x: 0, z: 0 });
  const wait = (v, s) => { v.step(v.clock.after(v.now, s * 1000)); }, mail = (v) => v.inbox("me").tabs.npc.filter((t) => t.kind === "boss").flatMap((t) => t.msgs.map((m) => m.text));
  return { w, p, wait, mail };
}
test("asked: nothing for half a minute, then it says you may come in any time, for how much, and tips only where there are any", () => {
  const { w, p, wait, mail } = city(), r = w.submit("me", "ask_for_work", { role: "barista", place: CAFE }); assert.ok(r.ok, r.error); assert.ok(r.in_s >= ANSWER_S[0] && r.in_s <= ANSWER_S[1]);
  assert.equal(p.job, null); assert.ok(!w.submit("me", "ask_for_work", { role: "barista", place: CAFE }).ok, "asked once");
  wait(w, 29); assert.deepEqual(mail(w), []); wait(w, 32); const [said] = mail(w); assert.match(said, /^Hi Sam, you have the job at Corner Cafe: barista\. You can come in as an employee any time to work\. You will be paid .*21\.44 an hour plus tips\. At the door, choose Employee\.$/);
  assert.equal(p.job, null, "no shift by itself"); assert.equal(p.welcome["77"].role, "barista"); wait(w, 300); assert.equal(mail(w).length, 1, "said once");
  w.submit("me", "ask_for_work", { role: "clerk", place: SHOP }); wait(w, 61); const other = mail(w).find((t) => /Pins/.test(t)); assert.match(other, /an hour\. At the door/); assert.doesNotMatch(other, /tips/); assert.ok(!TIPPED.has("clerk"));
  // To work at one, then at the other, and back: both still have you.
  assert.ok(w.submit("me", "start_work", { role: "barista", place: CAFE, floor: true }).ok); assert.equal(p.job.place.id, "77"); assert.equal(mail(w).length, 2, "no second welcome");
  assert.ok(w.submit("me", "start_work", { role: "clerk", place: SHOP, floor: true }).ok); assert.ok(p.welcome["77"] && !p.welcome["78"]); w.submit("me", "quit_job", {}); assert.ok(p.welcome["77"] && !p.welcome["78"]);
});
test("closed while they think about it: answered when you are back", () => {
  const { w, wait, mail } = city(); w.submit("me", "ask_for_work", { role: "barista", place: CAFE }); wait(w, 10);
  const v = CityWorld.fromJSON(R, JSON.parse(JSON.stringify(w.toJSON()))); assert.deepEqual(mail(v), []); wait(v, 55); assert.equal(mail(v).length, 1); assert.ok(v.player("me").welcome["77"]);
});
test("one they may not take on is told why", () => {
  const { w, p, wait, mail } = city(); w.submit("me", "ask_for_work", { role: "barista", place: CAFE }); w.recordCheck = () => { throw new Error("they check records"); }; wait(w, 61); assert.match(mail(w)[0], /we cannot take you on\. They check records\.$/); assert.ok(!p.welcome?.["77"]);
});
