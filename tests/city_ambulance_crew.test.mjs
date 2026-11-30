// The ambulance's call played through on a straight street (crash-scene.mjs): it comes with its
// lamps going, pulls up, its crew (crowd people in the paramedics' uniform) walk from the cab to
// the casualty, kneel to them, fetch the stretcher, load them, one shuts the doors and walks to
// the cab, and it goes -- in that order.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";
import { crashScenes } from "../docs/city/crash-scene.mjs";
import { AMBULANCE_LAYOUT, VEHICLE_DIMS } from "../docs/city/vehicles.mjs";

// A street along z = 0 from x = -1500 to 1500, a corner every 100 m.
function straightStreets() {
  const nodes = [];
  for (let x = -1500; x <= 1500; x += 100) nodes.push({ x, z: 0 });
  const edges = nodes.map((_, i) => [i - 1, i + 1].filter((j) => j >= 0 && j < nodes.length).map((to) => ({ to })));
  const nearest = (x, z, _mode, within) => {
    let best = null, bd = Infinity;
    nodes.forEach((n, i) => { const d = Math.hypot(n.x - x, n.z - z); if (d < bd) { bd = d; best = i; } });
    return bd <= within + 60 ? best : null;
  };
  const route = (a, b) => {
    const step = a < b ? 1 : -1, pts = [], s = [];
    for (let i = a; ; i += step) { const n = nodes[i]; s.push(pts.length ? s[s.length - 1] + Math.hypot(n.x - pts[pts.length - 1][0], n.z - pts[pts.length - 1][1]) : 0); pts.push([n.x, n.z]); if (i === b) break; }
    return { pts, s, length: s[s.length - 1] };
  };
  return { nodes, edges, nearest, route };
}

test("an ambulance call plays in order: lamps, pull up, crew out, treated, loaded, doors, away", () => {
  const S = straightStreets(), group = new THREE.Group(), cleared = [];
  const scenes = crashScenes({
    THREE, group, groundAt: () => 0, streets: () => S, traffic: () => [], focus: () => ({ x: 20, z: 0 }), unseenAt: () => false,
    notify: () => {}, clear: (what) => cleared.push(what), mechanicNear: () => null, dims: VEHICLE_DIMS, shut: () => {},
  });
  const hurt = { id: "npc:hurt", x: 20, z: 4, yaw: 0 };
  const seen = [], dt = 0.05;
  let now = 1000, sawLit = false, sawCrouch = false, sawCarry = false, sawDoor = false, crewBefore = false, apart = Infinity;
  for (let f = 0; f < 8000; f += 1) {
    now += dt * 1000;
    if (!cleared.some((c) => c.people)) scenes.casualty(hurt, now);
    scenes.step(dt, now, now / 1000);
    const r = scenes.report()[0], phase = r?.ambulance || null;
    if (phase && seen[seen.length - 1] !== phase) seen.push(phase);
    const crew = scenes.people();
    if (phase === "coming") {
      if (crew.length) crewBefore = true;
      const lamps = group.getObjectByName("city-crash-scenes").children.flatMap((g) => g.children).filter((m) => m.userData?.lamp);
      assert.equal(lamps.length, AMBULANCE_LAYOUT.lamps.length);
      if (lamps.some((m) => m.material.toneMapped === false)) sawLit = true;
    }
    for (const q of crew) {
      assert.equal(q.role, "paramedic"); assert.equal(q.person.role, "paramedic");
      assert.ok(Number.isFinite(q.x) && Number.isFinite(q.z) && Number.isFinite(q.yaw));
      if (q.move === "CPR" || q.move === "Crouch") { sawCrouch = true; apart = Math.min(apart, Math.hypot(q.x - hurt.x, q.z - hurt.z)); }
      if (q.work === "carry") sawCarry = true;
      if (q.work === "door") sawDoor = true;
    }
    if (cleared.some((c) => c.people) && !r?.ambulance) break;
  }
  assert.deepEqual(seen.slice(0, 4), ["coming", "working", "closing", "leaving"]);
  assert.ok(sawLit, "its lamps flash while it comes");
  assert.ok(!crewBefore, "nobody is out of it before it has pulled up");
  assert.ok(sawCrouch && apart < 1.2, "the crew kneel by the casualty");
  assert.ok(sawCarry, "the crew carry the stretcher");
  assert.ok(sawDoor, "one of them shuts the back doors");
  assert.deepEqual(cleared.find((c) => c.people).people, ["npc:hurt"]);
});

test("the crowd plays a move named on a person (the crew's Crouch), as run2's frames had them standing", () => {
  const src = readFileSync(new URL("../docs/city/view.mjs", import.meta.url), "utf8");
  const body = src.slice(src.indexOf("function crowdMoveFor("), src.indexOf("const figureFits"));
  assert.match(body, /if \(p\.move && \(!p\.moving \|\| p\.moveWalks\)\) return \{ name: p\.move, key: p\.moveKey \|\| p\.move \}/);
});
