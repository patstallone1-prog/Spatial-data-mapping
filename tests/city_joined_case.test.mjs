// One police investigation, one case (docs/city/joined-case.mjs, docs/201-court.md): charged together, heard once,
// one sentence; paid and shown as one; and a save made before this opens, its cases joined and no fine lost.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { loadRules } from "../docs/city/core.mjs";
import { billsOf, caseById, chargesOf, harmedIn, joinOld, owedOn, titleOf } from "../docs/city/joined-case.mjs";
import { CityWorld } from "../docs/city/world.mjs";
import { caseOfMessage, casesIn, endOf } from "../server/live/legal.mjs";

const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url))));
const AT = { x: 0, z: 0, lon: -122.437, lat: 37.80 }, HOUR = 3_600_000;
function world() {
  const w = new CityWorld(R, { now: Date.UTC(2026, 11, 28, 20), seed: "joined" });
  w.submit("me", "join", { name: "Pat", at: AT }); w.players.get("me").seen = w.now;
  return w;
}
const me = (w) => w.players.get("me"), cases = (w) => [...w.cases.values()], go = (w, c, a) => { const r = w.submit("me", c, a); assert.ok(r.ok, r.error); return r.result || r; };
const did = (w, crime, npc) => w.offence(me(w), crime, npc ? { npc: { id: npc, name: npc.toUpperCase() } } : {});
const again = (w) => CityWorld.fromJSON(R, JSON.parse(JSON.stringify(w.toJSON())));

test("an arrest for three things is one case, with every fine kept as it is", () => {
  const w = world(), a = did(w, "theft"), b = did(w, "assault", "n1"); w.now += 60_000 * 30; const c = did(w, "vandalism");
  const r = go(w, "police_stop", { offences: [a.id, b.id, c.id], outcome: "arrest", officer: { name: "Lee" } });
  assert.equal(cases(w).length, 1); const k = cases(w)[0];
  assert.equal(titleOf(k), "Multiple charges"); assert.deepEqual(chargesOf(k).map((q) => q.charge), ["assault", "theft", "vandalism"], "the gravest first");
  assert.equal(k.charge, "assault"); assert.equal(k.class, "criminal"); assert.ok(k.court && k.arrested && k.summons);
  assert.equal(r.fines.length, 3); assert.equal(r.total, owedOn(w, k)); assert.equal(owedOn(w, k), (5000 + 1500 + 400) * 100);
  assert.ok(billsOf(w, k).every((q) => q.case === k.id && q.due > k.court)); assert.deepEqual(harmedIn(k).map((q) => q.id), ["n1"]);
});

test("two things are named; the same thing twice is counted; the chase is one more charge", () => {
  const w = world(), a = did(w, "theft"), b = did(w, "assault", "n1");
  go(w, "police_stop", { offences: [a.id, b.id], outcome: "arrest" }); assert.equal(titleOf(cases(w)[0]), "Assault and theft");
  const v = world(), list = [did(v, "theft"), did(v, "theft")]; go(v, "police_stop", { offences: list.map((o) => o.id), outcome: "arrest" }); assert.equal(titleOf(cases(v)[0]), "Theft, 2 times");
  const u = world(), o = did(u, "speeding"); go(u, "plate_read", { offences: [o.id] }); assert.equal(cases(u).length, 1); assert.equal(titleOf(cases(u)[0]), "Running from the police and speeding"); assert.equal(cases(u)[0].class, "criminal");
});

test("what is charged by post in the same matter joins it; after the stop it is another matter", () => {
  const w = world(), a = did(w, "battery", "n1"), b = did(w, "robbery", "n2");
  for (const [o, n] of [[a, "n1"], [b, "n2"]]) go(w, "report_crime", { offence: o.id, by: { kind: "victim", name: n }, call_s: 11 });
  go(w, "police_lost", { offences: [a.id] }); go(w, "police_lost", { offences: [b.id] });
  assert.equal(cases(w).length, 1); assert.deepEqual(harmedIn(cases(w)[0]).map((q) => q.id).sort(), ["n1", "n2"]);
  const c = did(w, "theft"); go(w, "police_stop", { offences: [c.id], outcome: "arrest" }); assert.equal(cases(w).length, 2, "the first was charged and done with");
  const d = did(w, "theft"); go(w, "police_stop", { offences: [d.id], outcome: "arrest" }); assert.equal(cases(w).length, 3);
});

test("one hearing, one verdict, one sentence on all of it", () => {
  const w = world(), list = [did(w, "assault", "n1"), did(w, "robbery", "n2"), did(w, "theft")];
  go(w, "police_stop", { offences: list.map((o) => o.id), outcome: "arrest" }); const k = cases(w)[0];
  const s = go(w, "court_session", { case: k.id }); assert.equal(s.title, "Multiple charges"); assert.equal(s.harmed.length, 2); assert.equal(s.file.exhibits.filter((e) => /police file/.test(e.title)).length, 1);
  assert.match(s.file.script[0].text, /The charges are/);
  w.trials.get(s.trial).file.score = 0.9;          // (proven, whatever the exhibits drew)
  const r = go(w, "court_conclude", { case: k.id }); assert.equal(r.counts, 3); assert.equal(r.owed, 0);
  assert.equal(r.outcome, "jail"); assert.ok(billsOf(w, k).every((q) => q.status === "dismissed"), "time served, for every fine of it");
  const lines = me(w).record.filter((l) => l.case === k.id && l.charge !== "former_inmate"); assert.equal(lines.length, 1, "one conviction"); assert.deepEqual(lines[0].charges.sort(), ["assault", "robbery", "theft"]);
  const one = R.business.law.jail_days, most = Math.max(one.assault[1], one.robbery[1]) + (Math.min(one.assault[1], one.robbery[1]) + one.theft[1]) / 3;
  assert.ok(r.days >= Math.max(one.assault[0], one.robbery[0]) && r.days <= Math.ceil(most), `${r.days} days`);
});

test("paid as one: as far as the money goes, then the rest, and the case is closed once", () => {
  const w = world(), list = [did(w, "speeding"), did(w, "hit_vehicle")];
  go(w, "police_stop", { offences: list.map((o) => o.id), outcome: "cite" }); const k = cases(w)[0], p = me(w), had = w.ledger.balance(p.account), owed = owedOn(w, k);
  const r = go(w, "pay_case", { case: k.id }); assert.equal(r.paid, Math.min(had, owed)); assert.equal(had - w.ledger.balance(p.account), r.paid); assert.equal(r.owed, owed - r.paid);
  w.step(1000); if (!r.owed) assert.ok(k.closed); assert.equal(w.submit("me", "pay_case", { case: k.id }).ok, false);
});

test("the phone, the messages and the case say the same, and one notice asks for all of it", () => {
  const w = world(), list = [did(w, "assault", "n1"), did(w, "theft")]; go(w, "police_stop", { offences: list.map((o) => o.id), outcome: "arrest" }); w.step(1000);
  const k = cases(w)[0], [row] = casesIn(w, me(w)); assert.equal(row.what, "Assault and theft"); assert.equal(row.owed, 650_000); assert.match(row.lines[0], /2 charges, heard together/);
  const msgs = [...w.mail.threads.values()].flatMap((t) => t.msgs), fines = msgs.filter((m) => /^Fines?: /.test(m.text)); assert.equal(fines.length, 1); assert.match(fines[0].text, /Assault and theft/); assert.match(fines[0].text, /6,500/);
  assert.equal(caseOfMessage(w, me(w), fines[0]).id, k.id); assert.equal(msgs.filter((m) => /^Summons/.test(m.text)).length, 1);
  go(w, "court_session", { case: k.id }); go(w, "court_conclude", { case: k.id }); assert.match(endOf(w, msgs.find((m) => m.ui?.court)), /Decided/);
});

//: A save from before: each charge a case of its own, no investigation and no list of charges.
function old() {
  const w = world(), p = me(w), of = (kind, memo, court) => { const b = w.fine(p, kind, memo, ["witness"]), c = w.cases.get(b.case); if (court) { c.court = w.now + court; c.summons = true; } return c; };
  const a = of("theft", "Theft of a jacket", 60 * HOUR), b = of("assault", "Assault on Bo", 72 * HOUR); p.offences = [{ id: "off:9", crime: "assault", at: w.now, bill: b.bill, npc: { id: "n7", name: "Bo" }, closed: w.now }];
  w.now += 5 * HOUR; const c = of("vandalism", "A window", 0), cam = of("hov_violation", "Carpool lane", 0); w.now += HOUR; const paid = of("theft", "Theft, paid", 0); w.billing.bills.get(paid.bill).status = "paid"; paid.closed = w.now; paid.verdict = null;
  const o = JSON.parse(JSON.stringify(w.toJSON())); for (const q of o.enterprise.cases) { delete q.charges; delete q.inv; } for (const q of o.players) { delete q.inv; }
  return { o, ids: { a: a.id, b: b.id, c: c.id, cam: cam.id, paid: paid.id } };
}
test("a save from before opens: one stop's cases are joined, and not a cent is lost or doubled", () => {
  const { o, ids } = old(), before = o.billing.bills.map((b) => [b.id, b.status, b.owed, b.amount]), w = CityWorld.fromJSON(R, structuredClone(o));
  assert.equal(w.cases.size, 4); const k = caseById(w, ids.b); assert.equal(k, caseById(w, ids.a)); assert.equal(titleOf(k), "Assault and theft"); assert.equal(k.court, o.now - 6 * HOUR + 60 * HOUR); assert.equal(harmedIn(k)[0].id, "n7");
  assert.ok(w.cases.get(ids.c) && w.cases.get(ids.cam) && w.cases.get(ids.paid), "the others stand as they stood");
  assert.deepEqual([...w.billing.bills.values()].map((b) => [b.id, b.status, b.owed, b.amount]), before);
  const twice = again(w); assert.deepEqual(twice.toJSON().enterprise.cases, JSON.parse(JSON.stringify(w.toJSON().enterprise.cases)), "loaded again, it is the same"); assert.equal(joinOld(twice), 0);
});
test("the lawyer you paid for stays on a joined case, and a second one is not forgotten", () => {
  const { o, ids } = old(); o.enterprise.cases.find((c) => c.id === ids.a).lawyer = { id: "law:1:0", name: "Ana Cruz", firm: "Cruz", title: "Criminal defence", skill: 0.6, price: 90_000 };
  o.enterprise.cases.find((c) => c.id === ids.b).lawyer = { id: "law:1:1", name: "Ed Moss", firm: "Moss", title: "Criminal defence", skill: 0.8, price: 120_000 };
  const w = CityWorld.fromJSON(R, o), k = caseById(w, ids.a); assert.equal(k.lawyer.name, "Ed Moss"); assert.equal(k.second.name, "Ana Cruz"); assert.equal(k.court, o.now - 6 * HOUR + 72 * HOUR, "the date set with them");
});
test("an odd save is opened all the same", () => {
  const { o } = old(); o.enterprise.cases.push({ id: "case:odd" }, { id: "case:odd2", pid: "me", charge: "theft", class: "criminal", bill: "bill:none", opened: null, closed: null, verdict: null }); o.players[0].offences.push(null);
  assert.equal(CityWorld.fromJSON(R, o).cases.size, 6);
});

test("let into the room, nothing has begun; going out again changes nothing; walking out of the hearing decides it without you", () => {
  const w = world(), b = did(w, "battery", "n1"); go(w, "police_stop", { offences: [b.id], outcome: "arrest" }); const k = cases(w)[0];
  assert.equal(go(w, "court_session", { case: k.id, start: false }).waiting, true); assert.equal(w.trials?.size || 0, 0); assert.ok(!k.present);
  assert.equal(go(w, "court_leave", { case: k.id }).decided, false); assert.ok(!k.closed); assert.equal(me(w).in_court, null);
  go(w, "court_session", { case: k.id, start: false }); assert.ok(go(w, "court_session", { case: k.id }).trial); assert.ok(k.present);
  const r = go(w, "court_leave", { case: k.id }); assert.equal(r.decided, true); assert.ok(k.closed && k.verdict.absent); assert.ok(r.outcome);
});
