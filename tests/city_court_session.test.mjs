// The hearing (docs/city/court-session.mjs, docs/201-court.md): nothing begins by itself; you are told where to sit,
// and it starts when you sit; you may go at any time and what that means is said; who it was done to are there
// themselves; and every sentence comes from the script, so it can be recorded.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";

import { loadRules } from "../docs/city/core.mjs";
import { OUT_S, createCourtSession } from "../docs/city/court-session.mjs";
import { COURT_VOICES, beatsOf, lineOf, sentenceSay, termWord, verdictSay } from "../docs/city/court-words.mjs";
import { courtChairs, roomAt, seatsOf } from "../docs/city/courthouse.mjs";
import { chargesLine } from "../docs/city/joined-case.mjs";
import { CityWorld } from "../docs/city/world.mjs";
import { setScript } from "../docs/city/npc-script.mjs";
import { feetOf } from "../server/live/sim.mjs";

const read = (f) => JSON.parse(readFileSync(new URL(`../docs/city/${f}`, import.meta.url)));
const R = loadRules(read("rules.json")), SCRIPT = read("npc-script.json"), AT = { x: 0, z: 0, lon: -122.437, lat: 37.80 };
setScript(SCRIPT);

function room({ crimes = [["assault", "n1"], ["theft", null]], hurt = [], outcome = "arrest", took = 1 } = {}) {
  const w = new CityWorld(R, { now: Date.UTC(2026, 11, 28, 20), seed: "room" }); w.submit("me", "join", { name: "Pat", at: AT }); const p = w.players.get("me"); p.seen = w.now;
  const list = crimes.map(([k, n]) => w.offence(p, k, n ? { npc: { id: n, name: n.toUpperCase() } } : {}));
  for (const n of hurt) Object.assign(w.harmed(n, "person", n.toUpperCase()), { hospital_until: w.now + 86_400_000 });
  const s = w.submit("me", "police_stop", { offences: list.map((o) => o.id), outcome }); assert.ok(s.ok, s.error);
  const me = { x: 100, y: 0, z: 50 }, notes = [], heard = [], sent = [], captions = [], S = { seat: null, ended: 0, asked: null };
  const court = createCourtSession({ THREE, R, group: new THREE.Group(), me: () => me, glass: null, notify: (t) => notes.push(t), send: async (c, a) => { sent.push(c); const r = w.submit("me", c, a); return { ...r, ...(r.result || {}) }; },
    ctx: { standY: 0, root: { children: [] }, avatar: { rotation: { y: 0 } }, placeAvatar: (x, y, z) => Object.assign(me, { x, y, z }), groundAt: () => 0, getYaw: () => 0 },
    build: () => { const group = new THREE.Group(); group.userData.courtSeats = courtChairs(); return { group, gavel: new THREE.Group(), showExhibit: () => {} }; }, hear: () => {}, onEnd: () => { S.ended += 1; }, caption: (c) => { if (c) captions.push(c); },
    say: (id, person, line) => { heard.push({ id, line, person }); return took; }, sitting: () => S.seat, harmed: (l) => l.map((q) => ({ ...q, person: { id: q.id, name: q.id.toUpperCase(), age: 30, sex: "female", uniform: "#123456" } })), askLeave: (q) => { S.asked = q; return true; } });
  const tick = async (s, dt = 0.25) => { for (let t = 0; t < s && court.active; t += dt) { court.frame(dt); if (Math.round(t / dt) % 8 === 0) await new Promise((r) => setImmediate(r)); } await new Promise((r) => setImmediate(r)); };
  const O = () => { const c = court.chair, d = seatsOf().defence[0]; return { x: c.x - d.x, z: c.z - d.z }; };
  return { w, p, me, court, notes, heard, sent, captions, S, tick, O, k: [...w.cases.values()][0], at: (o, x, z) => Object.assign(me, { x: o.x + x, z: o.z + z }) };
}

test("it does not start by itself, however long you walk about; it starts when you sit in your own chair", async () => {
  const c = room(); assert.ok(await c.court.enter(c.k.id)); const o = c.O(); assert.equal(c.court.chair.h, 0.45);
  await c.tick(120); assert.equal(c.court.started, false); assert.equal(c.w.trials?.size || 0, 0, "nothing is opened"); assert.match(c.captions.at(-1).text, /Go into the courtroom/); assert.match(c.captions.at(-1).name, /Assault and theft/);
  c.at(o, 6, 25); await c.tick(40); assert.equal(c.court.started, false); assert.match(c.captions.at(-1).text, /Sit down in your chair/); assert.ok(c.heard.some((q) => /take your seat/.test(q.line.text)), "said as well");
  c.S.seat = { x: o.x + 5.4, z: o.z + 20 }; await c.tick(5); assert.equal(c.court.started, false, "a pew is not your chair");
  c.S.seat = { x: c.court.chair.x, z: c.court.chair.z }; c.at(o, 11.15, 27.4); await c.tick(2); assert.equal(c.court.started, true); assert.equal(c.court.chair, null, "the light goes out"); assert.ok(c.k.present);
});

test("it is heard to the end: every sentence is the script's, the charges are all read, and you are back with it decided", async () => {
  const c = room(); await c.court.enter(c.k.id); const o = c.O(); c.S.seat = { ...c.court.chair }; c.at(o, 11.15, 27.4); await c.tick(400);
  assert.equal(c.court.active, false); assert.equal(c.S.ended, 1); assert.ok(c.k.closed && c.k.verdict && !c.k.verdict.absent); assert.deepEqual([c.me.x, c.me.z], [100, 50]);
  const said = c.heard.map((q) => q.line.text), ids = new Set(Object.values(SCRIPT.service).flatMap((m) => Object.values(m).flat()).map((l) => l.id)); assert.ok(c.heard.every((q) => ids.has(q.line.id)), "each has a number to be recorded by");
  for (const t of [/All rise\. The Superior/, /charged with assault/, /And with theft/, /We hear all of it today, together/, /attacked a person/, /did not pay/, /call the person this was done to/, /Has the jury decided/, /We say/, /Court is over/]) assert.ok(said.some((q) => t.test(q)), String(t));
  assert.ok(said.length < 45, `${said.length} sentences`); assert.ok(c.captions.some((q) => /Charges: Assault on N1; theft/.test(q.text)), "the names are written, not said");
});

test("the harmed are themselves, beside the prosecutor, in their own voice; whoever is in the hospital is spoken for", async () => {
  const c = room({ crimes: [["assault", "n1"], ["battery", "n2"], ["battery", "n3"]], hurt: ["n3"] }); await c.court.enter(c.k.id); await c.tick(1);
  const there = c.court.people().filter((q) => /harmed/.test(q.id)), O = c.O(); assert.deepEqual(there.map((q) => q.person.id).sort(), ["n1", "n2"]); assert.ok(there.every((q) => q.person.uniform === "#123456" && !q.person.voice));
  const pros = c.court.people().find((q) => q.id === "court:people"); assert.ok(there.every((q) => Math.hypot(q.x - pros.x, q.z - pros.z) < 3.5), "by the prosecutor"); assert.equal(roomAt(there[0].x - O.x, there[0].z - O.z).id, "court");
  assert.equal(new Set(c.court.people().map((q) => `${q.x.toFixed(1)},${q.z.toFixed(1)}`)).size, c.court.people().length, "nobody on somebody's knees");
  c.S.seat = { ...c.court.chair }; c.at(O, 11.15, 27.4); await c.tick(400);
  assert.ok(c.heard.some((q) => q.id.startsWith("court:harmed") && /ground|hurt/.test(q.line.text))); assert.ok(c.captions.some((q) => /still in the hospital\. \(N3\)/.test(q.text)));
});

test("you may go before it starts and come again; walked out of, it is decided without you, and you are told first", async () => {
  const c = room({ took: 5 }); await c.court.enter(c.k.id); let o = c.O(); c.at(o, 0, 0.6); await c.tick(1); assert.match(c.S.asked.title, /Leave the courthouse/); assert.match(c.S.asked.lines[0], /stays open/);
  c.S.asked.leave(); await c.tick(1); assert.equal(c.court.active, false); assert.ok(!c.k.closed && !c.k.trial); assert.match(c.notes.at(-1), /still open/);
  assert.ok(await c.court.enter(c.k.id), "and in again"); o = c.O(); c.S.seat = { ...c.court.chair }; c.at(o, 11.15, 27.4); await c.tick(3); assert.ok(c.court.started);
  // (In the chair you are there, wherever you were last heard to be; up from it, where you are counts.)
  c.at(o, 0, 25); await c.tick(OUT_S + 5); assert.ok(c.court.active); assert.ok(!c.notes.some((q) => /Go back in/.test(q))); c.S.seat = null;
  c.at(o, 16, 10); await c.tick(OUT_S + 5); assert.ok(c.court.active, "the jury room is part of it"); c.at(o, 0, 25); await c.tick(3); assert.match(c.notes.at(-1), /Go back in/); assert.ok(c.heard.some((q) => /walk out now/.test(q.line.text)));
  c.at(o, 11, 27); await c.tick(4); c.at(o, 0, 25); await c.tick(OUT_S - 4); assert.ok(c.court.active, "counted anew"); await c.tick(6); assert.equal(c.court.active, false); assert.ok(c.k.closed && c.k.verdict.absent); assert.match(c.notes.at(-1), /You walked out/);
});

test("not coming: the case is decided without you after its day, and never hangs", () => {
  const { w, k } = room(); for (let i = 0; i < 200 && !k.closed; i += 1) { w.now += 6 * 3_600_000; w.step(1000); } assert.ok(k.closed && k.verdict?.absent);
});

test("words for every charge, every end and every length of a term", () => {
  const J = SCRIPT.service.judge, P = SCRIPT.service.prosecutor;
  for (const kind of Object.keys(R.fines)) { const b = beatsOf({ charges: [{ charge: kind }, { charge: "theft" }], proof: [], here: [], witness: null, lawyer: null }); for (const s of b.flatMap((q) => q.say)) assert.ok(lineOf(s, {}, "x").id, `${kind}: ${s.role} ${s.moment}`); }
  for (const o of R.business.law.outcomes.map((q) => q.id)) for (const s of [...sentenceSay({ verdict: "guilty", outcome: o, days: 40, owed: 10 }), ...["guilty", "lesser", "not_guilty"].flatMap((v) => verdictSay({ verdict: v }))]) assert.ok(lineOf(s, {}, "x").id, `${o} ${s.moment}`);
  for (const d of [1, 10, 30, 100, 365, 900]) assert.ok(J[`term_${termWord(d)}`]); assert.equal(Object.keys(J).filter((k) => k.startsWith("charge_")).length, Object.keys(P).filter((k) => k.startsWith("open_")).length);
  const V = read("voice-sliders.json").voices; for (const r of Object.values(COURT_VOICES)) { assert.equal(V[r.f].sex, "f"); assert.equal(V[r.m].sex, "m"); }
});

test("the charges are read with the names people go by, not with what the police wrote down", async () => {
  const c = room({ crimes: [["battery", "n1"], ["battery", "n2"]] }); const ks = (c.k.charges || []).map((q) => q.harmed); for (const h of ks) h.name = "Somebody";
  await c.court.enter(c.k.id); const o = c.O(); c.S.seat = { ...c.court.chair }; c.at(o, 11.15, 27.4); await c.tick(60);
  const said = c.captions.map((q) => q.text).find((t) => /Charges:/.test(t)); assert.ok(said); assert.match(said, /Charges: Battery on N1; battery on N2/);
});
test("fourteen sit in the jury box when they are asked, and the judge is at the bench", async () => {
  const c = room(); await c.court.enter(c.k.id); const o = c.O(); c.S.seat = { ...c.court.chair }; c.at(o, 11.15, 27.4);
  for (let i = 0; i < 400 && !c.heard.some((q) => /Has the jury decided/.test(q.line.text)); i += 1) await c.tick(1);
  const P = c.court.people(), box = P.filter((q) => /juror/.test(q.id)); assert.equal(box.length, 14); assert.ok(box.every((q) => q.gesture?.kind === "sit" && q.chair));
  const judge = P.find((q) => q.id === "court:judge"); assert.ok(Math.hypot(judge.x - o.x - 19.45, judge.z - o.z - 25) < 0.1); assert.equal(judge.gesture?.kind, "sit");
  // In Unreal their feet are before the seat, towards what they look at: the jury's on the court's side, the public's towards the bench.
  for (const q of box) assert.ok(feetOf(q, true).z > q.z + 0.2, "not through the backs of their chairs"); const g = P.find((q) => /public/.test(q.id)); if (g) assert.ok(feetOf(g, true).x > g.x + 0.2);
});

test("the same done twice to one person is read once, with how often; somebody nobody has a name for is somebody else", () => {
  const q = (charge, id, name) => ({ charge, harmed: id ? { id, name } : null }), J = { id: "a", name: "Jack Murphy" };
  assert.equal(chargesLine([q("battery", J.id, J.name), q("battery", J.id, J.name)]), "Charges: Battery on Jack Murphy, 2 times");
  assert.equal(chargesLine([q("battery", J.id, J.name)]), "Charge: Battery on Jack Murphy"); assert.equal(chargesLine([q("theft"), q("theft"), q("speeding")]), "Charges: Theft, 2 times; speeding");
  assert.equal(chargesLine([q("battery", "b", "Somebody"), q("battery", J.id, J.name)]), "Charges: Battery on somebody else; battery on Jack Murphy");
  assert.equal(chargesLine([q("hit_pedestrian", J.id, J.name)]), "Charge: Hitting someone with your car (Jack Murphy)");
});
test("one who lies in hospital is read by name as well", async () => {
  const c = room({ crimes: [["battery", "n1"], ["battery", "n2"]], hurt: ["n1"] }); for (const q of c.k.charges) if (q.harmed?.id === "n1") q.harmed.name = null;
  await c.court.enter(c.k.id); const o = c.O(); c.S.seat = { ...c.court.chair }; c.at(o, 11.15, 27.4); await c.tick(60);
  assert.ok(c.captions.some((q) => /Battery on N1; battery on N2/.test(q.text)));
});
//: The whole hearing by "Next" alone: each press brings up something not read before, at once, and it is soon over.
const CASES = { battery: [["battery", "n1"]], "two hurt": [["battery", "n1"], ["battery", "n2"]], "two and one in hospital": [["assault", "n1"], ["battery", "n2"], ["battery", "n3"]], many: [["burglary", null], ["theft", null], ["speeding", null], ["vandalism", null], ["theft", null]], car: [["vehicular_assault", "n1"], ["hit_vehicle", null], ["red_light", null]], threat: [["threat", "n1"], ["battery", "n1"]], robbery: [["robbery", "n1"]], "a car taken": [["car_theft", null]], shooting: [["shooting", "n1"], ["attempted_murder", "n1"]] };
test("every kind of case, pressed through: no press without something new, nothing read twice, one short step from the last word to the verdict", async () => {
  for (const [name, crimes] of Object.entries(CASES)) for (const before of [false, true]) for (const lawyer of [false, true]) {
    const c = room({ crimes, hurt: name.includes("hospital") ? ["n3"] : [] }), at = `${name}${before ? ", not the first time" : ""}${lawyer ? ", with a lawyer" : ""}`; if (before) c.p.record = [...(c.p.record || []), { charge: "theft", at: 0 }];
    if (lawyer) c.k.lawyer = { kind: "public", id: "public", name: "Dana Okafor" };
    await c.court.enter(c.k.id); const o = c.O(); c.S.seat = { ...c.court.chair }; c.at(o, 11.15, 27.4); await c.tick(1); assert.ok(c.court.started, at); c.captions.splice(0, c.captions.length - 1);
    let n = 0; for (; n < 60 && c.court.active; n += 1) { const was = c.captions.length; c.court.skip(); await c.tick(0.25, 0.05); assert.ok(!c.court.active || c.captions.length > was, `${at}: press ${n + 1} did nothing (${c.court.state().kind})`); }
    assert.ok(!c.court.active, `${at}: ${n} presses and not over`); assert.ok(n <= 26, `${at}: ${n} presses`); assert.ok(c.k.closed && !c.k.verdict.absent, at);
    const read = c.captions.map((q) => q.text); assert.equal(new Set(read).size, read.length, `${at}: twice: ${read.filter((t, i) => read.indexOf(t) !== i)}`);
    const verdict = read.findIndex((t) => /^We say/.test(t)), last = read.findLastIndex((t, i) => i < verdict && /I'm sorry that|I have nothing more/.test(t)); assert.ok(verdict - last <= 2, `${at}: ${read.slice(last, verdict + 1)}`);
  }
});
test("left alone it goes on by itself, and from the last word to the verdict in under ten seconds", async () => {
  const c = room(); await c.court.enter(c.k.id); const o = c.O(); c.S.seat = { ...c.court.chair }; c.at(o, 11.15, 27.4); let t = 0, last = 0, verdict = 0;
  for (; t < 400 && c.court.active; t += 0.5) { await c.tick(0.5); const q = c.captions.at(-1)?.text || ""; if (!last && /I have nothing more|I'm sorry that/.test(q)) last = t; if (/I have nothing more/.test(q)) last = t; if (!verdict && /^We say/.test(q)) verdict = t; }
  assert.ok(verdict && verdict - last < 10, `${verdict - last} s`); assert.equal(c.court.active, false);
});
