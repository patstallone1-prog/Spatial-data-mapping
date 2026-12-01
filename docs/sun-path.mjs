// The sun's path through the sky as a few points and a curve through them (docs/91).
//
// The sun's place comes from the astronomical equations (sky-clock.mjs solarState: SunCalc, and a
// time zone's clock). They were run four times a second and the light stepped from one answer to
// the next; the fine shadows were drawn again each time it had moved a fifth of a degree, so a
// shadow's edge jumped every couple of seconds on the game's 72-minute day. Here the equations are
// run only for a few key times -- one every ``step_ms`` of the sky's own time, the one before now
// and the next two -- and each frame the direction is read off a curve through them (Catmull-Rom,
// then made unit length). Four points are kept, whatever the hour: no store grows. A jump in time
// (a time set by hand, a day skipped) just starts the keys again round the new time.

export const SUN_PATH = { step_ms: 4 * 60 * 1000, keys: 4 };

const cr = (p0, p1, p2, p3, t) => {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
};

//: ``solve(ms)`` -> [x, y, z], the sun's direction at a time (the equations). Returns
//: {at(ms, out?) -> [x, y, z] unit, stats}.
export function createSunPath(solve, P = SUN_PATH) {
  const keys = new Map();   // key index -> direction
  const stats = { solved: 0, reads: 0, kept: 0 };
  const key = (k) => {
    let d = keys.get(k);
    if (!d) { d = solve(k * P.step_ms); keys.set(k, d); stats.solved += 1; }
    return d;
  };
  function at(ms, out = [0, 0, 0]) {
    stats.reads += 1;
    const u = ms / P.step_ms, k = Math.floor(u), t = u - k;
    // Only the four round now are kept.
    for (const old of keys.keys()) if (old < k - 1 || old > k + 2) keys.delete(old);
    const a = key(k - 1), b = key(k), c = key(k + 1), d = key(k + 2);
    let x = cr(a[0], b[0], c[0], d[0], t), y = cr(a[1], b[1], c[1], d[1], t), z = cr(a[2], b[2], c[2], d[2], t);
    const L = Math.hypot(x, y, z) || 1;
    x /= L; y /= L; z /= L;
    if (Array.isArray(out)) { out[0] = x; out[1] = y; out[2] = z; } else out.set(x, y, z);
    stats.kept = keys.size;
    return out;
  }
  return { at, stats, clear: () => keys.clear() };
}
