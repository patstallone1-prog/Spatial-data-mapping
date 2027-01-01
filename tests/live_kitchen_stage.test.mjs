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
const there = (m) => { if (m.startsWith("kay_")) { assert.ok(KAY.has(m), m); assert.ok(SETUP.includes(`"${m}"`), `${m} is imported`); } else assert.ok(existsSync(new URL(`docs/city/models/objects/${m.replaceAll("_", "-")}.glb`, root)), m); };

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
test("the picture run's states are what they are called, in every kind of kitchen", async () => {
  const L = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url))));
  for (const kind of Object.keys(R.kitchen.kitchens)) for (const state of STATES) {
    const line = await sampleLine(L, state, kind), T = line.told(), is = T.order?.steps.map((s) => s.state) || []; assert.ok(T.tickets.length >= 1, `${kind} ${state}`);
    if (state === "built") assert.ok(T.order.all, `${kind} ${is}`); if (state === "served") assert.ok(T.result?.score > 80, `${kind} ${JSON.stringify(T.result)}`);
    if (kind === "american" && state === "cooking") assert.ok(is.includes("cooking"), is.join()); if (kind === "american" && state === "burning") assert.ok(is.includes("burning") || is.includes("burnt"), is.join());
  }
});
test("Unreal calls a thing done, too long and burnt where the rules do", () => {
  const h = readFileSync(new URL("../unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Public/KerbsideKitchen.h", import.meta.url), "utf8"), D = R.kitchen.doneness, n = h.match(/Done\(float K\) \{ return K < ([\d.]+)f \? 0 : K <= ([\d.]+)f \? 1 : K < ([\d.]+)f/).slice(1).map(Number);
  assert.deepEqual(n, [...D.right, D.burnt_above]);
});
