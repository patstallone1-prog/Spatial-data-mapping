// Talking in the street (docs/163): go up to someone and they speak; along the bottom are the words
// you could answer with, one each, and a click says the whole line. Also what is overheard, what
// people say when bumped or frightened, and the telephone ringing for you. The words come from
// npc-script.mjs through talk-run.mjs; the voices from the packs npc-voices.json lists, played by
// sound-player.mjs, with the mouth following the recording (npc-figures.mjs ``mouth``).
import { Conversation } from "./talk-run.mjs";
import { createManners } from "./street-manners.mjs";
import { hash32 } from "./people.mjs";
import { JAW_FPS, addPackMeta, beatAt, clipFor, doingOf, linesOf, overheard, phoneMonologue, playerVoice, react, setPlayerSex, setScript, setVoices, voiceFor } from "./npc-script.mjs";

const CSS = `
#city-say{position:fixed;left:50%;bottom:132px;transform:translateX(-50%);max-width:min(620px,92vw);display:none;flex-direction:column;align-items:center;gap:7px;z-index:34;pointer-events:none;font:15px/1.35 -apple-system,system-ui,sans-serif}
#city-say.on{display:flex}
#city-say .line{background:rgba(16,20,24,.82);color:#f4f5f6;border-radius:12px;padding:8px 14px;max-width:100%;text-wrap:balance;text-align:center}
#city-say .line b{font-weight:650;margin-right:7px;opacity:.75}
#city-say .line.me{background:rgba(24,74,128,.86)}
#city-say .hints{display:flex;flex-wrap:wrap;gap:7px;justify-content:center;pointer-events:auto}
#city-say button{border:1px solid rgba(255,255,255,.28);background:rgba(16,20,24,.86);color:#fff;border-radius:999px;padding:7px 15px;font:600 14px/1.1 -apple-system,system-ui,sans-serif;cursor:pointer;min-height:34px}
#city-say button:hover,#city-say button:focus-visible{background:#f4f5f6;color:#15191d;outline:none}
#city-say button.quiet{opacity:.75;font-weight:500}`;
//: How near you go up to someone, how near the talk holds, how long you stand before they speak (s),
//: and how long before the same one speaks to you again. It is you who go up to them: someone who is
//: standing there, within GO_UP_S of your stopping by them or turning to them (TURN of a circle), and one
//: talk each time. Whoever walks by while you stand says nothing (docs/172).
const NEAR_M = 1.9, KEEP_M = 4.5, STAND_S = 0.55, AGAIN_S = 45, GO_UP_S = 3, MOVED_M = 0.6, TURN = 0.45;
const HEAR_M = 9, LINE_S = (text) => 1.4 + text.length * 0.052;
const CALLS_EVERY_S = [1100, 2300];
//: A line you have heard is not said again for so long (s).
export const HEARD_S = 3600;
//: Listening in on a telephone call: stood this near and looking (m, s), or right beside them.
const READ_M = 7, LISTEN_M = 3.4, LISTEN_S = 3, BESIDE_M = 1.25;

//: ``v``: h, me() {x, z}, yaw(), speed(), people() (drawn, with x, z, id, person, talking, chat),
//: sound() (sound-player.mjs), weather(), hour(), personOf(entry) → {id, name, sex, age, tone, role,
//: job, mood, standing}, talkTo(who), letGo(id), askFavour(who, kind, {offer}), fmt(money), free()
//: (nothing else is up), callers() (kinds of call that make sense now), ring(on), base (URL);
//: converse(who, entry, ctx) (a conversation of its own for a known face, or null: fence-talk.mjs);
//: street() ({you, vehicles, rain, doors, dog, police}: street-manners.mjs), what they may remark on;
//: driver(vehicle) (whoever is at its wheel, as an entry); kindAt(entry) (the kind of place they are at).
export function createTalkBar(v) {
  // (No page of its own: the sidecar's (server/live/play.mjs) gives ``show`` for what the bar says, for
  // Unreal to draw, and ``load`` for the script's files.)
  const { h } = v, doc = v.show ? null : globalThis.document;
  const el = doc && h("div", { id: "city-say", role: "region", "aria-label": "Talking" });
  if (doc && !doc.getElementById("city-say-css")) doc.head.append(Object.assign(doc.createElement("style"), { id: "city-say-css", textContent: CSS }));
  doc?.body.append(el);
  const S = { ready: false, voices: false, conv: null, who: null, entry: null, stood: 0, at: null, met: new Map(), heard: new Map(), until: 0, nextCall: null, call: null, ringing: null, shown: "", packs: new Map(), heardAt: 0 };
  const speaking = new Map();       // person id -> {jaw, voice, until, t0, text, rate}
  const queue = [];                 // lines waiting for the one before: {t, run}
  let now = 0;
  const manners = createManners();
  //: Heard within the hour, oldest first: not said to you again.
  const recent = () => [...S.heard.keys()];
  function heard(...ids) { for (const id of ids) if (id) { S.heard.delete(id); S.heard.set(id, now); } for (const [id, t] of S.heard) { if (now - t < HEARD_S && S.heard.size < 4000) break; S.heard.delete(id); } }
  Object.defineProperty(S, "recent", { get: recent });

  const base = new URL(v.base, globalThis.location?.href || "http://localhost/").href;
  const get = v.load || ((name) => fetch(new URL(name, base)).then((r) => (r.ok ? r.json() : null)));
  S.loading = Promise.all([get("npc-script.json"), get("npc-voices.json").catch(() => null)]).then(([script, voices]) => {
    if (!script) return;
    setScript(script); S.ready = true;
    if (voices) { setVoices(voices); S.voices = true; S.store = voices.base || null; }
  }).catch((error) => console.warn("kerbside: the people's script did not load", error));

  const packUrl = (pack, ext) => new URL(`${pack}.${ext}`, new URL(S.store || "voices/", base)).href;
  async function packMeta(pack) {
    if (!S.packs.has(pack)) S.packs.set(pack, (v.meta?.(pack) || fetch(packUrl(pack, "json")).then((r) => (r.ok ? r.json() : null))).then((m) => { if (m) addPackMeta(pack, m); return m; }).catch(() => null));
    return S.packs.get(pack);
  }
  //: Said aloud where there is a recording of it, in the voice that is always theirs. Returns how
  //: long it takes (s): the clip's own length, else the time it takes to read.
  // (All recordings are of one loudness: a shout is played louder.)
  function speak(id, person, line, at, { db = 67 } = {}) {
    const voice = person.id === "!you" ? playerVoice(person.sex) : voiceFor(person), clip = S.voices && line.id && !line.textOnly ? clipFor(line.id, voice) : null, E = v.sound?.();
    const length = clip ? clip.length / (voice?.rate || 1) : LINE_S(line.text);
    const one = { text: line.text, t0: now, until: now + length, jaw: null, handle: null, rate: voice?.rate || 1 };
    speaking.set(id, one);
    if (clip && E?.on) {
      const meta = packMeta(clip.pack);
      one.handle = E.say({ key: id, url: packUrl(clip.pack, E.ext || "webm"), offset: clip.start, length: clip.length, at, db: db + (/!/.test(line.text) ? 5 : 0), onstart: () => { one.t0 = now; one.until = now + length; } });
      if (one.handle) meta.then(() => { one.jaw = clipFor(line.id, voice)?.jaw || null; });
    }
    return length;
  }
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

  function draw() {
    const c = S.conv, opts = c && now >= S.until ? c.options() : [];
    const line = S.line && now < S.lineUntil ? S.line : null;
    const sig = JSON.stringify([line, opts.map((o) => o.id), Boolean(S.ringing)]);
    if (sig === S.shown) return;
    S.shown = sig;
    if (!el) { v.show({ line, ringing: S.ringing?.name || null, hints: S.ringing ? [{ id: "answer", word: "Answer" }, { id: "ignore", word: "Ignore" }] : opts.map((o) => ({ id: o.id, word: o.word })) }); return; }
    el.classList.toggle("on", Boolean(line || opts.length || S.ringing));
    const button = (label, title, run, quiet = false) => h("button", { type: "button", className: quiet ? "quiet" : "", textContent: label, title, onclick: (e) => { e.stopPropagation(); run(); e.target.blur?.(); } });
    el.replaceChildren(...[
      line ? h("div", { className: `line${line.me ? " me" : ""}`, role: "status" }, line.name ? h("b", { textContent: line.name }) : "", line.text) : null,
      S.ringing ? h("div", { className: "line", role: "status" }, h("b", { textContent: "Phone" }), S.ringing.name) : null,
      S.ringing ? h("div", { className: "hints" }, button("Answer", "Take the call", answerCall), button("Ignore", "Let it ring out", stopRinging, true))
        : opts.length ? h("div", { className: "hints" }, ...opts.map((o) => button(o.word, o.say || o.word, () => pick(o.id), ["leave", "go", "help", "back"].includes(o.id)))) : null,
    ].filter(Boolean));
  }
  //: Said near you and not to you, with no recording of it yet: read, if you are near enough to have caught it.
  function readIt(person, line, at, took) {
    if (S.conv || S.ringing || (S.voices && clipFor(line.id, voiceFor(person))) || Math.hypot(at.x - v.me().x, at.z - v.me().z) > READ_M) return;
    show(person.name?.split(" ")[0], line.text, took);
  }
  const lengthOf = (person, line) => { const voice = person.id === "!you" ? playerVoice(person.sex) : voiceFor(person), clip = S.voices && line.id && !line.textOnly ? clipFor(line.id, voice) : null; return clip ? clip.length / (voice?.rate || 1) : LINE_S(line.text); };
  //: A line with what goes with it: its deed on the word it belongs to (``beat``), and a sum said after
  //: it in the same breath (``then``). Returns {took, beat} (s).
  function utter(id, person, line, at, more = {}) {
    const took = speak(id, person, line, at, more), beat = beatAt(line, person.id === "!you" ? playerVoice(person.sex) : voiceFor(person), took);
    if (line.deed) queue.push({ t: now + beat, run: line.deed });
    if (!line.then) return { took, beat };
    queue.push({ t: now + took + 0.1, then: true, run: () => speak(id, person, line.then, at, more) });
    return { took: took + 0.1 + lengthOf(person, line.then), beat };
  }
  function show(name, text, seconds, me = false) { S.line = { name, text, me }; S.lineUntil = now + seconds + 0.9; }
  //: Your own line, then theirs once you have said it.
  function play(said, line) {
    const mine = said ? null : speaking.get("!you"), you = said ? speak("!you", v.self(), said, v.me(), { db: 66 }) : Math.max(0, (mine?.until || 0) - now);
    if (said) show("You", said.text, you, true);
    S.until = now + you + (line ? 0.35 : 0);
    if (line) {
      const then = () => {
        const at = S.call ? v.me() : S.entry || v.me(), { took } = utter(S.call ? "!phone" : S.who.id, S.who, line, at, S.call ? { db: 62 } : {});
        show(S.who.name?.split(" ")[0], line.text, took); S.until = now + (line.then ? took : took * 0.6);   // (a price is heard out)
      };
      const c = S.conv;
      if (you) queue.push({ t: now + you + 0.3, run: () => { if (S.conv === c && S.who) then(); else line.deed?.(); } }); else then();
    }
  }
  function pick(id) {
    const c = S.conv;
    if (!c) return;
    if (!S.call) v.talkTo(S.who);
    const r = c.pick(id);
    if (!r) return;
    // (Spoken over: what they had still to say is not said.)
    for (let i = queue.length - 1; i >= 0; i -= 1) if (queue[i].then) queue.splice(i, 1);
    heard(r.said?.id, r.line?.id);
    play(r.said, r.line);
    if (r.favour) v.askFavour(S.who, r.favour.kind, { offer: r.favour.offer, thing: r.favour.thing }).then((d) => {
      // (Walked off before the answer: what was done is done all the same.)
      const line = c.decided(r.favour.kind, d, v.fmt);
      if (S.conv !== c) { line?.deed?.(); return; }
      play(null, line); draw();
      if (c.over) queue.push({ t: S.until + 2, run: () => { if (S.conv === c) end(); } });
    });
    if (r.ends) queue.push({ t: S.until + (r.line ? 1.2 : 0.2), run: () => { if (S.conv === c) end(); } });
    draw();
  }
  function begin(entry, topic = null) {
    const who = v.personOf(entry);
    if (!who) return false;
    const last = S.met.get(who.id), again = !topic && last && now - last.t < 150;
    S.entry = entry; S.who = who; S.call = null;
    const ctx = { weather: v.weather(), hour: v.hour(), seed: `${who.id}|${Math.floor(now / 30)}`, recent: recent() };
    S.conv = v.converse?.(who, entry, ctx) || new Conversation({ who, favours: true, ctx });
    const line = S.conv.begin(topic || (again && last.n > 1 ? "again" : null));
    if (!line) { S.conv = null; return false; }
    heard(line.id);
    S.met.set(who.id, { t: now, n: (again ? last.n : 0) + 1 });
    if (S.met.size > 80) S.met.delete(S.met.keys().next().value);
    v.talkTo(who);
    if (line.open) { S.until = now; pick(line.open); return true; }
    play(null, line); draw();
    return true;
  }
  function end() {
    if (S.who && !S.call) { v.letGo(S.who.id); const m = S.met.get(S.who.id); if (m) m.t = now; }
    if (S.call) v.onCall?.(false);
    S.conv = null; S.who = null; S.entry = null; S.call = null; draw();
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
  const BREAKS_OFF = new Set(["bump", "bump_again", "shove", "fist", "punched", "gun_out", "weapon_out", "shot", "crash", "near_miss", "ran_over", "splash", "sidewalk_car"]);
  function breakOff(id) {
    speaking.get(id)?.handle?.stop?.(); speaking.delete(id);
    drop(`call:${id}`); drop(`talk:${id}`);
    if (call?.id === id) call = null;
  }
  function exclaim(kind, entry) {
    if (!S.ready || !entry || (speaking.has(entry.id) && !BREAKS_OFF.has(kind))) return false;
    const who = v.personOf(entry); if (!who) return false;
    const line = react(kind, who, { weather: v.weather(), hour: v.hour(), seed: `${kind}|${Math.floor(now)}`, recent: recent() });
    if (!line) return false;
    if (BREAKS_OFF.has(kind)) breakOff(entry.id);
    heard(line.id);
    const took = speak(entry.id, who, line, entry, { db: 72 }), told = S.voices && clipFor(line.id, voiceFor(who));
    // (With no recording of it, it is read from as far off as it would have been heard.)
    if (Math.hypot(entry.x - v.me().x, entry.z - v.me().z) < (told ? 6 : 14)) show(who.name?.split(" ")[0], line.text, took);
    return true;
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
    const line = d < BESIDE_M && still ? call.m.close : call.near !== null && now - call.near > LISTEN_S ? call.m.stare : null;
    if (!line) return;
    drop(call.tag); heard(line.id);
    const took = speak(e.id, call.who, line, e, { db: 68 });
    show(call.who.name?.split(" ")[0], line.text, took); call = null;
  }
  function listen(people) {
    const you = v.me();
    for (const e of people) {
      const d = Math.hypot(e.x - you.x, e.z - you.z);
      if (d > HEAR_M || S.who?.id === e.id) continue;
      // Two stood talking: an exchange between them, turn by turn, once a while.
      const mate = e.chat?.with?.[0], key = e.chat?.id;
      if (key && mate && e.talking && !chats.has(key)) {
        const other = people.find((q) => q.id === mate), A = v.personOf(e), B = other && v.personOf(other);
        const o = A && B && overheard(A, B, { seed: key, recent: recent(), hour: v.hour(), weather: v.weather() });
        chats.set(key, now + 60);
        if (o) { heard(...o.turns.map((q) => q.id)); let t = now + 0.3; for (const turn of o.turns) { const [en, who] = turn.speaker === "a" ? [e, A] : [other, B]; queue.push({ t, tag: `talk:${e.id}`, with: other.id, run: () => { if (Math.hypot(en.x - v.me().x, en.z - v.me().z) < HEAR_M * 1.6) readIt(who, turn, en, speak(en.id, who, turn, en, { db: 62 })); } }); t += (S.voices ? clipFor(turn.id, voiceFor(who))?.length : 0) || LINE_S(turn.text) * 0.8; t += 0.35; } return; }
      }
      // One on the telephone: their half of it.
      const up = calling(e);
      if ((up || v.onPhone(e)) && !chats.has(`p:${e.id}`)) {
        const who = v.personOf(e), doing = up ? "shaken" : doingOf(e, { hour: v.hour(), kindAt: v.kindAt, dogOf: v.dogOf }), m = who && doing && phoneMonologue(who, { doing, event: up?.event, seed: `${e.id}|${Math.floor(now / 90)}`, recent: recent() });
        chats.set(`p:${e.id}`, now + 75);
        if (m) {
          heard(...m.lines.map((l) => l.id)); let t = now + 0.2; const tag = `call:${e.id}`, voice = voiceFor(who);
          // (Heard where they are by then: they walk on as they talk.)
          for (const line of m.lines) { queue.push({ t, tag, run: () => { const q = v.people().find((x) => x.id === e.id); if (q && !speaking.has(q.id)) readIt(who, line, q, speak(e.id, who, line, q, { db: 62 })); } }); t += ((S.voices && clipFor(line.id, voice)?.length / (voice?.rate || 1)) || LINE_S(line.text)) + 0.9 + (String(line.id).charCodeAt(1) % 7) * 0.22; }
          if (up) up.until = t;
          if (!call) call = { id: e.id, who, m, tag, near: null, until: t };
          return;
        }
      }
    }
    for (const [k, t] of chats) if (now > t) chats.delete(k);
  }

  //: Somebody who has something against you, passing near (or who owes you: ``v.owes(id)``, where the game keeps it): a
  //: word, once. Nobody else speaks unasked; a friend speaks first when you go up to them (talk-run.mjs).
  const known = new Map();      // (id: {kind, t, said})
  const KNOWN_EVERY_S = 600, KNOWN_M = 6, WRONGED = { shove: "known_sore", bump_again: "known_sore", splash: "known_sore", walk_off: "known_cool", punched: "known_scared", gun_out: "known_scared", ran_over: "known_scared" };
  //: Something has just happened to somebody: half of them get their phone out a little after and tell someone (doing
  //: "shaken", npc-script.mjs). ``shaken``: id -> {event, from, until}.
  const shaken = new Map(), HAPPENED = { shove: "shoved", bump_again: "shoved", punched: "hit", near_miss: "car", splash: "soaked", shot: "shots" };
  const calling = (e) => { const s = shaken.get(e.id); return s && now > s.from && now < s.until && !e.down && !e.chat && !e.fall && S.who?.id !== e.id ? s : null; };
  const wronged = (kind, e) => {
    const k = WRONGED[kind], event = HAPPENED[kind];
    if (event && e?.id && !e.car && ((e.entry || v.people().find((q) => q.id === e.id))?.person?.age ?? 30) >= 18 && hash32(e.id, kind, Math.floor(now / 60)) % 2) shaken.set(e.id, { event, from: now + 9 + hash32(e.id) % 9, until: now + 50 }); 
    if (k && e?.id) known.set(e.id, { kind: k, t: now, said: now });
  };
  let knownAt = 0;
  function recognize(people) {
    if (S.conv || now - knownAt < 1) return;
    knownAt = now;
    const you = v.me();
    for (const e of people) {
      if (!e.person || e.down || e.fall || e.ride || e.chat || v.onPhone(e) || speaking.has(e.id) || Math.hypot(e.x - you.x, e.z - you.z) > KNOWN_M) continue;
      const k = known.get(e.id);
      if (k && now - k.said < (k.kind ? 60 : KNOWN_EVERY_S)) continue;
      const kind = k?.kind || (v.owes?.(e.id) ? "known_owes" : null);
      if (!kind) continue;
      // (Not said yet, for somebody else was speaking: it is still to be said.)
      if (exclaim(kind, e)) { known.set(e.id, { kind: null, t: now, said: now }); return; }
    }
    if (known.size > 600) for (const [id, k] of known) if (now - k.said > KNOWN_EVERY_S) known.delete(id);
  }

  //: What you have done to somebody near, remarked on by them.
  function remark(people) {
    const s = v.street?.();
    if (!s) return;
    const near = people.filter((e) => e.person && !e.ride && !e.fall && Math.abs(e.x - s.you.x) < 32 && Math.abs(e.z - s.you.z) < 32 && Boolean(e.indoors) === Boolean(s.you.indoors))
      .map((e) => ({ id: e.id, x: e.x, z: e.z, yaw: e.yaw, moving: Boolean(e.moving), speed: e.speed || 0, down: Boolean(e.down), activity: e.activity, phone: v.onPhone(e), speaking: speaking.has(e.id), pair: Boolean(e.chat && e.talking), entry: e }));
    for (const { kind, who } of manners.step({ ...s, t: now, people: near, you: { ...s.you, busy: Boolean(S.conv) || s.you.busy } })) { const e = who.car ? v.driver?.(who) : who.entry, busy = speaking.has(e?.id); if (!exclaim(kind, e)) manners.why.set(kind, { t: now, reason: `${who.id} was chosen and did not${busy ? ": speaking already" : ""}` }); wronged(kind, who); }
  }

  return {
    get ready() { return S.ready; }, loading: S.loading,
    get talkingTo() { return S.call ? null : S.who?.id || null; },
    mouthOf, exclaim, ring, end, speak, state: S,
    //: Something you have just done, for whoever is near to remark on (street-manners.mjs ``did``).
    did: (kind, at) => manners.did(kind, at), why: () => Object.fromEntries(manners.why),
    //: They have something against you from now on ("punched": afraid; "shove": sore).
    wronged: (kind, id) => wronged(kind, { id }),
    //: Someone about to speak as ``role``: when each word of it is said, fetched beforehand (their deeds go by it).
    warm(person, role) { if (!S.ready || !S.voices || !person) return; const voice = person.id === "!you" ? playerVoice(person.sex) : voiceFor(person); for (const k of new Set(linesOf(role).map((l) => clipFor(l.id, voice)?.pack).filter(Boolean))) packMeta(k); },
    //: Said by anyone, outside a conversation (a robbery's words): {took, beat} s, or null when the script is
    //: not in. ``quiet``: heard, and written on the screen only when nothing else is.
    tell(id, person, line, at, { quiet = false, db = 70 } = {}) {
      if (!S.ready || !line) return null;
      const r = utter(id, person, line, at, { db });
      heard(line.id);
      if (!quiet || !S.line || now >= S.lineUntil) show(id === "!you" ? "You" : person.name?.split(" ")[0], line.text, r.took, id === "!you");
      return r;
    },
    pick: (id) => (S.ringing ? (id === "answer" ? answerCall() : id === "ignore" ? stopRinging() : null) : pick(id)),
    //: A line picked in a side panel: said by them (or by you), after ``after`` (your line) if there is one.
    voice(id, line, after = null) {
      const me = id === "!you", e = me ? null : v.people().find((q) => q.id === id), who = me ? v.self() : e ? v.personOf(e) : { id };
      const wait = after ? (clipFor(after.id, playerVoice(v.self().sex))?.length || LINE_S(after.text)) + 0.3 : 0;
      queue.push({ t: now + wait, run: () => speak(id, who, line, e || v.me()) });
    },
    says: (id) => { const s = speaking.get(id); return Boolean(s && now < s.until); },
    //: Clicked, or gone up to: they speak now.
    start: (entry, topic) => { if (!S.ready) return false; if (S.conv) end(); return begin(entry, topic); },
    frame(t, dt) {
      setPlayerSex(v.self()?.sex);
      now = t;
      for (let i = queue.length - 1; i >= 0; i -= 1) if (queue[i].t <= now) queue.splice(i, 1)[0].run();
      if (!S.ready) return;
      const you = v.me(), people = v.people();
      for (const [id, s] of speaking) if (s.handle && id !== "!you" && id !== "!phone") { const e = people.find((q) => q.id === id); if (e) s.handle.move(e.x, e.z); }
      if (S.ringing && now > S.ringing.until) stopRinging();
      if (S.conv && !S.call) {
        const e = people.find((q) => q.id === S.who.id);
        if (e) S.entry = e;
        const gone = e && Math.hypot(e.x - you.x, e.z - you.z) > KEEP_M;
        // (Walked off in the middle of it, with your answer still wanted.)
        if (gone && S.conv.options().some((o) => !["chat", "help", "go"].includes(o.id)) && !e.waits && !e.asked) manners.did("walk_off", { id: e.id, x: e.x, z: e.z });
        if (!e || gone || !v.free()) end();
      }
      if (!S.conv && !S.ringing && v.free()) {
        // Up to someone: near, ahead of you, and you have stopped there.
        let best = null, bd = NEAR_M;
        const fx = -Math.sin(v.yaw()), fz = -Math.cos(v.yaw());
        if (v.speed() >= 0.35 || !S.stop || Math.hypot(you.x - S.stop.x, you.z - S.stop.z) > MOVED_M || Math.cos(v.yaw() - S.stop.yaw) < Math.cos(TURN)) S.stop = { x: you.x, z: you.z, yaw: v.yaw(), t: now, spoke: false };
        // (One of the known faces, there for you, speaks whenever you stand by them: fence-talk.mjs.)
        const goneUp = !S.stop.spoke && now - S.stop.t < GO_UP_S;
        if (v.speed() < 0.35) for (const e of people) {
          // (``asked``: a clerk at a till has said hello already, and talks when you ask to: live/play-counter.mjs.)
          if (e.asked || (!e.waits && (!goneUp || e.moving))) continue;
          if (e.ride || e.down || e.fall || e.indoors || !e.person) continue;
          const dx = e.x - you.x, dz = e.z - you.z, d = Math.hypot(dx, dz);
          if (d < bd && (dx * fx + dz * fz) / Math.max(d, 0.01) > 0.55 && !(S.met.has(e.id) && now - S.met.get(e.id).t < AGAIN_S)) { best = e; bd = d; }
        }
        if (best && S.at === best.id) { S.stood += dt; if (S.stood > STAND_S) { S.stood = 0; S.at = null; S.stop.spoke = true; begin(best); } } else { S.at = best?.id || null; S.stood = 0; }
        if (S.nextCall === null) S.nextCall = now + CALLS_EVERY_S[0] * (0.4 + Math.random() * 0.6);
        if (now > S.nextCall) { S.nextCall = now + CALLS_EVERY_S[0] + Math.random() * (CALLS_EVERY_S[1] - CALLS_EVERY_S[0]); const kinds = v.callers(); if (kinds.length) ring(kinds[Math.floor(Math.random() * kinds.length)]); }
      }
      if (shaken.size) for (const [id, q] of shaken) if (now > q.until + 2) shaken.delete(id);
      if (shaken.size) for (const e of people) if (e.gesture?.key === `${e.id}:shaken`) { if (!calling(e)) e.gesture = null; } else if (calling(e)) e.gesture ||= { kind: "phone", f: 1, key: `${e.id}:shaken` };
      // (Done speaking, whether or not anybody is drawing their mouth: else they would never speak again.)
      if (now - S.heardAt > 0.8) { for (const [id, q] of speaking) if (now > q.until + 0.1) speaking.delete(id); S.heardAt = now; listen(people); }
      listenIn(people); remark(people); recognize(people);
      draw();
    },
  };
}
