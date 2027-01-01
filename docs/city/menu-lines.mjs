// What a menu says of a dish, and under which heading it stands: the page's menus (view.mjs windowSpec) and the one at the
// counter in Unreal (server/live/shop-menu.mjs). Pure: ``R`` the rules, ``rec`` kitchen.mjs recipeOf.
import { aisleMap } from "./aisles.mjs";

//: A dish's line where the menu has none: what it is made of ("beef patty, lettuce, tomato and pickles on a toasted bun, with fries").
export function dishLine(R, rec) {
  if (!rec?.build?.length) return null;
  const I = R.kitchen.ingredients, nm = (c) => (I[c.ing]?.name || c.ing).toLowerCase();
  const main = rec.build.filter((c) => !c.side && !["salt", "water", "ice"].includes(c.ing)), side = rec.build.filter((c) => c.side && c.ing !== "salt");
  const names = [...new Set(main.map(nm))];
  const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0] || "";
  // (Potatoes fried on the side are fries.)
  const sides = [...new Set(side.map((c) => (c.ing === "potato" && /fry/.test(c.p) ? "fries" : nm(c))))];
  return `${list.charAt(0).toUpperCase()}${list.slice(1)}${sides.length ? `, with ${sides.join(" and ")}` : ""}`;
}
export function dishSection(R, id, rec) {
  const it = R.items[id];
  if (!rec) return it?.kind === "drink" ? "Drinks" : "Other";
  if (rec.vessel === "cup" || rec.vessel === "glass") return /beer|wine/.test(id) ? "Beer and wine" : "Drinks";
  const I = R.kitchen.ingredients, tags = rec.build.flatMap((c) => I[c.ing]?.tags || []);
  if (tags.filter((t) => t === "dessert").length * 2 >= rec.build.length) return "Desserts";
  return (it?.price || 0) < R.money(8) ? "Sides" : "Mains";
}
//: The sections of a menu in the order a menu runs.
const SECTION_ORDER = ["Specials", "Starters", "Small plates", "Salads", "Soups", "Mains", "Entrees", "Sandwiches", "Burgers", "Pizza", "Pasta", "Bowls", "Sides", "Desserts", "Coffee", "Tea", "Drinks", "Beer", "Wine"];
export const orderOf = (s) => { const i = SECTION_ORDER.findIndex((x) => x.toLowerCase() === String(s).toLowerCase()); return i < 0 ? 50 : i; };

//: The aisle something stands in, as a heading ("Meat and fish"), or null.
const AISLE_WORDS = { meat_seafood: "Meat and fish", personal_care: "Personal care", checkout: "At the till" }, MAPS = new WeakMap();
export function aisleName(R, id) {
  if (!MAPS.has(R)) MAPS.set(R, aisleMap(R).aisleOf); const a = MAPS.get(R)[id];
  return a ? AISLE_WORDS[a] || a.charAt(0).toUpperCase() + a.slice(1) : null;
}
