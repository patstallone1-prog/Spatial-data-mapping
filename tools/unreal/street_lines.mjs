// The lines painted on a street, read back out of the page's merged paint as lines: where each
// runs, how wide it is, what colour, and where it is broken. The page lays a line as a ribbon of
// quads (module 06 paintedLine, module 16 emitFillLines), already ended at the stop lines and cut
// out of junctions and islands. Unreal lays them again as splines (AKerbsideStreetLines), split
// where each stroke of a broken line starts and ends: a smooth curve with an edge that can wear,
// that can be moved by hand, in the road's own virtual texture. What is not a line -- an arrow,
// a taper's odd end -- stays the paint it was.

//: Two strokes are one broken line when the next starts this far on (the page's dash is 3.05 m of
//: paint and 9.14 m of road), pointing the same way, off to the side by less than this.
export const GAP_MAX_M = 9.6;
export const GAP_SIDE_M = 0.25;
const SAME_M = 0.012;
const COS_AHEAD = Math.cos((9 * Math.PI) / 180);

const at = (p, v) => [p[v * 3], p[v * 3 + 1], p[v * 3 + 2]];
const same = (a, b, eps = 1e-4) => Math.abs(a[0] - b[0]) < eps && Math.abs(a[1] - b[1]) < eps && Math.abs(a[2] - b[2]) < eps;
const middle = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const unit = (a, b) => { const l = flat(a, b) || 1; return [(b[0] - a[0]) / l, (b[2] - a[2]) / l]; };

//: The quad two triangles in a row make, as [start middle, end middle, width], or null.
function quad(p, t) {
  const v = [0, 1, 2, 3, 4, 5].map((i) => at(p, t * 3 + i));
  let l0, r0, l1, r1;
  if (same(v[2], v[3]) && same(v[1], v[4])) [l0, l1, r0, r1] = [v[0], v[1], v[2], v[5]];            // paintedLine: L0 L1 R0, R0 L1 R1
  else if (same(v[0], v[3]) && same(v[2], v[4])) [l0, r0, r1, l1] = [v[0], v[1], v[2], v[5]];       // the fill's: a+ a- b-, a+ b- b+
  else return null;
  const w0 = flat(l0, r0), w1 = flat(l1, r1), width = Math.min(w0, w1);
  if (!(width > 0.04 && width < 0.7) || Math.max(w0, w1) > width * 1.5 + 0.02) return null;
  const a = middle(l0, r0), b = middle(l1, r1);
  if (flat(a, b) < 0.01) return null;
  // Across the line, not along it: the two ends are its short sides.
  const d = unit(a, b), e = unit(l0, r0);
  if (Math.abs(d[0] * e[0] + d[1] * e[1]) > 0.75) return null;
  return [a, b, width];
}

//: One geometry's lines: ``position`` nine numbers a triangle, ``colour`` (optional) ``size``
//: numbers a vertex. Returns { strokes: [{ points, width, colour }], rest: Uint8Array } with a 1
//: in ``rest`` for each triangle that is no part of a line.
export function strokesFrom(position, colour = null, size = 4) {
  const count = position.length / 9, rest = new Uint8Array(count).fill(1), strokes = [];
  let open = null;
  for (let t = 0; t < count; t += 1) {
    const q = t + 1 < count ? quad(position, t) : null;
    if (!q) { open = null; continue; }
    const [a, b, width] = q;
    const rgb = colour ? [0, 1, 2].map((i) => +colour[t * 3 * size + i].toFixed(4)) : [1, 1, 1];
    const goesOn = open && same(open.points[open.points.length - 1], a, SAME_M) && Math.abs(open.width - width) < 0.02 && rgb.every((c, i) => c === open.colour[i]);
    if (goesOn) open.points.push(b);
    else strokes.push(open = { points: [a, b], width, colour: rgb });
    rest[t] = rest[t + 1] = 0;
    t += 1;
  }
  return { strokes, rest };
}

//: Strokes laid one after the other along one line, as one line: { points, gaps, width, colour },
//: ``gaps`` the points after which no paint is laid until the next.
export function linesFrom(strokes) {
  const lines = [];
  let line = null;
  for (const s of strokes) {
    const first = s.points[0], second = s.points[1];
    if (line && Math.abs(line.width - s.width) < 0.02 && line.colour.every((c, i) => c === s.colour[i])) {
      const n = line.points.length, end = line.points[n - 1], before = line.points[n - 2];
      const gap = flat(end, first), was = unit(before, end), next = unit(first, second);
      const side = Math.abs((first[0] - end[0]) * was[1] - (first[2] - end[2]) * was[0]);
      const ahead = (first[0] - end[0]) * was[0] + (first[2] - end[2]) * was[1];
      if (gap > SAME_M && gap <= GAP_MAX_M && ahead > 0 && side < GAP_SIDE_M && was[0] * next[0] + was[1] * next[1] > COS_AHEAD) {
        line.gaps.push(n - 1);
        line.points.push(...s.points);
        continue;
      }
    }
    lines.push(line = { points: [...s.points], gaps: [], width: s.width, colour: s.colour });
  }
  return lines.map((l) => ({ ...l, width: +l.width.toFixed(3), points: l.points.map((p) => p.map((v) => +v.toFixed(3))) }));
}
