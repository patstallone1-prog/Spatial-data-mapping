// Where you can sit, for the player in Unreal (play test, 29 December 2026: "no way to sit down"). A seat is
// where the room really has one: a restaurant's chairs and a waiting room's from the same plan the room was
// exported by (tools/unreal/shop_rooms.mjs), a home's from the house file its rooms were built from (the
// interior engine's, in the city's public store as the page reads it: module 23 requestStoreInteriors).
// A bench in the street is a model with nothing else known of it: Unreal finds its seat itself (KerbsideChoices).
//
//   {id, name, kind, x, z, floor, yaw, h, front, bed?, table?}   metres; ``yaw`` the way a sitter looks, as people's yaw is
//            (forward is -(sin, cos)); ``h`` the height of what is sat on, where the piece drawn there really has it
//            (seat-shapes.json, tools/unreal/seat_shapes.mjs); x, z where the hips come to be, and ``front`` how far before
//            them the seat ends; ``kind`` chair, sofa, bench or stool: the captured moves for it (KerbsideSeat.cpp, docs/213);
//            ``table``: a table stands over the knees: one sits down from the side and turns
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

import { DINING_PIECES, planDining } from "../../docs/city/dining-kit.mjs";
import { hash32 } from "../../docs/city/people.mjs";
import { fixtureFrame } from "../../docs/city/store-room.mjs";
import { spawnAssetFor } from "../../docs/inferred-interiors/home-kit-swap.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
//: (KERBSIDE_LIVE_HOMES: the packed game's is in the player's own folder, packed.mjs.)
export const DEFAULT_HOMES = process.env.KERBSIDE_LIVE_HOMES || resolve(HERE, "cache/homes");
//: The city's public store, where the page's own interiors are, newest run first (module 23 STORE_INTERIOR_RUNS).
const VOICES = resolve(HERE, "../../docs/city/npc-voices.json");
const RUNS = ["interiors/v4", "interiors/v3", "interiors/v2", "interiors"], FILE = /^interiors\/(v[0-9]+\/)?(houses|shops)\/[a-z0-9-]+\/osm-[0-9]+\.json$/;
//: How high one sits (m) on what, and how wide a place on it is.
const CHAIR_H = 0.45, STOOL_H = 0.72, PLACE_M = 0.62;
//: What is sat on in a home, by its role there, and what it is called.
const HOME_SEATS = { dining_chair: "Chair", chair: "Chair", desk_chair: "Desk chair", office_chair: "Desk chair", armchair: "Armchair", recliner: "Armchair", sofa: "Sofa", loveseat: "Sofa", sectional: "Sofa", bench: "Bench", booth: "Booth", banquette: "Bench", stool: "Stool", bar_stool: "Stool", ottoman: "Footstool", bed: "Bed" };
//: What stands over the knees of whoever sits at it: higher than this (m), no further before the hips than that.
const TABLES = /table|desk|counter|island|workbench/, NOT_TABLES = /coffee|item|side_table|night/, TABLE_H = 0.55, KNEES_M = 0.62;
//: From what one leans on to the middle of the hips; the furthest back from the seat's front edge, and the nearest to it (m).
const BACK_M = 0.165, DEEP_M = 0.28, EDGE_M = 0.16;
const SHAPES = JSON.parse(readFileSync(resolve(HERE, "seat-shapes.json"), "utf8"));
const isTop = (role) => TABLES.test(role || "") && !NOT_TABLES.test(role);
const KINDS = { Sofa: "sofa", Armchair: "sofa", Bench: "bench", Bed: "bench", Footstool: "bench" };
const r3 = (v) => Math.round(v * 1000) / 1000 + 0;
export const forward = (yaw) => ({ x: -Math.sin(yaw), z: -Math.cos(yaw) });

//: What is sat on of a piece of furniture ``size`` [w, h, d] big with the model ``asset``: how high, and where the hips go and
//: the seat ends, from its middle the way it looks (m).
export function seatShape(asset, size, name) {
  const [, h = 0.9, d = 0.5] = size, q = SHAPES[asset] || {}, high = q.at ?? (q.h ? q.h * h : name === "Stool" && h > 0.6 ? STOOL_H : CHAIR_H);
  const front = (q.front ?? 0.48) * d, back = q.back_m !== undefined ? -d / 2 + q.back_m : q.back !== undefined ? q.back * d : null;
  const hips = Math.min(front - EDGE_M, Math.max(back === null ? -d : back + BACK_M, front - DEEP_M));
  return { h: r3(high), hips: r3(hips), front: r3(front - hips), kind: high > 0.6 && KINDS[name] !== "bench" ? "stool" : KINDS[name] || "chair" };
}
//: A room's seats from places in its own frame ({x across, z in, yaw}): ``outOf`` puts one in the city.
const placed = (F, floor, outOf, id, list) => list.map((q, i) => ({ id: `${id}:${i}`, name: q.name, ...(({ x, z }) => ({ x: r3(x), z: r3(z) }))(outOf(F, q.x, q.z)), floor: r3(floor), yaw: r3(q.yaw + Math.atan2(F.nx, F.nz)), h: q.h || CHAIR_H, kind: q.kind || "chair", front: q.front ?? 0.2, ...(q.table ? { table: true } : {}) }));
//: A piece at {x, z} that looks along ``yaw`` in its room, and the place on it.
const upon = (q, yaw, S) => ({ x: q.x - Math.sin(yaw) * S.hips, z: q.z - Math.cos(yaw) * S.hips, yaw, h: S.h, kind: S.kind, front: S.front });
const diningChair = (piece) => { const P = DINING_PIECES[piece]; return [SHAPES[piece] ? piece : P.file.split("/")[1], P.size]; };
//: The chairs of a dining room (dining-kit.mjs, those that were really put out).
export function diningSeats(R, O, { F, plan, kitchen, floor }, id, outOf) {
  const list = planDining(plan, kitchen, O, R, hash32(String(id), "store")).filter((q) => q.role === "chair");
  return placed(F, floor, outOf, id, list.map((q) => ({ name: "Chair", ...upon(q, q.yaw, seatShape(...diningChair(q.piece), "Chair")), table: true })));
}
//: The seats of a shop's or a waiting room's plan (trade-kit.mjs ``seat``): a long one has several places.
export function shopSeats({ F, plan, floor }, id, outOf) {
  const list = [];
  for (const f of plan.fixtures || []) if (f.role === "seat") {
    const { yaw, along, deep } = fixtureFrame(f), n = Math.max(1, Math.floor(along / PLACE_M));
    for (let k = 0; k < n; k += 1) { const u = (k - (n - 1) / 2) * PLACE_M; list.push({ name: "Seat", ...upon({ x: f.x + u * Math.cos(yaw), z: f.z - u * Math.sin(yaw) }, yaw, seatShape(f.piece, [along, f.h, deep], "Seat")) }); }
  }
  return placed(F, floor, outOf, id, list);
}

//: A home's seats from its house file. ``at``: its origin in the city ({x, z}); ``floor``: how high its entrance
//: floor is; a thing's own height is from the house's ground floor. (Its plan is north up, the city's z south: the page turns it over, kerbside-adapter.mjs.)
export function homeSeats(house, id, at, floor) {
  const storeys = house?.storeys || [], door = storeys.find((s) => (s.openings || []).some((o) => o.entrance)) || storeys[0], out = [];
  for (const s of storeys) {
    // What stands over somebody's knees on this floor, in the city's frame: its middle, the ways it is wide and deep, half its size.
    const tops = (s.objects || []).filter((o) => isTop(o.role) && Array.isArray(o.position_m) && (o.size_m?.[1] ?? 0.75) > TABLE_H).map((o) => {
      const t = -(o.rotation_deg || 0) * Math.PI / 180; return { x: o.position_m[0], z: -o.position_m[2], wx: Math.cos(t), wz: Math.sin(t), a: (o.size_m?.[0] || 1) / 2, b: (o.size_m?.[2] || 0.6) / 2 };
    });
    for (const o of s.objects || []) {
      const name = HOME_SEATS[o.role]; if (!name || !Array.isArray(o.position_m) || (o.support && o.support.kind !== "floor")) continue;
      // (What is really drawn there: kerbside-adapter.mjs swaps the kit's own models in by the same rule.)
      const kit = o.size_m && !o.asset?.as_is ? spawnAssetFor(o, String(house.id || "")) : null, procedural = /^procedural:booth/.test(o.asset?.id || "") && ["banquette", "laminate"].includes(o.asset.design_id) ? `procedural:${o.asset.design_id}` : o.asset?.id;
      const [px, py, pz] = o.position_m, [w = 0.5, high = 0.9, d = 0.5] = o.size_m || [], t = -(o.rotation_deg || 0) * Math.PI / 180, bed = o.role === "bed";
      if (SHAPES[kit?.id || procedural]?.none) continue;      // (a loft bed)
      const S = seatShape(kit?.id || procedural, [w, kit?.height || high, d], name);
      // (Which way it faces: +z of the piece; which way it is wide: +x.)
      const face = { x: Math.sin(t), z: -Math.cos(t) }, wide = { x: Math.cos(t), z: Math.sin(t) };
      // On a bed you sit on its long side, looking out from it: the foot half, clear of the table by its head.
      const look = bed ? wide : face, n = bed ? 2 : Math.min(4, Math.max(1, Math.floor(w / PLACE_M))), edge = 0.2;
      for (let k = 0; k < n; k += 1) {
        // (A bed against the wall is sat on from the room: ``sides`` says which of its long sides are free, 1 and -1.)
        if (bed && Array.isArray(o.sides) && !o.sides.includes(k ? -1 : 1)) continue;
        const side = bed ? (k ? -1 : 1) : 0, u = bed ? side * (w / 2 - edge) : (k - (n - 1) / 2) * PLACE_M, v = bed ? d * 0.12 : S.hips, f = bed ? { x: look.x * side, z: look.z * side } : look;
        const x = px + wide.x * u + face.x * v, z = -pz + wide.z * u + face.z * v, front = bed ? edge : S.front;
        const table = tops.some((q) => [0.25, KNEES_M].some((far) => { const dx = x + f.x * far - q.x, dz = z + f.z * far - q.z; return Math.abs(dx * q.wx + dz * q.wz) < q.a + 0.05 && Math.abs(dz * q.wx - dx * q.wz) < q.b + 0.05; }));
        out.push({ id: `${id}:${out.length}`, name, kind: S.kind, x: r3(at.x + x), z: r3(at.z + z), floor: r3(floor + (py || 0) - (door?.elevation_m || 0)), yaw: r3(Math.atan2(-f.x, -f.z)), h: S.h, front, ...(bed ? { bed: true } : {}), ...(table ? { table: true } : {}) });
      }
    }
  }
  return out;
}

//: The house files, read from the store as the page does and kept on this machine (only what is sat on is kept).
//: ``whole``: the whole file (your own home's, which you can change: home-editor.mjs), kept beside the other under another name.
//: The home every new player is given comes with the game, so that it is there with no network (server/live/homes).
export const WITH_IT = resolve(HERE, "homes");
export class HomePlans {
  constructor({ dir = DEFAULT_HOMES, store = null, get = (url) => fetch(url), log = () => {}, whole = false } = {}) { Object.assign(this, { dir, get, log, whole, had: new Map(), indexes: null }); this.store = store ?? storeBase(); }
  async json(key) {
    const r = await this.get(new URL(key, this.store)); if (!r.ok) return null;
    const b = Buffer.from(await r.arrayBuffer()); return JSON.parse((b[0] === 0x1f && b[1] === 0x8b ? gunzipSync(b) : b).toString("utf8"));
  }
  //: {house: {storeys: ...what can be sat on}, origin: [lon, lat]} of a building, or null: it has none.
  of(id, lon, lat) { const key = String(id); if (!/^-?[0-9]+$/.test(key)) return Promise.resolve(null); if (!this.had.has(key)) { this.had.set(key, this.read(key, lon, lat).catch((e) => { this.log(`kerbside seats: ${e.message}`); this.had.delete(key); return null; })); if (this.had.size > 40) this.had.delete(this.had.keys().next().value); } return this.had.get(key); }
  async read(id, lon, lat) {
    // (``-2``: with what each piece is and the tables. One kept by an older game has neither; it serves where the store cannot be reached.)
    const path = this.dir && resolve(this.dir, `${id}${this.whole ? ".whole" : "-2"}.json`), ours = resolve(WITH_IT, `${id}.json.gz`);
    const older = () => { try { return JSON.parse(readFileSync(resolve(this.dir, `${id}.json`), "utf8")); } catch { return undefined; } };
    if (path) try { return JSON.parse(readFileSync(path, "utf8")); } catch { /* not kept yet */ }
    if (existsSync(ours)) { const house = JSON.parse(gunzipSync(readFileSync(ours))); return { origin: house.input_evidence.origin_lon_lat, house: this.part(house) }; }
    try { return await this.fetched(id, lon, lat, path); } catch (e) { const was = path && !this.whole ? older() : undefined; if (was !== undefined) return was; throw e; }
  }
  part(house) { return this.whole ? house : slim(house); }
  async fetched(id, lon, lat, path) {
    if (!this.store) return null;
    this.indexes ||= Promise.all(RUNS.map((run) => this.json(`${run}/overlay/index.json`).catch(() => null)));
    const indexes = await this.indexes; let kept = null;
    if (indexes.every((q) => !q)) { this.indexes = null; throw new Error("the homes' plans could not be read"); }
    for (const [i, index] of indexes.entries()) {
      const deg = Number(index?.tile_deg); if (!(deg > 0)) continue;
      const key = `${Math.floor(lon / deg)}_${Math.floor(lat / deg)}`; if (!index.tiles?.[key]) continue;
      const tile = await this.json(`${RUNS[i]}/overlay/${key}.json`), ref = tile?.buildings?.[id]; if (!ref && !(tile?.retired || []).map(String).includes(id)) continue;
      const house = ref && FILE.test(String(ref.file)) ? await this.json(ref.file) : null;
      if (house && Array.isArray(ref.origin_lon_lat)) kept = { origin: ref.origin_lon_lat, house: this.part(house) };
      break;
    }
    if (path) try { mkdirSync(this.dir, { recursive: true }); writeFileSync(path, JSON.stringify(kept)); } catch { /* read again next time */ }
    return kept;
  }
}
//: A house file with only its storeys, the way in, what is sat on and the tables it stands at.
export const slim = (house) => ({ ...(house.id ? { id: house.id } : {}), storeys: (house.storeys || []).map((s) => ({ elevation_m: s.elevation_m || 0, openings: (s.openings || []).filter((o) => o.entrance).slice(0, 1).map(() => ({ entrance: true })), objects: (s.objects || []).filter((o) => HOME_SEATS[o.role] || isTop(o.role)).map(({ role, position_m, size_m, rotation_deg, support, asset, sides }) => ({ role, position_m, size_m, rotation_deg, ...(sides ? { sides } : {}), ...(asset ? { asset: { id: asset.id, ...(asset.as_is ? { as_is: true } : {}), ...(asset.procedural ? { procedural: true } : {}), ...(asset.design_id ? { design_id: asset.design_id } : {}) } } : {}), ...(support ? { support: { kind: support.kind } } : {}) })) })) });
function storeBase() { try { return new URL("../../", JSON.parse(readFileSync(VOICES, "utf8")).origin).href; } catch { return null; } }

//: The best of ``seats`` for whoever stands at ``at``: free of ``people``, the nearest.
export const freeSeat = (seats, at, people = []) => seats.filter((s) => !people.some((q) => Math.hypot(q.x - s.x, q.z - s.z) < 0.5)).sort((a, b) => Math.hypot(a.x - at.x, a.z - at.z) - Math.hypot(b.x - at.x, b.z - at.z))[0] || null;
