// Everything in the living city that can be bought, in one list: the shops' items (what each costs,
// its tax class, which kinds of shop sell it, and what it is drawn with), the cars, homes and
// storefronts, the services, the licences a business buys and the ingredients a kitchen buys
// wholesale -- and, for the stores a player walks through, a survey of the staples a US grocery
// and a corner store carry against what the city has, with each store item's aisle and how it is
// displayed (the first data for aisle, stacking and display logic: docs/53-store-catalogue.md).
//
//   node scripts/build_store_catalogue.mjs          -> docs/city/catalogue.json
//   node scripts/build_store_catalogue.mjs --check  -> exit 1 if the committed one is out of date
//
// It reads docs/city/rules.json and docs/city/objects.json only; nothing here is invented that the
// rules do not say, except the aisle and display of each store item and the staples list, which
// are this file's (below).

import { readFileSync, writeFileSync } from "node:fs";
import { aisleMap, DISPLAY } from "../docs/city/aisles.mjs";

const R = JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url)));
const O = JSON.parse(readFileSync(new URL("../docs/city/objects.json", import.meta.url)));
const items = Object.fromEntries(Object.entries(R.items).filter(([k]) => k !== "basis"));
const kinds = Object.fromEntries(Object.entries(R.stores.kinds));

//: Staples a US grocery carries (and a corner store, the ``corner`` ones), by aisle: a common
//: shopping list, not a store's full range. The survey is what the city has of them.
const STAPLES = {
  produce: [["apple", 1], ["bananas", 1], ["oranges", 0], ["lemons", 1], ["limes", 1], ["avocados", 1], ["tomatoes", 0], ["onions", 1], ["potatoes", 0], ["carrots", 0], ["lettuce", 0], ["strawberries", 0], ["garlic", 0], ["grapes", 0], ["bell_peppers", 0], ["cucumbers", 0]],
  bakery: [["bread", 1], ["tortillas", 1], ["bagel", 0], ["hamburger_buns", 0]],
  dairy: [["milk", 1], ["eggs", 1], ["cheese", 1], ["butter", 1], ["yogurt", 1], ["cream_cheese", 0], ["orange_juice", 1], ["sour_cream", 0], ["half_and_half", 0]],
  meat_seafood: [["chicken_breast", 0], ["ground_beef", 0], ["bacon", 0], ["fresh_fish", 0], ["deli_meat", 0], ["hot_dogs", 1]],
  frozen: [["frozen_pizza", 1], ["ice_cream_tub", 1], ["frozen_vegetables", 0], ["bag_of_ice", 1], ["frozen_meals", 1]],
  breakfast: [["cereal", 1], ["oatmeal", 0], ["coffee_beans", 1], ["instant_coffee", 1], ["tea_box", 1], ["peanut_butter", 1], ["jam", 1], ["honey", 0], ["pancake_mix", 0], ["maple_syrup", 0]],
  pantry: [["dry_pasta", 1], ["rice", 1], ["flour", 0], ["sugar", 1], ["cooking_oil", 1], ["canned_soup", 1], ["canned_beans", 1], ["canned_tuna", 1], ["canned_tomatoes", 0], ["pasta_sauce", 0], ["instant_noodles", 1], ["broth", 0], ["baking_soda", 0]],
  spices: [["jar_salt", 1], ["jar_black_pepper", 1], ["jar_garlic_powder", 0], ["jar_cinnamon", 0], ["jar_paprika", 0], ["jar_oregano", 0], ["jar_chili_powder", 0], ["jar_cumin", 0], ["jar_red_pepper_flakes", 0]],
  condiments: [["ketchup", 1], ["mustard", 1], ["mayonnaise", 1], ["hot_sauce", 1], ["soy_sauce", 0], ["salad_dressing", 0], ["vinegar", 0]],
  snacks: [["chips", 1], ["crackers", 1], ["cookies", 1], ["candy_bar", 1], ["snack_bar", 1], ["gum", 1], ["nuts", 1], ["popcorn", 0], ["pretzels", 0]],
  drinks: [["water", 1], ["sparkling_water", 1], ["soda", 1], ["iced_tea", 1], ["sports_drink", 1], ["energy_drink", 1], ["juice_box", 0]],
  alcohol: [["six_pack", 1], ["wine_bottle", 1], ["spirits", 1]],
  household: [["toilet_paper", 1], ["paper_towels", 1], ["tissues", 1], ["dish_soap", 1], ["laundry_detergent", 1], ["sponges", 1], ["bleach", 0], ["aluminium_foil", 1], ["trash_bag", 1], ["light_bulbs", 1], ["plastic_wrap", 0], ["zip_bags", 0]],
  personal_care: [["toothpaste", 1], ["toothbrush", 1], ["bar_soap", 1], ["shampoo", 1], ["deodorant", 1], ["razor", 1], ["sunscreen", 0], ["feminine_care", 1], ["diapers", 0]],
  pharmacy: [["pain_relief", 1], ["cold_medicine", 1], ["vitamins", 0], ["bandage", 1]],
  pets: [["dog_food", 0], ["cat_food", 1], ["pet_treats", 0]],
};

// ---- the items ------------------------------------------------------------------------------------
const sellers = {};
for (const [k, s] of Object.entries(kinds)) if (k !== "basis" && s.items) for (const id of s.items) (sellers[id] ||= []).push(k);
const { aisles: AISLES, aisleOf } = aisleMap(R);
//: What an item is drawn with: the model, its source and how good a match it is.
function model(id) {
  const b = O.items?.[id];
  if (!b) return { status: "none", note: "not in the object manifest: the page draws it" };
  const asset = b.asset ? O.assets[b.asset] : null;
  const parts = b.recipe ? [...new Set([b.recipe.base?.asset, ...b.recipe.parts.map((p) => p.asset)].filter(Boolean))] : [];
  const providers = [...new Set((asset ? [asset] : parts.map((p) => O.assets[p]).filter(Boolean)).map((a) => a.provider))];
  return {
    status: b.status, asset: b.asset || null, parts: parts.length ? parts : undefined, variants: b.variants,
    providers, license: asset?.license || (parts.length ? [...new Set(parts.map((p) => O.assets[p]?.license))].join(" + ") : null),
    source_kind: b.source_kind, tint: b.tint,
    drawn: Boolean((b.asset && asset) || b.recipe),
    // A model that is the product as a shopper would know it: an import, a scan, the lab's fit match.
    recognisable: b.status === "imported" || b.status === "representative" || b.status === "generic_match",
  };
}
const catItems = Object.entries(items).map(([id, it]) => ({
  id, name: it.name, price: it.price, kind: it.kind, service: Boolean(it.service || it.kind === "service"),
  sold_at: (sellers[id] || []).sort(), aisle: aisleOf[id] || null, display: aisleOf[id] ? (DISPLAY[id] || AISLES[aisleOf[id]].display) : null,
  kg: it.kg, length_m: it.length_m, adult: it.adult || undefined, device: it.device || undefined, container: it.container ? true : undefined,
  model: model(id),
}));

// ---- the rest that is bought ----------------------------------------------------------------------
const share = R.vehicles.used_share_by_age;
// (One row a car, by its maker and model: docs/220-cars.md. Its kind is that of the model it is drawn for.)
const vehicles = Object.entries(R.vehicles.cars).map(([id, v]) => ({ id, name: `${v.maker} ${v.model}`.trim(), new_price: v.price, kind: R.vehicles.models[id.split(".")[0]]?.kind || "car", fuel: v.fuel, seats: v.seats, for_sale: v.sold !== false, used_5y: Math.round(v.price * (share.find((s) => s[0] === 5)?.[1] || 1)), model: "the fleet (docs/city/fleet.json, scripts/build_city_fleet.mjs): skipped here" }));
const homes = {
  basis: R.real_estate.basis, per_m2: R.real_estate.per_m2, county_scale: R.real_estate.county_scale, rent_yield: R.real_estate.rent_yield,
  example: { a_90_m2_home_in_sf: Math.round(90 * R.real_estate.per_m2.residential), its_monthly_rent: Math.round((90 * R.real_estate.per_m2.residential * R.real_estate.rent_yield) / 12) },
  model: "the building itself (the region's houses and their inferred interiors): skipped here",
};
const business = {
  storefront_lease_per_week: R.business.storefront_lease_per_week, lease_deposit_weeks: R.business.lease_deposit_weeks,
  licences: Object.entries(R.business.licences).filter(([k]) => k !== "basis").map(([id, l]) => ({ id, name: l.name, fee_base: l.fee_base, for: l.for })),
};
const ingredients = Object.entries(R.kitchen.ingredients).map(([id, g]) => ({ id, name: g.name, unit: g.unit, cost: g.cost, kept: g.kept }));

// ---- the survey -----------------------------------------------------------------------------------
const survey = {};
for (const [aisle, list] of Object.entries(STAPLES)) {
  survey[aisle] = list.map(([id, corner]) => {
    const it = items[id], m = it ? model(id) : null;
    return {
      id, corner_store: Boolean(corner), in_city: Boolean(it),
      grocery: Boolean(it && sellers[id]?.includes("grocery")), corner: Boolean(it && sellers[id]?.includes("convenience")),
      model: m ? (m.status === "imported" ? "imported" : m.drawn ? (m.tint ? "labelled stand-in" : "kit model") : "none") : "missing item",
    };
  });
}
const flat = Object.values(survey).flat();
const count = (f) => flat.filter(f).length;
const summary = {
  staples: flat.length,
  in_city: count((s) => s.in_city), at_grocery: count((s) => s.grocery),
  corner_staples: count((s) => s.corner_store), at_corner_store: count((s) => s.corner_store && s.corner),
  imported_model: count((s) => s.model === "imported"), other_model: count((s) => s.model === "kit model" || s.model === "labelled stand-in"),
  needed_items: flat.filter((s) => !s.in_city).map((s) => s.id),
  needed_models: flat.filter((s) => s.in_city && s.model !== "imported").map((s) => `${s.id} (${s.model})`),
};

const store = Object.values(catItems).filter((i) => i.aisle);
const out = {
  schema: "kerbside.city_catalogue/1",
  basis: "scripts/build_store_catalogue.mjs from docs/city/rules.json and docs/city/objects.json: everything that can be bought in the living city. Aisles, displays and the staples list are the script's own (docs/53-store-catalogue.md).",
  counts: {
    items: catItems.length, goods: catItems.filter((i) => !i.service).length, services: catItems.filter((i) => i.service).length,
    sold_somewhere: catItems.filter((i) => i.sold_at.length).length, drawn_with_model: catItems.filter((i) => i.model.drawn).length,
    imported: catItems.filter((i) => i.model.status === "imported").length, store_items_with_aisle: store.length,
    store_items_imported: store.filter((i) => i.model.status === "imported").length,
    vehicles: vehicles.length, licences: business.licences.length, kitchen_ingredients: ingredients.length, fixtures: Object.keys(R.fixtures || {}).filter((k) => k !== "basis").length,
  },
  aisles: Object.fromEntries(Object.entries(AISLES).map(([a, v]) => [a, { display: v.display, items: v.items.filter((id) => items[id]) }])),
  items: catItems,
  fixtures: Object.fromEntries(Object.entries(R.fixtures || {}).filter(([k]) => k !== "basis").map(([k, f]) => [k, { ...f, model: (O.items?.[k] || O.fixtures?.[k])?.asset || null }])),
  vehicles, homes, business, kitchen_ingredients: ingredients,
  grocery_survey: { summary, by_aisle: survey },
};
const target = new URL("../docs/city/catalogue.json", import.meta.url), text = `${JSON.stringify(out, null, 1)}\n`;
if (process.argv.includes("--check")) {
  // (Nothing written: whether the committed catalogue is what the rules and objects make now.)
  let had = null;
  try { had = readFileSync(target, "utf8"); } catch { had = null; }
  if (had !== text) { console.error("docs/city/catalogue.json is out of date: run node scripts/build_store_catalogue.mjs"); process.exit(1); }
  console.log(JSON.stringify({ current: true, ...out.counts }));
} else {
  writeFileSync(target, text);
  console.log(JSON.stringify(out.counts));
  console.log(JSON.stringify(summary));
}
