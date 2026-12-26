// The city's messages (docs/city/messages.mjs, docs/39): players' friends, groups, neighbours and the
// council; the lawyer who writes as the case goes, the boss from the first day of a job, the cab
// driver who will not wait for ever; City Hall's votes, notices and jury duty; and who may write at all.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { loadRules } from "../docs/city/core.mjs";
import { lawyersAt } from "../docs/city/enterprise.mjs";
import { MESSAGE_COMMANDS } from "../docs/city/messages.mjs";
import { CityWorld, PLAYER_COMMANDS } from "../docs/city/world.mjs";

const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url))));
const m = R.money;
const DAY = 86_400_000, HOUR = 3_600_000;
const MON_6 = Date.UTC(2026, 10, 9, 14, 0);   // Monday 06:00 in San Francisco
const MARINA = { lon: -122.4368, lat: 37.8003, county: "county:san-francisco" };
const MISSION = { lon: -122.4194, lat: 37.7599, county: "county:san-francisco" };
const cafe = { id: "w200", x: 40, z: 0, name: "Corner Café", keys: ["use:retail", "shop:cafe"], ...MARINA };
const lawOffice = { id: "w300", x: 80, z: 0, name: "Dolan Law Firm", keys: ["use:office", "shop:law_office"], ...MARINA };
const at = (pl) => ({ x: pl.x, z: pl.z, lon: pl.lon, lat: pl.lat, county: pl.county });

function world(now = MON_6) {
  const w = new CityWorld(R, { now, seed: "messages-test" });
  w.submit("ana", "join", { name: "Ana Reyes", home: { id: "b1", x: 0, z: 0 }, at: at(cafe) });
  w.submit("ben", "join", { name: "Ben Ito", home: { id: "b2", x: 10, z: 0 }, at: at(cafe) });
  w.submit("cy", "join", { name: "Cy Moss", home: { id: "b3", x: 0, z: 0 }, at: { x: 0, z: 0, ...MISSION } });
  w.ledger.mint("player:ana", m(20_000), "account_grant", { at: now });
  w.step(now + 1000);
  return w;
}
const inbox = (w, pid) => w.inbox(pid);
const thread = (w, pid, pred) => Object.values(inbox(w, pid).tabs).flat().find(pred);
const lastText = (t) => t.msgs[t.msgs.length - 1].text;
function answer(w, pid, t, label) {
  const msg = [...t.msgs].reverse().find((x) => x.choices?.some((c) => c.label === label));
  assert.ok(msg, `a choice "${label}" in ${t.name}`);
  return w.submit(pid, "answer", { thread: t.id, message: msg.id, choice: msg.choices.find((c) => c.label === label).id });
}
function runTo(w, t) { for (let x = w.now; x < t; x += HOUR / 2) w.step(Math.min(t, x + HOUR / 2)); w.step(t); }

test("the message commands are the world's", () => {
  for (const c of MESSAGE_COMMANDS) assert.ok(PLAYER_COMMANDS.includes(c), c);
  assert.equal(R.business.law.jury.fee_base, m(15), "the juror's fee is money");
});

test("friends by asking and accepting; a group of friends; messages and unread counts", () => {
  const w = world();
  assert.equal(w.submit("ana", "create_group", { name: "Lunch", members: ["ben"] }).ok, false, "friends first");
  assert.equal(w.submit("ana", "add_friend", { player: "ben" }).ok, true);
  const dm = thread(w, "ben", (t) => t.kind === "dm");
  assert.match(lastText(dm), /would like to be friends/);
  assert.equal(answer(w, "ana", dm, "Accept").ok, false, "only the one asked can accept");
  assert.equal(answer(w, "ben", dm, "Accept").ok, true);
  assert.deepEqual(inbox(w, "ana").friends.map((f) => f.id), ["ben"]);
  const g = w.submit("ana", "create_group", { name: "Lunch crew", members: ["ben"] });
  assert.equal(g.ok, true, g.error);
  assert.equal(w.submit("ana", "send_message", { thread: g.thread, text: "  Tacos at 1?  " }).ok, true);
  const seen = thread(w, "ben", (t) => t.id === g.thread);
  assert.equal(seen.unread, 2, "the group's making and the message");
  assert.equal(lastText(seen), "Tacos at 1?");
  assert.equal(thread(w, "cy", (t) => t.id === g.thread), undefined, "not cy's");
  assert.equal(w.submit("cy", "send_message", { thread: g.thread, text: "hi" }).ok, false);
  assert.equal(w.submit("ana", "add_to_group", { thread: g.thread, player: "cy" }).ok, false, "cy is not a friend");
  w.submit("ben", "read_thread", { thread: g.thread });
  assert.equal(thread(w, "ben", (t) => t.id === g.thread).unread, 0);
  // A direct message by player id.
  assert.equal(w.submit("cy", "send_message", { to: "ana", text: "hello neighbour" }).ok, true);
  assert.equal(thread(w, "ana", (t) => t.kind === "dm" && t.name === "Cy Moss").unread, 1);
  assert.equal(w.submit("ana", "send_message", { thread: g.thread, text: "x".repeat(900) }).ok, true);
  assert.equal(lastText(thread(w, "ana", (t) => t.id === g.thread)).length, 500, "a message is at most 500 characters");
  assert.equal(w.submit("ana", "leave_group", { thread: g.thread }).ok, true);
  assert.equal(thread(w, "ana", (t) => t.id === g.thread), undefined);
});

test("the neighbours' group is everyone whose home is in the neighbourhood; the council is everyone", () => {
  const w = world();
  const hood = thread(w, "ana", (t) => t.kind === "neighbours");
  assert.equal(hood.name, "Marina");
  assert.deepEqual(hood.members.map((x) => x.id).sort(), ["ana", "ben"]);
  assert.equal(thread(w, "cy", (t) => t.kind === "neighbours").name, "Mission");
  for (const pid of ["ana", "ben", "cy"]) assert.ok(thread(w, pid, (t) => t.kind === "council"), pid);
  assert.equal(w.submit("cy", "send_message", { thread: "council", text: "Lower the meters?" }).ok, true);
  assert.equal(thread(w, "ana", (t) => t.kind === "council").unread >= 1, true);
});

test("City Hall: a measure is announced with its vote, answered from the message, and its result posted", () => {
  const w = world();
  const r = w.submit("ben", "propose", { key: "meter_rate_per_hour", value: 2 });
  assert.equal(r.ok, true, r.error);
  const hall = thread(w, "ana", (t) => t.kind === "hall");
  assert.equal(hall.tab, "system");
  assert.match(lastText(hall), /parking meter rate to 2/);
  assert.equal(answer(w, "ana", hall, "Vote yes").ok, true);
  assert.equal(answer(w, "ana", hall, "Vote no").ok, false, "answered once");
  assert.equal(r.measure.votes.ana, true);
  assert.equal(w.submit("ana", "send_message", { thread: "sys:hall", text: "hi" }).ok, false, "official threads take no replies");
  runTo(w, w.now + 5 * 60_000);
  assert.match(lastText(thread(w, "cy", (t) => t.kind === "hall")), /^Passed 2 to 0/);
});

test("a fine arrives as a notice that can be paid from the message; its late penalty and summons follow", () => {
  const w = world();
  const p = w.players.get("ana");
  const bill = w.fine(p, "speeding", "62 in a 25", ["camera"]);
  w.step(w.now + 1000);
  const notes = thread(w, "ana", (t) => t.kind === "notices");
  assert.match(lastText(notes), /^Fine: 62 in a 25/);
  assert.ok(notes.msgs.at(-1).choices.some((c) => c.label === "Contest it"));
  assert.equal(answer(w, "ana", notes, `Pay ${R.fmt(bill.owed)}`).ok, true);
  assert.equal(w.billing.bills.get(bill.id).status, "paid");
  // Another left unpaid: late, then a summons.
  w.ledger.mint("player:ben", m(20_000), "account_grant", { at: w.now });   // the rent paid, so the fine is what is late
  const b2 = w.fine(w.players.get("ben"), "speeding", "Fast on Lombard", ["camera"]);
  runTo(w, b2.due + 2 * DAY);
  for (let i = 0; i < 12 && !w.cases.get(b2.case).summons; i += 1) runTo(w, w.now + 5 * DAY);
  const bn = thread(w, "ben", (t) => t.kind === "notices");
  assert.ok(bn.msgs.some((x) => /^Late: Fast on Lombard/.test(x.text)), "a late notice");
  assert.ok(bn.msgs.some((x) => /^Summons: Fast on Lombard/.test(x.text)), "a summons");
});

test("the lawyer writes as the case goes: taken on, two updates, the day before, the verdict; and knows you better after", () => {
  const w = world();
  const p = w.players.get("ana");
  const bill = w.fine(p, "speeding", "62 in a 25", ["camera"]);
  const c = w.cases.get(bill.case);
  const l = lawyersAt(R, lawOffice, new Set()).find((x) => x.takes.includes("traffic"));
  const price = w.lawyerPrice(p, l, c);
  const r = w.submit("ana", "hire_lawyer", { place: lawOffice, lawyer: l.id, case: c.id, at: at(lawOffice) });
  assert.equal(r.ok, true, r.error);
  let t = thread(w, "ana", (x) => x.kind === "lawyer");
  assert.equal(t.tab, "npc"); assert.equal(t.tag, "Lawyer"); assert.equal(t.name, l.name);
  assert.match(lastText(t), /taken your speeding case/);
  assert.equal(answer(w, "ana", t, "What are my odds?").ok, true);
  assert.match(lastText(thread(w, "ana", (x) => x.kind === "lawyer")), /^Right now I'd say/);
  runTo(w, c.court - 30 * 60_000);
  t = thread(w, "ana", (x) => x.kind === "lawyer");
  const said = t.msgs.filter((x) => x.from === "npc").map((x) => x.text);
  const updates = [...R.messages.lawyer.updates_strong, ...R.messages.lawyer.updates_middling, ...R.messages.lawyer.updates_weak];
  assert.equal(said.filter((x) => updates.includes(x)).length, 2, "two updates");
  assert.equal(new Set(said.filter((x) => updates.includes(x))).size, 2, "not the same one twice");
  assert.ok(said.some((x) => /^Reminder: the hearing is/.test(x)));
  assert.ok(said.some((x) => /^One hour/.test(x)));
  const ch = R.business.law.courthouse;
  const v = w.submit("ana", "attend_court", { case: c.id, at: { x: 0, z: 0, lon: ch.lon, lat: ch.lat } });
  assert.equal(v.ok, true, v.error);
  runTo(w, w.trials.get(v.trial).closes + HOUR);
  assert.ok(c.verdict, "the judge has ruled");
  t = thread(w, "ana", (x) => x.kind === "lawyer");
  assert.equal(t.data.rapport, 1, "a case together");
  assert.ok(lastText(t).length > 10);
  // (Picked, not typed: the message's own word for it.)
  const asks = t.msgs.findLast((m) => m.choices?.some((x) => x.id === "thanks"));
  assert.equal(w.submit("ana", "answer", { thread: t.id, message: asks.id, choice: "thanks" }).ok, true);
  assert.equal(w.submit("ana", "send_message", { thread: t.id, text: "Thank you so much!" }).ok, false);
  assert.equal(thread(w, "ana", (x) => x.kind === "lawyer").data.rapport, 2, "and a thank-you");
  // The next case with the same lawyer: a little off, and a warmer hello.
  const c2 = w.cases.get(w.fine(p, "speeding", "Again", ["camera"]).case);
  assert.ok(w.lawyerPrice(p, l, c2) < price || price === 0);
  w.submit("ana", "hire_lawyer", { place: lawOffice, lawyer: l.id, case: c2.id, at: at(lawOffice) });
  assert.match(lastText(thread(w, "ana", (x) => x.kind === "lawyer")), /^Good to hear from you again/);
});

test("a job has a boss from its first day: a welcome, word before a shift, and a former boss after", () => {
  const w = world();
  assert.equal(w.submit("ben", "apply_job", { role: "barista", place: cafe }).ok, false, "nobody is interviewed");
  assert.equal(w.submit("ben", "start_work", { place: cafe, at: at(cafe) }).ok, true);
  w.step(w.now + 1000);
  const boss = () => thread(w, "ben", (x) => x.id === "npc:job:ben:w200:barista");
  assert.equal(boss().tag, "Boss"); assert.equal(boss().kind, "boss");
  assert.match(lastText(boss()), /^Welcome to Corner Café, Ben\. .* our barista now/);
  w.submit("ben", "clock_out");
  let sh = w.shiftNear(w.players.get("ben").job);
  if (sh.start <= w.now) sh = w.shiftNear(w.players.get("ben").job, sh.end + 1);
  runTo(w, sh.start - 30 * 60_000);
  assert.match(lastText(boss()), /^Heads up: your shift starts/);
  w.submit("ben", "quit_job");
  w.step(w.now + 1000);
  assert.equal(boss().tag, "Former boss");
});

test("a saved interview is closed on loading, and its thread is the boss's if you start there", () => {
  const w = world(), id = "npc:job:ben:w200:barista";
  const t = w.openThread(id, () => ({ tab: "npc", kind: "interviewer", name: "Pat Lee", tag: "Interviewer", members: ["ben"], data: { role: "barista", title: "Barista", place: { id: "w200" }, qs: ["a", "b"], i: 1, score: 2, status: "interview" } }));
  w.post(t, { from: "npc", name: t.name, tag: t.tag, text: "Why this job?", choices: [{ id: "0", label: "I like coffee", act: { cmd: "interview", args: { q: "a", k: 0 } } }] });
  const w2 = CityWorld.fromJSON(R, JSON.parse(JSON.stringify(w.toJSON())));
  const now = () => thread(w2, "ben", (x) => x.id === id);
  assert.equal(now().kind, "boss"); assert.equal(now().tag, "Manager"); assert.equal(now().waiting, false);
  assert.match(lastText(now()), /no interview/);
  const q = now().msgs.find((x) => x.choices);
  assert.equal(w2.submit("ben", "answer", { thread: id, message: q.id, choice: "0" }).ok, false);
  assert.ok(now().msgs.at(-1).id > q.id && now().unread >= 1);
  const again = CityWorld.fromJSON(R, JSON.parse(JSON.stringify(w2.toJSON())));
  assert.equal(thread(again, "ben", (x) => x.id === id).msgs.length, now().msgs.length, "once");
  w2.submit("ben", "start_work", { place: cafe, at: at(cafe) });
  w2.step(w2.now + 1000);
  assert.equal(now().tag, "Boss"); assert.match(lastText(now()), /^Welcome to Corner Café/);
});

test("the cab driver: on the way, at the kerb, about to go; asked, waits a minute more, once", () => {
  const w = world();
  assert.equal(w.submit("ana", "ride_note", { note: "coming", minutes: 3 }).ok, true);
  const t0 = thread(w, "ana", (x) => x.kind === "driver");
  assert.equal(t0.tag, "Cab driver");
  assert.match(lastText(t0), /about 3 min/);
  w.submit("ana", "ride_note", { note: "here", seconds: 90 });
  let t = thread(w, "ana", (x) => x.kind === "driver");
  assert.equal(t.id, t0.id, "the same driver for the ride");
  assert.equal(answer(w, "ana", t, R.messages.driver.wait_ask).ok, true);
  assert.equal(w.rideState("ana").extend, true);
  w.submit("ana", "ride_note", { note: "leaving", seconds: 20 });
  t = thread(w, "ana", (x) => x.kind === "driver");
  assert.equal(answer(w, "ana", t, R.messages.driver.wait_ask).ok, false, "once a ride");
  assert.equal(w.submit("ana", "ride_note", { note: "made up" }).ok, false);
  w.submit("ana", "ride_note", { note: "coming", minutes: 2 });
  assert.notEqual(w.rideState("ana").ride, 1, "a new ride, a new driver's thread");
});

test("a choice runs only the actions choices may run", () => {
  const w = world();
  const t = w.openThread("x", () => ({ tab: "players", kind: "dm", members: ["ana"] }));
  const msg = w.post(t, { text: "?", choices: [{ id: "a", label: "Give money", act: { cmd: "give_money", args: { to: "ben", amount: m(100) } } }] });
  const r = w.submit("ana", "answer", { thread: "x", message: msg.id, choice: "a" });
  assert.equal(r.ok, false); assert.match(r.error, /can not be done from a message/);
});

test("jury duty: called only while in the city, to a case open at once; the vote is the verdict and the sentence is real", () => {
  const w = world();
  const p = w.players.get("ana"), ben = w.players.get("ben");
  const bill = w.fine(ben, "speeding", "Fast", ["camera"]);
  const c = w.cases.get(bill.case);
  c.court = w.now + HOUR;
  // Ana is about (she does something); Cy has not been seen for a long while.
  w.players.get("cy").seen = w.now - 30 * DAY;
  for (let i = 0; i < 4; i += 1) { w.step(w.now + HOUR / 2); w.submit("ana", "read_thread", { thread: "sys:hall" }); }
  const notes = thread(w, "ana", (t) => t.kind === "notices");
  const summons = notes.msgs.find((x) => /^Jury summons/.test(x.text));
  assert.ok(summons, "summoned to Ben's case");
  assert.match(summons.text, /Ben Ito/); assert.match(summons.text, /open to you from this moment/);
  assert.equal(thread(w, "cy", (t) => t.kind === "notices")?.msgs.some((x) => /^Jury summons/.test(x.text)) || false, false, "nobody away is called");
  assert.equal(thread(w, "ben", (t) => t.kind === "notices")?.msgs.some((x) => /^Jury summons/.test(x.text)) || false, false, "nor the accused");
  const go = answer(w, "ana", notes, "Go to the case");
  assert.equal(go.ok, true, go.error);
  const tr = thread(w, "ana", (t) => t.kind === "trial");
  assert.equal(go.result.thread, tr.id);
  assert.ok(tr.msgs.some((x) => x.tag === "Prosecution" && x.ui?.exhibits?.length), "the People's exhibits are linked");
  assert.ok(tr.msgs.some((x) => x.tag === "Defence") && tr.msgs.some((x) => x.tag === "Accused") && tr.msgs.some((x) => x.tag === "Judge"));
  const q = tr.msgs.find((x) => x.choices?.some((ch) => ch.act.cmd === "trial_ask"));
  assert.equal(answer(w, "ana", tr, q.choices[0].label).ok, true);
  const before = w.ledger.balance(p.account);
  assert.equal(answer(w, "ana", thread(w, "ana", (t) => t.kind === "trial"), "Not guilty").ok, true);
  assert.equal(w.ledger.balance(p.account) - before, R.business.law.jury.fee_base);
  // The only juror called has spoken: the judge affirms it, and Ben's fine is gone.
  assert.equal(c.verdict.outcome, "acquitted"); assert.equal(c.verdict.by, "trial");
  assert.notEqual(bill.status, "open");
  assert.match(lastText(thread(w, "ana", (t) => t.kind === "trial")), /court affirms it/);
  assert.ok(thread(w, "ben", (t) => t.kind === "notices").msgs.some((x) => /^Your case/.test(x.text)));
  w.ledger.check();
});

test("who may write: only those in the table, so many a day, one at a time; the rest waits its turn or is dropped", () => {
  const w = world(), W = R.messages.who_writes, MIN = 60_000, make = (kind) => w.openThread(`t:${kind}`, () => ({ tab: "npc", kind, name: kind, tag: kind, members: ["ana"], data: {} }));
  runTo(w, w.now + DAY); for (const pid of ["ana", "cy"]) assert.equal(thread(w, pid, (t) => t.kind === "daily"), undefined, "no digest");
  assert.equal(w.npcSays(make("neighbour"), "hello", {}, "Hi there!"), null, "nobody without a row"); assert.equal(w.npcSays(make("boss"), "chat", {}, "So."), null, "nor about nothing");
  const boss = make("boss"), law = make("lawyer"), n = (t) => t.msgs.length;
  assert.ok(w.npcSays(boss, "late", {}, "You were late.")); assert.equal(w.npcSays(law, "updates", {}, "News."), null, "not on top of it"); assert.equal(n(law), 0);
  w.step(w.now + (W.gap_min + 1) * MIN); assert.ok(n(law) >= 1, "its turn"); assert.equal(w.mail.queue.ana, undefined);
  for (let i = 0; i < 12; i += 1) { w.npcSays(boss, "late", {}, `Late ${i}`); w.step(w.now + (W.gap_min + 1) * MIN); } assert.ok(boss.msgs.length <= W.rows.boss.per_day * 2, `${boss.msgs.length} in a day`);
  runTo(w, w.now + 3 * DAY); assert.equal(w.mail.queue.ana, undefined, "what is stale is let go");
  const old = w.toJSON(); old.mail.threads.push({ id: "npc:chat:ana:wrong_number", tab: "npc", kind: "wrong_number", msgs: [], read: {}, members: ["ana"], data: {} }, { id: "npc:people:ana", tab: "npc", kind: "people", msgs: [], read: {}, members: ["ana"], data: {} }, { id: "sys:daily", tab: "system", kind: "daily", msgs: [], read: {}, members: "all", data: {} });
  const back = CityWorld.fromJSON(R, JSON.parse(JSON.stringify(old))); assert.equal(back.thread("npc:chat:ana:wrong_number"), null); assert.equal(back.thread("npc:people:ana"), null); assert.equal(back.thread("sys:daily"), null, "old ones go");
});

test("messages are saved and loaded with the world", () => {
  const w = world();
  w.submit("ana", "add_friend", { player: "ben" });
  w.submit("ben", "add_friend", { player: "ana" });
  w.submit("ana", "send_message", { to: "ben", text: "saved?" });
  const back = CityWorld.fromJSON(R, JSON.parse(JSON.stringify(w.toJSON())));
  assert.deepEqual(back.inbox("ben").friends.map((f) => f.id), ["ana"]);
  assert.equal(lastText(thread(back, "ben", (t) => t.kind === "dm")), "saved?");
  assert.equal(back.submit("ben", "send_message", { to: "ana", text: "yes" }).ok, true);
});
