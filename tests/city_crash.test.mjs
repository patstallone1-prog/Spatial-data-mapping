// Crashes as they leave things (docs/city/crash.mjs), the clock held (docs/city/clock.mjs) and a
// divided street crossed in one go (docs/city/fleet.mjs joinDivided): 2026-11-23.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { CRASH, clearedUnseen, crumple, crushDepth, damageKey, damageLevel, damagePace, impactOn, impactZone, newDamage, personImpact, personPose, scuff, stretcherAt, towAt, workAt } from '../docs/city/crash.mjs';
import { CLOCK_SPEC, clockHeld, clockHoldState, clockTime, fleetTime, heldOffset, holdClock, makeClock, releaseClock, restoreClockHold } from '../docs/city/clock.mjs';
import { City, harmNow } from '../docs/city/fleet.mjs';
import { CityWorld } from '../docs/city/world.mjs';
import { loadRules } from '../docs/city/core.mjs';

const R = loadRules(JSON.parse(readFileSync(new URL('../docs/city/rules.json', import.meta.url), 'utf8')), JSON.parse(readFileSync(new URL('../docs/city/jurisdictions.json', import.meta.url), 'utf8')));
const DIMS = [1.84, 1.45, 4.92];
// A body's corners: a box of points over a sedan, a hand apart.
function box() {
  const out = [];
  for (let x = -0.92; x <= 0.921; x += 0.23) for (let y = 0; y <= 1.451; y += 0.29) for (let z = -2.46; z <= 2.461; z += 0.205) out.push(x, y, z);
  return Float32Array.from(out);
}

test('a blow marks a car by its speed: scraped, dented, then that end pushed in', () => {
  assert.equal(damageLevel(impactOn(null, { zone: 'front', speed: 0.5 })), 'new');
  assert.equal(damageLevel(impactOn(null, { zone: 'front', speed: 2 })), 'scratched');
  assert.equal(damageLevel(impactOn(null, { zone: 'left', speed: 5 })), 'dented');
  const head = impactOn(null, { zone: 'front', speed: 14 });
  assert.equal(damageLevel(head), 'crumpled');
  assert.ok(head.front > 0.5 && head.rear === 0 && head.left === 0);
  // Never less than it was, and a second blow adds to the first.
  const again = impactOn(head, { zone: 'front', speed: 6 });
  assert.ok(again.front > head.front && again.front <= 1);
  assert.equal(impactOn(head, { zone: 'rear', speed: 0.2 }).front, head.front);
  assert.notEqual(damageKey(head), damageKey(again));
  assert.equal(damageKey(newDamage()), '0.0.0.0.0.0.0.0.0.0');
  assert.ok(damagePace(impactOn(null, { zone: 'front', speed: 30 })) < 0.6 && damagePace(null) === 1);
});

test('where a blow lands is read in the car\'s own frame', () => {
  assert.equal(impactZone(0, -2.4, DIMS).zone, 'front');
  assert.equal(impactZone(0.2, 2.4, DIMS).zone, 'rear');
  assert.equal(impactZone(-0.9, 0.3, DIMS).zone, 'left');
  assert.equal(impactZone(0.9, -0.5, DIMS).zone, 'right');
  assert.ok(impactZone(0.7, -2.4, DIMS).bias > 0.5);
});

test('a head-on crash shortens the front and leaves the rest of the body where it was', () => {
  const pos = box(), damage = impactOn(null, { zone: 'front', speed: 18 }), bent = crumple(pos, DIMS, damage);
  assert.notEqual(bent, pos);
  let nose = Infinity, nose0 = Infinity, back = 0, rise = 0;
  for (let i = 0; i < pos.length; i += 3) {
    nose0 = Math.min(nose0, pos[i + 2]); nose = Math.min(nose, bent[i + 2]);
    if (pos[i + 2] > 0.3) back = Math.max(back, Math.abs(bent[i] - pos[i]) + Math.abs(bent[i + 1] - pos[i + 1]) + Math.abs(bent[i + 2] - pos[i + 2]));
    rise = Math.max(rise, bent[i + 1] - pos[i + 1]);
    assert.ok(bent[i + 1] >= 0, 'nothing is pushed under the road');
  }
  const depth = crushDepth(damage.front, DIMS);
  assert.ok(depth > 0.5 && depth <= CRASH.crush_m);
  assert.ok(nose - nose0 > depth * 0.6, `the bumper is ${(nose - nose0).toFixed(2)} m further back`);
  assert.equal(back, 0, 'behind the middle nothing has moved');
  assert.ok(rise > 0.05, 'the bonnet is kinked up');
  // The same corner goes the same way whichever part it is in: no cracks.
  const twice = crumple(Float32Array.from([...pos.slice(0, 30), ...pos.slice(0, 30)]), DIMS, damage);
  assert.deepEqual([...twice.slice(0, 30)], [...twice.slice(30, 60)]);
  // A scrape moves nothing; a dent in a side goes inward.
  assert.equal(crumple(pos, DIMS, impactOn(null, { zone: 'front', speed: 2 })), pos);
  const side = crumple(pos, DIMS, impactOn(null, { zone: 'left', speed: 6 }));
  let inward = 0;
  for (let i = 0; i < pos.length; i += 3) if (pos[i] < -0.9) inward = Math.max(inward, side[i] - pos[i]);
  assert.ok(inward > 0.05);
});

test('the marks show where it was struck, and nowhere on a car as new', () => {
  const pos = box();
  assert.equal(scuff(pos, DIMS, null), null);
  const marks = scuff(pos, DIMS, impactOn(null, { zone: 'front', speed: 16 }));
  let front = 0, rear = 0;
  for (let i = 0; i < pos.length / 3; i += 1) { if (pos[3 * i + 2] < -2) front = Math.max(front, marks[4 * i + 3]); if (pos[3 * i + 2] > 1 && Math.abs(pos[3 * i]) < 0.5) rear = Math.max(rear, marks[4 * i + 3]); }
  assert.ok(front > 0.3 && rear < 0.05);
  assert.ok(scuff(pos, DIMS, impactOn(null, { zone: 'front', speed: 2 })), 'a scrape leaves marks too');
});

test('someone hit is gone over, folded onto the bonnet and carried, or thrown, by the speed', () => {
  assert.equal(personImpact(3), 'run_over'); assert.equal(personImpact(8), 'fold'); assert.equal(personImpact(15), 'thrown');
  const over = personPose('run_over', 1, { speed: 3 });
  assert.ok(over.done && over.fall === 1 && over.lift < 0.01 && over.under);
  const on = personPose('fold', 0.6, { speed: 8, stop: 5 });
  assert.ok(on.carried && on.lift > 0.6 && on.fall > 0.2 && on.fall < 0.8, 'bent over the bonnet, off the road');
  const off = personPose('fold', 6, { speed: 8, stop: 5 });
  assert.ok(off.done && !off.carried && off.lift < 0.01 && off.fall === 1 && off.along > 1);
  const far = personPose('thrown', 5, { speed: 16 });
  assert.ok(far.done && far.along > 8 && far.lift < 0.01);
  assert.ok(personPose('thrown', 0.4, { speed: 16 }).lift > 0.5);
});

test('an ambulance loads each casualty in turn and a tow truck hooks, lifts and draws up', () => {
  assert.deepEqual(workAt(5, 0, 13), { i: 0, k: 1, phase: 'done', done: true });
  assert.equal(workAt(14, 2, 13).i, 1); assert.ok(workAt(27, 2, 13).done);
  assert.ok(!stretcherAt(0.2).carried && stretcherAt(0.2).reach > 0.5);
  assert.ok(stretcherAt(0.5).carried && stretcherAt(0.42).lift < 0.4, 'down for them, and they are on it');
  assert.ok(stretcherAt(0.7).reach < 0.6 && stretcherAt(0.97).in);
  assert.ok(!towAt(0.2).hooked && towAt(0.35).hooked && towAt(0.35).lift === 0);
  assert.ok(towAt(1).lift === 1 && towAt(1).draw === 1 && towAt(0.7).lift > 0.3);
  assert.ok(clearedUnseen({ far: CRASH.leave_m + 10, unseen: CRASH.unseen_s + 1 }) && !clearedUnseen({ far: 20, unseen: 100 }) && clearedUnseen({ age: CRASH.stale_s + 1 }));
});

test('a wreck stands until it is cleared, then is as new at the mechanic\'s; the hurt go to hospital', () => {
  const now = Date.parse('2026-11-23T20:00:00Z'), w = new CityWorld(R, { now });
  const vehicle = { id: 'veh:a', plate: '1ABC234', driver: 'npc:a', driverName: 'A', x: 10, z: 20, yaw: 0, where: { zone: 'front', bias: 0.4, at: 0 } };
  w.npcCollision({ id: 'c1', vehicle, target: { id: 'npc:p', name: 'Walker', kind: 'person', x: 10, z: 16 }, speed: 14 });
  const car = w.harm.get('veh:a'), person = w.harm.get('npc:p');
  assert.equal(harmNow(car, now).stays, true); assert.ok(harmNow(car, now).damage.scratch > 0);
  assert.ok(harmNow(person, now).down && harmNow(person, now).carried, 'down, to be carried');
  // (Nothing comes: they lie a few real minutes at most, the wreck ten.)
  assert.ok(harmNow(person, w.clock.after(now, (CRASH.down_s + 5) * 1000)).out);
  const done = w.clearCrash({ vehicles: ['veh:a', 'nobody'], people: ['npc:p'], shop: { x: 100, z: 200, yaw: 1, name: 'Marina Auto' } });
  assert.deepEqual(done, { vehicles: 1, people: 1 });
  const at = harmNow(car, now);
  assert.ok(at.stays && at.shop && at.condition === 100 && at.damage === null && at.at.x === 100);
  assert.equal(harmNow(car, now + R.harm.vehicle.repair_hours * 3_600_000 + 1), null, 'its owner has it again');
  assert.ok(harmNow(person, now).out && harmNow(person, now).state === 'hospital');
});

test('your own car keeps what a crash did to it until a mechanic mends the body', () => {
  const now = Date.parse('2026-11-23T20:00:00Z'), w = new CityWorld(R, { now });
  w.cmd_join('me', { name: 'Me' });
  const p = w.players.get('me');
  const a = w.registry.register('veh:mine', 'vehicle', p.account, { model: 'sedan', plate: 'MINE1', condition: 100 }, now);
  p.driving = { vehicle: 'veh:mine' };
  const r = w.cmd_collision('me', { kind: 'hit_object', speed: 15, where: { mine: { zone: 'front', bias: -0.5, at: 0 } } });
  assert.equal(damageLevel(r.mine.damage), 'crumpled');
  const mine = w.registry.get('veh:mine');
  assert.ok(mine.attrs.damage.front > 0.5 && !mine.attrs.in_shop_until, 'not taken to a body shop for you');
  w.step(now + 3 * 86_400_000);
  assert.ok(w.registry.get('veh:mine').attrs.damage.front > 0.5, 'three days on it is still as the crash left it');
});

test('the clock held: the hour stands still and each phase goes round its own window', () => {
  restoreClockHold(null);
  const clock = makeClock(CLOCK_SPEC), t0 = Date.parse('2026-11-23T20:00:00Z');
  assert.equal(clockTime(t0), t0); assert.equal(clockHeld(), false);
  holdClock(t0);
  assert.equal(clockHeld(), true);
  assert.equal(clockTime(t0 + 600_000), t0, 'ten minutes on, the same moment');
  assert.equal(clock.game(clockTime(t0 + 600_000)), clock.game(t0));
  // 48 phases of a six-minute window: spread evenly over it at any moment, each going round.
  const W = 360_000, offs = Array.from({ length: 48 }, (_, k) => heldOffset(t0 + 100_000, k, 48, W).offset).sort((a, b) => a - b);
  for (let k = 1; k < 48; k += 1) assert.ok(Math.abs(offs[k] - offs[k - 1] - W / 48) < 1, 'evenly spread');
  assert.ok(offs[0] >= 0 && offs[47] < W);
  assert.equal(heldOffset(t0 + W + 1000, 0, 48, W).turn, 1); assert.ok(Math.abs(heldOffset(t0 + W + 1000, 0, 48, W).offset - 1000) < 1e-6);
  // A resident's time while it is held: the held moment and their own way into the window.
  const tt = fleetTime(clock, clockTime(t0 + 999_999) + offs[10]);
  assert.equal(tt.ms, t0 + offs[10]);
  // Let go, it runs on from where it stood; and the hold is kept between visits.
  assert.deepEqual(clockHoldState(), { at: t0, skew: 0 });
  releaseClock(t0 + 600_000);
  assert.equal(clockTime(t0 + 600_000), t0); assert.equal(clockTime(t0 + 660_000), t0 + 60_000);
  assert.deepEqual(clockHoldState(), { at: null, skew: 600_000 });
  restoreClockHold({ at: t0 + 5, skew: 0 }); assert.equal(clockTime(t0 + 9e9), t0 + 5);
  restoreClockHold(null); assert.equal(clockHoldState(), null);
});

test('a street with an island in it is crossed in one go; two round a corner stay two', () => {
  const join = (pave) => City.prototype.joinDivided.call({ wallFixes: {} }, pave);
  // East along z = 0: a carriageway 0-7 m, an island 7-10 m, the other carriageway 10-17 m.
  const straight = { pts: [[-10, 0], [30, 0]], s: [0, 40], length: 40, crossings: [{ s0: 10, s1: 17, node: 1, bearing: 0, signal: true }, { s0: 20, s1: 27, node: undefined, bearing: 0, signal: false, path: true }] };
  const one = join(straight);
  assert.equal(one.crossings.length, 1);
  assert.deepEqual([one.crossings[0].s0, one.crossings[0].s1, one.crossings[0].signal, one.crossings[0].divided], [10, 27, true, true]);
  // Over one street, a turn at the corner, over the next: each its own, with its own light.
  const corner = { pts: [[0, 0], [12, 0], [12, 14]], s: [0, 12, 26], length: 26, crossings: [{ s0: 2, s1: 10, node: 1, bearing: 0, signal: true }, { s0: 14, s1: 24, node: 1, bearing: 1.57, signal: true }] };
  assert.equal(join(corner).crossings.length, 2);
  // Too far apart to be one street's two halves.
  const apart = { ...straight, crossings: [{ s0: 2, s1: 8, signal: false }, { s0: 25, s1: 32, signal: false }] };
  assert.equal(join(apart).crossings.length, 2);
});

test('the page waits at a kerb, never in a roadway, and cuts paving off a car park along its outline', () => {
  const view = readFileSync(new URL('../docs/city/view.mjs', import.meta.url), 'utf8');
  assert.ok(view.includes('for (const cr of list) if (walk.d > cr.s0 + 0.05 && walk.d < cr.s1 - 0.05) return false;'));
  assert.ok(view.includes('const room = other ? (walk.dir > 0 ? cr.s0 - other.s1 : other.s0 - cr.s1) - KERB_CLEAR_M : Infinity;'));
  assert.ok(view.includes('scenes.step(Math.min(dt, 0.1), now, tsec);') && view.includes('district.city.timeFor = clockHeld() ? timeFor : null;'));
  const trees = readFileSync(new URL('../src/smc/renderer/page/module/17-trees-a-trunk-limbs-and.js', import.meta.url), 'utf8');
  assert.ok(trees.includes('function cutCoverOffLots(mesh)') && trees.includes('if (lotCut) cut += cutCoverOffLots(mesh);'));
  // The cut itself, run on a triangle that straddles a square lot's edge: what is outside stays.
  const src = trees.slice(trees.indexOf('function triangleOutsideConvex'), trees.indexOf('//: A cover\'s triangles taken off the car parks exactly'));
  const outside = new Function(`${src}; return triangleOutsideConvex;`)();
  const ring = [[0, 0], [10, 0], [10, 10], [0, 10]];
  const area = (poly) => { let a = 0; for (let k = 0; k < poly.length; k += 1) { const p = poly[k], q = poly[(k + 1) % poly.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a) / 2; };
  const tri = [[-4, 2, 1, 0, 0], [4, 2, 0, 1, 0], [-4, 8, 0, 0, 1]];
  const kept = outside(tri, ring);
  assert.ok(Math.abs(kept.reduce((a, poly) => a + area(poly), 0) - (area(tri) - 6)) < 1e-6, 'all of it but the part in the lot');
  for (const poly of kept) for (const q of poly) { assert.ok(q[0] <= 1e-9, 'nothing kept inside'); assert.ok(Math.abs(q[2] + q[3] + q[4] - 1) < 1e-9, 'weights on the corners'); }
  assert.equal(outside([[-5, 0, 1, 0, 0], [-1, 0, 0, 1, 0], [-3, 4, 0, 0, 1]], ring), null, 'one wholly outside is left as it is');
  assert.deepEqual(outside([[2, 2, 1, 0, 0], [6, 2, 0, 1, 0], [4, 6, 0, 0, 1]], ring), [], 'one wholly inside goes');
});

// ---- 2026-11-28: damage from the bodies' own meeting, glass, and a struck person as a body ----------
import { STRUCK, STRUCK_CLIPS, STRUCK_PHASES, glassBroken, glassOf, glassPanes, struckBy, struckPose } from '../docs/city/crash.mjs';

test('a blow worked out by the engine marks the car by its crush, not its speed; a pole leaves a notch, a wall the whole width', () => {
  const wall = impactOn(null, { zone: 'front', level: 0.5, wide: 1, glass: [] }), pole = impactOn(null, { zone: 'front', level: 0.5, wide: 0.15, bias: 0.3, glass: [{ pane: 'windscreen', how: 'cracked' }] });
  assert.equal(damageLevel(wall), 'crumpled'); assert.equal(wall.front, 0.5); assert.equal(glassBroken(wall), false);
  assert.deepEqual(pole.glass, [1, 0, 0, 0]); assert.notEqual(damageKey(wall), damageKey(pole));
  assert.equal(damageLevel(impactOn(null, { zone: 'left', level: 0, scratched: true })), 'scratched');
  assert.equal(damageLevel(impactOn(null, { zone: 'left', level: 0 })), 'new', 'a fence that marks nothing leaves nothing');
  // The notch: pushed in most where the pole was, least at the far corner; the wall pushes all of it.
  const pos = box(), a = crumple(pos, DIMS, wall), b = crumple(pos, DIMS, pole);
  const noseAt = (arr, x) => { let m = Infinity; for (let i = 0; i < pos.length; i += 3) if (Math.abs(pos[i] - x) < 0.02 && pos[i + 2] < -2.4 && pos[i + 1] > 0.5 && pos[i + 1] < 0.7) m = Math.min(m, arr[i + 2] - pos[i + 2]); return m; };
  assert.ok(noseAt(b, 0.23) > 1.8 * noseAt(b, -0.92), `notch ${noseAt(b, 0.23)} vs far corner ${noseAt(b, -0.92)}`);
  assert.ok(Math.abs(noseAt(a, 0.23) - noseAt(a, -0.92)) < 0.35 * noseAt(a, 0.23));
  // By speed alone (the city's own cars) a side pushed well in still loses its pane.
  assert.equal(impactOn(null, { zone: 'left', speed: 12 }).glass[2], 1);
  assert.equal(impactOn(null, { zone: 'front', speed: 6 }).glass[0], 0);
});

test('the glass: tempered panes that went are gone from the body, a cracked windscreen stays and is crazed', () => {
  // A glasshouse: a windscreen and a rear pane across, a pane each side, two triangles each.
  const quad = (p) => p.flat();
  const pos = Float32Array.from([
    ...quad([[-0.7, 0.9, -0.8], [0.7, 0.9, -0.8], [0.7, 1.35, -0.3], [-0.7, 1.35, -0.3]]),   // windscreen
    ...quad([[-0.7, 0.9, 1.6], [0.7, 0.9, 1.6], [0.7, 1.35, 1.2], [-0.7, 1.35, 1.2]]),        // rear
    ...quad([[-0.85, 0.9, -0.2], [-0.85, 0.9, 1.0], [-0.8, 1.3, 1.0], [-0.8, 1.3, -0.2]]),     // left
    ...quad([[0.85, 0.9, -0.2], [0.85, 0.9, 1.0], [0.8, 1.3, 1.0], [0.8, 1.3, -0.2]]),         // right
  ]);
  const index = Uint16Array.from([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 8, 9, 10, 8, 10, 11, 12, 13, 14, 12, 14, 15]);
  assert.deepEqual([...glassPanes(pos, index, DIMS)], [0, 0, 1, 1, 2, 2, 3, 3]);
  assert.deepEqual(glassOf(pos, index, DIMS, newDamage()), { index: null, crazed: null, shards: [] });
  const side = glassOf(pos, index, DIMS, impactOn(null, { zone: 'left', level: 0.4, glass: ['left'] }));
  assert.equal(side.index.length, 18, 'the left pane is gone, the rest kept'); assert.equal(side.crazed, null); assert.equal(side.shards.length, 6);
  assert.ok(![...side.index].some((i) => i >= 8 && i < 12));
  const screen = glassOf(pos, index, DIMS, impactOn(null, { zone: 'front', level: 0.9, glass: ['windscreen'] }));
  assert.equal(screen.index, null, 'laminated: it cracks and holds');
  assert.ok(screen.crazed[3] > 0.2 && screen.crazed[4 * 5 + 3] === 0, 'crazed on the windscreen only');
});

test('a person struck is a body: what happens follows where the front meets them, their height and the speed', () => {
  const low = { bonnet_edge_m: 0.75, bonnet_m: 1.15, kg: 1500 }, van = { bonnet_edge_m: 1.2, bonnet_m: 0.55, kg: 2800 }, bus = { bonnet_edge_m: 2, bonnet_m: 0.05, kg: 13000 };
  const k = (o) => struckBy(o).kind;
  assert.equal(k({ speed: 1, vehicle: low }), 'nudge');
  assert.equal(k({ speed: 3, vehicle: low }), 'knock');
  assert.equal(k({ speed: 9, vehicle: low }), 'wrap');
  assert.equal(k({ speed: 9, vehicle: low, offset: 0.9 }), 'fender_vault');
  assert.equal(k({ speed: 18, vehicle: low, braking: false }), 'roof_vault');
  assert.equal(k({ speed: 18, vehicle: low, braking: true }), 'wrap');
  // A front as tall as their centre of mass throws them ahead; slowly, it knocks them down and goes over.
  assert.equal(k({ speed: 9, vehicle: van }), 'forward'); assert.equal(k({ speed: 9, vehicle: bus }), 'forward'); assert.equal(k({ speed: 3, vehicle: bus }), 'run_under');
  // A child is thrown ahead by a bonnet an adult would be wrapped over.
  assert.equal(k({ speed: 9, vehicle: low, person: { height_m: 1.15, kg: 22 } }), 'forward');
  // The head: on the bonnet at town speed in a long-bonneted car, the windscreen faster (the wrap-around distance grows).
  assert.equal(struckBy({ speed: 4.5, vehicle: { ...low, bonnet_m: 1.4 } }).head_on, 'bonnet');
  const fast = struckBy({ speed: 13.4, vehicle: low });
  assert.equal(fast.head_on, 'windscreen'); assert.equal(fast.cracks_windscreen, true);
  assert.ok(fast.wad_m > 1.75 && fast.wad_m <= 1.35 * 1.75);
  // How far: more with speed; at 30 mph, braking, about 12-18 m from where they stood (Searle; Wood).
  assert.ok(fast.thrown_m > 11 && fast.thrown_m < 19, `thrown ${fast.thrown_m}`);
  assert.ok(struckBy({ speed: 9, vehicle: low }).thrown_m < fast.thrown_m && struckBy({ speed: 6, vehicle: low }).thrown_m < struckBy({ speed: 9, vehicle: low }).thrown_m);
  // Thrown ahead, the slide is Searle's: v^2 (1 + mu^2) / (2 mu g) within a third.
  const ahead = struckBy({ speed: 9, vehicle: bus });
  assert.ok(Math.abs(ahead.thrown_m - ahead.searle_m) < 0.35 * ahead.searle_m, `${ahead.thrown_m} vs ${ahead.searle_m}`);
  assert.equal(ahead.lying, 'prone'); assert.equal(fast.lying, 'supine'); assert.equal(struckBy({ speed: 9, vehicle: low, offset: -0.9 }).lying, 'side');
});

test('the struck body is carried, flies, slides and lies still: one continuous path, the clip in step with it', () => {
  for (const o of [{ speed: 9 }, { speed: 13.4 }, { speed: 9, vehicle: { bonnet_edge_m: 2, bonnet_m: 0.05, kg: 13000 } }, { speed: 10, offset: 0.9 }, { speed: 3 }, { speed: 18, braking: false }]) {
    const plan = struckBy(o);
    let last = struckPose(plan, 0), top = 0;
    assert.equal(last.along, 0); assert.ok(Math.abs(last.lift) < 0.02, 'starts standing');
    for (let t = 0.02; t <= plan.t.end + 0.5; t += 0.02) {
      const q = struckPose(plan, t);
      assert.ok(q.along >= last.along - 1e-6, `${plan.kind}: never back toward the car (${t.toFixed(2)})`);
      assert.ok(q.along - last.along < plan.speed * 0.02 * 1.3 + 0.02, `${plan.kind}: no jump at ${t.toFixed(2)}: ${q.along - last.along}`);
      assert.ok(Math.abs(q.pelvis - last.pelvis) < 0.2, `${plan.kind}: no jump in height at ${t.toFixed(2)}`);
      assert.ok(q.u >= last.u - 1e-9 && q.u <= 1, 'the clip only runs on');
      assert.ok(q.pelvis >= STRUCK.lying_m - 1e-9);
      top = Math.max(top, q.pelvis); last = q;
    }
    assert.equal(last.done, true); assert.ok(Math.abs(last.along - plan.thrown_m) < 1e-6);
    assert.ok(Math.abs(last.pelvis - STRUCK.lying_m) < 1e-9, 'lying on the road at the end'); assert.equal(last.u, 1);
    if (plan.kind === 'wrap') { assert.ok(top > 0.9, 'up on the bonnet'); assert.equal(struckPose(plan, plan.t.a + 0.01).carried, true); }
  }
  // A nudge leaves them standing.
  const nudge = struckBy({ speed: 0.8 });
  assert.equal(nudge.stands, true); assert.ok(Math.abs(struckPose(nudge, 2).lift) < 1e-9);
});

test('the limbs follow: they are not set, they trail the trunk, overshoot and settle; a wrap ends on the back, thrown ahead on the face', () => {
  const wrap = STRUCK_CLIPS.StruckWrap, ahead = STRUCK_CLIPS.StruckForward, vault = STRUCK_CLIPS.StruckVault;
  assert.ok(Math.abs(wrap.at(1).pitch + Math.PI / 2) < 0.02 && Math.abs(ahead.at(1).pitch - Math.PI / 2) < 0.02 && Math.abs(vault.at(1).roll - Math.PI / 2) < 0.02);
  for (const c of [wrap, ahead, vault]) {
    assert.ok(c.frames >= 24 && c.duration > 1);
    const a0 = c.at(0);
    assert.ok(Math.abs(a0.pitch) < 1e-9 && Math.abs(a0.armL_swing) < 0.05 && Math.abs(a0.legL_knee) < 0.1, 'starts as they stood');
    // Not a stiff figure: over the clip every limb moves through a good angle, and the two sides differ.
    for (const limb of ['armL_swing', 'armR_swing', 'legL_swing', 'legR_swing', 'legL_knee', 'armR_elbow']) {
      let lo = Infinity, hi = -Infinity;
      for (let u = 0; u <= 1; u += 0.02) { const v = c.at(u)[limb]; lo = Math.min(lo, v); hi = Math.max(hi, v); assert.ok(Number.isFinite(v)); }
      assert.ok(hi - lo > 0.35, `${limb} moves ${(hi - lo).toFixed(2)} rad`);
    }
    assert.ok(Math.abs(c.at(0.5).armL_swing - c.at(0.5).armR_swing) > 0.1);
    // Still at the end.
    assert.ok(Math.abs(c.at(1).armL_swing - c.at(0.97).armL_swing) < 0.1);
    // Within what joints allow.
    for (let u = 0; u <= 1; u += 0.05) { const f = c.at(u); assert.ok(f.legL_knee >= -1e-9 && f.legR_knee <= 2.45 && f.armL_elbow >= -1e-9 && Math.abs(f.neck) <= 0.9); }
  }
  // They trail: as the trunk is thrown back onto the bonnet the arms are behind where they will come to rest.
  assert.ok(wrap.at(0.1).armL_swing < 0.6 * wrap.at(0.2).armL_swing);
  assert.deepEqual(Object.keys(STRUCK_PHASES), ['a', 'b', 'air', 'slide']);
});

test('someone hurt and out of sight is treated, billed to their own account and back on their day', async () => {
  const { NPC_TREATED } = await import('../docs/city/world.mjs');
  const now = Date.parse('2026-11-23T20:00:00Z'), w = new CityWorld(R, { now });
  w.cmd_join('me', { name: 'Me' });
  const vehicle = { id: 'veh:b', plate: '1ABC235', driver: 'npc:b', driverName: 'B', x: 10, z: 20, yaw: 0, where: { zone: 'front', bias: 0.4, at: 0 } };
  w.npcCollision({ id: 'c2', vehicle, target: { id: 'npc:q', name: 'Walker', kind: 'person', x: 10, z: 16 }, speed: 14 });
  const person = w.harm.get('npc:q');
  assert.ok(harmNow(person, now).down);
  const r = w.cmd_npc_treated('me', { ids: ['npc:q', 'npc:nobody', 'veh:b'] });
  assert.equal(r.treated.length, 1, 'only the hurt person');
  assert.equal(harmNow(person, now), null, 'mended: their day has them again');
  assert.equal(person.health, R.harm.npc_health);
  const bill = w.billing.bills?.get?.(r.treated[0].bill) || [...(w.billing.bills?.values?.() || [])].find((b) => b.id === r.treated[0].bill);
  assert.ok(r.treated[0].amount > 0 && r.treated[0].amount <= R.vitals.health.hospital_bill);
  if (bill) assert.equal(bill.payer, 'npc:q');
  // Treated once: asked again, nothing.
  assert.equal(w.cmd_npc_treated('me', { ids: ['npc:q'] }).treated.length, 0);
  assert.ok(NPC_TREATED.unseen_ms === 2000);
});
