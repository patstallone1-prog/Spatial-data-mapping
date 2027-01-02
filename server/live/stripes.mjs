// The stripes of the crossings as they are painted in Unreal's map (tools/unreal/stripes_as_drawn.py):
// what whoever is on foot looks at before they step off the sidewalk. The owner, 2 January 2027:
// "have npc's always check the ground beneath them for the color ... of crossing stripes and if they
// cant find any ... along their crossing path they dont cross the street and recalculate to a
// different crosswalk; there can be a few feet of wiggle room".
//
// Most crossings in the map are white, as in San Francisco; those by schools are yellow. Either
// counts. The bumpy pads at the corners are another surface in another yellow and never do.
import { gunzipSync } from "node:zlib";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const STRIPES_SCHEMA = "kerbside.live_stripes/1";
export const DEFAULT_STRIPES = resolve(dirname(fileURLToPath(import.meta.url)), "stripes.json.gz");
//: How far to one side of their way stripes still count (m: three feet), how close along it the ground is looked at, and how
//: much roadway without any they may go over: the gutter and the lip of a ramp at either end, a hole worn in the paint.
export const LOOK = Object.freeze({ side_m: 0.9, step_m: 0.5, bare_m: 2.5, plan_m: 1.5 });

//: Where to look round a point: itself, half way out and all the way out.
const ROUND = [[0, 0], ...[0.5, 1].flatMap((r) => Array.from({ length: r < 1 ? 6 : 10 }, (_, k, n = r < 1 ? 6 : 10) => [Math.cos((k / n) * Math.PI * 2) * r, Math.sin((k / n) * Math.PI * 2) * r]))];

export function readStripes(path = DEFAULT_STRIPES) {
  if (!path || !existsSync(path)) return null;
  const doc = JSON.parse(gunzipSync(readFileSync(path)).toString());
  if (doc.schema !== STRIPES_SCHEMA) throw new Error(`${path} is not a ${STRIPES_SCHEMA} file`);
  return stripesOf(doc);
}

export function stripesOf(doc) {
  const { square_m: Q, cell_m: C, n } = doc, squares = new Map();
  for (const [key, layers] of Object.entries(doc.squares)) squares.set(key, Object.entries(layers).map(([color, text]) => ({ color, bits: Buffer.from(text, "base64") })));
  //: The color painted at (x, z), "" where there is none, null in a square that is not in the map.
  let lastKey = null, last = null;
  const at = (x, z) => {
    const i = Math.floor(x / Q), j = Math.floor(z / Q), key = (i + 512) * 1024 + j + 512;
    if (key !== lastKey) { lastKey = key; last = squares.get(`${i}:${j}`) ?? null; }
    if (!last) return null;
    const k = Math.floor((z - j * Q) / C) * n + Math.floor((x - i * Q) / C);
    for (const { color, bits } of last) if (bits[k >> 3] & (1 << (k & 7))) return color;
    return "";
  };
  //: Whether there are stripes at (x, z) or within ``m`` of it; null where nothing is known.
  const near = (x, z, m = LOOK.side_m) => {
    let known = false;
    for (const [dx, dz] of ROUND) { const c = at(x + dx * m, z + dz * m); if (c) return true; if (c !== null) known = true; }
    return known ? false : null;
  };
  //: The longest piece of roadway without stripes (m) along the line ``pts`` ([[x, z], ...]); ground nobody has drawn is not counted.
  const bare = (pts, onRoad, step = LOOK.step_m) => {
    let worst = 0, run = 0;
    for (let k = 0; k + 1 < pts.length; k += 1) {
      const [ax, az] = pts[k], [bx, bz] = pts[k + 1], L = Math.hypot(bx - ax, bz - az), m = Math.max(1, Math.ceil(L / step));
      for (let i = k ? 1 : 0; i <= m; i += 1) {
        const x = ax + ((bx - ax) * i) / m, z = az + ((bz - az) * i) / m;
        if (onRoad(x, z) === true && near(x, z) === false) { run += L / m; if (run > worst) worst = run; } else run = 0;
      }
    }
    return worst;
  };
  //: Whether a car ``halfLen`` to either end and ``width`` wide at (x, z) along (ax, az) would stand on stripes (a hand's breadth of them is let go).
  const under = (x, z, ax, az, halfLen, width, step = 0.4) => {
    const w = width / 2 - 0.15, l = halfLen + 0.1, n = Math.ceil((2 * l) / step); let on = 0;
    for (let i = 0; i <= n; i += 1) for (const b of [-w, 0, w]) { const a = -l + (2 * l * i) / n; if (at(x + ax * a - az * b, z + az * a + ax * b) && (on += 1) > 1) return true; }
    return false;
  };
  return { at, near, bare, under, colors: doc.colors, squares: squares.size };
}
