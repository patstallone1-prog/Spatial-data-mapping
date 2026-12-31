// A hearing of yours at the courthouse (courthouse.mjs), played in the room (2026-11-24).
//
// The link in your summons brings you here: the city's own streets are put away, the courthouse
// is built under where you stood (closed in: nothing of the city is seen from it) and you are set
// down in the corridor outside Department 12. Nothing begins by itself. Go into the courtroom, and
// your own chair is shown (``state().chair``); walk about as long as you like; the hearing starts
// when you sit down in it, and not before (the owner, 30 December 2026). Then: all rise, the judge
// comes in from chambers, the charges are read, the prosecutor opens, those it was done to say so,
// the defence answers, the jury goes out and comes back, the foreperson reads the verdict, the judge
// passes sentence with the gavel, and court is over: you are back where you were, the sentence
// carried out (law.mjs cmd_court_conclude, trial.mjs rule).
//
// You may go at any time. Before it has begun, nothing has happened: your case waits for its hour,
// or for you to come again. In the middle of it, it is decided without you, and you are told so
// first (law.mjs cmd_court_leave). So no case is ever stuck.
//
// ``api`` beside what the page gives: say(id, person, line, at) -> seconds of its recording, or null
// (then it is read); sitting() -> {x, z} of the seat you are in, or null; getUp(); harmed(list) -> [{..., person}];
// resident(role, n) -> one of the city's people; askLeave({started, lines, leave}) -> true when it asks itself.
import { beatsOf, lineOf, sentenceSay, verdictSay } from "./court-words.mjs";
import { JURY_GAP_M, WAYS, atExit, buildCourthouse, canWalk, castOf, juryFile, roomAt, seatsOf } from "./courthouse.mjs";

//: Out in the corridor for so long once it has begun, and it is decided without you (s).
export const OUT_S = 20;
//: How near your own chair a seat has to be to be it (m).
const CHAIR_M = 0.6;
//: Between two sentences of one speaker, and after the last of them (s); one with no recording is read at this pace.
const BREATH_S = 0.35, AFTER_S = 0.7, readS = (text) => Math.max(2.2, 1.2 + String(text).split(/\s+/).length * 0.36);
//: Up from a chair, and down on to it: as long as the captured moves last (moves-1230/INDEX.md StandUp, SitDown).
const RISE_S = 2.0, SIT_S = 2.3;
//: How fast they walk in here (m/s).
const PACE = 1.25;

const CSS = `#city-court{position:fixed;left:50%;bottom:92px;transform:translateX(-50%);width:min(860px,92vw);background:rgba(14,20,32,.9);color:#f4efe2;border:1px solid #d4b25c;border-radius:10px;padding:12px 16px;font:15px/1.45 Georgia,serif;z-index:60;box-shadow:0 8px 30px rgba(0,0,0,.4)}
#city-court .who{font:bold 12px Arial,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:#d4b25c;margin-bottom:4px;display:flex;gap:8px;align-items:center}
#city-court .who .tag{background:#d4b25c;color:#141a26;border-radius:4px;padding:1px 6px}
#city-court .hint{font:11px Arial,sans-serif;color:#b9b2a0;margin-top:6px}
#city-court[hidden]{display:none}`;

export function createCourtSession(api) {
  const { THREE, R, ctx, group, send, notify, me, glass, onEnd, hear } = api;
  const S = { active: false, phase: null };
  let built = null, O = null, cast = [], byId = new Map(), beats = [], beat = -1, beatT = 0, file = null, caseId = null, back = null, hidden = [], result = null, exitNoted = 0, gavelT = -1, about = null, queue = [], sayT = 0, saying = null, clock = 0, outT = 0, told = "", starting = false, nudged = 0, pushed = 0, asked = false, marker = null;
  const doc = globalThis.document;
  //: Over your chair, on the page, till you sit in it: seen through everything, as a map's pin is. (Unreal has its own: KerbsideCourt.cpp.)
  function pin() {
    const c = doc.createElement("canvas"); c.width = 256; c.height = 128; const x = c.getContext("2d"); x.textAlign = "center";
    x.fillStyle = "rgba(20,23,29,.85)"; x.beginPath(); x.roundRect?.(28, 8, 200, 58, 16); x.fill(); x.fillStyle = "#fff"; x.font = "bold 32px Arial, sans-serif"; x.fillText("Your chair", 128, 48); x.fillStyle = "#e0a020"; x.beginPath(); x.moveTo(98, 78); x.lineTo(158, 78); x.lineTo(128, 122); x.fill();
    const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false, transparent: true })), at = seatsOf().defence[0]; s.scale.set(1.1, 0.55, 1); s.position.set(at.x, 1.75, at.z); s.renderOrder = 50; return s;
  }
  const box = (() => { if (!doc) return null; if (!doc.getElementById("city-court-css")) doc.head.append(Object.assign(doc.createElement("style"), { id: "city-court-css", textContent: CSS })); const el = doc.createElement("div"); el.id = "city-court"; el.hidden = true; doc.body.append(el); return el; })();
  const caption = (name, tag, text, hint = true) => {
    // (No page: the sidecar tells Unreal, server/live/play.mjs.)
    api.caption?.(text ? { name: name || "", tag: tag || "", text } : null);
    if (!box) return;
    box.hidden = !text; if (!text) return;
    box.innerHTML = "";
    const who = doc.createElement("div"); who.className = "who"; who.append(Object.assign(doc.createElement("span"), { textContent: name || "" })); if (tag) who.append(Object.assign(doc.createElement("span"), { className: "tag", textContent: tag }));
    box.append(who, Object.assign(doc.createElement("div"), { textContent: text }));
    if (hint) box.append(Object.assign(doc.createElement("div"), { className: "hint", textContent: "Space: on to the next. Walk out, and it is decided without you." }));
  };
  const L = (x, z) => ({ x: O.x + x, z: O.z + z });          // the plan's frame to the world's
  const local = (x, z) => ({ x: x - O.x, z: z - O.z });
  const TAGS = { judge: "Judge", prosecutor: "Prosecution", defender: "Defence", harmed: "Harmed", saw: "Witness", you: "You", bailiff: "Bailiff", jury: "Foreperson" };
  //: Your own chair, in the world's frame: at the defence table, on the right as you come in.
  const myChair = () => { const s = seatsOf().defence[0], w = L(s.x, s.z); return { x: w.x, y: O.y, z: w.z, yaw: s.yaw, h: 0.45 }; };
  //: What to do now, on the screen until it is done.
  function guide() {
    const here = local(me().x, me().z), inside = roomAt(here.x, here.z)?.id === "court", text = inside
      ? "Sit down in your chair: the table on the right, with the marker over it. It starts when you sit. You can look around first."
      : "Go into the courtroom through the double doors. Nothing starts until you sit down in your chair.";
    if (text !== told) { told = text; caption(`Your case: ${about.title}`, "", text, false); }
    return inside;
  }

  //: Into court for case ``cid``: asked of the world, then the building put up and you in it.
  async function enter(cid) {
    if (S.active || starting) return false;
    starting = true;
    let r; try { await api.words?.(); r = await send("court_session", { case: cid, start: false }); } finally { starting = false; }
    if (!r.ok) { notify(r.error); return false; }
    about = r; file = r.file; caseId = r.case || cid; result = null; told = ""; queue = []; saying = null; outT = 0; clock = 0; nudged = 0; pushed = 0;
    const here = me();
    back = { x: here.x, y: here.y - ctx.standY, z: here.z, yaw: ctx.avatar?.rotation.y ?? 0, fp: Boolean(ctx.isFirstPerson?.()) };
    // Under where you stood, closed in: the page's own world put away while you are here.
    O = api.originFor?.(here) || { x: here.x - 6, y: (ctx.groundAt?.(here.x, here.z) ?? here.y) - 70, z: here.z - 25 };
    const judgeName = typeof file.judge === "string" ? file.judge.replace(/^(the )?(hon\.?|judge)\s+/i, "") : "";
    built = (api.build || buildCourthouse)(THREE, { judge: judgeName, glass });
    built.group.position.set(O.x, O.y, O.z);
    group.add(built.group);
    if (doc) built.group.add(marker = pin());
    hidden = [];
    const keep = new Set(); for (let o = ctx.avatar; o; o = o.parent) keep.add(o);
    for (const o of ctx.root.children) if (o !== group && !keep.has(o) && !o.isLight && o.visible) { o.visible = false; hidden.push(o); }
    // Who it was done to, as they are: the very people, for as long as this lasts. (Whoever the city does not know any more stays away.)
    const came = (r.harmed || []).filter((q) => q.state === "here"), known = came.length ? api.harmed?.(came) || [] : [];
    const saw = file.exhibits.find((e) => e.kind === "statement");
    about.here = known; about.names = (state) => (r.harmed || []).filter((q) => q.state === state && q.name).map((q) => q.name).join(", ");
    about.witness = !known.length && saw?.witness ? { name: saw.witness, sure: Boolean(saw.sure) } : null;
    cast = castOf(R, { ...file, script: about.witness ? (file.script || []).filter((l) => l.who === "witness" && l.name === about.witness.name) : [] }, { severity: r.severity, seed: String(r.case), harmed: known, resident: api.resident });
    byId = new Map(cast.map((c) => [c.id, c]));
    for (const c of cast) { c.at = { x: c.seat.x, z: c.seat.z }; c.yaw = c.seat.yaw; c.sitting = Boolean(c.sits); c.path = null; c.activity = c.sitting ? "sitting" : "standing"; c.turnedAt = -99; }
    const judge = byId.get("court:judge"); if (judge) { const ch = seatsOf().chambers[0]; judge.at = { x: ch.x, z: ch.z }; judge.yaw = ch.yaw; judge.sitting = true; }
    beats = []; beat = -1; beatT = 0; S.active = true; S.phase = "room";
    ctx.firstPerson?.(true);
    ctx.setFloor?.(O.y);
    const st = L(0, 30.5);
    ctx.placeAvatar(st.x, O.y, st.z, Math.PI / 2);   // (facing the courtroom's doors: the body's yaw)
    ctx.setPitch?.(-0.04);
    doc?.addEventListener("keydown", onKey, true);
    const n = cast.filter((c) => c.role === "public").length;
    notify(`The Superior Court, 400 McAllister Street. Your case: ${about.title}.${n ? ` ${n} have come to watch.` : ""}`);
    guide();
    return true;
  }
  //: You are in your chair: the court opens your case, and it is heard from here on.
  async function begin() {
    if (starting || S.phase !== "room") return;
    starting = true;
    const id = caseId; let r; try { r = await send("court_session", { case: id }); } finally { starting = false; }
    if (!S.active || caseId !== id || S.phase !== "room") return;
    if (!r.ok) { notify(r.error); return; }
    if (r.file) file = r.file;
    const kinds = file.exhibits.filter((e) => e.side === "people"), of = (kind) => kinds.find((e) => e.kind === kind);
    // (By the names they go by in the city, whatever the police wrote down.)
    // (Those who could not come as well: else one of two reads as nobody.)
    const known = new Map([...(about.harmed || []).map((q) => [q.id, api.nameOf?.(q.id) || q.name]), ...about.here.map((q) => [q.id, q.person?.name || q.name])]), charges = (r.charges || about.charges).map((q) => (known.get(q.harmed?.id) ? { ...q, harmed: { ...q.harmed, name: known.get(q.harmed.id) } } : q));
    beats = beatsOf({ charges, priors: r.priors, proof: [of("camera"), of("report")].filter(Boolean), here: about.here, witness: about.witness,
      hospital: (about.harmed || []).filter((q) => q.state === "hospital").length, hospitalNames: about.names("hospital"), dead: (about.harmed || []).filter((q) => q.state === "dead").length, deadNames: about.names("dead"),
      lawyer: file.defence?.kind !== "self" ? file.defence?.name || "your lawyer" : null, weak: (file.score ?? 1) < 0.42 });
    S.phase = "hearing"; beat = 0; startBeat(beats[0]);
  }
  function onKey(e) { if (S.active && e.code === "Space" && beat >= 0 && beats[beat] && !["out", "deliberate", "back", "verdict"].includes(beats[beat].kind)) { e.preventDefault(); e.stopPropagation(); next(); } }
  //: On to the next thing said, or done.
  function next() { if (S.phase !== "hearing") return; if (queue.length) { sayT = 0; return; } if (["out", "back"].includes(beats[beat]?.kind)) return; beatT = 1e9; }   // (twelve people on their way are not hurried)

  //: Someone walks a way (plan points), then sits or stands where they end.
  function walk(c, pts, then = null, sit = true) { c.path = pts.map(([x, z]) => ({ x, z })); c.pathK = 0; c.then = then; c.sitAfter = sit; c.sitting = false; c.goAt = 0; }
  //: The jury out, or back: all up, then one behind the other (courthouse.mjs juryFile).
  function file12(back) {
    const line = juryFile(cast.filter((x) => x.role === "juror"), back), gap = JURY_GAP_M / PACE, first = Math.max(...line.map((q, k) => q.lead / PACE - k * gap));
    line.forEach(({ c, pts, lead, to }, k) => { rise(c, true); walk(c, pts, () => { c.at = { x: to.x, z: to.z }; c.yaw = to.yaw; }, true); c.goAt = clock + RISE_S + first + k * gap - lead / PACE; });
  }
  //: Whether they are on their way (up first, then off when it is their turn).
  const going = (c) => Boolean(c.path) && clock - c.turnedAt >= RISE_S && clock >= (c.goAt || 0);
  //: Up, or down again: the move takes its time, and is known by its name where there is one (``act``).
  function rise(c, on) { if (!c || Boolean(c.sitting) !== on || c.path) return; c.sitting = !on; c.turnedAt = clock; }
  const whoIs = (who) => byId.get({ prosecution: "court:people", defence: "court:defence" }[who] || (who === "witness" ? "court:witness:0" : `court:${who}`)) || null;
  const speakerOf = (role, b) => (role === "you" ? null : role === "prosecutor" ? byId.get("court:people") : role === "defender" ? byId.get("court:defence") : role === "jury" ? byId.get("court:juror:0") : role === "harmed" || role === "saw" ? whoIs(b.who) : byId.get(`court:${role}`)) || null;
  //: The next sentence of this beat: said by whoever has it, in their own voice, and written up meanwhile.
  function sayNext(b) {
    const q = queue.shift(); if (!q) return;
    const c = speakerOf(q.role, b), line = lineOf(q, c?.person, `${caseId}|${q.moment}`), you = q.role === "you", at = c ? L(c.at.x, c.at.z) : me();
    for (const x of cast) if (x.activity === "talking" && x !== c) x.activity = x.sitting ? "sitting" : "standing";
    if (c) c.activity = "talking";
    const took = line.id ? api.say?.(you ? "!you" : c?.id || "court:room", you ? null : c?.person, line, at) : null;
    saying = c?.id || null;
    sayT = (took || readS(`${line.text} ${q.note || ""}`)) + (queue.length ? BREATH_S : AFTER_S);
    caption(you ? "You" : c?.name || TAGS[q.role], you ? "" : TAGS[q.role], q.note ? `${line.text} (${q.note})` : line.text);
  }
  function startBeat(b) {
    beatT = 0; saying = null;
    const c = whoIs(b.who);
    for (const x of cast) if (x.activity === "talking") x.activity = x.sitting ? "sitting" : "standing";
    queue = [...(b.say || [])]; sayT = 0;
    // (Whoever has said their piece sits down again.)
    for (const x of cast) if (["prosecution", "defence"].includes(x.role) && x !== c && !(b.by === "prosecution" && x.role === "prosecution")) rise(x, false);
    if (b.kind === "rise") {
      for (const x of cast) if (x.role !== "judge") rise(x, true);
      const j = byId.get("court:judge"); if (j) walk(j, [[j.at.x, j.at.z], ...WAYS.judgeIn, [19.45, 25.0]], () => { j.yaw = Math.PI / 2; }, false);
    } else if (b.kind === "order") {
      for (const x of cast) if (x.sits && x.role !== "judge") rise(x, false);
      const j = byId.get("court:judge"); if (j) { if (j.path) { j.path = null; j.sitting = false; } j.at = { x: 19.45, z: 25.0 }; j.yaw = Math.PI / 2; rise(j, false); }
      gavelT = 0;
    } else if (b.kind === "call") {
      if (c) { rise(c, true); const st = seatsOf().witness[0]; c.stand = true; walk(c, [...outOf(c), ...WAYS.toStand, [st.x, st.z]], () => { c.yaw = st.yaw; }, true); }
    } else if (b.kind === "step_down") {
      if (c) { c.stand = false; rise(c, true); walk(c, [[c.at.x, c.at.z], ...WAYS.fromStand, ...outOf({ at: c.home, role: c.role }).reverse(), [c.home.x, c.home.z]], () => { c.yaw = c.home.yaw; }, true); }
      caption(null, null, null);
    } else if (b.kind === "line") {
      if (c && ["prosecution", "defence"].includes(c.role)) rise(c, true);
      const ex = b.show ? file.exhibits.find((e) => e.id === b.show) : null;
      if (ex) built.showExhibit(ex.title, ex.side); else if (!["prosecution"].includes(b.who)) built.showExhibit();
    } else if (b.kind === "out") {
      built.showExhibit();
      file12(false);
    } else if (b.kind === "deliberate") {
      caption("The jury", "", "They are in the jury room, making up their minds.", false);
    } else if (b.kind === "back") {
      file12(true);
    } else if (b.kind === "verdict") {
      rise(c, true);
      const id = caseId;
      send("court_conclude", { case: id }).then((r) => { if (caseId !== id || beats[beat] !== b) return; result = r.ok ? r : { verdict: "not_guilty", outcome: "dismissed", name: "It could not be decided", error: r.error }; queue = verdictSay(result); sayT = 0; });
    } else if (b.kind === "sentence") {
      gavelT = 0; rise(byId.get("court:juror:0"), false);
      queue = sentenceSay(result || {}, (v) => (R.fmt ? R.fmt(v) : v));
    } else if (b.kind === "adjourn") gavelT = 0;
  }
  //: The way from where they sit to the gate: from the front row, or from beside the prosecutor, who are inside it already.
  function outOf(c) { return c.at.x > 10.4 ? [[10.75, c.at.z], [10.75, 25.0]] : [[Math.min(9.45, c.at.x + 0.6), c.at.z], [9.45, 25.0]]; }
  //: Where you may be while your case is heard: the courtroom and the rooms behind it.
  const WITHIN = new Set(["court", "jury", "chambers", "holding"]);
  function frame(dt) {
    if (!S.active) return;
    clock += dt;
    if (marker) { marker.visible = S.phase === "room" && !api.sitting?.(); marker.position.y = 1.75 + 0.06 * Math.sin(clock * 3); }
    const at = me(), here = local(at.x, at.z), room = roomAt(here.x, here.z)?.id || null;
    if (S.phase === "room") {
      const inside = guide(), seat = api.sitting?.() || null, mine = myChair();
      // (Once a while, and only in the room: said, not only written.)
      if (inside && !seat && (nudged += dt) > 25) { nudged = -60; const b = byId.get("court:bailiff"), l = lineOf({ role: "bailiff", moment: "take_seat" }, b?.person, String(caseId)); if (b && l.id) api.say?.(b.id, b.person, l, L(b.at.x, b.at.z)); }
      if (seat && Math.hypot(seat.x - mine.x, seat.z - mine.z) < CHAIR_M) begin();
      if (!atExit(here.x, here.z)) asked = false; else if (api.askLeave && !asked) { asked = true; leaving(); }
    } else if (S.phase === "hearing") {
      // Out of the courtroom: you are told what it means, and after a while it means it.
      // (In a seat you have not gone anywhere, wherever you were last heard to be.)
      if (room && !WITHIN.has(room) && !api.sitting?.()) {
        if (!outT) { const b = byId.get("court:bailiff"), l = lineOf({ role: "bailiff", moment: "going" }, b?.person, String(caseId)); if (l.id) api.say?.(b.id, b.person, l, L(b.at.x, b.at.z)); notify(`Go back in within ${OUT_S} seconds, or your case is decided without you.`); }
        outT += dt; if (outT >= OUT_S) { walkOut(); return; }
      } else outT = 0;
      const b = beats[beat]; beatT += dt; sayT -= dt;
      if (sayT <= 0 && queue.length) sayNext(b);
      const waiting = b.kind === "verdict" && !result, walking = b.kind === "rise" ? byId.get("court:judge")?.path : ["out", "back"].includes(b.kind) ? cast.some((c) => c.role === "juror" && c.path) : ["call", "step_down"].includes(b.kind) && whoIs(b.who)?.path;
      if (!waiting && !queue.length && sayT <= 0 && beatT >= b.s && (!walking || beatT > 24)) {
        beat += 1;
        if (beat >= beats.length) { finish(); return; }
        startBeat(beats[beat]);
      }
    }
    for (const c of cast) {
      if (!going(c)) continue;
      // (What is left of a step at a corner goes on round it: those in a line keep their distance. And from their first moment, not a whole frame.)
      let left = PACE * Math.min(dt, clock - Math.max(c.turnedAt + RISE_S, c.goAt || 0));
      while (c.path) {
        const p = c.path[c.pathK], dx = p.x - c.at.x, dz = p.z - c.at.z, d = Math.hypot(dx, dz), st = Math.min(d, left);
        if (d > 1e-3) { c.at.x += (dx / d) * st; c.at.z += (dz / d) * st; c.yaw = Math.atan2(-dx, -dz); }
        left -= st; if (d - st >= 1e-3) break;
        c.pathK += 1; if (c.pathK >= c.path.length) { c.path = null; c.sitting = c.sitAfter; c.turnedAt = clock; c.then?.(); }
      }
    }
    // The gavel: up, and down on the block twice.
    if (gavelT >= 0 && built) { gavelT += dt; const k = gavelT < 0.9 ? Math.abs(Math.sin(gavelT * Math.PI * 2.2)) : 0; built.gavel.rotation.x = -0.9 * k; if (gavelT >= 0.9) { gavelT = -1; built.gavel.rotation.x = 0; knock(); } }
  }
  //: At the street doors, or by the button: what going means, then you go.
  function leaving() {
    const started = S.phase === "hearing";
    return Boolean(api.askLeave?.({ started, title: started ? "Walk out of your hearing?" : "Leave the courthouse?", lines: [started ? "It goes on without you. The judge decides, and half of what speaks for you is not heard." : "Your case stays open. Come back when you like, before its day is over. If you never come, it is decided without you."], leave: () => (S.phase === "hearing" ? walkOut() : goOut()) }));
  }
  async function goOut() {
    if (S.phase !== "room" || starting) return;
    const id = caseId; S.phase = "leaving"; caption(null, null, null); await send("court_leave", { case: id });
    leave(); notify("You are back where you were. Your case is still open: find it under Legal on your phone, or in your messages."); onEnd?.(null);
  }
  async function walkOut() {
    if (S.phase !== "hearing") return;
    // (The jury is back and has said it: there is nothing left to walk out of.)
    if (result) { finish(); return; }
    const id = caseId; S.phase = "leaving"; queue = []; caption(null, null, null);
    const r = await send("court_leave", { case: id }); result = r.ok && r.outcome ? r : null;
    finish(true);
  }
  //: The block, struck (a recording: docs/164-sound.md).
  function knock() { hear?.("gavel"); setTimeout(() => hear?.("gavel"), 280); }
  //: Raised floors: the bench's dais, the witness stand, the jury box's tiers.
  function floorAt(x, z) {
    if (x > 18.3 && x < 20.2 && z > 21.5 && z < 28.5) return 0.9;
    if (x > 16.6 && x < 18.2 && z > 19.9 && z < 21.5) return 0.3;
    // (Down at its open end as by a step, not from one moment to the next.)
    const end = Math.min(1, Math.max(0, (18.5 - x) / 0.3));
    if (x > 12.5 && x < 18.5 && z > 14.6 && z < 16.4) return 0.55 * end;
    if (x > 12.5 && x < 18.5 && z > 16.8 && z < 18.4) return 0.18 * end;
    return 0;
  }
  //: Those in court, for the crowd's figures: in their places, sitting or standing, the speaker
  //: talking.
  function people() {
    if (!S.active) return [];
    const out = [];
    for (const c of cast) {
      const turning = clock - c.turnedAt, moving = going(c);
      const w = L(c.at.x, c.at.z), seated = c.sitting && !moving, talking = c.activity === "talking" && !moving;
      const chair = !moving && (c.sits || c.stand) && Math.hypot(c.at.x - (c.stand ? seatsOf().witness[0].x : c.home.x), c.at.z - (c.stand ? seatsOf().witness[0].z : c.home.z)) < 0.05;
      // (The move by its name: down, up, speaking on their feet; played where there is one of that name.)
      const act = moving ? null : seated ? (turning < SIT_S && turning >= 0 ? "SitDown" : null) : turning < RISE_S ? (c.stand || c.role === "harmed" ? "WitnessRises" : "StandUp") : talking ? (c.role === "defence" ? "Argue" : "SpeakUp") : null;
      out.push({ id: c.id, x: w.x, z: w.z, yaw: c.yaw, moving, speed: 1.25, activity: moving ? "walking" : talking ? "talking" : seated ? "sitting" : "standing", says: saying === c.id, chair,
        gesture: seated ? { kind: "sit", f: 1 } : null, want: act || (seated && talking && c.stand ? "WitnessSpeaks" : null), person: c.person, at_y: O.y + floorAt(c.at.x, c.at.z), indoors: "court" });
    }
    return out;
  }
  //: Walking inside: the arrows as in a shop, kept to the floor's plan; not out of the street doors.
  function walkIn(dt, held) {
    if (!S.active) return false;
    if (!held.size) { ctx.animateWalk?.(0); return true; }
    const sp0 = 1.5 * (api.walkFactor?.() ?? 1);
    let mx = 0, mz = 0, pace = 1;
    // The arrows steer the body as outside (the page's walkSteer), and the view goes with it.
    if (ctx.steer) { const s = ctx.steer(dt, sp0); if (s) { mx = s.way.x; mz = s.way.z; pace = s.pace; } }
    else {
      const yaw = ctx.getYaw(), fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = -fz, rz = fx;
      if (held.has("ArrowUp") || held.has("KeyW")) { mx += fx; mz += fz; }
      if (held.has("ArrowDown") || held.has("KeyS")) { mx -= fx; mz -= fz; }
      if (held.has("ArrowRight") || held.has("KeyD")) { mx += rx; mz += rz; }
      if (held.has("ArrowLeft") || held.has("KeyA")) { mx -= rx; mz -= rz; }
    }
    const len = Math.hypot(mx, mz);
    if (!len) { ctx.animateWalk?.(0); return true; }
    const p = me(), was = local(p.x, p.z), sp = sp0 * pace;
    let x = was.x + (mx / len) * sp * dt, z = was.z + (mz / len) * sp * dt;
    if (atExit(x, z)) {
      // (Told once what going means; going on pushing at the doors for a moment is going.)
      const t = performance.now(); if (t - exitNoted > 6000) { pushed = 0; notify(S.phase === "hearing" ? "If you walk out now, your case is decided without you. Keep walking to leave." : "Your case stays open if you go. Keep walking to leave."); }
      exitNoted = t; pushed += dt; if (pushed > 1.6) { pushed = 0; if (S.phase === "hearing") walkOut(); else goOut(); }
      ctx.animateWalk?.(0); return true;
    }
    if (!canWalk(x, was.z)) x = was.x;
    if (!canWalk(x, z)) z = was.z;
    const w = L(x, z);
    ctx.placeAvatar(w.x, O.y + floorAt(x, z), w.z);
    const stepped = Math.hypot(x - was.x, z - was.z);
    ctx.animateWalk?.(Math.max(stepped, 2e-4), mx / len, mz / len);   // (facing the way it steers)
    return true;
  }
  //: The chairs to sit in, in the world's frame (for click-to-sit).
  function seats() {
    if (!S.active) return [];
    return built.group.userData.courtSeats.map((s) => { const w = L(s.x, s.z); return { x: w.x, y: O.y + s.y, z: w.z, yaw: s.yaw, floor: O.y + (s.y - 0.45) }; });
  }
  //: Over: back where you were, the sentence carried out. ``left``: you were not there for the end of it.
  function finish(left = false) {
    const r = result || {};
    caption(null, null, null);
    leave();
    const said = r.verdict === "not_guilty" ? "Not guilty" : r.verdict === "lesser" ? "Guilty, of something less serious" : r.verdict ? "Guilty" : "It is not decided yet";
    const days = r.outcome === "jail" ? r.days ?? r.released?.days : null, jail = days ? ` ${days} days in jail, served.` : "";
    notify(`${left ? "You walked out, so it was decided without you" : "Court is over"}. ${said}${r.name ? `: ${r.name}` : ""}.${r.owed ? ` You owe ${R.fmt ? R.fmt(r.owed) : r.owed}.` : ""}${jail} You are back where you were.`);
    onEnd?.(r);
  }
  function leave() {
    if (!S.active) return;
    api.getUp?.();   // (out of the chair, before the building goes)
    S.active = false; S.phase = null; queue = []; saying = null;
    doc?.removeEventListener("keydown", onKey, true);
    for (const o of hidden) o.visible = true;
    hidden = [];
    if (built) { built.group.removeFromParent(); built.group.traverse((o) => { o.geometry?.dispose?.(); for (const m of [].concat(o.material || [])) { m.map?.dispose?.(); if (m !== glass) m.dispose?.(); } }); built = null; marker = null; }
    ctx.setFloor?.(null);
    if (back) { ctx.placeAvatar(back.x, back.y, back.z, back.yaw); if (!back.fp) ctx.firstPerson?.(false); }
    cast = []; byId = new Map();
  }
  return {
    enter, frame, people, walkIn, seats, leave, leaving, goOut, walkOut,
    get active() { return S.active; },
    get started() { return S.phase === "hearing"; },
    get floorY() { return O?.y ?? null; },
    //: Your chair, until you sit in it: where the light stands.
    get chair() { return S.active && S.phase === "room" && O ? myChair() : null; },
    state: () => ({ active: S.active, phase: S.phase, beat, kind: beats[beat]?.kind || null, beats: beats.length, cast: cast.length, public: cast.filter((c) => c.role === "public").length, harmed: cast.filter((c) => c.role === "harmed").map((c) => c.person?.id), chair: S.phase === "room" && O ? myChair() : null, result }),
    skip: next,
  };
}
