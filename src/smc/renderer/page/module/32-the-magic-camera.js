// ---- The magic camera ------------------------------------------------------------------------------
//: In City mode the view looks after itself as you go, on foot or at the wheel. It comes round
//: behind you as you turn -- quickly when you have turned right round, so that you are not left
//: walking toward it (walkSteer) -- it looks a little ahead of you, the further the faster you go,
//: and it stands a little further back at speed in the car. Buildings push it, softly, never
//: stop it: near a wall it leans away (round a little to the open side); coming up to a building
//: that would be between it and you, it slides round to one side or up a little, the smallest
//: change that clears it, and back again once there is room. Where nothing clears it (or you
//: have turned the view there yourself) it zooms in, eased, to stand on your side of that
//: building -- closer to you than it is, never in it -- starting a moment before the building
//: comes between, and easing back out when it has passed. Dragging the view is yours: it is
//: left where you put it until you walk on.
var MAGIC = {
  on: true,
  // The offsets it has taken from the view asked for (rad), and those it is easing toward.
  yawOff: 0, pitchOff: 0, goalYaw: 0, goalPitch: 0,
  // How far ahead it looks (m) and how much further back it stands (a share), eased.
  lead: 0, back: 0,
  // How fast what it follows is going (m/s), from where it was.
  speed: 0, lastX: null, lastZ: null,
  // When it last looked for a clear line, when the view was last dragged, whether you are hidden.
  checkedAt: 0, draggedAt: -1e9, hidden: false,
  // Looked for every so often (ms); left alone for so long after a drag (ms).
  // A view set by hand (dragged or zoomed) is kept as it is so long after (ms): the cameraman does not
  // change it and the view does not come round behind you (walkSteer) until then.
  checkEveryMs: 120, dragHoldMs: 5000,
  yawRate: 1.3, pitchRate: 0.5, maxPitch: 1.25,
  // Ahead: so many seconds of the way at the speed, up to so far.
  leadS: 0.3, leadMax: 5,
  // The soft push off a wall beside the camera (rad, eased), and how far it feels one (m).
  push: 0, pushGoal: 0, pushReach: 3, pushMax: 0.3,
  // Zoomed in short of a building: how far out it stands now (m; null at the distance asked),
  // when that was last eased, and the building a moment ahead on your way (m from you, or
  // null) and until when that is worth knowing.
  near: null, nearAt: 0, ahead: null, aheadUntil: 0, aheadS: 0.35,
  // How quickly it zooms in, and back out (s, the time constant of the ease).
  inS: 0.14, outS: 0.75,
  // Which way you are going (m/s).
  vx: 0, vz: 0,
  // The cameraman's shot beyond the turn and rise (cameraman.mjs): a share of the distance, to the
  // right (m), up (m), and how far the aim is moved toward what you deal with; whether it wants the outline.
  distK: 1, shoulder: 0, lift: 0, focusMix: 0, focus: null, cmGhost: false,
};
//: The view given on foot and at the wheel: how far behind (m) and how high it looks down from
//: (rad above level). On foot close enough to read a face and a door; in the car far enough back
//: to see the junction coming.
var MAGIC_VIEWS = { walk: { dist_m: 4.6, pitch: 0.3 }, drive: { dist_m: 13, pitch: 0.44 } };
//: On foot the view lets you get a little ahead as you go: it stands back by this share of the distance
//: a metre a second, up to the most, eased slowly so the zoom goes out a little after you set off.
var MAGIC_TRAIL = { perMps: 0.07, most: 0.3, ease: 0.9 };
//: The offsets tried for a clear line, the smallest change first.
var MAGIC_TRIES = (() => {
  const out = [];
  for (const dp of [0, 0.14, 0.3]) for (const dy of [0, 0.22, -0.22, 0.45, -0.45, 0.75, -0.75, 1.05, -1.05]) out.push([dy, dp, Math.abs(dy) + 2.2 * dp]);
  return out.sort((a, b) => a[2] - b[2]);
})();
//: The plain views (the owner, 2026-12-02: "guard the cameraman feature for now"). In City mode
//: there are three views and nothing else moves the camera: from your eyes; over your shoulder
//: on foot, a few feet above your head; and from above and behind, on the diagonal, whatever you
//: ride (a car, a bicycle, a bus, a cab). It is yours to turn any way; while you move it comes
//: round behind you by itself, the faster the faster you go, until it looks the way your head
//: points. No zoom. It does not turn, rise or cut to see round a building: where a building
//: would be between it and you it stands on your side of that wall, as a real camera there
//: would, and never sees into one. The cameraman, the rig's presets and the dodging are all
//: still here, off: ``?view=full`` or kerbsidePlainView(false) gives them back.
var PLAIN_VIEW = {
  on: true,
  // On foot: how far behind (m), looking down by (rad), to your right (m), above (m), and how far
  // ahead of you it looks once you walk (m). (The owner, 2026-12-03: from 3.4 m behind and a metre
  // up "you can only see a tiny sliver of space, not even enough to see oncoming cars": further
  // back and higher, looking along the street, the walker low in the frame.)
  // ``aim_up_m``: the aim raised off your feet to your chest, so the view runs up the street to
  // the next corner and the cars coming instead of down onto the pavement round you.
  // (2026-12-04: "move the camera back a bit so more of the character is visible": 6.9 m.)
  walk: { dist_m: 6.9, pitch: 0.27, shoulder_m: 0.55, lift_m: 1.9, lead_m: 2.5, aim_up_m: 1.4 },
  // Riding: further back and higher, looking down the diagonal and well up the road ahead.
  ride: { dist_m: 14, pitch: 0.5, shoulder_m: 0, lift_m: 1.2, lead_m: 6, lead_s: 0.45, aim_up_m: 0.8 },
  // At the wheel of a car (the owner, 2026-12-13: "place the car on the bottom of the screen, see
  // out to the road ahead from a relatively flat just-above-the-car angle"): close behind and
  // barely over the roof, nearly level, aimed over the car and up the road so the car sits low in
  // the frame. Turned by hand it is yours for hold_ms, then comes round behind the car the
  // quicker the faster you go, as every view does (plainViewRound; followYaw, module 30).
  // (The aim leads the car by little: the camera stands ``dist_m`` behind the AIM, so a long lead
  // brought it up over the boot and the car out of the bottom of the frame.)
  drive: { dist_m: 9.4, pitch: 0.17, shoulder_m: 0, lift_m: 0.5, lead_m: 1.6, lead_s: 0.12, aim_up_m: 2.0 },
  // A wall between the camera and you (your back to a building, a narrow side passage): the view
  // swings round to your side -- the smallest turn that sees you whole -- and only failing that
  // rises; it does not zoom in onto you or go to your eyes. Looked for so often (ms); how quickly
  // it swings there and back (per s).
  dodge_ms: 150, swing_rate: 5,
  // A view turned by hand is kept this long (ms) before it comes round again.
  hold_ms: 1400,
  // Coming round behind you: so much quicker for each m/s you go (walkSteer, module 26).
  round_per_mps: 0.75, round_least: 0.6, round_most: 3.2,
};
try {
  const q = new URLSearchParams(location.search).get("view"), kept = localStorage.getItem("kerbside.view");
  if (q === "full" || (q === null && kept === "full")) PLAIN_VIEW.on = false;
} catch {}
if (typeof window !== "undefined") window.kerbsidePlainView = (on) => {
  if (on !== undefined) { PLAIN_VIEW.on = Boolean(on); try { localStorage.setItem("kerbside.view", PLAIN_VIEW.on ? "plain" : "full"); } catch {} }
  // (And the turn it has taken round a wall, with what each of the first turns would see: for checks.)
  const aim = typeof magicAim === "function" && state.target ? magicAim(state.target) : null;
  return { on: PLAIN_VIEW.on, walk: { ...PLAIN_VIEW.walk }, ride: { ...PLAIN_VIEW.ride }, drive: { ...PLAIN_VIEW.drive }, mode: plainViewMode(), dist: state.dist, pitch: state.pitch, shoulder: MAGIC.shoulder, lift: MAGIC.lift,
    placed: MAGIC.placed || null, indoors: Boolean(state.indoors), dodge: { yawOff: MAGIC.yawOff, goalYaw: MAGIC.goalYaw, pitchOff: MAGIC.pitchOff, goalPitch: MAGIC.goalPitch, near: MAGIC.near,
      tries: aim && typeof PLAIN_TRIES !== "undefined" ? PLAIN_TRIES.slice(0, 14).map(([dy, dp]) => [dy, dp, plainClear(aim, dy, dp)]).concat([[0, 0, plainClear(aim, 0, 0)]]) : null } };
};
//: Whether the plain views are what places the camera now.
function plainViewOn() { return typeof PLAIN_VIEW !== "undefined" && Boolean(PLAIN_VIEW) && PLAIN_VIEW.on && magicCameraOn(); }
//: How much quicker than its own rate the view comes round behind you at this speed.
function plainViewRound() {
  if (!plainViewOn()) return 1;
  return Math.max(PLAIN_VIEW.round_least, Math.min(PLAIN_VIEW.round_most, MAGIC.speed * PLAIN_VIEW.round_per_mps));
}
//: Each frame under the plain views: the distance held (there is no zoom), the height and the
//: shoulder set, the look-down eased back while you move, and none of the camera's own turns.
//: Zoomed by hand (the wheel, a pinch): the distance you set, held until you zoom again or
//: change from foot to riding (2026-12-04: "allow zooming in again up to where previously
//: allowed": in as far as CITY_MIN_ORBIT_M, out to PLAIN_ZOOM_OUT times the view's own).
var PLAIN_ZOOM = { walk: null, ride: null, drive: null }, PLAIN_ZOOM_OUT = 2.2;
//: Which of the plain views it is now: at the wheel of your own car, riding (a bicycle, a bus, a
//: cab), or on foot.
function plainViewMode() {
  const city = typeof livingCity !== "undefined" ? livingCity : null;
  if (!city) return "walk";
  if (typeof city.car === "function" && city.car()?.active) return "drive";
  return city.driving || city.riding ? "ride" : "walk";
}
function plainZoom(factor) {
  const key = plainViewMode(), V = PLAIN_VIEW[key];
  const least = typeof CITY_MIN_ORBIT_M !== "undefined" ? CITY_MIN_ORBIT_M : 3;
  PLAIN_ZOOM[key] = Math.max(least, Math.min(V.dist_m * PLAIN_ZOOM_OUT, (PLAIN_ZOOM[key] ?? state.dist) * factor));
  return PLAIN_ZOOM[key];
}
function plainViewStep(dt, riding, moving, held) {
  const key = riding === "drive" ? "drive" : riding ? "ride" : "walk", V = PLAIN_VIEW[key], k = Math.min(1, dt * 4);
  const want = PLAIN_ZOOM[key] ?? V.dist_m;
  // In a room the view is indoorCamera's (module 21), and it is yours: nothing here turns it. The
  // turn round a wall was still being worked out in there, where it was never drawn -- the house's
  // own walls block every view from outside, so it wound up to 2.2 rad -- and the first drag gave
  // you all of it at once (magicCameraDragged): the view leapt half round the room.
  if (state.indoors || state.indoorRoom) {
    MAGIC.yawOff = MAGIC.pitchOff = MAGIC.goalYaw = MAGIC.goalPitch = 0; MAGIC.push = MAGIC.pushGoal = 0; MAGIC.back = 0;
    MAGIC.near = null; MAGIC.lead = 0; MAGIC.plainKey = "indoors";
    // (Standing still nothing else places the view: the arm would stop half way back out.)
    if (!moving) placeCamera();
    return;
  }
  if (!moving && typeof indoorLensOn !== "undefined" && indoorLensOn) placeCamera();
  // The first view of a session is the view itself, not the map's steep look-down eased from
  // once you first move: the city opened on a shot from over the roofs, down onto the grey
  // insides of the building behind you (the owner, 2026-12-13). And getting in or out of a car
  // the look-down comes to the new view's own without waiting for you to move.
  if (MAGIC.plainKey !== key) {
    if (MAGIC.plainKey === undefined) { state.pitch = V.pitch; state.dist = want; MAGIC.shoulder = V.shoulder_m; MAGIC.lift = V.lift_m; MAGIC.aimUp = V.aim_up_m || 0; }
    MAGIC.plainKey = key; MAGIC.plainSettle = 1.6;
  }
  state.dist += (want - state.dist) * k;
  if (Math.abs(want - state.dist) < 0.01) state.dist = want;
  if (MAGIC.plainSettle > 0 && !held) { MAGIC.plainSettle -= dt; state.pitch += (V.pitch - state.pitch) * Math.min(1, dt * 3.5); }
  else if (moving && !held) state.pitch += (V.pitch - state.pitch) * Math.min(1, dt * 0.9 * plainViewRound());
  MAGIC.push = MAGIC.pushGoal = 0; MAGIC.back = 0; MAGIC.ahead = null; MAGIC.preset = null;
  MAGIC.distK = 1; MAGIC.focusMix = 0; MAGIC.focus = null; MAGIC.cmGhost = false;
  MAGIC.shoulder += (V.shoulder_m - MAGIC.shoulder) * k; MAGIC.lift += (V.lift_m - MAGIC.lift) * k;
  MAGIC.aimUp = (MAGIC.aimUp || 0) + ((V.aim_up_m || 0) - (MAGIC.aimUp || 0)) * k;
  // Ahead of you as you go: on foot a couple of metres once walking, riding more the faster.
  const leadGoal = moving ? Math.min(V.lead_m + (V.lead_s || 0) * MAGIC.speed, riding ? 14 : V.lead_m) : 0;
  MAGIC.lead += (leadGoal - MAGIC.lead) * Math.min(1, dt * 1.2);
  // A wall in the way: round to the side (plainViewDodge). A view turned by hand is left alone.
  if (!held) plainViewDodge();
  const sw = Math.min(1, dt * PLAIN_VIEW.swing_rate);
  MAGIC.yawOff += (MAGIC.goalYaw - MAGIC.yawOff) * sw;
  MAGIC.pitchOff += (MAGIC.goalPitch - MAGIC.pitchOff) * sw;
  if (typeof CM !== "undefined" && CM.fadeEl) cmFade(0);
}
//: The turns tried when the view from behind is blocked, the smallest first: round to either side
//: (to beside you, and on to the front quarter), and only then up as well.
var PLAIN_TRIES = (() => {
  const out = [];
  for (const dp of [0, 0.3, 0.6, 0.95]) for (const dy of [0.45, 0.8, 1.15, 1.5, 1.85, 2.2]) for (const sg of [1, -1]) out.push([sg * dy, dp, dy + 2.5 * dp]);
  for (const dp of [0.3, 0.6, 0.95]) out.push([0, dp, 2.5 * dp]);
  return out.sort((a, b) => a[2] - b[2]);
})();
//: Whether the view is swinging round a wall now (the walker is not swapped for its eyes meanwhile).
function plainDodging() {
  return typeof PLAIN_VIEW !== "undefined" && PLAIN_VIEW.on && typeof MAGIC !== "undefined" && Boolean(MAGIC)
    && (Math.abs(MAGIC.goalYaw - MAGIC.yawOff) > 0.04 || Math.abs(MAGIC.goalPitch - MAGIC.pitchOff) > 0.04);
}
//: Whether the plain view turned ``dy`` and raised ``dp`` sees you: from where it is placed (over
//: the shoulder and lifted, magicShotLook), to the point it looks at.
var plainProbe = null, plainLook = null;
function plainClear(aim, dy, dp) {
  if (typeof THREE === "undefined" || typeof orbitBlockedAt !== "function") return magicClear(aim, dy, dp);
  plainProbe ||= new THREE.Vector3(); plainLook ||= new THREE.Vector3();
  magicCameraAt(aim, dy, dp, plainProbe);
  const yaw = state.yaw + dy, sh = MAGIC.shoulder || 0, rx = Math.cos(yaw), rz = -Math.sin(yaw);
  plainLook.set(aim.x + rx * sh * 0.5, aim.y, aim.z + rz * sh * 0.5);
  plainProbe.x += rx * sh; plainProbe.z += rz * sh; plainProbe.y += MAGIC.lift || 0;
  return orbitBlockedAt(plainLook, plainProbe) === null;
}
//: A turn of the view toward a wall (2026-12-04, the owner: "make camera slow way down when it gets
//: super close to a wall and do not let it touch or go through, just block the view at that
//: angle"): within WALL_TURN.feel_m of where it would meet a wall the turn slows, the closer the
//: slower, and at the wall it stops -- held at that angle until you turn back the other way or
//: move. Turning away from a wall is never slowed. Under the plain views, the drag and the view
//: coming round behind you both.
var WALL_TURN = { feel_m: 1.5, least: 0.04, probe_rad: 0.05 };
var wallTurnProbe = null, wallTurnLook = null;
//: The room (m) the plain view turned to ``yaw`` has before its line from you meets a wall; Infinity
//: where there is none within WALL_TURN.feel_m past it; below zero where it is already pulled in.
function plainWallRoom(yaw) {
  if (typeof THREE === "undefined" || typeof orbitBlockedAt !== "function" || !state.target) return Infinity;
  wallTurnProbe ||= new THREE.Vector3(); wallTurnLook ||= new THREE.Vector3();
  const aim = magicAim(state.target), dy = yaw - state.yaw + (MAGIC.yawOff || 0);
  magicCameraAt(aim, dy, MAGIC.pitchOff || 0, wallTurnProbe);
  const sh = MAGIC.shoulder || 0, rx = Math.cos(yaw), rz = -Math.sin(yaw);
  wallTurnLook.set(aim.x + rx * sh * 0.5, aim.y, aim.z + rz * sh * 0.5);
  wallTurnProbe.x += rx * sh; wallTurnProbe.z += rz * sh; wallTurnProbe.y += MAGIC.lift || 0;
  const full = wallTurnProbe.distanceTo(wallTurnLook);
  wallTurnProbe.sub(wallTurnLook).setLength(full + WALL_TURN.feel_m).add(wallTurnLook);
  const hit = orbitBlockedAt(wallTurnLook, wallTurnProbe);
  return hit === null ? Infinity : hit - full;
}
//: The yaw a turn from ``from`` to ``to`` may reach, walls allowing.
function wallTurnStep(from, to) {
  if (!(typeof plainViewOn === "function" && plainViewOn()) || state.firstPerson || state.indoors || state.indoorRoom) return to;
  const delta = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  if (Math.abs(delta) < 1e-6) return to;
  const here = plainWallRoom(from), there = plainWallRoom(to + Math.sign(delta) * WALL_TURN.probe_rad);
  // Away from the wall (more room that way), or nothing near: free.
  if (there >= here || there >= WALL_TURN.feel_m) return to;
  // Into it: stopped at it.
  if (there <= 0) return from;
  const k = Math.max(WALL_TURN.least, (there / WALL_TURN.feel_m) ** 2);
  return from + delta * k;
}
function plainViewDodge() {
  const now = performance.now();
  if (now - (MAGIC.checkedAt || 0) < PLAIN_VIEW.dodge_ms) return;
  MAGIC.checkedAt = now;
  const aim = magicAim(state.target);
  const magicClear = plainClear;
  // Clear from behind: back there.
  if (magicClear(aim, 0, 0)) { MAGIC.goalYaw = 0; MAGIC.goalPitch = 0; return; }
  // The turn already taken still sees you: kept (no hunting from side to side).
  if ((MAGIC.goalYaw || MAGIC.goalPitch) && magicClear(aim, MAGIC.goalYaw, MAGIC.goalPitch)) return;
  // Else the smallest that does, on the side already turned to when it is a tie.
  const side = Math.sign(MAGIC.goalYaw || MAGIC.yawOff || 0);
  let best = null;
  for (const t of PLAIN_TRIES) {
    if (best && t[2] > best[2] + 1e-6) break;
    if (!magicClear(aim, t[0], t[1])) continue;
    if (!best || (side && Math.sign(t[0]) === side)) best = t;
  }
  if (best) { MAGIC.goalYaw = best[0]; MAGIC.goalPitch = best[1]; }
}
//: Whether the view looks after itself now: City mode, from behind (not the walker's eyes), not
//: in the headset.
function magicCameraOn() {
  // (Asked before this part of the module has run -- a view placed while the page is built -- it
  // is off.)
  return typeof MAGIC !== "undefined" && Boolean(MAGIC) && MAGIC.on && typeof cityGame === "function" && cityGame() && !state.firstPerson && !state.explore
    && !(META && renderer.xr.isPresenting);
}
//: What the view looks at: the walker (or the car), a little ahead the way the view faces.
var magicAimPoint = null;
function magicAim(target) {
  if (!magicAimPoint) magicAimPoint = new THREE.Vector3();
  return magicAimPoint.set(target.x - Math.sin(state.yaw) * MAGIC.lead, target.y, target.z - Math.cos(state.yaw) * MAGIC.lead);
}
var magicProbe = null;
//: Whether the camera, turned ``dy`` and raised ``dp`` from the view asked for, sees ``aim``.
function magicClear(aim, dy, dp) {
  if (!magicProbe) magicProbe = new THREE.Vector3();
  return orbitBlockedAt(aim, magicCameraAt(aim, dy, dp, magicProbe)) === null;
}
//: Each frame, before the view is placed: how fast you are going, how far ahead to look, and --
//: every so often while you move -- the smallest turn or rise that clears what is in the way.
function magicCameraStep(dt) {
  // (The page draws frames while its module is still being read: until this part has run, nothing.)
  if (typeof MAGIC === "undefined" || !MAGIC) return;
  if (!magicCameraOn()) {
    MAGIC.yawOff = MAGIC.pitchOff = MAGIC.goalYaw = MAGIC.goalPitch = 0; MAGIC.lead = 0; MAGIC.back = 0;
    MAGIC.push = MAGIC.pushGoal = 0; MAGIC.near = null; MAGIC.ahead = null;
    MAGIC.distK = 1; MAGIC.shoulder = 0; MAGIC.lift = 0; MAGIC.aimUp = 0; MAGIC.focusMix = 0; MAGIC.cmGhost = false;
    if (typeof CM !== "undefined" && CM.fadeEl) cmFade(0);
    return;
  }
  const t = state.target;
  if (MAGIC.lastX !== null && dt > 0) {
    const v = Math.hypot(t.x - MAGIC.lastX, t.z - MAGIC.lastZ) / dt;
    MAGIC.speed += (Math.min(v, 40) - MAGIC.speed) * Math.min(1, dt * 3);
    const k = Math.min(1, dt * 3), cap = v > 40 ? 40 / v : 1;
    MAGIC.vx += ((t.x - MAGIC.lastX) / dt * cap - MAGIC.vx) * k;
    MAGIC.vz += ((t.z - MAGIC.lastZ) / dt * cap - MAGIC.vz) * k;
  }
  MAGIC.lastX = t.x; MAGIC.lastZ = t.z;
  const moving = MAGIC.speed > 0.3, driving = typeof livingCity !== "undefined" && Boolean(livingCity?.driving);
  const now = performance.now(), held = dragging || now - MAGIC.draggedAt < MAGIC.dragHoldMs;
  // The plain views: nothing below (the given views' easing, the dodging, the rig, the cameraman).
  if (PLAIN_VIEW.on) {
    const mode = plainViewMode(), riding = mode === "drive" ? "drive" : driving || mode === "ride";
    plainViewStep(dt, riding, moving, dragging || now - MAGIC.draggedAt < PLAIN_VIEW.hold_ms);
    return;
  }
  // The view you are given: behind and above, nearer on foot and further back at the wheel
  // (MAGIC_VIEWS). Taken up when the city is entered and each time you get in or out of a car,
  // eased; yours to turn right round or zoom as before -- the moment you do, it is left to you.
  {
    const mode = driving ? "drive" : "walk";
    if (MAGIC.mode !== mode) { MAGIC.mode = mode; MAGIC.preset = { ...MAGIC_VIEWS[mode], dist: null, pitch: null }; }
    const P = MAGIC.preset;
    if (P) {
      if (held || (P.dist !== null && (Math.abs(state.dist - P.dist) > 0.02 || Math.abs(state.pitch - P.pitch) > 0.004))) MAGIC.preset = null;
      else {
        const want = MAGIC_VIEWS[mode], lo = typeof minOrbitDist === "function" ? minOrbitDist() : 2, k = Math.min(1, dt * 3.2);
        const goal = Math.max(lo, want.dist_m);
        state.dist += (goal - state.dist) * k; state.pitch += (want.pitch - state.pitch) * k;
        P.dist = state.dist; P.pitch = state.pitch;
        if (Math.abs(goal - state.dist) < 0.05 && Math.abs(want.pitch - state.pitch) < 0.01) MAGIC.preset = null;
      }
    }
  }
  // Ahead the faster you go; further back in the car at speed.
  const leadGoal = moving ? Math.min(MAGIC.leadMax, MAGIC.speed * MAGIC.leadS) : 0;
  MAGIC.lead += (leadGoal - MAGIC.lead) * Math.min(1, dt * 1.5);
  const backGoal = driving ? Math.min(0.3, MAGIC.speed / 45) : moving ? Math.min(MAGIC_TRAIL.most, MAGIC.speed * MAGIC_TRAIL.perMps) : 0;
  MAGIC.back += (backGoal - MAGIC.back) * Math.min(1, dt * (driving ? 1.2 : MAGIC_TRAIL.ease));
  // The camera rig (below), where it is loaded and on: the presets, the gimbal and the spring arm.
  if (typeof cameraRigOn === "function" && cameraRigOn() && state.dist <= ORBIT_BLOCK_REACH_M + 30) { cameraRigStep(dt, t, now, driving); return; }
  // The cameraman, where it is loaded and on: it does the looking for a clear view from here.
  if (cameramanOn() && state.dist <= ORBIT_BLOCK_REACH_M) { cameramanStep(dt, t, now, dragging, driving, !dragging && magicViewKept(now)); return; }
  MAGIC.distK = 1; MAGIC.shoulder = 0; MAGIC.lift = 0; MAGIC.aimUp = 0; MAGIC.focusMix = 0; MAGIC.cmGhost = false;
  if (typeof CM !== "undefined" && CM.fadeEl) cmFade(0);
  if (moving && !held && now - MAGIC.checkedAt > MAGIC.checkEveryMs && state.dist <= ORBIT_BLOCK_REACH_M) {
    MAGIC.checkedAt = now;
    const aim = magicAim(t);
    if (magicClear(aim, MAGIC.goalYaw, MAGIC.goalPitch)) {
      // Clear where it is going: back toward the view asked for, once that is clear too.
      if ((MAGIC.goalYaw || MAGIC.goalPitch) && magicClear(aim, 0, 0)) { MAGIC.goalYaw = 0; MAGIC.goalPitch = 0; }
    } else {
      // The smallest change that clears it, keeping to the side it already went round by.
      let best = null, bestCost = Infinity;
      for (const [dy, dp, cost] of MAGIC_TRIES) {
        const c = cost + 0.35 * Math.abs(dy - MAGIC.goalYaw);
        if (c >= bestCost) continue;
        if (magicClear(aim, dy, dp)) { best = [dy, dp]; bestCost = c; }
      }
      if (best) { MAGIC.goalYaw = best[0]; MAGIC.goalPitch = best[1]; }
    }
    // A wall beside where it stands leans it away; a building a moment ahead on your way is
    // zoomed in short of before it comes between.
    MAGIC.pushGoal = magicWallLean(aim);
    const s = MAGIC.aheadS, ahead = { x: aim.x + MAGIC.vx * s, y: aim.y, z: aim.z + MAGIC.vz * s };
    MAGIC.ahead = orbitBlockedAt(ahead, magicCameraAt(ahead, MAGIC.goalYaw, MAGIC.goalPitch, magicProbe));
    MAGIC.aheadUntil = now + MAGIC.checkEveryMs * 2.5;
  } else if (!moving) {
    MAGIC.pushGoal = 0;
  }
  const ease = (v, goal, rate) => (goal > v ? Math.min(goal, v + rate * dt) : Math.max(goal, v - rate * dt));
  if (!dragging) {
    // The lean is eased in slowly, so a passing wall bends the view rather than knocks it.
    MAGIC.push = ease(MAGIC.push, held ? 0 : MAGIC.pushGoal, MAGIC.yawRate * 0.35);
    MAGIC.yawOff = ease(MAGIC.yawOff, MAGIC.goalYaw + MAGIC.push, MAGIC.yawRate);
    MAGIC.pitchOff = ease(MAGIC.pitchOff, MAGIC.goalPitch, MAGIC.pitchRate);
  }
}
//: Where the camera stands turned ``dy`` and raised ``dp`` from the view asked for, round ``aim``.
function magicCameraAt(aim, dy, dp, out) {
  const yaw = state.yaw + dy, pitch = Math.min(MAGIC.maxPitch, state.pitch + dp), d = state.dist * (1 + MAGIC.back);
  return out.set(aim.x + Math.sin(yaw) * Math.cos(pitch) * d, aim.y + Math.sin(pitch) * d, aim.z + Math.cos(yaw) * Math.cos(pitch) * d);
}
//: How far to lean the view round (rad) off the walls beside where the camera stands: each wall
//: within pushReach to one side pushes it toward the other, harder the nearer; walls both sides
//: (a street between two rows of houses) cancel out.
var magicLeanProbe = null;
function magicWallLean(aim) {
  if (!magicLeanProbe) magicLeanProbe = new THREE.Vector3();
  const at = magicCameraAt(aim, MAGIC.goalYaw, MAGIC.goalPitch, magicLeanProbe);
  const yaw = state.yaw + MAGIC.goalYaw;
  // The way a larger yaw moves the camera, along the ground.
  const sx = Math.cos(yaw), sz = -Math.sin(yaw);
  const home = orbitBuildingTop(aim.x, aim.z)?.way || null;
  const wallAt = (x, z) => { const hit = orbitBuildingTop(x, z); return Boolean(hit && hit.way !== home && at.y < hit.top); };
  let lean = 0;
  for (const d of [0.75, 1.5, 2.25, MAGIC.pushReach]) {
    const w = 1 - (d - 0.75) / MAGIC.pushReach;
    if (wallAt(at.x + sx * d, at.z + sz * d)) lean -= w;
    if (wallAt(at.x - sx * d, at.z - sz * d)) lean += w;
  }
  return Math.max(-MAGIC.pushMax, Math.min(MAGIC.pushMax, lean * 0.09));
}
//: How far out the camera stands this frame (m), given ``wall`` -- how far out it could stand
//: before a building, or null -- and ``full``, the distance asked for. In short of a building,
//: eased: quickly in (inS) and slowly back out (outS), from the moment a building is a moment
//: ahead on your way. Null at the distance asked for, with nothing in the way.
function magicPullIn(wall, full) {
  const now = performance.now(), dt = Math.min(0.1, Math.max(0, (now - (MAGIC.nearAt || now)) / 1000));
  MAGIC.nearAt = now;
  let goal = full;
  if (wall !== null) goal = Math.min(goal, wall);
  if (MAGIC.ahead !== null && now < MAGIC.aheadUntil) goal = Math.min(goal, MAGIC.ahead);
  goal = Math.max(0.3, goal);
  // (The plain views: at the wall at once, as a camera that cannot pass it -- no frame inside it.)
  // (Where the wall is this frame, not the nearest it has been: held at its nearest it never came
  // back out while any wall was in the way, and sat on the walker's back.)
  // Nothing in the way: at the distance at once (the plain views have no zoom to ease back out
  // of; eased, a slow frame or two left it on the walker's back).
  if (typeof PLAIN_VIEW !== "undefined" && PLAIN_VIEW.on) { MAGIC.near = wall === null ? null : Math.max(0.3, Math.min(full, wall)); return MAGIC.near; }
  if (MAGIC.near === null) {
    if (goal >= full - 0.01) return null;
    MAGIC.near = full;
  }
  // Zoomed in by hand past where it stood: there.
  MAGIC.near = Math.min(MAGIC.near, full);
  const tau = goal < MAGIC.near ? MAGIC.inS : MAGIC.outS;
  MAGIC.near += (goal - MAGIC.near) * (1 - Math.exp(-dt / tau));
  // Never past the wall's face, whatever the ease (wall is already ORBIT_WALL_GAP_M short of
  // it): the rooms behind it are not seen. A building cutting in at once (a turn round a
  // corner) is the one time this, not the ease, sets where it stands.
  if (wall !== null && MAGIC.near > wall + 0.35) MAGIC.near = wall + 0.35;
  if (goal >= full - 0.01 && MAGIC.near >= full - 0.03) { MAGIC.near = null; return null; }
  return MAGIC.near;
}
//: Whether a view set by hand (dragged, or zoomed) is still to be kept as it was set.
function magicViewKept(now = performance.now()) {
  return typeof MAGIC !== "undefined" && Boolean(MAGIC) && magicCameraOn() && now - MAGIC.draggedAt < (PLAIN_VIEW.on ? PLAIN_VIEW.hold_ms : MAGIC.dragHoldMs);
}
//: The view zoomed by hand: kept as set, as a drag is.
function magicViewSet() {
  if (typeof MAGIC === "undefined" || !MAGIC || !magicCameraOn()) return;
  if (typeof CM !== "undefined" && cameramanOn()) CM.man.taken();
  if (MAGIC.yawOff || MAGIC.pitchOff) {
    state.yaw += MAGIC.yawOff;
    state.pitch = Math.max(typeof orbitMinPitch === "function" ? orbitMinPitch() : ORBIT_MIN_PITCH, Math.min(1.28, state.pitch + MAGIC.pitchOff));
    MAGIC.yawOff = MAGIC.pitchOff = MAGIC.goalYaw = MAGIC.goalPitch = 0;
  }
  MAGIC.preset = null;
  MAGIC.draggedAt = performance.now();
}
//: The view dragged: what the camera had turned by itself becomes the view asked for (so it
//: does not jump), and it is left there.
function magicCameraDragged() {
  // (The cameraman's turn and rise become the view asked for; how near and high it stands is kept.)
  if (typeof CM !== "undefined" && cameramanOn()) CM.man.taken();
  if (!MAGIC.yawOff && !MAGIC.pitchOff) { MAGIC.draggedAt = performance.now(); return; }
  state.yaw += MAGIC.yawOff;
  state.pitch = Math.max(typeof orbitMinPitch === "function" ? orbitMinPitch() : ORBIT_MIN_PITCH, Math.min(1.28, state.pitch + MAGIC.pitchOff));
  MAGIC.yawOff = MAGIC.pitchOff = MAGIC.goalYaw = MAGIC.goalPitch = 0;
  MAGIC.draggedAt = performance.now();
}
//: You (on foot, or your car) drawn through what stands between you and the view, as an outline
//: over everything, for the moment the zoom has not yet come in past it.
var magicGhostMaterial = null;
function magicGhostsOf(root) {
  if (!root) return null;
  const key = root.getObjectByName?.("imported-realistic-demo-character")?.uuid || `${root.children.length}:${root.children[0]?.uuid || ""}`;
  if (root.userData.magicGhostKey === key) return root.userData.magicGhosts;
  for (const g of root.userData.magicGhosts || []) g.removeFromParent();
  // Only where you are hidden (drawn where something nearer is already there: GreaterDepth), and
  // faint. Drawn over all of you, as it was, the whole walker went pale and see-through whenever
  // a branch or a pole was in the way -- a ghost in the street and in the profile's portrait.
  if (!magicGhostMaterial) magicGhostMaterial = new THREE.MeshBasicMaterial({ color: 0x6fb8d8, transparent: true, opacity: 0.26, depthTest: true, depthFunc: THREE.GreaterDepth, depthWrite: false, fog: false });
  const sources = [];
  root.traverse((o) => { if (o.isMesh && !o.userData.magicGhost && o.visible && o.geometry) sources.push(o); });
  const ghosts = [];
  for (const o of sources) {
    let g;
    if (o.isSkinnedMesh) { g = new THREE.SkinnedMesh(o.geometry, magicGhostMaterial); g.bindMode = o.bindMode; g.bind(o.skeleton, o.bindMatrix); }
    else if (o.isInstancedMesh) { g = new THREE.InstancedMesh(o.geometry, magicGhostMaterial, o.count); g.instanceMatrix = o.instanceMatrix; }
    else g = new THREE.Mesh(o.geometry, magicGhostMaterial);
    g.userData.magicGhost = true; g.renderOrder = 20; g.castShadow = false; g.receiveShadow = false; g.frustumCulled = false; g.visible = false;
    o.add(g);
    ghosts.push(g);
  }
  root.userData.magicGhostKey = key; root.userData.magicGhosts = ghosts;
  return ghosts;
}
var magicGhostRoots = new Set();
function magicShowGhost(on) {
  if (typeof MAGIC === "undefined" || !MAGIC) return;
  if (!on) {
    if (!MAGIC.hidden) return;
    for (const root of magicGhostRoots) for (const g of root.userData.magicGhosts || []) g.visible = false;
    magicGhostRoots.clear();
    MAGIC.hidden = false;
    return;
  }
  const car = typeof livingCity !== "undefined" && livingCity?.driving ? livingCity.car?.()?.mesh : null;
  const root = car || (typeof avatar !== "undefined" ? avatar : null);
  if (!root) return;
  for (const other of magicGhostRoots) if (other !== root) for (const g of other.userData.magicGhosts || []) g.visible = false;
  magicGhostRoots.clear();
  for (const g of magicGhostsOf(root) || []) g.visible = true;
  magicGhostRoots.add(root);
  MAGIC.hidden = true;
}
// ---- The cameraman (docs/70, docs/city/cameraman.mjs) ------------------------------------------------
//: The view as a camera operator would keep it: every so often it scores shots near the one it holds
//: by how much of you they see -- past buildings, and past the trees, poles, shelters, fences and
//: vehicles the old probe never saw -- and eases to the best; when none near will do, it cuts:
//: mostly a swoop, a fade out and in for a change too big to swoop, a hard cut in the car or for a
//: fight right round; gently inside a room. Talking it looks over your shoulder; in a fight it comes
//: closer, from the side; stopped at a light it cuts to the side of the car. While you hold the view it
//: keeps your direction and bends the camera round what is in the way (nearer, higher, to the
//: side) instead of stopping on it. The outline is drawn only when nothing clears you for a moment.
//: ``kerbsideCameraman("strong" | "gentle" | "off")`` sets how hard it works ("off" is the magic
//: camera as it was); strong is the default.
var CM = {
  lib: null, man: null, occ: null, strength: "strong",
  gatheredAt: -1e9, gx: 0, gz: 0, home: null, bcache: new Map(), bcacheAt: 0,
  lastYaw: null, dragDir: 0, carYaw: null, steer: 0, fadeEl: null, bones: null, bonesKey: null,
  bSince: null, out: null, points: [], probe: null,
};
try { CM.strength = new URLSearchParams(location.search).get("camera") || localStorage.getItem("kerbside.cameraman") || "strong"; } catch { CM.strength = "strong"; }
if (typeof sharedAsset === "function" && typeof location !== "undefined") {
  import(sharedAsset("city/cameraman.mjs?rev=__CITY_HASH__"))
    .then((lib) => { CM.lib = lib; CM.man = lib.createCameraman(); CM.occ = lib.createOccluders(); })
    .catch((e) => console.warn("cameraman not loaded", e));
}
if (typeof window !== "undefined") {
  window.kerbsideCameraman = (strength) => {
    if (strength !== undefined) {
      CM.strength = ["off", "gentle", "strong"].includes(strength) ? strength : "strong";
      try { localStorage.setItem("kerbside.cameraman", CM.strength); } catch {}
      CM.man?.reset();
    }
    return { strength: CM.strength, ready: Boolean(CM.man), occluders: CM.occ?.count ?? 0, ...(CM.man ? { stats: { ...CM.man.stats }, shot: CM.man.current, moving: CM.man.moving } : {}) };
  };
}
function cameramanOn() { return Boolean(CM.man) && CM.strength !== "off" && !(typeof PLAIN_VIEW !== "undefined" && PLAIN_VIEW.on); }
//: What blocks the eye, by the catalogue's archetype: a post (drawn as its upright only: a street
//: light's arm is not a wall), a turned box, a tree (a trunk and a see-through crown) or a crown. The
//: number is how solid it is to the eye.
var CM_BLOCKS = {
  "furniture.street_light": ["post", 1], "furniture.utility_pole": ["post", 1], "furniture.trolley_pole": ["post", 1],
  "furniture.sign_post": ["post", 1], "furniture.traffic_signal": ["post", 1], "furniture.floodlight": ["post", 1],
  "furniture.parking_meter": ["post", 1], "furniture.tower": ["box", 1], "furniture.sign_plate": ["box", 0.9],
  "furniture.shelter": ["box", 0.5], "furniture.ad_panel": ["box", 1], "furniture.cabinet": ["box", 1],
  "furniture.station_entrance": ["box", 1], "furniture.street_cafe": ["box", 0.5], "furniture.play_equipment": ["box", 0.35],
  "barrier.fence_board": ["box", 1], "barrier.fence_picket": ["box", 0.55], "barrier.fence_chainlink": ["box", 0.15],
  "barrier.wall": ["box", 1], "barrier.jersey": ["box", 1], "barrier.parapet": ["box", 1], "barrier.railing": ["box", 0.3],
  "structure.mast": ["post", 1], "vehicle.car": ["box", 0.95],
  "vegetation.tree": ["tree", 0.5], "vegetation.foliage": ["crown", 0.45],
};
var cmM = null, cmV = null, cmA = null, cmB = null;
//: One instance as the cameraman's boxes and balls (cameraman.mjs createOccluders).
function cmInstanceShapes(e, out) {
  const spec = CM_BLOCKS[e.archetype?.id];
  if (!spec) return;
  const o = e.o, g = o.geometry;
  if (!g.boundingBox) g.computeBoundingBox();
  const bb = g.boundingBox;
  if (!bb || !Number.isFinite(bb.min.x)) return;
  cmM ||= new THREE.Matrix4(); cmV ||= new THREE.Vector3(); cmA ||= new THREE.Vector3(); cmB ||= new THREE.Vector3();
  o.getMatrixAt(e.i, cmM); cmM.premultiply(o.matrixWorld);
  const el = cmM.elements;
  const sx = Math.hypot(el[0], el[1], el[2]), sy = Math.hypot(el[4], el[5], el[6]), sz = Math.hypot(el[8], el[9], el[10]);
  if (!(sx > 0 && sy > 0 && sz > 0)) return;
  bb.getCenter(cmV).applyMatrix4(cmM);
  const hx = (bb.max.x - bb.min.x) / 2 * sx, hy = (bb.max.y - bb.min.y) / 2 * sy, hz = (bb.max.z - bb.min.z) / 2 * sz;
  const y0 = cmV.y - hy, y1 = cmV.y + hy, yaw = Math.atan2(-el[2] / sx, el[0] / sx), [shape, opacity] = spec;
  if (!(hy > 0.05) || hy > 60) return;
  // A post is its upright where it stands: the instance's own place (its foot), not the middle of
  // the box its arm or sign makes.
  cmA.setFromMatrixPosition(cmM);
  if (shape === "post") out.push({ kind: "box", cx: cmA.x, cz: cmA.z, hx: 0.14, hz: 0.14, yaw: 0, y0, y1, opacity });
  else if (shape === "box") out.push({ kind: "box", cx: cmV.x, cz: cmV.z, hx: Math.max(0.05, hx), hz: Math.max(0.05, hz), yaw, y0, y1, opacity });
  else if (shape === "tree") {
    const h = y1 - y0, r = Math.max(0.6, Math.min(Math.max(hx, hz) * 0.9, h * 0.45));
    out.push({ kind: "box", cx: cmA.x, cz: cmA.z, hx: 0.18, hz: 0.18, yaw: 0, y0, y1: y0 + h * 0.45, opacity: 1 });
    out.push({ kind: "ball", x: cmV.x, y: y0 + h * 0.65, z: cmV.z, r, opacity });
  } else out.push({ kind: "ball", x: cmV.x, y: cmV.y, z: cmV.z, r: Math.max(0.4, Math.max(hx, hz, hy) * 0.85), opacity });
}
//: What is near what the view follows, gathered again every so often or when it has moved on.
function cmGather(t, now) {
  if (now - CM.gatheredAt < 700 && Math.hypot(t.x - CM.gx, t.z - CM.gz) < 5) return;
  CM.gatheredAt = now; CM.gx = t.x; CM.gz = t.z;
  const out = [];
  const prox = typeof objectProximity !== "undefined" ? objectProximity : null;
  try {
    if (prox?.instancesNear) for (const e of prox.instancesNear(t.x, t.z, 36, (a) => CM_BLOCKS[a.id] !== undefined, 700)) cmInstanceShapes(e, out);
  } catch (e) { /* the catalogue is between indexings */ }
  const cars = typeof livingCity !== "undefined" ? livingCity?.cameraBlockers?.(t.x, t.z, 40) : null;
  for (const v of cars || []) {
    const ground = typeof walkerGroundAt === "function" ? walkerGroundAt(v.x, v.z) : t.y;
    out.push({ kind: "box", cx: v.x, cz: v.z, hx: v.w / 2, hz: v.l / 2, yaw: v.yaw, y0: ground + 0.15, y1: ground + v.h, opacity: 0.95, car: v.id });
  }
  CM.occ.set(out);
  // The buildings' answers are kept a while (they do not move), and dropped now and then for the
  // tiles that have come in since.
  if (now - CM.bcacheAt > 10000 || CM.bcache.size > 150000) { CM.bcache.clear(); CM.bcacheAt = now; }
}
function cmBuildingTop(x, z) {
  const k = (Math.floor(x * 2) + 1048576) * 2097152 + (Math.floor(z * 2) + 1048576);
  let v = CM.bcache.get(k);
  if (v === undefined) { v = orbitBuildingTop(x, z) || null; CM.bcache.set(k, v); }
  return v;
}
//: How hidden ``b`` is from a camera at ``a``: behind a building (solid), or behind the things
//: gathered (some see-through).
function cmOcclusion(a, b) {
  const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z, L = Math.hypot(dx, dz), n = Math.max(1, Math.ceil(L / 0.5));
  for (let i = 1; i <= n; i += 1) {
    const f = i / n;
    if (f * L < 0.4) continue;
    const hit = cmBuildingTop(b.x + dx * f, b.z + dz * f);
    if (hit && hit.way !== CM.home && b.y + dy * f < hit.top) return 1;
  }
  return CM.occ.occlusion(a, b);
}
function cmSolidAt(p) { const hit = cmBuildingTop(p.x, p.z); return Boolean(hit && hit.way !== CM.home && p.y < hit.top - 0.2); }
//: The points of you the shot must see: head, chest, both hands and feet on foot (the hands where
//: they are); the car's corners and roof at the wheel.
function cmSubjectPoints(t, driving) {
  const pts = CM.points; pts.length = 0;
  const carMesh = driving ? livingCity?.car?.()?.mesh : null;
  if (carMesh) {
    const c = livingCity.car(), yaw = c.yaw ?? carMesh.rotation.y, fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const y = carMesh.position.y;
    for (const [f, r] of [[2, 0.8], [2, -0.8], [-2, 0.8], [-2, -0.8]]) pts.push({ x: carMesh.position.x + fx * f + rx * r, y: y + 0.9, z: carMesh.position.z + fz * f + rz * r, w: 1 });
    pts.push({ x: carMesh.position.x, y: y + 1.4, z: carMesh.position.z, w: 2 });
    return pts;
  }
  const feet = typeof avatar !== "undefined" ? avatar.position : t;
  const fy = Number.isFinite(state.floorY) ? state.floorY : (typeof walkerGroundAt === "function" ? walkerGroundAt(feet.x, feet.z) : feet.y);
  pts.push({ x: feet.x, y: fy + 1.65, z: feet.z, w: 3 }, { x: feet.x, y: fy + 1.25, z: feet.z, w: 2 }, { x: feet.x, y: fy + 0.15, z: feet.z, w: 1 });
  // The hands, from the bones (found once a body).
  // (The figure drawn -- not the hidden Soldier beside it, whose hands share the names -- and found
  // again when the figure changes.)
  const shown = typeof avatar !== "undefined" ? avatar.getObjectByName?.("imported-realistic-demo-character") || avatar : null;
  const key = shown?.uuid || null;
  if (key && CM.bonesKey !== key) {
    CM.bonesKey = key;
    CM.bones = [shown.getObjectByName?.("mixamorigRightHand"), shown.getObjectByName?.("mixamorigLeftHand")].filter(Boolean);
  }
  CM.probe ||= new THREE.Vector3();
  for (const b of CM.bones || []) {
    b.getWorldPosition(CM.probe);
    if (avatar.parent) avatar.parent.worldToLocal(CM.probe);
    if (Number.isFinite(CM.probe.x) && Math.hypot(CM.probe.x - feet.x, CM.probe.z - feet.z) < 2) pts.push({ x: CM.probe.x, y: CM.probe.y, z: CM.probe.z, w: 2 });
  }
  if (pts.length < 5) pts.push({ x: feet.x, y: fy + 1.0, z: feet.z, w: 3 });
  return pts;
}
//: Each frame in City mode (magicCameraStep): the cameraman told where you are and what you are
//: doing, and its shot taken up as the magic camera's offsets.
function cameramanStep(dt, t, now, held, driving, kept = false) {
  cmGather(t, now);
  CM.home = cmBuildingTop(t.x, t.z)?.way || null;
  // Which way the view is being dragged (the cameraman leads that way only), and how hard the car
  // is turning (no cuts while you steer hard).
  if (CM.lastYaw !== null && dragging) { const d = state.yaw - CM.lastYaw; if (Math.abs(d) > 1e-4) CM.dragDir = Math.sign(d); } else if (!held && !kept) CM.dragDir = 0;
  CM.lastYaw = state.yaw;
  const c = driving ? livingCity?.car?.() : null;
  if (c && Number.isFinite(c.yaw)) { if (CM.carYaw !== null && dt > 0) CM.steer += (Math.min(1, Math.abs(Math.atan2(Math.sin(c.yaw - CM.carYaw), Math.cos(c.yaw - CM.carYaw))) / dt / 0.8) - CM.steer) * Math.min(1, dt * 4); CM.carYaw = c.yaw; } else { CM.carYaw = null; CM.steer = 0; }
  const cue = typeof livingCity !== "undefined" ? livingCity?.cameraCue?.() : null;
  const inside = Boolean(cue?.inside) || Number.isFinite(state.floorY);
  const ground = typeof walkerGroundAt === "function" ? walkerGroundAt(t.x, t.z) : t.y;
  const focus = cue?.focus ? { x: cue.focus.x, y: (Number.isFinite(state.floorY) ? state.floorY : ground) + (cue.focus.up ?? 1.4), z: cue.focus.z } : null;
  const aim = magicAim(t);
  const out = CM.man.step({
    now, dt, mode: driving ? "drive" : inside ? "inside" : "walk", strength: CM.strength,
    base: { yaw: state.yaw, pitch: state.pitch, dist: state.dist * (1 + MAGIC.back) }, aim: { x: aim.x, y: aim.y, z: aim.z },
    you: { x: t.x, y: t.y, z: t.z }, points: cmSubjectPoints(t, driving), focus,
    held, kept, dragDir: CM.dragDir, events: cue?.events || [], activity: held ? null : cue?.activity || null,
    speed: MAGIC.speed, travel: { x: MAGIC.vx, z: MAGIC.vz }, steering: CM.steer,
    occlusion: cmOcclusion, solidAt: cmSolidAt,
  });
  CM.out = out;
  const s = out.shot;
  MAGIC.yawOff = s.dYaw; MAGIC.pitchOff = s.dPitch; MAGIC.distK = s.distK; MAGIC.shoulder = s.shoulder; MAGIC.lift = s.lift;
  MAGIC.focusMix = focus ? s.focusMix : 0; MAGIC.focus = focus;
  MAGIC.goalYaw = MAGIC.goalPitch = 0; MAGIC.push = MAGIC.pushGoal = 0; MAGIC.ahead = null;
  MAGIC.cmGhost = out.ghost;
  cmFade(out.fade);
}
//: The fade between two shots: black drawn over the view (not over the panels).
function cmFade(v) {
  if (!CM.fadeEl) {
    if (!(v > 0.001) || typeof document === "undefined" || !canvas?.parentElement) return;
    const el = document.createElement("div");
    el.id = "cameraman-fade";
    el.style.cssText = "position:absolute;inset:0;background:#000;pointer-events:none;opacity:0;z-index:1";
    canvas.parentElement.insertBefore(el, canvas.nextSibling);
    CM.fadeEl = el;
  }
  const o = Math.max(0, Math.min(1, v || 0));
  if (CM.fadeEl.style.opacity !== String(o)) CM.fadeEl.style.opacity = String(o);
}
var cmLook = null, cmShift = null;
//: The shot's own placing over the magic camera's (placeCamera, module 21): the camera to your
//: right by ``shoulder`` and up by ``lift``, the aim moved half as far right and toward what you are
//: dealing with by ``focusMix``. Moves camera.position; returns where to look.
function magicShotLook(aim, yaw) {
  cmLook ||= new THREE.Vector3(); cmShift ||= new THREE.Vector3();
  cmLook.copy(aim);
  if (!(cameramanOn() || (typeof cameraRigOn === "function" && cameraRigOn()) || plainViewOn()) || typeof MAGIC === "undefined") return cmLook;
  const sh = MAGIC.shoulder || 0, rx = Math.cos(yaw), rz = -Math.sin(yaw), f = MAGIC.focus, fm = f ? MAGIC.focusMix || 0 : 0;
  cmLook.x += rx * sh * 0.5 + (f ? (f.x - aim.x) * fm : 0);
  cmLook.y += f ? (f.y - aim.y) * fm : 0;
  cmLook.z += rz * sh * 0.5 + (f ? (f.z - aim.z) * fm : 0);
  cmShift.set(cmLook.x - aim.x + rx * sh * 0.5, cmLook.y - aim.y + (MAGIC.lift || 0), cmLook.z - aim.z + rz * sh * 0.5);
  camera.position.add(cmShift);
  // (The plain views look at your chest, not your feet: the camera stays where it is.)
  if (plainViewOn()) cmLook.y += MAGIC.aimUp || 0;
  return cmLook;
}
//: The outline under the cameraman: only when it has found you hidden for a moment -- and not for
//: a building the camera has already come in past -- or a building between you a moment (250 ms)
//: and not yet zoomed past.
function cameramanGhost(blocked, buildingGhost) {
  const now = performance.now();
  if (buildingGhost) CM.bSince ??= now; else CM.bSince = null;
  const pulledPast = blocked !== null && !buildingGhost;
  return (Boolean(MAGIC.cmGhost) && !pulledPast) || (CM.bSince !== null && now - CM.bSince > 250);
}
// ---- The camera rig (docs/91, docs/city/camera-rig.mjs) ------------------------------------------
//: The City view as a preset anchor, a free-look gimbal and a camera on a spring arm. V steps
//: through the presets (Shift+V back): five on foot (over the shoulder, follow, wide, high, low)
//: and five at the wheel (chase, chase far, high, hood, bumper). Your drag turns the gimbal; standing
//: still it stays, moving it eases back to the preset, the faster you go the sooner. Something in
//: the way shortens the arm; held short, the rig switches to a preset with a clear view, and back.
//: At speed in the car, and for a crash, it cuts to a cinematic shot for a few seconds. The
//: cameraman (above) is what runs when the rig is off: ``kerbsideCameraRig(false)`` or ?rig=0.
//: From the walker's eyes (F) the view is as it was.
var RC = { lib: null, rig: null, on: true, pose: null, wrote: null, clearAt: 0, clearKey: "", clearShare: 1, aim: null, probe: null, cueSeen: new Set() };
try {
  const q = new URLSearchParams(location.search).get("rig"), kept = localStorage.getItem("kerbside.rig");
  RC.on = q !== null ? q !== "0" : kept !== "0";
} catch { RC.on = true; }
if (typeof sharedAsset === "function" && typeof location !== "undefined") {
  import(sharedAsset("city/camera-rig.mjs?rev=__CITY_HASH__"))
    .then((lib) => { RC.lib = lib; RC.rig = lib.createRig(); })
    .catch((e) => console.warn("camera rig not loaded", e));
}
//: (Asked by frames drawn while this module is still being read: until RC exists, off.)
function cameraRigOn() { return typeof RC !== "undefined" && Boolean(RC) && RC.on && !(typeof PLAIN_VIEW !== "undefined" && PLAIN_VIEW.on) && Boolean(RC.rig) && typeof magicCameraOn === "function" && magicCameraOn(); }
if (typeof window !== "undefined") {
  window.kerbsideCameraRig = (on) => {
    if (on !== undefined) { RC.on = Boolean(on); try { localStorage.setItem("kerbside.rig", RC.on ? "1" : "0"); } catch {} RC.wrote = null; }
    const r = RC.rig;
    return { on: RC.on, ready: Boolean(r), ...(r ? { mode: r.mode, chosen: { ...r.chosen }, auto: r.auto, preset: RC.pose?.preset || null, cut: RC.pose?.cut || null, gimbal: { ...r.gimbal }, arm: r.arm, zoom: r.zoom, stats: { ...r.stats } } : {}) };
  };
  //: V (Shift+V): the next preset (the one before). Not while typing, nor from the walker's eyes.
  addEventListener("keydown", (e) => {
    if ((e.key !== "v" && e.key !== "V") || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ""))) return;
    if (!cameraRigOn()) return;
    const name = RC.rig.next(e.shiftKey ? -1 : 1);
    RC.wrote = null;
    const label = RC.lib.presetOf(RC.rig.mode, name).label;
    if (typeof livingCity !== "undefined" && livingCity?.notify) livingCity.notify(`View: ${label}`);
    else console.info(`kerbside: view ${label}`);
  });
}
//: The way you face, in the view's terms (the camera behind you sits at this yaw), and the car's half length.
function rigSubject(driving) {
  if (driving) {
    const c = livingCity?.car?.();
    if (c && Number.isFinite(c.yaw)) return { heading: c.yaw, half: (c.dims?.[2] || c.length || 4.6) / 2, car: c };
  }
  return { heading: (typeof avatar !== "undefined" ? avatar.rotation.y : 0) + Math.PI, half: 0, car: null };
}
//: How much of the arm is free for ``pose`` round ``aim`` (0..1): the first building in the way
//: (orbitBlockedAt) or the first thing solid to the eye (the cameraman's occluders). Asked about 8
//: times a second for the pose in use; a trial pose is asked at once.
//: Three sight lines, as the owner's Spawn camera casts them: the arm's own and one 14 cm to each
//: side of it, so a thin pole or a door's edge cannot slip between them; the nearest hit of the
//: three is the arm's room.
const RIG_SIGHT_SIDES_M = [0, 0.14, -0.14];
function rigClear(aim, pose) {
  RC.probe ||= new THREE.Vector3(); RC.from ||= new THREE.Vector3();
  const d = pose.dist, rx = Math.cos(pose.yaw), rz = -Math.sin(pose.yaw);
  const at = (k, side) => RC.probe.set(aim.x + rx * (pose.side + side * k) + Math.sin(pose.yaw) * Math.cos(pose.pitch) * d * k,
    aim.y + (pose.lift || 0) + Math.sin(pose.pitch) * d * k, aim.z + rz * (pose.side + side * k) + Math.cos(pose.yaw) * Math.cos(pose.pitch) * d * k);
  let free = d;
  for (const side of RIG_SIGHT_SIDES_M) {
    const from = side ? RC.from.set(aim.x + rx * side, aim.y, aim.z + rz * side) : aim;
    const wall = orbitBlockedAt(from, at(1, side));
    if (wall !== null) free = Math.min(free, wall);
    if (CM.occ) {
      for (const k of [0.3, 0.5, 0.7, 0.85, 1]) {
        if (k * d >= free) break;
        const p = at(k, side);
        if (CM.occ.occlusion({ x: p.x, y: p.y, z: p.z }, from) >= 0.6) { free = Math.min(free, Math.max(0, (k - 0.2) * d)); break; }
      }
    }
  }
  return d > 0 ? free / d : 1;
}
//: Each frame in City mode, before the view is placed (magicCameraStep): the rig stepped, and its
//: pose written into the orbit the page places (yaw, pitch, distance) and the magic camera's
//: shoulder, lift and lead. A drag or a zoom since the last frame is the gimbal's and the zoom's.
function cameraRigStep(dt, t, now, driving) {
  const rig = RC.rig;
  if (RC.wrote) {
    const dy = Math.atan2(Math.sin(state.yaw - RC.wrote.yaw), Math.cos(state.yaw - RC.wrote.yaw)), dp = state.pitch - RC.wrote.pitch;
    if (Math.abs(dy) > 1e-5 || Math.abs(dp) > 1e-5) rig.look(dy, dp, now);
    if (Math.abs(state.dist - RC.wrote.dist) > 1e-3 && RC.wrote.dist > 0) rig.zoomBy(state.dist / RC.wrote.dist);
  }
  if (typeof cmGather === "function" && CM.occ) cmGather(t, now);
  CM.home = typeof cmBuildingTop === "function" ? cmBuildingTop(t.x, t.z)?.way || null : null;
  const sub = rigSubject(driving);
  const cue = typeof livingCity !== "undefined" ? livingCity?.cameraCue?.() : null;
  for (const ev of cue?.events || []) { const k = `${ev}`; if (!RC.cueSeen.has(k)) { RC.cueSeen.add(k); rig.cue(ev, now); } }
  if (!(cue?.events || []).length) RC.cueSeen.clear();
  const aim = (RC.aim ||= new THREE.Vector3()).set(t.x, t.y, t.z);
  const pose = rig.step({
    now, dt, mode: driving ? "drive" : "walk", heading: sub.heading, speed: MAGIC.speed, x: t.x, z: t.z, size: { half: sub.half },
    clear: (p) => {
      const key = `${p.preset}|${p.dist.toFixed(1)}`;
      // (Every frame for the pose in use: the camera is in front of what comes between that same
      // frame. A frame's repeat asks are answered from the one look.)
      if (key === RC.clearKey && now - RC.clearAt < 1 && p.preset === RC.pose?.preset) return RC.clearShare;
      const lead = p.ahead || 0, a = { x: t.x - Math.sin(p.yaw) * lead, y: t.y, z: t.z - Math.cos(p.yaw) * lead };
      const share = rigClear(a, p);
      if (p.preset === (RC.pose?.preset ?? p.preset)) { RC.clearKey = key; RC.clearAt = now; RC.clearShare = share; }
      return share;
    },
  });
  RC.pose = pose; RC.subject = sub;
  // Standing still, nothing else places the view this frame (the walk places it only as you
  // move), so a preset eased in, a free look let back or an arm let out is placed here.
  const placeIfStill = () => {
    if (MAGIC.speed > RC.lib.RIG.stillMps || typeof placeCamera !== "function") return;
    const sig = pose.mount || pose.fixed ? `${pose.preset}|${pose.cut || ""}`
      : `${pose.preset}|${state.yaw.toFixed(4)}|${state.pitch.toFixed(4)}|${MAGIC.distK.toFixed(3)}|${state.dist.toFixed(3)}|${MAGIC.shoulder.toFixed(3)}|${MAGIC.lift.toFixed(3)}`;
    if (sig === RC.placedSig) return;
    RC.placedSig = sig;
    placeCamera();
  };
  if (pose.mount || pose.fixed) { RC.wrote = null; placeIfStill(); return; }
  state.yaw = pose.yaw; state.pitch = pose.pitch; state.dist = pose.dist;
  RC.wrote = { yaw: state.yaw, pitch: state.pitch, dist: state.dist };
  MAGIC.yawOff = MAGIC.pitchOff = MAGIC.goalYaw = MAGIC.goalPitch = 0; MAGIC.push = MAGIC.pushGoal = 0;
  MAGIC.back = 0; MAGIC.lead = pose.ahead || 0; MAGIC.ahead = null;
  MAGIC.distK = pose.dist > 0 && Number.isFinite(pose.arm) ? Math.max(0.05, pose.arm / pose.dist) : 1;
  MAGIC.shoulder = pose.side || 0; MAGIC.lift = pose.lift || 0; MAGIC.focusMix = 0; MAGIC.focus = null; MAGIC.cmGhost = false;
  if (CM.fadeEl) cmFade(0);
  placeIfStill();
  // (Read after placing: a cap placeCamera puts on the distance is not your zoom.)
  RC.wrote = { yaw: state.yaw, pitch: state.pitch, dist: state.dist };
}
//: A pose not on the orbit (placeCamera asks first): on the car itself (hood, bumper), or a camera
//: stood beside the road (a fly-by). True when it placed the camera.
function cameraRigPlace() {
  if (!cameraRigOn() || !RC.pose) return false;
  const P = RC.pose, sub = RC.subject;
  if (P.mount && sub?.car) {
    const c = sub.car, fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw), k = P.mount.at * P.mount.half;
    const x = c.x + fx * k, z = c.z + fz * k, g = typeof walkerGroundAt === "function" ? walkerGroundAt(x, z) : (c.y || 0);
    camera.position.set(x, g + P.mount.up, z);
    camera.up.set(0, 1, 0);
    camera.lookAt(x + fx * 30, g + P.mount.up - 0.6, z + fz * 30);
    cameraPulledIn = true; fitViewToAltitude();
    return true;
  }
  if (P.fixed && sub?.car) {
    const g = typeof walkerGroundAt === "function" ? walkerGroundAt(P.fixed.x, P.fixed.z) : 0;
    camera.position.set(P.fixed.x, g + P.fixed.up, P.fixed.z);
    camera.up.set(0, 1, 0);
    camera.lookAt(sub.car.x, g + 0.9, sub.car.z);
    cameraPulledIn = true; fitViewToAltitude();
    return true;
  }
  return false;
}

// ---- the opening shot ---------------------------------------------------------------------------
//: The first view of you (docs/134, 2026-12-16; the owner: "the opening shot of the player is
//: always clear, never opens to a broken house view or geometry, always a nice shot"). The view
//: came up facing whichever way the page's first free view had (OVERVIEW's yaw), so it could stand
//: in the house behind you, pulled in to its wall, or look a step into a front. Now, as the area is
//: ready and again as the world is loaded: you are put out of any building first, then of the
//: ways round you (``tries``) the one is taken whose camera, as the plain view stands it, has
//: nothing between it and you, and which looks furthest along open ground -- up the street, not
//: into a house. A way you saved (a spawn's yaw) is kept where it is clear and looks ``keep_m`` on.
var OPENING_SHOT = { tries: 36, ahead_m: 45, step_m: 1.5, keep_m: 18, wedge: 0.22, edge: 0.5, edge_weight: 0.6, turn_cost: 2 };
var openingShotLast = null;
//: How open the view along ``yaw`` from ``p`` is: the camera's own line to you (clear or not), and
//: how far ahead the ground is open (the least of three rays a little apart, so a slit between
//: two houses is not taken for a street).
function openingShotLook(p, yaw, V) {
  const gy = typeof walkerGroundAt === "function" ? walkerGroundAt(p.x, p.z) : p.y - AVATAR_STAND_Y;
  const sy = Math.sin(yaw), cy = Math.cos(yaw);
  const look = new THREE.Vector3(p.x, gy + (V.aim_up_m || 1.2), p.z);
  const back = V.dist_m * Math.cos(V.pitch), up = V.dist_m * Math.sin(V.pitch) + (V.lift_m || 0) - (V.aim_up_m || 0);
  const cam = new THREE.Vector3(p.x + sy * back + cy * (V.shoulder_m || 0), look.y + up, p.z + cy * back - sy * (V.shoulder_m || 0));
  let blocked = false;
  try { blocked = orbitBlockedAt(look, cam) !== null; } catch { blocked = false; }
  // (From the camera, not from you: a wall beside the camera fills that side of the frame.)
  const runAt = (w) => {
    const fx = -Math.sin(yaw + w), fz = -Math.cos(yaw + w);
    for (let s = 1; s <= OPENING_SHOT.ahead_m; s += OPENING_SHOT.step_m) {
      const hit = orbitBuildingTop(cam.x + fx * s, cam.z + fz * s);
      if (hit && hit.top > gy + 1.5) return s;
    }
    return OPENING_SHOT.ahead_m;
  };
  const open = Math.min(runAt(-OPENING_SHOT.wedge), runAt(0), runAt(OPENING_SHOT.wedge));
  // The frame's edges: the nearer of the two, so neither side is a wall up against the lens.
  const edges = Math.min(runAt(-OPENING_SHOT.edge), runAt(OPENING_SHOT.edge));
  return { blocked, open, edges };
}
function openingShot(reason = "ready") {
  if (typeof avatar === "undefined" || state.firstPerson || state.explore) return null;
  const V = PLAIN_VIEW.walk, p = avatar.position;
  // Out of any building first (the start's own check was against the page's footprints, before
  // the area's were in).
  let moved = 0;
  const gy0 = typeof walkerGroundAt === "function" ? walkerGroundAt(p.x, p.z) : 0;
  const inside = orbitBuildingTop(p.x, p.z);
  if (inside && inside.top > gy0 + 1.5 && !Number.isFinite(state.floorY) && typeof walkerExteriorAt === "function") {
    const at = walkerExteriorAt(p.x, p.z);
    if (at) { moved = Math.hypot(at.x - p.x, at.z - p.z); avatar.position.set(at.x, AVATAR_STAND_Y + walkerGroundAt(at.x, at.z), at.z); state.target.copy(avatar.position); }
  }
  const was = state.yaw;
  // Every way round, scored: the camera's line clear, the way ahead open (up the street), both
  // edges of the frame open; a little for the least turn from the way you were facing (a spawn
  // you saved keeps its way where that is about as good).
  let best = null;
  for (let i = 0; i < OPENING_SHOT.tries; i += 1) {
    const yaw = was + (i * 2 * Math.PI) / OPENING_SHOT.tries;
    const L = openingShotLook(p, yaw, V);
    const turn = Math.abs(Math.atan2(Math.sin(yaw - was), Math.cos(yaw - was)));
    const score = (L.blocked ? 0 : 100) + L.open + OPENING_SHOT.edge_weight * L.edges - turn * OPENING_SHOT.turn_cost;
    if (!best || score > best.score) best = { yaw, ...L, score };
  }
  state.yaw = Math.atan2(Math.sin(best.yaw), Math.cos(best.yaw));
  if (typeof MAGIC !== "undefined") { MAGIC.yawOff = 0; MAGIC.plainKey = undefined; }
  state.pitch = V.pitch; state.dist = V.dist_m;
  if (typeof avatar.rotation !== "undefined") avatar.rotation.y = state.yaw;
  placeCamera();
  openingShotLast = { reason, moved: +moved.toFixed(2), from: +was.toFixed(3), yaw: +state.yaw.toFixed(3), blocked: best.blocked, open: +best.open.toFixed(1), edges: +best.edges.toFixed(1), keptOwn: best.yaw === was };
  requestFrame?.();
  return openingShotLast;
}
if (typeof window !== "undefined") window.kerbsideOpeningShot = (again = false) => (again ? openingShot("asked") : openingShotLast);
