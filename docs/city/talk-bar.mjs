// Talking in the street (docs/163, docs/179): go up to someone and they speak; along the bottom are the things
// you could do, three at the most and a way out, politest first, each with its number: its key or a click does it, and they are gone from
// the screen at once. What happens to somebody beats what they are saying: the clip is cut and the next begun. Also what is overheard, what
// people say when bumped or frightened, and the telephone ringing for you. The words come from
// npc-script.mjs through talk-run.mjs; the voices from the packs npc-voices.json lists, played by
// sound-player.mjs, with the mouth following the recording (npc-figures.mjs ``mouth``).
import { Conversation } from "./talk-run.mjs";
import { DID, PASSING, UNASKED, createManners } from "./street-manners.mjs";
import { hash32 } from "./people.mjs";
import { JAW_FPS, addClips, addPackMeta, beatAt, clipFor, doingOf, linesOf, overheard, passing, passingLines, phoneMonologue, playerVoice, setPlayerSex, setScript, setVoices, slidersOf, speaksUp, voiceFor } from "./npc-script.mjs";
import { isOut } from "./three.mjs";
import { nowOf, played, sits } from "./voice-sliders.mjs";

const CSS = `
#city-say{position:fixed;left:50%;bottom:180px;transform:translateX(-50%);width:max-content;max-width:min(780px,92vw);display:none;flex-direction:column;align-items:center;gap:7px;z-index:34;pointer-events:none;font:15px/1.35 -apple-system,system-ui,sans-serif}
#city-say.on{display:flex}
#city-say .line{background:rgba(16,20,24,.82);color:#f4f5f6;border-radius:12px;padding:8px 14px;max-width:100%;text-wrap:balance;text-align:center}
#city-say .line b{font-weight:650;margin-right:7px;opacity:.75}
#city-say .line.me{background:rgba(24,74,128,.86)}
#city-say .hints{display:flex;flex-wrap:wrap;gap:7px;justify-content:center;pointer-events:auto}
#city-say button{border:1px solid rgba(255,255,255,.28);background:rgba(16,20,24,.86);color:#fff;border-radius:999px;padding:7px 15px;font:600 14px/1.1 -apple-system,system-ui,sans-serif;cursor:pointer;min-height:34px}
#city-say button:hover,#city-say button:focus-visible{background:#f4f5f6;color:#15191d;outline:none}
#city-say button.quiet{opacity:.75;font-weight:500}
#city-say kbd{display:inline-block;min-width:17px;margin:0 7px 0 -6px;padding:2px 5px;border-radius:6px;background:#f3f4f6;color:#111;font:650 11.5px/1.2 system-ui,sans-serif;text-align:center}`;
//: Said this late it is not said at all (s): the moment for it has gone.
const LATE_S = 1.5;
//: But an answer to you is always given, unless the whole game stood still for longer than this (s).
const ANSWER_LATE_S = 8;
//: Words wait so long for their recording, so that both come together; then they are shown without it (s).
export const CAPTION_WAIT_S = 0.6;
//: The choices are there as you finish speaking; only a price is heard out first, so long at most (s). The answer comes this long
//: after your line (UNASKED ``after_you_s``: sooner, where it has a way to go), and
//: waits this much more for a line of yours whose file is still coming.
const ANSWER_S = 3, AFTER_YOU_S = 0.05, YOURS_LATE_S = 1.2;
//: New choices never come up sooner than this after the last press (s): the same key pressed twice picked from what had just appeared.
const NEXT_S = 0.6;
//: What somebody would open with is settled before you go up to them, and holds this long (s).
const OPENING_S = 25;
//: What somebody near you may cry out: fetched while they are near, so it does not wait for the network when it comes.
const DANGER = ["punched", "fist", "shove", "bump", "run_past", "knocked", "shot", "gun_out", "weapon_out", "ran_over", "near_miss", "crash"], WARM_M = 10, WARM_MOST = 4;
//: How near the talk holds; one stop is over when you have moved this far or turned this much of a circle. Who starts on
//: you, how near and how often: street-manners.mjs UNASKED. It is you who go up to them: someone who is standing there, and
//: one talk each time. Whoever walks by while you stand says nothing (docs/172).
//: Somebody with nothing more to say is left be for so long, and what was said of a talk just broken off is remembered as long; one
//: who has hold of you again within this is still in the same talk (s).
const SPENT_S = 300, HELD_S = 20;
const KEEP_M = 4.5, MOVED_M = 0.6, TURN = 0.45;
const HEAR_M = 9, LINE_S = (text) => 1.4 + text.length * 0.052;
const CALLS_EVERY_S = [1100, 2300];
//: How long a line's words stay after it is said (s).
const WORDS_STAY_S = 0.9;
//: A line you have heard is not said again for so long (s).
export const HEARD_S = 3600;
//: A phrase said in passing: not again by anybody near you for so long, nor by the same one for so long (s). There are only so
//: many ways to say "Hey": kept for an hour like a whole line, the short ones were soon used up and only sentences were left.
export const PHRASE_S = 150, OWN_PHRASE_S = 1800;
//: How loud it is by how bad it was (dB at 1 m), and how long saying nothing holds with somebody you cannot walk away from (s).
const CRY_DB = [62, 67, 71, 73], QUIET_S = 15;
//: Listening in on a telephone call: stood this near and looking (m, s), or right beside them.
const READ_M = 7, LISTEN_M = 3.4, LISTEN_S = 3, BESIDE_M = 1.25;

//: ``v``: h, me() {x, z}, yaw(), speed(), people() (drawn, with x, z, id, person, talking, chat),
//: sound() (sound-player.mjs), weather(), hour(), personOf(entry) → {id, name, sex, age, tone, role,
//: job, mood, standing}, talkTo(who), letGo(id), askFavour(who, kind, {offer}), fmt(money), free()
//: (nothing else is up), callers() (kinds of call that make sense now), ring(on), base (URL);
//: converse(who, entry, ctx) (a conversation of its own for a known face, or null: fence-talk.mjs);
//: street() ({you, vehicles, rain, doors, dog, police}: street-manners.mjs), what they may remark on;
//: can(deed, who, entry), deed(name, who, entry) (what a choice really does: "attack", "checkout", "giveup" ...), fallout({does,
//: kind}, who, entry) (what comes of an insult or a threat: "swing" "run" "call" "leave"); setting() ({set, who, at} while you are
//: stopped, chased, arrested or driven by somebody: their choices, talk-run.mjs), or null;
//: unasked (a row of UNASKED; none: the page's); mayStart() (nobody starts on you while it is false: a pop-up, the phone);
//: facing() (the entry of whoever you could talk to now, whose first words are fetched); sound().ahead(clip) → a number (the
//: recording fetched before it is said, for one who plays it by that number), else sound().warm(url);
//: driver(vehicle) (whoever is at its wheel, as an entry); kindAt(entry) (the kind of place they are at).
export function createTalkBar(v) {
  // (No page of its own: the sidecar's (server/live/play.mjs) gives ``show`` for what the bar says, for
  // Unreal to draw, and ``load`` for the script's files.)
  const { h } = v, U = v.unasked || UNASKED.page, doc = v.show ? null : globalThis.document;
  const el = doc && h("div", { id: "city-say", role: "region", "aria-label": "Talking" });
  if (doc && !doc.getElementById("city-say-css")) doc.head.append(Object.assign(doc.createElement("style"), { id: "city-say-css", textContent: CSS }));
  doc?.body.append(el);
  const S = { offerAt: -Infinity, passedAt: -Infinity, quiet: null, phrases: [], ready: false, voices: false, conv: null, who: null, entry: null, stood: 0, at: null, met: new Map(), heard: new Map(), until: 0, nextCall: null, unaskedAt: -Infinity, armedAt: -Infinity, othersAt: -Infinity, call: null, ringing: null, shown: "", packs: new Map(), heardAt: 0 };
  const speaking = new Map();       // person id -> {jaw, voice, until, t0, text, rate}
  const queue = [];                 // lines waiting for the one before: {t, run}
  let now = 0;
  //: Whether anybody may start on you, or remark on you, for nothing you did to them.
  const mayStart = () => v.mayStart?.() !== false, mayRemark = () => !(U.between_s > 0) || (mayStart() && !S.conv && now - S.unaskedAt >= U.between_s);
  const yours = (kind, mine = true) => mine && DID.has(kind), ARMED = new Set(["gun_out", "weapon_out"]);
  const mayPass = (kind) => !S.conv && (kind === "drive_by" || mayStart()) && now - S.passedAt >= (U.passing_s ?? 0);
  const manners = createManners({ speaks: (kind, grade, who, t) => speaksUp(kind, grade, (who.car ? null : v.personOf(who.entry)) || { id: who.id }, Math.floor(t)), allow: (kind, mine) => (PASSING.has(kind) ? mayPass(kind) : yours(kind, mine) ? !ARMED.has(kind) || now - S.armedAt >= U.armed_s : mayRemark()) });
  //: Heard within the hour, oldest first: not said to you again.
  const recent = () => [...S.heard.keys()];
  function heard(...ids) { for (const id of ids) if (id) { S.heard.delete(id); S.heard.set(id, now); } for (const [id, t] of S.heard) { if (now - t < HEARD_S && S.heard.size < 4000) break; S.heard.delete(id); } }
  Object.defineProperty(S, "recent", { get: recent });
  //: How long ago (s) ``text`` was said near you, for ``id``: their own last time weighs longer. Then: it is said now.
  const sinceFor = (id) => (text) => { let least = Infinity; for (const q of S.phrases) if (q.text === text) least = Math.min(least, q.id === id ? (now - q.t) * PHRASE_S / OWN_PHRASE_S : now - q.t); return least; };
  //: (``S.phrases`` is also the account of what was said in passing, by whom and of what: for checks.)
  function phrased(id, line) { S.phrases.push({ id, text: line.text, t: now, kind: line.kind, grade: line.grade, line: line.id }); while (S.phrases.length > 300 || (S.phrases.length && now - S.phrases[0].t > OWN_PHRASE_S)) S.phrases.shift(); }

  const base = new URL(v.base, globalThis.location?.href || "http://localhost/").href;
  const get = v.load || ((name) => fetch(new URL(name, base)).then((r) => (r.ok ? r.json() : null)));
  S.loading = Promise.all([get("npc-script.json"), get("npc-voices.json").catch(() => null)]).then(([script, voices]) => {
    if (!script) return;
    setScript(script); S.ready = true;
    if (!voices) return null;
    setVoices(voices); S.voices = true; S.store = voices.base || null;
    // (A long index comes in parts: what is in a part not here yet is read until it is.)
    return Promise.all((voices.parts || []).map((name) => get(name).then((part) => { for (const pack of part?.packs || []) addClips(pack); }).catch(() => null)));
  }).catch((error) => console.warn("kerbside: the people's script did not load", error));

  const packUrl = (pack, ext) => new URL(`${pack}.${ext}`, new URL(S.store || "voices/", base)).href;
  async function packMeta(pack) {
    if (!S.packs.has(pack)) S.packs.set(pack, (v.meta?.(pack) || fetch(packUrl(pack, "json")).then((r) => (r.ok ? r.json() : null))).then((m) => { if (m) addPackMeta(pack, m); return m; }).catch(() => null));
    return S.packs.get(pack);
  }
  const voiceOf = (person, line) => (person.id === "!you" ? playerVoice(person.sex) : voiceFor(person, line?.part));
  //: {rate, db, presence}: how a recording of theirs is played now.
  function manner(id, person, voice, clip, at) {
    const table = slidersOf(), own = voice?.rate || 1;
    if (!table || !clip.moment) return { rate: own, db: table ? sits(table) : 0, presence: 0 };
    const k = sore.get(person.id)?.kind, you = v.me(), mine = id === "!you" || id === "!phone";
    const far = !mine && at && S.who?.id === person.id && Math.hypot(at.x - you.x, at.z - you.z) > 3.5;
    const how = played(table, voice.key, clip.moment, mine ? clip.moment : nowOf(clip.moment, { afraid: k === "known_scared", sore: k === "known_sore", cross: person.mood === "cross", far }));
    return { ...how, rate: Math.min(1.09, Math.max(0.92, how.rate * own)) };
  }
  //: Said aloud where there is a recording of it, in the voice that is always theirs. Returns how
  //: long it takes (s): the clip's own length, else the time it takes to read.
  // (All recordings are of one loudness: a shout is played louder. How loud, how fast and how bright goes by the sliders
  // of the voice and by the moment: what was recorded in ordinary talk is said otherwise by somebody afraid of you.)
  function speak(id, person, line, at, { db = 67 } = {}) {
    const E = v.sound?.(), { clip, how, length } = reading(id, person, line, at);
    speaking.get(id)?.handle?.stop?.();
    const one = S.saying = { text: line.text, t0: now, until: now + length, jaw: null, handle: null, rate: how.rate, begun: true };
    speaking.set(id, one);
    if (clip && E?.on) {
      // (Its file may come late: it is said while its words are still up, and they stay until it is said; else it is not.)
      const meta = packMeta(clip.pack), gone = now + length + WORDS_STAY_S; one.begun = false;
      one.handle = E.say({ key: id, url: packUrl(clip.pack, E.ext || "webm"), offset: clip.start, length: clip.length, at, rate: how.rate, presence: how.presence, db: loud(line, how, db), wanted: () => (speaking.get(id) || one) === one && now < gone, onfail: () => { one.begun = true; one.unheard?.(); },
        onstart: () => { one.begun = true; one.t0 = now; one.until = now + length; speaking.set(id, one); if (S.line?.text === line.text) S.lineUntil = Math.max(S.lineUntil, one.until + WORDS_STAY_S); } });
      if (one.handle) meta.then(() => { one.jaw = clipFor(line.id, voiceOf(person, line))?.jaw || null; }); else one.begun = true;
    }
    return length;
  }
  //: How a line of theirs would be said now: {voice, clip (null: nobody has recorded it), how, length (s)}.
  function reading(id, person, line, at) {
    const voice = voiceOf(person, line), clip = S.voices && line.id && !line.textOnly ? clipFor(line.id, voice) : null, how = clip ? manner(id, person, voice, clip, at) : { rate: 1, db: 0, presence: 0 };
    return { voice, clip, how, length: clip ? clip.length / how.rate : LINE_S(line.text) };
  }
  const loud = (line, how, db) => db + (slidersOf() ? how.db : /!/.test(line.text) ? 5 : 0);
  //: Its recording fetched before it is said: the number it will be played by, where the player goes by numbers.
  function ahead(id, person, line, at, db = 67) {
    const E = v.sound?.(); if (!S.ready || !E?.on || !line?.id || !(E.ahead || E.warm)) return undefined;
    const { clip, how } = reading(id, person, line, at); if (!clip) return undefined;
    packMeta(clip.pack); const url = packUrl(clip.pack, E.ext || "webm");
    return E.ahead ? E.ahead({ key: id, url, offset: clip.start, length: clip.length, rate: how.rate, db: loud(line, how, db), at }) : void E.warm(url);
  }
  //: Still on its way: not heard yet, and its file may yet come.
  const pending = (one) => Boolean(one && !one.begun && !(one.handle?.time?.() > 0));
  //: How far open someone's mouth is now (0..1), or null when they are not saying anything of ours.
  function mouthOf(id) {
    const s = speaking.get(id);
    if (!s) return null;
    if (now > s.until + 0.1) { speaking.delete(id); return null; }
    if (!s.jaw) return undefined;               // (no track: the figure's own syllables)
    const t = (s.handle?.time() ?? (now - s.t0)) * s.rate * JAW_FPS, i = Math.floor(t), f = t - i;
    const a = +(s.jaw[i] ?? 0), b = +(s.jaw[i + 1] ?? 0);
    return (a + (b - a) * f) / 9;
  }

  //: Queued speech of theirs is not said after all; what goes with it is still done (money handed over is handed over).
  function unsay(which) { for (let i = queue.length - 1; i >= 0; i -= 1) if (which(queue[i])) { const [q] = queue.splice(i, 1); q.deed?.(); } }
  //: Not another word from them: the clip cut, and whatever they had still to say.
  function hush(id) { speaking.get(id)?.handle?.stop?.(); speaking.delete(id); unsay((q) => q.who === id); }

  function draw() {
    const c = S.conv, can = c && now >= Math.min(S.until, S.offerAt) ? c.options() : [], opts = S.list = S.setting && can.every(isOut) ? [] : can;
    // (The words come with the voice: neither long before the other.)
    const line = S.line && now < S.lineUntil && !(pending(S.lineOf) && now - S.lineOf.t0 < CAPTION_WAIT_S) ? S.line : null;
    const sig = JSON.stringify([line, opts.map((o) => o.id), Boolean(S.ringing), opts.length ? v.self()?.sex : 0]);
    if (sig === S.shown) return;
    S.shown = sig;
    // (What you may say next is fetched as soon as it is offered: picked, it is said at once.)
    const said = opts.map((o) => { const l = c.saidFor?.(o.id); return { n: ahead("!you", v.self(), l, v.me(), U.your_db), say: l?.text || o.say || "" }; });
    if (!el) { v.show({ line, ringing: S.ringing?.name || null, hints: S.ringing ? [{ id: "answer", word: "Answer" }, { id: "ignore", word: "Ignore" }] : opts.map((o, i) => ({ id: o.id, word: o.word, tone: o.tone, ...(said[i].n ? said[i] : {}) })) }); return; }
    el.classList.toggle("on", Boolean(line || opts.length || S.ringing));
    const button = (n, label, title, run, quiet = false) => h("button", { type: "button", className: quiet ? "quiet" : "", title, onclick: (e) => { e.stopPropagation(); run(); e.target.blur?.(); } }, h("kbd", { textContent: String(n) }), label);
    el.replaceChildren(...[
      line ? h("div", { className: `line${line.me ? " me" : ""}`, role: "status" }, line.name ? h("b", { textContent: line.name }) : "", line.text) : null,
      S.ringing ? h("div", { className: "line", role: "status" }, h("b", { textContent: "Phone" }), S.ringing.name) : null,
      S.ringing ? h("div", { className: "hints" }, button(1, "Answer", "Take the call", answerCall), button(2, "Ignore", "Let it ring out", stopRinging, true))
        : opts.length ? h("div", { className: "hints" }, ...opts.map((o, i) => button(i + 1, o.word, o.say || o.word, () => pick(o.id), o.does === "go" || ["leave", "back"].includes(o.id)))) : null,
    ].filter(Boolean));
  }
  //: Said near you and not to you, with no recording of it yet: read, if you are near enough to have caught it.
  function readIt(person, line, at, took) {
    if (!U.others_words) return;
    if (Math.hypot(at.x - v.me().x, at.z - v.me().z) > READ_M) return;
    const read = () => { if (!S.conv && !S.ringing) show(person.name?.split(" ")[0], line.text, took); }, one = speaking.get(at.id);
    if (!(S.voices && clipFor(line.id, voiceOf(person, line)))) read();
    else if (one) one.unheard = read;          // (recorded, and its file does not come)
  }
  const lengthOf = (person, line) => { const voice = voiceOf(person, line), clip = S.voices && line.id && !line.textOnly ? clipFor(line.id, voice) : null; return clip ? clip.length / (voice?.rate || 1) : LINE_S(line.text); };
  //: A line with what goes with it: its deed on the word it belongs to (``beat``), and a sum said after
  //: it in the same breath (``then``). Returns {took, beat} (s).
  function utter(id, person, line, at, more = {}) {
    const took = speak(id, person, line, at, more), beat = beatAt(line, voiceOf(person, line), took);
    if (line.deed) queue.push({ t: now + beat, run: line.deed });
    if (!line.then) return { took, beat };
    queue.push({ t: now + took + 0.1, who: id, run: () => speak(id, person, line.then, at, more) });
    return { took: took + 0.1 + lengthOf(person, line.then), beat };
  }
  function show(name, text, seconds, me = false) { S.line = { name, text, me }; S.lineOf = S.saying && (S.saying.text === text || text.startsWith(S.saying.text)) ? S.saying : null; S.lineUntil = now + seconds + WORDS_STAY_S; }
  const afterYou = U.after_you_s ?? AFTER_YOU_S;
  //: What you may say after this is fetched now, while the two of you still speak: picked, it is said at once.
  function getChoices(c = S.conv) { if (c && !c.over) for (const o of c.options()) ahead("!you", v.self(), c.saidFor?.(o.id), v.me(), U.your_db); }
  //: Your own line, at once, then theirs when you have said it (always: whatever became of the talk, and however late the
  //: files are). ``ends``: the talk is over once they have begun it.
  //: ``after``: what they say when that was all there is to say, once they have said the other.
  function play(said, line, ends = false, after = null) {
    // (Picked, or something new: nobody finishes what they were saying first.)
    const c = S.conv, who = S.who, call = S.call, entry = S.entry, key = call ? "!phone" : who?.id;
    if (who) hush(key);
    const you = said ? speak("!you", v.self(), said, v.me(), { db: U.your_db }) : Math.max(0, (speaking.get("!you")?.until || 0) - now), mine = speaking.get("!you");
    if (said) show("You", said.text, you, true);
    S.until = now + you + (line ? ANSWER_S : 0); S.heldTill = now + NEXT_S; S.offerAt = Math.max(S.heldTill, now + you + (line?.then ? ANSWER_S : 0)); getChoices();
    const over = (wait = 0) => {
      if (!after) { if (ends) queue.push({ t: now + wait + 1.2, run: () => { if (S.conv === c) end(true); } }); return; }
      const last = after; after = null; if (who) ahead(key, who, last, entry || v.me());
      queue.push({ t: now + wait + afterYou, who: key, answer: true, run: () => { if (S.conv !== c) return; then(last); } });
    };
    if (!line) { over(you); return; }
    function then(line) {
      const at = call ? v.me() : (S.conv === c && S.entry) || v.people().find((q) => q.id === key) || entry || v.me(), { took } = utter(key, who, line, at, call ? { db: 62 } : {});
      show(who.name?.split(" ")[0], line.text, took); if (S.conv === c) { S.until = now + (line.then ? took : took * 0.6); S.offerAt = line.then ? S.until : Math.max(now, S.heldTill); }   // (a price is heard out)
      over(after ? took : 0);
    }
    if (!(you && mine)) { then(line); return; }
    if (line.text) ahead(key, who, line, entry || v.me());
    queue.push({ get t() { return mine.until + afterYou + (pending(mine) ? YOURS_LATE_S : 0); }, who: key, answer: true, deed: line.deed, run: () => { if (pending(mine)) { mine.handle.stop?.(); mine.begun = true; } then(line); } });
  }
  function pick(id) {
    const c = S.conv, who = S.who, at = S.entry;
    if (!c) return false;
    const r = c.pick(id);
    if (!r) return false;
    if (!S.call && !S.setting) v.talkTo(who);
    S.picked = now; if (r.quiet) S.quiet = { set: S.setting, until: now + QUIET_S };
    heard(r.said?.id, r.line?.id, r.after?.id);
    // (What comes of it comes as they answer; what you do, as you open your mouth.)
    const line = r.fallout && r.fallout.does !== "stand" && v.fallout ? { ...(r.line || { id: null, text: "" }), deed: () => v.fallout(r.fallout, who, at) } : r.line;
    if (r.after) usedUp(who, S.setting);
    if (r.said || line || r.after) play(r.said, line, r.ends && Boolean(line || r.after), r.after);
    if (r.deed) v.deed?.(r.deed, who, at);
    if (r.favour) v.askFavour(who, r.favour.kind, { offer: r.favour.offer, thing: r.favour.thing }).then((d) => {
      // (Walked off before the answer: what was done is done all the same.)
      const said = c.decided(r.favour.kind, d, v.fmt);
      if (S.conv !== c) { said?.deed?.(); return; }
      const last = c.close?.({ ends: false }); if (last?.after) { usedUp(who, null); heard(last.after.id); }
      play(null, said, Boolean(last?.after), last?.after); draw();
      if (c.over && !last?.after) queue.push({ t: S.until + 2, run: () => { if (S.conv === c) end(); } });
    });
    if (r.ends && !line && !r.after) end(true);
    draw();
    return true;
  }
  //: The nth of what is on the screen (the number keys): true if there was one.
  function pickNth(n) {
    if (S.ringing) { if (n > 2) return false; n === 1 ? answerCall() : stopRinging(); return true; }
    const o = S.list?.[n - 1];
    return Boolean(o && pick(o.id));
  }
  //: Everything there was to say to them has been said: they are left be for some minutes, unless something happens between you.
  const doneWith = new Map(), held = { key: null, conv: null, t: 0 };
  function usedUp(who, setting) { if (setting || !who) return; doneWith.delete(who.id); doneWith.set(who.id, now); if (doneWith.size > 200) doneWith.delete(doneWith.keys().next().value); }
  function toldAll(id) { const t = doneWith.get(id); if (t === undefined) return false; if (now - t < SPENT_S && !((sore.get(id)?.t ?? -Infinity) > t)) return true; doneWith.delete(id); return false; }
  //: A talk with them made ready, and the first thing they will say. ``silent``: it is you who begin.
  function opening(entry, who, topic = null, silent = false) {
    const last = S.met.get(who.id), again = !topic && last && now - last.t < 150, had = !topic && last && now - last.t < SPENT_S ? last.conv : null;
    const ctx = { weather: v.weather(), hour: v.hour(), seed: `${who.id}|${Math.floor(now / 30)}`, recent: recent(), again };
    // (Somebody you hurt or robbed a while ago: how that stands, and not the weather.)
    const s0 = sore.get(who.id), hurt = !topic && s0 && now - s0.t < SORE_S ? s0.kind : null, can = (deed) => Boolean(v.can?.(deed, who, S.who?.id === who.id ? S.entry : entry));
    const conv = v.converse?.(who, entry, ctx) || new Conversation({ who, favours: !hurt, ctx, can, had: had?.used ? { used: [...had.used].filter((q) => !String(q).startsWith("talk ")), told: had.told } : null, set: hurt && (who.age ?? 30) >= 18 && !["police", "patrol"].includes(who.job) ? "hurt" : null });
    return { id: who.id, t: now, key: `${again ? last.n : 0}|${hurt}`, n: (again ? last.n : 0) + 1, conv, line: silent ? null : conv.begin(topic || (again && (last.n > 1 || had?.told) && !hurt ? "again" : null), hurt) };
  }
  //: Whoever you could talk to now: what they would say first is settled and its recording fetched, so that it is there.
  let ready = null, readyAt = -Infinity, yoursFirst = null;
  const OPENERS = (o) => (!o.does || ["chat", "help", "how", "counter_chat", "insult"].includes(o.does)) && (o.tone ?? 3) < 5 && !isOut(o);
  function getReady() {
    if (S.conv || S.ringing || now - readyAt < 0.5) return;
    readyAt = now; const e = v.facing?.() || null;
    if (!e || e.waits || e.asked) { if (!e) ready = null; return; }
    const who = v.personOf(e); if (!who || toldAll(who.id) || (ready?.id === who.id && now - ready.t < OPENING_S * 0.6)) return;
    ready = opening(e, who); if (ready.line) ahead(who.id, who, ready.line, e);
    // (And what you might begin with yourself.)
    yoursFirst = opening(e, who, null, true); for (const o of yoursFirst.conv.options(OPENERS)) ahead("!you", v.self(), yoursFirst.conv.saidFor?.(o.id), v.me(), U.your_db);
  }
  //: ``first``: the choice it is you who begin with, before they have said anything.
  function begin(entry, topic = null, first = null) {
    const who = v.personOf(entry);
    if (!who || (!topic && !entry.waits && toldAll(who.id))) return false;
    const fresh = () => opening(entry, who, topic, Boolean(first)), last = S.met.get(who.id);
    let o = first ? yoursFirst : ready; ready = yoursFirst = null;
    if (topic || o?.id !== who.id || now - o.t > OPENING_S || (last && last.t > o.t) || (sore.get(who.id)?.t ?? -Infinity) > o.t) o = fresh();
    const line = o.line;
    if (!line && !first) return false;
    S.entry = entry; S.who = who; S.call = null; S.conv = o.conv;
    if (line) heard(line.id);
    S.met.set(who.id, { t: now, n: o.n, conv: o.conv });
    if (S.met.size > 80) S.met.delete(S.met.keys().next().value);
    v.talkTo(who);
    if (first) { S.until = now; if (pick(first)) return true; S.conv = null; S.who = null; return begin(entry); }
    if (line.open) { S.until = now; pick(line.open); return true; }
    play(null, line); draw();
    return true;
  }
  //: ``still``: what is being said is said to its end. ``answered``: you walked off, and what you asked is still answered.
  function end(still = false, answered = false) {
    if (S.who && !still) unsay((q) => q.who === (S.call ? "!phone" : S.who.id) && !(answered && q.answer));
    if (S.who && !S.call && !S.setting) { v.letGo(S.who.id); const m = S.met.get(S.who.id); if (m) m.t = now; }
    if (S.call) v.onCall?.(false);
    S.conv = null; S.who = null; S.entry = null; S.call = null; S.setting = null; draw();
  }

  // ---- the telephone, ringing for you ------------------------------------------------------------------
  function ring(kind) { const who = v.caller(kind); if (!who) return false; S.ringing = { kind, name: who.shown || who.name, who, until: now + 14 }; v.ring?.(true); draw(); return true; }
  function stopRinging() { S.ringing = null; v.ring?.(false); draw(); }
  function answerCall() {
    const { kind, who } = S.ringing; stopRinging(); if (S.conv) end();
    S.call = kind; S.who = who; v.onCall?.(true);
    S.conv = new Conversation({ who, call: kind, ctx: { weather: v.weather(), hour: v.hour(), seed: `${kind}|${Math.floor(now)}`, recent: S.recent } });
    const line = S.conv.begin();
    if (!line) { end(); return; }
    heard(line.id);
    play(null, line); draw();
  }

  // ---- what others say near you ------------------------------------------------------------------------
  //: Someone says one thing (a bump, a near miss): over their own talk, never over yours with them.
  //: What nobody finishes their sentence for: it breaks off, and with it the call or the talk they were in.
  const BREAKS_OFF = new Set(["bump", "bump_again", "shove", "fist", "punched", "gun_out", "weapon_out", "shot", "after_shot", "crash", "near_miss", "knocked", "ran_over", "splash", "sidewalk_car"]);
  function breakOff(id) {
    if (S.who?.id === id && !S.call && !S.setting) end();
    hush(id); drop(`call:${id}`); drop(`talk:${id}`);
    if (call?.id === id) call = null;
  }
  //: (Of the moment, and so never more than four words: npc-script.mjs passing. ``grade``: how bad it was.)
  function exclaim(kind, entry, { grade = 1 } = {}) {
    if (!S.ready || !entry || (speaking.has(entry.id) && !BREAKS_OFF.has(kind))) return false;
    const who = v.personOf(entry); if (!who) return false;
    const line = passing(kind, who, { grade, seed: Math.floor(now), since: sinceFor(who.id), again_s: PHRASE_S });
    if (!line) return false;
    if (BREAKS_OFF.has(kind)) breakOff(entry.id);
    heard(line.id); phrased(who.id, line);
    const took = speak(entry.id, who, line, entry, { db: CRY_DB[grade] ?? 72 }), told = S.voices && clipFor(line.id, voiceOf(who, line));
    // (With no recording of it, it is read from as far off as it would have been heard.)
    if (Math.hypot(entry.x - v.me().x, entry.z - v.me().z) < (told ? 6 : 14)) show(who.name?.split(" ")[0], line.text, took);
    return true;
  }
  //: Whoever is near has their cries fetched before there is anything to cry about.
  let warmAt = -Infinity; const warmed = new Map();
  function warmUp(people) {
    if (!S.voices || now - warmAt < 1) return; warmAt = now;
    const E = v.sound?.(), you = v.me(); if (!E?.warm) return;
    const near = people.filter((e) => e.person && Math.hypot(e.x - you.x, e.z - you.z) < WARM_M).sort((a, b) => Math.hypot(a.x - you.x, a.z - you.z) - Math.hypot(b.x - you.x, b.z - you.z)).slice(0, WARM_MOST);
    for (const e of near) {
      const who = v.personOf(e), voice = who && voiceFor(who); if (!voice || now - (warmed.get(voice.key) ?? -Infinity) < 60) continue;
      warmed.set(voice.key, now);
      for (const pack of new Set(DANGER.flatMap((k) => passingLines(k).flatMap((l) => [l.id, ...(l.also || [])].map((id) => clipFor(id, voice)?.pack))).filter(Boolean))) { E.warm(packUrl(pack, E.ext || "webm")); packMeta(pack); }
      return;       // (one voice a second)
    }
  }
  const chats = new Map();
  //: A call going on in your hearing: {id, who, m, near (since when you have stood listening), cut}.
  let call = null;
  const drop = (tag) => { for (let i = queue.length - 1; i >= 0; i -= 1) if (queue[i].tag === tag || (queue[i].with && tag === `talk:${queue[i].with}`)) queue.splice(i, 1); };
  //: Stood listening, or right beside them: they say so, and that is the end of what you hear of it.
  function listenIn(people) {
    if (!call) return;
    const e = people.find((q) => q.id === call.id), you = v.me();
    if (!e || now > call.until) { call = null; return; }
    const d = Math.hypot(e.x - you.x, e.z - you.z), f = v.yaw(), looking = (-(e.x - you.x) * Math.sin(f) - (e.z - you.z) * Math.cos(f)) / Math.max(d, 0.01) > 0.9, still = v.speed() < 0.35;
    if (d < LISTEN_M && still && looking) call.near ??= now; else if (d >= BESIDE_M) call.near = null;
    const kind = d < BESIDE_M && still ? "too_close" : call.near !== null && now - call.near > LISTEN_S ? "eavesdrop" : null, line = kind && mayRemark() ? passing(kind, call.who, { grade: 1, seed: Math.floor(now), since: sinceFor(call.id), again_s: PHRASE_S }) : null;
    if (!line || !mayRemark()) return;
    S.unaskedAt = now; drop(call.tag); heard(line.id); phrased(call.id, line);
    const took = speak(e.id, call.who, line, e, { db: 68 });
    show(call.who.name?.split(" ")[0], line.text, took); call = null;
  }
  function listen(people) {
    const you = v.me();
    for (const [k, t] of chats) if (now > t) chats.delete(k);
    // (Not over a talk of your own, and one lot at a time.)
    if (S.conv || now - S.othersAt < U.others_between_s) return;
    for (const e of people) {
      const d = Math.hypot(e.x - you.x, e.z - you.z);
      if (d > HEAR_M || S.who?.id === e.id) continue;
      // Two stood talking: an exchange between them, turn by turn, once a while.
      const mate = e.chat?.with?.[0], key = e.chat?.id;
      if (key && mate && e.talking && !chats.has(key)) {
        const other = people.find((q) => q.id === mate), A = v.personOf(e), B = other && v.personOf(other);
        const o = A && B && overheard(A, B, { seed: key, recent: recent(), hour: v.hour(), weather: v.weather() });
        chats.set(key, now + 60);
        if (o) { S.othersAt = now; heard(...o.turns.map((q) => q.id)); let t = now + 0.3; for (const turn of o.turns) { const [en, who] = turn.speaker === "a" ? [e, A] : [other, B]; queue.push({ t, tag: `talk:${e.id}`, with: other.id, run: () => { if (Math.hypot(en.x - v.me().x, en.z - v.me().z) < HEAR_M * 1.6) readIt(who, turn, en, speak(en.id, who, turn, en, { db: U.others_db })); } }); t += (S.voices ? clipFor(turn.id, voiceFor(who))?.length : 0) || LINE_S(turn.text) * 0.8; t += 0.35; } return; }
      }
      // One on the telephone: their half of it.
      const up = calling(e);
      if ((up || v.onPhone(e)) && !chats.has(`p:${e.id}`)) {
        const who = v.personOf(e), doing = up ? "shaken" : doingOf(e, { hour: v.hour(), kindAt: v.kindAt, dogOf: v.dogOf }), m = who && doing && phoneMonologue(who, { doing, event: up?.event, seed: `${e.id}|${Math.floor(now / 90)}`, recent: recent() });
        chats.set(`p:${e.id}`, now + 75);
        if (m) {
          S.othersAt = now; heard(...m.lines.map((l) => l.id)); let t = now + 0.2; const tag = `call:${e.id}`, voice = voiceFor(who);
          // (Heard where they are by then: they walk on as they talk.)
          for (const line of m.lines) { queue.push({ t, tag, run: () => { const q = v.people().find((x) => x.id === e.id); if (q && !speaking.has(q.id)) readIt(who, line, q, speak(e.id, who, line, q, { db: U.others_db })); } }); t += ((S.voices && clipFor(line.id, voice)?.length / (voice?.rate || 1)) || LINE_S(line.text)) + 0.9 + (String(line.id).charCodeAt(1) % 7) * 0.22; }
          if (up) up.until = t;
          if (!call) call = { id: e.id, who, m, tag, near: null, until: t };
          return;
        }
      }
    }
  }

  //: Somebody who has something against you, passing near (or who owes you: ``v.owes(id)``, where the game keeps it): a
  //: word, once. Nobody else speaks unasked; a friend speaks first when you go up to them (talk-run.mjs).
  const known = new Map();      // (id: {kind, t, said})
  const KNOWN_EVERY_S = 600, KNOWN_M = 6, WRONGED = { shove: "known_sore", bump_again: "known_sore", splash: "known_sore", walk_off: "known_cool", punched: "known_scared", gun_out: "known_scared", ran_over: "known_scared" };
  //: Something has just happened to somebody: half of them get their phone out a little after and tell someone (doing
  //: "shaken", npc-script.mjs). ``shaken``: id -> {event, from, until}.
  const shaken = new Map(), HAPPENED = { shove: "shoved", bump_again: "shoved", punched: "hit", near_miss: "car", splash: "soaked", shot: "shots" };
  const calling = (e) => { const s = shaken.get(e.id); return s && now > s.from && now < s.until && !e.down && !e.chat && !e.fall && S.who?.id !== e.id ? s : null; };
  //: What stands between you and them for a good while: gone up to, they begin with that.
  const sore = new Map(), SORE_S = 1800;
  const wronged = (kind, e) => {
    const k = WRONGED[kind], event = HAPPENED[kind];
    if (event && e?.id && !e.car && ((e.entry || v.people().find((q) => q.id === e.id))?.person?.age ?? 30) >= 18 && hash32(e.id, kind, Math.floor(now / 60)) % 2) shaken.set(e.id, { event, from: now + 9 + hash32(e.id) % 9, until: now + 50 }); 
    if (k && e?.id) { known.set(e.id, { kind: k, t: now, said: now }); if (k !== "known_cool" && kind !== "splash") { sore.delete(e.id); sore.set(e.id, { kind: k, t: now }); if (sore.size > 200) sore.delete(sore.keys().next().value); } }
  };
  let knownAt = 0;
  function recognize(people) {
    if (S.conv || now - knownAt < 1 || !mayStart()) return;
    knownAt = now;
    const you = v.me();
    for (const e of people) {
      if (!e.person || e.down || e.fall || e.ride || e.chat || v.onPhone(e) || speaking.has(e.id) || Math.hypot(e.x - you.x, e.z - you.z) > KNOWN_M) continue;
      const k = known.get(e.id);
      if (k && now - k.said < (k.kind ? 60 : KNOWN_EVERY_S)) continue;
      const kind = k?.kind || (v.owes?.(e.id) ? "known_owes" : null);
      if (!kind) continue;
      // (Not said yet, for somebody else was speaking: it is still to be said.)
      if (exclaim(kind, e, { grade: { known_scared: 2, known_cool: 0, known_friend: 0 }[kind] ?? 1 })) { known.set(e.id, { kind: null, t: now, said: now }); return; }
    }
    if (known.size > 600) for (const [id, k] of known) if (now - k.said > KNOWN_EVERY_S) known.delete(id);
  }

  //: What you have done to somebody near, remarked on by them.
  function remark(people) {
    const s = v.street?.();
    if (!s) return;
    const near = people.filter((e) => e.person && !e.ride && !e.fall && Math.abs(e.x - s.you.x) < 32 && Math.abs(e.z - s.you.z) < 32 && Boolean(e.indoors) === Boolean(s.you.indoors))
      .map((e) => ({ id: e.id, x: e.x, z: e.z, yaw: e.yaw, moving: Boolean(e.moving), speed: e.speed || 0, down: Boolean(e.down), activity: e.activity, phone: v.onPhone(e), speaking: speaking.has(e.id), pair: Boolean(e.chat && e.talking), entry: e }));
    for (const { kind, who, mine, grade } of manners.step({ ...s, t: now, people: near, you: { ...s.you, busy: Boolean(S.conv && !S.setting) || s.you.busy } })) { const e = who.car ? v.driver?.(who) : who.entry, busy = speaking.has(e?.id), done = exclaim(kind, e, { grade }); if (done && PASSING.has(kind)) S.passedAt = now; else if (done && !yours(kind, mine)) S.unaskedAt = now; if (done && ARMED.has(kind)) S.armedAt = now; if (!done) manners.why.set(kind, { t: now, reason: `${who.id} was chosen and did not${busy ? ": speaking already" : ""}` }); wronged(kind, who); }
  }

  return {
    get ready() { return S.ready; }, loading: S.loading,
    get talkingTo() { return S.call || S.setting ? null : S.who?.id || null; },
    mouthOf, exclaim, ring, end, speak, hush, state: S,
    //: Something you have just done, for whoever is near to remark on (street-manners.mjs ``did``).
    did: (kind, at) => manners.did(kind, at), why: () => Object.fromEntries(manners.why),
    //: They have something against you from now on ("punched": afraid; "shove": sore).
    wronged: (kind, id) => wronged(kind, { id }),
    //: Someone about to speak as ``role``: when each word of it is said, fetched beforehand (their deeds go by it).
    warm(person, role) { if (!S.ready || !S.voices || !person) return; const voice = voiceOf(person, { part: role === "police" ? "police" : null }); for (const k of new Set(linesOf(role).map((l) => clipFor(l.id, voice)?.pack).filter(Boolean))) packMeta(k); },
    //: Said by anyone, outside a conversation (a robbery's words): {took, beat} s, or null when the script is
    //: not in. ``quiet``: heard, and written on the screen only when nothing else is; ``unwritten``: written up elsewhere.
    tell(id, person, line, at, { quiet = false, db = 70, unwritten = false } = {}) {
      if (!S.ready || !line) return null;
      hush(id);
      const r = utter(id, person, line, at, { db });
      heard(line.id);
      if (!unwritten && (!quiet || !S.line || now >= S.lineUntil)) show(id === "!you" ? "You" : person.name?.split(" ")[0], line.text, r.took, id === "!you");
      return r;
    },
    pick: (id) => (S.ringing ? (id === "answer" ? answerCall() : id === "ignore" ? stopRinging() : null) : pick(id)), pickNth,
    //: How many there are to pick just now; and whether you are in the middle of it with whoever has stopped you (police.mjs waits for you).
    get offered() { return S.ringing ? 2 : S.list?.length || 0; },
    midTalk: (set) => S.setting === set && (now < S.until || now - (S.picked ?? -Infinity) < 4),
    //: A line picked in a side panel: said by them (or by you), after ``after`` (your line) if there is one.
    voice(id, line, after = null) {
      const me = id === "!you", e = me ? null : v.people().find((q) => q.id === id), who = me ? v.self() : e ? v.personOf(e) : { id };
      const wait = after ? (clipFor(after.id, playerVoice(v.self().sex))?.length || LINE_S(after.text)) + 0.3 : 0;
      if (!after) hush(id); queue.push({ t: now + wait, who: id, run: () => speak(id, who, line, e || v.me()) });
    },
    //: Said by ``who`` in ``wait`` seconds (their answer, once you have said yours), unless something happens to them first.
    later(id, who, line, at, wait = 0, { boxed = false } = {}) { hush(id); heard(line.id); queue.push({ t: now + wait, who: id, run: () => { const e = v.people().find((q) => q.id === id) || at; const took = speak(id, who, line, e); if (!boxed) show(who.name?.split(" ")[0], line.text, took); } }); },
    says: (id) => { const s = speaking.get(id); return Boolean(s && now < s.until); },
    //: Clicked, or gone up to: they speak now.
    start: (entry, topic, first) => { if (!S.ready) return false; if (S.conv) end(); return begin(entry, topic, first); },
    //: What you could begin a talk with them with: [{id, word}], politest first; no deeds (an insult is words). Nothing, for somebody who has said all they had to.
    //: Three at the most, the likeliest here (three.mjs).
    asks(entry) { const who = S.ready && v.personOf(entry); return who && !toldAll(who.id) ? (yoursFirst?.id === who.id && now - yoursFirst.t < OPENING_S ? yoursFirst : opening(entry, who, null, true)).conv.options(OPENERS).map(({ id, word }) => ({ id, word })) : []; },
    frame(t, dt) {
      setPlayerSex(v.self()?.sex);
      now = t;
      for (let i = queue.length - 1; i >= 0; i -= 1) if (queue[i]?.t <= now) { const [q] = queue.splice(i, 1); if (q.who !== undefined && now - q.t > (q.answer ? ANSWER_LATE_S : LATE_S)) q.deed?.(); else q.run(); }
      if (!S.ready) return;
      const you = v.me(), people = v.people();
      for (const [id, s] of speaking) if (s.handle && id !== "!you" && id !== "!phone") { const e = people.find((q) => q.id === id); if (e) s.handle.move(e.x, e.z); }
      if (S.ringing && now > S.ringing.until) stopRinging();
      // Stopped, chased, in handcuffs, or in somebody's cab: what you can say to them, for as long as it lasts.
      const how = v.setting?.() || null; if (S.quiet && (how?.set !== S.quiet.set || now > S.quiet.until)) S.quiet = null;
      if (S.setting && (how?.set !== S.setting || (S.conv?.over && now > S.until + 3))) end();
      if (how && !S.setting && !S.ringing && !S.quiet) {
        if (S.conv) end();
        S.setting = how.set; S.who = how.who; S.entry = how.at; S.until = now;
        // (Stopped as they were a moment ago, by the same one: what has been said has been said.)
        const key = `${how.set}|${how.who?.id}`, was = held.key === key && now - held.t < HELD_S ? held.conv : null; held.key = key;
        if (was) { was.over = false; was.offers = null; }
        S.conv = held.conv = was || new Conversation({ who: how.who, set: how.set, can: (d) => Boolean(v.can?.(d, how.who, how.at)), ctx: { weather: v.weather(), hour: v.hour(), seed: `${how.set}|${Math.floor(now)}`, recent: recent() } });
      } else if (how && S.setting) S.entry = how.at;
      if (how && `${how.set}|${how.who?.id}` === held.key) held.t = now;
      if (S.conv && !S.call && !S.setting) {
        const e = people.find((q) => q.id === S.who.id);
        if (e) S.entry = e;
        const gone = e && Math.hypot(e.x - you.x, e.z - you.z) > KEEP_M;
        // (Walked off in the middle of it, with your answer still wanted.)
        if (gone && S.conv.talk && !S.conv.talk.ends && !e.waits && !e.asked) manners.did("walk_off", { id: e.id, x: e.x, z: e.z });
        if (!e || gone || !v.free()) end(false, true);
      }
      // (Over, and what they had to say to it was cut short by something else.)
      if (S.conv?.over && !S.setting && now > S.until + 3 && !queue.some((q) => q.answer)) end(true);
      if (!S.conv && !S.ringing && !S.quiet && v.free()) {
        // Up to someone: near, ahead of you, and you have stopped there.
        let best = null, bd = U.near_m;
        const fx = -Math.sin(v.yaw()), fz = -Math.cos(v.yaw());
        if (v.speed() >= 0.35 || !S.stop || Math.hypot(you.x - S.stop.x, you.z - S.stop.z) > MOVED_M || Math.cos(v.yaw() - S.stop.yaw) < Math.cos(TURN)) S.stop = { x: you.x, z: you.z, yaw: v.yaw(), t: now, spoke: false };
        // (One of the known faces, there for you, speaks whenever you stand by them: fence-talk.mjs.)
        const goneUp = !S.stop.spoke && (U.go_up_s === null ? mayRemark() : now - S.stop.t < U.go_up_s);
        if (v.speed() < 0.35 && mayStart()) for (const e of people) {
          // (``asked``: a clerk at a till has said hello already, and talks when you ask to: live/play-counter.mjs.)
          if (e.asked || (!e.waits && (!goneUp || e.moving))) continue;
          if (e.ride || e.down || e.fall || e.indoors || !e.person) continue;
          const dx = e.x - you.x, dz = e.z - you.z, d = Math.hypot(dx, dz);
          if (d < bd && (dx * fx + dz * fz) / Math.max(d, 0.01) > 0.55 && !(S.met.has(e.id) && now - S.met.get(e.id).t < U.same_s)) { best = e; bd = d; }
        }
        if (best && S.at === best.id) { S.stood += dt; if (S.stood > (best.waits ? UNASKED.page.stand_s : U.stand_s)) { S.stood = 0; S.at = null; S.stop.spoke = true; if (!best.waits) S.unaskedAt = now; begin(best); } } else { S.at = best?.id || null; S.stood = 0; }
        if (S.nextCall === null) S.nextCall = now + CALLS_EVERY_S[0] * (0.4 + Math.random() * 0.6);
        if (now > S.nextCall && mayStart()) { S.nextCall = now + CALLS_EVERY_S[0] + Math.random() * (CALLS_EVERY_S[1] - CALLS_EVERY_S[0]); const kinds = v.callers(); if (kinds.length) ring(kinds[Math.floor(Math.random() * kinds.length)]); }
      }
      if (shaken.size) for (const [id, q] of shaken) if (now > q.until + 2) shaken.delete(id);
      if (shaken.size) for (const e of people) if (e.gesture?.key === `${e.id}:shaken`) { if (!calling(e)) e.gesture = null; } else if (calling(e)) e.gesture ||= { kind: "phone", f: 1, key: `${e.id}:shaken` };
      // (Done speaking, whether or not anybody is drawing their mouth: else they would never speak again.)
      if (now - S.heardAt > 0.8) { for (const [id, q] of speaking) if (now > q.until + 0.1) speaking.delete(id); S.heardAt = now; listen(people); }
      listenIn(people); remark(people); recognize(people); warmUp(people); getReady();
      draw();
    },
  };
}
