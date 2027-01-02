// The real city with the racing club in it, and somebody who drives (for tests/live_race*.test.mjs): every built square, its own
// books, its traffic; the player is moved as Unreal would say it, by racing.mjs Practice.
import { loadCity } from "../server/city/http.mjs";
import { frameOf, loadDistrict } from "../server/live/district.mjs";
import { LiveEconomy } from "../server/live/economy.mjs";
import { GROUND_DIR, readGround } from "../server/live/ground.mjs";
import { LivePlay } from "../server/live/play.mjs";
import { LiveCity } from "../server/live/sim.mjs";
import { Practice } from "../docs/city/racing.mjs";

const { R, canon } = loadCity(), ground = readGround(GROUND_DIR, frameOf(canon.projection)), district = loadDistrict({ R, canon, area: "built", ground, log: () => {} }); canon.extend(district.places);
export { R };
export async function raceCity({ x = -1700, z = -929.4, t0 = Date.UTC(2026, 11, 17, 21, 0), seed = 1, voices = null } = {}) {
  let s = seed; const random = () => (s = (s * 16807) % 2147483647) / 2147483647;
  // (The talk goes by the machine's own clock: here that is the city's.)
  const at = { ms: t0 }; Object.defineProperty(performance, "now", { configurable: true, writable: true, value: () => at.ms - t0 + 1000 });
  const economy = new LiveEconomy({ R, canon, state: null, now: () => at.ms }), rec = {}, sent = [];
  const live = new LiveCity({ R, district, ground, now: () => at.ms, transit: false, log: () => {} });
  const play = (live.play = new LivePlay({ voices, R, live, now: () => at.ms, random, self: () => rec.player, world: () => rec.world, home: () => null,
    send: async (command, args) => { economy.setPosition(play.focus().x, play.focus().z); const out = await economy.command(command, args), r = out.result || {}; sent.push([command, args, { ...r, ok: Boolean(out.ok), error: r.error || out.error }]); return { ...r, ok: Boolean(out.ok) && r.ok !== false, error: r.error || out.error }; } }));
  play.fresh = async () => { const r = await economy.read(); rec.player = r.player; rec.world = r.world; }; play.race.quick = true;
  const notes = [], notify = play.notify.bind(play); play.notify = (t) => { notes.push(t); return notify(t); };
  const you = { x, z, yaw: -1.412, speed: 0, driving: false };
  const C = { economy, at, live, play, notes, rec, sent, you, drive: null,
    //: ``n`` steps of a tenth of a second. Who drives (``drive``) is moved by his own law; who walks goes the way he faces.
    step: async (n = 1, each = null) => {
      for (let i = 0; i < n; i += 1) {
        const put = play.race.put; if (put && put.n !== C.putN) { C.putN = put.n; Object.assign(you, { x: put.x, z: put.z, yaw: put.yaw, speed: 0, driving: true }); C.drive = null; }
        if (play.race.cut && C.putN === play.race.cut.n) await play.act({ act: "race_ready", n: play.race.cut.n });
        const race = play.race.race; if (race?.racing && C.skill) { if (C.drive?.race !== race || C.leg !== race.leg) { C.drive = new Practice(race, C.skill, 3); C.leg = race.leg; } const e = C.drive.step(0.1, play.race.others()); Object.assign(you, { x: e.x, z: e.z, yaw: e.yaw, speed: e.v }); }
        else if (!you.driving) { you.x += -Math.sin(you.yaw) * you.speed * 0.1; you.z += -Math.cos(you.yaw) * you.speed * 0.1; }
        else if (!race?.racing) you.speed = Math.max(0, you.speed - 0.6);
        Object.assign(live.player, { x: you.x, z: you.z, y: 7.9, yaw: you.yaw, speed: you.speed, driving: you.driving, said: at.ms });
        live.step(at.ms); at.ms += 100; await null; if (i % 5 === 0) await new Promise((r) => setImmediate(r)); if (each && each(i) === false) return i;
      }
      return n;
    },
    until: async (f, most = 600) => { for (let i = 0; i < most; i += 1) { if (f()) return true; await C.step(1); } return Boolean(f()); } };
  Object.assign(live.player, { x, z, y: 7.9, yaw: you.yaw, speed: 0, driving: false, said: at.ms }); Object.assign(play.at, { x, z, y: 7 }); economy.setPosition(x, z); await economy.ensureJoined(); await play.fresh(); await play.bar.loading; await C.step(3);
  return C;
}
//: A car of your own, paid for, at the kerb near you.
export async function withCar(C, model = "sedan.sonata") {
  const E = C.economy, L = await E.authority.liveWorld(); L.world.ledger.mint(L.world.players.get(C.rec.player.id).account, 10_000_000, "external_trade", { kind: "test", memo: "test", at: L.world.now, key: "test:car" }); await E.authority.commit(L.version, L.world, L.srv, null);
  // (Everybody begins at one place: so much time as the way from there to here takes.)
  C.at.ms += 1_800_000; C.economy.setPosition(C.you.x, C.you.z); await C.play.fresh();
  const r = await C.play.cars.buy(model, 0); if (!r.ok) throw new Error(r.error); await C.play.fresh(); C.play.cars.at = -Infinity; C.play.cars.read(); return r.vehicle;
}
