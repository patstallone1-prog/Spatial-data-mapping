// A shop furnished with models, as the Unreal city has it (docs/175-store-check.md): closed runs of
// stocked shelving down the walls and across the back, racks and tables in rows with 1.2 m to walk
// between them, rails of clothes with folded ones over them, fitting rooms with a curtain and a mirror,
// a real counter by the door. The page keeps store-room.mjs's own lighter rooms.
//
// planKitStore: the plan, in the shape store-room.mjs planStore gives (fixtures, shelves, stock), so what
// lays the goods (shelf-stock.mjs, server/live/shop-room.mjs) and what walks between them read it the
// same. Pure: tests/city_store_kit.test.mjs lays out every shop of the Marina and expects nothing in
// another thing, nothing in the air and every aisle clear.
// furnishStore: its models as one group. storeKit: the models, loaded once.
//
// Every piece is a model: the owner's own shop pieces (docs/interior-assets/spawn), Poly Haven's CC0
// shelving (docs/city/models/store) and what was put together from parts of those (pieces.json there).
import { SUPERMARKET_KINDS, planGrocery } from "./grocery-room.mjs";
import { hash32 } from "./people.mjs";
import { planStore } from "./store-room.mjs";
import { STORE_DIR, shelfLevels, shelfUnits } from "./shelf-kit.mjs";
import { TRADE_PIECES, planTrade } from "./trade-kit.mjs";
import { TRADE_SIGNS } from "./trade-pieces.mjs";

const SPAWN = "interior-assets/spawn/", HOME = `${SPAWN}home/`;
//: The pieces: file, size [across, up, deep] (m). ``face``: which way the model's front is (-1: -z, as a
//: fixture's; 1: +z, turned about as it is loaded). ``top``: how high what is stood on it stands.
export const PIECES = {
  ...Object.fromEntries([0, 1, 4, 5, 10, 12].map((n) => [`shelf-${n}`, { file: `${SPAWN}shelf-${n}.glb`, size: [1.52, 2.42, 0.48] }])),
  ...Object.fromEntries([3, 7, 11].map((n) => [`aisle-${n}`, { file: `${SPAWN}aisle-${n}.glb`, size: [1.8, 2.21, 1.17] }])),
  ...Object.fromEntries([0, 14].map((n) => [`aisle-${n}`, { file: `${SPAWN}aisle-${n}.glb`, size: [1.8, 1.02, 1.17] }])),
  ...Object.fromEntries(Object.entries({ 0: 1.07, 2: 1.1, 4: 1.06, 6: 1.21, 8: 1.16, 10: 1.13, 13: 1.29, 15: 1.16 }).map(([n, h]) => [`stall-${n}`, { file: `${SPAWN}stall-${n}.glb`, size: [1.38, h, 0.73] }])),
  ...Object.fromEntries(Object.entries({ 0: 1.57, 1: 1.66, 2: 1.54, 3: 1.65, 4: 1.69, 5: 1.53, 6: 1.55, 8: 1.58, 10: 1.57, 11: 1.55, 12: 1.66, 13: 1.58, 14: 1.64, 15: 1.63 }).map(([n, h]) => [`till-${n}`, { file: `${SPAWN}till-${n}.glb`, size: [2.24, h, 0.78] }])),
  "wall-rail": { file: `${STORE_DIR}wall-rail.glb`, size: [1.094, 2.133, 0.501], top: 2.13, bar: 1.62 },
  "floor-rail": { file: `${STORE_DIR}floor-rail.glb`, size: [1.094, 1.645, 0.501], bar: 1.62 },
  fitting: { file: `${STORE_DIR}fitting.glb`, size: [1.272, 2.05, 1.266] },
  mirror: { file: `${STORE_DIR}mirror.glb`, size: [0.981, 1.5, 0.052] },
  folded: { file: `${STORE_DIR}folded.glb`, size: [0.311, 0.218, 0.293] },
  carton: { file: `${STORE_DIR}carton.glb`, size: [0.387, 0.342, 0.516] },
  "wall-shelf": { file: `${STORE_DIR}wall-shelf.glb`, size: [1.094, 2.133, 0.501] },
  "table-0": { file: `${HOME}table-0.glb`, size: [1.6, 0.82, 0.97], top: 0.82, face: 1 },
  "table-1": { file: `${HOME}table-1.glb`, size: [2.08, 0.82, 1.01], top: 0.82, face: 1 },
  "table-3": { file: `${HOME}table-3.glb`, size: [2.08, 0.82, 0.97], top: 0.82, face: 1 },
  "wood-table": { file: "interior-assets/wooden_table_02/wooden_table_02.gltf", size: [1.13, 0.8, 0.71], top: 0.8 },
  "steel-table": { file: "interior-assets/industrial_coffee_table/industrial_coffee_table.gltf", size: [0.78, 0.64, 0.76], top: 0.64 },
  armchair: { file: "interior-assets/modern_arm_chair_01/modern_arm_chair_01.gltf", size: [0.82, 1.02, 0.99], face: 1 },
  ...Object.fromEntries([0, 1, 2, 3, 4, 5].map((n) => [`sofa-${n}`, { file: `${HOME}sofa-${n}.glb`, size: [2.39, 1.1, 1.06], face: 1 }])),
  ...Object.fromEntries([0, 2, 4, 6].map((n) => [`bed-${n}`, { file: `${HOME}bed-${n}.glb`, size: [n % 4 ? 1.97 : 1.56, 1.35, 2.25], face: 1 }])),
  ...Object.fromEntries([0, 1].flatMap((n) => [[`coffee-table-${n}`, { file: `${HOME}coffee-table-${n}.glb`, size: [1.19, 0.48, 0.52], top: 0.48, face: 1 }], [`nightstand-${n}`, { file: `${HOME}nightstand-${n}.glb`, size: [0.58, 0.6, 0.58], top: 0.605, face: 1 }], [`sideboard-${n}`, { file: `${HOME}sideboard-${n}.glb`, size: [1.64, n ? 0.685 : 0.9, 0.58], face: 1 }]])),
  ...Object.fromEntries([0, 1, 2, 3].flatMap((n) => [[`rug-${n}`, { file: `${HOME}rug-${n}.glb`, size: [2.2, 0.05, 1.83], face: 1 }], [`chair-${n}`, { file: `${HOME}chair-${n}.glb`, size: [0.62, 0.92, 0.56], face: 1 }]])),
  lamp: { file: `${HOME}table-lamp.glb`, size: [0.35, 0.48, 0.34] },
  // What the other trades are furnished with (trade-kit.mjs, docs/178).
  ...TRADE_PIECES,
};

//: The trades it lays out. ``wall``: what lines the walls, one after another; ``back``: across the back;
//: ``way``: the way between rows where it is wider than KIT_AISLE_M. ``rows``: what stands in rows (gondola: open racks for the shop's own goods); ``front``: by the window;
//: ``till``: its counters.
const PROGRAMS = {
  shop: { wall: ["rack", "shelf-1", "shelf-5"], back: ["shelf-1", "rack"], rows: ["gondola", "aisle-11"], front: ["stall-2", "stall-13", "stall-8"], till: [5, 8, 11, 15] },
  pharmacy: { wall: ["shelf-5", "shelf-1", "rack"], back: ["shelf-5"], rows: ["gondola", "aisle-3"], front: ["stall-8", "aisle-3"], till: [11, 13] },
  books: { wall: ["shelf-0"], back: ["shelf-0"], rows: ["stall-0", "stall-4", "table"], front: ["stall-0", "stall-4"], till: [0, 5, 8], seat: true },
  gifts: { wall: ["shelf-1", "shelf-0", "rack"], back: ["shelf-1"], rows: ["table", "stall-13", "stall-6", "gondola"], front: ["stall-6", "stall-13"], till: [6, 4, 2] },
  hardware: { wall: ["shelf-10", "shelf-10", "rack"], back: ["shelf-10"], rows: ["gondola", "aisle-11"], front: ["stall-10", "stall-8"], till: [10, 8, 15] },
  electronics: { wall: ["rack"], back: ["rack"], rows: ["table", "aisle-7", "gondola"], front: ["table", "table"], till: [15, 8, 13] },
  florist: { wall: ["shelf-5", "rack"], back: ["shelf-5"], rows: ["stall-6", "aisle-14"], front: ["stall-6", "aisle-14"], till: [6, 0] },
  corner: { wall: ["shelf-5", "rack", "shelf-1"], back: ["shelf-12", "shelf-5"], rows: ["gondola", "aisle-3"], front: ["aisle-0", "aisle-0"], till: [10, 5] },
  wine: { wall: ["shelf-12"], back: ["shelf-12"], rows: ["gondola"], front: ["table", "table"], till: [12, 14] },
  shipping: { wall: ["rack", "parcels"], back: ["parcels"], rows: ["gondola", "packing"], front: ["packing", "packing"], till: [15, 13, 11] },
  clothing: { wall: ["rail", "rail", "folds", "shoes"], back: ["rail"], rows: ["table", "floor-rail"], front: ["stall-2", "table"], till: [1, 2, 4, 13], fitting: true },
  shoes: { wall: ["shoes"], back: ["shoes"], rows: ["table", "armchair"], front: ["stall-2", "table"], till: [1, 2, 4, 13], way: 2.4 },
  showroom: { rooms: true, front: [], till: [11, 4, 13] },
};
const PROGRAM_OF = {
  shop: "shop", general: "shop", pet: "shop", fuel: "corner", pharmacy: "pharmacy", chemist: "pharmacy", books: "books", gifts: "gifts", toys: "gifts",
  hardware: "hardware", doityourself: "hardware", electronics: "electronics", phone_store: "electronics", mobile_phone: "electronics", florist: "florist",
  convenience: "corner", grocery: "corner", greengrocer: "corner", deli: "corner", smoke_shop: "corner", liquor: "wine", wine_shop: "wine", print_ship: "shipping",
  clothing: "clothing", clothes: "clothing", boutique: "clothing", shoes: "shoes", home: "showroom",
};
//: What a shop of ``kind`` is laid out as here; null for one that still has store-room.mjs's room (a
//: salon, a bank, a gym, a laundry, a bar, a hotel, a workshop: docs/175's types to do again).
export const kitProgramOf = (kind) => PROGRAM_OF[kind] || null;

//: Kept clear: between two things one walks between, from the door in, and behind the counter (m).
export const KIT_AISLE_M = 1.2, KIT_DOOR_M = 1.1, KIT_STAFF_M = 0.9;
//: What such a shop's open racks and tables carry: all it sells, every board faced.
export const KIT_STOCK = { skus: 60, per: 8, each_triangles: 6000, budget: 2500000, stretches: 400 };

//: The open rack the shop's own goods stand on, both ways, and how high it stands in a row (m).
const RACK = "wall-shelf", RACK_M = { len: 2.2, deep: 0.62, h: 1.62 };
const pick = (list, n) => list[((n % list.length) + list.length) % list.length];
//: The plan. ``kind``: the shop's; ``seed`` turns which pieces it has. Null where the trade has no layout
//: here or the room is too small for one.
export function planKitStore({ width, depth, doorX = 0 }, kind, seed = 0) {
  const program = kitProgramOf(kind), P = PROGRAMS[program];
  if (!P || width < 2.6 || depth < 2.6) return null;
  const half = width / 2, fixtures = [], s0 = seed >>> 0;
  //: ``gap``: how much must stay clear round it (0: it may touch).
  const clear = (x, z, w, d, gap, but = null) => !fixtures.some((f) => f !== but && !f.flat && Math.abs(x - f.x) < (w + f.w) / 2 + gap - 1e-6 && Math.abs(z - f.z) < (d + f.d) / 2 + gap - 1e-6);
  const doorway = (x, z, w, d) => Math.abs(x - doorX) < w / 2 + KIT_DOOR_M / 2 && z - d / 2 < 2.2;
  const add = (f, gap = 0) => {
    if (f.x - f.w / 2 < -half + 0.01 || f.x + f.w / 2 > half - 0.01 || f.z - f.d / 2 < 0.05 || f.z + f.d / 2 > depth - 0.01) return null;
    if (doorway(f.x, f.z, f.w, f.d) || !clear(f.x, f.z, f.w, f.d, gap)) return null;
    fixtures.push(f); return f;
  };
  //: A piece stood with its front to -z turned by ``yaw``: as wide across the room and deep as it is then.
  const stand = (role, piece, x, z, yaw, { len, deep = PIECES[piece].size[2], h = PIECES[piece].size[1], ...more } = {}) => {
    const l = len ?? PIECES[piece].size[0], across = Math.abs(Math.cos(yaw)) > 0.5;
    return { role, piece, x, z, w: across ? l : deep, d: across ? deep : l, len: l, deep, h, yaw, ...more };
  };
  // The counter: by the door on its further side, side on, with room for who serves behind it; across the
  // back of a shop too narrow for that.
  const till = `till-${pick(P.till, s0)}`, [tl, , td] = PIECES[till].size, side = doorX > 0.3 ? -1 : 1, across = width < td + KIT_STAFF_M + KIT_AISLE_M + 1.4;
  let staff = null;
  if (across) {
    const len = Math.min(tl, width - 1.3), x = side * (half - len / 2 - 0.02);
    const f = add(stand("till", till, x, depth - KIT_STAFF_M - td / 2 - 0.02, Math.PI, { len, side: 0, tills: 1 }));
    if (f) staff = { x0: -half, x1: half, z0: f.z - f.d / 2 - 0.05, z1: depth };
  } else {
    const f = add(stand("till", till, side * (half - KIT_STAFF_M - td / 2), 1.5 + tl / 2, side * Math.PI / 2, { side, tills: 1 }));
    if (f) staff = { x0: side > 0 ? f.x : -half, x1: side > 0 ? half : f.x, z0: 0, z1: f.z + f.d / 2 + 0.75 };
  }
  const inStaff = (z0, z1, sd) => staff && (across ? z1 > staff.z0 : sd === side && z0 < staff.z1);
  const farZ = across && staff ? staff.z0 - 0.1 : depth - 0.03;

  if (P.rooms) showroom(); else shop();
  // By the window: a display either side of the way in.
  P.front.forEach((name, i) => {
    const sd = i ? -1 : 1, made = display(name, i);
    const x = Math.max(-half + made.w / 2 + 0.55, Math.min(half - made.w / 2 - 0.55, doorX + sd * (KIT_DOOR_M / 2 + 0.35 + made.w / 2)));
    const f = add({ ...made, x, z: 0.3 + made.d / 2, front: true }, 0.45);
    if (f?.on) dress(f);
  });

  function display(name, i = 0) {
    if (name === "table") return table(s0 + i, 0);
    if (name === "packing") return { ...stand("table", "wood-table", 0, 0, 0, { top: 0.8 }), on: "cartons" };
    return stand("display", name, 0, 0, 0);
  }
  //: A table for the shop's own goods, or for folded clothes: not the same one all over the shop.
  function table(n, yaw) {
    const piece = pick(program === "clothing" ? ["table-0", "wood-table", "table-1", "steel-table", "table-3"] : ["wood-table", "table-0", "table-3"], n);
    return { ...stand("display_table", piece, 0, 0, yaw, { top: PIECES[piece].top, n }), on: program === "clothing" ? "folded" : null };
  }
  //: What stands on a table.
  function dress(f) {
    const c = Math.cos(f.yaw), s = Math.sin(f.yaw), on = (piece, u, v, y, more = {}) => fixtures.push({ role: "stood", piece, x: f.x + u * c + v * s, z: f.z - u * s + v * c, w: 0, d: 0, y, yaw: f.yaw, flat: true, on: fixtures.indexOf(f), ...more });
    if (f.on === "folded") {
      // Two rows of folded clothes, a free place at one end for the shoes and hats the shop sells.
      const n = Math.max(1, Math.floor((f.len - 0.48) / 0.38)), rows = f.deep > 0.85 ? [0.2, -0.2] : [0.12];
      rows.forEach((v, r) => { for (let i = 0; i < n; i += 1) on("folded", -f.len / 2 + 0.24 + i * 0.38, v, f.top, { tint: (f.n + i + r * 3) % 7 }); });
      if (f.len > 1) f.kept = [f.len / 2 - 0.22];
    } else if (f.on === "cartons") { on("carton", -0.28, 0, f.top); on("carton", 0.24, 0.02, f.top); on("carton", -0.26, 0.01, f.top + 0.342, { yaw: f.yaw + 0.12 }); }
  }

  function shop() {
    // Down the walls: one closed run a side, from past the window (or past the counter) to the back.
    const wall = P.wall, deepest = Math.max(...wall.map(deepOf));
    const fit = P.fitting && !across && depth > 5 && width > 4 ? Math.min(3, Math.max(1, Math.floor((width - 2) / 2.2))) : 0;
    let n = s0 % 97;
    for (const sd of [-1, 1]) {
      let z0 = 1.15;
      if (inStaff(z0, z0 + 1, sd) && !across) z0 = staff.z1;
      // (A door hard by the wall: its way in first.)
      if (Math.abs(sd * (half - deepest / 2) - doorX) < deepest / 2 + KIT_DOOR_M / 2) z0 = Math.max(z0, 2.25);
      run(sd * Math.PI / 2, z0, farZ, (z, len, piece) => ({ x: sd * (half - deepOf(piece) / 2 - 0.015), z }), wall, { side: sd, wall: true });
    }
    // Across the back, between the two.
    if (!across) {
      const x1 = half - deepest - 0.03;
      if (fit) {
        const [fw, , fd] = PIECES.fitting.size, x0 = side * (x1 - 0.05);
        for (let i = 0; i < fit; i += 1) add(stand("fitting", "fitting", x0 - side * (fw / 2 + i * (fw + 0.02)), depth - fd / 2 - 0.02, 0, { back: true }));
        const left = fit * (fw + 0.02) + 0.1, a = side > 0 ? [-x1, x1 - left] : [-x1 + left, x1];
        run(0, a[0], a[1], (x) => ({ x, z: depth - deepOf("rail") / 2 - 0.015 }), ["rail"], { back: true });
      } else run(0, -x1, x1, (x, len, piece) => ({ x, z: depth - deepOf(piece) / 2 - 0.015 }), P.back, { back: true });
    } else run(0, -half + 0.05, half - 0.05, (x, len, piece) => ({ x, z: depth - deepOf(piece) / 2 - 0.015 }), P.back.map((w) => (w === "rail" ? "folds" : w)), { back: true, staff: true });
    //: One closed run of pieces from ``a`` to ``b`` along the wall, each stretched a little so it ends where the wall does.
    function run(yaw, a, b, at, list, more) {
      const pieces = []; let L = 0;
      for (;;) { const p = pick(list, n), l = lenOf(p); if (L + l * 0.94 > b - a) break; pieces.push(p); L += l; n += 1; }
      if (!pieces.length) return;
      const k = Math.min(1.12, (b - a) / L); let u = a + ((b - a) - L * k);
      for (const name of pieces) {
        const piece = UNIT[name] || name, len = lenOf(name) * k, mid = u + len / 2, spot = at(mid, len, name), rail = name === "rail", c = Math.cos(yaw), s = Math.sin(yaw);
        const f = add(stand(rail ? "rail" : name === "rack" ? "gondola" : "shelving", piece, spot.x, spot.z, yaw, { len, deep: deepOf(name), ...(rail ? { bar: PIECES[piece].bar } : {}), ...more }));
        u += len;
        if (!f) continue;
        const on = (what, y, every, turn = 0) => { const m = Math.floor((len - 0.12) / every); for (let i = 0; i < m; i += 1) { const x = (i - (m - 1) / 2) * every; fixtures.push({ role: "stood", piece: what, x: f.x + x * c, z: f.z - x * s, w: 0, d: 0, y, yaw: yaw + turn, ...(what === "folded" ? { tint: (n + Math.round(y * 5) + i) % 7 } : {}), flat: true, on: fixtures.indexOf(f) }); } };
        // (Folded clothes on the board over a rail, and in stacks on every board of an open unit; parcels; the
        // boards for shoes and hats are left to the shop's own.)
        const boards = piece === RACK ? shelfLevels(RACK, PIECES[RACK].size[1]).map((L) => L.y) : [];
        if (rail) on("folded", PIECES[piece].top, 0.36);
        else if (name === "folds") for (const y of boards) on("folded", y, 0.34);
        else if (name === "parcels") for (const y of boards) on("carton", y, 0.46);
        else if (name === "shoes") f.boards = boards;
      }
    }
    // In rows, front to back, each as long as the shop lets it, with 1.2 m to walk at each side.
    const back = across ? farZ - 0.4 : depth - (fit ? PIECES.fitting.size[2] : deepest) - 0.05;
    const edge = half - deepest - 0.03 - KIT_AISLE_M, want = P.rows, tillEdge = !across && staff ? side * (half - KIT_STAFF_M - td) - side * KIT_AISLE_M : null;
    const rowDeep = Math.max(...want.map((w) => (w === "table" ? 1.01 : w === "packing" ? 0.71 : deepOf(w))));
    const way = P.way || KIT_AISLE_M, cols = Math.max(2 * edge >= rowDeep ? 1 : 0, Math.floor((2 * edge + way) / (rowDeep + way)));
    const long = want.every((w) => w === "gondola" || w.startsWith("aisle"));
    for (let c = 0; c < cols; c += 1) {
      const pitch = Math.max(rowDeep + way, Math.min(rowDeep + Math.max(way, 1.9), (2 * edge + way) / cols));
      let x = (c - (cols - 1) / 2) * pitch;
      // (One row beside the counter stands midway between it and the wall across.)
      if (cols === 1 && tillEdge !== null && Math.abs(tillEdge + side * edge) >= rowDeep) x = (tillEdge - side * edge) / 2;
      let z = 2.3;
      if (tillEdge !== null && (side > 0 ? x + rowDeep / 2 > tillEdge : x - rowDeep / 2 < tillEdge)) z = Math.max(z, 1.5 + tl + KIT_AISLE_M);
      const end = back - KIT_AISLE_M;
      let inRow = 0;
      for (let guard = 0; guard < 40; guard += 1) {
        const name = pick(want, long ? c : c + Math.floor(guard / 2)), made = rowPiece(name, s0 + c * 3 + guard);
        const l = made.d;
        if (z + l > end + 1e-6) break;
        const joined = name === "gondola" || name.startsWith("aisle"), f = add({ ...made, x, z: z + l / 2, island: true }, 0);
        if (f?.on) dress(f);
        // (Racks of one kind stand end to end, 4.5 m and then a way across; anything else apart.)
        inRow += l;
        const next = pick(want, long ? c : c + Math.floor((guard + 1) / 2));
        if (joined && next === name && inRow < 4.4) z += l; else { z += l + (inRow > 3 || joined ? way : P.way ? 1.4 : 0.9); inRow = 0; }
      }
    }
    if (P.seat) {
      const f = { ...stand("armchair", "armchair", 0, 0, 0) };
      for (const z of [depth * 0.55, depth * 0.4, depth * 0.7]) if (add({ ...f, x: 0, z }, 0.6)) break;
    }
  }
  function rowPiece(name, n) {
    if (name === "table") return table(n, Math.PI / 2);
    if (name === "packing") return { ...stand("table", "wood-table", 0, 0, Math.PI / 2, { top: 0.8 }), on: "cartons" };
    if (name === "gondola") return { ...stand("gondola", RACK, 0, 0, Math.PI / 2, RACK_M) };
    if (name === "floor-rail") return stand("rail", "floor-rail", 0, 0, Math.PI / 2, { len: 1.3, deep: 0.55, bar: PIECES["floor-rail"].bar });
    return stand("display", name, 0, 0, Math.PI / 2, name.startsWith("aisle") ? { k: 0.8, len: PIECES[name].size[0] * 0.8, deep: PIECES[name].size[2] * 0.8, h: PIECES[name].size[1] * 0.8 } : {});
  }
  //: A furniture shop: rooms set out as rooms -- a sofa and its table on a rug, a bed between its
  //: nightstands, a table with its chairs -- down both walls, and in rows between them where it is wide.
  function showroom() {
    const sets = ["sofa", "dining", "bed"], SIZE = { sofa: [2.5, 2.1], dining: [2.3, 2.1], bed: [3.2, 2.35] };
    let n = s0 % 97;
    //: A set with its middle at (x, z), its back to where ``yaw`` turns +z; its pieces, or none if any is in the way.
    const place = (set, x, z, yaw, k, more = {}) => {
      const c = Math.cos(yaw), s = Math.sin(yaw), deep = SIZE[set][1], before = fixtures.length, own = [];
      const at = (piece, u, v, turn = 0) => { const f = stand("display", piece, x + u * c + v * s, z - u * s + v * c, yaw + turn, more); if (own.some((o) => Math.abs(f.x - o.x) < (f.w + o.w) / 2 - 0.02 && Math.abs(f.z - o.z) < (f.d + o.d) / 2 - 0.02)) throw new Error(`${piece} in its own set`); const got = add(f); if (got) own.push(got); return got; };
      let ok = true;
      if (set === "sofa") {
        ok = at(`sofa-${k % 6}`, 0, deep / 2 - 0.54) && at(`coffee-table-${k % 2}`, 0, -deep / 2 + 0.3);
        if (ok) fixtures.push({ ...stand("rug", `rug-${k % 4}`, x - 0.35 * s, z - 0.35 * c, yaw, more), flat: true });
      } else if (set === "bed") {
        const bed = `bed-${(k % 4) * 2}`, off = PIECES[bed].size[0] / 2 + 0.31; ok = at(bed, 0, deep / 2 - 1.14);
        for (const q of [-1, 1]) { const f = ok && at(`nightstand-${k % 2}`, q * off, deep / 2 - 0.31); ok = f; if (f) fixtures.push({ role: "stood", piece: "lamp", x: f.x, z: f.z, w: 0, d: 0, y: PIECES["nightstand-0"].top, yaw, flat: true, on: fixtures.indexOf(f) }); }
      } else {
        ok = at(`table-${k % 2 ? 0 : 3}`, 0, 0);
        for (const v of [-1, 1]) for (const u of [-0.42, 0.42]) ok = ok && at(`chair-${k % 4}`, u, v * 0.79, v > 0 ? 0 : Math.PI);
      }
      if (!ok) fixtures.length = before;
      return Boolean(ok);
    };
    const across0 = 2.4;
    for (const sd of [-1, 1]) {
      if (half * 2 < across0 + KIT_AISLE_M + (sd > 0 ? across0 : 0) + 0.1 && sd !== -side) continue;   // a narrow shop: one wall of them, across from the counter
      let z = 1.2;
      if (inStaff(z, z + 1, sd) && !across) z = staff.z1 + 0.3;
      for (let guard = 0; guard < 60 && z < farZ - 2; guard += 1) {
        const set = pick(sets, n), len = SIZE[set][0];
        if (z + len <= farZ - 0.05 && place(set, sd * (half - 0.04 - SIZE[set][1] / 2), z + len / 2, sd * Math.PI / 2, n)) { z += len + 0.4; n += 1; } else if (guard % 3 === 2) z += 0.4; else n += 1;
      }
    }
    // Between the walls: rows of sets facing the door, 1.4 m to walk round each.
    const inner = half - across0 - 1.4, cols = Math.floor((inner * 2 + 1.4) / (3.2 + 1.4));
    for (let c = 0; c < cols; c += 1) for (let z = 2.6; z + 2.4 < farZ - 0.6; z += 2.4 + 1.4, n += 1) place(pick(sets, n), (c - (cols - 1) / 2) * 4.6, z + 1.2, 0, n, { island: true });
  }
  return { kind, program, kit: true, fixtures, width, depth, doorX, floorEnd: depth, shelves: kitShelves(fixtures, program), stock: KIT_STOCK };
}
//: The model each named wall unit is: a rail, an open unit for folds, shoes, parcels or the shop's own goods.
const UNIT = { rail: "wall-rail", folds: RACK, shoes: RACK, parcels: RACK, rack: RACK };
const lenOf = (p) => PIECES[UNIT[p] || p].size[0], deepOf = (p) => (p === "gondola" ? RACK_M.deep : p === "floor-rail" ? 0.55 : p === "rail" ? 0.6 : UNIT[p] ? PIECES[RACK].size[2] : p.startsWith("aisle") ? PIECES[p].size[2] * 0.8 : PIECES[p].size[2]);

//: Where the shop's own goods stand (shelf-stock.mjs): every board of the open racks, both ways, and the tables.
function kitShelves(fixtures, program) {
  const out = [];
  const slot = (f, i, section, lx, lz, y, len, deep, h, face = 0) => {
    const c = Math.cos(f.yaw), s = Math.sin(f.yaw);
    out.push({ fixture: i, section, x: f.x + lx * c + lz * s, z: f.z - lx * s + lz * c, y, yaw: f.yaw + face, len, deep, h });
  };
  fixtures.forEach((f, i) => {
    if (f.role === "gondola" && !f.island) {
      for (const u of shelfUnits(RACK, f.len, f.deep, f.h)) for (const L of shelfLevels(RACK, f.h)) slot(f, i, f.wall ? "wall" : "back", u.x, u.z, L.y, u.w - 0.1, u.d - 0.08, L.clear);
    } else if (f.role === "gondola") {
      const levels = shelfLevels(RACK, f.h, { top: true });
      for (const u of shelfUnits(RACK, f.len, f.deep, f.h)) for (const face of [0, Math.PI]) for (const L of levels)
        slot(f, i, "aisle", u.x, u.z + (face ? 1 : -1) * u.d * 0.24, L.y, u.w - 0.1, u.d * 0.4, L.clear, face);
    } else if (f.role === "display_table" && !["clothing", "shoes"].includes(program)) {
      for (const face of [0, Math.PI]) slot(f, i, "table", 0, (face ? 1 : -1) * f.deep * 0.22, f.top + 0.002, f.len - 0.3, f.deep * 0.4, 0.45, face);
    }
  });
  return out;
}

//: The room of a shop of ``kind`` as the Unreal city has it, the export and the live city alike: laid out
//: here where its trade is, else as the page lays it out (a supermarket, and docs/175's types to do again).
//: ``id``: the building's, which turns what its pieces are.
export function planShop(space, kind, id = "") {
  if (SUPERMARKET_KINDS.has(kind)) { const g = planGrocery(space, kind); if (g) return g; }
  const seed = hash32(String(id), "store");
  return planTrade(space, kind, seed, PIECES) || planKitStore(space, kind, seed) || planStore(space, kind);
}

//: Whether one can stand at (x, z): inside, off every fixture, not behind the counter.
export function canWalkKit(plan, x, z, r = 0.2) {
  if (Math.abs(x) > plan.width / 2 - r || z < 0.1 || z > plan.depth - r) return false;
  return !plan.fixtures.some((f) => !f.flat && Math.abs(x - f.x) < f.w / 2 + r && Math.abs(z - f.z) < f.d / 2 + r);
}

//: The models, each loaded once: ``need(names)`` resolves when they are in; ``get(name)`` is
//: [{geometry, material}] stood on y 0, its middle at 0, its front to -z, in metres.
//: ``loadModel(url)``: a GLTFLoader's loadAsync; ``asset(path)``: the page's path to a file.
export function storeKit(THREE, { loadModel, asset = (p) => p, more = {} }) {
  const ALL = { ...PIECES, ...more };
  const got = new Map(), wait = new Map();
  const load = async (name) => {
    const P = ALL[name], g = await loadModel(asset(P.file)), whole = g.scene || g, scene = (P.node && whole.getObjectByName(P.node)) || whole, parts = [], box = new THREE.Box3(), v = new THREE.Vector3();
    whole.updateMatrixWorld(true);
    scene.traverse((o) => {
      if (!o.isMesh) return;
      const from = o.geometry, geo = new THREE.BufferGeometry(), A = from.attributes, flat = (a, fn) => { const out = new Float32Array(a.count * 3); for (let i = 0; i < a.count; i += 1) { fn(v.fromBufferAttribute(a, i)); out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z; } return new THREE.BufferAttribute(out, 3); };
      const turn = P.face === 1 ? -1 : 1, N = new THREE.Matrix3().getNormalMatrix(o.matrixWorld);
      geo.setAttribute("position", flat(A.position, (q) => { q.applyMatrix4(o.matrixWorld); q.x *= turn; q.z *= turn; box.expandByPoint(q); }));
      if (A.normal) geo.setAttribute("normal", flat(A.normal, (q) => { q.applyMatrix3(N).normalize(); q.x *= turn; q.z *= turn; }));
      for (const k of ["uv", "color"]) if (A[k]) geo.setAttribute(k, A[k]);
      if (from.index) geo.setIndex(from.index);
      if (!A.normal) geo.computeVertexNormals();
      const material = Array.isArray(o.material) ? o.material[0] : o.material;
      if (A.color) material.vertexColors = true;
      parts.push({ geometry: geo, material });
    });
    const x = -(box.min.x + box.max.x) / 2, z = -(box.min.z + box.max.z) / 2;
    for (const p of parts) p.geometry.translate(x, -box.min.y, z);
    parts.size = box.getSize(new THREE.Vector3()).toArray();
    got.set(name, parts);
  };
  const need = (names) => Promise.all([...new Set(names)].map((n) => wait.get(n) || wait.set(n, load(n)).get(n)));
  return { need, get: (n) => got.get(n) || null, all: () => need(Object.keys(ALL)) };
}

//: The colours a shop folds its clothes in.
const CLOTH = [0x2b3a55, 0xe9e2d3, 0x7a2f33, 0x5b6b4e, 0x9aa3ad, 0x2a2a2c, 0xc79a6b];
//: The plan's models as a group in the room's own frame: an instanced mesh a part. ``kit``: storeKit's, with
//: the pieces in. A piece that is not in is left out and named in ``userData.missing``.
export function furnishStore(THREE, plan, kit) {
  const g = new THREE.Group(), lots = new Map(), missing = new Set(); g.name = "store-kit";
  const M = (x, y, z, yaw, sx, sy, sz) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(sx, sy, sz));
  const put = (piece, m, tint) => { (lots.get(piece) || lots.set(piece, []).get(piece)).push([m, tint]); };
  for (const f of plan.fixtures) {
    const parts = f.piece && kit.get(f.piece);
    if (!parts) { missing.add(f.piece || f.role); continue; }
    const [w, h, d] = parts.size;
    if (f.role === "gondola") { const frame = M(f.x, 0, f.z, f.yaw, 1, 1, 1); for (const u of shelfUnits(f.piece, f.len, f.deep, f.h)) put(f.piece, frame.clone().multiply(M(u.x, 0, u.z, 0, u.sx, u.sy, u.sz))); continue; }
    if (f.role === "stood") { put(f.piece, M(f.x, f.y, f.z, f.yaw, 1, 1, 1), f.tint); continue; }
    // (A run's piece is stretched a little to end where its wall does; a smaller one is smaller all over.)
    const k = f.k || 1, stretch = f.len && ["shelving", "rail", "till"].includes(f.role);
    put(f.piece, M(f.x, 0, f.z, f.yaw, stretch ? f.len / w : k, k, f.role === "rail" ? f.deep / d : k));
  }
  for (const [piece, list] of lots) kit.get(piece).forEach(({ geometry, material }, i) => {
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    list.forEach(([m, tint], j) => { mesh.setMatrixAt(j, m); if (tint !== undefined) mesh.setColorAt(j, new THREE.Color(CLOTH[tint % CLOTH.length])); });
    mesh.name = `store:${piece}:${i}`; mesh.frustumCulled = false; mesh.userData.surface = "furnishing:shop";
    g.add(mesh);
  });
  g.userData.missing = [...missing];
  return g;
}
//: Every piece a plan has.
export const piecesOf = (plan) => [...new Set(plan.fixtures.map((f) => f.piece).filter(Boolean))];
