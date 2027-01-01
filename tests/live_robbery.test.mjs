// Robbery, tills and the pistol as the sidecar runs them (server/live/play-robbery.mjs).
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { CityWorld } from "../docs/city/world.mjs";
import { loadCity } from "../server/city/http.mjs";
import { loadDistrict } from "../server/live/district.mjs";
import { LivePlay } from "../server/live/play.mjs";
import { crimeInUnreal } from "../server/live/serve.mjs";
import { LiveCity } from "../server/live/sim.mjs";

//: What you may say to somebody you rob.
const YOURS = Object.entries(JSON.parse(readFileSync(new URL("../docs/city/npc-script.json", import.meta.url))).service.you).filter(([k]) => k.startsWith("rob")).flatMap(([, v]) => v);

const { R, canon } = loadCity(), CACHE = join(mkdtempSync(join(tmpdir(), "kerbside-robbery-")), "district.json"), BLOCKS = [37.7990, -122.4392, 37.8026, -122.4334], T0 = Date.UTC(2026, 11, 17, 21, 0);
//: A real world behind it, so what is said is what is booked.
function city(item = "crowbar") {
  const at = { ms: T0 }, w = new CityWorld(R, { now: T0 }), sent = []; w.submit("me", "join", { name: "Sam" }); const p = w.player("me"); p.inventory[item] = 1; p.hands = item;
  const live = new LiveCity({ R, district: loadDistrict({ R, canon, cachePath: CACHE, area: BLOCKS }), now: () => at.ms, transit: false });
  const play = (live.play = new LivePlay({ R, live, now: () => at.ms, random: () => 0.4, self: () => p, world: () => w, home: () => ({ x: live.player.x, z: live.player.z, yaw: 0 }), send: async (c, a) => { p.x = play.at.x; p.z = play.at.z; w.now = at.ms; const r = w.submit("me", c, a); sent.push([c, r]); return r; } }));
  const step = async (n = 1) => { for (let i = 0; i < n; i += 1) { live.step(at.ms); at.ms += 100; await null; } };
  const to = (x, z, yaw = 0) => { Object.assign(play.at, { x, z, yaw }); Object.assign(live.player, { x, z, yaw }); };
  const told = [], tell = play.bar.tell; play.bar.tell = (id, who, line, ...a) => { const r = tell(id, who, line, ...a); if (r) told.push({ id, name: id === "!you" ? "You" : who.name, text: line.text, line, r }); return r; };
  return { at, w, p, live, play, sent, step, to, spoken: () => told, lines: () => told.map((t) => `${t.name}: ${t.text}`).join(" | "), said: () => play.notes.map((n) => n.text).join(" | "), rob: () => play.crime.robbery };
}
const beside = async (c) => { await c.step(3); const q = c.play.people.find((e) => e.person && !e.down && !e.extra && c.live.city.footprintAt(e.x, e.z + 1.6) === null) || c.play.people.find((e) => e.person); assert.ok(q, "somebody out"); c.play.reacting.set(q.id, { kind: "wait", until: c.at.ms + 60_000, t: c.at.ms, x: q.x, z: q.z }); c.to(q.x, q.z + 1.6); await c.step(1); return q; };

test("a weapon in hand by someone: Rob them, and the one event says it, does it and books it", async () => {
  const c = city(), heard = []; c.play.on("robbery", (e) => heard.push(e.stage)); const q = await beside(c); assert.equal(c.play.snapshot().crime.prompt?.word, "Rob them");
  const r = await c.play.act({ act: "r" }); assert.ok(r.ok, r.error); assert.equal(heard[0], "threat"); assert.ok(heard.length >= 2); assert.ok(YOURS.some((l) => c.lines().includes(`You: ${l.t}`)), c.lines()); assert.ok(c.spoken().length >= 2, "and is answered aloud"); assert.equal(c.p.offences.at(-1).crime, "robbery"); assert.ok(c.play.reacting.has(q.id), "they do not carry on as before");
  c.p.hands = null; await c.step(150); assert.equal(c.play.snapshot().crime.prompt, null, "empty hands: nothing to say");
});
test("at a till: whoever works there is at it, and the drawer opens with the words", async () => {
  const c = city(); await c.step(2); const T = c.rob(); let done = 0;
  for (const pl of c.live.roster.places.values()) {
    if (!pl.shops?.length || !pl.door || done > 3) continue; c.to(pl.door.x + pl.door.nx * 1.2, pl.door.z + pl.door.nz * 1.2); c.play.people = []; await c.step(1); c.play.people = c.play.people.filter((q) => q.clerk);
    const s = c.play.snapshot().crime; if (s.prompt?.id !== "till") continue; const clerk = T.people().find((q) => Math.hypot(q.x - c.play.at.x, q.z - c.play.at.z) < 4); assert.ok(clerk, "somebody at it"); assert.ok(c.live.roster.people.has(clerk.id), "one of the city's own");
    const r = await c.play.act({ act: "r" }); assert.ok(r.ok, r.error); if (r.does !== "fight") { assert.ok(r.emitted.some((e) => e.stage === "open_till")); assert.ok(r.there > 0); const w = c.play.snapshot().crime; assert.equal(w.prompt.word, "Take the money"); assert.ok(w.drawer); const had = c.w.purse(c.p).cash, k = await c.play.act({ act: "r" }); assert.ok(k.ok, k.error); assert.equal(c.w.purse(c.p).cash - had, r.there); assert.match(c.said(), /from the till/); assert.equal(c.play.snapshot().crime.drawer, null);
      const now = T.people().find((q) => q.id === clerk.id), at = c.play.at, d = Math.hypot(at.x - now.x, at.z - now.z); assert.notEqual(c.play.snapshot().crime.prompt?.id, "till", "not held up twice over"); if (d > 0.3) assert.ok((-Math.sin(now.yaw) * (at.x - now.x) - Math.cos(now.yaw) * (at.z - now.z)) / d > 0.99, "turned to you"); } done += 1;
  }
  assert.ok(done > 0, "no till was held up");
});
test("the one robbed goes out to buy another", async () => {
  const c = city(); await c.step(3); const q = c.play.people.find((e) => e.person && !e.person.visitor && !e.person.infant), T = c.rob(); (c.w.owes ||= []).push({ id: "thing:t", who: { id: q.id }, sku: "headphones", from: c.at.ms });
  T.owed(q.person, { id: "thing:t", sku: "headphones", name: "Headphones" });
  if (!q.person.again) return; const plan = c.live.city.planOf(q.person, c.play.tt), stop = plan.segs.find((s) => s.act?.task === "buy_again"); assert.ok(stop, "no stop to buy again"); assert.equal(stop.place, q.person.again.place); assert.ok(plan.segs.some((s) => s.kind === "go" && s.to === stop.place), "and the way there");
});
test("the pistol: aimed at someone they go down, those near run, and it is a chase of six", async () => {
  const c = city("pistol"), q = await beside(c), r = await c.play.act({ act: "shoot", pitch: -0.1, yaw: 0 }); assert.ok(r.ok, r.error); assert.equal(r.hit, q.id); assert.ok(c.play.downs.has(q.id)); assert.equal(c.p.offences.at(-1).severity, 6);
  assert.equal((await c.play.act({ act: "shoot" })).ok, false, "not twice in a third of a second"); const s = c.play.snapshot().crime; assert.equal(s.gun.rounds, 14); assert.equal(crimeInUnreal(s).shots[0].by, "you");
});
test("shot by an officer: the wasted screen", async () => { const c = city("pistol"); await c.step(2); await c.rob().officerFired({ name: "Diaz", x: c.play.at.x + 6, z: c.play.at.z }); assert.ok(c.p.died); await c.step(1); assert.equal(c.play.moment.kind, "fatal"); assert.ok(!c.p.inventory.pistol, "and what was on you is gone"); });
test("robbed and run off: they call from where they ran to, and walk back after", async () => {
  const c = city(), q = await beside(c); c.play.reacting.delete(q.id); await c.play.act({ act: "r" }); const first = { x: q.x, z: q.z }; let far = 0, jump = 0, last = null;
  for (let i = 0; i < 140; i += 1) { await c.step(1); const n = c.play.people.find((e) => e.id === q.id); if (!n) break; if (last) jump = Math.max(jump, Math.hypot(n.x - last.x, n.z - last.z)); last = { x: n.x, z: n.z }; far = Math.max(far, Math.hypot(n.x - first.x, n.z - first.z)); }
  assert.ok(far > 5, `ran ${far} m`); assert.ok(jump < 1.2, `never in one jump: ${jump} m`);
});
test("a registered weapon names you: at your door for a grave one, by post when nobody is in", async () => {
  const c = city("pistol"); await c.step(2); (c.w.arms ||= []).push({ serial: "K1", item: "pistol", shop: "x", buyer: c.p.id, name: "Sam", day: 1 }); c.p.pistol = "K1";
  await c.play.act({ act: "shoot", pitch: 1, yaw: 0 }); const o = c.p.offences.at(-1); const r = await c.play.send("police_lost", { offences: [o.id] }); assert.ok(r.named[0].door);
  c.rob().traced(r.named); assert.match(c.said(), /traced to you/); c.rob().knock.from = 0; await c.step(2); assert.ok(c.play.police.chase.on, "at the door");
  const p = await c.play.send("police_lost", { offences: [o.id], post: true }); assert.ok(p.named[0].court);
});
test("Q tapped: the next weapon, then none, whatever else is carried", async () => {
  for (const other of ["crowbar", "hammer", "brick"]) { const c = city(other); c.p.inventory.pistol = 1; c.p.hands = null; await c.step(2); const seen = []; for (let i = 0; i < 4; i += 1) { await c.play.act({ act: "draw" }); seen.push(c.p.hands || null); } assert.ok(seen.includes(null) && seen.includes("pistol"), `${other}: ${seen}`); }
});
test("home with something stolen: R puts it away and it is yours", async () => {
  const c = city(null); c.p.hands = null; await c.step(2); c.p.home = { building: "h", x: c.play.at.x, z: c.play.at.z }; const th = c.w.thingBook().make("headphones", { owner: "npc:x", at: { kind: "held", holder: c.p.account }, t: c.at.ms });
  th.hot = { from: "person:x", owner: "npc:x", at: c.at.ms, value: 100, home: false }; c.p.inventory.headphones = 1; c.p.x = c.play.at.x; c.p.z = c.play.at.z;
  Object.defineProperty(c.play.police, "chase", { value: { on: true }, configurable: true }); assert.notEqual(c.rob().prompt()?.id, "keep", "not with the police after you"); delete c.play.police.chase;
  assert.equal(c.play.snapshot().crime.prompt?.id, "keep"); const r = await c.play.act({ act: "r" }); assert.ok(r.ok, r.error); assert.equal(th.hot.home, true); assert.equal(th.owner, c.p.account);
});
test("a talk ends with the deed, and none starts while you hold a weapon or are after something", async () => {
  const c = city(), q = await beside(c); assert.equal(c.play.crime.busyWith(), true, "a crowbar in the hand"); c.p.hands = null; assert.equal(c.play.crime.busyWith(), false);
  await c.play.act({ act: "throw", charge: 0 }); assert.equal(c.play.crime.busyWith(), true, "just after a deed"); c.at.ms += 9000; assert.equal(c.play.crime.busyWith(), false); void q;
});
test("a till held up: whoever was at it rings once you have gone, and you are told", async () => {
  const c = city(); await c.step(2);
  for (const pl of c.live.roster.places.values()) {
    if (!pl.shops?.length || !pl.door) continue; c.to(pl.door.x + pl.door.nx * 1.2, pl.door.z + pl.door.nz * 1.2); await c.step(1); if (c.play.snapshot().crime.prompt?.id !== "till") continue;
    const r = await c.play.act({ act: "r" }); assert.ok(r.ok, r.error); c.p.hands = null; c.to(c.play.at.x + 40, c.play.at.z + 40); await c.step(220);
    assert.ok(c.sent.some(([w, a]) => w === "report_crime" && a.ok), "somebody got through"); assert.match(c.said() + (c.play.police.chase?.on ? "reported" : ""), /reported|saw that/); return;
  }
  assert.fail("no till");
});

test("a shot that hits nobody is a grade under one that does", () => {
  const w = new CityWorld(R, { now: T0 }); w.submit("me", "join", { name: "Sam" }); const p = w.player("me"); p.inventory.pistol = 1; p.hands = "pistol"; p.rounds = 5;
  assert.equal(w.submit("me", "shoot", {}).offence.severity, 5); assert.equal(w.submit("me", "shoot", { hit: { id: "npc:1", name: "Ann", x: 0, z: 0 } }).offence.severity, 6);
});
test("at a fence there is somebody to sell to: one of the city's own, the same one, and gone when you are", async () => {
  const c = city(), f = c.live.roster.places.values().next().value, d = f.door || f.front; const fences = R.crime.fences.places, had = fences[2]; const [lon, lat] = c.live.F.toLonLat(d.x, d.z);
  fences[2] = { ...had, building: String(f.id), lon, lat, beside_m: 0 };
  try {
    c.to(d.x - d.nx * 4, d.z - d.nz * 4); await c.step(3); const k = c.rob().keeper; assert.ok(k, "somebody there"); assert.ok(c.live.roster.people.has(k.person.id)); assert.ok(c.play.shownPeople.some((q) => q.id === k.person.id && Math.hypot(q.x - d.x, q.z - d.z) < 2));
    assert.equal(c.play.shownPeople.filter((q) => q.id === k.person.id).length, 1, "and nowhere else"); c.to(d.x + 400, d.z); await c.step(2); assert.equal(c.rob().keeper, null);
  } finally { fences[2] = had; }
});
test("a day in court is asked about once, in the pop-up, and never with a weapon in your hand", async () => {
  const c = city(), o = c.w.offence(c.p, "battery", { npc: { id: "n1", name: "Bo" } }); assert.ok(c.w.submit("me", "police_stop", { offences: [o.id], outcome: "arrest" }).court); c.p.hands = "crowbar"; const S = () => c.play.choices.is("law");
  await c.step(25); assert.equal(S(), false, "a crowbar in the hand"); c.p.hands = null; await c.step(25); assert.equal(S(), true);
  await c.play.act({ act: "choose", id: "leave", n: c.play.choices.snapshot().n }); await c.step(200); assert.equal(S(), false, "Later is Later: it stays on the phone (legal.mjs)");
});
test("a chase keeps the clock's time on a busy machine: steps half a second apart are half a second of it", async () => {
  const c = city("pistol"); await c.step(2); c.play.police.wanted({ offence: "o1", crime: "robbery", severity: 5 }, { x: c.play.at.x, z: c.play.at.z }); const S = c.play.police.chase, t0 = S.t, ms0 = c.at.ms; assert.ok(S.on);
  for (let i = 0; i < 20 && S.on && !c.play.police.locked; i += 1) { c.at.ms += 400; await c.step(1); }
  const gone = (c.at.ms - ms0) / 1000; assert.ok(Math.abs(S.t - t0 - gone) < 0.7, `${(S.t - t0).toFixed(1)} s of chase in ${gone.toFixed(1)} s`);
});
test("the till is held up from inside: not through the door, nor from the street", async () => {
  const c = city(); await c.step(2); let n = 0;
  for (const pl of c.live.roster.places.values()) {
    if (!pl.shops?.length || !pl.door || n > 3) continue; const D = pl.door; c.to(D.x + D.nx * 1.2, D.z + D.nz * 1.2); await c.step(1); if (c.play.snapshot().crime.prompt?.id !== "till") continue; n += 1;
    for (const off of [-0.5, -1.1, -2.5, 0.2]) { c.to(D.x + D.nx * off, D.z + D.nz * off); await c.step(1); assert.notEqual(c.play.snapshot().crime.prompt?.id, "till", `${off} m in`); }
  }
  assert.ok(n > 0);
});
//: Every word a player can be shown, out of what Unreal is sent.
const shown = (s) => [...(s.notes || []).map((n) => n.text), s.line?.name, s.line?.text, s.caption?.name, s.caption?.text, s.moment?.title, ...(s.moment?.lines || []), ...(s.hints || []).map((h) => h.word), s.crime?.prompt?.word, s.crime?.prompt?.needs, s.crime?.bar?.marks?.words, s.mail?.text].filter((t) => typeof t === "string" && t);
test("in a chase no id is ever on the screen, nor what an officer thinks of you, filming or not", async () => {
  const was = process.env.KERBSIDE_SENSES_SHOW; try {
    for (const filming of ["", "1"]) {
      if (filming) process.env.KERBSIDE_SENSES_SHOW = filming; else delete process.env.KERBSIDE_SENSES_SHOW;
      const c = city(), all = new Set(), see = () => { for (const t of shown(c.play.snapshot())) all.add(t); }; await beside(c); const at = { ...c.play.at };
      await c.play.act({ act: "r" }); c.play.police.wanted({ offence: "o1", crime: "robbery", severity: 5 }, { x: at.x, z: at.z }); await c.play.act({ act: "hear", kind: "glass" });
      for (let k = 0; k < 900 && !c.play.police.locked; k += 1) { await c.step(1); see(); } see();
      assert.ok(all.size >= 3, [...all].join(" | ")); assert.ok(c.play.police.minds().length > 0, "they are thinking");
      for (const t of all) { assert.doesNotMatch(t, /\b(npc|veh|patrol|officer|person|player|off|bus|parked|visitor|commuter)[:|]/i, t); assert.doesNotMatch(t, /[a-z]_[a-z]|undefined|NaN|\[object/, t); assert.doesNotMatch(t, /\b(curious|suspicious|suspicion|certain|calm)\b/i, t); }
    }
  } finally { if (was === undefined) delete process.env.KERBSIDE_SENSES_SHOW; else process.env.KERBSIDE_SENSES_SHOW = was; }
});

test("caught at a run: held where you really stopped, down by the one captured fall, and lying there till the arrested shot is dark", async () => {
  const c = city("crowbar"); await c.step(2); const P = c.play, you = c.live.player; you.said = true; c.p.hands = null; P.police.wanted({ offence: "o1", crime: "robbery", severity: 5 }, { x: P.at.x, z: P.at.z, driving: false }); await c.step(5);
  for (let k = 0; k < 1500 && !P.hold; k += 1) { const u = P.police.units().find((q) => q.siren); if (k % 40 === 0 && u && !P.police.units().some((q) => q.officer)) c.to(u.x + 4, u.z); await c.step(1); } assert.equal(P.hold, "arrest", "held");
  // (Unreal is a moment ahead: you came to a stop three metres on.)
  const on = { x: you.x + 3, z: you.z }; Object.assign(you, on); await c.step(4);
  const s = P.snapshot().you; assert.ok(s.place.still, "told to stop where you are"); assert.ok(Math.hypot(P.at.x - on.x, P.at.z - on.z) < 0.1, "and the city takes that for the place"); assert.equal(s.pose, "Fall");
  const poses = new Set(); let dark = 0; for (let k = 0; k < 80 && P.hold; k += 1) { await c.step(1); await new Promise((r) => setTimeout(r, 30)); const q = P.snapshot(); if (!P.hold) break; poses.add(q.you.pose); if (q.moment) dark += 1; }
  assert.deepEqual([...poses], ["Fall"], "nobody gets up while held"); assert.ok(dark > 5, "under the arrested card as well");
});
