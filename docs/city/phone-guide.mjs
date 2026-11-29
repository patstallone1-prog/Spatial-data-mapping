// The way there in the street, once the Maps app's Go is pressed and the phone put away: a blue
// line laid on the ground along the route (one mesh, made once a route, under the living city's
// group -- through its compile gate -- and disposed when the route ends), and a pill at the top of
// the screen with the next turn and what is left ("Turn right onto Chestnut St in 60 m · 4 min").
//
// Loaded the first time Go is pressed (view.mjs guide()). Stepped from the city's tick four times
// a second while a route is on (``step``): nothing at all is done with no route.

import { guidePlan, guideStep, guideWords, namesFor } from "./phone/guide-plan.mjs";
import { shortName } from "./phone/map-layers.mjs";
import { minutesText } from "./phone/routes.mjs";

const COLOUR = { walk: 0x0a84ff, bike: 0x30d158, bus: 0xff453a, drive: 0x0a84ff, taxi: 0xffd60a };
const WIDTH = { walk: 1.1, bike: 1.3, bus: 1.6, drive: 2.2, taxi: 2.2 };
const SPEED = { walk: 1.35, bike: 4.5, bus: 6, drive: 9, taxi: 9 };
const CSS = `
#kb-guide[hidden]{display:none!important}
#kb-guide{position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:60;display:flex;align-items:center;gap:12px;max-width:min(560px,calc(100vw - 32px));
  box-sizing:border-box;padding:10px 12px 10px 14px;border-radius:18px;background:rgba(20,22,26,.92);color:#f5f5f7;font:600 16px/1.25 -apple-system,system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.35)}
#kb-guide .ar{flex:none;width:34px;height:34px;border-radius:50%;background:#0a84ff;display:grid;place-items:center;font-size:20px;transition:transform .2s}
#kb-guide .tx{min-width:0}#kb-guide .tx small{display:block;font-weight:500;font-size:13px;color:#a1a1a6}
#kb-guide button{flex:none;border:0;border-radius:50%;width:30px;height:30px;background:#2c2c2e;color:#f5f5f7;font:600 16px/1 -apple-system,system-ui,sans-serif;cursor:pointer}
`;

//: ``deps``: {THREE, group (the living city's), groundAt(x, z), doc, me() {x, z}, yaw(), streets, onEnd(why)}.
export function createGuide({ THREE, group, groundAt, doc, me, yaw, streets, onEnd = () => {} }) {
  if (!doc.getElementById("kb-guide-css")) doc.head.append(Object.assign(doc.createElement("style"), { id: "kb-guide-css", textContent: CSS }));
  const pill = Object.assign(doc.createElement("div"), { id: "kb-guide", hidden: true });
  pill.setAttribute("role", "status"); pill.setAttribute("aria-live", "polite");
  const arrow = Object.assign(doc.createElement("span"), { className: "ar", textContent: "⬆" });
  const text = Object.assign(doc.createElement("span"), { className: "tx" });
  const close = Object.assign(doc.createElement("button"), { type: "button", textContent: "✕", title: "End the route" });
  close.setAttribute("aria-label", "End the route");
  close.onclick = () => stop("ended");
  pill.append(arrow, text, close);
  doc.body.append(pill);
  let on = null, mesh = null, lastWords = "";

  //: A flat strip on the ground along ``pts``, pieces of 4 m at most so it follows the ground.
  function ribbon(pts, width, colour) {
    const pos = [], idx = [];
    const dense = [];
    for (let i = 0; i < pts.length; i += 1) {
      if (i) {
        const [ax, az] = pts[i - 1], [bx, bz] = pts[i], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / 4));
        for (let k = 1; k <= n; k += 1) dense.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]);
      } else dense.push(pts[0]);
    }
    for (let i = 0; i < dense.length; i += 1) {
      const a = dense[Math.max(0, i - 1)], b = dense[Math.min(dense.length - 1, i + 1)];
      let dx = b[0] - a[0], dz = b[1] - a[1];
      const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
      const [x, z] = dense[i], y = (groundAt(x, z) ?? 0) + 0.09;
      pos.push(x - dz * width / 2, y, z + dx * width / 2, x + dz * width / 2, y, z - dx * width / 2);
      if (i) { const v = i * 2; idx.push(v - 2, v - 1, v, v - 1, v + 1, v); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    const mat = new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.72, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, fog: false });
    const m = new THREE.Mesh(geo, mat);
    m.name = "phone-guide-route"; m.renderOrder = 3; m.frustumCulled = false;
    return m;
  }
  function drop() {
    if (!mesh) return;
    mesh.parent?.remove(mesh);
    mesh.geometry.dispose(); mesh.material.dispose();
    mesh = null;
  }
  //: A route to follow: ``dest`` {label, x, z}; ``option`` one of routes.mjs routeOptions.
  function start(dest, option) {
    drop();
    let pts = option.pts?.length > 1 ? option.pts : [[me().x, me().z], [dest.x, dest.z]];
    let names = option.mode === "bus" ? [] : namesFor(streets, option.route, pts);
    // From the nearest point of the way, not its first corner: a route's start can lie behind
    // you (the nearest corner), and the line laid there doubles back over the street.
    const you = me(), near = guideStep(guidePlan(pts), you.x, you.z, 0);
    if (near.i > 0 && !near.lost) { pts = [[you.x, you.z], ...pts.slice(near.i + 1)]; names = [null, ...names.slice(near.i + 1)]; }
    on = { dest, mode: option.mode, plan: guidePlan(pts, names), i: 0, at: 0, option };
    mesh = ribbon(pts, WIDTH[option.mode] || 1.2, COLOUR[option.mode] || 0x0a84ff);
    group.add(mesh);
    arrow.style.background = `#${(COLOUR[option.mode] || 0x0a84ff).toString(16).padStart(6, "0")}`;
    arrow.style.color = option.mode === "taxi" ? "#000" : "#fff";
    pill.hidden = false;
    lastWords = "";
    step(true);
  }
  function stop(why = "ended") {
    if (!on) return;
    on = null; drop(); pill.hidden = true;
    onEnd(why);
  }
  //: Four times a second (the view's tick): where you are, the next turn, the pill.
  function step(force = false) {
    if (!on) return;
    const now = performance.now();
    if (!force && now - on.at < 250) return;
    on.at = now;
    const you = me(), s = guideStep(on.plan, you.x, you.z, on.i);
    if (!s.lost) on.i = s.i;
    // The arrow: toward the route's point a little ahead of you (or the turn), against the way you face.
    const aim = pointAhead(on.plan, s.along + 15);
    const bearing = Math.atan2(-(aim[0] - you.x), -(aim[1] - you.z)) - yaw();
    arrow.style.transform = `rotate(${(-bearing * 180 / Math.PI).toFixed(0)}deg)`;
    const words = guideWords(s, { short: shortName });
    const sub = s.arrived ? on.dest.label : `${on.dest.label} · ${minutesText(s.left / (SPEED[on.mode] || 1.35))} · ${s.left < 1000 ? `${Math.round(s.left / 10) * 10} m` : `${(s.left / 1000).toFixed(1)} km`}`;
    const key = `${words}|${sub}`;
    if (key !== lastWords) { lastWords = key; text.replaceChildren(doc.createTextNode(words), Object.assign(doc.createElement("small"), { textContent: sub })); }
    if (s.arrived) { if (!on.arrivedAt) on.arrivedAt = now; else if (now - on.arrivedAt > 6000) stop("arrived"); }
  }
  function pointAhead(plan, d) {
    const S = plan.s, P = plan.pts;
    for (let i = 1; i < P.length; i += 1) if (S[i] >= d) { const t = (d - S[i - 1]) / Math.max(1e-6, S[i] - S[i - 1]); return [P[i - 1][0] + (P[i][0] - P[i - 1][0]) * t, P[i - 1][1] + (P[i][1] - P[i - 1][1]) * t]; }
    return P[P.length - 1];
  }
  return {
    start, stop, step,
    active: () => Boolean(on),
    state: () => (on ? { label: on.dest.label, mode: on.mode, left: lastWords.split("|")[1] || "", dest: on.dest } : null),
    dispose() { stop("gone"); pill.remove(); },
  };
}
