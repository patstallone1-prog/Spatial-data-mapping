// Tries at real bars by hands that tremble, for bar.cpp; and what the helper makes of each. {lines, want}
import { barOf, corrected, graceS, marksOf } from "../../docs/city/break-in.mjs";
import { loadCity } from "../../server/city/http.mjs";
const { R } = loadCity(), lines = [], want = []; let k = 11; const r = () => ((k = (k * 48271) % 2147483647) / 2147483647);
for (let i = 0; i < 600; i += 1) {
  const value = [3000, 20000, 150000][i % 3], { stripes, cross_s } = barOf(R, `c${i}`, value), grace = graceS(R, value) / cross_s, holds = []; let last = 0;
  for (const [a, b] of stripes) { const p = Math.max(last + 0.01, a + (r() - 0.5) * 0.4 / cross_s), q = Math.max(p + 0.01, b + (r() - 0.5) * 0.4 / cross_s); if (q < 1) { holds.push([p, q]); last = q; } }
  // (Every fifth one taps.)
  if (i % 5 === 4) { holds.length = 0; for (let x = r() * 0.05; x < 0.95; x += 0.02 + r() * 0.1) { const y = x + 0.02 + r() * 0.03; holds.push([x, Math.min(1, y)]); x = y; } }
  lines.push([grace, stripes.length, ...stripes.flat(), holds.length, ...holds.flat()].join(" ")); const is = corrected(stripes, holds, grace), m = marksOf(stripes, is); want.push([m.white, m.black, ...is.flat()]);
}
console.log(JSON.stringify({ lines, want }));
