// Every car in the real city, followed (2026-12-13, the owner: "test in the real city not a test
// environment ... tracking where each is then we can examine crashes long jams and so on"). The
// clock is NOT held: the Marina as it runs. Each drawn frame every car, bicycle and person behind
// glass near you is looked at, and what went wrong is kept as episodes with what caused them:
//   stalls    stood in the lane, for how long, why, and what the car at the head of its queue waits for;
//   spins     turning and turning where it stands (more than a full turn in 12 s within 6 m);
//   snaps     turned further in one frame than wheels can (an instant rotation);
//   kerbs     under way with its body over the kerb, and what it was doing (parking, turning, going round);
//   hops      put somewhere in one frame, within the close ring;
//   indoors   people behind shop glass who appear, vanish or are put somewhere.
//   node tools/dev/kb_page.mjs --mode city --timeout 1100 --settle 10 --eval "window.__trackSeconds=240" --js tools/dev/traffic/track.js
const DURATION_S = Number(window.__trackSeconds || 240), HALF = Number(window.__trackHalf || 220);
const c = window.kerbsideCity(), K = window.kerbside;
const { VEHICLE_DIMS } = await import(new URL("city/vehicles.mjs", document.baseURI).href).catch(() => ({ VEHICLE_DIMS: {} }));
const dimsOf = (m) => (m === "bike" ? [0.65, 1.1, 1.8] : VEHICLE_DIMS[m] || [1.85, 1.5, 4.6]);
let centre = null;
if (window.__trackAt) centre = { x: window.__trackAt[0], z: window.__trackAt[1] };
else if (K.xy) { const [x, y] = K.xy(-122.43614, 37.80074); centre = { x, z: -y }; }
K.goTo({ x: centre.x + 6, z: centre.z + 6 }, { travel: true }); await kb.sleep(30000);
// (``window.__trackHour``: the clock held at that hour -- the same traffic for two runs. Not the default.)
if (window.__trackHour != null && c.time?.hold) { c.time.hold(Number(window.__trackHour)); await kb.sleep(20000); }
// (Asked of the region drawn now: the region round you is built again as you go -- another window,
// its own grids -- and the first one's answers are "no" everywhere once it is let go. 2026-12-18.)
const guestNow = () => (typeof K.activeGuest === "function" ? K.activeGuest() : K.activeGuest);
const roadAt = (x, z) => { const G = guestNow(), api = G?.api; return api?.insideCarriageway ? Boolean(api.insideCarriageway((x - G.ox) / G.sx, z - G.oz, 0)) : true; };
const D = c.district.drivers;
const wrap = (a) => ((a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
const r1 = (n) => Math.round(n * 10) / 10, r2 = (n) => Math.round(n * 100) / 100;
const inBox = (o) => Math.abs(o.x - centre.x) <= HALF && Math.abs(o.z - centre.z) <= HALF;
const cars = new Map(), indoor = new Map();
const out = { queue_starts: { n: 0, sum: 0, "under 0.6 s": 0, "0.6-1.5 s": 0, "1.5-3 s": 0, "over 3 s": 0, why: {}, examples: [] }, car_s: 0, stalls: [], stalls30: [], spins: [], snaps: [], kerbs: [], hops: [], parking: [], indoors: { seen: 0, appear: 0, vanish: 0, flicker: 0, jumps: 0, examples: [] }, counts: { stall_30: 0, stall_60: 0, stall_120: 0, spin: 0, snap: 0, snap_close: 0, kerb: 0, kerb_s: 0, hop_close: 0, reversing_s: 0, wrong_side_s: 0 }, why_stalled: {}, kerb_why: {} };
const push = (list, o, most = 14) => { if (list.length < most) list.push(o); };
// What a car is waiting on, followed to the head of its queue.
let chainRoot = null;   // (the full id of the last car chain() came to: its head)
const chain = (id) => {
  const hops = []; let cur = id; chainRoot = id;
  for (let k = 0; k < 7 && cur !== null && cur !== undefined; k += 1) {
    const st = D.cars.get(cur), v = byId.get(cur);
    hops.push({ id: String(cur).slice(-14), reason: st ? `${st.reason}${st.reason === "the car ahead" && (st.leader === null || st.leader === undefined) && st.blockerKind ? ` [${st.blockerKind}]` : ""}` : (v ? (v.parked ? "parked" : "not driven") : "?"), v: st ? r1(st.v) : null, stood: st ? Math.round(st.stood || 0) : null, held: st && st.heldDrawn > (D.nowS || 0) ? String(st.heldBy).slice(-14) : undefined, ends: v ? Math.round(v.ends ?? -1) : undefined, onRoad: v ? roadAt(v.x, v.z) : undefined, model: v?.model ?? (st?.bike ? "bicycle" : undefined) });
    const next = st ? (st.heldDrawn > (D.nowS || 0) ? st.heldBy : st.blockedBy ?? st.leader ?? (/giving way$|way out/.test(st.reason || "") ? st.waitsOn : null) ?? null) : null;
    if (typeof next === "string" && next.startsWith("blocker:")) { hops.push({ id: next, reason: `[${st?.blockerKind || "?"}]` }); break; }
    if (next === null || next === undefined || hops.some((h) => h.id === String(next).slice(-14))) break;
    cur = next; chainRoot = cur;
  }
  return hops;
};
const byId = new Map();
// (docs/137a, round 4) What a car stood for, second by second, while it stood -- the reason its
// driver gave each frame -- so a stall whose head is "red light" at the 30 s mark says what held
// it through the green before; and where the head stands against the line of the junction ahead.
const secsOf = (o) => { if (!o) return null; const r = {}; for (const k of Object.keys(o)) if (o[k] >= 0.5) r[k] = Math.round(o[k]); return r; };
const headAt = (id) => {
  try {
    const v = byId.get(id), R = v?.routeRef, d = v?.routeD;
    if (!R || !Number.isFinite(d) || !R.ids || typeof D.passages !== "function") return null;
    const u = (a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1; return [dx / L, dz / L]; };
    for (const P of D.passages(R)) {
      if (P.s0 - d < -1) continue;
      const node = R.ids[P.i0], inU = u(R.pts[P.i0 - 1], R.pts[P.i0]), outU = R.pts[P.i1 + 1] ? u(R.pts[P.i1], R.pts[P.i1 + 1]) : inU, len = dimsOf(v.model)[2];
      const line = D.stopLine(node, { length: len }, inU), box = typeof D.acrossOf === "function" ? D.acrossOf(node, inU) : D.boxOf(node);
      const own = Math.max(D.T?.stop_line_m ?? 5, box - 1.5 + 1.6 + 1.6 + len / 2);
      const turn = Math.round(Math.atan2(inU[0] * outU[1] - inU[1] * outU[0], inU[0] * outU[0] + inU[1] * outU[1]) * 57.3);
      return { kind: P.kind, to_line: r1(P.s0 - line - d), line_back: r1(line - own), turn };
    }
  } catch { /* (a car let go mid-frame) */ }
  return null;
};
// The car's own way where it is: the bends at the points either side of it (degrees), how long
// the pieces are, and whether a junction is there.
const wayAt = (v) => {
  const R = v.routeRef, d = v.routeD;
  if (!R || !Number.isFinite(d)) return null;
  let i = 0; while (i < R.s.length - 2 && R.s[i + 1] <= d) i += 1;
  const P = R.pts, bend = (k) => { if (k <= 0 || k >= P.length - 1) return null; const ax = P[k][0] - P[k - 1][0], az = P[k][1] - P[k - 1][1], bx = P[k + 1][0] - P[k][0], bz = P[k + 1][1] - P[k][1]; return Math.round(Math.atan2(ax * bz - az * bx, ax * bx + az * bz) * 57.3); };
  return { seg: i, of: P.length - 1, bends: [bend(i - 1), bend(i), bend(i + 1), bend(i + 2)], lens: [i > 0 ? r1(R.s[i] - R.s[i - 1]) : null, r1(R.s[i + 1] - R.s[i]), i + 2 < R.s.length ? r1(R.s[i + 2] - R.s[i + 1]) : null], ids: [R.ids?.[i], R.ids?.[i + 1]], cls: R.classes?.[i], into: r1(d - R.s[i]) };
};
let frames = 0, last = performance.now();
const t0 = last;
while (performance.now() - t0 < DURATION_S * 1000) {
  await new Promise((r) => requestAnimationFrame(r));
  const now = performance.now(), dt = Math.min(0.25, (now - last) / 1000); last = now; frames += 1;
  if (dt <= 0) continue;
  const me = K.avatar?.position || centre, V = c.visible();
  byId.clear(); for (const v of V.vehicles) { if (byId.has(v.id)) { out.counts.twice = (out.counts.twice || 0) + 1; if (out.hops.length < 3) out.hops.push({ twice: v.id, parked: Boolean(v.parked), other_parked: Boolean(byId.get(v.id).parked), apart: r1(Math.hypot(v.x - byId.get(v.id).x, v.z - byId.get(v.id).z)) }); } byId.set(v.id, v); }
  const seen = new Set();
  for (const v of V.vehicles) {
    if (!Number.isFinite(v.x) || v.model === "bike" || v.wrecked || !inBox(v)) continue;
    seen.add(v.id);
    let s = cars.get(v.id);
    const far = Math.hypot(v.x - me.x, v.z - me.z);
    if (!s) { cars.set(v.id, s = { x: v.x, z: v.z, yaw: v.yaw, t: now, still: 0, stallAt: null, turn: [], kerb: 0, kerbCounted: false, park: 0, parkCounted: false }); continue; }
    const gap = (now - s.t) / 1000; s.t = now;
    if (gap > 1) { s.x = v.x; s.z = v.z; s.yaw = v.yaw; s.still = 0; s.why = null; s.turn.length = 0; continue; }
    const m = Math.hypot(v.x - s.x, v.z - s.z), dyaw = wrap(v.yaw - s.yaw);
    if (v.parked && !v.moving && m < 0.01) { s.x = v.x; s.z = v.z; s.yaw = v.yaw; s.still = 0; s.why = null; continue; }
    out.car_s += dt;
    if (v.reversing) out.counts.reversing_s += dt;
    // A snap: turned more in a frame than wheels turn a car (30 degrees a second, and what it rolled).
    const most = (0.55 + m * 0.5) * Math.max(dt, 1 / 60) + m * 0.45 + 0.02;
    if (Math.abs(dyaw) > Math.max(0.12, most) && m < 14) {
      out.counts.snap += 1; if (far < 112) out.counts.snap_close += 1;
      push(out.snaps, { id: v.id, deg: Math.round(dyaw * 57.3), moved: r2(m), from_you: Math.round(far), reason: v.reason, parked: Boolean(v.parked), ends: Math.round(v.ends ?? -1), sim: Boolean(v.sim), lost: Boolean(v.lostJump), speed: r1(v.speed || 0), way: wayAt(v) }, far < 112 ? 30 : 3);
    }
    if (m > 25 * dt + 1.5 && far < 112) { out.counts.hop_close += 1; push(out.hops, { id: v.id, m: r1(m), from_you: Math.round(far), reason: v.reason, sim: Boolean(v.sim), held: r2(v._held || 0), lost: Boolean(v.lostJump), parked: Boolean(v.parked), ghost: Boolean(v.ghost), cached: v._cached, solid: v._solid ? [r1(v._solid.ox), r1(v._solid.oz)] : null, base: [r1(v._bx ?? 0), r1(v._bz ?? 0)], at: [r1(v.x), r1(v.z)], lock: v.lock ? 1 : 0, wasParked: s.parked }); }
    // A spin: more than a full turn in twelve seconds without going six metres.
    s.turn.push([now, Math.abs(dyaw), v.x, v.z]);
    while (s.turn.length && now - s.turn[0][0] > 12000) s.turn.shift();
    if (s.turn.length > 20 && now - (s.spunAt || 0) > 12000) {
      let sum = 0; for (const q of s.turn) sum += q[1];
      if (sum > 6.6 && Math.hypot(v.x - s.turn[0][2], v.z - s.turn[0][3]) < 6) {
        s.spunAt = now; out.counts.spin += 1;
        push(out.spins, { id: v.id, turned_deg: Math.round(sum * 57.3), from_you: Math.round(far), reason: v.reason, parked: Boolean(v.parked), ends: Math.round(v.ends ?? -1), onRoad: roadAt(v.x, v.z), x: Math.round(v.x), z: Math.round(v.z), sim: Boolean(v.sim), way: wayAt(v), chain: chain(v.id) });
      }
    }
    // Over the kerb, under way.
    const [w, , l] = dimsOf(v.model), fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
    let off = 0;
    for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) if (!roadAt(v.x + fx * (l / 2 - 0.3) * a + fz * (w / 2 - 0.3) * b, v.z + fz * (l / 2 - 0.3) * a - fx * (w / 2 - 0.3) * b)) off += 1;
    const under = !v.parked && ((v.speed || 0) > 0.3 || m / dt > 0.3);
    if (off >= 2 && under) {
      out.counts.kerb_s += dt; s.kerb += dt;
      const why = (v.ends ?? 99) < 14 ? "at its trip's end" : /going round|backing/.test(v.reason || "") ? "going round something" : "on its way";
      out.kerb_why[why] = r1((out.kerb_why[why] || 0) + dt);
      if (!s.kerbCounted && s.kerb > 1.5) { s.kerbCounted = true; out.counts.kerb += 1; push(out.kerbs, { id: v.id, why, corners_off: off, reason: v.reason, ends: Math.round(v.ends ?? -1), from_you: Math.round(far), x: Math.round(v.x), z: Math.round(v.z), sim: Boolean(v.sim), speed: r1(v.speed || 0) }); }
    } else if (off === 0) s.kerb = Math.max(0, s.kerb - dt);
    // At its trip's end and still not parked: how long it takes over it.
    if (!v.parked && (v.ends ?? 99) < 14 && (v.routeRef ? v.routeD > v.routeRef.length / 2 : false)) { s.park += dt; if (!s.parkCounted && s.park > 20) { s.parkCounted = true; push(out.parking, { id: v.id, s: Math.round(s.park), reason: v.reason, ends: r1(v.ends), onRoad: roadAt(v.x, v.z), from_you: Math.round(far), chain: chain(v.id) }); } }
    // A stall: stood in the lane.
    if (!v.parked && m / dt < 0.15) {
      s.still += dt;
      { const k = D.cars.get(v.id)?.reason ?? v.reason ?? "-"; (s.why ??= {})[k] = (s.why[k] || 0) + dt; }
      if (s.stallAt === null) s.stallAt = { x: v.x, z: v.z };
      for (const lim of [30, 60, 120]) if (s.still >= lim && s.still - dt < lim) {
        out.counts[`stall_${lim}`] += 1;
        const hops = chain(v.id), root = hops[hops.length - 1];
        if (lim === 30) { const k = `${root.reason}${root.held ? " (held as drawn)" : ""}`; out.why_stalled[k] = (out.why_stalled[k] || 0) + 1; }
        const extra = { why: secsOf(s.why), head_why: chainRoot !== v.id ? secsOf(cars.get(chainRoot)?.why) : undefined, head_at: headAt(chainRoot), head_model: byId.get(chainRoot)?.model };
        if (lim === 30) push(out.stalls30, { id: v.id, from_you: Math.round(far), x: Math.round(v.x), z: Math.round(v.z), chain: hops, ...extra }, 60);
        if (lim >= 60) push(out.stalls, { id: v.id, s: lim, from_you: Math.round(far), x: Math.round(v.x), z: Math.round(v.z), onRoad: roadAt(v.x, v.z), chain: hops, ...extra }, 24);
      }
    } else if (m / dt > 0.5) { s.still = 0; s.stallAt = null; s.why = null; }
    s.x = v.x; s.z = v.z; s.yaw = v.yaw; s.parked = Boolean(v.parked);
  }
  // Moving off: each car stood behind another (same way, within 5 m of its tail) -- how long after
  // the one ahead moves off it does, and what its driver gave as the reason meanwhile.
  if (frames % 2 === 0) {
    for (const v of V.vehicles) {
      if (v.parked || v.model === "bike" || !Number.isFinite(v.x) || !inBox(v)) continue;
      const s = cars.get(v.id); if (!s) continue;
      const sp = v.speed || 0;
      if (sp < 0.15) {
        if (!s.q || s.q.gone) {
          // Who is ahead of it, stood too?
          const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw); let best = null, bg = 9;
          for (const o of V.vehicles) { if (o === v || o.parked || (o.speed || 0) > 0.15 || Math.cos(o.yaw - v.yaw) < 0.9) continue; const dx = o.x - v.x, dz = o.z - v.z, f = dx * fx + dz * fz; if (f > 0 && Math.abs(dx * fz - dz * fx) < 1.2) { const g = f - (dimsOf(v.model)[2] + dimsOf(o.model)[2]) / 2; if (g < bg && g < 5) { bg = g; best = o.id; } } }
          s.q = best ? { lead: best, since: now, gap: bg, went: 0, gone: false, why: {} } : null;
        } else {
          const lead = byId.get(s.q.lead);
          if (!s.q.went && lead && (lead.speed || 0) > 0.6 && D.cars.get(s.q.lead)?.reason !== "backing up") s.q.went = now;   // (one backing up is not one moving off)
          // What the rules have, a second after the one ahead is seen to move: who this driver is
          // following and how fast the rules have each of them.
          if (s.q.went && !s.q.sim && now - s.q.went > 1000) { const a = D.cars.get(v.id), b = D.cars.get(s.q.lead); s.q.sim = { follows: a?.leader === s.q.lead ? "same" : a?.leader === null || a?.leader === undefined ? `none [${a?.blockerKind || "-"}]` : (byId.get(a.leader)?.model || String(a.leader).slice(0, 12)), v: r1(a?.v ?? -1), lead_v: r1(b?.v ?? -1), lead_drawn: r1(lead.speed || 0), lead_why: b?.reason, held: (a?.heldDrawn || 0) > (D.nowS || 0) }; }
          if (s.q.went) { const k = v.reason || "-"; s.q.why[k] = (s.q.why[k] || 0) + 1; }
          if (!lead) s.q = null;
        }
      } else if (s.q && !s.q.gone) {
        if (s.q.went && now - s.q.since > 2500) {
          const lag = (now - s.q.went) / 1000, Q = out.queue_starts;
          Q.n += 1; Q.sum += lag; Q[lag < 0.6 ? "under 0.6 s" : lag < 1.5 ? "0.6-1.5 s" : lag < 3 ? "1.5-3 s" : "over 3 s"] += 1;
          const top = Object.entries(s.q.why).sort((a, b) => b[1] - a[1])[0]?.[0] || "-";
          if (lag >= 1.5) { Q.why[top] = (Q.why[top] || 0) + 1; if (Q.examples.length < 24) Q.examples.push({ id: v.id, lag: r1(lag), gap: r1(s.q.gap), why: s.q.why, sim: s.q.sim, from_you: Math.round(Math.hypot(v.x - me.x, v.z - me.z)) }); }
        }
        s.q.gone = true;
      }
    }
  }
  if (frames % 300 === 0) for (const [id, s] of cars) if (!seen.has(id) && now - s.t > 5000) cars.delete(id);
  // Behind glass.
  const inNow = new Set();
  for (const e of c.drawnPeople?.() || V.people) {
    if (!e.indoors || !Number.isFinite(e.x)) continue;
    const far = Math.hypot(e.x - me.x, e.z - me.z);
    if (far > 40) continue;
    inNow.add(e.id);
    const q = indoor.get(e.id);
    if (!q) { indoor.set(e.id, { x: e.x, z: e.z, on: true, t: now, gone: 0, far }); out.indoors.seen += 1; out.indoors.appear += 1; if (far < 20) push(out.indoors.examples, { what: "appeared", id: e.id, from_you: r1(far), activity: e.activity, through: Boolean(e.through) }, 30); continue; }
    if (!q.on) { q.on = true; out.indoors.appear += 1; if (now - q.gone < 4000) { out.indoors.flicker += 1; push(out.indoors.examples, { what: "back", id: e.id, gone_s: r2((now - q.gone) / 1000), moved: r1(Math.hypot(e.x - q.x, e.z - q.z)), from_you: r1(far), was_from_you: r1(q.far), activity: e.activity }, 30); } }
    else { const m = Math.hypot(e.x - q.x, e.z - q.z); if (m > 1.2) { out.indoors.jumps += 1; push(out.indoors.examples, { what: "jumped", id: e.id, m: r1(m), from_you: r1(far), activity: e.activity, moving: e.moving }, 30); } }
    q.x = e.x; q.z = e.z; q.t = now; q.far = far;
  }
  for (const [id, q] of indoor) if (q.on && !inNow.has(id)) { q.on = false; q.gone = now; out.indoors.vanish += 1; }
}
const secs = (performance.now() - t0) / 1000;
for (const k of Object.keys(out.counts)) out.counts[k] = r1(out.counts[k]);
return { seconds: Math.round(secs), fps: r1(frames / secs), centre: { x: Math.round(centre.x), z: Math.round(centre.z) }, held_clock: window.__trackHour ?? false, ...out, car_s: Math.round(out.car_s), drivers: D.tally, knots: (D.knots || []).slice(-8), solid: c.solid?.() ?? null };
