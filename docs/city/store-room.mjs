// A shop's room fitted to its trade and its space, as the Interior Studio fits a business
// (interior-lab/profiles.mjs PROGRAMS): what lines its walls, what stands on its floor, where the
// till is and how much is kept back as a stock room.
//
// It replaces the room every shop had -- a counter straight across a few metres in and shelves
// behind it, whatever the shop and however deep the building -- with the layout a real shop of
// the trade has: the till beside the door, where the staff see who comes and goes; the wall
// fixtures down both sides (a grocer's chillers, a boutique's rails, a bookshop's shelves, a
// salon's mirrors and chairs); island fixtures in rows with aisles a trolley or a wheelchair
// passes (1.2 m); and, in a deep enough building, a stock room partitioned off at the back.
//
// Local metres as the city's shop frame: x across (+ to the right seen from the street), z in
// from the front (the door at z 0, x = doorX).

//: Each trade's room: what is on the walls (``wall``), what stands in rows on the floor
//: (``island``), anything by the window (``front``), what is at the back (``rear``), and the
//: counter (``till``: "side" by the door, "back" across the back, "bar" down one side).
import { trimLook, trimPlan, unlitTrimMesh } from "../room-trim.mjs";
import { SUPERMARKET_KINDS, drawGrocery, inPocket, planGrocery, signCanvas } from "./grocery-room.mjs";
import { shelfKit, shelfLevels, shelfModelFor, shelfUnits } from "./shelf-kit.mjs";

export const STORE_PROGRAMS = {
  //: A corner store: drinks behind glass doors down the walls, the till by the door.
  corner: { wall: "cooler_doors", island: "gondola", front: "produce", rear: "shelf", till: "side", tills: 1 },
  grocery: { wall: "chiller", island: "gondola", front: "produce", rear: "chiller", till: "side", tills: 2 },
  clothing: { wall: "rail", island: "display_table", front: "mannequin", rear: "fitting", till: "side" },
  books: { wall: "bookshelf", island: "display_table", front: "display_table", rear: "bookshelf", till: "side", seat: "armchair" },
  pharmacy: { wall: "shelf", island: "gondola", front: "gondola", rear: "dispensary", till: "back" },
  hardware: { wall: "pegboard", island: "gondola", front: "display_table", rear: "shelf", till: "side", bulk: true },
  florist: { wall: "plant_tiers", island: "flower_table", front: "flower_table", rear: "workbench", till: "side" },
  beauty: { wall: "styling", island: null, front: "waiting", rear: "shampoo", till: "side" },
  service: { wall: "shelf", island: null, front: "waiting", rear: "desk", till: "back" },
  laundry: { wall: "washer", island: "folding", front: "waiting", rear: "dryer", till: "side" },
  bar: { wall: "booth_wall", island: "high_table", front: "high_table", rear: "backbar", till: "bar" },
  shop: { wall: "shelf", island: "gondola", front: "display_table", rear: "shelf", till: "side", bulk: true },
  //: A trade with nothing of its own to put on a shelf (an optician's, a jeweller's, a gallery):
  //: an open room, somewhere to wait and a desk, and what it sells from behind its counter.
  counter: { wall: null, island: null, front: "waiting", rear: "desk", till: "back" },
};
//: The trades whose wall and back shelving is built in: flush to the wall from the floor to a
//: bulkhead under the ceiling, as a bookshop's, a chemist's and a gift shop's is, not free-standing
//: units with the wall showing over them.
export const BUILT_IN = new Set(["books", "pharmacy", "shop"]);
const PROGRAM_OF = {
  grocery: "grocery", supermarket: "grocery", greengrocer: "grocery", convenience: "corner", liquor: "corner", wine_shop: "corner", smoke_shop: "corner", deli: "corner",
  clothing: "clothing", clothes: "clothing", shoes: "clothing", boutique: "clothing", jewelry: "counter",
  books: "books", gallery: "counter", gifts: "books", toys: "books",
  pharmacy: "pharmacy", chemist: "pharmacy", optician: "counter",
  hardware: "hardware", doityourself: "hardware", auto_parts: "hardware", bike: "hardware", electronics: "hardware",
  florist: "florist",
  salon: "beauty", hairdresser: "beauty", barber: "beauty", nail_salon: "beauty", spa: "beauty", beauty: "beauty", pet_grooming: "beauty",
  laundry: "laundry", dry_cleaner: "laundry",
  bank: "service", law_office: "service", staffing: "service", print_ship: "service", clinic: "service", dentist: "service", vet: "service",
  bar: "bar", pub: "bar",
};
export const storeProgramOf = (kind) => PROGRAM_OF[kind] || "shop";

//: Footprints (w across the wall it stands against or across a row, d deep), m.
const SIZE = {
  chiller: [1.2, 0.75], cooler_doors: [1.5, 0.85], rail: [1.4, 0.6], bookshelf: [1.0, 0.4], shelf: [1.0, 0.45], pegboard: [1.2, 0.35], plant_tiers: [1.2, 0.6],
  styling: [1.2, 0.55], washer: [0.75, 0.75], booth_wall: [1.6, 1.5], gondola: [2.4, 0.9], display_table: [1.4, 0.8], produce: [1.4, 0.9],
  mannequin: [0.5, 0.5], flower_table: [1.2, 0.7], folding: [1.8, 0.8], high_table: [0.7, 0.7], waiting: [1.4, 0.5], armchair: [0.8, 0.8],
  bulk: [2.4, 0.8], fitting: [1.0, 1.1], dispensary: [2.4, 0.7], workbench: [1.8, 0.75], shampoo: [0.8, 1.3], desk: [1.4, 0.7], dryer: [0.75, 0.75], backbar: [2.4, 0.5],
};
//: The aisle kept clear between fixtures (m), the way from the door, and the stock room's depth.
export const STORE_AISLE_M = 1.2, STOCKROOM_M = 2.4;

//: The largest room rectangle that stands wholly inside the building: ``outline`` is its footprint
//: in the shop frame as [x, z] (x across the front, z in from it), the room starts at the front
//: (z 0) and runs back, across [centre - width/2, centre + width/2], no wider than ``width`` nor
//: deeper than ``depth``, and keeps the door (``doorX``) inside it, a door's width from its sides.
//: Returns {centre, width, depth} or null when no room of at least ``least`` m across and deep fits.
//
// The room used to be ``width`` wide, centred on the front's middle, whatever the building's
// shape: a shop in a building narrower than that, or set off-centre, had the room standing out of
// its sides -- over the pavement of a corner building (Noah's Bagels on Chestnut, 2026-11-28).
export function fitRoomRect(outline, { width, depth, doorX = 0, least = 2.4, step = 0.25 } = {}) {
  if (!outline || outline.length < 3) return null;
  const ring = outline[0][0] === outline.at(-1)[0] && outline[0][1] === outline.at(-1)[1] ? outline : [...outline, outline[0]];
  const xs = ring.map((p) => p[0]), lo = Math.max(Math.min(...xs), doorX - width), hi = Math.min(Math.max(...xs), doorX + width);
  // How deep the building runs from the front at x: from just inside the front to the first wall
  // met going back (0 where x is not inside the building just behind the front).
  const deepAt = (x) => {
    const zs = [];
    for (let i = 0; i + 1 < ring.length; i += 1) {
      const [ax, az] = ring[i], [bx, bz] = ring[i + 1];
      if ((ax <= x) === (bx <= x)) continue;
      zs.push(az + (bz - az) * (x - ax) / (bx - ax));
    }
    zs.sort((a, b) => a - b);
    const start = 0.15;
    let inside = false;
    for (const z of zs) {
      if (z > start) return inside ? Math.min(depth, z) : 0;
      inside = !inside;
    }
    return 0;
  };
  const cols = [];
  for (let x = lo; x <= hi + 1e-9; x += step) cols.push([x, deepAt(x)]);
  let best = null;
  for (let i = 0; i < cols.length; i += 1) {
    let d = Infinity;
    for (let j = i; j < cols.length; j += 1) {
      d = Math.min(d, cols[j][1]);
      if (d < least) break;
      const x0 = cols[i][0], x1 = cols[j][0], w = x1 - x0;
      if (w > width + 1e-9) break;
      if (w < least || doorX < x0 + 0.45 || doorX > x1 - 0.45) continue;
      // (The widest room for its depth; a door near the middle breaks a tie.)
      const score = w * d - Math.abs((x0 + x1) / 2 - doorX) * 0.01;
      if (!best || score > best.score) best = { score, centre: (x0 + x1) / 2, width: w, depth: d };
    }
  }
  return best && { centre: best.centre, width: best.width, depth: best.depth };
}

//: The room for a shop of ``kind`` in a space ``width`` x ``depth`` with its door at ``doorX``:
//: a supermarket big enough for one laid out as one (grocery-room.mjs, ``name`` its chain).
export function planStore({ width, depth, doorX = 0, name = "" }, kind) {
  if (SUPERMARKET_KINDS.has(kind)) { const g = planGrocery({ width, depth, doorX, name }, kind); if (g) return g; }
  const P = STORE_PROGRAMS[storeProgramOf(kind)];
  const half = width / 2, fixtures = [];
  const add = (role, x, z, w, d, extra = {}) => {
    if (x - w / 2 < -half + 0.02 || x + w / 2 > half - 0.02 || z - d / 2 < 0.05 || z + d / 2 > depth - 0.02) return null;
    // (A run down a wall is closed: a unit may touch the next of its own run. It could not, and every
    // second one was left out: docs/175.)
    if (fixtures.some((f) => { const g = extra.wall && f.role === role && f.side === extra.side ? -1e-6 : 0.05; return Math.abs(x - f.x) < (w + f.w) / 2 + g && Math.abs(z - f.z) < (d + f.d) / 2 + g; })) return null;
    const f = { role, x, z, w, d, ...extra }; fixtures.push(f); return f;
  };
  // The whole depth is the shop floor. (A stock room used to be partitioned off the back of any
  // shop 8.5 m deep: a room 2.4 m deep the width of the shop, seen through its door as a short
  // hallway at the back of an open store. The owner, 12-13: no small hallways in open stores.)
  const stock = 0, floorEnd = depth;
  // The till: by the door on the side away from it (the staff see the door), across the back,
  // or a bar down one side.
  const tillSide = doorX > 0.4 ? -1 : 1;
  // (A side counter stands out from the wall with the staff's aisle behind it.)
  if (P.till === "side") add("till", tillSide * (half - 1.25), Math.min(2.4, floorEnd * 0.3), 0.7, Math.min(2.2, floorEnd * 0.35), { side: tillSide, tills: P.tills || 1 });
  else if (P.till === "back") add("till", 0, floorEnd - 0.75, Math.min(3.2, width - 2), 0.65, { tills: 1 });
  else add("bar", tillSide * (half - 0.45), floorEnd * 0.5, 0.7, Math.min(floorEnd - 2, 7), { side: tillSide });
  // A floor bay against the wall across from the till, toward the back: what is too tall or too
  // big for a shelf stands there (a ladder, a broom, a sack of dog food), on a low plinth.
  const bay = Math.max(SIZE.bulk[0], Math.min(4.4, floorEnd - 6.6));
  if (P.bulk && floorEnd >= 6 && Math.abs(-tillSide * (half - SIZE.bulk[1] / 2 - 0.02) - doorX) > SIZE.bulk[1] / 2 + 0.8) add("bulk", -tillSide * (half - SIZE.bulk[1] / 2 - 0.02), floorEnd - (P.rear ? SIZE[P.rear][1] : 0) - STORE_AISLE_M - bay / 2, SIZE.bulk[1], bay, { side: -tillSide, wall: true, h: 0.4 });
  // The walls: the trade's fixtures in a run down each side, the window end left for the front.
  // (A small room with nothing on its walls after that -- a salon with no chair -- is tried again
  // closer to the back.)
  const [ww, wd] = SIZE[P.wall] || SIZE.shelf;
  const wallRun = (margin) => {
    if (!P.wall) return;
    for (const side of [-1, 1]) for (let z = 1.6 + ww / 2; z + ww / 2 < floorEnd - margin; z += ww + 0.002) {
      const x = side * (half - wd / 2 - 0.02);
      if (Math.abs(x - doorX) < wd / 2 + 0.5) continue;   // a door near the wall: its way in kept clear
      if (fixtures.some((f) => f.role === "till" && f.side === side && Math.abs(z - f.z) < f.d / 2 + ww / 2 + 0.1)) continue;   // behind the till: the staff's aisle
      add(P.wall, x, z, wd, ww, { side, wall: true });
    }
  };
  wallRun(P.rear ? SIZE[P.rear][1] + STORE_AISLE_M : 0.2);
  if (P.wall && !fixtures.some((f) => f.role === P.wall)) wallRun(0.2);
  // The back of the shop floor: the trade's rear fixture across it -- or, where that is shelving,
  // the shop's own stocked shelves (view.mjs: its wares as they are, as many as it has), kept clear.
  const rearShelves = ["shelf", "bookshelf", "chiller"].includes(P.rear);
  if (rearShelves) fixtures.push({ role: "stocked", x: 0, z: floorEnd - 0.3, w: width - 0.6, d: 0.45 });
  else if (P.rear) {
    const [rw, rd] = SIZE[P.rear];
    const most = { shampoo: 2, fitting: 3, workbench: 1, desk: 2, dispensary: 1 }[P.rear] ?? 99;
    // (Clear of the stock room's partition where there is one: at 5 cm it touched the partition and
    // no desk, bench or basin was ever put in a shop deep enough to have a stock room.)
    const rearGap = stock ? 0.13 : 0.05;
    let placed = 0;
    for (let x = -half + 0.2 + rw / 2; x + rw / 2 < half - 0.2 && placed < most; x += rw + 0.05) if (add(P.rear, x, floorEnd - rd / 2 - rearGap, rw, rd, { side: 0, back: true })) placed += 1;
  }
  // Islands in rows down the middle, an aisle each side and a clear way in from the door.
  if (P.island) {
    const [iw, id] = SIZE[P.island], inner = half - wd - STORE_AISLE_M;
    for (let z = 2.2 + iw / 2; z + iw / 2 < floorEnd - (P.rear ? SIZE[P.rear][1] : 0) - STORE_AISLE_M; z += iw + STORE_AISLE_M * 0.6) {
      for (let x = -inner + id / 2; x + id / 2 <= inner; x += id + STORE_AISLE_M) {
        // The way in from the door stays clear all the way to the back.
        if (Math.abs(x - doorX) < id / 2 + 0.55) continue;
        add(P.island, x, z, id, iw, { island: true });
      }
    }
  }
  // By the window: the trade's display, either side of the door.
  if (P.front) {
    const [fw, fd] = SIZE[P.front];
    for (const side of [-1, 1]) {
      const x = doorX + side * (0.9 + fw / 2);
      add(P.front, x, 0.35 + fd / 2, fw, fd, { side, front: true });
    }
  }
  if (P.seat) add(P.seat, -tillSide * (half - 0.6), floorEnd * 0.55, 0.8, 0.8, { side: -tillSide });
  const program = storeProgramOf(kind), shelves = storeShelves(fixtures, program);
  // (A grocer's and a corner store's shelves are faced in full with all it sells, as before; any
  // other trade's carry a short range, STORE_STOCK.)
  return { kind, program, fixtures, width, depth, doorX, floorEnd, rearShelves, builtIn: BUILT_IN.has(program), ...(shelves.length ? { shelves, ...(FULL_RANGE.has(program) ? {} : { stock: STORE_STOCK }) } : {}) };
}

//: What a shop other than a grocer's shows on its shelves (shelf-stock.mjs rangeShelves): the whole
//: of what it sells that has a model and stands on a shelf, ``skus`` at most (each is a draw
//: call); ``per`` of one on one stretch of a board, fewer of a heavy model (``each_triangles`` a
//: stretch), up to ``stretches`` stretches a product while the room's ``budget`` of triangles lasts.
export const STORE_STOCK = { skus: 40, per: 4, each_triangles: 1000, budget: 120000, stretches: 80 };
const FULL_RANGE = new Set(["grocery", "corner"]);

//: How a fixture stands: the turn of its frame (x along it, its front to -z), its length along
//: that x and its depth. A wall fixture faces in from its wall, an island runs front to back, a
//: stock room's shelves stand along its side walls.
export function fixtureFrame(f) {
  if (f.piece) return { yaw: f.yaw, along: f.len, deep: f.deep };   // (store-kit.mjs's says itself)
  const sideways = f.wall || f.island || f.role === "stock_shelf" || (f.side && (f.role === "till" || f.role === "bar"));
  const yaw = f.wall || f.role === "stock_shelf" ? f.side * Math.PI / 2 : f.island ? Math.PI / 2 : f.role === "till" || f.role === "bar" ? (f.side ? f.side * Math.PI / 2 : 0) : f.back ? Math.PI : 0;
  return { yaw, along: sideways ? f.d : f.w, deep: sideways ? f.w : f.d };
}
//: How high a shelving fixture stands (m): the aisle units low enough to see over.
const shelfHeight = (role) => (role === "gondola" ? 1.5 : role === "dispensary" ? 2.2 : 2.0);

//: A shop's shelves (the shelf slots shelf-stock.mjs faces its products on), from its fixtures as
//: storeFixtures draws them. Every trade's shelving -- the aisle units' two faces, the units down
//: the walls and across the back, a bookshop's cases, a chemist's dispensary -- has a slot on each
//: board of each unit (shelf-kit.mjs: the boards are the model's), and a display table one along
//: each of its long sides. A grocer's or a corner store's go by the corner-store range's sections
//: in turn, with its drinks and dairy behind the coolers' doors and fruit on the front table;
//: any other trade's by where they are ("aisle", "wall", "back", "table"). The stock room's
//: shelves are left bare: no customer reaches them.
const CORNER_SECTIONS = ["snacks", "pantry", "household", "breakfast", "personal_care", "condiments", "checkout", "alcohol"];
function storeShelves(fixtures, program) {
  const out = [], full = FULL_RANGE.has(program);
  let g = 0, coolers = 0;
  // A slot at (lx, lz) in fixture ``f``'s own frame, its goods facing the way the fixture does
  // turned by ``face``.
  const slot = (f, i, section, lx, lz, y, len, deep, h, face = 0) => {
    const { yaw } = fixtureFrame(f), c = Math.cos(yaw), sn = Math.sin(yaw);
    out.push({ fixture: i, section, x: f.x + lx * c + lz * sn, z: f.z - lx * sn + lz * c, y, yaw: yaw + face, len, deep, h });
  };
  const push = (f, i, section, levels, lz, deep, h, yawAdd = 0, display) => {
    const yaw = (f.wall ? f.side * Math.PI / 2 : f.island ? Math.PI / 2 : f.back ? Math.PI : 0) + yawAdd;
    const along = f.wall || f.island ? f.d : f.w, c = Math.cos(yaw), sn = Math.sin(yaw);
    for (const [k, y] of levels.entries()) out.push({ fixture: i, section, x: f.x + lz * sn, z: f.z + lz * c, y, yaw, len: along - 0.08, deep, h: k === levels.length - 1 ? 0.4 : h, ...(display ? { display } : {}) });
  };
  fixtures.forEach((f, i) => {
    const deep = f.wall || f.island ? f.w : f.d;
    if (f.role === "cooler_doors") push(f, i, coolers++ % 3 === 2 ? "dairy" : "drinks", [0.22, 0.58, 0.94, 1.3, 1.64], -deep / 2 + 0.12 + 0.28, 0.5, 0.32);
    else if (f.role === "chiller") push(f, i, "dairy", [0.15, 0.59, 1.03, 1.46], 0, deep * 0.7, 0.4);
    else if (f.role === "produce") push(f, i, "produce", [0.83], 0, deep - 0.12, 0.25, 0, "bin");
    const model = f.role === "stock_shelf" ? null : shelfModelFor(f.role, program);
    if (model) {
      const F = fixtureFrame(f), H = shelfHeight(f.role), aisle = model === "gondola";
      // (The floor board of a wall unit is left bare where the range is short: stock at the eye.)
      // (An aisle unit's top board carries stock too: the boxes and buckets too tall for between boards.)
      const levels = shelfLevels(model, H, { top: aisle }).slice(aisle || full ? 0 : 1);
      // (A fixture across the back is turned to the wall -- store-room's rear frame: its goods face the room.)
      const faces = aisle ? [0, Math.PI] : [f.back ? Math.PI : 0];
      for (const u of shelfUnits(model, F.along, F.deep, H)) for (const face of faces) {
        const section = full ? CORNER_SECTIONS[g++ % CORNER_SECTIONS.length] : aisle ? "aisle" : f.wall ? "wall" : "back";
        const lz = aisle ? u.z + (face ? 1 : -1) * u.d * 0.24 : u.z, deepOf = aisle ? u.d * 0.4 : u.d - 0.08;
        for (const L of levels) slot(f, i, section, u.x, lz, L.y, u.w - 0.1, deepOf, L.clear, face);
      }
    } else if (f.role === "bulk") {
      const F = fixtureFrame(f);
      slot(f, i, "bulk", 0, 0, 0.12, F.along - 0.12, F.deep - 0.12, 2.2);
    } else if (f.role === "till" && !full) {
      // On the counter, at the end clear of the till: the small things bought on the way out.
      const F = fixtureFrame(f), n = f.tills || 1, regs = Array.from({ length: n }, (_, k) => -F.along / 2 + (k + 0.5) * F.along / n);
      const lx = [F.along / 2 - 0.3, -F.along / 2 + 0.3].find((x) => regs.every((q) => Math.abs(x - q) >= 0.46));
      if (lx !== undefined && F.along >= 1.1) slot(f, i, "counter", lx, -F.deep / 2 + 0.16, 1.046, 0.44, 0.26, 0.3);
    } else if (f.role === "display_table" && !full) {
      const F = fixtureFrame(f);
      for (const face of [0, Math.PI]) slot(f, i, "table", 0, (face ? 1 : -1) * F.deep * 0.25, 0.806, F.along - 0.16, F.deep * 0.5 - 0.06, 0.45, face);
    }
  });
  return out;
}

//: The way through to a stock room, open (docs/154-room-trim.md).
export const STOCK_WAY_M = 1.1;
//: Whether one can stand at (x, z): inside the room, off every fixture, and (not staff) not behind
//: the till.
export function canWalkStore(plan, x, z, staff = false) {
  const half = plan.width / 2;
  if (x < -half + 0.25 || x > half - 0.25 || z < 0.12 || z > plan.depth - 0.25) return false;
  for (const f of plan.fixtures) {
    if (staff && inPocket(f, x, z)) continue;   // a lane's cashier, in the pocket
    if (f.role === "partition") {
      if (Math.abs(z - f.z) < 0.25 && Math.abs(x - f.door) > STOCK_WAY_M / 2 - 0.2) return false;
      continue;
    }
    if (Math.abs(x - f.x) < f.w / 2 + 0.2 && Math.abs(z - f.z) < f.d / 2 + 0.2) return false;
    if (!staff && (f.role === "till" || f.role === "bar") && f.side && Math.sign(x - f.x) === f.side && Math.abs(z - f.z) < f.d / 2 + 0.3) return false;
  }
  return true;
}

//: Where a shopper goes: the shop floor, not on through the way to the stock room (you may).
export const canShopStore = (plan, x, z) => canWalkStore(plan, x, z) && !plan.fixtures.some((f) => f.role === "partition" && z > f.z - 0.25);

//: The room's fixtures as meshes (unlit, shaded by hand, as the shop room's are): one group in
//: the plan's frame. ``seed`` varies the goods' colours; ``tint`` is the shop's own colour.
//: ``deskModels``: a desk is left to desk-kit.mjs (Poly Haven's desks and what is on them): its spot
//: is put in ``g.userData.desks`` ({m, w, d, seed, desk, user}) and no box is drawn for it.
//: ``shelfModels`` ({loadModel, asset}): the shelving is shelf-kit.mjs's models (Poly Haven's steel
//: rack, steel-and-board unit and bookcase), one instanced mesh a model, each unit stretched to its
//: fixture -- where the kit has them in (storeFixtures.shelvesSettled; ``g.userData.shelfModels``
//: says so); until then, and without it, the shelving is boxes with boards at the same heights. A
//: room is built one way or the other and stays so. ``stock``: the room's shelves get real
//: products (view.mjs stockRoom), so no coloured stand-in boxes are drawn on them; by default
//: where the plan has shelf slots.
export function storeFixtures(THREE, plan, { seed = 1, tint = 0xcfc6b8, deskModels = false, shelfModels = null, wear = false } = {}) {
  const g = new THREE.Group(); g.name = "store-fixtures"; g.userData.desks = [];
  const SM = shelfModels?.loadModel ? shelfKit(THREE, shelfModels).models() : null, units = new Map();
  g.userData.shelfModels = Boolean(SM);
  const mats = new Map();
  const mat = (c, extra) => { const k = `${c}|${extra ? JSON.stringify(extra) : ""}`; if (!mats.has(k)) mats.set(k, new THREE.MeshBasicMaterial({ color: c, ...(extra || {}) })); return mats.get(k); };
  const geos = new Map(), batches = new Map(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3();
  const TQ = new THREE.Quaternion(), XA = new THREE.Vector3(1, 0, 0);
  const prim = (kind, x, y, z, w, h, d, c, extra) => {
    if (!geos.has(kind)) geos.set(kind, kind === "box" ? new THREE.BoxGeometry() : kind === "ball" ? new THREE.SphereGeometry(0.5, 10, 8) : new THREE.CylinderGeometry(0.5, 0.5, 1, 14));
    // ``tilt``: turned about the fixture's own x (a produce bin sloping to the aisle).
    const { tilt, ...look } = extra || {};
    const m = mat(c, Object.keys(look).length ? look : undefined), key = kind + m.uuid;
    if (!batches.has(key)) batches.set(key, { geo: geos.get(kind), m, list: [] });
    batches.get(key).list.push(M.compose(V.set(x, y, z), tilt ? TQ.setFromAxisAngle(XA, tilt) : Q, S.set(w, h, d)).clone().premultiply(frame));
  };
  const box = (...a) => prim("box", ...a), ball = (...a) => prim("ball", ...a), can = (...a) => prim("can", ...a);
  let frame = new THREE.Matrix4();
  let n = (seed >>> 0) || 7; const r = () => { n = (n * 1103515245 + 12345) >>> 0; return (n >>> 8) / 16777216; };
  const steel = 0xb8c0c4, dark = 0x2a2d30, wood = 0x8a6440, light = 0xf4f2ee;
  // Shelving: uprights, ``rows`` shelves, goods on each. Its length runs along local x.
  // (A room whose shelves get real products faced on them has none of the coloured stand-ins.)
  // ``model``: the shelf-kit model it is -- its units put in that model's instanced mesh, each
  // stretched to its place; drawn from boxes only until the kit has the models, its boards then
  // at the model's heights (the products stand on them either way).
  const shelving = (len, deep, rows, h, colour = steel, _goods = false, model = null) => {
    const ys = model ? shelfLevels(model, h, { top: true }).map((L) => L.y - 0.019) : Array.from({ length: rows }, (_, i) => 0.15 + i * (h - 0.25) / Math.max(1, rows - 1));
    if (model && SM?.[model]) {
      for (const u of shelfUnits(model, len, deep, h)) (units.get(model) || units.set(model, []).get(model)).push(M.compose(V.set(u.x, 0, u.z), Q, S.set(u.sx, u.sy, u.sz)).clone().premultiply(frame));
    } else {
      for (const s of [-1, 1]) box(s * (len / 2 - 0.02), h / 2, 0, 0.04, h, deep, colour);
      if (!model) box(0, h / 2, deep / 2 - 0.02, len, h, 0.03, 0xe8e4dc);
      for (const y of ys) box(0, y, 0, len, 0.03, deep, colour);
    }
    // (The top board of a model is left bare of stand-ins, as it is of stock.)
    // (No coloured boxes for goods, on any shelf: what stands on a board is the shop's own stock,
    // each thing its model -- view.mjs stockRoom -- or the board is bare.)
  };
  const tillsDrawn = [], wallCol = 0xd3cbbd;
  for (const f of plan.fixtures) {
    // Each fixture in its own frame: x along it, its front to -z (toward the room). A wall
    // fixture faces in from its wall, a rear one faces the door, an island runs front to back.
    // (rotationY(θ) turns the front, -z, to (-sin θ, -cos θ): a fixture on the wall at side s
    // faces -s, so θ = s·π/2; the back wall's faces the door, θ = π.)
    if (f.yaw !== undefined && f.len !== undefined) {
      // A fixture planned with its own frame (grocery-room.mjs).
      frame = new THREE.Matrix4().makeRotationY(f.yaw).setPosition(f.x, 0, f.z);
      if (drawGrocery(f, { box, can, ball }, { tint: plan.accent ? parseInt(plan.accent.slice(1), 16) : tint, r })) continue;
    }
    const { yaw, along, deep } = fixtureFrame(f);
    frame = new THREE.Matrix4().makeRotationY(yaw).setPosition(f.x, 0, f.z);
    if (f.role === "cooler_doors" && drawGrocery({ ...f, len: along, deep }, { box, can, ball }, { tint, r })) continue;
    switch (f.role) {
      case "partition": {
        frame = new THREE.Matrix4().setPosition(0, 0, f.z);
        // (An open way through to the stock room, cased with the room's trim below: no door in it.)
        const half = plan.width / 2, gap = STOCK_WAY_M;
        box((-half + f.door - gap / 2) / 2, 1.6, 0, f.door - gap / 2 + half, 3.2, 0.1, 0xd8d0c2);
        box((f.door + gap / 2 + half) / 2, 1.6, 0, half - f.door - gap / 2, 3.2, 0.1, 0xd8d0c2);
        box(f.door, 2.65, 0, gap, 1.1, 0.1, 0xd8d0c2);
        break;
      }
      // The shelves across the back of the shop floor: the trade's units, the shop's wares on them.
      case "stocked": shelving(along, deep, 4, shelfHeight(f.role), shelfModelFor(f.role, plan.program) === "bookcase" ? wood : steel, false, shelfModelFor(f.role, plan.program)); break;
      case "chiller": shelving(along, deep, 5, 2.0, 0xdfe4e6); box(0, 1.0, -deep / 2, along, 2.0, 0.02, 0xbfe3f0, { transparent: true, opacity: 0.35 }); box(0, 2.05, -deep / 2 + 0.05, along, 0.12, 0.1, 0xf4fbff); break;
      case "shelf": case "stock_shelf": case "pegboard": case "bookshelf": case "dispensary":
        // (The stock room's shelves are never stocked: bare boards, no stand-ins.)
        shelving(along, deep, f.role === "pegboard" ? 6 : 5, shelfHeight(f.role), f.role === "bookshelf" ? wood : f.role === "pegboard" ? 0xc9a36a : steel, false, shelfModelFor(f.role, plan.program));
        if (f.role === "dispensary") { box(0, 0.5, -deep / 2 - 0.35, along, 1.0, 0.55, light); box(0, 1.02, -deep / 2 - 0.35, along + 0.05, 0.04, 0.62, 0x9ab0a8); }
        break;
      // An aisle unit: racks open to both sides (one model across the whole depth); from boxes, two
      // runs back to back.
      case "gondola":
        if (SM?.gondola) { shelving(along, deep, 4, shelfHeight(f.role), steel, false, "gondola"); break; }
        for (const turn of [0, Math.PI]) { if (turn) frame.multiply(new THREE.Matrix4().makeRotationY(turn)); shelving(along, deep * 0.48, 4, shelfHeight(f.role), steel, false, "gondola"); }
        break;
      case "rail": {
        box(0, 1.55, 0, along, 0.03, 0.03, steel); for (const s of [-1, 1]) box(s * along / 2, 0.78, 0, 0.03, 1.56, 0.03, steel);
        // (The clothes on it are the shop's real ones where it sells what you can try on: try-on.mjs.)
        if (!wear) for (let k = 0; k < Math.floor(along / 0.07); k += 1) { const c = [0x1d2230, 0xf4f4f2, 0x8e2b25, 0x3f5a80, 0xcfc4ae, 0x2f4a3a][Math.floor(r() * 6)]; box(-along / 2 + 0.05 + k * 0.07, 1.15, 0, 0.03, 0.7 + r() * 0.2, deep * 0.7, c); }
        break;
      }
      case "display_table": case "flower_table": case "produce": case "folding": case "high_table": {
        const h = f.role === "high_table" ? 1.05 : f.role === "produce" ? 0.8 : 0.78;
        box(0, h, 0, along, 0.05, deep, f.role === "folding" ? light : wood);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(sx * (along / 2 - 0.05), h / 2, sz * (deep / 2 - 0.05), 0.05, h, 0.05, dark);
        if (f.role === "flower_table") for (let k = 0; k < 6; k += 1) { const x = -along / 2 + 0.15 + k * (along - 0.3) / 5; can(x, h + 0.15, 0, 0.18, 0.3, 0.18, 0x5d6f7a); for (let j = 0; j < 4; j += 1) ball(x + (r() - 0.5) * 0.15, h + 0.38 + r() * 0.15, (r() - 0.5) * 0.12, 0.11, 0.11, 0.11, [0xd64570, 0xf2c14e, 0xf5f0e6, 0xe76f51][Math.floor(r() * 4)]); }
        else if (f.role === "produce" && !plan.shelves?.length) for (let k = 0; k < 4; k += 1) { const c = [0xd64045, 0xf2a03d, 0x7cb342, 0xffd23f][k]; box(-along / 2 + (k + 0.5) * along / 4, h + 0.08, 0, along / 4 - 0.05, 0.12, deep - 0.1, 0x8a6a45); for (let j = 0; j < 8; j += 1) ball(-along / 2 + (k + 0.5) * along / 4 + (r() - 0.5) * 0.25, h + 0.17, (r() - 0.5) * (deep - 0.2), 0.09, 0.09, 0.09, c); }
        else if (f.role === "high_table") { for (const s of [-1, 1]) { can(s * 0.5, 0.38, 0, 0.32, 0.04, 0.32, dark); can(s * 0.5, 0.2, 0, 0.04, 0.4, 0.04, steel); } }
        // (A display table's goods are the shop's real ones where its shelves get them.)
        // (A display table's goods are the shop's real ones, or it is bare: no coloured boxes.)
        break;
      }
      case "plant_tiers": for (let i = 0; i < 3; i += 1) { box(0, 0.3 + i * 0.4, -deep / 2 + 0.15 + i * 0.15, along, 0.04, 0.25, wood); for (let k = 0; k < 4; k += 1) { const x = -along / 2 + 0.15 + k * (along - 0.3) / 3; can(x, 0.4 + i * 0.4, -deep / 2 + 0.15 + i * 0.15, 0.14, 0.16, 0.14, 0xb5653a); ball(x, 0.58 + i * 0.4, -deep / 2 + 0.15 + i * 0.15, 0.24, 0.24, 0.24, 0x3f7a4a); } } break;
      case "styling": { box(0, 0.45, 0, along, 0.9, deep * 0.6, light); box(0, 1.45, deep * 0.25, along * 0.8, 1.0, 0.03, 0xbfd6dc); box(0, 0.48, -deep - 0.2, 0.55, 0.12, 0.55, dark); box(0, 0.85, -deep - 0.45, 0.5, 0.6, 0.08, dark); can(0, 0.22, -deep - 0.2, 0.08, 0.44, 0.08, steel); break; }
      case "shampoo": box(0, 0.45, 0, along, 0.9, 0.4, light); box(0, 0.95, 0, 0.5, 0.15, 0.35, 0xf4f4f2); box(0, 0.45, -0.6, 0.6, 0.5, 0.7, dark); break;
      case "washer": case "dryer": box(0, f.role === "dryer" ? 0.95 : 0.45, 0, along * 0.95, f.role === "dryer" ? 1.9 : 0.9, deep * 0.95, 0xf4f4f2); can(0, f.role === "dryer" ? 1.3 : 0.5, -deep / 2, 0.42, 0.02, 0.42, 0x8aa1ad); break;
      case "bulk": box(0, 0.06, 0, along, 0.12, deep, 0x4a4038); box(0, 1.2, deep / 2 - 0.015, along, 2.16, 0.03, 0xc9a36a); break;
      case "mannequin": { if (wear) break; const o = [[0x1d2230, 0xf4f4f2], [0x8e2b25, 0x1f1f23], [0xcfc4ae, 0x3f5a80]][Math.floor(r() * 3)]; can(0, 0.4, 0, 0.03, 0.8, 0.03, dark); can(0, 1.2, 0, 0.34, 0.55, 0.26, o[0]); can(0, 0.75, 0, 0.3, 0.4, 0.24, o[1]); ball(0, 1.62, 0, 0.18, 0.22, 0.18, 0xd8cbb8); break; }
      case "fitting": box(0, 1.1, 0.5, along, 2.2, 0.04, light); for (const s of [-1, 1]) box(s * along / 2, 1.1, 0, 0.04, 2.2, deep, light); box(0, 1.15, -deep / 2, along, 1.9, 0.02, 0x7d3c5a); break;
      case "waiting": box(0, 0.42, 0, along, 0.08, deep, dark); box(0, 0.2, 0, along - 0.1, 0.4, deep - 0.1, steel); break;
      case "armchair": box(0, 0.25, 0, 0.8, 0.5, 0.8, 0x6b4f3a); box(0, 0.65, 0.33, 0.8, 0.6, 0.14, 0x6b4f3a); for (const s of [-1, 1]) box(s * 0.36, 0.55, 0, 0.1, 0.25, 0.8, 0x6b4f3a); break;
      case "workbench": case "desk":
        // (The one who works at a desk sits behind it, on +z, facing the room.)
        if (f.role === "desk" && deskModels) { g.userData.desks.push({ m: frame.clone(), w: along, d: deep, seed: Math.floor(r() * 2 ** 31), desk: true, user: 1 }); break; }
        box(0, 0.86, 0, along, 0.05, deep, wood); for (const s of [-1, 1]) box(s * (along / 2 - 0.04), 0.43, 0, 0.06, 0.86, deep - 0.06, dark); if (f.role === "desk") { box(0, 1.1, 0.15, 0.5, 0.32, 0.03, dark); box(0, 0.89, -0.1, 0.42, 0.015, 0.14, dark); } break;
      case "backbar": shelving(along, deep, 3, 1.8, wood, false); for (let k = 0; k < Math.floor(along / 0.12); k += 1) can(-along / 2 + 0.08 + k * 0.12, 1.0 + (k % 3) * 0.4, 0, 0.07, 0.3, 0.07, [0x2f5d3a, 0x8a5a2e, 0xc0c8cc, 0x6b2a24][k % 4], { transparent: true, opacity: 0.85 }); break;
      case "booth_wall": box(0, 0.22, 0, along, 0.44, deep * 0.35, wood); box(0, 0.47, 0, along, 0.1, deep * 0.33, 0x7e2b27); box(0, 0.85, deep * 0.15, along, 0.7, 0.12, 0x7e2b27); box(0, 0.74, -deep * 0.35, along * 0.8, 0.04, 0.6, wood); break;
      case "till": case "bar": {
        // The counter: its front to the room, the till(s) on top facing the staff side.
        box(0, 0.5, 0, along, 1.0, deep, tint); box(0, 1.02, 0, along + 0.04, 0.05, deep + 0.06, 0xe9e4da);
        const tills = f.role === "bar" ? 0 : f.tills || 1;
        for (let k = 0; k < tills; k += 1) { const x = -along / 2 + (k + 0.5) * along / tills; box(x, 1.16, 0.05, 0.36, 0.24, 0.3, dark); box(x, 1.3, 0.1, 0.3, 0.2, 0.03, 0x1d3b4a); }
        if (f.role === "till") tillsDrawn.push(f);
        if (f.role === "bar") for (let k = 0; k < Math.floor(along / 0.6); k += 1) { const x = -along / 2 + 0.3 + k * 0.6; can(x, 0.75, -deep / 2 - 0.35, 0.36, 0.05, 0.36, dark); can(x, 0.38, -deep / 2 - 0.35, 0.05, 0.75, 0.05, steel); }
        break;
      }
      default: box(0, 0.6, 0, along, 1.2, deep, steel);
    }
  }
  // Built-in shelving (BUILT_IN): each wall and back unit closed in to the wall -- a bulkhead from
  // its top to the ceiling, a cheek at each end, a kick board under it and a wooden fascia.
  if (plan.builtIn) for (const f of plan.fixtures) {
    if (!(f.wall || f.role === "stocked") || !shelfModelFor(f.role, plan.program)) continue;
    const { yaw, along, deep } = fixtureFrame(f), H = shelfHeight(f.role);
    frame = new THREE.Matrix4().makeRotationY(yaw).setPosition(f.x, 0, f.z);
    box(0, (H + 3.2) / 2, 0.01, along + 0.04, 3.2 - H, deep + 0.02, wallCol);
    box(0, H + 0.04, -deep / 2 - 0.006, along + 0.04, 0.08, 0.012, wood);
    for (const s of [-1, 1]) box(s * (along / 2 + 0.012), 1.6, 0.01, 0.024, 3.2, deep + 0.02, wallCol);
  }
  // The checkout, plain to see from the door: a hanging board over the counter and a mat on the
  // floor where you stand to pay (the pop-up asks there: shop-floor.mjs offer).
  for (const f of tillsDrawn) {
    const side = f.side || 0, mx = side ? f.x - side * (f.w / 2 + 0.6) : f.x, mz = side ? f.z : f.z - f.d / 2 - 0.6;
    frame = new THREE.Matrix4();
    box(mx, 0.006, mz, side ? 0.95 : Math.min(f.w, 1.6), 0.012, side ? Math.min(f.d, 1.5) : 0.95, 0x7a2f2a);
    for (const s0 of [-0.5, 0.5]) box(f.x + s0, 2.92, f.z, 0.012, 0.56, 0.012, 0x9aa0a4);
    const doc = globalThis.document;
    if (doc) {
      const tex = new THREE.CanvasTexture(signCanvas(doc, { sections: ["Pay here"] }, plan.accent || "#7a2f2a"));
      if ("SRGBColorSpace" in THREE) tex.colorSpace = THREE.SRGBColorSpace;
      const board = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.45), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
      board.name = "checkout-sign"; board.position.set(f.x, 2.42, f.z); board.rotation.y = Math.PI;
      g.add(board);
    } else box(f.x, 2.42, f.z, 1.3, 0.45, 0.02, 0xf7f5ef);
  }
  if (plan.grocery) {
    // The shelves of the cases and tables (the gondolas draw their own): a board under each
    // shelf's goods and its price-ticket strip along the front edge.
    for (const sh of plan.shelves || []) {
      const f = plan.fixtures[sh.fixture];
      if (!f || f.role === "gondola" || f.role === "checkout") continue;
      frame = new THREE.Matrix4().makeRotationY(sh.yaw).setPosition(sh.x, 0, sh.z);
      const cold = f.role !== "produce_table";
      box(0, sh.y - 0.012, 0, sh.len, 0.024, sh.deep, cold ? 0xdfe3e4 : 0x6f5238);
      box(0, sh.y + 0.012, -sh.deep / 2 + 0.006, sh.len, 0.045, 0.012, cold ? 0xf3f1e8 : 0xe9dcb8);
    }
    // Strip lights down every aisle under the ceiling, and the hanging signs.
    frame = new THREE.Matrix4();
    for (const sg of plan.signs || []) if (sg.number) box(sg.x, 3.13, sg.z, 0.16, 0.035, Math.max(2, plan.floorEnd - 7), 0xfffdf4);
    for (const x of [-plan.width / 4, plan.width / 4]) box(x, 3.13, 2.6, 0.16, 0.035, 3.6, 0xfffdf4);
    const doc = globalThis.document;
    if (doc) for (const sg of plan.signs || []) {
      const tex = new THREE.CanvasTexture(signCanvas(doc, sg, plan.accent));
      if ("SRGBColorSpace" in THREE) tex.colorSpace = THREE.SRGBColorSpace;
      const board = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.52), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
      board.position.set(sg.x, sg.y, sg.z); board.rotation.y = sg.wall ? sg.yaw + Math.PI : Math.PI;
      g.add(board);
      if (!sg.wall) for (const s0 of [-0.6, 0.6]) box(sg.x + s0, sg.y + 0.45, sg.z, 0.01, 0.38, 0.01, 0x9aa0a4);
    }
  }
  for (const { geo, m, list } of batches.values()) {
    const mesh = new THREE.InstancedMesh(geo, m, list.length);
    list.forEach((x, i) => mesh.setMatrixAt(i, x));
    mesh.frustumCulled = false;
    g.add(mesh);
  }
  // The shelf units: one instanced mesh a model. (The model's geometry, material and picture are
  // every room's -- ``shared``: the room's disposal lets go of the instances only.)
  for (const [name, list] of units) {
    const mesh = new THREE.InstancedMesh(SM[name].geometry, SM[name].material, list.length);
    list.forEach((x, i) => mesh.setMatrixAt(i, x));
    mesh.name = `store-shelves:${name}`; mesh.frustumCulled = false; mesh.receiveShadow = true;
    mesh.userData.shared = true; mesh.userData.sharedInteriorAsset = true;
    g.add(mesh);
  }
  const way = STOCK_WAY_M / 2;
  // Each fixture also stands in the page's collider index (object-catalogue.mjs holders; docs/89
  // P-7): a box its size, named for what it is, so a thing pushed or a car driven into the shop
  // meets it. Drawn together above, it is held where it stands (``fixed``): it rocks and sheds,
  // never slides away from its drawing.
  for (const f of plan.fixtures) {
    if (!(f.w > 0) || !(f.d > 0)) continue;
    if (f.role === "partition") {   // the wall either side of its way through
      for (const [x0, x1] of [[-f.w / 2, f.door - way], [f.door + way, f.w / 2]]) {
        if (x1 - x0 < 0.05) continue;
        const holder = new THREE.Group(); holder.position.set((x0 + x1) / 2, 0, f.z);
        holder.userData = { surface: "furnishing:shelf", size_m: [x1 - x0, 2.4, f.d], fixed: true, store_fixture: f.role };
        holder.add(new THREE.Object3D()); g.add(holder);
      }
      continue;
    }
    const h = f.h ?? (f.role === "till" || f.role === "counter" || f.role === "bar" ? 1.05 : 1.8);
    const holder = new THREE.Group();
    holder.position.set(f.x, 0, f.z);
    holder.userData = { surface: `furnishing:${f.role === "stocked" ? "shelf" : f.role}`, size_m: [f.w, h, f.d], fixed: true, store_fixture: f.role };
    holder.add(new THREE.Object3D());
    g.add(holder);
  }
  // The room's own woodwork (room-trim.mjs, docs/154): a rubber base round the walls, square
  // casings at the stock room's way through, a slim bead at the ceiling. Unlit, as the room is.
  const HW = Math.max(0.25, plan.width / 2 - 0.031), back = Math.max(0.5, plan.depth - 0.031), part = plan.fixtures.find((f) => f.role === "partition");
  const look = trimLook({ id: seed, usage: "retail" });
  const trim = trimPlan({ outline: [[[-HW, 0], [HW, 0], [HW, back], [-HW, back]]], ceiling: 3.2, gaps: [{ p: [-HW, 0], q: [HW, 0], y0: 0, y1: 3.2 }],
    walls: part ? [{ a: [-HW, part.z], b: [part.door - way, part.z], thick: 0.1, ea: 0.02, eb: 0 }, { a: [part.door + way, part.z], b: [HW, part.z], thick: 0.1, ea: 0, eb: 0.02 }] : [],
    openings: part ? [{ a: [part.door - way, part.z], b: [part.door + way, part.z], width: STOCK_WAY_M, height: 2.1, thick: 0.1, type: "doorway" }] : [] }, look);
  const woodwork = unlitTrimMesh(THREE, trim, look, mat(0xffffff, { vertexColors: true })); if (woodwork) g.add(woodwork);
  return g;
}

//: Whether the shelf models are settled for ``ctx`` ({loadModel, asset}) -- in, or failed for good
//: -- so a room built now is built as it will stay; asking starts the loading. The page's view
//: holds a shop's room back from the street's windows until then (a few hundred ms, once).
//: ``shelvesLoaded``: the promise of the same (true: the models are in).
storeFixtures.shelvesSettled = (THREE, ctx) => !ctx?.loadModel || shelfKit(THREE, ctx).settled();
storeFixtures.shelvesLoaded = (THREE, ctx) => (ctx?.loadModel ? shelfKit(THREE, ctx).ready : Promise.resolve(false));
