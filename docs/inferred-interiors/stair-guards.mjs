// The railing at the head of a stair.
//
// A stair that doubles back has its two flights side by side. On every storey but the top one the half beside the way off
// is where the next flight starts; on the top one it is the fall down to the first flight, and the plan has a railing only
// between the flights (``guard_segment``). In Unreal one stepped off there and fell a storey, in nearly every house with a
// planned stair (play test, 31 December 2026). So: each edge of a stair's hole in a floor that has no wall on it, no
// flight arriving over it and none starting there gets the stair's own railing. Worked out from the plan as it is drawn
// (after layout-rules.mjs and under-the-roof.mjs, which can take the top storey off), so that every plan has it.
const LEAST_M = 0.35, STEP_NEAR_M = 0.12, WALL_NEAR_M = 0.2, OUT_M = 0.04;
//: The railing between the flights, and this one: posts, a rail on them.
export const RAILING = { post_m: 0.025, high_m: 0.9, rail_r_m: 0.025, apart_m: 0.27 };

const ringOf = (p) => p?.coordinates?.[0] || [];
const inRing = (x, z, r) => { let s = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) s = !s; } return s; };
//: The part of the edge (from a, along u, L long) that the points or line stand on, within ``near`` of it: [from, to] or null.
function over(a, u, L, points, near) {
  const at = points.map((p) => { const x = p[0] - a[0], z = p[1] - a[1]; return { t: x * u[0] + z * u[1], d: x * -u[1] + z * u[0] }; });
  // Clip the outline to the strip along the edge.
  let lo = Infinity, hi = -Infinity;
  const take = (t) => { lo = Math.min(lo, t); hi = Math.max(hi, t); };
  for (let i = 0; i < at.length; i += 1) {
    const p = at[i], q = at[(i + 1) % at.length];
    if (Math.abs(p.d) <= near) take(p.t);
    for (const m of [near, -near]) if ((p.d - m) * (q.d - m) < 0) take(p.t + (q.t - p.t) * (m - p.d) / (q.d - p.d));
  }
  lo = Math.max(0, lo); hi = Math.min(L, hi);
  return hi - lo > 0.02 ? [lo, hi] : null;
}

const made = new WeakMap();
//: [{level, y, a, b}]: from a to b (the plan's own x, z) at height y (over the house's floor) on that storey.
export function landingGuards(house) {
  if (made.has(house)) return made.get(house);
  const out = [];
  for (const f of house.storeys || []) {
    if (!(f.level > 0)) continue;
    const wells = [...(house.stairs || []).filter((s) => s.from_level === f.level - 1), ...(house.ramps || []).filter((s) => s.from_level === f.level - 1)];
    const walls = [...(f.walls || []).map((w) => ringOf({ coordinates: [w.segment.coordinates] })), ...(f.inside?.coordinates || []).flatMap((r) => r.slice(1).map((p, i) => [r[i], p]))];
    // Where one steps on to a flight or off it: the last step of what comes up, the first of what goes on.
    const steps = [...(house.stairs || []).filter((s) => s.to_level === f.level).map((s) => s.steps?.at(-1)), ...(house.stairs || []).filter((s) => s.from_level === f.level).map((s) => s.steps?.[0])].filter(Boolean).map((s) => ringOf(s.footprint));
    const ends = (house.ramps || []).filter((r) => r.from_level === f.level - 1 || r.from_level === f.level).map((r) => {
      const p = r.from_level === f.level ? r.start_m : r.end_m, dx = r.end_m[0] - r.start_m[0], dz = r.end_m[1] - r.start_m[1], l = Math.hypot(dx, dz) || 1, h = r.width_m / 2;
      return [[p[0] - dz / l * h, p[1] + dx / l * h], [p[0] + dz / l * h, p[1] - dx / l * h]];
    });
    const floorAt = (x, z) => inRing(x, z, ringOf(f.inside || f.footprint)) && !wells.some((w) => inRing(x, z, ringOf(w.footprint)));
    // (A straight flight standing over the one below closes its own side: stairs-build.mjs.)
    const closed = (house.stairs || []).filter((s) => s.from_level === f.level && s.shape === "straight" && s.guard_segment).map((s) => s.guard_segment.coordinates);
    for (const well of wells) {
      const ring = ringOf(well.footprint);
      for (let i = 0; i + 1 < ring.length; i += 1) {
        const a = ring[i], b = ring[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < LEAST_M) continue;
        const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
        let n = [-u[1], u[0]]; if (inRing((a[0] + b[0]) / 2 + n[0] * 0.05, (a[1] + b[1]) / 2 + n[1] * 0.05, ring)) n = [-n[0], -n[1]];
        const taken = [...closed.map((w) => over(a, u, L, w, WALL_NEAR_M)), ...walls.map((w) => over(a, u, L, w, WALL_NEAR_M)), ...steps.map((s) => over(a, u, L, s, STEP_NEAR_M)), ...ends.map((s) => over(a, u, L, s, STEP_NEAR_M * 2))].filter(Boolean).sort((p, q) => p[0] - q[0]);
        let from = 0;
        for (const [p, q] of [...taken, [L, L]]) {
          if (p - from >= LEAST_M) {
            const mid = (from + p) / 2;
            if (floorAt(a[0] + u[0] * mid + n[0] * 0.15, a[1] + u[1] * mid + n[1] * 0.15)) { const at = (t) => [a[0] + u[0] * t + n[0] * OUT_M, a[1] + u[1] * t + n[1] * OUT_M]; out.push({ level: f.level, y: f.elevation_m, a: at(from), b: at(p) }); }
          }
          from = Math.max(from, q);
        }
      }
    }
  }
  made.set(house, out);
  return out;
}

//: The posts and the rail of one: {posts: [[x, z]...], from, to}, the posts no further apart than RAILING.apart_m.
export function railingOf({ a, b }) {
  const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / RAILING.apart_m));
  return { posts: Array.from({ length: n + 1 }, (_, i) => [a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n]), from: a, to: b };
}
