// What you are at in the kitchen, for Unreal to show you at it (docs/212): where you stand, which way you face, which captured move
// (tools/moves/INDEX.md, "At a kitchen's worktop") and where its hands come to. Metres as in kitchen-stage.mjs. The moves are the captured
// ones; you are stood so that their hands are over the thing, and what a worktop of another height still lacks is told as ``shift``.
//
//   postOf(stage, things)                 where you are while nothing is pressed: cutting what lies on the board, at the pan that cooks, or at the counter
//   errandOf(stage, was, now, did, n)     what was just pressed: to the stove with it, off it, on to the plate, over the counter; null: nothing to walk for
//
// Each {x, z, face: [x, z], act, shift: [left, ahead, up], hold?: {hand, at}, tool?}; an errand also {n, thing}: shown there as the hand comes down.
// Pure (tests/live_kitchen_cook.test.mjs).
import { readFileSync } from "node:fs";
import { COUNTER, WORKTOP as TOP } from "./kitchen-stage.mjs";

const HANDS = Object.fromEntries(Object.entries(JSON.parse(readFileSync(new URL("./moves.json", import.meta.url))).moves).filter(([, m]) => m.hands).map(([id, m]) => [id, m.hands]));
const round = (v) => Math.round(v * 1000) / 1000;
//: From the wrist to what the hand is over (m), and how high a wrist is over what it works on: with a knife, over a pan, putting down, flat on the worktop.
const PALM = 0.09, OVER = { CookChop: 0.07, CookStir: 0.13, CookPut: 0.08, CookServe: 0.08, CookReady: 0.05 };
//: How far off you stand, and the aisle: no nearer the stoves nor the counter than this (m).
const OFF = { CookChop: 0.44, CookStir: 0.5, CookPut: 0.5, CookServe: 0.44, CookReady: 0.46 }, AISLE = [-0.88, -0.45];
//: Stood over while it cooks; the rest looks after itself.
const MINDED = new Set(["grill", "stove", "fryer", "wok"]), HANDLED = new Set(["saute", "wok"]);

//: Stood so that ``act``'s working hand is over ``at``, looking along ``face``.
function stand(act, at, face, { left = false } = {}) {
  const base = act.replace(/Left$/, ""), H = HANDS[act], both = base === "CookServe" || base === "CookReady", hand = H[left ? "LeftHand" : "RightHand"], [hx, , hz] = both ? [0, 1].map((k) => (k ? "LeftHand" : "RightHand")).map((h) => H[h].mid).reduce((a, b) => a.map((v, k) => (v + b[k]) / 2)) : hand.mid;
  const size = Math.hypot(...face), f = face.map((v) => v / size), side = [f[1], -f[0]], ahead = base === "CookPut" ? hand.far : hz;
  // (Their left is ``side``: the hand is so far to it, and you that much the other way.)
  const x = at[0] - f[0] * OFF[base] - side[0] * hx, z = Math.max(AISLE[0], Math.min(AISLE[1], at[2] - f[1] * OFF[base] - side[1] * hx)), far = (at[0] - x) * f[0] + (at[2] - z) * f[1];
  const low = base === "CookChop" ? hand.low : base === "CookPut" ? hand.mid[1] : both ? (H.LeftHand.mid[1] + H.RightHand.mid[1]) / 2 : hand.mid[1];
  return { x: round(x), z: round(z), face: f.map(round), act, shift: [0, round(Math.max(-0.12, Math.min(0.2, far - PALM - ahead))), round(Math.max(-0.2, Math.min(0.2, at[1] + OVER[base] - low)))] };
}
const FRONT = [0, 1];
//: At a stove you stand on its outer side and look in, or your back would be before the pan; the hand nearer the eye has the handle.
function atStove(act, at) { const right = at[0] > 0, a = act === "CookStir" && !right ? "CookStirLeft" : act; return stand(a, at, [right ? -0.6 : 0.6, -0.8], { left: a === "CookStirLeft" }); }

export function postOf(stage, things) {
  const on = things.filter((t) => t.station), cut = on.find((t) => t.proc === "chop"), hot = on.filter((t) => MINDED.has(t.station) && t.proc !== "chop").at(-1);
  if (cut) return { ...stand("CookChop", cut.at, FRONT), tool: "kay_knife" };
  if (hot) { const p = atStove("CookStir", hot.at); if (HANDLED.has(hot.proc)) p.hold = { hand: hot.at[0] > 0 ? "left" : "right", at: [round(hot.at[0]), round(hot.at[1] + 0.05), round(hot.at[2] + 0.2)] }; return p; }
  return stand("CookReady", [COUNTER.x, TOP, COUNTER.z], FRONT);
}
export function errandOf(stage, was, now, did, n) {
  if (did.did === "serve") return { n, ...stand("CookServe", [COUNTER.x, TOP, COUNTER.z], FRONT) };
  const before = new Map(was.map((t) => [t.id, t])), moved = now.find((t) => { const b = before.get(t.id); return !b || b.station !== t.station || b.slot !== t.slot || b.plate !== t.plate; }); if (!moved) return null;
  // (Cut on the board: you stay at it.)
  if (moved.station && moved.proc === "chop") return null;
  const at = moved.station || moved.plate !== undefined ? moved.at : null, from = before.get(moved.id);
  if (!at) return from?.station && from.proc !== "chop" ? { n, thing: moved.id, ...atStove("CookPut", from.at) } : null;
  return { n, thing: moved.id, ...(at[2] < -0.7 ? atStove("CookPut", at) : stand("CookPut", at, FRONT)) };
}
