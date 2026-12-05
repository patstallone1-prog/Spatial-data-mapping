// Hit volumes (docs/city/hit-volumes.mjs, docs/100 part 1): the shapes blows meet. A fist's path
// meets the part of a person it reaches first -- the head, a forearm raised in guard, the belly --
// not a zone drawn from the height it was aimed at; a car's part is the one the fist touches
// (its side window, its door, its lamp); and only the things near enough to matter are posed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  HITS, PERSON_PARTS, carCoarse, carVolumes, createHitWorld, objectVolumes, overlap, personCoarse,
  personVolumes, pointDistance, restJoints, segmentSegment, sweep, sweepFirst, zonesFromParts,
} from "../docs/city/hit-volumes.mjs";

const catalogue = JSON.parse(readFileSync(new URL("../docs/object-catalogue.json", import.meta.url), "utf8"));
const classes = catalogue.mechanics.vehicles.classes;

test("the shapes: distances and sweeps are exact for sphere, capsule and box", () => {
  const s = { kind: "sphere", c: [0, 1, 0], r: 0.5 };
  assert.ok(Math.abs(pointDistance(s, [0, 3, 0]).d - 1.5) < 1e-9);
  const c = { kind: "capsule", a: [0, 0, 0], b: [0, 2, 0], r: 0.2 };
  assert.ok(Math.abs(pointDistance(c, [1, 1, 0]).d - 0.8) < 1e-9);
  const b = { kind: "box", c: [0, 0, 0], h: [1, 0.5, 0.25], ax: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] };
  assert.ok(Math.abs(pointDistance(b, [3, 0, 0]).d - 2) < 1e-9);
  assert.ok(pointDistance(b, [0, 0, 0]).d < 0, "inside is negative");
  // A ball swept at the sphere meets it where its surface is a radius off.
  const h = sweep(s, [-3, 1, 0], [3, 1, 0], 0.1);
  assert.ok(h && Math.abs(h.t - (3 - 0.6) / 6) < 2e-3, `met at ${h?.t}`);
  assert.equal(sweep(s, [-3, 3, 0], [3, 3, 0], 0.1), null, "passing over it misses");
  // A fast path that would step clean through a thin box between two frames still meets it.
  const thin = { kind: "box", c: [0, 1, 0], h: [0.5, 0.5, 0.004], ax: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] };
  assert.ok(sweep(thin, [0, 1, -0.6], [0, 1, 0.6], 0.02), "no tunnelling through a pane");
  assert.ok(Math.abs(segmentSegment([0, 0, 0], [1, 0, 0], [0.5, 1, -1], [0.5, 1, 1]).d - 1) < 1e-9);
  assert.ok(overlap(c, { kind: "sphere", c: [0.3, 1, 0], r: 0.15 }).hit);
});

test("a person is 17 parts on their bones, sized by their height and build", () => {
  assert.equal(PERSON_PARTS.length, 17);
  const J = restJoints(0, 0, 0, 1.75);
  const parts = personVolumes(J, { height_m: 1.75 });
  assert.equal(parts.length, 17);
  const names = parts.map((p) => p.part);
  for (const n of ["head", "neck", "chest", "belly", "pelvis", "hand_l", "forearm_r", "shin_l", "foot_r"]) assert.ok(names.includes(n), n);
  const tall = personVolumes(restJoints(0, 0, 0, 1.95), { height_m: 1.95 }).find((p) => p.part === "head");
  const short = personVolumes(restJoints(0, 0, 0, 1.55), { height_m: 1.55 }).find((p) => p.part === "head");
  assert.ok(tall.shape.r > short.shape.r && tall.shape.c[1] > short.shape.c[1] + 0.3);
  const lean = personVolumes(J, { fat: 0 }).find((p) => p.part === "belly"), heavy = personVolumes(J, { fat: 1 }).find((p) => p.part === "belly");
  assert.ok(heavy.shape.r > lean.shape.r * 1.4);
});

test("a fist's path meets the part it reaches first, not the height it was aimed at", () => {
  // Someone facing -z (yaw 0): their front is toward -z. Punches come from -z.
  const J = restJoints(0, 0, 0, 1.75);
  const at = (y) => [[0, y, -0.9], [0, y, 0.0]];
  const meet = (joints, y) => sweepFirst(personVolumes(joints), ...at(y), HITS.fist_r)?.volume.part;
  assert.equal(meet(J, 1.64), "head");
  assert.equal(meet(J, 1.3), "chest");
  assert.equal(meet(J, 1.08), "belly");
  assert.equal(meet(J, 0.95), "pelvis");
  // The same punch at the chest, with a forearm raised across it in guard: the forearm takes it.
  const guard = { ...J, rightforearm: [0.1, 1.2, -0.25], righthand: [-0.05, 1.42, -0.27] };
  assert.equal(meet(guard, 1.3), "forearm_r");
  // A kick low: the shin.
  assert.equal(sweepFirst(personVolumes(J), [0.096, 0.35, -0.9], [0.096, 0.35, 0], HITS.fist_r).volume.part, "shin_r");
  // A punch that goes past their shoulder meets nothing.
  assert.equal(sweepFirst(personVolumes(J), [0.6, 1.3, -0.9], [0.6, 1.3, 0], HITS.fist_r), null);
});

test("a car is 29 parts, each its own: glass above the waist, doors below, lamps at the corners", () => {
  const dims = [1.84, 1.45, 4.9], car = { x: 0, z: 0, yaw: 0 };
  const parts = carVolumes(car, dims, classes.car);
  assert.equal(parts.length, 29);
  const names = new Set(parts.map((p) => p.part));
  for (const n of ["windscreen", "rear_window", "window_front_l", "window_rear_r", "door_front_l", "door_rear_r", "wing_l", "quarter_r",
    "bonnet", "boot", "roof", "bumper_front", "bumper_rear", "headlamp_l", "taillamp_r", "mirror_l", "wheel_front_l", "wheel_rear_r"]) assert.ok(names.has(n), n);
  const hit = (p0, p1) => sweepFirst(parts, p0, p1, HITS.fist_r)?.volume;
  // yaw 0: the car's front is toward -z, its right toward -x (crash.mjs frame: x right = -fz... ).
  const right = parts.find((p) => p.part === "window_front_r").shape.c[0] < 0 ? -1 : 1;
  // A fist at shoulder height into its right side, a little ahead of the middle: the front window.
  const w = hit([right * 1.6, 1.2, -0.2], [right * 0.5, 1.2, -0.2]);
  assert.equal(w.part, "window_front_r"); assert.equal(w.material, "glass"); assert.equal(w.pane, "right");
  // Lower, at the waist: the door.
  assert.equal(hit([right * 1.6, 0.7, -0.2], [right * 0.5, 0.7, -0.2]).part, "door_front_r");
  // Behind the B pillar: the rear door.
  assert.equal(hit([right * 1.6, 0.7, 0.6], [right * 0.5, 0.7, 0.6]).part, "door_rear_r");
  // Into the front low at a corner: the bumper; a little higher, the lamp.
  assert.equal(hit([0, 0.4, -3.2], [0, 0.4, -2]).part, "bumper_front");
  const lamp = parts.find((p) => p.part === "headlamp_l").shape.c;
  assert.equal(hit([lamp[0], lamp[1], -3.2], [lamp[0], lamp[1], -2]).part, "headlamp_l");
  // Turned round, the same parts turn with it.
  const turned = carVolumes({ x: 10, z: 5, yaw: Math.PI / 2 }, dims, classes.car);
  const c0 = turned.find((p) => p.part === "bumper_front").shape.c;
  assert.ok(c0[0] < 10 - 2, `the front of a car turned to face -x is at -x: ${c0}`);
  // A van has no boot: its back is a door.
  const van = carVolumes(car, [2.0, 2.5, 5.9], classes.van);
  const boot = van.find((p) => p.part === "boot");
  assert.ok(boot.local.h[1] > 0.5, "the van's back panel stands upright");
  // The coarse box holds every part's middle.
  const box = carCoarse(car, dims);
  for (const p of parts) if (p.kind !== "mirror") assert.ok(pointDistance(box, p.shape.c ?? p.shape.a).d < 0.25, p.part);
});

test("the old four zones and panes come from the parts", () => {
  const z = zonesFromParts({
    door_front_l: { zone: "left", level: 0.3, material: "steel" },
    wing_l: { zone: "left", level: 0.6, material: "steel" },
    window_front_r: { zone: "right", pane: "right", broken: true, material: "glass" },
    windscreen: { zone: "front", pane: "windscreen", cracked: true, material: "glass" },
  });
  assert.equal(z.zone.left, 0.6); assert.equal(z.zone.right, 0); assert.equal(z.glass.right, 1); assert.equal(z.glass.windscreen, 0.5);
});

test("a thing is one or two parts", () => {
  const one = objectVolumes({ x: 0, z: 0 }, { size: [0.6, 1.1, 0.6] });
  assert.equal(one.length, 1);
  const two = objectVolumes({ x: 0, z: 0 }, { hit: [{ part: "post", shape: "capsule", size: [0.08, 1.2], at: [0, 0.6, 0] }, { part: "head", shape: "box", size: [0.2, 0.35, 0.15], at: [0, 1.35, 0] }] });
  assert.deepEqual(two.map((p) => p.part), ["post", "head"]);
  assert.equal(sweepFirst(two, [-1, 1.35, 0], [1, 1.35, 0]).volume.part, "head");
  assert.equal(sweepFirst(two, [-1, 0.5, 0], [1, 0.5, 0]).volume.part, "post");
});

test("only things an interest reaches are armed, within each kind's budget, posed once a frame", () => {
  const W = createHitWorld({ budget: { person: 2, car: 1, thing: 4 } });
  let poses = 0;
  for (let i = 0; i < 6; i += 1) {
    const x = i * 1.0;
    W.put(`p${i}`, { kind: "person", x, z: 0, r: 0.4, coarse: personCoarse(x, 0), pose: () => { poses += 1; return personVolumes(restJoints(x, 0, 0)); } });
  }
  W.put("car", { kind: "car", x: 0, z: 3, r: 2.6, coarse: carCoarse({ x: 0, z: 3 }, [1.84, 1.45, 4.9]), pose: () => carVolumes({ x: 0, z: 3 }, [1.84, 1.45, 4.9], classes.car) });
  W.put("far", { kind: "person", x: 80, z: 0, r: 0.4, coarse: personCoarse(80, 0), pose: () => personVolumes(restJoints(80, 0, 0)) });
  W.frame(1, [{ x: 0, z: 0, r: 2.5 }]);
  const armed = new Set(W.armed());
  assert.ok(armed.has("p0") && armed.has("p1") && !armed.has("p2"), `the two nearest people: ${[...armed]}`);
  assert.ok(armed.has("car") && !armed.has("far"));
  assert.equal(W.parts("p2"), null, "not armed: no parts");
  W.parts("p0"); W.parts("p0");
  assert.equal(poses, 1, "posed once in a frame");
  W.frame(2, [{ x: 0, z: 0, r: 2.5 }]); W.parts("p0");
  assert.equal(poses, 2, "and again the next");
  // A punch from in front of p1 at head height meets p1's head; one through the gap meets nothing.
  const hit = W.sweep([1, 1.64, -0.9], [1, 1.64, 0.1], HITS.fist_r, { kinds: ["person"] });
  assert.equal(hit.id, "p1"); assert.equal(hit.volume.part, "head");
  assert.equal(W.sweep([0.5, 1.64, -0.9], [0.5, 1.64, 0.1], HITS.fist_r, { kinds: ["person"] }), null);
  // Moving one keeps the grid right.
  W.put("p5", { kind: "person", x: 0.2, z: 0.3, r: 0.4, coarse: personCoarse(0.2, 0.3), pose: () => personVolumes(restJoints(0.2, 0.3, 0)) });
  assert.ok(W.near(0, 0, 1).includes("p5"));
  W.drop("p5");
  assert.ok(!W.near(0, 0, 1).includes("p5"));
});
