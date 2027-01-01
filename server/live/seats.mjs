// Where you can sit, for the player in Unreal (play test, 29 December 2026: "no way to sit down"). A seat is
// where the room really has one: a restaurant's chairs and a waiting room's from the same plan the room was
// exported by (tools/unreal/shop_rooms.mjs), a home's from the house file its rooms were built from (the
// interior engine's, in the city's public store as the page reads it: module 23 requestStoreInteriors).
// A bench in the street is a model with nothing else known of it: Unreal finds its seat itself (KerbsideChoices).
//
//   {id, name, x, z, floor, yaw, h, bed?}   metres; ``yaw`` the way a sitter looks, as people's yaw is (forward is
//                                           -(sin, cos)); ``h`` the height of what is sat on
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

import { planDining } from "../../docs/city/dining-kit.mjs";
import { hash32 } from "../../docs/city/people.mjs";
import { fixtureFrame } from "../../docs/city/store-room.mjs";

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
const r3 = (v) => Math.round(v * 1000) / 1000 + 0;
export const forward = (yaw) => ({ x: -Math.sin(yaw), z: -Math.cos(yaw) });

//: A room's seats from places in its own frame ({x across, z in, yaw}): ``outOf`` puts one in the city.
const placed = (F, floor, outOf, id, list) => list.map((q, i) => ({ id: `${id}:${i}`, name: q.name, ...(({ x, z }) => ({ x: r3(x), z: r3(z) }))(outOf(F, q.x, q.z)), floor: r3(floor), yaw: r3(q.yaw + Math.atan2(F.nx, F.nz)), h: q.h || CHAIR_H }));
//: The chairs of a dining room (dining-kit.mjs, those that were really put out).
export function diningSeats(R, O, { F, plan, kitchen, floor }, id, outOf) {
  const list = planDining(plan, kitchen, O, R, hash32(String(id), "store")).filter((q) => q.role === "chair");
  return placed(F, floor, outOf, id, list.map((q) => ({ name: "Chair", x: q.x, z: q.z, yaw: q.yaw })));
}
//: The seats of a shop's or a waiting room's plan (trade-kit.mjs ``seat``): a long one has several places.
export function shopSeats({ F, plan, floor }, id, outOf) {
  const list = [];
  for (const f of plan.fixtures || []) if (f.role === "seat") {
    const { yaw, along } = fixtureFrame(f), n = Math.max(1, Math.floor(along / PLACE_M));
    for (let k = 0; k < n; k += 1) { const u = (k - (n - 1) / 2) * PLACE_M; list.push({ name: "Seat", x: f.x + u * Math.cos(yaw), z: f.z - u * Math.sin(yaw), yaw }); }
  }
  return placed(F, floor, outOf, id, list);
}

//: A home's seats from its house file. ``at``: its origin in the city ({x, z}); ``floor``: how high its entrance
//: floor is; a thing's own height is from the house's ground floor. (Its plan is north up, the city's z south: the page turns it over, kerbside-adapter.mjs.)
export function homeSeats(house, id, at, floor) {
  const storeys = house?.storeys || [], door = storeys.find((s) => (s.openings || []).some((o) => o.entrance)) || storeys[0], out = [];
  for (const s of storeys) for (const o of s.objects || []) {
    const name = HOME_SEATS[o.role]; if (!name || !Array.isArray(o.position_m) || (o.support && o.support.kind !== "floor")) continue;
    const [px, py, pz] = o.position_m, [w = 0.5, , d = 0.5] = o.size_m || [], t = -(o.rotation_deg || 0) * Math.PI / 180, bed = o.role === "bed";
    // (Which way it faces: +z of the piece; which way it is wide: +x.)
    const face = { x: Math.sin(t), z: -Math.cos(t) }, wide = { x: Math.cos(t), z: Math.sin(t) };
    // On a bed you sit on its long side, looking out from it: the foot half, clear of the table by its head.
    const look = bed ? wide : face, n = bed ? 2 : Math.min(4, Math.max(1, Math.floor(w / PLACE_M)));
    for (let k = 0; k < n; k += 1) {
      const side = bed ? (k ? -1 : 1) : 0, u = bed ? side * (w / 2 - 0.18) : (k - (n - 1) / 2) * PLACE_M, v = bed ? d * 0.12 : name === "Sofa" || name === "Armchair" ? d * 0.08 : 0, f = bed ? { x: look.x * side, z: look.z * side } : look;
      out.push({ id: `${id}:${out.length}`, name, x: r3(at.x + px + wide.x * u + face.x * v), z: r3(at.z - pz + wide.z * u + face.z * v), floor: r3(floor + (py || 0) - (door?.elevation_m || 0)), yaw: r3(Math.atan2(-f.x, -f.z)), h: /stool$/.test(o.role) && o.role !== "stool" ? STOOL_H : CHAIR_H, ...(bed ? { bed: true } : {}) });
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
    const path = this.dir && resolve(this.dir, `${id}${this.whole ? ".whole" : ""}.json`), part = this.whole ? (h) => h : slim, ours = resolve(WITH_IT, `${id}.json.gz`);
    if (path) try { return JSON.parse(readFileSync(path, "utf8")); } catch { /* not kept yet */ }
    if (existsSync(ours)) { const house = JSON.parse(gunzipSync(readFileSync(ours))); return { origin: house.input_evidence.origin_lon_lat, house: part(house) }; }
    if (!this.store) return null;
    this.indexes ||= Promise.all(RUNS.map((run) => this.json(`${run}/overlay/index.json`).catch(() => null)));
    const indexes = await this.indexes; let kept = null;
    if (indexes.every((q) => !q)) { this.indexes = null; throw new Error("the homes' plans could not be read"); }
    for (const [i, index] of indexes.entries()) {
      const deg = Number(index?.tile_deg); if (!(deg > 0)) continue;
      const key = `${Math.floor(lon / deg)}_${Math.floor(lat / deg)}`; if (!index.tiles?.[key]) continue;
      const tile = await this.json(`${RUNS[i]}/overlay/${key}.json`), ref = tile?.buildings?.[id]; if (!ref && !(tile?.retired || []).map(String).includes(id)) continue;
      const house = ref && FILE.test(String(ref.file)) ? await this.json(ref.file) : null;
      if (house && Array.isArray(ref.origin_lon_lat)) kept = { origin: ref.origin_lon_lat, house: part(house) };
      break;
    }
    if (path) try { mkdirSync(this.dir, { recursive: true }); writeFileSync(path, JSON.stringify(kept)); } catch { /* read again next time */ }
    return kept;
  }
}
//: A house file with only its storeys, the way in and what is sat on.
export const slim = (house) => ({ storeys: (house.storeys || []).map((s) => ({ elevation_m: s.elevation_m || 0, openings: (s.openings || []).filter((o) => o.entrance).slice(0, 1).map(() => ({ entrance: true })), objects: (s.objects || []).filter((o) => HOME_SEATS[o.role]).map(({ role, position_m, size_m, rotation_deg, support }) => ({ role, position_m, size_m, rotation_deg, ...(support ? { support: { kind: support.kind } } : {}) })) })) });
function storeBase() { try { return new URL("../../", JSON.parse(readFileSync(VOICES, "utf8")).origin).href; } catch { return null; } }

//: The best of ``seats`` for whoever stands at ``at``: free of ``people``, the nearest.
export const freeSeat = (seats, at, people = []) => seats.filter((s) => !people.some((q) => Math.hypot(q.x - s.x, q.z - s.z) < 0.5)).sort((a, b) => Math.hypot(a.x - at.x, a.z - at.z) - Math.hypot(b.x - at.x, b.z - at.z))[0] || null;
