// npc-mind.mjs: what the people near you need, see, decide, remember and tell each other; their
// conversations as turns (talking, listening, silent); households walking two abreast.
import test from "node:test";
import assert from "node:assert/strict";
import { BOND, MIND, chatState, createMinds, decide, formation, needsOf, remember, sees, tell, turnsOf, worth } from "../docs/city/npc-mind.mjs";

test("needs: pressed on the way to work, easy on the way home; company wanted after a quiet while", () => {
  const work = needsOf({ activity: "to work", minute: 480 }), home = needsOf({ activity: "to home", minute: 1080 });
  assert.ok(work.hurry > 0.8 && home.hurry < 0.35);
  assert.ok(needsOf({ quiet_s: 1200 }).social > needsOf({ quiet_s: 0 }).social);
  assert.ok(needsOf({ age: 78, walked_s: 900 }).rest > needsOf({ age: 30, walked_s: 60 }).rest);
  assert.ok(needsOf({ minute: 740 }).hunger > needsOf({ minute: 760 }).hunger, "lunch eaten");
});

test("deciding: friends with time stop; one pressed only says hello; strangers pass", () => {
  const easy = needsOf({ activity: "to home", quiet_s: 900, temper: { civic: 0.7 } }), pressed = needsOf({ activity: "to work", minute: 500 });
  assert.equal(decide(BOND.friend, easy, easy), "chat");
  assert.equal(decide(BOND.friend, easy, pressed), "greet");
  assert.equal(decide(0, easy, easy), null);
  assert.equal(decide(BOND.regular, pressed, pressed), null);
});

test("a conversation is turns: one talks, the other listens, a silence between; the same every time", () => {
  const T = turnsOf(["a", "b"], "seed", 40);
  assert.ok(T.length >= 5);
  assert.deepEqual(T, turnsOf(["a", "b"], "seed", 40));
  for (let k = 1; k < T.length; k += 1) assert.ok(T[k].t0 > T[k - 1].t1, "a pause between turns");
  // Mostly taking turns.
  const swaps = T.slice(1).filter((q, k) => q.who !== T[k].who).length;
  assert.ok(swaps >= (T.length - 1) * 0.6);
  const chat = { ids: ["a", "b"], turns: T };
  const s = chatState(chat, (T[0].t0 + T[0].t1) / 2);
  assert.equal(s.state[T[0].who], "talking");
  assert.equal(s.state[T[0].who === "a" ? "b" : "a"], "listening");
  assert.deepEqual(Object.values(chatState(chat, (T[0].t1 + T[1].t0) / 2).state), ["silent", "silent"]);
  // A household walking: quieter, longer silences.
  const W = turnsOf(["a", "b", "c"], "w", 120, { walking: true });
  const talk = W.reduce((s2, q) => s2 + (q.t1 - q.t0), 0);
  assert.ok(talk < 120 * 0.75, `${talk} s of talk in 120`);
});

test("news: remembered once, told to who does not know it, fainter with each telling", () => {
  const t = 1_000_000_000;
  const ana = { id: "ana", mem: [] }, ben = { id: "ben", mem: [] }, cy = { id: "cy", mem: [] };
  assert.ok(remember(ana, { id: "inc:crash:1", kind: "crash", x: 0, z: 0, t }));
  assert.ok(!remember(ana, { id: "inc:crash:1", kind: "crash", x: 0, z: 0, t }), "the same crash once");
  remember(ana, { id: "met:x", kind: "met", about: "ben", t });
  // Ana tells Ben the crash (not his own meeting with her); Ben tells Cy; Cy cannot tell Ana.
  assert.equal(tell(ana, ben, t + 1000).id, "inc:crash:1");
  assert.equal(ben.mem[0].from, "ana"); assert.equal(ben.mem[0].hops, 1);
  assert.equal(tell(ben, cy, t + 2000).id, "inc:crash:1");
  assert.equal(cy.mem[0].hops, 2);
  assert.equal(tell(cy, ana, t + 3000), null);
  assert.ok(worth(cy.mem[0], t) < worth(ben.mem[0], t) && worth(ben.mem[0], t) < worth(ana.mem[0], t));
  assert.ok(worth(ana.mem[0], t + MIND.news_h * 3_600_000) === 0, "old news");
});

test("seeing: in front, near enough, not through a wall; walking two abreast, the rest behind", () => {
  const a = { x: 0, z: 0, yaw: 0 };   // facing -z
  assert.ok(sees(a, 0, -10));
  assert.ok(!sees(a, 0, 10), "behind them");
  assert.ok(!sees(a, 0, -40), "too far");
  assert.ok(!sees(a, 0, -10, (x, z) => z < -4 && z > -6), "a wall between");
  const two = [formation(2, 0), formation(2, 1)];
  assert.ok(Math.abs(two[0].side - two[1].side - -MIND.abreast_m) < 1e-9 && two[0].back === two[1].back);
  const three = [0, 1, 2].map((k) => formation(3, k));
  assert.ok(three[2].back > three[0].back && three[2].side === 0);
});

test("two friends coming along the street stop for a word, take turns, pass on what they saw, and go on", () => {
  let now = 10_000, t = 5e9;
  const P = (id, name) => ({ id, name, age: 40 });
  const ana = P("ana", "Ana"), ben = P("ben", "Ben"), cy = P("cy", "Cy");
  const ties = { "ana|ben": "friend", "ben|ana": "friend" };
  const M = createMinds({ tieOf: (p, q) => ties[`${p.id}|${q.id}`] || null, householdOf: () => null, temperOf: () => ({ civic: 0.8, temper: 0.3, patience: 0.7 }),
    gameNow: () => t, minuteOf: () => 1000 });
  const ent = (p, x, z, yaw) => ({ id: p.id, person: p, x, z, yaw, moving: true, activity: "to home" });
  // Ana saw a crash a while ago.
  M.think([ent(ana, 0, 10, 0)], { x: 0, z: 0 }, now, [{ kind: "crash", x: 2, z: 0, t0: 1 }]);
  assert.equal(M.mindOf("ana").mem[0].kind, "crash");
  // Coming toward each other (Ana north-going, Ben south-going); Cy, a stranger, behind Ben.
  let stopped = null;
  for (let k = 0; k < 40 && !stopped; k += 1) {
    now += 300;
    const a = ent(ana, 0, 10 - k * 0.4, 0), b = ent(ben, 0.6, -6 + k * 0.4, Math.PI), c = ent(cy, 0.6, -8 + k * 0.4, Math.PI);
    M.think([a, b, c], { x: 0, z: 0 }, now);
    const ra = M.apply(a, now), rb = M.apply(b, now), rc = M.apply(c, now);
    if (ra?.hold && rb?.hold) stopped = { a, b };
    assert.ok(!rc?.hold, "a stranger walks on");
  }
  assert.ok(stopped, "they stopped");
  const { a, b } = stopped;
  const gap = Math.hypot(a.x - b.x, a.z - b.z);
  assert.ok(gap > 0.8 && gap < 1.6, `stood ${gap} m apart`);
  // Facing each other.
  assert.ok(-Math.sin(a.yaw) * (b.x - a.x) + -Math.cos(a.yaw) * (b.z - a.z) > 0.6 * gap);
  // Through the chat: one talks while the other listens (never both), and the news goes across.
  const R = M.report().chats[0];
  let both = 0, talked = new Set();
  const end = now + 80_000;
  while (now < end && M.report().chats.length) {
    now += 250;
    const ea = ent(ana, a.x, a.z, 0), eb = ent(ben, b.x, b.z, Math.PI);
    M.think([ea, eb], { x: 0, z: 0 }, now);
    M.apply(ea, now); M.apply(eb, now);
    if (ea.mind === "talking") talked.add("ana");
    if (eb.mind === "talking") talked.add("ben");
    if (ea.mind === "talking" && eb.mind === "talking") both += 1;
  }
  assert.ok(R.turns >= 2);
  assert.equal(both, 0);
  assert.equal(talked.size, 2);
  assert.ok(M.mindOf("ben").mem.some((q) => q.kind === "crash" && q.from === "ana"), "Ben heard of the crash from Ana");
  assert.equal(M.report().chats.length, 0, "and they went on");
  // Not stopped again straight away.
  now += 1000;
  const ea = ent(ana, 0, 0, 0), eb = ent(ben, 0.5, 0, Math.PI);
  M.think([ea, eb], { x: 0, z: 0 }, now);
  assert.ok(!M.apply(ea, now)?.hold);
});

test("a household walking together goes two abreast, not one on top of the other", () => {
  let now = 1000;
  const fam = ["m", "d", "k"].map((id) => ({ id, name: id, age: id === "k" ? 8 : 40 }));
  const M = createMinds({ tieOf: () => "family", householdOf: () => "h1", gameNow: () => 1e9 });
  const ents = () => fam.map((p) => ({ id: p.id, person: p, x: 5, z: 5, yaw: 0, moving: true, activity: "to event" }));
  M.think(ents(), { x: 0, z: 0 }, now);
  const placed = ents();
  for (const e of placed) M.apply(e, now);
  for (let i = 0; i < 3; i += 1) for (let j = i + 1; j < 3; j += 1) assert.ok(Math.hypot(placed[i].x - placed[j].x, placed[i].z - placed[j].z) > 0.6, "apart");
  assert.equal(M.report().groups.length, 1);
  // Mostly quiet, now and then a word; never two talking at once.
  let talk = 0, both = 0;
  for (let k = 0; k < 400; k += 1) {
    now += 250;
    const es = ents();
    M.think(es, { x: 0, z: 0 }, now);
    for (const e of es) M.apply(e, now);
    const n = es.filter((e) => e.talking).length;
    if (n) talk += 1;
    if (n > 1) both += 1;
  }
  assert.ok(talk > 20 && talk < 330, `${talk} of 400`);
  assert.equal(both, 0);
});
