// Several cars after you, and how it ends (docs/city/police.mjs with chase.mjs createChase).
import assert from "node:assert/strict";
import test from "node:test";

import { caughtStep, createChase, runPace } from "../docs/city/chase.mjs";
import { createPolice } from "../docs/city/police.mjs";
import { THREE } from "../server/live/boxes.mjs";
import { loadCity } from "../server/city/http.mjs";

const { R } = loadCity();
//: Streets every 100 m both ways, 1.6 km across.
const W = 17, id = (i, j) => i * W + j, nodes = [], edges = [], clampI = (v) => Math.max(0, Math.min(W - 1, Math.round(v / 100) + 8));
for (let i = 0; i < W; i += 1) for (let j = 0; j < W; j += 1) { nodes.push({ x: (i - 8) * 100, z: (j - 8) * 100, drive: true, walk: true }); edges.push([[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => [i + a, j + b]).filter(([a, b]) => a >= 0 && b >= 0 && a < W && b < W).map(([a, b]) => ({ to: id(a, b), length: 100, drive: true, walk: true }))); }
const streets = { nodes, edges, nearest: (x, z) => id(clampI(x), clampI(z)), route: (m, n) => { const a = nodes[m], b = nodes[n]; return m === n ? null : { a, b, mid: { x: b.x, z: a.z }, length: Math.abs(b.x - a.x) + Math.abs(b.z - a.z) }; } };
const alongRoute = (r, d) => {
  const first = Math.abs(r.b.x - r.a.x);
  if (d < first) { const s = Math.sign(r.b.x - r.a.x); return { x: r.a.x + s * d, z: r.a.z, yaw: -s * Math.PI / 2 }; }
  const s = Math.sign(r.b.z - r.a.z) || 1; return { x: r.b.x, z: r.a.z + s * Math.min(d - first, Math.abs(r.b.z - r.a.z)), yaw: s < 0 ? 0 : Math.PI };
};

function city({ blocked = () => false, armed = () => false, pace = () => 0, severity = 5, extra = {}, beat = () => [], patrols = [{ id: "p1", x: 300, z: 300, yaw: 0 }, { id: "p2", x: -400, z: 200, yaw: 0 }] } = {}) {
  const you = { x: 6, z: 4, yaw: 0 }, said = [], sent = [], cuts = [], shots = [], car = { active: false, speed: 0 };
  const police = createPolice({ THREE, R, group: new THREE.Group(), notify: (t) => said.push(t), send: async (what) => { sent.push(what); return { ok: true, fines: [], named: [], dispatch: what === "report_crime" }; }, me: () => you, car, fmt: String, speedLimitAt: () => 11,
    streets: () => streets, alongRoute, lane: () => 0, patrolCars: () => patrols, stationAt: () => ({ x: 0, z: 500 }), arrestCut: (b, home, done) => { cuts.push(b); done(); }, exitCar() {}, entering: () => false,
    placeAvatar: (x, y, z) => { you.x = x; you.z = z; }, avatarVisible() {}, faceYaw() {}, hasMove: () => false, playMove: () => null, stopMove() {}, sightBlocked: blocked, incident() {}, wallNear: () => null, kerbNear: () => null, groundAt: () => 0, homeAt: () => ({ x: 900, z: 900, yaw: 0, label: "home" }),
    chase: createChase(R), armed, pace, beat, ...extra, fired: (u) => shots.push(u.officer ? u.id : "a car") });
  const calm = { courage: 0.9, anger: 0.1, empathy: 0.9, lawful: 1 };
  const step = async (seconds, each = () => {}, until = () => false) => { for (let t = 0; t < seconds; t += 0.1) { each(t); police.frame(0.1); await null; if (until()) return t; } return null; };
  const report = async () => {
    police.crime({ id: "o1", crime: severity >= 5 ? "robbery" : "battery", severity }, { x: you.x, z: you.z }, { victim: { id: "v", name: "Ana", phone: true } });
    for (let k = 0; k < 900 && !police.vehicles().length; k += 1) { for (let w = 0; w < 9; w += 1) police.personFrame(`w${w}`, { x: you.x + 5, z: you.z + w, yaw: Math.PI / 2, person: { name: "Ana" } }, calm, 0.1, false, true); police.frame(0.1); await null; }
  };
  return { you, said, sent, cuts, shots, car, police, step, report };
}

test("reported: you are told, and as many cars as it is grave set off, each with its part", async () => {
  const c = city(); await c.report();
  assert.ok(c.said.includes("You have been reported to the police.")); assert.equal(c.police.vehicles().length, 2, "two at first");
  let four = null; await c.step(60, (t) => { if (four === null && c.police.vehicles().length === 4) four = t; }, () => c.cuts.length > 0); assert.ok(four > 5, `the rest after them: ${four}`); assert.equal(new Set(c.police.vehicles().map((v) => v.id)).size, c.police.vehicles().length);
});
test("they come, and stood still or swaying about you have not given up: they take hold, three seconds, the cut at the cuffs", async () => {
  const c = city(); await c.report(); let held = null; const at = await c.step(200, (t) => { if (!c.police.locked) c.you.x += Math.sin(t * 3) * 0.04; else held ??= t; }, () => c.cuts.length > 0);
  assert.ok(at !== null, c.said.join(" | ")); assert.ok(c.said.includes("They have seen you.")); assert.ok(at - held > 2.8, `${at - held}`); assert.ok(!c.said.some((s) => s.includes("Hands where I can see them"))); assert.equal(c.shots.length, 0); assert.equal(c.police.chase.on, false);
});
test("your hands up is giving up, at once", async () => {
  const c = city(); await c.report(); await c.step(200, () => {}, () => c.police.units().some((u) => u.officer)); assert.equal(c.police.surrender(), true); await c.step(60, () => {}, () => c.cuts.length > 0); assert.equal(c.cuts.length, 1);
});
test("running, they catch you up and hold you down three seconds: the arrested shot", async () => {
  const c = city({ pace: () => 3 }); await c.report(); let held = null; const at = await c.step(240, (t) => { if (!held) c.you.z -= 0.2; if (held === null && c.police.locked) held = t; }, () => c.cuts.length > 0);
  assert.ok(at !== null && held !== null, c.said.join(" | ")); assert.ok(at - held > 2.8 && at - held < 4, `${at - held}`); assert.equal(c.shots.length, 0);
});
test("armed and it was grave: told to drop it, two seconds, then they fire", async () => {
  const c = city({ armed: () => true, pace: () => 3 }); await c.report(); let told = null; const at = await c.step(240, (t) => { if (told === null && c.said.some((s) => s.includes("Drop it!"))) told = t; }, () => c.shots.length > 0);
  assert.notEqual(c.shots[0], "a car"); const say = (w) => c.said.findIndex((q) => q.includes(w)); assert.ok(say("Put it down!") >= 0 && say("Put it down!") < say("Drop it!"), "called to first");
  assert.ok(at !== null && told !== null, c.said.join(" | ")); assert.ok(at - told > 1.8 && at - told < 2.4, `${at - told}`); assert.equal(c.cuts.length, 0);
});
test("never found: you got away, they leave, and what they know goes by post", async () => {
  let hidden = false; const c = city({ blocked: () => hidden }); await c.report(); hidden = true; const at = await c.step(400, () => {}, () => c.said.includes("You got away."));
  assert.ok(at !== null && at > 300 && at < 400, `as long as it was grave: ${at}`); assert.ok(c.sent.includes("police_lost")); await c.step(90); assert.equal(c.police.vehicles().length, 0, "they went");
});
test("as many cars as docs/171 says for how grave it was, and never one more", async () => {
  for (const [severity, cars] of [[1, 0], [2, 0], [3, 2], [4, 3], [5, 4], [6, 6]]) {
    const c = city({ blocked: () => true }); c.police.wanted({ offence: "o1", crime: "robbery", severity }, { x: 6, z: 4 }); let most = c.police.vehicles().length;
    await c.step(170, () => { most = Math.max(most, c.police.vehicles().length); }); assert.equal(most, cars, `gravity ${severity}`);
  }
});
test("run off with a witness's phone out, and they still get through; knocked down, they do not", async () => {
  for (const down of [false, true]) {
    const c = city(); c.police.crime({ id: "o1", crime: "robbery", severity: 5 }, { x: 6, z: 4 }, {}); const seen = (d) => { for (let w = 0; w < 9; w += 1) c.police.personFrame(`w${w}`, { x: 14, z: 4 + w, yaw: Math.PI / 2, person: { name: "Ana" } }, { courage: 0.9, anger: 0.1, empathy: 0.9, lawful: 1 }, 0.1, d, true); };
    for (let k = 0; k < 200 && !c.said.some((s) => s.includes("phone out")); k += 1) { seen(false); c.police.frame(0.1); await null; } assert.ok(c.said.some((s) => s.includes("phone out")), c.said.join(" | "));
    if (down) seen(true); c.you.x = 900; await new Promise((r) => setTimeout(r, 1600)); await c.step(40); assert.equal(c.said.includes("You have been reported to the police."), !down);
  }
});
test("an officer on their beat who sees it says so, and the cars come", async () => {
  const c = city({ beat: () => [{ id: "npc:9", x: 9, z: 4, yaw: Math.PI / 2, name: "Diaz", foot: true }] }); c.police.crime({ id: "o1", crime: "robbery", severity: 5 }, { x: 6, z: 4 }, {});
  await new Promise((r) => setTimeout(r, 2700)); await c.step(1); assert.ok(c.said.includes("Officer Diaz saw that."), c.said.join(" | ")); assert.equal(c.police.vehicles().length, 2);
});
test("two patrols called from the same street set off from where they are, one behind the other, never in one place; every car its own", async () => {
  let hid = false; const c = city({ patrols: [{ id: "p1", x: 300, z: 324, yaw: 0 }, { id: "p2", x: 300, z: 331, yaw: 0 }], blocked: () => hid }); await c.report(); hid = true; const first = c.police.vehicles().map((v) => ({ id: v.id, x: v.x, z: v.z })); assert.equal(first.length, 2);
  let least = Infinity; const ids = new Set(); await c.step(70, () => { const v = c.police.vehicles(); for (const q of v) ids.add(q.id); assert.equal(new Set(v.map((q) => q.id)).size, v.length); for (let i = 0; i < v.length; i += 1) for (let j = i + 1; j < v.length; j += 1) if ((v[i].speed || 0) > 1 && (v[j].speed || 0) > 1 && Math.cos(v[i].yaw - v[j].yaw) > 0.9) least = Math.min(least, Math.hypot(v[i].x - v[j].x, v[i].z - v[j].z)); });
  assert.equal(ids.size, 4, [...ids].join(" ")); assert.ok(least > 3.5, `${least} m apart`);
});
test("an officer is a little slower than you over distance, however fast you really get along", () => {
  const C = R.law.chase; assert.ok(runPace(R, 10) < 5.36); assert.ok(runPace(R, 1) > runPace(R, 10)); assert.ok(runPace(R, 10, 4.4) < 4.4 && runPace(R, 10, 4.4) > 3.5, "held up, they are too"); assert.ok(runPace(R, 10, 1) >= C.run_ms * C.your_least - 1e-9, "but never a stroll"); assert.equal(runPace(R, 10, 9), C.run_ms);
});
test("an officer on you holds you, in the first minute as in the last", () => {
  const long = (pace) => { const w = {}; for (let t = 0; t < 8; t += 0.1) if (caughtStep(R, w, 0.1, { gap_m: 0.5, pace }) === "held") return t; return null; }; assert.ok(long(0) < 0.7 && long(5.36) < 1.2 && long(5.36) > long(0));
});

test("no officer knows your place unless somebody sees or hears you: gone behind a wall, where you really are changes nothing they do", async () => {
  const play = async (then, heard = false) => {
    // (Vans down both kerbs, told of by the ninety metres round what is asked about, as the game tells of them: told of round you, they gave you away.)
    let hidden = false; const asked = [], doorways = Array.from({ length: 60 }, (_, k) => ({ x: 12, z: 38 - k * 9 })), vans = Array.from({ length: 240 }, (_, k) => ({ x: k % 2 ? 3 : 9, z: 40 - Math.floor(k / 2) * 5, yaw: 0, width: 2, length: 5 })), c = city({ blocked: () => hidden, extra: { tall: (at) => (hidden ? vans.filter((v) => Math.hypot(v.x - at.x, v.z - at.z) < 90) : []), doors: (x, z) => { asked.push([Math.round(x), Math.round(z)]); return doorways.filter((d) => Math.hypot(d.x - x, d.z - z) < 90); } } }); await c.report(); await c.step(120, () => { if (c.police.chase.found) c.you.z -= 0.3; }, () => c.police.units().some((u) => u.officer)); assert.ok(c.said.includes("They have seen you."));
    // (Gone from there before the moment he sees he has lost you: that is when he thinks where you may be hiding.)
    hidden = true; await c.step(0.55); const way = [], at = { ...c.you }; assert.ok(c.police.minds().some((m) => m.sees)); then(c.you, at); await c.step(110, () => { if (heard) c.you.x += 0.3 * Math.sign(heard); way.push(JSON.stringify([c.police.vehicles().map((v) => [v.id, Math.round(v.x * 10), Math.round(v.z * 10)]), c.police.people().map((o) => [o.id, Math.round(o.x * 10), Math.round(o.z * 10)]), c.police.chase.net, [...(c.police.chase.shares || [])], c.police.chase.area, asked])); }); return { way, sees: c.police.minds().some((m) => m.sees), c };
  };
  const a = await play(() => {}), b = await play((you, at) => { you.x = at.x + 380; you.z = at.z - 260; }), d = await play((you, at) => { you.x = at.x - 500; you.z = at.z + 300; });
  assert.ok(!a.sees && !b.sees && !d.sees); assert.deepEqual(b.way, a.way); assert.deepEqual(d.way, a.way); assert.ok(new Set(a.way).size > 100, "and they do look: not stood still");
  const did = new Set(a.way.flatMap((w) => JSON.parse(w)[3].map(([, q]) => q.do))); for (const k of ["last place", "sweep", "exit", "head off"]) assert.ok(did.has(k), `${k}: ${[...did]}`);
  assert.ok(JSON.parse(a.way.at(-1))[5].length > 0, "somebody looked for somewhere to hide");
});
test("what one of them sees is on the radio a moment later, and is only what he saw", async () => {
  let hidden = false; const c = city({ blocked: () => hidden }); await c.report(); hidden = true; await c.step(8); assert.equal(c.police.chase.net, undefined, "nobody has seen anything"); hidden = false; const seen = await c.step(120, () => {}, () => c.police.minds().some((m) => m.sees)), at = { ...c.you }; assert.ok(seen !== null); assert.ok(!c.police.chase.net); hidden = true; c.you.x += 300;
  const told = await c.step(20, () => {}, () => Boolean(c.police.chase.net)); assert.ok(told > 1.5 && told < 4, `${told}`); assert.ok(Math.hypot(c.police.chase.net.x - at.x, c.police.chase.net.z - at.z) < 2, "where you were, not where you are");
});
test("on their beat: walked past, nothing; reported, one who sees you calls it in and is after you himself", async () => {
  const cop = { id: "b1", x: 6, z: -12, yaw: Math.PI, name: "Ana Park", foot: true }, c = city({ beat: () => [cop] }); await c.step(30, () => { c.you.x = 8 - 0.13; }); assert.equal(c.police.minds()[0].level, "calm"); assert.equal(c.police.chase.on, false);
  await c.report(); const at = await c.step(12, () => {}, () => c.police.units().some((u) => u.id === "b1")); assert.ok(at !== null, JSON.stringify(c.police.minds())); assert.ok(c.police.hidden("b1")); const o = c.police.people().find((q) => q.id === "officer:b1"); assert.ok(o);
});

test("a patrol car on its round, nobody reported: walked past, nothing; something loud, and it drives over, the officer gets out, looks about, and it goes on", async () => {
  const noises = [], car = { id: "p1", x: 100, z: 0, yaw: Math.PI / 2, speed: 8 }, c = city({ patrols: [car], extra: { noises: () => noises.splice(0) } }); c.you.x = 6; c.you.z = 4;
  await c.step(20, (t) => { c.you.x = 90 + t; }); assert.equal(c.police.units().length, 0, "you walked by it"); c.you.x = 6; await c.step(2);
  noises.push({ kind: "shot", x: 30, z: 0, n: "a" }); await c.step(1); assert.equal(c.police.units().length, 1); assert.equal(c.police.units()[0].siren, false); const x0 = c.police.units()[0].x; let out = false, looked = false, came = 0; await c.step(90, () => { came = Math.max(came, x0 - (c.police.units()[0]?.x ?? x0)); for (const o of c.police.people()) { out = true; looked ||= o.gesture?.kind === "look"; } }); assert.ok(came > 8, `drove over: ${came}`); assert.ok(out && looked, "out, and looks about"); assert.equal(c.police.chase.on, false); assert.ok(c.police.units().every((u) => u.phase === "leaving")); assert.equal(c.cuts.length, 0);
});

test("in your car, stopped with them by you: it is over, sooner shut in by two; and a plate one of them read is known to every car, in that car only", async () => {
  const c = city(); Object.assign(c.car, { active: true, x: 6, z: 4, yaw: 0, speed: 8, plate: "8ABC123" }); await c.report();
  // (Driven slowly along with them behind: the plate is read, and said once.)
  const read = await c.step(120, () => { if (c.police.chase.found) c.car.z -= 0.6; Object.assign(c.you, { x: c.car.x, z: c.car.z }); }, () => Boolean(c.police.chase.plate)); assert.ok(read !== null, c.said.join(" | ")); assert.equal(c.police.chase.plate, "8ABC123"); assert.equal(c.said.filter((s) => s.includes("read your plate")).length, 1);
  // (Held up in the street.)
  c.car.speed = 0; const t = await c.step(60, () => {}, () => c.police.units().some((u) => u.phase === "stop")); assert.ok(t !== null, `stopped where you stood: ${c.said.join(" | ")}`);
});

test("driving, with one of them on your tail: the next goes past you and slows in front, and you are shut in; no two of them in one place", async () => {
  const c = city(), way = { x: 0, z: -1 }; Object.assign(c.car, { active: true, x: 0, z: 4, yaw: 0, speed: 12, plate: "8ABC123" }); const at = () => Object.assign(c.you, { x: c.car.x, z: c.car.z }); at(); await c.report();
  // (Round and round four blocks, braking for whatever stands or slows in front.)
  let past = false, together = 0; const corners = [[0, -300], [300, -300], [300, 300], [0, 300]]; let k = 0;
  const end = await c.step(400, () => {
    const [x, z] = corners[k], dx = x - c.car.x, dz = z - c.car.z, L = Math.hypot(dx, dz), f = { x: dx / (L || 1), z: dz / (L || 1) }, V = c.police.vehicles().map((v) => ({ v, on: (v.x - c.car.x) * f.x + (v.z - c.car.z) * f.z, by: Math.abs(-(v.x - c.car.x) * f.z + (v.z - c.car.z) * f.x) }));
    const ahead = V.filter((q) => q.on > 0.5 && q.by < 2.2).sort((a, b) => a.on - b.on)[0], want = ahead && ahead.on < 8 + c.car.speed ? Math.max(0, (ahead.on - 6.5) * 0.8) : 12; c.car.speed += Math.max(-0.8, Math.min(0.4, want - c.car.speed)); if (c.car.speed < 0.05) c.car.speed = 0;
    const st = c.car.speed * 0.1; if (L < 2) k = (k + 1) % 4; else { c.car.x += f.x * st; c.car.z += f.z * st; c.car.yaw = Math.atan2(-f.x, -f.z); } at();
    if (c.police.chase.found) for (const a of V) for (const b of V) if (a !== b && a.v.id < b.v.id && Math.abs(a.on) < 40 && Math.abs(b.on) < 40 && Math.hypot(a.v.x - b.v.x, a.v.z - b.v.z) < 2) together += 0.1;
    if (c.police.chase.found) for (const q of V) { if (q.on > 6 && q.on < 14 && q.by < 1.5 && V.some((o) => o !== q && o.on < -5 && o.on > -14)) past = true; }
  }, () => c.police.units().some((u) => u.phase === "stop"));
  assert.ok(end !== null, `stopped: ${c.said.join(" | ")}`); assert.ok(past, "one in front with one behind"); assert.ok(together < 1, `two in one place for ${together.toFixed(1)} s`);
});
