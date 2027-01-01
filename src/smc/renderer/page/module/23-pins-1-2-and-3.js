// ---- pins: 1, 2 and 3 ------------------------------------------------------------------------
//
// A number key drops that pin on the ground under the pointer (under the walker where there is no
// pointer); once it is down, the same key takes the walker back to it. Shift and the number moves
// it to the pointer; the number then Delete (or Backspace) takes it away. Three, no more. Typing in a field -- the search, the directions -- is never a
// pin. Kept in this browser, per page.
const PIN_COUNT = 3;
const PIN_COLOURS = [0xe0402f, 0x2f6fe0, 0xe0a52f];
const PIN_KEY = `kerbside:pins:${location.pathname}`;
const pinGroup = new THREE.Group();
pinGroup.name = "pins";
if (!ATTACH) root.add(pinGroup);
const pins = new Array(PIN_COUNT).fill(null);
//: Markers kept findable from any height: drawn at their own size (``base`` times the model's)
//: up close and, past ``near`` metres from the eye, grown with the distance so they keep their
//: size on the screen -- zoomed out over the whole city a pin is still there to find. A marker
//: of height h is h * base / near radians tall from there: about 0.04, forty pixels on a laptop
//: (it was 0.13, a pin a seventh of the screen high). Each stands on the ground at x, z.
const findableMarkers = new Set();
const markerAt = new THREE.Vector3();
function keepMarkersFindable() {
  for (const marker of findableMarkers) {
    if (!marker.object.visible) continue;
    marker.object.getWorldPosition(markerAt);
    marker.object.scale.setScalar((marker.base || 1) * Math.max(1, camera.position.distanceTo(markerAt) / marker.near));
  }
}
//: A pin for a place (a search's, a route's ends): drawn over everything, as a map's pins are --
//: over the route's ribbon and through the houses -- in that order. It goes in the transparent
//: pass: that is drawn after every opaque thing, render order or not, so an opaque pin without a
//: depth test was painted over by the see-through ground near the street. And three sorts that
//: pass by the nearest group's render order first: the tile tree's groups carry their depth (up
//: to 8), so the pin's own group carries its order too, or the tiles' ground went over it.
function pinOnTop(object, order = 27) {
  if (object.isGroup) object.renderOrder = order;
  object.traverse((o) => {
    if (!o.material) return;
    o.material.depthTest = false; o.material.depthWrite = false; o.material.transparent = true;
    o.renderOrder = o.isSprite ? order + 3 : order;
  });
  return object;
}
const pinToast = ATTACH ? null : document.createElement("div");
if (pinToast) {
  pinToast.id = "pin-toast";
  pinToast.setAttribute("role", "status");
  pinToast.style.cssText = "position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:40;"
    + "background:rgba(17,24,39,.88);color:#fff;font:600 13px/1.3 system-ui,sans-serif;padding:8px 14px;"
    + "border-radius:999px;pointer-events:none;opacity:0;transition:opacity .25s";
  document.body.append(pinToast);
}
let pinToastTimer = 0;
function pinSay(text) {
  if (!pinToast) return;
  pinToast.textContent = text;
  pinToast.style.opacity = "1";
  clearTimeout(pinToastTimer);
  pinToastTimer = setTimeout(() => { pinToast.style.opacity = "0"; }, 1800);
}
function pinLabel(n, colour) {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  g.fillStyle = `#${colour.toString(16).padStart(6, "0")}`;
  g.beginPath(); g.arc(32, 32, 29, 0, Math.PI * 2); g.fill();
  g.lineWidth = 4; g.strokeStyle = "#fff"; g.stroke();
  g.fillStyle = "#fff"; g.font = "bold 38px system-ui,sans-serif";
  g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(String(n), 32, 34);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
  sprite.renderOrder = 30;
  return sprite;
}
function placePin(i, x, z) {
  if (pins[i]) { pinGroup.remove(pins[i].mesh); findableMarkers.delete(pins[i].marker); }
  const colour = PIN_COLOURS[i];
  const mesh = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ color: colour, roughness: 0.5 });
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.4, 8), material);
  stem.position.y = 1.2;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 12), material);
  head.position.y = 2.55;
  const label = pinLabel(i + 1, colour);
  label.position.y = 3.6;
  label.scale.set(1.4, 1.4, 1);
  mesh.add(stem, head, label);
  mesh.position.set(x, walkerGroundAt(x, z), z);
  mesh.userData.liftedOntoGround = true;
  pinGroup.add(mesh);
  const marker = { object: mesh, near: 110, x, z };
  findableMarkers.add(marker);
  pins[i] = { x, z, mesh, label, marker };
}
function savePins() {
  try {
    localStorage.setItem(PIN_KEY, JSON.stringify(pins.map((p) => (p ? [+p.x.toFixed(2), +p.z.toFixed(2)] : null))));
  } catch (error) { /* this visit only */ }
}
try {
  const saved = JSON.parse(localStorage.getItem(PIN_KEY) || "null");
  if (!ATTACH && Array.isArray(saved)) {
    saved.slice(0, PIN_COUNT).forEach((p, i) => {
      if (Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])) placePin(i, p[0], p[1]);
    });
  }
} catch (error) { /* no saved pins, or storage unavailable */ }
// The ground under a pin can arrive after it does (a saved pin, the terrain still loading):
// each stands on whatever ground there is now.
// (Unreferenced: run headless -- tools/unreal/export_tiles.mjs -- it must not keep Node alive.)
if (!ATTACH) setInterval(() => {
  for (const marker of findableMarkers) marker.object.position.y = walkerGroundAt(marker.x, marker.z);
}, 2000)?.unref?.();
//: Whether a key press belongs to a field being typed in rather than to the map.
function typingIn(target) {
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
    || target instanceof HTMLSelectElement || Boolean(target?.isContentEditable);
}
function pinKey(e) {
  const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code || "");
  const n = m ? Number(m[1]) : Number(e.key);
  return Number.isInteger(n) && n >= 1 && n <= PIN_COUNT ? n - 1 : -1;
}
//: How long after its number a Delete still means that pin.
const PIN_DELETE_WINDOW_MS = 4000;
let pinChosen = null;
//: Takes pin i away: its marker, its place in this browser.
function removePin(i) {
  if (!pins[i]) return false;
  pinGroup.remove(pins[i].mesh);
  findableMarkers.delete(pins[i].marker);
  pins[i] = null;
  savePins();
  return true;
}
//: The number, then Delete or Backspace: the pin of that number goes (held together, or the
//: Delete within a few seconds of the number).
function pinToDelete(e, chosen, now) {
  if (e.key !== "Delete" && e.key !== "Backspace") return -1;
  return chosen && (chosen.held || now - chosen.at <= PIN_DELETE_WINDOW_MS) ? chosen.i : -1;
}
addEventListener("keydown", (e) => {
  if (ATTACH || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  if (typingIn(e.target) || typingIn(document.activeElement)) return;
  if (cityGame()) return;   // in the game the number keys choose from the bar
  // The key's own time, not the page's: a frame busy building must not run the window out.
  const doomed = pinToDelete(e, pinChosen, e.timeStamp);
  if (doomed >= 0) {
    e.preventDefault();
    pinChosen = null;
    pinSay(removePin(doomed) ? `Pin ${doomed + 1} deleted` : `No pin ${doomed + 1} to delete`);
    return;
  }
  const i = pinKey(e);
  if (i < 0) return;
  e.preventDefault();
  pinChosen = { i, at: e.timeStamp, held: true };
  if (pins[i] && !e.shiftKey) {
    // Back to the pin: the walker stands beside it, on the street if it is in a building.
    // Brought in to street level, from however far out the view was.
    const landing = eligibleLanding(new THREE.Vector3(pins[i].x, 0, pins[i].z)) || new THREE.Vector3(pins[i].x, 0, pins[i].z);
    hideAddress();
    if (state.firstPerson) setFirstPerson(false);
    goTo(landing, { travel: true, zoom: true });
    pinSay(`Back at pin ${i + 1} — Delete removes it`);
    return;
  }
  const ground = pointerAt ? groundAt(pointerAt[0], pointerAt[1]) : null;
  const x = ground ? ground.x : avatar.position.x, z = ground ? ground.z : avatar.position.z;
  const moved = Boolean(pins[i]);
  placePin(i, x, z);
  savePins();
  pinSay(moved ? `Pin ${i + 1} moved — press ${i + 1} to come back` : `Pin ${i + 1} dropped — press ${i + 1} to come back`);
});
addEventListener("keyup", (e) => {
  if (pinChosen && pinKey(e) === pinChosen.i) pinChosen.held = false;
});
//: Settings' "Clear pins".
function clearPins() {
  for (let i = 0; i < PIN_COUNT; i += 1) removePin(i);
  savePins();
}

// ---- the compass ------------------------------------------------------------------------------
//
// A compass rose in the corner, turned so its north is the world's north as the view looks, and
// a red arrow that is the way the walker is going: up the middle when it walks the way the view
// looks or stands still, turned with it when it walks another way. The bearing is under it.
// Only the page's own: a region drawn as a guest in it has no screen of its own to put one on.
const compass = ATTACH ? null : document.createElement("div");
if (compass) {
  compass.id = "compass";
  compass.setAttribute("aria-label", "Compass");
  compass.style.cssText = "position:fixed;right:16px;top:16px;z-index:25;width:64px;height:80px;"
    + "pointer-events:none;font:600 10px/1 system-ui,sans-serif;color:#1d2a33;text-align:center";
  compass.innerHTML = `<svg viewBox="-50 -50 100 100" width="64" height="64">
  <circle r="47" fill="rgba(255,255,255,.88)" stroke="rgba(0,0,0,.25)" stroke-width="1.5"/>
  <g id="compass-rose">
    <path d="M0,-38 L6,-6 L38,0 L6,6 L0,38 L-6,6 L-38,0 L-6,-6 Z" fill="#c8d0d6" stroke="#7d8a93" stroke-width="0.8"/>
    <path d="M0,-38 L6,-6 L0,0 Z M38,0 L6,6 L0,0 Z M0,38 L-6,6 L0,0 Z M-38,0 L-6,-6 L0,0 Z" fill="#7d8a93"/>
    <path d="M27,-27 L4,-4 L-27,27 L-4,4 Z M-27,-27 L-4,4 L27,27 L4,-4 Z" fill="#dfe4e7" opacity=".9"/>
    <text y="-40" font-size="11" text-anchor="middle" dominant-baseline="middle" fill="#b4282e">N</text>
    <text x="40" font-size="9" text-anchor="middle" dominant-baseline="middle">E</text>
    <text y="41" font-size="9" text-anchor="middle" dominant-baseline="middle">S</text>
    <text x="-40" font-size="9" text-anchor="middle" dominant-baseline="middle">W</text>
  </g>
  <path id="compass-arrow" d="M0,-30 L7,-12 L2,-14 L2,10 L-2,10 L-2,-14 L-7,-12 Z" fill="#d23a2c" stroke="#7a1c14" stroke-width="0.8"/>
</svg><div id="compass-reading" style="margin-top:2px;background:rgba(255,255,255,.88);border-radius:6px;padding:3px 0"></div>`;
  document.body.append(compass);
}
const compassRose = compass?.querySelector("#compass-rose");
const compassReading = compass?.querySelector("#compass-reading");
const compassArrow = compass?.querySelector("#compass-arrow");
const COMPASS_POINTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const compassForward = new THREE.Vector3();
let compassShown = null;
const bearingOf = (east, north) => (Math.atan2(east, north) * 180 / Math.PI + 360) % 360;
//: The way the view looks and the way the walker is going, in degrees clockwise from north.
function compassBearings(now = performance.now()) {
  camera.getWorldDirection(compassForward);
  const view = Math.hypot(compassForward.x, compassForward.z) > 1e-6
    ? bearingOf(compassForward.x, -compassForward.z) : (compassShown?.view ?? 0);
  const move = avatar.userData.lastMove;
  const going = move && now - move[2] < 600 ? bearingOf(move[0], -move[1]) : view;
  return { view, going };
}
function updateCompass(now) {
  if (!compass) return;
  const { view, going } = compassBearings(now);
  const key = `${Math.round(view)}:${Math.round(going)}`;
  if (compassShown && compassShown.key === key) return;
  compassShown = { key, view };
  compassRose.setAttribute("transform", `rotate(${-view})`);
  compassArrow.setAttribute("transform", `rotate(${going - view})`);
  const heading = Math.round(going) % 360;
  compassReading.textContent = `${COMPASS_POINTS[Math.round(heading / 45) % 8]} ${heading}°`;
}

// ---- the compass box: turn the walker, move the sun (Explore) ---------------------------------
//
// In City mode the compass is a reading, not a control: the game keeps its own time there -- a
// day in 72 real minutes, 48 of daylight and 24 of night (docs/city/clock.mjs, 2026-11-14) -- and
// it is not set by hand. In Explore the sky is San Francisco's own, live, and this box stays.
//
// Click the compass: a larger rose opens with the walker's heading on its red needle -- drag the
// needle (or use the arrow keys) and the walker turns to face that way. Under it, the day's sun
// path as a semicircle from sunrise on the left to sunset on the right, the sun a blue dot on it
// where the sun is now. Drag the dot and the sun moves across the sky, the time it stands for
// shown as it goes; ‹ › step a day back or forward. The sky then shows the weather a National
// Weather Service station observed at that hour (sky-history.mjs) -- for an hour still to come,
// the day before's at that hour. R puts the sky back on live San Francisco time.
const SF_TIME = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", weekday: "short",
  month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
const SF_CLOCK = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" });
const sunDial = { open: false, date: null, sunCalc: null, history: null, ask: 0, timer: 0, dragging: null };
const sunDialBox = compass ? document.createElement("div") : null;
if (sunDialBox) {
  sunDialBox.id = "sun-dial";
  sunDialBox.setAttribute("role", "dialog");
  sunDialBox.setAttribute("aria-label", "Heading and sun");
  sunDialBox.hidden = true;
  sunDialBox.style.cssText = "position:fixed;right:16px;top:104px;z-index:26;width:272px;max-width:calc(100vw - 32px);"
    + "background:rgba(255,255,255,.95);border-radius:14px;box-shadow:0 8px 28px rgba(0,0,0,.28);padding:12px 12px 10px;"
    + "font:500 12px/1.35 system-ui,sans-serif;color:#1d2a33;user-select:none;touch-action:none";
  sunDialBox.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center">
  <strong style="font-size:13px">Heading &amp; sun</strong>
  <button id="sun-dial-close" aria-label="Close" style="border:0;background:none;font-size:18px;line-height:1;cursor:pointer;color:#55616a">×</button></div>
<svg id="sun-dial-rose" viewBox="-60 -60 120 120" width="176" height="176" tabindex="0" aria-label="Drag the needle to turn"
  style="display:block;margin:4px auto 0;cursor:grab;outline:none">
  <circle r="57" fill="#f4f6f7" stroke="rgba(0,0,0,.2)" stroke-width="1.2"/>
  ${Array.from({ length: 72 }, (_, i) => { const a = i * 5 * Math.PI / 180, l = i % 9 === 0 ? 7 : i % 3 === 0 ? 4 : 2;
    return `<line x1="${(Math.sin(a) * 56).toFixed(2)}" y1="${(-Math.cos(a) * 56).toFixed(2)}" x2="${(Math.sin(a) * (56 - l)).toFixed(2)}" y2="${(-Math.cos(a) * (56 - l)).toFixed(2)}" stroke="#7d8a93" stroke-width="${l > 4 ? 1.2 : .6}"/>`; }).join("")}
  <path d="M0,-40 L6,-6 L40,0 L6,6 L0,40 L-6,6 L-40,0 L-6,-6 Z" fill="#c8d0d6" stroke="#7d8a93" stroke-width="0.8"/>
  <path d="M0,-40 L6,-6 L0,0 Z M40,0 L6,6 L0,0 Z M0,40 L-6,6 L0,0 Z M-40,0 L-6,-6 L0,0 Z" fill="#7d8a93"/>
  <text y="-46" font-size="10" font-weight="700" text-anchor="middle" dominant-baseline="middle" fill="#b4282e">N</text>
  <text x="46" font-size="9" text-anchor="middle" dominant-baseline="middle">E</text>
  <text y="47" font-size="9" text-anchor="middle" dominant-baseline="middle">S</text>
  <text x="-46" font-size="9" text-anchor="middle" dominant-baseline="middle">W</text>
  <g id="sun-dial-needle"><path d="M0,-50 L6,-8 L0,-11 L-6,-8 Z" fill="#d23a2c" stroke="#7a1c14" stroke-width=".8"/>
    <path d="M0,50 L5,8 L0,11 L-5,8 Z" fill="#e9eef1" stroke="#7d8a93" stroke-width=".8"/>
    <circle r="4.5" fill="#1d2a33"/></g>
</svg>
<div id="sun-dial-heading" style="text-align:center;font-weight:700;margin:2px 0 6px"></div>
<svg id="sun-dial-arc" viewBox="0 0 240 132" width="248" height="136" aria-label="Drag the sun to set the time"
  style="display:block;margin:0 auto;cursor:grab;overflow:visible">
  <line x1="6" y1="120" x2="234" y2="120" stroke="#9aa6ae" stroke-width="1.2"/>
  <path d="M20,120 A100,100 0 0 1 220,120" fill="none" stroke="#f0b429" stroke-width="2" stroke-dasharray="4 4"/>
  <text x="20" y="131" font-size="9" text-anchor="middle" fill="#55616a" id="sun-dial-rise"></text>
  <text x="220" y="131" font-size="9" text-anchor="middle" fill="#55616a" id="sun-dial-set"></text>
  <circle id="sun-dial-sun" r="9" fill="#2f7de1" stroke="#fff" stroke-width="2.5" style="filter:drop-shadow(0 1px 2px rgba(0,0,0,.35))"/>
</svg>
<div style="display:flex;align-items:center;justify-content:space-between;margin-top:4px">
  <button id="sun-dial-back" aria-label="A day earlier" style="border:0;background:#e9eef1;border-radius:8px;width:28px;height:26px;cursor:pointer">‹</button>
  <div id="sun-dial-time" style="font-weight:700;text-align:center;flex:1"></div>
  <button id="sun-dial-forward" aria-label="A day later" style="border:0;background:#e9eef1;border-radius:8px;width:28px;height:26px;cursor:pointer">›</button></div>
<div id="sun-dial-weather" style="color:#55616a;text-align:center;margin-top:4px;min-height:16px"></div>
<button id="sun-dial-live" style="display:block;margin:6px auto 0;border:0;background:#1d2a33;color:#fff;border-radius:999px;padding:5px 12px;cursor:pointer;font:600 11px system-ui,sans-serif">Live SF time (R)</button>`;
  document.body.append(sunDialBox);
  const svg = compass.querySelector("svg");
  svg.style.pointerEvents = "auto";
  svg.style.cursor = "pointer";
  svg.setAttribute("role", "button");
  svg.setAttribute("aria-label", "Open heading and sun");
  // Explore only: in the city the game keeps its own time (docs/city/clock.mjs) and the compass
  // is a reading. compassForMode (below) turns the click off there.
  svg.addEventListener("click", () => { if (!compassIsReadingOnly()) toggleSunDial(); });
  sunDialBox.querySelector("#sun-dial-close").addEventListener("click", () => toggleSunDial(false));
  sunDialBox.querySelector("#sun-dial-live").addEventListener("click", () => resetSkyToLive());
  sunDialBox.querySelector("#sun-dial-back").addEventListener("click", () => stepSunDay(-1));
  sunDialBox.querySelector("#sun-dial-forward").addEventListener("click", () => stepSunDay(1));
  const rose = sunDialBox.querySelector("#sun-dial-rose"), arc = sunDialBox.querySelector("#sun-dial-arc");
  const pointIn = (el, e, box) => { const r = el.getBoundingClientRect();
    return [box[0] + (e.clientX - r.left) / r.width * box[2], box[1] + (e.clientY - r.top) / r.height * box[3]]; };
  rose.addEventListener("pointerdown", (e) => { sunDial.dragging = "rose"; rose.setPointerCapture(e.pointerId); turnRoseTo(e); });
  arc.addEventListener("pointerdown", (e) => { sunDial.dragging = "sun"; arc.setPointerCapture(e.pointerId); moveSunTo(e); });
  for (const el of [rose, arc]) {
    el.addEventListener("pointermove", (e) => { if (sunDial.dragging === "rose") turnRoseTo(e); else if (sunDial.dragging === "sun") moveSunTo(e); });
    el.addEventListener("pointerup", () => { sunDial.dragging = null; });
    el.addEventListener("pointercancel", () => { sunDial.dragging = null; });
  }
  function turnRoseTo(e) {
    const [x, y] = pointIn(rose, e, [-60, -60, 120, 120]);
    if (Math.hypot(x, y) < 3) return;
    faceBearing(bearingOf(x, -y));
  }
  rose.addEventListener("keydown", (e) => {
    const step = e.key === "ArrowLeft" ? -5 : e.key === "ArrowRight" ? 5 : 0;
    if (!step) return;
    e.preventDefault(); e.stopPropagation();
    faceBearing((compassBearings().view + step + 360) % 360);
  });
  function moveSunTo(e) {
    const day = sunDayOf(sunDial.date || new Date());
    if (!day) return;
    const [x, y] = pointIn(arc, e, [0, 0, 240, 132]);
    const theta = Math.min(Math.PI, Math.max(0, Math.atan2(120 - y, x - 120)));
    setSkyTime(new Date(+day.rise + (1 - theta / Math.PI) * (day.set - day.rise)));
  }
}
//: Turn the walker -- and the view with it -- to face `bearing` degrees clockwise from north.
function faceBearing(bearing) {
  const b = bearing * Math.PI / 180;
  state.yaw = -b;
  if (typeof avatar !== "undefined" && avatar) avatar.rotation.y = Math.PI - b;
  placeCamera();
  drawSunDial();
}
//: Sunrise and sunset of the San Francisco day holding `date`.
function sunDayOf(date) {
  if (!sunDial.sunCalc) return null;
  const local = new Date(new Date(date).toLocaleString("en-US", { timeZone: "America/Los_Angeles" }));
  const noonish = new Date(+date + (12 - local.getHours()) * 3600000 - local.getMinutes() * 60000);
  const t = sunDial.sunCalc.getTimes(noonish, midLat, midLon);
  return { rise: t.sunrise, set: t.sunset };
}
function setSkyTime(date) {
  if (!environmentController) return;
  sunDial.date = date;
  environmentController.setTime(date);
  const preview = document.querySelector('select[aria-label="Time preview"]');
  if (preview) preview.value = "live";
  drawSunDial();
  // The weather that was, once the dragging pauses -- not a request per pixel.
  clearTimeout(sunDial.timer);
  const ask = ++sunDial.ask;
  sunDial.timer = setTimeout(async () => {
    const line = sunDialBox?.querySelector("#sun-dial-weather");
    if (line) line.textContent = "Looking up the weather then…";
    try {
      sunDial.history ??= (await import(sharedAsset("sky-history.mjs"))).createWeatherHistory(midLat, midLon);
      const seen = await sunDial.history.at(date);
      if (ask !== sunDial.ask || !sunDial.date) return;
      environmentController.setConditions(seen || null);
      if (line) line.textContent = seen
        ? `${seen.text || seen.preset.replace("_", " ")} · ${Math.round(seen.wind)} m/s — ${seen.standsIn ? "not yet happened; weather observed" : "observed"} at ${seen.station} ${(seen.standsIn ? SF_TIME : SF_CLOCK).format(new Date(seen.observed))}`
        : "No observation near that hour — weather preset shown";
    } catch (error) {
      if (ask === sunDial.ask && line) line.textContent = "Observed weather unavailable — weather preset shown";
    }
  }, 350);
}
function stepSunDay(days) {
  const now = Date.now(), from = sunDial.date || new Date();
  // weather.gov keeps about a week of observations; ahead, a day or two of yesterday's weather.
  const next = new Date(Math.min(now + 3 * 86400000, Math.max(now - 6 * 86400000, +from + days * 86400000)));
  setSkyTime(next);
}
function resetSkyToLive() {
  sunDial.date = null; sunDial.ask += 1;
  clearTimeout(sunDial.timer);
  environmentController?.setTime(null);
  environmentController?.setConditions(null);
  const preview = document.querySelector('select[aria-label="Time preview"]');
  if (preview) preview.value = "live";
  const line = sunDialBox?.querySelector("#sun-dial-weather");
  if (line) line.textContent = "";
  drawSunDial();
}
//: The box opens under the compass, wherever the compass is (in City mode it sits under the
//: profile card), so the two never cover each other; too tall for what is left, it scrolls.
function placeSunDial() {
  if (!sunDialBox || !compass) return;
  const C = compass.getBoundingClientRect();
  const top = Math.round((C.height ? C.bottom : 96) + 8);
  sunDialBox.style.top = `${top}px`;
  sunDialBox.style.maxHeight = `${Math.max(160, (globalThis.innerHeight || 800) - top - 12)}px`;
  sunDialBox.style.overflowY = "auto";
}
globalThis.addEventListener?.("resize", () => { if (sunDial.open) placeSunDial(); });
async function toggleSunDial(open = !sunDial.open) {
  if (!sunDialBox) return;
  sunDial.open = open;
  if (open) placeSunDial();
  sunDialBox.hidden = !open;
  if (open && !sunDial.sunCalc) sunDial.sunCalc = (await import(sharedAsset("vendor/suncalc-1.9.0.mjs"))).default;
  drawSunDial();
  if (open) sunDialBox.querySelector("#sun-dial-rose").focus({ preventScroll: true });
}
function drawSunDial() {
  if (!sunDialBox || !sunDial.open) return;
  const view = compassBearings().view, heading = Math.round(view) % 360;
  sunDialBox.querySelector("#sun-dial-needle").setAttribute("transform", `rotate(${view})`);
  sunDialBox.querySelector("#sun-dial-heading").textContent = `Facing ${COMPASS_POINTS[Math.round(heading / 45) % 8]} ${heading}°`;
  const date = sunDial.date || new Date(), day = sunDayOf(date);
  if (!day) return;
  const f = (date - day.rise) / (day.set - day.rise), night = f < 0 || f > 1;
  const theta = Math.PI * (1 - Math.min(1, Math.max(0, f)));
  const sunDot = sunDialBox.querySelector("#sun-dial-sun");
  sunDot.setAttribute("cx", (120 + 100 * Math.cos(theta)).toFixed(1));
  sunDot.setAttribute("cy", (120 - 100 * Math.sin(theta)).toFixed(1));
  sunDot.setAttribute("opacity", night ? ".35" : "1");
  sunDialBox.querySelector("#sun-dial-rise").textContent = `↑ ${SF_CLOCK.format(day.rise)}`;
  sunDialBox.querySelector("#sun-dial-set").textContent = `${SF_CLOCK.format(day.set)} ↓`;
  sunDialBox.querySelector("#sun-dial-time").textContent = `${SF_TIME.format(date)}${sunDial.date ? "" : " · live"}${night ? " · night" : ""}`;
}

//: City mode: the compass only reads (no click, the box closed, any hour set by hand let go) and
//: the sky runs on the game's clock. Explore: the compass opens the box, the sky is live.
function compassIsReadingOnly() { return typeof appMode !== "undefined" && appMode === "city"; }
function compassForMode(mode) {
  const city = mode === "city";
  const svg = compass?.querySelector("svg");
  if (svg) {
    svg.style.cursor = city ? "default" : "pointer";
    svg.style.pointerEvents = city ? "none" : "auto";
    if (city) { svg.removeAttribute("role"); svg.removeAttribute("aria-label"); }
    else { svg.setAttribute("role", "button"); svg.setAttribute("aria-label", "Open heading and sun"); }
  }
  if (city) {
    if (sunDial.open) toggleSunDial(false);
    if (sunDial.date) resetSkyToLive();
  }
  environmentController?.setClock?.(city ? "game" : "live");
}
// ---- solid buildings, doors that open, and the rooms behind them ------------------------------
//
// A building is solid: the walker is a circle WALKER_RADIUS_M across its feet and is held off
// every footprint's walls, sliding along them rather than stopping dead. The way in is a door.
// Each building's doors come with its fitted interior (scripts/build_interiors_fit.py): an
// entrance a mapper put on the outline in OpenStreetMap, else a door or shopfront the facade
// survey photographed, else one inferred at the middle of the wall nearest a street. Stand by
// one and press Enter: it swings open, the gap in the wall is passable, and the rooms behind it
// are built -- a real plan of somewhere else (a Swiss apartment building, a single dwelling),
// chosen because its proportions fit this footprint and tiled where the building is several
// plans long. It is labelled what it is: a stand-in, not this building's interior.
const WALKER_RADIUS_M = 0.3;
const WALK_SUBSTEP_M = 0.15;
const DOOR_REACH_M = 1.8;
const DOOR_HEIGHT_M = 2.1;
//: Doors are drawn this far from the walker: far enough that one is not seen to appear.
const DOOR_DRAW_M = 120;
const INTERIOR_KEEP_M = 70;
//: Rooms are drawn with the camera this near their house: from the pavement and across a narrow
//: street, seen through its windows (15 until 2026-11-26, only in at an open door; few houses have
//: their rooms built at a time: interiorsOnStop). 40 since 2026-12-04: shown before they are near
//: enough to be seen coming in, and only ever swapped out of sight (module 24).
const INTERIOR_DRAW_M = 40;
const INTERIOR_WALL_INSET_M = 0.08;
//: A room's paint on an outside wall (buildInterior) stands this much inside the shell's lining
//: (twice it for every other room, so two rooms meeting at a partition never share a plane), and
//: a room's edge counts as on an outside wall within ROOM_SKIN_REACH_M of it.
const ROOM_SKIN_INSET_M = 0.004;
const ROOM_SKIN_REACH_M = 0.35;
const DOOR_SOURCE = ["mapped (OpenStreetMap)", "photographed", "inferred"];
var standingSurfaces = new Set();
//: Steps on a stoop, and how deep each tread is.
const STEP_RISE_M = 0.18;
const STEP_TREAD_M = 0.3;
const STEP_LANDING_TREADS = 4;
const footprintById = new Map();

// A building on a hill stands on its highest ground: its floor is level with the ground at the
// top of the footprint, never under the hillside -- the terrain cannot be cut, so a floor below
// it would have the street running through the rooms. Where the street at a door is lower, the
// door has a stoop, as San Francisco's do. (The street's ground, not this, is still what the
// walker stands on outside.)
//
// That was so while the ground under a house was the back yard's, filled in through it. Now it is the
// ground at the house's own front (levelStreetFronts), and the floor is level with the highest of
// that beside its doors: a house on a corner of a hill is not raised to the other street's level.
const FRONT_FLOOR_REACH_M = 4;
function frontFloorY(entry) {
  const fronts = typeof HOUSE_FRONTS === "undefined" ? null : HOUSE_FRONTS.get(entry.way);
  if (!fronts?.length) return null;
  let top = -Infinity;
  for (const d of entry.doors || []) for (const [x, z, h] of fronts) if (Math.hypot(x - d.cx, z - d.cz) <= FRONT_FLOOR_REACH_M) top = Math.max(top, h);
  if (top === -Infinity) for (const [, , h] of fronts) top = Math.max(top, h);
  return top;
}
function entryFloorY(entry) {
  if (entry.floorY !== undefined) return entry.floorY;
  const front = frontFloorY(entry);
  if (front !== null) return entry.floorY = front + 0.05;
  let top = -Infinity;
  for (const [x, z] of entry.local) top = Math.max(top, terrainGroundAt(x, z));
  const step = Math.max(2, Math.hypot(entry.maxX - entry.minX, entry.maxZ - entry.minZ) / 30);
  for (let x = entry.minX; x <= entry.maxX; x += step) {
    for (let z = entry.minZ; z <= entry.maxZ; z += step) {
      if (insideFootprint(entry, x, z)) top = Math.max(top, terrainGroundAt(x, z));
    }
  }
  entry.floorY = top + 0.05;
  return entry.floorY;
}
// The ground without any interior or stoop on it.
function terrainGroundAt(x, z) {
  // Building/entry foundations use surface terrain, not a bore below their footprint.
  return groundLiftAt(x, z);
}
for (const bucket of footprintGrid.values()) {
  // (A hero building is no house: it has no door to open here, no garage and no rooms.)
  for (const entry of bucket) if (entry.way.kind !== "hero" && entry.way.kind !== "party_gap") footprintById.set(String(entry.way.osm_id), entry);
}

let INTERIORS = null;
let HOME_OPENINGS = { buildings: {} };
let HOME_OPENINGS_VERSION = 0;
//: Whether the photographed openings and the interiors (with their doors) have come back, or
//: failed to: the house windows are first laid out once both have.
let HOME_OPENINGS_SETTLED = false, INTERIORS_SETTLED = false;
fetch(sharedAsset("sf-corridor-home-openings.json"), { cache: "no-cache" })
  .then((r) => r.ok ? r.json() : null).then((data) => {
    if (data) { HOME_OPENINGS = data; HOME_OPENINGS_VERSION += 1; }
  })
  .catch(() => {})
  .finally(() => { HOME_OPENINGS_SETTLED = true; });
// A house the interior engine has an accepted interior for (inferred-interiors/map-overlay.json:
// its validation passed, published by scripts/run_interior_engine.py --publish) is furnished
// with that one in place of its fitted plan; any other keeps the plan, and a hypothesis that
// fails to load falls back to it too. Off in the headset, whose memory it would not fit, and
// with ?inferredInteriors=0.
let generatedInteriorModules = null;
let restaurantRules;
async function restaurantServiceFor(entry, kind) {
  const live = typeof livingCity!=="undefined" && livingCity?.restaurantAt?.(String(entry.way.osm_id));
  if (live) return live;
  restaurantRules ||= Promise.all([
    import(new URL("../city/restaurant-room.mjs",interiorAssetBase()).href),
    import(new URL("../city/core.mjs",interiorAssetBase()).href),
    fetch(new URL("../city/rules.json",interiorAssetBase()).href).then(r=>r.json())
  ]).then(([rooms,core,raw])=>({rooms,rules:core.loadRules(raw)})).catch(e=>{restaurantRules=null;throw e;});
  const {rooms,rules}=await restaurantRules;
  const tag=kind || entry.way.shops?.find(s=>rules.kitchen.kitchens[s.t])?.t || "restaurant";
  const profile=rules.kitchen.kitchens[tag]?tag:tag==="fast_food"?"american":"restaurant";
  return rooms.restaurantService(rules,profile);
}
function commercialInterior(entry) {
  const w = entry.way;
  return Boolean(w.shops?.length || ["retail","restaurant","office","hotel","industrial","commercial"].includes(w.archetype)
    || ["retail","commercial","industrial","office","hotel"].includes(w.tags?.building));
}
//: The entrance stair is open to the house above it. A house's steps up from the street are set
//: into its front (the stoop's recess, module 24), and a fitted plan's floor is cut round them
//: (module 26 stoopCutRing). A stored interior is laid by the engine, which knows nothing of the
//: page's stoop: its main floor ran on over the recess, a floor across the top of the stair you
//: had just climbed, and across the way down it from inside (2026-11-29). Every level floor of
//: the stored house within ENTRY_STAIR_FLOOR_M of the entrance floor is cut off the stair's run,
//: a little wider (ENTRY_STAIR_PAD_M) so nobody's shoulder is in the slab.
const ENTRY_STAIR_FLOOR_M = [-0.1, 0.2], ENTRY_STAIR_PAD_M = 0.06, ENTRY_STAIR_FINE_M = 0.06;
const entryStairStats = { houses: 0, floors: 0 };
function entryStairRings(entry) {
  if (typeof stoopCutRing !== "function") return [];
  return (entry.doors || []).map((door) => {
    const ring = stoopCutRing(door);
    if (!ring) return null;
    // (Out past the door's own wall too: the floor's edge lies in that wall.)
    const half = door.stoopPlan.width / 2 + ENTRY_STAIR_PAD_M, end = door.stoopPlan.steps * STEP_TREAD_M + 0.02 + ENTRY_STAIR_PAD_M;
    return [[-half, -0.3], [half, -0.3], [half, end], [-half, end]].map(([along, inward]) => [door.cx + door.ux * along + door.nx * inward, door.cz + door.uz * along + door.nz * inward]);
  }).filter(Boolean);
}
function openFloorsOverEntryStairs(entry, group, floorY) {
  const rings = entryStairRings(entry);
  if (!rings.length || typeof cutCoverBy !== "function") return 0;
  const inside = (x, z) => rings.some((ring) => pointInRing(x, z, ring));
  group.updateMatrixWorld(true);
  const world = new THREE.Vector3(), inverse = new THREE.Matrix4(), identity = new THREE.Matrix4();
  let cut = 0;
  group.traverse((mesh) => {
    if (!mesh.isMesh || mesh.isInstancedMesh || mesh.geometry?.type !== "ShapeGeometry" || !mesh.geometry.getIndex()) return;
    mesh.getWorldPosition(world);
    if (world.y < floorY + ENTRY_STAIR_FLOOR_M[0] || world.y > floorY + ENTRY_STAIR_FLOOR_M[1]) return;
    // In the world's own metres for the cut, and back: the engine lays its floors turned and mirrored.
    const baked = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    const done = cutCoverBy({ geometry: baked, matrixWorld: identity }, inside, ENTRY_STAIR_FINE_M);
    if (!done) { baked.dispose(); return; }
    baked.applyMatrix4(inverse.copy(mesh.matrixWorld).invert());
    mesh.geometry.dispose(); mesh.geometry = baked;
    cut += 1;
  });
  if (cut) { entryStairStats.houses += 1; entryStairStats.floors += cut; }
  return cut;
}
window.kerbsideEntryStairs = () => ({ ...entryStairStats });   // (for checks)
//: No door from outside opens into a bathroom (the owner, 2026-12-02). A building's street doors
//: come from the map and from where a front faces; its rooms come from a plan fitted afterwards,
//: and a door could stand in the wall of the bathroom. Each door is looked at once its rooms are
//: known (``kindAt(x, z)``: the kind of room at a point, or null): one that opens into a
//: bathroom is moved along its wall to the nearest place that opens into another room (clear
//: of the wall's ends and the house's other doors); where its wall has none, it goes if the
//: house has another door, and is left (and counted) if it is the only one. A bathroom's own
//: door is always from a room: the plans give every bathroom one.
const BATHROOM_KINDS = /^(full_bathroom|half_bathroom|bathroom|bath|toilet|wc|restroom|powder_room|shower_room)$/;
const DOOR_OFF_BATH = { in_m: 0.7, step_m: 0.25, clear_m: 0.3 };
const bathroomDoorStats = { looked: 0, moved: 0, removed: 0, left: 0 };
function doorOpensIntoBathroom(door, kindAt, u = null) {
  const a = door.entry.local[door.edge], b = door.entry.local[door.edge + 1];
  const t = u === null ? (door.t0 + door.t1) / 2 : u;
  const x = a[0] + (b[0] - a[0]) * t + door.nx * DOOR_OFF_BATH.in_m, z = a[1] + (b[1] - a[1]) * t + door.nz * DOOR_OFF_BATH.in_m;
  // (Across its width: a door half into a bathroom opens into it.)
  const half = door.width / 2 * 0.8;
  return [0, half, -half].some((off) => BATHROOM_KINDS.test(String(kindAt(x + door.ux * off, z + door.uz * off) || "")));
}
function doorsOffBathrooms(entry, kindAt) {
  // (``doorsHung``: an export has written its doors and cut the walls for them; they stay.)
  if (!entry.doors?.length || entry.doorsHung || typeof kindAt !== "function") return 0;
  let changed = 0;
  for (const door of [...entry.doors]) {
    bathroomDoorStats.looked += 1;
    if (!doorOpensIntoBathroom(door, kindAt)) continue;
    const a = entry.local[door.edge], b = entry.local[door.edge + 1], length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const centre = (door.t0 + door.t1) / 2 * length, D = DOOR_OFF_BATH;
    const others = entry.doors.filter((d) => d !== door && d.edge === door.edge).map((d) => [(d.t0 + d.t1) / 2 * length, d.width]);
    const garages = typeof garageSpansOnEdge === "function" ? garageSpansOnEdge(entry, door.edge) : [];
    const free = (u) => u >= door.width / 2 + 0.2 && u <= length - door.width / 2 - 0.2
      && others.every(([o, w]) => Math.abs(u - o) >= (w + door.width) / 2 + D.clear_m)
      && garages.every(([g, w]) => Math.abs(u - g) >= w / 2 + door.width / 2 + D.clear_m)
      && kindAt(a[0] + (b[0] - a[0]) * u / length + door.nx * D.in_m, a[1] + (b[1] - a[1]) * u / length + door.nz * D.in_m) !== null
      && !doorOpensIntoBathroom(door, kindAt, u / length);
    // (Clear of its wall's windows too, where there is such a place; else the windows it comes to stand on give way. Left for
    // when its leaf is hung, it was moved a second time after the rooms were furnished, back in front of the bath: five
    // recesses round Clay Street with a tub or a basin in them, 2026-12-30.)
    const street = terrainGroundAt(door.cx - door.nx * 0.6, door.cz - door.nz * 0.6), floor = entryFloorY(entry), pad = typeof WOOD_DOORS === "undefined" ? 0.1 : WOOD_DOORS.clear_m;
    const windows = (typeof knownWindowsOnEdge === "function" ? knownWindowsOnEdge(entry, door.edge) : []).filter((o) => o.v < Math.max(street, floor) + DOOR_HEIGHT_M + pad && o.v + o.h > Math.min(street, floor) + 0.05);
    const under = (u) => windows.filter((o) => u + door.width / 2 + pad > o.u && u - door.width / 2 - pad < o.u + o.w);
    let to = null;
    for (const strict of windows.length ? [true, false] : [false]) for (let s = D.step_m; s <= length && to === null; s += D.step_m) for (const u of [centre + s, centre - s]) if (to === null && free(u) && !(strict && under(u).length)) to = u;
    const moved = to === null ? null : doorOn(entry, door.edge, to / length, door.width, door.source);
    if (moved) {
      if (door.mesh && typeof hideDoor === "function") hideDoor(door);
      Object.assign(door, { t0: moved.t0, t1: moved.t1, cx: moved.cx, cz: moved.cz, nx: moved.nx, nz: moved.nz, stoopPlan: undefined, windowsSettled: true, offBath: true, overWindows: under(to).map((o) => ({ ...o })) });
      bathroomDoorStats.moved += 1; changed += 1;
    } else if (entry.doors.length > 1) {
      if (door.mesh && typeof hideDoor === "function") hideDoor(door);
      entry.doors = entry.doors.filter((d) => d !== door);
      bathroomDoorStats.removed += 1; changed += 1;
    } else bathroomDoorStats.left += 1;
  }
  if (changed) entry.shellNeedsRebuild = true;
  return changed;
}
window.kerbsideBathroomDoors = () => ({ ...bathroomDoorStats });   // (for checks)
//: The way in at each street door left clear of furniture. A stored layout was furnished without
//: knowing where this page cuts the door, or how far in from the wall its recess sets it: at 2031
//: Chestnut a sofa stood right across the recess, and the walker was stopped at the pavement by
//: something behind the wall (docs/153). ``house`` as it is to be drawn, less what stands in the
//: recess or in the first stride past the leaf, and less what stands on those things or hangs there.
//: What lies flat past the leaf (a mat, a rug) stays. ``origin``: the layout's own, page metres.
const WAY_IN = { stride_m: 1.5, side_m: 0.08, recess_m: 0.9, flat_m: 0.06 };
const wayInStats = { houses: 0, cleared: 0, roles: {} };
function clearTheWayIn(entry, house, origin) {
  const floor = house?.storeys?.[0];
  if (!floor?.objects?.length || !entry.doors?.length) return house;
  const gone = new Set();
  for (const d of entry.doors) {
    const plan = d.stoopPlan, deep = plan ? plan.depth || 0 : entry.way._hasDesignedFront ? 0 : WAY_IN.recess_m, wide = Math.max(d.width, plan?.width || 0) / 2;
    for (const o of floor.objects) {
      const ring = o.footprint?.coordinates?.[0];
      if (!ring || o.support?.kind === "ceiling" || gone.has(o.id)) continue;
      let a0 = Infinity, a1 = -Infinity, i0 = Infinity, i1 = -Infinity;
      for (const [x, y] of ring) {
        const dx = origin[0] + x - d.cx, dz = -origin[1] - y - d.cz, a = dx * d.ux + dz * d.uz, i = dx * d.nx + dz * d.nz;
        a0 = Math.min(a0, a); a1 = Math.max(a1, a); i0 = Math.min(i0, i); i1 = Math.max(i1, i);
      }
      const across = (half) => a0 < half && a1 > -half, flat = (o.size_m?.[1] ?? 1) < WAY_IN.flat_m;
      if ((i0 < deep && i1 > -0.3 && across(wide)) || (!flat && i0 < deep + WAY_IN.stride_m && i1 > deep - 0.05 && across(d.width / 2 + WAY_IN.side_m))) gone.add(o.id);
    }
  }
  if (!gone.size) return house;
  // (And what was on them, and on that.)
  for (let more = true; more;) { more = false; for (const o of floor.objects) if (!gone.has(o.id) && gone.has(o.support?.id)) { gone.add(o.id); more = true; } }
  wayInStats.houses += 1; wayInStats.cleared += gone.size;
  for (const o of floor.objects) if (gone.has(o.id)) wayInStats.roles[o.role] = (wayInStats.roles[o.role] || 0) + 1;
  return { ...house, storeys: [{ ...floor, objects: floor.objects.filter((o) => !gone.has(o.id)) }, ...house.storeys.slice(1)] };
}
window.kerbsideWayIn = () => structuredClone(wayInStats);   // (for checks)
function interiorStatus(id) {
  const e=footprintById.get(String(id));
  if(!e)return null;
  const h=e.interior?.house;
  return {id:String(id),kind:e.generatedInteriorRef?.kind || (commercialInterior(e) ? "commercial_unresolved" : "house"),
    plan:e.interior?.plan || null,pending:Boolean(e.generatedInteriorPending),failed:Boolean(e.generatedInteriorFailed),
    floorY:e.floorY,roomsLowered:Boolean(e.roomsLowered),
    source:e.generatedInteriorRef?.file || null,confidence:h?.confidence,measured:h?.measured,
    rooms:h?.storeys.flatMap(f=>f.rooms.map(r=>r.kind)) || [],
    objects:h?.storeys.reduce((n,f)=>n+f.objects.length,0) || 0};
}
//: The kinds of generated layout fitted to one listed shop (the site's restaurant, grocery and
//: specialty engines), as against a home. A site store layout from before kinds were recorded
//: is known by its folder.
const SHOP_LAYOUT_KINDS = new Set(["restaurant", "store", "specialty"]);
function shopLayout(ref) {
  return SHOP_LAYOUT_KINDS.has(ref?.kind) || /(^|\/)inferred-stores\//.test(String(ref?.file || ""));
}
// A shop's layout belongs to its own building only: the one listed tenant, by name, in the
// very footprint the layout was fitted to.
function shopLayoutFits(entry, ref) {
  if (!commercialInterior(entry) || entry.way.shops?.length !== 1) return false;
  if (ref.name && entry.way.shops[0].n !== ref.name) return false;
  return !ref.footprint || JSON.stringify(ref.footprint) === JSON.stringify(entry.way.points);
}
function requestGeneratedInteriors() {
  if (HEADSET || new URLSearchParams(location.search).get("inferredInteriors") === "0") return;
  const base = new URL("../inferred-interiors/", interiorAssetBase());
  Promise.all(["map-overlay.json","../inferred-restaurants/map-overlay.json"].map(file =>
    fetch(new URL(file,base),{cache:"no-cache"}).then(r=>r.ok?r.json():null).catch(()=>null))).then(layers => {
    for (const data of layers) for (const [id, ref] of Object.entries(data?.buildings || {})) {
      const entry = footprintById.get(id);
      if (entry && !entry.way.parkFacility && !entry.way._structure) {
        // A ground-floor restaurant or shop is not a family house, even if a generic fitted
        // plan exists for its building. Multi-tenant buildings need tenant boundaries first.
        if (commercialInterior(entry) !== shopLayout(ref)) continue;
        if (shopLayout(ref) && !shopLayoutFits(entry, ref)) continue;
        entry.generatedInteriorRef = {...ref, base};
        if (entry.interior) removeInterior(entry);
      }
    }
  }).catch(error => console.warn("kerbside: generated pilot unavailable", error))
    .finally(() => requestStoreInteriors(base));
}
//: The engine's houses beyond the site's own (scripts/run_interior_engine.py --homes --store):
//: each a gzipped file in the public store, listed by the overlay tile of its 0.02 degree square
//: (interiors/overlay/<tile>.json, named in its index.json). Only this store's own files are read.
const STORE_HOUSE_FILE = /^interiors\/(v[0-9]+\/)?(houses|shops)\/[a-z0-9-]+\/osm-[0-9]+\.json$/;
const STORE_TILE_KEY = /^-?[0-9]{1,5}_-?[0-9]{1,5}$/;
//: The store's interiors, newest run first: a rerun goes under a versioned prefix that only this
//: page reads (interiors/v2: every Marina home and shop fitted again to today's exteriors,
//: docs/84-buildings.md); what it did not reach is read from the first run (interiors/). A
//: building the rerun tried and did not accept is ``retired`` in its tile: left unfurnished
//: rather than given the older layout, fitted to a front it no longer has. interiors/v3: rooms
//: dressed from the shared library (docs/90-dressed-interiors-and-physics.md), block by block.
//: interiors/v4: rooms laid out in arrangements of their kind (docs/166): the city mode's homes.
const STORE_INTERIOR_RUNS = ["interiors/v4", "interiors/v3", "interiors/v2", "interiors"];
function storeInteriorBase() {
  // The site's own /store path: every deployment rewrites it to the store, so it is read from
  // this page's origin (the store's CORS lets only the site itself read the store directly).
  return ASSET_MAP?.base ? new URL(`${ASSET_MAP.base.replace(/\/+$/, "")}/`, location.href) : null;
}
function requestStoreInteriors(base) {
  const store = storeInteriorBase();
  if (!store) return;
  const json = (key) => fetch(new URL(key, store), { cache: "no-cache" }).then(r => r.ok ? r.json() : null).catch(() => null);
  Promise.all(STORE_INTERIOR_RUNS.map(run => json(`${run}/overlay/index.json`))).then(indexes => {
    // The squares this page's own buildings stand in, of those each run has houses for.
    const runs = STORE_INTERIOR_RUNS.map((run, i) => ({ run, index: indexes[i] })).filter(({ index }) => Number(index?.tile_deg) > 0);
    return Promise.all(runs.map(({ run, index }) => {
      const deg = Number(index.tile_deg), listed = new Set(Object.keys(index.tiles || {}).filter(k => STORE_TILE_KEY.test(k)));
      const wanted = new Set();
      for (const entry of footprintById.values()) {
        const c = entry.way.centroid || entry.way.points?.[0];
        const key = c && `${Math.floor(c[0] / deg)}_${Math.floor(c[1] / deg)}`;
        if (key && listed.has(key)) wanted.add(key);
      }
      return Promise.all([...wanted].map(key => json(`${run}/overlay/${key}.json`)));
    })).then(byRun => {
      // Newest first: a building the newer run has (or retired) is not taken from an older one.
      const settled = new Set();
      for (const tiles of byRun) {
        const here = new Set();
        for (const tile of tiles) {
          for (const id of tile?.retired || []) here.add(String(id));
          for (const [id, ref] of Object.entries(tile?.buildings || {})) {
            if (settled.has(id) || !STORE_HOUSE_FILE.test(String(ref?.file))) continue;
            here.add(id);
            const entry = footprintById.get(id);
            if (!entry || entry.way.parkFacility || entry.way._structure) continue;
            const shop = /^interiors\/(v[0-9]+\/)?shops\//.test(String(ref.file));
            if (shop && !shopLayoutFits(entry, ref)) continue;
            // The site's own accepted interior, where it has one, stays; but a shop fitted by the
            // current engines replaces the site's older layout for the same shop, and a home whose
            // rooms were laid out again (docs/166) its older one: that is the same home, refurnished.
            const again = /^interiors\/v4\/houses\//.test(String(ref.file));
            if (entry.generatedInteriorRef && !again && !(shop && shopLayout(entry.generatedInteriorRef))) continue;
            entry.generatedInteriorRef = {...ref, base, fileBase: store};
            if (entry.interior) removeInterior(entry);
          }
        }
        for (const id of here) settled.add(id);
      }
    });
  }).catch(error => console.warn("kerbside: store interiors unavailable", error));
}
// User designs stay in the city's saved world; its source footprint and facade remain authoritative.
let homeEditorBridge = null, homeEditorBridgePromise = null, homeEditorAccess = { homes: [], designs: [] }, homeEditorHost=null, homePropertyMenu=null, homeEditorWasPaused=false;
function emptyMarinaLegacy(entry) {
  const city=Boolean(ATTACH?.marinaCity||(!ATTACH&&typeof cityGame==="function"&&cityGame()));
  const p=entry.way.centroid||entry.way.points?.[0];
  // (The Marina's homes only: its every home was fitted a dressed room (docs/111), and one that
  // failed is left empty for its owner. Cow Hollow, Pacific Heights and Russian Hill keep the
  // rooms drawn at load until their own fitting run -- docs/124.)
  // (Module 00's KB_MARINA_BBOX, written out: the reset's tests run this function on its own.)
  return city&&p&&p[0]>=-122.4478&&p[0]<=-122.4310&&p[1]>=37.7983&&p[1]<=37.8082&&!commercialInterior(entry)&&!(entry.generatedInteriorRef&&!entry.generatedInteriorFailed)&&!homeEditorAccess.designs.some(d=>d.target.buildingId===String(entry.way.osm_id));
}
function emptyMarinaSource(entry) {
  return emptyMarinaLegacy(entry)||homeEditorAccess.designs.some(d=>d.target.buildingId===String(entry.way.osm_id)&&d.house?.provenance?.empty_marina_legacy);
}
async function emptyMarinaBaseline(entry) {
  const deadline=Date.now()+15000;while(!(INTERIORS_SETTLED&&HOME_OPENINGS_SETTLED)&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,25));
  if(!(INTERIORS_SETTLED&&HOME_OPENINGS_SETTLED))throw Error("This home's source openings are still loading. Try again shortly.");
  if(!entry.homeShell)buildHomeShell(entry);
  if(entry.editorBaseline?.provenance?.empty_marina_legacy)return structuredClone(entry.editorBaseline);
  const floorY=entryFloorY(entry),spec=HOME_RENDER.get(String(entry.way.osm_id)),height=spec?spec.base+spec.height-floorY:Number(entry.way.height_m)||3.2,count=homeStoreyCount(entry,height),proposed=homeStoreyHeight(entry,height),step=height-proposed*(count-1)>=2?proposed:height/count;
  const origin=entry.fit?xy(entry.fit[4],entry.fit[5]):[(entry.minX+entry.maxX)/2,-(entry.minZ+entry.maxZ)/2];entry.editorOrigin=origin;
  const windows=(entry.homeShell?.group.userData.windows||[]).map(w=>({edge:w.edge,u:w.u,v:w.v-floorY,w:w.w,h:w.h})).filter(w=>Number.isInteger(w.edge)&&[w.u,w.v,w.w,w.h].every(Number.isFinite));
  const openings=(entry.doors||[]).filter(d=>[d.cx,d.cz,d.ux,d.uz,d.width].every(Number.isFinite)).map(d=>({segment:[[d.cx-d.ux*d.width/2,d.cz-d.uz*d.width/2],[d.cx+d.ux*d.width/2,d.cz+d.uz*d.width/2]],entrance:true,rooms:[0,'outside'],type:'entrance',leaf_count:0}));
  if(!openings.length)throw Error("This home's source entrance must load before its empty shell can be edited.");
  const snapshot={id:String(entry.way.osm_id),origin,floorY,footprint:entry.local.map(p=>[...p]),windows,levels:Array.from({length:count},(_,level)=>({level,elevation:level*step,height:level===count-1?height-level*step:step,rooms:[],segments:[],objects:[],openings:level===0?openings:[]})),metadata:{source:'marina_legacy_reset',ownership_scope:count>1?'unknown_multi_unit':'single_fitted_plan'}};
  const {emptyMarinaHouse}=await import(new URL('../interior-lab/empty-shell.mjs',interiorAssetBase()).href);
  // (Worked out when the page has a moment, not in the frame that happened to ask.)
  await new Promise(resolve=>(globalThis.requestIdleCallback?globalThis.requestIdleCallback(resolve,{timeout:500}):setTimeout(resolve,0)));
  const house=emptyMarinaHouse(snapshot);entry.emptyMarinaShell=true;entry.editorBaseline=structuredClone(house);return house;
}
//: Whether a stored layout stands in this building's shell as drawn today: every corner of its
//: ground-floor footprint inside the footprint (or within ``slack`` m of its walls), and every
//: corner of the footprint within ``slack`` of the layout's. A layout fitted to an older outline,
//: or placed from another origin, is refused (the fitted plan is drawn instead) rather than drawn
//: through its walls.
function interiorFitsShell(entry, house, origin, slack = 0.35) {
  const ring = house?.storeys?.[0]?.footprint?.coordinates?.[0];
  if (!ring?.length || !entry?.local?.length) return false;
  const [east, north] = origin, pts = ring.map(([x, y]) => [east + x, -north - y]);
  const near = (x, z, poly) => {
    let best = Infinity;
    for (let i = 0; i + 1 < poly.length; i += 1) {
      const [ax, az] = poly[i], [bx, bz] = poly[i + 1], ex = bx - ax, ez = bz - az, L2 = ex * ex + ez * ez || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2));
      best = Math.min(best, Math.hypot(x - ax - ex * t, z - az - ez * t));
    }
    return best;
  };
  const shell = entry.local, closed = (p) => (p[0][0] === p.at(-1)[0] && p[0][1] === p.at(-1)[1] ? p : [...p, p[0]]);
  const outer = closed(shell), inner = closed(pts);
  if (!pts.every(([x, z]) => insideFootprint(entry, x, z) || near(x, z, outer) <= slack)) return false;
  return outer.every(([x, z]) => near(x, z, inner) <= slack);
}
function interiorGuest(buildingId) {
  const g=typeof activeGuest!=="undefined"?activeGuest:null;
  return g?.ready&&g.api.hasInteriorBuilding?.(String(buildingId))?g:null;
}
function invalidateLocalInterior(id) {
  const entry=footprintById.get(String(id));if(!entry)return;
  entry.emptyMarinaShell=emptyMarinaSource(entry);
  const had=Boolean(entry.interior);entry.customInteriorEnabled=homeEditorAccess.designs.some(d=>d.target.buildingId===String(id));entry.customInteriorFailed=false;
  if(had)removeInterior(entry);
  if(had||entry.customInteriorEnabled)buildInterior(entry);
  requestFrame();
}
function syncGuestInteriorAccess(access) {
  const previous=homeEditorAccess;homeEditorAccess=access;
  const signature=(data,id)=>JSON.stringify((data.designs||[]).filter(d=>d.target.buildingId===id).map(d=>[d.target.homeId,d.revision]));
  for(const id of new Set([...(previous.designs||[]),...(access.designs||[])].map(d=>d.target.buildingId)))if(signature(previous,id)!==signature(access,id))invalidateLocalInterior(id);
}
async function interiorEditorReady(buildingId) {
  const g=interiorGuest(buildingId);if(g)return g.api.interiorEditorReady(String(buildingId));
  const entry=footprintById.get(String(buildingId)),deadline=Date.now()+15000;
  if(!entry)throw Error("Your property's region is no longer loaded. Reopen the editor after visiting it.");
  while(entry.generatedInteriorPending&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,30));
  if(entry.generatedInteriorPending)throw Error("Your design is saved, but its render is still rebuilding. Try again before returning.");
  if(entry.customInteriorFailed)throw Error("Your design was saved, but the world could not rebuild it. Retry saving before returning.");
}
async function editorBaseline(buildingId) {
  const g=interiorGuest(buildingId);if(g)return g.api.interiorEditorBaseline(String(buildingId),homeEditorAccess);
  const entry = footprintById.get(String(buildingId));
  if (!entry) throw new Error("This building is not loaded yet. Visit your property, then open the editor.");
  if(emptyMarinaSource(entry))return emptyMarinaBaseline(entry);
  if(entry.editorBaseline?.provenance?.empty_marina_legacy)entry.editorBaseline=null;
  if (entry.editorBaseline) return structuredClone(entry.editorBaseline);
  let house;
  if (entry.generatedInteriorRef) {
    const ref = entry.generatedInteriorRef;
    const [adapter, response] = await Promise.all([import(new URL("kerbside-adapter.mjs", ref.base).href), fetch(new URL(ref.file, ref.fileBase || ref.base))]);
    if (!response.ok) throw new Error("The source layout could not be loaded.");
    house = adapter.prepareGeneratedHouse(await response.json());
  } else if(commercialInterior(entry)) {
    if(entry.way.shops?.length>1)throw new Error("This building needs a verified tenant boundary before one business can be edited.");
    const info=homeEditorAccess.homes.find(h=>h.buildingId===String(buildingId)&&h.propertyKind==='business');
    if(!info)throw new Error("Open the editor from a business you own.");
    const origin=[(entry.minX+entry.maxX)/2,-(entry.minZ+entry.maxZ)/2];entry.editorOrigin=origin;
    const local=p=>[p[0]-origin[0],-p[1]-origin[1]], ring=entry.local.map(local);if(ring[0][0]!==ring.at(-1)[0]||ring[0][1]!==ring.at(-1)[1])ring.push([...ring[0]]);
    const entrances=(entry.doors||[]).filter(d=>[d.cx,d.cz,d.ux,d.uz,d.width].every(Number.isFinite)).map(d=>({segment:{type:'LineString',coordinates:[local([d.cx-d.ux*d.width/2,d.cz-d.uz*d.width/2]),local([d.cx+d.ux*d.width/2,d.cz+d.uz*d.width/2])]},width_m:d.width,leaf_count:1,type:'single_door'}));
    if(!entrances.length)throw new Error("Visit this business entrance first so its actual door can be included.");
    const [{businessStarter},assetCatalog]=await Promise.all([import(new URL("../interior-lab/business-starter.mjs",interiorAssetBase()).href),fetch(new URL("manifest.json",interiorAssetBase())).then(r=>r.ok?r.json():{assets:[]}).catch(()=>({assets:[]}))]);
    const exterior=storeExteriorFor(entry.way),band=Math.max(0,...(exterior?.facades||[]).map(f=>f.band_height_m||0));
    const height=Number(entry.way.storey_m)||Number(entry.fit?.[10])||Math.min(Number(entry.way.height_m)||3.2,band||3.2);
    const windows=(entry.homeShell?.group.userData.windows||[]).map(w=>({edge:w.edge,u:w.u,v:w.v-entryFloorY(entry),w:w.w,h:w.h})).filter(w=>Number.isInteger(w.edge)&&[w.u,w.v,w.w,w.h].every(Number.isFinite)&&w.v>=0&&w.v<height);
    if(exterior?.origin_lon_lat){const {windowsFromStorefront}=await import(new URL("../interior-lab/source-windows.mjs",interiorAssetBase()).href);windows.push(...windowsFromStorefront(exterior,{planOrigin:xy(...exterior.origin_lon_lat),origin,footprint:{type:"Polygon",coordinates:[ring]},baseElevation:(Number(entry.way._hillLiftM)||groundBaseFor(entry.way.points))-entryFloorY(entry),height}));}
    const service=/^(fast_food|restaurant|american|diner|mexican|japanese|chinese|thai|vietnamese|indian|korean|italian|mediterranean|seafood|pizza|ice_cream|deli|cafe|bakery)$/.test(info.businessKind) ? await restaurantServiceFor(entry,info.businessKind) : null;
    house=businessStarter({service,id:String(buildingId),kind:info.businessKind,footprint:{type:'Polygon',coordinates:[ring]},height,entrances,windows,name:info.label,assets:assetCatalog.assets||[]});
  } else {
    entry.capturingEditorBaseline = true;
    try {
      if (!entry.interior) buildInterior(entry);
      const snapshot = fittedInteriorSnapshot(entry);
      const adapter = await import(new URL("../interior-lab/fitted-house.mjs", interiorAssetBase()).href);
      house = adapter.fittedHouseForEditing(snapshot);
    } finally { entry.capturingEditorBaseline = false; }
  }
  entry.editorBaseline = structuredClone(house);
  return house;
}
function ensureHomeEditorBridge() {
  if (!homeEditorBridgePromise) homeEditorBridgePromise = Promise.all([import(new URL("../interior-lab/world-bridge.mjs", interiorAssetBase()).href),import(new URL("../interior-lab/in-game.mjs",interiorAssetBase()).href)]).then(([{HomeInteriorBridge},{GameInteriorHost,propertyMenu}]) => {
    homePropertyMenu=propertyMenu;homeEditorHost=new GameInteriorHost({pause:()=>{homeEditorWasPaused=worldPaused;worldPaused=true;held.clear();document.exitPointerLock?.();},resume:saved=>{worldPaused=homeEditorWasPaused;held.clear();canvas.focus();requestFrame();if(saved)livingCity?.notify?.("Interior saved. Walk inside to see your changes.");},ready:()=>interiorEditorReady(homeEditorHost.buildingId)});
    homeEditorBridge = new HomeInteriorBridge({
      loadBaseline: editorBaseline,
      onApply: args => args.design?.target.propertyKind==='business'?livingCity?.applyBusinessInterior({business:args.home,baseline:args.baseline,design:args.design}):livingCity?.applyHomeInterior(args),
      report: message => { console.warn("kerbside: interior edit", message); livingCity?.notify?.(message); },
      openEditor: handoff => {
        if(!handoff)return homeEditorHost.reserve();
        const url=new URL("../interior-lab/",interiorAssetBase());url.searchParams.set("edit",handoff.token);homeEditorHost.buildingId=handoff.target.buildingId;homeEditorHost.open(handoff,url.href);
      },
      invalidate: id => {
        const g=interiorGuest(id);if(g){g.api.interiorEditorAccess(homeEditorBridge.access);return;}
        invalidateLocalInterior(id);
      }
    });
    homeEditorBridge.setAccess(homeEditorAccess);
    return homeEditorBridge;
  });
  return homeEditorBridgePromise;
}
function setHomeInteriorAccess(access) {
  homeEditorAccess = access;
  if(typeof activeGuest!=="undefined"&&activeGuest?.ready)activeGuest.api.interiorEditorAccess?.(access);
  if (homeEditorBridge) homeEditorBridge.setAccess(access);
  else ensureHomeEditorBridge().catch(error => console.warn("kerbside: interior editor unavailable", error));
}
function ownedInteriorContext(event){
  const feature=pickedFeature(event.clientX,event.clientY);if(feature?.kind!=="building")return false;
  const id=String(feature.osm_id),targets=homeEditorAccess.homes.filter(h=>h.buildingId===id);if(!targets.length)return false;
  event.preventDefault();event.stopImmediatePropagation();
  const entry=footprintById.get(id),x=avatar.position.x,z=avatar.position.z,g=interiorGuest(id),distance=g?g.api.interiorEditorDistance(id,...hostToGuest(g,x,z)):entry?Math.hypot(Math.max(entry.minX-x,0,x-entry.maxX),Math.max(entry.minZ-z,0,z-entry.maxZ)):Infinity;
  if(distance>18){livingCity?.notify?.("Walk closer to your property to edit its interior.");return true;}
  ensureHomeEditorBridge().then(()=>homePropertyMenu({targets,x:event.clientX,y:event.clientY,onEdit:home=>openHomeInteriorLab(home).catch(error=>livingCity?.notify?.(error.message))}));return true;
}
async function openHomeInteriorLab(homeId) {
  const bridge = await ensureHomeEditorBridge(); return bridge.open(homeId);
}

//: One load per furniture file for the whole page, shared by every house that has it: the engine
//: clones each model (sharing its geometry and textures) and marks it sharedInteriorAsset so a
//: house taken down leaves it. Loaded afresh per house it was never let go -- a dining room's
//: twelve chairs were twelve copies of three 1k textures, and a walk past a row of restaurants
//: piled up 1,900 textures (4 GB) nothing drew any more: the lag that grew on a long walk (12-09).
//: And the cache is swept (sweepGeneratedInteriorAssets, after a house is taken down): a file no
//: built house draws any more, not asked for in the last minute, is let go -- its geometry and
//: textures with it -- so walking on into new streets does not keep every chair ever seen.
const INTERIOR_ASSET_IDLE_MS = 60000;
function generatedInteriorAsset(url) {
  const cache = (generatedInteriorAsset.cache ||= new Map());
  let held = cache.get(url);
  if (!held) {
    held = { scene: null, asked: 0 };
    held.promise = Promise.resolve().then(() => meshoptGltfLoader().loadAsync(url)).then((g) => {
      // (The potted plants' file is many models under their names: house-plants.mjs takes one out.)
      const scene = /\/house-plants\//.test(url) ? g.scene : joinedModel(THREE, plainGlass(g.scene));
      scene.traverse((o) => { if (o.isMesh) o.userData.sharedInteriorAsset = true; });
      held.scene = scene;
      return scene;
    }).catch((error) => { cache.delete(url); throw error; });
    cache.set(url, held);
  }
  held.asked = performance.now();
  return held.promise;
}
function sweepGeneratedInteriorAssets() {
  const cache = generatedInteriorAsset.cache;
  if (!cache?.size || typeof interiorGroup === "undefined") return 0;
  const drawn = new Set(), now = performance.now();
  interiorGroup.traverse((o) => { if (o.geometry) drawn.add(o.geometry); });
  let freed = 0;
  for (const [url, held] of cache) {
    if (!held.scene || now - held.asked < INTERIOR_ASSET_IDLE_MS) continue;
    let used = false;
    held.scene.traverse((o) => { if (!used && o.geometry && drawn.has(o.geometry)) used = true; });
    if (used) continue;
    held.scene.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry?.dispose();
      for (const m of [].concat(o.material || [])) {
        if (!m || m === modelGlass) continue;
        for (const k in m) if (m[k]?.isTexture && !m[k].userData?.shared) m[k].dispose();
        m.dispose();
      }
    });
    cache.delete(url); freed += 1;
  }
  return freed;
}
//: From a house's own floor to the top of the walls it is drawn with (m).
function roomUnderRoof(entry, floorY) {
  const spec = HOME_RENDER.get(String(entry.way.osm_id));
  return spec ? spec.base + spec.height - floorY : null;
}
function requestGeneratedInterior(entry) {
  if (entry.generatedInteriorPending) return;
  entry.generatedInteriorPending = true;
  entry.emptyMarinaShell=emptyMarinaSource(entry);
  if(!entry.emptyMarinaShell&&entry.editorBaseline?.provenance?.empty_marina_legacy)entry.editorBaseline=null;
  const hasSource=entry.generatedInteriorRef&&!entry.emptyMarinaShell;
  const ref = (hasSource?entry.generatedInteriorRef:null) || { base: new URL("../inferred-interiors/", interiorAssetBase()), origin_lon_lat: entry.fit?.slice(4, 6)||[0,0], kind: "house" };
  if (!generatedInteriorModules) generatedInteriorModules = Promise.all([
    import(new URL("renderer.mjs", ref.base).href),
    import(new URL("kerbside-adapter.mjs", ref.base).href)
  ]);
  Promise.all([generatedInteriorModules,
    hasSource ? generatedInteriorSource(ref).then((source) => structuredClone(source)) : editorBaseline(String(entry.way.osm_id))
  ]).then(async ([[rendererModule, adapter], source]) => {
    if (hasSource && (!source.validation?.passed || source.grade !== "inferred")) throw new Error("invalid generated hypothesis");
    const baseline = entry.editorBaseline || adapter.prepareGeneratedHouse(source);
    entry.editorBaseline = structuredClone(baseline);
    let house=homeEditorBridge?homeEditorBridge.designFor(String(entry.way.osm_id),baseline):baseline;
    if(!homeEditorBridge){const designs=homeEditorAccess.designs.filter(d=>d.target.buildingId===String(entry.way.osm_id)&&d.target.worldKey===homeEditorAccess.worldKey&&d.target.account===homeEditorAccess.account);if(designs.length){const {composeDesigns}=await import(new URL("../interior-lab/world-bridge.mjs",interiorAssetBase()).href);house=composeDesigns(baseline,designs);}}
    const customized = house !== baseline;

    if (entry.interior) removeInterior(entry);
    const [lon, lat] = ref.origin_lon_lat;
    const floorY = entryFloorY(entry);
    // A stored layout is in metres from its own origin (the ref's); the editor's origin (a fit's
    // centre, set when an empty shell was offered before the store's layout arrived) is for the
    // editor's baselines only. Taken for a stored layout it moved the whole interior by the
    // difference -- out through its walls, on to the pavement (docs/84-buildings.md).
    const origin=hasSource?xy(lon, lat):(entry.editorOrigin||xy(lon, lat));
    if(hasSource&&!interiorFitsShell(entry,house,origin))throw new Error("stored layout is not this building's shell");
    if(house.envelope?.windows_customized){
      const {mountWindowShell}=await import(new URL("../interior-lab/window-shell.mjs",interiorAssetBase()).href);
      entry.customWindowShell?.restore();
      entry.customWindowShell=mountWindowShell(THREE,{house,baseline,origin,floorY,root,ranges:BUILDING_VISUAL_RANGES.get(String(entry.way.osm_id))||[],extras:[entry.homeShell?.group,storeExteriorDrawn.get(entry.way)]});
    }
    const foodService=house.schema==="kerbside.inferred_restaurant/1" || house.storeys.some(f=>f.rooms.some(r=>r.kind==="professional_kitchen"))
      ? await restaurantServiceFor(entry,house.kind) : null;
    // No street door into a bathroom: the rooms are the stored house's, in its own metres.
    {
      const rooms = (house.storeys?.[0]?.rooms || []).map((r) => ({ kind: r.kind, ring: r.polygon?.coordinates?.[0] || [] }));
      doorsOffBathrooms(entry, (x, z) => { const lx = x - origin[0], ly = -z - origin[1]; return (rooms.find((r) => pointInRing(lx, ly, r.ring)) || {}).kind || null; });
    }
    // (Then, with the doors where they stay, the way in at each. A room someone furnished is theirs.)
    if (!customized) house = clearTheWayIn(entry, house, origin);
    const interior = adapter.mountGeneratedInterior(THREE, house, entry, {
      foodService,
      origin, floorY, room_m: roomUnderRoof(entry, floorY), exteriorColor:drawnWallColour(entry.way), assetBase: interiorAssetBase(),
      loadAsset: generatedInteriorAsset,
      feetY: walkerFeetY, pointInRing, kind: ref.kind, customized, liningGlass: entry.homeShell ? null : liningGlass(entry)
    }, rendererModule.buildInferredHouse);
    // The engine draws no outside walls here (exterior: false): the house's shell is them. A
    // building with no shell -- every restaurant, and a house the shells do not reach -- has
    // only the city's facade, which is not drawn from inside, so its rooms stand in the same
    // lining as a fitted plan's, up to the top of its top storey (outsideWallLining).
    if (!entry.homeShell && !house.envelope?.windows_customized) {
      const holder = new THREE.Group();
      holder.name = `interior:${entry.way.osm_id}`;
      const top = Math.max(...house.storeys.map((f) => (f.elevation_m || 0) + (f.height_m || 0)));
      outsideWallLining(entry, holder, floorY, Math.max(2.4, top), house.style?.walls?.[0] || null);
      holder.add(interior.group);
      interior.group = holder;
    }
    entry.interior = interior;
    kbRoomsBackdrop(entry);
    clearRoomsOfGarages(entry, interior.group);
    interiorGroup.add(interior.group); standingSurfaces.add(interior.floorSurface); interiorsBuilt.add(entry);
    openFloorsOverEntryStairs(entry, interior.group, floorY);
  }).catch(error => {
    entry.customWindowShell?.restore();entry.customWindowShell=null;
    entry.generatedInteriorFailed = true; entry.customInteriorFailed = true;
    if(entry.emptyMarinaShell)entry.emptyMarinaFailed=true;
    console.warn("kerbside: generated interior rejected; using fitted plan", error);
    buildInterior(entry);
  }).finally(() => {
    // Settled: an interior taken down later (the walker went on, the shell was rebuilt) is
    // requested again when it is next wanted, instead of the house standing empty.
    entry.generatedInteriorPending = false;
  });
}
let interiorsRequested = false;
function requestInteriors() {
  if (interiorsRequested) return;
  interiorsRequested = true;
  fetch(asset("sf-corridor-interiors.json"), { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (!data || !data.buildings) return;
      INTERIORS = data;
      requestGeneratedInteriors();
      for (const [id, record] of Object.entries(data.buildings)) {
        const entry = footprintById.get(id);
        if (!entry || entry.way.parkFacility || entry.way._structure) continue;
        entry.fit = record;
        entry.doors = (record[13] || []).map(([edge, t, width, source]) => doorOn(entry, edge, t, width, source))
          .filter(Boolean);
        settleDoors(entry);
        doorsToDrawnFront(entry, entry.doors);
      }
      console.info(`kerbside: interiors for ${Object.keys(data.buildings).length} buildings, `
        + `${data.library.length} plans (${JSON.stringify(data.summary.stretch)} stretch)`);
    })
    .catch(() => { /* no interiors for this page: buildings stay solid and closed */ })
    .finally(() => {
      INTERIORS_SETTLED = window.kerbsideDoorsKnown = true;
      try { openFencesAtDoors(); } catch (error) { console.warn("kerbside: fences were left across doors", error); }
    });
}

//: No fence stands across a door's way out. The fences are laid by the lot lines before any house's doors
//: are known, and one ran up a bank straight across a front door on Clay Street (8 of 141 doors in two
//: areas, 2026-12-30). Once both stand, whichever is second, each piece of a fence within
//: DOOR_WAY.out_m before a door, as wide as the door and a shoulder either side, is taken away; a fence
//: that runs along beside the way stays, and what is left standing alone next to the opening, shorter than
//: ``stub_m``, goes with it (three pickets by themselves on the walk, the same street). Asked again it does nothing twice.
const DOOR_WAY = { out_m: 4, from_m: 0.05, beside_m: 0.35, stub_m: 1.3 };
function openFencesAtDoors(doors = null, root = null) {
  const list = doors || (window.kerbsideFencesLaid && window.kerbsideDoorsKnown ? [...new Set(footprintById.values())].flatMap((e) => e.doors || []) : null);
  if (!list) return null;
  const C = 8, grid = new Map(), cell = (x, z) => `${Math.floor(x / C)}:${Math.floor(z / C)}`;
  for (const d of list) for (let i = -1; i <= 1; i += 1) for (let j = -1; j <= 1; j += 1) { const k = `${Math.floor(d.cx / C) + i}:${Math.floor(d.cz / C) + j}`; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(d); }
  // (A door's nx, nz point into the house: the way out is against them.)
  const inWay = (x, z) => (grid.get(cell(x, z)) || []).some((d) => { const ax = x - d.cx, az = z - d.cz, out = -(ax * d.nx + az * d.nz);
    return out > DOOR_WAY.from_m && out < DOOR_WAY.out_m && Math.abs(ax * -d.nz + az * d.nx) < d.width / 2 + DOOR_WAY.beside_m; });
  const stats = { doors: list.length, pieces: 0, posts: 0, stubs: 0 }, M = [], cutAt = new Set(), G = 0.2, spot = (x, z) => `${Math.floor(x / G)}:${Math.floor(z / G)}`;
  (root || groups.ground).traverse((o) => { if (o.isMesh && /^fence:(?!court)/.test(o.userData?.surface || "") && o.geometry?.attributes?.position) M.push(o); });
  // (The nets first: their posts and bars go where the net went, below.)
  const gone = [], bars = M.filter((m) => m.isInstancedMesh && m.userData.net);
  for (const mesh of M) {
    if (bars.includes(mesh)) continue;
    mesh.updateMatrixWorld?.();
    const e = mesh.matrixWorld.elements, at = (x, y, z) => [e[0] * x + e[4] * y + e[8] * z + e[12], e[2] * x + e[6] * y + e[10] * z + e[14]];
    if (mesh.isInstancedMesh) {
      const m = mesh.instanceMatrix.array; let n = 0;
      for (let i = 0; i < mesh.count; i += 1) if ((m[i * 16] || m[i * 16 + 5]) && inWay(...at(m[i * 16 + 12], m[i * 16 + 13], m[i * 16 + 14]))) { for (let k = 0; k < 12; k += 1) m[i * 16 + k] = 0; n += 1; }
      if (n) { stats.posts += n; mesh.instanceMatrix.needsUpdate = true; }
      continue;
    }
    const index = mesh.geometry.getIndex(), P = mesh.geometry.attributes.position; if (!index) continue;
    const kept = [], V = [0, 1, 2];
    for (let t = 0; t < index.count; t += 3) {
      const q = V.map((k) => { const i = index.getX(t + k); return at(P.getX(i), P.getY(i), P.getZ(i)); });
      let hit = false;
      for (let k = 0; k < 3 && !hit; k += 1) for (let s = 0; s <= 4 && !hit; s += 1) { const [a, b] = [q[k], q[(k + 1) % 3]]; hit = inWay(a[0] + (b[0] - a[0]) * s / 4, a[1] + (b[1] - a[1]) * s / 4); }
      if (hit) { stats.pieces += 1; for (const [x, z] of q) cutAt.add(spot(x, z)); if (mesh.material?.userData?.wire) gone.push(q); } else kept.push(index.getX(t), index.getX(t + 1), index.getX(t + 2));
    }
    if (kept.length < index.count) mesh.geometry.setIndex(kept);
  }
  if (cutAt.size) stats.stubs = takeFenceStubs(M.filter((m) => !m.isInstancedMesh), cutAt, G, gone);
  if (gone.length && bars.length) stats.bars = cutNetBars(bars, gone);
  if ((stats.pieces || stats.posts) && typeof requestFrame === "function") requestFrame();
  return window.kerbsideFencesAtDoors = stats;
}
//: A net's bars and posts where its net was taken away (``gone``: the triangles, as [x, z] thrice): a post in the hole
//: goes, a bar is cut back to the net's new end, and a post stands at each side of the hole (docs/202).
function cutNetBars(bars, gone) {
  const segs = new Map(), id = (p) => `${p[0].toFixed(2)}:${p[1].toFixed(2)}`;
  for (const q of gone) for (const [i, j] of [[0, 1], [1, 2]]) { const a = q[i], b = q[j]; if (Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.02) segs.set([id(a), id(b)].sort().join("|"), [a, b]); }
  const ends = new Map();
  for (const [a, b] of segs.values()) for (const p of [a, b]) { const e = ends.get(id(p)) || { p, n: 0 }; e.n += 1; ends.set(id(p), e); }
  const cells = new Map(), C = 2, cell = (x, z) => `${Math.floor(x / C)}:${Math.floor(z / C)}`;
  for (const s of segs.values()) for (let k = 0; k <= 4; k += 1) { const c = cell(s[0][0] + (s[1][0] - s[0][0]) * k / 4, s[0][1] + (s[1][1] - s[0][1]) * k / 4); if (!cells.has(c)) cells.set(c, new Set()); cells.get(c).add(s); }
  const inHole = (x, z, edge = 0) => {
    for (let i = -1; i <= 1; i += 1) for (let j = -1; j <= 1; j += 1) for (const [a, b] of cells.get(`${Math.floor(x / C) + i}:${Math.floor(z / C) + j}`) || []) {
      const vx = b[0] - a[0], vz = b[1] - a[1], L = Math.hypot(vx, vz), t = ((x - a[0]) * vx + (z - a[1]) * vz) / L;
      if (t >= -1e-3 && t <= L + 1e-3 && Math.abs((x - a[0]) * vz - (z - a[1]) * vx) / L < 0.05 && !(edge && [a, b].some((p) => ends.get(id(p)).n === 1 && Math.hypot(p[0] - x, p[1] - z) < edge))) return true;
    }
    return false;
  };
  const stats = { posts: 0, cut: 0, added: 0 }, P = new THREE.Vector3(), Q = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), dummy = new THREE.Object3D(), rests = [], tops = [];
  for (const mesh of bars) {
    const m = mesh.instanceMatrix.array, rail = /_rail/.test(mesh.userData.surface); let touched = false;
    for (let i = 0; i < mesh.count; i += 1) {
      const o = i * 16; if (!m[o + 5] && !m[o + 4] && !m[o + 6]) continue;
      const v = [m[o + 4], m[o + 5], m[o + 6]], c = [m[o + 12], m[o + 13], m[o + 14]];
      if (!rail) { if (inHole(c[0], c[2], 0.06)) { for (let k = 0; k < 12; k += 1) m[o + k] = 0; stats.posts += 1; touched = true; } else if (ends.has(id([c[0], c[2]]))) ends.get(id([c[0], c[2]])).post = true; continue; }
      const at = (t) => [c[0] + v[0] * t, c[1] + v[1] * t, c[2] + v[2] * t], len = Math.hypot(...v), n = Math.max(2, Math.ceil(len / 0.05)), keep = []; let from = null, hole = false;
      for (let k = 0; k < n; k += 1) { const [x, , z] = at((k + 0.5) / n - 0.5), out = inHole(x, z); hole ||= out; if (!out && from === null) from = k; if ((out || k === n - 1) && from !== null) { keep.push([from, out ? k : n]); from = null; } }
      if (!hole) continue;
      touched = true; stats.cut += 1;
      const d = Math.hypot(m[o], m[o + 1], m[o + 2]);
      for (let k = 0; k < 12; k += 1) m[o + k] = 0;
      for (const [a, b] of keep) if (b - a > 1) rests.push({ mesh, p: at(a / n - 0.5), q: at(b / n - 0.5), d });
      if (d > 0.02) for (const t of [-0.5, 0.5]) tops.push(at(t));   // (how high the bar was, for the new posts)
    }
    if (touched) mesh.instanceMatrix.needsUpdate = true;
  }
  const spawn = (shape, material, list, surface, place) => {
    if (!list.length) return;
    const mesh = new THREE.InstancedMesh(shape, material, list.length);
    list.forEach((o, i) => { place(o); dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix); });
    mesh.instanceMatrix.needsUpdate = true; mesh.userData = { surface, liftedOntoGround: true, net: true }; bars[0].parent.add(mesh); stats.added += list.length;
  };
  const byMesh = new Map(); for (const r of rests) { if (!byMesh.has(r.mesh)) byMesh.set(r.mesh, []); byMesh.get(r.mesh).push(r); }
  for (const [mesh, list] of byMesh) spawn(mesh.geometry, mesh.material, list, mesh.userData.surface, ({ p, q, d }) => {
    P.set(...p); Q.set(...q).sub(P); const len = Q.length() || 1; dummy.position.copy(P).addScaledVector(Q, 0.5); dummy.quaternion.setFromUnitVectors(up, Q.divideScalar(len)); dummy.scale.set(d, len, d); });
  const post = bars.find((b) => /_post/.test(b.userData.surface));
  const bare = post ? [...ends.values()].filter((e) => e.n === 1 && !e.post).map((e) => { let best = null; for (const t of tops) { const d = Math.hypot(t[0] - e.p[0], t[2] - e.p[1]); if (!best || d < best.d) best = { d, y: t[1] }; } return best && best.d < 6 ? { x: e.p[0], z: e.p[1], y: best.y } : null; }).filter(Boolean) : [];
  spawn(post?.geometry, post?.material, bare, post?.userData.surface, ({ x, z, y }) => { const g = groundLiftAt(x, z), h = y + 0.08 - g + 0.3; dummy.position.set(x, g - 0.3 + h / 2, z); dummy.quaternion.identity(); dummy.scale.set(0.06, h, 0.06); });
  return stats;
}
//: The runs of fence beside what was cut (``cutAt``: squares of ``G`` m) that are shorter than DOOR_WAY.stub_m end to
//: end, taken away. Returns how many triangles went.
function takeFenceStubs(meshes, cutAt, G, nets = []) {
  const cells = new Map(), tris = [];
  for (const mesh of meshes) {
    const index = mesh.geometry.getIndex(), P = mesh.geometry.attributes.position, e = mesh.matrixWorld.elements; if (!index) continue;
    for (let t = 0; t < index.count; t += 3) {
      const q = [0, 1, 2].map((k) => { const i = index.getX(t + k), x = P.getX(i), y = P.getY(i), z = P.getZ(i); return [e[0] * x + e[4] * y + e[8] * z + e[12], e[2] * x + e[6] * y + e[10] * z + e[14]]; }), n = tris.length;
      tris.push({ mesh, t, q });
      for (let k = 0; k < 3; k += 1) { const [a, b] = [q[k], q[(k + 1) % 3]], steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (G * 0.8)) || 1;
        for (let s = 0; s <= steps; s += 1) { const c = `${Math.floor((a[0] + (b[0] - a[0]) * s / steps) / G)}:${Math.floor((a[1] + (b[1] - a[1]) * s / steps) / G)}`; if (!cells.has(c)) cells.set(c, new Set()); cells.get(c).add(n); } }
    }
  }
  const round = (c) => { const [i, j] = c.split(":").map(Number), out = []; for (let a = -1; a <= 1; a += 1) for (let b = -1; b <= 1; b += 1) out.push(`${i + a}:${j + b}`); return out; };
  const seen = new Set(), gone = new Map(); let went = 0;
  for (const from of cutAt) for (const c0 of round(from)) {
    if (!cells.has(c0) || seen.has(c0)) continue;
    const list = [c0], mine = new Set(); let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; seen.add(c0);
    while (list.length) {
      const c = list.pop();
      for (const n of cells.get(c)) if (!mine.has(n)) { mine.add(n); for (const [x, z] of tris[n].q) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } }
      for (const d of round(c)) if (cells.has(d) && !seen.has(d)) { seen.add(d); list.push(d); }
    }
    if (Math.hypot(x1 - x0, z1 - z0) >= DOOR_WAY.stub_m) continue;
    for (const n of mine) { const { mesh, t, q } = tris[n]; if (mesh.material?.userData?.wire) nets.push(q); if (!gone.has(mesh)) gone.set(mesh, new Set()); gone.get(mesh).add(t); went += 1; }
  }
  for (const [mesh, out] of gone) { const index = mesh.geometry.getIndex(), kept = []; for (let t = 0; t < index.count; t += 3) if (!out.has(t)) kept.push(index.getX(t), index.getX(t + 1), index.getX(t + 2)); mesh.geometry.setIndex(kept); }
  return went;
}
window.kerbsideOpenFencesAtDoors = () => openFencesAtDoors();   // (again, for an export: a door may have moved as its rooms were fitted)
//: The garages on one footprint edge of an entry, as [centre along the edge, width] in metres.
function garageSpansOnEdge(entry, edge) {
  const a = entry.local[edge], b = entry.local[edge + 1];
  if (!a || !b) return [];
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const ux = (b[0] - a[0]) / length, uz = (b[1] - a[1]) / length;
  const out = [];
  for (const g of entry.way.garages || []) {
    const [gax, gay] = xy(g.a[0], g.a[1]), [gbx, gby] = xy(g.b[0], g.b[1]);
    const gx = gax + (gbx - gax) * g.t, gz = -(gay + (gby - gay) * g.t);
    const off = Math.abs((gx - a[0]) * -uz + (gz - a[1]) * ux);
    const u = (gx - a[0]) * ux + (gz - a[1]) * uz;
    if (off > 1.0 || u < -0.5 || u > length + 0.5) continue;
    out.push([u, g.w || 2.6, g]);
  }
  return out;
}
//: A garage taken down where a door the city mapped or a photograph saw is under it and has no
//: clear wall to move to: the house's entrance is there, so its garage is not. Its kerb cut
//: stays (the pavement is still let down). The door is drawn merged with the city's others, so
//: its quad in the merged mesh is folded to nothing, and it no longer opens (GARAGE_DOORS).
let garageMergedMeshes = null;
function takeDownGarage(entry, g) {
  const way = entry.way, list = way.garages || [];
  const i = list.indexOf(g);
  if (i < 0) return false;
  list.splice(i, 1);
  const [ax, ay] = xy(g.a[0], g.a[1]), [bx, by] = xy(g.b[0], g.b[1]);
  const gx = ax + (bx - ax) * g.t, gz = -(ay + (by - ay) * g.t);
  let door = null;
  for (const d of GARAGE_DOORS.values()) {
    if (d.building !== String(way.osm_id) || Math.hypot(d.x - gx, d.z - gz) > 1.0) continue;
    if (!door || Math.hypot(d.x - gx, d.z - gz) < Math.hypot(door.x - gx, door.z - gz)) door = d;
  }
  if (!door) return true;
  GARAGE_DOORS.delete(door.key);
  if (!garageMergedMeshes || garageMergedMeshes.some((m) => !m.parent)) {
    garageMergedMeshes = [];
    scene.traverse((o) => { if (o.isMesh && o.userData?.surface === "garage" && o.geometry?.attributes?.position) garageMergedMeshes.push(o); });
  }
  const tx = Math.cos(door.yaw), tz = -Math.sin(door.yaw), nx = Math.sin(door.yaw), nz = Math.cos(door.yaw);
  for (const mesh of garageMergedMeshes) {
    const pos = mesh.geometry.attributes.position;
    let first = -1;
    for (let v = 0; v < pos.count; v += 1) {
      const dx = pos.getX(v) - door.x, dz = pos.getZ(v) - door.z;
      if (Math.abs(dx * tx + dz * tz) > door.w / 2 + 0.03 || Math.abs(dx * nx + dz * nz) > 0.06) continue;
      if (first < 0) first = v;
      pos.setXYZ(v, pos.getX(first), pos.getY(first), pos.getZ(first));
    }
    if (first >= 0) pos.needsUpdate = true;
  }
  garageDoorStats.takenDown += 1;
  return true;
}

//: Every house has a usable front door, and no door stands behind a garage door. A garage is
//: drawn only behind its own kerb cut, and the cut is the city's measurement: where a door --
//: inferred, mapped or photographed -- falls under one, the door is moved along its wall to
//: clear wall beside the garage. (A door is set into the wall: there is no hall behind it to
//: break, and the rooms stay as they are.) An inferred door with no clear wall is dropped; a
//: mapped or photographed one with none stays where it was seen, and the garage over it is taken
//: down (takeDownGarage) -- or, where a photograph shows that garage too, the garage stays and
//: the door goes from under it (garageDoorStats.stuck).
//: A house left with no door gets the one its facade shows (_frontDoor).
const garageDoorStats = { moved: 0, measuredMoved: 0, dropped: 0, stuck: 0, takenDown: 0 };
function moveDoorOffGarages(entry, door) {
  const a = entry.local[door.edge], b = entry.local[door.edge + 1];
  if (!a || !b) return door;
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const spans = garageSpansOnEdge(entry, door.edge);
  const centre = (door.t0 + door.t1) / 2 * length;
  const clear = (u) => u >= door.width / 2 + 0.2 && u <= length - door.width / 2 - 0.2
    && spans.every(([g, w]) => Math.abs(u - g) >= w / 2 + door.width / 2 + DOOR_CLEAR_M);
  if (clear(centre)) return door;
  const candidates = [];
  for (const [g, w] of spans) {
    const gap = w / 2 + door.width / 2 + DOOR_CLEAR_M;
    candidates.push(g + gap, g - gap);
  }
  for (let s = 0.25; s <= length; s += 0.25) candidates.push(centre + s, centre - s);
  // The nearest clear place to where it was.
  const u = candidates.filter(clear).sort((p, q) => Math.abs(p - centre) - Math.abs(q - centre))[0];
  if (u === undefined) {
    if (door.source === 2) { garageDoorStats.dropped += 1; return null; }
    // A mapped or photographed door with no clear wall beside the garage: the entrance is real,
    // so the garage over it goes -- unless a photograph shows that garage too (both stay).
    const over = spans.filter(([g, w]) => Math.abs(centre - g) < w / 2 + door.width / 2 + DOOR_CLEAR_M);
    if (over.length && over.every(([, , ref]) => ref && !ref.photo)) {
      for (const [, , ref] of over) takeDownGarage(entry, ref);
      return door;
    }
    // Under a garage the photograph itself shows: the garage is measured and stays, and the door
    // cannot be beside it on this wall -- it goes, and the house's door is found clear of it
    // (its other doors, or the facade's front door, frontDoorSpot).
    garageDoorStats.stuck += 1;
    return null;
  }
  const moved = doorOn(entry, door.edge, u / length, door.width, door.source);
  if (!moved) return door.source === 2 ? null : door;
  if (door.photoEntry) { moved.photoEntry = door.photoEntry; moved.photoTangent = door.photoTangent; }
  garageDoorStats.moved += 1;
  if (door.source !== 2) garageDoorStats.measuredMoved += 1;
  return moved;
}
//: A designed shop front draws its own door, and the way in is there and nowhere else: each door of
//: ``entry`` goes to the nearest door drawn on its own wall (one leaf of it: of a pair, the one on
//: the right going in). Before anything is made from where the door is -- the rooms, the linings,
//: the city's own shop rooms. (Of 60 fronts round Chestnut Street, 2026-12-22, the doorway stood
//: 0.3 to 5 m along the wall from the drawn door at more than 40: you went in through the glass.)
const DRAWN_DOOR_MAX_M = 6, DRAWN_LEAF_MIN_M = 0.7;
function doorsToDrawnFront(entry, doors) {
  const plan = typeof storeExteriorFor === "function" ? storeExteriorFor(entry.way) : null;
  if (!plan?.origin_lon_lat) return;
  const [ox, north] = xy(...plan.origin_lon_lat), leaves = [];
  for (const f of plan.facades || []) {
    const ax = ox + f.a[0], az = -(north + f.a[1]), dx = f.b[0] - f.a[0], dz = -(f.b[1] - f.a[1]), length = Math.hypot(dx, dz);
    if (length < 0.3) continue;
    for (const o of f.openings || []) {
      // (A pair too narrow to go through by one leaf is gone through by both.)
      let n = o.leaf_count || (o.w > 1.6 ? 2 : 1);
      if (n > 1 && o.w / n < DRAWN_LEAF_MIN_M) n = 1;
      const w = o.w / n;
      if (o.component_kind !== "door" || !(w >= DRAWN_LEAF_MIN_M) || o.v > 0.6) continue;
      const at = []; for (let i = 0; i < n; i += 1) { const u = (o.u + w * (i + 0.5)) / length; at.push([ax + dx * u, az + dz * u]); }
      leaves.push({ at, w, taken: false, street: f.role !== "secondary" });
    }
  }
  for (const door of doors) {
    let best = null, near = DRAWN_DOOR_MAX_M;
    for (const drawn of leaves) {
      const [mx, mz] = [0, 1].map((k) => drawn.at.reduce((sum, p) => sum + p[k], 0) / drawn.at.length), along = Math.abs((mx - door.cx) * door.ux + (mz - door.cz) * door.uz);
      if (!drawn.taken && Math.abs((mx - door.cx) * door.nx + (mz - door.cz) * door.nz) < 0.4 && along < near) { near = along; best = drawn; }
    }
    if (!best) continue;
    // (The right of someone going in along (nx, nz): (-nz, nx).)
    const [x, z] = best.at.reduce((p, q) => ((q[0] - p[0]) * -door.nz + (q[1] - p[1]) * door.nx > 0 ? q : p));
    const a = entry.local[door.edge], b = entry.local[door.edge + 1], L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
    const moved = doorOn(entry, door.edge, ((x - a[0]) * (b[0] - a[0]) + (z - a[1]) * (b[1] - a[1])) / L2, best.w, door.source);
    if (!moved) continue;
    best.taken = true;
    // (What a photograph read of it goes with it.)
    Object.assign(door, { t0: moved.t0, t1: moved.t1, cx: moved.cx, cz: moved.cz, width: moved.width });
  }
  if (!leaves.length || leaves.some((l) => l.taken)) return;
  // None of its doors is at a drawn one: a guessed door had gone to a side wall, a light well or the
  // back (docs/175: 27 of the Marina's stores had no way in, and so no room). The front's own door is
  // the way in; a guess gives way to it, a door the map or a photograph knows stays beside it.
  for (const drawn of [...leaves].sort((p, q) => q.street - p.street)) {
    const [x, z] = drawn.at[0];
    let best = null;
    for (let edge = 0; edge + 1 < entry.local.length; edge += 1) {
      const a = entry.local[edge], b = entry.local[edge + 1], L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2, t = L2 && ((x - a[0]) * (b[0] - a[0]) + (z - a[1]) * (b[1] - a[1])) / L2;
      if (!(t > 0 && t < 1)) continue;
      const off = Math.sqrt(distanceToSegmentSquared(x, z, a[0], a[1], b[0], b[1]));
      if (off < 0.4 && (!best || off < best.off)) best = { off, edge, t };
    }
    const door = best && doorOn(entry, best.edge, best.t, drawn.w, 2);
    if (!door) continue;
    for (let i = doors.length - 1; i >= 0; i -= 1) if (doors[i].source === 2) doors.splice(i, 1);
    doors.push(door);
    return;
  }
}
function settleDoors(entry) {
  if (entry.way._structure) { entry.doors = []; return; }
  const kept = [];
  for (const door of entry.doors || []) {
    const settled = moveDoorOffGarages(entry, door);
    if (settled) kept.push(settled);
  }
  // Inferred doors only, and the facade shows a front door: the shell shows that one. The fit
  // inferred its door on whichever wall it took to face the street, and that was often a side
  // or the back -- so from the street the house had a door from far off and none up close.
  if (entry.way._frontDoor && kept.every((door) => door.source === 2)) kept.length = 0;
  // The front door the photograph shows, and how it is reached. It replaces any door within a
  // few metres of it on the same wall, and every inferred door on that wall: the photograph
  // shows the wall, and where it saw no door there is none.
  const photo = photoEntryDoor(entry);
  if (photo) {
    const at = (photo.t0 + photo.t1) / 2;
    const a = entry.local[photo.edge], b = entry.local[photo.edge + 1];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let i = kept.length - 1; i >= 0; i -= 1) {
      const d = kept[i];
      if (d.edge === photo.edge && (d.source === 2 || Math.abs((d.t0 + d.t1) / 2 - at) * length < 3)) kept.splice(i, 1);
    }
    // (Off any garage, as every other door is.)
    const settled = moveDoorOffGarages(entry, photo);
    if (settled) {
      kept.unshift(settled);
      entry.doors = kept;
      return;
    }
  }
  // With none left (a photographed door that could not stand beside the garage over it), the
  // door the house would have had, clear of every garage (frontDoorSpot).
  const fallback = kept.length ? null : entry.way._frontDoor || (() => {
    const spot = photo && typeof frontDoorSpot === "function" ? frontDoorSpot(entry.way) : null;
    return spot ? wallPoint(spot.wall, spot.along, 0) : null;
  })();
  if (fallback) {
    // The edge the facade's door is on, and where along it.
    const { x, z } = fallback;
    let best = null;
    for (let edge = 0; edge + 1 < entry.local.length; edge += 1) {
      const a = entry.local[edge], b = entry.local[edge + 1];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < DOOR_LEAF_M + 0.4) continue;
      const tt = ((x - a[0]) * (b[0] - a[0]) + (z - a[1]) * (b[1] - a[1])) / (L * L);
      if (tt < 0 || tt > 1) continue;
      const d = Math.sqrt(distanceToSegmentSquared(x, z, a[0], a[1], b[0], b[1]));
      if (!best || d < best.d) best = { d, edge, tt };
    }
    if (best && best.d < 1.0) {
      const door = doorOn(entry, best.edge, best.tt, DOOR_LEAF_M, 2);
      if (door) kept.push(door);
    }
  }
  entry.doors = kept;
}

//: The measured check of doors against garages (2026-11-24): every settled door against every
//: garage on its own edge -- under one (overlapping) or crowding one (nearer than DOOR_CLEAR_M)
//: -- with what settling moved, dropped and could not move. Run after the interiors' doors are in
//: (requestInteriors), or it counts only the doors of the houses built so far.
window.kerbsideGarageDoors = () => {
  const out = { buildings: 0, doors: 0, under: 0, crowded: 0, garages: 0, ...garageDoorStats, where: [] };
  for (const entry of footprintById.values()) {
    if (!entry.doors?.length) continue;
    out.buildings += 1;
    for (const door of entry.doors) {
      out.doors += 1;
      const a = entry.local[door.edge], b = entry.local[door.edge + 1];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]), centre = (door.t0 + door.t1) / 2 * length;
      for (const [g, w] of garageSpansOnEdge(entry, door.edge)) {
        const gap = Math.abs(centre - g) - w / 2 - door.width / 2;
        if (gap < 0) { out.under += 1; if (out.where.length < 20) out.where.push({ id: entry.way.osm_id, source: door.source, gap: +gap.toFixed(2), x: Math.round(door.cx), z: Math.round(door.cz) }); }
        else if (gap < DOOR_CLEAR_M - 1e-6) out.crowded += 1;
      }
    }
  }
  for (const entry of footprintById.values()) out.garages += (entry.way.garages || []).length;
  return out;
};
//: The front door the photograph shows (the fit's primary entry, entry_inference): on the
//: footprint edge the fitted front lies along, at the place along it the photo puts the door.
function photoEntryDoor(entry) {
  const fit = frontageFitFor(entry.way);
  const pe = fit?.primary_entry;
  if (!pe || !fit.a || !fit.b || ![pe.u, pe.w].every(Number.isFinite)) return null;
  const [ax, ay] = xy(...fit.a), [bx, by] = xy(...fit.b);
  const f = [ax, -ay], g = [bx, -by], span = Math.hypot(g[0] - f[0], g[1] - f[1]);
  if (span < 1) return null;
  const tx = (g[0] - f[0]) / span, tz = (g[1] - f[1]) / span;
  // Behind a gate the entry is where the gate is: the door the photo found may be a step aside.
  const centre = pe.gate && Number.isFinite(pe.gate.u) ? pe.gate.u + pe.gate.w / 2 : pe.u + pe.w / 2;
  const along = Math.min(span, Math.max(0, centre));
  const px = f[0] + tx * along, pz = f[1] + tz * along;
  let best = null;
  for (let edge = 0; edge + 1 < entry.local.length; edge += 1) {
    const a = entry.local[edge], b = entry.local[edge + 1];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 1.2 || Math.abs(((b[0] - a[0]) * tx + (b[1] - a[1]) * tz) / L) < 0.9) continue;
    const t = ((px - a[0]) * (b[0] - a[0]) + (pz - a[1]) * (b[1] - a[1])) / (L * L);
    if (t < 0 || t > 1) continue;
    const d = Math.sqrt(distanceToSegmentSquared(px, pz, a[0], a[1], b[0], b[1]));
    if (d < 1.5 && (!best || d < best.d)) best = { d, edge, t };
  }
  if (!best) return null;
  const leaf = pe.hidden_door ? DOOR_LEAF_M : Math.min(1.2, Math.max(0.8, pe.w));
  const door = doorOn(entry, best.edge, best.t, leaf, 1);
  if (door) {
    door.photoEntry = pe;
    // The fit's own along-the-wall direction: a stair's "rises toward" is measured on it.
    door.photoTangent = [tx, tz];
  }
  return door;
}

function doorOn(entry, edge, t, width, source) {
  const ring = entry.local;
  const a = ring[edge], b = ring[edge + 1];
  if (!a || !b) return null;
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const length = Math.hypot(dx, dz);
  if (length < width + 0.2) return null;
  const ux = dx / length, uz = dz / length;
  // Keep the whole leaf on the edge.
  const half = width / 2 / length;
  const tc = Math.min(1 - half, Math.max(half, t));
  const cx = a[0] + dx * tc, cz = a[1] + dz * tc;
  // Inward is the side of the edge the footprint is on.
  let nx = -uz, nz = ux;
  if (!insideFootprint(entry, cx + nx * 0.5, cz + nz * 0.5)) { nx = -nx; nz = -nz; }
  return { entry, edge, t0: tc - half, t1: tc + half, width, source, cx, cz, ux, uz, nx, nz,
           open: false, angle: 0, mesh: null };
}

// The wall segments within reach of a point: footprint edges with open doorways left out, the
// leaves of closed doors, and the partitions of any interior that has been built.
function wallSegmentsNear(x, z) {
  const out = typeof stationWallsNear === "function" && stationWalls && stationWalls.length ? stationWallsNear(x, z) : [];
  // The hedges on the dividers (addDividerHedges): not walked through.
  if (typeof hedgeWallsNear === "function" && hedgeWallGrid.size) for (const s of hedgeWallsNear(x, z)) out.push(s);
  const guest = typeof guestUnder === "function" ? guestUnder(x, z) : null;
  if (guest) {
    const [gx, gz] = hostToGuest(guest, x, z);
    for (const [ax, az, bx, bz] of guest.api.wallSegmentsNear(gx, gz))
      out.push([guest.ox + ax * guest.sx, guest.oz + az, guest.ox + bx * guest.sx, guest.oz + bz]);
    // Where the attached region is drawn it is the only one with walls. This page's own
    // footprints are kept after it lets its world go (releaseHostWorld), so that the walker
    // cannot pass through a house the page no longer draws -- but their doors are this page's,
    // which it no longer opens, and over the attached region they stood as a second, closed
    // wall in every doorway: no front door of the square the page first built could be walked
    // through.
    if (!hostWorldActive) return out;
  }
  const seen = new Set();
  for (let ix = -1; ix <= 1; ix += 1) {
    for (let iz = -1; iz <= 1; iz += 1) {
      const bucket = footprintGrid.get(`${Math.floor(x / FOOTPRINT_CELL) + ix}:${Math.floor(z / FOOTPRINT_CELL) + iz}`);
      if (!bucket) continue;
      for (const entry of bucket) {
        if (seen.has(entry) || x < entry.minX - 3 || x > entry.maxX + 3 || z < entry.minZ - 3 || z > entry.maxZ + 3) continue;
        seen.add(entry);
        // A station under the street and a canopy on posts have no walls to walk into.
        if (entry.solid === undefined) {
          entry.solid = !entry.way.underground && structureClass(entry.way, footprintArea(entry.way.points)) !== "canopy";
        }
        if (!entry.solid) continue;
        const ring = entry.local;
        for (let i = 0; i + 1 < ring.length; i += 1) {
          const [ax, az] = ring[i];
          const [bx, bz] = ring[i + 1];
          const edgeLength = Math.hypot(bx - ax, bz - az);
          const gaps = (entry.doors || []).filter((d) => d.edge === i && (d.open || d.angle > 0.95 || d.stoopPlan))
            .map((d) => d.stoopPlan?.width ? { ...d,
              t0: (d.t0 + d.t1) / 2 - d.stoopPlan.width / (2 * edgeLength),
              t1: (d.t0 + d.t1) / 2 + d.stoopPlan.width / (2 * edgeLength) } : d)
            .sort((p, q) => p.t0 - q.t0);
          let from = 0;
          for (const gap of gaps) {
            if (gap.t0 > from) out.push([ax + (bx - ax) * from, az + (bz - az) * from, ax + (bx - ax) * gap.t0, az + (bz - az) * gap.t0]);
            from = Math.max(from, gap.t1);
          }
          if (from < 1) out.push([ax + (bx - ax) * from, az + (bz - az) * from, bx, bz]);
        }
        for (const d of entry.doors || []) {
          if (d.gate) {
            for (const seg of d.gate.segments) out.push(seg);
            if (d.gate.angle < 0.3) out.push(d.gate.leaf);
          }
          if (!d.stoopPlan) continue;
          const depth = d.stoopPlan.depth;
          const half = (d.stoopPlan.width || d.width) / 2;
          for (const sign of [-1, 1]) out.push([
            d.cx + d.ux * half * sign, d.cz + d.uz * half * sign,
            d.cx + d.ux * half * sign + d.nx * depth,
            d.cz + d.uz * half * sign + d.nz * depth]);
          for (const [a, b] of [[-half, -d.width / 2], [d.width / 2, half]])
            if (b - a > 0.01) out.push([d.cx + d.ux * a + d.nx * depth,
              d.cz + d.uz * a + d.nz * depth, d.cx + d.ux * b + d.nx * depth,
              d.cz + d.uz * b + d.nz * depth]);
          if (!d.open && !(d.angle > 0.95)) out.push([
            d.cx - d.ux * half + d.nx * depth, d.cz - d.uz * half + d.nz * depth,
            d.cx + d.ux * half + d.nx * depth, d.cz + d.uz * half + d.nz * depth]);
        }
        if (entry.interior) for (const s of entry.interior.segments) out.push(s);
      }
    }
  }
  return out;
}

function pushOutOfWalls(p, segments) {
  for (let pass = 0; pass < 3; pass += 1) {
    let moved = false;
    for (const [ax, az, bx, bz] of segments) {
      const sx = bx - ax, sz = bz - az;
      const len2 = sx * sx + sz * sz;
      const t = len2 > 1e-12 ? Math.max(0, Math.min(1, ((p.x - ax) * sx + (p.z - az) * sz) / len2)) : 0;
      const qx = ax + sx * t, qz = az + sz * t;
      const dx = p.x - qx, dz = p.z - qz;
      const d = Math.hypot(dx, dz);
      if (d >= WALKER_RADIUS_M || d < 1e-9) continue;
      const push = WALKER_RADIUS_M - d;
      p.x += (dx / d) * push;
      p.z += (dz / d) * push;
      moved = true;
    }
    if (!moved) return;
  }
}

// (Every step of the walker's: no Set a call -- each entry is stamped with the call's number --
// and no spread of ring points into the distance test, which built two iterators a side.)
//: Whether (x, z) is inside a building's footprint (not the one entered by its door).
function walkerFootprintInside(x, z) {
  const gx = Math.floor(x / FOOTPRINT_CELL), gz = Math.floor(z / FOOTPRINT_CELL);
  for (let dx = -1; dx <= 1; dx += 1) for (let dz = -1; dz <= 1; dz += 1)
    for (const entry of footprintGrid.get(`${gx + dx}:${gz + dz}`) || []) {
      if (typeof enteredEntry !== "undefined" && entry === enteredEntry) continue;
      if (typeof stairRecessClear === "function" && stairRecessClear(entry, x, z)) continue;
      if (typeof openDoorwayAt === "function" && openDoorwayAt(entry, x, z)) continue;
      if (insideFootprint(entry, x, z)) return true;
    }
  return false;
}
//
// ``fromX, fromZ``: where the step starts. A walker already in a footprint, or within a body's
// width of one -- pushed in by a car or the crowd, set down by a door, a crash, a spawn -- may
// take any step that leaves them less deep in it: without this, one so placed could not move at
// all (12-03: 32 of 32 walls tried, set 0.8 m in, walked out 0 m -- "my character is getting
// stuck"). Without a start, any depth is blocked, as before.
function walkerFootprintBlocked(x, z, fromX, fromZ) {
  // How deep (x, z) is: a body's width plus the way to the nearest wall inside one, what of the
  // body's width overlaps a wall outside, 0 clear of every footprint.
  const depthAt = (px, pz) => {
    // (The count is kept on the function: tests lift it out on its own.)
    const stamp = walkerFootprintBlocked.stamp = (walkerFootprintBlocked.stamp || 0) + 1;
    const gx = Math.floor(px / FOOTPRINT_CELL), gz = Math.floor(pz / FOOTPRINT_CELL);
    let deepest = 0;
    for (let dx = -1; dx <= 1; dx += 1) for (let dz = -1; dz <= 1; dz += 1) {
      const list = footprintGrid.get(`${gx + dx}:${gz + dz}`);
      if (!list) continue;
      for (let e = 0; e < list.length; e += 1) {
        const entry = list[e];
        if (entry._footStamp === stamp) continue;
        entry._footStamp = stamp;
        // Inside the house entered by its door, its walls (wallSegmentsNear) are what hold the walker.
        if (typeof enteredEntry !== "undefined" && entry === enteredEntry) continue;
        if(typeof stairRecessClear === "function" && stairRecessClear(entry,px,pz))continue;
        if (typeof openDoorwayAt === "function" && openDoorwayAt(entry, px, pz)) continue;
        const ring = entry.local;
        let near = Infinity;
        for (let i = 1; i < ring.length; i += 1) {
          const a = ring[i - 1], b = ring[i];
          near = Math.min(near, distanceToSegmentSquared(px, pz, a[0], a[1], b[0], b[1]));
        }
        near = Math.sqrt(near);
        const d = insideFootprint(entry, px, pz) ? WALKER_RADIUS_M + near : near < WALKER_RADIUS_M - 1e-9 ? WALKER_RADIUS_M - near : 0;
        if (d > deepest) deepest = d;
      }
    }
    return deepest;
  };
  const d = depthAt(x, z);
  if (d <= 0) return false;
  if (Number.isFinite(fromX) && Number.isFinite(fromZ)) return d >= depthAt(fromX, fromZ) - 1e-4;
  return true;
}

// What is within the interaction radius of the walker, from the object catalogue: solid where
// it is at body height (a pole, a trunk, a bench, a fence), passed through slowed where it is
// soft (a shrub), and described in the Nearby panel -- one radius for both.
var objectProximity = null;
objectCatalogueReady.then((ready) => {
  if (!ready) return;
  objectProximity = ready.library.createProximity({ THREE, catalogue: ready.catalogue,
    roots: () => [root, activeGuest?.ready ? activeGuest.root : null] });
  window.kerbsideNearby = () => ({ radius_m: objectProximity.radius, ...objectProximity.stats(),
    nearby: objectProximity.nearby(), unresolved: objectProximity.unresolved() });
});
//: Where the walker may go when (toX, toZ) is inside a thing: along one axis or the other, so it
//: slides round a pole rather than stopping dead on it. Null if neither is clear.
function slidePastObjects(fromX, fromZ, toX, toZ, belowBuildings, hit = null) {
  const clear = (x, z) => !objectProximity.blocked(x, z, WALKER_RADIUS_M)
    && (belowBuildings || !walkerStepIntoBuilding(fromX, fromZ, x, z));
  const round = hit ? knockRoundObject(fromX, fromZ, toX, toZ, hit.pts) : null;
  if (round && clear(round[0], round[1])) return round;
  if (clear(toX, fromZ)) return [toX, fromZ];
  if (clear(fromX, toZ)) return [fromX, toZ];
  return null;
}

//: Whether a step from (ax, az) to (bx, bz) runs into a building: across one of its walls, or to
//: within a body's width of one -- the attached region's buildings where one is drawn there. A
//: slide round a pole, a bench, a fence or a car is a step of its own and is asked this too: in an
//: attached region (City mode's Marina) the slide round an object was never asked about buildings
//: at all, nor anywhere the slide along a car, and a walker knocked round a pole or a tree beside a
//: facade went in through the wall -- to be put out again on whichever side was nearest.
function walkerStepIntoBuilding(ax, az, bx, bz) {
  const guest = typeof guestUnder === "function" && activeGuest ? guestUnder(bx, bz) : null;
  if (guest?.ready && guest.api.firstBuildingCollision) {
    const [gax, gaz] = hostToGuest(guest, ax, az), [gbx, gbz] = hostToGuest(guest, bx, bz);
    const hit = guest.api.firstBuildingCollision(gax, gaz, gbx, gbz);
    if (hit !== null && hit !== undefined) return true;
    return Boolean(guest.api.walkerFootprintBlocked?.(gbx, gbz, gax, gaz));
  }
  const hit = firstBuildingCollision(ax, az, bx, bz);
  return (hit !== null && hit !== undefined) || walkerFootprintBlocked(bx, bz, ax, az);
}

//: Anything no wider than this the walker is knocked round rather than stopped by: a pole, a
//: meter, a trunk, a bollard, a hydrant. A bench or a fence is longer, and is slid along.
const KNOCK_ROUND_MAX_M = 1.2;
//: And knocked this far clear of it, on top of just clearing it: a shoulder catching a pole.
const KNOCK_ROUND_BUMP_M = 0.06;
//: Where a walker heading from (fromX, fromZ) to (toX, toZ) goes instead when a small thing is
//: in the way: the whole step taken round its side, the side the walker was already heading for.
//
// The slide along the world's own axes stopped the walker dead at every pole met head-on: the
// step along the walking axis was blocked, and the one across it was the step's own sideways
// part -- nothing, walking straight at it. A pole is a point; a body walking into one is turned
// round it and goes on.
function knockRoundObject(fromX, fromZ, toX, toZ, pts) {
  if (!pts || pts.length < 6) return null;
  const n = pts.length / 2;
  let cx = 0, cz = 0;
  for (let i = 0; i < n; i += 1) { cx += pts[2 * i]; cz += pts[2 * i + 1]; }
  cx /= n; cz /= n;
  let reach = 0;
  for (let i = 0; i < n; i += 1) reach = Math.max(reach, Math.hypot(pts[2 * i] - cx, pts[2 * i + 1] - cz));
  if (2 * reach > KNOCK_ROUND_MAX_M) return null;
  const mx = toX - fromX, mz = toZ - fromZ, step = Math.hypot(mx, mz);
  if (!(step > 1e-6)) return null;
  // Out from the thing's middle to the walker; dead centre (inside it already) counts as square on.
  let rx = fromX - cx, rz = fromZ - cz;
  const rl = Math.hypot(rx, rz);
  if (rl < 1e-6) { rx = -mx / step; rz = -mz / step; } else { rx /= rl; rz /= rl; }
  // The tangent the step leans toward. Square on, the walker's right shoulder takes it and they
  // go left of it, as people do, rather than freezing on a tie.
  let tx = -rz, tz = rx;
  const lean = tx * mx + tz * mz;
  if (lean < -1e-9) { tx = -tx; tz = -tz; }
  const ring = reach + WALKER_RADIUS_M + KNOCK_ROUND_BUMP_M;
  let nx = fromX + tx * step, nz = fromZ + tz * step;
  const dx = nx - cx, dz = nz - cz, d = Math.hypot(dx, dz);
  if (d < ring) { nx = cx + (dx / (d || 1)) * ring; nz = cz + (dz / (d || 1)) * ring; }
  return [nx, nz];
}

// Move the walker by (mx, mz), in steps short enough that no wall is crossed between checks,
// sliding along whatever it meets.
//: The walker's width against deadwood on the forest floor.
const WALKER_DEADWOOD_RADIUS_M = 0.25;
//: How near a door or a gate must be for a walker stopped at the wall beside it to be carried to
//: it (m), and how squarely they must be walking at the wall (the cosine of the most they may be
//: turned from the way to the opening: someone walking along a wall is not pulled into every door).
//: A house's generated rooms as their file has them, fetched once and kept a short while: asked
//: for when you come up to its door (module 24 updateDoors: a few hundred bytes of network, no
//: rooms built), so that Enter there builds them from what has already arrived.
const generatedInteriorSources = new Map();
function generatedInteriorSource(ref) {
  const url = new URL(ref.file, ref.fileBase || ref.base).href;
  let held = generatedInteriorSources.get(url);
  if (!held) {
    held = fetch(url).then((r) => { if (!r.ok) throw new Error("house unavailable"); return r.json(); });
    held.catch(() => generatedInteriorSources.delete(url));
    generatedInteriorSources.set(url, held);
    // (The few nearest only: the oldest asked for is let go.)
    if (generatedInteriorSources.size > 12) generatedInteriorSources.delete(generatedInteriorSources.keys().next().value);
  }
  return held;
}
const WALKER_NUDGE = { reach_m: 2.6, ahead: 0.25, done_m: 0.2 };
//: Where a walker at (x, z), stopped walking (ux, uz) into a wall, is carried this step: along
//: the wall toward the nearest door or gate, ``step`` metres at most, if that way is clear. Null:
//: no way in near, not walking toward it, or the step is not clear.
function nudgeToOpening(x, z, ux, uz, step, objects) {
  const guest = typeof guestUnder === "function" && activeGuest ? guestUnder(x, z) : null;
  let o = null;
  if (guest?.ready) {
    if (!guest.api.openingNear) return null;
    const q = guest.api.openingNear(...hostToGuest(guest, x, z), WALKER_NUDGE.reach_m);
    if (q) o = [guest.ox + q[0] * guest.sx, guest.oz + q[1]];
  } else if (typeof openingNear === "function") o = openingNear(x, z, WALKER_NUDGE.reach_m);
  if (!o) return null;
  const dx = o[0] - x, dz = o[1] - z, d = Math.hypot(dx, dz);
  if (d < WALKER_NUDGE.done_m || (dx * ux + dz * uz) / d < WALKER_NUDGE.ahead) return null;
  // Along the wall: what of the way to the opening is square to the way they are walking.
  const side = dx * -uz + dz * ux, m = Math.min(step, Math.abs(side));
  if (m < 0.01) return null;
  const tx = x + -uz * Math.sign(side) * m, tz = z + ux * Math.sign(side) * m;
  const blocked = guest?.ready && guest.api.walkerFootprintBlocked ? guest.api.walkerFootprintBlocked(...hostToGuest(guest, tx, tz), ...hostToGuest(guest, x, z)) : walkerFootprintBlocked(tx, tz, x, z);
  if (blocked || walkerStepIntoBuilding(x, z, tx, tz)) return null;
  if (objects && objects.blocked(tx, tz, WALKER_RADIUS_M) && !objects.blocked(x, z, WALKER_RADIUS_M)) return null;
  const cars = typeof livingCity !== "undefined" ? livingCity?.walkerBlocked : null;
  if (cars && cars(tx, tz, WALKER_RADIUS_M, x, z)) return null;
  return [tx, tz];
}
function moveWalker(mx, mz) {
  const objects = typeof objectProximity !== "undefined" ? objectProximity : null;
  if (objects) {
    const standing = walkerFeetY();
    objects.update(avatar.position.x, Number.isFinite(standing) ? standing : avatar.position.y, avatar.position.z);
    const slow = objects.speedAt(avatar.position.x, avatar.position.z, WALKER_RADIUS_M);
    mx *= slow; mz *= slow;
  }
  const distance = Math.hypot(mx, mz);
  const steps = Math.max(1, Math.ceil(distance / WALK_SUBSTEP_M));
  const segments = wallSegmentsNear(avatar.position.x + mx / 2, avatar.position.z + mz / 2);
  const p = { x: avatar.position.x, z: avatar.position.z };
  let feet=typeof walkerFeetY === "function" ? walkerFeetY() : null;
  // The parapets of the deck underfoot (a streamed region's own decks where one is drawn).
  {
    const cx = avatar.position.x + mx / 2, cz = avatar.position.z + mz / 2;
    const g = typeof guestUnder === "function" && activeGuest ? guestUnder(cx, cz) : null;
    if (g?.ready && g.api.deckEdgeSegmentsNear && Number.isFinite(feet)) {
      for (const [ax, az, bx, bz] of g.api.deckEdgeSegmentsNear(...hostToGuest(g, cx, cz), feet - g.oy))
        segments.push([g.ox + ax * g.sx, g.oz + az, g.ox + bx * g.sx, g.oz + bz]);
    } else if (!g && typeof deckEdgeSegmentsNear === "function") segments.push(...deckEdgeSegmentsNear(cx, cz, feet));
  }
  let walled = false;
  for (let i = 0; i < steps; i += 1) {
    const next = {x: p.x + mx / steps, z: p.z + mz / steps};
    const below=typeof occupiedTunnelAt === "function" ? occupiedTunnelAt(p.x,p.z,feet) : null;
    // The bore has its own solid envelope even at a shallow portal. An unrelated
    // 2D footprint above it must never become a wall across the underground road.
    const cut=typeof occupiedApproachAt === "function" ? occupiedApproachAt(p.x,p.z,feet) : null;
    const belowBuildings=Boolean(below || cut);
    // (Not while stepping out of a footprint the walker is in: the walls' push is away from the
    // nearest wall, and from the inside that is back in -- it held them there.)
    const guestHere = typeof guestUnder === "function" && activeGuest ? guestUnder(p.x, p.z) : null;
    const inFootprint = !belowBuildings && (guestHere?.ready && guestHere.api.walkerFootprintInside
      ? guestHere.api.walkerFootprintInside(...hostToGuest(guestHere, p.x, p.z))
      : typeof walkerFootprintInside === "function" && walkerFootprintInside(p.x, p.z));
    if (segments.length && !belowBuildings && !inFootprint) pushOutOfWalls(next, segments);
    const nextX = next.x, nextZ = next.z;
    const guest = typeof guestUnder === "function" && activeGuest ? guestUnder(nextX, nextZ) : null;
    const tunnelClear=guest?.ready && guest.api.tunnelMoveAllowed
      ? guest.api.tunnelMoveAllowed(...hostToGuest(guest,p.x,p.z),...hostToGuest(guest,nextX,nextZ),
        Number.isFinite(feet) ? feet-guest.oy : null)
      : typeof tunnelMoveAllowed !== "function" || tunnelMoveAllowed(p.x,p.z,nextX,nextZ,feet);
    if (!tunnelClear) break;
    let hit;
    if (belowBuildings) hit=null;
    else if (guest?.ready && guest.api.firstBuildingCollision) {
      const [ax, az] = hostToGuest(guest, p.x, p.z), [bx, bz] = hostToGuest(guest, nextX, nextZ);
      hit = guest.api.firstBuildingCollision(ax, az, bx, bz);
    } else hit = belowBuildings ? null : firstBuildingCollision(p.x, p.z, nextX, nextZ);
    if (hit !== null && hit !== undefined) { walled = true; break; }
    const blocked = !belowBuildings && (guest?.ready && guest.api.walkerFootprintBlocked
      ? guest.api.walkerFootprintBlocked(...hostToGuest(guest, nextX, nextZ), ...hostToGuest(guest, p.x, p.z))
      : walkerFootprintBlocked(nextX, nextZ, p.x, p.z));
    if (blocked) { walled = true; break; }
    // Fallen trunks, stumps and big rocks in a wood are climbed round, not walked through;
    // undergrowth is pushed through. A walker already standing in one may walk out of it.
    const wood = !belowBuildings && typeof natureWorld !== "undefined" && natureWorld?.deadwoodBlocked;
    if (wood && natureWorld.deadwoodBlocked(nextX, nextZ, WALKER_DEADWOOD_RADIUS_M)
        && !natureWorld.deadwoodBlocked(p.x, p.z, WALKER_DEADWOOD_RADIUS_M)) break;
    let toX = nextX, toZ = nextZ;
    // Poles, trunks (measured or inferred alike), benches and fences at body height. One already
    // inside one -- arrived by a teleport -- may walk out of it.
    const struck = objects ? objects.blocked(toX, toZ, WALKER_RADIUS_M) : null;
    // What the walker and the thing do to each other is the two bodies' own (docs/city/bodies.mjs
    // walkInto, asked through the living city): a chair is knocked aside and the step goes on, a
    // shelf rocks and stops it, a wall just stops it. "through": it was shoved out of the way.
    const met = struck && !objects.blocked(p.x, p.z, WALKER_RADIUS_M) && typeof livingCity !== "undefined" && livingCity?.walkerMeets
      ? livingCity.walkerMeets(struck, p.x, p.z, toX, toZ) : null;
    if (struck && !objects.blocked(p.x, p.z, WALKER_RADIUS_M) && !(met === "through" && !objects.blocked(toX, toZ, WALKER_RADIUS_M))) {
      const slide = slidePastObjects(p.x, p.z, toX, toZ, belowBuildings, struck);
      if (!slide) { walled = true; break; }
      [toX, toZ] = slide;
    }
    // The living city's cars, parked or in traffic, and its buses: walked round, not through.
    // One standing inside one (a car pulled up on them) may walk out of it.
    const cars = typeof livingCity !== "undefined" ? livingCity?.walkerBlocked : null;
    if (cars && cars(toX, toZ, WALKER_RADIUS_M, p.x, p.z)) {
      // Slid along the car's side or its bumper (into the gap to the next car), not through it.
      const slid = livingCity.walkerSlide?.(p.x, p.z, toX, toZ, WALKER_RADIUS_M);
      if (slid) [toX, toZ] = slid;
      else if (!cars(toX, p.z, WALKER_RADIUS_M, p.x, p.z)) toZ = p.z;
      else if (!cars(p.x, toZ, WALKER_RADIUS_M, p.x, p.z)) toX = p.x;
      else break;
    }
    // Wherever a slide took the step, it is not into a building (walkerStepIntoBuilding).
    if (!belowBuildings && (toX !== nextX || toZ !== nextZ) && walkerStepIntoBuilding(p.x, p.z, toX, toZ)) break;
    // Open water is not walked on: the shore, a pier, a deck or a bridge over it are. One already
    // on the water (dropped there) may walk off it.
    // In City mode, on foot, the walker goes in: wading, then swimming (module 33).
    if (typeof walkerOnWater === "function" && walkerOnWater(toX, toZ, feet) && !walkerOnWater(p.x, p.z, feet)
        && !(typeof walkerMayWade === "function" && walkerMayWade())) break;
    // City mode's area ends here (module 30): Explore goes on.
    if (typeof cityAreaHolds === "function" && !cityAreaHolds(toX, toZ) && cityAreaHolds(p.x, p.z)) {
      if (typeof setHint === "function") setHint("World boundary reached. To keep exploring, switch modes: open ☰ City and choose Explore.");
      break;
    }
    p.x = toX;
    p.z = toZ;
    if (typeof walkerGroundAt === "function") feet=walkerGroundAt(p.x,p.z,feet);
  }
  // Walked into a wall or a fence with a door or a gate a step or two along it: carried along
  // the wall toward the way in, as far as this step would have gone, so that pressing on at the
  // wall beside a doorway goes through the doorway (nudgeToOpening).
  if (walled && distance > 1e-6 && typeof nudgeToOpening === "function") {
    const to = nudgeToOpening(p.x, p.z, mx / distance, mz / distance, distance, objects);
    if (to) { p.x = to[0]; p.z = to[1]; if (typeof walkerGroundAt === "function") feet = walkerGroundAt(p.x, p.z, feet); }
  }
  // In at an open door: the house is entered this frame, in whichever world its walls are.
  if (typeof passDoorway === "function") {
    const g = typeof guestUnder === "function" && activeGuest ? guestUnder(p.x, p.z) : null;
    const door = g?.ready && g.api.passDoorway ? g.api.passDoorway(...hostToGuest(g, p.x, p.z)) : passDoorway(p.x, p.z);
    // (A shop with the living city's own room behind its open door: the room goes up round them.)
    if (door?.cityRoom && !door.entry.interior && typeof livingCity !== "undefined") livingCity?.walkedInto?.(String(door.entry.way.osm_id));
  }
  const moved = Math.hypot(p.x - avatar.position.x, p.z - avatar.position.z);
  avatar.position.x = p.x;
  avatar.position.z = p.z;
  if (moved>0 && Number.isFinite(feet) && typeof AVATAR_STAND_Y === "number") {
    avatar.position.y=AVATAR_STAND_Y+feet;
  }
  return moved;
}

