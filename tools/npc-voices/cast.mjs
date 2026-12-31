#!/usr/bin/env node
// Who says what (docs/185): every line of the people's script given to the invented voices that may say it, in the
// order it is worth recording. The game's own rules decide who may (npc-script.mjs), so nobody is given a line that
// nobody with that voice would ever be handed.
//
//   node tools/npc-voices/cast.mjs [jobs.json] [--short|--court]   prints the counts; writes [{pass, rank, group, voice, id, text, moment}]
//                                                          --short: only what is said in passing (docs/197)
//                                                          --court: only what is said at a hearing (docs/201)
//
// Pass 1 gives each line two voices (one where only one can say it) and each voice something for every occasion; passes
// 2 and 3 give each voice more to choose from. In a pass, what is heard most comes first.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { TEMPERS, setScript, setVoices, temperOf, voiceFor } from "../../docs/city/npc-script.mjs";
import { momentOf } from "../../docs/city/voice-sliders.mjs";
import { COURT_ROLES, COURT_VOICES } from "../../docs/city/court-words.mjs";
import { hash32 } from "../../docs/city/people.mjs";

const read = (f) => JSON.parse(fs.readFileSync(new URL(`../../docs/city/${f}`, import.meta.url), "utf8"));
//: What nothing in either game asks for yet (docs/179): not recorded.
const UNASKED = { clerk: ["closing", "notmine"], react: ["film", "known_owes", "honk_long"], phone: ["parked_car", "on_bus", "pushing_child"], police: ["clean", "warning"], ambulance: ["ride"], doctor: ["exam"] };
const OFFICE = ["reception", "judge", "bailiff", "clerk", "banker", "lawyer", "boss", "landlord"];
//: What a judge or a bailiff says that no hearing asks for (court-words.mjs beatsOf).
const NOT_IN_COURT = { judge: ["open", "verdict", "outburst"], bailiff: ["order"] };
//: The ages a written character can be of (npc-script.mjs typeFor).
const AGES = { retiree: ["old", "adult"], oldtimer: ["old"], teen: ["young"], student: ["young"], parent: ["adult"] };
//: How much each voice should have to say on every occasion, by pass.
const EACH = [1, 3, 6], LEAST = [2, 4, 6];
const RANK = { react: 0, answer: 0, robbed: 1, police: 2, again: 3, own: 4, counter: 5, face: 5, talk: 6, phone: 7, overheard: 8, rest: 9 };

export function cast(script = read("npc-script.json"), table = read("voice-sliders.json"), rules = read("rules.json"), made = null) {
  setScript(script); setVoices({ own: true, voices: table.voices, packs: [] });
  const V = Object.entries(table.voices), of = (f) => V.filter(([, v]) => f(v)).map(([k]) => k), jobs = [], load = new Map();
  const street = of((v) => v.tempers), grown = street.filter((k) => table.voices[k].age !== "old"), kids = of((v) => v.age === "child"), police = of((v) => v.trades?.includes("police")), medical = of((v) => v.trades?.includes("medical")), mine = of((v) => v.player);
  const sayable = (l) => !l.text_only && /[A-Za-z]/.test(l.t ?? l.say);
  const put = (pass, rank, group, voice, l, tone = null) => { if (sayable(l)) jobs.push({ pass, rank: RANK[rank], group, voice, id: l.id, text: l.say || l.t, moment: momentOf(table, group, tone) }); };
  //: The next voice of ``pool`` for an occasion: the one with least to say on it, and men and women by turns.
  function next(pool, had, occasion, seed) {
    const n = (k) => load.get(`${occasion}|${k}`) || 0, sex = had.length % 2 ? (table.voices[had[had.length - 1]].sex === "f" ? "m" : "f") : null;
    const left = pool.filter((k) => !had.includes(k)), k = left.sort((a, b) => n(a) - n(b) || (sex ? (table.voices[b].sex === sex) - (table.voices[a].sex === sex) : 0) || hash32(seed, a) - hash32(seed, b))[0];
    if (k) load.set(`${occasion}|${k}`, n(k) + 1); return k;
  }
  //: Things said on one occasion (each one line, or a whole talk that stays in one voice), shared out among ``pool``.
  function share(things, pool, occasion, each) {
    if (!things.length || !pool.length) return;
    const had = things.map(() => []);
    for (let pass = 1; pass <= 3; pass += 1) things.forEach((q, i) => {
      const most = Math.min(pool.length, Math.max(LEAST[pass - 1], Math.ceil(pool.length * EACH[pass - 1] / things.length)));
      while (had[i].length < most) { const k = next(q.pool || pool, had[i], occasion, `${occasion}|${i}`); if (!k) break; had[i].push(k); each(pass, k, q.thing ?? q); }
    });
  }
  const own = (group, l, tone) => mine.forEach((k) => put(1, "own", group, k, l, tone));
  const tree = (node, visit, tone = null) => { for (const l of node.open || []) visit(l, tone); for (const h of node.hints || []) { for (const l of h.replies) visit(l, h.tone >= 4 ? h.tone : tone); if (h.then) tree({ hints: h.then }, visit, tone); } };
  const yours = (group, node) => { for (const h of node.hints || []) { h.you.forEach((l) => own(group, l, h.tone)); if (h.then) yours(group, { hints: h.then }); } };

  // ---- what they cry out at what you do, each in their temper
  const has = (t) => (k) => table.voices[k].tempers.includes(t);
  for (const [kind, lines] of Object.entries(script.react)) {
    if (UNASKED.react.includes(kind)) continue;
    const group = `react.${kind}`;
    if (kind === "kid") { lines.forEach((l) => kids.forEach((k) => put(1, "react", group, k, l))); continue; }
    for (const t of [null, ...TEMPERS]) share(lines.filter((l) => (l.who?.temper?.[0] || null) === t), t ? street.filter(has(t)) : street, `${group}.${t}`, (pass, k, l) => put(pass, "react", group, k, l));
  }
  // ---- what they answer to a choice, and what you say
  const faces = rules.contacts.people, POOL = { officer: police, stopped: police, chased: police, arrested: police, doctor: medical, medic: medical, banker: medical, kid: kids, counter: grown };
  for (const [set, hints] of Object.entries(script.choices)) for (const h of hints) {
    const group = `choice.${set}`; h.you.forEach((l) => own(group, l, h.tone));
    if (set === "face") { for (const f of script.faces) h.replies.forEach((l) => put(1, "face", `face.${f}`, f, l, h.tone >= 4 ? h.tone : null)); continue; }
    for (const t of new Set(h.replies.map((l) => l.who?.temper?.[0] || null))) share(h.replies.filter((l) => (l.who?.temper?.[0] || null) === t), (POOL[set] || street).filter((k) => !t || !table.voices[k].tempers || has(t)(k)), `${group}.${h.id}.${t}`, (pass, k, l) => put(pass, "answer", group, k, l, h.tone >= 4 && set !== "hurt" ? h.tone : null));
  }
  for (const [set, lines] of Object.entries(script.first || {})) share(lines, POOL[set] || street, `first.${set}`, (pass, k, l) => put(pass, "answer", `choice.${set}`, k, l));
  // ---- robbing, the police, the ambulance
  for (const [role, moments] of Object.entries(script.service)) {
    if (OFFICE.includes(role) || COURT_ROLES.includes(role)) continue;
    for (const [m, lines] of Object.entries(moments)) {
      if (UNASKED[role]?.includes(m)) continue;
      const group = `serv.${role}.${m}`;
      if (role === "you") lines.forEach((l) => own(`you.${m}`, l));
      else if (script.faces.includes(role)) lines.forEach((l) => put(1, "face", `face.${role}.${m}`, role, l));
      else share(lines, role === "police" ? police : ["ambulance", "doctor"].includes(role) ? medical : role === "till" ? grown : street, group, (pass, k, l) => put(pass, { robbed: "robbed", till: "robbed", witness: "robbed", police: "police", ambulance: "police", favour: "answer" }[role] || "rest", group, k, l));
    }
  }
  for (const f of script.faces) for (const l of Object.values(script.amounts[faces[f].buys])) put(1, "face", `face.${f}.sum`, f, { ...l, t: l.say });
  // ---- at a hearing: the court's own people, each always in the same voice (two of each: a woman and a man); those it was done to
  // in whichever voice is theirs in the street, all of it in all of them (docs/201-court.md)
  const COURT = { ...COURT_VOICES, saw: { ...COURT_VOICES.witness, of: COURT_VOICES.officer.f, om: COURT_VOICES.officer.m } };
  for (const role of COURT_ROLES) for (const [m, lines] of Object.entries(script.service[role] || {})) {
    if (NOT_IN_COURT[role]?.includes(m)) continue;
    const pool = role === "harmed" ? [...street, ...script.faces, ...police, ...medical] : [...new Set(Object.values(COURT[role]))];
    for (const l of lines) for (const k of pool) if (!made?.has(`${k}|${l.id}`)) put(1, "police", `court.${role}.${m}`, k, l);
  }
  // ---- counters
  for (const [kind, moments] of Object.entries(script.clerk)) for (const [m, lines] of Object.entries(moments)) if (!UNASKED.clerk.includes(m)) share(lines, grown, `clerk.${kind}.${m}`, (pass, k, l) => put(pass, "counter", `clerk.${kind}.${m}`, k, l));
  // ---- talk in the street: a whole subject in a voice, and the few everybody needs in all of them
  const ALWAYS = ["again", "bumped", "busy"];
  for (const t of script.talk) yours(`talk.${t.id}`, t);
  script.leave.you.forEach((l) => own("leave", l));
  const subject = (rank) => (pass, k, t) => tree(t, (l, tone) => put(pass, rank, `talk.${t.id}`, k, l, tone));
  const kid = script.talk.find((t) => t.id === "kid"); if (kid) kids.forEach((k) => subject("rest")(1, k, kid));
  for (const id of ALWAYS) { const t = script.talk.find((q) => q.id === id); if (t) street.forEach((k) => subject("again")(1, k, t)); }
  share(script.leave.replies, street, "leave", (pass, k, l) => put(pass, "again", "leave", k, l));
  share(script.talk.filter((t) => t.id !== "kid" && !ALWAYS.includes(t.id)), street, "talk", subject("talk"));
  // ---- on the telephone, by what they are doing
  const calls = Map.groupBy ? Map.groupBy(script.monologues, (m) => `${m.doing}.${m.event || ""}`) : script.monologues.reduce((a, m) => a.set(`${m.doing}.${m.event || ""}`, [...(a.get(`${m.doing}.${m.event || ""}`) || []), m]), new Map());
  for (const [doing, list] of calls) {
    if (UNASKED.phone.includes(doing.split(".")[0])) continue;
    const pools = list.map((m) => ({ thing: m, pool: street.filter((k) => { const ages = m.types?.map((t) => AGES[t]); return !ages || ages.some((a) => !a) || ages.flat().includes(table.voices[k].age); }) }));
    share(pools, street, `phone.${doing}`, (pass, k, m) => { const g = `phone.${m.doing}`; for (const l of m.lines) put(pass, "phone", g, k, l); put(pass, "phone", `${g}.stare`, k, m.stare); put(pass, "phone", g, k, m.close); });
  }
  // (Whoever rings you: one person, always the same.)
  for (const call of script.calls) for (const k of new Set([42, 40].flatMap((age) => ["male", "female"].map((sex) => voiceFor({ id: `call:${call.id}`, sex, age }).key)))) tree(call, (l) => put(1, "rest", `call.${call.id}`, k, l));
  for (const call of script.calls) yours(`call.${call.id}`, call);
  // ---- two overheard: each side in voices of its own
  for (const side of ["a", "b"]) share(script.overheard, street, `overheard.${side}`, (pass, k, e) => { for (const l of e.turns) if (l.s === side) put(pass, "overheard", `overheard.${hash32(e.id) % 8}`, k, l); });

  // ---- in passing: a sound or one to four words, all of them by everybody in the street whose temper they are (they are a second
  // long, and somebody with three of them says the same thing all day). Not again what that voice has said in the same words elsewhere
  // (``made``: Set "voice|id" of what there is). First what happens most.
  const MOST_HEARD = ["any", "bump", "bump_again", "run_past", "brush", "drive_by", "jump", "block", "near_miss", "knocked", "punched", "shove", "ran_over"], told = new Map();
  for (const [kind, lines] of Object.entries(script.short || {})) for (const l of lines) {
    const had = told.get(l.id) || { l, kind, tempers: new Set(), kid: false, first: false }; told.set(l.id, had);
    if (kind === "kid") had.kid = true; else for (const t of l.who?.temper || TEMPERS) had.tempers.add(t);
    had.first ||= MOST_HEARD.includes(kind); if (MOST_HEARD.includes(kind) && !MOST_HEARD.includes(had.kind)) had.kind = kind;
  }
  for (const { l, kind, tempers, kid: young, first } of told.values()) for (const k of [...(young ? kids : []), ...street.filter((v) => table.voices[v].tempers.some((t) => tempers.has(t)))]) {
    if (made && [l.id, ...(l.also || [])].some((id) => made.has(`${k}|${id}`))) continue;
    jobs.push({ pass: first ? 1 : 2, rank: RANK.react, group: `short.${kind}`, voice: k, id: l.id, text: l.t, moment: l.m });
  }

  const seen = new Set();
  return jobs.sort((a, b) => a.pass - b.pass || a.rank - b.rank).filter((j) => { const k = `${j.voice}|${j.id}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const parts = read("npc-voices.json"), made = new Set((parts.parts ? parts.parts.flatMap((f) => read(f).packs) : parts.packs).flatMap((p) => p.ids.map((id) => `${p.voice}|${id}`)));
  const only = process.argv.includes("--short") ? /^short\./ : process.argv.includes("--court") ? /^(court\.|you\.court_)/ : null, file = process.argv.slice(2).find((a) => !a.startsWith("--")), jobs = cast(undefined, undefined, undefined, made).filter((j) => !only || (only.test(j.group) && !(j.group.startsWith("you.") && made.has(`${j.voice}|${j.id}`)))), words = (l) => l.reduce((n, j) => n + j.text.split(/\s+/).length, 0);
  for (const pass of [1, 2, 3]) { const l = jobs.filter((j) => j.pass === pass); console.log(`pass ${pass}: ${l.length} clips, ${words(l)} words, by rank ${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((r) => l.filter((j) => j.rank === r).length).join(" ")}`); }
  console.log(`${new Set(jobs.map((j) => j.id)).size} lines, ${new Set(jobs.map((j) => `${j.voice}|${j.moment}`)).size} voices in a moment`);
  console.log(Object.entries(Object.groupBy(jobs, (j) => j.moment)).map(([k, l]) => `${k} ${l.length}`).join(", "));
  if (file) fs.writeFileSync(file, JSON.stringify(jobs));
}
