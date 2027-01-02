// What your car runs into, and what becomes of both (docs/220-cars.md). Unreal feels the blow -- it has the walls, the poles and the
// bodies -- and tells of each once; here it is worked out from both weights, how stiff each is where it was met and how fast they came
// together (docs/city/car-crash.mjs), put in the books, and the other car shoved off the way it was struck and turned by where it was
// struck (docs/city/impact-motion.mjs). What is on a car is told as a number, ``dmg``: Unreal asks for the rest once (car_damage).
//
//   act crash {n, what: "wall" | "post" | "car", id, at: [x, z, up], way: [x, z] (the way you were pushed, a unit), v (m/s together),
//              slip: [x, z] (you along it, m/s), me: [x, z, yaw], own (m/s), them: [x, z, yaw] (a car you left), lies: the same of the city's, heard: the sound has been played}   {ok, dmg, row?, harm?}
//   act shoved {id, lies: [x, z, yaw]}   one you pushed, as it slides and where it ends: Unreal keeps the cars out of each other (KerbsideCarContact.h)
//   act car_damage {id}   {ok, dmg, row: base64 of 288 x 9 x 4 halves (car-dents.mjs rowOf)}
//   drive()               {dmg, pace, pull, smoke, loud: the gain of what Unreal plays by itself (a crash, the tires)} of the one you are in, for the snapshot; stood() the same with its id of each you left
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ailsOf, blowOn, bodyFor, crushOf, CRUSH, damaged, harmOf, lineInto, marksFrom, metBy, repairOf, shellOf, shotAt, THINGS, wayInCar, zoneOfWay } from "../../docs/city/car-crash.mjs";
import { carName } from "../../docs/city/cars.mjs";
import { damageLevel } from "../../docs/city/crash.mjs";
import { halfOf, rowOf } from "../../docs/city/car-dents.mjs";
import { blowOf, slideOf } from "../../docs/city/impact-motion.mjs";
import { vehicleKg } from "../../docs/city/injury.mjs";
import { isWorkshop } from "../../docs/city/workshop.mjs";

const CATALOGUE = fileURLToPath(new URL("../../docs/object-catalogue.json", import.meta.url)), MPH = 2.2369;
//: A wreck from this speed (play.mjs contacts); under it the driver stops, looks, and goes on. How long a shove takes to be driven off.
const WRECK_MS = 7, STOP_MS = 8000, OFF_MS = 2500, NEAR_SHOP_M = 70, ASTRAY_M = 25, LEFT = 8;
const finite = (...v) => v.every((q) => Number.isFinite(q));

export class CarCrashes {
  constructor(play) { Object.assign(this, { play, R: play.R, speaks: false, units: new Map(), shoves: new Map(), revs: new WeakMap(), rev: 0, cat: null, told: false, last: 0 }); }
  get catalogue() { return (this.cat ||= JSON.parse(readFileSync(CATALOGUE, "utf8"))); }
  body(v) { return bodyFor(this.R, this.catalogue, v); }
  shell(row) { return shellOf(this.R, this.catalogue, row); }

  // ---- what is on a car ----------------------------------------------------------------------------
  //: Its record: yours in the register, the city's with its harm, one without either (a patrol car) kept here.
  record(id) { const w = this.play.world(); return w?.registry?.assets?.get(id)?.attrs || w?.harm?.get(id) || this.units.get(id) || null; }
  //: 0 as new; else a number that is another whenever there is more.
  dmg(id) { const d = this.record(id)?.damage; if (!d || damageLevel(d) === "new" && !d.marks?.length) return 0; if (!this.revs.has(d)) this.revs.set(d, (this.rev += 1)); return this.revs.get(d); }
  smoke(id) { const r = this.record(id); return r ? ailsOf(r.damage, r.condition ?? 100).smoke : 0; }
  row(id, v) {
    const r = this.record(id), b = this.body({ model: v?.model || r?.model || "sedan", shade: v?.shade ?? r?.shade ?? 0 }), d = r?.damage; if (!d) return null;
    const half = halfOf(rowOf(d.marks ? d : { ...d, marks: marksFrom(d, b.dims, b.body) }, b.dims, b.body)); return Buffer.from(half.buffer).toString("base64");
  }
  //: The same in so many words, which the next blow is added to in Unreal (KerbsideCarCrush.h).
  harm(id, v) { const r = this.record(id); return r?.damage ? harmOf(r.damage, this.body({ model: v?.model || r.model || "sedan", shade: v?.shade ?? r.shade ?? 0 })) : null; }
  //: A vehicle as it is drawn now, whoever's it is.
  find(id) { const P = this.play; return P.shownVehicles?.find((v) => v.id === id) || P.live.vehicles.find((v) => v.id === id) || P.live.buses?.find((b) => b.id === id && ((b.model = "bus"), true)) || null; }
  //: The one you ran into: a car you left is where Unreal has it (``them``: [x, z, yaw]), which alone has moved it.
  met(id, them, lies = null) { const q = this.find(id) || (this.play.had?.get(id) ? { id, ...this.play.had.get(id), parked: true } : null); if (q && Array.isArray(lies) && finite(...lies) && Math.hypot(lies[0] - q.x, lies[1] - q.z) < ASTRAY_M) return { ...q, x: lies[0], z: lies[1], yaw: lies[2], was: q };
    return q && Array.isArray(them) && finite(...them) ? { ...q, x: them[0], z: them[1], yaw: them[2], speed: 0, parked: true } : q && finite(q.x, q.z) ? q : null; }
  you() { const c = this.play.car, had = this.play.had?.get(c.vehicle), own = this.play.world()?.registry?.assets?.get(c.vehicle)?.attrs; return { id: c.vehicle, model: own?.model || had?.model || c.model, shade: own?.shade ?? had?.shade ?? 0, plate: c.plate, own: Boolean(own) }; }
  drive() { const c = this.play.car; if (!c.active || !c.vehicle) return null; const r = this.record(c.vehicle), a = ailsOf(r?.damage, r?.condition ?? 100); return { dmg: this.dmg(c.vehicle), ...a, loud: this.play.loud() }; }

  //: The same of those you got out of, which Unreal keeps where you left them: one put right at the shop is as new when you come out to it.
  stood() { const P = this.play; return [...P.taken || []].filter((id) => !P.car.active || id !== P.car.vehicle).slice(-LEFT).map((id) => { const r = this.record(id); return { id, dmg: this.dmg(id), ...ailsOf(r?.damage, r?.condition ?? 100) }; }); }

  async act(body) {
    if (body.act === "car_damage") { const v = this.find(String(body.id)) || (String(body.id) === this.play.car.vehicle ? this.you() : null), dmg = this.dmg(String(body.id)); return { ok: true, dmg, ...(dmg ? { row: this.row(String(body.id), v || this.play.had?.get(String(body.id))), harm: this.harm(String(body.id), v || this.play.had?.get(String(body.id))) } : {}) }; }
    if (body.act === "shoved") return this.shoved(body);
    return this.crash(body);
  }

  // ---- a blow ----------------------------------------------------------------------------------------
  async crash({ n = 0, what = "wall", id = null, at = [], way = [], v = 0, slip = [0, 0], me = [], own = 0, them = null, lies = null, heard = false }) {
    const P = this.play, c = P.car; if (!c.active || !finite(...at, ...way, ...me, v)) return { ok: false, error: "not driving" };
    const hard = Math.max(0, Math.min(45, v)), L = Math.hypot(way[0], way[1]) || 1, w = { x: way[0] / L, z: way[1] / L }, mine = this.you(), A = this.body(mine), a = { x: me[0], z: me[1], yaw: me[2] }, met = { x: at[0], z: at[1], y: at[2] ?? 0.55 }, s = { x: Number(slip[0]) || 0, z: Number(slip[1]) || 0 };
    const [nx, nz] = wayInCar(a, w.x, w.z), za = zoneOfWay(nx, nz), q = what === "car" ? this.met(String(id), them, lies) : null, rub = Math.hypot(s.x, s.z);
    if (hard < CRUSH.touch_ms && rub < 1.5) return { ok: true, dmg: this.dmg(mine.id) };
    // (Every blow that is told of is one of its own: Unreal's ``n`` begins at 1 again with each car, and the city takes the same name twice for the same blow sent twice.)
    const nth = `${Math.round(P.t0)}:${this.blows = (this.blows || 0) + 1}`;
    const lost = { mine: hard, other: 0 }; let where, other = null, B = null, zb = null, deep = [0, 0];
    if (q) {
      B = this.body(q); const o = { x: q.x, z: q.z, yaw: q.yaw || 0 }, [ox, oz] = wayInCar(o, -w.x, -w.z); zb = zoneOfWay(ox, oz);
      const shared = (A.kg * B.kg) / (A.kg + B.kg), wide = Math.min(2 * metBy(A, za).half, 2 * metBy(B, zb).half); deep = crushOf(A, za, B, zb, 0.5 * shared * hard * hard * (1 - CRUSH.e ** 2), wide);
      lost.mine = hard * B.kg / (A.kg + B.kg); lost.other = hard * A.kg / (A.kg + B.kg);
      where = { mine: blowOn(a, A, { at: met, way: w, crush: deep[0], by: metBy(B, zb), slip: { x: -s.x, z: -s.z }, hard }), other: blowOn(o, B, { at: met, way: { x: -w.x, z: -w.z }, crush: deep[1], by: metBy(A, za), slip: s, hard }) };
      other = { o, v: q.speed || 0 };
    } else {
      const thing = THINGS[what] || THINGS.wall, wide = what === "post" ? 0.55 : 2 * metBy(A, za).half; deep = crushOf(A, za, null, "front", 0.5 * A.kg * hard * hard * (1 - CRUSH.e ** 2), wide);
      where = { mine: blowOn(a, A, { at: met, way: w, crush: deep[0], by: thing, slip: { x: -s.x, z: -s.z }, hard }) };
    }
    // (Unreal plays it in the tick of the blow.)
    { const kind = hard > 6 ? "crash" : "crash_small"; if (heard) P.overheard(kind, met); else P.sounds.hear(kind, met); } this.last = P.now();
    if (q) this.shove(q, a, A, other, B, met, w, hard, own);
    // A patrol car, an ambulance: no book is kept of them, and the blow is on them all the same.
    const city = q && (q.vehicle || q.id && P.world()?.registry?.assets?.get(q.id)) , theirs = q && P.world()?.registry?.assets?.get(q.id);
    // One you took and left: the city keeps what is on it, as on any other of its cars.
    const left = q && !q.vehicle && !theirs && P.had?.has(q.id);
    if (left) await P.send("collision", { kind: "hit_object", blow: `${nth}:left`, speed: lost.other, drove: { id: q.id, plate: q.plate, model: q.model, shade: q.shade ?? 0 }, where: { mine: where.other } });
    if (q && !left && !theirs && !city) { const r = this.units.get(q.id) || { condition: 100 }; r.damage = damaged(r.damage, where.other, { model: q.model, shade: q.shade ?? 0, speed: hard }); r.condition = Math.max(1, (r.condition ?? 100) - Math.round(lost.other * 4)); this.units.set(q.id, r); }
    const owner = q?.vehicle?.owner || null, who = owner && P.live.roster.people.get(owner), blow = nth, drove = mine.own ? null : { id: mine.id, plate: mine.plate, model: mine.model, shade: mine.shade };
    // (Foot down, you catch up with it two or three times more: that is one crash to you, and one offence. What it does to the cars counts.)
    const again = Boolean(q && this.said?.id === q.id && this.said.car === mine.id && P.now() - this.said.t < 5000 && hard <= this.said.hard); if (q && hard >= 3 && !again) this.said = { id: q.id, car: mine.id, t: P.now(), hard };
    const r = await P.send("collision", q && city && !theirs
      ? { kind: "hit_vehicle", blow, again, speed: hard, wear: lost, own: Math.abs(own), other: Math.abs(other.v), car: mine.id, drove, where, vehicle: { id: q.id, plate: q.plate, model: q.model || null, shade: q.shade ?? 0, x: q.x, z: q.z, yaw: q.yaw || 0, parked: Boolean(q.parked), driver: q.parked ? null : owner, driverName: who?.name } }
      : { kind: "hit_object", blow, speed: lost.mine, wear: lost, car: mine.id, drove, where, ...(theirs ? { second: { id: q.id } } : {}) });
    await P.fresh?.(); if (!r.ok) { P.notify(r.error); return { ok: false, error: r.error }; }
    if (owner && q && !q.parked && hard >= 1.2) P.bumped = { id: q.id, owner, t: P.now(), speed: hard, x: q.x, z: q.z, yaw: q.yaw || 0 };
    if (r.offence && !P.race?.passes(r.offence)) P.police.crime(r.offence, { x: met.x, z: met.z }, { victim: owner ? { id: owner, name: who?.name } : null, unseenVictim: Boolean(owner), plate: mine.plate });
    P.look = 0;
    if (!r.died && q && hard >= 3 && !again) P.notify(`Crash at ${Math.round(hard * MPH)} mph into ${q.plate || "a car"}: ${r.vehicle || r.second ? `it is ${(r.vehicle || r.second).state === "fine" ? "dented" : (r.vehicle || r.second).state}` : "it is damaged"}.${r.hurt ? ` -${r.hurt} health.` : ""}`);
    else if (!r.died && r.hurt && !again) P.notify(`Crash at ${Math.round(hard * MPH)} mph. -${r.hurt} health.`);
    if (mine.own && !this.told && damageLevel(this.record(mine.id)?.damage) === "crumpled") { this.told = true; P.notify("Your car is badly damaged. A repair shop can make it like new."); }
    return { ok: true, dmg: this.dmg(mine.id), row: this.row(mine.id, mine), harm: this.harm(mine.id, mine) };
  }
  //: Shoved off the way it was struck, and turned by where it was struck; a hard blow leaves it there, its driver out of it.
  shove(q, a, A, { o, v }, B, met, w, hard, own) {
    const P = this.play, one = { ...a, v: own, m: A.kg, dims: A.dims }, two = { ...o, v, m: B.kg, dims: B.dims }, hit = blowOf(one, two, { x: met.x, z: met.z, nx: -w.x, nz: -w.z }), stop = (x, z) => Boolean(P.live.city?.footprintAt?.(x, z));
    if (P.race?.struck(q.id, hit.b)) return;          // (one you race: it is its own driver, and drives on)
    const path = slideOf(two, hit.b, B.dims, {}, stop), now = P.now();
    const drives = !q.parked && q.vehicle && !q.siren && P.live.vehicles.includes(q);
    // (Yours is no wreck of the city's: nobody tows it, and it stands where you pushed it.)
    if (hard >= WRECK_MS && q.vehicle && !P.wrecks.has(q.id) && !P.cars.has(q.id)) { P.wrecks.set(q.id, { x: q.x, z: q.z, yaw: q.yaw || 0, slide: { path, t: now } }); return; }
    if (P.wrecks.has(q.id)) { Object.assign(P.wrecks.get(q.id), { slide: { path, t: now } }); return; }
    if (drives) P.live.drivers.stop(q.id, { who: "me", speed: hard, x: q.x, z: q.z, yaw: q.yaw, until: Date.now() / 1000 + STOP_MS / 1000 });
    // (Struck again: where the city has it, not where the first blow already had it drawn, or it jumped back there and you were in it.)
    this.shoves.set(q.id, { path, t: now, from: this.raw(q.was || q), gap: this.shoves.get(q.id)?.gap, off: null });
  }
  //: Where the city has one that is drawn elsewhere for having been shoved.
  raw(q) { const g = this.shoves.get(q.id)?.gap || { x: 0, z: 0, yaw: 0 }; return { x: q.x - g.x, z: q.z - g.z, yaw: (q.yaw || 0) - g.yaw }; }
  //: Where one you pushed is, by Unreal's word, which alone keeps it out of yours: it stands there till it is driven off.
  shoved({ id, lies }) {
    const P = this.play, q = this.find(String(id)), [x, z, yaw] = Array.isArray(lies) ? lies : []; if (!q || !finite(x, z, yaw) || Math.hypot(x - q.x, z - q.z) > ASTRAY_M) return { ok: false };
    if (P.race?.pushed(q.id, [x, z, yaw])) return { ok: true };
    const at = { x, z, yaw }, w = P.wrecks.get(q.id), now = P.now(); if (w) { Object.assign(w, at); delete w.slide; return { ok: true }; }
    // (Only nudged, its driver had not been told.)
    if (!q.parked && q.vehicle && !q.siren && !this.shoves.has(q.id) && P.live.vehicles.some((v) => v.id === q.id)) P.live.drivers.stop(q.id, { who: "me", speed: 1, ...at, until: Date.now() / 1000 + 4 });
    this.shoves.set(q.id, { path: { t: 0, at: () => at }, t: now, from: this.raw(q), gap: this.shoves.get(q.id)?.gap, off: null }); return { ok: true };
  }
  //: Where every shoved car and wreck has got to, each frame.
  step() {
    const now = this.play.now();
    for (const w of this.play.wrecks.values()) if (w.slide) { const s = (now - w.slide.t) / 1000; Object.assign(w, w.slide.path.at(Math.min(s, w.slide.path.t))); if (s >= w.slide.path.t) delete w.slide; }
  }
  //: ``v`` as it is drawn: still where it was shoved to, or coming back to its way as it drives off.
  drawn(v) {
    const s = this.shoves.get(v.id); if (!s) return v;
    const now = this.play.now(), q = s.path.at(Math.min((now - s.t) / 1000, s.path.t)), gone = Math.hypot(v.x - s.from.x, v.z - s.from.z);
    if (gone > 1.5 && !s.off) s.off = now;
    const k = s.off ? 1 - (now - s.off) / OFF_MS : 1; if (k <= 0 || gone > 40) { this.shoves.delete(v.id); return v; }
    s.gap = { x: (q.x - s.from.x) * k, z: (q.z - s.from.z) * k, yaw: (q.yaw - s.from.yaw) * k };
    return { ...v, x: v.x + s.gap.x, z: v.z + s.gap.z, yaw: (v.yaw || 0) + s.gap.yaw };
  }
  //: Two of the city's own that could not stop.
  between(h, list) { for (const [id, zone] of [[h.car, "front"], [h.who, "rear"]]) { const v = list.find((q) => q.id === id); if (!v) continue; const r = this.record(id) || { condition: 100 }; r.damage = damaged(r.damage, { zone }, { model: v.model, shade: v.shade ?? 0, speed: h.speed }); if (!this.record(id)) this.units.set(id, r); } }

  // ---- shot at ---------------------------------------------------------------------------------------
  //: The first car a shot meets within ``m``: {m, v, mark, pane} or null.
  inLine(from, d, m) {
    let best = null; const c = this.play.car.vehicle, feet = this.play.at.y ?? 0;
    for (const v of [...(this.play.shownVehicles || []), ...this.play.live.buses || []]) { if (v.hidden || v.model === "bike" || v.kind === "bike" || v.id === c || Math.hypot(v.x - from.x, v.z - from.z) > m + 8) continue; const model = v.model || "bus", hit = lineInto({ x: v.x, z: v.z, yaw: v.yaw || 0, y: feet }, this.body({ model, shade: v.shade ?? 0 }), from, d, best?.m ?? m); if (hit) best = { ...hit, v: { ...v, model } }; }
    return best;
  }
  async shot(hit) {
    const { v, mark, pane } = hit, P = this.play; P.sounds.hear(pane ? "glass" : "crash_small", v);
    if (v.vehicle || P.world()?.registry?.assets?.get(v.id)) await P.send("shot_car", { vehicle: { id: v.id, plate: v.plate || null, model: v.model, shade: v.shade ?? 0 }, mark, pane }).then(() => P.fresh?.());
    else { const r = this.units.get(v.id) || { condition: 100 }; r.damage = shotAt(r.damage, mark, pane, { model: v.model, shade: v.shade ?? 0 }); this.units.set(v.id, r); }
  }

  // ---- the repair shop -------------------------------------------------------------------------------
  //: Your cars near this shop that are not brand new, as its menu has them: each put right at a price, there and then.
  repairs(place) {
    const P = this.play, W = P.world(), p = P.self(); if (!p || !W?.registry?.held || !isWorkshop(this.R, place, W.bizAt?.(place.id))) return [];
    const cars = W.registry.held(p.account).filter((a) => a.kind === "vehicle" && a.custody !== "impounded"), near = (a) => a.id === P.car.vehicle || (Number.isFinite(a.attrs?.x) && Math.hypot(a.attrs.x - P.at.x, a.attrs.z - P.at.z) < NEAR_SHOP_M), out = [];
    for (const a of cars) {
      const q = repairOf(this.R, { model: a.attrs.model, shade: a.attrs.shade ?? 0, damage: a.attrs.damage, condition: a.attrs.condition ?? 100, fault: a.attrs.serviceFault || null }); if (!q) continue;
      out.push({ id: `repair:${a.id}`, name: `Repair your ${carName(this.R, a.attrs.model, a.attrs.shade ?? 0)}`, info: `${q.lines.map(([w, n]) => `${w} ${this.R.fmt(n)}`).join("   ")}   Like new when they are done`, price: q.total, section: "Car repair", most: 1,
        off: a.attrs.serviceBay ? "It is in the repair bay" : near(a) ? null : "Park it outside first", run: () => this.repair(place, a.id) });
    }
    return out;
  }
  async repair(place, vehicle) {
    const P = this.play, r = await P.send("repair_car", { place: { id: String(place.id), x: place.x, z: place.z }, vehicle }); await P.fresh?.(); if (!r.ok) return r;
    this.told = false; P.notify(`Paid ${this.R.fmt(r.total)}. Your car is like new.`); return r;
  }
}
