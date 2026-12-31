// The city's basketball courts (docs/180 sections 6 and 7): the games on those near you, who comes to them
// and when, the ball lying by the side of an empty one, and you in it. view.mjs makes one of these, asks it for
// people to draw, and gives it the walker while you play.

import { comers, daylight, present, profile } from "./crowd.mjs";
import { isHoops, makeCourt } from "./court.mjs";
import { gameDraw } from "./draw.mjs";
import { Game } from "./game.mjs";
import { hoopsHud } from "./hud.mjs";
import { clamp, readMotion, wrap } from "./motion.mjs";
import { courtSounds } from "./sound.mjs";
import { viewIn } from "./view.mjs";
import { avatarWear } from "./avatar.mjs";

const hyp = Math.hypot;
//: How near a court is before its game is played out (m), and how near before its people are posed live.
export const NEAR_M = 170, LIVE_M = 75, HOMES_M = 400;
const EYE = { up: 1.7, over: 0.02 };

export function createHoops(api) {
  const { THREE, group, asset, places, clock, groundAt, avatar, ctx, camera, notify = () => {}, free = () => true, rain = () => 0, doc = globalThis.document } = api;
  const S = { M: null, loading: false, failed: null, sites: new Map(), on: null, pop: new Map(), left: 0, stepped: false };
  const keys = new Set(), once = { pass: false, fake: false, change: false }, sound = courtSounds(); let hud = null, glass = null, view = 0, pitch = 0.17, wear = null, size = null, wasFP = false, out = 0, joinAsk = null, cooled = 0, camAt = null, far = 5, lens = null;

  async function load() {
    if (S.M || S.loading || S.failed) return; S.loading = true;
    try { const [meta, bin] = await Promise.all([fetch(asset("city/models/hoops/motion.json")).then((r) => { if (!r.ok) throw new Error(`motion.json ${r.status}`); return r.json(); }), fetch(asset("city/models/hoops/motion.bin")).then((r) => { if (!r.ok) throw new Error(`motion.bin ${r.status}`); return r.arrayBuffer(); })]); S.M = readMotion(meta, bin); } catch (e) { S.failed = e; console.warn("kerbside: no basketball", e); }
    S.loading = false;
  }
  //: People living within 400 m of a court, near enough: from the homes the map has there.
  function homesNear(pl) {
    if (S.pop.has(pl.id) && S.pop.get(pl.id).n === places().length) return S.pop.get(pl.id).v; let v = 0;
    for (const p of places()) if (p.use === "residential" && Math.abs(p.x - pl.x) < HOMES_M && Math.abs(p.z - pl.z) < HOMES_M && hyp(p.x - pl.x, p.z - pl.z) < HOMES_M) v += Math.max(1, ((p.area || 100) * Math.max(1, p.floors || 1)) / 48);
    S.pop.set(pl.id, { n: places().length, v }); return v;
  }
  function open(pl) {
    const c = pl.court, y = groundAt(c.x, c.z), C = makeCourt({ ...c, y }), seed = [...pl.id].reduce((a, k) => (Math.imul(a, 31) + k.charCodeAt(0)) >>> 0, 7), g = new Game(S.M, C, { seed, on: (e) => heard(site, e) }), D = gameDraw(THREE, C, asset); group.add(D.group);
    const site = { id: pl.id, pl, C, g, D, seed, list: null, day: null, who: new Map(), check: 0, d: 0 }; S.sites.set(pl.id, site); fill(site, true); return site;
  }
  function shut(site) { site.D.dispose(); S.sites.delete(site.id); }
  function heard(site, e) { const [X, Z] = site.C.toWorld(e.at[0], e.at[2]), p = avatar.position; sound.play(e.kind, e.speed, hyp(X - p.x, Z - p.z)); }
  //: The court's people for this day and hour: whoever should be there and is not comes on; whoever should not goes.
  //: (Nobody comes or goes while you are on it: the owner, 2026-12-30. Whoever was on the way off turns back.)
  function fill(site, first = false) {
    if (!first && yours(site)) { for (const p of site.who.values()) p.leaving = null; return; }
    const t = clock(), day = `${t.day}`; if (site.day !== day || !site.list || site.homes !== homesNear(site.pl)) { site.day = day; site.homes = homesNear(site.pl); site.list = comers({ id: site.id, s: site.C.s }, { key: day, weekend: t.weekend }, site.homes); }
    const want = present(site.list, t.hour, { rain: rain(), light: daylight(t.date) }).slice(0, S.on === site ? 9 : 10), ids = new Set(want.map((w) => w.id)), g = site.g, X = g.env.box;
    for (const [id, p] of site.who) if (!ids.has(id) && !p.leaving) p.leaving = side(site, id);
    for (const w of want) {
      const was = site.who.get(w.id); if (was) { if (was.leaving && first) was.leaving = null; continue; } if (!first && g.players.length >= 10) break;
      const P = profile(w.id), at = first ? [(g.rng() - 0.5) * (X.x1 - X.x0) * 0.6, (g.rng() - 0.5) * (X.z1 - X.z0) * 0.6] : side(site, w.id, 0.35), s = api.skeleton?.(P.female), k = s ? P.height / s.height : 1;
      const p = g.add({ ...P, offsets: s ? s.offsets.map((o) => o.map((v) => v * k)) : null, x: at[0], z: at[1], yaw: Math.atan2(-at[0], -at[1]) }); p.fig = { id: P.id, person: { id: P.id, age: P.age, name: null, pace: 1.35, hoops: { female: P.female, height: P.height, build: P.build, look: P.look } }, activity: "playing basketball", hoops: true }; site.who.set(w.id, p);
    }
  }
  const yours = (site) => { if (S.on === site) return true; const [x, z] = site.C.toCourt(avatar.position.x, avatar.position.z), X = site.g.env.box; return x > X.x0 && x < X.x1 && z > X.z0 && z < X.z1; };
  //: Where somebody comes on or goes off: a place on the pad's edge, their own.
  function side(site, id, inside = 0.05) { const X = site.g.env.box, u = ([...id].reduce((a, k) => (a * 33 + k.charCodeAt(0)) % 1000, 5) / 1000) * 2 - 1, right = id.length % 2 ? 1 : -1; return [u * (X.x1 - 0.5), right * (X.z1 - 0.32 - inside)]; }

  // ---- you ------------------------------------------------------------------------------------------------
  const code = (e) => e.code;
  function down(e) {
    if (!S.on) return; const t = e.target; if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t?.isContentEditable) return; if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = code(e); if (!["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "KeyE", "KeyF", "KeyQ", "KeyX", "ShiftLeft", "ShiftRight", "Escape"].includes(k)) return;
    e.preventDefault(); e.stopImmediatePropagation(); if (k === "Escape") { if (!e.repeat) leave(); return; } keys.add(k); if (e.repeat) return; if (k === "KeyE") once.pass = true; if (k === "KeyF") once.fake = true; if (k === "KeyX") once.change = true;
  }
  function up(e) { if (!S.on) return; keys.delete(code(e)); if (["Space", "KeyE", "KeyF", "KeyQ", "KeyX"].includes(code(e))) { e.preventDefault(); e.stopImmediatePropagation(); } }
  function moved(e) { if (!S.on || (!doc.pointerLockElement && !e.buttons)) return; view = wrap(view - e.movementX * 0.0024); pitch = clamp(pitch + e.movementY * 0.0017, -0.05, 0.7); }
  if (doc) { doc.defaultView.addEventListener("keydown", down, true); doc.defaultView.addEventListener("keyup", up, true); doc.defaultView.addEventListener("blur", () => keys.clear()); doc.addEventListener("pointerlockchange", () => { if (S.on && !doc.pointerLockElement && S.locked) { S.locked = false; } else if (doc.pointerLockElement) S.locked = true; }); }

  //: Into the game on ``site`` with the walker as one of its players.
  function join(site) {
    if (S.on || !S.M || !site) return false; const model = avatar.getObjectByName("imported-realistic-demo-character") || avatar; wear = avatarWear(THREE, model); if (!wear) { notify("Your figure is still loading."); return false; }
    size = wear.size(); const g = site.g, [x, z] = site.C.toCourt(avatar.position.x, avatar.position.z), yaw = site.C.yawToCourt(avatar.rotation.y), k = size.k;
    if (g.players.length >= 10) { notify("The court is full."); return false; }
    const n = [0, 1].map((t) => g.players.filter((p) => p.team === t).length);
    const p = g.add({ id: "you", human: true, team: n[0] <= n[1] ? 0 : 1, height: size.height, offsets: wear.wear.offsets.map((o) => o.map((v) => v * k)), x, z, yaw, hand: 1, skill: { shoot: 0.62, handle: 0.66, pass: 0.76, defend: 0.6, speed: 0.6, jump: 0.6 } });
    g.score = [0, 0]; g.over = 0; S.on = site; S.stepped = false; view = ctx.getYaw() + Math.PI; view = Math.atan2(g.hoopOf(p).x - x, g.hoopOf(p).z - z); view = site.C.yawToWorld(view); keys.clear(); out = 0; camAt = null; far = 5; joinAsk = null;
    wasFP = Boolean(ctx.isFirstPerson?.()); if (wasFP) ctx.firstPerson(false);
    if (doc) {
      const host = doc.body; hud = hoopsHud(host); glass = doc.createElement("div"); glass.className = "hoops-glass"; Object.assign(glass.style, { position: "fixed", inset: "0", zIndex: "29", cursor: "none" }); host.append(glass); hud.el.style.position = "fixed";
      // (The page's own clicks and drags stay out of it; a click takes the pointer, so turning never runs out of desk.)
      const lock = () => { try { const r = glass.requestPointerLock?.(); r?.catch?.(() => {}); } catch { /* (not allowed here: a drag turns the view) */ } }; glass.addEventListener("click", lock); for (const e of ["pointerdown", "pointerup", "pointermove", "mousedown", "wheel", "contextmenu"]) glass.addEventListener(e, (v) => { v.stopPropagation(); if (e === "contextmenu" || e === "wheel") v.preventDefault(); }, { passive: false }); glass.addEventListener("mousemove", moved); sound.wake(); lock();
    }
    api.onJoin?.(site); return true;
  }
  //: Out of it: the ball put down and rolling back toward the middle, the walker as it was.
  function leave() {
    const site = S.on; if (!site) return; const g = site.g, p = g.me, B = p.B, [X, Z] = site.C.toWorld(B.x, B.z), yaw = site.C.yawToWorld(B.yaw); g.remove(p); wear?.off(); wear = null; S.on = null; keys.clear(); cooled = performance.now() + 2500;
    ctx.placeAvatar(X, groundAt(X, Z), Z, yaw); if (doc?.pointerLockElement) doc.exitPointerLock?.(); hud?.remove(); glass?.remove(); hud = glass = null; if (lens !== null) { const c = camera(); if (c) { c.fov = lens; c.updateProjectionMatrix(); } lens = null; } if (wasFP) ctx.firstPerson(true); api.onLeave?.(site);
  }
  function ask(site) {
    const f = (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0), s = (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0) - (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0), l = hyp(f, s) || 1, v = site.C.yawToCourt(view);
    const I = { x: (Math.sin(v) * f + Math.cos(v) * s) / l, z: (Math.cos(v) * f - Math.sin(v) * s) / l, aim: v, sprint: keys.has("ShiftLeft") || keys.has("ShiftRight"), shoot: keys.has("KeyQ"), jump: keys.has("Space"), ...once }; once.pass = once.fake = once.change = false; return I;
  }
  //: The walker's frame while you play (module 26, through view.mjs walkInside): the game a step on, and the walker
  //: stood where its player is.
  function walk(dt) {
    const site = S.on; if (!site) return false; const g = site.g, I = (api.input || ask)(site); g.step(dt, I); S.stepped = true; const B = g.me.B, C = site.C, [X, Z] = C.toWorld(B.x, B.z);
    ctx.placeAvatar(X, C.y, Z, view); avatar.rotation.y = C.yawToWorld(B.yaw); look(site, dt);
    // Walking on out over the edge of the pad is leaving.
    const b = g.env.box, at = (B.x < b.x0 + 0.42 && I.x < -0.4) || (B.x > b.x1 - 0.42 && I.x > 0.4) || (B.z < b.z0 + 0.42 && I.z < -0.4) || (B.z > b.z1 - 0.42 && I.z > 0.4); out = at && !g.me.act ? out + dt : 0; if (out > 0.55) leave();
    return true;
  }
  //: One camera: over the shoulder, turning with the mouse.
  function look(site, dt) {
    const g = site.g, B = g.me.B, C = site.C, [X, Z] = C.toWorld(B.x, B.z), c = Math.cos(pitch), s = Math.sin(view), k = Math.cos(view), cam = camera(), y = C.y + EYE.up; if (!cam) return;
    // (Inside the fence always, however little room is behind you: view.mjs.)
    const b = g.env.box, V = viewIn(B.x, B.z, b.x1, b.z1, C.yawToCourt(view), pitch, far, dt); far = V.back; if (cam.isPerspectiveCamera) { lens ??= cam.fov; const w = 2 * Math.atan(Math.tan((lens * Math.PI) / 360) * V.wide) * (180 / Math.PI); if (Math.abs(cam.fov - w) > 0.01) { cam.fov = w; cam.updateProjectionMatrix(); } }
    const tx = X - s * V.back * c - k * V.side, ty = y + V.up + Math.sin(pitch) * V.back, tz = Z - k * V.back * c + s * V.side; camAt ||= [tx, ty, tz]; const e = dt > 0 ? 1 - Math.exp(-dt * 18) : 0; camAt[0] += (tx - camAt[0]) * e; camAt[1] += (ty - camAt[1]) * e; camAt[2] += (tz - camAt[2]) * e;
    const [cx, cz] = C.toCourt(camAt[0], camAt[2]), lx = clamp(cx, b.x0 + 0.15, b.x1 - 0.15), lz = clamp(cz, b.z0 + 0.15, b.z1 - 0.15); if (lx !== cx || lz !== cz) [camAt[0], camAt[2]] = C.toWorld(lx, lz);
    cam.up.set(0, 1, 0); cam.position.set(camAt[0], camAt[1], camAt[2]); cam.lookAt(X + s * 3.2, y + EYE.over, Z + k * 3.2); cam.updateMatrixWorld?.(true);
  }
  //: The walker's bones, after the page's own clip (view.mjs afterPose): true while they are the game's.
  function pose() { const site = S.on; if (!site || !wear) return false; const p = site.g.me, B = p.B, [X, Z] = site.C.toWorld(B.x, B.z); wear.put(B, { x: X, y: site.C.y, z: Z, yaw: site.C.yawToWorld(B.yaw), k: size.k, curl: p.curl }); return true; }

  // ---- each frame -----------------------------------------------------------------------------------------
  function frame(dt, now) {
    const me = avatar.position; let near = false;
    const P = places(); if (S.of !== P || S.count !== P.length) { S.of = P; S.count = P.length; S.courts = P.filter((p) => p.court && isHoops(p.court.s)); }
    for (const pl of S.courts) {
      const d = hyp(pl.x - me.x, pl.z - me.z), site = S.sites.get(pl.id);
      if (d < NEAR_M) { near = true; if (!S.M) continue; const s = site || (api.ready?.() === false ? null : open(pl)); if (s) s.d = d; } else if (site && d > NEAR_M + 30 && S.on !== site) shut(site);
    }
    if (near) load(); joinAsk = null;
    for (const site of S.sites.values()) {
      if (now > site.check) { site.check = now + 1500; fill(site); }
      const g = site.g; if (S.on !== site || !S.stepped) { if (S.on !== site) g.step(dt, null); }
      for (const [id, p] of site.who) if (p.leaving && hyp(p.x - p.leaving[0], p.z - p.leaving[1]) < 0.7) { g.remove(p); site.who.delete(id); }
      if (!g.players.length && !site.idle && hyp(...g.ball.b.v) < 0.05 && !g.last?.fresh) { site.idle = true; if (hyp(g.ball.b.p[0], g.ball.b.p[2]) < 0.01) g.lie(); } if (g.players.length) site.idle = false;
      site.D.update(g, dt);
      // Near its ball, or its game?
      if (!S.on && free() && now > cooled) { const [x, z] = site.C.toCourt(me.x, me.z), b = g.ball.b.p, X = g.env.box, on = x > X.x0 - 0.5 && x < X.x1 + 0.5 && z > X.z0 - 0.5 && z < X.z1 + 0.5; if (!g.ball.by && b[1] < 1 && hyp(b[0] - x, b[2] - z) < 1.05 && Math.abs(me.y - site.C.y) < 2.5) join(site); else if (on && Math.abs(me.y - site.C.y) < 2.5) joinAsk = site; }
    }
    S.stepped = false; if (S.on) { look(S.on, 0); hud?.update(S.on.g, dt); }
    if (doc) hint(S.on ? null : joinAsk);
  }
  let hintEl = null, hintWas = null;
  function hint(site) { const text = site ? (site.g.players.length ? "Press Enter to play" : "Walk to the ball to play") : null; if (text === hintWas) return; hintWas = text; if (!text) { hintEl?.remove(); hintEl = null; return; } hintEl ||= Object.assign(doc.createElement("div"), { className: "hoops-hint" }); Object.assign(hintEl.style, { position: "fixed", left: "50%", bottom: "150px", transform: "translateX(-50%)", padding: "7px 14px", borderRadius: "9px", background: "#0b0e14b8", color: "#fff", font: "600 14px system-ui,sans-serif", zIndex: "28", pointerEvents: "none" }); hintEl.textContent = text; doc.body.append(hintEl); }
  //: The people on the courts near, as the city draws people (view.mjs drawPeople): posed live where near enough.
  function people() {
    const out_ = [], cam = camera()?.position || avatar.position;
    for (const site of S.sites.values()) for (const p of site.g.players) { if (p.human) continue; const f = p.fig, B = p.B, [X, Z] = site.C.toWorld(B.x, B.z), s = hyp(p.vx, p.vz); f.x = X; f.z = Z; f.at_y = site.C.y; f.yaw = wrap(site.C.yawToWorld(B.yaw) - Math.PI); f.moving = s > 0.3; f.speed = s; if (hyp(X - cam.x, Z - cam.z) < LIVE_M) { f.live ||= { body: null, curl: null }; f.live.body = B; f.live.curl = p.curl; } else f.live = null; out_.push(f); }
    return out_;
  }
  //: Nobody else walks over a court: whoever would is taken round its edge (``list``, as they are about to be drawn).
  function keepOff(list) {
    for (const site of S.sites.values()) { const C = site.C, X = site.g.env.box, r = hyp(X.x1, X.z1) + 1; for (const q of list) { if (q.hoops || q.lift || Math.abs(q.x - C.x) > r || Math.abs(q.z - C.z) > r) continue; const [x, z] = C.toCourt(q.x, q.z), a = X.x1 + 0.35 - Math.abs(x), b = X.z1 + 0.35 - Math.abs(z); if (a <= 0 || b <= 0) continue; const [nx, nz] = a < b ? [x + Math.sign(x || 1) * a, z] : [x, z + Math.sign(z || 1) * b], [WX, WZ] = C.toWorld(nx, nz); q.x = WX; q.z = WZ; } }
    return list;
  }
  return {
    frame, walk, pose, people, keepOff, join, leave,
    get active() { return Boolean(S.on); }, get asked() { return joinAsk; }, joinHere: () => join(joinAsk),
    //: For checks: every game near, and what it is doing.
    state: () => ({ ready: Boolean(S.M), failed: S.failed && String(S.failed), on: S.on?.id || null, sites: [...S.sites.values()].map((s) => ({ id: s.id, d: Math.round(s.d), n: s.g.players.length, homes: Math.round(s.homes || 0), score: s.g.score, ball: s.g.ball.how, at: [s.C.x, s.C.y, s.C.z], a: s.C.a, l: s.C.l, w: s.C.w })) }), sites: S.sites, set view(v) { view = v; }, get view() { return view; },
  };
}
