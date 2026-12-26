// Who in the street has a bag on their arm (docs/173-shopping-in-unreal.md): someone who has been to a
// shop that sells things to carry, from part way round it till they are home again. It is read off
// the day they already have (fleet.mjs planOf); nobody is added and nobody's day is changed.
import { storesAt } from "../../docs/city/core.mjs";
import { needsBag } from "../../docs/city/bags.mjs";
import { hasKitchen } from "../../docs/city/kitchen.mjs";
import { hash32 } from "../../docs/city/people.mjs";

//: The errands something is brought home from; the rest (a haircut, the bank, the laundry, the school
//: run) are not shopping. One with no name to it is a look round the shops.
const BUYING = new Set(["groceries", "pharmacy", "hardware"]);
//: How far through the visit there is something in it.
const PICKED = 0.4;
//: Drawn in their uniform at all hours (KerbsideLiveCity Uniforms): not out shopping.
const ON_DUTY = new Set(["police", "paramedic", "judge"]);

const sells = new WeakMap();
function sellsGoods(R, place) {
  if (!place?.shops?.length) return false;
  if (!sells.has(place)) sells.set(place, needsBag(R, storesAt(R, place.shops.map((s) => `shop:${s}`)).filter((st) => !hasKitchen(R, st.kind))));
  return sells.get(place);
}

//: How full the bag ``p`` carries at ``t`` is (0..1), or null for none.
export function bagCarried(R, city, p, t) {
  if (ON_DUTY.has(p.role)) return null;
  let fill = null;
  for (const s of city.planOf(p, t).segs) {
    if (s.t0 > t.minute) break;
    if (s.kind === "go") continue;
    if (p.home && s.place === p.home) { fill = null; continue; }
    const a = s.act;
    if (a?.kind !== "errand" || (a.task && !BUYING.has(a.task)) || t.minute < s.t0 + (s.t1 - s.t0) * PICKED) continue;
    if (!sellsGoods(R, city.roster.places.get(s.place))) continue;
    // (A week's groceries fill it; a look round the shops, some of it.)
    const some = 0.2 + (hash32(p.id, `bag:${t.day}`) % 1000) / 2500;
    fill = Math.min(1, (fill || 0) + (a.list ? Math.max(some, Math.min(1, a.list.length / 12)) : some));
  }
  return fill;
}
