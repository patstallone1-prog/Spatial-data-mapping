// The minds of the people near you. Their day is their plan (routines.mjs, fleet.mjs); within it,
// those close to you -- and only they: the full treatment costs -- weigh what they need now, see
// what is round them, remember it, pass it on, and go about together.
//
//   - Needs: how pressed they are (on their way to work or a train, or out for a stroll), how much
//     they want company (their temperament, how long since they last talked), how tired and how
//     hungry (their age, how far they have walked, the hour since their last meal).
//   - Seeing: someone they know coming along the street (within sight: in front of them, not
//     through a building), and what happens near them (a crash, a fight, an arrest, a siren).
//   - Deciding: two who know each other weigh stopping for a word against where they are going --
//     how close they are (BOND), how much each wants company, how pressed each is. Both must want
//     it to stop; else, if either cares to, a greeting in passing.
//   - A conversation is turns: one talks, the others listen, now and then nobody does. No words
//     are needed: what each is doing is the state (talking, listening, silent), and at the end of
//     a turn what the speaker had to tell goes to those who listened -- their news, which they
//     remember with who they had it from and pass on in their turn (gossip).
//   - Going about together: a household on the same walk walks side by side (two abreast, the
//     rest a step behind), now talking, mostly quiet; a household standing together at an event
//     talks among itself.
//
// The first half is pure (tests/city_npc_mind.test.mjs); createMinds keeps each one's mind and is
// asked by the page each frame (view.mjs) where each person near you stands and what they do.

import { hash32 } from "./people.mjs";

export const MIND = {
  near_m: 45,                 // the full treatment within this of you
  think_ms: 250,              // how often they look round
  see_m: 20, fov_deg: 200,    // how far and how wide they see
  notice_m: 14,               // someone they know is noticed this far off
  stop_m: 2.8,                // two who will talk stop when this close
  gap_m: 1.15,                // and stand this far apart (face to face)
  step_m: 0.5,                // at most this far off their way to do it
  chat_s: [12, 70],           // a word in the street (real seconds)
  turn_s: [1.6, 6.5],         // a turn talking
  pause_s: [0.4, 1.5],        // the silence between turns
  quiet_s: [4, 16],           // a household walking: the quiet between its talks
  bye_s: 1.3,                 // a wave at the end
  again_s: 240,               // the same two not stopped again for this long
  greet_s: 1.6,               // hello in passing
  group_m: 3.2,               // a household walking within this of each other is together
  abreast_m: 0.72,            // two side by side
  behind_m: 0.95,             // the third a step behind
  news_h: 30,                 // game hours a thing is worth telling
  keep: 800,                  // minds kept (the least lately seen let go)
  memories: 12,               // things each remembers
};
//: How close a tie is (relations.mjs tieBetween's words): how much stopping for it is worth.
export const BOND = { family: 1, flatmate: 0.8, friend: 0.9, neighbour: 0.5, coworker: 0.55, school_parent: 0.5, regular: 0.35, server: 0.35 };
//: How much a thing is worth telling (fresh, seen with their own eyes).
export const NEWS = { crash: 1, arrest: 0.9, fight: 0.85, scream: 0.6, siren: 0.35, market: 0.3, event: 0.3, met: 0.2 };

// A number 0..1 from a seed and a count.
const u01 = (seed, k) => (hash32(String(seed), k) % 100000) / 100000;
const lerp = (a, b, f) => a + (b - a) * f;
const clamp01 = (v) => Math.max(0, Math.min(1, v));

//: What they need now, each 0..1: ``hurry`` (where they are going and when), ``social`` (their
//: temperament and how long since they last talked), ``rest`` (their age and the walk so far),
//: ``hunger`` (the hour since the last meal). ``ctx``: {minute (of the game's day), activity,
//: temper (temperament.mjs: nerve, temper, patience, care, civic), age, walked_s, quiet_s}.
export function needsOf(ctx = {}) {
  const a = String(ctx.activity || "").toLowerCase(), T = ctx.temper || {}, m = ctx.minute ?? 720;
  let hurry = /to work|to school|to class|to the (bus|train|station|stop)|to catch|appointment|doctor|to court|late|to a shift|on shift|delivering|on a job/.test(a) ? 0.85
    : /home|stroll|walk(ing)? the|for a walk|errand|shop|market|event|park|wander|browsing|a drink|coffee|out/.test(a) ? 0.25 : 0.45;
  if (m >= 420 && m <= 560 && hurry > 0.3) hurry += 0.08;        // (the morning's rush)
  hurry = clamp01(hurry + ((T.temper ?? 0.5) - 0.5) * 0.3 - ((T.patience ?? 0.5) - 0.5) * 0.2);
  const social = clamp01(0.25 + 0.45 * (T.civic ?? 0.5) + 0.3 * Math.min(1, (ctx.quiet_s ?? 900) / 900));
  const rest = clamp01((ctx.age >= 70 ? 0.35 : ctx.age >= 55 ? 0.15 : 0.05) + (ctx.walked_s || 0) / 1800);
  const meals = [450, 750, 1110], last = meals.filter((x) => x <= m).pop() ?? meals[2] - 1440;
  const hunger = clamp01((m - last) / 300);
  return { hurry, social, rest, hunger };
}
//: How much one of them wants to stop for a word with the other (below 0: would rather not).
export const wantsChat = (bond, needs) => bond * (0.45 + needs.social) * (1 - needs.hurry) - 0.32;
//: What two who know each other do on meeting: "chat" (both want it), "greet" (one does, or both
//: a little), or null (strangers, or neither cares to).
export function decide(bond, needsA, needsB) {
  if (!(bond > 0)) return null;
  const a = wantsChat(bond, needsA), b = wantsChat(bond, needsB);
  if (a > 0 && b > 0) return "chat";
  if (Math.max(a, b) > -0.25) return "greet";
  return null;
}

//: A conversation's turns (seconds from its start, up to ``len_s``): [{who, t0, t1}], the
//: silences between them unlisted. Two take turns, now and then one going on; among more, any of
//: them next. A household walking talks a little and is quiet a while (``walking``).
export function turnsOf(ids, seed, len_s, { walking = false } = {}) {
  const out = [];
  let t = 0, prev = null, k = 0;
  while (t < len_s && k < 200) {
    const r = (j) => u01(`${seed}|${k}`, j);
    if (walking && k > 0 && r(5) < 0.55) t += lerp(MIND.quiet_s[0], MIND.quiet_s[1], r(6));
    let who = ids[Math.floor(r(1) * ids.length) % ids.length];
    if (ids.length === 2 && who === prev && r(2) > 0.2) who = ids.find((x) => x !== prev);
    if (ids.length > 2 && who === prev) who = ids[(ids.indexOf(prev) + 1) % ids.length];
    const len = lerp(MIND.turn_s[0], MIND.turn_s[1], r(3)) * (walking ? 0.7 : 1);
    if (t + len > len_s) break;
    out.push({ who, t0: t, t1: t + len });
    t += len + lerp(MIND.pause_s[0], MIND.pause_s[1], r(4));
    prev = who; k += 1;
  }
  return out;
}
//: Where a conversation is ``s`` seconds in: the turn (its index, -1 between turns) and what each
//: of them is doing -- "talking", "listening" or "silent".
export function chatState(chat, s) {
  const i = chat.turns.findIndex((q) => s >= q.t0 && s < q.t1);
  const T = i >= 0 ? chat.turns[i] : null, state = {};
  for (const id of chat.ids) state[id] = T ? (T.who === id ? "talking" : "listening") : "silent";
  return { i, who: T?.who ?? null, state };
}

//: Something remembered: {id (the same thing, the same id: a crash is one crash however many
//: tell of it), kind, x, z, t (game ms it happened), about, from (who told them: null, seen),
//: hops (how many tellings from the one who saw it)}. Kept the freshest and most worth telling.
export function remember(mind, item) {
  const had = mind.mem.find((m) => m.id === item.id);
  if (had) { if ((item.hops ?? 0) < had.hops) Object.assign(had, item); return false; }
  mind.mem.push({ hops: 0, from: null, ...item });
  if (mind.mem.length > MIND.memories) mind.mem.sort((a, b) => worth(b, item.t) - worth(a, item.t)).length = MIND.memories;
  return true;
}
//: How much a thing remembered is worth telling at game time ``t``: its kind, how fresh, how many
//: tellings away from the one who saw it.
export function worth(m, t) {
  const age_h = Math.max(0, (t - m.t) / 3_600_000);
  return (NEWS[m.kind] ?? 0.2) * Math.max(0, 1 - age_h / MIND.news_h) * 0.72 ** (m.hops || 0);
}
//: What the speaker tells the listener: the thing most worth telling that the listener does not
//: know (and that is not about the listener themself) -- remembered by the listener as told by
//: the speaker. Null when there is nothing.
export function tell(speaker, listener, t) {
  let best = null, bw = 0.02;
  for (const m of speaker.mem) {
    if (m.about === listener.id || listener.mem.some((q) => q.id === m.id)) continue;
    const w = worth(m, t);
    if (w > bw) { bw = w; best = m; }
  }
  if (!best) return null;
  remember(listener, { ...best, from: speaker.id, hops: (best.hops || 0) + 1 });
  return best;
}

//: Where the ``k``th of ``n`` walking together goes, off the middle of the group: ``side`` (m to
//: the right of the way) and ``back`` (m behind the front). Two abreast; the rest behind them.
export function formation(n, k) {
  if (n <= 1) return { side: 0, back: 0 };
  const row = Math.floor(k / 2), inRow = Math.min(2, n - row * 2), j = k % 2;
  const side = inRow === 1 ? 0 : (j === 0 ? -0.5 : 0.5) * MIND.abreast_m;
  const rows = Math.ceil(n / 2), back = row * MIND.behind_m - ((rows - 1) * MIND.behind_m) / 2;
  return { side, back };
}
//: Whether ``a`` (at x, z facing yaw) sees the point (bx, bz): near enough, in front of them
//: (their field of view), and -- ``blocked(x, z)``: a point in a building -- not through a wall.
export function sees(a, bx, bz, blocked = null, R = MIND.see_m) {
  const dx = bx - a.x, dz = bz - a.z, d = Math.hypot(dx, dz);
  if (d > R) return false;
  if (d > 1.5) {
    const fx = -Math.sin(a.yaw || 0), fz = -Math.cos(a.yaw || 0);
    if ((dx * fx + dz * fz) / d < Math.cos(((MIND.fov_deg / 2) * Math.PI) / 180)) return false;
  }
  if (blocked) for (const f of [0.25, 0.5, 0.75]) if (blocked(a.x + dx * f, a.z + dz * f)) return false;
  return true;
}

// ---- the people near you: their minds kept, asked each frame --------------------------------------

//: The minds of the city's people near you. ``tieOf(p, q)``: what q is to p (relations.mjs), or
//: null; ``householdOf(p)``: their household's id; ``temperOf(p)``: temperament.mjs's; ``blocked(x,
//: z)``: inside a building; ``onRoad(x, z)``: in the roadway (nobody stops to talk there);
//: ``gameNow()``: the game's ms; ``minuteOf()``: the minute of its day.
export function createMinds({ tieOf, householdOf = () => null, temperOf = () => ({}), blocked = null, onRoad = () => false, gameNow = () => Date.now(), minuteOf = () => 720, mayMeet = null }) {
  const minds = new Map();
  const chats = new Map();   // chat id -> {id, ids, turns, t0, until, spots, walking, told}
  const pending = new Map(); // "a|b" -> {a, b, since}: two who will stop when they are close
  const groups = new Map();  // person id -> {key, ids, chat}
  const stats = { chats: 0, greets: 0, told: 0, seen: 0, groups: 0 };
  let thoughtAt = -Infinity;
  const mindOf = (p) => {
    let m = minds.get(p.id);
    if (!m) {
      m = { id: p.id, name: p.name || null, mem: [], quietSince: performance.now() - u01(p.id, 1) * 900_000, walkedSince: null, chat: null, greet: null, again: new Map(), seen: 0 };
      minds.set(p.id, m);
      if (minds.size > MIND.keep) {
        let old = null;
        for (const q of minds.values()) if (!q.chat && (!old || q.seen < old.seen)) old = q;
        if (old) minds.delete(old.id);
      }
    }
    return m;
  };
  const needs = (e, m, now) => needsOf({ minute: minuteOf(), activity: e.activity, temper: temperOf(e.person), age: e.person?.age,
    walked_s: e.moving && m.walkedSince ? (now - m.walkedSince) / 1000 : 0, quiet_s: (now - m.quietSince) / 1000 });
  const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

  //: A conversation begun now among ``list`` (entries): each stands where they are, stepped a
  //: little toward the others so they are a talking distance apart, facing them.
  function startChat(list, now, { walking = false, len_s = null } = {}) {
    const ids = list.map((e) => e.id), seed = `${ids.join("|")}|${Math.floor(now / 60000)}`;
    const len = len_s ?? lerp(MIND.chat_s[0], MIND.chat_s[1], u01(seed, 7));
    const chat = { id: `chat:${seed}`, ids, t0: now, until: now + len * 1000, turns: turnsOf(ids, seed, len, { walking }), walking, told: new Set(), spots: new Map(), names: new Map(list.map((e) => [e.id, e.person?.name || "someone"])) };
    if (!walking) {
      const cx = list.reduce((s, e) => s + e.x, 0) / list.length, cz = list.reduce((s, e) => s + e.z, 0) / list.length;
      for (const e of list) {
        let dx = e.x - cx, dz = e.z - cz, d = Math.hypot(dx, dz);
        if (d < 0.05) { const a = u01(e.id, 3) * Math.PI * 2; dx = Math.sin(a); dz = Math.cos(a); d = 1; }
        // (Each a talking distance from the middle: from where they are, never more than a step.)
        const want = MIND.gap_m / 2 / Math.sin(Math.PI / Math.max(2, list.length)), move = Math.max(-MIND.step_m, Math.min(MIND.step_m, want - d));
        const x = e.x + (dx / d) * move, z = e.z + (dz / d) * move;
        chat.spots.set(e.id, { x, z, from: { x: e.x, z: e.z }, yaw: Math.atan2(-(cx - x), -(cz - z)) });
      }
    }
    for (const e of list) { const m = mindOf(e.person || e); m.chat = chat.id; m.quietSince = now; }
    chats.set(chat.id, chat);
    stats.chats += 1;
    return chat;
  }
  function endChat(chat, now) {
    chats.delete(chat.id);
    for (const id of chat.ids) {
      const m = minds.get(id);
      if (!m) continue;
      if (m.chat === chat.id) m.chat = null;
      m.quietSince = now;
      for (const o of chat.ids) if (o !== id) m.again.set(o, now);
    }
  }

  //: Once a frame, before anyone is placed: ``list`` the people drawn near you last frame (their
  //: entries: id, person, x, z, yaw, moving, activity, indoors, down), ``focus`` you, ``incidents``
  //: what is happening (view.mjs noteIncident's: {kind, x, z, t0}).
  function think(list, focus, now, incidents = []) {
    for (const chat of chats.values()) if (now >= chat.until + MIND.bye_s * 1000 || chat.ids.every((q) => !(minds.get(q)?.seen > now - 3000))) endChat(chat, now);
    if (now - thoughtAt < MIND.think_ms) return;
    thoughtAt = now;
    const t = gameNow();
    const near = [];
    for (const e of list) {
      if (!e?.person || e.down || e.fall || e.ride || e.indoors || e.through) continue;
      if (Math.abs(e.x - focus.x) > MIND.near_m || Math.abs(e.z - focus.z) > MIND.near_m) continue;
      const m = mindOf(e.person);
      m.seen = now;
      if (e.moving) m.walkedSince ??= now; else m.walkedSince = null;
      near.push(e);
    }
    // What they see happen: remembered (once each), where it was and when.
    for (const inc of incidents) {
      const kind = inc.kind === "punch" || inc.kind === "assault" ? "fight" : inc.kind;
      const id = `inc:${kind}:${Math.round(inc.x / 10)}:${Math.round(inc.z / 10)}:${Math.floor((inc.t0 || 0) / 120000)}`;
      for (const e of near) if (sees(e, inc.x, inc.z, blocked, MIND.see_m * 1.5) && remember(mindOf(e.person), { id, kind, x: inc.x, z: inc.z, t })) stats.seen += 1;
    }
    // Households going together: walking within reach of each other, the same way.
    groups.clear();
    const byHome = new Map();
    for (const e of near) {
      if (!e.moving && !/waiting/.test(e.activity || "")) continue;
      const h = householdOf(e.person);
      if (!h) continue;
      if (!byHome.has(h)) byHome.set(h, []);
      byHome.get(h).push(e);
    }
    for (const [h, list] of byHome) {
      if (list.length < 2) continue;
      const lead = list[0], fx = -Math.sin(lead.yaw), fz = -Math.cos(lead.yaw);
      const ids = list.filter((e) => Math.hypot(e.x - lead.x, e.z - lead.z) < MIND.group_m && -Math.sin(e.yaw) * fx + -Math.cos(e.yaw) * fz > 0.7).map((e) => e.id).sort((a, b) => hash32(a, "row") - hash32(b, "row"));
      if (ids.length < 2) continue;
      const key = `hh:${h}`;
      let chat = [...chats.values()].find((c) => c.walking && c.key === key);
      if (!chat && !ids.some((id) => minds.get(id)?.chat)) { chat = startChat(list.filter((e) => ids.includes(e.id)), now, { walking: true, len_s: 600 }); chat.key = key; }
      const g = { key, ids, chat: chat?.id ?? null };
      for (const id of ids) groups.set(id, g);
      stats.groups = groups.size;
    }
    // Standing together at an event (a household within a few steps, all stood): a word among them.
    const standing = new Map();
    for (const e of near) {
      if (e.moving || minds.get(e.id)?.chat || !/event|market|game|lawn|green|park/i.test(e.activity || "")) continue;
      const h = householdOf(e.person);
      if (!h) continue;
      if (!standing.has(h)) standing.set(h, []);
      standing.get(h).push(e);
    }
    for (const list of standing.values()) {
      const close = list.filter((e) => Math.hypot(e.x - list[0].x, e.z - list[0].z) < 2.6);
      if (close.length >= 2 && u01(`${close[0].id}|${Math.floor(now / 20000)}`, 9) < 0.5) startChat(close, now, { walking: false, len_s: 25 });
    }
    // Someone they know: noticed, weighed, met.
    for (let i = 0; i < near.length; i += 1) {
      const a = near[i], ma = mindOf(a.person);
      if (ma.chat || groups.has(a.id)) continue;
      for (let j = i + 1; j < near.length; j += 1) {
        const b = near[j], mb = mindOf(b.person);
        if (mb.chat || groups.has(b.id)) continue;
        const d = Math.hypot(a.x - b.x, a.z - b.z);
        if (d > MIND.notice_m) continue;
        if (now - (ma.again.get(b.id) ?? -Infinity) < MIND.again_s * 1000) continue;
        // (Not stopped in the road, nor at a crossing's kerb waiting for the lights.)
        if (onRoad(a.x, a.z) || onRoad(b.x, b.z)) continue;
        const key = pairKey(a.id, b.id);
        if (!sees(a, b.x, b.z, blocked) && !sees(b, a.x, a.z, blocked)) continue;
        let p = pending.get(key);
        if (!p) {
          const tie = tieOf(a.person, b.person);
          const bond = BOND[tie] ?? 0;
          const what = decide(bond, needs(a, ma, now), needs(b, mb, now));
          if (!what) { ma.again.set(b.id, now); mb.again.set(a.id, now); continue; }
          if (what === "greet") {
            ma.greet = { to: b.id, until: now + MIND.greet_s * 1000 }; mb.greet = { to: a.id, until: now + MIND.greet_s * 1000 };
            ma.again.set(b.id, now); mb.again.set(a.id, now);
            remember(ma, { id: `met:${key}:${Math.floor(t / 3_600_000)}`, kind: "met", about: b.id, x: a.x, z: a.z, t });
            stats.greets += 1;
            continue;
          }
          pending.set(key, p = { a: a.id, b: b.id, since: now, tie });
        }
        if (p.retry > now) continue;
        if (d <= MIND.stop_m) {
          pending.delete(key);
          // Whether they may stop here is not theirs to decide (npc-engine.mjs: nobody stops for
          // a word in a roadway, a crossing or a doorway, or where it would shut the pavement).
          // No: with a place close by, they look again in a few seconds; without, not this time.
          const may = mayMeet ? mayMeet(a, b) : null;
          if (may && !may.ok) {
            stats.refused = (stats.refused || 0) + 1;
            if (may.soon) pending.set(key, { ...p, retry: now + 2500 });
            else { ma.again.set(b.id, now); mb.again.set(a.id, now); }
            continue;
          }
          startChat([a, b], now);
          remember(ma, { id: `met:${key}:${Math.floor(t / 3_600_000)}`, kind: "met", about: b.id, x: a.x, z: a.z, t });
          remember(mb, { id: `met:${key}:${Math.floor(t / 3_600_000)}`, kind: "met", about: a.id, x: b.x, z: b.z, t });
        } else if (now - p.since > 20000) { pending.delete(key); ma.again.set(b.id, now); mb.again.set(a.id, now); }
      }
    }
    // The turns gone by: what the speaker had to tell, told to those who listened.
    for (const chat of chats.values()) {
      const s = (now - chat.t0) / 1000;
      chat.turns.forEach((T, k) => {
        if (T.t1 > s || chat.told.has(k)) return;
        chat.told.add(k);
        const sp = minds.get(T.who);
        if (!sp) return;
        for (const id of chat.ids) if (id !== T.who && minds.get(id) && tell(sp, minds.get(id), t)) stats.told += 1;
      });
    }
  }

  //: Where one of them is and what they do this frame (after their day and their reactions have
  //: placed them; not those talking with you, hurt, or in a shop): their place in a conversation,
  //: talking, listening or silent; walking in their household's two-and-two; a wave to someone
  //: they know going by. Returns ``hold``: their walk waits while they stand.
  //: (A conversation's state worked out once a frame, not once for each of its people.)
  const stateNow = (chat, now) => {
    if (chat._at !== now) { chat._at = now; chat._st = chatState(chat, (now - chat.t0) / 1000); }
    return chat._st;
  };
  function apply(e, now) {
    const m = minds.get(e.id);
    if (!m || m.seen < now - 1000) return null;
    const chat = m.chat ? chats.get(m.chat) : null;
    if (chat && !chat.walking) {
      const spot = chat.spots.get(e.id);
      if (!spot) return null;
      const ending = now >= chat.until;
      e.x = spot.x; e.z = spot.z; e.yaw = spot.yaw; e.moving = false; e.speed = 0;
      const other = chat.ids.find((q) => q !== e.id), name = chat.names.get(other) || "someone";
      if (ending) {
        e.talking = false; e.move = "Call"; e.moveKey = `${chat.id}:bye`; e.activity = `saying goodbye to ${name}`; e.mind = "goodbye";
      } else {
        const now2 = stateNow(chat, now), st = now2.state[e.id];
        e.mind = st;
        if (st === "talking") { e.talking = true; e.move = "Talk"; e.moveKey = now2.i; e.activity = `talking with ${name}`; }
        else if (st === "listening") { e.talking = false; e.move = u01(e.id, 11) < 0.35 ? "FoldArms" : null; e.moveKey = e.move ? `${chat.id}:listen` : null; e.activity = `listening to ${name}`; }
        else { e.talking = false; e.move = null; e.activity = `with ${name}`; }
      }
      e.chat = { id: chat.id, with: chat.ids.filter((q) => q !== e.id), state: e.mind };
      return { hold: true };
    }
    const g = groups.get(e.id);
    if (g) {
      // Two abreast, the rest a step behind: off the group's middle, across the way they go.
      const k = g.ids.indexOf(e.id), f = formation(g.ids.length, k), fx = -Math.sin(e.yaw), fz = -Math.cos(e.yaw);
      e.x += -fz * f.side - fx * f.back; e.z += fx * f.side - fz * f.back;
      const c = g.chat ? chats.get(g.chat) : null;
      if (c) { const st = stateNow(c, now).state[e.id] || "silent"; e.mind = st; e.talking = st === "talking"; e.chat = { id: c.id, with: g.ids.filter((q) => q !== e.id), state: st, walking: true }; }
      return null;
    }
    if (m.greet && now < m.greet.until) {
      e.mind = "greeting";
      if (!e.moving) { e.move = "Call"; e.moveKey = `greet:${m.greet.to}:${Math.floor(m.greet.until / 1000)}`; }
      else e.talking = true;
      return null;
    }
    return null;
  }

  return {
    think, apply,
    mindOf: (id) => minds.get(id) || null,
    report: () => ({
      minds: minds.size, chats: [...chats.values()].map((c) => ({ id: c.id, ids: c.ids, walking: c.walking, left_s: +((c.until - performance.now()) / 1000).toFixed(1), turns: c.turns.length, told: c.told.size,
        state: chatState(c, (performance.now() - c.t0) / 1000).state, spots: Object.fromEntries([...c.spots].map(([id, q]) => [id, [+q.x.toFixed(2), +q.z.toFixed(2)]])) })),
      groups: [...new Set(groups.values())].map((g) => g.ids), pending: pending.size, stats: { ...stats },
      news: [...minds.values()].filter((m) => m.mem.length).slice(0, 40).map((m) => ({ id: m.id, mem: m.mem.map((q) => `${q.kind}${q.from ? "<" + q.from : ""}#${q.hops}`) })),
    }),
  };
}
