// Your inventory and your vault in Unreal (the owner, 2 January 2027; docs/222-inventory-and-vault.md). The rules are
// docs/city/eight.mjs: eight places for real things, and what you leave at home in the vault, which is got at only through its
// own door in your own home. Here: what is on the screen of both (one pop-up, UKerbsideVault), what is pulled out with Q, and
// where that door stands (vault-spot.mjs).
//
//   {act: "bag_open"} | {act: "vault_open"} | {act: "things_close"} | {act: "things_list"}
//   {act: "things_move", from, to} | {act: "things_hold", at} | {act: "things_put", at | item, n} | {act: "things_take", item, at, n}
//   {act: "things_pics", ids}            the pictures on the tiles (JPEG, base64), each asked for once
//   {act: "vault_door", building, door: {x, y, z, nx, nz} | null}      where Unreal hung it, or that it found no wall for it
//
// Snapshots: ``play.things`` {n, vault} while the pop-up is up; ``play.vault`` {building, v, spots, open}, in Unreal's cm.
import { openSync, readFileSync, readSync } from "node:fs";

import { PLACES, eightOn, isReal, placesOf, pocketsOf } from "../../docs/city/eight.mjs";
import { bindingOf, itemScale } from "../../docs/city/objects.mjs";
import { pic } from "./phone-parts.mjs";
import { inFront, vaultSpots } from "./vault-spot.mjs";

//: So far from the vault's door it can be opened; so far from where you opened it the pop-up goes away (m).
export const DOOR_M = 2.4, AWAY_M = 2.6, STOREY_M = 1.6;
const OBJECTS = (() => { try { return JSON.parse(readFileSync(new URL("../../docs/city/objects.json", import.meta.url), "utf8")); } catch { return { items: {}, assets: {} }; } })();
//: What the game has a model of by the thing's own name (tools/unreal/crime_models.mjs); every other is the one on the shops' shelves.
const OWN = new Set(["pistol", "brick", "glass_bottle", "hammer", "crowbar", "sledgehammer", "pocket_knife"]);
//: The model of ``item`` as it lies in the hand: {model, scale}, or null: there is none, and it is not taken out.
export function inHand(R, item) {
  if (!item || !R.items[item]) return null; if (OWN.has(item)) return { model: item, scale: 1 };
  const b = bindingOf(OBJECTS, item); return b?.asset ? { model: b.asset, scale: Math.round(itemScale(OBJECTS, R, item, b) * 1000) / 1000 } : null;
}
export const iconFor = (it) => (it.real === "bag" ? "bag" : it.wear ? "clothes" : it.tool || it.strike || it.weapon ? "tools" : it.material ? "building" : (it.use?.health || 0) > (it.use?.stamina || 0) ? "health" : it.use?.stamina ? "food" : "everyday");
const KIND = { weapon: "Weapon", tool: "Tool", gear: "Gear", bag: "Bag", valuable: "Valuable" };

//: The tiles' pictures, one file, each read as it is asked for (tools/unreal/thing_cards.mjs).
let cards = null;
export function cardOf(item) {
  try {
    if (!cards) { const file = openSync(new URL("./homes/things.bin", import.meta.url), "r"), head = Buffer.alloc(4); readSync(file, head, 0, 4, 0); const list = Buffer.alloc(head.readUInt32LE()); readSync(file, list, 0, list.length, 4); cards = { file, from: 4 + list.length, at: JSON.parse(list) }; }
    const at = cards.at[item]; if (!at) return null; const b = Buffer.alloc(at[1]); readSync(cards.file, b, 0, at[1], cards.from + at[0]); return b.toString("base64");
  } catch { return null; }
}

const r1 = (v) => Math.round(v * 1000) / 10, cap = (s) => String(s || "").replace(/^./, (c) => c.toUpperCase());

export class LiveVault {
  //: ``home()``: your home's spot ({building, x, z}); ``plan(building)``: its rooms as they stand ({base, house, origin}), a promise; ``save``: home-save.mjs.
  constructor(play, { save = null, home = () => null, plan = async () => null } = {}) { Object.assign(this, { play, R: play.R, save, homeAt: home, plan, up: null, n: 0, found: null, v: 0 }); }
  get open() { return Boolean(this.up); }

  // ---- the door -----------------------------------------------------------------------------------------
  //: Where the door may stand in the home you have now, best first ({x, z, nx, nz, rise, wide}: n is the way out of it into the room,
  //: ``rise`` its floor over the entrance's). Worked out once a home; a home without a plan has none here, and Unreal looks for a wall itself.
  spots() {
    const h = this.homeAt(), key = h && String(h.building); if (!key) { this.found = null; return []; }
    if (this.found?.key !== key) {
      const f = (this.found = { key, spots: [], ready: false }); this.v += 1;
      Promise.resolve(this.plan(h.building)).catch(() => null).then((p) => { f.spots = p ? vaultSpots({ ...p.house, vault: p.base?.vault || p.house.vault }).map((s) => ({ ...s, plan: s, x: p.origin.x + s.x, z: p.origin.z - s.z, nz: -s.nz })) : []; f.ready = true; this.v += 1; });
    }
    return this.found.spots;
  }
  //: The door as Unreal hung it, kept with the save so that it is where it was; null: it found no wall for one; undefined: it has not said.
  stood() { const h = this.homeAt(); return h ? this.save?.all.vaults?.[String(h.building)] : undefined; }
  // (On its own floor: it opened from the room below as well, 2 January 2027.)
  nearDoor(m = DOOR_M) { const d = this.stood(), at = this.play.at; return Boolean(d) && Math.hypot(d.x - at.x, d.z - at.z) < m && !(Math.abs(d.y - at.y) > STOREY_M); }
  //: (By where you are now: the record's own place for you is that of your last deed.)
  atHome() { const h = this.homeAt(), P = this.play; return Boolean(h) && (String(P.room ?? "") === String(h.building) || this.nearDoor() || Math.hypot(P.at.x - h.x, P.at.z - h.z) <= this.R.vitals.home_reach_m); }
  //: Whether what is put down in your home would stand before the vault's door (home-editor.mjs).
  blocks(house, id) { const d = this.stood(), s = d && this.found?.spots.find((q) => Math.hypot(q.x - d.x, q.z - d.z) < 0.6)?.plan; return Boolean(s) && inFront(house.storeys.find((q) => q.level === s.storey)?.objects.find((o) => o.id === id), s); }
  //: R puts stolen things away by the door of a home that has no vault in it, as it did before there was one (play-robbery.mjs).
  has() { return Boolean(this.stood()); }
  told() {
    const h = this.homeAt(), s = this.spots(); if (!h || !this.found?.ready) return null; const d = this.stood();
    // (Where it hung last comes first, if the plan still has a spot there: rooms are made again from one version to the next.)
    const at = d ? s.findIndex((q) => Math.hypot(q.x - d.x, q.z - d.z) < 0.6) : -1, list = at > 0 ? [s[at], ...s.filter((_, i) => i !== at)] : s;
    return { building: String(h.building), v: this.v, open: Boolean(this.up?.vault), spots: list.map((q) => [r1(q.x), r1(q.z), q.nx, q.nz, r1(q.rise || 0), r1(q.wide || 1)]) };
  }
  hung(building, d) {
    const h = this.homeAt(); if (!h || String(building) !== String(h.building) || !this.save) return { ok: false, error: "which home?" };
    if (d && ![d.x, d.z, d.nx, d.nz].every(Number.isFinite)) return { ok: false, error: "where?" };
    const all = (this.save.all.vaults ||= {}), key = String(building), was = all[key]; all[key] = d ? { x: d.x, y: Number(d.y) || 0, z: d.z, nx: d.nx, nz: d.nz } : null;
    if (JSON.stringify(was) !== JSON.stringify(all[key])) this.save.keep(); return { ok: true };
  }

  //: The door as a click has it (asks.mjs uses), for whoever stands by it.
  use() { const d = this.stood(); return d && !this.up && !this.busy() && this.nearDoor() ? { id: "vault", kind: "door", name: "Your vault", does: "Open it", x: d.x + d.nx * 0.05, y: d.y, z: d.z + d.nz * 0.05, up: 1.1, r: 0.5 } : null; }

  // ---- the pop-up --------------------------------------------------------------------------------------
  busy() { const P = this.play; return Boolean(P.hold || P.moment || P.car.active || P.riding || P.courtroom.active || P.kitchen?.open); }
  begin(vault) { const P = this.play; P.choices.close(); P.menus?.close(); P.screen = null; P.phoneAt = -Infinity; this.up = { n: (this.n += 1), vault, at: { x: P.at.x, z: P.at.z } }; return { ok: true, n: this.up.n }; }
  openBag() { return !this.play.self() ? { ok: false, error: "Your place in the city is being set up." } : this.busy() ? { ok: false, error: "Not now." } : this.begin(false); }
  async openVault() {
    const P = this.play; if (this.busy()) return { ok: false, error: "Not now." };
    if (P.police?.chase?.on) return { ok: false, error: "Not with the police after you." };
    if (!this.atHome() || (this.has() && !this.nearDoor())) return { ok: false, error: this.has() ? "Go to the door of your vault." : "You have to be at home for that." };
    const r = await P.send("vault_open", {}); if (!r.ok) return { ok: false, error: cap(r.error) }; await P.fresh?.(); P.sounds.hear("door"); return this.begin(true);
  }
  close() { if (this.up?.vault) this.play.sounds.hear("door"); this.up = null; return { ok: true }; }
  step() { const U = this.up, P = this.play; if (U && (this.busy() || P.screen || P.police?.chase?.on || Math.hypot(P.at.x - U.at.x, P.at.z - U.at.z) > AWAY_M)) this.close(); }
  snapshot() { return this.up ? { n: this.up.n, vault: this.up.vault } : null; }

  tile(id, n = 1) {
    const it = this.R.items[id], hot = this.play.crime?.robbery?.hot?.().some((t) => t.sku === id);
    return { id, name: it.name, n, ...pic(iconFor(it)), info: [it.real ? KIND[it.real] : null, hot ? "stolen" : null].filter(Boolean).join(", "), ...(it.real ? { real: true } : {}), ...(it.real && inHand(this.R, id) ? { hand: true } : {}) };
  }
  //: Everything on it: the eight places, the rest of what is on you, and in the vault all that you left at home.
  list() {
    const P = this.play, R = this.R, U = this.up, p = P.self(); if (!U || !p) return { ok: false, error: "that is gone" };
    const byKind = (a, b) => Number(isReal(R, b.id)) - Number(isReal(R, a.id)) || a.icon.localeCompare(b.icon) || a.name.localeCompare(b.name), many = (o) => Object.entries(o || {}).filter(([id, n]) => n > 0 && R.items[id]).map(([id, n]) => this.tile(id, n)).sort(byKind);
    const { places } = placesOf(R, p), hand = P.crime.glass.hand();
    return { ok: true, n: U.n, vault: U.vault, title: U.vault ? "Your vault" : "Your inventory", places: places.map((id) => (id ? this.tile(id) : null)), hand: hand ? places.indexOf(hand) : -1, pockets: many(pocketsOf(R, p)), stored: U.vault ? many(p.stored) : [],
      line: U.vault ? "Drag things across, or click one to send it over. What is in here is safe." : "Drag to move, click to hold. Q: the next one.",
      empty: U.vault ? "Nothing in here yet. Click something of yours to put it away." : "" };
  }
  async act(body) {
    const P = this.play, a = body.act;
    if (a === "vault_door") return this.hung(body.building, body.door || null);
    if (a === "things_pics") return { ok: true, pics: Object.fromEntries((Array.isArray(body.ids) ? body.ids : []).slice(0, 24).map((id) => [String(id), cardOf(String(id))])) };
    if (a === "bag_open") return this.openBag();
    if (a === "vault_open") return this.openVault();
    if (a === "things_close") return this.close();
    if (!this.up) return { ok: false, error: "that is gone" };
    if (a === "things_list") return this.list();
    const at = Number.isInteger(body.at) ? body.at : null, n = Math.max(1, Math.min(99, Math.round(Number(body.n)) || 1)); let r, said = null;
    if (a === "things_move") r = await P.send("place_move", { from: body.from, to: body.to });
    else if (a === "things_hold") r = await this.hold(at);
    else if (!this.up.vault) r = { ok: false, error: "That is done at your vault" };
    else if (a === "things_put") {
      const p = P.self(), id = at === null ? String(body.item) : placesOf(this.R, p).places[at], hot = P.crime.robbery.hot().some((t) => t.sku === id);
      r = await P.send("vault_put", at === null ? { item: id, qty: Math.min(n, p.inventory?.[id] || 1) } : { place: at }); if (r.ok && hot) said = "Yours now. No shop will buy it, but a fence will.";
    } else if (a === "things_take") r = await P.send("vault_take", { item: String(body.item), place: at, qty: n });
    else return { ok: false, error: "no such act" };
    await P.fresh?.(); if (r.ok && a !== "things_hold") P.sounds.hear("bag");
    return { ...this.list(), ok: Boolean(r.ok), ...(r.ok ? (said ? { said } : {}) : { error: cap(r.error || "That did not work.") }) };
  }

  // ---- in the hand ---------------------------------------------------------------------------------------
  //: What is in place ``at`` taken in the hand, or, there already, put back.
  async hold(at) {
    const P = this.play, id = placesOf(this.R, P.self()).places[at]; if (!id) return { ok: false, error: "There is nothing in that place" };
    if (!inHand(this.R, id)) return { ok: false, error: `The ${this.R.items[id].name.toLowerCase()} is not something to hold` };
    return this.take(P.crime.glass.hand() === id ? null : id);
  }
  async take(id) { const G = this.play.crime.glass, r = await this.play.send(id ? "hold" : "stow", id ? { item: id } : {}); if (!r.ok) return r; G.holding = id; await this.play.fresh?.(); G.holding = undefined; return { ok: true, hands: id }; }
  //: Q tapped: the next of your eight places into your hand, in their order; after the last, what you picked up (a brick), then none.
  async draw() {
    const P = this.play, R = this.R, p = P.self(), ids = [...new Set([...placesOf(R, p).places, ...Object.keys(p?.inventory || {}).filter((i) => p.inventory[i] > 0 && OWN.has(i) && !isReal(R, i))])].filter((i) => i && inHand(R, i));
    if (!ids.length) { P.notify("Your inventory is empty. See Home & things on your phone."); return { ok: false, error: "nothing to take out" }; }
    const next = ids[ids.indexOf(P.crime.glass.hand()) + 1] || null, r = await this.take(next); P.notify(r.ok ? (next ? `In your hand: ${R.items[next].name.toLowerCase()}.` : "Hands empty.") : r.error); return r;
  }
  static on(R) { return eightOn(R); }
}
export { PLACES };
