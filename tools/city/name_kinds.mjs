// What kind of store each named tenant is, where neither the map's tag nor its name says (docs/175).
//
//   node tools/city/name_kinds.mjs <places.json> [--write]
//
// The tag came from a word found inside the place's category ("barber" and "salad_bar" were bars, a
// "furniture_store" a hardware shop). Here the whole category decides. Only the differences are kept, by
// name, in docs/city/rules.json ``stores.named`` (core.mjs shopKinds looks there first); null: no store at
// all (a fire station, a school, flats). ``places.json``: the enrichment's Overture places
// (CDLA-Permissive-2.0), {places: [{name, category, basic_category, building_osm_id}]}.
import { readFileSync, writeFileSync } from "node:fs";
import { hasKitchen } from "../../docs/city/kitchen.mjs";
import { loadRules, shopKinds } from "../../docs/city/core.mjs";

const RULES = new URL("../../docs/city/rules.json", import.meta.url);
const set = (words) => words.trim().split(/\s+/);
//: Store kind -> the categories that are that kind and nothing else.
const KIND = {
  barber: set("barber"), salon: set("hair_salon hair_stylist hair_extensions beauty_salon eyelash_service"), nail_salon: set("nail_salon"),
  spa: set("spa day_spa medical_spa tanning_salon massage_therapy hair_removal waxing laser_hair_removal skin_care_and_makeup"),
  beauty: set("beauty_supply_store cosmetics_and_fragrance_store"),
  gym: set("gym barre_class boot_camp fitness_trainer pilates_studio yoga_studio martial_arts_club dance_studio"),
  bar: set("bar cocktail_bar dive_bar beer_bar sports_bar pub nightlife_venue dance_club"),
  restaurant: set("salad_bar"), ice_cream: set("ice_cream_shop frozen_yogurt_shop"),
  home: set("furniture_store outdoor_furniture_store home_decor_store home_goods_store lighting_store mattress_store kitchen_supply_store kitchen_and_bath_store"),
  electronics: set("electronics_store camera_and_photography_store it_service_and_computer_repair"), phone_store: set("mobile_phone_store"),
  print_ship: set("shipping_center post_office courier_and_delivery_service printing_service"),
  smoke_shop: set("tobacco_shop"), liquor: set("liquor_store beer_wine_spirits_store"), wine_shop: set("winery"),
  jewelry: set("jewelry_store watch_store"), shoes: set("shoe_store"), bike: set("bike_store bike_rental"),
  auto_parts: set("auto_body_shop auto_dealer auto_detailing automotive_repair auto_restoration_service auto_electrical_repair"),
  optician: set("optometry eyewear_store sunglasses_store"), dentist: set("dental_clinic general_dentistry cosmetic_dentistry"), vet: set("veterinarian animal_hospital"),
  clinic: set("chiropractic acupuncture physical_therapy doctors_office psychology psychiatry psychotherapy internal_medicine"),
  gallery: set("art_gallery art_museum"), gifts: set("gift_shop"), pet: set("pet_store"), grocery: set("butcher_shop cheese_shop"),
};
//: Categories that sell nothing over a counter: no shop, and no room behind the door.
const NO_STORE = new Set(set(`fire_station police_station campus_building elementary_school private_school education library embassy community_center
  assisted_living_facility retirement_home condominium real_estate_agent real_estate_service real_estate_investment property_management lodging
  performing_arts_venue theatre_venue movie_theater museum history_museum park marina beach bridge hiking_trail fairgrounds festival_venue
  christian_place_of_worship buddhist_place_of_worship hindu_place_of_worship jewish_place_of_worship place_of_worship
  social_and_human_service social_or_community_service social_club sport_league research_institute publisher e_commerce_service software_development
  web_designer graphic_designer marketing_agency advertising_agency media_agency architect architectural_designer business_consulting
  b2b_business_management_service industrial_equipment_manufacturer supplier_or_distributor electrician plumbing tiling land_surveying
  home_energy_auditor gardener home_service party_and_event_planning wedding_planning movie_television_studio`));
//: Names no place has a category for, looked up by hand: [kind, why].
const BY_HAND = {
  "mit computers": ["electronics", "a computer shop"],
  "frisco vapor": ["smoke_shop", "vapes; listed as electronics"],
  "the barbershop": ["barber", "two of the name, one listed as a bar"],
  "travelodge at the presidio": ["hotel", "a motel listed as lodging"],
  "big bubble laundromat": ["laundry", "listed as lodging"],
  "the blues jean bar": ["clothing", "jeans"], "blues jean bar": ["clothing", "jeans; listed as lodging"],
  "city college of san francisco (ccsf) fort mason": [null, "a college"], "city college of san francisco - fort mason center": [null, "a college"],
  "bats improv": [null, "a theatre"], "san francisco golden gate bridge bike tour": ["bike", "bicycle tours; listed as a bridge"],
};
//: Kinds the name already tells more exactly than a category would.
const FINER = { salon: set("barber nail_salon spa beauty"), spa: set("salon beauty nail_salon clinic"), beauty: set("spa salon"), clinic: set("dentist vet optician"), restaurant: [], gym: ["spa"],
  liquor: ["wine_shop", "deli"], print_ship: [], home: [], bar: [], electronics: ["phone_store"], gifts: ["books", "gallery", "toys"], clothing: ["shoes"] };

const fold = (s) => String(s || "").trim().toLowerCase();
export function namedKinds(R, ways, places) {
  const byName = new Map();
  for (const p of places) if (p?.name) (byName.get(fold(p.name)) || byName.set(fold(p.name), []).get(fold(p.name))).push(p);
  const kindOf = new Map(Object.entries(KIND).flatMap(([k, cats]) => cats.map((c) => [c, k]))), votes = new Map(), seen = new Set();
  const cooks = (k) => hasKitchen(R, k);
  for (const w of ways) for (const s of w.shops || []) {
    const name = fold(s.n), all = byName.get(name) || [], here = all.filter((p) => String(p.building_osm_id) === String(w.osm_id)), list = here.length ? here : all;
    if (!name) continue;
    seen.add(name);
    const now = shopKinds(R, s.t, s.n);
    for (const p of list) {
      const c = p.category || p.basic_category || "";
      let want;                                        // undefined: as it is
      if (NO_STORE.has(c)) want = now.length ? null : undefined;
      else if (/(^|_)(restaurant|steakhouse|diner)$/.test(c)) want = now.length && !now.some(cooks) ? "restaurant" : undefined;
      else if (kindOf.has(c)) { const k = kindOf.get(c); want = !now.length || now.includes(k) || now.some((x) => (FINER[k] || []).includes(x)) || (k === "bar" && (s.t === "bar" || now.some(cooks))) ? undefined : k; }
      if (!votes.has(name)) votes.set(name, new Set());
      votes.get(name).add(want);
    }
  }
  const out = {};
  // (Places of one name that do not agree say nothing.)
  for (const [name, v] of votes) if (v.size === 1) { const [k] = v; if (k !== undefined) out[name] = k; }
  for (const [name, [k]] of Object.entries(BY_HAND)) if (seen.has(name)) out[name] = k;
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const text = readFileSync(RULES, "utf8"), raw = JSON.parse(text);
  delete raw.stores.named; delete raw.stores.named_basis;
  const named = namedKinds(loadRules(structuredClone(raw)), JSON.parse(readFileSync(new URL("../../docs/city/area-ways.json", import.meta.url))).ways, JSON.parse(readFileSync(process.argv[2])).places);
  if (process.argv.includes("--write")) {
    // (The file is laid out by hand: only its own two entries are put in or replaced.)
    const basis = "the store kind of a tenant by its exact name in lower case, looked up before the tag and the patterns: from the whole of its place category (Overture Maps places, CDLA-Permissive-2.0) where those had it wrong, written by tools/city/name_kinds.mjs; null is no store at all";
    const lines = [""];
    for (const [n, k] of Object.entries(named)) { const bit = `${JSON.stringify(n)}: ${JSON.stringify(k)}, `; if (lines.at(-1).length + bit.length > 150) lines.push(""); lines[lines.length - 1] += bit; }
    const block = `    "named_basis": ${JSON.stringify(basis)},\n    "named": {\n${lines.map((l) => `      ${l.trim()}`).join("\n").replace(/,$/, "")}\n    },\n`;
    const bare = text.replace(/    "named_basis": [^\n]*\n    "named": \{\n[^}]*\},\n/, ""), at = bare.indexOf('    "reach_m"', bare.indexOf('    "tenants_basis"'));
    writeFileSync(RULES, bare.slice(0, at) + block + bare.slice(at));
  }
  console.log(Object.entries(named).map(([n, k]) => `${k}: ${n}`).sort().join("\n"));
}
