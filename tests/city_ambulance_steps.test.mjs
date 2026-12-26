// The ambulance's crew as a crew works (ambulance-crew.mjs, crash-scene.mjs; the owner, 2026-12-01):
// out of their own doors, round the body (never through it) to the back, the back opened and the
// stretcher taken out, wheeled round to the casualty, them lifted onto it, wheeled back round the
// side and rolled in, the back shut, and each back in at their own door -- in that order.
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";
import { AMBULANCE_BODY, CREW, crewAt, crewScript, frameOf, wayRound } from "../docs/city/ambulance-crew.mjs";
import { crashScenes } from "../docs/city/crash-scene.mjs";
import { VEHICLE_DIMS } from "../docs/city/vehicles.mjs";

//: How far inside the ambulance's footprint (frame {a, s}) a point is: > 0 inside, by that much.
const inside = (l, grow = 0) => Math.max(...AMBULANCE_BODY.rects.map((r) => Math.min(l.a - (r.a0 - grow), r.a1 + grow - l.a, r.half + grow - Math.abs(l.s))));

test("a way round the body keeps clear of it, and is straight where nothing is in the way", () => {
  const straight = wayRound({ a: -6, s: -3 }, { a: -6, s: 3 });
  assert.equal(straight.length, 2);
  // From the driver's door to the back: along the left side, round the corner.
  const w = wayRound({ a: 1.55, s: -1.64 }, { a: -3.8, s: -0.42 });
  assert.ok(w.length >= 3, "it goes round, not straight through");
  for (let i = 0; i + 1 < w.length; i += 1) for (let k = 0; k <= 20; k += 1) {
    const p = { a: w[i].a + (w[i + 1].a - w[i].a) * k / 20, s: w[i].s + (w[i + 1].s - w[i].s) * k / 20 };
    assert.ok(inside(p) < 0, `point ${p.a.toFixed(2)},${p.s.toFixed(2)} is outside the body`);
    assert.ok(p.s < 0, "the driver keeps to the driver's side");
  }
  // Across from one side to the other: round the front or the back, whichever is shorter.
  const across = wayRound({ a: -2.5, s: -2.2 }, { a: -2.5, s: 2.2 });
  assert.ok(across.some((p) => p.a < -3.3), "round the back, the nearer end");
});

test("the crew's script: doors, round the body, the stretcher out, the casualty on it, in, doors, seats", () => {
  const a = { x: 40, z: -12, yaw: 0.9 }, F = frameOf(a), lie = F.world(-1.2, 4.4);
  const S = crewScript(a, [{ id: "c", x: lie.x, z: lie.z, yaw: 2.1 }]);
  assert.ok(S.end > S.closing && S.closing > S.loads[0].lifted && S.loads[0].lifted > S.loads[0].on);
  let firstSeen = [null, null], backOpen = null, stretcherOut = null, onIt = null, atThem = null, rolledIn = null, backShut = null, gone = [null, null];
  let worstCrew = -Infinity, worstStretcher = -Infinity;
  for (let t = 0; t <= S.end + 1; t += 0.05) {
    const s = crewAt(S, t);
    s.crew.forEach((m, k) => {
      if (!m.visible) { if (firstSeen[k] !== null && gone[k] === null && t > S.closing) gone[k] = { t, cab: s.cab[k] }; return; }
      if (firstSeen[k] === null) firstSeen[k] = { t, cab: s.cab[k], side: F.local(m.x, m.z).s };
      worstCrew = Math.max(worstCrew, inside(F.local(m.x, m.z)));
      if (m.move === "CPR" && Math.hypot(m.x - lie.x, m.z - lie.z) < 1.1 && atThem === null) atThem = t;
    });
    if (s.back > 0.95 && backOpen === null) backOpen = t;
    if (s.stretcher.visible) {
      if (stretcherOut === null) stretcherOut = t;
      // (Its four corners, as it is wheeled: never through the body -- the doorway once it is in at the back.)
      const st = s.stretcher, ux = -Math.sin(st.yaw), uz = -Math.cos(st.yaw);
      if (!(st.slide > 0)) for (const [u, v] of [[0.95, 0.28], [0.95, -0.28], [-0.95, 0.28], [-0.95, -0.28]]) worstStretcher = Math.max(worstStretcher, inside(F.local(st.x + ux * u - uz * v, st.z + uz * u + ux * v)));
    }
    const c = s.casualties.c;
    if (c?.on && onIt === null) onIt = t;
    if (c?.hidden && rolledIn === null) rolledIn = t;
    if (rolledIn !== null && s.back < 0.02 && backShut === null) backShut = t;
  }
  assert.ok(worstCrew < 0, `the crew never walk through the ambulance (deepest ${worstCrew.toFixed(2)} m)`);
  assert.ok(worstStretcher < 0, `the stretcher is never wheeled through it (deepest ${worstStretcher.toFixed(2)} m)`);
  // Out of their own doors: the driver on the left, the other on the right, each door open first.
  assert.ok(firstSeen[0].side < -1 && firstSeen[1].side > 1);
  assert.ok(firstSeen[0].cab > 0.3 && firstSeen[1].cab > 0.3, "the door is open as they get out");
  // The order of it.
  assert.ok(backOpen > firstSeen[1].t, "the back is opened once they are round to it");
  assert.ok(stretcherOut >= backOpen - 0.05, "the stretcher comes out of the open back");
  assert.ok(atThem > stretcherOut, "they come to the casualty with the stretcher, not before it");
  assert.ok(onIt > atThem && rolledIn > onIt && backShut > rolledIn);
  // And in at their own doors once the back is shut, each door open as they get in.
  for (const k of [0, 1]) { assert.ok(gone[k] && gone[k].t > backShut); assert.ok(gone[k].cab > 0.3); }
  assert.ok(S.end - backShut > 3, "a walk round to the doors, not a jump");
});

test("two casualties: the stretcher goes out for each in turn", () => {
  const a = { x: 0, z: 0, yaw: 0 }, F = frameOf(a), p = F.world(0, 4), q = F.world(-5.5, 3.5);
  const S = crewScript(a, [{ id: "p", x: p.x, z: p.z, yaw: 0 }, { id: "q", x: q.x, z: q.z, yaw: 1.2 }]);
  assert.equal(S.loads.length, 2);
  assert.ok(S.loads[1].on > S.loads[0].inside, "the second is fetched after the first is in");
  const s = crewAt(S, S.loads[1].inside + 0.1);
  assert.ok(s.casualties.p.hidden && s.casualties.q.hidden);
});

test("on the page: the casualty stays where they fell until the crew lift them, and traffic is held round it", () => {
  const nodes = []; for (let x = -1500; x <= 1500; x += 100) nodes.push({ x, z: 0 });
  const edges = nodes.map((_, i) => [i - 1, i + 1].filter((j) => j >= 0 && j < nodes.length).map((to) => ({ to })));
  const S = { nodes, edges, nearest: (x, z, _m, w) => { let b = null, bd = Infinity; nodes.forEach((n, i) => { const d = Math.hypot(n.x - x, n.z - z); if (d < bd) { bd = d; b = i; } }); return bd <= w + 60 ? b : null; },
    route: (a, b) => { const st = a < b ? 1 : -1, pts = [], s = []; for (let i = a; ; i += st) { const n = nodes[i]; s.push(pts.length ? s[s.length - 1] + Math.hypot(n.x - pts[pts.length - 1][0], n.z - pts[pts.length - 1][1]) : 0); pts.push([n.x, n.z]); if (i === b) break; } return { pts, s, length: s[s.length - 1] }; } };
  const cleared = [], group = new THREE.Group();
  const scenes = crashScenes({ THREE, group, groundAt: () => 0, streets: () => S, traffic: () => [], focus: () => ({ x: 20, z: 0 }), unseenAt: () => false,
    notify: () => {}, clear: (w) => cleared.push(w), mechanicNear: () => null, dims: VEHICLE_DIMS, shut: () => {} });
  const hurt = { id: "npc:hurt", x: 20, z: 3.5, yaw: 0.4 };
  let now = 1000, poseBeforeLift = false, lifting = false, heldWhileWorking = false, hurtHeld = false, sawCabDoor = false, phase = null;
  for (let f = 0; f < 9000; f += 1) {
    now += 50;
    if (!cleared.some((c) => c.people)) scenes.casualty(hurt, now);
    scenes.step(0.05, now, now / 1000);
    const r = scenes.report()[0]; phase = r?.ambulance || phase;
    const cp = scenes.casualtyPose(hurt.id), crew = scenes.people();
    if (crew.some((m) => m.move === "StretcherLift")) lifting = true;
    if (cp && !lifting) poseBeforeLift = true;
    const H = scenes.holds();
    if (H.some((h) => h.kind === "hurt")) hurtHeld = true;
    if ((r?.ambulance === "working" || r?.ambulance === "closing") && H.some((h) => h.kind === "ambulance" && h.r >= 7)) heldWhileWorking = true;
    if (group.getObjectByName("city-crash-scenes").children.some((g) => g.children.some((m) => m.isGroup && m.children.length === 2 && m.visible && m !== g.children[0]))) sawCabDoor = true;
    if (cleared.some((c) => c.people) && !r?.ambulance) break;
  }
  assert.ok(!poseBeforeLift, "nobody moves the casualty but the crew lifting them");
  assert.ok(hurtHeld, "someone lying hurt is a place the traffic goes round");
  assert.ok(heldWhileWorking, "the ambulance at work holds the traffic");
  assert.ok(sawCabDoor, "a cab door is drawn open as the crew get out or in");
  assert.deepEqual(cleared.find((c) => c.people).people, ["npc:hurt"]);
  assert.equal(scenes.holds().filter((h) => h.kind === "ambulance").length, 0, "and lets it go once the ambulance has gone");
  assert.ok(CREW.walk_ms > CREW.wheel_ms);
});

test("lying on the road, not floating over it or sunk into it, until the stretcher has them", async () => {
  const fs = await import("node:fs");
  const view = fs.readFileSync(new URL("../docs/city/view.mjs", import.meta.url), "utf8");
  // The blow's own clip is posed at standing height and lowered by its lift; LieHurt is captured
  // lying, so it is drawn with no lift of its own (the same as anyone else down a while).
  assert.match(view, /hurtLying && lying\.lying === "supine"\) \{ entry\.lift = 0; entry\.hitMove = \{ name: "LieHurt"/);
  // The stretcher's height is added to how they lie, never put in its place.
  assert.match(view, /entry\.lift = \(entry\.lift \|\| 0\) \+ cp\.lift/);
  // Before the crew lift them, the scene has no pose for them: they stay as the fall left them.
  const at = crewAt(crewScript({ x: 0, z: 0, yaw: 0 }, [{ id: "p", x: -2, z: -9, yaw: 1 }]), 1);
  assert.equal(at.casualties.p, undefined);
});

test("held up past its time far from the casualty, the ambulance goes on through rather than stopping a block off", async () => {
  const fs = await import("node:fs");
  const { SCENE } = await import("../docs/city/crash-scene.mjs");
  const src = fs.readFileSync(new URL("../docs/city/crash-scene.mjs", import.meta.url), "utf8");
  assert.ok(SCENE.crew_reach_m > 0 && SCENE.crew_reach_m <= 40, "the crew wheel the stretcher no further than this");
  assert.match(src, /if \(far && list\.length\) a\.through = true;/);
  assert.match(src, /!o\.response && !v\.through\) want/, "going through, the traffic ahead does not stop it");
  assert.match(src, /if \(v\.stood > 3 \|\| v\.through\) v\.pass = 9;/, "out over the middle line");
});

test("a queue stood on the corner it comes by: it comes in a little further on, not never", () => {
  const nodes = []; for (let x = -1500; x <= 1500; x += 100) nodes.push({ x, z: 0 });
  const edges = nodes.map((_, i) => [i - 1, i + 1].filter((j) => j >= 0 && j < nodes.length).map((to) => ({ to })));
  const S = { nodes, edges, nearest: (x, z, _m, w) => { let b = null, bd = Infinity; nodes.forEach((n, i) => { const d = Math.hypot(n.x - x, n.z - z); if (d < bd) { bd = d; b = i; } }); return bd <= w + 60 ? b : null; },
    route: (a, b) => { const st = a < b ? 1 : -1, pts = [], s = []; for (let i = a; ; i += st) { const n = nodes[i]; s.push(pts.length ? s[s.length - 1] + 100 : 0); pts.push([n.x, n.z]); if (i === b) break; } return { pts, s, length: s[s.length - 1] }; } };
  // (Cars nose to tail over every corner but the scene's, in both lanes.)
  const queue = nodes.filter((n) => Math.abs(n.x) > 100).flatMap((n) => [-12, -6, 0, 6, 12].flatMap((k) => [-1.9, 1.9].map((z) => ({ id: `q${n.x}:${k}:${z}`, model: "sedan", x: n.x + k, z, yaw: Math.PI / 2, speed: 0 }))));
  const run = (street, unseen) => {
    const scenes = crashScenes({ THREE, group: new THREE.Group(), groundAt: () => 0, streets: () => S, traffic: () => street, street: () => street, focus: () => ({ x: 20, z: 0 }), unseenAt: () => unseen, notify: () => {}, clear: () => {}, mechanicNear: () => null, dims: VEHICLE_DIMS, shut: () => {} });
    for (let now = 1000; now < 31_000; now += 50) { scenes.casualty({ id: "npc:hurt", x: 20, z: 3.5, yaw: 0.4 }, now); scenes.step(0.05, now, now / 1000); const [a] = scenes.vehicles(); if (a) return { t: (now - 1000) / 1000, far: Math.abs(a.x - 20) }; }
    return null;
  };
  const open = run([], true), shut = run(queue, true);
  assert.ok(open, "with the street clear it comes"); assert.ok(shut, "and with a queue on its corner"); assert.ok(shut.t < open.t + 8, `${shut.t} s, ${open.t} s clear`); assert.ok(shut.far > 120, `put in ${shut.far.toFixed(0)} m from the scene`);
  assert.equal(run(queue, false), null, "never where you would see it put there");
});

test("shut in by a street that stands full: past it where you do not see it, and never put past it in your sight", () => {
  const nodes = []; for (let x = -1500; x <= 1500; x += 100) nodes.push({ x, z: 0 });
  const edges = nodes.map((_, i) => [i - 1, i + 1].filter((j) => j >= 0 && j < nodes.length).map((to) => ({ to })));
  const S = { nodes, edges, nearest: (x, z, _m, w) => { let b = null, bd = Infinity; nodes.forEach((n, i) => { const d = Math.hypot(n.x - x, n.z - z); if (d < bd) { bd = d; b = i; } }); return bd <= w + 60 ? b : null; },
    route: (a, b) => { const st = a < b ? 1 : -1, pts = [], s = []; for (let i = a; ; i += st) { const n = nodes[i]; s.push(pts.length ? s[s.length - 1] + 100 : 0); pts.push([n.x, n.z]); if (i === b) break; } return { pts, s, length: s[s.length - 1] }; } };
  // (Four rows of cars from kerb to kerb across the way, 126 to 150 m from the scene on either side.)
  const full = [-1, 1].flatMap((k) => [126, 132, 138, 144, 150].flatMap((m) => [-7.6, -5.7, -3.8, -1.9, 0, 1.9, 3.8, 5.7, 7.6].map((z) => ({ id: `f${k}:${m}:${z}`, model: "sedan", x: 20 + k * m, z, yaw: Math.PI / 2, speed: 0 }))));
  const run = (unseen, secs) => {
    const scenes = crashScenes({ THREE, group: new THREE.Group(), groundAt: () => 0, streets: () => S, traffic: () => full, street: () => full, focus: () => ({ x: 20, z: 0 }), unseenAt: unseen, notify: () => {}, clear: () => {}, mechanicNear: () => null, dims: VEHICLE_DIMS, shut: () => {} });
    let was = null, hop = 0; for (let now = 1000; now < 1000 + secs * 1000; now += 50) { scenes.casualty({ id: "npc:hurt", x: 20, z: 3.5, yaw: 0.4 }, now); scenes.step(0.05, now, now / 1000); const [a] = scenes.vehicles(); if (a && was !== null) hop = Math.max(hop, Math.abs(a.x - was)); was = a ? a.x : null; if (scenes.report()[0]?.ambulance === "working") return { t: (now - 1000) / 1000, far: Math.abs(a.x - 20), hop }; }
    return { t: null, hop };
  };
  const unseen = run((x) => Math.abs(x - 20) > 60, 80); assert.ok(unseen.t !== null && unseen.t < 80 && unseen.far < 30, JSON.stringify(unseen));
  const seen = run((x) => Math.abs(x - 20) > 153, 170); assert.ok(seen.hop < 1.5, `put ${seen.hop.toFixed(1)} m on in your sight`); assert.ok(seen.t !== null && seen.far < 30, `the cars let it by in the end: ${JSON.stringify(seen)}`);
});
