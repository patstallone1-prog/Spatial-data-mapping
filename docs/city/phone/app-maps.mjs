// Maps: the district on one canvas, drawn from its own streets, buildings, parks and water
// (map-layers.mjs); you and the way you face; every task where it is, a tap telling what it is;
// search; ways there on foot, by bicycle, bus, car or taxi with their lines and times
// (routes.mjs); a taxi called, coming, waiting and carrying you, live; and Go, which lays the way
// in the street once the phone is put away (phone-guide.mjs).
//
// Drawn only while it is on the phone's screen: four times a second for what moves (you, the
// taxi), at once when dragged or zoomed. Layers are made once (the district does not change while
// you play) and kept.

import { button, h, keep, note } from "./ui.mjs";
import { PIN, buildLayers, fitView, pinAt, pinOf, shortName, toScreen, toWorld, zoomAt } from "./map-layers.mjs";
import { metresText, minutesText } from "./routes.mjs";

const MODE = {
  walk: { name: "Walk", colour: "#0a84ff", dash: [2, 7], icon: "M12 5a2 2 0 1 0 0-.1M10 22l2-7 3 3v4M8 12l3-3 3 2 3 1M11 9l-1 5" },
  bike: { name: "Bike", colour: "#30d158", dash: null, icon: "M6 17a3 3 0 1 0 0-.1M18 17a3 3 0 1 0 0-.1M6 17l4-7h5l3 7M10 10l-1-3H7M14 10l1-3" },
  bus: { name: "Bus", colour: "#ff453a", dash: null, icon: "M6 4h12v13H6zM6 11h12M8 20v-3M16 20v-3M9 14h.01M15 14h.01" },
  drive: { name: "Drive", colour: "#0a84ff", dash: null, icon: "M5 15l1.5-5h11l1.5 5v3H5zM7 18v1M17 18v1" },
  taxi: { name: "Taxi", colour: "#ffd60a", dash: null, icon: "M5 15l1.5-5h11l1.5 5v3H5zM9 7h6v3H9z" },
};
const CSS = `
#kb-phone .map{position:relative;flex:1;min-height:0;background:#1c1d21;overflow:hidden;touch-action:none}
#kb-phone .map canvas{position:absolute;inset:0;width:100%;height:100%;cursor:grab}
#kb-phone .map .mtop{position:absolute;left:10px;right:10px;top:4px;display:flex;gap:8px;z-index:2}
#kb-phone .map .mtop input{flex:1;background:rgba(28,28,30,.94);box-shadow:0 4px 14px rgba(0,0,0,.35)}
#kb-phone .map .mbtns{position:absolute;right:10px;top:56px;display:flex;flex-direction:column;border-radius:12px;overflow:hidden;background:rgba(28,28,30,.94);z-index:2;box-shadow:0 4px 14px rgba(0,0,0,.35)}
#kb-phone .map .mbtns button{width:44px;height:44px;border:0;background:none;color:#0a84ff;font:500 22px/1 -apple-system,system-ui,sans-serif;cursor:pointer;border-top:1px solid #2c2c2e}
#kb-phone .map .mbtns button:first-child{border-top:0}
#kb-phone .map .mbtns button[aria-pressed=true]{color:#fff;background:#0a84ff}
#kb-phone .msheet{position:absolute;left:0;right:0;bottom:0;z-index:3;max-height:58%;overflow:auto;background:rgba(28,28,30,.97);border-radius:18px 18px 0 0;padding:8px 14px 14px;box-shadow:0 -6px 24px rgba(0,0,0,.4);scrollbar-width:none}
#kb-phone .msheet::-webkit-scrollbar{display:none}
#kb-phone .msheet .grab{width:38px;height:5px;border-radius:3px;background:#48484a;margin:0 auto 8px}
#kb-phone .msheet h3{margin:4px 0 2px;font:700 19px/1.25 -apple-system,system-ui,sans-serif}
#kb-phone .msheet .sub{color:#8e8e93;font-size:14px;margin:0 0 8px}
#kb-phone .msheet .kind{display:inline-flex;align-items:center;gap:6px;font:700 12px/1 -apple-system,system-ui,sans-serif;text-transform:uppercase;letter-spacing:.05em;padding:5px 9px;border-radius:999px;color:#fff}
#kb-phone .msheet .acts{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}
#kb-phone .msheet .acts .pb{flex:1;min-width:40%}
#kb-phone .mlist{display:flex;flex-direction:column}
#kb-phone .mitem{display:flex;align-items:center;gap:12px;border:0;background:none;color:inherit;font:inherit;text-align:left;padding:10px 2px;border-top:1px solid #2c2c2e;cursor:pointer;width:100%}
#kb-phone .mitem:first-child{border-top:0}
#kb-phone .mitem .ic{flex:none;width:36px;height:36px;border-radius:50%;display:grid;place-items:center}
#kb-phone .mitem .ic svg{width:20px;height:20px}
#kb-phone .mitem .tx{flex:1;min-width:0}#kb-phone .mitem .tx b{display:block;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#kb-phone .mitem .tx small{display:block;color:#8e8e93;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#kb-phone .mitem .rt{color:#8e8e93;font-size:14px;text-align:right;white-space:nowrap}
#kb-phone .mitem.on{background:#2c2c2e;border-radius:12px;border-top-color:transparent}
#kb-phone .mitem .rt b{display:block;color:#f5f5f7;font-size:16px}
#kb-phone .mitem .best{color:#30d158;font-size:12px;font-weight:700}
#kb-phone .legs{margin:8px 0 0;padding:0;list-style:none}
#kb-phone .legs li{display:flex;gap:10px;padding:6px 0;font-size:15px}
#kb-phone .legs li i{flex:none;width:10px;border-radius:5px;margin:3px 0}
#kb-phone .live{display:flex;align-items:baseline;gap:10px}#kb-phone .live b{flex:none;white-space:nowrap;font:700 30px/1 -apple-system,system-ui,sans-serif;color:#ffd60a}
`;
const ico = (path, colour = "#fff") => `<svg viewBox="0 0 24 24" fill="none" stroke="${colour}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;

export function createApp(phone) {
  const { api } = phone;
  const doc = globalThis.document;
  if (!doc.getElementById("kb-phone-maps-css")) doc.head.append(h("style", { id: "kb-phone-maps-css", textContent: CSS }));
  let layers = null;
  const st = { v: null, follow: true, sheet: "browse", pin: null, dest: null, options: null, mode: null, query: "", el: null, canvas: null, sheetEl: null, timer: null, raf: 0, pins: [], pinsAt: 0, ptr: new Map(), moved: 0, lastTaxi: "" };
  const pinPaths = new Map();
  const pathOf = (d) => { if (!pinPaths.has(d)) pinPaths.set(d, new Path2D(d)); return pinPaths.get(d); };

  // ---- the canvas -------------------------------------------------------------------------------
  function ensureLayers() {
    if (layers) return layers;
    const data = api.mapData();
    layers = buildLayers(data);
    return layers;
  }
  function size() {
    const c = st.canvas, r = c.getBoundingClientRect(), dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const W = Math.max(1, Math.round(r.width)), H = Math.max(1, Math.round(r.height));
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    if (!st.v) {
      const me = api.me();
      st.v = { cx: me.x, cz: me.z, s: 1.1, W, H };
    }
    st.v.W = W; st.v.H = H; st.dpr = dpr;
  }
  function request() { if (!st.raf && st.canvas) st.raf = requestAnimationFrame(() => { st.raf = 0; paint(); }); }
  function paint() {
    if (!st.canvas || !st.canvas.isConnected) return;
    const L = ensureLayers();
    size();
    const v = st.v, g = st.canvas.getContext("2d"), dpr = st.dpr;
    const me = api.me();
    if (st.follow) { v.cx = me.x; v.cz = me.z + (st.sheetEl ? Math.min(v.H * 0.18, st.sheetEl.offsetHeight * 0.45) / v.s : 0); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = "#1c1d21"; g.fillRect(0, 0, v.W, v.H);
    // The layers, in metres.
    g.setTransform(dpr * v.s, 0, 0, dpr * v.s, dpr * (v.W / 2 - v.cx * v.s), dpr * (v.H / 2 - v.cz * v.s));
    g.fillStyle = "#13324f"; g.fill(L.water);
    g.fillStyle = "#3d3a2e"; g.fill(L.beach);
    g.fillStyle = "#1e3b29"; g.fill(L.parks);
    g.fillStyle = "#26282d"; g.fill(L.lots);
    g.fillStyle = "#32353b"; g.fill(L.piers);
    g.lineCap = "round"; g.lineJoin = "round";
    if (v.s > 0.7) { g.strokeStyle = "#2b2d33"; g.lineWidth = 2.2; g.stroke(L.paths); }
    for (const [w, p] of L.streets) { g.strokeStyle = w >= 16 ? "#5d616b" : "#464a53"; g.lineWidth = w + 1.5 / v.s; g.stroke(p); }
    for (const [w, p] of L.streets) { g.strokeStyle = w >= 16 ? "#7a7f8a" : "#5b6069"; g.lineWidth = w; g.stroke(p); }
    g.fillStyle = "#3a3d44"; g.fill(L.buildings);
    if (v.s > 1.2) { g.strokeStyle = "#4a4d55"; g.lineWidth = 1 / v.s; g.stroke(L.buildings); }
    // The way there: the others faint, the chosen one bold.
    const opt = st.options?.find((o) => o.mode === st.mode);
    if (opt) drawRoute(g, v, opt);
    // Labels and marks, in screen pixels.
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    labels(g, v, L);
    if (st.mode === "bus" && opt?.legs) busStops(g, v, opt);
    const pins = pinsNow();
    for (const p of pins) drawPin(g, v, p, p === st.pin);
    if (st.dest && !pins.includes(st.dest)) drawPin(g, v, st.dest, true);
    const t = api.taxi();
    if (t?.at) drawTaxi(g, v, t.at);
    drawYou(g, v, me);
  }
  function drawRoute(g, v, o) {
    const line = (pts, colour, width, dash) => {
      if (!pts?.length) return;
      g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i += 1) g.lineTo(pts[i][0], pts[i][1]);
      g.strokeStyle = colour; g.lineWidth = width / v.s; g.setLineDash(dash ? dash.map((x) => x / v.s) : []); g.stroke();
    };
    if (o.legs) for (const leg of o.legs) { if (leg.kind === "walk") line(leg.pts, MODE.walk.colour, 5, MODE.walk.dash); else if (leg.kind === "ride") { line(leg.pts, "#000", 9); line(leg.pts, MODE.bus.colour, 6); } }
    else { line(o.pts, "rgba(0,0,0,.55)", 10, null); line(o.pts, MODE[o.mode]?.colour || "#0a84ff", 6, MODE[o.mode]?.dash); }
    g.setLineDash([]);
  }
  function labels(g, v, L) {
    const boxes = [];
    const clear = (x, y, w, hh) => { for (const b of boxes) if (Math.abs(b[0] - x) < (b[2] + w) / 2 && Math.abs(b[1] - y) < (b[3] + hh) / 2) return false; boxes.push([x, y, w, hh]); return true; };
    g.textAlign = "center"; g.textBaseline = "middle";
    if (v.s > 0.25) {
      g.font = "600 12px -apple-system,system-ui,sans-serif";
      for (const p of L.parkNames) {
        if (p.size * v.s < 50) continue;
        const [x, y] = toScreen(v, p.x, p.z);
        if (x < -80 || y < -20 || x > v.W + 80 || y > v.H + 20) continue;
        const w = g.measureText(p.name).width;
        if (!clear(x, y, w + 8, 16)) continue;
        g.fillStyle = "#5bd28a"; g.fillText(p.name, x, y);
      }
    }
    if (v.s < 0.55) return;
    g.font = `500 ${v.s > 2 ? 13 : 11}px -apple-system,system-ui,sans-serif`;
    const said = new Map();
    for (const l of L.labels) {
      if (l.len * v.s < 60 || (said.get(l.name) || 0) >= 2) continue;
      const [x, y] = toScreen(v, l.x, l.z);
      if (x < 20 || y < 60 || x > v.W - 20 || y > v.H - 20) continue;
      const text = shortName(l.name), w = g.measureText(text).width;
      const bw = Math.abs(Math.cos(l.angle)) * w + 14, bh = Math.abs(Math.sin(l.angle)) * w + 14;
      if (!clear(x, y, bw, bh)) continue;
      said.set(l.name, (said.get(l.name) || 0) + 1);
      g.save(); g.translate(x, y); g.rotate(l.angle);
      g.lineWidth = 3; g.strokeStyle = "#1c1d21"; g.strokeText(text, 0, 0);
      g.fillStyle = "#c7c7cc"; g.fillText(text, 0, 0);
      g.restore();
    }
  }
  function busStops(g, v, o) {
    const ride = o.legs.find((l) => l.kind === "ride");
    for (const leg of [o.legs[0], ride]) {
      const p = leg?.pts?.[leg.pts.length - 1];
      if (!p) continue;
    }
    for (const name of [o.board, o.alight]) {
      const s = (api.stops?.() || []).find((x) => x.name === name);
      if (!s) continue;
      const [x, y] = toScreen(v, s.x, s.z);
      g.beginPath(); g.arc(x, y, 7, 0, Math.PI * 2); g.fillStyle = "#fff"; g.fill(); g.lineWidth = 3; g.strokeStyle = MODE.bus.colour; g.stroke();
    }
  }
  function drawPin(g, v, p, on) {
    const [x, y] = toScreen(v, p.x, p.z);
    if (x < -30 || y < -40 || x > v.W + 30 || y > v.H + 30) return;
    const P = pinOf(p.kind), r = on ? 15 : 12;
    g.save(); g.translate(x, y - r - 4);
    g.beginPath(); g.moveTo(-5, r - 3); g.lineTo(0, r + 5); g.lineTo(5, r - 3); g.fillStyle = P.colour; g.fill();
    g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fillStyle = P.colour; g.fill(); g.lineWidth = 2; g.strokeStyle = "#fff"; g.stroke();
    const k = (r * 1.3) / 24; g.scale(k, k); g.translate(-12, -12);
    g.lineWidth = 2.2; g.strokeStyle = "#fff"; g.lineCap = "round"; g.lineJoin = "round"; g.stroke(pathOf(P.path));
    g.restore();
  }
  function drawTaxi(g, v, t) {
    const [x, y] = toScreen(v, t.x, t.z);
    g.save(); g.translate(x, y); g.rotate(Math.atan2(-Math.cos(t.yaw || 0), -Math.sin(t.yaw || 0)));
    const L = Math.max(14, 4.6 * v.s), W = Math.max(8, 1.9 * v.s);
    g.fillStyle = "#ffd60a"; g.strokeStyle = "#000"; g.lineWidth = 1.5;
    g.beginPath(); g.roundRect?.(-L / 2, -W / 2, L, W, 3) || g.rect(-L / 2, -W / 2, L, W); g.fill(); g.stroke();
    g.fillStyle = "#222"; g.fillRect(L / 8, -W / 2 + 2, L / 5, W - 4);
    g.restore();
  }
  function drawYou(g, v, me) {
    const [x, y] = toScreen(v, me.x, me.z);
    const a = Math.atan2(-Math.cos(me.yaw), -Math.sin(me.yaw));
    const cone = g.createRadialGradient(x, y, 4, x, y, 46);
    cone.addColorStop(0, "rgba(10,132,255,.55)"); cone.addColorStop(1, "rgba(10,132,255,0)");
    g.beginPath(); g.moveTo(x, y); g.arc(x, y, 46, a - 0.5, a + 0.5); g.closePath(); g.fillStyle = cone; g.fill();
    g.beginPath(); g.arc(x, y, 9, 0, Math.PI * 2); g.fillStyle = "#fff"; g.fill();
    g.beginPath(); g.arc(x, y, 6.5, 0, Math.PI * 2); g.fillStyle = "#0a84ff"; g.fill();
  }
  //: The task spots, asked again every couple of seconds (they change as the day goes).
  function pinsNow() {
    const now = performance.now();
    if (now - st.pinsAt > 2000) { st.pins = api.tasks() || []; st.pinsAt = now; }
    return st.pins;
  }

  // ---- touch, drag, zoom -----------------------------------------------------------------------
  function wire(c) {
    c.addEventListener("pointerdown", (e) => { c.setPointerCapture(e.pointerId); st.ptr.set(e.pointerId, [e.offsetX, e.offsetY]); st.moved = 0; st.pinch = null; });
    c.addEventListener("pointermove", (e) => {
      const was = st.ptr.get(e.pointerId);
      if (!was) return;
      const now = [e.offsetX, e.offsetY];
      if (st.ptr.size === 2) {
        const [a, b] = [...st.ptr.values()], other = a === was ? b : a;
        const d0 = Math.hypot(was[0] - other[0], was[1] - other[1]), d1 = Math.hypot(now[0] - other[0], now[1] - other[1]);
        if (d0 > 4) st.v = zoomAt(st.v, d1 / d0, (now[0] + other[0]) / 2, (now[1] + other[1]) / 2);
      } else {
        st.v.cx -= (now[0] - was[0]) / st.v.s; st.v.cz -= (now[1] - was[1]) / st.v.s;
      }
      st.moved += Math.hypot(now[0] - was[0], now[1] - was[1]);
      if (st.moved > 4) { st.follow = false; drawButtons(); }
      st.ptr.set(e.pointerId, now);
      request();
    });
    const up = (e) => {
      const was = st.ptr.get(e.pointerId);
      st.ptr.delete(e.pointerId);
      if (!was || st.moved > 6 || st.ptr.size) return;
      tap(was[0], was[1]);
    };
    c.addEventListener("pointerup", up); c.addEventListener("pointercancel", (e) => st.ptr.delete(e.pointerId));
    c.addEventListener("wheel", (e) => { e.preventDefault(); st.v = zoomAt(st.v, Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY); st.follow = false; drawButtons(); request(); }, { passive: false });
  }
  function tap(px, py) {
    const p = pinAt(st.v, pinsNow(), px, py);
    if (p) { select(p); return; }
    // Anywhere else: what is there (a building, a street), to go to.
    const [x, z] = toWorld(st.v, px, py);
    const place = api.placeAt?.(x, z);
    select(place ? { ...place, kind: "place" } : { kind: "place", label: api.wordsAt?.(x, z) || "Dropped pin", x, z });
  }
  function select(p) { st.pin = p; st.sheet = "pin"; st.options = null; st.mode = null; drawSheet(); request(); }

  // ---- the sheet at the foot -------------------------------------------------------------------
  const dText = (x, z) => { const me = api.me(); return metresText(Math.hypot(x - me.x, z - me.z)); };
  function drawSheet() {
    if (!st.sheetEl) return;
    const t = api.taxi();
    if (t?.phase && st.sheet !== "directions" && st.sheet !== "pin") st.sheet = "taxi";
    if (!t?.phase && st.sheet === "taxi") st.sheet = "browse";
    const out = [h("div", { className: "grab" })];
    if (st.sheet === "pin" && st.pin) out.push(...pinSheet(st.pin));
    else if (st.sheet === "directions" && st.dest) out.push(...directionsSheet());
    else if (st.sheet === "taxi" && t?.phase) out.push(...taxiSheet(t));
    else out.push(...browseSheet());
    st.sheetEl.replaceChildren(...out);
  }
  function browseSheet() {
    const out = [];
    const g = api.guideState?.();
    if (g) out.push(h("div", { className: "pcard", style: "margin-top:0" }, h("b", {}, `Going to ${g.label}`), h("p", { className: "sub" }, `${MODE[g.mode]?.name || "Walk"} · ${g.left || ""}`),
      h("div", { className: "acts" }, button("End route", () => { api.stopGuide(); drawSheet(); request(); }, "danger"))));
    const q = st.query.trim();
    if (q.length > 1) {
      const found = api.search(q);
      out.push(h("h3", {}, `Places for “${q}”`));
      out.push(found.length ? h("div", { className: "mlist" }, ...found.map((p) => item(pinOf("place"), p.label, p.sub, dText(p.x, p.z), () => { select({ ...p, kind: "place" }); st.follow = false; centreOn(p.x, p.z); }))) : note("Nothing by that name in the district."));
      return out;
    }
    const pins = pinsNow().slice().sort((a, b) => (a.order ?? 9) - (b.order ?? 9) || a.d - b.d);
    out.push(h("h3", {}, pins.length ? "Your tasks and work near you" : "Nothing to do on the map just now"));
    if (!pins.length) out.push(note("The task board's work, your job, deliveries, errands, interviews and court dates show here and on the map."));
    out.push(h("div", { className: "mlist" }, ...pins.slice(0, 24).map((p) => item(pinOf(p.kind), p.label, `${pinOf(p.kind).name}${p.sub ? ` · ${p.sub}` : ""}`, dText(p.x, p.z), () => { select(p); st.follow = false; centreOn(p.x, p.z); }))));
    return out;
  }
  function item(P, title, sub, right, onclick, on = false) {
    return h("button", { type: "button", className: `mitem${on ? " on" : ""}`, onclick }, h("span", { className: "ic", style: `background:${P.colour}`, innerHTML: ico(P.path) }),
      h("span", { className: "tx" }, h("b", {}, title), sub ? h("small", {}, sub) : null), right instanceof Node ? right : h("span", { className: "rt" }, right));
  }
  function pinSheet(p) {
    const P = pinOf(p.kind);
    const out = [h("span", { className: "kind", style: `background:${P.colour}` }, P.name), h("h3", {}, p.label), h("p", { className: "sub" }, [p.sub, dText(p.x, p.z)].filter(Boolean).join(" · "))];
    if (p.steps?.length) out.push(h("ol", { className: "legs", style: "padding-left:18px;list-style:decimal" }, ...p.steps.slice(0, 6).map((s) => h("li", { style: "display:list-item" }, s))));
    const acts = [button("Directions", () => directions(p), "primary")];
    if (p.take) acts.push(button("Take it", async () => { const r = await p.take(); if (r?.ok !== false) { st.pinsAt = 0; st.sheet = "browse"; drawSheet(); request(); } }, ""));
    acts.push(button("Close", () => { st.pin = null; st.sheet = "browse"; drawSheet(); request(); }, "ghost"));
    out.push(h("div", { className: "acts" }, ...acts));
    return out;
  }
  function directions(p) {
    st.dest = { ...p, kind: p.kind === "place" ? "place" : p.kind };
    st.options = api.routes({ x: p.x, z: p.z }) || [];
    st.mode = (st.options.find((o) => o.best) || st.options[0])?.mode || null;
    st.sheet = "directions"; st.follow = false;
    fitTo([[api.me().x, api.me().z], [p.x, p.z]]);
    drawSheet(); request();
  }
  function directionsSheet() {
    const out = [h("h3", {}, `To ${st.dest.label}`)];
    if (!st.options.length) { out.push(note("No way there along the streets from here.")); out.push(h("div", { className: "acts" }, button("Back", () => { st.sheet = "pin"; drawSheet(); }, ""))); return out; }
    out.push(h("div", { className: "mlist" }, ...st.options.map((o) => {
      const M = MODE[o.mode];
      const right = h("span", { className: "rt" }, h("b", {}, minutesText(o.seconds)), o.mode === "taxi" ? `≈ ${api.fmt(o.fare)}` : o.mode === "bus" ? `Muni ${o.route}` : metresText(o.metres));
      const sub = o.mode === "bus" ? `${o.board} → ${o.alight}` : o.mode === "drive" ? (o.own ? "your car" : "you have no car here") : o.mode === "taxi" ? `comes in ${minutesText(o.comes)}` : o.mode === "bike" ? (o.own ? "your bicycle" : "") : "";
      const el = item({ colour: M.colour === "#ffd60a" ? "#b38f00" : M.colour, path: M.icon }, `${M.name}${o.best ? "  " : ""}`, sub, right, () => { st.mode = o.mode; drawSheet(); request(); }, o.mode === st.mode);
      if (o.best) el.querySelector(".tx b").append(h("span", { className: "best" }, " FASTEST"));
      return el;
    })));
    const o = st.options.find((x) => x.mode === st.mode);
    if (o?.mode === "bus") {
      const colour = { walk: MODE.walk.colour, wait: "#8e8e93", ride: MODE.bus.colour };
      out.push(h("ul", { className: "legs" }, ...o.legs.map((l) => h("li", {}, h("i", { style: `background:${colour[l.kind]}` }),
        h("span", {}, l.kind === "walk" ? `Walk ${minutesText(l.seconds)}${l.to ? ` to ${l.to}` : " to the door"}` : l.kind === "wait" ? `Next ${l.route} at ${l.at} ${l.seconds < 30 ? "now" : `in ${minutesText(l.seconds)}`}` : `Ride the ${l.route}${l.toward ? ` toward ${l.toward}` : ""} ${minutesText(l.seconds)}, ${l.stops + 1} stop${l.stops ? "s" : ""}, off at ${l.to}`)))));
      const next = api.nextBuses?.(o.board) || [];
      if (next.length) out.push(note(`At ${o.board}: ${next.map((b) => `${b.route} ${b.next.map((n) => (n.wait < 30 ? "now" : `${Math.ceil(n.wait / 60)} min`)).join(", ")}`).join(" · ")}`));
    }
    const acts = [];
    if (o?.mode === "taxi") acts.push(button(`Call a taxi · ≈ ${api.fmt(o.fare)}`, async () => { const r = await api.callTaxi({ name: st.dest.label, x: st.dest.x, z: st.dest.z, km: o.km }); if (r?.ok !== false) { st.sheet = "taxi"; st.follow = true; drawSheet(); request(); } }, "primary"));
    else if (o) acts.push(button("Go", () => { api.guide({ ...st.dest }, o); phone.close(); }, "primary"));
    if (o?.mode === "walk") acts.push(button("Walk me there", () => { api.walkThere(st.dest.x, st.dest.z, st.dest.label); api.guide({ ...st.dest }, o); phone.close(); }, ""));
    acts.push(button("Back", () => { st.sheet = st.pin ? "pin" : "browse"; st.options = null; st.mode = null; drawSheet(); request(); }, "ghost"));
    out.push(h("div", { className: "acts" }, ...acts));
    return out;
  }
  function taxiSheet(t) {
    const words = { coming: "Your taxi is on its way", waiting: "Your taxi is here", riding: "On the way" };
    const out = [h("span", { className: "kind", style: "background:#b38f00" }, "Taxi"), h("h3", {}, words[t.phase] || "Taxi")];
    if (t.phase === "coming") out.push(h("div", { className: "live" }, h("b", {}, minutesText(t.etaS)), h("span", { className: "sub" }, `${metresText(t.left)} away · to ${t.dest?.name || "your stop"}`)), note("Wait at the kerb: it pulls up beside you. Enter gets in."));
    if (t.phase === "waiting") out.push(h("div", { className: "live" }, h("b", {}, `${Math.max(0, Math.ceil(t.waitLeft))} s`), h("span", { className: "sub" }, "it waits for you, no longer")), note("At the kerb beside you: Enter to get in."));
    if (t.phase === "riding") out.push(h("div", { className: "live" }, h("b", {}, minutesText(t.etaS)), h("span", { className: "sub" }, `${metresText(t.left)} to ${t.dest?.name || "your stop"}`)), note(`On the meter: ${api.fmt(t.fare)} so far. Enter gets out early.`));
    const acts = [];
    if (t.phase !== "riding") acts.push(button("Cancel the taxi", async () => { await api.cancelTaxi(); st.sheet = "browse"; drawSheet(); request(); }, "danger"));
    acts.push(button(st.follow ? "Following" : "Follow", () => { st.follow = true; drawButtons(); request(); }, ""));
    out.push(h("div", { className: "acts" }, ...acts));
    return out;
  }
  function centreOn(x, z) { st.v.cx = x; st.v.cz = z + (st.sheetEl ? st.sheetEl.offsetHeight * 0.4 / st.v.s : 0); request(); }
  function fitTo(pts) {
    if (!st.v) return;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const [x, z] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const sheet = st.sheetEl ? Math.min(st.v.H * 0.5, 280) : 0;
    const f = fitView([x0 - 60, z0 - 60, x1 + 60, z1 + 60], st.v.W, Math.max(120, st.v.H - sheet - 60));
    st.v.cx = f.cx; st.v.cz = f.cz + (sheet / 2) / f.s; st.v.s = Math.min(3, f.s);
  }
  let btns = null;
  function drawButtons() {
    if (!btns) return;
    btns.replaceChildren(
      h("button", { type: "button", title: "Where you are", "aria-label": "Where you are", "aria-pressed": String(st.follow), onclick: () => { st.follow = true; drawButtons(); request(); } }, "◎"),
      h("button", { type: "button", title: "Closer", "aria-label": "Zoom in", onclick: () => { st.v = zoomAt(st.v, 1.5, st.v.W / 2, st.v.H / 2); request(); } }, "+"),
      h("button", { type: "button", title: "Further", "aria-label": "Zoom out", onclick: () => { st.v = zoomAt(st.v, 1 / 1.5, st.v.W / 2, st.v.H / 2); request(); } }, "−"),
      h("button", { type: "button", title: "The whole district", "aria-label": "The whole district", onclick: () => { const L = ensureLayers(); const f = fitView(L.box, st.v.W, st.v.H); st.v.cx = f.cx; st.v.cz = f.cz; st.v.s = f.s; st.follow = false; drawButtons(); request(); } }, "⤢"));
  }

  return {
    show(el, opts = {}) {
      st.el = el;
      const search = keep(h("input", { type: "search", placeholder: "Search the Marina", value: st.query, "aria-label": "Search places" }));
      search.oninput = () => { st.query = search.value; if (st.sheet !== "browse") st.sheet = "browse"; drawSheet(); };
      st.canvas = h("canvas", { "aria-label": "Map of the district" });
      btns = h("div", { className: "mbtns" });
      st.sheetEl = h("div", { className: "msheet" });
      const map = h("div", { className: "map" }, st.canvas, h("div", { className: "mtop" }, h("button", { type: "button", className: "pb pill", onclick: () => phone.home(), "aria-label": "Home" }, "‹"), search), btns, st.sheetEl);
      el.append(map);
      wire(st.canvas);
      drawButtons();
      if (opts.focus && Number.isFinite(opts.focus.x)) select({ ...opts.focus, kind: opts.focus.kind || "you_go" });
      else if (api.taxi()?.phase) st.sheet = "taxi";
      drawSheet();
      requestAnimationFrame(() => { size(); if (opts.focus && Number.isFinite(opts.focus.x)) centreOn(opts.focus.x, opts.focus.z); request(); });
      // What moves (you, the taxi) four times a second while the map is on the screen.
      st.timer = setInterval(() => {
        const t = api.taxi(), key = t?.phase ? `${t.phase}:${Math.round(t.etaS / 10)}:${Math.round(t.waitLeft || 0)}` : "";
        if (key !== st.lastTaxi) { st.lastTaxi = key; drawSheet(); }
        request();
      }, 250);
    },
    hide() { clearInterval(st.timer); st.timer = null; if (st.raf) cancelAnimationFrame(st.raf); st.raf = 0; st.canvas = null; st.sheetEl = null; btns = null; },
    draw() { /* its own timer while shown */ },
    back() {
      if (st.sheet === "directions") { st.sheet = st.pin ? "pin" : "browse"; st.options = null; st.mode = null; drawSheet(); request(); return true; }
      if (st.sheet === "pin") { st.sheet = "browse"; st.pin = null; drawSheet(); request(); return true; }
      return false;
    },
    //: For the sheet page and tests: the state.
    state: st,
  };
}
export { PIN, MODE };
