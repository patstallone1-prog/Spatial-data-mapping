// The kitchen stood up in Unreal (server/live/kitchen-stage.mjs): every kind of place, every ingredient, and only models there are.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { loadRules } from "../docs/city/core.mjs";
import { sampleLine, STATES } from "../server/live/kitchen-sample.mjs";
import { modelOf, platesOf, spotsOf, stageOf } from "../server/live/kitchen-stage.mjs";

const R = JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url))), root = new URL("..", import.meta.url), SETUP = readFileSync(new URL("../tools/unreal/kitchen_setup.py", import.meta.url), "utf8");
const KAY = new Set(execFileSync("git", ["ls-tree", "--name-only", "HEAD", "docs/interior-assets/business-lowpoly/"], { cwd: root, encoding: "utf8" }).split("\n").map((f) => f.split("/").pop().replace(/\.glb$/, "").replaceAll("-", "_")));
//: There is such a model, and the import brings it in.
const there = (m) => { if (m === "kay_wall") assert.ok(existsSync(new URL("unreal/assets/kitchen/wall.glb", root))); else if (m.startsWith("kay_")) { assert.ok(KAY.has(m), m); assert.ok(SETUP.includes(`"${m}"`), `${m} is imported`); } else assert.ok(existsSync(new URL(`docs/city/models/objects/${m.replaceAll("_", "-")}.glb`, root)), m); };

test("every kind of place: each of its stations stands there with room for all it holds, in sight, none in another", () => {
  for (const [kind, stations] of Object.entries(R.kitchen.kitchens)) {
    const S = stageOf(stations); for (const q of S.set) { there(q.m); assert.ok([q.x, q.y, q.z, q.yaw, ...q.s].every(Number.isFinite)); }
    const all = []; for (const s of stations) { const at = S.spots[s], r = R.kitchen.stations[s]; assert.ok(at?.length >= (r.batch ? 2 : r.slots), `${kind} ${s}: ${at?.length} places for ${r.slots}`); for (const p of at) { assert.ok(Math.abs(p[0]) < 3.2, `${kind} ${s} at ${p[0]}`); all.push([s, p]); } }
    for (const [a, p] of all) for (const [b, o] of all) if (a !== b) assert.ok(Math.hypot(p[0] - o[0], p[2] - o[2]) > 0.12, `${kind}: ${a} in ${b}`);
  }
});
test("every ingredient has its own model, raw, cut, cooked or burnt; food is told from food", () => {
  const spice = (i) => R.kitchen.ingredients[i].role === "spice";
  for (const i of Object.keys(R.kitchen.ingredients)) { for (const [chain, word] of [[[]], [["chop"]], [["grill"]], [["chop", "fry"]], [["pour"]], [["mix"]], [["grill"], "burnt"]]) there(modelOf(R, i, chain, word).m); if (!spice(i)) assert.notEqual(modelOf(R, i).m, "kay_jar_d_small", i); }
  assert.notEqual(modelOf(R, "beef_patty").m, modelOf(R, "beef_patty", ["grill"]).m); assert.notEqual(modelOf(R, "beef_patty", ["grill"]).m, modelOf(R, "beef_patty", ["grill"], "burnt").m);
  assert.equal(modelOf(R, "egg", [], null, "saute").m, "k_food_egg_cooked", "no box in the pan");
});
test("what is stacked lies on what is under it; the plates of another order are not shown", () => {
  const st = R.kitchen.kitchens.american, T = { order: { id: "a", dishes: [{ vessel: "plate", ordered: true }] }, things: [{ id: 1, ticket: "a", ings: ["bun"], chain: [], plate: 0, up: 1 }, { id: 2, ticket: "a", ings: ["cheese"], chain: [], plate: 0, up: 2 }, { id: 3, ticket: "b", ings: ["bun"], chain: [], plate: 0, up: 3 }, { id: 4, ings: ["potato"], chain: ["chop"], station: "fryer", slot: 1, proc: "fry" }] };
  const out = spotsOf(R, st, T); assert.deepEqual(out.map((t) => t.id), [1, 2, 4]); assert.ok(out[1].show[0].y > out[0].show[0].y); assert.equal(out[2].show[0].m, "kay_pot_b"); assert.equal(platesOf(T).length, 1); for (const t of out) for (const q of t.show) there(q.m);
});
test("a burger and fries: bun, patty and the rest, the top half last and only when all is in; the fries beside it", async () => {
  const L = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url)))), st = R.kitchen.kitchens.american, line = await sampleLine(L, "built", "american"), T = line.told(); assert.equal(T.order.dishes[0].id, "burger_fries");
  const lie = (told) => spotsOf(L, st, told).filter((t) => t.plate === 0), all = lie(T).flatMap((t) => t.show.map((q) => ({ ...q, side: t.side }))), of = (m) => all.find((q) => q.m === m), plate = platesOf(T)[0];
  const top = of("kay_food_ingredient_bun_top"), under = of("kay_food_ingredient_bun_bottom"), patty = of("kay_food_ingredient_burger_cooked"), fries = of("k_food_fries"), near = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  assert.ok(!of("kay_food_ingredient_bun"), "no whole bun"); assert.ok(under.y < patty.y && patty.y < top.y); assert.ok(all.filter((q) => near(q, top) < 0.02).every((q) => q === top || q.y < top.y), "nothing over the top half");
  assert.ok(near(fries, top) > 0.13 && near(fries, plate) < 0.18 && fries.y < patty.y, "the fries lie on the plate by the burger"); assert.ok(near(of("kay_ketchup"), plate) > 0.2, "no bottle on the plate");
  const open = { ...T, order: { ...T.order, steps: T.order.steps.map((s) => (s.n === 2 ? { ...s, state: "cooking" } : s)) } }, cap = lie(open).flatMap((t) => t.show).find((q) => q.m === "kay_food_ingredient_bun_top"); assert.ok(near(cap, under) > 0.15, "the top half waits beside");
  const noFries = { ...T, order: { ...T.order, steps: T.order.steps.map((s) => (s.side ? { ...s, state: "cooking" } : s)) } }; assert.ok(near(lie(noFries).flatMap((t) => t.show).find((q) => q.m === "kay_food_ingredient_bun_top"), under) < 0.02, "a side is not waited for");
});
test("the room is closed: a panel on every side, the counters and stoves side by side with no gap", () => {
  const WIDE = { kay_stove_multi: 0.4371, kay_stove_single: 0.4371, kay_oven: 0.4259, kay_kitchencounter_straight_a_backsplash: 0.5877, kay_kitchencounter_sink_backsplash: 0.5877, kay_fridge_a: 0.76 };
  for (const [kind, stations] of Object.entries(R.kitchen.kitchens)) {
    const { set, eye } = stageOf(stations), row = set.filter((o) => WIDE[o.m] && o.z === -1.5 && o.y === 0).sort((a, b) => a.x - b.x); let to = null;
    for (const o of row) { const half = WIDE[o.m] * o.s[0]; if (to !== null) assert.ok(o.x - half - to < 0.03, `${kind}: a gap of ${(o.x - half - to).toFixed(3)} m left of ${o.m} at ${o.x}`); to = o.x + half; }
    const P = set.filter((o) => o.m === "kay_wall"), some = (f) => assert.ok(P.some(f), `${kind}: open`); some((o) => o.tilt === 180 && o.y > eye.at[1]); some((o) => !o.tilt && o.y === 0); some((o) => o.yaw === 180 && o.z > eye.at[2]); some((o) => o.yaw === 90); some((o) => o.yaw === -90);
    const back = P.filter((o) => o.tilt === 90 && o.yaw === 0); assert.ok(Math.abs(back.reduce((a, o) => a + 4 * o.s[0] * o.s[2], 0) - 9.6 * 3) < 0.01, "the wall behind is whole");
  }
});
test("the picture run's states are what they are called, in every kind of kitchen", async () => {
  const L = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url))));
  for (const kind of Object.keys(R.kitchen.kitchens)) for (const state of STATES) {
    const line = await sampleLine(L, state, kind), T = line.told(), is = T.order?.steps.map((s) => s.state) || []; assert.ok(T.tickets.length >= 1, `${kind} ${state}`);
    if (state === "built") assert.ok(T.order.all, `${kind} ${is}`); if (state === "served") assert.ok(T.result?.score > 80, `${kind} ${JSON.stringify(T.result)}`);
    if (kind === "american" && state === "chopping") assert.ok(is.includes("chop"), is.join()); if (kind === "american" && state === "cooking") assert.ok(is.includes("cooking"), is.join()); if (kind === "american" && state === "burning") assert.ok(is.includes("burning") || is.includes("burnt"), is.join());
  }
});
test("Unreal calls a thing done, too long and burnt where the rules do", () => {
  const h = readFileSync(new URL("../unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Public/KerbsideKitchen.h", import.meta.url), "utf8"), D = R.kitchen.doneness, n = h.match(/Done\(float K\) \{ return K < ([\d.]+)f \? 0 : K <= ([\d.]+)f \? 1 : K < ([\d.]+)f/).slice(1).map(Number);
  assert.deepEqual(n, [...D.right, D.burnt_above]);
});
