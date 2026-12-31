// The map in the corner of the screen in Unreal (docs/198-corner-map.md): which streets are drawn, which three places are
// marked on it, and the way to the one you have chosen. It has no route of its own: the way is the phone's Guide
// (phone-maps.mjs), whichever of the two set it off, so that the map, the phone's Maps and the words over the street
// are always one and the same way.
//
//   snapshot()   ten times a second, so small: {n, r, from, half, lock, marks: [{id, x, z, name, icon, tint, mine, on}], left}, or null
//                where there is no map (indoors, in court, under a card)
//        n, r    the numbers of the streets and of the way: when Unreal holds another it asks for them (told)
//        from    the first point of the way that is still before you
//        half    how far the map reaches to each side at its standard size (m): further in a car
//        cops    who is after you now: [{id, x, z, car}], only while the police are; they are no places and count for none
//        search  {x, z, r}: where they are looking for you, once they have lost you (m)
//        lock    the id of the place the way is shown to, or null;  left: how far that is, in words
//   told(body)   what it asks for: {n, r, half, x, z, lines, route}. ``lines``: five whole numbers a street, tenths of a metre
//                from (x, z): from, to, and 1 for a main one; not there when ``body.have`` is already ``n``. ``route``: two a
//                point, tenths of a metre, or [] without a place chosen
//   act(body)    {act: "map", press: id} chooses that place, or lets go of it when it is the chosen one; {size}: how large the
//                map has been pulled, once to twice; both are answered with told()
import { chooseMarks, sightsOf } from "./landmarks.mjs";
import { carsOf, spotAt, spotOf, streetLines } from "./phone-maps.mjs";
import { clip, far, pic } from "./phone-parts.mjs";
import { bookOf } from "./phone-things.mjs";
import { thinned } from "./way-words.mjs";

//: How far it reaches to each side at its standard size (m), on foot and in a car. Pulled larger it shows more of the city, not
//: the same larger. Its height for its width, and how many times its standard size it may be pulled to (KerbsideCornerMap.h too).
export const HALF_M = { foot: 190, car: 320 }, ASPECT = 0.62, GROWS = 2;
//: The streets are told this much further than is seen (m), so that they are asked for again only every so often.
export const MARGIN_M = { foot: 90, car: 200 };
//: The marks are chosen anew this often, and what is yours read from the books (ms).
export const CHOOSE_MS = 500, BOOKS_MS = 10_000;
//: In a car the places are looked for a little ahead: where you will be in so many seconds, this far at most (m).
const AHEAD_S = 5, AHEAD_M = 90;

//: What is yours and stands somewhere: your home, your other homes, buildings and shops, your cars but the one you are in.
export function yoursOf(o, book, driving = null) {
  const out = [], put = (q, icon) => { if (q && Number.isFinite(q.x) && Number.isFinite(q.z) && !out.some((t) => t.id === q.id)) out.push({ id: q.id, x: q.x, z: q.z, name: q.name, ...pic(icon) }); };
  put(spotOf(o, "home"), "home");
  // (The home you live in is in the books as well: once is enough.)
  for (const a of book) if (a.kind !== "vehicle" && a.at && !(a.kind === "home" && o.home && Math.hypot(a.at.x - o.home.x, a.at.z - o.home.z) < 30)) put({ id: spotAt(a.at.x, a.at.z, a.name), x: a.at.x, z: a.at.z, name: a.name }, a.kind === "business" ? "shop" : a.kind === "building" ? "building" : "home");
  for (const c of carsOf(o)) if (c.id !== driving && c.a.custody !== "impounded") put(spotOf(o, `car:${c.id}`), "car");
  return out;
}

export class CornerMap {
  constructor(play) {
    Object.assign(this, { play, size: 1, n: 0, r: 0, area: null, plan: null, way: { pts: [], at: [] }, marks: [], choseAt: -Infinity, bookAt: -Infinity, book: [] });
  }
  //: Nowhere to be seen: indoors, in court, under a card.
  away() { const P = this.play; return Boolean(P.room || P.moment || P.courtroom?.active || !P.live?.streets); }
  half() { return this.play.car.active ? HALF_M.car : HALF_M.foot; }

  choose() {
    const P = this.play, now = P.now(), g = P.guide.goal;
    if (now - this.choseAt < CHOOSE_MS && now >= this.choseAt && this.choseFor === (g?.id || null)) return;
    this.choseAt = now; this.choseFor = g?.id || null;
    const o = P.phoneWorld(), at = P.focus(), v = P.car.active ? Math.min(AHEAD_M, Math.abs(P.car.speed || 0) * AHEAD_S) : 0;
    if (now - this.bookAt > BOOKS_MS || now < this.bookAt) { this.bookAt = now; this.book = bookOf(o); }
    const mine = yoursOf(o, this.book, P.car.active ? P.car.vehicle : null), own = g && mine.some((q) => q.id === g.id);
    const goal = g ? { id: g.id, x: g.x, z: g.z, name: g.name, ...g.icon, mine: own } : null;
    this.marks = chooseMarks({ mine, sights: sightsOf(o), goal, at: { x: at.x - Math.sin(at.yaw || 0) * v, z: at.z - Math.cos(at.yaw || 0) * v }, had: new Set(this.marks.map((q) => q.id)) });
  }
  //: The streets kept are those round where you were: numbered anew once you are near their end, or see further than they go
  //: (by quarters of its size: while it is being pulled they are not asked for at every step).
  streets() {
    const at = this.play.focus(), w = this.half() * Math.ceil(this.size * 4) / 4, margin = this.play.car.active ? MARGIN_M.car : MARGIN_M.foot, A = this.area;
    if (A && A.w >= w && A.w <= w * 2.6 && Math.abs(at.x - A.x) < A.margin * 0.75 && Math.abs(at.z - A.z) < A.margin * 0.75) return;
    this.n += 1; this.area = { x: Math.round(at.x), z: Math.round(at.z), w, margin, lines: null };
  }
  //: The Guide's own way, thinned once for each one it plans.
  route() {
    const plan = this.play.guide.goal ? this.play.guide.plan : null; if (plan === this.plan) return;
    this.plan = plan; this.r += 1; this.way = plan ? thinned(plan.pts) : { pts: [], at: [] };
  }
  read() { this.choose(); this.streets(); this.route(); }
  //: The police who are after you, and them alone: not a patrol on its round, one who has only looked up, one that has not
  //: set off, or one driving away again. Out of the car it is the officer that is marked, not the car. And, once none of them
  //: has you in sight, how far round the last place anybody told them of you can have got to by now: that is where they look
  //: (police-senses.mjs couldBe, whose reach this is).
  police() {
    const D = this.play.police, S = D?.chase; if (!D || !(S?.on || D.afterYou)) return {};
    const out = new Set(D.vehicles().map((v) => v.id)), cops = [];
    for (const u of D.units()) {
      if (u.phase === "leaving" || u.phase === "check") continue;
      const o = u.officer; if (!o && !out.has(u.id)) continue;
      const q = o || u; if (Number.isFinite(q.x) && Number.isFinite(q.z)) cops.push({ id: String(u.id), x: q.x, z: q.z, ...(o ? {} : { car: true }) });
    }
    if (!S?.on || (S.found && S.unseen_s < 1)) return { cops };
    const A = this.play.R.law.senses.area, last = S.net || (S.found && S.seen ? { ...S.seen, t: S.t - S.unseen_s } : S.about ? { ...S.about, t: 0 } : null);
    return { cops, ...(last && Number.isFinite(last.x) ? { search: { x: last.x, z: last.z, r: Math.min(A.most_m, (last.driving ? A.car_ms : A.foot_ms) * Math.max(0, S.t - (last.t || 0)) + A.ring_m) } } : {}) };
  }
  snapshot() {
    if (this.away()) return null;
    this.read();
    const G = this.play.guide, piece = G.piece || 0, k = this.way.at.findIndex((i) => i > piece);
    return { n: this.n, r: this.r, from: k < 0 ? Math.max(0, this.way.pts.length - 1) : k, half: this.half(), lock: G.goal?.id || null, ...(G.goal ? { left: far(G.leftM ?? 0) } : {}), ...this.police(),
      marks: this.marks.map((q) => ({ id: q.id, x: q.x, z: q.z, name: clip(q.name, 24), icon: q.icon, tint: q.tint, ...(q.mine ? { mine: true } : {}), ...(q.id === G.goal?.id ? { on: true } : {}) })) };
  }
  told({ have = null } = {}) {
    if (this.away()) return null;
    this.read();
    const A = this.area, d = (v) => Math.round(v * 10), out = { n: this.n, r: this.r, half: this.half(), x: A.x, z: A.z, route: this.way.pts.flatMap(([x, z]) => [d(x), d(z)]) };
    if (have === this.n) return out;
    A.lines ??= streetLines(this.play.live.streets, A.x, A.z, A.w + A.margin, A.w * ASPECT + A.margin).flatMap(([ax, az, bx, bz, main]) => [d(ax - A.x), d(az - A.z), d(bx - A.x), d(bz - A.z), main]);
    return { ...out, lines: A.lines };
  }
  act(body) {
    if (Number.isFinite(body.size)) this.size = Math.min(GROWS, Math.max(1, body.size));
    let ok = true, error;
    if (body.press !== undefined) {
      const P = this.play, id = String(body.press), to = P.guide.goal?.id === id ? null : spotOf(P.phoneWorld(), id);
      if (P.guide.goal?.id === id) P.guide.stop();
      else if (to) { const m = this.marks.find((q) => q.id === id); P.guide.start(m ? { ...to, pic: { icon: m.icon, tint: m.tint } } : to); }   // (the same picture on the map and over the street)
      else { ok = false; error = "That is not on the map any more."; P.notify(error); }
      this.choseAt = -Infinity;
    }
    return { ok, ...(error ? { error } : {}), map: this.told(body) };
  }
}
