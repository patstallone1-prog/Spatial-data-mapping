// ---- Garage doors that open ------------------------------------------------------------------
//: Every garage door is drawn merged with the others of its style (fourteen thousand doors in a
//: few draw calls). One that opens is drawn on its own, its merged copy (and a near house's leaf
//: for it) folded away: the door rolling up into the head of the opening over a couple of
//: seconds, then down again -- and through the opening, the garage cut into the building behind
//: it (docs/104), not a dark rectangle painted on a solid wall. Opened by the living city -- a resident's door goes up before their
//: car drives out and comes down after it, up as it comes home and down once it is in
//: (docs/city/view.mjs) -- and by the walker at a garage of a house they own or rent (Enter), in
//: City mode and on the map alike.
var garageDoors = (() => {
  const TRAVEL_S = 2.4;
  const live = new Map();     // key -> {door, k, until, group, panel}
  const group = new THREE.Group();
  group.name = "garage-doors-open";
  group.userData.bayWide = true;
  const doorMats = new Map();
  const doorMat = (map) => {
    if (!doorMats.has(map)) doorMats.set(map, new THREE.MeshStandardMaterial({ map, color: map ? 0xffffff : 0xb9b2a6, roughness: 0.78, metalness: 0, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
    return doorMats.get(map);
  };
  //: The nearest door to (x, z) within ``reach`` metres -- of one building, when ``building`` is given.
  function near(x, z, reach = 4, building = null) {
    let best = null;
    for (const d of GARAGE_DOORS.values()) {
      if (Math.abs(d.x - x) > reach || Math.abs(d.z - z) > reach) continue;
      if (building !== null && building !== undefined && d.building !== String(building)) continue;
      const e = Math.hypot(d.x - x, d.z - z);
      if (e <= reach && (!best || e < best.d)) best = { ...d, d: e };
    }
    return best ? { key: best.key, building: best.building, x: best.x, z: best.z, yaw: best.yaw, w: best.w, h: best.h, d: best.d, open: isOpen(best.key) } : null;
  }
  function entry(key) {
    let e = live.get(key);
    if (!e) {
      const door = GARAGE_DOORS.get(key);
      if (!door) return null;
      const g = new THREE.Group();
      // At the door's own foot (garageFrameFor), where its opening is cut.
      const base = Number.isFinite(door.base) ? door.base : typeof groundLiftAt === "function" ? groundLiftAt(door.x, door.z) : 0;
      g.position.set(door.x, base, door.z);
      g.rotation.y = door.yaw;
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(door.w, door.h), doorMat(door.map));
      // (Just inside the opening's head as it rolls up: in the wall's plane, a hair in.)
      panel.position.set(0, door.h / 2, -0.02);
      g.add(panel);
      group.add(g);
      shown(key, false);
      e = { door, k: 0, until: 0, group: g, panel };
      live.set(key, e);
    }
    return e;
  }
  //: The door's still copies -- merged with the others of its style, and its leaf on a near
  //: house's shell -- shown, or folded away while it is drawn moving.
  function shown(key, visible) {
    if (typeof setBatchedHomeVisible === "function") setBatchedHomeVisible(`garage:${key}`, visible);
    const leaf = typeof SHELL_GARAGE_LEAVES !== "undefined" ? SHELL_GARAGE_LEAVES.get(key) : null;
    if (leaf) leaf.visible = visible;
  }
  //: Up for ``seconds`` (forever, if not given: until shut).
  function open(key, seconds = Infinity) {
    const e = entry(key);
    if (!e) return false;
    e.until = Math.max(e.until, performance.now() + seconds * 1000);
    return true;
  }
  function close(key) { const e = live.get(key); if (e) e.until = 0; }
  function isOpen(key) { const e = live.get(key); return Boolean(e && e.until > performance.now()); }
  function toggle(key) { if (isOpen(key)) { close(key); return false; } open(key); return true; }
  //: How far up each moving door is, a frame on.
  function tick(dt) {
    if (!live.size) return;
    if (!group.parent) root.add(group);
    const now = performance.now();
    for (const [key, e] of live) {
      const want = e.until > now ? 1 : 0;
      e.k = want ? Math.min(1, e.k + dt / TRAVEL_S) : Math.max(0, e.k - dt / TRAVEL_S);
      if (!want && e.k <= 0) {
        shown(key, true);
        e.group.removeFromParent();
        e.group.traverse((o) => o.geometry?.dispose());
        live.delete(key);
        continue;
      }
      // Rolled up into the head: what is left of the door hangs from the top of the opening.
      const k = e.k * e.k * (3 - 2 * e.k), left = Math.max(0.04, 1 - k * 0.96);
      e.panel.scale.y = left;
      e.panel.position.y = e.door.h * (1 - left / 2);
    }
  }
  function reset() { for (const [key, e] of live) { shown(key, true); e.group.removeFromParent(); } live.clear(); }
  return { near, open, close, toggle, isOpen, tick, reset, count: () => GARAGE_DOORS.size, moving: () => live.size };
})();
//: The garage doors within ``r`` m of (x, z), nearest first (for the checks: docs/104).
window.kerbsideGarageDoorsNear = (x, z, r = 30) => [...GARAGE_DOORS.values()]
  .filter((d) => Math.abs(d.x - x) <= r && Math.abs(d.z - z) <= r)
  .map((d) => ({ key: d.key, building: d.building, x: d.x, z: d.z, yaw: d.yaw, w: d.w, h: d.h, base: d.base }))
  .sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
//: The check of every garage door against its building (docs/104): how far the door's face stands
//: off its building's nearest wall (``offWall``: more than 1 cm from GARAGE_RECESS_M back, docs/108), and whether any of the building's
//: own wall is still drawn in the door's opening, behind it (``wallBehind``) -- and how many have
//: a garage built behind them (``bay``). Fails, in the audit, where a door hangs in front of a
//: wall rather than standing in it.
window.kerbsideGarageFit = (limit = 20) => {
  const out = { doors: 0, offWall: 0, wallBehind: 0, bay: 0, noBuilding: 0, worstOff: 0, where: [] };
  const v = new THREE.Vector3();
  for (const d of GARAGE_DOORS.values()) {
    const entry = typeof footprintById !== "undefined" ? footprintById.get(d.building) : null;
    const ring = entry?.local;
    if (!ring || ring.length < 3) { out.noBuilding += 1; continue; }
    out.doors += 1;
    const fx = Math.sin(d.yaw), fz = Math.cos(d.yaw), ax = Math.cos(d.yaw), az = -Math.sin(d.yaw);
    // Off its wall: the distance from the door's face to the nearest footprint edge it is square to.
    let off = Infinity;
    for (let i = 0; i + 1 < ring.length; i += 1) {
      const [px, pz] = ring[i], [qx, qz] = ring[i + 1], L = Math.hypot(qx - px, qz - pz);
      if (L < 0.3) continue;
      const tx = (qx - px) / L, tz = (qz - pz) / L;
      if (Math.abs(tx * fx + tz * fz) > 0.05) continue;
      const along = (d.x - px) * tx + (d.z - pz) * tz;
      if (along < -0.2 || along > L + 0.2) continue;
      off = Math.min(off, Math.abs((d.x - px) * -tz + (d.z - pz) * tx));
    }
    out.worstOff = Math.max(out.worstOff, Number.isFinite(off) ? off : 0);
    // (Its face stands GARAGE_RECESS_M back from the wall's: set in a recess, not hung on it.)
    const offWall = !(Math.abs(off - GARAGE_RECESS_M) <= 0.01);
    // Wall behind it: a triangle of its building's drawn walls in the door's plane (within 3 cm)
    // over the middle of its opening.
    let behind = false, bay = false, behindTri = null;
    for (const { mesh, start, indices } of BUILDING_VISUAL_RANGES.get(String(d.building)) || []) {
      const P = mesh.geometry.getAttribute("position");
      if (!P) continue;
      const surface = mesh.userData.surface;
      for (let k = 0; k + 2 < indices.length && !behind; k += 3) {
        const pts = [0, 1, 2].map((j) => { v.fromBufferAttribute(P, indices[k + j]).applyMatrix4(mesh.matrixWorld); return [v.x, v.y, v.z]; });
        const local = pts.map(([x, y, z]) => [(x - d.x) * ax + (z - d.z) * az, y - (d.base ?? 0), (x - d.x) * fx + (z - d.z) * fz]);
        if (local.every((p) => p[2] < -0.05 && p[2] > -8) && local.some((p) => Math.abs(p[0]) < d.w / 2)) bay = true;
        if (!local.every((p) => Math.abs(p[2] - GARAGE_RECESS_M) < 0.03)) continue;
        // The opening's middle, and a hand in from each side, inside the triangle?
        for (const [u, h] of [[0, d.h / 2], [-d.w / 2 + 0.15, d.h / 2], [d.w / 2 - 0.15, d.h / 2], [0, 0.3]]) {
          const [a, b, c] = local, s1 = (b[0] - a[0]) * (h - a[1]) - (b[1] - a[1]) * (u - a[0]);
          const s2 = (c[0] - b[0]) * (h - b[1]) - (c[1] - b[1]) * (u - b[0]), s3 = (a[0] - c[0]) * (h - c[1]) - (a[1] - c[1]) * (u - c[0]);
          if ((s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0)) {
            behind = String(mesh.userData.mergeKey || surface || "?").split("|")[0];
            behindTri = { mergeKey: String(mesh.userData.mergeKey || surface || "?").slice(0, 60), mesh: mesh.name, parent: mesh.parent?.name, out: local.map((p) => +p[2].toFixed(4)), u: local.map((p) => +p[0].toFixed(2)), y: local.map((p) => +p[1].toFixed(2)) };
            break;
          }
        }
      }
    }
    if (offWall) out.offWall += 1;
    // (A building too shallow for a garage behind the door keeps its wall: the door is drawn on it.)
    if (behind && d.opening?._frame && !(d.opening._frame.depth > 0)) { out.onShallowWall = (out.onShallowWall || 0) + 1; behind = false; }
    if (behind) { out.wallBehind += 1; out.behindFrom = out.behindFrom || {}; out.behindFrom[behind] = (out.behindFrom[behind] || 0) + 1; }
    if (bay) out.bay += 1;
    if ((offWall || behind) && out.where.length < limit) out.where.push({ key: d.key, building: d.building, off: Number.isFinite(off) ? +off.toFixed(3) : null, behind, bay, behindTri, w: d.w, h: d.h, base: d.base,
      cut: Boolean(d.opening?._frame?.depth > 0), garages: typeof footprintById !== "undefined" ? (footprintById.get(d.building)?.way?.garages || []).length : null });
  }
  return out;
};
window.kerbsideGarageOpen = (key, seconds) => garageDoors.open(key, seconds);
