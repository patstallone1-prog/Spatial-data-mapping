// What every page of the phone in Unreal is made with (phone.mjs): words cut to length, money and
// distances said, links from one app to another, the places of the city by name, and each picture's colour.
import { readFileSync } from "node:fs";
import { storesAt } from "../../docs/city/core.mjs";

//: The shops whose door opens in Unreal (tools/unreal/shop_doors.mjs): the ones worth being sent to.
const DOORS = (() => { try { return new Set(Object.keys(JSON.parse(readFileSync(new URL("./shop-doors.json", import.meta.url), "utf8")).shops)); } catch { return null; } })();
export const opens = (p) => !DOORS || DOORS.has(String(p?.id));

export const clip = (s, n) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t; };
export const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
export const far = (m) => (m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(1)} km`);
export const away = (o, q) => Math.hypot(q.x - o.at.x, q.z - o.at.z);
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const when = (at, now) => { const d = Math.ceil((at - now) / 86_400_000); return d < 0 ? "overdue" : d === 0 ? "due today" : d === 1 ? "due tomorrow" : `due in ${d} days`; };

//: The colour a picture stands on (KerbsideIconList.h has the pictures, drawn white).
export const TINT = {
  messages: "#22b14c", maps: "#1f8fe5", jobs: "#5e5ce6", shop: "#f2711c", things: "#d6336c", money: "#0f9d76", legal: "#7a4fd0", todo: "#e8590c", help: "#5b6472",
  home: "#d6336c", car: "#3b6fb5", bag: "#8a5bc7", work: "#5e5ce6", law: "#7a4fd0", cab: "#c98a00", court: "#7a4fd0", place: "#f2711c", hiring: "#5e5ce6", search: "#5b6472",
  drinks: "#a0692e", groceries: "#2b9348", food: "#e8590c", health: "#e03131", tools: "#4d6276", building: "#a0692e", clothes: "#c2255c", everyday: "#1c7ed6", services: "#0b9aa8", cars: "#3b6fb5", homes: "#d6336c",
  walk: "#1f8fe5", bike: "#2b9348", bus: "#e03131", drive: "#3b6fb5", taxi: "#c98a00", sound: "#5b6472", key: "#5b6472", person: "#5b6472", bill: "#c92a2a", loan: "#4d6276", rest: "#3b5bdb", hurt: "#e03131", task: "#2b9348", sight: "#c98a00",
  breath: "#1f8fe5", energy: "#d99000", sprint: "#1f8fe5", jump: "#1f8fe5", climb: "#1f8fe5", swim: "#1f8fe5", ball: "#1f8fe5", balance: "#0f9d76", strength: "#0f9d76", tick: "#2b9348", clock: "#5b6472",
};
//: A row's picture: {icon, tint}. (Two letters: somebody with no picture of their own.)
export const pic = (icon) => ({ icon, tint: TINT[icon] || "#5b6472" });

//: A link to a page of another app: ``go|maps|to|home``. Every part is written so that no "|" is in it.
export const link = (app, where = {}) => ["go", app, ...Object.entries(where).filter(([, v]) => v !== undefined && v !== null).flatMap(([k, v]) => [k, encodeURIComponent(String(v))])].join("|");
export function linked(rest) {
  const [app, ...kv] = rest, where = {};
  for (let i = 0; i + 1 < kv.length; i += 2) where[kv[i]] = decodeURIComponent(kv[i + 1]);
  return { app, where };
}

// ---- places ----------------------------------------------------------------------------------------

//: A building known only by its address: the map's "2106;2108;2110 Chestnut Street" is 2106–2110.
export const numbers = (name) => String(name).replace(/\b(\d+[a-z]?)(?:\s*;\s*\d+[a-z]?)*\s*;\s*(\d+[a-z]?)\b/gi, "$1–$2");
//: "2106;2108 Chestnut Street, San Francisco, CA" as it is said: "2106 Chestnut St".
export const address = (name) => (name ? String(name).replace(/^(\d+[A-Za-z]?)([;,-]\s*\d+[A-Za-z]?)+/, "$1").split(",")[0].replace(/\bStreet\b/, "St").replace(/\bAvenue\b/, "Ave").replace(/\bBoulevard\b/, "Blvd").trim() : null);
const isAddress = (name) => /^\d/.test(String(name || ""));
//: What kind of shop a place is: "Café".
export const kindOf = (R, p, k = 0) => (p?.shops?.length ? storesAt(R, [`shop:${p.shops[k] || p.shops[0]}`])[0]?.name || "Shop" : p?.use === "residential" ? "Home" : "Building");
//: Money as the phone writes it: whole amounts without their ".00".
export const money = (R, v) => String(R.fmt(v)).replace(/\.00$/, "");
//: What a place is called: its own name, the shop in it by name, or what it is.
export function placeLabel(R, p) {
  if (!p) return "A place";
  if (p.name && !isAddress(p.name)) return clip(p.name, 34);
  // (Several shops in one building: the first, which is the one its door lets you into: shop-room.mjs.)
  const shop = p.shops?.length ? (p.tenants || []).find((t) => t.n) : null;
  return shop ? clip(shop.n, 34) : p.shops?.length ? kindOf(R, p) : address(p.name) || "A building";
}
//: What the shop in a place that sells as ``keys`` ("shop:cafe") do is called: with several in one building, that one's own name.
export function tenantLabel(R, p, keys) {
  const k = p.shops.findIndex((s) => keys.has(`shop:${s}`)), T = p.tenants || [];
  return k > 0 && T.length === p.shops.length && T[k]?.n ? clip(T[k].n, 34) : placeLabel(R, p);
}
//: Where it is, when that is not its name already.
export const addressOf = (p) => address(p?.address) || (isAddress(p?.name) ? address(p.name) : null) || "";
//: Where you go to be at it: its door.
export const doorOf = (p) => { const d = p?.door || p?.front; return d && Number.isFinite(d.x) ? { x: d.x, z: d.z } : { x: p.x, z: p.z }; };

//: The city's places as the search reads them, made once a city: [{p, name, key, nums}].
const INDEX = new WeakMap();
export function indexOf(R, places) {
  let list = INDEX.get(places);
  if (list) return list;
  list = [];
  for (const p of places.values()) {
    const name = placeLabel(R, p), at = addressOf(p), street = String(p.name || p.address || "");
    if (!p.shops?.length && !isAddress(street)) { if (!p.name) continue; }
    const words = [name, ...(p.tenants || []).map((t) => t.n), ...(p.shops?.length ? storesAt(R, p.shops.map((s) => `shop:${s}`)).map((s) => s.name) : [])].join(" · ").toLowerCase();
    const m = /^([\dA-Za-z;,\s–-]*\d[A-Za-z]?)\s+([A-Za-z].*)$/.exec((isAddress(p.name) ? p.name : p.address || "").split(/,\s*San Francisco/)[0]);
    list.push({ p, name, at, words, nums: m ? m[1].split(/[^\dA-Za-z]+/).filter(Boolean) : [], street: m ? m[2].toLowerCase() : "" });
  }
  INDEX.set(places, list);
  return list;
}
//: Whatever fits what has been typed so far, best first: [{p, name, at, d}]. A number is a house's.
export function searchPlaces(o, typed, most = 8) {
  const q = String(typed || "").toLowerCase().replace(/[^\p{L}\p{N}' ]+/gu, " ").replace(/\bst(reet)?$/, "").replace(/\bave(nue)?$/, "").trim();
  if (!q || !o.places?.size) return [];
  const house = /^(\d+[a-z]?)(?:\s+(.*))?$/.exec(q), out = [];
  for (const e of indexOf(o.R, o.places)) {
    let rank = -1, num = null;
    if (house) {
      num = e.nums.find((n) => n.toLowerCase() === house[1]) || e.nums.find((n) => n.startsWith(house[1])) || null;
      if (num && (!house[2] || e.street.startsWith(house[2]))) rank = num.toLowerCase() === house[1] ? 0 : 1;
      else if (e.words.includes(q)) rank = 2;
    } else {
      const w = e.words;
      if (w.startsWith(q)) rank = 0; else if (w.includes(` ${q}`)) rank = 1; else if (e.street.startsWith(q)) rank = e.p.shops?.length ? 2 : 4; else if (w.includes(q)) rank = 3;
    }
    if (rank < 0) continue;
    if (!e.p.shops?.length) rank += 0.5;
    const d = Math.hypot(e.p.x - o.at.x, e.p.z - o.at.z), k = house ? -1 : (e.p.tenants || []).findIndex((t) => t.n?.toLowerCase().includes(q));
    out.push({ p: e.p, kind: kindOf(o.R, e.p, Math.max(0, k)), name: k > 0 ? clip(e.p.tenants[k].n, 34) : num && isAddress(e.p.name) && !e.p.shops?.length ? address(`${num} ${e.p.name.replace(/^[\dA-Za-z;,–-]*\d[A-Za-z]?\s+/, "")}`) : e.name, at: e.at, d, rank });
  }
  return out.sort((a, b) => a.rank - b.rank || a.d - b.d).slice(0, most);
}

//: The shops near you, nearest first: [{p, d}]. Kept a few seconds: you do not walk far in them.
export function shopsNear(o, reach = 450) {
  const K = (o.keep ||= {}), was = K.shops;
  if (was && was.places === o.places && Math.hypot(was.x - o.at.x, was.z - o.at.z) < 12 && was.reach === reach) return was.list;
  const list = [];
  for (const p of o.places?.values?.() || []) {
    if (!p.shops?.length) continue;
    const at = doorOf(p), d = Math.hypot(at.x - o.at.x, at.z - o.at.z);
    if (d < reach) list.push({ p, d });
  }
  list.sort((a, b) => a.d - b.d);
  K.shops = { places: o.places, x: o.at.x, z: o.at.z, reach, list };
  return list;
}
