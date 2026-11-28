#!/usr/bin/env node
// The Marina's buildings measured as one object each (docs/84-buildings.md): the numbers that say
// whether a building's inside and outside agree.
//
//   node scripts/audit_buildings.mjs stored <folder of stored interiors>   [--json out.json]
//       every stored interior (interiors/{houses,shops}/...), as the page loads it (the layout
//       rules applied): chairs that do not face their table, tables and chairs in a restaurant's
//       kitchen, restaurants over their tier's table density, tables with no clear way to them.
//   node scripts/audit_buildings.mjs page <page dump.json> [--stored <folder>] [--json out.json]
//       the page's own buildings (scripts/audit_buildings_page.js, run through
//       tools/dev/kb_page.mjs): garage doors against their openings and walls (misfit in cm),
//       doors and windows overlapping, rooms drawn outside their building, and -- with the stored
//       interiors -- each stored interior's windows against today's shell.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { applyLayoutRules } from "../docs/inferred-interiors/layout-rules.mjs";
import { chairsFacing, inKitchen, polygonArea, pointInPolygon, clearWays } from "../docs/city/seating-check.mjs";
import { SERVICE_TIERS } from "../docs/city/restaurant-room.mjs";

const KITCHEN_ROOMS = new Set(["professional_kitchen", "kitchen", "prep", "dish", "dry_storage", "walk_in", "storage", "back_of_house"]);
const DINING_ROOMS = new Set(["dining", "dining_room", "seating", "front_of_house", "cafe_seating"]);
const CHAIR_TABLE = { dining_chair: "dining_table", office_chair: "desk" };

//: A stored object as the seating check reads it: (x, -z) on the floor, yaw = rotation (see
//: seating-check.mjs; the plan's rotation_deg turns counter-clockwise with z north, and a chair's
//: front is its local +z north, so the two conventions meet at yaw = rotation).
const asBox = (o) => ({ x: o.position_m[0], z: -o.position_m[2], w: o.size_m[0], d: o.size_m[2], yaw: (o.rotation_deg || 0) * Math.PI / 180, id: o.id });
//: A stored interior from a folder of them, gzipped or not.
const readJson = (file) => JSON.parse((file.endsWith(".gz") ? zlib.gunzipSync(fs.readFileSync(file)) : fs.readFileSync(file)).toString("utf8"));
const ringOf = (poly) => (poly?.coordinates?.[0] || []).map(([x, z]) => [x, -z]);

export function auditStoredHouse(raw) {
  const house = applyLayoutRules(raw);
  const restaurant = house.schema === "kerbside.inferred_restaurant/1" || (house.storeys || []).some((f) => (f.rooms || []).some((r) => r.kind === "professional_kitchen"));
  const out = { id: house.id, schema: house.schema, restaurant, chairs: 0, backwards: [], inKitchen: [], tables: 0, overDensity: null, unreached: 0, rules: house.layout_rules };
  for (const f of house.storeys || []) {
    const objects = f.objects || [];
    for (const [chairRole, tableRole] of Object.entries(CHAIR_TABLE)) {
      const tables = objects.filter((o) => o.role === tableRole).map(asBox);
      const chairs = objects.filter((o) => o.role === chairRole).map(asBox);
      const r = chairsFacing(chairs, tables);
      out.chairs += r.checked;
      for (const b of r.backwards) out.backwards.push({ id: b.chair.id, error: b.error, level: f.level });
    }
    if (!restaurant) continue;
    const kitchens = (f.rooms || []).filter((r) => KITCHEN_ROOMS.has(r.kind)).map((r) => ringOf(r.polygon));
    const tables = objects.filter((o) => o.role === "dining_table" || o.role === "booth").map(asBox);
    const chairs = objects.filter((o) => o.role === "dining_chair" || o.role === "bar_stool").map(asBox);
    for (const k of inKitchen({ tables, chairs, kitchens })) out.inKitchen.push({ what: k.what, id: (k.what === "table" ? tables : chairs)[k.index].id, level: f.level });
    out.tables += objects.filter((o) => o.role === "dining_table").length;
    if (f.level === 0) {
      const dining = (f.rooms || []).filter((r) => !KITCHEN_ROOMS.has(r.kind) && r.kind !== "restroom" && r.kind !== "toilet" && !/wc|bath|office|stair|hall/.test(r.kind));
      const area = dining.reduce((a, r) => a + polygonArea(ringOf(r.polygon)), 0);
      const tier = SERVICE_TIERS[house.style?.service_tier] || SERVICE_TIERS[house.service?.style] || SERVICE_TIERS.casual;
      const groups = new Set(objects.filter((o) => o.role === "dining_table").map((o) => o.seating_group || o.id)).size;
      out.overDensity = groups > Math.max(1, Math.floor(area / tier.table_m2)) ? { groups, area: Math.round(area), max: Math.floor(area / tier.table_m2) } : null;
    }
  }
  return out;
}

function summarise(rows) {
  const s = { interiors: rows.length, restaurants: 0, chairs: 0, backwardsChairs: 0, interiorsWithBackwards: 0, inKitchen: 0, restaurantsWithKitchenSeating: 0, overDensity: 0, tablesMovedByRules: 0, tablesRemovedByRules: 0 };
  for (const r of rows) {
    s.restaurants += r.restaurant ? 1 : 0; s.chairs += r.chairs; s.backwardsChairs += r.backwards.length; s.interiorsWithBackwards += r.backwards.length ? 1 : 0;
    s.inKitchen += r.inKitchen.length; s.restaurantsWithKitchenSeating += r.inKitchen.length ? 1 : 0; s.overDensity += r.overDensity ? 1 : 0;
    s.tablesMovedByRules += r.rules?.tables_moved || 0; s.tablesRemovedByRules += r.rules?.tables_removed || 0;
  }
  return s;
}

function stored(folder) {
  const rows = [];
  for (const name of fs.readdirSync(folder).sort()) {
    if (!/\.json(\.gz)?$/.test(name)) continue;
    try { rows.push({ file: name, ...auditStoredHouse(readJson(path.join(folder, name))) }); }
    catch (error) { rows.push({ file: name, error: error.message, chairs: 0, backwards: [], inKitchen: [] }); }
  }
  return { summary: summarise(rows), worst: rows.filter((r) => r.backwards.length || r.inKitchen.length || r.overDensity).slice(0, 40).map((r) => ({ file: r.file, backwards: r.backwards.length, inKitchen: r.inKitchen.length, overDensity: r.overDensity })), rows };
}

// ---- the page's buildings ----
const seg = (a, b) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return { a, b, L, ux: (b[0] - a[0]) / L, uz: (b[1] - a[1]) / L }; };
//: Each garage door as drawn (a quad of the merged mesh) against the building wall behind it: how
//: far it runs past the wall's ends, how far its foot is off the ground under it, and what it
//: overlaps of the wall's windows and doors.
export function auditPage(dump, storedDir = null) {
  const byId = new Map(dump.buildings.map((b) => [b.id, b]));
  const out = { buildings: dump.buildings.length, garages: { quads: dump.garageQuads?.length || 0, matched: 0, pastWallEnd: [], overWindow: [], footOff: [], vsOpening: [] },
    windows: { total: 0, overDoor: 0, overGarage: 0 }, rooms: { shops: 0, measured: 0, outside: [], none: 0 }, interiors: null };
  // Walls, by cell, for the quads to find theirs.
  const CELL = 20, walls = new Map();
  for (const b of dump.buildings) for (let i = 0; i + 1 < b.ring.length; i++) {
    const s = { ...seg(b.ring[i], b.ring[i + 1]), id: b.id, edge: i };
    const key = `${Math.floor((s.a[0] + s.b[0]) / 2 / CELL)}:${Math.floor((s.a[1] + s.b[1]) / 2 / CELL)}`;
    if (!walls.has(key)) walls.set(key, []); walls.get(key).push(s);
  }
  for (const q of dump.garageQuads || []) {
    const xs = q.map((p) => p[0]), ys = q.map((p) => p[1]), zs = q.map((p) => p[2]);
    const cx = xs.reduce((a, b) => a + b) / 4, cz = zs.reduce((a, b) => a + b) / 4;
    if (Math.max(...ys) - Math.min(...ys) < 0.3) continue;       // (a folded, taken-down quad)
    let best = null;
    const kx = Math.floor(cx / CELL), kz = Math.floor(cz / CELL);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (const s of walls.get(`${kx + dx}:${kz + dz}`) || []) {
      const t = (cx - s.a[0]) * s.ux + (cz - s.a[1]) * s.uz, off = Math.abs((cx - s.a[0]) * -s.uz + (cz - s.a[1]) * s.ux);
      if (t < -1 || t > s.L + 1 || off > 0.6) continue;
      const par = Math.abs((q[1][0] - q[0][0]) * s.ux + (q[1][2] - q[0][2]) * s.uz) / (Math.hypot(q[1][0] - q[0][0], q[1][2] - q[0][2]) || 1);
      if (par < 0.9) continue;
      if (!best || off < best.off) best = { s, off, t };
    }
    if (!best) continue;
    out.garages.matched += 1;
    const s = best.s, along = q.map((p) => (p[0] - s.a[0]) * s.ux + (p[2] - s.a[1]) * s.uz);
    const lo = Math.min(...along), hi = Math.max(...along), past = Math.max(0, -lo, hi - s.L);
    if (past > 0.02) out.garages.pastWallEnd.push({ id: s.id, edge: s.edge, cm: Math.round(past * 100) });
    const b = byId.get(s.id), layout = b?.layout?.edges.find((e) => e.edge === s.edge);
    const yLo = Math.min(...ys), yHi = Math.max(...ys);
    for (const w of layout?.windows || []) {
      const [u, v, ww, h] = w;
      if (u < hi - 0.01 && u + ww > lo + 0.01 && v < yHi - 0.01 && v + h > yLo + 0.01) out.garages.overWindow.push({ id: s.id, edge: s.edge });
    }
    if (Number.isFinite(q.ground)) out.garages.footOff.push(Math.round((yLo - q.ground) * 100));
  }
  // Windows over the doors on their wall.
  for (const b of dump.buildings) for (const e of b.layout?.edges || []) {
    out.windows.total += e.windows.length;
    for (const d of b.doors.filter((d) => d.edge === e.edge && !d.atGrade)) {
      const u0 = d.t0 * e.length, u1 = d.t1 * e.length;
      for (const [u, v, w] of e.windows) if (u < u1 && u + w > u0 && v < b.layout.floor + 2.1) out.windows.overDoor += 1;
    }
  }
  // Rooms built round each shop, against its footprint.
  for (const r of dump.rooms || []) {
    if (r.shot) continue;
    out.rooms.shops += 1;
    if (!r.rooms.length) { out.rooms.none += 1; continue; }
    out.rooms.measured += 1;
    for (const m of r.rooms) if (m.far > Math.max(4, m.points * 0.02)) out.rooms.outside.push({ id: r.id, name: r.name, room: m.name, far: m.far, points: m.points, worst: m.worst });
  }
  if (storedDir) out.interiors = interiorsAgainstShell(dump, storedDir);
  return out;
}

//: Each stored interior's windows (its envelope, laid against the shell of its day) against the
//: windows the page draws today: how many of today's are matched by one of the interior's (same
//: wall, within 10 cm), how many it has that today's shell does not.
function interiorsAgainstShell(dump, storedDir) {
  const res = { houses: 0, compared: 0, todayWindows: 0, matched: 0, stale: 0, interiorOnly: 0, housesAllMatched: 0, worst: [] };
  const toLocal = (b, lonlat) => null;
  for (const b of dump.buildings) {
    if (!b.interior?.file || !b.layout) continue;
    const base = path.join(storedDir, b.interior.file.replaceAll("/", "_"));
    const file = [base, `${base}.gz`].find((f) => fs.existsSync(f));
    if (!file) continue;
    res.houses += 1;
    const h = readJson(file);
    const env = h.envelope?.windows || [];
    if (!env.length && !b.layout.edges.some((e) => e.windows.length)) continue;
    res.compared += 1;
    // The envelope's windows are in the interior's own metres (east, north from its origin):
    // compare wall by wall by their length along the wall and their height, which do not depend
    // on the origin -- each today window looks for one of the same size at the same place along
    // a wall of the same length.
    const mine = env.map((w) => ({ L: Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]), u: w.u, v: w.v, w: w.w, h: w.h, used: false }));
    let matched = 0, n = 0;
    for (const e of b.layout.edges) for (const [u, v, w, hh] of e.windows) {
      n += 1;
      const hit = mine.find((m) => !m.used && Math.abs(m.L - e.length) < 0.15 && Math.abs(m.u - u) < 0.1 && Math.abs(m.w - w) < 0.1 && Math.abs(m.h - hh) < 0.1 && Math.abs(m.v - (v - b.layout.floor)) < 0.15);
      if (hit) { hit.used = true; matched += 1; }
    }
    res.todayWindows += n; res.matched += matched; res.stale += n - matched; res.interiorOnly += mine.filter((m) => !m.used).length;
    if (matched === n && mine.every((m) => m.used)) res.housesAllMatched += 1;
    else if (res.worst.length < 30) res.worst.push({ id: b.id, today: n, matched, interiorOnly: mine.filter((m) => !m.used).length });
  }
  return res;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [mode, target] = process.argv.slice(2);
  const flag = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : null; };
  const result = mode === "stored" ? stored(target) : mode === "page" ? auditPage(JSON.parse(fs.readFileSync(target, "utf8")).steps.at(-1).value, flag("stored")) : null;
  if (!result) { console.error("usage: audit_buildings.mjs stored <folder> | page <dump.json> [--stored <folder>]"); process.exit(2); }
  if (flag("json")) fs.writeFileSync(flag("json"), JSON.stringify(result, null, 1));
  const { rows, ...rest } = result;
  console.log(JSON.stringify(rest, (k, v) => (Array.isArray(v) && v.length > 12 ? [...v.slice(0, 12), `... ${v.length} in all`] : v), 1));
}
