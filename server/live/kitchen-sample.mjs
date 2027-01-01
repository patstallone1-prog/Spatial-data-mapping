// A shift got to a given point, for the picture run (the console's "Kerbside.Kitchen <state>", KerbsideKitchen.cpp; never in the game:
// play-kitchen.mjs takes it only with KERBSIDE_SENSES_SHOW). The same rules in a city of its own, which nobody is in and nobody pays.
//
//   sampleLine(R, state, kind)   a KitchenLine stood still at: first, open, chopping, cooking, burning, built, served, end
import { KitchenLine } from "../../docs/city/kitchen-line.mjs";
import { serviceWindow, targetOf } from "../../docs/city/kitchen.mjs";
import { CityWorld } from "../../docs/city/world.mjs";

export const STATES = ["first", "open", "chopping", "cooking", "burning", "built", "served", "end"];
const T0 = Date.UTC(2027, 0, 4, 20, 30);
export async function sampleLine(R, state = "open", kind = "american") {
  const w = new CityWorld(R, { now: T0, seed: "sample" }), place = { id: `sample-${kind}`, x: 0, z: 0, name: "Sample", keys: [`shop:${kind}`], area: 140 }, me = { x: 0, z: 0 }; w.authoritativeJobs = true; const real0 = w.clock.real(w.now); let ms = 0;
  w.submit("me", "join", { name: "Sample", at: me }); const now = () => real0 + ms, tick = () => { w.now = w.clock.after(w.clock.game(real0), ms); }, send = async (c, a) => { tick(); return w.submit("me", c, { ...a, at: me }); }, wait = async (s) => { ms += s * 1000; tick(); };
  await send("start_work", { place, role: w.gameAt(place).role }); const line = new KitchenLine({ R, place, send, now, real: (q) => w.clock.real(q) }); await line.open();
  const K = w.kitchens.get(place.id), L = K.lines.me, sold = R.stores.kinds[kind].items.filter((d) => R.kitchen.recipes[d]), order = (who, ids, ago) => { const lines = ids.map((d) => ({ dish: d, mods: [] })); for (const l of lines) for (const c of targetOf(R, l, K.menu).build) K.pantry[c.ing] = Math.max(K.pantry[c.ing] || 0, 50); const t = { id: `t:${who}`, at: w.now, who, generosity: 1, lines, ...serviceWindow(R, kind, lines, K.menu, "Takeout") }; t.due = w.clock.after(w.now, (t.real_s - ago) * 1000); return t; };
  const plates = sold.filter((d) => R.kitchen.recipes[d].vessel !== "cup"), mains = plates.length ? plates : sold, pick = (i) => mains[i % mains.length];
  L.tickets = [order("Ann Poe", sold.includes("burger_fries") ? ["burger_fries"] : [pick(0)], 20), order("Leo Diaz", [pick(1)], 70), order("Mia Chen", [pick(2), sold.find((d) => R.kitchen.recipes[d].vessel === "cup") || pick(3)], 4)]; L.next_at = w.now + 1e12; line.gone = new Set(); await line.refresh(); line.choose("t:Ann Poe");
  const t = line.ticket("t:Ann Poe"), S = line.stepsOf(t), hot = (s) => ["cooking", "done", "burning"].includes(line.step(t, s).state);
  const go = async (until, late = 1) => { for (let i = 0; i < 900; i += 1) { if (until()) return; let all = true; for (const s of S) { const q = line.step(t, s); if (q.state === "plate") continue; all = false; if (hot(s) && line.ratio(line.partOf(t.id, s.n)) < late) continue; await line.press(s.n, t.id); await wait(0.15); if (until()) return; } if (all) return; await wait(0.25); } };
  if (state === "chopping") { const on = () => line.parts.some((q) => q.on?.proc === "chop"); await go(on, 99); if (!on()) { const s = S.find((q) => q.def.chain[0] === "chop"); if (s) await line.press(s.n, t.id); } }
  if (state === "cooking" || state === "burning") { const on = () => line.parts.filter((q) => q.on && q.on.proc !== "chop"); await go(() => on().length >= Math.min(2, S.filter((s) => s.def.chain.some((p) => p !== "chop")).length), 99); for (let i = 0; i < 400 && !on().some((q) => line.ratio(q) > (state === "burning" ? 1.4 : 0.6)); i += 1) await wait(0.25); }
  if (state === "built" || state === "served") await go(() => false);
  if (state === "served") await line.serve(t.id);
  return line;
}
