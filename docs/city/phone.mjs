// The phone in your pocket (docs/79-phone.md). T takes it out: it comes up from the pocket to the
// middle of the screen and grows until it is as big as the window lets it be at a real phone's
// shape (9 by 19.5), always on its home screen of six apps. An app is closed by pressing the bar
// at the phone's foot and dragging up: the app shrinks back into its icon on the home screen. T
// again, Esc, or the same swipe on the home screen puts it away. The city goes on behind it: it is
// one shared world.
//
//   Messages   conversations: players, the city's people (a boss, a lawyer, a cab driver,
//              buyers), and the city's notices (messages-panel.mjs, drawn in the phone)
//   Maps       the district drawn from its own streets, buildings, parks and water; you and the way
//              you face; ways there on foot, by bicycle, bus, car or taxi with their times; a taxi
//              called and followed; every task where it is
//   Settings   quality, frame rate, the camera, hints, the controls, the clock, your account
//   Finances   what you are worth over time, the month's money in and out, debts, bills and fines
//   Assets     what you own and what it is worth; your job; jobs that suit you
//   Shop       the city's goods (with a picture of each) and other players' listings; sell yours
//
// Loaded the first time it is taken out (view.mjs phone()), apps on first opening. Put away it is
// hidden and does nothing: no timers, no drawing. ``api`` is what the view hands over (view.mjs
// phoneApi): the world, commands, the district, the taxi, routes, settings.

import { h } from "./phone/ui.mjs";

//: A real phone's shape: width over height.
export const PHONE_ASPECT = 9 / 19.5;
//: How far up the bar an app is dragged to close it: a little way, a share of the phone's height
//: (about 30 px on a laptop's phone) but never less than CLOSE_SWIPE_PX. It closes as the finger
//: passes it, without waiting to be let go.
export const CLOSE_SWIPE = 0.04;
export const CLOSE_SWIPE_PX = 22;
//: The phone's size for a window ``W`` x ``H``: as tall as fits with a margin, at its shape; and
//: as wide as fits if the window is narrow. Never under 260 px tall.
export function phoneSize(W, H, margin = 12) {
  let ph = Math.max(260, H - margin * 2), pw = ph * PHONE_ASPECT;
  if (pw > W - margin * 2) { pw = Math.max(120, W - margin * 2); ph = pw / PHONE_ASPECT; }
  return { w: Math.round(pw), h: Math.round(ph) };
}

//: The six apps, in their places on the home screen.
export const APPS = [
  { id: "messages", name: "Messages", tint: "linear-gradient(160deg,#5df27a,#1fb83e)", load: () => import("./phone/app-messages.mjs") },
  { id: "maps", name: "Maps", tint: "linear-gradient(160deg,#7ad2ff,#2f8be0)", load: () => import("./phone/app-maps.mjs") },
  { id: "shop", name: "Shop", tint: "linear-gradient(160deg,#ffb35c,#f26b1d)", load: () => import("./phone/app-shop.mjs") },
  { id: "finances", name: "Finances", tint: "linear-gradient(160deg,#3a3f47,#14171b)", load: () => import("./phone/app-finances.mjs") },
  { id: "assets", name: "Assets", tint: "linear-gradient(160deg,#a58bff,#5b3fd6)", load: () => import("./phone/app-assets.mjs") },
  { id: "settings", name: "Settings", tint: "linear-gradient(160deg,#c2c7cf,#7c838d)", load: () => import("./phone/app-settings.mjs") },
];
//: Each app's picture: drawn here, white on its colour (no one's logo).
const GLYPH = {
  messages: '<path d="M12 14h40a6 6 0 0 1 6 6v20a6 6 0 0 1-6 6H30l-11 9v-9h-7a6 6 0 0 1-6-6V20a6 6 0 0 1 6-6z" fill="#fff"/>',
  maps: '<path d="M8 16l14-6 20 6 14-6v38l-14 6-20-6-14 6z" fill="#fff" opacity=".95"/><path d="M22 10v38M42 16v38" stroke="#2f8be0" stroke-width="2.5"/><path d="M32 22a8 8 0 0 0-8 8c0 6 8 14 8 14s8-8 8-14a8 8 0 0 0-8-8z" fill="#ff453a"/><circle cx="32" cy="30" r="3" fill="#fff"/>',
  shop: '<path d="M14 22h36l-3 30H17z" fill="#fff"/><path d="M24 26v-6a8 8 0 0 1 16 0v6" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/><path d="M26 36l5 5 9-10" fill="none" stroke="#f26b1d" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>',
  finances: '<path d="M10 46l12-12 9 7 17-19 6 5" fill="none" stroke="#30d158" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><path d="M10 52h44" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".6"/>',
  assets: '<path d="M12 30L32 13l20 17v21H12z" fill="#fff"/><rect x="27" y="37" width="10" height="14" rx="1.5" fill="#5b3fd6"/><circle cx="46" cy="20" r="5" fill="#ffd60a"/>',
  settings: '<g fill="#fff"><circle cx="32" cy="32" r="9" fill="none" stroke="#fff" stroke-width="5"/><g stroke="#fff" stroke-width="7" stroke-linecap="round"><path d="M32 9v7M32 48v7M9 32h7M48 32h7M15.7 15.7l5 5M43.3 43.3l5 5M15.7 48.3l5-5M43.3 20.7l5-5"/></g></g>',
};
export const glyph = (id) => `<svg viewBox="0 0 64 64" aria-hidden="true">${GLYPH[id] || ""}</svg>`;

export const PHONE_CSS = `
#kb-phone[hidden]{display:none!important}
#kb-phone{position:fixed;left:50%;top:50%;z-index:75;width:var(--pw,390px);height:var(--ph,844px);margin:calc(var(--ph,844px) / -2) 0 0 calc(var(--pw,390px) / -2);
  box-sizing:border-box;border-radius:calc(var(--pw,390px) * .14);padding:calc(var(--pw,390px) * .03);background:#0c0d10;
  box-shadow:0 0 0 2px #3a3d44,0 0 0 4px #15171b,0 30px 80px rgba(0,0,0,.55);transform-origin:85% 120%;
  transition:transform .32s cubic-bezier(.2,.9,.25,1),opacity .2s;font:16px/1.35 -apple-system,system-ui,"Segoe UI",sans-serif;color:#f5f5f7;-webkit-font-smoothing:antialiased}
#kb-phone.away{transform:translate(38vw,70vh) scale(.18) rotate(-8deg);opacity:0;pointer-events:none}
#kb-phone .scr{position:relative;width:100%;height:100%;border-radius:calc(var(--pw,390px) * .115);overflow:hidden;background:#000;display:flex;flex-direction:column}
#kb-phone .notch{position:absolute;top:calc(var(--pw,390px) * .025);left:50%;transform:translateX(-50%);width:32%;height:calc(var(--pw,390px) * .085);border-radius:999px;background:#000;z-index:5;pointer-events:none}
#kb-phone .sbar{flex:none;height:calc(var(--pw,390px) * .13);display:flex;align-items:center;justify-content:space-between;padding:0 8% 0 9%;font:600 15px/1 -apple-system,system-ui,sans-serif;z-index:4}
#kb-phone .sbar .icons{display:flex;gap:6px;align-items:center}
#kb-phone .sbar svg{height:12px;width:auto;fill:#f5f5f7}
#kb-phone .body{flex:1;min-height:0;position:relative;display:flex;flex-direction:column}
#kb-phone .homebar{flex:none;height:40px;display:flex;align-items:center;justify-content:center;cursor:grab;z-index:4;touch-action:none;user-select:none}
#kb-phone .homebar:active{cursor:grabbing}
#kb-phone .homebar i{display:block;width:36%;height:5px;border-radius:3px;background:rgba(255,255,255,.75);transition:width .15s,background .15s}
#kb-phone .homebar:hover i,#kb-phone .homebar.held i{width:40%;background:#fff}
/* closing an app: the app follows the bar up and shrinks, the home screen behind it */
#kb-phone .body>.home.under{position:absolute;inset:0;z-index:0}
#kb-phone .body>.appv.lifted{position:relative;z-index:1;border-radius:calc(var(--pw,390px) * .1);overflow:hidden;box-shadow:0 12px 40px rgba(0,0,0,.55);will-change:transform}
#kb-phone .body>.appv.flying{transition:transform .3s cubic-bezier(.3,.8,.3,1),opacity .3s,border-radius .3s}
#kb-phone .body>.appv.settling{transition:transform .22s cubic-bezier(.2,.9,.3,1.2),border-radius .22s}
/* the home screen */
#kb-phone .home{flex:1;display:flex;flex-direction:column;padding:4% 7% 0;background:radial-gradient(120% 80% at 20% 0%,#3b4f7a 0%,#1b2236 45%,#0b0e16 100%)}
#kb-phone .home .clock{text-align:center;margin:4% 0 6%}
#kb-phone .home .clock b{display:block;font:300 calc(var(--pw,390px) * .2)/1 -apple-system,system-ui,sans-serif;letter-spacing:-.02em}
#kb-phone .home .clock span{font-size:15px;opacity:.85}
#kb-phone .widget{border-radius:22px;background:rgba(255,255,255,.12);backdrop-filter:blur(14px);padding:12px 14px;margin-bottom:7%;display:flex;flex-direction:column;gap:4px;cursor:pointer;border:0;color:inherit;font:inherit;text-align:left}
#kb-phone .widget small{opacity:.7;font-size:13px;text-transform:uppercase;letter-spacing:.04em}
#kb-phone .widget b{font-size:16px;font-weight:600}
#kb-phone .widget .money{display:flex;justify-content:space-between;align-items:baseline;gap:8px}
#kb-phone .widget .money b{font-size:24px}
#kb-phone .apps{display:grid;grid-template-columns:repeat(3,1fr);gap:7% 6%;justify-items:center}
/* the icons come up as the phone opens to its home screen */
#kb-phone .home.arrive .app{animation:kbAppIn .34s cubic-bezier(.2,.9,.3,1.15) both;animation-delay:calc(var(--i,0) * 30ms + 60ms)}
#kb-phone .home.arrive .widget,#kb-phone .home.arrive .clock{animation:kbAppIn .3s ease-out both}
@keyframes kbAppIn{from{opacity:0;transform:scale(.6) translateY(12px)}to{opacity:1;transform:none}}
#kb-phone .app{border:0;background:none;color:inherit;font:500 13px/1.2 -apple-system,system-ui,sans-serif;display:flex;flex-direction:column;align-items:center;gap:7px;cursor:pointer;padding:0;position:relative;width:100%}
#kb-phone .app .ic{width:min(72px,calc(var(--pw,390px) * .19));aspect-ratio:1;border-radius:24%;display:grid;place-items:center;box-shadow:0 4px 14px rgba(0,0,0,.35)}
#kb-phone .app .ic svg{width:66%;height:66%}
#kb-phone .app em{position:absolute;top:-6px;right:calc(50% - min(36px,calc(var(--pw,390px) * .095)) - 8px);min-width:22px;height:22px;border-radius:11px;background:#ff3b30;color:#fff;font:700 13px/22px -apple-system,system-ui,sans-serif;font-style:normal;text-align:center;padding:0 5px;box-sizing:border-box}
#kb-phone .dock{margin-top:auto;margin-bottom:4%;text-align:center;font-size:13px;opacity:.6}
/* an app */
#kb-phone .appv{flex:1;min-height:0;display:flex;flex-direction:column;background:#000}
#kb-phone .phead{flex:none;display:flex;align-items:center;gap:6px;padding:2px 10px 8px}
#kb-phone .phead h2{flex:1;margin:0;text-align:center;font:700 18px/1.2 -apple-system,system-ui,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#kb-phone .pback{min-width:44px;height:36px;border:0;background:none;color:#0a84ff;font:400 32px/1 -apple-system,system-ui,sans-serif;cursor:pointer;padding:0;text-align:left}
#kb-phone .pscroll{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;padding:0 14px 16px;scrollbar-width:none}
#kb-phone .pscroll::-webkit-scrollbar{display:none}
#kb-phone .pgroup{margin:14px 0}
#kb-phone .pgroup h3{margin:0 0 6px 14px;font:600 13px/1.2 -apple-system,system-ui,sans-serif;text-transform:uppercase;letter-spacing:.04em;color:#8e8e93}
#kb-phone .prows{border-radius:14px;background:#1c1c1e;overflow:hidden}
#kb-phone .prow{display:flex;align-items:center;gap:12px;width:100%;min-height:50px;box-sizing:border-box;padding:10px 14px;border:0;background:none;color:inherit;font:inherit;text-align:left;border-top:1px solid #2c2c2e}
#kb-phone .prows>.prow:first-child{border-top:0}
#kb-phone button.prow{cursor:pointer}#kb-phone button.prow:active{background:#2c2c2e}
#kb-phone .prow .pl{flex:1;min-width:0;display:flex;flex-direction:column}
#kb-phone .prow .pl small{color:#8e8e93;font-size:14px;margin-top:2px}
#kb-phone .prow .pv{color:#8e8e93;text-align:right;max-width:55%}
#kb-phone .prow.good .pv{color:#30d158}#kb-phone .prow.bad .pv{color:#ff453a}
#kb-phone .prow .chev{color:#5a5a5f;font-size:24px;line-height:1}
#kb-phone .prow .dot{flex:none;width:34px;height:34px;border-radius:9px;display:grid;place-items:center;font-size:17px;color:#fff}
#kb-phone .pb{border:0;border-radius:12px;padding:12px 16px;font:600 16px/1.2 -apple-system,system-ui,sans-serif;cursor:pointer;background:#2c2c2e;color:#f5f5f7;touch-action:manipulation}
#kb-phone .pb.primary{background:#0a84ff;color:#fff}#kb-phone .pb.danger{background:#3a1d1d;color:#ff6961}
#kb-phone .pb.ghost{background:none;color:#0a84ff;padding:8px 6px}#kb-phone .pb.pill{border-radius:999px;padding:8px 14px;font-size:15px}
#kb-phone .pb:disabled{opacity:.45;cursor:default}
#kb-phone .pb.wide{width:100%}
#kb-phone .pfig{display:flex;flex-direction:column}#kb-phone .pfig b{font:700 30px/1.1 -apple-system,system-ui,sans-serif;letter-spacing:-.01em}#kb-phone .pfig small{color:#8e8e93;font-size:14px}
#kb-phone .pfig.good b{color:#30d158}#kb-phone .pfig.bad b{color:#ff453a}
#kb-phone .pseg{display:flex;background:#1c1c1e;border-radius:10px;padding:3px;gap:3px;margin:8px 0}
#kb-phone .pseg button{flex:1;border:0;border-radius:8px;background:none;color:inherit;font:600 14px/1.2 -apple-system,system-ui,sans-serif;padding:8px 4px;cursor:pointer}
#kb-phone .pseg button[aria-pressed=true]{background:#3a3a3c}
#kb-phone .pnote{color:#8e8e93;font-size:14px;margin:6px 4px}
#kb-phone .pchart{display:block;width:100%;height:auto}#kb-phone .pax{font:11px -apple-system,system-ui,sans-serif;fill:#8e8e93}
#kb-phone .pbars{display:flex;flex-direction:column;gap:8px;padding:12px 14px}
#kb-phone .pbar{display:grid;grid-template-columns:38% 1fr auto;gap:8px;align-items:center;font-size:14px}
#kb-phone .pbar i{display:block;height:10px;border-radius:5px;background:linear-gradient(90deg,var(--c) var(--w),#2c2c2e var(--w))}
#kb-phone .pbar b{font-weight:600}
#kb-phone .pcard{border-radius:16px;background:#1c1c1e;padding:14px;margin:10px 0}
#kb-phone input[type=text],#kb-phone input[type=search],#kb-phone input[type=number]{width:100%;box-sizing:border-box;border:0;border-radius:11px;background:#1c1c1e;color:inherit;font:16px -apple-system,system-ui,sans-serif;padding:10px 12px;outline:none}
#kb-phone input:focus{box-shadow:0 0 0 2px #0a84ff}
#kb-phone .chips{display:flex;gap:8px;overflow-x:auto;padding:4px 0 8px;scrollbar-width:none}#kb-phone .chips::-webkit-scrollbar{display:none}
#kb-phone .chips button{flex:none;border:0;border-radius:999px;background:#1c1c1e;color:inherit;font:600 14px/1 -apple-system,system-ui,sans-serif;padding:9px 14px;cursor:pointer;white-space:nowrap}
#kb-phone .chips button[aria-pressed=true]{background:#f5f5f7;color:#000}
/* the view's own panels drawn in the phone (the controls, the online lender: view.mjs sideInto) */
#kb-phone .kb-side-in{font-size:15px;line-height:1.4}
#kb-phone .kb-side-in>h3{display:none}
#kb-phone .kb-side-in>h3+p.note{display:none}
#kb-phone .kb-side-in>input[type=search],#kb-phone .kb-side-in>div:has(>select):has(+.tabs),#kb-phone .kb-side-in>div:has(>select)+.tabs{display:none!important}
#kb-phone .kb-side-help tr,#kb-phone .kb-side-help td{display:block}#kb-phone .kb-side-help td{border-top:0;padding:2px 12px 10px}#kb-phone .kb-side-help td:first-child{padding:12px 12px 2px;border-top:1px solid #2c2c2e}#kb-phone .kb-side-help tr:first-child td:first-child{border-top:0}
#kb-phone .kb-side-in h4{margin:16px 0 6px;font:600 13px/1.2 -apple-system,system-ui,sans-serif;text-transform:uppercase;letter-spacing:.04em;color:#8e8e93}
#kb-phone .kb-side-in table{width:100%;border-collapse:collapse;background:#1c1c1e;border-radius:14px;overflow:hidden}
#kb-phone .kb-side-in td{padding:10px 12px;vertical-align:top;border-top:1px solid #2c2c2e;font-size:14px}
#kb-phone .kb-side-in tr:first-child td{border-top:0}
#kb-phone .kb-side-in kbd{display:inline-block;font:600 13px/1 ui-monospace,monospace;background:#2c2c2e;border-radius:6px;padding:4px 7px;white-space:nowrap}
#kb-phone .kb-side-in .note{color:#8e8e93;font-size:14px;margin:6px 2px}
#kb-phone .kb-side-in button{border:0;border-radius:10px;background:#2c2c2e;color:#f5f5f7;font:600 14px/1.2 -apple-system,system-ui,sans-serif;padding:8px 12px;margin:3px 4px 3px 0;cursor:pointer}
#kb-phone .kb-side-in button.primary,#kb-phone .kb-side-in .tabs button[aria-pressed=true]{background:#0a84ff;color:#fff}
#kb-phone .kb-side-in .tabs{display:flex;flex-wrap:wrap;gap:4px;margin:6px 0}
#kb-phone .kb-side-in input,#kb-phone .kb-side-in select{background:#1c1c1e;color:inherit;border:0;border-radius:8px;padding:6px 8px;font:inherit}
#kb-phone .toast{position:absolute;left:5%;right:5%;top:calc(var(--pw,390px) * .14);z-index:6;border-radius:16px;background:rgba(44,44,46,.96);padding:12px 14px;font-size:15px;box-shadow:0 8px 24px rgba(0,0,0,.4);cursor:pointer}
`;

export function createPhone(api) {
  const doc = globalThis.document;
  if (!doc.getElementById("kb-phone-css")) doc.head.append(h("style", { id: "kb-phone-css", textContent: PHONE_CSS }));
  const el = h("div", { id: "kb-phone", className: "away", role: "dialog", "aria-label": "Your phone" });
  el.hidden = true;
  const sbar = h("div", { className: "sbar" }, h("span", { className: "time" }), h("span", { className: "icons", innerHTML: SIGNAL }));
  const body = h("div", { className: "body" });
  const homebar = h("div", { className: "homebar", title: "Drag up to close the app and go home (on the home screen: put the phone away)", role: "button", "aria-label": "Home" }, h("i"));
  el.append(h("div", { className: "scr" }, h("div", { className: "notch" }), sbar, body, homebar));
  doc.body.append(el);
  const ui = { open: false, app: null, appId: null, loaded: new Map(), timer: null, toastAt: 0, opening: null };

  function fit() {
    const s = phoneSize(globalThis.innerWidth || 1200, globalThis.innerHeight || 800);
    el.style.setProperty("--pw", `${s.w}px`); el.style.setProperty("--ph", `${s.h}px`);
  }
  globalThis.addEventListener?.("resize", () => { if (ui.open) fit(); });

  const phone = {
    api, el, h,
    //: Out of the pocket, to ``app`` (or the home screen) with ``opts`` for it.
    async open(appId = null, opts = {}) {
      fit();
      if (!ui.open) {
        ui.open = true; el.hidden = false;
        // (One frame hidden away, then the move up: the transition needs a start.)
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        el.classList.remove("away");
        ui.timer = setInterval(() => tick(), 1000);
        api.onOpen?.();
      }
      // (Taken out, it is on its home screen with its apps: the app last used is closed, as a
      // phone's is when it is picked up again. Asked for an app -- the money pill, a notice -- it
      // opens that.)
      if (appId) await phone.show(appId, opts); else home(true);
      tick();
    },
    //: Back into the pocket.
    close() {
      if (!ui.open) return;
      ui.open = false;
      el.classList.add("away");
      clearInterval(ui.timer); ui.timer = null;
      try { ui.app?.hide?.(); } catch (error) { console.warn("kerbside: phone app", error); }
      setTimeout(() => { if (!ui.open) el.hidden = true; }, 340);
      api.onClose?.();
    },
    toggle(appId = null) { if (ui.open && (!appId || ui.appId === appId)) phone.close(); else phone.open(appId); },
    isOpen: () => ui.open,
    appId: () => ui.appId,
    //: An app on the screen (loaded the first time).
    async show(appId, opts = {}) {
      const def = APPS.find((a) => a.id === appId);
      if (!def) return home();
      if (ui.app && ui.appId !== appId) { try { ui.app.hide?.(); } catch (error) { console.warn("kerbside: phone app", error); } }
      let app = ui.loaded.get(appId);
      if (!app) {
        const mod = await def.load();
        app = mod.createApp(phone);
        ui.loaded.set(appId, app);
      }
      ui.app = app; ui.appId = appId;
      const view = h("div", { className: "appv" });
      body.replaceChildren(view);
      app.show(view, opts);
    },
    home,
    //: A word over the screen for a moment (a tap opens ``app``).
    toast(text, appId = null) {
      const t = h("div", { className: "toast", onclick: () => { t.remove(); if (appId) phone.show(appId); } }, text);
      el.querySelector(".scr").append(t);
      setTimeout(() => t.remove(), 3500);
    },
    redraw: () => drawApp(true),
  };
  // The bar at the foot: pressed and dragged up, the app goes back into its icon (closeGesture).
  homebar.onclick = (e) => { if (gesture.moved) { e.preventDefault(); return; } if (ui.appId) closeApp(); else phone.close(); };
  const gesture = closeGesture();

  function home(arrive = false) {
    try { ui.app?.hide?.(); } catch (error) { console.warn("kerbside: phone app", error); }
    ui.app = null; ui.appId = null;
    const screen = homeScreen();
    if (arrive) { screen.classList.add("arrive"); ui.arrivedAt = performance.now(); }
    body.replaceChildren(screen);
  }
  //: The app back into its icon on the home screen (the end of the swipe, or a tap on the bar).
  function closeApp(view = body.querySelector(".appv"), under = null) {
    const appId = ui.appId;
    if (!appId || !view) return home();
    if (!under) { under = homeScreen(); under.classList.add("under"); body.prepend(under); view.classList.add("lifted"); }
    const icon = under.querySelector(`.app[data-app="${appId}"] .ic`);
    const vr = view.getBoundingClientRect(), ir = icon?.getBoundingClientRect();
    view.classList.add("flying");
    if (ir && vr.width) {
      const k = ir.width / vr.width;
      const tx = ir.left + ir.width / 2 - (vr.left + vr.width / 2), ty = ir.top + ir.height / 2 - (vr.top + vr.height / 2);
      view.style.transform = `translate(${tx}px,${ty}px) scale(${k})`;
    } else view.style.transform = "translateY(-40%) scale(.2)";
    view.style.opacity = "0";
    view.style.borderRadius = "40%";
    let done = false;
    const finish = () => { if (done) return; done = true; home(); };
    view.addEventListener("transitionend", finish, { once: true });
    setTimeout(finish, 360);
  }
  //: Pressing the bar and dragging up. The app follows the finger and shrinks, the home screen
  //: behind it; let go past CLOSE_SWIPE (a share of the phone's height) or flicked up and the app
  //: closes into its icon, short of it and it settles back. On the home screen the swipe puts the
  //: phone away.
  function closeGesture() {
    const g = { moved: false, id: null, y0: 0, t0: 0, view: null, under: null, dy: 0 };
    const H = () => el.getBoundingClientRect().height || 800;
    const lift = (dy) => {
      const p = Math.min(1, dy / (H() * 0.45));
      if (g.view) {
        g.view.style.transform = `translateY(${-dy * 0.6}px) scale(${1 - 0.45 * p})`;
        g.view.style.borderRadius = `calc(var(--pw,390px) * ${(0.1 + 0.1 * p).toFixed(3)})`;
      } else el.style.transform = `translateY(${-dy * 0.35}px)`;
    };
    homebar.addEventListener("pointerdown", (e) => {
      if (!ui.open || e.button > 0) return;
      g.id = e.pointerId; g.y0 = e.clientY; g.t0 = performance.now(); g.moved = false; g.dy = 0;
      g.view = ui.appId ? body.querySelector(".appv") : null; g.under = null;
      homebar.classList.add("held");
      try { homebar.setPointerCapture(e.pointerId); } catch { /* (a synthetic pointer) */ }
    });
    homebar.addEventListener("pointermove", (e) => {
      if (e.pointerId !== g.id) return;
      g.dy = Math.max(0, g.y0 - e.clientY);
      if (!g.moved && g.dy > 6) {
        g.moved = true;
        if (g.view) {
          g.under = homeScreen(); g.under.classList.add("under"); body.prepend(g.under);
          g.view.classList.remove("settling", "flying"); g.view.classList.add("lifted");
        }
      }
      if (g.moved) lift(g.dy);
      // Past the little way up: closed now, while the finger is still down.
      if (g.moved && g.dy > reach()) { g.id = null; homebar.classList.remove("held"); commit(); setTimeout(() => { g.moved = false; }, 0); }
    });
    const reach = () => Math.max(CLOSE_SWIPE_PX, H() * CLOSE_SWIPE);
    const commit = () => { if (g.view) closeApp(g.view, g.under); else { el.style.transform = ""; phone.close(); } };
    const end = (e) => {
      if (e.pointerId !== g.id) return;
      g.id = null; homebar.classList.remove("held");
      if (!g.moved) return;
      const fast = g.dy / Math.max(1, performance.now() - g.t0) > 0.6;
      const enough = g.dy > reach() || (fast && g.dy > 12);
      if (g.view) {
        if (enough && e.type === "pointerup") commit();
        else {
          const view = g.view, under = g.under;
          view.classList.add("settling"); view.style.transform = ""; view.style.borderRadius = "";
          setTimeout(() => { view.classList.remove("settling", "lifted"); under?.remove(); }, 230);
        }
      } else {
        el.style.transform = "";
        if (enough && e.type === "pointerup") commit();
      }
      // (The click that follows a drag is not a tap.)
      setTimeout(() => { g.moved = false; }, 0);
    };
    homebar.addEventListener("pointerup", end);
    homebar.addEventListener("pointercancel", end);
    return g;
  }
  function homeScreen() {
    const t = api.clock?.() || { time: "", date: "" };
    const badges = api.badges?.() || {};
    const goal = api.objective?.();
    const money = api.money?.();
    const apps = h("div", { className: "apps" }, ...APPS.map((a) => {
      const b = h("button", { type: "button", className: "app", style: `--i:${APPS.indexOf(a)}`, "data-app": a.id, onclick: () => phone.show(a.id), "aria-label": `${a.name}${badges[a.id] ? `, ${badges[a.id]} new` : ""}` },
        h("span", { className: "ic", style: `background:${a.tint}`, innerHTML: glyph(a.id) }), a.name, badges[a.id] ? h("em", {}, String(Math.min(99, badges[a.id]))) : null);
      return b;
    }));
    const widgets = [];
    if (money) widgets.push(h("button", { type: "button", className: "widget", onclick: () => phone.show("finances") }, h("small", {}, "Wallet"), h("div", { className: "money" }, h("b", {}, money.balance), h("span", { style: "opacity:.85" }, `${money.cash} cash`), money.owed ? h("span", { style: "color:#ff9f0a" }, `owed ${money.owed}`) : h("span", { style: "opacity:.7" }, money.where || ""))));
    if (goal) widgets.push(h("button", { type: "button", className: "widget", onclick: () => phone.show("maps", { focus: goal }) }, h("small", {}, "Next"), h("b", {}, goal.label), Number.isFinite(goal.d) ? h("span", { style: "opacity:.75;font-size:14px" }, goal.dText) : null));
    return h("div", { className: "home" }, h("div", { className: "clock" }, h("b", {}, t.time), h("span", {}, t.date)), ...widgets, apps, h("div", { className: "dock" }, "Swipe up from the bar to close an app · T or Esc puts the phone away"));
  }
  function drawApp(force = false) { if (ui.open && ui.app) { try { ui.app.draw?.(force); } catch (error) { console.warn("kerbside: phone app", error); } } }
  //: Each second while it is out: the clock, the home screen's figures, the app's live parts.
  function tick() {
    if (!ui.open) return;
    const t = api.clock?.();
    if (t) sbar.querySelector(".time").textContent = t.time;
    // (Not while an app is being swiped away over it.)
    // (Nor while its icons are still coming up.)
    if (!ui.app) { if (!body.querySelector(".appv") && performance.now() - (ui.arrivedAt || 0) > 700) body.replaceChildren(homeScreen()); return; }
    drawApp(false);
  }
  globalThis.addEventListener?.("keydown", (e) => {
    if (!ui.open || e.defaultPrevented) return;
    if (e.key === "Escape") { e.preventDefault(); if (ui.app?.back?.()) return; phone.close(); }
  });
  return phone;
}

const SIGNAL = '<svg viewBox="0 0 18 12"><rect x="0" y="8" width="3" height="4" rx="1"/><rect x="5" y="5.5" width="3" height="6.5" rx="1"/><rect x="10" y="3" width="3" height="9" rx="1"/><rect x="15" y="0" width="3" height="12" rx="1"/></svg>'
  + '<svg viewBox="0 0 26 12"><rect x="0.5" y="0.5" width="22" height="11" rx="3" fill="none" stroke="#f5f5f7" opacity=".5"/><rect x="2" y="2" width="16" height="8" rx="1.6"/><rect x="23.5" y="4" width="2" height="4" rx="1" opacity=".5"/></svg>';
