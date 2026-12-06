// Nobody walks backwards (docs/city/stride.mjs): a body that turns round and steps the way it faces.
import assert from "node:assert/strict";
import test from "node:test";
import { STRIDE, strideStep } from "../docs/city/stride.mjs";

const fwd = (yaw) => [-Math.sin(yaw), -Math.cos(yaw)];
//: Runs a person whose place goes ``path(t)`` for ``secs``, returns each frame's body and step.
function run(path, secs, { dt = 1 / 60, speed = 1.35, start } = {}) {
  let st = start ? { ...start } : null;
  const frames = [];
  for (let t = 0; t <= secs; t += dt) {
    const e = path(t);
    const was = st ? { x: st.x, z: st.z } : null;
    st = strideStep(st, { moving: true, speed, ...e }, dt, speed);
    if (was) frames.push({ t, st: { ...st }, mx: st.x - was.x, mz: st.z - was.z });
  }
  return frames;
}

test("a walker going straight faces the way they go and keeps up", () => {
  const f = run((t) => ({ x: 0, z: -1.35 * t, yaw: 0 }), 5);
  const last = f.at(-1);
  assert.ok(Math.abs(last.st.yaw) < 0.05);
  assert.ok(Math.hypot(last.st.x, last.st.z + 1.35 * 5) < 0.6, "within a stride of where they are");
});

test("never a step backwards or sideways: every step is along the way the body faces", () => {
  // Their place doubles back half way (a crossing's path turning back, a detour undone).
  const f = run((t) => ({ x: 0, z: t < 3 ? -1.35 * t : -1.35 * 3 + 1.35 * (t - 3), yaw: t < 3 ? 0 : Math.PI }), 7);
  for (const q of f) {
    const m = Math.hypot(q.mx, q.mz);
    if (m < 1e-4) continue;
    const [fx, fz] = fwd(q.st.yaw);
    assert.ok((q.mx * fx + q.mz * fz) / m > 0.999, `at ${q.t.toFixed(2)} s a step ${(q.mx * fx + q.mz * fz) / m} off the facing`);
  }
  // They stopped, turned round and went back.
  const back = f.at(-1);
  assert.ok(Math.abs(Math.abs(back.st.yaw) - Math.PI) < 0.1, `facing ${back.st.yaw}`);
  assert.ok(back.st.z > -1.35 * 3 + 2, "on their way back");
  const slowest = Math.min(...f.filter((q) => q.t > 3 && q.t < 4.5).map((q) => q.st.v));
  assert.ok(slowest < STRIDE.pivot_below_ms, "nearly stopped to turn round");
});

test("the faster they go, the wider they turn", () => {
  const rate = (v) => {
    // Going -z at speed v; their place turns a right angle to +x.
    const st = { x: 0, z: 0, yaw: 0, v };
    const after = strideStep({ ...st }, { x: 3, z: 0, yaw: -Math.PI / 2, moving: true, speed: v }, 0.1, v);
    return Math.abs(after.yaw) / 0.1;
  };
  const walk = rate(1.35), run_ = rate(3.5);
  assert.ok(walk / 1.35 > run_ / 3.5, "turn radius widens with speed");
  assert.ok(rate(0.1) >= STRIDE.pivot_rad_s - 1e-9, "on the spot when nearly stopped");
});

test("someone far from their body (a teleport, just come into view) is put there", () => {
  const st = strideStep({ x: 0, z: 0, yaw: 0, v: 1 }, { x: 20, z: 0, yaw: 1, moving: true }, 1 / 60);
  assert.deepEqual([st.x, st.z, st.yaw], [20, 0, 1]);
});

// ---- 2026-12-02: the shaking, the loops, walls and cars ---------------------------------------------
{
  const { strideStep: step, STRIDE: S } = await import("../docs/city/stride.mjs");
  const lcg = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const turnsBack = (yaws, least = 0.03) => { let n = 0; for (let i = 2; i < yaws.length; i += 1) { const a = yaws[i - 1] - yaws[i - 2], b = yaws[i] - yaws[i - 1]; if (a * b < 0 && Math.abs(a) > least && Math.abs(b) > least) n += 1; } return n; };

  test("someone standing whose place wanders a hand's width does not shake: no turning to and fro, no walk-stand flicker", () => {
    for (const fps of [60, 15, 7]) {
      const r = lcg(7), dt = 1 / fps;
      let st = step(null, { x: 0, z: 0, yaw: 1, moving: false }, dt);
      const yaws = [], moving = [];
      for (let i = 0; i < fps * 20; i += 1) {
        // The place asked for: within 20 cm, a facing that wobbles a little, "moving" now and then.
        const e = { x: (r() - 0.5) * 0.4, z: (r() - 0.5) * 0.4, yaw: 1 + (r() - 0.5) * 0.2, moving: r() < 0.3, speed: 1.3 };
        st = step(st, e, dt);
        yaws.push(st.yaw); moving.push(Boolean(st.moving));
      }
      assert.equal(turnsBack(yaws), 0, `${fps} fps: turns back`);
      assert.ok(Math.max(...yaws) - Math.min(...yaws) < 0.2, `${fps} fps: facing held`);
      let flips = 0; for (let i = 1; i < moving.length; i += 1) if (moving[i] !== moving[i - 1]) flips += 1;
      assert.ok(flips <= 20 / S.moving_hold_s / 4, `${fps} fps: ${flips} walk-stand changes in 20 s`);
    }
  });

  test("a standing person's place a step away is a step, facing as they were; further, they turn and walk", () => {
    let st = step(null, { x: 0, z: 0, yaw: 0, moving: false }, 1 / 60);
    for (let i = 0; i < 120; i += 1) st = step(st, { x: 0.4, z: 0, yaw: 0, moving: false }, 1 / 60);
    assert.ok(Math.hypot(st.x - 0.4, st.z) < 0.05, "got there");
    assert.ok(Math.abs(st.yaw) < 1e-6, "without turning");
    let turned = 0;
    for (let i = 0; i < 240; i += 1) { st = step(st, { x: 3, z: 0, yaw: 0, moving: true, speed: 1.3 }, 1 / 60); turned = Math.max(turned, Math.abs(st.yaw)); }
    assert.ok(Math.hypot(st.x - 3, st.z) < 0.1);
    assert.ok(Math.abs(turned - Math.PI / 2) < 0.2, "turned to walk it");
  });

  test("nobody circles a place beside them, and nobody is drawn at twice their pace", () => {
    // Running north; their place is suddenly 0.8 m to their right.
    let st = { x: 0, z: 0, yaw: 0, v: 3.5, going: true, moving: true, since: 1 };
    let path = 0, top = 0;
    for (let i = 0; i < 60 * 6; i += 1) { const px = st.x, pz = st.z; st = step(st, { x: 0.8, z: 0, yaw: 0, moving: true, speed: 3.5 }, 1 / 60, 3.5); path += Math.hypot(st.x - px, st.z - pz); }
    assert.ok(Math.hypot(st.x - 0.8, st.z) < 0.1, "reached it");
    assert.ok(path < 4, `went ${path.toFixed(1)} m to a place 0.8 m away`);
    st = step(null, { x: 0, z: 0, yaw: 0, moving: true, speed: 1.3 }, 1 / 60, 1.3);
    for (let i = 0; i < 60 * 5; i += 1) { st = step(st, { x: 0, z: -(i / 60) * 1.3 - 3, yaw: 0, moving: true, speed: 1.3 }, 1 / 60, 1.3); top = Math.max(top, st.v); }
    assert.ok(top <= 1.3 * (1 + S.catch_up) + 0.01 && S.catch_up <= 0.5, `top ${top.toFixed(2)} m/s`);
  });

  test("a body walks into no wall and no car: along it, or stopped a step back", () => {
    // A wall across the way at z = -2 (everything beyond is solid).
    const open = (x, z) => z > -2;
    let st = step(null, { x: 0, z: 0, yaw: 0, moving: true, speed: 1.3 }, 1 / 60, 1.3);
    for (let i = 0; i < 60 * 6; i += 1) st = step(st, { x: 0, z: -3.5, yaw: 0, moving: true, speed: 1.3 }, 1 / 60, 1.3, S, open);
    assert.ok(st.z > -2, `stopped at the wall: z ${st.z.toFixed(2)}`);
    assert.equal(st.blocked, true); assert.equal(Boolean(st.moving), false);
    // Stood there: not knocking at it.
    const z0 = st.z; let wobble = 0;
    for (let i = 0; i < 60 * 4; i += 1) { st = step(st, { x: 0, z: -3.5, yaw: 0, moving: true, speed: 1.3 }, 1 / 60, 1.3, S, open); wobble = Math.max(wobble, Math.abs(st.z - z0)); }
    assert.ok(wobble < 0.02, `wobble ${wobble.toFixed(3)} m`);
    // Going at it on the slant: carried along it.
    st = step(null, { x: 0, z: 0, yaw: 0, moving: true, speed: 1.3 }, 1 / 60, 1.3);
    for (let i = 0; i < 60 * 8; i += 1) st = step(st, { x: 2.6, z: -2.8, yaw: 0, moving: true, speed: 1.3 }, 1 / 60, 1.3, S, open);
    assert.ok(st.z > -2 && st.x > 2, `along the wall: ${st.x.toFixed(1)}, ${st.z.toFixed(1)}`);
  });
}

test("nobody circles: whatever their place does, a body never walks more than a part-turn round it", () => {
  // The worst places a body can be given: beside it inside its turning circle at a run; going
  // round it; jumping from side to side; dead behind. Seeded, so the same every time.
  let seed = 12345;
  const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 4294967296; };
  const cases = [
    ["beside it at a run", () => ({ x: 0.9, z: 0.2, yaw: 0, moving: true, speed: 3.5 }), 3.5],
    ["circling the body", (t) => ({ x: Math.cos(t * 2.2) * 0.8, z: Math.sin(t * 2.2) * 0.8, yaw: 0, moving: true, speed: 1.4 }), 1.4],
    ["side to side", (t) => ({ x: (Math.floor(t * 3) % 2 ? 0.7 : -0.7), z: -0.3, yaw: 0, moving: true, speed: 1.4 }), 1.4],
    ["dead behind", () => ({ x: 0, z: 1.2, yaw: 0, moving: true, speed: 1.4 }), 1.4],
    ["anywhere near, changing", (t) => { const k = Math.floor(t * 1.5); seed = 777 + k; return { x: (rnd() - 0.5) * 2.4, z: (rnd() - 0.5) * 2.4, yaw: 0, moving: true, speed: 2.2 }; }, 2.2],
  ];
  for (const [name, path, speed] of cases) {
    const frames = run(path, 20, { speed, start: { x: 0, z: 0, yaw: 0, v: speed, going: true, moving: true, since: 0 } });
    // Turning done while walking, between one gain on the place and the next: never a lap.
    let arc = 0, worst = 0, flips = 0, lastSign = 0, lastFlip = -1;
    for (let i = 1; i < frames.length; i += 1) {
      const a = frames[i - 1].st, b = frames[i].st;
      let d = b.yaw - a.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      const walked = Math.hypot(b.x - a.x, b.z - a.z);
      if (walked > 1e-4) arc += Math.abs(d); else arc = 0;
      worst = Math.max(worst, arc);
      // Standing and turning, the turn does not swing left then right.
      const sign = walked <= 1e-4 && Math.abs(d) > 1e-4 ? Math.sign(d) : 0;
      if (sign && lastSign && sign !== lastSign && i - lastFlip < 12) flips += 1;
      if (sign) { if (sign !== lastSign) lastFlip = i; lastSign = sign; }
    }
    assert.ok(worst < Math.PI * 1.9, `${name}: ${worst.toFixed(2)} rad walked round without stopping`);
    assert.ok(flips <= 2, `${name}: ${flips} quick swings while turning on the spot`);
  }
  assert.ok(STRIDE.orbit_rad < Math.PI);
});
