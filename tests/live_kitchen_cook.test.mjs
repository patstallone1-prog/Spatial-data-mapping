// Where the cook stands and what the hands do (server/live/kitchen-cook.mjs), in every kind of kitchen, at every place a thing can lie.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { errandOf, postOf } from "../server/live/kitchen-cook.mjs";
import { COUNTER, stageOf, WORKTOP } from "../server/live/kitchen-stage.mjs";

const R = JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url))), MOVES = JSON.parse(readFileSync(new URL("../server/live/moves.json", import.meta.url))).moves;
//: Where the wrist comes to: as captured, and what is added.
const wrist = (p, hand, k = "mid") => { const [l, u, a] = MOVES[p.act].hands[hand].mid, [fx, fz] = p.face, ahead = (k === "far" ? MOVES[p.act].hands[hand].far : a) + p.shift[1]; return [p.x + fx * ahead + fz * l, u + p.shift[2], p.z + fz * ahead - fx * l]; };
const fits = (p, what) => { assert.ok(MOVES[p.act]?.group === "cook", `${what}: ${p.act} is a captured move`); assert.ok(p.z >= -0.9 && p.z <= -0.44, `${what}: between the rows, ${p.z}`); assert.ok(Math.abs(Math.hypot(...p.face) - 1) < 0.01); };

test("at every pan, pot and board: between the rows, turned to it, the hand over it", () => {
  let far = 0;
  for (const [kind, stations] of Object.entries(R.kitchen.kitchens)) { const S = stageOf(stations);
    for (const s of stations) for (const [slot, at] of S.spots[s].entries()) {
      const proc = R.kitchen.stations[s].does[0], t = { id: 1, station: s, slot, proc, at }, p = postOf(S, [t]), what = `${kind} ${s} ${slot}`; fits(p, what);
      if (["board", "grill", "stove", "fryer", "wok"].includes(s)) {
        const hand = p.act === "CookStirLeft" ? "LeftHand" : "RightHand", w = wrist(p, hand), d = Math.hypot(w[0] - at[0], w[2] - at[2]); far = Math.max(far, d); assert.ok(d < (at[2] < -1.6 ? 0.42 : 0.3), `${what}: the hand is ${d.toFixed(2)} m off`); assert.ok(w[1] > at[1] + 0.02 && w[1] < at[1] + 0.25, `${what}: ${w[1].toFixed(2)} high`);
        assert.ok((at[0] - p.x) * p.face[0] + (at[2] - p.z) * p.face[1] > 0.3, `${what}: faced`);
      } else assert.equal(p.act, "CookReady");
      if (s === "board") { assert.equal(p.act, "CookChop"); assert.equal(p.tool, "kay_knife"); assert.deepEqual(p.face, [0, 1]); }
      const e = errandOf(S, [], [t], { did: "start", proc }, 7); if (s === "board") assert.equal(e, null); else { fits(e, what); assert.equal(e.n, 7); assert.equal(e.thing, 1); }
    } }
});
test("the pan's handle is held by the other hand, and your back is not before the pan", () => {
  const S = stageOf(R.kitchen.kitchens.american), at = S.spots.stove, of = (a) => postOf(S, [{ id: 1, station: "stove", slot: 0, proc: "saute", at: a }]);
  for (const a of at) { const p = of(a), right = a[0] > 0; assert.equal(p.act, right ? "CookStir" : "CookStirLeft"); assert.equal(p.hold.hand, right ? "left" : "right"); assert.ok(right ? p.x > a[0] : p.x < a[0], "on the outer side"); assert.ok(p.hold.at[2] > a[2]); }
  assert.equal(postOf(S, [{ id: 1, station: "oven", slot: 0, proc: "bake", at: S.spots.oven[0] }]).act, "CookReady", "what bakes looks after itself"); assert.equal(postOf(S, []).act, "CookReady");
});
test("put on the plate, served; nothing to walk for, no errand", () => {
  const S = stageOf(R.kitchen.kitchens.american), pan = { id: 3, station: "stove", slot: 0, proc: "saute", at: S.spots.stove[0] }, plate = { id: 3, plate: 0, up: 1, at: [COUNTER.x, WORKTOP, COUNTER.z] };
  const e = errandOf(S, [pan], [plate], { did: "plate" }, 2); assert.equal(e.act, "CookPut"); assert.deepEqual(e.face, [0, 1]); const w = wrist(e, "RightHand", "far"); assert.ok(Math.hypot(w[0] - plate.at[0], w[2] - plate.at[2]) < 0.15, w.join());
  const off = errandOf(S, [pan], [{ id: 3, by: true, at: [1.6, 0.9, 0.3] }], { did: "off", proc: "saute" }, 3); assert.equal(off.act, "CookPut"); assert.ok(off.face[1] < 0, "to the stove");
  assert.equal(errandOf(S, [plate], [], { did: "serve" }, 4).act, "CookServe"); assert.equal(errandOf(S, [pan], [pan], { did: "chop" }, 5), null);
});
