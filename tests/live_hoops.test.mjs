// Basketball for Unreal (server/live/hoops*.mjs, docs/181): the page's game told as posed bodies over a socket. What
// Unreal does with a packet (KerbsideHoops.cpp) is done again here, and must put every joint where the game has it.
import assert from "node:assert/strict";
import { createSocket } from "node:dgram";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { J, NJ, PARENT, readMotion } from "../docs/city/hoops/motion.mjs";
import { TIPS } from "../docs/city/hoops/game.mjs";
import { viewIn } from "../docs/city/hoops/view.mjs";
import { ASK_BYTES, HoopsHost, HostBody, SAY, facing, keepOff, readAsk } from "../server/live/hoops-host.mjs";
import { LiveHoops, courtsOf } from "../server/live/hoops.mjs";
import { yawToUe } from "../server/live/serve.mjs";

const at = new URL("../docs/city/models/hoops/", import.meta.url), bin = readFileSync(new URL("motion.bin", at));
const M = readMotion(JSON.parse(readFileSync(new URL("motion.json", at), "utf8")), bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length));
const mul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const rot = (q, v) => { const [x, y, z] = mul(mul(q, [...v, 0]), [-q[0], -q[1], -q[2], q[3]]); return [x, y, z]; };
const about = (ax, a) => { const s = Math.sin(a / 2); return [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(a / 2)]; };
//: A body as Unreal has one: the captures' skeleton with its arms hung, stood some way round, each bone with a turn of its own.
function made(name, { turn = 0, female = false, size = 1 } = {}) {
  const names = Object.keys(J), P = [], Q = [], up = [0, 0, 1], T = about(up, turn), out = [];
  for (let j = 0; j < NJ; j += 1) {
    const o = M.offsets[j], n = names[j], arm = /Arm|Hand/.test(n), side = n.startsWith("Left") ? 1 : -1, parentArm = PARENT[j] >= 0 && /Arm$/.test(names[PARENT[j]]);
    const hang = about([0, 1, 0], side * 0.8), v = [o[0] * 100 * size, o[2] * 100 * size, o[1] * 100 * size], w = parentArm ? rot(hang, v) : v;
    P[j] = j ? rot(T, w).map((c, i) => c + P[PARENT[j]][i]) : [0, 0, (Math.abs(M.offsets[1][1]) + Math.abs(M.offsets[2][1]) + Math.abs(M.offsets[3][1]) + 0.11) * 100 * size];
    Q[j] = mul(T, mul(arm ? hang : [0, 0, 0, 1], about([0.6, 0, 0.8], 0.3 + j * 0.2))); out.push({ name: `mixamorig:${n}`, parent: PARENT[j], q: Q[j], p: P[j] });
  }
  return { name, female, sole: 0, ways: 4, shoes: 5, bones: out };
}
const COURT = { id: "court:test", x: 40, z: -25, a: 0.7, l: 24, w: 13, s: "basketball", homes: 3000 };
function host(crowd = 6, courts = [COURT]) { const h = new HoopsHost({ M, courts }); h.clock = { hour: 17, day: 3, weekend: false, date: Date.UTC(2026, 6, 15, 12), crowd }; h.body(made("a", { turn: 0.5 })); h.body(made("b", { turn: -2 })); h.body(made("c", { female: true })); h.body(made("you", { turn: 1.2 })); return h; }
let SEQ = 0;
function ask(o = {}) {
  const b = Buffer.alloc(ASK_BYTES); b.writeUInt32LE(SAY.hello, 0); b.writeUInt32LE((SEQ += 1), 4); b.writeFloatLE(o.dt ?? 1 / 60, 8); b.writeDoubleLE((o.x ?? 0) * 100, 12); b.writeDoubleLE((o.z ?? 0) * 100, 20); b.writeFloatLE(o.yaw ?? 0, 32); b.writeFloatLE(o.view ?? 0, 36); b.writeFloatLE(o.fwd ?? 0, 40); b.writeFloatLE(o.side ?? 0, 44);
  b.writeInt16LE(o.want ?? -1, 48); b.writeUInt8((o.sprint ? 1 : 0) | (o.shoot ? 2 : 0) | (o.free === false ? 0 : 4) | (o.leave ? 8 : 0), 50); b.writeUInt8(o.pass ?? 0, 51); b.writeUInt8(o.fake ?? 0, 52); b.writeUInt8(o.change ?? 0, 53); return b;
}
//: A court's packet as Unreal reads it.
function site(b) {
  let o = 8; const u8 = () => b.readUInt8(o++), u16 = () => { o += 2; return b.readUInt16LE(o - 2); }, f = () => { o += 4; return b.readFloatLE(o - 4); }, v = () => [f(), f(), f()];
  const S = { i: u16(), n: u8(), line: u8(), heard: u8(), kind: u8(), live: u8(), here: u8(), ball: v(), q: [f(), f(), f(), f()], pts: [], events: [], people: [] };
  for (let i = 0; i < S.line; i += 1) S.pts.push(v()); for (let i = 0; i < S.heard; i += 1) S.events.push([u8(), u8(), v()]);
  for (let i = 0; i < S.n; i += 1) { const p = { num: u16(), body: u8(), way: u8(), shoe: u8(), flags: u8(), bones: u16(), at: v(), yaw: f(), k: f(), hips: v(), q: [] }; for (let j = 0; j < p.bones; j += 1) { p.q.push([0, 2, 4, 6].map((k) => b.readInt16LE(o + k) / 32767)); o += 8; } S.people.push(p); }
  assert.equal(o, b.length, "the packet is read to its end"); return S;
}

test("a body put together in Unreal from its packet stands exactly as the game has it", () => {
  const h = host(6), bodies = [made("a", { turn: 0.5 }), made("b", { turn: -2 }), made("c", { female: true })]; let S = null;
  for (let i = 0; i < 200; i += 1) S = site(h.frame(readAsk(ask({ x: 30, z: -20 })))[1]);
  assert.equal(S.n, 6); const g = h.sites.get(0).g, C = h.sites.get(0).C; let worst = 0;
  S.people.forEach((p, n) => {
    const P = g.players[n], B = P.B, body = bodies[p.body], place = [], turned = [], yaw = about([0, 0, 1], (p.yaw * Math.PI) / 180);
    body.bones.forEach((b, i) => {
      turned[i] = p.q[i]; if (b.parent < 0) place[i] = p.hips; else { const up = body.bones[b.parent], inv = [-up.q[0], -up.q[1], -up.q[2], up.q[3]], local = rot(inv, b.p.map((c, k) => c - up.p[k])); place[i] = rot(turned[b.parent], local).map((c, k) => c + place[b.parent][k]); }
      const w = rot(yaw, place[i]).map((c, k) => c * p.k + p.at[k]), [X, Z] = C.toWorld(B.wp[i * 3], B.wp[i * 3 + 2]), want = [(X - C.x) * 100, (Z - C.z) * 100, B.wp[i * 3 + 1] * 100];
      worst = Math.max(worst, Math.hypot(...w.map((c, k) => c - want[k])));
    });
  });
  assert.ok(worst < 0.6, `the furthest joint is ${worst.toFixed(2)} cm out`);
});
test("a body with Epic's names for its bones plays as the same body with the captures' names does", () => {
  const as = { Hips: "pelvis", Spine: "spine_01", Spine1: "spine_03", Spine2: "spine_05", Neck: "neck_01", Head: "head" }, part = { UpLeg: "thigh", Leg: "calf", Foot: "foot", ToeBase: "ball", Shoulder: "clavicle", Arm: "upperarm", ForeArm: "lowerarm", Hand: "hand" };
  const one = made("you", { turn: 1.2 }), epic = { ...one, bones: one.bones.map((b) => { const n = b.name.slice(10), m = /^(Left|Right)(.+)$/.exec(n); return { ...b, name: m ? `${part[m[2]]}_${m[1] === "Left" ? "l" : "r"}` : as[n] }; }) };
  const a = new HostBody(one), b = new HostBody(epic); assert.equal(b.moved.length, NJ); assert.deepEqual(b.moved, a.moved); assert.equal(b.hips, a.hips); assert.deepEqual(b.wear.offsets, a.wear.offsets); assert.deepEqual(b.wear.ref, a.wear.ref);
});
test("the shoes are on the ground: ankles as high over it as the body stands on them", () => {
  const h = host(5); let low = Infinity, n = 0; for (let i = 0; i < 400; i += 1) { h.frame(readAsk(ask({ x: 30, z: -20 }))); for (const p of h.sites.get(0).g.players) for (const j of [J.LeftFoot, J.RightFoot]) { low = Math.min(low, p.B.wp[j * 3 + 1] - p.host.b.ankle * p.host.k); n += 1; } }
  assert.ok(n > 1000 && low > -0.04, `an ankle went ${(-low * 100).toFixed(1)} cm lower than standing`);
});
test("you walk into the ball and have it, shoot it, and Esc puts it down", () => {
  const h = host(0); h.frame(readAsk(ask({ x: 30, z: -20 }))); const s = h.sites.get(0), b = s.g.ball.b.p, [x, z] = s.C.toWorld(b[0], b[2]);
  assert.equal(h.on, null); h.frame(readAsk(ask({ x: x + 0.4, z }))); assert.equal(h.on, s, "the ball at your feet is a game");
  let hi = null; for (let i = 0; i < 240 && !s.g.me?.has(s.g); i += 1) hi = h.frame(readAsk(ask({ x, z, view: h.look })))[0]; assert.ok(s.g.me.has(s.g)); assert.equal(hi.readInt16LE(8), 0);
  let bar = false, shot = false; for (let i = 0; i < 200; i += 1) { const out = h.frame(readAsk(ask({ x, z, view: h.look, shoot: i < 60 }))); if (out[0].readUInt8(18) & 16) bar = true; if (s.g.ball.how === "shot") shot = true; if (shot && site(out[1]).line) break; }
  assert.ok(bar, "the bar shows"); assert.ok(shot, "it goes up"); h.frame(readAsk(ask({ x, z, leave: true }))); assert.equal(h.on, null); assert.equal(s.g.me, null);
});
test("the keys go the way the view looks, in Unreal's own turn", () => {
  const h = host(0); h.frame(readAsk(ask({ x: 40, z: -25, want: 0 }))); const s = h.on, p = s.g.me; assert.ok(p);
  const from = s.C.toWorld(p.B.x, p.B.z); for (let i = 0; i < 90; i += 1) h.frame(readAsk(ask({ x: 40, z: -25, view: 90, fwd: 1 }))); const to = s.C.toWorld(p.B.x, p.B.z);
  assert.ok(to[1] - from[1] > 1.5 && Math.abs(to[0] - from[0]) < 0.8, "ahead at 90 degrees is +y there, the page's +z");
  for (let i = 0; i < 120; i += 1) h.frame(readAsk(ask({ x: 40, z: -25, view: 90, side: 1 }))); const last = s.C.toWorld(p.B.x, p.B.z); assert.ok(last[0] - to[0] < -1, "and right of that is -x");
  // (The same turn as the rest of the sidecar has it: a page yaw faces the other way there.)
  assert.ok(Math.abs(Math.sin(facing(yawToUe(0.3)) - (0.3 + Math.PI))) < 1e-9);
});
test("a busy court fits in a packet, and is quick to play", () => {
  const h = host(10); let most = 0, ms = 0; for (let i = 0; i < 300; i += 1) { for (const p of h.frame(readAsk(ask({ x: 30, z: -20 })))) most = Math.max(most, p.length); if (i > 100) ms += h.ms; }
  assert.ok(most < 9000, `${most} bytes`); assert.ok(ms / 199 < 12, `${(ms / 199).toFixed(1)} ms a frame`);
});
test("residents are taken round a court, not over it", () => {
  const L = new LiveHoops({ courts: [], log: () => {} }); assert.deepEqual(L.told().courts, []);
  const h = host(0); h.frame(readAsk(ask({ x: 30, z: -20 }))); const C = h.sites.get(0).C, q = keepOff([C], [{ x: 41, z: -24 }, { x: 90, z: 0 }]); const [x, z] = C.toCourt(q[0].x, q[0].z); assert.ok(Math.abs(x) > C.box.x1 || Math.abs(z) > C.box.z1); assert.equal(q[1].x, 90);
});
test("the map's courts, with the people living near", () => {
  const F = { fromLonLat: (lon, lat) => [(lon + 122.44) * 88000, (37.8 - lat) * 111320] }, L = courtsOf([{ use: "residential", x: 490, z: -230, area: 480, floors: 3 }], F); assert.ok(L.length >= 40); assert.ok(L.some((c) => c.homes > 20)); assert.ok(L.every((c) => /^court:basketball/.test(c.id)));
});
test("over the socket: asked, it answers at once", async () => {
  const L = new LiveHoops({ courts: [COURT], log: () => {} }); const port = await L.up; assert.ok(port); L.tell({ hour: 17, day: 3, weekend: false, date: Date.UTC(2026, 6, 15, 12), crowd: 3 });
  const b = made("a"), said = await L.body({ name: "a", female: false, sole: 0, ways: 4, shoes: 5, bones: b.bones.map((o) => [o.name, o.parent, ...o.q, ...o.p]) }); assert.equal(said.ok, true);
  assert.equal((await L.body({ name: "x", bones: [["Hips", -1, 0, 0, 0, 1, 0, 0, 0]] })).ok, false, "a body with bones missing is refused, and nothing stops");
  const s = createSocket("udp4"), got = []; await new Promise((done) => { s.on("message", (m) => { got.push(m); if (got.length >= 6) done(); }); s.bind(0, "127.0.0.1", () => { for (let i = 0; i < 3; i += 1) s.send(ask({ x: 30, z: -20 }), port, "127.0.0.1"); }); setTimeout(done, 3000); }); s.close();
  assert.ok(got.length >= 6); assert.equal(site(got.find((m) => m.readUInt32LE(0) === SAY.site)).n, 3); L.stop();
});
test("a body told wrongly is refused, and the city goes on", async () => {
  const L = new LiveHoops({ courts: [], log: () => {} });
  for (const bones of [[{ name: "Hips" }], [null], [["Hips", -1]], [["Hips", 5, 0, 0, 0, 1, 0, 0, 100]], [["Hips", -1, 0, 0, 0, "x", 0, 0, 100]]]) assert.equal((await L.body({ name: "x", bones })).ok, false);
  await L.up; L.stop();
});
test("nobody comes on or goes off while you are on the court, playing or only standing there; when you have gone they do", () => {
  for (const play of [false, true]) {
    const h = host(6); for (let i = 0; i < 30; i += 1) h.frame(readAsk(ask({ x: 30, z: -20 }))); const s = h.sites.get(0), on = { x: 40, z: -25, want: play ? 0 : -1, view: 0 }; h.frame(readAsk(ask(on))); if (play) assert.equal(h.on, s); else { h.cooled = 1e9; }
    const ids = () => [...s.who.keys()].sort().join(); const was = ids(), people = () => s.g.players.filter((p) => !p.human).length; assert.equal(people(), 6);
    for (const crowd of [1, 9]) { h.clock = { ...h.clock, crowd }; for (let i = 0; i < 60 * 8; i += 1) h.frame(readAsk(ask({ ...on, dt: 1 / 60 }))); assert.equal(people(), 6, `${crowd} wanted`); assert.equal(ids(), was); assert.ok([...s.who.values()].every((p) => !p.leaving)); }
    h.cooled = 1e9; h.frame(readAsk(ask({ x: 30, z: -20, leave: true }))); for (let i = 0; i < 60 * 8; i += 1) h.frame(readAsk(ask({ x: 60, z: 0 }))); assert.ok(people() > 6, "they come when you have gone");
  }
});
test("Unreal's own bits: Q shoots, Space jumps, and the tip says what to press", () => {
  const b = ask({ shoot: true }); b.writeUInt8(b.readUInt8(50) | 32, 50); const A = readAsk(b); assert.ok(A.shoot && A.jump); assert.equal(readAsk(ask({ shoot: true })).jump, false);
  const h = host(0); h.frame(readAsk(ask({ x: 40, z: -25, want: 0 }))); const p = h.on.g.me; p.own(h.on.g, 3); const out = h.frame(readAsk(ask({ x: 40, z: -25 }))); assert.equal(out[0].readUInt8(40), 1);
  const cpp = readFileSync(new URL("../unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Private/KerbsideHoops.cpp", import.meta.url), "utf8"), said = /Tips\[\] = \{(.*)\};/.exec(cpp)[1].match(/TEXT\("([^"]*)"\)/g).map((t) => t.slice(6, -2).split(/\s{2,}/));
  assert.deepEqual(said.slice(1).map(([k, t]) => [k.toLowerCase(), t]), TIPS.slice(1).map(([k, t]) => [k.toLowerCase(), t]));
});
test("the view stays inside the fence wherever you stand and look, draws in without a jump, and is five metres back where there is room", () => {
  const hx = 8.7, hz = 9.2; let near = 9;
  for (let k = 0; k < 4000; k += 1) {
    const x = (((k * 0.618) % 1) * 2 - 1) * (hx - 0.4), z = (((k * 0.414) % 1) * 2 - 1) * (hz - 0.4), yaw = k * 0.37, pitch = ((k * 0.23) % 1) * 0.75 - 0.05, V = viewIn(x, z, hx, hz, yaw, pitch, 5, 1 / 60), c = Math.cos(pitch) * V.back;
    const X = x - Math.sin(yaw) * c - Math.cos(yaw) * V.side, Z = z - Math.cos(yaw) * c + Math.sin(yaw) * V.side; near = Math.min(near, hx - Math.abs(X), hz - Math.abs(Z)); assert.ok(V.back >= 0 && V.back <= 5 && V.wide >= 1 && V.wide <= 1.3);
  }
  assert.ok(near > 0.2, `${near.toFixed(2)} m from the wire`); assert.deepEqual(viewIn(0, 0, 9, 9, 0, 0.17, 5, 1 / 60), { back: 5, side: 0.45, up: 0, wide: 1 });
  // Walked slowly backward into the fence and out again: never more than a few centimetres a frame.
  let was = 5, most = 0; for (let i = 0; i < 900; i += 1) { const z = i < 450 ? (-8.8 * i) / 450 : -8.8 + (8.8 * (i - 450)) / 450, V = viewIn(0, z, hx, hz, 0, 0.17, was, 1 / 60); if (i) most = Math.max(most, Math.abs(V.back - was)); was = V.back; } assert.ok(most < 0.08, `${most}`); assert.ok(was > 4.5);
});
test("a moment set up for a picture is that moment: the pass after asking, your shot, the hand in the face, the block", () => {
  const run = (scene, n, more = () => ({})) => { const h = host(5); h.frame(readAsk(ask({ x: 40, z: -25, want: 0 }))); const g = h.on.g, seen = new Set(); for (let i = 0; i < n; i += 1) { const b = ask({ x: 40, z: -25, view: h.look, ...more(i) }); b.writeUInt8(scene, 54); h.frame(readAsk(b)); if (g.me?.act) seen.add(g.me.act.kind); if (g.ball.how === "pass" && g.ball.to === g.me) seen.add("passed"); if (g.ball.how === "shot" && g.ball.from === g.me) seen.add("shot by you"); } return seen; };
  assert.ok(run(1, 150, (i) => ({ pass: i > 20 ? 1 : 0 })).has("passed")); assert.ok(run(2, 150, (i) => ({ shoot: i > 10 && i < 45 })).has("shot by you")); assert.ok(run(3, 90).has("face")); assert.ok(run(4, 90).has("contest"));
});
test("for pictures each court can have its own number of players: 2 on 2 on the first, 3 on 3 on the next", () => {
  const h = host([3, 5], [COURT, { ...COURT, id: "court:next", x: 90 }]); for (let i = 0; i < 40; i += 1) h.frame(readAsk(ask({ x: 65, z: -25 })));
  assert.deepEqual([0, 1].map((i) => h.sites.get(i).g.players.length), [3, 5]);
});
test("a scene with the ball just taken: the line says to carry it out, Q does nothing, and behind the line it is a shot again", () => {
  const h = host(3); h.clock.taken = true; let S = 0; const go = (n, o = {}) => { for (let i = 0; i < n; i += 1) { const A = readAsk(ask({ x: COURT.x, z: COURT.z, want: h.on ? -1 : 0, view: h.look || 0, ...o })); A.scene = S; h.frame(A); } };
  go(90); const g = h.on.g; assert.equal(g.players.length, 4); assert.equal(g.full, false); S = 2; go(12);
  assert.equal(g.ball.by, g.me); assert.equal(g.tip(), 6); assert.ok(!g.behind(g.me));
  go(30, { shoot: true }); go(3); assert.equal(g.ball.by, g.me, "nothing was shot"); assert.equal(g.tip(), 6);
});
