// Every course driven in the real city with its traffic, by somebody of a given skill (docs/222-racing.md):
//     node tools/race/drive.mjs <course> [skill,skill,...] [races won before: who comes is then as good as that]
// One line for each race: where you came in, by whose threshold you should have, the nearest the racers came to anything, how long
// anybody stood still, and how many cars of the city stood about the course a minute later against before.
import { fileURLToPath } from "node:url";

import { raceCity, withCar } from "../../tests/race-city.mjs";
import { RACE_PLACES } from "../../docs/city/race-places.mjs";

//: ``most``: ended after so many tenths of a second, wherever it is by then. ``calm``: so many of them let go by before and after, to count
//: the cars that stand. Each race: {line: what is printed, told: the race as it was told last, people, hit, far}.
export async function drive(id, { skills = [0.6, 0.75, 0.9], won = 0, most = 6000, calm = 200, say = console.log } = {}) {
  const place = RACE_PLACES.find((c) => c.id === id), out = [];
  const C = await raceCity({ x: place.x, z: place.z }), P = C.play, L = P.race; await withCar(C); await C.play.send("race_join", { npc: { id: "npc:test", name: "Test Founder" }, yes: true }); await P.fresh(); L.answer = true;
  if (won) Object.defineProperty(L, "rec", { get: () => { const r = P.self()?.racing; return r ? { ...r, wins: won, races: won + 3 } : null; } });
  const stood = () => C.live.vehicles.filter((v) => !v.parked && !v.hidden && !v.wrecked && (v.speed || 0) < 0.3 && (L.by(v.x, v.z)?.d ?? 99) < 25).length;
  await P.act({ act: "car", id: P.cars.read()[0].id }); C.you.driving = true;
  for (const skill of skills) {
    C.skill = skill; L.ride = P.car.vehicle; L.course = L.courseOf(place.legs[0]); let before = 0; for (let i = 0; i < calm / 10; i += 1) { await C.step(10); before += stood() / (calm / 10); }
    await L.join(id, { over: false, street: place.street }); await C.until(() => L.phase === "ready" || L.phase === "race", 400); if (L.phase === "ready") { await C.until(() => P.choices.is("race"), 100); await P.act({ act: "choose", id: "race" }); }
    const still = new Map(); let hit = 0, close = 99, slowed = 0, far = 0, wide = 0, asked = 0, onIt = 0, n = 0, least = 99; const t0 = Date.now(), R = L.race, hits = new Map();
    await C.step(most, () => {
      if (L.phase !== "race" || !["race", "between", "done"].includes(R.state)) return L.phase === "race" || L.phase === "cut"; n += 1; slowed += L.slow?.size || 0; const others = L.others().filter((o) => o.length > 1);
      for (const e of R.entrants) { if (e.time !== null) continue; still.set(e.id, e.v < 0.5 && R.clock > 3 ? (still.get(e.id) || 0) + 0.1 : 0); if (Math.abs(still.get(e.id) - 2.5) < 0.05) { const o = C.live.vehicles.filter((v) => !v.hidden && Math.hypot(v.x - e.x, v.z - e.z) < 12).map((v) => `${v.id.slice(0, 18)} ${v.parked ? "parked" : v.held || "drives"} ${Math.hypot(v.x - e.x, v.z - e.z).toFixed(1)} m v ${(v.speed || 0).toFixed(1)} along ${(Math.sin(v.yaw) * Math.sin(e.yaw) + Math.cos(v.yaw) * Math.cos(e.yaw)).toFixed(1)} ahead ${((v.x - e.x) * -Math.sin(e.yaw) + (v.z - e.z) * -Math.cos(e.yaw)).toFixed(1)} ${L.slow?.get(v.id) ?? "free"}`); console.log(`   ${e.name} stands at ${Math.round(e.s)} m (${Math.round(e.x)}, ${Math.round(e.z)}), off ${e.off.toFixed(1)}: ${o.join("; ")}; in its way ${others.concat(R.entrants.filter((q) => q !== e)).filter((o) => Math.hypot(o.x - e.x, o.z - e.z) < 16).map((o) => `${o.id || o.model || "one"} ${Math.hypot(o.x - e.x, o.z - e.z).toFixed(1)} m at ${R.course.near(o.x, o.z, e.s, 14, 50).s.toFixed(0)} v ${(o.v || 0).toFixed(1)}`).join("; ")}; people ${P.people.filter((q) => Math.hypot(q.x - e.x, q.z - e.z) < 10).length}`); } least = Math.min(least, R.clock > 6 ? e.v : 99); far = Math.max(far, Math.max(0, ...[still.get(e.id)])); const q = R.course.at(e.s); wide = Math.max(wide, Math.abs(e.off ?? 0) - (e.off > 0 ? q.right : q.left));
        for (const o of others) { const dx = o.x - e.x, dz = o.z - e.z, fx = -Math.sin(e.yaw), fz = -Math.cos(e.yaw), a = Math.abs(dx * fx + dz * fz) - (o.length + 4.6) / 2, b = Math.abs(dx * -fz + dz * fx) - (o.width + 1.85) / 2; if (a < 0 && b < 0) { hit += 1; hits.set(e.kind, (hits.get(e.kind) || 0) + 1); } } }
      if (P.choices.is("race_back")) { asked += 1; if (asked % 30 === 1) P.act({ act: "choose", id: "back" }); } onIt += others.length; return true;
    });
    const people = C.notes.splice(0).filter((q) => /^You hit/.test(q)).length, T = R.told(), by = R.rivals.map((e) => `${e.name} ${Math.round(e.beats)}`).join(" "); if (T.time !== null && R.me.time !== null) await C.until(() => L.result, 50);
    P.choices.close?.(); L.stop(); L.course = L.courseOf(place.legs[0]); await C.step(calm * 3); let after = 0; for (let i = 0; i < calm / 10; i += 1) { await C.step(10); after += stood() / (calm / 10); }
    const line = `${id} skill ${skill}: place ${T.place} of ${T.of} in ${T.time.toFixed(1)} s (${(T.average * 2.237).toFixed(0)} mph; needs ${by}) | ${T.board.map((b) => `${b.me ? "you" : b.name} ${b.time?.toFixed(1) ?? "-"}`).join(", ")} | people hit ${people} | in others ${hit} ticks ${JSON.stringify([...hits])} stood ${far.toFixed(1)} s wide ${wide.toFixed(1)} back ${Math.ceil(asked / 30)} | cars near ${(onIt / n).toFixed(1)} giving way ${(slowed / n).toFixed(1)} | standing before ${before.toFixed(1)} after ${after.toFixed(1)} | ${((Date.now() - t0) / 1000).toFixed(0)} s`; say(line); out.push({ line, told: T, people, hit, far, s: R.me.s });
  }
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await drive(process.argv[2], { ...(process.argv[3] ? { skills: process.argv[3].split(",").map(Number) } : {}), won: Number(process.argv[4]) || 0 }); process.exit(0);
}
