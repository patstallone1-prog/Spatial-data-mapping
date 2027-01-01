// What happens to the player in Unreal (server/live/play.mjs, docs/167-unreal-systems.md): the
// page's police, ambulance, court, talk and sound, run by the sidecar with nothing drawn.
import fs from "node:fs";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { loadCity } from "../server/city/http.mjs";
import { THREE, boxesOf } from "../server/live/boxes.mjs";
import { loadDistrict } from "../server/live/district.mjs";
import { LivePlay, actOf, touching } from "../server/live/play.mjs";
import { inUnreal } from "../server/live/serve.mjs";
import { LiveCity } from "../server/live/sim.mjs";

const { R, canon } = loadCity();
const CACHE = join(mkdtempSync(join(tmpdir(), "kerbside-play-")), "district.json");
const BLOCKS = [37.7990, -122.4392, 37.8026, -122.4334], T0 = Date.UTC(2026, 11, 17, 19, 0);

function city({ answer = () => ({ ok: true }), self = null } = {}) {
  const at = { ms: T0 }, sent = [];
  const live = new LiveCity({ R, district: loadDistrict({ R, canon, cachePath: CACHE, area: BLOCKS }), now: () => at.ms, transit: false });
  live.play = new LivePlay({ R, live, now: () => at.ms, random: () => 0.4, self: () => self, home: () => ({ x: live.player.x, z: live.player.z, yaw: 0 }),
    send: async (command, args) => { sent.push([command, args]); return { ok: true, ...answer(command, args) }; } });
  const step = (n = 1) => { let s = null; for (let i = 0; i < n; i += 1) { s = live.step(at.ms); at.ms += 100; } return s; };
  return { live, at, sent, step };
}
//: Stood a pace in front of someone out on the street.
function face(c) {
  c.step(3);
  const q = c.live.play.people.find((p) => !p.down && !p.moving) || c.live.play.people[0];
  c.live.setPlayer?.({ x: q.x, z: q.z + 1, yaw: 0, speed: 0, driving: false, y: 0.9 });
  Object.assign(c.live.player, { x: q.x, z: q.z + 1, yaw: 0, speed: 0, driving: false });
  Object.assign(c.live.play.at, { x: q.x, z: q.z + 1, yaw: 0 });
  return q;
}

test("in court each sits at the height of what they sit on", async () => {
  const { courtSeat } = await import("../server/live/play-court.mjs"), { readFileSync } = await import("node:fs"), { inUnreal } = await import("../server/live/serve.mjs");
  // As the building is drawn: a chair's cushion from .42, .1 thick; a pew's board from .42, .06 thick.
  const made = readFileSync(new URL("../docs/city/courthouse.mjs", import.meta.url), "utf8");
  assert.match(made, /box\(0\.52, 0\.1, 0\.5, m, 0, 0\.42, 0, 0, g\)/); assert.match(made, /box\(0\.46, 0\.06, len, M\.oak, x - 0\.04, 0\.42, cz\)/);
  for (const id of ["court:judge", "court:juror:3", "court:harmed:0", "court:people"]) assert.deepEqual(courtSeat(id), { h: 0.52, kind: "chair" }, id);
  for (const id of ["court:public:5", "court:witness:1", "court:harmed:2"]) assert.deepEqual(courtSeat(id), { h: 0.48, kind: "bench" }, id);
  const told = inUnreal({ frame: {}, player: { x: 0, z: 0 }, people: [{ id: "court:judge", x: 1, z: 2, y: 0, yaw: 0, seat_h: 0.52, seat: "chair" }], vehicles: [] });
  assert.equal(told.people[0].seat_h, 52); assert.equal(told.people[0].seat, "chair");
});

test("what the scenes build is read off as boxes, turned and scaled as they stand", () => {
  const root = new THREE.Group(), g = new THREE.Group(), m = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 0.5), new THREE.MeshStandardMaterial({ color: 0xff0000 }));
  g.position.set(10, 0, 5); g.rotation.y = Math.PI / 2; m.position.set(1, 0.5, 0); g.add(m); root.add(g);
  const [b] = boxesOf(root);
  assert.ok(Math.abs(b.x - 10) < 1e-6 && Math.abs(b.z - 4) < 1e-6, "turned about its group");
  assert.deepEqual([b.sx, b.sy, b.sz, b.colour, b.lit], [2, 1, 0.5, "#ff0000", 0]);
  g.visible = false; assert.equal(boxesOf(root).length, 0);
});

test("two cars meet by their bodies, not by their middles", () => {
  assert.ok(touching({ x: 0, z: 0, yaw: 0 }, 4.6, 1.8, { x: 1.7, z: 0, yaw: 0 }, 4.6, 1.8));
  assert.ok(!touching({ x: 0, z: 0, yaw: 0 }, 4.6, 1.8, { x: 2.4, z: 0, yaw: 0 }, 4.6, 1.8), "side by side in their lanes");
});

test("a snapshot carries the play part, in Unreal's frame too", () => {
  const c = city(), s = c.step(5);
  assert.ok(s.play && Array.isArray(s.play.sounds.steady) && s.play.moment === null);
  const u = inUnreal(s);
  assert.ok(u.play.sounds.steady.length > 0, "the street is heard");
  assert.ok(u.play.sounds.steady.every((q) => q.file && q.gain > 0 && q.gain <= 1));
  JSON.parse(JSON.stringify(u));
});

test("a punch lands on whoever is in front, and one knocked down is fetched by an ambulance", async () => {
  const c = city({ answer: (k) => (k === "strike_person" ? { down: true, injury: { type: "concussion", severity: 3 }, response: "down" } : {}) }), q = face(c);
  c.live.play.people = [{ ...q }];
  const r = await c.live.play.punch();
  assert.ok(r.ok && !r.missed); assert.equal(c.sent[0][0], "strike_person");
  let ambulance = false, siren = false, crew = 0, boxes = 0;
  const T = performance.now, t0 = T.call(performance); let k = 0; performance.now = () => t0 + (k * 100);
  try { for (; k < 1500 && !(ambulance && siren && crew >= 2 && boxes); k += 1) { const s = c.step(); ambulance ||= s.vehicles.some((v) => v.kind === "ambulance"); siren ||= s.play.sounds.steady.some((q) => q.key.startsWith("siren:")); crew = Math.max(crew, s.people.filter((p) => /medic|paramedic|crew/i.test(`${p.id} ${p.role}`)).length); boxes = Math.max(boxes, s.play.boxes.length); } } finally { performance.now = T; }
  assert.ok(ambulance, "an ambulance comes"); assert.ok(siren, "with its siren going"); assert.ok(crew >= 2, `${crew} crew`); assert.ok(boxes > 0, "its doors and stretcher");
});

test("a crime that is called in brings the police", async () => {
  const c = city({ answer: (k) => (k === "report_crime" ? { reported: true, pursuit: true } : {}) });
  face(c);
  const P = c.live.play;
  P.police.arrestNow({ id: "o1", crime: "battery", severity: 3 }, { x: P.at.x, z: P.at.z });
  let units = 0; const T = performance.now, t0 = T.call(performance); let k = 0; performance.now = () => t0 + k * 100;
  try { for (; k < 600 && !units; k += 1) { c.step(); units = P.police.vehicles().length + P.police.people().length; } } finally { performance.now = T; }
  assert.ok(units > 0, "a patrol car, or its officers");
});

test("the clip for what someone is doing", () => {
  assert.equal(actOf({ gesture: { kind: "hands_up" } }), "HandsUp"); assert.equal(actOf({ activity: "talking with you" }), "Talk");
  assert.equal(actOf({ activity: "walking home" }, true), null);
});

test("a line someone says is served as its samples, cut from its voice's pack", async () => {
  const { LiveSidecar } = await import("../server/live/serve.mjs"), S = new LiveSidecar({ log: () => {} }), was = globalThis.fetch, asked = [];
  S.city = { play: { says: [{ n: 7, pack: "f_emma-1", offset: 2, length: 0.5 }], bar: { state: { store: "http://voices.test/v/" } } } };
  globalThis.fetch = async (url, o) => { asked.push([String(url), o.headers.range]); return new Response(new Uint8Array(12_000).fill(9), { status: 206 }); };
  try {
    assert.equal((await S.voice(7)).length, 12_000); await S.voice(7);
    assert.deepEqual(asked, [["http://voices.test/v/f_emma-1.ul", "bytes=48000-59999"]], "asked for once");
    assert.equal(await S.voice(8), null);
  } finally { globalThis.fetch = was; }
});

test("a store without Unreal's samples: said once, silent, and nobody asks it again; the packs on this machine are heard", async () => {
  const { LiveSidecar } = await import("../server/live/serve.mjs"), { LocalVoices } = await import("../server/live/voices.mjs"), was = globalThis.fetch, asked = [], said = [], log = (m) => said.push(m);
  const pack = (name, ids) => ({ name, voice: "m_x", ids, at: ids.flatMap((_, i) => [i, 0.5]) }), voices = { m_x: { sex: "m" } }, dir = fs.mkdtempSync(join(tmpdir(), "voices-"));
  const published = { own: true, base: "/store/voices/v/", origin: "http://voices.test/v/", voices, parts: ["a.json", "b.json"] }, part = (n) => ({ packs: [n === "a.json" ? pack("p.0", ["one"]) : pack("p.1", ["two"])] });
  globalThis.fetch = async (url) => { asked.push(String(url)); return new Response("", { status: 403 }); };
  try {
    // (The index says so: as if they were not recorded, so the words are shown.)
    const none = new LocalVoices(join(dir, "nothing"), log), bare = none.over({ ...published, ul: false }, part); none.over({ ...published, ul: false }, part);
    assert.deepEqual([bare.packs, bare.parts, bare.base], [[], undefined, published.origin]); assert.equal(said.filter((m) => /no sound for Unreal/.test(m)).length, 1);
    assert.deepEqual(none.over(published, part).packs.map((p) => p.name), ["p.0", "p.1"], "a long index whole, where the store has them");
    // (Packs here win over the parts of the index, which used to come after them.)
    fs.writeFileSync(join(dir, "npc-voices.json"), JSON.stringify({ own: true, voices, packs: [pack("p.0", ["one"])] })); fs.writeFileSync(join(dir, "p.0.ul"), Buffer.alloc(12_000, 5));
    const V = new LocalVoices(dir, log); assert.deepEqual(V.over(published, part).packs.map((p) => p.name), ["p.0", "p.1", "here~p.0"]); assert.deepEqual(V.over({ ...published, ul: false }, part).packs.map((p) => p.name), ["here~p.0"]);
    // (It does not say so: found out by asking, once for a pack, and told once.)
    said.length = 0; const S = new LiveSidecar({ log }); S.voices = V;
    S.city = { play: { says: [["p.7", 0], ["p.7", 1], ["p.8", 0], ["here~p.0", 0]].map(([name, offset], n) => ({ n, pack: name, offset, length: 0.5 })), bar: { state: { store: V.over(published, part).base } } } };
    for (const n of [0, 1, 0, 2, 2]) assert.equal(await S.voice(n), null);
    assert.deepEqual(asked, ["http://voices.test/v/p.7.ul", "http://voices.test/v/p.8.ul"]); assert.equal(said.length, 1, said.join()); assert.equal((await S.voice(3)).length, 12_000);
  } finally { globalThis.fetch = was; fs.rmSync(dir, { recursive: true }); }
});

test("with no folder named, the packs are looked for in this Mac's own place too, whichever tree the server runs from", async () => {
  const { LocalVoices, DEFAULT_VOICES, THIS_MACS } = await import("../server/live/voices.mjs"), dir = fs.mkdtempSync(join(tmpdir(), "voices-"));
  assert.ok(THIS_MACS.endsWith("Library/Application Support/Kerbside/voices") && DEFAULT_VOICES.endsWith("server/live/cache/voices"));
  try {
    fs.mkdirSync(join(dir, "packs")); fs.writeFileSync(join(dir, "packs/npc-voices.json"), JSON.stringify({ own: true, voices: {}, packs: [{ name: "p.0" }] })); fs.writeFileSync(join(dir, "packs/p.0.webm"), "");
    assert.equal(new LocalVoices([join(dir, "nothing"), dir]).packs.length, 1, "the second place, where the first has none");
    assert.equal(new LocalVoices([join(dir, "nothing")]).index, null);
  } finally { fs.rmSync(dir, { recursive: true }); }
});

test("a pack on this machine is read before the store's, and the store still has the rest", async () => {
  const { LiveSidecar } = await import("../server/live/serve.mjs"), { LocalVoices } = await import("../server/live/voices.mjs");
  const { clipFor, setVoices } = await import("../docs/city/npc-script.mjs");
  const dir = fs.mkdtempSync(join(tmpdir(), "voices-")), was = globalThis.fetch, asked = [];
  const pack = (name, ids, at) => ({ name, voice: "f_emma", ids, at });
  fs.mkdirSync(join(dir, "packs"));
  fs.writeFileSync(join(dir, "packs/npc-voices.json"), JSON.stringify({ voices: { f_emma: { sex: "f" } }, packs: [pack("p.0", ["new", "both"], [0, 0.5, 1, 0.5]), pack("p.9", ["gone"], [0, 1])] }));
  fs.writeFileSync(join(dir, "packs/p.0.ul"), Buffer.concat([Buffer.alloc(24_000, 1), Buffer.alloc(12_000, 2)])); fs.writeFileSync(join(dir, "packs/p.0.json"), JSON.stringify({ new: { jaw: "0" } }));
  globalThis.fetch = async (url, o) => { asked.push([String(url), o.headers.range]); return new Response(new Uint8Array(12_000).fill(9), { status: 206 }); };
  try {
    const V = new LocalVoices(dir), index = V.over({ base: "http://voices.test/v/", voices: { f_emma: { sex: "f" } }, packs: [pack("p.0", ["old", "both"], [2, 0.5, 0, 0.5])] });
    setVoices(index); const voice = { key: "f_emma" }, clip = (id) => clipFor(id, voice);
    assert.equal(index.base, "http://voices.test/v/"); assert.equal(clip("gone"), null, "its pack is not here");
    const S = new LiveSidecar({ log: () => {} }); S.voices = V;
    S.city = { play: { says: ["new", "both", "old"].map((id, n) => ({ n, pack: clip(id).pack, offset: clip(id).start, length: clip(id).length })), bar: { state: { store: index.base } } } };
    assert.deepEqual([...new Set(await S.voice(0))], [1]); assert.deepEqual([...new Set(await S.voice(1))], [2]); assert.equal(asked.length, 0);
    assert.deepEqual([...new Set(await S.voice(2))], [9]); assert.deepEqual(asked, [["http://voices.test/v/p.0.ul", "bytes=48000-59999"]]);
    assert.deepEqual(await V.meta(clip("new").pack), { new: { jaw: "0" } }); assert.equal(V.meta(clip("old").pack), null);
    const none = new LocalVoices(join(dir, "nothing")); assert.equal(none.over(index), index); assert.equal(none.has("p.0"), false);
  } finally { globalThis.fetch = was; fs.rmSync(dir, { recursive: true }); setVoices(JSON.parse(fs.readFileSync(new URL("../docs/city/npc-voices.json", import.meta.url)))); }
});

test("a notice that is on screen is not put under itself: it stays, once", async () => {
  const at = { ms: 1000 }, p = Object.create(LivePlay.prototype); Object.assign(p, { n: 0, notes: [], now: () => at.ms });
  for (let k = 0; k < 6; k += 1) { p.notify("You are not carrying that"); at.ms += 500; } p.notify("Someone else"); p.notify("You are not carrying that");
  assert.deepEqual(p.notes.map((q) => q.text), ["Someone else", "You are not carrying that"]); assert.equal(p.notes[1].t, at.ms);
  at.ms += 20000; p.notify("You are not carrying that"); assert.equal(p.notes.at(-1).n, 3, "gone and said again: a new one");
});
test("Attack picked in a talk is your punch, thrown at them; an insult to a hothead is swung at; one stands a pace off", async () => {
  const c = city({ self: { id: "me", hands: null, inventory: {}, account: "a", vitals: { strength: 50, health: 100 } }, answer: (k) => (k === "confront" ? { does: "swing", hurt: 6 } : k === "hit_back" ? { hurt: 6 } : { injury: { type: "bruise", severity: 1 } }) }), q = face(c), P = c.live.play;
  P.people = [{ ...q }]; Object.assign(P.at, { x: q.x, z: q.z + 1.9 }); const w = { id: q.person?.id || q.id, name: "Ana" };
  assert.equal(P.can("attack", w, q), true); assert.equal(P.can("rob", w, q), false, "nothing in your hand to rob with"); assert.equal(P.can("giveup", w, q), false); assert.equal(P.can("checkout", w, q), false);
  const before = P.swung, r = await P.deed("attack", w, q); assert.ok(r.ok && !r.missed, JSON.stringify(r)); assert.equal(c.sent.at(-1)[0], "strike_person"); assert.equal(P.swung, before + 1); assert.equal(c.step().play.you.swing, before + 1);
  Object.assign(P.at, { x: q.x, z: q.z + 3 }); assert.equal(P.can("attack", w, q), false, "out of reach"); Object.assign(P.at, { x: q.x, z: q.z + 1 });
  await P.fallout({ does: "stand", kind: "insult" }, w, q); assert.ok(!c.sent.some(([k]) => k === "confront"));
  await P.fallout({ does: "swing", kind: "insult" }, w, q); assert.deepEqual(c.sent.filter(([k]) => ["confront", "hit_back"].includes(k)).map(([k]) => k), ["confront", "hit_back"]);
});
