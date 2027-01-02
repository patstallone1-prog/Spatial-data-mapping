// A new player's first minutes (the owner, 1 January 2027): a line on the ground from where they stand to their own front
// door, and one thing to do at a time, each with its key: walk, over some old planks, in at the door, sit down, and then
// what this house is. Last, whether they want to change what stands in it. Once, for a player whose city began with this
// (begin), and it goes on after a quit: the stage is in the save (home-save.mjs).
//
//   go     the line, the planks half way; W, then Space at the planks, then Enter at the door
//   sit    inside: the line goes on to the chair nearest the door
//   told   sitting: what the house is, and what it costs
//   offer  the home editor
//   done
//
// It is only ever shown, never in the way: away from home, in a car, held, or with a question up, nothing of it is there, and
// it is there again when you come back. ``skip`` ends it.
import { entranceOf, walkWay } from "./home-plan.mjs";
import { OUTSIDE_M } from "./home.mjs";
import { money } from "./phone-parts.mjs";

//: How far from the door they begin (m), the longest that is free, and how far out from the wall the way there is.
const START_M = [20, 18, 16, 14, 12, 10, 8], OUT_M = OUTSIDE_M;
//: So near the planks the jump is asked for; so near the door, the door; so far from home nothing is said.
const PLANKS_M = 4.5, DOOR_M = 2.6, AWAY_M = 45;
//: The planks lie this long after you have gone in (ms): Unreal takes them away once nobody looks.
const PLANKS_MS = 90_000;
//: How far from the planks' middle nobody walks (m), and how long before them they begin to go round.
const CLEAR_M = 1.05, ROUND_M = 5;
const SKIP = { id: "tutorial_skip", word: "Skip this" };
const cm = (p) => [Math.round(p[0] * 1000) / 10, Math.round(p[1] * 1000) / 10];

export class Tutorial {
  //: ``home()``: the spot outside your door ({x, z, yaw, building}); ``door(building)``: {x, z, nx, nz}, n the way in;
  //: ``free(x, z)``: whether one can stand there; ``plan(building)``: the home's rooms as they stand ({house, origin: {x, z}}), a promise.
  constructor(play, { save, home, door, free = () => true, plan = async () => null, edit = null }) { Object.assign(this, { play, save, homeAt: home, door, free, plan, edit, near: null, way: null, rooms: null }); }
  get stage() { return this.save.all.tutorial?.stage || "done"; }
  to(stage) { if (this.stage === stage) return; this.save.all.tutorial = { stage }; this.save.keep(); this.asked = false; }
  //: A player whose city has just begun.
  begin() { if (this.save.all.tutorial) return; this.to("go"); }
  skip() { this.to("done"); if (this.play.choices.is("tutorial")) this.play.choices.close(); return { ok: true }; }

  //: The way in, found once a home: from up the street, along the front, to the door.
  find() {
    const h = this.homeAt(), d = h && this.door(h.building); if (!d) return null; if (this.way?.building === h.building && this.way.door === d) return this.way;
    const along = (s, out = OUT_M) => [d.x - d.nx * out - d.nz * s, d.z - d.nz * out + d.nx * s];
    let s = 0;
    for (const m of START_M) { const good = [m, -m].find((q) => { for (let k = 1; k <= m * 2; k += 1) if (!this.free(...along(Math.sign(q) * k / 2))) return false; return true; }); if (good) { s = good; break; } }
    const start = s ? along(s) : [h.x, h.z], foot = along(0), half = along(s / 2);
    return (this.way = { building: h.building, door: d, start, foot, line: [start, foot, [d.x, d.z]], planks: s ? { x: half[0], z: half[1], yaw: Math.atan2(foot[0] - start[0], foot[1] - start[1]) } : null,
      spot: s ? { x: start[0], z: start[1], yaw: Math.atan2(-(foot[0] - start[0]), -(foot[1] - start[1])), building: h.building, address: h.address, along: true } : h });
  }
  //: Where a new player is put down: up the street, looking along the line. Everybody else: outside their door.
  spot(usual) { return this.stage === "go" ? this.find()?.spot || usual : usual; }

  //: How far inside the door you are (m), or null: not in your house.
  within() { const w = this.way, at = this.play.at; if (!w) return null; const d = w.door, a = (at.x - d.x) * d.nx + (at.z - d.z) * d.nz; return String(this.play.room ?? "") === String(w.building) || (a > 0.5 && Math.hypot(at.x - d.x, at.z - d.z) < 12 && !this.free(at.x, at.z)) ? a : null; }
  busy() { const P = this.play; return Boolean(P.hold || P.moment || P.car.active || P.riding || P.courtroom.active || P.police?.chase?.on); }

  step() {
    const stage = this.stage; if (stage === "done") { this.near = null; return; }
    const P = this.play, w = this.find(), now = P.now(); this.near = null; if (!w || this.busy()) return;
    const at = P.at, inside = this.within(), far = Math.hypot(at.x - w.door.x, at.z - w.door.z); if (far > AWAY_M) return;
    if (stage === "go") {
      if (inside !== null) { this.inAt = now; this.to("sit"); return; }
      // (Past the planks is past them, whichever way round them one went.)
      const s = w.planks ? (w.planks.x - at.x) * (w.foot[0] - w.start[0]) + (w.planks.z - at.z) * (w.foot[1] - w.start[1]) : -1, toPlanks = w.planks ? Math.hypot(w.planks.x - at.x, w.planks.z - at.z) : Infinity;
      if (s < 0) this.over = true;
      this.near = far < DOOR_M ? "Press Enter to go in." : !this.over && s > 0 && toPlanks < PLANKS_M ? "Press Space to jump over the wood." : "Go into your house. Hold W to walk.";
      return;
    }
    if (inside === null && !P.asks.seat) { this.near = stage === "sit" && far < 8 ? "Go back into your house. Press Enter at the door." : null; return; }
    if (stage === "sit") {
      if (P.asks.seat) { this.sat = now; this.to("told"); return; }
      this.chair(); this.near = this.seat ? "Sit down in the chair. Look at it and click." : "Sit down. Look at a chair and click."; return;
    }
    // Sat down: said once they are settled, and not over another question.
    if (now - (this.sat || 0) < 1200 || P.choices.open || P.screen) return;
    if (stage === "told") this.tell(); else if (stage === "offer") this.offer();
  }
  //: What the house is. Every line is the rule as the city has it: the rent and its free months (homes.mjs lease), what is kept
  //: when you are killed (loseOnHand takes only what is on you), and stolen things put away at home (robbery.mjs).
  tell() {
    const P = this.play, R = P.R, L = R.housing.lease, rent = P.self()?.lease?.rent, free = L.first_free_months;
    P.choices.ask({ id: "tutorial", title: "This is your house", lines: [
      rent ? `After the first ${free} months you owe rent of ${money(R, rent)} a month to keep it.` : null,
      "Anything in the vault here is safe. It is kept even if you are killed.",
      "Put stolen goods in the vault once you have lost the police, and they are registered as yours."],
    options: [{ id: "next", word: "All right", run: () => { this.to(this.edit ? "offer" : "done"); return { ok: true }; } }], leave: "Close", onLeave: () => this.to(this.edit ? "offer" : "done") });
  }
  offer() {
    this.play.choices.ask({ id: "tutorial", title: "Do you want to change your home?", lines: ["Move the furniture, take it out, or choose other pieces. You can do it later from your phone, in Home & things."],
      options: [{ id: "edit", word: "Change my home", run: () => { this.to("done"); return this.edit.open(); } }], leave: "Not now", onLeave: () => this.to("done") });
  }
  //: The chair nearest the door, and the way to it through the rooms.
  chair() {
    const b = this.way.building; if (this.rooms === b) return; this.rooms = b; this.seat = null;
    Promise.resolve(this.plan(b)).then((got) => {
      const e = got && entranceOf(got.house), P = this.play, seats = (P.asks.rooms.get(String(b)) || []).filter((q) => !q.bed); if (!e || !seats.length) { if (!seats.length) this.rooms = null; return; }
      const o = got.origin, h = this.way.door, floor = P.at.y, level = seats.filter((q) => !Number.isFinite(floor) || Math.abs(q.floor - floor) < 1.5), ways = level.sort((p, q) => Math.hypot(p.x - h.x, p.z - h.z) - Math.hypot(q.x - h.x, q.z - h.z)).slice(0, 4);
      let best = null; for (const q of ways) { const way = walkWay(e.storey, [e.x, e.z], [q.x - o.x, o.z - q.z]); if (way) { const m = 3 * Math.hypot(way.at(-1)[0] - q.x + o.x, way.at(-1)[1] - o.z + q.z) + way.reduce((s, p, i) => s + (i ? Math.hypot(p[0] - way[i - 1][0], p[1] - way[i - 1][1]) : 0), 0); if (!best || m < best.m) best = { m, q, way }; } }
      if (best) { this.seat = best.q; this.inside = [...best.way.map(([x, z]) => [o.x + x, o.z - z]), [best.q.x, best.q.z]]; }
    }).catch(() => {});
  }
  //: For Unreal (cm, its own axes): the line to draw, the planks, what to do now.
  told() {
    const w = this.way, stage = this.stage, gone = this.inAt && this.play.now() - this.inAt > PLANKS_MS; if (!w || (stage === "done" && (!this.inAt || gone))) return null;
    const line = !this.near ? [] : stage === "go" ? w.line : stage === "sit" && this.seat ? this.inside : [], p = w.planks;
    return { stage, hint: this.near, line: line.map(cm), ...(stage === "go" ? { start: [...cm(w.start), Math.round((Math.atan2(w.foot[1] - w.start[1], w.foot[0] - w.start[0]) * 1800) / Math.PI) / 10] } : {}), planks: p && !gone && (stage === "go" || this.inAt) ? { x: cm([p.x, 0])[0], y: cm([p.z, 0])[0], yaw: Math.round((Math.atan2(Math.cos(p.yaw), Math.sin(p.yaw)) * 1800) / Math.PI) / 10 } : null };
  }
  //: Passers-by go round the planks, on the street's side of them: each of ``people`` taken out of their way from ROUND_M before
  //: to ROUND_M after, and turned as they go.
  keepOff(people) {
    const w = this.way, p = w?.planks; if (!p || this.stage === "done" && !this.inAt || !this.told()?.planks) return people;
    const L = Math.hypot(w.foot[0] - w.start[0], w.foot[1] - w.start[1]), u = [(w.foot[0] - w.start[0]) / L, (w.foot[1] - w.start[1]) / L], n = [-w.door.nx, -w.door.nz];
    for (const q of people) {
      const dx = q.x - p.x, dz = q.z - p.z, a = dx * u[0] + dz * u[1], b = dx * n[0] + dz * n[1]; if (Math.abs(a) >= ROUND_M || Math.abs(b) >= CLEAR_M || q.lift) continue;
      const t = 1 - Math.abs(a) / ROUND_M, more = CLEAR_M - b, go = more * t * t * (3 - 2 * t), slope = (-Math.sign(a) * more * 6 * t * (1 - t)) / ROUND_M; q.x += n[0] * go; q.z += n[1] * go;
      const f = -Math.sin(q.yaw) * u[0] - Math.cos(q.yaw) * u[1]; if ((q.speed || 0) > 0.2 && Math.abs(f) > 0.5) { const s = Math.sign(f); q.yaw = Math.atan2(-(u[0] * s + n[0] * slope * s), -(u[1] * s + n[1] * slope * s)); }
    }
    return people;
  }
  //: For a look at any part of it (the console's Kerbside.Tutorial): {stage}.
  act(body) { if (body.op === "skip") return this.skip(); if (["go", "sit", "told", "offer", "done"].includes(body.stage)) { this.over = false; this.inAt = null; this.sat = 0; this.to(body.stage); return { ok: true, stage: this.stage }; } return { ok: false, error: "go, sit, told, offer or done" }; }
  hints() { return this.near ? [SKIP] : []; }
}
