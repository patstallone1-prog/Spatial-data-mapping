// The people's script: what they say in the street, to each other, on the phone, behind a counter,
// in a text, and at the police, hospital, court and bank (docs/163). Nobody types to them: the
// player picks what to do ("Ask price", "Insult"), their character says a whole line and the other answers.
//
// Pure: no DOM, no network, no clock. The page fetches the files and hands them over:
//   setScript(json of npc-script.json)        once, before anything else
//   setVoices(json of npc-voices.json)        who sounds like what, and where each clip is
//   addClips(pack)                            for each pack of each file named in its ``parts``
//   addPackMeta(packName, json of the pack's .json)   jaw and word times, fetched with its audio
//
// person: {id, sex ("m"/"f"/"male"/"female") or female, age, tone, role, job, type, temper, mood, standing}
// ctx:    {weather: "fog"|"wind"|"rain"|"sun"|"clear", hour (0-23), seed, turn, recent: [line ids],
//          slots: {name, when, ...}, link}. Everything is decided by seed and the person: the same
//          call gives the same words. Pass the ids of lines lately heard, oldest
//          first, in ``recent`` (talk-bar.mjs keeps an hour of them): said again only when nothing else is left.
// A line is {id, text, textOnly?, beat?}. textOnly: it has a filled slot, so there is no clip for it.
// A talk is {line, hints: [{id, word, tone, say}], ends, state, said?}: show the hints, call
// answerTalk(state, hintId) with the one picked. ``said`` is the player's own line, ``say`` what
// it will be; ``then`` the NPC's line. ``ends``: nothing more to pick.
//
//   openTalk({person, weather, hour, seed, turn, recent, topic?, standing?, mood?}) -> talk
//       topic: "bumped" after walking into them, "again" if pestered, else one is chosen.
//   answerTalk(state, hintId) -> talk
//   byTone(hints) -> the same, politest first: every list of choices goes through it, on the page and in the sidecar
//   choicesFor(who, person, ctx, {can, flags}) -> [{id, word, tone, does, say, said}]   what you can do in any talk
//       with them (tools/npc-voices/src/choices.txt), written first first; answerChoice(who, id, said, person, ctx) -> their line
//   phoneCall(kind, ctx) -> talk   kinds: boss lawyer
//   overheard(a, b, ctx) -> {id, turns: [{speaker: "a"|"b", id, text}]} or null
//   phoneMonologue(person, ctx) -> {id, doing, lines: [line], stare, close} or null
//       their half of a call, by what they are doing (ctx.doing: doingOf), then their type; ``stare``: said
//       to you for listening; ``close``: into the telephone, with you stood right there.
//   doingOf(entry, {hour, kindAt, dogOf}) -> what they are doing, in the calls' words (DOING), or null: no call fits
//   passing(kind, person, {grade, seed, since}) -> line   what is said in passing: a sound, or one to four words
//   react(kind, person, ctx) -> line   the same thing in a talk, as a whole line (talk-run.mjs); reactKinds(): all there are.
//       Said in their temper (temperOf: hothead joker nervous cold chatty), which stays with them.
//   clerkSay(kind, moment, ctx) -> line   kind: clerk.mjs CLERK_KINDS; moment: greet how hurry
//       chat bye soldout notmine closing id: the shop's own words for each (id: only where a clerk would
//       ask who you are -- ASK_ID in tools/npc-voices/places.py; null anywhere else). ctx.link: the words of the clerk's link, if any.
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
import { MOST, three } from "./three.mjs";

let SCRIPT = null, VOICES = null, CLIPS = new Map(), PLAYERS = [];
const PACK_META = new Map();
export const JAW_FPS = 25;
export const TONE_FAMILIES = ["reserved", "warm", "direct", "expressive"];

export function setScript(script) { SCRIPT = script; }
//: Whether the script has been handed over (the world's texts keep to the rules' words until it is).
export const scriptReady = () => Boolean(SCRIPT);
export function setVoices(index) {
  VOICES = index; PLAYERS = Object.keys(index?.voices || {}).filter((k) => index.voices[k].player);
  CLIPS = new Map();
  for (const pack of index?.packs || []) addClips(pack);
}
//: A pack of the index, or of a split-off part of it: {name, voice, ids: [], at: [start, length, ...]}.
export function addClips(pack) {
  const moments = pack.moments;          // (one for all of them, or one each)
  pack.ids.forEach((id, i) => {
    let by = CLIPS.get(id);
    if (!by) CLIPS.set(id, (by = {}));
    by[pack.voice] = { pack: pack.name, start: pack.at[2 * i], length: pack.at[2 * i + 1], ...(moments ? { moment: Array.isArray(moments) ? moments[i] : moments } : {}) };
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

export const TEMPERS = ["hothead", "joker", "nervous", "cold", "chatty"];
//: How somebody takes things, the same every time. Someone cross is a hothead more often than not.
export function temperOf(p = {}) {
  if (TEMPERS.includes(p.temper)) return p.temper;
  if (p.mood === "cross" && hash32(String(p.id), "cross") % 5 < 3) return "hothead";
  if (p.mood === "chatty" && hash32(String(p.id), "chatty") % 5 < 2) return "chatty";
  return pickOf(TEMPERS, String(p.id), "temper");
}

//: The same whatever they are doing: in a hurry nobody turns into somebody else, and their voice goes by it.
const steadyTemper = (p) => temperOf(p.mood && p.mood !== "cross" ? { ...p, mood: null } : p);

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

//: Whom they are talking about when they say "he" or "she" of you ("m" or "f"): set by the page and the sidecar.
let YOU = "m";
export function setPlayerSex(sex) { YOU = String(sex || "").toLowerCase().startsWith("f") ? "f" : "m"; }

function fits(line, c) {
  const w = line.who;
  if (!w) return true;
  return (!w.you || w.you === YOU) && (!w.sex || w.sex === c.sex) && (!w.types || w.types.includes(c.type)) && (!w.tone || w.tone.includes(c.tone)) && (!w.temper || w.temper.includes(c.temper))
    && (!w.mood || w.mood.includes(c.mood)) && (!w.standing || w.standing.includes(c.standing));
}
const who = (p = {}, ctx = {}) => ({ voice: VOICES?.own ? voiceFor(p, ctx.part)?.key : null, id: String(p.id ?? ""), sex: sexOf(p), age: ageOf(p), type: typeFor(p), tone: toneOf(p), temper: VOICES?.own ? steadyTemper(p) : temperOf(p), mood: ctx.mood || p.mood || null, standing: ctx.standing || p.standing || null });
const seedOf = (ctx, c, ...more) => [String(ctx.seed ?? 0), String(ctx.turn ?? 0), c.id, ...more];
const slotsIn = (text) => [...String(text).matchAll(/\{(\w+)\}/g)].map((m) => m[1]);

//: One of ``lines`` for this person: one they may say, not lately heard where that can be helped,
//: and one written for their sort when there is one (three times as likely).
function choose(lines, c, ctx, ...seed) {
  if (!lines?.length) return null;
  const slots = ctx.slots || {};
  let pool = lines.filter((l) => fits(l, c) && slotsIn(l.t).every((s) => s === "link" || s === "Link" || slots[s] !== undefined));
  if (!pool.length) pool = lines.filter((l) => !l.who || Object.keys(l.who).every((k) => k === "you" && l.who.you === YOU));
  if (!pool.length) pool = lines;
  const recent = ctx.recent || [], heard = recent.length > 40 ? new Set(recent) : { has: (id) => recent.includes(id) };
  let fresh = pool.filter((l) => !heard.has(l.id));
  // (Where every voice has lines of its own (npc-voices.json ``own``), one of theirs: what they have no recording of is
  // for somebody else to say. All of theirs heard lately: the one heard longest ago; none recorded yet: any, to be read.)
  if (VOICES?.own) {
    const mine = pool.filter((l) => voiced(l, c)), left = mine.filter((l) => !heard.has(l.id));
    if (left.length) { pool = mine; fresh = left; } else if (mine.length) {
      const other = lines.filter((l) => l.who?.temper && !heard.has(l.id) && voiced(l, c) && fits({ who: { ...l.who, temper: null } }, c));
      if (!other.length) return mine.reduce((a, b) => (recent.lastIndexOf(b.id) < recent.lastIndexOf(a.id) ? b : a));
      fresh = other;
    }
  }
  // (All of their temper's heard lately: another temper's, if they could say it otherwise.)
  if (!fresh.length) fresh = lines.filter((l) => l.who?.temper && !heard.has(l.id) && fits({ who: { ...l.who, temper: null } }, c));
  // (All heard: the one heard longest ago.)
  if (!fresh.length) return pool.reduce((a, b) => (recent.lastIndexOf(b.id) < recent.lastIndexOf(a.id) ? b : a));
  const weighted = fresh.flatMap((l) => (l.who && Object.keys(l.who).some((k) => k !== "you") ? [l, l, l] : [l]));
  return pickOf(weighted, ...seedOf(ctx, c, ...seed));
}
//: Whether they (or you, for a line of yours) are the one recorded saying it.
const voiced = (line, c) => { const by = CLIPS.get(line.id); return Boolean(by && (by[c.voice] || PLAYERS.some((k) => by[k]))); };
//: Whether people here are heard: every voice with recordings of its own.
export const aloud = () => Boolean(VOICES?.own && CLIPS.size);
//: Of several talks, those this voice has; all of them where it has none.
const theirs = (list, has) => { const mine = VOICES?.own ? list.filter(has) : list; return mine.length ? mine : list; };
function out(line, ctx = {}) {
  if (!line) return null;
  const slots = ctx.slots || {}, link = ctx.link;
  let text = line.t.replace(/\{(\w+)\}/g, (all, k) => {
    if (k === "link" && link) return `[[${link}]]`;
    if (k === "Link" && link) return `[[${link.charAt(0).toUpperCase()}${link.slice(1)}]]`;
    return slots[k] ?? all;
  });
  return { id: line.id, text, ...(line.text_only ? { textOnly: true } : {}), ...(line.beat !== undefined ? { beat: line.beat } : {}), ...(ctx.part ? { part: ctx.part } : {}) };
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
//: At most so many at once, and the way out (three.mjs, which also says which).
export { MOST };
//: Politest first, most aggressive last; of one tone, as they were written.
const WORST = { threaten: 1, rob: 2, attack: 3 };
export const byTone = (hints) => hints.map((h, i) => [h, i]).sort(([a, i], [b, j]) => (a.tone ?? 3) - (b.tone ?? 3) || (WORST[a.does] || 0) - (WORST[b.does] || 0) || i - j).map(([h]) => h);
const SAY = (who) => script().choices?.[who] || [];
//: What can be done with ``who`` (a list of choices.txt). ``can(deed)``: whether it can really be done here; ``flags``: {wronged, heat}.
export function choicesFor(set, person, ctx = {}, { can = () => false, flags = {} } = {}) {
  const c = who(person, ctx);
  return SAY(set).filter((h) => (!h.if || flags[h.if]) && (!h.does || can(h.does))).map((h) => {
    const said = out(choose(h.you.length ? h.you : h.does === "go" ? script().leave.you : [], c, ctx, h.id), ctx);
    return { id: h.id, word: h.word, tone: h.tone, does: h.does || null, ...(h.if ? { if: h.if } : {}), say: said?.text || "", said };
  });
}
//: What they say first, where who they are has words of its own (an officer, a guard); else null.
export function firstOf(set, person, ctx = {}) { const l = script().first?.[set]; return l ? out(choose(l, who(person, ctx), ctx, set, "first"), ctx) : null; }
//: Their answer to it, in their temper; null where there is none (a punch is answered with more than words).
export function answerChoice(set, id, said, person, ctx = {}) {
  const h = SAY(set).find((q) => q.id === id), lines = h?.replies.length ? h.replies : h?.does === "go" ? script().leave.replies : [];
  return lines.length ? out(choose(lines, who(person, ctx), ctx, id), ctx) : null;
}
const findTalk = (state) => (state.kind === "call" ? script().calls : script().talk).find((t) => t.id === state.topic);

//: The hints at a node: its own (the player's line already chosen, so it can be shown), and a way to leave.
function hintsAt(state, topic, c, ctx) {
  let list = topic.hints;
  for (const i of state.path) list = list[i]?.then || [];
  if (!list.length) return [];
  // (What each would have you say is settled now, so what is shown is what is said.)
  state.offers = {};
  const offer = (id, line) => { state.offers[id] = out(line, ctx); return state.offers[id].text; };
  const hints = list.map((h) => ({ id: h.id, word: h.word, tone: h.tone, does: h.does || null, say: offer(h.id, choose(h.you, c, ctx, h.id)) }));
  hints.push({ id: "leave", word: state.kind === "call" ? "Hang up" : "Leave", tone: 3, say: offer("leave", choose(script().leave.you, c, ctx, "leave-you")) });
  return byTone(hints);
}

function start(kind, topic, c, ctx) {
  const state = { kind, topic: topic.id, path: [], seed: ctx.seed ?? 0, turn: ctx.turn ?? 0, c, weather: ctx.weather, hour: ctx.hour, slots: ctx.slots, recent: [...(ctx.recent || [])] };
  const line = out(choose(topic.open, c, ctx, topic.id), ctx);
  state.recent.push(line.id);
  const hints = hintsAt(state, topic, c, ctx);
  return { line, hints, ends: !hints.length, state };
}

//: What you could get somebody talking of, by its name on a choice: one that goes with the weather, the hour and them (``topic`` of the
//: script), or null. "Small talk" was the same two words to everybody.
const SUBJECTS = { food: "Talk food", fog_karl: "Talk fog", neighbors: "Talk neighbors", rent: "Talk rent", money: "Talk money", weekend: "Talk weekend", work: "Talk work", vote: "Talk politics", car_noise: "Talk cars", band: "Talk music",
  lotto: "Talk lottery", chess_man: "Talk chess", art_buy: "Talk art", phone_mom: "Talk family", audition: "Talk acting", yard_gnome: "Talk gnomes" };
export function subjectFor(person, ctx = {}) {
  const c = who(person, ctx), list = script().talk.filter((t) => SUBJECTS[t.id] && allows(t, c, ctx) && !t.open.some((l) => (ctx.recent || []).includes(l.id))); if (!list.length) return null;
  // (Each subject is recorded in two or three voices. One they have no recording of was answered by a caption and silence: 2 January 2027.)
  const said = aloud() ? list.filter((q) => q.open.some((l) => voiced(l, c))) : list; if (!said.length) return null;
  const t = pickOf(said.flatMap((q) => (q.when ? [q, q, q] : [q])), ...seedOf(ctx, c, "subject"));
  return { topic: t.id, word: SUBJECTS[t.id] };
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
      // (And one of theirs heard before sooner than one nobody hears.)
      const own = (t) => t.open.some((l) => voiced(l, c)), pool = theirs(fresh.some(own) || (fresh.length && !aloud()) ? fresh : open, own).flatMap((t) => (t.when ? [t, t, t] : [t]));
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
  // (Two different questions under one word, "Where's your mom?" and "Is that your dad?": each has its answers, ``to``.)
  const nth = hint ? hint.you.findIndex((l) => l.id === said.id) + 1 : 0, meant = hint?.replies.filter((l) => !l.to || l.to === nth);
  const line = out(choose(meant?.length ? meant : hint ? hint.replies : L.replies, c, ctx, hintId), ctx);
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
  const e = pickOf(theirs(fresh.length ? fresh : list, (q) => q.turns.every((t) => voiced(t, t.s === "a" ? A : B))), ...seedOf(ctx, A, B.id, "over"));
  return { id: e.id, turns: e.turns.map((t) => ({ speaker: t.s, ...out(t, ctx) })) };
}

//: What the calls are written for: what somebody is doing while they are on the telephone.
export const DOING = ["late_work", "home_beaten", "smoke", "bus_stop", "on_bus", "crossing", "line_food", "eating_alone", "carrying", "lost_car", "parked_car", "ticket", "dog", "running", "gym",
  "pushing_child", "bike_lock", "outside_bar", "drunk_home", "bench", "delivering", "cab", "sweeping", "building_site", "guard", "closing_shop", "walking", "waiting", "watching_trouble", "shaken"];
//: What can have just happened to somebody who is "shaken": the calls say which (``event``).
export const SHAKEN = ["shoved", "hit", "car", "soaked", "shots"];
const TRADE = { street_cleaner: "sweeping", construction: "building_site", security_guard: "guard", night_auditor: "guard", parking_attendant: "guard", delivery_driver: "delivering", mail_carrier: "delivering", taxi_driver: "cab" };
const COUNTER = new Set(["clerk", "grocer", "barista", "baker", "stylist", "laundry_attendant", "attendant", "pharmacist", "pharmacy_tech", "bartender", "server"]);
//: What they are doing, by what their day says of them ({activity, moving, speed, gesture, carrying, person,
//: dog, child}). ``kindAt(entry)``: the kind of place they are outside or in ("bar", "gym", "food"...), where known.
export function doingOf(e = {}, { hour = 12, kindAt = () => null, dogOf = null } = {}) {
  const a = String(e.activity || "").toLowerCase(), p = e.person || {}, role = p.job?.role || p.job || p.role, late = hour >= 21.5 || hour < 4, at = kindAt(e), share = (n, k) => hash32(String(p.id ?? e.id), k) % n;
  if (e.down || /hurt|running from|fleeing|talking with you/.test(a)) return null;
  if (/watch(ing)? (the|a|what)|crash|fight/.test(a)) return "watching_trouble";
  if (/locking the bicycle/.test(a)) return "bike_lock";
  if (/ at work$/.test(a)) return TRADE[role] || null;
  if (/on a break/.test(a)) return at === "bar" ? "outside_bar" : "smoke";
  if (/behind the counter/.test(a)) return (hour >= 20 || hour < 2) && COUNTER.has(role) ? "closing_shop" : null;
  if (/waiting to cross|legal crossing/.test(a)) return "crossing";
  if (/waiting to get into/.test(a)) return !at || at === "food" || at === "bar" ? "line_food" : "waiting";
  if (/waiting for a taxi/.test(a)) return late ? "outside_bar" : "waiting";
  if (/^waiting for the /.test(a)) return "bus_stop";
  if (/at a table/.test(a)) return "eating_alone";
  if (e.gesture?.kind === "sit" || /bench/.test(a)) return e.indoors ? "eating_alone" : "bench";
  if (e.child) return "pushing_child";
  if (e.dog || dogOf?.(e)) return "dog";
  if (e.moving && ((e.speed || 0) > 2.2 || /jog|running/.test(a))) return "running";
  if (/back to the car/.test(a)) return share(3, "ticket") ? "lost_car" : "ticket";
  if (/^to (sport|gym)/.test(a) || at === "gym") return "gym";
  if (e.carrying) return "carrying";
  if (/^to work/.test(a)) return "late_work";
  if (/^to home|heading home/.test(a)) return late && share(3, "drink") ? "drunk_home" : "home_beaten";
  if (e.moving) return "walking";
  if (at === "bar" && (hour >= 18 || hour < 3)) return "outside_bar";
  return /^waiting|^$|looking|passing/.test(a) ? "waiting" : null;
}

export function phoneMonologue(person, ctx = {}) {
  const c = who(person, ctx), all = script().monologues, heard = new Set(ctx.recent || []);
  if (c.age < 18) return null;
  const by = (want) => all.filter((m) => m.doing === want && (!m.event || m.event === ctx.event) && (!m.types || m.types.includes(c.type)));
  const list = ctx.doing ? by(ctx.doing) : [...by("walking"), ...by("waiting")];
  // (All of them heard this hour: nobody makes the same call twice in your hearing.)
  const fresh = list.filter((m) => !heard.has(m.lines[0].id));
  if (!fresh.length) return null;
  const m = pickOf(theirs(fresh, (q) => q.lines.every((l) => voiced(l, c))).flatMap((q) => (q.types ? [q, q, q] : [q])), ...seedOf(ctx, c, "mono"));
  return { id: m.id, doing: m.doing, lines: m.lines.map((l) => out(l, ctx)), stare: out(m.stare, ctx), close: out(m.close, ctx) };
}

//: Where a thing done has no words of its own: the nearest that has.
const LIKE = { bump_again: "bump", honk_long: "honk", bumped: "punched", car_block: "block_car", weapon_out: "gun_out", after_shot: "shot", down_you: "down", ran_over: "crash", chase: "police_about" };
//: Every line there is for it, for fetching their recordings beforehand.
export const reactLines = (kind) => script().react[kind] || script().react[LIKE[kind]] || [];
export const reactKinds = () => Object.keys(script().react).filter((k) => k !== "kid");
export function react(kind, person, ctx = {}) {
  const c = who(person, ctx), all = script().react;
  return out(choose(all[c.age < 13 ? "kid" : kind] || all[LIKE[kind]], c, ctx, kind), ctx);
}

// ---- in passing (docs/197) ---------------------------------------------------------------------------
// What somebody says of what you do as you go by, or do to them: a sound, or one to four words (``short`` in the script,
// tools/npc-voices/src/short.txt), by how bad it was (0 hardly anything .. 3 dreadful) and by their temper. react() is for
// a talk: nobody says a whole witty line at a shoulder that brushes theirs.

export const PASSING_WORDS = 4;
//: How many words it is: what has a letter or a figure in it.
export const wordsIn = (text) => String(text).split(/\s+/).filter((w) => /[a-z0-9]/i.test(w)).length;
//: A nuisance and no more: everybody's own annoyance ("any") goes with these.
const NUISANCE = new Set(["bump", "bump_again", "run_past", "jump", "block", "too_close", "bad_park", "cut_in", "bike_walk", "walk_off", "litter"]);
export const passingKinds = () => Object.keys(script().short);
//: The phrases there are for it, from whoever.
export const passingLines = (kind) => { const all = script().short; return [...(all[kind] || []), ...(NUISANCE.has(kind) ? all.any : [])]; };
//: The recording ``voice`` has of these words: made for it, or wherever else the script has the same; null for none. (What was said in
//: a calm talk is not used for a cry.)
function heardAs(l, voice, grade) {
  const has = (id) => { const by = CLIPS.get(id); return Boolean(by && (!VOICES?.own || by[voice])); };
  return [l.id, ...(l.also || []), ...(grade < 2 ? l.mild || [] : [])].find(has) || null;
}
//: One of them: {id, text, kind, grade}. ``since(text)``: how long ago (s) it was last said near you, by them or by anybody (Infinity:
//: never): what has just been said is not said again. Somebody who has it recorded says that; all of those said lately: one that is read.
export function passing(kind, person, { grade = 1, seed = 0, turn = 0, since = () => Infinity, again_s = 150 } = {}) {
  const c = who(person, {}), child = c.age < 13, all = passingLines(child ? "kid" : kind).filter((l) => fits(l, c)); if (!all.length) return null;
  // (Nothing for just this grade: the nearest there is.)
  const off = (l) => Math.min(...l.g.map((g) => Math.abs(g - grade))), near = Math.min(...all.map(off)), pool = all.filter((l) => off(l) === near);
  const fresh = pool.filter((l) => since(l.t) > again_s), list = fresh.length ? fresh : [pool.reduce((a, b) => (since(b.t) > since(a.t) ? b : a))];
  const made = list.map((l) => [l, heardAs(l, c.voice, grade)]), told = made.filter(([, id]) => id), own = new Set(script().short[kind] || []);
  const [l, id] = pickOf((told.length ? told : made).flatMap((q) => (own.has(q[0]) ? [q, q, q] : [q])), String(seed), String(turn), c.id, kind, "passing");
  return { id: id || l.id, text: l.t, kind, grade };
}
//: Whether somebody says anything at all: of a small thing mostly not, and by who they are. Always the same answer for one ``seed``.
const OFTEN = [0.22, 0.62, 1, 1], SELDOM = { brush: 0.45, drive_by: 0.6, queue: 0.6, light: 0.6, carry: 0.6, wet: 0.8 }, SHORT_FUSE = { hothead: 1.35, chatty: 1.15, nervous: 1.1, joker: 0.9, cold: 0.65 };
export function speaksUp(kind, grade, person = {}, seed = 0) {
  if (grade >= 2) return true;
  const p = OFTEN[Math.max(0, grade)] * (SELDOM[kind] ?? 1) * (SHORT_FUSE[temperOf(person)] ?? 1) * (person.mood === "cross" ? 1.2 : 1);
  return hash32(String(person.id), kind, String(seed), "speaks up") % 1000 < p * 1000;
}

// ---- counters and officials --------------------------------------------------------------------------

export function clerkSay(kind, moment, ctx = {}) {
  const all = script().clerk;
  let list = all[kind]?.[moment]?.length ? all[kind][moment] : all.any[moment] || [];
  if (!list.length) return null;
  if (!ctx.link) list = list.filter((l) => !/\{link\}/i.test(l.t));
  const hour = ctx.hour ?? 12;
  const greet = hour < 5 ? "Hi there" : hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const c2 = { ...ctx, slots: { greet, ...(ctx.slots || {}) } };
  return out(choose(list, who(ctx.person || { id: `clerk:${ctx.place ?? kind}` }, ctx), c2, kind, moment), c2);
}

//: Whoever speaks in one of these parts has the voice of the trade, whatever else is known of them (a line's ``part``).
const PARTS = { police: "police", ambulance: "medical", doctor: "medical" }, TRADES = { ...PARTS, patrol: "police", officer: "police", medic: "medical", paramedic: "medical", banker: "medical" };
const IN_PASSING = new Set(["witness.run", "witness.freeze", "police.notice", "police.bystander"]);
export function serviceSay(role, moment, ctx = {}) {
  let list = script().service[role]?.[moment];
  if (!list) return null;
  // (Said as they run or as you go by, and not to talk with you: the short ones.)
  if (IN_PASSING.has(`${role}.${moment}`)) { const few = list.filter((l) => wordsIn(l.t) <= PASSING_WORDS); if (few.length > 3) list = few; }
  if (PARTS[role]) ctx = { ...ctx, part: PARTS[role] };
  return out(choose(list, who(ctx.person || { id: `${role}:${ctx.place ?? ""}` }, ctx), ctx, role, moment), ctx);
}

//: A recorded line for something that has none of its own, out of those that fit (by their words): a price taken or
//: refused, a shrug, a goodbye. Unrecorded words of yours were shown and never heard (talk-run.mjs).
const FITS = { take: [() => script().service.you?.deal, /^(Done|Good enough|Deal\.|Fine\. Take)/], refuse: [() => script().service.you?.no, /^(Not for that|Nope|I've had better)/], bye: [() => script().leave.you, /./],
  done: [() => script().leave.done, /./], shrug: [() => script().leave.replies, /^(Wow\. Fine|Typical|See if I care)/], move: [() => script().talk.flatMap((t) => t.hints.flatMap((h) => h.you)), /^Move over\.$/] };
export function fitting(what, person, ctx = {}) { const [from, words] = FITS[what], list = (from() || []).filter((l) => words.test(l.t)); return list.length ? out(choose(list, who(person, ctx), ctx, "fits", what), ctx) : null; }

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
  // (Another way of writing the same thing has the hints of the first.)
  const asks = (t.hints.length ? t : all.find((q) => q.event === t.event && q.hints.length) || t).hints;
  state.offers = Object.fromEntries(asks.map((h) => [h.id, out(choose(h.you, c, state, h.id), state)]));
  const hints = byTone(three(asks.map((h) => ({ id: h.id, word: h.word, tone: h.tone, say: state.offers[h.id].text })), { set: "text", seed: `${state.seed}|${state.turn}|${t.id}` }));
  return { id: t.id, event: t.event, messages: t.msgs.map((m) => out(m, ctx)), hints, ends: !hints.length, state };
}

export function answerText(state, hintId) {
  const h = script().text[state.kind].filter((x) => x.event === state.event).flatMap((x) => x.hints).find((x) => x.id === hintId);
  if (!h) throw new Error(`npc-script: no hint ${hintId} here`);
  return { said: state.offers[hintId], line: out(choose(h.replies, state.c, state, h.id), state), hints: [], ends: true };
}

// ---- voices ------------------------------------------------------------------------------------------

export const ageBand = (age) => (age < 25 ? "young" : age >= 60 ? "old" : "adult");

//: The voice a person always has: of their sex, of their age band where one is, and a little
//: faster or slower than it was recorded (``rate``, for the player), so fewer sound alike.
export function voiceFor(person = {}, part = null) {
  if (!VOICES) return null;
  if (person.id === "!you") return playerVoice(person.sex);
  if (person.face && VOICES.voices[person.face]) return { key: person.face, voice: VOICES.voices[person.face], rate: 1 };
  // (One of the known faces: the voice that is theirs and nobody else's.)
  if (person.voice && VOICES.voices[person.voice]) return { key: person.voice, voice: VOICES.voices[person.voice], rate: 1 };
  const sex = sexOf(person), band = ageBand(ageOf(person));
  const all = Object.entries(VOICES.voices).filter(([, v]) => v.sex === sex && !v.player);
  const trade = part || TRADES[person.job?.role || person.job] || TRADES[person.role], cast = VOICES.own ? all.filter(([, v]) => !v.face) : all;
  const main = cast.filter(([, v]) => v.core || v.tempers);
  const near = main.filter(([, v]) => v.age === band), temper = VOICES.own ? steadyTemper(person) : null;
  const want = trade ? cast.filter(([, v]) => v.trades?.includes(trade)) : ageOf(person) < 13 ? cast.filter(([, v]) => v.age === "child") : near.filter(([, v]) => v.tempers?.includes(temper));
  const pool = want.length ? want : near.length ? near : main.length ? main : all;
  if (!pool.length) return null;
  const [key] = pickOf(pool, String(person.id), "voice");
  const kid = ageOf(person) < 13 && !VOICES.own ? 1.1 : 1;
  const rate = Math.round(kid * (0.965 + (hash32(String(person.id), "rate") % 8) / 100) * 1000) / 1000;
  return { key, voice: VOICES.voices[key], rate };
}

//: The sliders that came with the voices (voice-sliders.mjs), or null.
export const slidersOf = () => (VOICES?.own && VOICES.moments ? VOICES : null);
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
  if (!by[key] && VOICES.own) return null;          // (said by them or by nobody)
  if (!by[key]) {
    // Not recorded by them: the nearest that was, of their sex first, then of their age.
    const want = VOICES.voices[key] || {};
    const score = (k) => (VOICES.voices[k].sex === want.sex ? 2 : 0) + (VOICES.voices[k].age === want.age ? 1 : 0);
    const made = Object.keys(by).sort((a, b) => score(b) - score(a) || (a < b ? -1 : 1));
    key = made[0];
  }
  const clip = by[key], meta = PACK_META.get(clip.pack)?.[lineId];
  return { ...clip, jaw: meta?.jaw ?? null, words: meta?.words ?? null, moment: clip.moment ?? null, voice: key };
}
