// Two things meeting, for the books and the eye at once: how far each car's body gives, from its weight, the speed and how stiff
// that part of it is, and the marks that leaves (car-dents.mjs). The stiffness is the object catalogue's (mechanics.vehicles: a
// front of a car takes 52 kN + 310 kN for each metre pushed in, on every metre of width), the weight the car's own (rules.json
// vehicles.cars): the same crash bends a Minnow more than a Drayman. What it costs to have it put right is here too.
//
// Pure. docs/220-cars.md. tests/city_car_crash.test.mjs.
import { bodyDims, bodyOf } from "./vehicles.mjs";
import { carOf, shadeFor } from "./cars.mjs";
import { addMarks, cleanMark, deepest, marksOf, wheelsOf } from "./car-dents.mjs";
import { impactOn, newDamage } from "./crash.mjs";

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const CRUSH = Object.freeze({ e: 0.12, pane_m: 0.08, screen_m: 0.4, rear_pane_m: 0.22, scrape_ms: 0.7, touch_ms: 0.8 });

//: What a car is to a crash: {model, body, dims [over the mirrors, high, long], half (to its doors), kg, how: the catalogue's class}.
export function bodyFor(R, catalogue, v) {
  const b = bodyOf(v.model, v.shade ?? 0), dims = bodyDims(b), V = catalogue.mechanics.vehicles, how = V.classes[V.by_model[v.model]] || V.classes.car;
  return { model: v.model, body: b.id, dims, half: wheelsOf(b.id, dims)[3], kg: carOf(R, v.model, v.shade ?? 0)?.kg || how.kg, how };
}
//: The same for Unreal, which works a blow out itself in the tick it feels it (KerbsideCarCrush.h FKerbsideCarShell): {dims, wheels [front hub, rear hub, tire, doors], front, rear, side, bumper, edge}.
export function shellOf(R, catalogue, row) { const [model, body] = row.id.split("."), b = bodyFor(R, catalogue, { model, shade: shadeFor(row.id) }); return { dims: b.dims, wheels: wheelsOf(body, b.dims), front: b.how.front, rear: b.how.rear, side: b.how.side, bumper: b.how.bumper_m, edge: b.how.bonnet_edge_m }; }
//: What is on a car, as far as it is drawn: {marks, glass, scrapes}.
export const harmOf = (d, b) => ({ marks: d?.marks || (d ? marksFrom(d, b.dims, b.body) : []), glass: d?.glass || [0, 0, 0, 0], scrapes: d?.scrapes || Array(4).fill(d?.scratch || 0) });
//: A place and a way in the world, as the car has them: across to its right, up, and to its rear.
export const intoCar = (c, x, z) => { const dx = x - c.x, dz = z - c.z, s = Math.sin(c.yaw), k = Math.cos(c.yaw); return [dx * k - dz * s, dx * s + dz * k]; };
export const wayInCar = (c, x, z) => intoCar({ x: 0, z: 0, yaw: c.yaw }, x, z);
export const outOfCar = (c, a, b) => { const s = Math.sin(c.yaw), k = Math.cos(c.yaw); return [c.x + a * k + b * s, c.z - a * s + b * k]; };
//: Which part of it is pushed by something going (nx, nz) in its frame.
export const zoneOfWay = (nx, nz) => (Math.abs(nz) >= Math.abs(nx) ? (nz > 0 ? "front" : "rear") : nx > 0 ? "left" : "right");
const stiff = (b, zone) => b.how[zone === "left" || zone === "right" ? "side" : zone];

//: How far each of them is pushed in (m) by ``joules`` between them, over ``wide`` metres: both push with one force. ``b`` null:
//: what it ran into does not give.
export function crushOf(a, za, b, zb, joules, wide) {
  const kn = joules / 1000, one = (q, zone, F) => { if (!q) return [0, 0]; const [A, B] = stiff(q, zone), c = Math.max(0, (F / wide - A) / B); return [c, wide * (A * c + B * c * c / 2)]; };
  let lo = 0, hi = 50; const spent = (F) => one(a, za, F)[1] + one(b, zb, F)[1]; while (spent(hi) < kn && hi < 1e6) hi *= 2;
  for (let i = 0; i < 40; i += 1) { const m = (lo + hi) / 2; if (spent(m) < kn) lo = m; else hi = m; }
  return [one(a, za, hi)[0], one(b, zb, hi)[0]];
}

//: What one blow does to one car. ``c``: the car {x, z, yaw} and ``b`` its body (bodyFor); ``at`` {x, z, y} where it was met, ``way``
//: {x, z} the way it was pushed, ``crush`` how far (m), ``by``: {half, lo, hi} what met it (half 0: a wall), ``slip`` {x, z} how fast
//: that ran along it (m/s, as the car has it). Returns what cmd_collision takes: {zone, bias, at, level, wide, glass, scratched, marks}.
export function blowOn(c, b, { at, way, crush, by, slip = null, hard = 0 }) {
  const [px, pz] = intoCar(c, at.x, at.z), [nx, nz] = wayInCar(c, way.x, way.z), zone = zoneOfWay(nx, nz), end = zone === "front" || zone === "rear", [, h, l] = b.dims, most = deepest([nx, 0, nz], b.dims), depth = Math.min(crush, most);
  const x = clamp(px, -b.half, b.half), z = clamp(pz, -l / 2, l / 2), y = clamp(at.y ?? 0.55, 0.25, h * 0.7), marks = [];
  if (depth >= 0.006) marks.push(["d", x, y, z, nx, 0, nz, depth, by.half, by.lo, by.hi]);
  const fast = slip ? Math.hypot(slip.x, slip.z) : 0, scratched = fast > CRUSH.scrape_ms || hard > CRUSH.touch_ms;
  if (fast > CRUSH.scrape_ms) {
    // (Along the side it was met on, the way the thing ran: never off the end of the car.)
    const [sx, sz] = wayInCar(c, slip.x, slip.z), long = Math.min(3, 0.2 + fast * 0.22), ex = end ? clamp(x + Math.sign(sx || 1) * long, -b.half * 0.95, b.half * 0.95) : x, ez = end ? z : clamp(z + Math.sign(sz || 1) * long, -l / 2 + 0.15, l / 2 - 0.15);
    marks.push(["s", x, y, z, ex, y + 0.03, ez, clamp(0.035 + hard * 0.012, 0.035, 0.12), clamp(0.2 + hard * 0.09, 0, 1)]);
  } else if (scratched) { const s = 0.1 + Math.min(0.5, hard * 0.05); marks.push(end ? ["s", x - s, y, z, x + s, y + 0.02, z, 0.05, 0.3] : ["s", x, y, z - s, x, y + 0.02, z + s, 0.05, 0.3]); }
  const glass = zone === "front" ? (depth >= CRUSH.screen_m ? ["windscreen"] : []) : zone === "rear" ? (depth >= CRUSH.rear_pane_m ? ["rear"] : []) : depth >= CRUSH.pane_m * 1.6 ? [zone] : [];
  const across = end ? 2 * b.half : l;
  return { zone, bias: end ? clamp(x / b.half, -1, 1) : 0, at: end ? 0 : clamp(z / (l / 2), -1, 1), level: clamp(depth / most, 0, 1), wide: by.half ? clamp(2 * by.half / across, 0.08, 1) : 1, scratched, glass, marks: marks.map((m) => cleanMark(m, b.dims, b.body)).filter(Boolean) };
}
//: What a car is to whatever it runs into: how wide and how high its bodywork meets it there.
export const metBy = (b, zone) => ({ half: zone === "front" || zone === "rear" ? b.half : Math.min(2, b.dims[2] * 0.42), lo: Math.max(0.15, b.how.bumper_m - 0.3), hi: Math.max(b.how.bumper_m + 0.3, b.how.bonnet_edge_m + 0.08) });
export const THINGS = Object.freeze({ wall: { half: 0, lo: 0, hi: 9 }, post: { half: 0.1, lo: 0, hi: 9 } });

//: A car's damage after one more blow: the books' (crash.mjs impactOn) with the marks it left; ``where`` as blowOn gives it, or without
//: marks (the city's own crashes), which are then made from it.
export function damaged(was, where, { model, shade = 0, speed = 0 }) {
  const b = bodyOf(model || "sedan", shade), dims = bodyDims(b), d = impactOn(was, { zone: "front", ...(where || {}), speed }), fresh = Array.isArray(where?.marks) ? where.marks.slice(0, 6) : marksOf({ zone: "front", ...(where || {}) }, dims, { speed, body: b.id });
  d.marks = addMarks(was?.marks || (was ? marksFrom(was, dims, b.id) : []), fresh, dims, b.id);
  return d;
}
//: The marks of a car damaged before marks were kept.
export function marksFrom(d, dims, body) { const out = []; for (const [i, zone] of ["front", "rear", "left", "right"].entries()) if (d[zone] > 0.01 || d.scrapes?.[i] > 0) out.push(...marksOf({ zone, level: d[zone], bias: d.bias, at: d.at, wide: d.wide?.[i] ?? 1 }, dims, { body, scraped: d.scrapes?.[i] > 0 })); return out; }
//: Shot: a hole where it went in, and the glass there broken. ``pane``: null, or which.
export function shotAt(was, mark, pane, { model, shade = 0 }) {
  const b = bodyOf(model || "sedan", shade), d = { ...newDamage(), ...(was || {}) }; d.glass = [...d.glass];
  d.marks = addMarks(was?.marks || (was ? marksFrom(was, bodyDims(b), b.id) : []), [mark], bodyDims(b), b.id);
  const i = ["windscreen", "rear", "left", "right"].indexOf(pane); if (i > 0) d.glass[i] = 1;   // (laminated: the windscreen keeps its hole)
  return d;
}
//: Where a line from ``from`` going ``d`` (a unit, y up) first meets a car within ``most`` metres: {m, mark, pane} or null. The car is
//: its bodywork and, on top, its narrower cabin: bonnet and boot are lower than its roof.
export function lineInto(c, b, from, d, most) {
  const [ox, oz] = intoCar(c, from.x, from.z), [dx, dz] = wayInCar(c, d.x, d.z), [, h, l] = b.dims, sill = b.how.glass_from_m, cab = h - sill < 0.25 ? null : b.how.bonnet_m > 0.7 ? [-l / 2 + b.how.bonnet_m + 0.35, l / 2 - (l > 4.9 && b.model === "pickup" ? 2 : 0.25)] : [-l / 2 + 0.1, l / 2 - 0.05];
  const into = (lo, hi) => { let a = 0, z = most, face = null; for (let i = 0; i < 3; i += 1) { const o = [ox, from.y - (c.y || 0), oz][i], v = [dx, d.y, dz][i]; if (Math.abs(v) < 1e-6) { if (o < lo[i] || o > hi[i]) return null; continue; } const p = (lo[i] - o) / v, q = (hi[i] - o) / v, n = Math.min(p, q), f = Math.max(p, q); if (n > a) { a = n; face = i; } z = Math.min(z, f); if (a > z) return null; } return face === null ? null : { m: a, face }; };
  const low = into([-b.half, 0.2, -l / 2], [b.half, sill, l / 2]), high = cab ? into([-b.half + 0.1, sill, cab[0]], [b.half - 0.1, h, cab[1]]) : null, hit = high && (!low || high.m < low.m) ? high : low; if (!hit) return null;
  const p = [ox + dx * hit.m, from.y - (c.y || 0) + d.y * hit.m, oz + dz * hit.m], glass = hit === high && hit.face !== 1 && p[1] < h - 0.12;
  return { m: hit.m, mark: ["h", ...p, dx, d.y, dz], pane: glass ? (hit.face === 0 ? (p[0] < 0 ? "left" : "right") : p[2] < 0 ? "windscreen" : "rear") : null };
}

// ---- how it goes with that on it ---------------------------------------------------------------------
//: {pace (its top speed and its pull, times), pull (the wheel it has to be held against, -1 left .. 1 right), smoke (0 .. 1)}.
export function ailsOf(d, condition = 100) {
  const f = d?.front || 0, bad = clamp((f - 0.25) / 0.75, 0, 1), worn = clamp((45 - condition) / 45, 0, 1);
  const side = Math.abs(d?.bias || 0) > 0.15 ? d.bias : ((d?.right || 0) - (d?.left || 0)) * 0.8;
  return { pace: Math.round((1 - 0.5 * bad - 0.12 * clamp(d?.rear || 0, 0, 1)) * (1 - 0.25 * worn) * 1000) / 1000, pull: Math.round(clamp(side * (0.2 + 0.8 * bad), -1, 1) * (bad > 0 || Math.max(d?.left || 0, d?.right || 0) > 0.45 ? 0.22 : 0) * 1000) / 1000, smoke: Math.round(Math.max(clamp((f - 0.5) / 0.4, 0, 1), clamp((22 - condition) / 22, 0, 1)) * 100) / 100 };
}

// ---- having it put right ------------------------------------------------------------------------------
//: What a shop asks to make it brand new: {total, lines: [[what, amount]]}, or null when there is nothing to do. Each part by how
//: bad it is, dearer on a dear car (part of it is its own parts, part the hours, which cost the same on any).
export function repairOf(R, { model, shade = 0, damage = null, condition = 100, fault = null }) {
  const car = carOf(R, model, shade), V = R.vehicles.repair, price = car?.price || V.hour * 300, d = damage || {}, lines = [], dear = Math.sqrt(price / (V.hour * 300)), add = (what, share, hours, parts = 0) => { const amount = Math.round((price * share + parts * dear + V.hour * hours) / V.round) * V.round; if (amount > 0) lines.push([what, amount]); };
  const words = { front: "Front end", rear: "Rear end", left: "Left side", right: "Right side" };
  for (const zone of ["front", "rear", "left", "right"]) { const k = d[zone] || 0; if (k > 0.01) add(`${words[zone]} ${k >= 0.3 ? "rebuilt" : "straightened"}`, k * V.body[zone], 1 + 9 * k); }
  const glass = (d.glass || []).filter((g) => g > 0).length; if (glass) add(glass > 1 ? `${glass} windows` : "1 window", 0, glass, V.glass * glass);
  const holes = (d.marks || []).filter((m) => m[0] === "h").length; if (holes) add(holes > 1 ? `${holes} bullet holes filled` : "1 bullet hole filled", 0, 0.6 * holes);
  if (d.scratch > 0) add("Paint", 0, 2 * d.scratch, V.paint * d.scratch);
  const worn = clamp(100 - condition, 0, 100) / 100; if (worn > 0.004 || fault) add("Engine and running gear", 0, 4 * worn + (fault ? 2 : 0), V.works * worn);
  return lines.length ? { total: lines.reduce((n, [, a]) => n + a, 0), lines } : null;
}
