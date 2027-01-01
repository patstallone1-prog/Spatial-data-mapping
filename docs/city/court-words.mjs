// What is said at a hearing, and by whom (docs/201-court.md). The words are tools/npc-voices/src/court.txt:
// whole sentences, one for each usual charge, so each can be recorded and sounds like speech. Where there are
// several charges each is a sentence of its own. What changes (names, sums, days) is written beside the words
// (``note``) and never said.
//
//   beatsOf(about) -> [{kind, who, say: [{role, moment, note?}], show?, s}]     the hearing, a step at a time
//   lineOf({role, moment}, person, seed) -> {id, text}                          the script's line for it
//
// ``about``: {charges: [{charge, class, memo, harmed}], priors, proof: [{kind, clear|saw|sure, id, title, side}],
// here: [people who came], hospital, dead: numbers of those who could not, witness: {officer, sure} | null,
// lawyer: name | null, weak: the proof is thin}. Pure. Tests: tests/city_court_session.test.mjs.
import { chargesLine } from "./joined-case.mjs";
import { scriptReady, serviceSay } from "./npc-script.mjs";

const KNOWN = new Set(["theft", "battery", "assault", "vehicular_assault", "attempted_murder", "burglary", "robbery", "vandalism", "threat", "trespass", "evading", "hit_and_run", "hit_pedestrian", "unsafe_driving", "red_light", "speeding"]);
export const spoken = (charge) => (KNOWN.has(charge) ? charge : charge === "speed_camera" ? "speeding" : "other");
//: What somebody can say who had it done to them.
export const harmOf = (charge) => (["battery", "assault", "attempted_murder"].includes(charge) ? "hit" : ["vehicular_assault", "hit_pedestrian", "unsafe_driving", "hit_and_run"].includes(charge) ? "car" : ["theft", "robbery", "burglary"].includes(charge) ? "robbed" : "scared");
//: Whose voices these are, for good: a judge is one of two people, and so on (their own invented voices,
//: docs/185). Those who were harmed speak in the voice they have in the street.
export const COURT_VOICES = {
  judge: { f: "f_ruth", m: "m_grant" }, prosecutor: { f: "f_kate", m: "m_andre" }, defender: { f: "f_maya", m: "m_cal" },
  bailiff: { f: "cop_f", m: "cop_m" }, officer: { f: "cop_f", m: "cop_m" }, witness: { f: "f_lin", m: "m_theo" }, jury: { f: "f_dee", m: "m_sam" },
};
//: How long a term is, said.
export const termWord = (days) => (days < 7 ? "days" : days < 14 ? "week" : days < 45 ? "weeks" : days < 300 ? "months" : days < 430 ? "year" : "long");

//: ``said``: the lines said already in this hearing: not said again while there is another.
export function lineOf({ role, moment }, person = {}, seed = "", said = []) {
  const line = scriptReady() ? serviceSay(role, moment, { person: { id: `court:${role}`, ...person }, seed, recent: said }) : null;
  return line ? { id: line.id, text: line.text, role, moment } : { id: null, text: "", role, moment, textOnly: true };
}

export function beatsOf(about) {
  const J = (...m) => m.map((q) => (typeof q === "string" ? { role: "judge", moment: q } : q)), P = (moment, note) => ({ role: "prosecutor", moment, ...(note ? { note } : {}) });
  const all = about.charges, kinds = [...new Set(all.map((q) => spoken(q.charge)))], out = [];
  const add = (kind, who, say = [], more = {}) => out.push({ kind, who, say, s: 3, ...more });
  add("rise", "bailiff", [{ role: "bailiff", moment: "rise" }]);
  add("order", "judge", J("seated"), { gavel: true });
  add("line", "judge", J({ role: "judge", moment: `charge_${kinds[0]}`, note: chargesLine(all) }, ...kinds.slice(1, 3).map((k) => `also_${k}`), ...(kinds.length > 3 ? ["more"] : all.length > kinds.length ? ["twice"] : []), ...(all.length > 1 ? ["together"] : []), "rules"));
  add("line", "judge", J("begin"));
  add("line", "prosecution", kinds.slice(0, 3).map((k) => P(`open_${k}`)));
  for (const e of about.proof) if (e.kind === "camera") add("line", "prosecution", [P(e.clear ? "camera_clear" : "camera_poor", e.title)], { show: e.id });
    else if (e.kind === "report") add("line", "prosecution", [P(e.saw ? "report_saw" : "report_after", e.title)], { show: e.id });
  // (Up to two of those it was done to say so themselves, called once: the first on the stand, the other from their place; the rest sit there.)
  const speak = about.here.slice(0, 2);
  if (speak.length) add("call", "harmed:0", [P("call_harmed", speak.map((q) => q.name).filter(Boolean).join(", "))], { by: "prosecution" });
  speak.forEach((q, k) => { add("line", `harmed:${k}`, [{ role: "harmed", moment: harmOf(q.charge) }]); if (!k) add("step_down", "harmed:0", [], { s: 0 }); });
  if (about.dead) add("line", "prosecution", [P("not_alive", about.deadNames)]);
  if (about.hospital) add("line", "prosecution", [P("in_hospital", about.hospitalNames)]);
  if (about.witness) {
    add("call", "witness", [P("call_witness", about.witness.name)], { by: "prosecution" });
    add("line", "witness", [{ role: "saw", moment: about.witness.sure ? "sure" : "unsure" }]);
    add("step_down", "witness", [], { s: 0 });
  }
  add("line", "prosecution", [...(about.priors ? [P("before")] : []), P("close")]);
  if (about.lawyer) { add("line", "judge", J("your_side")); add("line", "defence", [{ role: "defender", moment: about.weak ? "doubt" : "fair" }]); }
  else { add("line", "judge", J("alone")); add("line", "accused", [{ role: "you", moment: about.weak ? "court_doubt" : "court_sorry" }]); }
  add("line", "judge", J("last_word")); add("line", "accused", [{ role: "you", moment: about.lawyer && !about.weak ? "court_sorry" : "court_last" }]);
  // (One short step between the last word and the verdict, and no walk of twelve people: 1 January 2027.)
  add("ask", "judge", J("ask"));
  add("verdict", "juror:0"); add("sentence", "judge", [], { gavel: true });
  add("adjourn", "bailiff", [{ role: "bailiff", moment: "adjourn" }]);
  return out;
}
//: The verdict's word, and the sentence's: known only when the jury is back.
export const verdictSay = (v) => [{ role: "jury", moment: ["guilty", "lesser", "not_guilty"].includes(v.verdict) ? v.verdict : "guilty" }];
export function sentenceSay(v, fmt = String) {
  const out = v.outcome || (v.verdict === "not_guilty" ? "acquitted" : "record"), known = ["acquitted", "dismissed", "reduced", "record", "probation", "jail"].includes(out) ? out : "record";
  const note = known === "jail" && v.days ? `Jail: ${v.days} day${v.days === 1 ? "" : "s"}` : v.owed ? `You owe ${fmt(v.owed)}` : v.name || null;
  return [{ role: "judge", moment: `out_${known}`, note }, ...(known === "jail" && v.days ? [{ role: "judge", moment: `term_${termWord(v.days)}`, note }] : [])];
}
//: Everything that can be said here, by who has to say it: for the recording (tools/npc-voices/cast.mjs).
export const COURT_ROLES = ["judge", "bailiff", "prosecutor", "defender", "harmed", "saw", "jury"];
