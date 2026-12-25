// What is worked away, or laid on, by pointing (docs/177-work-button.md): dirt on a pane, water on the pavement,
// paint on a wall. A film is a sheet of cells, 0 (none of it) to 1 (all of it), over a place: ``corner`` with
// ``u`` along it and ``v`` up (or across) it, in metres. Unreal tells where you point on it (0 to 1 each way);
// the cells about that change, and a quarter of the whole at a time is a piece of the work.
import { chance } from "../../docs/city/work-acts.mjs";

//: Told more often than this (s) a stroke counts for no more; between two within a second the hand went straight across.
const STROKE_S = 0.25, JOIN_S = 1;

//: ``start``: "dirt" (uneven, all of it to come off) or "bare" (nothing yet, all of it to be covered).
export function makeFilm({ id, kind, on, corner, u, v, start, cell = 0.12, strength = 1, colour = null }) {
  const W = Math.hypot(...u), H = Math.hypot(...v), n = (m) => Math.min(32, Math.max(4, Math.round(m / cell))), cols = n(W), rows = n(H);
  if (!(W > 0 && H > 0)) throw new Error(`a film with no size: ${id}`);
  const cells = Array.from({ length: cols * rows }, (_, k) => (start === "dirt" ? 0.55 + 0.45 * chance(id, k) : 0));
  return { id, kind, on, corner, u, v, W, H, cols, rows, cells, first: [...cells], start, strength, colour, last: null };
}

//: The dirt on the outside of a pane (panes.mjs), a hair off the glass; ``u`` x ``v`` points out of it in Unreal's frame.
export const paneFilm = (id, q) => makeFilm({ id, kind: "dirt", on: "glass", start: "dirt",
  corner: { x: q.x + q.nz * q.w / 2 + q.nx * 0.012, y: q.y - q.h / 2, z: q.z - q.nx * q.w / 2 + q.nz * 0.012 }, u: [-q.nz * q.w, 0, q.nx * q.w], v: [0, q.h, 0] });

//: Pointed at ``a``, ``b`` (0 to 1) at ``now`` (ms), with a tool ``r`` m about that takes ``rate`` of it a second. How much of the film is done.
export function stroke(f, a, b, now, { r = 0.17, rate = 3 } = {}) {
  if (![a, b].every((q) => Number.isFinite(q) && q >= 0 && q <= 1)) return doneOf(f);
  const was = f.last && now - f.last.t <= JOIN_S * 1000 ? f.last : { a, b, t: now - 120 }, dt = Math.min(STROKE_S, Math.max(0, (now - was.t) / 1000)), by = rate * dt * (f.start === "dirt" ? -1 : 1);
  f.last = { a, b, t: now };
  const x0 = was.a * f.W, y0 = was.b * f.H, dx = a * f.W - x0, dy = b * f.H - y0, L = dx * dx + dy * dy;
  for (let j = 0; j < f.rows; j += 1) for (let i = 0; i < f.cols; i += 1) {
    const x = (i + 0.5) / f.cols * f.W, y = (j + 0.5) / f.rows * f.H, t = L ? Math.min(1, Math.max(0, ((x - x0) * dx + (y - y0) * dy) / L)) : 0, d = Math.hypot(x - x0 - dx * t, y - y0 - dy * t);
    if (d < r) { const k = j * f.cols + i; f.cells[k] = Math.min(1, Math.max(0, f.cells[k] + by * (1 - 0.5 * d / r))); }
  }
  return doneOf(f);
}
//: 0 to 1: how much of what there was to do is done.
export function doneOf(f) {
  let had = 0, left = 0;
  for (let k = 0; k < f.cells.length; k += 1) { if (f.start === "dirt") { had += f.first[k]; left += f.cells[k]; } else { had += 1; left += 1 - f.cells[k]; } }
  return had ? 1 - left / had : 1;
}
//: How many of ``units`` pieces that makes: the last once nearly all of it is (nobody hunts for a corner).
export const piecesOf = (f, units, enough = 0.92) => Math.min(units, Math.floor(doneOf(f) / enough * units + 1e-9));
//: The next place to point (0 to 1 each way): where most is left. (For the tests, and for a hint.)
export function worst(f) { let k = 0, most = -1; f.cells.forEach((c, i) => { const left = f.start === "dirt" ? c : 1 - c; if (left > most) { most = left; k = i; } }); return [((k % f.cols) + 0.5) / f.cols, (Math.floor(k / f.cols) + 0.5) / f.rows]; }
//: As it is told: a letter a cell, 0 to f.
export const toldFilm = ({ id, kind, on, corner, u, v, cols, rows, cells, strength, colour }) => ({ id, kind, on, ...corner, u, v, cols, rows, cells: cells.map((c) => Math.round(c * 15).toString(16)).join(""), strength, colour });
//: The same in Unreal's cm: x east, y south, z up.
export const filmInUnreal = (f) => { const cm = (q) => Math.round(q * 1000) / 10, way = ([x, y, z]) => [cm(x), cm(z), cm(y)]; return { ...f, x: cm(f.x), y: cm(f.z), z: Number.isFinite(f.y) ? cm(f.y) : null, u: way(f.u), v: way(f.v) }; };
