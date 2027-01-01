// What you do in Unreal, through the sidecar's own books and their guard, kept, and still there after a restart (docs/221-abilities.md).
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadCity } from "../server/city/http.mjs";
import { LiveAble } from "../server/live/able.mjs";
import { LiveEconomy } from "../server/live/economy.mjs";

const { R, canon } = loadCity();
test("run, jump, climb, swim, ride: learned, saved, and there again after a restart", async () => {
  const dir = mkdtempSync(join(tmpdir(), "kerbside-able-")), at = { ms: Date.UTC(2026, 11, 17, 21) }, open = () => new LiveEconomy({ R, canon, state: join(dir, "state"), now: () => at.ms });
  try {
    let e = open(), me = { x: -1455, z: -339 }; e.setPosition(me.x, me.z); assert.ok((await e.ensureJoined()).ok); let p = (await e.read()).player; const errors = [];
    const A = new LiveAble({ R, self: () => p, now: () => at.ms, send: async (c, a) => { const o = await e.command(c, a), r = o?.result || {}; if (!o?.ok || r.ok === false) errors.push(r.error || o?.error); p = (await e.read()).player; } });
    const go = async (speed, s, more) => { for (let t = 0; t < s; t += 0.5) { at.ms += 500; me = { x: me.x + speed * 0.5 * (Math.floor(at.ms / 20_000) % 2 ? 1 : -1), z: me.z }; e.setPosition(me.x, me.z); A.step(0.5, { ...me, speed, ...more }); for (let i = 0; i < 400 && A.busy; i += 1) await new Promise((ok) => setImmediate(ok)); } };
    await go(4.29, 30); await go(3, 10, { did: { jumps: 0, leaps: 0, climbs: 0, rise: 0 } }); await go(3, 10, { did: { jumps: 2, leaps: 2, climbs: 1, rise: 1.8 } }); await go(1.5, 20, { how: "dive" }); await go(5, 20, { ride: "bike", free: false });
    assert.deepEqual(errors, []); const s = { ...p.abilities.skill }; for (const k of ["running", "sprinting", "jumping", "climbing", "swimming", "cycling"]) assert.ok(s[k] > 10, `${k} ${s[k]}`); assert.equal(s.driving, 10);
    const faked = await e.command("exert", { seconds: 60, sprint_s: 60, run_m: 1e9, climbs: [{ rise: 1e9 }], energy: -50 }); assert.ok(faked.ok); p = (await e.read()).player; assert.ok(p.abilities.skill.running < s.running + 0.5 && p.abilities.skill.climbing < s.climbing + 1);
    const kept = { ...p.abilities.skill }; e = open(); e.setPosition(me.x, me.z); await e.ensureJoined(); const q = (await e.read()).player; assert.deepEqual(q.abilities.skill, kept); assert.equal(q.id, p.id);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
