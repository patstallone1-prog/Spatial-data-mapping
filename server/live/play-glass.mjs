// Bricks and glass as the player in Unreal has them (docs/174; the rules are docs/city/glass.mjs).
// LiveCrime (play-crime.mjs) makes one. It throws what is in the hand along its arc, finds the pane
// (or wall, or person) it meets, and tells the world what the blow did there.
//
//   glass   [{id, state, kind, x, y, z, w, h, nx, nz, sill, floor, hole, u, v, ragged, fresh, next}]
//           the panes something has happened to, near you. ``next``: what it is due to be once
//           nobody can see it, which Unreal answers with {act: "glass", do: "turn", id, to}
//   loose   [{id, item, x, z, y}]   things lying within reach of a look (a click picks one up)
//   hand    what is in your hand (an item's id), or null
//   throws  [{n, item, from, v, s, end, hit}]   an arc: from where, how fast (m/s), for how long (s)
//
// Acts: {act: "glass", do: "unseen"|"turn"|"clear"|"through", id, ...}, {act: "pick_up", id},
// {act: "throw", charge 0..1, yaw, aim [x, y, z] (what is looked at, Unreal's cm) or pitch (radians up)}, {act: "hold", item}.
import { inHand } from "./vault.mjs";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { blowOnPane, due, fits, implementFor, kindOf } from "../../docs/city/glass.mjs";
import { throwOf } from "../../docs/city/handling.mjs";
import { createMechanics } from "../../docs/city/mechanics.mjs";
import { hash32 } from "../../docs/city/people.mjs";
import { readPanes } from "./panes.mjs";

const CATALOGUE = fileURLToPath(new URL("../../docs/object-catalogue.json", import.meta.url));
//: How far off broken panes and loose things are told of (m); a throw's step (s) and longest (s).
const TOLD_M = 160, LOOSE_M = 28, LOW_M = 9, STEP_S = 1 / 60, MOST_S = 4, G = 9.81, KEEP_MS = 2500;
//: Loose bricks: beside the wall of about one building in this many, one or two.
const BRICK_ONE_IN = 9;
//: How far back from its building's outline a window may stand (m).
const RECESS_M = 0.7;

//: How far up to throw at ``speed`` to hit ``to`` (the flatter of the two ways): out of reach, as far as it goes.
export function loft(from, to, speed) {
  const L = Math.max(0.3, Math.hypot(to.x - from.x, to.z - from.z)), h = to.y - from.y, v2 = speed * speed, q = v2 * v2 - G * (G * L * L + 2 * h * v2);
  return q < 0 ? Math.PI / 4 : Math.atan((v2 - Math.sqrt(q)) / (G * L));
}

export class LiveGlass {
  constructor(crime, { panes = null, mechanics = null } = {}) {
    Object.assign(this, { crime, play: crime.play, R: crime.R, throws: [], fresh: new Map(), had: new Map(), taken: new Set(), seen: new Set(), tired: new Map() });
    try { this.panes = panes || readPanes(); } catch (error) { this.play.log(`no panes to break: ${error.message}`); this.panes = readPanes(null, { schema: "kerbside.panes/1", fields: [], panes: [] }); }
    const catalogue = JSON.parse(readFileSync(CATALOGUE, "utf8")); this.M = mechanics || createMechanics(catalogue); this.forms = catalogue.mechanics?.forms || {};
  }
  //: The world's own record of a pane, with what was done since it was last read.
  of(id) { return this.had.has(id) ? this.had.get(id) : this.play.world()?.panes?.get(id) || null; }
  all() { const m = new Map(this.play.world()?.panes || []); for (const [k, v] of this.had) if (v) m.set(k, v); else m.delete(k); return [...m.values()]; }
  kind(pane) { const place = this.play.live.city.footprintAt(pane.x - pane.nx * 0.8, pane.z - pane.nz * 0.8)?.pl; return { kind: kindOf(pane, place?.use || "residential"), place: place?.id ?? null }; }

  //: Whether a window of this building is broken now.
  openedAt(place) { return this.all().some((q) => q.state === "broken" && String(this.kind(q.pane).place) === String(place)); }

  async act(body) {
    switch (body.act) {
      case "glass": return this.glass(body);
      case "pick_up": return this.pickUp(String(body.id));
      case "throw": return this.throwIt(body);
      default: return null;
    }
  }
  async glass({ do: what, id, to = null, speed = 0 }) {
    const P = this.play, q = this.of(String(id));
    if (!q) return { ok: false, error: "that glass is whole" };
    if (what === "through") {
      const f = fits(this.R, q.pane, q); if (!f.ok) { P.notify(f.why); return { ok: false, error: f.why }; }
      const r = await P.send("glass", { do: "through", id: q.id, speed });
      if (!r.ok) { P.notify(r.error); return r; }
      if (r.hurt) { P.sounds.hear("fall"); P.notify(`The glass cuts you: -${r.hurt} health.`); }
      if (r.offence) P.police.crime(r.offence, { x: q.pane.x, z: q.pane.z }, {});
      return r;
    }
    if (!["unseen", "turn", "clear"].includes(what)) return { ok: false, error: "no such thing" };
    const r = await P.send("glass", { do: what, id: q.id, to });
    if (r.ok && what === "turn") this.had.set(q.id, to === "whole" ? null : { ...q, state: "boarded", hole: null, ragged: 0 });
    if (r.ok && what === "unseen") this.had.set(q.id, { ...q, unseen: q.unseen ?? P.world()?.now ?? P.now() });
    if (what === "clear") { if (r.ok) { this.had.set(q.id, { ...q, ragged: 0, hole: { u0: -q.pane.w / 2, u1: q.pane.w / 2, v0: -q.pane.h / 2, v1: q.pane.h / 2 } }); P.sounds.hear("glass", q.pane, { db: -8 }); P.notify("The frame is clear."); } else P.notify(r.error); }
    return r;
  }

  // ---- things lying about --------------------------------------------------------------------------
  loose() {
    const P = this.play, at = P.at, w = P.world(), out = [];
    for (const i of w?.items?.values() || []) if (!this.taken.has(i.id) && Math.hypot(i.x - at.x, i.z - at.z) < LOOSE_M) out.push({ id: i.id, item: i.item, x: i.x, z: i.z, y: i.y ?? null });
    if (!this.spots || Math.hypot(at.x - this.spots.x, at.z - this.spots.z) > 12) {
      const list = [];
      for (const pl of P.live.roster.places.values()) if (Math.hypot(pl.x - at.x, pl.z - at.z) < LOOSE_M * 2 && hash32(String(pl.id), "brick") % BRICK_ONE_IN === 0) { const wall = this.byWall(pl); if (wall) list.push({ id: `brick:${pl.id}`, item: "brick", x: wall.x, z: wall.z, y: null }); }
      this.spots = { x: at.x, z: at.z, list };
    }
    for (const b of this.spots.list) if (!this.taken.has(b.id) && !w?.found?.has(b.id)) out.push(b);
    return out;
  }
  //: On the pavement at a building's front, a hand from its wall.
  byWall(pl) {
    const f = pl.front || pl; if (!Number.isFinite(f.x)) return null;
    const away = Math.atan2(f.z - pl.z, f.x - pl.x), side = (hash32(String(pl.id), "side") % 100) / 100 * 4 - 2;
    for (let d = 0; d < 14; d += 0.25) { const x = pl.x + Math.cos(away) * d - Math.sin(away) * side, z = pl.z + Math.sin(away) * d + Math.cos(away) * side; if (d > 0.5 && !this.play.live.city.footprintAt(x, z)) return this.play.live.city.footprintAt(x + 0.3 * Math.cos(away), z + 0.3 * Math.sin(away)) ? null : { x: x + 0.25 * Math.cos(away), z: z + 0.25 * Math.sin(away) }; }
    return null;
  }
  async pickUp(id) {
    const P = this.play, it = this.loose().find((q) => q.id === id); if (!it) return { ok: false, error: "nothing there to pick up" };
    if (Math.hypot(it.x - P.at.x, it.z - P.at.z) > 2.6) { P.notify("Go a little nearer to pick it up."); return { ok: false, error: "too far" }; }
    const r = await P.send("pick_up", { id, ...(id.startsWith("brick:") ? { found: it } : {}) });
    if (!r.ok) { P.notify(r.error); return r; }
    this.taken.add(id); const h = await P.send("hold", { item: it.item }); if (h.ok) this.holding = it.item;
    await P.fresh?.();
    return r;
  }
  //: What is drawn in your hand: the thing, and the model of it where that is another's name (vault.mjs inHand).
  held() { const id = this.crime.work?.busyHands() ? null : this.hand(), m = inHand(this.R, id); return { hand: id, ...(m && m.model !== id ? { hand_model: m.model, hand_scale: m.scale } : {}) }; }
  hand() { const p = this.play.self(); return this.holding !== undefined ? this.holding : p?.hands || null; }

  // ---- thrown --------------------------------------------------------------------------------------
  async throwIt({ charge = 1, pitch = 0.2, yaw = null, aim = null }) {
    const P = this.play, item = this.hand(), C = this.R.crime.glass.charge; if (!item) return { ok: false, error: "nothing in your hand to throw" };
    if (P.hold || P.car.active || P.moment || this.busy) return { ok: false, error: "not now" };
    const T = throwOf(this.R, item, P.self()?.vitals?.strength ?? 50); if (!T.ok) { P.notify(T.reason); return { ok: false, error: T.reason }; }
    const k = C[0] + (C[1] - C[0]) * Math.max(0, Math.min(1, Number(charge) || 0)), speed = T.speed * k, way = Number.isFinite(yaw) ? yaw : P.at.yaw;
    const up = Math.max(-1.2, Math.min(1.3, Array.isArray(aim) && aim.length === 3 && aim.every(Number.isFinite) ? loft({ x: P.at.x, y: P.at.y + 1.6, z: P.at.z }, { x: aim[0] / 100, y: aim[2] / 100, z: aim[1] / 100 }, speed) : Number(pitch) || 0));
    const v = { x: -Math.sin(way) * Math.cos(up) * speed, y: Math.sin(up) * speed, z: -Math.cos(way) * Math.cos(up) * speed };
    const from = { x: P.at.x - Math.sin(way) * 0.35 + Math.cos(way) * 0.25, y: P.at.y + 1.6, z: P.at.z - Math.cos(way) * 0.35 - Math.sin(way) * 0.25 }, E = T.energy * k * k;
    const f = this.flight(from, v, P.at.y); this.n = (this.n || 0) + 1; this.busy = true; this.holding = null;
    this.throws.push({ n: this.n, item, from, v, s: f.s, end: f.at, hit: f.kind, t: P.now() }); if (this.throws.length > 6) this.throws.shift();
    const to = f.kind === "glass" && !f.stops ? f.beyond : f.rest, landed = P.send("throw", { item, to: { x: to.x, y: to.y, z: to.z }, ...(f.who ? { hit: { id: f.who.id, name: f.who.person?.name, role: f.who.person?.role, age: f.who.person?.age, x: f.who.x, z: f.who.z, yaw: f.who.yaw }, witnesses: P.witnesses(f.who.x, f.who.z, f.who.id) } : {}) });
    const r = await landed; await new Promise((done) => setTimeout(done, P.random === Math.random ? f.s * 1000 : 0)); this.busy = false;
    if (!r.ok) { P.notify(r.error); this.holding = undefined; return r; }
    if (f.kind === "glass") await this.struck(f.pane, { item, joules: E, u: f.u, v: f.v, left: true });
    else if (f.who) { P.sounds.hear("punch", f.who); if (r.hit?.down) P.down(f.who.id, f.who.x, f.who.z, way + Math.PI, {}); if (r.hit?.offence) P.police.crime(r.hit.offence, f.who, { victim: { id: f.who.id, name: f.who.person?.name } }); }
    else P.sounds.hear("crash_small", f.at, { db: -16 });
    if (P.fresh) await P.fresh(); this.holding = undefined;
    return { ok: true, hit: f.kind, pane: f.pane?.id || null, joules: Math.round(E), lands: r.lands };
  }
  //: Along its arc till it meets glass, a person, a wall or the ground.
  flight(from, v, ground) {
    const P = this.play; let a = { ...from }, t = 0, deep = null;
    while (t < MOST_S) {
      const n = t + STEP_S, b = { x: from.x + v.x * n, y: from.y + v.y * n - G / 2 * n * n, z: from.z + v.z * n }, h = this.panes.hit(a, b);
      if (h) {
        const q = this.of(h.pane.id), o = q?.state === "broken" ? q.hole : null;
        if (!(o && h.u > o.u0 && h.u < o.u1 && h.v > o.v0 && h.v < o.v1)) { const L = Math.hypot(v.x, v.z) || 1; return { kind: "glass", pane: h.pane, u: h.u, v: h.v, s: t + STEP_S * h.t, at: h.at, rest: { x: h.at.x + h.pane.nx * 0.5, y: ground, z: h.at.z + h.pane.nz * 0.5 }, beyond: { x: h.at.x + v.x / L * 1.4, y: h.pane.floor ?? ground, z: h.at.z + v.z / L * 1.4 }, stops: q?.state === "boarded" }; }
        this.inside = h.pane;
      }
      const who = P.people.find((q) => !q.down && Math.hypot(q.x - b.x, q.z - b.z) < 0.35 && b.y - ground > 0.1 && b.y - ground < 1.85); if (who) return { kind: "person", who, s: n, at: b, rest: { x: b.x, y: ground, z: b.z } };
      const low = this.inside ? this.inside.floor ?? ground : ground;
      if (b.y <= low + 0.04) { const i = this.inside; this.inside = null; return { kind: "ground", s: n, at: { ...b, y: low }, rest: { x: b.x, y: low, z: b.z }, through: i?.id || null }; }
      // (An outline is the building's outermost line: a window stands a little back in it, so the wall is met only past that.)
      if (!this.inside && P.live.city.footprintAt(b.x, b.z)) deep = (deep ?? 0) + Math.hypot(b.x - a.x, b.z - a.z);
      if (deep > RECESS_M) return { kind: "wall", s: n, at: b, rest: { x: a.x - v.x * 0.03, y: ground, z: a.z - v.z * 0.03 } };
      a = b; t = n;
    }
    this.inside = null; return { kind: "ground", s: t, at: a, rest: { x: a.x, y: ground, z: a.z } };
  }
  //: A blow on a pane, by a thing thrown at it (or swung: ``joules`` of it).
  async struck(pane, { left = false, item, joules, u, v }) {
    const P = this.play, was = this.of(pane.id), { kind, place } = this.kind(pane);
    const r = blowOnPane(this.M, this.R, { ...pane, place }, was, { tool: implementFor(this.M, item, this.R.items[item]?.kg || 1), joules, u, v, kind, tired: this.tired.get(pane.id) || 0 });
    if (r.outcome === "bounce") {
      // (A hard blow it stood has still weakened it: the next goes on top of it.)
      const hard = joules >= this.R.crime.glass.tired_j && was?.state !== "boarded"; if (hard) this.tired.set(pane.id, (this.tired.get(pane.id) || 0) + joules);
      P.sounds.hear("crash_small", pane, { db: -18 }); P.notify(was?.state === "boarded" ? "It is boarded up." : hard ? "It bounces off, but the glass gave. Hit it again." : "It bounces off. Throw something heavier, or harder."); return r;
    }
    if (r.outcome === "through") return r;
    this.tired.delete(pane.id);
    P.sounds.hear("glass", pane);
    const now = { ...r.now, u, v }; this.had.set(pane.id, now); this.fresh.set(pane.id, P.now());
    const s = await P.send("glass", { do: "hit", id: pane.id, now: { ...r.now, ...(left ? { left: item } : {}) } });
    if (!s.ok) { P.notify(s.error); this.had.delete(pane.id); return r; }
    if (r.outcome === "crazed") P.notify("It cracks, but it holds. Hit it again.");
    if (s.offence) P.police.crime(s.offence, { x: pane.x, z: pane.z }, { alarm: s.offence.alarm });
    for (const q of P.people) if (!q.down && !P.reacting.has(q.id) && Math.hypot(q.x - pane.x, q.z - pane.z) < 26) P.reacting.set(q.id, { kind: "look", until: P.now() + 3200, t: P.now() });
    return r;
  }

  snapshot() {
    const P = this.play, at = P.focus(), now = P.now(), w = P.world(), out = [];
    for (const q of this.all()) {
      if (Math.hypot(q.pane.x - at.x, q.pane.z - at.z) > TOLD_M) continue;
      const { x, y, z, w: wide, h, nx, nz, sill, floor } = q.pane, [u, v] = q.hits?.[0] || [0, 0];
      out.push({ id: q.id, state: q.state, kind: q.kind, x, y, z, w: wide, h, nx, nz, sill, floor, hole: q.hole, u, v, ragged: q.ragged, fresh: now - (this.fresh.get(q.id) ?? -Infinity) < 4000, next: w ? due(w, q) : null, seen: q.unseen ? 0 : 1, way: fits(this.R, q.pane, q).ok });
    }
    this.throws = this.throws.filter((t) => now - t.t < KEEP_MS + t.s * 1000);
    // The low panes about you, whole or not: nobody walks through glass (Unreal's tiles let you).
    const low = P.car.active ? [] : this.panes.near(at.x, at.z, LOW_M).filter((q) => q.sill !== null && q.sill < 1.3 && q.h > 0.6 && (q.gap === null || q.gap > 0.5) && Math.abs(q.y - q.h / 2 - at.y) < 3).slice(0, 24);
    return { glass: out.slice(0, 40), low: low.map(({ id, x, y, z, w, h, nx, nz }) => ({ id, x, y, z, w, h, nx, nz })), loose: P.car.active ? [] : this.loose().slice(0, 24), ...this.held(), throws: this.throws.map(({ t, ...q }) => q) };
  }
}
