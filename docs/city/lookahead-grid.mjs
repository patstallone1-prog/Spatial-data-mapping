// The look-ahead grid (2026-12-10, the owner: "an interactive model showing all agents in a grid
// near the character" -- each modelled a few feet ahead). A top-down square round you, drawn on
// a canvas over the city: every person, car and bicycle near you where they are, a line to
// where they will be a second and a half on at their pace, the pairs whose lines meet (red; the
// one that waits ringed), and what the last pass had to set right this frame (orange: someone
// stepped out of a car or a wall, two people pushed apart, a car held back, someone walked off
// the road). Its header counts, over the last few seconds, how many were near, how many were
// only following their day, and how many the page had to overrule -- the share a server could
// run for them (docs/117).
//
// Shown with ``?lookahead=1`` in the address, or kerbsideCity().lookahead(true). Scroll on it to
// zoom (10 to 120 m across); a click on a dot names who or what it is. Nothing here moves anyone.

export function lookaheadGrid({ document, getYou, getYaw = () => 0 }) {
  let on = false, span = 50, canvas = null, ctx = null, info = null, picked = null, last = null;
  const window5 = [];   // the last few seconds' frames: {t, agents, overruled, predicted}
  const css = 360;

  function mount() {
    if (canvas) return;
    const wrap = document.createElement("div");
    wrap.id = "kb-lookahead";
    wrap.style.cssText = "position:fixed;left:12px;bottom:12px;z-index:40;background:rgba(14,18,24,.86);border-radius:10px;padding:8px;font:11px/1.35 ui-monospace,Menlo,monospace;color:#dfe6ee;user-select:none;pointer-events:auto";
    info = document.createElement("div"); info.style.cssText = "margin-bottom:6px;white-space:pre";
    canvas = document.createElement("canvas");
    const k = Math.min(2, globalThis.devicePixelRatio || 1);
    canvas.width = css * k; canvas.height = css * k; canvas.style.width = canvas.style.height = `${css}px`;
    ctx = canvas.getContext("2d"); ctx.scale(k, k);
    canvas.addEventListener("wheel", (e) => { e.preventDefault(); span = Math.max(10, Math.min(120, span * (e.deltaY > 0 ? 1.15 : 1 / 1.15))); }, { passive: false });
    canvas.addEventListener("click", (e) => {
      if (!last) return;
      const r = canvas.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
      let best = null, bd = 12;
      for (const a of last.agents) { const [sx, sy] = last.to(a.x, a.z), d = Math.hypot(sx - px, sy - py); if (d < bd) { bd = d; best = a; } }
      picked = best ? { id: best.id, at: performance.now() } : null;
    });
    wrap.append(info, canvas);
    document.body.appendChild(wrap);
  }
  function show(v) { on = Boolean(v); if (on) mount(); if (canvas) canvas.parentElement.style.display = on ? "block" : "none"; return on; }

  //: Each frame, after the pass: ``people``, ``vehicles`` (bicycles among them, model "bike"),
  //: ``solid`` (solid.mjs's: its log of fixes and pairs), ``horizon`` s.
  function frame({ people, vehicles, solid, horizon = 1.5 }) {
    if (!on || !ctx) return;
    const you = getYou(), now = performance.now(), half = span / 2;
    // Up on the grid is the way you face.
    const yaw = getYaw(), c = Math.cos(yaw), s = Math.sin(yaw), k = css / span;
    const to = (x, z) => { const dx = x - you.x, dz = z - you.z, u = dx * c - dz * s, w = dx * s + dz * c; return [css / 2 + u * k, css / 2 + w * k]; };
    const inView = (o) => Math.abs(o.x - you.x) < half * 1.5 && Math.abs(o.z - you.z) < half * 1.5;
    ctx.clearRect(0, 0, css, css);
    // The grid: a line a metre, darker every five.
    const step = span > 60 ? 5 : 1;
    for (let m = -Math.ceil(half * 1.5); m <= Math.ceil(half * 1.5); m += step) {
      const strong = Math.round(you.x + m) % 5 === 0;
      ctx.strokeStyle = strong ? "rgba(255,255,255,.13)" : "rgba(255,255,255,.05)";
      ctx.beginPath(); let [a1, b1] = to(Math.round(you.x) + m, you.z - half * 1.5), [a2, b2] = to(Math.round(you.x) + m, you.z + half * 1.5); ctx.moveTo(a1, b1); ctx.lineTo(a2, b2); ctx.stroke();
      ctx.beginPath(); [a1, b1] = to(you.x - half * 1.5, Math.round(you.z) + m); [a2, b2] = to(you.x + half * 1.5, Math.round(you.z) + m); ctx.moveTo(a1, b1); ctx.lineTo(a2, b2); ctx.stroke();
    }
    const agents = [];
    // Vehicles: their bodies, and where they will be.
    for (const v of vehicles) {
      if (!Number.isFinite(v.x) || !inView(v)) continue;
      const bike = v.model === "bike", w = bike ? 0.65 : 1.9, l = bike ? 1.8 : v.model === "bus" ? 12 : 4.6;
      const fx = -Math.sin(v.yaw || 0), fz = -Math.cos(v.yaw || 0), sp = v.moving ? v.speed || 0 : 0;
      const corners = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => to(v.x + fx * a * l / 2 + fz * b * w / 2, v.z + fz * a * l / 2 - fx * b * w / 2));
      ctx.fillStyle = bike ? "rgba(120,220,150,.9)" : v.parked ? "rgba(150,160,175,.55)" : "rgba(200,210,225,.9)";
      ctx.beginPath(); corners.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.fill();
      if (sp > 0.2) { const [x1, y1] = to(v.x, v.z), [x2, y2] = to(v.x + fx * sp * horizon, v.z + fz * sp * horizon); ctx.strokeStyle = bike ? "rgba(120,220,150,.8)" : "rgba(160,200,255,.8)"; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
      agents.push({ id: v.id, x: v.x, z: v.z, kind: bike ? "bicycle" : v.model, doing: v.moving ? `${(sp * 3.6).toFixed(0)} km/h` : v.parked ? "parked" : "stopped" });
    }
    // People: a dot, a line to where they will be.
    for (const p of people) {
      if (!Number.isFinite(p.x) || p.indoors || !inView(p)) continue;
      const sp = p.moving ? p.speed || p.person?.pace || 1.3 : 0, fx = -Math.sin(p.yaw || 0), fz = -Math.cos(p.yaw || 0);
      const [x, y] = to(p.x, p.z);
      if (sp > 0.1) { const [x2, y2] = to(p.x + fx * sp * horizon, p.z + fz * sp * horizon); ctx.strokeStyle = "rgba(255,214,120,.55)"; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x2, y2); ctx.stroke(); }
      ctx.fillStyle = p.yielding ? "#ff9f43" : p.walkingOff ? "#ffd166" : "#ffe7a8";
      ctx.beginPath(); ctx.arc(x, y, Math.max(1.6, 0.22 * k), 0, Math.PI * 2); ctx.fill();
      agents.push({ id: p.id, x: p.x, z: p.z, kind: "person", doing: p.activity || (p.moving ? "walking" : "standing") });
    }
    // The pairs the look-ahead saw meeting, and what the pass set right.
    for (const q of solid?.log?.pairs || []) {
      const [ax, ay] = to(q.a.x, q.a.z), [bx, by] = to(q.b.x, q.b.z), [mx, my] = to(q.a.x + q.a.vx * q.t, q.a.z + q.a.vz * q.t);
      ctx.strokeStyle = "rgba(255,80,80,.9)"; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(mx, my); ctx.lineTo(bx, by); ctx.stroke();
      if (q.waiter) { const [wx, wy] = q.waiter === "a" ? [ax, ay] : [bx, by]; ctx.beginPath(); ctx.arc(wx, wy, 5, 0, Math.PI * 2); ctx.stroke(); }
    }
    for (const f of solid?.log?.fixes || []) { const [x, y] = to(f.x, f.z); ctx.strokeStyle = "rgba(255,150,40,.95)"; ctx.strokeRect(x - 4, y - 4, 8, 8); }
    // You, in the middle, facing up.
    ctx.fillStyle = "#7cc4ff"; ctx.beginPath(); ctx.moveTo(css / 2, css / 2 - 7); ctx.lineTo(css / 2 - 5, css / 2 + 5); ctx.lineTo(css / 2 + 5, css / 2 + 5); ctx.closePath(); ctx.fill();
    if (picked) {
      const a = agents.find((x) => x.id === picked.id);
      if (a) { const [x, y] = to(a.x, a.z); ctx.strokeStyle = "#fff"; ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.stroke(); }
    }
    last = { agents, to };
    // The header: the last five seconds.
    // (Counted in the square only: the pass reaches further than the grid shows.)
    const inSq = (p) => Math.abs(p.x - you.x) < half && Math.abs(p.z - you.z) < half;
    const overruled = Math.min(agents.length, (solid?.log?.fixes || []).filter(inSq).length + (solid?.log?.pairs || []).filter((q) => q.waiter && inSq(q.a)).length);
    window5.push({ t: now, agents: agents.length, overruled, predicted: solid?.log?.pairs?.length || 0 });
    while (window5.length && now - window5[0].t > 5000) window5.shift();
    const sum = (k2) => window5.reduce((acc, f) => acc + f[k2], 0);
    const af = sum("agents") || 1, ov = sum("overruled");
    const pick = picked && agents.find((x) => x.id === picked.id);
    info.textContent = `look-ahead grid  ${span.toFixed(0)} m across  (scroll: zoom, click: who)\n`
      + `near: ${agents.length}  seen meeting in ${horizon}s: ${solid?.log?.pairs?.length || 0}  set right now: ${solid?.log?.fixes?.length || 0}\n`
      + (sum("agents") ? `last 5 s: ${(100 - (100 * ov) / af).toFixed(2)}% of agent-frames only following their day\n` : "last 5 s: nobody near\n")
      + (pick ? `${pick.kind} ${String(pick.id).slice(0, 28)}: ${pick.doing}` : " ");
  }
  return { show, frame, on: () => on };
}
