// Who each person is in a fight (docs/199-fight.md): how strong they are, how readily they come back at whoever hit
// them, how often they block or slip a blow, how many they stand before they have had enough, and how many they
// throw. Off their sex, height, age and temperament (temperament.mjs) and a build of their own from their id: the
// same person every time. The large and the rough come at you more; nobody under CHILD strikes or is struck.
//
// It was the same for everyone: a blow was weighed as if each of them were as strong as the next, so a big man was as
// likely to run as anyone, and children were the likeliest of all to hit back (30 December 2026).
import { hash32 } from "./people.mjs";
import { temperamentOf } from "./temperament.mjs";

const unit = (...k) => (hash32(...k) % 10007) / 10006, clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const CHILD = 16;
const female = (p) => /^(f|w)/i.test(p?.sex || "");

export function fighterOf(p) {
  if (!p) return { strength: 50, large: 0, rough: 0.5, child: false, forward: 0, block: 0.12, dodge: 0.1, stands: 3, throws: 2 };
  if (p._fighter) return p._fighter;
  const t = temperamentOf({ id: p.id, age: p.age, base: { role: p.base?.role ?? p.role } }), age = p.age ?? 35, tall = p.height ?? (female(p) ? 1.63 : 1.76), build = unit(p.id, "build");
  const old = clamp((age - 55) / 25), child = age < CHILD;
  const strength = Math.round(clamp((female(p) ? 40 : 54) + (tall - (female(p) ? 1.63 : 1.76)) * 110 + (build - 0.5) * 44 - old * 30 - (age < 20 ? 6 : 0) - (child ? 25 : 0), 5, 96));
  // Large: the share of the way from a middling man to the biggest there is about.
  const large = clamp((strength - 54) / 26), rough = clamp(0.62 * t.temper + 0.38 * (1 - t.patience)), light = clamp((62 - strength) / 40);
  const out = {
    strength, large, rough, child,
    //: Added to the wish to fight (hit-reaction.mjs instinct): the large and rough above it, the old and the slight below.
    forward: child ? -9 : +(0.13 * large + 0.32 * (rough - 0.45) + (strength - 50) / 400 - 0.3 * old).toFixed(3),
    block: child ? 0 : +clamp(0.05 + 0.17 * unit(p.id, "ring") + 0.1 * large + 0.06 * rough - 0.08 * old, 0.02, 0.4).toFixed(3),
    dodge: child ? 0 : +clamp(0.04 + 0.16 * unit(p.id, "quick") + 0.08 * light - 0.12 * old, 0.01, 0.3).toFixed(3),
    stands: Math.round(1 + strength / 32 + 2 * t.nerve), throws: Math.round(1 + 2.2 * rough + 1.6 * large),
  };
  try { Object.defineProperty(p, "_fighter", { value: out, enumerable: false, configurable: true }); } catch { /* a frozen record */ }
  return out;
}

//: Somebody who comes back at you: with a shove (the milder, and mostly the first time), or with the fists.
export function comesBackWith(f, blows, seed) { return blows <= 1 && unit(seed, "shove") < 0.55 - 0.45 * f.rough - 0.15 * f.large ? "push" : "fight"; }

//: What a friend of theirs does who sees it: steps in, or not.
export function friendStepsIn(f, seed) { return !f.child && unit(seed, "friend") < 0.18 + 0.45 * f.large + 0.35 * (f.rough - 0.3); }
