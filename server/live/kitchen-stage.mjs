// The kitchen you work in, stood up from models (docs/212): what stands where, and where each thing you have in hand lies. Metres from the
// middle of the floor you stand on: x to the right as you look at it, y up, z towards the eye; ``yaw`` in degrees about y. The models are
// KayKit's Restaurant Bits (CC0, docs/interior-assets/business-lowpoly: "kay_...", imported by tools/unreal/kitchen_setup.py) and the
// food and wares the shops have already ("k_food_...", "imp_...", "ware_..."). ``tilt``: turned about x first (a panel stood up as a wall).
//
//   stageOf(stations)          {eye: {at, look, fov}, cook: {x, z}, light, set: [{m, x, y, z, yaw, tilt?, s: [x, y, z]}], spots: {station: [[x, y, z]]}}
//   spotsOf(R, stations, told) kitchen-line.mjs told().things, each with its models where they lie: {..., at: [x, y, z], show: [{m, x, y, z, yaw, s}]}
//   modelOf(ing, chain, word)  {m, s} what an ingredient looks like as it is now
//
// Pure (tests/live_kitchen_stage.test.mjs: every kind of place, every ingredient, and only models there are).

//: The two rows: the heat behind you against the wall, the counter you build on before you. Tops and the food's own size (the eye is 3 m off).
const BACK = -1.5, FRONT = 0.12, TOP = 0.9, WALL = -1.94, BIG = 1.45;
//: The room: closed all round, or the sky's blue light comes in where nothing stands. Half its width, its front wall behind the eye, its height.
const ROOM = { x: 4.8, front: 2.6, high: 3 };
//: The worktop's height, and the middle of what you work at on the counter.
export const WORKTOP = TOP, COUNTER = { x: 0.08, z: -0.02 };
//: Behind you, outwards from the middle, left and right in turn (you stand before the middle); and on the counter, from the left.
const BACK_X = [-0.92, 0.92, -1.76, 1.76, -2.6, 2.6, -3.44, 3.44], ON_COUNTER = ["board", "bowl", "blender", "drinks"];
//: What stands on a cupboard, two to one.
const SMALL = ["microwave", "toaster", "espresso", "kettle", "steamer"];
const q = (m, x, y, z, yaw = 0, s = 1, tilt = 0) => ({ m, x: round(x), y: round(y), z: round(z), yaw, ...(tilt ? { tilt } : {}), s: Array.isArray(s) ? s : [s, s, s] });
const round = (v) => Math.round(v * 1000) / 1000;

const stove = (x, m = "kay_stove_multi") => q(m, x, 0, BACK, 0, [0.965, 1.7, 0.85]), cabinet = (x) => q("kay_kitchencounter_straight_a_backsplash", x, 0, BACK, 0, [0.7235, TOP / 0.5877, 0.7]);
const four = (x, d = 0.19) => [[x - d, TOP, BACK + d], [x + d, TOP, BACK + d], [x - d, TOP, BACK - d], [x + d, TOP, BACK - d]];
//: The large ones, each on its own: what it is, and where what is on it lies.
const LARGE = {
  grill: (x) => [[stove(x, "kay_stove_single")], four(x, 0.16)], stove: (x) => [[stove(x)], four(x)], fryer: (x) => [[stove(x)], four(x).slice(0, 2)], wok: (x) => [[stove(x)], four(x).slice(0, 2)],
  oven: (x) => [[q("kay_oven", x, 0, BACK, 0, [0.99, 1.04, 0.85])], [[x - 0.22, TOP, BACK + 0.1], [x + 0.22, TOP, BACK + 0.1], [x, TOP, BACK - 0.2]]], cooler: (x) => [[q("kay_dishrack", x - 0.2, TOP, BACK + 0.05, 0, 1.7), q("kay_dishrack", x + 0.2, TOP, BACK + 0.05, 0, 1.7), cabinet(x)], [[x - 0.2, TOP + 0.06, BACK + 0.05], [x + 0.2, TOP + 0.06, BACK + 0.05]]],
};
LARGE.pizza_oven = LARGE.tandoor = LARGE.oven;
const box = (w, h) => (x) => [[q("kay_oven", x, TOP, BACK, 0, [w, h, 0.4])], [[x - 0.09, TOP + h * 0.86, BACK], [x + 0.09, TOP + h * 0.86, BACK]]], burner = (x) => [[q("kay_stove_single_countertop", x, TOP, BACK, 0, 0.95)], [[x, TOP + 0.05, BACK], [x - 0.08, TOP + 0.05, BACK + 0.18], [x + 0.08, TOP + 0.05, BACK - 0.18]]];
const LITTLE = { microwave: box(0.44, 0.36), toaster: box(0.36, 0.28), espresso: burner, kettle: burner, steamer: burner };

export function stageOf(stations) {
  const set = [], spots = {}, large = ["grill", "stove", "fryer", "wok", "oven", "pizza_oven", "tandoor", "cooler"].filter((s) => stations.includes(s)), small = SMALL.filter((s) => stations.includes(s)), on = ON_COUNTER.filter((s) => stations.includes(s)); let i = 0;
  const put = (s, [models, at]) => { set.push(...models); spots[s] = at.map((p) => p.map(round)); };
  for (const s of large) put(s, LARGE[s](BACK_X[i++]));
  for (let k = 0; k < small.length; k += 2) { const x = BACK_X[i++], two = small.slice(k, k + 2); set.push(cabinet(x)); two.forEach((s, n) => put(s, LITTLE[s](two.length === 1 ? x : x + (n ? 0.21 : -0.21)))); }
  while (i < BACK_X.length) set.push(cabinet(BACK_X[i++]));
  set.push(...shell(), q("kay_kitchencounter_sink_backsplash", 0, 0, BACK, 0, [0.86, TOP / 0.5877, 0.7]), q("kay_fridge_a", -4.3, 0, BACK, 0, [0.6, 1.1, 0.5]), q("kay_fridge_a", 4.3, 0, BACK, 0, [0.6, 1.1, 0.5]));
  for (let k = -3; k <= 3; k += 1) set.push(q("kay_kitchencabinet", k * 1.6, 1.4, WALL + 0.21, 0, [1, 1, 0.5]), q("kay_kitchencounter_straight_b", k * 1.17, 0, FRONT, 180, [1, TOP / 0.5877, 0.66]));
  on.forEach((s, n) => { const x = -1.5 + n * 0.44; spots[s] = s === "board" ? [[x, TOP + 0.05, COUNTER.z]] : [[x, TOP, FRONT + 0.16], [x, TOP, FRONT - 0.18]]; if (s === "board") set.push(q("kay_cuttingboard", x, TOP, COUNTER.z, 0, [1.15, 1.15, 1.3]), { ...q("kay_knife", x + 0.2, TOP + 0.06, COUNTER.z + 0.1, 20, 1.3, -90), knife: true }); });
  return { eye: { at: [0, 2.72, 1.85], look: [0, 0.72, -0.62], fov: 78 }, cook: { x: COUNTER.x, z: -0.48 }, light: LIGHT, set, spots };
}
//: Warm light from above, as in the shops: two lamps that fill the room and one straight down on the plates, so that the counter is the
//: brightest. Lumens; ``fill`` (lux) is what the walls give back where the picture is set too low for that. ``ev``: what the eye is set for
//: (EV100), the same by day and by night: set for the street it saw none of this, and only the sky's blue.
const LIGHT = { ev: 6, colour: [1, 0.8, 0.56], fill: 26, lamps: [[-1.5, 2.75, 0.1, 3200], [1.5, 2.75, 0.1, 3200]], beams: [[COUNTER.x + 0.3, 2.85, 0.35, COUNTER.x + 0.3, TOP, COUNTER.z, 1500, 52], [-1.5, 2.85, 0.35, -1.5, TOP, COUNTER.z, 700, 40]] };
//: Floor, walls and ceiling of one panel (2 m by 2): what you see of it in panels of that size, what you do not in one.
function shell() {
  const P = (x, y, z, yaw, tilt, w, h) => q("kay_wall", x, y, z, yaw, [w / 2, 1, h / 2], tilt), { x: X, front: F, high: H } = ROOM, out = [], deep = F - WALL, mid = (F + WALL) / 2;
  for (let i = 0; i < 5; i += 1) { const x = -X + (i + 0.5) * (2 * X / 5); out.push(P(x, H / 4, WALL, 0, 90, 2 * X / 5, H / 2), P(x, 3 * H / 4, WALL, 0, 90, 2 * X / 5, H / 2), P(x, 0, WALL + deep / 4, 0, 0, 2 * X / 5, deep / 2), P(x, 0, F - deep / 4, 0, 0, 2 * X / 5, deep / 2)); }
  return [...out, P(0, H, mid, 0, 180, 2 * X, deep), P(0, H / 2, F, 180, 90, 2 * X, H), P(-X, H / 2, mid, 90, 90, deep, H), P(X, H / 2, mid, -90, 90, deep, H)];
}

// ---- what lies there ----------------------------------------------------------------------------------------

const K = (m, s = 1) => ({ m: `kay_food_ingredient_${m}`, s }), G = (m, s = 1) => ({ m, s });
//: An ingredient as it comes, cut ("chop"), cooked ("heat") and burnt ("burnt"); what is not told apart looks as it came.
const LOOKS = {
  bun: { raw: K("bun", 0.6) }, bread: { raw: G("k_food_bread", 0.55) }, baguette: { raw: G("k_food_loaf_baguette") }, bagel: { raw: G("imp_bagel") }, tortilla: { raw: G("k_food_pancakes", 0.8) }, pita: { raw: G("k_food_pancakes", 0.8) },
  pizza_dough: { raw: K("potato_mashed", 1.2), heat: G("k_food_pizza", 0.8) }, pizza_slice_baked: { raw: G("k_food_pizza", 0.6) }, naan_dough: { raw: K("potato_mashed", 0.7), heat: G("k_food_pancakes") }, pastry_dough: { raw: K("potato_mashed", 0.7), heat: G("k_food_croissant") }, dumpling_wrappers: { raw: G("k_food_dim_sum"), heat: G("k_food_dim_sum") },
  pasta: { raw: G("imp_dry_pasta"), heat: G("k_food_bowl_soup") }, arborio: { raw: G("imp_rice") }, rice: { raw: G("imp_rice"), heat: K("potato_mashed", 0.7) }, noodles: { raw: G("imp_dry_pasta"), heat: G("k_food_bowl_soup") }, rice_noodles: { raw: G("imp_dry_pasta"), heat: G("k_food_bowl_soup") }, ramen_noodles: { raw: G("imp_instant_noodles"), heat: G("k_food_bowl_soup") }, flour: { raw: G("imp_flour") },
  potato: { raw: K("potato", 0.6), chop: K("potato_chopped", 0.7), heat: G("k_food_fries") }, nori: { raw: G("k_food_maki_vegetable") }, chips_bag: { raw: G("imp_chips") },
  beef_patty: { raw: K("burger_uncooked", 0.62), heat: K("burger_cooked", 0.62), burnt: K("burger_trash", 0.62) }, steak: { raw: K("steak", 0.9), heat: G("k_food_meat_cooked"), chop: K("steak_pieces", 0.7) }, chicken: { raw: K("ham", 0.8), heat: K("ham_cooked", 0.8), burnt: K("ham_trash", 0.8) }, chicken_half: { raw: K("ham", 0.9), heat: G("k_food_turkey") }, chicken_wings: { raw: K("ham", 0.6), heat: K("ham_cooked", 0.6), burnt: K("ham_trash", 0.6) },
  pork: { raw: G("k_food_meat_raw"), heat: G("k_food_meat_cooked") }, bacon: { raw: G("k_food_bacon") }, ham: { raw: G("imp_deli_meat") }, turkey: { raw: G("imp_deli_meat") }, beef_slices: { raw: K("steak_pieces", 0.7), heat: G("k_food_meat_cooked") }, lamb: { raw: G("k_food_meat_raw"), heat: G("k_food_meat_ribs") }, shrimp: { raw: G("imp_fresh_fish") }, fish_fillet: { raw: G("imp_fresh_fish") }, salmon: { raw: G("imp_fresh_fish"), chop: G("k_food_sushi_salmon") }, tuna: { raw: G("imp_fresh_fish"), chop: G("k_food_sushi_salmon") }, oysters: { raw: G("imp_fresh_fish") }, crab: { raw: G("imp_fresh_fish") }, clams: { raw: G("imp_fresh_fish") }, tofu: { raw: K("cheese", 0.5) },
  egg: { raw: G("imp_eggs"), heat: G("k_food_egg_cooked") }, chickpeas: { raw: G("imp_canned_beans") }, beans: { raw: G("imp_canned_beans") }, cheese: { raw: K("cheese_slice", 0.62), chop: K("cheese_chopped", 0.6) }, mozzarella: { raw: K("cheese", 0.6), chop: K("cheese_chopped", 0.6) }, parmesan: { raw: K("cheese", 0.6) }, cream_cheese: { raw: G("imp_cream_cheese") }, butter: { raw: G("imp_butter") }, milk: { raw: G("imp_milk") }, cream: { raw: G("imp_half_and_half") }, yogurt: { raw: G("imp_yogurt") }, sour_cream: { raw: G("imp_sour_cream") }, ice_cream: { raw: G("k_food_ice_cream") },
  lettuce: { raw: K("lettuce", 0.8), chop: K("lettuce_slice", 0.7) }, tomato: { raw: K("tomato", 0.45), chop: K("tomato_slices", 0.6) }, onion: { raw: K("onion", 0.45), chop: K("onion_rings", 0.6) }, pickles: { raw: G("imp_cucumbers"), chop: K("onion_rings", 0.5) }, cucumber: { raw: G("imp_cucumbers") }, carrot: { raw: K("carrot", 0.8), chop: K("carrot_pieces", 0.6) }, cabbage: { raw: G("k_food_cabbage"), chop: K("lettuce_chopped", 0.8) }, bell_pepper: { raw: G("imp_bell_peppers"), chop: G("k_food_paprika_slice") }, chili: { raw: G("imp_bell_peppers", 0.6), chop: G("k_food_paprika_slice", 0.6) }, mushroom: { raw: G("k_food_mushroom_half") }, garlic: { raw: G("imp_garlic") }, ginger: { raw: G("imp_garlic") },
  scallion: { raw: G("k_food_celery_stick") }, cilantro: { raw: K("lettuce", 0.5), chop: K("lettuce_chopped", 0.5) }, basil: { raw: K("lettuce", 0.5), chop: K("lettuce_chopped", 0.5) }, bean_sprouts: { raw: K("lettuce_chopped", 0.5) }, spinach: { raw: K("lettuce", 0.7), chop: K("lettuce_chopped", 0.7) }, broccoli: { raw: K("lettuce", 0.6) }, peas: { raw: K("lettuce_chopped", 0.5) }, avocado: { raw: G("imp_avocados") }, lime: { raw: G("imp_limes") }, lemon: { raw: G("imp_lemons"), chop: G("k_food_lemon_half") }, peanuts: { raw: G("imp_nuts") }, oranges: { raw: G("imp_oranges") }, banana: { raw: G("imp_bananas") }, berries: { raw: G("imp_strawberries") }, coconut_milk: { raw: G("imp_milk") },
  ketchup: { raw: G("kay_ketchup", 0.9) }, mustard: { raw: G("kay_mustard", 0.9) }, mayo: { raw: G("imp_mayonnaise") }, hot_sauce: { raw: G("imp_hot_sauce") }, bbq_sauce: { raw: G("imp_hot_sauce") }, salsa: { raw: G("imp_pasta_sauce") }, soy_sauce: { raw: G("imp_soy_sauce") }, fish_sauce: { raw: G("imp_soy_sauce") }, teriyaki_sauce: { raw: G("imp_soy_sauce") }, curry_paste: { raw: G("kay_jar_a_small", 0.5) }, tikka_sauce: { raw: G("imp_pasta_sauce") }, tomato_sauce: { raw: G("imp_pasta_sauce") }, olive_oil: { raw: G("imp_cooking_oil") }, broth: { raw: G("imp_broth"), heat: G("k_food_bowl_broth") }, ramen_broth: { raw: G("imp_broth"), heat: G("k_food_bowl_broth") }, tahini: { raw: G("kay_jar_b_small", 0.5) }, gochujang: { raw: G("kay_jar_a_small", 0.5) }, tartar_sauce: { raw: G("imp_mayonnaise") }, wasabi: { raw: G("kay_jar_c_small", 0.4) },
  maple_syrup: { raw: G("imp_maple_syrup") }, chocolate: { raw: G("imp_candy_bar") }, chocolate_syrup: { raw: G("imp_hot_cocoa") }, sugar: { raw: G("imp_sugar") }, salt: { raw: G("imp_salt") }, black_pepper: { raw: G("imp_black_pepper") },
  coffee_beans: { raw: G("imp_coffee_beans"), heat: G("k_food_cup_coffee") }, tea_leaves: { raw: G("imp_tea_box"), heat: G("k_food_cup_tea") }, soda_syrup: { raw: G("k_food_soda_glass") }, ice: { raw: G("k_food_soda_glass") }, water: { raw: G("imp_water") }, water_bottle: { raw: G("imp_water") }, beer_keg: { raw: G("imp_beer") }, wine: { raw: G("imp_wine_bottle"), pour: G("k_food_glass_wine") }, spirits: { raw: G("imp_spirits"), pour: G("k_food_cocktail") },
};
const SPICE = G("imp_jar_spice"), OTHER = G("kay_jar_d_small", 0.5), HOT = new Set(["grill", "fry", "boil", "saute", "bake", "toast", "steam", "wok", "brew", "micro"]);
//: (``on``: being cooked that way now. What came in a box or a bag is out of it then.)
export function modelOf(R, ing, chain = [], word = null, on = null) {
  const L = LOOKS[ing] || { raw: R.kitchen.ingredients[ing]?.role === "spice" ? SPICE : OTHER }, hot = chain.some((p) => HOT.has(p)) || (HOT.has(on) && /^imp_/.test(L.raw.m));
  return (word === "burnt" && L.burnt) || (hot && L.heat) || (chain.includes("pour") && (L.pour || (R.kitchen.ingredients[ing]?.role === "drink" ? G("k_food_soda_glass") : null))) || (chain.includes("chop") && L.chop) || (chain.some((p) => p === "mix" || p === "blend") ? G("k_food_bowl") : null) || L.raw;
}
//: What a thing cooks in, by what is done to it, and how far above it the food lies (m).
const PAN = { saute: ["kay_pan_a", 2, 0.03], grill: [null, 1, 0.01], wok: ["kay_pan_b", 2.2, 0.03], boil: ["kay_pot_a", 1.5, 0.07], fry: ["kay_pot_b", 1.5, 0.07], steam: ["kay_pot_b", 1.5, 0.07], mix: ["ware_bowl", 1.5, 0.03], blend: ["ware_bowl", 1.5, 0.03], brew: [null, 1, 0], pour: [null, 1, 0] };
//: Where the plates of the chosen order stand, and what lies by (from the right end inwards), on the counter.
const PLATE_X = [0.08, 0.62, 1.16], PLATE_Z = COUNTER.z, BY = Array.from({ length: 6 }, (_, i) => [1.66 + (i % 3) * 0.28, TOP, FRONT + 0.2 - Math.floor(i / 3) * 0.32]);
export const plateAt = (dish) => [PLATE_X[Math.min(dish, 2)], TOP, PLATE_Z];
const VESSEL = { plate: "ware_plate", board: "kay_cuttingboard", bowl: "ware_bowl", cup: null, glass: null, basket: "ware_plate", bag: "ware_plate", wrap: "ware_plate" };
//: How thick a thing is in a pile (m, before BIG); what comes in a bottle, a jar or a pack is not piled: it stands by the plate it went on.
const THICK = { kay_food_ingredient_bun_bottom: 0.055, kay_food_ingredient_bun: 0.12, kay_food_ingredient_burger_cooked: 0.056, kay_food_ingredient_burger_uncooked: 0.056, kay_food_ingredient_burger_trash: 0.056, kay_food_ingredient_cheese_slice: 0.014, kay_food_ingredient_lettuce_slice: 0.02, kay_food_ingredient_tomato_slices: 0.05, kay_food_ingredient_onion_rings: 0.028, k_food_bread: 0.027, k_food_pizza: 0.014, k_food_bacon: 0.008, k_food_meat_cooked: 0.014, k_food_pancakes: 0.03, kay_food_ingredient_cheese_chopped: 0.04, kay_food_ingredient_lettuce_chopped: 0.05, k_food_egg_cooked: 0.01 };
const PACKED = /^(kay_(jar|ketchup|mustard)|imp_(?!(fresh_fish|bagel|avocados|limes|lemons|oranges|bananas|strawberries|garlic|bell_peppers)$))/;
//: One half under all and one on top, when it is in two.
const HALVES = { kay_food_ingredient_bun: ["kay_food_ingredient_bun_bottom", "kay_food_ingredient_bun_top"] };
//: A dish on its plate: what is piled in the order it was put there, a side next to it, and the top half of a bun only when all else is in it.
function onPlate(R, T, dish, list) {
  const D = T.order.dishes[dish], p = plateAt(dish), base = p[1] + (D?.vessel === "bowl" ? 0.07 : 0.025), sides = list.some((t) => t.side), pile = [p[0] - (sides ? 0.045 : 0), p[2]], out = new Map(); let y = base, n = 0, by = 0, cap = null;
  for (const t of list) {
    const show = []; let at = null;
    for (const [i, ing] of t.many.entries()) {
      const L = modelOf(R, ing, t.chain, t.word), turn = (t.id * 57 + i * 80) % 360, size = L.s * BIG, put = (m, x, h, z, s = size) => { at ||= [x, h, z]; show.push(q(m, x, h, z, turn, round(s))); };
      if (PACKED.test(L.m)) { put(L.m, p[0] - 0.235, TOP, p[2] - 0.13 + by * 0.12, size * 0.75); by += 1; continue; }
      if (t.side) { put(L.m, p[0] + 0.115, base - 0.01, p[2] + 0.02 + i * 0.05, size * 0.72); continue; }
      if (!D?.ordered) { const a = n * 1.3, r = list.length > 1 || t.many.length > 1 ? 0.07 : 0; put(L.m, pile[0] + Math.cos(a) * r, base, pile[1] + Math.sin(a) * r); n += 1; continue; }
      const two = HALVES[L.m], m = two ? two[0] : L.m; put(m, pile[0], y, pile[1]); y += (THICK[m] ?? 0.03) * size; if (two) cap = { show, m: two[1], size, turn };
    }
    out.set(t.id, { at: at || [...p], show });
  }
  if (cap && (T.order.steps || []).every((s) => s.dish !== dish || s.side || s.state === "plate")) cap.show.push(q(cap.m, pile[0], y, pile[1], cap.turn, round(cap.size)));
  // (Till then it lies by, at the edge of the plate.)
  else if (cap) cap.show.push(q(cap.m, p[0] + 0.02, TOP, p[2] - 0.26, cap.turn, round(cap.size)));
  return out;
}
export function spotsOf(R, stations, T, stage = stageOf(stations)) {
  let by = 0; const manyOf = (t) => [...new Set(t.ings)].filter((i) => R.kitchen.ingredients[i]?.role !== "spice" || t.ings.length === 1).slice(0, 4), plates = new Map();
  for (const t of T.things) if (t.plate !== undefined && t.ticket === T.order?.id) plates.set(t.plate, [...(plates.get(t.plate) || []), { ...t, many: manyOf(t) }]);
  const laid = new Map([...plates].flatMap(([dish, list]) => [...onPlate(R, T, dish, list.sort((a, b) => a.up - b.up))]));
  const out = T.things.map((t) => {
    const show = [], many = manyOf(t); let at;
    const put = (x, y, z, wide) => many.forEach((ing, i) => { const m = modelOf(R, ing, t.chain, t.word, t.station ? t.proc : null), a = (i / many.length) * 6.283, r = many.length > 1 ? wide : 0; show.push(q(m.m, x + Math.cos(a) * r, y, z + Math.sin(a) * r, (t.id * 57 + i * 80) % 360, round(m.s * BIG))); });
    if (t.station) {
      const S = stage.spots[t.station] || [[0, TOP, FRONT]], s = S[Math.min(t.slot, S.length - 1)], pan = PAN[t.proc]; at = s;
      if (pan?.[0]) show.push(q(pan[0], s[0], s[1], s[2], 0, pan[1])); put(s[0], s[1] + (pan?.[2] || 0), s[2], 0.05);
    } else if (t.plate !== undefined) { const L = laid.get(t.id); if (!L) return null; at = L.at; show.push(...L.show); } else { at = BY[by % BY.length]; by += 1; put(...at, 0.05); }
    return { ...t, at: at.map(round), show };
  });
  return out.filter(Boolean);
}
//: The plates themselves, one for each dish of the chosen order.
export const platesOf = (T) => (T.order?.dishes || []).map((d, i) => { const m = VESSEL[d.vessel] === undefined ? "ware_plate" : VESSEL[d.vessel]; const [x, y, z] = plateAt(i); return m ? q(m, x, y, z, 0, m === "ware_bowl" ? 1.9 : m === "kay_cuttingboard" ? 0.9 : 1.3) : null; }).filter(Boolean);
