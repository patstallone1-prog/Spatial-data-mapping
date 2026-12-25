// Weapons: who bought which, whose one found at a scene is, and a shot (docs/171 section 5; numbers in
// rules.json ``crime.arms``). A pistol is sold at one counter and written down: its number, the shop,
// the buyer, the day. Anything else is known only by the card it was paid with; cash leaves no name.
//
//   isWeapon(R, item), hitChance(R, gap_m), traceOf(register, serial)
// Commands: ``buy_pistol`` {}; ``reload`` {}; ``shot_by_police`` {}; ``shoot`` {hit: {id, name, role, x, z}|null, seen}; ``trace_weapon`` {serial}.
// Pure but for the commands (tests/city_robbery.test.mjs).
import { rng } from "./people.mjs";

export const ARMS_COMMANDS = ["buy_pistol", "shoot", "reload", "trace_weapon", "shot_by_police"];
export const isWeapon = (R, item) => Boolean(item) && R.crime.arms.weapons.includes(item);
//: A shot aimed at someone: sure up close, falling off to nothing at its range.
export function hitChance(R, gap_m) { const P = R.crime.arms.pistol; return gap_m <= P.sure_m ? 0.95 : Math.max(0, 0.95 * (1 - (gap_m - P.sure_m) / (P.range_m - P.sure_m))); }
export function traceOf(register, serial) { return (register || []).find((r) => r.serial === serial) || null; }
const metres = (a, b) => Math.hypot((a.lon - b.lon) * 111_320 * Math.cos(b.lat * Math.PI / 180), (a.lat - b.lat) * 110_574);

export function installArms(CityWorld, CityError) {
  const W = CityWorld.prototype, fail = (m) => { throw new CityError(m); };
  const toJSON = W.toJSON, fromJSON = CityWorld.fromJSON;
  W.toJSON = function () { const o = toJSON.call(this); if (this.arms?.length) o.arms = this.arms; return o; };
  CityWorld.fromJSON = function (R, o) { const w = fromJSON.call(this, R, o); w.arms = o.arms || []; return w; };
  const write = (w, p, item, place, day) => { const r = { serial: `K${(100000 + Math.floor(rng(w.seed, "serial", w.id("gun"))() * 899999)).toString()}`, item, shop: place, buyer: p.id, account: p.account, name: p.name, at: w.now, day }; (w.arms ||= []).push(r); return r; };
  W.cmd_buy_pistol = function (pid) {
    const p = this.player(pid), C = this.R.crime.arms.counter, spec = this.R.items.pistol;
    if (Number.isFinite(p.lon) && metres(p, C) > C.reach_m + 12) fail("at the gun counter only");
    if (p.inventory.pistol) fail("you have one already");
    const price = spec.price, shop = this.ledger.open("business:gun_counter", "business");
    this.payFor(p, [[shop, price]], { kind: "purchase", memo: "Pistol" });
    p.inventory.pistol = 1; p.rounds = this.R.crime.arms.pistol.rounds;
    const r = write(this, p, "pistol", C.name, Math.floor(this.now / 86_400_000));
    p.pistol = r.serial;
    this.log("buy_pistol", { player: pid, serial: r.serial });
    return { serial: r.serial, registered: { name: r.name, shop: r.shop, serial: r.serial }, price };
  };
  //: Fired: ``hit`` whoever it struck. A shot is a crime wherever it goes; one that strikes, the gravest;
  //: one that strikes nobody, a grade under it (docs/171: 6 is a shooting or a killing).
  W.cmd_shoot = function (pid, { hit = null, seen = false } = {}) {
    const p = this.player(pid), P = this.R.crime.arms.pistol;
    if (!p.inventory.pistol || p.hands !== "pistol") fail("no pistol in your hand");
    if (!((p.rounds ??= P.rounds) > 0)) fail("empty: reload");
    p.rounds -= 1;
    const o = this.offence(p, "shooting", { memo: hit ? `shooting ${hit.name || "someone"}` : "firing a pistol in the street", x: hit?.x, z: hit?.z, npc: hit });
    if (!hit) o.severity = P.nobody_severity;
    const r = rng(this.seed, "shot", o.id), loss = hit ? Math.round(P.health[0] + r() * (P.health[1] - P.health[0])) : 0;
    o.weapon = p.pistol || null;
    this.log("shoot", { player: pid, hit: hit?.id || null });
    return { rounds: p.rounds, hurt: loss, down: Boolean(hit), offence: { id: o.id, crime: o.crime, severity: o.severity }, serial: seen ? p.pistol : null };
  };
  //: Armed, told to drop it, and did not: shot by an officer. The hospital's account is the usual one (W.die).
  W.cmd_shot_by_police = function (pid) { const p = this.player(pid); p.vitals.health = 0; return { died: this.die(p, "shot by the police") }; };
  W.cmd_trace_weapon = function (pid, { serial }) { this.player(pid); const r = traceOf(this.arms, serial); return { owner: r ? { player: r.buyer, name: r.name, shop: r.shop, day: r.day } : null }; };
  W.cmd_reload = function (pid) { const p = this.player(pid); if (!p.inventory.pistol) fail("no pistol to load"); p.rounds = this.R.crime.arms.pistol.rounds; return { rounds: p.rounds }; };
  //: Another weapon, paid by card: the card's name is on it. Cash leaves none.
  const checkout = W.cmd_checkout;
  W.cmd_checkout = function (pid, args = {}) {
    const p = this.player(pid), cash = this.purse(p).cash, out = checkout.call(this, pid, args), day = Math.floor(this.now / 86_400_000);
    if (this.purse(p).cash === cash) for (const l of args.cart || []) if (isWeapon(this.R, l.item)) (p.traced ||= {})[l.item] = write(this, p, l.item, String(args.place?.name || args.place?.id || "a shop"), day).serial;
    return out;
  };
  //: Lost to the police: the number leads back to whoever bought it.
  const loseAll = W.loseAll;
  W.loseAll = function (p, why) { const had = Boolean(p.inventory?.pistol); const out = loseAll.call(this, p, why); if (had) { p.rounds = 0; p.pistol = null; } return out; };
}
