// The people's script: what they say in the street, to each other, on the phone, behind a counter,
// in a text, and at the police, hospital, court and bank (docs/163). Nobody types to them: the
// player picks a one-word hint, their character says a whole line and the other answers.
//
// Pure: no DOM, no network, no clock. The page fetches the files and hands them over:
//   setScript(json of npc-script.json)        once, before anything else
//   setVoices(json of npc-voices.json)        who sounds like what, and where each clip is
//   addClips(pack)                            for each pack of each file named in its ``parts``
//   addPackMeta(packName, json of the pack's .json)   jaw and word times, fetched with its audio
//
// person: {id, sex ("m"/"f"/"male"/"female") or female, age, tone, role, job, type, mood, standing}
// ctx:    {weather: "fog"|"wind"|"rain"|"sun"|"clear", hour (0-23), seed, turn, recent: [line ids],
//          slots: {name, when, ...}, link}. Everything is decided by seed and the person: the same
//          call gives the same words. Pass the ids of lines lately heard in ``recent``.
// A line is {id, text, textOnly?, beat?}. textOnly: it has a filled slot, so there is no clip for it.
// A talk is {line, hints: [{id, word, say}], ends, state, said?}: show the hints, call
// answerTalk(state, hintId) with the one picked. ``said`` is the player's own line, ``say`` what
// it will be; ``then`` the NPC's line. ``ends``: nothing more to pick.
//
//   openTalk({person, weather, hour, seed, turn, recent, topic?, standing?, mood?}) -> talk
//       topic: "bumped" after walking into them, "again" if pestered, else one is chosen.
//   answerTalk(state, hintId) -> talk
//   phoneCall(kind, ctx) -> talk   kinds: boss lawyer
//   overheard(a, b, ctx) -> {id, turns: [{speaker: "a"|"b", id, text}]} or null
//   phoneMonologue(person, ctx) -> {id, lines: [line]} or null
//   react(kind, person, ctx) -> line   kinds: bump honk shove near_miss crash fight dog light queue
//   clerkSay(kind, moment, ctx) -> line   kind: clerk.mjs CLERK_KINDS; moment: greet how hurry
//       chat bye soldout notmine closing id. ctx.link: the words of the clerk's link, if any.
//   serviceSay(role, moment, ctx) -> line
//   textMessage(kind, ctx) -> {id, event, messages: [line], hints, state, ends} or null
//       kinds: lawyer boss driver landlord car_buyer goods_buyer (who may write: rules.json who_writes);
//       ctx.event: which (lawyer: hello updates day_before hour_before; boss: welcome shift_soon
//       late promoted milestone stepped_up; driver: coming here leaving left aboard).
//   answerText(state, hintId) -> {said: {id, text}, line, hints: [], ends: true}
//   amountSay(kind, n, shown) -> line or null   a sum said aloud; beatAt(line, voice, length) -> s: when
//       the word its deed goes with is said (a line's ``beat``)
//   voiceFor(person) -> {key, voice, rate} or null   steady for a person id
//   playerVoice(sex) -> the same shape: the two voices only the player's own lines (a hint's
//       ``say``, a talk's ``said``) are recorded in. Play clipFor(said.id, playerVoice(sex)).
//   clipFor(lineId, voiceFor(person)) -> {pack, start, length, jaw, words, voice} or null
//       jaw: digits 0-9 at 25 a second; words: [[word, start seconds]] (null until the pack's
//       json is added). ``voice``: who was really recorded, when not the one asked.

import { hash32 } from "./people.mjs";

let SCRIPT = null, VOICES = null, CLIPS = new Map();
const PACK_META = new Map();
export const JAW_FPS = 25;
export const TONE_FAMILIES = ["reserved", "warm", "direct", "expressive"];

export function setScript(script) { SCRIPT = script; }
//: Whether the script has been handed over (the world's texts keep to the rules' words until it is).
export const scriptReady = () => Boolean(SCRIPT);
export function setVoices(index) {
  VOICES = index;
  CLIPS = new Map();
  for (const pack of index?.packs || []) addClips(pack);
}
//: A pack of the index, or of a split-off part of it: {name, voice, ids: [], at: [start, length, ...]}.
export function addClips(pack) {
  pack.ids.forEach((id, i) => {
    let by = CLIPS.get(id);
    if (!by) CLIPS.set(id, (by = {}));
    by[pack.voice] = { pack: pack.name, start: pack.at[2 * i], length: pack.at[2 * i + 1] };
  });
}
export function addPackMeta(name, meta) { PACK_META.set(name, meta); }

const script = () => { if (!SCRIPT) throw new Error("npc-script: setScript() first"); return SCRIPT; };
const pickOf = (list, ...seed) => list[hash32(...seed) % list.length];

export function sexOf(p = {}) {
  if (p.female === true) return "f";
  if (p.female === false) return "m";
  const s = String(p.sex || "").toLowerCase();
  if (s.startsWith("f")) return "f";
  if (s.startsWith("m")) return "m";
  return hash32(String(p.id), "sex") % 2 ? "f" : "m";
}
const ageOf = (p = {}) => p.age ?? 35;
export function toneOf(p = {}) { return TONE_FAMILIES.includes(p.tone) ? p.tone : pickOf(TONE_FAMILIES, String(p.id), "tone"); }

//: Which of the written characters someone is: by their job, else by who they are.
export function typeFor(p = {}) {
  const types = SCRIPT?.types || {};
  if (p.type && types[p.type]) return p.type;
  const age = ageOf(p), job = p.job?.role || p.job || p.role;
  if (age < 18) return "teen";
  for (const [type, roles] of Object.entries(types)) {
    if (!roles.includes(job)) continue;
    if (type === "retiree" && age > 68 && hash32(String(p.id), "old") % 3 === 0) return "oldtimer";
    return type;
  }
  if (age > 68) return pickOf(["retiree", "retiree", "oldtimer"], String(p.id), "type");
  const any = ["local", "local", "local", "dogwalker", "jogger", "tourist"];
  if (age >= 28 && age <= 48) any.push("parent", "parent");
  return pickOf(any, String(p.id), "type");
}

function fits(line, c) {
  const w = line.who;
  if (!w) return true;
  return (!w.sex || w.sex === c.sex) && (!w.types || w.types.includes(c.type)) && (!w.tone || w.tone.includes(c.tone))
    && (!w.mood || w.mood.includes(c.mood)) && (!w.standing || w.standing.includes(c.standing));
}
const who = (p = {}, ctx = {}) => ({ id: String(p.id ?? ""), sex: sexOf(p), age: ageOf(p), type: typeFor(p), tone: toneOf(p), mood: ctx.mood || p.mood || null, standing: ctx.standing || p.standing || null });
const seedOf = (ctx, c, ...more) => [String(ctx.seed ?? 0), String(ctx.turn ?? 0), c.id, ...more];
const slotsIn = (text) => [...String(text).matchAll(/\{(\w+)\}/g)].map((m) => m[1]);

//: One of ``lines`` for this person: one they may say, not lately heard where that can be helped,
//: and one written for their sort when there is one (three times as likely).
function choose(lines, c, ctx, ...seed) {
  if (!lines?.length) return null;
  const slots = ctx.slots || {};
  let pool = lines.filter((l) => fits(l, c) && slotsIn(l.t).every((s) => s === "link" || s === "Link" || slots[s] !== undefined));
  if (!pool.length) pool = lines.filter((l) => !l.who);
  if (!pool.length) pool = lines;
  const recent = ctx.recent || [];
  const fresh = pool.filter((l) => !recent.includes(l.id));
  // (All heard: the one heard longest ago.)
  if (!fresh.length) return pool.reduce((a, b) => (recent.lastIndexOf(b.id) < recent.lastIndexOf(a.id) ? b : a));
  const weighted = fresh.flatMap((l) => (l.who ? [l, l, l] : [l]));
  return pickOf(weighted, ...seedOf(ctx, c, ...seed));
}
function out(line, ctx = {}) {
  if (!line) return null;
  const slots = ctx.slots || {}, link = ctx.link;
  let text = line.t.replace(/\{(\w+)\}/g, (all, k) => {
    if (k === "link" && link) return `[[${link}]]`;
    if (k === "Link" && link) return `[[${link.charAt(0).toUpperCase()}${link.slice(1)}]]`;
    return slots[k] ?? all;
  });
  return { id: line.id, text, ...(line.text_only ? { textOnly: true } : {}), ...(line.beat !== undefined ? { beat: line.beat } : {}) };
}

// ---- talk and calls ----------------------------------------------------------------------------------

const allows = (topic, c, ctx) => {
  if (topic.only) return false;
  if (topic.adult && c.age < 18) return false;
  const w = topic.when || {};
  if (w.weather && !w.weather.includes(ctx.weather)) return false;
  if (w.hour && !(w.hour.includes("night") && (ctx.hour >= 22 || ctx.hour < 5))) return false;
  return true;
};
const findTalk = (state) => (state.kind === "call" ? script().calls : script().talk).find((t) => t.id === state.topic);

//: The hints at a node: its own (the player's line already chosen, so it can be shown), and a way to leave.
function hintsAt(state, topic, c, ctx) {
  let list = topic.hints;
  for (const i of state.path) list = list[i]?.then || [];
  if (!list.length) return [];
  // (What each would have you say is settled now, so what is shown is what is said.)
  state.offers = {};
  const offer = (id, line) => { state.offers[id] = out(line, ctx); return state.offers[id].text; };
  const hints = list.map((h) => ({ id: h.id, word: h.word, say: offer(h.id, choose(h.you, c, ctx, h.id)) }));
  if (hints.length < 4 && !list.some((h) => /^(bye|later|hang up|leave|stop)$/i.test(h.word))) {
    const L = script().leave;
    const word = pickOf(state.kind === "call" ? ["Hang up", "Bye", "Later"] : L.words, ...seedOf(ctx, c, "leave-word", state.path.length));
    hints.push({ id: "leave", word, say: offer("leave", choose(L.you, c, ctx, "leave-you")) });
  }
  return hints;
}

function start(kind, topic, c, ctx) {
  const state = { kind, topic: topic.id, path: [], seed: ctx.seed ?? 0, turn: ctx.turn ?? 0, c, weather: ctx.weather, hour: ctx.hour, slots: ctx.slots, recent: [...(ctx.recent || [])] };
  const line = out(choose(topic.open, c, ctx, topic.id), ctx);
  state.recent.push(line.id);
  const hints = hintsAt(state, topic, c, ctx);
  return { line, hints, ends: !hints.length, state };
}

export function openTalk({ person = {}, ...ctx } = {}) {
  const c = who(person, ctx), talk = script().talk;
  let topic = null;
  if (c.age < 13) topic = talk.find((t) => t.id === "kid");
  else if (ctx.topic) topic = talk.find((t) => t.id === ctx.topic);
  if (!topic) {
    const open = talk.filter((t) => allows(t, c, ctx));
    const busy = open.find((t) => t.id === "busy");
    // Someone cross or in a hurry mostly brushes you off.
    if (busy && (c.mood === "cross" || c.mood === "rushed") && hash32(...seedOf(ctx, c, "brush")) % 3) topic = busy;
    else {
      const recent = ctx.recent || [];
      const fresh = open.filter((t) => !t.open.some((l) => recent.includes(l.id)));
      // (The weather's topics come up more while it is that weather.)
      const pool = (fresh.length ? fresh : open).flatMap((t) => (t.when ? [t, t, t] : [t]));
      topic = pickOf(pool, ...seedOf(ctx, c, "topic"));
    }
  }
  return start("talk", topic, c, ctx);
}

export function phoneCall(kind, ctx = {}) {
  const topic = script().calls.find((t) => t.id === kind);
  if (!topic) return null;
  return start("call", topic, who(ctx.person || { id: `call:${kind}` }, ctx), ctx);
}

export function answerTalk(state, hintId) {
  const c = state.c, ctx = state, topic = findTalk(state);
  let list = topic.hints;
  for (const i of state.path) list = list[i]?.then || [];
  const i = list.findIndex((h) => h.id === hintId), hint = list[i];
  if (!hint && hintId !== "leave") throw new Error(`npc-script: no hint ${hintId} here`);
  const L = script().leave;
  const said = state.offers[hintId] || out(choose(hint ? hint.you : L.you, c, ctx, hintId), ctx);
  const line = out(choose(hint ? hint.replies : L.replies, c, ctx, hintId), ctx);
  const next = { ...state, path: hint?.then ? [...state.path, i] : state.path, turn: state.turn, recent: [...state.recent, said.id, line.id] };
  const hints = hint?.then ? hintsAt(next, topic, c, next) : [];
  return { said, line, hints, ends: !hints.length, state: next };
}

// ---- what is overheard -------------------------------------------------------------------------------

export function overheard(a, b, ctx = {}) {
  const A = who(a, ctx), B = who(b, ctx);
  if (A.age < 13 || B.age < 13) return null;
  const list = script().overheard.filter((e) => !e.types || e.types.includes(A.type));
  const fresh = list.filter((e) => !(ctx.recent || []).includes(e.turns[0].id));
  const e = pickOf(fresh.length ? fresh : list, ...seedOf(ctx, A, B.id, "over"));
  return { id: e.id, turns: e.turns.map((t) => ({ speaker: t.s, ...out(t, ctx) })) };
}

export function phoneMonologue(person, ctx = {}) {
  const c = who(person, ctx);
  if (c.age < 18) return null;
  const list = script().monologues.filter((m) => !m.types || m.types.includes(c.type));
  const fresh = list.filter((m) => !(ctx.recent || []).includes(m.lines[0].id));
  const pool = (fresh.length ? fresh : list).flatMap((m) => (m.types ? [m, m, m] : [m]));
  const m = pickOf(pool, ...seedOf(ctx, c, "mono"));
  return { id: m.id, lines: m.lines.map((l) => out(l, ctx)) };
}

export function react(kind, person, ctx = {}) {
  const c = who(person, ctx);
  const list = script().react[c.age < 13 ? "kid" : kind];
  return out(choose(list, c, ctx, kind), ctx);
}

// ---- counters and officials --------------------------------------------------------------------------

export function clerkSay(kind, moment, ctx = {}) {
  const all = script().clerk;
  const own = all[kind]?.[moment] || [], shared = all.any[moment] || [];
  let list = [...own, ...shared];
  if (!list.length) return null;
  if (!ctx.link) list = list.filter((l) => !/\{link\}/i.test(l.t));
  const hour = ctx.hour ?? 12;
  const greet = hour < 5 ? "Hi there" : hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const c2 = { ...ctx, slots: { greet, ...(ctx.slots || {}) } };
  return out(choose(list, who(ctx.person || { id: `clerk:${ctx.place ?? kind}` }, ctx), c2, kind, moment), c2);
}

export function serviceSay(role, moment, ctx = {}) {
  const list = script().service[role]?.[moment];
  if (!list) return null;
  return out(choose(list, who(ctx.person || { id: `${role}:${ctx.place ?? ""}` }, ctx), ctx, role, moment), ctx);
}

//: Every line a role has (their recordings' word times can be fetched before they speak).
export const linesOf = (role) => Object.values(script().service[role] || {}).flat();
//: A sum one of the known faces can say (rules.json contacts.sums), shown as ``shown``: a line, or null.
export function amountSay(kind, n, shown) {
  const a = script().amounts?.[kind]?.[String(n)];
  return a ? { id: a.id, text: shown ?? a.say } : null;
}
//: When, in a line that takes ``length`` seconds, the word is said that its deed goes with (``beat``: which
//: word). By the recording's own word times once they are in; else by how far along the line it is.
export function beatAt(line, voice, length) {
  if (line?.beat === undefined) return 0;
  const words = String(line.text).split(/\s+/), plain = (w) => String(w).toLowerCase().replace(/['’].*$/, "").replace(/[^a-z]/g, "");
  const share = words.slice(0, line.beat).join(" ").length / Math.max(1, String(line.text).length), clip = clipFor(line.id, voice), want = plain(words[line.beat]);
  const said = (clip?.words || []).filter(([w]) => plain(w) === want).map(([, t]) => t / (voice?.rate || 1)).sort((a, b) => Math.abs(a - share * length) - Math.abs(b - share * length))[0];
  return Math.min(length, said ?? share * length);
}

// ---- texts -------------------------------------------------------------------------------------------

export function textMessage(kind, ctx = {}) {
  const all = script().text[kind];
  if (!all) return null;
  const slots = ctx.slots || {};
  const have = (t) => t.msgs.every((m) => slotsIn(m.t).every((s) => slots[s] !== undefined));
  let list = all.filter((t) => (!ctx.event || t.event === ctx.event) && have(t));
  if (!list.length) return null;
  const fresh = list.filter((t) => !(ctx.recent || []).includes(t.msgs[0].id));
  const c = who(ctx.person || { id: `text:${kind}` }, ctx);
  const t = pickOf(fresh.length ? fresh : list, ...seedOf(ctx, c, kind, "text"));
  const state = { kind, thread: t.id, event: t.event, seed: ctx.seed ?? 0, turn: ctx.turn ?? 0, c, slots, recent: [...(ctx.recent || [])] };
  state.offers = Object.fromEntries(t.hints.map((h) => [h.id, out(choose(h.you, c, state, h.id), state)]));
  const hints = t.hints.map((h) => ({ id: h.id, word: h.word, say: state.offers[h.id].text }));
  return { id: t.id, event: t.event, messages: t.msgs.map((m) => out(m, ctx)), hints, ends: !hints.length, state };
}

export function answerText(state, hintId) {
  const t = script().text[state.kind].find((x) => x.id === state.thread);
  const h = t.hints.find((x) => x.id === hintId);
  if (!h) throw new Error(`npc-script: no hint ${hintId} here`);
  return { said: state.offers[hintId], line: out(choose(h.replies, state.c, state, h.id), state), hints: [], ends: true };
}

// ---- voices ------------------------------------------------------------------------------------------

export const ageBand = (age) => (age < 25 ? "young" : age >= 60 ? "old" : "adult");

//: The voice a person always has: of their sex, of their age band where one is, and a little
//: faster or slower than it was recorded (``rate``, for the player), so fewer sound alike.
export function voiceFor(person = {}) {
  if (!VOICES) return null;
  // (One of the known faces: the voice that is theirs and nobody else's.)
  if (person.voice && VOICES.voices[person.voice]) return { key: person.voice, voice: VOICES.voices[person.voice], rate: 1 };
  const sex = sexOf(person), band = ageBand(ageOf(person));
  const all = Object.entries(VOICES.voices).filter(([, v]) => v.sex === sex && !v.player);
  const main = all.filter(([, v]) => v.core);
  const near = main.filter(([, v]) => v.age === band);
  const pool = near.length ? near : main.length ? main : all;
  if (!pool.length) return null;
  const [key] = pickOf(pool, String(person.id), "voice");
  const kid = ageOf(person) < 13 ? 1.1 : 1;
  const rate = Math.round(kid * (0.965 + (hash32(String(person.id), "rate") % 8) / 100) * 1000) / 1000;
  return { key, voice: VOICES.voices[key], rate };
}

export function playerVoice(sex) {
  if (!VOICES) return null;
  const want = sexOf({ sex, id: "player" });
  const found = Object.entries(VOICES.voices).find(([, v]) => v.player && v.sex === want);
  return found ? { key: found[0], voice: found[1], rate: 1 } : null;
}

export function clipFor(lineId, voice) {
  const by = CLIPS.get(lineId);
  if (!by || !VOICES) return null;
  let key = typeof voice === "string" ? voice : voice?.key;
  if (!by[key]) {
    // Not recorded by them: the nearest that was, of their sex first, then of their age.
    const want = VOICES.voices[key] || {};
    const score = (k) => (VOICES.voices[k].sex === want.sex ? 2 : 0) + (VOICES.voices[k].age === want.age ? 1 : 0);
    const made = Object.keys(by).sort((a, b) => score(b) - score(a) || (a < b ? -1 : 1));
    key = made[0];
  }
  const clip = by[key], meta = PACK_META.get(clip.pack)?.[lineId];
  return { ...clip, jaw: meta?.jaw ?? null, words: meta?.words ?? null, voice: key };
}
