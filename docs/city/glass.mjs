// Breaking glass (docs/171 section 3; numbers in rules.json ``crime.glass``): what a blow does to a
// pane, the hole it leaves and who fits through it, what the shards cost, and the pane after:
// broken till you are out of sight, boarded up about four real minutes later, whole two game days on.
//
//   kindOf(pane, use)                home | door | shop, and its glass
//   blowOnPane(M, R, pane, was, {tool, joules, u, v, tired})   (tired: hard blows it has had and stood) {outcome: "bounce"|"crazed"|"broken"|"wider", now}
//   fits(R, pane, now)               whether a ducked body goes through, or why not
//   cutFor(R, now, speed)            health the shards left in the frame take
//   due(world, now)                  "boarded" | "whole" | null: what it is to be next, when nobody looks
//
// A pane is {id, x, y, z, w, h, nx, nz, sill, gap, floor} in metres (tools/unreal/panes.mjs); ``u``
// and ``v`` are from its middle, along it and up. A pane's state, kept by the world (``W.panes``):
// {id, pane, kind, state: "crazed"|"broken"|"boarded", at, tore_j, ragged 0..1, hole {u0, u1, v0, v1},
// hits [[u, v]], unseen}. Only panes something has happened to are kept.
//
// The change to boards and back is asked for only when the camera cannot see the pane (Unreal says so:
// ``unseen``, then ``turn``); the world says only whether it is time. (tests/city_glass.test.mjs)

export const GLASS_COMMANDS = ["glass"];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), r3 = (v) => Math.round(v * 1000) / 1000 + 0;
const DAY = 86_400_000;

//: What kind of glass it is: a shop's large front, a door's, or a home's window.
export function kindOf(pane, use = "residential") {
  if (pane.w <= 1.15 && pane.h >= 1.5 && pane.sill !== null && pane.sill < 0.35) return "door";
  return use !== "residential" && pane.w * pane.h >= 1.4 && (pane.sill ?? 9) < 1.4 ? "shop" : "home";
}
//: A thing thrown, as the material engine strikes with it: its own implement, or a rough lump of it.
const LUMPS = { brick: "clay_brick", cinder_block: "concrete" };
export function implementFor(M, item, kg = 1) {
  const known = { hammer: "claw_hammer", sledgehammer: "sledgehammer", crowbar: "crowbar", glass_bottle: "glass_bottle", beer: "glass_bottle", wine: "glass_bottle", bat: "aluminium_bat", pocket_knife: "pocket_knife", kitchen_knife: "chef_knife", fist: "fist" }[item];
  if (known) return M.tool(known);
  return { ...M.tool("fist"), id: item, name: item, substance: LUMPS[item] || M.tool("fist").substance, mass_kg: kg, strike_mass_kg: kg, grip_limit_n: 1e5, face: { kind: "sphere", radius_m: LUMPS[item] ? 0.006 : 0.04 } };
}
export const wholeHole = (pane) => ({ u0: -pane.w / 2, u1: pane.w / 2, v0: -pane.h / 2, v1: pane.h / 2 });
export function blowOnPane(M, R, pane, was, { tool, joules, u = 0, v = 0, kind, tired = 0 }) {
  const G = R.crime.glass, K = G.kinds[kind], hw = pane.w / 2, hh = pane.h / 2;
  if (was?.state === "boarded") return { outcome: "bounce", now: was };
  u = r3(clamp(u, -hw, hw)); v = r3(clamp(v, -hh, hh));
  const base = was || { id: String(pane.id), pane, kind, state: null, tore_j: 0, ragged: 0, hole: null, hits: [], unseen: null };
  // Through what is open already: nothing is met.
  const h = base.hole; if (h && u > h.u0 + 0.05 && u < h.u1 - 0.05 && v > h.v0 + 0.05 && v < h.v1 - 0.05) return { outcome: "through", now: was };
  if (base.state !== "crazed") {
    const body = M.body({ substance: K.substance, shape: "plate", thickness_m: K.thickness_m, span_m: Math.min(pane.w, pane.h, 1.6), fixed: true });
    const r = M.strike(tool, body, { feature: "face", energy_j: Math.max(0, joules + tired) * (K.flaw || 1), mode: "throw" }), gave = ["shatter", "crack", "through"].includes(r.outcome) || r.broken;
    if (!gave) return { outcome: "bounce", now: was || null };
    if (K.laminated && !h) return { outcome: "crazed", now: { ...base, state: "crazed", hits: [...base.hits, [u, v]] } };
  }
  const now = { ...base, hits: [...base.hits, [u, v]].slice(-8) };
  if (base.state === "crazed") { now.tore_j = Math.round(base.tore_j + joules); if (now.tore_j < K.tear_j) return { outcome: "crazed", now }; }
  // The hole: all of it where nothing is left (tempered); else as wide as the blow was hard, about where it landed.
  let hole = wholeHole(pane);
  if (K.opens) {
    const k = clamp(joules / 130, 0, 1.6), half = (K.opens[0] + (K.opens[1] - K.opens[0]) * Math.min(1, k)) / 2 * (k > 1 ? k : 1);
    const span = (at, side, to) => { const a = clamp(at - to, -side, side), b = clamp(at + to, -side, side); return side * 2 - (b - a) < 0.35 ? [-side, side] : [a, b]; };
    const [u0, u1] = span(u, hw, half), [v0, v1] = span(v, hh, half * 1.25);
    hole = h ? { u0: Math.min(h.u0, u0), u1: Math.max(h.u1, u1), v0: Math.min(h.v0, v0), v1: Math.max(h.v1, v1) } : { u0, u1, v0, v1 };
  }
  now.hole = Object.fromEntries(Object.entries(hole).map(([k, x]) => [k, r3(x)])); now.ragged = K.ragged; now.state = "broken";
  return { outcome: h ? "wider" : "broken", now };
}
//: With a tool, the glass left in the frame knocked out: the whole opening, and safe.
export const cleared = (pane, now) => ({ ...now, hole: wholeHole(pane), ragged: 0 });

export function fits(R, pane, now) {
  const [w, h] = R.crime.glass.fit, o = now?.state === "broken" ? now.hole : null;
  if (!o) return { ok: false, why: now?.state === "crazed" ? "It has cracked, but it holds. Hit it again." : now?.state === "boarded" ? "Boarded up." : "The glass is whole." };
  if (pane.gap !== null && pane.gap !== undefined && pane.gap < 1) return { ok: false, why: "There is a wall behind it." };
  if (o.u1 - o.u0 < w - 1e-6 || o.v1 - o.v0 < h - 1e-6) return { ok: false, why: pane.w < w || pane.h < h ? "Too small to get through." : "The hole is too small. Break more of it." };
  if (pane.sill !== null && pane.sill !== undefined && pane.sill + o.v0 + pane.h / 2 > 1.35) return { ok: false, why: "Too high to climb." };
  return { ok: true };
}
//: Health lost going through: none with the frame clear; else 4 to 18, by how much is left and how fast.
export function cutFor(R, now, speed = 1) {
  const G = R.crime.glass; if (!now?.ragged) return 0;
  const fast = clamp((speed - G.cut_ms[0]) / (G.cut_ms[1] - G.cut_ms[0]), 0, 1), most = Math.max(...Object.values(G.kinds).map((k) => k.ragged)), many = clamp(now.ragged / most, 0, 1);
  return Math.round(G.cut[0] + (G.cut[1] - G.cut[0]) * (0.35 * many + 0.65 * many * fast));
}
export function due(world, now) {
  const G = world.R.crime.glass; if (!now) return null;
  if (world.now >= now.at + G.whole_game_days * DAY && now.unseen) return "whole";
  if (now.state === "boarded" || !now.unseen) return null;
  return world.now >= world.clock.after(now.unseen, G.board_real_min * 60_000) ? "boarded" : null;
}

export function installGlass(CityWorld, CityError) {
  const W = CityWorld.prototype, fail = (why) => { throw new CityError(why); };
  const STATES = ["crazed", "broken"], num = (v, a, b) => clamp(Number(v) || 0, a, b);
  const toJSON = W.toJSON, fromJSON = CityWorld.fromJSON;
  W.toJSON = function () { const o = toJSON.call(this); if (this.panes?.size) o.panes = [...this.panes]; return o; };
  CityWorld.fromJSON = function (R, o) { const w = fromJSON.call(this, R, o); w.panes = new Map(o.panes || []); return w; };
  const told = (q) => ({ id: q.id, x: q.pane.x, y: q.pane.y, z: q.pane.z, w: q.pane.w, h: q.pane.h, nx: q.pane.nx, nz: q.pane.nz, kind: q.kind, place: q.pane.place || null });
  //: ``do``: "hit" (``now``: what blowOnPane made of it), "clear", "through" ({speed}), "unseen", "turn" ({to}).
  W.cmd_glass = function (pid, { do: what, id, now = null, speed = 1, to = null } = {}) {
    const p = this.player(pid), G = this.R.crime.glass, all = (this.panes ||= new Map()), key = String(id || now?.id || "");
    const near = (q) => { if (p.x !== undefined && Math.hypot(p.x - q.pane.x, p.z - q.pane.z) > (what === "hit" ? 40 : G.reach_m + 4)) fail("out of reach"); };
    if (!key) fail("no glass there");
    const had = all.get(key);
    if (what === "hit") {
      const q = now?.pane; if (!q || !STATES.includes(now.state) || !G.kinds[now.kind] || ![q.x, q.y, q.z, q.w, q.h].every(Number.isFinite)) fail("no glass there");
      const pane = { id: key, x: q.x, y: q.y, z: q.z, w: num(q.w, 0.1, 12), h: num(q.h, 0.1, 8), nx: num(q.nx, -1, 1), nz: num(q.nz, -1, 1), sill: Number.isFinite(q.sill) ? q.sill : null, gap: Number.isFinite(q.gap) ? q.gap : null, floor: Number.isFinite(q.floor) ? q.floor : null, place: q.place ? String(q.place).slice(0, 40) : null };
      const hole = now.hole ? { u0: num(now.hole.u0, -6, 6), u1: num(now.hole.u1, -6, 6), v0: num(now.hole.v0, -4, 4), v1: num(now.hole.v1, -4, 4) } : null;
      const rec = { id: key, pane, kind: now.kind, state: now.state, at: had?.at ?? this.now, tore_j: num(now.tore_j, 0, 1e5), ragged: num(now.ragged, 0, 1), hole, hits: (Array.isArray(now.hits) ? now.hits : []).slice(-8).map((x) => [num(x?.[0], -6, 6), num(x?.[1], -4, 4)]), unseen: null, by: pid };
      near(rec); all.set(key, rec); if (all.size > 400) all.delete(all.keys().next().value);
      const out = { state: rec.state };
      if (!had) { const o = this.offence(p, "vandalism", { memo: "breaking a window", alarm: rec.kind === "shop", x: pane.x, z: pane.z }); if (now.left && p.traced?.[now.left]) o.weapon = p.traced[now.left]; out.offence = { id: o.id, crime: o.crime, severity: o.severity, alarm: o.alarm }; }
      if (rec.state === "broken" && had?.state !== "broken") this.emit("glass", { pane: told(rec), state: "broken" });
      return out;
    }
    if (!had) fail("that glass is whole");
    if (what === "unseen") { had.unseen ??= this.now; return { due: due(this, had) }; }
    if (what === "turn") {
      if (!to || due(this, had) !== to) fail("not yet");
      if (to === "whole") all.delete(key); else Object.assign(had, { state: "boarded", hole: null, ragged: 0 });
      this.emit("glass", { pane: told(had), state: to });
      return { state: to };
    }
    near(had);
    if (what === "clear") { if (had.state !== "broken") fail("nothing to knock out"); all.set(key, { ...had, ...cleared(had.pane, had) }); return { state: "broken", clear: true }; }
    if (what === "through") {
      const f = fits(this.R, had.pane, had); if (!f.ok) fail(f.why);
      const hurt = cutFor(this.R, had, num(speed, 0, 9)), out = { hurt };
      if (hurt) Object.assign(out, this.cmd_hurt(pid, { amount: hurt, cause: "cut by glass" }));
      if (had.entered !== pid && String(p.home?.building ?? "") !== String(had.pane.place)) { had.entered = pid; const o = this.offence(p, "burglary", { memo: "climbing in through a broken window", x: had.pane.x, z: had.pane.z }); out.offence = { id: o.id, crime: o.crime, severity: o.severity, alarm: false }; }
      return out;
    }
    return fail("no such thing to do with glass");
  };
}
