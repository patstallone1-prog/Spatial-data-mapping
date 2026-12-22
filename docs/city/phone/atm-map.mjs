// Every cash machine in San Francisco on a map you move about: the Finances app's "Cash machines"
// page (docs/155). The machines and the map under them are OpenStreetMap's (docs/city/atms.json,
// docs/city/sf-map.json: scripts/build_atms.py), fetched the first time the page is opened. Drag,
// pinch or scroll to look round; tap one for what it is and how far, and for the way to it where the
// city you are in reaches it. Drawn only when something moves.
//
// The pure parts are tested in tests/city_atms.test.mjs.

import { button, h, note, row, group } from "./ui.mjs";
import { boxOf, fitView, pinAt, toScreen, zoomAt } from "./map-layers.mjs";

const LON0 = -122.44, LAT0 = 37.76, KX = 111_320 * Math.cos(LAT0 * Math.PI / 180), KZ = 111_320;
//: Longitude and latitude as metres on this map (north is up: -z).
export const flat = ([lon, lat]) => [(lon - LON0) * KX, -(lat - LAT0) * KZ];
const COLOUR = { "Wells Fargo": "#d71e28", "Bank of America": "#e31837", Chase: "#117aca", Citibank: "#0a6ebd", "U.S. Bank": "#0c2074" };
const KIND = { machine: "On the street", bank: "At the bank", inside: "Inside" };

//: Machines whose name or address has ``q`` in it (all of them for none), nearest first to ``me``.
export function findAtms(atms, q = "", me = null) {
  const k = q.trim().toLowerCase();
  const d = (a) => (me ? Math.hypot(a.x - me[0], a.z - me[1]) : 0);
  return atms.filter((a) => !k || `${a.name} ${a.address || ""}`.toLowerCase().includes(k)).map((a) => ({ ...a, d: d(a) })).sort((a, b) => a.d - b.d);
}

const CSS = `
#kb-phone .atmap{position:relative;flex:1;min-height:0;background:#13324f;overflow:hidden;touch-action:none}
#kb-phone .atmap canvas{position:absolute;inset:0;width:100%;height:100%;cursor:grab}
#kb-phone .atmap .zoom{position:absolute;right:10px;top:10px;display:flex;flex-direction:column;border-radius:12px;overflow:hidden;background:rgba(28,28,30,.94)}
#kb-phone .atmap .zoom button{width:44px;height:44px;border:0;border-top:1px solid #3a3a3c;background:none;color:#0a84ff;font:500 22px/1 -apple-system,system-ui,sans-serif;cursor:pointer}
#kb-phone .atmap .zoom button:first-child{border-top:0}
#kb-phone .atmsheet{flex:none;max-height:42%;overflow:auto;padding:4px 14px 14px;background:#1c1c1e}
#kb-phone .atmsheet .acts{display:flex;gap:8px;margin-top:8px}#kb-phone .atmsheet .acts .pb{flex:1}`;

let data = null;
async function fetchMap(api) {
  data ||= Promise.all(["city/atms.json", "city/sf-map.json"].map((f) => fetch(api.asset(f)).then((r) => { if (!r.ok) throw new Error(`${f}: ${r.status}`); return r.json(); })))
    .then(([a, m]) => ({ atms: a.atms.map((x) => { const [px, pz] = flat(x.p); return { ...x, x: px, z: pz }; }),
      land: m.land.map((r) => r.map(flat)), streets: m.streets.map(([c, l]) => [c, l.map(flat)]), names: m.names.map(([n, p]) => [n, flat(p)]) }))
    .catch((e) => { data = null; throw e; });
  return data;
}
const path = (lists, close) => { const p = new Path2D(); for (const l of lists) { l.forEach(([x, z], i) => (i ? p.lineTo(x, z) : p.moveTo(x, z))); if (close) p.closePath(); } return p; };

//: The page, drawn into ``host``. Returns { stop }.
export function atmMap(phone, host) {
  const { api } = phone, doc = globalThis.document;
  if (!doc.getElementById("kb-atm-map")) doc.head.append(h("style", { id: "kb-atm-map", textContent: CSS }));
  const st = { v: null, pick: null, map: null, layers: null, raf: 0, ptr: new Map(), moved: 0, off: false, q: "" };
  const canvas = h("canvas", { "aria-label": "Map of San Francisco's cash machines", role: "img" });
  const zoomBy = (k) => { if (st.v) { st.v = zoomAt(st.v, k, st.v.W / 2, st.v.H / 2, 0.012, 3); ask(); } };
  const here = () => { const [lon, lat] = api.lonLat(); return flat([lon, lat]); };
  const box = h("div", { className: "atmap" }, canvas, h("div", { className: "zoom" }, h("button", { type: "button", "aria-label": "Closer", onclick: () => zoomBy(1.7) }, "+"), h("button", { type: "button", "aria-label": "Further out", onclick: () => zoomBy(1 / 1.7) }, "−"),
    h("button", { type: "button", "aria-label": "Where you are", onclick: () => { const [x, z] = here(); if (st.v) { st.v = { ...st.v, cx: x, cz: z, s: Math.max(st.v.s, 0.35) }; ask(); } } }, "◎")));
  const sheet = h("div", { className: "atmsheet" }, note("Fetching the map…"));
  host.replaceChildren(box, sheet);

  function ask() { if (!st.raf && !st.off) st.raf = requestAnimationFrame(() => { st.raf = 0; paint(); }); }
  function size() {
    const r = box.getBoundingClientRect(), dpr = Math.min(2, globalThis.devicePixelRatio || 1), W = Math.max(1, Math.round(r.width)), H = Math.max(1, Math.round(r.height));
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
    // (The whole city to begin with.)
    if (!st.v) st.v = fitView(boxOf([st.map.atms.map((a) => [a.x, a.z])]), W, H, 0.05);
    st.v.W = W; st.v.H = H;
    return dpr;
  }
  function paint() {
    if (!st.map || !canvas.isConnected) return;
    const dpr = size(), v = st.v, g = canvas.getContext("2d"), L = st.layers;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = "#13324f"; g.fillRect(0, 0, v.W, v.H);
    g.setTransform(dpr * v.s, 0, 0, dpr * v.s, dpr * (v.W / 2 - v.cx * v.s), dpr * (v.H / 2 - v.cz * v.s));
    g.fillStyle = "#26282d"; g.fill(L.land);
    g.lineCap = "round"; g.lineJoin = "round";
    for (const [c, w, colour] of [[2, 1.3, "#4b4f58"], [1, 2.2, "#646974"], [0, 3, "#8a7a52"]]) { g.strokeStyle = colour; g.lineWidth = Math.max(w / v.s, 10); g.stroke(L.streets[c]); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    // The neighbourhoods, those that fit without crowding.
    g.font = "600 11px -apple-system,system-ui,sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    const kept = [];
    for (const [name, [x, z]] of st.map.names) {
      const [sx, sy] = toScreen(v, x, z), w = g.measureText(name).width;
      if (sx < -40 || sy < -10 || sx > v.W + 40 || sy > v.H + 10 || kept.some((b) => Math.abs(b[0] - sx) < (b[2] + w) / 2 + 14 && Math.abs(b[1] - sy) < 22)) continue;
      kept.push([sx, sy, w]);
      g.lineWidth = 3; g.strokeStyle = "rgba(20,21,24,.8)"; g.strokeText(name, sx, sy); g.fillStyle = "#aeb4bd"; g.fillText(name, sx, sy);
    }
    const r = Math.max(3.5, Math.min(9, 3.2 + v.s * 14));
    const dot = (a, big) => { const [sx, sy] = toScreen(v, a.x, a.z); if (sx < -12 || sy < -12 || sx > v.W + 12 || sy > v.H + 12) return; g.beginPath(); g.arc(sx, sy, big ? r + 4 : r, 0, 7); g.fillStyle = COLOUR[a.name] || "#30d158"; g.fill(); g.lineWidth = big ? 3 : 1.4; g.strokeStyle = "#fff"; g.stroke(); };
    for (const a of st.map.atms) if (a !== st.pick) dot(a, false);
    if (st.pick) dot(st.pick, true);
    const [mx, mz] = here(), [ux, uy] = toScreen(v, mx, mz);
    g.beginPath(); g.arc(ux, uy, 8, 0, 7); g.fillStyle = "#fff"; g.fill(); g.beginPath(); g.arc(ux, uy, 5.5, 0, 7); g.fillStyle = "#0a84ff"; g.fill();
  }
  const far = (a) => { const [x, z] = here(), d = Math.hypot(a.x - x, a.z - z); return d < 950 ? `${Math.max(10, Math.round(d / 10) * 10)} m` : `${(d / 1000).toFixed(1)} km`; };
  const under = (a) => [KIND[a.kind], a.address].filter(Boolean).join(" · ");
  function pick(a, move = false) {
    st.pick = a;
    if (a && move && st.v) st.v = { ...st.v, cx: a.x, cz: a.z, s: Math.max(st.v.s, 0.3) };
    drawSheet(); ask();
  }
  function drawSheet() {
    if (!st.map) return;
    const a = st.pick;
    if (a) {
      const spot = api.atmHere?.(a.id);
      sheet.replaceChildren(group(null, row(a.name, far(a), { sub: under(a) })),
        spot ? h("div", { className: "acts" }, button("Take me there", () => phone.show("maps", { focus: { x: spot.x, z: spot.z, label: a.name === "Cash machine" ? "Cash machine" : `${a.name} cash machine`, kind: "atm" } }), "primary"), button("All of them", () => pick(null), ""))
          : h("div", {}, note("Outside the part of the city you can walk to just now."), h("div", { className: "acts" }, button("All of them", () => pick(null), ""))));
      return;
    }
    sheet.replaceChildren(group(`${st.map.atms.length} cash machines · nearest`, ...findAtms(st.map.atms, "", here()).slice(0, 5).map((x) => row(x.name, far(x), { sub: under(x), onclick: () => pick(st.map.atms.find((y) => y.id === x.id), true) }))),
      note(`Pay cash onto your Kerbcard at any of them: stand at it and press R. The machine keeps ${Math.round(api.R.wallet.atm.fee * 100)}%. Machines and map © OpenStreetMap contributors.`));
  }

  canvas.addEventListener("pointerdown", (e) => { canvas.setPointerCapture(e.pointerId); st.ptr.set(e.pointerId, [e.offsetX, e.offsetY]); if (st.ptr.size === 1) st.moved = 0; });
  canvas.addEventListener("pointermove", (e) => {
    const was = st.ptr.get(e.pointerId);
    if (!was || !st.v) return;
    const now = [e.offsetX, e.offsetY];
    if (st.ptr.size === 2) {
      const [a, b] = [...st.ptr.values()], other = a === was ? b : a;
      const d0 = Math.hypot(was[0] - other[0], was[1] - other[1]), d1 = Math.hypot(now[0] - other[0], now[1] - other[1]);
      if (d0 > 4) st.v = zoomAt(st.v, d1 / d0, (now[0] + other[0]) / 2, (now[1] + other[1]) / 2, 0.012, 3);
      st.moved += 10;
    } else { st.v.cx -= (now[0] - was[0]) / st.v.s; st.v.cz -= (now[1] - was[1]) / st.v.s; st.moved += Math.hypot(now[0] - was[0], now[1] - was[1]); }
    st.ptr.set(e.pointerId, now); ask();
  });
  canvas.addEventListener("pointerup", (e) => { const was = st.ptr.get(e.pointerId); st.ptr.delete(e.pointerId); if (was && st.moved < 6 && !st.ptr.size && st.map) pick(pinAt(st.v, st.map.atms, was[0], was[1] - 10, 20) || null); });
  canvas.addEventListener("pointercancel", (e) => st.ptr.delete(e.pointerId));
  canvas.addEventListener("wheel", (e) => { e.preventDefault(); if (st.v) { st.v = zoomAt(st.v, Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY, 0.012, 3); ask(); } }, { passive: false });

  fetchMap(api).then((m) => {
    if (st.off) return;
    st.map = m;
    st.layers = { land: path(m.land, true), streets: [0, 1, 2].map((c) => path(m.streets.filter(([k]) => k === c).map(([, l]) => l), false)) };
    drawSheet(); ask();
  }).catch((error) => { console.warn("kerbside: the cash machines' map", error); if (!st.off) sheet.replaceChildren(note("The map could not be fetched. Go back and try again.")); });
  return { stop() { st.off = true; if (st.raf) cancelAnimationFrame(st.raf); }, tick: ask, state: st };
}
