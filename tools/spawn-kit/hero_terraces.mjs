// What a terraced landmark leaves open between its floors (docs/heroes.json ``terraced``: Ghirardelli Square). The real place is
// paved from wall to wall, one level above another; the model has the floors and leaves gaps, and in them stood the city's hill,
// draped with its mapped paths. Each gap is paved on the level of the floor beside it, and where two levels meet, or a level
// ends over the street, a wall stands under the higher one. Worked out here, once, in cells; drawn by module 25d (heroFill).
import { THREE } from "../dev/raster.mjs";

export const FILL = { cell: 0.5, court: 1.2, about: 12, level: 1.6, rise: 1.5, least_cells: 60, storey: 2.6, court_near: 8, eaves: 12 };
const AIRY = /^(leaf|glass|cloth|lamp|pane|metal|dark)$/;

//: Every level surface over a cell: "i,j" to [[height, finish, r, g, b], ...], lowest first (heights in the world).
export function layers(scene, frame, C = FILL.cell) {
  const out = new Map(), v = [0, 1, 2].map(() => new THREE.Vector3()), e = new THREE.Vector3(), n = new THREE.Vector3();
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    if (!o.isMesh) return;
    const finish = String(o.material?.name || "").replace(/^hero:/, ""); if (AIRY.test(finish)) return;
    const p = o.geometry.getAttribute("position"), col = o.geometry.getAttribute("color"), ix = o.geometry.index, m = frame.clone().multiply(o.matrixWorld);
    for (let t = 0; t + 2 < (ix ? ix.count : p.count); t += 3) {
      const at = [0, 1, 2].map((k) => (ix ? ix.getX(t + k) : t + k)); v.forEach((q, k) => q.fromBufferAttribute(p, at[k]).applyMatrix4(m));
      n.subVectors(v[1], v[0]).cross(e.subVectors(v[2], v[0])); if (n.length() < 1e-9 || Math.abs(n.y) < 0.97 * n.length()) continue;
      const [a, b, c] = v, d = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z); if (Math.abs(d) < 1e-9) continue;
      for (let i = Math.ceil(Math.min(a.x, b.x, c.x) / C); i * C <= Math.max(a.x, b.x, c.x); i += 1) for (let j = Math.ceil(Math.min(a.z, b.z, c.z) / C); j * C <= Math.max(a.z, b.z, c.z); j += 1) {
        const x = i * C - c.x, z = j * C - c.z, u = ((b.z - c.z) * x + (c.x - b.x) * z) / d, w = ((c.z - a.z) * x + (a.x - c.x) * z) / d; if (u < -1e-6 || w < -1e-6 || u + w > 1 + 1e-6) continue;
        const k = `${i},${j}`, list = out.get(k) || out.set(k, []).get(k), y = u * a.y + w * b.y + (1 - u - w) * c.y;
        list.push([y, finish, ...(col ? [col.getX(at[0]), col.getY(at[0]), col.getZ(at[0])] : [1, 1, 1])]);
      }
    }
  });
  for (const list of out.values()) list.sort((p, q) => p[0] - q[0]);
  return out;
}

//: The gaps' paving. ``open(i, j)``: a cell of the landmark's own with nothing of the model over it; ``ground(x, z)``: the hill as
//: measured; ``floor``: the landmark's own floor; ``top``: the
//: model's highest surface over each cell. Map "i,j" -> [y, finish, r, g, b]: its widest floor carried on, and where the
//: hill leaves it, terraces of even height, each as wide as the hill stays near it.
export function fillLevels(over, open, ground, bounds, floor, top, K = FILL) {
  const C = K.cell, [i0, i1, j0, j1] = bounds, key = (i, j) => `${i},${j}`, SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  // The court: the widest level surface near the landmark's floor.
  const wide = new Map();
  for (const list of over.values()) for (const l of list) if (Math.abs(l[0] - floor) <= K.court) { const k = `${Math.round(l[0] * 20)}|${l[1]}`, e = wide.get(k) || wide.set(k, [0, l]).get(k); e[0] += 1; }
  const court = [...wide.values()].sort((a, b) => b[0] - a[0])[0]?.[1]; if (!court) return new Map();
  // The hill about each gap, without its spikes: the middle of the heights round it.
  const cells = [], step = new Map();
  for (let i = i0; i <= i1; i += 1) for (let j = j0; j <= j1; j += 1) if (open(i, j)) {
    const near = []; for (let u = -K.about; u <= K.about; u += 2) for (let v = -K.about; v <= K.about; v += 2) { const y = ground((i + u) * C, (j + v) * C); if (Number.isFinite(y)) near.push(y); }
    near.sort((a, b) => a - b); const off = (near[near.length >> 1] ?? court[0]) - court[0];
    cells.push([i, j]); step.set(key(i, j), Math.abs(off) <= K.level ? 0 : Math.sign(off) * Math.round((Math.abs(off) - K.level) / K.rise + 0.5));
  }
  // Never over the floors beside it: next to the court it is the court; under a roof's eaves a storey under them; beside a
  // lower deck, that deck's height.
  const beside = new Map(), queue = [];
  for (const [i, j] of cells) for (const [u, v] of SIDES) { const y = top.get(key(i + u, j + v)); if (y !== undefined && !beside.has(key(i, j))) { beside.set(key(i, j), [y, 1]); queue.push([i, j]); } }
  for (let q = 0; q < queue.length; q += 1) { const [i, j] = queue[q], [y, far] = beside.get(key(i, j)); for (const [u, v] of SIDES) { const k = key(i + u, j + v); if (step.has(k) && !beside.has(k)) { beside.set(k, [y, far + 1]); queue.push([i + u, j + v]); } } }
  for (const [k, [y, far]] of beside) {
    const over0 = y - court[0], most = over0 > K.storey ? over0 - K.storey : over0; if (Math.abs(over0) < 0.4 && far * C <= K.court_near) { step.set(k, 0); continue; }
    if (far * C <= K.eaves) step.set(k, Math.min(step.get(k), Math.floor(most / K.rise + 0.05)));
  }
  // Even edges: each cell goes with most of those about it.
  for (let pass = 0; pass < 4; pass += 1) {
    const next = new Map();
    for (const [i, j] of cells) { const votes = new Map(); for (let u = -4; u <= 4; u += 1) for (let v = -4; v <= 4; v += 1) { const s = step.get(key(i + u, j + v)); if (s !== undefined) votes.set(s, (votes.get(s) || 0) + 1); } next.set(key(i, j), [...votes].sort((a, b) => b[1] - a[1] || Math.abs(a[0]) - Math.abs(b[0]))[0][0]); }
    for (const [k, v] of next) step.set(k, v);
  }
  // Scraps go to the level beside them.
  const done = new Set();
  for (const k of step.keys()) {
    if (done.has(k)) continue; const s = step.get(k), part = [k], edge = new Map(); done.add(k);
    for (let q = 0; q < part.length; q += 1) { const [i, j] = part[q].split(",").map(Number); for (const [u, v] of SIDES) { const m = key(i + u, j + v), o = step.get(m); if (o === undefined) continue; if (o === s) { if (!done.has(m)) { done.add(m); part.push(m); } } else edge.set(o, (edge.get(o) || 0) + 1); } }
    if (part.length < K.least_cells && edge.size) { const to = [...edge].sort((a, b) => b[1] - a[1])[0][0]; for (const m of part) step.set(m, to); }
  }
  return new Map([...step].map(([k, s]) => [k, [court[0] + s * K.rise, ...court.slice(1)]]));
}

//: As the page draws it, heights from the landmark's own floor in cm: ``pave`` [i, j, wide, deep, cm, look] and ``walls``
//: [i, j, length, along (0: x, 1: z), top cm, foot cm or null (into the ground), look], cells ``cell`` m wide, their middles on i*cell.
export function fillPieces(over, level, floor, K = FILL) {
  // (The walls are of the landmark's own brick, where it has any.)
  const brick = [...over.values()].flat().find((l) => l[1] === "brick");
  const looks = [], look = (l) => { const s = JSON.stringify([l[1], ...l.slice(2).map((c) => +c.toFixed(2))]); let n = looks.indexOf(s); if (n < 0) { looks.push(s); n = looks.length - 1; } return n; };
  const cm = (y) => Math.round((y - floor) * 100), pave = [], used = new Set(), keys = [...level.keys()].map((k) => k.split(",").map(Number)).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const same = (i, j, y, n) => { const k = `${i},${j}`, l = level.get(k); return l && !used.has(k) && cm(l[0]) === y && look(l) === n; };
  for (const [i, j] of keys) {
    if (used.has(`${i},${j}`)) continue; const l = level.get(`${i},${j}`), y = cm(l[0]), n = look(l); let w = 1, d = 1;
    while (same(i + w, j, y, n)) w += 1;
    for (let ok = true; ok;) { for (let u = 0; u < w; u += 1) if (!same(i + u, j + d, y, n)) { ok = false; break; } if (ok) d += 1; }
    for (let u = 0; u < w; u += 1) for (let v = 0; v < d; v += 1) used.add(`${i + u},${j + v}`);
    pave.push([i, j, w, d, y, n]);
  }
  // Where a level ends: a wall down to the next, or into the ground where there is none.
  const runs = new Map(), add = (i, j, along, top, foot, n) => { const k = along ? `1,${i},${top},${foot},${n}` : `0,${j},${top},${foot},${n}`; (runs.get(k) || runs.set(k, []).get(k)).push(along ? j : i); };
  for (const [i, j] of keys) for (const [u, v, along, a, b] of [[1, 0, 1, i + 1, j], [-1, 0, 1, i, j], [0, 1, 0, i, j + 1], [0, -1, 0, i, j]]) {
    const l = level.get(`${i},${j}`), y = l[0], k = `${i + u},${j + v}`, next = level.get(k), hers = over.get(k);
    if (next) { if (next[0] < y - 0.02) add(a, b, along, cm(y), cm(next[0]), look(brick || l)); continue; }
    if (!hers) { add(a, b, along, cm(y), null, look(brick || l)); continue; }
    const under = hers.filter((h) => h[0] <= y + 0.05), above = hers.filter((h) => h[0] > y + 0.05);
    if (!under.length && above.length) add(a, b, along, cm(above[0][0]), cm(y), look(brick || above[0]));       // (her floor ends over the gap)
    else if (under.length && under[under.length - 1][0] < y - 0.05) add(a, b, along, cm(y), cm(under[under.length - 1][0]), look(brick || l));
  }
  const walls = [];
  for (const [k, list] of runs) {
    const [along, line, top, foot, n] = k.split(",").map((t) => (t === "null" ? null : Number(t))); list.sort((p, q) => p - q);
    for (let s = 0; s < list.length;) { let e = s + 1; while (e < list.length && list[e] === list[e - 1] + 1) e += 1; walls.push(along ? [line, list[s], e - s, 1, top, foot, n] : [list[s], line, e - s, 0, top, foot, n]); s = e; }
  }
  return { cell: K.cell, looks: looks.map((s) => JSON.parse(s)), pave, walls };
}
