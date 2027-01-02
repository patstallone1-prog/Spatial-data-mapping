// The basketball courts for Unreal (docs/181): the page's own game (docs/city/hoops) played on the courts near the
// player, as docs/city/hoops/street.mjs plays it on the page -- who comes and when, the ball by the side of an empty
// court, you in it -- and told to Unreal as bodies already posed: each bone's turn, in the body's own frame there.
// The game steps when Unreal asks it to, by the time its last frame took, so nothing is drawn between two moments.
// Pure of sockets (hoops-worker.mjs has them): ``frame(asked)`` gives the packets to send back.

import { comers, daylight, present, profile } from "../../docs/city/hoops/crowd.mjs";
import { makeCourt } from "../../docs/city/hoops/court.mjs";
import { Game } from "../../docs/city/hoops/game.mjs";
import { wrap } from "../../docs/city/hoops/motion.mjs";
import { Wear } from "../../docs/city/hoops/wear.mjs";

export const NEAR_M = 170, LIVE_M = 90, SAY = { hello: 0x3148424b, site: 0x3153424b };
const hyp = Math.hypot, D2R = Math.PI / 180;
//: What each packet from Unreal is, byte by byte (hoops-host.mjs read, KerbsideHoops.cpp Send): little-endian.
export const ASK_BYTES = 64;
const KINDS = ["ground", "board", "rim", "net", "pole", "fence", "catch", "steal", "block", "body", "score", "win"];
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
//: The bones the game moves: the joints it has and the fingers. The rest follow the bone over them.
const MOVED = /^(hips|spine[12]?|neck|head|(left|right)(upleg|leg|foot|toebase|shoulder|arm|forearm|hand|hand(thumb|index|middle|ring|pinky)[123]))$/;
//: Epic's own names (a MetaHuman is posed by the mannequin's bones): five bones of spine for the captures' three.
const EPIC = { pelvis: "hips", spine_01: "spine", spine_03: "spine1", spine_05: "spine2", neck_01: "neck" };
for (const [s, side] of [["l", "left"], ["r", "right"]]) {
  for (const [a, b] of [["thigh", "upleg"], ["calf", "leg"], ["foot", "foot"], ["ball", "toebase"], ["clavicle", "shoulder"], ["upperarm", "arm"], ["lowerarm", "forearm"], ["hand", "hand"]]) EPIC[`${a}_${s}`] = side + b;
  for (const f of ["thumb", "index", "middle", "ring", "pinky"]) for (const k of [1, 2, 3]) EPIC[`${f}_0${k}_${s}`] = `${side}hand${f}${k}`;
}
const plain = (n) => { const k = n.toLowerCase().replace(/^mixamorig[:_]?/, ""); return EPIC[k] || k; };

//: One of Unreal's bodies: its bones as bound ({name, parent, q, p (cm)} in Unreal's own frame of it), stood in the
//: captures' pose once. ``sole``: how far under its zero its shoes go (cm).
export class HostBody {
  constructor({ name, female = false, sole = 0, bones, ways = 1, shoes = 1, only = null }) {
    Object.assign(this, { name, female, ways, shoes, only });
    // Unreal's frame is the page's seen in a mirror (y and z change places): so is every turn.
    const q = bones.map((b) => [-b.q[0], -b.q[2], -b.q[1], b.q[3]]), p = bones.map((b) => [b.p[0] / 100, b.p[2] / 100, b.p[1] / 100]);
    const at = new Map(bones.map((b, i) => [plain(b.name), i])), of = (n) => p[at.get(n)];
    for (const n of ["hips", "head", "leftupleg", "rightupleg", "leftleg", "leftfoot", "rightfoot", "lefttoebase", "leftarm", "lefthand", "righthand"]) if (!at.has(n)) throw new Error(`${name} has no ${n}`);
    // Which way it faces as bound: turned to +z, and what is told to Unreal turned back.
    const lx = of("leftupleg")[0] - of("rightupleg")[0], lz = of("leftupleg")[2] - of("rightupleg")[2]; this.face = Math.atan2(-lz, lx);
    const c = Math.cos(-this.face), s = Math.sin(-this.face), t = [0, Math.sin(-this.face / 2), 0, Math.cos(-this.face / 2)];
    const M = bones.map((b, i) => { const [x, y, z, w] = mul(t, q[i]), P = [c * p[i][0] + s * p[i][2], p[i][1] + sole / 100, -s * p[i][0] + c * p[i][2]]; return [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0, 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0, 2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, ...P, 1]; });
    this.wear = new Wear(bones.map((b, i) => ({ name: plain(b.name), parent: b.parent, m: M[i] })));
    this.moved = bones.map((b, i) => i).filter((i) => MOVED.test(plain(bones[i].name))); this.hips = at.get("hips");
    this.ankle = M[at.get("leftfoot")][13]; this.height = M[at.get("head")][13] + 0.2; this.back = [0, Math.sin(this.face / 2), 0, Math.cos(this.face / 2)]; this.c = Math.cos(this.face); this.s = Math.sin(this.face);
  }
  //: What the game needs of it, drawn ``k`` times its size.
  shape(k = 1) { return { height: this.height * k, offsets: this.wear.offsets.map((o) => o.map((v) => v * k)), ankle: this.ankle * k }; }
}
const mul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];

//: A packet from Unreal, read: null if it is not one.
export function readAsk(buf) {
  if (buf.length < ASK_BYTES || buf.readUInt32LE(0) !== SAY.hello) return null;
  const f = buf.readUInt8(50);
  return { seq: buf.readUInt32LE(4), dt: buf.readFloatLE(8), x: buf.readDoubleLE(12) / 100, z: buf.readDoubleLE(20) / 100, y: buf.readFloatLE(28) / 100, yaw: buf.readFloatLE(32), view: buf.readFloatLE(36), fwd: buf.readFloatLE(40), side: buf.readFloatLE(44),
    want: buf.readInt16LE(48), sprint: Boolean(f & 1), shoot: Boolean(f & 2), jump: Boolean(f & 32), free: Boolean(f & 4), leave: Boolean(f & 8), show: Boolean(f & 16), pass: buf.readUInt8(51), fake: buf.readUInt8(52), change: buf.readUInt8(53), scene: buf.readUInt8(54) };
}

export class HoopsHost {
  //: ``courts``: [{id, x, z, a, l, w, s, homes}] in the page's metres. ``M``: readMotion's.
  constructor({ M, courts, log = console.log }) {
    this.M = M; this.courts = courts; this.log = log; this.bodies = []; this.you = null; this.sites = new Map(); this.on = null; this.clock = null; this.rain = 0; this.t = 0; this.cooled = 0; this.asked = -1; this.was = null; this.out = 0; this.worst = 0;
  }
  //: Unreal's bodies, as they are told: the player's own is "you".
  body(b) {
    const made = new HostBody(b); const said = { ok: true, height: made.height, moved: made.moved, hips: made.hips }; if (b.name === "you") { this.you = made; return { ...said, index: -1 }; }
    const i = this.bodies.findIndex((o) => o.name === b.name); if (i >= 0) this.bodies[i] = made; else this.bodies.push(made); return { ...said, index: i >= 0 ? i : this.bodies.length - 1 };
  }
  open(i) {
    const c = this.courts[i], C = makeCourt({ ...c, y: 0 }), site = { i, c, C, seed: hash(c.id), who: new Map(), check: 0, d: 0, events: [], day: null, list: null };
    site.g = new Game(this.M, C, { seed: site.seed, on: (e) => { const k = KINDS.indexOf(e.kind); this.counts(site, e); if (k >= 0 && site.events.length < 12) site.events.push([k, Math.min(255, Math.round((e.speed || 1) * 12)), e.at]); } });
    this.sites.set(i, site); this.fill(site, true); return site;
  }
  //: The court's people for this day and hour (street.mjs fill): on they come, and off they go.
  fill(site, first = false) {
    const t = this.clock; if (!t || !this.bodies.length) return;
    // (Nobody comes or goes while you are on it. Whoever was on the way off turns back.)
    if (!first && this.yours(site)) { for (const p of site.who.values()) p.leaving = null; return; }
    if (site.day !== t.day || !site.list) { site.day = t.day; site.list = comers({ id: site.c.id, s: site.c.s }, { key: `${t.day}`, weekend: t.weekend }, site.c.homes || 0); }
    const many = Array.isArray(t.crowd) ? t.crowd[site.i % t.crowd.length] : t.crowd, want = many != null ? Array.from({ length: many }, (_, n) => ({ id: `hoops:${site.c.id}:shown:${n}` })) : present(site.list, t.hour, { rain: this.rain, light: daylight(new Date(t.date)) }), now = want.slice(0, this.on === site ? 9 : 10), ids = new Set(now.map((w) => w.id)), g = site.g, X = g.env.box;
    for (const [id, p] of site.who) if (!ids.has(id) && !p.leaving) p.leaving = this.side(site, id);
    for (const w of now) {
      const was = site.who.get(w.id); if (was) { if (was.leaving && first) was.leaving = null; continue; } if (!first && g.players.length >= 10) break;
      const P = profile(w.id), b = this.bodyFor(site, P); if (!b) continue;
      // (A body is drawn a little bigger or smaller than it was made, never so much that it shows.)
      const k = Math.max(0.965, Math.min(1.045, P.height / b.height)), at = first ? [(g.rng() - 0.5) * (X.x1 - X.x0) * 0.6, (g.rng() - 0.5) * (X.z1 - X.z0) * 0.6] : this.side(site, w.id, 0.35);
      const p = g.add({ ...P, ...b.shape(k), x: at[0], z: at[1], yaw: Math.atan2(-at[0], -at[1]) }), h = hash(P.id + "|dressed"); p.host = { b, k, n: h & 0xffff, way: h % b.ways, shoe: (h >>> 8) % b.shoes }; site.who.set(w.id, p);
    }
  }
  //: Are you on this court, playing or not?
  yours(site) { if (this.on === site) return true; if (!this.at) return false; const [x, z] = site.C.toCourt(this.at.x, this.at.z), X = site.g.env.box; return x > X.x0 && x < X.x1 && z > X.z0 && z < X.z1; }
  //: Whose body somebody has: always the same one, unless that one is on the court already.
  bodyFor(site, P) {
    const L = this.bodies.filter((b) => b.female === P.female), all = L.length ? L : this.bodies; if (!all.length) return null; const used = new Map(); for (const p of site.g.players) if (p.host) used.set(p.host.b, (used.get(p.host.b) || 0) + 1);
    const o = hash(P.id + "|body") % all.length; let best = null, least = Infinity; for (let i = 0; i < all.length; i += 1) { const b = all[(o + i) % all.length], n = used.get(b) || 0; if (n < least) { least = n; best = b; } } return best;
  }
  side(site, id, inside = 0.05) { const X = site.g.env.box, u = ([...id].reduce((a, k) => (a * 33 + k.charCodeAt(0)) % 1000, 5) / 1000) * 2 - 1, right = id.length % 2 ? 1 : -1; return [u * (X.x1 - 0.5), right * (X.z1 - 0.32 - inside)]; }

  // ---- you ------------------------------------------------------------------------------------------------
  join(site, A) {
    if (this.on || !this.you || !site) return false; const g = site.g; if (g.players.length >= 10) return false;
    const [x, z] = site.C.toCourt(A.x, A.z), n = [0, 1].map((t) => g.players.filter((p) => p.team === t).length), k = A.k || 1;
    const p = g.add({ id: "you", human: true, team: n[0] <= n[1] ? 0 : 1, ...this.you.shape(k), x, z, yaw: site.C.yawToCourt(facing(A.yaw)), hand: 1, skill: this.skill() });
    p.host = { b: this.you, k, n: 0, way: 0, shoe: 0 }; g.score = [0, 0]; g.over = 0; this.on = site; this.out = 0; this.level(site); const h = g.hoopOf(p), a = site.C.yawToWorld(Math.atan2(h.x - x, h.z - z)); this.look = -a / D2R + 90; this.joins = (this.joins || 0) + 1; return true;
  }
  //: How well you play: as everybody begins, and what you have learned besides (able.mjs ball).
  skill() { const A = this.able || {}, add = (v, k) => Math.max(0.05, Math.min(0.97, v + (Number(A[k]) || 0))); return { shoot: add(0.62, "shoot"), handle: add(0.66, "handle"), pass: add(0.76, "pass"), defend: add(0.6, "defend"), speed: add(0.6, "speed"), jump: add(0.6, "jump") }; }
  //: A strong game: every other one you join, once you are good enough for it. Everybody there plays better, those against you most.
  level(site) {
    this.strong = Boolean(this.able?.strong) && (this.games = (this.games || 0) + 1) % 2 === 1; this.sum = { s: 0, made: 0, threes: 0, won: 0, strong: this.strong, began: true };
    for (const p of site.g.players) if (!p.human) { p.skill0 ||= { ...p.skill }; const more = this.strong ? (p.team === site.g.me.team ? 0.1 : 0.2) : 0; p.skill = Object.fromEntries(Object.entries(p.skill0).map(([k, v]) => [k, more ? Math.min(0.95, v + more) : v])); }
  }
  //: What you do in it: your baskets and the games your side wins.
  counts(site, e) {
    const g = site.g, me = g?.me, S = this.sum; if (site !== this.on || !me || !S) return;
    if (e.kind === "score" && e.by === me) { S.made += 1; if (e.speed > 1) S.threes += 1; }
    if (e.kind === "win" && e.speed === me.team && !g.alone) S.won += 1;
  }
  //: So far since it was last asked, or null. (``on``: still in it; ``began``: just joined.)
  done() { const S = this.sum, on = Boolean(this.on); if (!S) return null; this.sum = on ? { s: 0, made: 0, threes: 0, won: 0, strong: this.strong } : null; return { ...S, on }; }
  leave() { const site = this.on; if (!site) return; site.g.remove(site.g.me); this.on = null; this.cooled = this.t + 2.5; }
  asks(site, A) {
    // (The view's yaw in Unreal looks along x at 0 and along y, the page's +z, at 90.)
    const l = hyp(A.fwd, A.side), k = l > 1 ? 1 / l : 1, v = site.C.yawToCourt(facing(A.view)), f = A.fwd * k, s = -A.side * k, was = this.was || A, did = (n) => ((A[n] - was[n]) & 255) !== 0;
    return { x: Math.sin(v) * f + Math.cos(v) * s, z: Math.cos(v) * f - Math.sin(v) * s, aim: v, sprint: A.sprint, shoot: A.shoot, jump: A.jump, pass: did("pass"), fake: did("fake"), change: did("change") };
  }

  // ---- each frame -----------------------------------------------------------------------------------------
  //: What Unreal asked, played: the packets that answer it.
  frame(A) {
    const t0 = performance.now(), dt = Math.max(0, Math.min(0.25, A.dt || 0)); this.t += dt; if (this.was && ((A.seq - this.was.seq) | 0) < 0 && this.was.seq - A.seq < 1000) return [];
    A.k = this.k || 1; this.at = { x: A.x, z: A.z };
    for (let i = 0; i < this.courts.length; i += 1) { const c = this.courts[i], d = hyp(c.x - A.x, c.z - A.z), s = this.sites.get(i); if (d < NEAR_M && this.clock && this.bodies.length) (s || this.open(i)).d = d; else if (s && d > NEAR_M + 30 && this.on !== s) this.sites.delete(i); }
    if (this.on && A.leave) this.leave();
    let near = -1;
    for (const site of this.sites.values()) {
      const g = site.g; if (this.t > site.check) { site.check = this.t + 1.5; this.fill(site); }
      if (this.on === site) {
        const I = this.asks(site, A); if (A.scene && A.scene !== this.was?.scene) this.scene(site, A.scene);
        if (this.jumpAt) { const S = this.jumpAt.act; if (g.ball.by !== this.jumpAt) this.jumpAt = null; else if (S?.kind === "shot" && (S.key - this.jumpAt.B.at) / 30 / S.rate < 0.42) { I.jump = true; this.jumpAt = null; } }
        if (this.sum) this.sum.s += dt; g.me.skill = this.skill();
        g.step(dt, I); const b = g.env.box, B = g.me.B, at = (B.x < b.x0 + 0.42 && I.x < -0.4) || (B.x > b.x1 - 0.42 && I.x > 0.4) || (B.z < b.z0 + 0.42 && I.z < -0.4) || (B.z > b.z1 - 0.42 && I.z > 0.4);
        this.out = at && !g.me.act ? this.out + dt : 0; if (this.out > 0.55) this.leave();
      } else g.step(dt, null);
      for (const [id, p] of site.who) if (p.leaving && hyp(p.x - p.leaving[0], p.z - p.leaving[1]) < 0.7) { g.remove(p); site.who.delete(id); }
      if (!g.players.length && !site.idle && hyp(...g.ball.b.v) < 0.05 && !g.last?.fresh) { site.idle = true; if (hyp(g.ball.b.p[0], g.ball.b.p[2]) < 0.01) g.lie(); } if (g.players.length) site.idle = false;
      if (!this.on && A.free && this.t > this.cooled) {
        const [x, z] = site.C.toCourt(A.x, A.z), b = g.ball.b.p, X = g.env.box, on = x > X.x0 - 0.5 && x < X.x1 + 0.5 && z > X.z0 - 0.5 && z < X.z1 + 0.5;
        if (on && A.want === site.i) this.join(site, A); else if (!g.ball.by && b[1] < 1 && hyp(b[0] - x, b[2] - z) < 1.05) this.join(site, A); else if (on) near = site.i;
      }
    }
    this.was = A; this.near = near; const out = [this.hello(A, near)]; for (const s of this.sites.values()) out.push(this.tell(s, A)); this.ms = performance.now() - t0; this.worst = Math.max(this.worst * 0.999, this.ms); return out;
  }
  //: A moment set up for a picture (Kerbside.HoopsScene, never in a shipped build): 1 a team mate has the ball, 2 you have it,
  //: 3 somebody of the others shoots in front of you, 4 the same and you go up for it as they let go.
  scene(site, n) {
    const g = site.g, me = g.me, put = (p, x, z, a) => { p.act = p.pend = p.shot = p.intent = null; p.mode = 0; p.vx = p.vz = 0; p.x = p.B.x = x; p.z = p.B.z = z; p.yaw = p.B.yaw = a; };
    const mate = g.mates(me)[0], foe = g.against(me)[0], h = g.hoopOf(foe || me), at = h.x - h.dir * 4.6, who = n === 1 ? mate : n === 2 ? me : foe; if (!who) return false;
    let k = 0; for (const p of g.players) if (p !== me && p !== who) put(p, at - h.dir * 4, -3 + 2 * k++, 0); this.jumpAt = n === 4 ? who : null; const a = Math.atan2(h.x - at, h.z);
    if (n === 1) { put(me, at, 2.4, Math.PI / 2 * h.dir); put(who, at - h.dir * 2, -2, 0); } else { put(who, at, 0, a); if (n > 2) put(me, at + h.dir * 1.1, 0, a + Math.PI); }
    if (g.ball.by) g.ball.by = null; g.ball.b.p = [who.x + Math.sin(who.yaw) * 0.3, 1, who.z + Math.cos(who.yaw) * 0.3]; who.own(g, 3); g.poss = who.team; g.clear = Boolean(this.clock?.taken) && !g.full && !g.alone; who.used = n > 2; if (n > 2) who.shoot(g, { slip: 0 }); return true;
  }
  //: How things stand, and what is on your screen while you play.
  hello(A, near) {
    const b = Buffer.alloc(64), g = this.on?.g, me = g?.me, m = g?.meter, N = g?.note; b.writeUInt32LE(SAY.hello, 0); b.writeUInt32LE(A.seq, 4); b.writeInt16LE(this.on ? this.on.i : -1, 8); b.writeInt16LE(near, 10); b.writeUInt8(near >= 0 && this.sites.get(near).g.players.length ? 1 : 0, 12); b.writeUInt8(this.bodies.length, 13); b.writeUInt8(this.you ? 1 : 0, 14); b.writeUInt8((this.joins || 0) & 255, 15);
    if (!me) return b;
    const mine = g.score[me.team], says = N && g.t - N.t < 1.3;
    b.writeUInt8(mine, 16); b.writeUInt8(g.score[1 - me.team], 17); b.writeUInt8((g.alone ? 1 : 0) | (g.over ? 2 : 0) | (me.has(g) ? 4 : 0) | (m ? 8 : 0) | (m?.bar ? 16 : 0) | (says ? 32 : 0) | (says && N.early ? 64 : 0) | (says && N.contest > 0.35 ? 128 : 0), 18);
    b.writeUInt8(says ? ["red", "yellow", "green"].indexOf(N.zone) : 0, 19);
    if (m) { b.writeFloatLE(m.at || 0, 20); if (m.bar) { b.writeFloatLE(m.bar.mid, 24); b.writeFloatLE(m.bar.green, 28); b.writeFloatLE(m.bar.yellow, 32); } } b.writeFloatLE(this.look || 0, 36); b.writeUInt8(g.tip(), 40);
    return b;
  }
  //: One court: its ball, its line, what was heard, and everybody on it, posed.
  tell(site, A) {
    const g = site.g, C = site.C, ball = g.ball.b, L = site === this.on ? g.line : null, n = L ? 14 : 0, shown = g.players.filter((p) => p.host), live = site.d < LIVE_M || site === this.on || A.show, P = live ? shown : [], ev = site.events; site.events = [];
    const room = 52 + n * 12 + ev.length * 14 + P.reduce((a, p) => a + 40 + p.host.b.moved.length * 8, 0), b = Buffer.alloc(room); let o = 0;
    const u8 = (v) => { b.writeUInt8(v & 255, o); o += 1; }, u16 = (v) => { b.writeUInt16LE(v & 0xffff, o); o += 2; }, f = (v) => { b.writeFloatLE(v, o); o += 4; }, at = (x, y, z) => { const [X, Z] = C.toWorld(x, z); f((X - C.x) * 100); f((Z - C.z) * 100); f(y * 100); };
    b.writeUInt32LE(SAY.site, 0); b.writeUInt32LE(A.seq, 4); o = 8; u16(site.i); u8(P.length); u8(n); u8(ev.length); u8(L ? (L.kind === "pass" ? 1 : L.good ? 2 : 3) : 0); u8(live ? 1 : 0); u8(g.players.length);
    at(...ball.p); const q = mul([0, Math.sin((C.a || 0) / 2), 0, Math.cos((C.a || 0) / 2)], ball.q); f(-q[0]); f(-q[2]); f(-q[1]); f(q[3]);
    if (L) for (let i = 0; i < n; i += 1) { const x = (i / (n - 1)) * (L.pts.length - 1), a = Math.min(L.pts.length - 2, Math.floor(x)), w = x - a, p = L.pts[a], r = L.pts[a + 1]; at(p[0] + (r[0] - p[0]) * w, p[1] + (r[1] - p[1]) * w, p[2] + (r[2] - p[2]) * w); }
    for (const [k, v, p] of ev) { u8(k); u8(v); at(...p); }
    for (const p of P) {
      const { b: H, k, n: num, way, shoe } = p.host, B = p.B, W = H.wear, yaw = C.yawToWorld(B.yaw); W.pose(B, { x: B.x, z: B.z, yaw: B.yaw, k, curl: p.curl });
      const mate = site === this.on && p !== g.me && p.team === g.me.team; u16(num); u8(p.human ? 255 : this.bodies.indexOf(H)); u8(way); u8(shoe); u8((p.human ? 1 : 0) | (mate ? 2 : 0) | (L?.to === p ? 4 : 0) | (p.team ? 8 : 0)); u16(H.moved.length);
      at(B.x, 0, B.z); f(-wrap(yaw - H.face) / D2R); f(k);
      // The hips in the body's own frame (cm), then every bone's turn there.
      const i = H.hips * 3, x = W.wp[i], z = W.wp[i + 2]; f((H.c * x + H.s * z) * 100); f((-H.s * x + H.c * z) * 100); f(W.wp[i + 1] * 100);
      for (const j of H.moved) { const r = mul(H.back, [W.wq[j * 4], W.wq[j * 4 + 1], W.wq[j * 4 + 2], W.wq[j * 4 + 3]]), l = 32767 / (hyp(...r) || 1); b.writeInt16LE(Math.round(-r[0] * l), o); b.writeInt16LE(Math.round(-r[2] * l), o + 2); b.writeInt16LE(Math.round(-r[1] * l), o + 4); b.writeInt16LE(Math.round(r[3] * l), o + 6); o += 8; }
    }
    return b.subarray(0, o);
  }
  state() { return { bodies: this.bodies.length, you: Boolean(this.you), on: this.on ? this.on.c.id : null, ms: Math.round((this.ms || 0) * 10) / 10, worst_ms: Math.round(this.worst * 10) / 10, clock: this.clock, sites: [...this.sites.values()].map((s) => ({ id: s.c.id, d: Math.round(s.d), n: s.g.players.length, score: s.g.score, ball: s.g.ball.how })) }; }
}
//: The page's way of facing (0 along +z, forward (sin, cos)) for a yaw of Unreal's in degrees (0 along x, which is
//: the page's x, and 90 along y, the page's z).
export const facing = (deg) => Math.PI / 2 - deg * D2R;
//: Nobody of the city's walks over a court: whoever would is taken round its edge (street.mjs keepOff). ``list``: {x, z}.
export function keepOff(boxes, list) {
  for (const C of boxes) { const X = C.box, r = hyp(X.x1, X.z1) + 1; for (const q of list) { if (q.lift || Math.abs(q.x - C.x) > r || Math.abs(q.z - C.z) > r) continue; const [x, z] = C.toCourt(q.x, q.z), a = X.x1 + 0.35 - Math.abs(x), b = X.z1 + 0.35 - Math.abs(z); if (a <= 0 || b <= 0) continue; const [nx, nz] = a < b ? [x + Math.sign(x || 1) * a, z] : [x, z + Math.sign(z || 1) * b]; [q.x, q.z] = C.toWorld(nx, nz); } }
  return list;
}
