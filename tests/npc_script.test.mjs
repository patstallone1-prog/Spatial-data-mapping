// The people's script (docs/163, docs/179): every place the game asks for words has its full number of
// them, people are short, rude about as often as people are, and never polite by habit; every talk ends,
// every choice is a deed with a tone, politest first, and the same seed says the same.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { CLERK_KINDS } from "../docs/city/clerk.mjs";
import { COURT_ROLES } from "../docs/city/court-words.mjs";
import * as S from "../docs/city/npc-script.mjs";

const script = JSON.parse(fs.readFileSync(new URL("../docs/city/npc-script.json", import.meta.url)));
S.setScript(script);

const npc = [], every = [];
(function walk(v, key) {
  if (Array.isArray(v)) return v.forEach((x) => walk(x, key));
  if (!v || typeof v !== "object") return;
  if (typeof v.t === "string") { every.push(v); if (key !== "you") npc.push(v); return; }
  for (const [k, x] of Object.entries(v)) if (k !== "short") walk(x, k);          // (what is said in passing: tests/short_talk.test.mjs)
})(script, "");

//: A choice's name: what you DO, in one or two plain words, and how it is done (1 kind .. 5 violent).
const named = (h) => /^[A-Z][a-z]+( [a-z]+)?$/.test(h.word) && [1, 2, 3, 4, 5].includes(h.tone);
const NOT_A_DEED = /^(what|who|where|why|how|him|her|me|you|mine|when|yes|no|sure|this|that|it)$/i;
const SLOTS = new Set(["name", "greet", "link", "Link", "lawyer", "title", "firm", "charge", "when", "odds", "evidence", "court", "outcome",
  "place", "pay", "hours", "bonus", "minutes", "seconds", "amount", "car", "thing", "price", "spot", "state"]);
const BANNED = [/how can i help/i, /absolutely(?! not)/i, /of course!/i, /certainly/i, /happy to/i, /great question/i, /have a wonderful/i, /as an ai/i, /i understand/i, /i appreciate/i,
  /\b(buddy|pal)\b/i, /watch where you/i, /piece of work/i, /do i look like/i, /^look, i/i, /well, well/i, /swear to god/i, /[*#_\[\]<>]/];
//: What nobody says here: no slurs, nothing sexual, no faiths, no real companies or people (the sieve has the long list).
const NEVER = [/\b(retard|fag|faggot|tranny|spic|chink|gook|kike|nigg\w*|wetback|cunt|whore|slut|bitch)\b/i, /\b(jew|muslim|christian|mexican|chinese|asian|immigrant)s?\b/i, /\b(sex|naked|porn|rape)\b/i, /\b(uber|lyft|google|tesla|starbucks|walgreens|safeway|amazon|facebook|instagram|trump|biden)\b/i];
const ROUGH = /\b(fuck\w*|shit\w*|bullshit|asshole\w*|ass|dumbass|jackass|smartass|goddamn\w*|damn\w*|dammit|hell|bastard\w*|son of a bitch|prick\w*|dick\w*|crap\w*|piss\w*|dipshit)\b/i;
const POLITE = /\b(sorry|thanks|thank you|please|okay|hon|dear)\b/i;
const count = (t) => t.split(/\s+/).length;
//: The lines of a part of the script, and how it measures against docs/179 section 1.
const linesIn = (v, key = "", out = []) => { if (Array.isArray(v)) v.forEach((x) => linesIn(x, key, out)); else if (v && typeof v === "object") { if (typeof v.t === "string") { if (key !== "you" && v.who?.you !== "f") out.push(v); } else for (const [k, x] of Object.entries(v)) linesIn(x, k, out); } return out; };
const measure = (lines) => { const n = lines.length, w = lines.map((l) => count(l.t)).sort((a, b) => a - b); return { n, rough: lines.filter((l) => ROUGH.test(l.t)).length / n, polite: lines.filter((l) => POLITE.test(l.t)).length / n, median: w[Math.floor(n / 2)], long: w.filter((x) => x > 16).length / n }; };
const { kid, ...toYou } = script.react, { you: mine, ...parts } = script.service;
//: What is said at a hearing (docs/201) is fixed: one sentence for each moment, in the court's own form, so it is not measured as talk.
//: city_court_session.test.mjs asks for all of it. What these had to say before is still theirs, and is.
const OLD = { judge: ["open", "verdict", "outburst"], bailiff: ["order"] }, HEARING = new Set();
for (const r of COURT_ROLES) { const { [r]: all } = parts; if (!all) continue; const kept = Object.fromEntries(Object.entries(all).filter(([m]) => OLD[r]?.includes(m))); for (const [m, l] of Object.entries(all)) if (!kept[m]) l.forEach((q) => HEARING.add(q)); if (OLD[r]) parts[r] = kept; else delete parts[r]; }
const PARTS = {
  reactions: toYou, robbery: { a: parts.robbed, b: parts.witness, c: parts.till }, police: parts.police, clerks: script.clerk, talk: script.talk.filter((t) => t.id !== "kid"), calls: script.monologues, overheard: script.overheard,
  officials: Object.fromEntries(Object.entries(parts).filter(([r]) => !["robbed", "witness", "till", "police", "favour", "serv", ...script.faces].includes(r))), faces: Object.fromEntries(script.faces.map((f) => [f, parts[f]])), choices: { all: script.choices, first: script.first },
};
const person = (i, more = {}) => ({ id: `npc:${i}`, sex: i % 2 ? "f" : "m", age: 10 + (i * 7) % 75, tone: S.TONE_FAMILIES[i % 4], ...more });

test("lines: ids once each, known slots, marked text-only, no assistant talk", () => {
  assert.ok(npc.length >= 1200, `${npc.length} lines`);
  assert.equal(new Set(every.map((l) => l.id)).size, every.length);
  for (const l of every) {
    const slots = [...l.t.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    for (const s of slots) assert.ok(SLOTS.has(s), `${s} in ${l.t}`);
    assert.equal(Boolean(l.text_only), slots.length > 0, l.t);
    for (const b of BANNED) assert.ok(!b.test(l.t), l.t);
  }
});

test("lines open in many ways", () => {
  const first = new Map();
  for (const l of npc) { const w = l.t.split(/\s+/)[0].replace(/[^\w']/g, "").toLowerCase(); first.set(w, (first.get(w) || 0) + 1); }
  for (const [w, n] of first) assert.ok(n <= npc.length / (["i", "you"].includes(w) ? 14 : 25), `${n} lines begin "${w}"`);
});

test("every place has its full number of different things to say", () => {
  const short = [], want = (where, list, n) => { if ((list?.length || 0) < n) short.push(`${where}: ${list?.length || 0} of ${n}`); };
  const tempers = (k, n) => { for (const t of S.TEMPERS) want(`react ${k} ${t}`, script.react[k]?.filter((l) => l.who?.temper?.includes(t)), n); };
  for (const k of ["bump", "bump_again", "shove", "block", "stare", "follow", "too_close", "run_past", "honk", "honk_long", "near_miss", "splash", "block_car", "car_block", "bad_park", "doorway", "film", "cut_in", "queue", "light", "crash", "fight", "dog",
    "window", "eavesdrop", "interrupt_call", "jump", "fall", "wet", "bike_walk", "walk_off", "litter", "carry", "yard", "known_friend", "known_cool", "known_sore", "known_scared", "known_owes"]) tempers(k, 8);
  for (const k of ["gun_out", "weapon_out", "shot", "after_shot", "fist", "punched", "down", "down_you", "sidewalk_car", "ran_over", "blood", "chase", "police_about", "arrest"]) tempers(k, 6);
  want("react kid", script.react.kid, 25);
  for (const [r, ms] of [["robbed", ["comply", "freeze", "flee", "fight", "nothing", "call", "after"]], ["witness", ["run", "freeze", "call"]], ["till", ["comply", "freeze", "flee", "fight", "empty", "taken", "call"]]]) for (const m of ms) want(`${r} ${m}`, parts[r][m], 34);
  for (const m of ["notice", "stop", "ticket", "warning", "search", "found", "clean", "chase", "chase_car", "losing", "lost", "corner", "hands_up", "gun", "arrest", "car_ride", "letting_go", "radio_call", "radio_chase", "radio_lost", "backup", "bystander"]) want(`police ${m}`, parts.police[m], 30);
  for (const kind of [...Object.keys(CLERK_KINDS), "any"]) for (const m of ["greet", "how", "hurry", "chat", "bye", "soldout", "notmine", "closing", "id"]) if (m !== "id" || ASKS_ID.includes(kind)) want(`clerk ${kind} ${m}`, script.clerk[kind]?.[m], 8);
  assert.equal(Object.values(PARTS.officials).flatMap((r) => Object.values(r)).length, 28);
  for (const [r, ms] of Object.entries(PARTS.officials)) for (const [m, list] of Object.entries(ms)) want(`${r} ${m}`, list, 14);
  for (const f of script.faces) for (const [m, list] of Object.entries(parts[f])) want(`${f} ${m}`, list, 6);
  assert.ok(script.talk.length >= 60);
  const tree = (id, hints) => { for (const h of hints) { want(`talk ${h.id}`, h.replies, 8); want(`talk ${h.id} you`, h.you, 2); tree(id, h.then || []); } };
  for (const t of script.talk) { want(`talk ${t.id}`, t.open, 8); tree(t.id, t.hints); }
  for (const d of S.DOING) want(`calls ${d}`, script.monologues.filter((m) => m.doing === d), 5);
  assert.ok(script.monologues.length >= 210, `${script.monologues.length} calls`);
  assert.ok(script.overheard.length >= 148, `${script.overheard.length} talks`);
  assert.deepEqual(short, []);
});

test("the measures of docs/179: rough, short, and not polite", () => {
  for (const [part, of] of Object.entries(PARTS)) {
    const m = measure(linesIn(of)), at = `${part}: ${JSON.stringify(m)}`;
    assert.ok(m.polite < (part === "faces" ? 0.06 : 0.03), at);       // (Fiona says please, and means none of it.)
    assert.ok(m.median <= 8, at); assert.ok(m.long <= (part === "faces" || part === "calls" ? 0.05 : 0.03), at);
  }
  // (Everybody but the ones who may not: a judge, a bank, a clerk behind a counter, a child, Fiona.)
  for (const part of ["reactions", "robbery", "police", "talk"]) { const m = measure(linesIn(PARTS[part])); assert.ok(m.rough >= (part === "police" ? 0.13 : 0.22) && m.rough <= 0.37, `${part}: ${m.rough}`); }
  const all = measure(npc);
  assert.ok(all.polite < 0.02 && all.median <= 7 && all.long <= 0.025, JSON.stringify(all));
  for (const l of [...linesIn(kid), ...linesIn(script.talk.find((t) => t.id === "kid"))]) assert.ok(!ROUGH.test(l.t), l.t);
  for (const l of every) for (const b of NEVER) assert.ok(!b.test(l.t.replace(/son of a bitch/gi, "")), l.t);
});

test("no two lines share five words in a row, but where somebody says a thing again in one call or one talk", () => {
  const one = new Map(); for (const m of script.monologues) for (const l of [...m.lines, m.stare, m.close]) one.set(l, m); for (const o of script.overheard) for (const l of o.turns) one.set(l, o);
  const seen = new Map(), twice = [];
  for (const l of npc.filter((q) => q.who?.you !== "f" && !HEARING.has(q))) {
    const w = l.t.toLowerCase().match(/[a-z0-9']+/g) || [];
    for (let i = 0; i + 5 <= w.length; i += 1) { const g = w.slice(i, i + 5).join(" "), was = seen.get(g); if (was && was !== l && !(one.has(l) && one.get(l) === one.get(was))) twice.push(`${g}: ${was.t} / ${l.t}`); seen.set(g, l); }
  }
  assert.ok(twice.length <= npc.length / 400, `${twice.length}\n${twice.slice(0, 20).join("\n")}`);
});

test("every exchange offers named deeds and three replies, and ends", () => {
  const walk = (hints, at) => {
    assert.ok(hints.length >= 1 && hints.length <= 4, at);
    for (const h of hints) {
      assert.ok(named(h) && !NOT_A_DEED.test(h.word), `${at}: ${h.word}`);
      assert.ok(h.you.length >= 1 && h.replies.length >= 3, `${at}.${h.word}`);
      if (h.then) walk(h.then, `${at}.${h.word}`);
    }
  };
  assert.ok(script.talk.filter((t) => !t.only).length >= 25);
  for (const t of [...script.talk, ...script.calls]) { assert.ok(t.open.length >= 3, t.id); walk(t.hints, t.id); }
  for (const group of Object.values(script.text)) for (const t of group) for (const h of t.hints) assert.ok(named(h), h.word);
});

test("talks and calls run to an end, with a way to leave", () => {
  const drain = (first) => {
    let at = first, steps = 0;
    while (!at.ends) {
      assert.ok(at.hints.length >= 2 && at.hints.length <= 6);
      assert.ok(at.hints.every((h) => named(h) && h.say) && at.hints.every((h, i) => !i || h.tone >= at.hints[i - 1].tone));
      const h = at.hints[steps % at.hints.length];
      const next = S.answerTalk(at.state, h.id);
      assert.equal(next.said.text, h.say);
      assert.ok(next.line.text && next.line.id);
      at = next;
      assert.ok(++steps < 6);
    }
  };
  for (let i = 0; i < 600; i++) drain(S.openTalk({ person: person(i), weather: ["fog", "wind", "rain", "sun", "clear"][i % 5], hour: i % 24, seed: i }));
  for (const c of script.calls) for (let i = 0; i < 20; i++) drain(S.phoneCall(c.id, { seed: i }));
  for (const t of script.talk) drain(S.openTalk({ person: person(1, { age: 30 }), topic: t.id, seed: 3 }));
});

test("children only ever say the children's lines", () => {
  for (let i = 0; i < 40; i++) assert.equal(S.openTalk({ person: person(i, { age: 9 }), seed: i }).state.topic, "kid");
  assert.equal(S.phoneMonologue(person(1, { age: 9 })), null);
});

test("the same seed gives the same talk, and lines lately heard are passed over", () => {
  const args = { person: person(3), weather: "fog", hour: 9, seed: 42 };
  assert.deepEqual(S.openTalk(args).line, S.openTalk(args).line);
  const first = S.react("bump", person(3), { seed: 1 });
  assert.notEqual(S.react("bump", person(3), { seed: 1, recent: [first.id] }).id, first.id);
});

test("a call is chosen by what its speaker is doing, and is not made twice in your hearing", () => {
  const E = (activity, more = {}) => ({ id: "x", activity, person: { id: "x", age: 30, role: "clerk", ...more.person }, ...more });
  for (const [e, hour, want] of [[E("to work", { moving: true }), 9, "late_work"], [E("on a break"), 12, "smoke"], [E("waiting for the 30"), 9, "bus_stop"], [E("waiting for a legal crossing"), 9, "crossing"], [E("to home", { moving: true }), 18, "home_beaten"],
    [E("street sweeper at work", { person: { id: "x", role: "street_cleaner" } }), 9, "sweeping"], [E("construction worker at work", { person: { id: "x", role: "construction" } }), 9, "building_site"], [E("to errand", { moving: true, carrying: true }), 12, "carrying"], [E("to meal", { moving: true }), 12, "walking"],
    [E("behind the counter"), 21, "closing_shop"], [E("behind the counter"), 12, null], [E("talking with you"), 12, null], [E("waiting to get into Rosa's (it is full)"), 19, "line_food"], [E("passing by", { moving: true, speed: 3 }), 9, "running"]]) {
    assert.equal(S.doingOf(e, { hour }), want, e.activity);
  }
  const heard = [];
  for (let i = 0; i < 7; i += 1) {
    const m = S.phoneMonologue(person(i, { age: 30 }), { doing: "bus_stop", seed: i, recent: heard });
    assert.equal(m.doing, "bus_stop"); assert.ok(m.lines.length >= 5 && m.lines.length <= 9, m.id); assert.ok(m.stare.text && m.close.text);
    assert.ok(!heard.includes(m.lines[0].id)); heard.push(...m.lines.map((l) => l.id));
  }
  assert.equal(S.phoneMonologue(person(1, { age: 9 }), { doing: "bus_stop" }), null);
  // (Somebody something has just happened to tells of that, and of nothing else.)
  for (const event of S.SHAKEN) for (let i = 0; i < 6; i += 1) { const m = S.phoneMonologue(person(i, { age: 30 }), { doing: "shaken", event, seed: i }); assert.equal(script.monologues.find((q) => q.id === m?.id)?.event, event); }
});

test("what is said to what you do comes in their temper, and is not said twice in an hour", () => {
  for (let i = 0; i < 60; i += 1) { const p = person(i, { age: 40 }), l = S.react("bump", p, { seed: i }), row = script.react.bump.find((q) => q.id === l.id); assert.ok(!row.who?.temper || row.who.temper.includes(S.temperOf(p)), l.text); assert.equal(S.temperOf(p), S.temperOf(p)); }
  const heard = [], p = person(5, { age: 40 });
  for (let i = 0; i < 40; i += 1) { const l = S.react("bump", p, { seed: 7, recent: heard }); assert.ok(!heard.includes(l.id), `${i}: ${l.text}`); heard.push(l.id); }
  for (const kind of S.reactKinds()) for (let i = 0; i < 20; i += 1) assert.ok(S.react(kind, person(i), { seed: i }).text);
});

test("overheard and officials", () => {
  for (const e of script.overheard) assert.ok(e.turns.length >= 2 && e.turns.length <= 11, e.id);
  for (let i = 0; i < 100; i++) assert.ok(S.overheard(person(i, { age: 30 }), person(i + 1, { age: 40 }), { seed: i }).turns.length >= 2);
  for (const [role, moments] of Object.entries(script.service)) for (const m of Object.keys(moments)) assert.ok(S.serviceSay(role, m, { slots: {} }), `${role}.${m}`);
});

const ASKS_ID = ["bar", "fuel", "grocery", "liquor", "pharmacy", "phone_store"];
test("a clerk speaks for their own shop, whatever the moment", () => {
  for (const kind of Object.keys(CLERK_KINDS)) for (const m of ["greet", "how", "hurry", "chat", "bye", "soldout", "notmine", "closing", "id"]) for (let i = 0; i < 6; i += 1) {
    if (m === "id" && !ASKS_ID.includes(kind)) { assert.equal(S.clerkSay(kind, m, { hour: 9, place: i, seed: i }), null, kind); continue; }
    const l = S.clerkSay(kind, m, { hour: 9, place: i, seed: i });
    assert.ok(script.clerk[kind][m].some((q) => q.id === l.id), `${kind} ${m}: ${l.text}`);
  }
});

test("texts keep the city's message slots, and their hints answer", () => {
  const slots = Object.fromEntries([...SLOTS].map((s) => [s, `<${s}>`]));
  const used = new Set();
  for (const [kind, group] of Object.entries(script.text)) {
    for (const t of group) {
      for (const m of t.msgs) for (const x of m.t.matchAll(/\{(\w+)\}/g)) used.add(x[1]);
      for (const h of t.hints) assert.ok(h.replies.length >= 2, `${kind} ${h.word}`);
      const msg = S.textMessage(kind, { event: t.event, slots, seed: 5 });
      for (const h of msg.hints) assert.ok(S.answerText(msg.state, h.id).line.text);
    }
  }
  for (const s of ["name", "lawyer", "title", "firm", "charge", "when", "odds", "evidence", "court", "place", "pay", "hours", "bonus", "minutes", "seconds"]) {
    assert.ok(used.has(s) || script.text.lawyer.some((t) => t.hints.some((h) => h.replies.some((r) => r.t.includes(`{${s}}`)))), s);
  }
});

test("voices match the person and stay theirs", () => {
  const voices = Object.fromEntries(["f", "m"].flatMap((sex) => ["young", "adult", "old"].map((age) => [`${sex}_${age}`, { sex, age, core: true }])));
  S.setVoices({ voices, packs: [{ name: "p", voice: "f_adult", ids: ["x"], at: [0, 1.5] }] });
  for (let i = 0; i < 100; i++) {
    const p = person(i), v = S.voiceFor(p);
    assert.equal(v.voice.sex, p.sex);
    assert.equal(v.voice.age, S.ageBand(p.age));
    assert.deepEqual(S.voiceFor(p), v);
  }
  assert.equal(S.clipFor("x", "m_old").voice, "f_adult");
  S.setVoices({ voices: { ...voices, me: { sex: "f", age: "adult", player: true } }, packs: [{ name: "p", voice: "f_adult", ids: ["x"], at: [0, 1.5] }] });
  assert.equal(S.playerVoice("female").key, "me");
  for (let i = 0; i < 100; i++) assert.notEqual(S.voiceFor(person(i)).key, "me");
  S.addPackMeta("p", { x: { jaw: "0990", words: [["hi", 0]] } });
  assert.equal(S.clipFor("x", "f_adult").jaw, "0990");
  assert.equal(S.clipFor("nothing", "f_adult"), null);
});

const INDEX = new URL("../docs/city/npc-voices.json", import.meta.url);
test("the recorded clips: each line that is voiced by two voices (the invented people's by whoever it is given to, docs/185), the player's by their own two", { skip: !fs.existsSync(INDEX) }, (t) => {
  const index = JSON.parse(fs.readFileSync(INDEX));
  const packs = index.parts ? index.parts.flatMap((f) => JSON.parse(fs.readFileSync(new URL(f, INDEX))).packs) : index.packs;
  // (From the store's own address Chrome gets no cross-origin header, and nobody is heard: src/smc/cloud/site.py.)
  assert.match(index.base, /^\/store\//, "asked for by the site's own address");
  const by = new Map();
  for (const p of packs) {
    assert.ok(index.voices[p.voice], p.voice);
    assert.equal(p.at.length, 2 * p.ids.length, p.name);
    p.ids.forEach((id) => by.set(id, [...(by.get(id) || []), p.voice]));
  }
  // (Recorded and not published yet: shown as text by the page, heard in Unreal from this machine; docs/163.)
  const waiting = JSON.parse(fs.readFileSync(new URL("npc-voices-waiting.json", INDEX)));
  for (const [id, voices] of Object.entries(waiting)) for (const v of voices) {
    assert.ok(index.voices[v], v); assert.ok(!by.get(id)?.includes(v), `${id} ${v} is published: take it off the list`);
    by.set(id, [...(by.get(id) || []), v]);
  }
  // (Texts are read, never voiced; neither is a line with a slot, or a picture for a word.)
  const lines = [], people = JSON.parse(fs.readFileSync(new URL("../docs/city/rules.json", import.meta.url))).contacts.people;
  const faces = new Map(script.faces.flatMap((f) => [...Object.values(script.service[f]).flat(), ...Object.values(script.amounts[people[f].buys])].map((l) => [l.id, people[f].voice])));
  (function walk(v, key, mine) {
    if (Array.isArray(v)) return v.forEach((x) => walk(x, key, mine));
    if (!v || typeof v !== "object") return;
    if (typeof v.t === "string") { if (!v.text_only && /[A-Za-z]/.test(v.t)) lines.push([v, mine || key === "you"]); return; }
    for (const [k, x] of Object.entries(v)) if (k !== "text" && k !== "amounts") walk(x, k, mine || key === "you");
  })(script, "", false);
  let due = 0;
  for (const [l, mine] of lines) {
    const voices = by.get(l.id) || [], face = faces.get(l.id);
    // (Written and not recorded yet: read as text until it is. What is recorded at all is recorded in full.)
    if (!voices.length) { due += 1; continue; }
    // (One of the known faces speaks in their own voice and no other.)
    if (index.own) { for (const v of voices) assert.equal(Boolean(index.voices[v].player), mine, l.t); if (face) assert.deepEqual(voices, [script.faces.find((f) => people[f].voice === face)]); continue; }
    if (face) { assert.deepEqual(voices, [face], `${l.id} ${l.t}`); continue; }
    assert.ok(voices.length >= 2, `${l.id} ${l.t}`);
    for (const v of voices) {
      assert.equal(Boolean(index.voices[v].player), mine, l.t);
      if (l.who?.sex) assert.equal(index.voices[v].sex, l.who.sex, l.t);
    }
  }
  t.diagnostic(`${due} of ${lines.length} lines have no recording yet`);
});

test("the known faces: every sum they can offer is a line, and their deed goes with a word of it", () => {
  const C = JSON.parse(fs.readFileSync(new URL("../docs/city/rules.json", import.meta.url))).contacts;
  assert.deepEqual(script.faces.slice().sort(), Object.keys(C.people).sort());
  for (const [kind, sums] of Object.entries(C.sums)) for (const n of sums) assert.ok(S.amountSay(kind, n, `$${n}`).id, `${kind} ${n}`);
  for (const f of script.faces) for (const m of ["greet_new", "greet", "who", "quote", "raise", "hold", "walk", "pay", "no", "nothing", "wrong_kind", "police", "weapon", "bye"]) assert.ok(script.service[f][m]?.length, `${f} ${m}`);
  for (const f of script.faces) for (const l of script.service[f].pay) assert.ok(l.beat !== undefined, l.t);
  for (const m of ["comply", "freeze", "flee", "empty"]) for (const l of script.service.till[m]) { assert.ok(l.beat !== undefined, l.t); assert.match(l.t.split(/\s+/)[l.beat], /^(open|there|take)/i); }
  const line = S.serviceSay("till", "comply", { seed: 1 }), at = S.beatAt(line, null, 3);
  assert.ok(at >= 0 && at < 3, `${at}`); assert.equal(S.beatAt({ text: "No beat here" }, null, 3), 0);
});

// Only where somebody would really ask (the coordinator, 2026-12-26: a bookshop asking for a licence
// throws you out of the world).
test("identification is asked for at six kinds of counter and nowhere else", () => {
  assert.deepEqual(Object.keys(script.clerk).filter((k) => script.clerk[k].id?.length).sort(), ASKS_ID);
});

test("an answer belongs to what was asked: two questions under one word have each their own", () => {
  const kid = script.talk.find((t) => t.id === "kid"), mom = kid.hints.find((h) => h.id === "kid.ask_parents");
  assert.ok(mom.replies.some((l) => l.to === 1) && mom.replies.some((l) => l.to === 2));
  const asked = new Set();
  for (let seed = 0; seed < 60; seed++) {
    const at = S.openTalk({ person: person(seed, { age: 9 }), seed }), next = S.answerTalk(at.state, "kid.ask_parents");
    const n = mom.you.findIndex((l) => l.id === next.said.id) + 1, line = mom.replies.find((l) => l.id === next.line.id);
    asked.add(n);
    assert.ok(!line.to || line.to === n, `${next.said.text} -- ${next.line.text}`);
  }
  assert.equal(asked.size, 2);
});

test("what you can do with each kind of person: a tone, no two alike, lines of your own and answers by temper", () => {
  assert.deepEqual(Object.keys(script.choices).sort(), ["arrested", "banker", "chased", "counter", "crash", "doctor", "driver", "face", "friend", "guard", "hurt", "kid", "medic", "officer", "stopped", "street"]);
  for (const [set, hints] of Object.entries(script.choices)) {
    assert.equal(new Set(hints.map((h) => h.word)).size, hints.length, set);
    if (set === "kid") assert.ok(hints.every((h) => h.tone <= 3), "nobody is hard on a child"); else assert.ok(hints.some((h) => h.tone === 1) && hints.some((h) => [2, 3].includes(h.tone) || set === "face") && hints.some((h) => h.tone >= 4), set);
    for (const h of hints) {
      assert.ok(named(h), h.id);
      if (["chat", "go", "help", "rob", "checkout", "menu", "browse", "how", "counter_chat"].includes(h.does)) continue;
      assert.ok(h.you.length >= 3, `${h.id}: ${h.you.length} of yours`);
      if (["attack", "giveup", "complain", "give_20"].includes(h.does)) continue;
      assert.ok(h.replies.length >= 3, `${h.id}: ${h.replies.length} of theirs`);
      if (["street", "hurt"].includes(set) && ["insult", "threaten"].includes(h.does)) for (const t of S.TEMPERS) assert.ok(h.replies.some((l) => l.who?.temper?.includes(t)), `${h.id} ${t}`);
    }
  }
  for (const k of [...Object.keys(CLERK_KINDS), "any"]) assert.ok(script.clerk[k].complain.length >= 4, k);
});
test("politest first, in the one place they are put in order", () => {
  const order = S.byTone([{ word: "Attack", tone: 5, does: "attack" }, { word: "Threaten", tone: 5, does: "threaten" }, { word: "B", tone: 2 }, { word: "A", tone: 1 }, { word: "C", tone: 2 }]);
  assert.deepEqual(order.map((h) => h.word), ["A", "B", "C", "Threaten", "Attack"]);
});
