// The city's basketball courts, for Unreal (docs/181): which there are and how many live near each, the thread their
// games run in (hoops-worker.mjs), and the residents kept off them. serve.mjs has one of these:
//   GET /hoops          {ok, port, courts: [{i, id, x, y, yaw, l, w, s, run, hoops: [{x, y, yaw}]}]} in Unreal's cm
//   GET /hoops?state=1  what the games are doing
//   POST /hoops         {name, female, sole, ways, shoes, bones: [[name, parent, qx, qy, qz, qw, x, y, z], ...]}: a body
import { readFileSync } from "node:fs";
import { Worker } from "node:worker_threads";

import { isHoops, makeCourt } from "../../docs/city/hoops/court.mjs";
import { keepOff } from "./hoops-host.mjs";

export const HOMES_M = 400;
const PARKS = new URL("../../docs/sf-corridor-parks.json", import.meta.url);
//: The basketball courts on the map (sf-corridor-parks.json court_layout: named as view.mjs names them), each with
//: the people living near enough to walk to it. ``F``: the page's frame (district.mjs frameOf).
export function courtsOf(places, F, layout = JSON.parse(readFileSync(PARKS, "utf8")).court_layout) {
  const homes = places.filter((p) => p.use === "residential");
  return (layout?.courts || []).filter((c) => isHoops(c.s)).map((c) => {
    const [x, z] = F.fromLonLat(c.c[0], c.c[1]); let v = 0; for (const p of homes) if (Math.hypot(p.x - x, p.z - z) < HOMES_M) v += Math.max(1, ((p.area || 100) * Math.max(1, p.floors || 1)) / 48);
    return { id: `court:${c.s}:${c.c[0].toFixed(5)},${c.c[1].toFixed(5)}`, x, z, a: c.a || 0, l: c.l, w: c.w, s: c.s, homes: v };
  });
}
export class LiveHoops {
  constructor({ places, frame, courts = courtsOf(places, frame), log = console.log, port = 0 }) {
    this.log = log; this.courts = courts; this.boxes = this.courts.map((c) => makeCourt({ ...c, y: 0 })); this.port = null; this.n = 0; this.waits = new Map();
    if (this.courts.length) this.start(port); this.log(`kerbside: ${this.courts.length} basketball courts`);
  }
  start(port) {
    this.worker = new Worker(new URL("./hoops-worker.mjs", import.meta.url), { workerData: { courts: this.courts, port }, resourceLimits: { maxOldGenerationSizeMb: 256 } }); this.worker.unref();
    this.up = new Promise((done) => { this.worker.on("message", (m) => { if (m.log) this.log(m.log); if (m.ball) this.onBall?.(m.ball); if ("port" in m) { this.port = m.port; done(m.port); } if (m.answer) { this.waits.get(m.answer)?.(m.r); this.waits.delete(m.answer); } }); });
    this.worker.on("error", (e) => { this.port = null; this.log(`kerbside basketball stopped: ${e.message}`); });
  }
  ask(m) { if (!this.worker) return Promise.resolve({ ok: false, error: "no courts" }); const n = (this.n += 1); return new Promise((done) => { this.waits.set(n, done); this.worker.postMessage({ ...m, n }); }); }
  //: The game's own hour and day, the rain, and how well you play (sim.mjs step, able.mjs ball). ``onBall``: what you have done there.
  tell(clock, rain = 0, able = null) { this.worker?.postMessage({ clock, rain, able }); }
  keepOff(list) { return keepOff(this.boxes, list); }
  told() {
    const cm = (v) => Math.round(v * 1000) / 10;
    return { ok: Boolean(this.port), port: this.port, courts: this.courts.map((c, i) => { const C = this.boxes[i]; return { i, id: c.id, x: cm(c.x), y: cm(c.z), yaw: (-c.a * 180) / Math.PI, l: cm(c.l), w: cm(c.w), s: c.s, run: cm(C.box.x1 - c.l / 2), arc: cm(C.arc),
      hoops: C.hoops.map((h) => { const [x, z] = C.toWorld(h.x, h.z); return { x: cm(x), y: cm(z), yaw: (-c.a * 180) / Math.PI + (h.dir < 0 ? 180 : 0), lx: cm(h.x), ft: cm(h.ft) }; }) }; }) };
  }
  body(b) {
    if (!b || typeof b.name !== "string" || !Array.isArray(b.bones) || b.bones.length > 300) return Promise.resolve({ ok: false, error: "send {name, bones}" });
    const bones = b.bones.map((o) => (Array.isArray(o) ? o : [])).map(([name, parent, ...v]) => ({ name: String(name), parent: Number(parent), q: v.slice(0, 4).map(Number), p: v.slice(4, 7).map(Number) })); if (bones.some((o, i) => o.q.length !== 4 || o.p.length !== 3 || !(o.parent < i) || ![...o.q, ...o.p, o.parent].every(Number.isFinite))) return Promise.resolve({ ok: false, error: "a bone is not numbers" });
    return this.ask({ body: { name: b.name, female: Boolean(b.female), sole: Number(b.sole) || 0, k: Number(b.k) || 1, ways: Math.max(1, Number(b.ways) || 1), shoes: Math.max(1, Number(b.shoes) || 1), bones } });
  }
  stop() { this.worker?.terminate(); this.worker = null; }
}
