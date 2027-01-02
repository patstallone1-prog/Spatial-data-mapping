// Changing what stands in your own home, seen from above (the owner, 1 January 2027; docs/217-home-editor.md). Which pieces
// there are is tools/unreal/home-pieces.json; what may stand where is the interior engine's own rules, asked here as the page's
// room editor asks them (docs/interior-lab/model.mjs: not into another piece or a wall, nor in a door's or a stair's way, and
// inside its room). No walls. Free: furniture is not something the city's shops or its rules put a price on.
//
// Kept with the save (home-save.mjs) as what is different from the house as it was built: {t, set: [piece...], gone: [id...]}.
// In the game's map a home's furniture is joined with its neighbours' into one model a block; of your own home it is left out of
// that (``cuts``) and stands there piece by piece (UKerbsideHomeEditor). Places are in Unreal's cm, heights from the entrance floor.
//
//   {act: "home_edit", op}   open | close | pieces | room {room} | offer {room, kind?, q?, for?} | add {room, piece} | swap {id, piece}
//                            remove {id} | move {id, x, y, yaw, room?} | size {id, w, d, x?, y?} | undo | door {doorUe}
import { openSync, readFileSync, readSync } from "node:fs";

import { createDraft, dispatch, suggestPlacement, validateDraft } from "../../docs/interior-lab/model.mjs";
import { stairLandings } from "../../docs/inferred-interiors/layout-rules.mjs";
import { asDrawn, footOf, inRing, ringOf, touch } from "./home-plan.mjs";

const listOf = (name) => { try { return JSON.parse(readFileSync(new URL(`../../tools/unreal/${name}.json`, import.meta.url), "utf8")); } catch { return { kinds: {}, pieces: {} }; } };
//: The kit's pieces, and those the new homes are furnished with (docs/230-homes.md; ``own``: 2), in front: they are the better ones.
export const CATALOGUE = (() => { const a = listOf("home-pieces"), b = listOf("home-pieces-2"); return { kinds: { ...a.kinds, ...b.kinds }, pieces: { ...b.pieces, ...a.pieces } }; })();
//: A home that is drawn piece by piece as its plan says: nothing of it is joined into the map's models.
export //: A storey's height as one sees it: a new home's ceiling may hang lower than its storeys are apart (docs/230).
const highOf = (s) => (s.ceiling_m === undefined ? s.height_m : s.ceiling_m + 0.15);
const isOwn = (house) => house?.engine === "kerbside-homes/2";
//: What is read, or has a face, is not turned over left to right with its plan (tools/interiors/home_rooms.mjs placeOf).
const READ = new Set(["wall_art", "door_number", "wall_clock", "alarm_clock", "tall_clock", "letterboxes"]);
export const TEN = 10;
//: A piece's picture for its card (a JPEG, base64), or null. They are one file, each read as it is asked for (tools/unreal/home_cards.mjs).
export const CARDS = ["cards-2.bin", "cards.bin"].map((name) => new URL(`./homes/${name}`, import.meta.url));
let cards = null;
export function cardOf(mesh) {
  cards ||= CARDS.map((url) => {
    try { const file = openSync(url, "r"), head = Buffer.alloc(4); readSync(file, head, 0, 4, 0); const list = Buffer.alloc(head.readUInt32LE()); readSync(file, list, 0, list.length, 4); return { file, from: 4 + list.length, at: JSON.parse(list) }; } catch { return null; }
  }).filter(Boolean);
  for (const c of cards) { const at = c.at[mesh]; if (!at) continue; try { const b = Buffer.alloc(at[1]); readSync(c.file, b, 0, at[1], c.from + at[0]); return b.toString("base64"); } catch { return null; } }
  return null;
}
//: What can be changed in here: furniture, and what decorates a room (the owner, 1 January 2027). Everything else a room holds is small and
//: no business of this editor's: it goes with what it stands on. Ceiling lights hang in the home and not in here. This list decides it, for
//: what can be pointed at and what is offered; SMALL_M is the longest side a piece of these kinds must have, but for those named after it.
const FURNITURE = ["sofa", "armchair", "ottoman", "bench", "dining_chair", "office_chair", "bar_stool", "bed", "pet_bed", "coffee_table", "side_table", "dining_table", "desk", "nightstand", "tv_stand", "sideboard", "dresser", "bookshelf", "wardrobe", "filing_cabinet", "toy_box", "closet_rail", "clothes_rack", "coat_rack", "shoe_rack", "umbrella_stand", "laundry_basket", "trash_can", "piano",
  "counter", "sink_counter", "cooker", "refrigerator", "washing_machine", "clothes_dryer", "toilet", "bath_sink", "bathtub", "bath_shower", "shower", "television",
  "console_table", "bar_cart", "kitchen_cart", "kids_table", "kids_desk", "kids_chair", "bath_cabinet", "bean_bag", "shoe_cabinet"];
const DECORATION = ["rug", "plant", "plant_small", "wall_art", "mirror", "wall_clock", "floor_lamp", "table_lamp", "globe", "guitar", "floor_mirror", "runner", "planter", "desk_lamp", "wall_shelf"];
const CHANGED = new Set([...FURNITURE, ...DECORATION]), SMALL_M = 0.35, ANY_SIZE = new Set(["television", "plant_small", "table_lamp", "wall_clock", "wall_art", "mirror", "rug", "runner", "desk_lamp", "wall_shelf"]);
export const changeable = (kind, size) => CHANGED.has(kind) && (ANY_SIZE.has(kind) || Math.max(...(size || [0])) >= SMALL_M);
//: What a room most likely has, likeliest first.
const LIKELY = {
  living: ["sofa", "armchair", "coffee_table", "rug", "tv_stand", "television", "bookshelf", "floor_lamp", "plant", "wall_art"],
  bedroom: ["bed", "nightstand", "dresser", "wardrobe", "rug", "table_lamp", "desk", "mirror", "wall_art", "armchair"],
  kitchen: ["counter", "sink_counter", "cooker", "refrigerator", "bar_stool", "dining_table", "dining_chair", "microwave", "kettle", "trash_can"],
  dining: ["dining_table", "dining_chair", "sideboard", "rug", "ceiling_lamp", "plant", "wall_art", "vase", "mirror", "bench"],
  office: ["desk", "office_chair", "bookshelf", "filing_cabinet", "computer_monitor", "laptop", "table_lamp", "plant", "rug", "wall_art"],
  bathroom: ["toilet", "bath_sink", "bathtub", "mirror", "towel", "laundry_basket", "trash_can", "plant_small", "rug", "ceiling_lamp"],
  utility: ["washing_machine", "clothes_dryer", "laundry_basket", "clothes_rack", "shoe_rack", "trash_can", "basket", "box", "ceiling_lamp", "sideboard"],
  hallway: ["coat_rack", "shoe_rack", "umbrella_stand", "mirror", "bench", "rug", "plant", "wall_art", "side_table", "ceiling_lamp"],
  closet: ["clothes_rack", "shoe_rack", "dresser", "laundry_basket", "box", "basket", "mirror", "ottoman", "ceiling_lamp", "wardrobe"],
};
const ROOM = { living: ["living", "Living room"], family: ["living", "Living room"], bedroom: ["bedroom", "Bedroom"], primary_bedroom: ["bedroom", "Main bedroom"], kitchen: ["kitchen", "Kitchen"], dining: ["dining", "Dining room"], office: ["office", "Study"], full_bathroom: ["bathroom", "Bathroom"], bathroom: ["bathroom", "Bathroom"], toilet: ["bathroom", "Toilet"], utility: ["utility", "Laundry"], hallway: ["hallway", "Hall"], stair: ["hallway", "Stairs"], closet: ["closet", "Closet"], garage: ["utility", "Garage"] };
const likelyIn = (kind) => LIKELY[ROOM[kind]?.[0]] || LIKELY.living;
//: What else belongs in that kind of room, after its ten: the order of the kinds there are, in a room.
const BESIDES = {
  living: ["sideboard", "side_table", "ottoman", "bench", "table_lamp", "ceiling_lamp", "mirror", "wall_clock", "vase", "candle", "cushion", "piano", "guitar", "plant_small", "book", "radio"],
  bedroom: ["ceiling_lamp", "floor_lamp", "office_chair", "bookshelf", "television", "table_clock", "plant", "laptop", "toy_box", "teddy_bear", "clothes_rack", "laundry_basket"],
  kitchen: ["toaster", "coffee_maker", "knife_block", "cutting_board", "pan", "bowl", "plate", "mug", "bottle", "washing_machine", "ceiling_lamp", "wall_clock", "plant_small", "fire_extinguisher"],
  dining: ["side_table", "floor_lamp", "candle", "bowl", "plate", "mug", "bottle", "bar_stool", "wall_clock", "bookshelf"],
  office: ["armchair", "floor_lamp", "ceiling_lamp", "telephone", "radio", "book", "globe", "wall_clock", "trash_can", "plant_small"],
  bathroom: ["basket", "wall_art", "side_table", "washing_machine", "clothes_dryer"],
  utility: ["fan", "fire_extinguisher", "bookshelf", "wall_clock"], hallway: ["wall_clock", "floor_lamp", "sideboard", "umbrella_stand", "fire_extinguisher"], closet: ["toy_box", "teddy_bear", "bookshelf", "ironing_board"],
};
//: The kinds there is something of to choose.
const OFFERED = new Set(Object.values(CATALOGUE.pieces).filter((c) => !c.hidden && changeable(c.kind, c.size)).map((c) => c.kind));
export const kindsFor = (kind) => { const r = ROOM[kind]?.[0] || "living"; return [...new Set([...likelyIn(kind), ...BESIDES[r], ...Object.keys(CATALOGUE.kinds)])].filter((k) => OFFERED.has(k)); };
//: What can stand where another stood: offered after those of its own kind, where there are few.
const KIN = [["counter", "sink_counter", "cooker", "refrigerator"], ["sofa", "armchair", "bench", "ottoman"], ["dining_chair", "office_chair", "bar_stool", "ottoman", "armchair"], ["dining_table", "desk", "coffee_table", "side_table"], ["nightstand", "side_table"], ["tv_stand", "sideboard", "dresser", "coffee_table"],
  ["bookshelf", "sideboard", "dresser", "filing_cabinet", "wardrobe"], ["wardrobe", "dresser", "clothes_rack", "bookshelf"], ["washing_machine", "clothes_dryer"], ["floor_lamp", "plant"], ["table_lamp", "plant_small", "vase", "candle", "table_clock", "globe"], ["wall_art", "mirror", "wall_clock", "towel"],
  ["microwave", "toaster", "kettle", "coffee_maker", "knife_block", "cutting_board"], ["pan", "bowl", "plate", "mug", "bottle"], ["laptop", "computer_monitor", "television"], ["coat_rack", "shoe_rack", "umbrella_stand", "clothes_rack"], ["trash_can", "laundry_basket", "basket", "box", "toy_box"], ["bath_sink", "toilet"], ["radio", "telephone", "table_clock", "book"]];
const kinOf = (kind) => [...new Set(KIN.filter((g) => g[0] === kind).concat(KIN.filter((g) => g.includes(kind))).flat())].filter((k) => k !== kind);
export const roomName = (kind) => ROOM[kind]?.[1] || (kind ? kind[0].toUpperCase() + kind.slice(1).replace(/_/g, " ") : "Room");
//: Another word for one, as people search.
const WORDS = { couch: "sofa", settee: "sofa", loveseat: "sofa", tv: "television", telly: "television", fridge: "refrigerator", freezer: "refrigerator", stove: "cooker", oven: "cooker", cooker: "cooker", bin: "trash_can", bath: "bathtub", basin: "bath_sink", screen: "computer_monitor", bedside: "nightstand", painting: "wall_art", art: "wall_art", poster: "wall_art", frame: "wall_art", carpet: "rug", mat: "rug", closet: "wardrobe", cupboard: "wardrobe", drawers: "dresser", light: "lamp", chandelier: "ceiling_lamp", trash: "trash_can", garbage: "trash_can", tub: "bathtub", shower: "bathtub", sink: "sink", stool: "stool", table: "table", chair: "chair", washer: "washing_machine", flowers: "vase", tree: "plant", monitor: "computer_monitor", computer: "laptop", shelf: "bookshelf", shelves: "bookshelf", hamper: "laundry_basket", pouf: "ottoman", seat: "chair", lamp: "lamp" };
//: What stands with its back to a wall; what hangs on one; what lies on the floor under the rest; what hangs from the ceiling;
//: what stands on another piece, and on which.
const BACKED = new Set(["console_table", "floor_mirror", "shoe_cabinet", "bath_cabinet", "kids_desk", "sofa", "tv_stand", "bookshelf", "sideboard", "bed", "nightstand", "dresser", "wardrobe", "desk", "filing_cabinet", "counter", "sink_counter", "cooker", "refrigerator", "toilet", "bath_sink", "bathtub", "washing_machine", "clothes_dryer", "piano", "shoe_rack", "coat_rack", "bench", "umbrella_stand", "clothes_rack", "laundry_basket", "trash_can", "guitar"]);
const HUNG = new Set(["wall_shelf", "wall_art", "mirror", "wall_clock", "towel"]), LAID = new Set(["runner", "rug"]), OVERHEAD = new Set(["ceiling_lamp"]);
const STOOD_ON = new Set(["desk_lamp", "television", "table_lamp", "table_clock", "plant_small", "vase", "candle", "globe", "microwave", "toaster", "kettle", "coffee_maker", "knife_block", "cutting_board", "pan", "bowl", "plate", "mug", "bottle", "laptop", "computer_monitor", "radio", "telephone", "book", "remote"]);
const TABLES = /table|counter|desk|nightstand|dresser|sideboard|stand$|shelf|cabinet|cooker/;
//: What can be made larger and smaller, and between which shares of its own size.
const SIZED = { rug: [0.4, 3], runner: [0.5, 2], wall_art: [0.5, 1.8], mirror: [0.6, 1.5], plant: [0.6, 1.5] };
//: What is built in as the page draws it, with no model of its own: taken out it can be, moved it cannot.
const named = (o) => CATALOGUE.pieces[o.asset?.id]?.name || CATALOGUE.kinds[o.role] || { bath_shower: "Bath", shower: "Shower" }[o.role] || String(o.role || "Piece").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const LOSS = { "object-collision": "Something else stands there.", "door-clearance": "That would be in the way of a door.", "stair-clearance": "That would be in the way of the stairs.", "wall-collision": "That goes into the wall.", "object-bounds": "It does not fit in the room there.", "object-height": "It is too high for this floor.", "object-support": "It needs something to stand on." };
//: How far what is high leans away in the picture, a metre of height (UKerbsideHomeEditor::Slant): seen from 51 degrees over the floor.
const SLANT = 0.81;
//: How far from a changed home it is still the one in hand, m.
const STAYS_M = 90;
const STRICT = new Set(Object.keys(LOSS)), LIFT_M = 0.012, cm = (v) => Math.round(v * 1000) / 10, same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const turned = (deg) => ((((deg + 180) % 360) + 360) % 360) - 180;
const middleOf = (ring) => { const p = ring.slice(0, -1); return [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length]; };
const edgesOf = (ring) => ring.slice(0, -1).map((a, i) => [a, ring[i + 1]]);
const crosses = ([a, b], [c, d]) => { const s = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); return s(a, b, c) * s(a, b, d) < -1e-9 && s(c, d, a) * s(c, d, b) < -1e-9; };
const over = (a, b) => a.length > 3 && b.length > 3 && (a.some(([x, z]) => inRing(x, z, b)) || b.some(([x, z]) => inRing(x, z, a)) || edgesOf(a).some((e) => edgesOf(b).some((f) => crosses(e, f))));
const landingRing = (l) => { const r = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [l.centre[0] + a * l.hu * l.u[0] + b * l.hv * l.v[0], l.centre[1] + a * l.hu * l.u[1] + b * l.hv * l.v[1]]); return [...r, r[0]]; };

//: The kit's picture frames are empty (its prints did not come with it): in your own home a real picture hangs in each one's place, its
//: middle where the frame's was. ``built_m``: what the map has there, which is what has to be left out of it (pieces).
const PRINTS = ["objaverse:25b86d7272e849f0967149243601bcbf", "objaverse:4a1149c36c1548a5b64a8e8aa25b4f81", "objaverse:08a9f154e1ef49fe8910a6145ad39599", "objaverse:682de1041e194046b125a69c41fa1ff7"];
export function withPictures(house) {
  let n = 0;
  for (const s of house.storeys) for (const o of s.objects) {
    if (!/^spawn_home_picture_/.test(o.asset?.id || "")) continue; const id = PRINTS[n++ % PRINTS.length], c = CATALOGUE.pieces[id]; if (!c) continue;
    o.built_m = { position_m: [...o.position_m], size_m: [...o.size_m] }; o.asset = { id, role: c.kind, model: c.model, dimensions_m: [...c.size], license: c.licence };
    o.position_m = [o.position_m[0], o.position_m[1] + (o.size_m[1] - c.size[1]) / 2, o.position_m[2]]; o.size_m = [...c.size]; o.footprint = footOf(o);
  }
  return house;
}
//: ``base`` with what was changed in it.
export function changed(base, edits) {
  if (!edits || (!edits.set?.length && !edits.gone?.length)) return base;
  const house = structuredClone(base), gone = new Set(edits.gone || []), set = new Map((edits.set || []).map((o) => [o.id, o]));
  for (const s of house.storeys) { s.objects = s.objects.filter((o) => !gone.has(o.id) && !set.has(o.id)); for (const { level, ...o } of set.values()) if (level === s.level && s.rooms.some((r) => r.id === o.room_id)) s.objects.push({ ...structuredClone(o), footprint: footOf(o) }); }
  return house;
}
//: What is different in ``house``: kept small, a piece without what is worked out from it.
export function differences(base, house) {
  const was = new Map(base.storeys.flatMap((s) => s.objects.map((o) => [o.id, o]))), set = [], here = new Set();
  const plain = ({ id, role, position_m, size_m, rotation_deg, room_id, support, asset }) => ({ id, role, position_m, size_m, rotation_deg, room_id, support, asset });
  for (const s of house.storeys) for (const o of s.objects) { here.add(o.id); if (!was.has(o.id) || !same(plain(was.get(o.id)), plain(o))) set.push({ level: s.level, ...plain(o) }); }
  return { set, gone: [...was.keys()].filter((id) => !here.has(id)) };
}

export class HomeEditor {
  //: ``home()``: your home's spot ({building, x, z}); ``door(building)``: {x, z, nx, nz}; ``found(building, door)``: the one Unreal has; ``plans``: the whole house files (seats.mjs HomePlans); ``save``: home-save.mjs.
  constructor(play, { save, home, plans, door = () => null, found = null, log = () => {} }) { Object.assign(this, { play, save, homeAt: home, any: null, plans, doorOf: door, found, log, had: new Map(), v: 1, up: false, past: [], n: 0 }); }

  //: A home as it was built and as it is now, where its origin is in the city ({base, house, origin: {x, z}}), or null: it has no plan.
  plan(building) {
    const key = String(building);
    if (!this.had.has(key)) this.had.set(key, (async () => {
      const F = this.play.live.F, place = this.play.live.roster?.places.get(building) || this.play.live.roster?.places.get(key), at = place || this.target(), [lon, lat] = F.toLonLat(at.x, at.z), got = await this.plans.of(key, lon, lat); if (!got) { this.without = key; return null; }
      const base = isOwn(got.house) ? structuredClone(got.house) : this.rehung(withPictures(asDrawn(got.house))), [x, z] = F.fromLonLat(...got.origin); return { base, house: changed(base, this.save.all.homes[key]), origin: { x, z } };
    })().catch((e) => { this.log(`kerbside home: ${e.message}`); this.had.delete(key); return null; }));
    return this.had.get(key);
  }
  //: The house file of your own home as it is now, for whoever asks where its chairs are (asks.mjs); null for any other.
  async mine(building) { if (String(this.target()?.building ?? "") !== String(building) && !this.save.all.homes[String(building)]) return null; const p = await this.plan(building); return p && { house: p.house, origin: this.play.live.F.toLonLat(p.origin.x, p.origin.z) }; }
  //: The home in hand: one the code opened, while you are about; else, of homes that were changed, the nearest to you; else your own.
  target() {
    const own = this.homeAt(), at = this.play.at, far = (h) => String(this.play.room ?? "") === String(h.building) ? -1 : Math.hypot(at.x - h.x, at.z - h.z);
    if (this.any) { if (this.up || far(this.any) < STAYS_M) return this.any; this.any = null; }
    if (!at) return own;
    let best = own && far(own) < STAYS_M ? own : null;
    for (const id of Object.keys(this.save?.all.homes || {})) { const h = this.spot(id); if (h && far(h) < STAYS_M && (!best || far(h) < far(best))) best = h; }
    return best || own;
  }
  spot(id) { const P = this.play.live?.roster?.places, p = P?.get(id) || P?.get(Number(id)); return p ? { building: String(id), x: p.x, z: p.z } : null; }
  //: The home you are in or before that is not your own, for the phone's line: {building, x, z}, or null.
  other() {
    const at = this.play.at, own = String(this.homeAt()?.building ?? ""); if (this.play.room) return String(this.play.room) === own ? null : this.spot(String(this.play.room)); if (!at) return null;
    let best = null, far = 14; for (const [id, p] of this.play.live?.roster?.places || []) { const d = Math.hypot(at.x - p.x, at.z - p.z); if (d < far) { far = d; best = String(id); } } return best && best !== own ? this.spot(best) : null;
  }
  //: The code: any home, not yours alone. ``building``: the one you stand in or before, as Unreal sees it; else the one you are in or nearest to.
  async editAny(building = null) {
    if (this.busy()) return { ok: false, error: "Not now." };
    const at = this.play.at; let h = building ? this.spot(String(building)) : this.play.room ? this.spot(String(this.play.room)) : null;
    if (!h && !building && at) for (const [id, p] of this.play.live?.roster?.places || []) { const far = Math.hypot(at.x - p.x, at.z - p.z); if (far < 30 && (!h || far < h.far)) h = { building: String(id), x: p.x, z: p.z, far }; }
    if (!h) return { ok: false, error: "Stand in a home, or at its door." };
    if (!(await this.plan(h.building))) return { ok: false, error: "This is no home that can be changed." };
    // (Where its door is comes with its plan, a moment after it is asked: serve.mjs homeDoor.)
    this.doorOf(h.building); await new Promise((r) => setImmediate(r));
    this.any = { building: h.building, x: h.x, z: h.z }; this.past = []; this.up = true; this.asked = (this.asked || 0) + 1; return { ok: true, building: h.building };
  }
  busy() { const P = this.play; return Boolean(P.hold || P.moment || P.car.active || P.riding || P.courtroom.active || P.police?.chase?.on); }
  near() { const h = this.homeAt(), at = this.play.at; return Boolean(h) && (String(this.play.room ?? "") === String(h.building) || Math.hypot(at.x - h.x, at.z - h.z) < 60); }
  //: From the phone, from the offer after the first minutes: Unreal is told to open it.
  open() { if (!this.near()) return { ok: false, error: "You have to be at home for that." }; if (this.busy()) return { ok: false, error: "Not now." }; const h = this.homeAt(); this.any = { building: String(h.building), x: h.x, z: h.z }; this.up = true; this.asked = (this.asked || 0) + 1; return { ok: true }; }
  told() { const h = this.target(); if (this.up && this.busy()) this.up = false; const d = h && this.doorOf(h.building); return h ? { building: String(h.building), door: d ? [cm(d.x), cm(d.z), d.nx, d.nz] : [], v: this.v, open: this.up, asked: this.asked || 0 } : null; }

  async act(body) {
    const op = String(body.op || ""); if (op === "close") { this.up = false; return { ok: true }; }
    if (op === "any") return this.editAny(body.building || null);
    const h = this.target(); if (!h) return { ok: false, error: "You have no home." };
    if (op === "door") { const d = body.door; if (String(body.building) !== String(h.building) || ![d?.x, d?.z, d?.nx, d?.nz].every(Number.isFinite)) return { ok: false, error: "which door?" }; this.found?.(String(h.building), { x: d.x, z: d.z, nx: d.nx, nz: d.nz }); return { ok: true }; }
    const key = String(h.building), p = await this.plan(h.building); if (!p) return { ok: false, error: "This home cannot be changed." };
    if (op === "pieces") return this.pieces(p, key);
    if (op === "open") { const r = this.up ? { ok: true } : this.open(); return r.ok ? this.floors(p) : r; }
    if (op === "room") return this.room(p, String(body.room));
    if (op === "offer") return this.offer(p, body);
    if (!this.up) return { ok: false, error: "not now" };
    try {
      if (op === "undo") { const last = this.past.pop(); if (!last) return { ok: false, error: "Nothing to take back." }; return this.keep(p, key, last, false); }
      const house = this.change(p, op, body); return house.error ? { ok: false, error: house.error } : this.keep(p, key, house.house, true, house.id);
    } catch (e) { return { ok: false, error: /protected|Measured/.test(e.message) ? "That stays where it is." : e.message }; }
  }
  keep(p, key, house, undo, id = null) {
    if (undo) { this.past.push(p.house); if (this.past.length > 30) this.past.shift(); }
    const d = differences(p.base, house); p.house = house; this.v += 1;
    if (d.set.length || d.gone.length) this.save.all.homes[key] = { t: this.play.now(), ...d }; else delete this.save.all.homes[key];
    const kept = this.save.keep(); Promise.resolve(this.play.asks?.reseat?.(key)).catch(() => {});
    return { ok: true, v: this.v, id, ...(kept ? {} : { said: "This could not be saved." }) };
  }

  // ---- what is where ------------------------------------------------------------------------------
  at(p, [x, z]) { return [cm(p.origin.x + x), cm(p.origin.z - z)]; }
  back(p, x, y) { return [x / 100 - p.origin.x, p.origin.z - y / 100]; }
  ground(p) { return (p.base.storeys.find((s) => s.openings?.some((o) => o.entrance)) || p.base.storeys[0]).elevation_m || 0; }
  floors(p) {
    const g = this.ground(p);
    return { ok: true, v: this.v, floors: p.house.storeys.map((s) => ({ level: s.level, from: this.side(s), walls: this.wallsOf(p, s), z: cm(s.elevation_m - g), h: cm(highOf(s)), rooms: s.rooms.filter((r) => ringOf(r.polygon).length > 3).map((r) => ({ id: r.id, name: roomName(r.kind), can: r.kind !== "stair", from: this.side(s, r), ring: ringOf(r.polygon).slice(0, -1).map((q) => this.at(p, q)) })) })).sort((a, b) => a.z - b.z),
      kinds: Object.entries(CATALOGUE.kinds).filter(([id]) => OFFERED.has(id)).map(([id, name]) => ({ id, name })) };
  }
  //: A floor's walls in pieces, as the editor stands them up: [ax, ay, bx, by, half its thickness, 1 where it is a doorway] along the middle
  //: of the wall. Those between rooms are the plan's, those outside lie 7 to 15 cm beyond the rooms' lines, where the house's shell is.
  //: No piece runs past a corner of a room, so each lies beside one room a side.
  wallsOf(p, s) {
    const corners = s.rooms.flatMap((r) => ringOf(r.polygon).slice(0, -1)), out = [];
    const lay = (a, b, half, way = 0) => {
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.02) return; const e = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
      const along = (q) => (q[0] - a[0]) * e[0] + (q[1] - a[1]) * e[1], off = (q) => Math.abs((q[1] - a[1]) * e[0] - (q[0] - a[0]) * e[1]);
      const cuts = [0, L, ...corners.filter((q) => off(q) < 0.2).map(along)].filter((t) => t >= 0 && t <= L).sort((x, y) => x - y);
      for (let i = 1; i < cuts.length; i++) {
        const [x, y] = [cuts[i - 1], cuts[i]]; if (y - x < 0.005) continue;
        out.push([...this.at(p, [a[0] + e[0] * x, a[1] + e[1] * x]), ...this.at(p, [a[0] + e[0] * y, a[1] + e[1] * y]), cm(half), way]);
      }
    };
    for (const w of s.walls || []) lay(w.segment.coordinates[0], w.segment.coordinates.at(-1), (w.thickness_m || 0.1) / 2);
    // (A doorway has wall over it. Where two rooms are open to each other there is none, and no wall at all.)
    for (const o of s.openings || []) if (o.segment && /door/.test(o.type)) lay(o.segment.coordinates[0], o.segment.coordinates.at(-1), 0.05, 1);
    const foot = ringOf(s.footprint), area = foot.slice(0, -1).reduce((t, a, i) => t + a[0] * foot[i + 1][1] - foot[i + 1][0] * a[1], 0), sides = s.rooms.flatMap((r) => edgesOf(ringOf(r.polygon)));
    for (const [a, b] of edgesOf(foot)) {
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.02) continue; const e = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], n = area > 0 ? [-e[1], e[0]] : [e[1], -e[0]], deep = (q) => (q[0] - a[0]) * n[0] + (q[1] - a[1]) * n[1];
      // (Only where a room comes up to it: a home that is one flat of a house has walls of its own.)
      if (!sides.some((f) => f.every((q) => deep(q) > 0.05 && deep(q) < 0.25))) continue;
      lay([a[0] + n[0] * 0.04, a[1] + n[1] * 0.04], [b[0] + n[0] * 0.04, b[1] + n[1] * 0.04], 0.04);
    }
    return out;
  }
  //: Which way a room is looked along in here, slantwise from above ([x, y] in Unreal): along one of its house's walls, so that it is drawn
  //: large and little of it lies behind what stands in it. So is the floor as a whole (no ``r``).
  side(s, r = null) {
    const rings = (r ? [r] : s.rooms).map((q) => ringOf(q.polygon)).filter((q) => q.length > 3), long = s.rooms.flatMap((q) => edgesOf(ringOf(q.polygon))).reduce((b, e) => { const L = Math.hypot(e[1][0] - e[0][0], e[1][1] - e[0][1]); return L > b[0] ? [L, (e[1][0] - e[0][0]) / L, (e[1][1] - e[0][1]) / L] : b; }, [0, 1, 0]), u = Math.abs(long[1]) < Math.abs(long[2]) ? [-long[2], long[1]] : [long[1], long[2]], k = u[0] < 0 ? -1 : 1, e = [u[0] * k, u[1] * k];
    // (The plan's z runs north: first looking north, then south, then the other two ways.)
    let best = null;
    for (const [n, w] of [[-e[1], e[0]], [e[1], -e[0]], [-e[0], -e[1]], [e[0], e[1]]].entries()) {
      const over = (q) => q[0] * w[0] + q[1] * w[1], wide = (q) => q[0] * -w[1] + q[1] * w[0], all = rings.flat(), A = all.map(over), B = all.map(wide), deep = Math.max(...A) - Math.min(...A), across = Math.max(...B) - Math.min(...B), far = Math.max(...A), near = Math.min(...A);
      let hid = 0; if (r) for (const o of s.objects) { if (o.room_id !== r.id) continue; const at = over([o.position_m[0], o.position_m[2]]), half = o.size_m[2] / 2, top = Math.min(o.size_m[1], 2.7);
        if (o.support?.kind === "wall") hid += at - near < 0.3 ? 0.08 : 0; else if ((o.support?.kind || "floor") === "floor") hid += (o.size_m[0] * Math.min(top * SLANT, Math.max(0, far - at - half))) / Math.max(1, deep * across); }
      const score = Math.min(1480 / across, (r ? 584 : 768) / (deep + (r ? 2.7 : 1) * SLANT)) * (1 - Math.min(0.9, hid)) * (n ? 1 : 1.1); if (!best || score > best[0]) best = [score, w];
    }
    return [best[1][0], -best[1][1]];
  }
  of(p, id) { for (const s of p.house.storeys) { const o = s.objects.find((q) => q.id === id); if (o) return { s, o }; } return null; }
  inRoom(p, id) { for (const s of p.house.storeys) { const r = s.rooms.find((q) => q.id === id); if (r) return { s, r }; } return null; }
  room(p, id) {
    const at = this.inRoom(p, id); if (!at) return { ok: false, error: "There is no such room." }; const g = this.ground(p);
    return { ok: true, v: this.v, room: id, name: roomName(at.r.kind), kinds: kindsFor(at.r.kind), items: at.s.objects.filter((o) => o.room_id === id && changeable(o.role, o.size_m) && o.support?.kind !== "ceiling").map((o) => ({ id: o.id, name: named(o), kind: o.role, x: this.at(p, [o.position_m[0], o.position_m[2]])[0], y: this.at(p, [o.position_m[0], o.position_m[2]])[1], z: cm(o.position_m[1] - g), h: cm(o.size_m[1]), w: cm(o.size_m[0]), d: cm(o.size_m[2]), yaw: turned(-o.rotation_deg || 0), on: o.support?.kind || "floor",
      move: Boolean(CATALOGUE.pieces[o.asset?.id]), swap: Boolean(CATALOGUE.kinds[o.role] || o.role === "bath_shower" || o.role === "shower"), size: Boolean(SIZED[o.role] && CATALOGUE.pieces[o.asset?.id]) })) };
  }
  //: What Unreal draws of it: every piece of yours as one of its own (``same``: as it was built), and the boxes left out of the
  //: map's own rooms for them. All of them, changed or not: the map has a home's furniture only up to so many triangles, the
  //: smaller things left out (tools/unreal/room_budget.mjs), and what can be pointed at in here has to be there.
  pieces(p, key) {
    const edits = this.save.all.homes[key], g = this.ground(p), foot = ringOf(p.base.storeys[0].footprint).slice(0, -1).map((q) => this.at(p, q)), was = new Map(p.base.storeys.flatMap((s) => s.objects.map((o) => [o.id, o]))), now = p.house.storeys.flatMap((s) => s.objects), here = new Set(now.map((o) => o.id)), moved = new Set((edits?.set || []).map((o) => o.id));
    const box = (o, m = 0) => [...this.at(p, [o.position_m[0], o.position_m[2]]), cm(o.position_m[1] - g - m), cm(o.position_m[1] - g + o.size_m[1] + m), cm(o.size_m[0] / 2 + m), cm(o.size_m[2] / 2 + m), turned(-o.rotation_deg || 0)];
    const whole = isOwn(p.base);
    const drawn = now.filter((o) => CATALOGUE.pieces[o.asset?.id]).map((o) => {
      // (One that was built with the house is turned over left to right there, as the page draws it: so it is here, and nothing changes as it is lifted.)
      const c = CATALOGUE.pieces[o.asset.id], old = c.own || whole ? !READ.has(o.role) : was.get(o.id)?.asset?.id === o.asset.id, k = o.size_m.map((v, i) => Math.round((v / c.size[i]) * 1e4) / 1e4);
      return [o.id, c.mesh, ...this.at(p, [o.position_m[0], o.position_m[2]]), cm(o.position_m[1] - g), turned(old ? -o.rotation_deg : 180 - o.rotation_deg), k[0], old ? -k[2] : k[2], k[1], old && !moved.has(o.id) ? 1 : 0, o.room_id || "", o.support?.kind || "floor", cm(o.size_m[1])];
    });
    return { ok: true, v: this.v, foot, ...(whole ? { own: true } : {}), cuts: whole ? [] : [...was.values(), ...(p.base.taken || [])].filter((o) => CATALOGUE.pieces[o.asset?.id] || !here.has(o.id)).map((o) => [o.id, ...box({ ...o, ...o.built_m }, LIFT_M)]), pieces: drawn, solids: now.filter((o) => (o.support?.kind || "floor") === "floor" && o.size_m[1] > 0.25).map((o) => box(o)) };
  }

  // ---- what there is to choose --------------------------------------------------------------------
  offer(p, { room, kind = null, q = "", for: id = null }) {
    const all = Object.entries(CATALOGUE.pieces).filter(([, c]) => !c.hidden && changeable(c.kind, c.size)).map(([key, c]) => ({ key, ...c })), at = id && this.of(p, String(id)), text = String(q || "").toLowerCase().trim().replace(/\bgrey\b/g, "gray"); let list;
    if (text) {
      const words = text.split(/[^a-z]+/).filter(Boolean).map((w) => [w, w.replace(/s$/, "")]), score = (c) => words.reduce((s, [w, one]) => { const name = CATALOGUE.kinds[c.kind].toLowerCase(), k = `${c.kind.replace(/_/g, " ")} ${name}`, alias = WORDS[w] || WORDS[one] || "", n = name === w || name === one ? 6 : alias === c.kind ? 5 : k.split(" ").includes(one) || k.includes(w) ? 4 : alias && k.includes(alias.replace(/_/g, " ")) ? 3 : c.name.toLowerCase().includes(one) ? 2 : (c.style || "").includes(one) ? 1 : w.length > 2 && k.split(" ").some((x) => x.startsWith(one.slice(0, 3))) ? 0.5 : 0; return n ? s + n : s - 2; }, 0);
      list = all.map((c) => [score(c), c]).filter(([s]) => s > 0).sort((a, b) => b[0] - a[0]).map(([, c]) => c);
    } else if (at && !kind) {
      const o = at.o, role = { bath_shower: "bathtub", shower: "bathtub" }[o.role] || o.role, off = (c) => c.size.reduce((s, v, i) => s + Math.abs(Math.log(v / o.size_m[i])), 0);
      const like = (k) => all.filter((c) => c.kind === k && c.key !== o.asset?.id).sort((a, b) => off(a) - off(b)); list = like(role);
      // (A kitchen has one sink to choose from: then what could stand there in its place, each kind in turn.)
      if (list.length < TEN) { const more = kinOf(role).map(like); for (let i = 0; list.length < TEN && more.some((m) => i < m.length); i += 1) for (const m of more) if (m[i] && list.length < TEN) list.push(m[i]); }
    } else if (kind) list = all.filter((c) => c.kind === kind);
    else { const r = this.inRoom(p, String(room)); list = kindsFor(r?.r.kind).slice(0, TEN).map((k) => all.find((c) => c.kind === k)); }
    return { ok: true, items: list.slice(0, TEN).map((c) => ({ id: c.key, name: c.name, mesh: c.mesh, picture: cardOf(c.mesh), w: cm(c.size[0]), d: cm(c.size[2]), h: cm(c.size[1]) })) };
  }

  // ---- changing it --------------------------------------------------------------------------------
  //: The house with that done, or why not ({house, id} | {error}). Small things on the floor stop nobody's furniture, as they cannot be taken
  //: out of its way: they give way to it, a step aside, and are gone where there is no room for them.
  change(p, op, body) {
    const own = this.of(p, String(body.id)); if (own && (!changeable(own.o.role, own.o.size_m) || own.o.support?.kind === "ceiling")) return { error: "That stays where it is." };
    const small = (o) => (o.support?.kind || "floor") === "floor" && !changeable(o.role, o.size_m), loose = p.house.storeys.flatMap((s) => s.objects.filter(small).map((o) => [s.level, o]));
    if (op === "remove" || !loose.length) return this.changeIn(p, op, body);
    const got = this.changeIn({ ...p, house: { ...p.house, storeys: p.house.storeys.map((s) => ({ ...s, objects: s.objects.filter((o) => !small(o)) })) } }, op, body); if (got.error) return got;
    for (const [level, o] of loose) {
      const s = got.house.storeys.find((q) => q.level === level), r = s.rooms.find((q) => q.id === o.room_id), free = (t) => !s.objects.some((q) => (q.support?.kind || "floor") === "floor" && touch(t, q));
      const put = free(o) ? o : r && this.around({ house: got.house }, s, r, structuredClone(o), [o.position_m[0], o.position_m[2]]).find((t) => free(t) && this.clear({ house: got.house }, s, r, t)); if (put) s.objects.push(put);
    }
    return got;
  }
  changeIn(p, op, body) {
    const draft = { ...createDraft(p.base), house: structuredClone(p.house) }, done = (d, id) => { const e = this.wrong(d, p.base, id, p.house); return e ? { error: e } : { house: d.house, id }; };
    if (op === "remove") { const at = this.of(p, String(body.id)); if (!at) return { error: "That is gone already." }; return { house: dispatch(draft, { type: "remove-object", level: at.s.level, id: at.o.id, withItems: true }).house, id: null }; }
    if (op === "add") {
      const at = this.inRoom(p, String(body.room)), c = CATALOGUE.pieces[body.piece]; if (!at || !c || !changeable(c.kind, c.size)) return { error: "That is not to be had." };
      if (at.r.kind === "stair") return { error: "That would be in the way of the stairs." };
      let why = null; for (const o of this.places(p, at.s, at.r, this.make(body.piece, c, at.s, at.r), Number.isFinite(body.x) ? this.back(p, body.x, body.y) : null)) { const r = done(dispatch(draft, { type: "add-object", level: at.s.level, object: o }), o.id); if (!r.error) return r; why ||= r.error; }
      return { error: why || (STOOD_ON.has(c.kind) ? "There is no table with room for it here." : "There is no room for it here.") };
    }
    const at = this.of(p, String(body.id)); if (!at) return { error: "That is gone already." }; const { s, o } = at, r = s.rooms.find((q) => q.id === o.room_id);
    if (op === "swap") {
      const c = CATALOGUE.pieces[body.piece]; if (!c || !changeable(c.kind, c.size)) return { error: "That is not to be had." };
      // What was on it stays on it where there is room for it, else it goes too.
      const d = dispatch(draft, { type: "remove-object", level: s.level, id: o.id, withItems: true }), on = s.objects.filter((q) => q.support?.id === o.id), q = { ...p, house: d.house }, room = this.inRoom(q, r.id), n = { ...this.make(body.piece, c, s, r), rotation_deg: o.rotation_deg };
      for (const t of [{ ...n, position_m: [...o.position_m], support: structuredClone(o.support) }, ...this.places(q, room.s, room.r, n, [o.position_m[0], o.position_m[2]], o.rotation_deg)]) {
        t.footprint = footOf(t); if (t.support.kind === "ceiling") t.position_m[1] = s.elevation_m + highOf(s) - t.size_m[1] - 0.03;
        let got = dispatch(d, { type: "add-object", level: s.level, object: t }); if (this.wrong(got, p.base, t.id, p.house)) continue;
        for (const k of on) { const m = structuredClone(k); m.position_m[1] = t.position_m[1] + t.size_m[1]; m.support = { kind: "object", id: t.id, surface_y_m: m.position_m[1] }; m.footprint = footOf(m); if (k.support.kind !== "object" || !TABLES.test(c.kind)) continue; const more = dispatch(got, { type: "add-object", level: s.level, object: m }); if (!this.wrong(more, p.base, m.id, p.house)) got = more; }
        return { house: got.house, id: t.id };
      }
      return { error: "There is no room for it there." };
    }
    if (!CATALOGUE.pieces[o.asset?.id]) return { error: "That is built in. It can only be taken out." };
    if (op === "size") {
      const lim = SIZED[o.role], own = CATALOGUE.pieces[o.asset.id].size; if (!lim) return { error: "That has one size." };
      const fit = (v, n) => Math.min(own[n] * lim[1], Math.max(own[n] * lim[0], v / 100)), n = structuredClone(o);
      if (o.role === "rug") n.size_m = [fit(body.w, 0), o.size_m[1], fit(body.d, 2)]; else { const k = fit(body.w, 0) / own[0]; n.size_m = own.map((v) => v * k); if (o.support.kind === "wall") { n.size_m[2] = o.size_m[2]; n.position_m[1] = Math.min(o.position_m[1] + o.size_m[1] / 2, s.elevation_m + s.height_m - 0.1 - n.size_m[1] / 2) - n.size_m[1] / 2; } }
      if (Number.isFinite(body.x) && o.support.kind !== "wall") [n.position_m[0], n.position_m[2]] = this.back(p, body.x, body.y);
      // (A rug stretched past its room stops at the wall.)
      for (let k = 0; k < 8; k += 1) { n.footprint = footOf(n); const d = structuredClone(draft), f = d.house.storeys.find((q) => q.level === s.level); f.objects[f.objects.findIndex((q) => q.id === o.id)] = n; const got = done(d, o.id); if (!got.error || o.role !== "rug") return got; n.size_m = [Math.max(own[0] * lim[0], n.size_m[0] * 0.95), n.size_m[1], Math.max(own[2] * lim[0], n.size_m[2] * 0.95)]; }
      return { error: LOSS["object-bounds"] };
    }
    if (op === "move") {
      const [x, z] = this.back(p, Number(body.x), Number(body.y)), rot = Number.isFinite(body.yaw) ? turned(-body.yaw) : o.rotation_deg; if (!Number.isFinite(x + z)) return { error: "Where to?" };
      let why = null; // (In the room that is looked at, where one is named: it does not slip out of the picture.)
      const room = s.rooms.find((q) => q.id === body.room) || s.rooms.find((q) => inRing(x, z, ringOf(q.polygon))) || r, without = { ...p, house: { ...p.house, storeys: p.house.storeys.map((q) => (q === s ? { ...q, objects: q.objects.filter((k) => k.id !== o.id && k.support?.id !== o.id) } : q)) } };
      for (const t of this.around(without, this.inRoom(without, room.id).s, room, { ...structuredClone(o), rotation_deg: rot }, [x, z])) {
        const d = dispatch(draft, { type: "move-object", level: s.level, id: o.id, position_m: t.position_m, rotation_deg: t.rotation_deg }), n = d.house.storeys.find((q) => q.level === s.level).objects.find((q) => q.id === o.id); n.room_id = t.room_id; n.support = t.support; const got = done(d, o.id); if (!got.error) return got; why ||= got.error;
      }
      return { error: why || "It cannot stand there." };
    }
    return { error: "not now" };
  }
  //: What is wrong with the house by the engine's rules, in our words: anything new, and anything at all that stops ``id``.
  wrong(draft, base, id, before) {
    const known = this.known?.house === before ? this.known.set : (this.known = { house: before, set: new Set(validateDraft({ ...createDraft(base), house: before }).issues.map((i) => `${i.code}|${i.id}`)) }).set;
    const bad = validateDraft(draft).issues.find((i) => (i.id === id ? STRICT.has(i.code) && !(i.code === "object-support" && known.has(`${i.code}|${i.id}`)) : !known.has(`${i.code}|${i.id}`) && i.code !== "object-support" && STRICT.has(i.code))); return bad ? LOSS[bad.code] : this.play.vault?.blocks(draft.house, id) ? "That would be in the way of your vault." : null;
  }
  make(key, c, s, r) { const size = [...c.size]; this.n += 1; return { id: `mine:${this.play.now().toString(36)}:${this.n}`, role: c.kind, asset: { id: key, role: c.kind, model: c.model, ...(c.own ? { as_is: true } : {}), dimensions_m: [...c.size], license: c.licence }, size_m: size, position_m: [0, s.elevation_m, 0], rotation_deg: 0, room_id: r.id, support: { kind: LAID.has(c.kind) ? "floor_cover" : "floor", id: r.id, surface_y_m: s.elevation_m }, grade: "chosen" }; }

  //: Whether a floor piece is clear there, quickly: the engine has the last word (wrong).
  clear(p, s, r, o) {
    const ring = ringOf(r.polygon), foot = ringOf(footOf(o)); if (!foot.every(([x, z]) => inRing(x, z, ring)) || edgesOf(foot).some((e) => edgesOf(ring).some((f) => crosses(e, f)))) return false;
    if (LAID.has(o.role)) return true;
    return !s.objects.some((q) => q.id !== o.id && (q.support?.kind || "floor") === "floor" && touch({ ...o, position_m: [o.position_m[0], 0, o.position_m[2]], size_m: [o.size_m[0], 1, o.size_m[2]] }, { ...q, position_m: [q.position_m[0], 0, q.position_m[2]], size_m: [q.size_m[0], 1, q.size_m[2]] }))
      && !(s.openings || []).some((q) => q.clearance && over(foot, ringOf(q.clearance))) && !(p.house.stairs || []).some((q) => (q.from_level === s.level || q.to_level === s.level) && q.footprint && over(foot, ringOf(q.footprint))) && !stairLandings(p.house).some((l) => l.level === s.level && over(foot, landingRing(l)));
  }
  //: Along the room's walls, ``o`` with its back to each ([x, z, rotation]); ``in``: how far its middle is from the wall.
  walls(r, o, gap = 0.03, step = 0.25) {
    const ring = ringOf(r.polygon), out = [];
    for (const [a, b] of edgesOf(ring)) {
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < o.size_m[0]) continue; const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; let n = [-u[1], u[0]]; if (!inRing((a[0] + b[0]) / 2 + n[0] * 0.05, (a[1] + b[1]) / 2 + n[1] * 0.05, ring)) n = [-n[0], -n[1]];
      // (A piece faces (-sin r, cos r) in the plan.)
      const rot = (Math.atan2(-n[0], n[1]) * 180) / Math.PI, h = o.size_m[2] / 2 + gap;
      for (let t = o.size_m[0] / 2 + 0.02; t <= L - o.size_m[0] / 2 - 0.02; t += step) out.push({ x: a[0] + u[0] * t + n[0] * h, z: a[1] + u[1] * t + n[1] * h, rot, edge: [a, b], n });
    }
    return out;
  }
  //: Where a new piece could go in a room, best first: at most a few, each already clear.
  places(p, s, r, o, near = null, rot = null) {
    const ring = ringOf(r.polygon), mid = near || middleOf(ring), by = (q) => Math.hypot(q.x - mid[0], q.z - mid[1]), put = (x, z, turn = o.rotation_deg, y = s.elevation_m, support = o.support) => { const t = { ...structuredClone(o), position_m: [x, y, z], rotation_deg: turn, support: { ...support } }; t.footprint = footOf(t); return t; }, out = [], most = 5;
    if (OVERHEAD.has(o.role)) { const y = s.elevation_m + highOf(s) - o.size_m[1] - 0.03; return [put(mid[0], mid[1], 0, y, { kind: "ceiling", id: r.id, surface_y_m: y }), put(...middleOf(ring), 0, y, { kind: "ceiling", id: r.id, surface_y_m: y })].filter((t) => inRing(t.position_m[0], t.position_m[2], ring)); }
    if (HUNG.has(o.role)) return this.hang(p, s, r, o, mid).slice(0, most);
    if (STOOD_ON.has(o.role)) {
      for (const t of s.objects.filter((q) => q.room_id === r.id && TABLES.test(q.role) && (q.support?.kind || "floor") === "floor" && q.size_m[1] < 1.35).map((q) => ({ x: q.position_m[0], z: q.position_m[2], q })).sort((a, b) => by(a) - by(b))) { const got = this.stand(s, o, t.q, near); if (got) out.push(got); if (out.length >= most) break; }
      return out;
    }
    if (BACKED.has(o.role)) for (const q of this.walls(r, o).filter((w) => rot === null || Math.abs(turned(w.rot - rot)) < 100).sort((a, b) => by(a) - by(b))) { const t = put(q.x, q.z, q.rot); if (this.clear(p, s, r, t)) out.push(t); if (out.length >= most) return out; }
    if (out.length) return out;
    // In the open: turned as the room is, out from the middle.
    const long = edgesOf(ring).reduce((b, e) => (Math.hypot(e[1][0] - e[0][0], e[1][1] - e[0][1]) > Math.hypot(b[1][0] - b[0][0], b[1][1] - b[0][1]) ? e : b)), turn = rot ?? (Math.atan2(long[1][1] - long[0][1], long[1][0] - long[0][0]) * 180) / Math.PI;
    for (let m = 0; m < 7 && out.length < most; m += 0.3) for (let k = 0; k < (m ? Math.ceil(m * 8) : 1) && out.length < most; k += 1) { const a = (k / Math.ceil(m * 8 || 1)) * 2 * Math.PI, x = mid[0] + Math.cos(a) * m, z = mid[1] + Math.sin(a) * m; if (!inRing(x, z, ring)) continue; const t = put(x, z, turn); if (this.clear(p, s, r, t)) out.push(t); }
    if (!out.length) { const q = suggestPlacement(p.house, s.level, r.id, o.size_m, o.role, mid); if (q) out.push(put(q[0], q[2], 0)); }
    return out;
  }
  //: On a table: where there is room between what is on it already.
  stand(s, o, table, near = null) {
    const t = (table.rotation_deg * Math.PI) / 180, y = table.position_m[1] + table.size_m[1], on = s.objects.filter((q) => q.id !== o.id && q.support?.id === table.id), U = (table.size_m[0] - o.size_m[0]) / 2 - 0.01, V = (table.size_m[2] - o.size_m[2]) / 2 - 0.01; if (U < 0 || V < 0) return null;
    const spots = []; for (let i = -4; i <= 4; i += 1) for (let j = -2; j <= 2; j += 1) { const u = (U * i) / 4, v = (V * j) / 2; spots.push([table.position_m[0] + u * Math.cos(t) - v * Math.sin(t), table.position_m[2] + u * Math.sin(t) + v * Math.cos(t)]); }
    const c = near || [table.position_m[0], table.position_m[2]]; spots.sort((a, b) => Math.hypot(a[0] - c[0], a[1] - c[1]) - Math.hypot(b[0] - c[0], b[1] - c[1]));
    for (const [x, z] of spots) { const n = { ...structuredClone(o), position_m: [x, y, z], rotation_deg: table.rotation_deg, room_id: table.room_id, support: { kind: "object", id: table.id, surface_y_m: y } }; if (!on.some((q) => touch(n, q))) { n.footprint = footOf(n); return n; } }
    return null;
  }
  //: What was hung where a room is open to the next has no wall behind it and hangs in the air (the plans are so, all over the city): in
  //: your own home it goes to a wall of that room, and where none has space for it, it is not there.
  rehung(house) {
    const near = ([x, z], [a, b]) => { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz); };
    for (const s of house.storeys) for (const o of s.objects.filter((q) => q.support?.kind === "wall")) {
      const at = [o.position_m[0], o.position_m[2]]; if (!(s.openings || []).some((q) => q.segment?.coordinates?.length > 1 && near(at, [q.segment.coordinates[0], q.segment.coordinates.at(-1)]) < 0.25)) continue;
      const r = s.rooms.find((q) => q.id === o.room_id), t = r && this.hang({ house }, s, r, o, at)[0], i = s.objects.indexOf(o), built_m = o.built_m || { position_m: o.position_m, size_m: o.size_m, rotation_deg: o.rotation_deg };
      if (t) s.objects[i] = { ...t, built_m: { rotation_deg: o.rotation_deg, ...built_m } }; else { s.objects.splice(i, 1); (house.taken ||= []).push({ ...o, built_m }); }
    }
    return house;
  }
  //: On a wall: clear of doors, windows and what hangs there, its middle at the eye (or where it hung).
  hang(p, s, r, o, near) {
    const y = Math.min(s.elevation_m + (o.support?.kind === "wall" ? o.position_m[1] - s.elevation_m : 1.55 - o.size_m[1] / 2), s.elevation_m + highOf(s) - o.size_m[1] - 0.15), out = [];
    const far = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz); };
    const holes = (s.openings || []).filter((q) => q.segment?.coordinates?.length > 1).map((q) => [q.segment.coordinates[0], q.segment.coordinates.at(-1)]);
    for (const w of p.house.envelope?.windows || []) if (w.a && w.b && (w.v || 0) < y + o.size_m[1] && (w.v || 0) + (w.h || 0) > y) { const L = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]) || 1, at = (u) => [w.a[0] + ((w.b[0] - w.a[0]) * u) / L, w.a[1] + ((w.b[1] - w.a[1]) * u) / L]; holes.push([at(w.u || 0), at((w.u || 0) + w.w)]); }
    for (const q of this.walls(r, o, 0.012, 0.1).sort((a, b) => Math.hypot(a.x - near[0], a.z - near[1]) - Math.hypot(b.x - near[0], b.z - near[1]))) {
      if (holes.some(([a, b]) => far(q.x, q.z, a, b) < o.size_m[0] / 2 + 0.06)) continue;
      const t = { ...structuredClone(o), position_m: [q.x, y, q.z], rotation_deg: q.rot, room_id: r.id, support: { kind: "wall", id: r.id, surface_y_m: y } }; if (s.objects.some((k) => k.id !== o.id && !["ceiling", "floor_cover"].includes(k.support?.kind) && touch(t, k))) continue;
      t.footprint = footOf(t); out.push(t); if (out.length >= 5) break;
    }
    return out;
  }
  //: Where a piece you let go of comes to stand: there, or the nearest place a hand's breadth or two away; drawn square to a wall it is by.
  around(p, s, r, o, [x, z]) {
    const ring = ringOf(r.polygon), put = (a, b, rot = o.rotation_deg) => { const t = { ...structuredClone(o), position_m: [a, s.elevation_m, b], rotation_deg: rot, room_id: r.id, support: { kind: LAID.has(o.role) ? "floor_cover" : "floor", id: r.id, surface_y_m: s.elevation_m } }; t.footprint = footOf(t); return t; };
    if (o.support?.kind === "wall") return this.hang(p, s, r, o, [x, z]).slice(0, 3);
    if (o.support?.kind === "object" || o.support?.kind === "seat") { const t = s.objects.filter((q) => TABLES.test(q.role) && (q.support?.kind || "floor") === "floor" && inRing(x, z, ringOf(footOf(q, 0.15))))[0], got = t && this.stand(s, o, t, [x, z]); return got ? [got] : []; }
    const out = [], by = this.walls(r, o, 0.03, 0.05).filter((q) => Math.hypot(q.x - x, q.z - z) < 0.3 && Math.abs(turned(q.rot - o.rotation_deg)) < 12).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z)).map((q) => put(q.x, q.z, q.rot));
    for (const t of [...(BACKED.has(o.role) ? by : []), put(x, z)]) if (this.clear(p, s, r, t)) { out.push(t); break; }
    for (let m = 0.06; m <= 0.6 && out.length < 3; m += 0.06) for (let k = 0; k < 16 && out.length < 3; k += 1) { const a = (k / 16) * 2 * Math.PI, t = put(x + Math.cos(a) * m, z + Math.sin(a) * m); if (inRing(t.position_m[0], t.position_m[2], ring) && this.clear(p, s, r, t)) out.push(t); }
    return out.length ? out : [put(x, z)];
  }
}
