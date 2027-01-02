// What you have just done to somebody, or are doing, that they would say something about (docs/179):
// walked into them, stood in their way, stared, followed them, leaned on the horn, soaked them, stopped
// your car in front of theirs, stood in a door, held a phone up at them, walked about with a gun. Nobody
// speaks to you unasked otherwise. The words are npc-script.mjs passing(), a sound or one to four words; who hears what is
// talk-bar.mjs. ``grade`` is how bad it was: 0 hardly anything (you brushed past), 1 a nuisance, 2 bad, 3 dreadful.
//
// Pure: no page, no clock. Both the page and the sidecar give it the street as it is, a step at a time:
//   step({t, you, people, vehicles, ...}) -> [{kind, who, grade}]     at most one, and mostly none
//     t: seconds. you: {x, z, yaw, speed, on: "foot"|"car"|"bike", armed: "gun"|"weapon"|null, blood, wet,
//       filming, carrying, jumping, onWalk, model, busy (talking with someone, or inside)}
//     people: [{id, x, z, yaw, moving, speed, down, activity, phone, pair}]     vehicles: [{id, x, z, yaw, speed, parked}]
//     rain; doors: [{x, z}] near you; dog: {x, z} | null (yours); police: {near, chase, held}
//   did(kind, {x, z, id, by})    something done at once: honk, shot, glass, crash, fight, punch, swing, drop, fall, shove,
//                                ran_over, left_car, walk_off, down
// ``who`` is an entry of ``people``, or of ``vehicles`` with ``car: true`` (its driver says it).

//: A person says something about you at most this often, any two people this far apart, the same thing this far apart (s).
export const AGAIN = { person_s: 40, any_s: 4.5, kind_s: 14 };
//: Passed over in silence: not thought about again for so long (s). (Asked at every step, everybody would speak sooner or later.)
export const LET_S = 12;
//: Things of a moment, done as you go by: a word at most, and not one after another (UNASKED ``passing_s``).
export const PASSING = new Set(["run_past", "brush", "drive_by", "jump"]);
//: How long you have to be at it before it is remarked on (s).
export const HOLD = { block: 1.3, stare: 5, too_close: 3, follow: 14, doorway: 3.5, block_car: 2.2, car_block: 6, eavesdrop: 4.5, queue: 9, light: 8, yard: 6, film: 1.5, arrest: 1 };
//: Who speaks to you unasked, and how often: every number of it, for the page and for the Unreal city (play test, 29 December
//: 2026: "people on the street were talking to me a lot"). In Unreal a talk is begun by a clear choice of yours (Enter, "Talk"), so
//: nobody starts on you as you go by; you hear of what you did to them (``DID``), and of anything else very seldom.
//:   stand_s     so long stood still by somebody before they start a talk; near_m: how near
//:   go_up_s     only within so long of your stopping there or turning to them (null: whenever you have stood long enough)
//:   same_s      so long before the same one starts again; between_s: before anybody at all does, or makes a remark (0: no rule)
//:   passing_s   so long between two people with a word about your going by too close (``PASSING``)
//:   armed_s     so long between two people crying out at what is in your hand
//:   others_...  talk between others: how loud (dB at 1 m), so long between two of them, and whether it is written on the screen too
//:   your_db     how loud your own voice is to you
//:   after_you_s how long after you are done their answer is sent off: in Unreal it is two steps of a tenth of a second on its way
export const UNASKED = Object.freeze({
  page: Object.freeze({ stand_s: 0.55, go_up_s: 3, near_m: 1.9, same_s: 45, between_s: 0, passing_s: 6, armed_s: 0, others_db: 62, others_between_s: 0, others_words: true, your_db: 66, after_you_s: 0.05 }),
  unreal: Object.freeze({ stand_s: 6, go_up_s: null, near_m: 2.2, same_s: 900, between_s: 240, passing_s: 14, armed_s: 10, others_db: 58, others_between_s: 25, others_words: false, your_db: 70, after_you_s: -0.08 }),
});
//: Things you did to them: these are always answered.
export const DID = new Set(["bump", "bump_again", "shove", "fist", "punched", "shot", "after_shot", "gun_out", "weapon_out", "ran_over", "near_miss", "splash", "sidewalk_car", "crash", "fight", "window",
  "down", "down_you", "knocked", "block_car", "car_block", "bad_park", "cut_in", "walk_off", "bike_walk"]);
const HEAR_M = 14, DANGER_M = 11, AFTER_SHOT = [5, 12];
//: What is said at once over whatever else is going on.
const LOUD = new Set(["knocked", "shot", "after_shot", "crash", "gun_out", "punched", "ran_over", "sidewalk_car", "near_miss", "fist", "shove"]);
//: Done to somebody's own body: they cry out each time, whatever anybody is saying (and not twice for one blow, s).
const DONE = new Set(["fist", "punched", "shove", "knocked"]), ONE_BLOW_S = 0.8;

//: How bad each is, where it does not go by how fast you were (0 to 3; not here: 1).
const GRADE = { brush: 0, drive_by: 0, stare: 0, queue: 0, light: 0, dog: 0, wet: 0, carry: 0, fall: 0, police_about: 0, shove: 2, fist: 2, honk_long: 2, splash: 2, crash: 2, fight: 2, window: 2, down: 2, down_you: 2, after_shot: 2, weapon_out: 2,
  punched: 3, knocked: 3, ran_over: 3, sidewalk_car: 3, gun_out: 3, shot: 3 };
//: You are running (m/s); a car goes by fast; how near a car or a shoulder goes by before anybody minds (m).
const RUNS = 3.4, FAST_CAR = 11, BRUSH_M = 0.85, CAR_BY_M = 3;

const fwd = (yaw) => ({ x: -Math.sin(yaw), z: -Math.cos(yaw) });
const far = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
//: How squarely ``a``, facing ``yaw``, looks at ``b`` (1: straight at them).
const facing = (a, yaw, b) => { const f = fwd(yaw), d = far(a, b) || 1; return ((b.x - a.x) * f.x + (b.z - a.z) * f.z) / d; };

//: ``allow(kind, mine)``: whether it may be said just now; ``mine``: you did it (false: they walked into you).
//: ``speaks(kind, grade, who, t)``: whether this person says anything of it at all (npc-script.mjs speaksUp); asked once each time.
export function createManners({ allow = () => true, speaks = () => true } = {}) {
  const held = new Map(), said = new Map(), bumped = new Map(), kinds = new Map(), queue = [], jumps = [], let_ = new Map();
  let last = -Infinity, shotAt = -Infinity, was = null, wasJump = false;

  //: How long ``key`` has been so, without a break of half a second.
  function long(key, on, t) {
    const h = held.get(key);
    if (!on) { if (h && t - h.seen > 0.5) held.delete(key); return 0; }
    if (!h || t - h.seen > 0.6) { held.set(key, { from: t, seen: t }); return 0; }
    h.seen = t; return t - h.from;
  }
  //: The last answer for each kind: who says it, or why nobody does (for checks).
  const why = new Map(), cried = new Map();
  let lastLoud = -Infinity;
  function did(kind, at = {}) { queue.push({ kind, at }); if (queue.length > 12) queue.shift(); }

  function step(s) {
    const { t, you } = s, people = (s.people || []).filter((q) => !q.down), out = [];
    // (Danger waits for nothing but other danger: a word about your running past does not use up the cry when you swing.)
    const lately = (kind, q) => (LOUD.has(kind) ? t - (cried.get(q.id) ?? -Infinity) < 6 : t - (said.get(q.id) ?? -Infinity) < AGAIN.person_s);
    const say = (kind, who, force = false, mine = true, grade = GRADE[kind] ?? 1) => {
      const no = (reason) => { why.set(kind, { t, reason }); return false; };
      if (!who) return no("nobody near who is free to");
      if (!allow(kind, mine)) return no("you are left alone");
      if (DONE.has(kind)) { if (t - (cried.get(who.id) ?? -Infinity) < ONE_BLOW_S) return no("they are crying out from the same blow"); }
      else if (!force && !LOUD.has(kind) && t - last < AGAIN.any_s) return no("somebody has just spoken");
      else if (LOUD.has(kind) && t - lastLoud < 1.2) return no("somebody is crying out this second");
      else if (lately(kind, who) || t - (kinds.get(kind) ?? -Infinity) < (LOUD.has(kind) ? 3 : AGAIN.kind_s)) return no("they, or this, only just");
      // (Most let a small thing go. They do not think it over again at the next step.)
      const hush = `${who.id}|${kind}`; if (t - (let_.get(hush) ?? -Infinity) < LET_S) return no("they let it go");
      if (!speaks(kind, grade, who, t)) { let_.delete(hush); let_.set(hush, t); if (let_.size > 200) let_.delete(let_.keys().next().value); return no("they let it go"); }
      why.set(kind, { t, reason: `said by ${who.id}` });
      out.push({ kind, who, grade, ...(mine ? {} : { mine }) }); last = t; said.set(who.id, t); kinds.set(kind, t);
      if (LOUD.has(kind)) { lastLoud = t; cried.set(who.id, t); if (cried.size > 200) cried.delete(cried.keys().next().value); }
      if (said.size > 200) said.delete(said.keys().next().value);
      return true;
    };
    const nearest = (at, reach, but = null, want = () => true) => { let best = null, bd = reach; for (const q of people) { if (q.id === but || !want(q)) continue; const d = far(q, at); if (d < bd) { bd = d; best = q; } } return best; };
    const here = you.at || you;
    //: Whoever is nearest of those who have not only just spoken: one who has does not keep the rest quiet.
    const ready = (kind) => (q) => (LOUD.has(kind) || !q.speaking) && !lately(kind, q);
    const bystander = (kind, at, reach, but = null) => say(kind, nearest(at, reach, but, ready(kind)));

    // ---- what was done at once ------------------------------------------------------------------------
    for (const q of queue.splice(0)) {
      if (q.after > t) { queue.push(q); continue; }
      const { kind, at } = q;
      const p = Number.isFinite(at.x) ? at : here, one = at.id ? people.find((q) => q.id === at.id) : null;
      if (kind === "honk") say(at.long ? "honk_long" : "honk", nearest(p, 9, null, (q) => facing(you, you.yaw, q) > -0.2));
      else if (kind === "shot") { shotAt = t; say("shot", nearest(p, 30, null, ready("shot")) || nearest(p, 30), true); }
      else if (kind === "glass") bystander("window", p, HEAR_M);
      else if (kind === "crash" || kind === "fight") bystander(kind, p, HEAR_M, at.id);
      else if (kind === "punch") { if (!one || !say("punched", one, true)) bystander("fight", p, HEAR_M, at.id); }
      else if (kind === "swing") say("fist", one || nearest(p, 3));
      else if (kind === "shove") say("shove", one || nearest(p, 3), true);
      else if (kind === "drop") bystander("litter", p, 6);
      else if (kind === "fall") bystander("fall", p, 8);
      // (Whoever went down cries out, then somebody who saw it.)
      else if (kind === "ran_over") { const hit = !q.after && at.id ? (s.people || []).find((o) => o.id === at.id) : null; if (hit && say("knocked", hit, true)) queue.push({ kind, at, after: t + 1.4 }); else say("ran_over", nearest(p, HEAR_M, at.id), true); }
      else if (kind === "down") bystander(at.by === "you" ? "down_you" : "down", p, 9, at.id);
      else if (kind === "left_car") { if (at.onWalk) say("bad_park", nearest(p, 7)); }
      else if (kind === "walk_off") say("walk_off", one, true);
    }
    if (t - shotAt > AFTER_SHOT[0] && t - shotAt < AFTER_SHOT[1] && !out.length && say("after_shot", nearest(here, 9, null, (q) => !q.moving && t - (said.get(q.id) ?? -Infinity) > AGAIN.person_s))) shotAt = -Infinity;
    if (you.busy) { was = { t, ...you }; return out; }

    // ---- you are dangerous ----------------------------------------------------------------------------
    const looker = (reach) => nearest(here, reach, null, (q) => q.yaw === undefined || facing(q, q.yaw, here) > -0.3);
    if (s.police?.held) { if (long("arrest", true, t) > HOLD.arrest) say("arrest", nearest(here, HEAR_M)); return out; }
    long("arrest", false, t);
    if (you.on === "foot" && you.armed) say(you.armed === "gun" ? "gun_out" : "weapon_out", looker(DANGER_M));
    if (s.police?.chase) say("chase", nearest(here, HEAR_M)); else if ((s.police?.near || 0) >= 3 && you.on === "foot") say("police_about", nearest(here, 4));

    // ---- at the wheel, or on a bicycle -------------------------------------------------------------------
    if (you.on !== "foot") {
      const v = Math.abs(you.speed || 0), f = fwd(you.yaw);
      if (you.on === "car" && you.onWalk && v > 2) say("sidewalk_car", nearest(here, 12, null, (q) => facing(you, you.yaw, q) > 0));
      for (const q of people) {
        const dx = q.x - you.x, dz = q.z - you.z, along = dx * f.x + dz * f.z, side = Math.abs(dx * f.z - dz * f.x);
        if (you.on === "bike") { if (you.onWalk && v > 1.8 && Math.abs(along) < 1.2 && side < 1.7) say("bike_walk", q); continue; }
        if (v > 4 && Math.abs(along) < 2.6 && side < 1.95) say("near_miss", q, false, true, v < 6 ? 1 : side < 1.4 || v > FAST_CAR ? 3 : 2);
        else if (s.rain && v > 6 && Math.abs(along) < 2.6 && side < 4) say("splash", q);
        else if (you.on === "car" && v > 6 && Math.abs(along) < 2.6 && side < CAR_BY_M) say("drive_by", q, false, true, v > FAST_CAR ? 1 : 0);
      }
      if (you.on === "car") {
        const behind = v < 0.4 && !you.onWalk ? (s.vehicles || []).find((c) => !c.parked && Math.abs(c.speed || 0) < 0.6 && far(c, you) < 11 && facing(you, you.yaw, c) < -0.85 && facing(c, c.yaw, you) > 0.85) : null;
        if (long("car_block", Boolean(behind), t) > HOLD.car_block) say("car_block", { ...behind, car: true });
      }
      was = { t, ...you }; return out;
    }

    // ---- on foot ---------------------------------------------------------------------------------------
    const v = you.speed || 0, still = v < 0.35;
    const stopped = !you.onWalk && still ? (s.vehicles || []).find((c) => !c.parked && Math.abs(c.speed || 0) < 0.5 && far(c, you) < 7.5 && facing(c, c.yaw, you) > 0.9) : null;
    if (long("block_car", Boolean(stopped), t) > HOLD.block_car) say("block_car", { ...stopped, car: true });
    if (you.jumping && !wasJump) {
      // (At somebody, or up and down beside them.)
      const at = nearest(here, 1.7, null, (q) => facing(you, you.yaw, q) > 0.4); if (at) say("jump", at, false, true, v > RUNS ? 2 : 1);
      jumps.push(t); while (jumps.length && t - jumps[0] > 5) jumps.shift(); if (jumps.length >= 3 && say("jump", nearest(here, 5))) jumps.length = 0; }
    wasJump = Boolean(you.jumping);
    const door = still && (s.doors || []).find((d) => far(d, you) < 1.1);
    for (const q of people) {
      const d = far(q, you);
      if (d > 9) continue;
      const seesMe = q.yaw === undefined || facing(q, q.yaw, you) > 0.3, meets = q.moving && facing(q, q.yaw ?? 0, you) > 0.85, k = `${q.id}|`;
      if (d < 0.62 && (v > 0.7 || (q.speed || 0) > 0.7) && !(q.moving && !meets && v < 0.7)) {
        const b = bumped.get(q.id), again = b && t - b.t < 150 && t - b.t > 3;
        if (!b || t - b.t > 3) { bumped.set(q.id, { t }); if (bumped.size > 60) bumped.delete(bumped.keys().next().value); if (again) said.delete(q.id); say(again ? "bump_again" : "bump", q, true, v > 0.7, v > RUNS ? 2 : v > 0.7 ? (again ? 2 : 1) : 0); }
        else b.t = t;
        continue;
      }
      // (Beside you as you go by. Straight ahead, you are about to walk into them.)
      const abeam = facing(you, you.yaw, q) < (v > RUNS ? 0.8 : 0.5);
      if (v > RUNS && d < 1.3 && abeam) { say("run_past", q, false, true, d < BRUSH_M || v > 6 ? 1 : 0); continue; }
      if (v > 0.7 && d < BRUSH_M && abeam && (q.moving ? meets : true) && !q.pair) { say("brush", q); continue; }
      if (long(`${k}block`, still && meets && d < 1.5, t) > HOLD.block) say("block", q);
      if (door && meets && d < 3 && long(`${k}door`, true, t) > HOLD.doorway) say("doorway", q);
      if (you.filming && d < 6 && facing(you, you.yaw, q) > 0.9) { if (long(`${k}film`, true, t) > HOLD.film) say("film", q); }
      if (q.phone || q.pair) { if (q.pair && long(`${k}hear`, still && d < 2.2, t) > HOLD.eavesdrop) say("eavesdrop", q); if (q.pair) continue; }
      if (long(`${k}close`, still && !q.moving && d < 0.85, t) > HOLD.too_close) say("too_close", q);
      if (long(`${k}stare`, still && !q.moving && seesMe && d > 2.4 && d < 6 && facing(you, you.yaw, q) > 0.975, t) > HOLD.stare) say("stare", q);
      if (long(`${k}follow`, v > 0.8 && q.moving && d > 1 && d < 7 && facing(you, you.yaw, q) > 0.8 && facing(q, q.yaw ?? 0, you) < -0.6, t) > HOLD.follow) say("follow", q);
      if (you.wet && d < 3 && seesMe) say("wet", q);
      if (you.blood && d < 4 && seesMe) say("blood", q);
      if (you.carrying && d < 2.2 && seesMe && !still) say("carry", q);
      if (s.dog && far(s.dog, q) < 1.1) say("dog", q);
      const waits = /full\)|queue|in line/.test(q.activity || "");
      if (waits && still && d < 1.1 && long(`${k}cut`, true, t) > 1.2) say("cut_in", q);
      else if (waits && long(`${k}line`, still && d < 2.4, t) > HOLD.queue) say("queue", q);
      if (/waiting (to cross|for a legal crossing)/.test(q.activity || "") && long(`${k}light`, still && d < 2.4, t) > HOLD.light) say("light", q);
      if (q.atHome && long(`${k}yard`, still && d < 7, t) > HOLD.yard) say("yard", q);
    }
    was = { t, ...you };
    if (held.size > 400) for (const [k, h] of held) if (t - h.seen > 2) held.delete(k);
    return out;
  }
  return { why, step, did, get last() { return was; } };
}
