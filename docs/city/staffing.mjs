// Who works where: how many people each business needs and in what positions, the district's
// workers spread over its businesses to match, the ledger of every job, and the jobs that are
// open today. Pure (tests/city_staffing.test.mjs): a function of the rules, the places, the
// people and the day, the same on every device.
//
// A business's staff is estimated from what it is and how big it is (staffNeed): so many on the
// floor at once by its floor area, times the shifts its opening hours need, in the positions such
// a place has -- cooks, waiters, a host and a manager in a restaurant; cashiers, stock and a
// manager in a grocery. A position is one of the rules' roles (its shifts, its uniform, its base
// pay) with its own title and a pay factor.
//
// Workers of a role are dealt over the businesses that have it so that each is as fully staffed
// as the others (not the nearest of three to home, which sent sixty to one shop and none to the
// next). About one job in seventeen is vacant at any time (BLS JOLTS 2024: a job openings rate of
// about 5 to 6%), each vacancy for a month on its own calendar: those, and the jobs nobody could
// be found for, are the openings listed. Every half year, on a day of their own, a worker has an
// even chance of looking for another job: one in their own trade (a change of trade is their
// career's, npc-economy.mjs, and is followed here the day it happens), within reach of the one
// they have, paying about the same; with none such open they stay.

import { hash32 } from "./people.mjs";

export const STAFFING = {
  reach_home_m: 1500, reach_move_m: 1200, pay_band: 0.15, switch_days: 182, switch_chance: 0.5, replay_periods: 3,
  //: The shortages filled (docs/127, the owner 2026-12-13: "latering some npc's jobs to better
  //: fill whats available in actual stores ... draw from overemployed industry and if nowhere has
  //: enough take from office buildings which no one sees anyway"): a seat in a shop, café, bar or
  //: the like that nobody of its trade holds is taken by a worker of a trade with more workers
  //: than seats (its own seat being one too many), the nearest within ``reach_m`` of the shop;
  //: failing that by an office worker, the offices kept to ``office_keep`` of their seats.
  retrain: { reach_m: 2500, office_keep: 0.4, office_roles: ["office_worker", "software_engineer"] },
  vacancy: { rate: 0.058, days: 30 },
  full_time_hours: 38,
  //: Hours open in a week by the kind of place, where the place's own hours are not to hand.
  open_hours: { food: 77, cafe: 84, bar: 62, grocery: 105, corner: 98, retail: 63, pharmacy: 84, salon: 56, bank: 45, laundry: 91, hotel: 168, office: 45, school: 40, civic: 45, fuel: 126, garage: 50, industrial: 50 },
};

//: A position: its title, the rules' role it is (shifts, uniform, base pay) and its pay beside that role's.
const P = (title, role, pay = 1) => ({ title, role, pay });
export const POSITIONS = {
  line_cook: P("Line cook", "cook"), dishwasher: P("Dishwasher", "cook", 0.82), chef: P("Head chef", "cook", 1.45),
  waiter: P("Waiter", "server"), host: P("Host", "server", 0.95), restaurant_manager: P("Restaurant manager", "server", 1.6),
  barista: P("Barista", "barista"), cafe_manager: P("Café manager", "barista", 1.4), baker: P("Baker", "baker"), bakery_manager: P("Bakery manager", "baker", 1.4),
  bartender: P("Bartender", "bartender"), bar_manager: P("Bar manager", "bartender", 1.5), barback: P("Barback", "bartender", 0.85),
  cashier: P("Cashier", "clerk"), sales: P("Sales associate", "clerk", 1.05), stock_clerk: P("Stock clerk", "clerk", 0.97), store_manager: P("Store manager", "clerk", 1.55), assistant_manager: P("Assistant manager", "clerk", 1.25),
  grocery_cashier: P("Cashier", "grocer"), grocery_stock: P("Grocery clerk", "grocer", 0.98), counter: P("Deli and meat counter", "grocer", 1.08), grocery_manager: P("Store manager", "grocer", 1.6), grocery_assistant: P("Assistant manager", "grocer", 1.25),
  pharmacist: P("Pharmacist", "pharmacist"), pharmacy_manager: P("Pharmacy manager", "pharmacist", 1.12), pharmacy_tech: P("Pharmacy technician", "pharmacy_tech"),
  stylist: P("Stylist", "stylist"), salon_manager: P("Salon manager", "stylist", 1.3), receptionist: P("Receptionist", "stylist", 0.85),
  teller: P("Teller", "teller"), banker: P("Personal banker", "teller", 1.35), branch_manager: P("Branch manager", "teller", 2.1),
  laundry_attendant: P("Attendant", "laundry_attendant"),
  housekeeper: P("Housekeeper", "housekeeper"), front_desk: P("Front desk clerk", "housekeeper", 1.05), hotel_manager: P("Hotel manager", "housekeeper", 1.9), night_auditor: P("Night auditor", "night_auditor"),
  office_worker: P("Office worker", "office_worker"), office_manager: P("Office manager", "office_worker", 1.3), engineer: P("Software engineer", "software_engineer"),
  janitor: P("Janitor", "janitor"), guard: P("Security guard", "security_guard"),
  teacher: P("Teacher", "teacher"), civil_servant: P("Civil servant", "civil_servant"), nurse: P("Nurse", "nurse"),
  pump_attendant: P("Attendant", "attendant"), mechanic: P("Mechanic", "mechanic"), shop_foreman: P("Shop foreman", "mechanic", 1.3),
  warehouse: P("Warehouse worker", "warehouse_worker"), parking_attendant: P("Parking attendant", "parking_attendant"),
};

const FOOD_KINDS = new Set(["restaurant", "pizza", "american", "diner", "mexican", "japanese", "chinese", "thai", "vietnamese", "indian", "korean", "italian", "mediterranean", "seafood", "fast_food"]);
const CAFE_KINDS = new Set(["cafe", "ice_cream", "juice", "tea"]);
const CORNER_KINDS = new Set(["convenience", "deli", "liquor", "wine_shop", "tobacco", "newsagent"]);
const SALON_KINDS = new Set(["salon", "barber", "beauty", "nail_salon", "spa"]);
const NOT_RETAIL = new Set(["gym", "clinic", "dentist", "vet", "staffing", "print_ship", "hotel"]);
const between = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));

//: The kind of business a shop kind is, for its staffing.
export function businessKind(kind) {
  if (FOOD_KINDS.has(kind)) return "food";
  if (CAFE_KINDS.has(kind)) return "cafe";
  if (kind === "bakery") return "bakery";
  if (kind === "bar") return "bar";
  if (kind === "grocery" || kind === "supermarket") return "grocery";
  if (CORNER_KINDS.has(kind)) return "corner";
  if (kind === "pharmacy" || kind === "optician") return "pharmacy";
  if (SALON_KINDS.has(kind)) return "salon";
  if (kind === "bank") return "bank";
  if (kind === "laundry" || kind === "dry_cleaner") return "laundry";
  if (kind === "fuel") return "fuel";
  return NOT_RETAIL.has(kind) ? null : "retail";
}

//: The positions on the floor at once in a business of ``kind`` with ``area`` square metres.
function onFloor(kind, area) {
  const a = area;
  switch (kind) {
    case "food": return [["line_cook", between(a / 45, 1, 8)], ["waiter", between(a / 28, 1, 12)], ["host", a > 90 ? 1 : 0], ["dishwasher", a > 70 ? between(a / 160, 1, 3) : 0]];
    case "cafe": return [["barista", between(a / 30, 2, 6)]];
    case "bakery": return [["baker", between(a / 40, 1, 4)], ["barista", 0]];
    case "bar": return [["bartender", between(a / 40, 1, 5)], ["barback", a > 110 ? 1 : 0]];
    case "grocery": return [["grocery_cashier", between(a / 130, 2, 12)], ["grocery_stock", between(a / 150, 2, 14)], ["counter", a > 600 ? between(a / 500, 2, 5) : 0]];
    case "corner": return [["cashier", a > 140 ? 2 : 1]];
    case "retail": return [["sales", between(a / 55, 1, 10)], ["cashier", a > 120 ? between(a / 300, 1, 3) : 0], ["stock_clerk", a > 200 ? between(a / 350, 1, 3) : 0]];
    case "pharmacy": return [["pharmacist", a > 350 ? 2 : 1], ["pharmacy_tech", between(a / 110, 1, 4)], ["cashier", between(a / 220, 1, 3)]];
    case "salon": return [["stylist", between(a / 14, 2, 10)], ["receptionist", a > 60 ? 1 : 0]];
    case "bank": return [["teller", between(a / 55, 2, 6)], ["banker", between(a / 120, 1, 3)], ["guard", 1]];
    case "laundry": return [["laundry_attendant", a > 150 ? 2 : 1]];
    case "fuel": return [["pump_attendant", a > 200 ? 2 : 1]];
    default: return [];
  }
}
//: Who runs a business of ``kind`` with ``staff`` people on its books (not multiplied by shifts).
function managers(kind, staff) {
  const lead = { food: "restaurant_manager", cafe: "cafe_manager", bakery: "bakery_manager", bar: "bar_manager", grocery: "grocery_manager", corner: "store_manager",
    retail: "store_manager", pharmacy: "pharmacy_manager", salon: "salon_manager", bank: "branch_manager" }[kind];
  if (!lead) return [];
  const out = [[lead, 1]];
  if (kind === "food" && staff >= 10) out.push(["chef", 1]);
  if ((kind === "grocery" || kind === "retail") && staff >= 14) out.push([kind === "grocery" ? "grocery_assistant" : "assistant_manager", between(staff / 22, 1, 4)]);
  return out;
}

//: A place's staff: [{ position, title, role, pay, n }] for each position it has (``pay``: an
//: hour, the role's own times the position's factor), and ``total``. Only positions whose role
//: the rules have. A home, a park and a place with nothing to staff have none.
export function staffNeed(R, place) {
  const roles = R.jobs.roles, S = { ...STAFFING, ...(R.staffing || {}) }, counts = new Map();
  const add = (position, n) => { if (n > 0 && POSITIONS[position] && roles[POSITIONS[position].role]) counts.set(position, (counts.get(position) || 0) + n); };
  const shops = (place.shops || []).map(businessKind).filter(Boolean);
  const floors = Math.max(1, place.floors || 1), ground = place.area > 0 ? place.area : 80;
  // Each shop in the building a share of its ground floor: no smaller than a kiosk.
  const each = shops.length ? Math.max(25, Math.min(ground, 2500) / shops.length) : 0;
  for (const kind of shops) {
    const floor = onFloor(kind, each).filter(([, n]) => n > 0);
    const shifts = Math.max(1, (S.open_hours[kind] || 60) / S.full_time_hours);
    let staff = 0;
    for (const [position, n] of floor) { const all = Math.ceil(n * shifts); add(position, all); staff += all; }
    for (const [position, n] of managers(kind, staff)) add(position, n);
  }
  const use = place.use;
  if (use === "hotel" || (place.shops || []).includes("hotel")) {
    const rooms = Math.max(8, (ground * floors) / 35);
    add("housekeeper", between(rooms / 13, 2, 40)); add("front_desk", rooms > 60 ? 6 : 4); add("night_auditor", 1); add("hotel_manager", 1); add("janitor", 1); if (rooms > 80) add("guard", 2);
  } else if (use === "office" && !shops.length) {
    const desks = Math.min(600, (ground * floors) / 18);
    add("office_worker", between(desks * 0.72, 2, 440)); add("engineer", between(desks * 0.24, 0, 150)); add("office_manager", between(desks / 60, 1, 6));
    add("janitor", between((ground * floors) / 1800, 1, 6)); if (ground * floors > 900) add("guard", between((ground * floors) / 3000, 1, 4));
  } else if (use === "school") {
    add("teacher", between((ground * floors) / 95, 3, 80)); add("janitor", between((ground * floors) / 2500, 1, 4));
  } else if (use === "civic") {
    add("civil_servant", between((ground * floors) / 28, 2, 200)); add("janitor", 1);
  } else if (use === "gas_station") {
    add("pump_attendant", 3); add("mechanic", 2); add("shop_foreman", 1);
  } else if (use === "industrial") {
    add("warehouse", between(ground / 120, 2, 60)); add("mechanic", ground > 600 ? 2 : 0);
  } else if (use === "parking") {
    add("parking_attendant", between(ground / 900, 1, 6));
  }
  if ((place.shops || []).includes("clinic")) add("nurse", between(each / 30, 2, 12));
  const list = [...counts].map(([position, n]) => ({ position, title: POSITIONS[position].title, role: POSITIONS[position].role,
    pay: Math.round(roles[POSITIONS[position].role].pay * POSITIONS[position].pay * 100) / 100, n }));
  return { list, total: list.reduce((s, p) => s + p.n, 0) };
}

const DAY0 = 19358;   // (npc-economy.mjs ECONOMY_ANCHOR: 2023-01-01)

//: The district's jobs on ``day``: who holds each, and which are open.
export class Staffing {
  //: ``people``: [{ id, name, role, home, x?, z? }] (those with a role some business has are
  //: placed; the rest keep the work they had). ``places``: the roster's.
  constructor(R, places, people, day = DAY0, { players = [] } = {}) {
    this.R = R; this.day = day;
    const S = this.S = { ...STAFFING, ...(R.staffing || {}) };
    this.places = new Map(places.map((p) => [p.id, p]));
    // Every job there is, by role: a slot a position a place.
    this.slots = []; this.byRole = new Map();
    // (And by line of work in 600 m cells, so a look for a job asks only the businesses near.)
    const CELL = 600, cellOf = (x, z) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
    this.byRoleCell = new Map();
    const file = (map, key, slot) => { let list = map.get(key); if (!list) map.set(key, list = []); list.push(slot); };
    const nearIn = (map, key, x, z, reach) => {
      const out = [], n = Math.ceil(reach / CELL), cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
      for (let i = -n; i <= n; i += 1) for (let j = -n; j <= n; j += 1) { const list = map.get(`${key}|${cx + i},${cz + j}`); if (list) for (const s of list) out.push(s); }
      return out;
    };
    for (const place of places) {
      for (const p of staffNeed(R, place).list) {
        // Vacant just now: each seat of a position on its own month.
        let vacant = 0;
        for (let k = 0; k < p.n; k += 1) {
          const phase = hash32(place.id, p.position, k, "vacancy") % S.vacancy.days;
          const spell = Math.floor((day + phase) / S.vacancy.days);
          if (hash32(place.id, p.position, k, spell) % 10000 < S.vacancy.rate * 10000) vacant += 1;
        }
        const slot = { place: place.id, x: place.x, z: place.z, position: p.position, title: p.title, role: p.role, pay: p.pay, need: p.n, vacant, held: [] };
        this.slots.push(slot);
        if (!this.byRole.has(p.role)) this.byRole.set(p.role, []);
        this.byRole.get(p.role).push(slot);
        file(this.byRoleCell, `${p.role}|${cellOf(place.x, place.z)}`, slot);
      }
    }
    // The workers dealt over the seats of their role: each to the business least staffed for its
    // size within reach of home (a tie to the nearer), in an order of their own.
    this.jobs = new Map();
    const order = people.filter((p) => this.byRole.has(p.role)).sort((a, b) => hash32(a.id, "staff") - hash32(b.id, "staff") || (a.id < b.id ? -1 : 1));
    for (const person of order) {
      const home = this.places.get(person.home), all = this.byRole.get(person.role);
      const hx = home?.x ?? person.x ?? 0, hz = home?.z ?? person.z ?? 0;
      const scoreOf = (s, d) => { const room = Math.max(1, s.need - s.vacant); return s.held.length / room + d / 20000 + (s.held.length >= room ? 1 : 0); };
      let best = null, bestScore = Infinity;
      for (const s of nearIn(this.byRoleCell, person.role, hx, hz, S.reach_home_m)) {
        const d = Math.hypot(s.x - hx, s.z - hz);
        if (d > S.reach_home_m) continue;
        const score = scoreOf(s, d);
        if (score < bestScore || (score === bestScore && (s.place < best.place || (s.place === best.place && s.position < best.position)))) { bestScore = score; best = s; }
      }
      // (None within reach of home: the least staffed anywhere, the nearer.)
      if (!best) for (const s of all) { const score = scoreOf(s, Math.hypot(s.x - hx, s.z - hz)); if (score < bestScore) { bestScore = score; best = s; } }
      const slot = best;
      slot.held.push(person.id);
      this.jobs.set(person.id, { id: person.id, name: person.name || null, slot, since: null });
    }
    // The half-yearly look for another job, each on their own day, the last few replayed in order.
    const events = [];
    for (const person of order) {
      const phase = hash32(person.id, "switch") % S.switch_days, now = Math.floor((day - DAY0 + phase) / S.switch_days);
      for (let k = Math.max(0, now - S.replay_periods + 1); k <= now; k += 1) {
        const at = DAY0 + k * S.switch_days - phase;
        if (at <= day && at > DAY0) events.push([at, person.id, k]);
      }
    }
    events.sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1));
    this.moves = 0; this.looked = 0;
    for (const [at, id, k] of events) {
      const job = this.jobs.get(id);
      if (hash32(id, "look", k) % 1000 >= S.switch_chance * 1000) continue;
      this.looked += 1;
      const cur = job.slot;
      let best = null, bestD = Infinity;
      for (const s of nearIn(this.byRoleCell, cur.role, cur.x, cur.z, S.reach_move_m)) {
        if (s.place === cur.place || s.held.length >= s.need) continue;
        const d = Math.hypot(s.x - cur.x, s.z - cur.z);
        if (Math.abs(s.pay - cur.pay) > cur.pay * S.pay_band || d > S.reach_move_m) continue;
        // (To a business no better staffed than the one left, unless it pays more: a move does
        // not strip one shop to crowd another.)
        if (!(s.pay > cur.pay * 1.03) && (s.held.length + 1) / s.need > cur.held.length / cur.need + 1e-9) continue;
        if (!best || s.pay > best.pay || (s.pay === best.pay && (d < bestD || (d === bestD && s.place < best.place)))) { best = s; bestD = d; }
      }
      if (!best) continue;   // none meeting it: they stay where they are
      cur.held.splice(cur.held.indexOf(id), 1);
      best.held.push(id);
      job.slot = best; job.since = at; job.from = cur.place;
      this.moves += 1;
    }
    // The shortages filled from the trades with too many, then from the offices (retrain).
    this.retrained = 0; this.fromOffice = 0;
    if (S.retrain) this.fillShortages(S.retrain);
    // The players' own jobs take a seat of theirs where the business has one.
    this.players = [];
    for (const pl of players) {
      const slot = this.slots.find((s) => s.place === pl.place && s.role === pl.role) || null;
      if (slot) slot.held.push(pl.id);
      this.players.push({ id: pl.id, name: pl.name || "You", player: true, place: pl.place, role: pl.role, title: slot?.title || R.jobs.roles[pl.role]?.title || pl.role,
        position: slot?.position || null, pay: pl.pay ?? slot?.pay ?? R.jobs.roles[pl.role]?.pay ?? 0, since: pl.since ?? null });
    }
  }
  //: The seats short of workers in the businesses people come into, filled (S.retrain): from the
  //: seats of a trade held past their room (vacancies counted), the nearest first; then from the
  //: offices' seats past ``office_keep``. Each worker moved is in the new trade from today
  //: (``retrained``: the trade they left). In a seeded order, so the same on every device.
  fillShortages(T) {
    const office = new Set(T.office_roles || []), room = (s) => Math.max(0, s.need - s.vacant);
    const short = this.slots.filter((s) => !office.has(s.role) && s.held.length < room(s))
      .sort((a, b) => hash32(a.place, a.position, "short") - hash32(b.place, b.position, "short"));
    if (!short.length) return;
    const spare = (s) => (office.has(s.role) ? s.held.length - Math.ceil(s.need * T.office_keep) : s.held.length - room(s));
    const over = this.slots.filter((s) => !office.has(s.role) && spare(s) > 0);
    const offices = this.slots.filter((s) => office.has(s.role) && spare(s) > 0);
    const reach = T.reach_m ?? Infinity;
    const take = (to, from) => {
      // (The last dealt to the seat: the newest there.)
      const id = from.held.pop(), job = this.jobs.get(id);
      to.held.push(id);
      job.retrained = job.retrained || from.role; job.from = job.from || from.place; job.slot = to; job.since = this.day;
      return id;
    };
    const nearest = (list, s) => {
      let best = null, bd = Infinity;
      for (const d of list) {
        if (spare(d) <= 0 || d.role === s.role) continue;
        const m = Math.hypot(d.x - s.x, d.z - s.z);
        if (m <= reach && (m < bd || (m === bd && d.place < best.place))) { bd = m; best = d; }
      }
      return best;
    };
    for (const s of short) {
      while (s.held.length < room(s)) {
        let d = nearest(over, s);
        if (d) { take(s, d); this.retrained += 1; continue; }
        d = nearest(offices, s);
        if (d) { take(s, d); this.retrained += 1; this.fromOffice += 1; continue; }
        break;
      }
    }
  }
  //: Someone's job: { place, position, title, role, pay, since } or null.
  workOf(id) {
    const j = this.jobs.get(id);
    return j ? { place: j.slot.place, position: j.slot.position, title: j.slot.title, role: j.slot.role, pay: j.slot.pay, since: j.since, from: j.from || null, ...(j.retrained ? { retrained: j.retrained } : {}) } : null;
  }
  //: The ledger: a row a job held, the players' first.
  rows() {
    const out = this.players.map((p) => ({ ...p }));
    for (const j of this.jobs.values()) out.push({ id: j.id, name: j.name, player: false, place: j.slot.place, role: j.slot.role, position: j.slot.position, title: j.slot.title, pay: j.slot.pay, since: j.since });
    return out;
  }
  //: The jobs open today: [{ place, position, title, role, pay, open }], the seats nobody holds.
  openings() {
    const out = [];
    for (const s of this.slots) { const open = s.need - s.held.length; if (open > 0) out.push({ place: s.place, x: s.x, z: s.z, position: s.position, title: s.title, role: s.role, pay: s.pay, open }); }
    return out;
  }
  //: A business's staff as it stands: each position's seats, held and open.
  staffOf(placeId) {
    return this.slots.filter((s) => s.place === placeId).map((s) => ({ position: s.position, title: s.title, role: s.role, pay: s.pay, need: s.need, held: s.held.length, open: Math.max(0, s.need - s.held.length) }));
  }
  //: How well the district's businesses are staffed: seats, held, open, and the least and most filled.
  summary() {
    let seats = 0, held = 0, open = 0;
    const byPlace = new Map();
    for (const s of this.slots) {
      seats += s.need; held += s.held.length; open += Math.max(0, s.need - s.held.length);
      const b = byPlace.get(s.place) || { need: 0, held: 0 }; b.need += s.need; b.held += s.held.length; byPlace.set(s.place, b);
    }
    const fill = [...byPlace.values()].map((b) => b.held / b.need).sort((a, b) => a - b);
    return { businesses: byPlace.size, seats, held, open, workers: this.jobs.size, looked: this.looked, moved: this.moves, retrained: this.retrained || 0, from_office: this.fromOffice || 0,
      fill_low: fill.length ? +fill[Math.floor(fill.length * 0.1)].toFixed(2) : 0, fill_mid: fill.length ? +fill[Math.floor(fill.length / 2)].toFixed(2) : 0, fill_high: fill.length ? +fill[Math.floor(fill.length * 0.9)].toFixed(2) : 0 };
  }
}
