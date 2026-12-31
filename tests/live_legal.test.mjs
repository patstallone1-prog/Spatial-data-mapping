// Fines, lawyers and court in Unreal (server/live/legal.mjs): the whole way through the sidecar's own books,
// for paying, for contesting with a lawyer, and for staying away.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { loadCity } from "../server/city/http.mjs";
import { loadDistrict } from "../server/live/district.mjs";
import { LiveEconomy } from "../server/live/economy.mjs";
import { askCase, casesOf, lawAct } from "../server/live/legal.mjs";
import { messagesOf, phoneOf, press } from "../server/live/phone.mjs";
import { LivePlay } from "../server/live/play.mjs";
import { LiveCity } from "../server/live/sim.mjs";

const { R, canon } = loadCity(), CACHE = join(mkdtempSync(join(tmpdir(), "kerbside-legal-")), "district.json"), HOUR = 3_600_000;
const BLOCKS = [37.7990, -122.4392, 37.8026, -122.4334];

//: The city, its books and you in it, as serve.mjs puts them together. ``on``: the books' clock, moved by ``wait``.
async function you() {
  const at = { ms: Date.UTC(2026, 11, 17, 21) }, now = () => at.ms, e = new LiveEconomy({ R, canon, state: null, now }), seen = {};
  const live = new LiveCity({ R, district: loadDistrict({ R, canon, cachePath: CACHE, area: BLOCKS }), now, transit: false });
  e.setPosition(live.player.x, live.player.z);
  const read = async () => { const { world, player } = await e.read(); seen.world = world; seen.player = player; };
  const go = async (command, args) => { const o = await e.command(command, args), r = o?.result || {}; return { ...r, ok: Boolean(o?.ok) && r.ok !== false, error: r.error || o?.error }; };
  assert.ok((await e.ensureJoined()).ok); await read();
  const P = live.play = new LivePlay({ R, live, now, random: () => 0.4, self: () => seen.player, world: () => seen.world, home: () => ({ x: live.player.x, z: live.player.z, yaw: 0 }), send: go });
  P.fresh = read;
  return { P, live, go, read, seen, at, purse: () => seen.world.purse(seen.player), step: (n = 1) => { for (let i = 0; i < n; i += 1) { live.step(at.ms); at.ms += 100; } },
    wait: async (city_ms) => { const until = seen.world.now + city_ms; for (let i = 0; i < 4000 && seen.world.now < until; i += 1) { at.ms += 10 * 60_000; await read(); } },
    message: () => { const l = messagesOf({ world: seen.world, player: seen.player }).rows.find((r) => /^thread[|]sys:notices/.test(r.id)); return messagesOf({ world: seen.world, player: seen.player }, l.id.slice(7)); } };
}
const crash = async (c) => { const r = await c.go("collision", { kind: "hit_vehicle", speed: 9, own: 9, other: 2, vehicle: { id: "v1", plate: "7ABC123", model: "sedan", x: -1455, z: -339, driver: "npc:1", driverName: "Ana" } });
  assert.ok(r.offence, r.error); const s = await c.go("police_stop", { offences: [r.offence.id], outcome: "cite", officer: { name: "Lee" } }); assert.ok(s.ok, s.error); await c.read(); };
const battery = async (c) => { const o = await c.go("strike_person", { npc: { id: "n2", name: "Bo", x: c.P.at.x + 1, z: c.P.at.z } }); assert.ok(o.offence, o.error);
  const s = await c.go("police_stop", { offences: [o.offence.id], outcome: "arrest", officer: { name: "Lee" } }); assert.ok(s.ok && s.court, s.error); await c.read(); };
//: Heard to the end: every beat moved on, as "Next" does.
async function heard(c) {
  const real = globalThis.setTimeout, clock = performance.now; let t = clock.call(performance); performance.now = () => t;
  globalThis.setTimeout = (f) => { queueMicrotask(f); return 0; };
  assert.equal(c.P.courtroom.started, false, "not before you sit"); assert.ok((await c.P.act({ act: "court_sit" })).ok);
  try { for (let i = 0; i < 6000 && c.P.courtroom.active; i += 1) { t += 1000; c.P.courtroom.skip(); c.P.courtroom.frame(0.1); await new Promise((r) => setImmediate(r)); } } finally { globalThis.setTimeout = real; performance.now = clock; }
  assert.ok(!c.P.courtroom.active, "adjourned"); await c.read();
}

test("a crash you caused: said in plain words, its message gives every answer, and paying closes it", async () => {
  const c = await you(); c.step(12); await crash(c); c.step(25);
  assert.equal(c.P.notes.filter((q) => /^Fined ₡238.00. You drove into another car/.test(q.text)).length, 1, "said once, as it comes");
  const [k] = casesOf(c.P); assert.equal(k.state, "fined"); assert.equal(k.owed, 23_800); assert.equal(k.what, "Unsafe driving"); assert.match(k.why, /faster one/); assert.equal(k.court, null);
  assert.deepEqual(k.can, { pay: true, contest: true, hire: true, go: false });
  assert.deepEqual(c.message().buttons.map((b) => b.word), ["Get a lawyer", "Contest it", "Pay ₡238.00"]);
  { const o = { R, world: c.seen.world, player: c.seen.player, now: c.seen.world.now, at: c.P.at, places: new Map() }, line = phoneOf({ app: "todo" }, o).rows[0]; assert.equal(line.id, `go|legal|case|${encodeURIComponent(k.id)}`); const page = phoneOf(press({ app: "todo" }, line.id, o).s, o); assert.equal(page.title, "Your case", "the to-do line opens it"); assert.ok(page.buttons.some((b) => b.id === `law|contest|${k.id}`)); }
  const had = c.purse().card, r = await lawAct(c.P, "pay", k.id); assert.ok(r.ok, r.error); assert.match(r.said, /closed/);
  assert.equal(c.purse().card, had - 23_800); await c.wait(HOUR); assert.deepEqual(casesOf(c.P).filter((q) => q.id === k.id), []);
  assert.equal((await lawAct(c.P, "pay", k.id)).ok, false);
});

test("the summons: the way to court is in the message, a lawyer is hired by phone, seen in the case, and heard in court", async () => {
  const c = await you(); await battery(c);
  const said = c.message(), [k] = casesOf(c.P); assert.match(said.rows.at(-1).text, /Summons/);
  assert.deepEqual(said.buttons.map((b) => b.word), ["Go to court now", "Get a lawyer", "Pay ₡2,000.00"], "not only the fine to pay");
  assert.equal(k.state, "court"); assert.ok(k.can.go && k.can.hire); assert.match(k.cost.pay, /still goes to court/); assert.match(k.lines.join(" "), /McAllister/);
  // The city's own lawyers, whoever is playing: the free one is for those with little.
  const free = k.lawyers.find((l) => l.free), paid = k.lawyers.find((l) => !l.free); assert.ok(free && paid);
  assert.match(free.off, /Only for people with less/); assert.equal(paid.off, null);
  const had = c.purse().total, r = await lawAct(c.P, "hire", k.id, paid.id); assert.ok(r.ok, r.error);
  assert.ok(had - c.purse().total >= paid.fee, "the fee is paid");
  const [with_] = casesOf(c.P); assert.equal(with_.lawyer.name, paid.name); assert.equal(with_.can.hire, false); assert.match(with_.cost.go, new RegExp(paid.name));
  assert.ok((await c.P.pick(`law|go|${k.id}`)).ok); assert.ok(c.P.courtroom.active); assert.ok(c.P.court, "the building is under you"); await c.read();
  const trial = () => [...(c.seen.world.trials?.values() || [])].find((t) => t.case === k.id); assert.equal(trial(), undefined, "nothing is opened before you sit");
  assert.equal((await lawAct(c.P, "go", k.id)).ok, false);
  await heard(c); assert.equal(trial().file.defence.name ?? trial().file.defence, paid.name, "your lawyer speaks for you");
  const done = c.seen.world.cases.get(k.id); assert.ok(done.verdict && !done.verdict.absent && done.closed); assert.equal(c.P.court, null);
  const bill = c.seen.world.billing.bills.get(done.bill), guilty = done.verdict.outcome !== "acquitted";
  assert.equal(c.seen.player.record.some((l) => l.case === k.id), guilty, "on your record only when convicted");
  if (!guilty) assert.equal(bill.status, "dismissed"); assert.deepEqual(casesOf(c.P).filter((q) => q.id === k.id), []);
});

test("a fine contested: a day in court, asked about in the pop-up, and the judge's word is what is owed", async () => {
  const c = await you(); await crash(c); const [k] = casesOf(c.P);
  const l = k.lawyers.find((q) => !q.off); assert.match(l.what, /Traffic/);
  const r = await lawAct(c.P, "contest", k.id); assert.ok(r.ok, r.error); assert.match(r.said, /day in court/);
  const [now] = casesOf(c.P); assert.equal(now.state, "court"); assert.ok(now.can.go && now.can.hire && now.can.pay && !now.can.contest);
  assert.equal(c.message().buttons[0].word, "Go to court now");
  assert.ok((await lawAct(c.P, "hire", k.id, l.id)).ok); assert.ok((await lawAct(c.P, "go", k.id)).ok); await heard(c);
  const done = c.seen.world.cases.get(k.id), bill = c.seen.world.billing.bills.get(done.bill); assert.ok(done.verdict);
  assert.equal(bill.status === "open" ? bill.owed : 0, { acquitted: 0, reduced: 11_900 }[done.verdict.outcome] ?? 23_800);
});

test("not showing up: it is heard without you, you are told, and it is closed; late but not yet decided you still may come", async () => {
  const c = await you(); await battery(c); const [k] = casesOf(c.P);
  await c.wait(k.court.at - c.seen.world.now + 5 * HOUR);
  const [late] = casesOf(c.P); assert.equal(late.id, k.id); assert.ok(late.court.now && late.can.go, "the court still sits on it"); assert.equal(late.can.hire, false);
  await c.wait(600 * HOUR);
  const done = c.seen.world.cases.get(k.id); assert.ok(done.verdict?.absent && done.closed); assert.deepEqual(casesOf(c.P).filter((q) => q.id === k.id), []);
  const words = [...c.seen.world.mail.threads.values()].flatMap((t) => t.msgs.map((m) => m.text)); assert.ok(words.some((t) => /The sentence:/.test(t)), "the decision is written to you");
});

test("the pop-up waits for a quiet moment, comes back when it was cut off, and Later says where to find it", async () => {
  const c = await you(); await battery(c); const P = c.P, [k] = casesOf(P);
  c.live.player.driving = true; c.step(25); assert.ok(!P.choices.is("law"), "not at the wheel");
  c.live.player.driving = false; c.step(25); assert.ok(P.choices.is("law"), "at the next quiet moment");
  const up = P.choices.snapshot(); assert.match(up.title, /Court: Battery/); assert.deepEqual(up.options.map((o) => o.id), ["go", "hire", "pay"]); assert.equal(up.leave, "Later"); assert.match(up.lines.at(-1), /Legal/);
  assert.ok(up.options.every((o) => o.sub), "what each costs or risks");
  P.card("card", "Something bigger", [], [{ id: "ok", word: "OK" }]); c.step(2); assert.ok(!P.choices.open); await P.pick("ok"); c.step(25); assert.ok(P.choices.is("law"), "cut off: asked again");
  await P.act({ act: "choose", id: "leave", n: P.choices.snapshot().n }); c.step(60); assert.ok(!P.choices.open, "Later is Later");
  assert.ok(casesOf(P).some((q) => q.id === k.id && q.can.go), "and it is still there");
  assert.ok((await P.pick(`law|ask|${k.id}`)).ok); await P.act({ act: "choose", id: "hire" }); assert.ok(P.choices.is("law_hire")); assert.ok(P.choices.snapshot().options.length >= 3);
});

test("a camera's fine can be contested by post or taken to a traffic lawyer, though no case was opened for it", async () => {
  const c = await you(); assert.ok((await c.go("speed_camera", { over_mph: 20, mph: 45, witness: { kind: "camera", id: "c1" } })).ok); await c.read();
  let [k] = casesOf(c.P); assert.equal(k.state, "fined"); assert.equal(k.what, "Speeding"); assert.deepEqual(c.message().buttons.map((b) => b.word), ["Get a lawyer", "Contest it", "Pay ₡100.00"]);
  const r = await lawAct(c.P, "hire", k.id, k.lawyers[0].id); assert.ok(r.ok, r.error); [k] = casesOf(c.P); assert.equal(k.state, "court"); assert.ok(k.lawyer && k.can.go);
  const d = await you(); assert.ok((await d.go("speed_camera", { over_mph: 20, mph: 45, witness: { kind: "camera", id: "c1" } })).ok); await d.read();
  [k] = casesOf(d.P); assert.match(k.cost.contest, /by post/); assert.ok((await lawAct(d.P, "contest", k.id)).ok); [k] = casesOf(d.P); assert.equal(k.state, "open"); assert.equal(k.can.contest, false);
  await d.wait(15 * 24 * HOUR); assert.equal(d.seen.world.billing.bills.get(k.bill).status, "dismissed"); assert.ok(d.message().rows.some((q) => /too little proof/.test(q.text)));
});

test("with little money: the public defender is free, and a fine is paid in parts", async () => {
  const c = await you(); await crash(c); assert.ok((await lawAct(c.P, "pay", casesOf(c.P)[0].id)).ok); await battery(c);
  const k = casesOf(c.P).find((q) => q.what === "Battery"), had = c.purse().card; assert.ok(had < k.owed); assert.match(k.cost.pay, /left to pay later/);
  const r = await lawAct(c.P, "pay", k.id); assert.ok(r.ok, r.error); assert.match(r.said, /still owed/);
  const [left] = casesOf(c.P); assert.equal(left.owed, k.owed - had); assert.equal(left.can.pay, false, "nothing left to pay it with"); assert.ok(left.can.go && left.can.hire, "and never stuck");
  const free = left.lawyers[0]; assert.ok(free.free && !free.off); assert.ok(left.lawyers.filter((l) => !l.free).every((l) => /You need/.test(l.off)));
  assert.ok((await lawAct(c.P, "hire", k.id, free.id)).ok); assert.equal(casesOf(c.P)[0].lawyer.fee, 0);
});

test("who is at fault: the faster car, not whoever was met head on", async () => {
  const c = await you(), hit = (own, other) => c.go("collision", { kind: "hit_vehicle", speed: own + other, own, other, vehicle: { id: `v${own}${other}`, plate: "7ABC123", model: "sedan", x: -1455, z: -339, driver: "npc:1" } });
  assert.equal((await hit(2, 9)).offence, undefined, "creeping, and run into"); assert.ok((await hit(9, 2)).offence);
});

test("someone hit with the car, the first time, and you stayed: what happened, what it costs and what you can do", async () => {
  const c = await you(), r = await c.go("collision", { kind: "hit_person", speed: 5, npc: { id: "npc:a", name: "Ana", x: c.P.at.x, z: c.P.at.z } }), id = r.offence.id;
  assert.ok((await c.go("report_crime", { offence: id, by: { kind: "witness", name: "Lou" }, call_s: 11, plate: "7ABC123" })).waiting);
  assert.ok((await c.go("after_crash", { offence: id, stayed: true })).mailed); await c.read();
  const k = casesOf(c.P).find((q) => q.what === "Hitting someone with your car"); assert.equal(k.state, "court"); assert.equal(k.owed, R.fines.hit_pedestrian); assert.match(k.lines.join(" "), /not badly hurt.*Ana.*11 mph/);
  assert.match(k.cost.pay, /Ends the case\.$/); assert.match(k.cost.go, /^Contest it before the judge/); assert.deepEqual(c.message().buttons.map((b) => b.word), ["Go to court now", "Get a lawyer", "Pay ₡750.00"]);
  c.step(25); assert.deepEqual(c.P.choices.snapshot().options.map((o) => o.id), ["go", "hire", "pay"]); assert.ok(!(c.seen.player.record || []).some((l) => l.outcome === "arrested"));
  assert.ok((await lawAct(c.P, "pay", k.id)).ok); await c.wait(HOUR); assert.ok(!casesOf(c.P).some((q) => q.id === k.id), "paid, and closed");
});
