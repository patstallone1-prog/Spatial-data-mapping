// The city's panes of glass (tools/unreal/panes.mjs), read for the sidecar and looked up by place.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

const HERE = dirname(fileURLToPath(import.meta.url)), CELL = 12;
export const DEFAULT_PANES = resolve(HERE, "panes/marina.json.gz");

//: {near(x, z, r) -> [pane], hit(from, to) -> {pane, t, u, v} | null, of(id)}; panes are {id, x, y, z, w, h, nx, nz, sill, gap, floor}.
export function readPanes(path = DEFAULT_PANES, raw = null) {
  const j = raw || JSON.parse(gunzipSync(readFileSync(path))), cells = new Map(), all = new Map();
  if (j.schema !== "kerbside.panes/1") throw new Error(`not the city's panes: ${j.schema}`);
  for (const row of j.panes) {
    const q = Object.fromEntries(j.fields.map((f, i) => [f, row[i]])); q.id = `p${Math.round(q.x * 20)}_${Math.round(q.y * 20)}_${Math.round(q.z * 20)}`;
    if (all.has(q.id)) continue; all.set(q.id, q);
    const k = `${Math.floor(q.x / CELL)},${Math.floor(q.z / CELL)}`; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(q);
  }
  const about = (x0, z0, x1, z1) => { const out = []; for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i += 1) for (let k = Math.floor(z0 / CELL); k <= Math.floor(z1 / CELL); k += 1) out.push(...(cells.get(`${i},${k}`) || [])); return out; };
  return {
    size: all.size, of: (id) => all.get(id) || null,
    near: (x, z, r) => about(x - r, z - r, x + r, z + r).filter((q) => Math.hypot(q.x - x, q.z - z) <= r),
    //: The first pane met from outside or in on the way from one place to another ({x, y, z}).
    hit(a, b) {
      let best = null;
      for (const q of about(Math.min(a.x, b.x) - 6, Math.min(a.z, b.z) - 6, Math.max(a.x, b.x) + 6, Math.max(a.z, b.z) + 6)) {
        const da = (a.x - q.x) * q.nx + (a.z - q.z) * q.nz, db = (b.x - q.x) * q.nx + (b.z - q.z) * q.nz;
        if (da * db > 0 || da === db) continue;
        const t = da / (da - db), x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t, z = a.z + (b.z - a.z) * t, u = (x - q.x) * -q.nz + (z - q.z) * q.nx, v = y - q.y;
        if (Math.abs(u) <= q.w / 2 && Math.abs(v) <= q.h / 2 && (!best || t < best.t)) best = { pane: q, t, u, v, at: { x, y, z } };
      }
      return best;
    },
  };
}
