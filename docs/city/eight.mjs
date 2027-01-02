// The eight places (docs/222-inventory-and-vault.md): what you have about you to pull out, one thing in each, and only
// real things -- what the item data calls ``real``: weapon, tool, gear, bag or valuable. The rest of what is on you (food,
// medicine, clothes, materials, odds and ends) is in your pockets: it is eaten, worn and used as ever and has no place.
// What you keep at home is in the vault of your own home (``stored``, homes.mjs), and things change places between the two there.
//
// On in the game in Unreal (server/live/economy.mjs turnOn); the page has its own thirty-two slots (inventory.mjs).
//
//   p.places   [item | null] x 8, kept with the player. What is worn is on you and in none of them.
//   place_move {from, to}    vault_open {}    vault_put {place | item, qty}    vault_take {item, place, qty}
//   (``at`` is where you stand, in every command of the city.)
export const PLACES = 8;
export const EIGHT_COMMANDS = ["place_move", "vault_open", "vault_put", "vault_take"];

export const turnOn = (R) => { if (R.inventory) R.inventory.eight = true; return R; };
export const eightOn = (R) => Boolean(R.inventory?.eight);
//: Does it take a place? (Somebody's parcel, and what is done for you, never.)
export const isReal = (R, id) => { const it = R.items[id]; return Boolean(it?.real) && !it.parcel && !it.service; };
//: How many of each real thing ``p`` has about them and not on: {item: n}.
export function realOn(R, p) {
  const worn = new Set([...Object.values(p.worn || {}), ...Object.values(p.outfit || {}).map((q) => q?.id)].filter(Boolean)), out = {};
  for (const [id, n] of Object.entries(p.inventory || {})) if (isReal(R, id)) { const k = n - (worn.has(id) ? 1 : 0); if (k > 0) out[id] = k; }
  return out;
}
//: What is pulled out first, where you have said nothing yet.
const ORDER = ["weapon", "tool", "gear", "bag", "valuable"];
const firstOf = (R) => ([a], [b]) => ORDER.indexOf(R.items[a].real) - ORDER.indexOf(R.items[b].real) || (R.items[b].price || 0) - (R.items[a].price || 0) || (a < b ? -1 : 1);
//: The eight places as they are now: each thing where it was, what has gone taken out, what is new in the first free one.
//: {places, over: {item: n}}: ``over`` is what there is no place for.
export function placesOf(R, p) {
  const left = realOn(R, p), places = Array.from({ length: PLACES }, (_, i) => { const id = p.places?.[i]; if (!id || !(left[id] > 0)) return null; left[id] -= 1; return id; });
  // (What is in your hand is never what is left over.)
  if (left[p.hands] > 0 && !places.includes(p.hands)) { const free = places.indexOf(null); if (free >= 0) { places[free] = p.hands; left[p.hands] -= 1; } }
  const over = {};
  for (const [id, n] of Object.entries(left).sort(firstOf(R))) for (let k = 0; k < n; k += 1) { const free = places.indexOf(null); if (free >= 0) places[free] = id; else over[id] = (over[id] || 0) + 1; }
  return { places, over };
}
export const freeOf = (R, p) => placesOf(R, p).places.filter((q) => !q).length;
export const FULL = `All ${PLACES} places are taken. Put something in your vault first`;
//: The rest of what is on ``p``: {item: n}, what is worn too.
export function pocketsOf(R, p) {
  const { over } = placesOf(R, p), out = { ...over };
  for (const [id, n] of Object.entries(p.inventory || {})) if (n > 0 && R.items[id]) { const k = isReal(R, id) ? n - (realOn(R, p)[id] || 0) : n; if (k > 0) out[id] = (out[id] || 0) + k; }
  return out;
}

export function installEight(CityWorld, CityError) {
  const W = CityWorld.prototype, fail = (m) => { throw new CityError(m); };
  const on = (w) => eightOn(w.R) || fail("not here");
  const slot = (i) => Number.isInteger(i) && i >= 0 && i < PLACES;
  //: After any command, and when a save is opened: each thing in its place. What there is none for goes to the vault; with no
  //: home it stays on you, and nothing more is taken up till there is room. Returns what went home: {item: n}.
  W.settlePlaces = function (p) {
    if (!eightOn(this.R) || !p.inventory) return {};
    const { places, over } = placesOf(this.R, p); p.places = places;
    if (!p.home || !Object.keys(over).length) return {};
    for (const [id, n] of Object.entries(over)) this.toVault(p, id, n, "no place for it");
    return over;
  };
  //: ``n`` of ``item`` from you into the vault, with the record of each.
  W.toVault = function (p, item, n, why) {
    const book = this.thingBook?.(); for (const th of book?.heldBy(p.account, item).slice(0, n) || []) book.move(th, { kind: "stored", holder: p.account }, { t: this.now, why });
    p.stored ||= {}; p.stored[item] = (p.stored[item] || 0) + n; p.inventory[item] -= n; if (!(p.inventory[item] > 0)) { delete p.inventory[item]; if (p.hands === item) p.hands = null; }
  };
  //: Bought and brought to you with no place free: into the vault, if you have one.
  W.bringsHome = function (p, item, qty) { return eightOn(this.R) && Boolean(p.home) && isReal(this.R, item) && freeOf(this.R, p) < qty; };

  //: Taken off, it wants a place (clothes.mjs).
  W.noPlaceFor = function (p, item) { return eightOn(this.R) && isReal(this.R, item) && freeOf(this.R, p) < 1; };

  W.cmd_place_move = function (pid, { from, to }) {
    on(this); const p = this.player(pid); if (!slot(from) || !slot(to)) fail("there are eight places");
    const q = placesOf(this.R, p).places; [q[from], q[to]] = [q[to], q[from]]; p.places = q; return { places: q };
  };
  //: The door of the vault: what lies about in your home is in it too.
  W.cmd_vault_open = function (pid) { on(this); const p = this.player(pid); if (!this.atHome(p)) fail("You have to be at home for that"); p.stored ||= {}; this.gatherHome(p); return { stored: p.stored }; };
  W.cmd_vault_put = function (pid, { place: at = null, item = null, qty = 1 }) {
    on(this); const p = this.player(pid), q = placesOf(this.R, p).places; if (at !== null) { if (!slot(at) || !q[at]) fail("nothing there"); item = q[at]; qty = 1; q[at] = null; }
    const out = this.cmd_home_store(pid, { item, qty }); if (at !== null) p.places = q; return out;
  };
  //: Out of the vault into that place (else the first free one); what is there goes into the vault for it. What takes no place, into your pockets.
  W.cmd_vault_take = function (pid, { item, place: at = null, qty = 1 }) {
    on(this); const p = this.player(pid), it = this.R.items[item]; if (!it || !(p.stored?.[item] > 0)) fail("That is not in your vault");
    if (!isReal(this.R, item)) return this.cmd_home_take(pid, { item, qty });
    const q = placesOf(this.R, p).places; if (at === null) at = q.indexOf(null); if (!slot(at)) fail(`All ${PLACES} places are taken. Drag it onto one to change them over`);
    const out = q[at], c = this.carry(p); if (!this.atHome(p)) fail("You have to be at home for that");
    if (c.kg + (it.kg || 0) - (out ? this.R.items[out].kg || 0 : 0) > c.capacity) fail(`Too heavy with what you have: ${c.kg} of ${c.capacity} kg`);
    if (out) { q[at] = null; p.places = q; this.cmd_home_store(pid, { item: out }); }
    this.cmd_home_take(pid, { item }); q[at] = item; p.places = q; return { item, place: at, ...(out ? { put: out } : {}) };
  };
}
