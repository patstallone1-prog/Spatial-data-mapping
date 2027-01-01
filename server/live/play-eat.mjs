// Eating and drinking, under `R` with every other thing you do (the owner, 1 January 2027: "roll eating and drinking into
// the R work commands"). What you ordered and is ready comes first, seated or standing; then what is in your bag that is
// eaten as it is. The line on the screen says so (play-robbery.mjs prompt); nothing is asked in a pop-up any more.
//
//   prompt() -> {id: "eat:<item>", word: "Eat the sandwich", item, model, drink, served} | null
//   take(w)  the mouthful: Unreal plays the captured move with the thing in the hand; it does you good as it gets there.
import { effectText } from "./shop-room.mjs";

//: When in the captured move it is at the mouth (tools/moves/INDEX.md: EatStand, DrinkStand, SitEat, SitDrink), and how long before another (ms).
export const MOUTH_MS = { eat: 2250, drink: 1450, sitEat: 1400, sitDrink: 1000 }, AGAIN_MS = 3000;
//: How long after it was bought the line offers what is in your bag, and below which stamina it always does.
export const FRESH_MS = 60_000, TIRED = 60;
const DRINK = /\b(water|coffee|tea|beer|wine|juice|soda|drink|shake|milkshake|latte|cappuccino|cocktail|smoothie|lassi|cocoa)\b/i;
//: Out of a shop, eaten as it is. (Flour, raw meat and a tin are for a kitchen.)
const READY = new Set(["soda", "water", "energy_drink", "snack_bar", "bread", "apple", "protein_shake", "candy_bar", "chips", "ice_cream_bar", "iced_tea", "sports_drink", "bananas", "yogurt", "oranges", "pears", "strawberries", "grapes", "carrots", "crackers", "cookies", "orange_juice", "sparkling_water", "nuts", "popcorn", "pretzels", "juice_box", "milk"]);
//: What is in the hand for it, of the models the game has (KerbsideRuntime/Goods).
const MODEL = {
  coffee: "k_food_cup_coffee", deli_coffee: "k_food_cup_coffee", latte: "k_food_cup_coffee", cappuccino: "k_food_cup_coffee", tea: "k_food_cup_tea", juice: "imp_orange_juice", beer: "imp_beer", cocktail: "k_food_cocktail", glass_of_wine: "k_food_glass_wine",
  milkshake: "k_food_frappe", smoothie: "k_food_frappe", lassi: "k_food_frappe", protein_shake: "k_food_frappe", soda: "k_food_soda", water: "imp_water", energy_drink: "imp_energy_drink", iced_tea: "imp_iced_tea", sports_drink: "imp_sports_drink", orange_juice: "imp_orange_juice", sparkling_water: "imp_sparkling_water", juice_box: "imp_juice_box", milk: "imp_milk",
  pastry: "k_food_croissant", cake: "k_food_cake", pizza_slice: "k_food_pizza", pizza: "k_food_pizza", donut: "k_food_donut", bagel: "imp_bagel", fries: "k_food_fries", burger_fries: "k_food_sandwich", fish_and_chips: "k_food_fries", ice_cream: "k_food_ice_cream", ice_cream_bar: "k_food_popsicle_chocolate", salad: "k_food_salad", soup: "k_food_bowl_soup", banh_mi: "k_food_sub", gyro: "k_food_sub", shawarma: "k_food_sub", burrito: "k_food_sub",
  dumplings: "k_food_dim_sum", sushi_set: "k_food_dim_sum", pancakes: "k_food_pancakes", roast_chicken: "k_food_turkey", wings: "k_food_turkey", dessert: "k_food_pudding", steak_frites: "k_food_fries", cobb_salad: "k_food_salad", greek_salad: "k_food_salad", caprese: "k_food_salad", chicken_salad_vn: "k_food_salad",
  ...Object.fromEntries(["pasta_dish", "fried_rice", "chow_mein", "kung_pao", "pad_thai", "teriyaki", "korean_bbq"].map((i) => [i, "k_food_bowl_soup"])),
  snack_bar: "imp_snack_bar", candy_bar: "imp_candy_bar", chips: "imp_chips", bread: "imp_bread", yogurt: "imp_yogurt", bananas: "imp_bananas", grapes: "imp_grapes", carrots: "imp_carrots", crackers: "imp_crackers", cookies: "imp_cookies", nuts: "imp_nuts_can", popcorn: "imp_popcorn", pretzels: "imp_pretzels",
};
export const isDrink = (id, it) => it.vessel === "cup" || it.kind === "drink" || DRINK.test(it.name);
export const inTheHand = (id, it) => MODEL[id] || (isDrink(id, it) ? "k_food_cup_coffee" : it.vessel === "bowl" ? "k_food_bowl_soup" : "k_food_sandwich");
export const eatable = (id, it) => Boolean(it?.use && it.use.stamina > 0 && !it.wear && (it.kind === "prepared_food" || READY.has(id)));
const plain = (name) => name.toLowerCase().replace(/\s*\(.*?\)\s*/g, " ").trim();

export class LiveEats {
  constructor(play, asks) { Object.assign(this, { play, asks, R: play.R, until: 0, bought: 0 }); }
  word(id, served) { const it = this.R.items[id]; return { id: `eat:${id}`, word: `${isDrink(id, it) ? "Drink" : "Eat"} the ${plain(it.name)}`, item: id, model: inTheHand(id, it), drink: isDrink(id, it), ...(served ? { served: true } : {}) }; }
  //: What was ordered where you are and is ready; else, when you could do with it or have just bought it, the best of your bag.
  prompt({ asked = false } = {}) {
    const P = this.play, now = P.now(); if (now < this.until) return null;
    const m = this.asks.meal(); if (m) return this.word(m.item, true);
    const p = P.self(), have = p?.inventory; if (!have || P.crime.work.busyHands()) return null;
    const tired = p.vitals?.stamina ?? 100; if (!asked && tired > TIRED && !(now - this.bought < FRESH_MS && tired < 100)) return null;
    if (asked && tired >= 100) return null;
    const best = Object.keys(have).filter((i) => have[i] > 0 && eatable(i, this.R.items[i])).sort((a, b) => this.R.items[b].use.stamina - this.R.items[a].use.stamina || a.localeCompare(b))[0];
    return best ? this.word(best) : null;
  }
  chewing() { return this.play.now() < this.until; }
  async take(w) {
    const P = this.play; if (P.now() < this.until) return { ok: false, error: "one mouthful at a time" };
    this.until = P.now() + AGAIN_MS; if (w.served) this.asks.meals.splice(this.asks.meals.findIndex((m) => m.item === w.item), 1);
    this.asks.later(MOUTH_MS[this.asks.seat ? (w.drink ? "sitDrink" : "sitEat") : w.drink ? "drink" : "eat"], () => this.swallow(w.item));
    return { ok: true, eating: w.item };
  }
  async swallow(item) {
    const P = this.play, it = this.R.items[item], r = await P.send("use", { item }); if (P.fresh) await P.fresh(); if (!r.ok) { P.notify(r.error); return r; }
    P.sounds.hear("bite", P.at); const did = Object.entries(r.effect || {}).map(([k, v]) => `${v > 0 ? "+" : ""}${v} ${k}`).join(", ");
    P.notify(`${it.name}: ${did || "good"}.`); return { ok: true, effect: r.effect };
  }
  //: Said once when it is there: what it is and the key.
  served(m) { m.told = true; const w = this.word(m.item, true); this.play.notify(`Your ${plain(this.R.items[m.item].name)} is ready. R to ${w.drink ? "drink" : "eat"} it${this.asks.seat ? "" : `, here or at a table`}. ${effectText(this.R.items[m.item]) || ""}`.trim()); }
}
