// Settings: the picture (quality presets and the frame-rate cap: the page's own kerbsideSettings,
// module 27), the camera (the cameraman's strength, module 32), the hints over the bar, the
// controls (the view's own table, drawn in the phone), the clock (held in the practice game),
// sound, and your account (online or the practice game, your name, the server).

import { button, group, h, header, note, row, segments } from "./ui.mjs";

const CAMERA = [["strong", "Film"], ["gentle", "Gentle"], ["off", "Off"]];
const HINTS = [["full", "In full"], ["short", "Keys only"], ["off", "Off"]];

export function createApp(phone) {
  const { api } = phone;
  const st = { el: null, page: "main", sig: "" };
  const S = () => globalThis.kerbsideSettings || null;

  function signature() {
    const s = S()?.get?.() || {}, a = api.account(), t = api.timeState();
    return [st.page, s.quality, s.fps, globalThis.kerbsideCameraman?.()?.strength, api.hints(), a.state, a.name, t.held, t.practice].join("|");
  }
  function draw(force = false) {
    if (!st.el || st.page === "controls") return;
    const sig = signature();
    if (!force && sig === st.sig) return;
    st.sig = sig;
    const body = h("div", { className: "pscroll" });
    st.el.replaceChildren(header("Settings", { back: () => phone.home() }), body);
    const s = S(), now = s?.get?.() || null;
    // The picture.
    if (s && now) {
      const presets = Object.entries(s.presets || {}).map(([k, v]) => [k, v.label || k]);
      body.append(h("section", { className: "pgroup" }, h("h3", {}, "Picture"),
        h("div", { className: "pcard", style: "margin:0" },
          h("div", { style: "font-weight:600" }, "Quality"),
          segments(presets, now.quality, (k) => { s.set({ quality: k, fps: now.fps }); draw(true); }),
          note(qualityNote(s.presets?.[now.quality])),
          h("div", { style: "font-weight:600;margin-top:10px" }, "Frame rate cap"),
          segments((s.fpsChoices || []).map((f) => [String(f), f ? `${f} fps` : "Unlimited"]), String(now.fps), (k) => { s.set({ fps: Number(k), quality: now.quality }); draw(true); }),
          note("Fewer frames leave more of the machine for the city: 30 is smooth for walking."))));
    } else body.append(group("Picture", row("Quality", "set by the page", { sub: "Open the page's settings (the gear) outside City mode" })));
    // The camera.
    const cam = globalThis.kerbsideCameraman?.();
    if (cam) body.append(h("section", { className: "pgroup" }, h("h3", {}, "Camera"),
      h("div", { className: "pcard", style: "margin:0" }, h("div", { style: "font-weight:600" }, "The cameraman"),
        segments(CAMERA, cam.strength, (k) => { globalThis.kerbsideCameraman(k); draw(true); }),
        note("Film: the camera moves round you like a camera operator, cutting to a better view when something is in the way. Gentle: it only follows. Off: straight behind you."))));
    body.append(h("section", { className: "pgroup" }, h("h3", {}, "Hints"),
      h("div", { className: "pcard", style: "margin:0" }, segments(HINTS, api.hints(), (k) => { api.setHints(k); draw(true); }),
        note("The strip over the bar shows what you can do just where you are. Each hint gets shorter as you use it, and goes once you have learned it."))));
    body.append(group("Controls", row("Keys and buttons", null, { sub: "every key, the bars, what is asked as a yes or no", onclick: () => { st.page = "controls"; drawControls(); } }),
      row("Phone", "T", { sub: "takes the phone out and puts it away; Esc goes back" })));
    // The clock.
    const t = api.timeState();
    const clock = [row("Game time", t.label || "—", { sub: t.practice ? (t.held ? "held: the hour stands still" : "running") : "the city online keeps one clock for everyone" })];
    if (t.practice) {
      const hold = (label, hour) => button(label, () => { const r = api.holdTime(hour); if (r && !r.ok) api.notify(r.error); draw(true); }, "pill");
      clock.push(h("div", { className: "prow", style: "flex-wrap:wrap;gap:8px" }, t.held ? button("Let time run", () => { api.releaseTime(); draw(true); }, "pill primary") : hold("Hold now", null),
        hold("08:00", 8), hold("12:00", 12), hold("17:30", 17.5), hold("21:00", 21), hold("02:00", 2)));
    }
    body.append(group("Time", ...clock));
    // The sound (docs/164): ten notches, and the street's, people's and your own share of it.
    const ears = api.sound?.();
    if (ears) {
      const slider = (key, label, sub) => h("label", { className: "prow", style: "display:grid;grid-template-columns:1fr auto;gap:4px 10px" },
        h("span", {}, label), h("span", { className: "psub" }, String(ears.volumes[key])),
        h("input", { type: "range", min: "0", max: "10", step: "1", value: String(ears.volumes[key]), style: "grid-column:1/3;width:100%", ariaLabel: `${label} volume`,
          oninput: (e) => { ears.set(key, Number(e.target.value)); e.target.previousSibling.textContent = String(ears.volumes[key]); } }), sub ? h("span", { className: "psub", style: "grid-column:1/3" }, sub) : null);
      body.append(group("Sound", slider("volume", "Volume", "Things are as loud as they are near. What would not reach the first notch is not played."),
        slider("street", "The street and the weather"), slider("people", "People"), slider("you", "You and what you do")));
    } else body.append(group("Sound", row("Sound", "off", { sub: "this browser plays no sound" })));
    // The account.
    const a = api.account();
    body.append(group("Account", row("Name", a.name || "—"), row("Playing", a.state === "online" ? "Online" : a.state === "connecting" ? "Connecting…" : "Practice game (offline)", { tone: a.state === "online" ? "good" : "", sub: a.state === "online" ? "one shared city, kept by its server" : a.why || "kept on this computer" }),
      a.id ? row("Player id", a.id.slice(0, 18)) : null, a.server ? row("Server", a.server) : null,
      a.canSwitch ? row(a.state === "online" ? "Play offline" : "Play online", null, { onclick: () => { api.switchOnline(); draw(true); } }) : null));
    body.append(note("Explore mode, the map's own controls and the page's settings (the gear) are outside City mode."));
  }
  //: The view's controls table, drawn in the phone.
  function drawControls() {
    const host = h("div", { className: "pscroll kb-side" });
    st.el.replaceChildren(header("Controls", { back: () => { api.sideOut(); st.page = "main"; draw(true); } }), host);
    api.sideInto(host, "help");
  }
  return {
    show(el) { st.el = el; st.sig = ""; st.page = "main"; draw(true); },
    hide() { if (st.page === "controls") api.sideOut(); st.page = "main"; st.el = null; },
    draw,
    back() { if (st.page !== "main") { api.sideOut(); st.page = "main"; draw(true); return true; } return false; },
  };
}
function qualityNote(p) {
  if (!p) return "";
  return `${p.fineGround ? "Fine ground (every kerb and paving joint)" : "Plain ground"} · ${p.pixelRatio}× pixels · ${Math.round(p.detailScale * 100)}% detail. Lower is lighter on the machine.`;
}
