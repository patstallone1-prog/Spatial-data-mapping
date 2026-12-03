// The weekend's events, seen (the page's half of events.mjs): a market's stalls stood out in their
// rows while it is on -- a canopy on four legs over a table, crates of what is sold -- drawn as a
// few instanced meshes when you are near. The people at it are the crowd's (fleet.mjs atEvent).

import { localDay } from "./refuse.mjs";
import { stallsOf, venuesIn } from "./events.mjs";

//: How near a market is drawn (m).
export const STALLS_SEEN_M = 320;
const CANOPY = [0xf2f0ea, 0x2f6e4f, 0xc7493a, 0x2d5d8a, 0xe0b23c, 0xf2f0ea];

export function eventsRun({ THREE, group, groundAt, places, gameNow }) {
  const root = new THREE.Group(); root.name = "city-events"; group.add(root);
  const std = (color, more = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.05, ...more });
  const MAT = { canopy: std(0xffffff, { side: THREE.DoubleSide }), leg: std(0x9aa1a7, { metalness: 0.5, roughness: 0.4 }), table: std(0xe9e4d8), crate: std(0x9a7448), produce: std(0xffffff, { roughness: 0.8 }) };
  const MOST = 160;
  const geo = {
    // A canopy: a shallow pyramid roof, a unit square, its eaves at 0.
    canopy: (() => { const g = new THREE.ConeGeometry(0.7071, 0.22, 4, 1, true); g.rotateY(Math.PI / 4); g.translate(0, 0.11, 0); return g; })(),
    valance: new THREE.BoxGeometry(1, 0.22, 1).translate(0, -0.11, 0),
    leg: new THREE.CylinderGeometry(0.02, 0.02, 1, 6).translate(0, 0.5, 0),
    table: new THREE.BoxGeometry(1, 0.04, 1).translate(0, 0.02, 0),
    crate: new THREE.BoxGeometry(0.5, 0.26, 0.36).translate(0, 0.13, 0),
    produce: new THREE.IcosahedronGeometry(0.2, 0).scale(1, 0.45, 0.8).translate(0, 0.08, 0),
  };
  const mk = (g, m, n) => { const o = new THREE.InstancedMesh(g, m, n); o.count = 0; o.frustumCulled = false; o.castShadow = true; o.receiveShadow = true; root.add(o); return o; };
  const I = { canopy: mk(geo.canopy, MAT.canopy, MOST), valance: mk(geo.valance, MAT.canopy, MOST), leg: mk(geo.leg, MAT.leg, MOST * 4), table: mk(geo.table, MAT.table, MOST), crate: mk(geo.crate, MAT.crate, MOST * 3), produce: mk(geo.produce, MAT.produce, MOST * 3) };
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color();
  let shown = "", last = 0;
  //: A few times a second: the markets on now near ``at``, their stalls stood out (or taken in).
  function step(at) {
    const now = performance.now();
    if (!at || now - last < 1000) return;
    last = now;
    const L = localDay(gameNow()), on = [];
    for (const v of venuesIn(places())) {
      const ev = v.event;
      // (Stood up half an hour before it opens and taken down half an hour after.)
      if (ev.layout !== "market" || !ev.days.includes(L.weekday) || L.minute < ev.from - 30 || L.minute > ev.to + 30) continue;
      if (Math.abs(v.x - at.x) > STALLS_SEEN_M || Math.abs(v.z - at.z) > STALLS_SEEN_M) continue;
      on.push(v);
    }
    const key = on.map((v) => v.id).join("|");
    if (key === shown) return;
    shown = key;
    const n = { canopy: 0, leg: 0, table: 0, crate: 0, produce: 0 };
    for (const v of on) for (const s of stallsOf(v)) {
      if (n.canopy >= MOST) break;
      const y = groundAt(s.x, s.z), fx = -Math.sin(s.yaw), fz = -Math.cos(s.yaw), rx = -fz, rz = fx;
      E.set(0, s.yaw, 0); Q.setFromEuler(E);
      I.canopy.setMatrixAt(n.canopy, M.compose(V.set(s.x, y + 2.35, s.z), Q, S.set(s.w, 1, s.d))); I.canopy.setColorAt(n.canopy, C.setHex(CANOPY[s.hue]));
      I.valance.setMatrixAt(n.canopy, M.compose(V.set(s.x, y + 2.35, s.z), Q, S.set(s.w * 1.001, 1, s.d * 1.001))); I.valance.setColorAt(n.canopy, C.setHex(CANOPY[s.hue]));
      n.canopy += 1;
      for (const [a, b] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) I.leg.setMatrixAt(n.leg++, M.compose(V.set(s.x + rx * a * s.w * 0.48 + fx * b * s.d * 0.48, y, s.z + rz * a * s.w * 0.48 + fz * b * s.d * 0.48), Q, S.set(1, 2.35, 1)));
      // The table along its front, the crates on it.
      const tx = s.x + fx * s.d * 0.3, tz = s.z + fz * s.d * 0.3;
      I.table.setMatrixAt(n.table++, M.compose(V.set(tx, y + 0.76, tz), Q, S.set(s.w * 0.9, 1, 0.8)));
      for (const k of [-1, 0, 1]) {
        const cx = tx + rx * k * 0.85, cz = tz + rz * k * 0.85;
        I.crate.setMatrixAt(n.crate, M.compose(V.set(cx, y + 0.8, cz), Q, S.set(1, 1, 1)));
        I.produce.setMatrixAt(n.crate, M.compose(V.set(cx, y + 0.98, cz), Q, S.set(1, 1, 1)));
        I.produce.setColorAt(n.crate, C.setHSL(((s.hue * 53 + k * 97) % 360) / 360, 0.6, 0.45)); n.crate += 1;
      }
    }
    for (const [k, m] of Object.entries(I)) { m.count = k === "valance" ? n.canopy : k === "produce" ? n.crate : n[k]; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  }
  return { step, materials: Object.values(MAT), report: () => ({ shown, stalls: I.canopy.count, venues: venuesIn(places()).map((v) => ({ id: v.id, x: Math.round(v.x), z: Math.round(v.z) })) }) };
}
