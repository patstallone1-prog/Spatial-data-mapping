// The phone's Health (docs/221-abilities.md): Condition, how you are just now and what helps; and Abilities, three figures
// with an axis for each attribute and skill, each of which opens to what it is, what it gives you and what raises it.
//
// A ``figure`` is a row any page can have: {figure: {axes: [{id, name, value, on}], most, unit}, text, sub, tint}. Unreal draws it as
// rings, axes from the middle, a dot on each and the dots joined (KerbsidePolygon.h); each axis with an ``id`` is pressed by its name or
// its dot. A ``bar`` (0 to 1) on a row is drawn under its words.
import { INJURY, injuryCap, mendingInjuries } from "../../docs/city/injury.mjs";
import { ableOf, breathMost, effectsOf, isSkill, nextUnlock } from "../../docs/city/abilities.mjs";
import { ICON } from "./able.mjs";
import { cap, link, pic, plural } from "./phone-parts.mjs";

const GROUPS = [["attributes", "Attributes", "Your body. Slow to build."], ["physical", "Physical skills", "What you have learned to do with it."], ["practical", "Practical skills", "What you have learned for work and dealing."]];
export const GROUP_TINT = { attributes: "#0f9d76", physical: "#1f8fe5", practical: "#e8590c" };
const groupOf = (R, k) => GROUPS.find(([g]) => R.abilities.axes[g].includes(k));
const nameOf = (R, k) => (R.abilities.skills[k] || R.abilities.attributes[k]).name;
//: What an effect is called where its number is shown.
const SAYS = {
  run_pace: "Pace on foot", sprint_pace: "Sprint", start_pace: "Getting going", turn: "Turning round", sprint_breath: "Stamina a sprint costs", breath_back: "Stamina coming back", day_energy: "Energy a day costs",
  jump: "Height of a jump", jump_keeps: "Pace kept in a jump", climb_pace: "Climbing", climb_breath: "Stamina a climb costs", swim_pace: "Swimming", dive_pace: "Under water", swim_breath: "Stamina the water costs",
  bike_pace: "Riding", bike_turn: "Bends on a bicycle", bike_brake: "Brakes of a bicycle", bike_breath: "Stamina a ride costs", ball_shoot: "Your shot", ball_handle: "Dribbling and passing", ball_pace: "Pace on the court", ball_jump: "Jump on the court",
  drive_brake: "Braking", drive_turn: "Steering", plate: "Mistakes you save", work_time: "Time a task takes", work_pay: "Pay for repairs", tips: "Tips", haggle: "What buyers offer", pick_ease: "What a lock forgives", pick_time: "Time at a lock", steady: "What a blow costs you",
};
const percent = (v) => (Math.abs(v) < 0.5 ? "+0%" : `${v > 0 ? "+" : "−"}${Math.round(Math.abs(v))}%`);
//: An effect at ``v``, by how it began: "+4%"; what is a share of its own, "78%".
export function effectSaid(R, key, v) { const [from] = R.abilities.effects[key].at; return key === "jump_keeps" ? `${Math.round(v * 100)}%` : percent(from === 0 ? v * 100 : (v / from - 1) * 100); }

export function figureOf(R, levels, group, on = null) {
  return { most: 100, axes: R.abilities.axes[group].map((k) => ({ id: link("health", { axis: k }), name: nameOf(R, k), value: Math.floor(levels[k] + 1e-9), ...(k === on ? { on: true } : {}) })) };
}
//: How long something will take, in the game's own hours: "about 5 hours", "about 3 days".
export const inHours = (h) => (h < 1 ? "within the hour" : h < 36 ? `in about ${plural(Math.round(h), "hour")}` : `in about ${plural(Math.round(h / 24), "day")}`);
const SEVERITY = ["", "slight", "moderate", "bad", "severe", "grave"];

export function healthPage(s, o) {
  const p = o.player, chips = [{ id: link("health"), word: "Condition", on: !s.part && !s.axis }, { id: link("health", { part: "able" }), word: "Abilities", on: Boolean(s.part || s.axis) }];
  if (!p?.vitals) return { title: "Health", rows: [{ text: "Not known yet" }] };
  const A = ableOf(o.R, p, o.now);
  return s.axis && groupOf(o.R, s.axis) ? axisPage(s.axis, o, A) : s.part === "able" ? { title: "Health", chips, rows: abilityRows(o, A) } : { title: "Health", chips, ...condition(o, A) };
}

function condition(o, { levels, form }) {
  const { R, player: p, now } = o, v = p.vitals, hurt = mendingInjuries(p.injuries, now), most = Math.round(injuryCap(p.injuries, now)), energy = Math.round(v.stamina), B = R.abilities.breath, top = Math.round(breathMost(R, v.stamina)), breath = Math.min(top, Math.round(o.play?.able?.tired()?.stamina ?? top));
  const tone = (x) => (x < 25 ? "bad" : ""), bar = (icon, text, x, sub) => ({ ...pic(icon), text, value: `${x} of 100`, tone: tone(x), bar: x / 100, sub });
  const word = v.health < 25 ? "Badly hurt" : hurt.some((j) => j.severity >= 3) ? "Injured" : energy < R.vitals.stamina.low ? "Exhausted" : hurt.length ? "A little hurt" : energy < B.full ? "Tired" : v.health < 70 ? "On the mend" : "In good shape";
  const rows = [
    bar("health", "Health", Math.round(v.health), most < 100 ? `Up to ${most} until your injuries have mended` : v.health < 99.5 ? "Comes back by itself, five times as fast while you rest" : "Nothing wrong with you"),
    bar("breath", "Stamina", breath, top < 100 ? `Up to ${top} while your energy is low` : "For sprinting, climbing and swimming. Back in under a minute"),
    bar("energy", "Energy", energy, energy < R.vitals.stamina.low ? "Too low to sprint. Eat, drink or sleep" : energy < B.full ? "Low: you tire sooner. Eat, drink or sleep" : "From food, drink and sleep"),
    { head: true, text: "Injuries" },
  ];
  for (const j of hurt.sort((a, b) => b.severity - a.severity).slice(0, 6)) { const sev = Math.max(1, Math.min(5, Math.round(j.severity || 1))); rows.push({ ...pic("hurt"), text: cap(String(j.type || "injury").replace(/_/g, " ")), sub: `Mended ${inHours(INJURY.mend_h[sev] - (now - (j.at || 0)) / 3_600_000)}`, value: cap(SEVERITY[sev]), ...(sev >= 3 ? { tone: "bad" } : {}) }); }
  if (!hurt.length) rows.push({ ...pic("tick"), text: "None" });
  const less = (x) => Math.round(x * 100), off = Math.round((1 - form.form) * 100);
  rows.push({ head: true, text: "What it costs you" }, { ...pic("walk"), text: off ? `You do ${off}% less well` : "Nothing: you are at your best", sub: off ? `${[less(form.hurt) ? `Injuries ${less(form.hurt)}%` : "", less(form.tired) ? `tiredness ${less(form.tired)}%` : ""].filter(Boolean).join(", ")}. What you have learned stays` : "Injuries and low energy slow you down. What you have learned stays" });
  const help = [];
  if (energy < 95) help.push({ id: link("tired"), ...pic("food"), text: "Eat or drink something", sub: "Gives energy" });
  if (energy < 95 || v.health < most) help.push(o.resting ? { id: "rest", ...pic("rest"), text: "Lie down", sub: "You are at home. Walk on to get up" } : o.home ? { id: "to|home", ...pic("home"), text: "Go home and rest", sub: "Gives energy, and health sooner" } : { id: link("shop", { cat: "homes" }), ...pic("home"), text: "Find a home", sub: "Your own bed gives energy, and health sooner" });
  if (v.health < 99.5 || hurt.length) help.push({ id: link("shop", { cat: "health" }), ...pic("health"), text: "Medicine", sub: "Gives health, up to what injuries leave you" }, { id: link("shop", { cat: "services" }), ...pic("services"), text: "See a doctor", sub: "Under Services in the Shop" });
  rows.push({ head: true, text: "What helps" }, ...(help.length ? help : [{ ...pic("tick"), text: "You need nothing just now" }]));
  return { card: { small: "How you are", big: word, sub: hurt.length ? plural(hurt.length, "injury", "injuries") + " mending" : energy < B.full ? "Short of energy" : "Nothing holds you back", icon: "health" }, rows };
}

function abilityRows(o, { levels }) {
  const a = o.player.abilities, rows = [], L = a?.lesson && o.now < a.lesson.until ? a.lesson : null;
  for (const [g, name, sub] of GROUPS) rows.push({ figure: figureOf(o.R, levels, g), text: name, sub, tint: GROUP_TINT[g] });
  rows.push(L ? { ...pic("strength"), text: `You learn faster ${L.group === "physical" ? "with your body" : ""}`.trim(), sub: `${cap(L.by || "a lesson")}: ${percent((L.times - 1) * 100)}, for ${inHours((L.until - o.now) / 3_600_000).replace(/^in /, "")} more` } : { id: link("shop", { cat: "services" }), ...pic("strength"), text: "Learn faster", sub: "A day at the gym or a coach, under Services" });
  rows.push({ note: true, text: "You get better by doing. Harder things and new places teach more." });
  return rows;
}

function axisPage(k, o, { levels, can }) {
  const { R } = o, A = R.abilities, skill = isSkill(R, k), S = A.skills[k] || A.attributes[k], [g, group] = groupOf(R, k), list = A.axes[g], at = list.indexOf(k), fx = effectsOf(R, levels), best = effectsOf(R, Object.fromEntries(Object.keys(levels).map((q) => [q, 100]))), value = Math.floor(levels[k] + 1e-9), tint = GROUP_TINT[g], rows = [];
  rows.push({ figure: figureOf(R, levels, g, k), text: "", tint }, { head: true, text: "What it gives you" }, { text: S.does });
  if (can.full_leap) fx.jump_keeps = 1;
  for (const [e, E] of Object.entries(A.effects)) if (E.of[k]) { const more = Object.keys(E.of).filter((q) => q !== k).map((q) => nameOf(R, q)); rows.push({ text: SAYS[e] || e, value: effectSaid(R, e, fx[e]), sub: `${effectSaid(R, e, best[e])} at the most${more.length ? `, with ${more.join(" and ").toLowerCase()}` : ""}` }); }
  for (const u of A.unlocks[k] || []) rows.push({ ...pic(value >= u.at ? "tick" : "key"), text: u.name, sub: u.does, ...(value >= u.at ? { tone: "good", value: "Yours" } : { value: `At ${u.at}` }) });
  rows.push({ head: true, text: "What raises it" }, { text: S.raised });
  const feeds = skill ? Object.keys(S.feeds).map((q) => nameOf(R, q)) : [], next = nextUnlock(R, k, levels[k]);
  if (feeds.length) rows.push({ text: `It builds ${feeds.join(" and ").toLowerCase()} too` });
  rows.push({ note: true, text: skill ? "A skill is never forgotten. Injuries and tiredness only hold it back." : `Unused for ${A.fade.after_days} days it goes down a little, never far below your best.` });
  const turn = (by) => { const q = list[(at + by + list.length) % list.length]; return { id: `turn|${q}`, word: nameOf(R, q), ...(by < 0 ? { icon: "back", tint } : { icon: "chevron", tint }) }; };
  return { title: S.name, chips: [turn(-1), turn(1)], card: { small: skill ? group.replace(/s$/, "") : "Attribute", big: `${value} of 100`, sub: next ? `${next.at - value} to ${next.name}` : skill && A.unlocks[k] ? "Everything it unlocks is yours" : "", icon: ICON[k], tint }, rows };
}
