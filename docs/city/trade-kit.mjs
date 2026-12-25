// The rooms of the trades store-kit.mjs has no shelves for (docs/178-trade-rooms.md): a salon, a barber's, nails, a spa, a
// launderette, a cleaner's, a bank, a clinic, a dentist's, a vet's, a law office, a car showroom, a garage, a bicycle shop, a gym, a
// studio, a bar -- and an hotel's lobby and an office, which are seen through their glass and not gone into.
//
// The pieces are the owner's own, made in their Spawn town and taken from it as models (tools/spawn-kit/trades.mjs), and
// so is the way each room goes together: the desk by the way in, those who wait across from it, the work along the walls, the
// wet or the heavy things at the back. That town's rooms are seventeen metres wide; a shop here is five to ten, so a room is
// put together again for its own size: what must be there first, then as much as leaves 1.2 m to walk.
//
// planTrade: the plan, in the shape store-kit.mjs planKitStore gives. Pure: tests/city_trade_kit.test.mjs.
import { TRADE_DIR, TRADE_SIZES } from "./trade-pieces.mjs";

export const TRADE_PIECES = {
  ...Object.fromEntries(Object.entries(TRADE_SIZES).map(([n, size]) => [n, { file: `${TRADE_DIR}${n}.glb`, size, face: 1 }])),
  // (The cars on a showroom's stands are the street's own: docs/city/models/cars.)
  "car-sonata": { file: "city/models/cars/sonata-mid.glb", size: [2.048, 1.451, 4.846] }, "car-glk": { file: "city/models/cars/glk-mid.glb", size: [1.969, 1.641, 4.496] },
  "bar-stool": { file: "interior-assets/bar_chair_round_01/bar_chair_round_01.gltf", size: [0.48, 0.75, 0.49], face: 1 },
};
export const TRADE_AISLE_M = 1.2;

//: Each trade, in the order its things are put in. ``desk``: the counter ("side": on a side wall by the door; "back": across the back);
//: ``back``: along the back wall, in the middle, as many as go in; ``walls``: down the side walls, one after another, again and
//: again (``once``: each only once); ``wait``: where people wait, by the window across from the desk; ``rows``: standing free in the
//: middle, ``turn``ed so, ``apart`` along the row. "?" at an end: only the finish of this shop (of three).
const PROGRAMS = {
  salon: { desk: ["side", "salon-desk?"], back: ["salon-towels-0", "salon-wash?", "salon-wash?", "salon-wash?", "salon-towels-1"], wait: ["salon-wait?"], walls: ["salon-station?"], fill: ["salon-retail?", "salon-dryer-0"], rows: [{ set: "salon", size: [2.24, 4.18], apart: 1.6 }, { piece: "salon-dryer-1", apart: 0.5, most: 4 }] },
  barber: { desk: ["side", "barber-desk?"], back: ["barber-wash-0", "barber-wash-0", "barber-wash-0"], wait: ["barber-wait?"], walls: ["barber-station?"], fill: ["barber-retail-0"], front: "barber-pole", rows: [{ set: "barber", size: [2.04, 4.18], apart: 1.6 }] },
  nails: { desk: ["side", "salon-desk?"], back: ["salon-towels-0", "salon-wash?", "salon-wash?", "salon-wash?", "salon-wash?", "salon-towels-1"], wait: ["salon-wait?"], walls: ["salon-retail?"], rows: [{ set: "nails", size: [1.13, 2.1], apart: 0.7 }] },
  spa: { desk: ["side", "salon-desk?"], back: ["salon-towels-0", "salon-retail?", "salon-towels-1"], wait: ["salon-wait?"], walls: ["clinic-bed", "salon-towels-0"], rows: [{ piece: "salon-dryer-0", apart: 0.8, most: 4 }] },
  laundry: { walls: ["washer"], stack: "dryer", back: ["wash-vendor-0"], till: "wash-vendor-0", wait: ["clinic-chair-0", "clinic-chair-0", "clinic-chair-0"], rows: [{ piece: "wash-table?", turn: 1, apart: 1.2, most: 8 }], fill: ["wash-cart"] },
  cleaners: { desk: ["back", "clean-desk?", 1.1], behind: ["clean-rail-2", "clean-rail-0", "clean-rail-1", "clean-press"], wait: ["clinic-chair-1", "clinic-chair-1"], walls: ["clean-rail-1"], fill: ["clean-stock", "clean-press", "clean-steamer"], rows: [{ piece: "clean-rail-1", turn: 1, apart: 1.4, most: 6 }] },
  bank: { desk: ["back", "bank-tellers-0", 0, "bank-tellers-2", "bank-tellers-1"], wait: ["bank-lounge-0"], walls: ["bank-write?", "bank-lounge-2", "bank-write-1", "office-copier", "bank-lounge-0"], once: true, alsoBack: ["office-kitchen"], rows: [{ piece: "office-lounge-1", turn: 0, apart: 1.6, most: 1 }, { piece: "office-work", turn: 0, apart: 1.6, most: 4 }] },
  clinic: { desk: ["back", "clinic-desk?"], wait: ["clinic-chair-0", "clinic-chair-0", "clinic-chair-0", "clinic-chair-0"], walls: ["clinic-chair-1", "clinic-chair-1", "clinic-chair-1", "clinic-table", "clinic-cabinet"], once: true, rows: [{ set: "chairs", size: [2.7, 1.2], apart: 1.3, most: 4 }] },
  dentist: { desk: ["side", "clinic-desk?"], back: ["clinic-cabinet", "clinic-cart", "clinic-bed", "clinic-cart", "clinic-bed", "clinic-cart"], wait: ["clinic-chair-0", "clinic-chair-0", "clinic-chair-0"], walls: ["clinic-chair-1", "clinic-chair-1", "clinic-chair-1", "clinic-table"], once: true, rows: [{ set: "chairs", size: [2.7, 1.2], apart: 1.3, most: 2 }] },
  office: { desk: ["back", "office-desk?"], wait: ["bank-lounge-0"], walls: ["office-kitchen", "office-copier", "office-work", "bank-lounge-2"], rows: [{ piece: "office-work", turn: 0, apart: 1.5, most: 8 }], once: true },
  hotel: { desk: ["back", "hotel-desk?", 0, "motel-desk-2", "motel-desk-1"], wait: ["bank-lounge-0"], walls: ["hotel-hearth-0", "hotel-piano", "bank-lounge-2"], once: true, rows: [{ piece: "hotel-lounge?", turn: 0, apart: 1.4, most: 3 }, { piece: "motel-lounge-1", turn: 0, apart: 1.4, most: 2 }] },
  motel: { desk: ["back", "motel-desk-2", 0, "motel-desk-1"], wait: ["bank-lounge-0"], walls: ["bank-lounge-2", "motel-breakfast"], once: true, rows: [{ piece: "motel-lounge?", turn: 0, apart: 1.4, most: 2 }] },
  showroom: { desk: ["side", "gym-desk-0"], back: ["car-booth?"], alsoBack: ["car-gallery-1", "car-tools"], wait: ["car-lounge"], walls: ["car-tools"], once: true, rows: [{ set: "car", size: [2.51, 5.08], apart: 1.4, most: 6, window: true }] },
  garage: { desk: ["side", "gym-desk-2"], back: ["car-tools", "car-tools"], wait: ["clinic-chair-0", "clinic-chair-0"], walls: ["car-tools", "clean-stock"], once: true, rows: [{ piece: "car-lift", apart: 1.6, most: 3 }] },
  bikes: { desk: ["side", "bike-hire?"], back: ["bike-shop?"], alsoBack: ["bike-kit-0"], walls: ["bike-kit-1", "bike-kit-0"], once: true, rows: [{ piece: ["bike-0", "bike-1", "bike-2", "bike-3", "bike-4"], turn: 0, apart: 0.55, most: 20, window: true }] },
  gym: { desk: ["side", "gym-desk?"], back: ["gym-rack-0", "gym-rack-2", "gym-rack-0"], wait: ["gym-water"], walls: ["gym-lockers-0", "gym-bells-2", "gym-treadmill", "gym-treadmill", "gym-treadmill", "gym-treadmill"], rows: [{ piece: "gym-cables", turn: 0, apart: 1.6, most: 2 }, { piece: "gym-rack-2", turn: 0, apart: 1.2, most: 3 }, { piece: "gym-ring", turn: 0, apart: 1.6, most: 1 }, { piece: "gym-boxes", turn: 0, apart: 1.6, most: 2 }] },
  studio: { desk: ["side", "studio-desk?"], back: ["studio-props"], wait: ["gym-water"], walls: ["gym-lockers-1", "studio-mirror"], once: true, rows: [{ piece: ["studio-reformer-0", "studio-reformer-1"], apart: 0.9, first: true, most: 6 }, { piece: ["studio-mat-0", "studio-mat-2", "studio-mat-1"], apart: 0.55, low: true, most: 16 }] },
  bar: { desk: ["back", "bar-counter?", 0, "bar-counter-short-1", "bar-counter-short-0", "bar-counter-short-2"], stools: "bar-stool", walls: ["bar-booth-1"], rows: [{ piece: "bar-pool", apart: 1.6, most: 1 }, { set: "table", size: [1.95, 1.95], apart: 1.2, most: 8 }] },
};
const PROGRAM_OF = {
  salon: "salon", hairdresser: "salon", beauty: "spa", spa: "spa", barber: "barber", nail_salon: "nails", laundry: "laundry", dry_cleaner: "cleaners",
  bank: "bank", clinic: "clinic", vet: "clinic", dentist: "dentist", law_office: "office", staffing: "office", office: "office", hotel: "hotel", motel: "motel",
  car_dealer: "showroom", auto_parts: "garage", bike: "bikes", gym: "gym", studio: "studio", bar: "bar", pub: "bar", pet_grooming: "salon",
};
//: What its name tells of a shop beyond its kind: a launderette from a cleaner's, a car dealer from a garage, a studio from a gym.
const BY_NAME = [
  [["laundry", "dry_cleaner"], /launder|laundro|coin|wash\b|bubble/i, "laundry"], [["laundry"], /clean/i, "dry_cleaner"],
  [["auto_parts", "hardware"], /\b(honda|toyota|ford|bmw|audi|lexus|tesla|volvo|nissan|subaru|mazda|porsche|mercedes|volkswagen|hyundai|kia|chevrolet|motorcars|auto sales)\b/i, "car_dealer"],
  [["gym"], /yoga|pilates|barre|bar method|studio|dance|stretch|core ?power|bodyrok|cycle|spin/i, "studio"], [["hotel"], /motel|inn\b|lodge|travelodge/i, "motel"], [["salon", "beauty"], /barber/i, "barber"], [["salon", "beauty"], /nail/i, "nail_salon"],
];
//: The trade a shop of ``kind`` called ``name`` is laid out as; null where store-kit.mjs or store-room.mjs has its room.
export function tradeProgramOf(kind, name = "") {
  const told = BY_NAME.find(([of, is]) => of.includes(kind) && is.test(name));
  return PROGRAM_OF[told ? told[2] : kind] || null;
}
//: What each has underfoot, and the colour of its walls (tools/unreal/shop_rooms.mjs).
export const TRADE_LOOK = {
  salon: ["floor-stone", 0xefe6dc], barber: ["floor-walnut", 0xe2d7c4], nails: ["floor-stone", 0xf1e4e2], spa: ["floor-oak", 0xe3e6dc], laundry: ["floor-stone", 0xe8eef0], cleaners: ["floor-stone", 0xe9ece6], bank: ["floor-stone", 0xe6e1d6],
  clinic: ["floor-stone", 0xf2f1ec], dentist: ["floor-stone", 0xeef2f2], office: ["floor-oak", 0xeceae4], hotel: ["floor-walnut", 0xe8dcc8], motel: ["floor-oak", 0xeee6d6], showroom: ["floor-stone", 0xf0f0ee], garage: ["floor-slate", 0xd9dcdd],
  bikes: ["floor-oak", 0xebe9e2], gym: ["floor-rubber", 0xd8d6d2], studio: ["floor-oak", 0xf1ede4], bar: ["floor-walnut", 0xb99f7c],
};
//: The trades not gone into: their door stays shut, and their room is there to be seen through the glass (the owner, 25 December 2026).
export const SHELL_PROGRAMS = new Set(["hotel", "motel", "office"]);
//: Whether a building is one of those: what it sells (its first kind), or its use where it sells nothing. One with a kitchen is gone
//: into for that (the caller knows: kitchen.mjs).
export function isShell({ shops = [], use = null, name = "" } = {}) {
  return shops.length ? SHELL_PROGRAMS.has(tradeProgramOf(shops[0], name)) : use === "hotel" || use === "office";
}

//: Sets put together here: [piece, across, along, turn] about the middle of the set.
const SETS = {
  nails: [["wood-table", 0, 0, 0], ["chair-1", 0, 0.72, 0], ["chair-1", 0, -0.72, Math.PI]],
  car: [["car-stage-0", 0, 0, 0]],
  salon: [["salon-station-0", 0, 1.045, Math.PI], ["salon-station-0", 0, -1.045, 0]], barber: [["barber-station-0", 0, 1.045, Math.PI], ["barber-station-0", 0, -1.045, 0]],
  chairs: [-1, 0, 1].flatMap((i) => [["clinic-chair-0", i * 0.72, 0.3, Math.PI], ["clinic-chair-1", i * 0.72, -0.3, 0]]),
  table: [["wood-table", 0, 0, 0], ["bar-stool", 0, 0.66, 0], ["bar-stool", 0, -0.66, Math.PI], ["bar-stool", 0.86, 0, Math.PI / 2], ["bar-stool", -0.86, 0, -Math.PI / 2]],
};
const DOOR_M = 1.1, IN_M = 2.2;

//: How deep each trade's room goes (m): a building deeper than that has a wall there, and what is behind it is its own business.
const DEEPEST_M = { salon: 14, barber: 11, nails: 12, spa: 10, laundry: 16, cleaners: 11, bank: 13, clinic: 10, dentist: 10.5, office: 14, hotel: 13, motel: 13, showroom: 16, garage: 14, bikes: 14, gym: 18, studio: 14, bar: 17 };

//: The plan. ``kind``: a trade of tradeProgramOf; ``sizes``: every piece's size (store-kit.mjs PIECES has them all).
export function planTrade({ width, depth: whole, doorX = 0, name = "" }, kind, seed = 0, sizes = TRADE_PIECES) {
  const program = tradeProgramOf(kind, name), P = PROGRAMS[program];
  const depth = Math.min(whole, DEEPEST_M[program] || whole);
  if (!P || width < 2.6 || depth < 2.6) return null;
  const half = width / 2, fixtures = [], v = (seed >>> 0) % 3, side = doorX > 0.3 ? -1 : 1, real = (n) => (n.endsWith("?") ? `${n.slice(0, -1)}-${v}` : n), A = TRADE_AISLE_M;
  const size = (n) => sizes[n].size;
  //: ``run``: which run it is of; its own may touch it, all else keeps ``gap`` off, in one way or the other.
  const free = (f, gap) => (f.island ? !fixtures.some((o) => !o.flat && Math.abs(f.x - o.x) < (f.w + o.w) / 2 + (o.island ? Math.min(gap, A) : A) - 1e-6 && Math.abs(f.z - o.z) < (f.d + o.d) / 2 + (o.island ? Math.min(gap, A) : A) - 1e-6) : !fixtures.some((o) => !o.flat && Math.abs(f.x - o.x) < (f.w + o.w) / 2 + (f.run && f.run === o.run ? -0.005 : gap) - 1e-6 && Math.abs(f.z - o.z) < (f.d + o.d) / 2 + (f.run && f.run === o.run ? -0.005 : gap) - 1e-6));
  const fits = (f, gap = A) => f.x - f.w / 2 >= -half + 0.01 && f.x + f.w / 2 <= half - 0.01 && f.z - f.d / 2 >= 0.05 && f.z + f.d / 2 <= depth - 0.01
    && !(Math.abs(f.x - doorX) < f.w / 2 + DOOR_M / 2 && f.z - f.d / 2 < IN_M) && free(f, gap);
  const add = (f, gap = A) => { if (!fits(f, gap)) return null; fixtures.push(f); return f; };
  const stand = (role, piece, x, z, yaw, more = {}) => { const [l, h, deep] = size(piece), a = Math.abs(Math.cos(yaw)) > 0.5; return { role, piece, x, z, w: a ? l : deep, d: a ? deep : l, len: l, deep, h, yaw, ...more }; };
  const wallX = (sd, piece) => sd * (half - size(piece)[2] / 2 - 0.015);

  // The desk first: a shop without one is no shop. By the door on the further side, or across the back; if neither
  // has room for it, one of the plain counters (store-kit.mjs) where a counter goes.
  let desk = null, backZ = depth - 0.015;
  if (P.desk) {
    const [where, first, behind = 0, ...others] = P.desk, names = [real(first), ...others];
    for (const n of names) {
      if (desk) break;
      const [, , deep] = size(n), back = depth - behind - deep / 2 - 0.015 - (behind ? 0.78 : 0);
      const at = [];
      if (where === "side") for (const sd of [side, -side]) for (const z of [1.15, 2.3, 3.4]) at.push([wallX(sd, n), z + size(n)[0] / 2, sd * Math.PI / 2, sd]);
      const x = Math.max(-half + size(n)[0] / 2 + 0.02, Math.min(half - size(n)[0] / 2 - 0.02, 0));
      at.push([x, back, 0, 0], [x, depth - deep / 2 - 0.015, 0, 0], ...[side, -side].map((sd) => [sd * (half - size(n)[0] / 2 - 0.02), depth - deep / 2 - 0.015, 0, 0]));
      for (const [dx, dz, yaw, sd] of at) {
        const f = stand("till", n, dx, dz, yaw, { tills: 1, desk: true, side: sd, run: sd ? `side${sd}` : "desk" });
        // (There must be a way past or up to it: never the whole of a narrow room's floor.)
        if (sd ? width - f.w < A + 0.3 : f.z - f.d / 2 < Math.min(2.4, depth * 0.3)) continue;
        if ((desk = add(f, 0.02))) break;
      }
    }
    if (!desk) {
      const n = `till-${[0, 5, 8][v]}`, [l, , d] = size(n), z = depth - 0.9 - d / 2;
      desk = add(stand("till", n, side * (half - Math.min(l, width - 1.3) / 2 - 0.02), z, Math.PI, { tills: 1, desk: true, side: 0, run: "desk", len: Math.min(l, width - 1.3), w: Math.min(l, width - 1.3) }), 0.02);
    }
    // What is worked at behind it (a cleaner's rails) stands against the back wall, close behind.
    if (desk && !desk.side && P.behind) for (const n of P.behind) { const f = add(stand("display", n, 0, depth - size(n)[2] / 2 - 0.015, 0, { back: true, staff: true, run: "behind" }), 0.7); if (f) break; }
    if (desk && !desk.side) backZ = desk.z - desk.d / 2;
  }
  // Stools along a bar's front, their middles 0.62 m apart, none before the way in.
  if (P.stools && desk && !desk.side) {
    const [w, , d] = size(P.stools), n = Math.floor((desk.len - 1.1) / 0.62);
    for (let i = 0; i < n; i += 1) add({ ...stand("stool", P.stools, desk.x + (i - (n - 1) / 2) * 0.62, desk.z - desk.d / 2 - d / 2 - 0.04, Math.PI), w, d, run: "desk" }, 0.5);
  }
  // Along the back wall, in the middle: as many as go in, the outer ones left out first.
  const atBack = (list, more = {}) => {
    let row = list.map(real);
    while (row.length && row.reduce((s, n) => s + size(n)[0] + 0.04, 0) > width - 0.2) row = row.length > 1 ? (row.length % 2 ? row.slice(1) : row.slice(0, -1)) : [];
    let x = -row.reduce((s, n) => s + size(n)[0] + 0.04, 0) / 2, some = false;
    for (const n of row) { const [l, , d] = size(n), f = add(stand("display", n, x + l / 2 + 0.02, depth - d / 2 - 0.015, 0, { back: true, run: "back", ...more })); some ||= Boolean(f); x += l + 0.04; }
    return some;
  };
  if (P.back && !(desk && !desk.side)) { atBack(P.back); if (P.till && !fixtures.some((f) => f.piece === P.till)) for (const sd of [side, -side]) if (add(stand("till", P.till, wallX(sd, P.till), depth - size(P.till)[0] / 2 - 0.2, sd * Math.PI / 2, { tills: 1, side: sd, run: `side${sd}` }))) break; }
  if (P.till) { const f = fixtures.find((q) => q.piece === P.till); if (f) Object.assign(f, { role: "till", tills: 1, side: 0 }); }
  // (Beside what is in the middle of the back, where there is room yet.)
  if (P.alsoBack) for (const n of P.alsoBack.map(real)) for (const sd of [-1, 1]) if (add(stand("display", n, sd * (half - size(n)[0] / 2 - 0.02), depth - size(n)[2] / 2 - 0.015, 0, { back: true, run: "back" }))) break;

  // Those who wait: along the wall across from the desk, from the window in.
  const other = desk?.side ? -desk.side : -side;
  if (P.wait) {
    let z = 0.75, any = false;
    for (const n of P.wait.map(real)) for (const start of [z, 2.25]) { const l = size(n)[0], f = z + l < depth * 0.75 && add(stand("seat", n, wallX(other, n), Math.max(z, start) + l / 2, other * Math.PI / 2, { run: `side${other}` })); if (f) { z = f.z + f.d / 2 + 0.03; any = true; break; } }
    if (!any && P.wait[0] !== "gym-water") for (const n of ["bank-lounge-0", "clinic-chair-0"]) for (const sd of [other, -other]) if (!any && add(stand("seat", n, wallX(sd, n), 2.25 + size(n)[0] / 2, sd * Math.PI / 2, { run: `side${sd}` }))) any = true;
  }
  // Pieces that are first down the middle (a studio's machines), then the work along the walls.
  for (const r of P.rows || []) if (r.first) row(r);
  const list = P.walls.map(real), used = new Set();
  let k = 0;
  for (const sd of [other, -other]) {
    let z = 0.75;
    for (let guard = 0; guard < 400 && z < depth - 0.4; guard += 1) {
      let made = null;
      for (let t = 0; t < list.length && !made; t += 1) {
        const i = (k + t) % list.length, n = list[i], l = size(n)[0];
        if (P.once && used.has(i)) continue;
        made = add(stand("display", n, wallX(sd, n), z + l / 2, sd * Math.PI / 2, { side: sd, wall: true, run: `side${sd}` }));
        if (made) { used.add(i); k = i + 1; }
      }
      if (made && P.stack && made.piece === "washer" && sd !== other) Object.assign(made, { piece: P.stack, len: size(P.stack)[0], h: size(P.stack)[1], d: size(P.stack)[0] });
      z = made ? made.z + size(made.piece)[0] / 2 + 0.02 : z + 0.15;
      if (made) made.z = Math.min(depth - 0.02 - made.d / 2, made.z + (made.piece === P.stack ? (made.d - size("washer")[0]) / 2 : 0));
    }
  }
  // A room wider than it is deep has its work along its back wall as well, either side of what is in the middle there.
  if (width > 9 && !P.once) for (let x = -half + 0.1, k2 = 0, guard = 0; guard < 300 && x < half - 0.5; guard += 1) {
    const n = list[k2 % list.length], [l, , d] = size(n), f = add(stand("display", n, x + l / 2, depth - d / 2 - 0.015, 0, { back: true, run: "back" }));
    if (f) { x += l + 0.02; k2 += 1; } else x += 0.2;
  }
  if (P.stack) for (const f of [...fixtures]) if (f.piece === P.stack) fixtures.push({ role: "stood", piece: P.stack, x: f.x, z: f.z, w: 0, d: 0, y: f.h, yaw: f.yaw, flat: true, on: fixtures.indexOf(f) });
  for (const r of P.rows || []) if (!r.first) row(r);
  if (P.fill) for (const n of P.fill.map(real)) spare(n);
  if (P.front) { const n = P.front, d = size(n)[2]; for (const sd of [-side, side]) if (add(stand("display", n, doorX + sd * (DOOR_M / 2 + 0.1 + d / 2), 0.1 + d / 2, 0, { front: true, run: "front" }), 0.3)) break; }
  // A plant where a corner has room for one yet.
  for (const [i, [x, z]] of [[1, depth - 0.45], [-1, depth - 0.45], [1, 0.45], [-1, 0.45]].entries()) {
    const n = `plant-${(v + i) % 3}`; if (fixtures.filter((f) => f.piece?.startsWith("plant")).length < 2) add(stand("plant", n, x * (half - size(n)[0] / 2 - 0.05), z, 0), 0.15);
  }
  prune();
  return { kind, program, kit: true, trade: true, shell: SHELL_PROGRAMS.has(program), fixtures, width, depth, doorX, floorEnd: depth, shelves: [], stock: { skus: 0, per: 0, each_triangles: 0, budget: 0, stretches: 0 } };

  //: One thing more against any wall with room for it.
  function spare(n) {
    const l = size(n)[0];
    for (const sd of [other, -other]) for (let z = 1.2; z + l < depth - 0.05; z += 0.2) if (add(stand("display", n, wallX(sd, n), z + l / 2, sd * Math.PI / 2, { side: sd, wall: true, run: `side${sd}` }))) return true;
    return false;
  }
  //: Standing free, in rows down the room: as many across, and along, as leave a way round each block.
  function row({ piece, set, size: box, turn = 1, apart = 0.8, low = false, most = 99, window = false }) {
    const names = set ? null : [piece].flat().map(real), [l, , deep] = set ? [box[0], 0, box[1]] : size(names[0]);
    const long = Boolean(set) || !turn || [piece].flat()[0].startsWith("studio-reformer"), across = set || !turn || long ? l : deep, along = set || !turn || long ? deep : l;
    const inner = (z0, z1) => { let a = -half + 0.05, b = half - 0.05; for (const f of fixtures) if (!f.flat && f.z + f.d / 2 > z0 - A && f.z - f.d / 2 < z1 + A) { if (f.x < 0 && f.x + f.w / 2 < 0.01 + half * 0.35) a = Math.max(a, f.x + f.w / 2 + A); else if (f.x > 0 && f.x - f.w / 2 > -0.01 - half * 0.35) b = Math.min(b, f.x - f.w / 2 - A); } return [a, b]; };
    let n = v, z = window ? 0.5 : IN_M + 0.2, put = 0;
    for (let guard = 0; guard < 200 && put < most && z + along < backZ - 0.2; guard += 1) {
      const [a, b] = inner(z, z + along), cols = Math.floor((b - a + apart) / (across + apart)); let any = false;
      for (let c = 0; c < cols && put < most; c += 1) {
        const x = (a + b) / 2 + (c - (cols - 1) / 2) * (across + apart), at = { island: true, run: "rows" };
        if (set) {
          const f = add({ role: "set", x, z: z + along / 2, w: across, d: along, len: across, deep: along, h: 0.8, yaw: 0, ...at }, apart);
          if (f) { fixtures.pop(); any = true; put += 1; for (const [p, u, w, yaw] of SETS[set]) { const g = stand(yaw === undefined ? "display" : /chair|stool/.test(p) ? "chair" : "table", p, x + u, z + along / 2 + w, yaw, { ...at, set: `${set}${n}` }); fixtures.push(g); } n += 1; if (set === "car") { const g = fixtures.at(-1); fixtures.push({ role: "stood", piece: n % 2 ? "car-sonata" : "car-glk", x: g.x, z: g.z, w: 0, d: 0, y: g.h, yaw: Math.PI, flat: true, on: fixtures.indexOf(g) }); } }
        } else if (add(stand("display", names[n % names.length], x, z + along / 2, long || !turn ? 0 : Math.PI / 2, { ...at, run: undefined }), apart)) { any = true; n += 1; put += 1; }
      }
      z += any ? along + Math.max(apart, low ? 0.55 : apart) : 0.25;
    }
  }
  //: What cannot be walked up to from the door is taken away again (a body 0.5 m across), the last put in first.
  function prune() {
    const S = 0.2, nx = Math.floor(half / S), nz = Math.floor(depth / S);
    for (let guard = 0; guard < 40; guard += 1) {
      const solid = fixtures.filter((f) => !f.flat), seen = new Set(), start = [Math.round(doorX / S), 2], todo = [start], key = (i, j) => i * 1000 + j;
      const open = (i, j) => { const x = i * S, z = j * S; return Math.abs(i) <= nx && j > 0 && j <= nz && Math.abs(x) <= half - 0.25 && z <= depth - 0.25 && !solid.some((f) => Math.abs(x - f.x) < f.w / 2 + 0.25 && Math.abs(z - f.z) < f.d / 2 + 0.25); };
      seen.add(key(...start));
      for (let q; (q = todo.pop());) for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const i = q[0] + di, j = q[1] + dj, k = key(i, j); if (!seen.has(k) && open(i, j)) { seen.add(k); todo.push([i, j]); } }
      const spots = [...seen].map((k) => { const i = Math.round(k / 1000), j = k - i * 1000; return [i * S, j * S]; });
      const lost = solid.filter((f) => !f.staff && !(Math.min(...spots.map(([x, z]) => Math.hypot(Math.max(0, Math.abs(x - f.x) - f.w / 2), Math.max(0, Math.abs(z - f.z) - f.d / 2)))) < 0.65));
      if (!lost.length) return;
      // (Where it is the desk itself that is cut off, what stands before it goes.)
      const f = lost.filter((q) => !q.desk).at(-1) || solid.filter((q) => !q.desk && !q.staff).at(-1); if (!f) return;
      // (A set goes whole; what stood on it goes with it.)
      const gone = new Set(fixtures.filter((q) => q === f || f.set && q.set === f.set)), i = new Map(fixtures.map((q, n) => [q, n])), keep = fixtures.filter((q) => !gone.has(q) && !(q.role === "stood" && gone.has(fixtures[q.on])));
      for (const q of keep) if (q.role === "stood") q.on = keep.indexOf(fixtures[q.on]);
      void i; fixtures.length = 0; fixtures.push(...keep);
    }
  }
}
