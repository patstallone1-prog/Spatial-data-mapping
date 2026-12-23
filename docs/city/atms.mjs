// The cash machines in the street and the screen you pay cash in on (docs/155).
//
// The machines are the ones OpenStreetMap maps in San Francisco (atms.json, scripts/build_atms.py),
// each stood in the front wall of the building it is mapped at. Beside one, the hint strip offers
// R -- the key work is done with -- and R opens the machine's screen: all your cash to pay in, the
// arrows change how much, Enter pays it in, Esc walks away. The rule is the world's (wallet.mjs
// cmd_atm_deposit); the fee is on the screen before anything is paid.
//
// ``atmSpot`` and ``machineName`` are pure: tests/city_atms.test.mjs.

import { depositPlan, purseOf, stepAmount } from "./wallet.mjs";

//: How near the machine you stand to use it (m), and how far its mapped point may be from the wall it is in.
export const ATM_REACH_M = 2.1;
export const ATM_WALL_M = 30;
//: A machine's half width, and the clear way it leaves either side of the door (m).
const HALF_M = 0.46, DOOR_CLEAR_M = 1.05;

//: What a machine is called: the bank's, or the shop's it is in.
export const machineName = (a) => (a.name === "Cash machine" ? "Cash machine" : a.kind === "inside" ? `Cash machine at ${a.name}` : `${a.name} cash machine`);

const inRing = (ring, x, z) => {
  let odd = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [ax, az] = ring[i], [bx, bz] = ring[j];
    if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) odd = !odd;
  }
  return odd;
};
const toEdge = (ring, x, z) => {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [ax, az] = ring[j], [bx, bz] = ring[i], dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
};
//: Where the machine mapped at (x, z) stands: in the front wall of the building it is mapped in (or
//: the nearest within ATM_WALL_M), as near its point as the wall and the door leave room for.
//: ``buildings``: [{ring, inside: {x, z, nx, nz (into the building), half}, door}]. ``taken``: spots
//: already had. Returns { x, z, nx, nz, building } or null.
export function atmSpot(x, z, buildings, taken = []) {
  let b = null, best = ATM_WALL_M;
  for (const q of buildings) {
    if (!q.ring || !q.inside || Math.abs(q.x - x) > 90 || Math.abs(q.z - z) > 90) continue;
    const d = inRing(q.ring, x, z) ? 0 : toEdge(q.ring, x, z);
    if (d < best) { best = d; b = q; }
  }
  if (!b) return null;
  const f = b.inside, ux = -f.nz, uz = f.nx, room = Math.max(0, (f.half ?? 2.5) - HALF_M - 0.15);
  const at = Math.max(-room, Math.min(room, (x - f.x) * ux + (z - f.z) * uz));
  const door = b.door && Number.isFinite(b.door.x) && Math.abs((b.door.x - f.x) * f.nx + (b.door.z - f.z) * f.nz) < 1.2 ? (b.door.x - f.x) * ux + (b.door.z - f.z) * uz : null;
  const others = taken.filter((t) => t.building === b.id).map((t) => (t.x - f.x) * ux + (t.z - f.z) * uz);
  const clear = (s) => (door === null || Math.abs(s - door) >= DOOR_CLEAR_M) && others.every((o) => Math.abs(o - s) >= HALF_M * 2 + 0.1);
  let s = null;
  for (let d = 0; d <= room * 2 + 0.01 && s === null; d += 0.1) for (const c of [at + d, at - d]) if (Math.abs(c) <= room + 1e-6 && clear(c)) { s = c; break; }
  if (s === null) s = door !== null && door > 0 ? -room : room;   // (a front all door: at its far end)
  return { x: f.x + ux * s, z: f.z + uz * s, nx: f.nx, nz: f.nz, building: b.id };
}

const STYLE = `
#city-atm{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:60;width:min(380px,calc(100vw - 28px));padding:18px;box-sizing:border-box;border-radius:22px;
  background:linear-gradient(#3b424b,#23282e);box-shadow:0 24px 70px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,255,255,.18);font:15px/1.4 system-ui,-apple-system,sans-serif;color:#eaf4ff}
#city-atm .bank{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:0 4px 12px;font-weight:700}#city-atm .bank small{font-weight:500;color:#aebbc8}
#city-atm .screen{padding:18px 18px 16px;border-radius:12px;background:linear-gradient(#0b3a63,#08294a);box-shadow:inset 0 0 0 1px rgba(0,0,0,.5),inset 0 0 30px rgba(0,0,0,.35);text-align:center}
#city-atm h3{margin:0;font-size:16px;font-weight:600;color:#bfe0ff}
#city-atm .amount{display:flex;align-items:center;justify-content:center;gap:12px;margin:12px 0 2px}
#city-atm .amount b{min-width:170px;font:700 38px/1.1 system-ui,sans-serif;font-variant-numeric:tabular-nums}
#city-atm .amount button{flex:none;width:40px;height:40px;border-radius:20px;border:0;background:rgba(255,255,255,.14);color:#fff;font:600 20px/1 system-ui,sans-serif;cursor:pointer}
#city-atm .of{color:#a9c9e6;font-size:13px}
#city-atm table{width:100%;margin:14px 0 0;border-collapse:collapse;font-variant-numeric:tabular-nums}#city-atm td{padding:4px 0;border-top:1px solid rgba(255,255,255,.12)}#city-atm td:first-child{text-align:left;color:#bcd6ee}#city-atm td:last-child{text-align:right;font-weight:600}
#city-atm tr.sum td{font-size:17px;color:#fff;font-weight:700}
#city-atm .acts{display:flex;gap:10px;margin-top:14px}#city-atm .acts button{flex:1;padding:12px 8px;border-radius:12px;border:0;font:650 15px/1.1 system-ui,sans-serif;cursor:pointer;background:rgba(255,255,255,.14);color:#fff}
#city-atm .acts .go{background:#34c759;color:#04240e}#city-atm .acts button[disabled]{opacity:.45;cursor:default}
#city-atm .keys{margin:12px 4px 0;font-size:12.5px;color:#aebbc8;text-align:center}
#city-atm button:focus-visible{outline:3px solid #7cc4ff;outline-offset:2px}
body:has(> #city-atm) :is(#city-top,#city-hints){visibility:hidden}`;

//: The machines of the district drawn, the one you are at, and its screen. ``api``: {THREE, group,
//: groundAt, fromLonLat, buildings(), R, h, doc, me, world(), player(), send, notify, faceTo, onOpen, act}.
export function createAtms(api) {
  const { THREE, group, groundAt, fromLonLat, R, h, doc = document, me, send, notify } = api;
  const st = { all: [], spots: [], meshes: new Map(), key: 0, mats: null, geo: null };
  const signs = new Map();

  // ---- the machine -------------------------------------------------------------------------------
  //: One in a wall: +z is out into the street, y from the pavement. Boxes of one merged shape,
  //: coloured by their corners; its lit sign and its screen are a picture of their own.
  function build() {
    const parts = [], add = (w, hh, d, x, y, z, colour, tilt = 0) => {
      const g = new THREE.BoxGeometry(w, hh, d);
      if (tilt) g.rotateX(tilt);
      g.translate(x, y, z);
      const c = new THREE.Color(colour), n = g.attributes.position.count, a = new Float32Array(n * 3);
      for (let i = 0; i < n; i += 1) a.set([c.r, c.g, c.b], i * 3);
      g.setAttribute("color", new THREE.BufferAttribute(a, 3));
      parts.push(g.toNonIndexed());
    };
    add(0.92, 2.06, 0.16, 0, 1.03, 0.08, 0x59636d);                    // the panel, to the ground
    add(0.80, 0.56, 0.03, 0, 0.30, 0.172, 0x454e57);                   // its lower door
    add(0.92, 0.30, 0.30, 0, 1.98, 0.15, 0x2c3238);                    // the hood the sign is on
    for (const x of [-0.435, 0.435]) add(0.05, 0.92, 0.24, x, 1.38, 0.17, 0x39424a);   // the privacy cheeks
    add(0.62, 0.46, 0.03, 0, 1.52, 0.17, 0x14181c);                    // the screen's surround
    add(0.78, 0.05, 0.26, 0, 1.06, 0.20, 0x7d8891, 0.18);              // the shelf the keys are on
    for (let r = 0; r < 4; r += 1) for (let c = 0; c < 4; c += 1) add(0.046, 0.022, 0.036, -0.10 + c * 0.062, 1.098 - r * 0.0095, 0.145 + r * 0.050, c === 3 ? [0xd23b34, 0xe0b02c, 0x35a552, 0x9aa5ad][r] : 0xdfe5ea, 0.18);
    add(0.17, 0.05, 0.05, 0.27, 1.22, 0.18, 0x2fb55c);                 // the card slot, lit green
    add(0.30, 0.045, 0.06, -0.19, 1.22, 0.18, 0x20262b);               // where the notes go in
    add(0.34, 0.10, 0.03, 0, 0.86, 0.175, 0x20262b);                   // and where they come out
    let n = 0; for (const g of parts) n += g.attributes.position.count;
    const out = new THREE.BufferGeometry();
    for (const [name, size] of [["position", 3], ["normal", 3], ["uv", 2], ["color", 3]]) {
      const a = new Float32Array(n * size); let o = 0;
      for (const g of parts) { a.set(g.attributes[name].array, o); o += g.attributes[name].array.length; }
      out.setAttribute(name, new THREE.BufferAttribute(a, size));
    }
    for (const g of parts) g.dispose();
    return out;
  }
  //: The picture on it: the sign over the top half, the screen in the bottom.
  function face(name) {
    if (signs.has(name)) return signs.get(name);
    const c = doc.createElement("canvas"); c.width = 512; c.height = 512;
    const g = c.getContext("2d");
    g.fillStyle = "#0a4f9e"; g.fillRect(0, 0, 512, 160);
    g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "middle";
    g.font = "800 84px system-ui,sans-serif"; g.fillText("ATM", 256, name === "Cash machine" ? 82 : 56);
    if (name !== "Cash machine") { let size = 40; do { g.font = `600 ${size}px system-ui,sans-serif`; size -= 2; } while (g.measureText(name).width > 470 && size > 14); g.fillText(name, 256, 126); }
    g.fillStyle = "#0b355c"; g.fillRect(0, 160, 512, 352);
    g.fillStyle = "#cfe8ff"; g.font = "600 44px system-ui,sans-serif"; g.fillText("Pay in cash", 256, 270);
    g.font = "400 30px system-ui,sans-serif"; g.fillText("to your Kerbcard", 256, 326);
    g.fillStyle = "#35c06a"; g.fillRect(156, 384, 200, 62);
    g.fillStyle = "#04240e"; g.font = "700 32px system-ui,sans-serif"; g.fillText("Press R", 256, 416);
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
    const mat = new THREE.MeshBasicMaterial({ map });
    signs.set(name, mat);
    return mat;
  }
  function plates() {
    const a = new THREE.PlaneGeometry(0.84, 0.24).translate(0, 1.985, 0.304), b = new THREE.PlaneGeometry(0.56, 0.40).translate(0, 1.52, 0.188);
    const cut = (g, v0, v1) => { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i += 1) uv.setY(i, v0 + uv.getY(i) * (v1 - v0)); };
    cut(a, 1 - 160 / 512, 1); cut(b, 0, 1 - 160 / 512);
    return [a, b];
  }

  // ---- where they are ----------------------------------------------------------------------------
  function load(json) { if (json?.schema === "kerbside.atms/1") { st.all = json.atms; st.key = 0; } }
  //: The district's machines stood where they are, once its buildings are known.
  function place() {
    const map = api.buildings();
    if (!st.all.length || !map?.size || map.size === st.key) return;
    st.key = map.size;
    const buildings = [...map.values()].filter((b) => b.ring && b.inside);
    st.spots = [];
    for (const m of st.meshes.values()) m.removeFromParent();
    st.meshes.clear();
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const b of buildings) { if (b.x < x0) x0 = b.x; if (b.x > x1) x1 = b.x; if (b.z < z0) z0 = b.z; if (b.z > z1) z1 = b.z; }
    st.geo ||= { body: build(), plates: plates() };
    st.mats ||= new THREE.MeshLambertMaterial({ vertexColors: true });
    for (const a of st.all) {
      const [x, z] = fromLonLat(a.p[0], a.p[1]);
      if (x < x0 - ATM_WALL_M || x > x1 + ATM_WALL_M || z < z0 - ATM_WALL_M || z > z1 + ATM_WALL_M) continue;
      const s = atmSpot(x, z, buildings, st.spots);
      if (!s) continue;
      const spot = { ...s, id: a.id, atm: a, y: groundAt(s.x - s.nx * 0.6, s.z - s.nz * 0.6) };
      st.spots.push(spot);
      const g = new THREE.Group();
      g.name = "city-atm";
      const body = new THREE.Mesh(st.geo.body, st.mats), sign = face(a.name);
      body.castShadow = true; body.receiveShadow = true;
      g.add(body, ...st.geo.plates.map((p) => new THREE.Mesh(p, sign)));
      g.position.set(s.x - s.nx * 0.03, spot.y, s.z - s.nz * 0.03);
      g.rotation.y = Math.atan2(-s.nx, -s.nz);
      g.traverse((o) => { o.matrixAutoUpdate = false; o.updateMatrix(); });
      group.add(g);
      st.meshes.set(a.id, g);
    }
  }
  //: The machine you are standing at, or null.
  function near(at = me()) {
    for (const s of st.spots) {
      const dx = at.x - s.x, dz = at.z - s.z;
      if (Math.abs(dx) < ATM_REACH_M && Math.abs(dz) < ATM_REACH_M && Math.hypot(dx, dz) <= ATM_REACH_M && dx * s.nx + dz * s.nz < 0.1) return s;
    }
    return null;
  }

  // ---- its screen --------------------------------------------------------------------------------
  const ui = { el: null, spot: null, amount: 0, busy: false, timer: 0, parts: null };
  const cashNow = () => { const w = api.world(), p = api.player(); return w && p ? purseOf(w.ledger, p.account).cash : 0; };
  function close(words = null) {
    if (!ui.el) return;
    ui.el.remove(); ui.el = null; ui.spot = null;
    clearInterval(ui.timer);
    removeEventListener("keydown", key, true);
    if (words) notify(words);
  }
  function draw() {
    const cash = cashNow();
    ui.amount = Math.max(0, Math.min(ui.amount, cash));
    const d = depositPlan(R, ui.amount), p = ui.parts, card = purseOf(api.world().ledger, api.player().account).card;
    p.amount.textContent = R.fmt(ui.amount);
    p.of.textContent = cash ? (ui.amount === cash ? `All of your cash` : `of ${R.fmt(cash)} in cash`) : "You have no cash to pay in";
    p.fee.textContent = `−${R.fmt(d.fee)}`; p.gets.textContent = R.fmt(d.credited); p.card.textContent = `${R.fmt(card)} → ${R.fmt(card + d.credited)}`;
    p.go.disabled = ui.busy || d.credited <= 0; p.less.disabled = p.more.disabled = !cash;
    p.go.textContent = ui.busy ? "Counting…" : "Pay it in";
  }
  const change = (k) => { if (!ui.busy) { ui.amount = stepAmount(R, ui.amount, cashNow(), k); draw(); } };
  async function confirm() {
    if (ui.busy || !ui.el || ui.parts.go.disabled) return;
    ui.busy = true; draw();
    api.act?.("PressButton");
    const a = ui.spot.atm, r = await send("atm_deposit", { atm: { id: a.id, lon: a.p[0], lat: a.p[1], name: machineName(a) }, amount: ui.amount });
    ui.busy = false;
    if (!r.ok) { notify(r.error || "The machine is not working just now."); if (ui.el) draw(); return; }
    close(`${R.fmt(r.credited)} is on your Kerbcard (${R.fmt(r.fee)} fee).`);
  }
  function key(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key.startsWith("Arrow")) { e.preventDefault(); e.stopImmediatePropagation(); change(e.key); return; }
    if (!["Enter", "Escape", "r", "R", " "].includes(e.key)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    // (The R that opened it, still held down, is not an answer.)
    if (e.repeat) return;
    if (e.key === "Escape") close();
    else if (e.key === "Enter") { if (doc.activeElement === ui.parts.no) close(); else confirm(); }
  }
  //: The screen up, all your cash on it.
  function open(spot = near()) {
    if (!spot || ui.el || !api.player()) return false;
    if (!doc.getElementById("city-atm-style")) doc.head.append(h("style", { id: "city-atm-style", textContent: STYLE }));
    api.onOpen?.();
    api.faceTo?.(spot.x, spot.z);
    ui.spot = spot; ui.amount = cashNow(); ui.busy = false;
    const b = (textContent, title, onclick, className = "") => h("button", { type: "button", textContent, title, className, onclick });
    const P = ui.parts = { amount: h("b", { ariaLive: "polite" }), of: h("div", { className: "of" }), fee: h("td"), gets: h("td"), card: h("td"),
      less: b("−", "Less (down arrow)", () => change("ArrowDown")), more: b("+", "More (up arrow)", () => change("ArrowUp")),
      no: b("Leave", "Leave without paying in (Esc)", () => close()), go: b("Pay it in", "Pay it in (Enter)", confirm, "go") };
    P.less.ariaLabel = "Less"; P.more.ariaLabel = "More";
    const line = (label, cell, cls = "") => h("tr", { className: cls }, h("td", { textContent: label }), cell);
    ui.el = h("section", { id: "city-atm", role: "dialog", ariaLabel: "Cash machine" },
      h("div", { className: "bank" }, h("span", { textContent: spot.atm.name }), h("small", { textContent: spot.atm.address || "ATM" })),
      h("div", { className: "screen" }, h("h3", { textContent: "Pay cash onto your Kerbcard" }), h("div", { className: "amount" }, P.less, P.amount, P.more), P.of,
        h("table", {}, line(`Machine fee (${Math.round(R.wallet.atm.fee * 100)}%)`, P.fee), line("Onto your card", P.gets, "sum"), line("Kerbcard", P.card))),
      h("div", { className: "acts" }, P.no, P.go),
      h("p", { className: "keys", textContent: "↑ ↓ a lot · ← → a little · Enter to pay it in · Esc to leave" }));
    doc.body.append(ui.el);
    draw();
    P.go.focus({ preventScroll: true });
    addEventListener("keydown", key, true);
    ui.timer = setInterval(() => { const at = me(); if (!ui.busy && (!api.player() || Math.hypot(at.x - spot.x, at.z - spot.z) > ATM_REACH_M + 1.5)) close(); }, 400);
    return true;
  }
  return { load, place, near, open, close, change, confirm, isOpen: () => Boolean(ui.el), spots: () => st.spots, all: () => st.all, shown: () => (ui.el ? { amount: ui.amount, text: ui.el.innerText } : null) };
}
