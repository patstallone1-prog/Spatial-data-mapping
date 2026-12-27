// Three.js is supplied by Kerbside; this module has no independent runtime dependency.
// Local x/y input becomes scene x/-z. Canonical footprints/heights are never rewritten.

function clip(vertices, distance, keepPositive) {
  const result = [];
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i], b = vertices[(i + 1) % vertices.length];
    const da = distance(a), db = distance(b);
    const ina = keepPositive ? da >= -1e-9 : da <= 1e-9;
    const inb = keepPositive ? db >= -1e-9 : db <= 1e-9;
    if (ina) result.push(a);
    if (ina !== inb) {
      const t = da / (da - db), mixed = {};
      for (const key of Object.keys(a)) mixed[key] = a[key].map((v, j) => v + (b[key][j] - v) * t);
      result.push(mixed);
    }
  }
  return result;
}

function outsideRectangle(vertices, project, rectangle) {
  let remainder = vertices;
  const pieces = [];
  for (const distance of [
    v => project(v)[0] - rectangle[0], v => rectangle[1] - project(v)[0],
    v => project(v)[1] - rectangle[2], v => rectangle[3] - project(v)[1],
  ]) {
    const outside = clip(remainder, distance, false);
    if (outside.length >= 3) pieces.push(outside);
    remainder = clip(remainder, distance, true);
    if (!remainder.length) break;
  }
  return pieces;
}

/** Remove only replaced wall bands, retaining roof groups and interpolated UVs/normals. */
export function cutExteriorWallBands(THREE, geometry, plan, origin = {x: 0, y: 0, z: 0}) {
  const source = geometry.index ? geometry.toNonIndexed() : geometry;
  const names = Object.keys(source.attributes), arrays = Object.fromEntries(names.map(n => [n, []]));
  const groups = source.groups.length ? source.groups : [{start: 0, count: source.attributes.position.count, materialIndex: 0}];
  const result = new THREE.BufferGeometry();
  let offset = 0;
  for (const group of groups) {
    const start = offset;
    for (let i = group.start; i < group.start + group.count; i += 3) {
      let pieces = [Array.from({length: 3}, (_, j) => Object.fromEntries(names.map(n => {
        const a = source.attributes[n];
        return [n, Array.from({length: a.itemSize}, (_, k) => a.array[(i + j) * a.itemSize + k])];
      })))];
      if (group.materialIndex !== 0 || plan.cut_all_groups) for (const f of plan.facades) {
        const L = Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]);
        const tx = (f.b[0] - f.a[0]) / L, ty = (f.b[1] - f.a[1]) / L;
        const position = v => [v.position[0] - origin.x - f.a[0], -(v.position[2] - origin.z) - f.a[1]];
        const project = v => {
          const [x, y] = position(v);
          return [x * tx + y * ty, v.position[1] - origin.y];
        };
        pieces = pieces.flatMap(poly => poly.every(v => {
          const [x, y] = position(v); return Math.abs(x * -ty + y * tx) < (f.clip_tolerance_m || 0.003);
        }) ? outsideRectangle(poly, project, [f.u0, f.u1, f.band_bottom_m || 0, f.band_height_m]) : [poly]);
      }
      for (const poly of pieces) for (let j = 1; j < poly.length - 1; j++) {
        const tri = [poly[0], poly[j], poly[j + 1]];
        const [a, b, c] = tri.map(v => new THREE.Vector3(...v.position));
        if (new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).lengthSq() < 1e-16) continue;
        for (const v of tri) for (const name of names) arrays[name].push(...v[name]);
        offset += 3;
      }
    }
    if (offset > start) result.addGroup(start, offset - start, group.materialIndex);
  }
  for (const name of names) result.setAttribute(name, new THREE.Float32BufferAttribute(arrays[name], source.attributes[name].itemSize));
  result.computeBoundingBox(); result.computeBoundingSphere();
  if (source !== geometry) source.dispose();
  return result;
}

function faceMatrix(THREE, f) {
  const L = Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]);
  const x = (f.b[0] - f.a[0]) / L, y = (f.b[1] - f.a[1]) / L;
  return new THREE.Matrix4().set(x, 0, f.normal[0], f.a[0], 0, 1, 0, 0, -y, 0, -f.normal[1], -f.a[1], 0, 0, 0, 1);
}

function holePath(THREE, o, band) {
  const p = new THREE.Path(), u = o.u, v = Math.max(0, o.v), top = Math.min(band, o.v + o.h);
  const arch = o.shape === 'arched' || o.design?.shape === 'arched';
  const rise = arch ? Math.min(o.h * 0.32, o.w / 2, o.arch_rise_m ?? o.h * 0.25) : 0;
  p.moveTo(u, v); p.lineTo(u, top - rise);
  if (rise) p.quadraticCurveTo(u + o.w / 2, top + rise, u + o.w, top - rise);
  else p.lineTo(u + o.w, top);
  p.lineTo(u + o.w, v); p.closePath();
  return p;
}

export class Batch {
  constructor(THREE) {this.THREE = THREE; this.parts = new Map();}
  add(g, m, matrix) {
    const q = g.index ? g.toNonIndexed() : g.clone(); q.applyMatrix4(matrix); g.dispose();
    if (this.leaf) q.userData.leaf = this.leaf;   // (a door's glass: it swings with the door)
    if (!this.parts.has(m)) this.parts.set(m, []);
    this.parts.get(m).push(q);
  }
  finish(group, evidence) {
    for (const [material, list] of this.parts) {
      const g = new this.THREE.BufferGeometry();
      for (const name of ['position', 'normal', 'uv', 'color']) {
        const rows = list.map(p => p.attributes[name]);
        if (rows.some(a => !a)) continue;
        const data = new Float32Array(rows.reduce((n, a) => n + a.array.length, 0));
        let offset = 0; for (const row of rows) {data.set(row.array, offset); offset += row.array.length;}
        g.setAttribute(name, new this.THREE.BufferAttribute(data, rows[0].itemSize));
      }
      g.computeBoundingSphere();
      const mesh = new this.THREE.Mesh(g, material);
      mesh.castShadow = !material.transparent; mesh.receiveShadow = true;
      mesh.userData = {surface: 'inferred_storefront', evidence, canonicalGeometryModified: false};
      let from = 0;
      for (const p of list) { const n = p.attributes.position.count; if (p.userData.leaf) p.userData.leaf.parts.push([mesh, from, n]); from += n; }
      group.add(mesh); for (const p of list) p.dispose();
    }
  }
}

//: A sign's lettering, laid out on the 1536 x 256 board it always was -- the same size, the same
//: place -- but drawn on a canvas only as big as the letters and their glow. The board around them
//: was clear: 1.5 MB of nothing a sign, twice (the canvas and the GPU's copy), 243 signs half a
//: gigabyte. The texture's repeat and offset put the letters back where the full board had them,
//: and the clear margin kept round them is what the plane shows past their edges.
export const SIGN_BOARD = [1536, 256];
export function signLettering(THREE, text, ink, weight, font, glow = null, makeCanvas = () => document.createElement('canvas')) {
  const [W, H] = SIGN_BOARD;
  const probe = makeCanvas(); probe.width = probe.height = 1;
  const p = probe.getContext('2d');
  let size = 150; p.font = `${weight} ${size}px ${font}`;
  while (p.measureText(text).width > 1430 && size > 24) {size -= 2; p.font = `${weight} ${size}px ${font}`;}
  p.textAlign = 'center'; p.textBaseline = 'middle';
  const m = p.measureText(text), pad = 4 + (glow ? 28 : 0);
  const left = m.actualBoundingBoxLeft ?? m.width / 2, right = m.actualBoundingBoxRight ?? m.width / 2;
  const up = m.actualBoundingBoxAscent ?? size * 0.6, down = m.actualBoundingBoxDescent ?? size * 0.6;
  const x0 = Math.max(0, Math.floor(W / 2 - left - pad)), x1 = Math.min(W, Math.ceil(W / 2 + right + pad));
  const y0 = Math.max(0, Math.floor(H / 2 - up - pad)), y1 = Math.min(H, Math.ceil(H / 2 + down + pad));
  const canvas = makeCanvas(); canvas.width = Math.max(1, x1 - x0); canvas.height = Math.max(1, y1 - y0);
  probe.width = probe.height = 0;
  const ctx = canvas.getContext('2d'); ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = ink; ctx.font = `${weight} ${size}px ${font}`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  if (glow) {ctx.shadowColor = glow; ctx.shadowBlur = 14;}
  ctx.fillText(text, W / 2 - x0, H / 2 - y0);
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  // Board UV (u, v) -> this canvas: x = u*W - x0, and (flipY) row = (1-v)*H - y0.
  map.repeat.set(W / canvas.width, H / canvas.height);
  map.offset.set(-x0 / canvas.width, (canvas.height - H + y0) / canvas.height);
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
  map.userData.board = {x0, y0, w: canvas.width, h: canvas.height};
  return map;
}

// ---- the body of a shop front ----
//
// A plan says where a front's doors and windows are, what it is made of and what its sign says.
// The body is everything else, worked out the same way for every front and the same on every
// load: the building's own piers at each end of a tenant and its cornice over all of them, a
// bulkhead under the glass, heads and sills on shared lines, a sign band between the glass and
// the cornice with the sign in it, an awning where the sign is on one, lamps. Nothing a reading
// gave (an opening with a source, a read colour, material, awning, board or pilaster) is moved.
// A front nobody read is fitted out in one of three ways (framed timber, a glazed metal system,
// openings punched in the wall), one way a building, and in a colour its neighbours do not have.
export const BODY_VERSION = 1;
//: The lowest a shop window's glass comes (m): under it, a timber base to the ground.
export const GLASS_BASE_M = 0.6;
//: The timber runs this far below the facade's ground: the walk in front is laid up to a kerb's
//: height above a shop's floor line, and a base that stopped at the floor was buried under it
//: (Walgreens on Chestnut, whose plan already started its glass 0.3 m up, 2026-12-12).
export const GLASS_BASE_SINK_M = 0.3;
//: The timbers a base under the glass is painted or stained, one a building.
export const TIMBER_TONES = ['#6b4a33', '#7a5a3c', '#5a3f2c', '#86674a', '#4e3b2c'];
export const FRONT = {
  pier_m: 0.38, shared_pier_m: 0.2, strip_m: 0.14, pier_min_m: 0.1, pier_out_m: 0.1,
  plinth_m: 0.14, cornice_m: 0.2, cornice_out_m: 0.2, sign_min_m: 0.42, sign_max_m: 0.85,
  head_max_m: 3.3, clear_m: 2.15, light_framed_m: 1.7, light_glazed_m: 2.4, run_gap_m: 1.3, same_top_m: 0.7,
};
const clampTo = (x, a, b) => Math.max(a, Math.min(b, x));
export function hash01(text, salt = '') {
  let h = 2166136261;
  for (const ch of `${text}|${salt}`) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
  h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}
/** A front somebody read from photographs keeps its wall, colours and parts as read. */
export const isReadFront = f => Boolean(f.observed_by || f.source_input?.wall_colour);
/** An opening with a source is where it was seen: never moved or resized. */
export const isKeptOpening = o => Boolean(o.source_id || o.measured || o.source_record || o.kerbside_source_record);
const overlap1 = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0);
const rectsOverlap = (a, b, eps = 0.01) => overlap1(a.u0, a.u1, b.u0, b.u1) > eps && overlap1(a.v0, a.v1, b.v0, b.v1) > eps;
const rectOf = o => ({u0: o.u, u1: o.u + o.w, v0: o.v, v1: o.v + o.h});

//: A sign says a business's real name: never a street address, never a stand-in for a name.
const STREET_WORD = /\b(st|street|ave|avenue|blvd|boulevard|rd|road|way|dr|drive|pl|place|ln|lane|ct|court|hwy|highway|alley|terrace|ter)\b\.?(\s*(#|suite|ste|unit)\s*\w+)?$/i;
const STAND_IN = /^(storefront|shop|store|retail|restaurant|business|office|vacant\b.*|unknown\b.*|unnamed\b.*)(\s*\(.*\))?$/i;
export function isRealName(text) {
  const t = String(text || '').trim();
  if (t.length < 2 || STAND_IN.test(t)) return false;
  if (/^\d+[a-z]?(\s*-\s*\d+)?\s+\S/i.test(t) && STREET_WORD.test(t)) return false;
  if (/^\d+(st|nd|rd|th)\s+(street|st|avenue|ave)\b\.?$/i.test(t)) return false;
  return !/^\d+[a-z]?\s+\S.*,\s*[A-Za-z .]+,\s*[A-Z]{2}\b/.test(t);
}
/** A name's lettering in a place w wide and h high: on one line as long as the name needs, or
 *  on two where one would not fit and the place is tall enough. Letters are about 0.56 of their
 *  height wide. */
export function fitName(text, w, h, wanted) {
  const wide = (t, size) => t.length * size * 0.56, one = Math.min(wanted, h);
  if (wide(text, one) <= w) return {w: Math.max(0.4, wide(text, one)), h: one, lines: null};
  const words = text.split(/\s+/);
  if (words.length > 1 && h >= 0.44) {
    let best = null;
    for (let i = 1; i < words.length; i += 1) {
      const pair = [words.slice(0, i).join(' '), words.slice(i).join(' ')], longest = Math.max(pair[0].length, pair[1].length);
      if (!best || longest < best.longest) best = {pair, longest};
    }
    let size = Math.min(one, (h - 0.05) / 2);
    const need = best.longest * size * 0.56;
    if (need > w) size *= w / need;
    // Two lines only where they are larger than the one line shrunk to fit.
    if (size > one * (w / wide(text, one))) return {w: Math.min(w, best.longest * size * 0.56), h: size * 2 + 0.05, lines: best.pair};
  }
  return {w, h: one * (w / wide(text, one)), lines: null};
}

const TIMBER = new Set(['painted_wood', 'wood_siding', 'shiplap']);
const SLEEK = new Set(['metal_panel', 'metal_panels', 'glass', 'smooth_render', 'concrete']);
/** How a front is fitted out: 'read' (as photographed), 'framed', 'glazed' or 'punched'. */
export function frontFamily(f, plan) {
  if (isReadFront(f)) return 'read';
  // A door in a wall with no shop window beside it (the way up to an office over the shops) is
  // a door in the building's wall, not a shop front of its own.
  if (!f.openings.some(o => o.component_kind === 'window' && o.v < f.band_height_m - 0.05 && o.role !== 'transom')) return 'punched';
  if (TIMBER.has(f.material)) return 'framed';
  if (SLEEK.has(f.material)) return 'glazed';
  if (f.material !== 'stucco') return 'punched';
  // Stucco says nothing about the shop front let into it: one fit-out a building, by its id.
  const k = hash01(plan.id, 'fit');
  return k < 0.42 ? 'framed' : k < 0.68 ? 'glazed' : 'punched';
}

// The colours San Francisco's shop fronts are painted, in families; a trade's usual families.
export const FRONT_COLOURS = {
  K: ['#26282a', '#383a3e'], W: ['#ece7dc', '#d8ceb8'], R: ['#7f3029', '#9e4539'], G: ['#2a5c45', '#4f7a5f'],
  B: ['#2a4468', '#446796'], T: ['#225a61', '#447c8a'], O: ['#8f643b', '#64462d'], P: ['#7a445f', '#97667f'], S: ['#5a5c5f', '#808281'],
};
const TRADE_FAMILIES = {
  restaurant: 'RGBKO', pizza: 'RGK', fast_food: 'RKW', diner: 'RTS', cafe: 'GOKRT', bakery: 'WROT', bar: 'KRTB',
  grocery: 'GWRB', corner_store: 'RGBW', clothing: 'KWSB', books: 'GROB', salon: 'KWPT', pharmacy: 'WBG', bank: 'SGB',
  laundry: 'BWT', hardware: 'RSBO', florist: 'GPWT', hotel: 'WGRS', office: 'SKW', shop: 'KGBRWST',
};
function hsl(hex) {
  const n = parseInt(String(hex).slice(1), 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
const hex2 = v => Math.round(clampTo(v, 0, 1) * 255).toString(16).padStart(2, '0');
function fromHsl(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return `#${hex2(r + m)}${hex2(g + m)}${hex2(b + m)}`;
}
/** A colour a little lighter or darker (k > 0 lighter), for trim beside the colour itself. */
export function shade(hex, k) {
  const [h, s, l] = hsl(hex);
  return fromHsl(h, s, clampTo(l + k, 0.04, 0.96));
}
/** The family a colour reads as: what a neighbour must not repeat. */
export function colourFamily(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex || '')) return 'S';
  const [h, s, l] = hsl(hex);
  if (s < 0.14) return l < 0.24 ? 'K' : l > 0.7 ? 'W' : 'S';
  if (l > 0.78) return 'W';
  if (h < 20 || h >= 335) return 'R';
  if (h < 50) return 'O';
  if (h < 75) return l < 0.45 ? 'O' : 'W';
  if (h < 165) return 'G';
  if (h < 200) return 'T';
  if (h < 265) return 'B';
  return 'P';
}
const WORDS = (a, b) => a < b ? -1 : a > b ? 1 : 0;
//: Families that read alike from across a street: navy and teal, charcoal and grey, red and plum.
const ALIKE = {B: 'T', T: 'BG', G: 'T', K: 'S', S: 'K', R: 'P', P: 'R'};
/** The colour family a front nobody read is painted: one of its trade's, the first in its own
 *  order that no neighbour with a smaller id (and no read neighbour) already has. */
export function frontColourFamily(f, street, seen = new Set()) {
  if (isReadFront(f)) return colourFamily(f.palette?.wall);
  const all = [...(TRADE_FAMILIES[f.category] || TRADE_FAMILIES.shop)];
  const order = all.map((k, i) => [hash01(f.id, 'colour' + i), k]).sort((a, b) => a[0] - b[0]).map(r => r[1]);
  // Beside it: not the same family nor one that reads like it. One further along: not the same.
  const taken = new Set(), further = new Set(), near = street?.neighbours?.(f) || [];
  const familyOf = n => isReadFront(n) ? colourFamily(n.palette?.wall) : WORDS(n.id, f.id) < 0 && !seen.has(n.id) ? frontColourFamily(n, street, new Set(seen)) : null;
  seen.add(f.id);
  for (const n of near) {
    const k = familyOf(n);
    if (k) {taken.add(k); for (const like of ALIKE[k] || '') taken.add(like);}
    if (isReadFront(n)) taken.add(colourFamily(n.palette?.accent));
    for (const m of street.neighbours(n)) if (m.id !== f.id && !near.includes(m)) {const k2 = familyOf(m); if (k2) further.add(k2);}
  }
  return order.find(k => !taken.has(k) && !further.has(k)) || order.find(k => !taken.has(k)) || order[0];
}

/** Every front of every plan given, by where its ends are in the world: which fronts stand
 *  side by side along a street, in one building or two. */
export function streetIndex(collections) {
  const SCALE_X = 111320 * Math.cos(37.8 * Math.PI / 180), CELL = 3, cells = new Map(), ends = new Map(), seen = new Set();
  const key = (x, y) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;
  const rows = plan => {
    const [lon, lat] = plan.origin_lon_lat, kx = 111320 * Math.cos(lat * Math.PI / 180), out = [];
    for (const f of plan.facades || []) {
      const L = Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]) || 1, tx = (f.b[0] - f.a[0]) / L, ty = (f.b[1] - f.a[1]) / L;
      const at = u => [(lon + (f.a[0] + tx * u) / kx) * SCALE_X, (lat + (f.a[1] + ty * u) / 111320) * 111320];
      const pair = [at(f.u0), at(f.u1)];
      ends.set(f.id, pair);
      for (const [x, y] of pair) out.push({f, plan, x, y});
    }
    return out;
  };
  for (const c of collections || []) for (const plan of Object.values(c?.buildings || {})) {
    if (seen.has(plan.id) || !Array.isArray(plan.origin_lon_lat)) continue;
    seen.add(plan.id);
    for (const r of rows(plan)) {
      const k = key(r.x, r.y);
      if (!cells.has(k)) cells.set(k, []);
      cells.get(k).push(r);
    }
  }
  // A plan made for a building the collections have none for: its fronts can ask who is beside
  // them (the collections' fronts, and each other), but no other building's answer changes, so
  // nothing depends on which building was drawn first.
  const placed = new Map(), owner = new Map();
  const place = plan => {
    if (seen.has(plan.id) || placed.has(plan.id) || !Array.isArray(plan.origin_lon_lat)) return;
    placed.set(plan.id, rows(plan));
    for (const f of plan.facades) owner.set(f.id, plan.id);
  };
  const beside = (f, end) => {
    const pair = ends.get(f.id);
    if (!pair) return null;
    const [x, y] = pair[end];
    let best = null, bestD = 1.6;
    const consider = r => {
      if (r.f.id === f.id || r.f.normal[0] * f.normal[0] + r.f.normal[1] * f.normal[1] < 0.94) return;
      const d = Math.hypot(r.x - x, r.y - y);
      if (d < bestD || (d === bestD && best && WORDS(r.f.id, best.f.id) < 0)) {best = r; bestD = d;}
    };
    for (let i = -1; i <= 1; i += 1) for (let j = -1; j <= 1; j += 1) for (const r of cells.get(key(x + i * CELL, y + j * CELL)) || []) consider(r);
    for (const r of placed.get(owner.get(f.id)) || []) consider(r);
    return best;
  };
  return {
    size: ends.size, place,
    /** The front past this one's start (end 0) or finish (end 1), or null. */
    beside,
    neighbours: f => [beside(f, 0), beside(f, 1)].filter(Boolean).map(r => r.f),
  };
}

function solidRuns(f, y, openings = f.openings) {
  let result = [[f.u0, f.u1]];
  for (const o of openings) if (y >= o.v - 0.06 && y <= o.v + o.h + 0.06) {
    result = result.flatMap(([a, b]) => [[a, Math.min(b, o.u - 0.08)], [Math.max(a, o.u + o.w + 0.08), b]]).filter(([a, b]) => b > a);
  }
  return result;
}

/** A front's read signs as they can stand on this building: one past the roof comes down under it,
 *  with whatever rail or board it stands on; one that would come down over glass or a door is made
 *  as small as the clear wall over them; one past the building's corner slides back onto its wall. */
export function settledSigns(f, plan, top = f.band_height_m) {
  const read = f.observed?.extra_signs || [], roof = Math.max(top, plan.height_m) - 0.08;
  const wallLength = Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]);
  const flat = s => s.kind !== 'blade' && s.kind !== 'window_vinyl';
  const past = read.map(s => Math.max(0, s.v + s.h - roof));
  // Letters and the rail under them are one sign: they come down together.
  for (let pass = 0; pass < read.length; pass += 1) read.forEach((under, i) => read.forEach((s, k) => {
    if (i === k || !flat(s) || !flat(under) || past[k] <= past[i]) return;
    const gap = s.v - (under.v + under.h);
    if (gap > -0.05 && gap < 0.3 && overlap1(s.u, s.u + s.w, under.u, under.u + under.w) > 0) past[i] = past[k];
  }));
  return read.map((s, k) => {
    let next = past[k] > 0 ? {...s, v: +Math.max(0, s.v - past[k]).toFixed(3), lowered_m: +past[k].toFixed(3)} : s;
    if (past[k] > 0 && flat(s)) {
      const heads = f.openings.filter(o => overlap1(o.u, o.u + o.w, s.u, s.u + s.w) > 0 && o.v + o.h > next.v).map(o => o.v + o.h);
      const floor = heads.length ? Math.max(...heads) + 0.06 : 0, clear = roof - floor;
      if (heads.length && clear >= 0.3 && clear < s.h) {
        const q = clear / s.h;
        next = {...next, v: +floor.toFixed(3), h: +clear.toFixed(3), w: +(s.w * q).toFixed(3), u: +(s.u + s.w * (1 - q) / 2).toFixed(3), fitted: +q.toFixed(3)};
      }
    }
    if (next.kind !== 'blade' && next.w <= wallLength) {
      const u = clampTo(next.u, 0, wallLength - next.w);
      if (u !== next.u) next = {...next, slid_m: +(u - next.u).toFixed(3), u: +u.toFixed(3)};
    }
    return next;
  });
}

function composeFront(f, plan, top, street) {
  const B = f.band_height_m, family = frontFamily(f, plan), read = family === 'read';
  const rnd = k => hash01(f.id, k), house = k => hash01(plan.id, k);
  const inBand = o => o.v < B - 0.05;
  const ground = () => f.openings.filter(inBand);
  const entries = ground().filter(o => o.component_kind !== 'window');
  const readPilasters = (f.observed?.pilasters || []).flatMap(p => (p.u || []).map(u => ({u0: u - (p.w ?? 0.3) / 2, u1: u + (p.w ?? 0.3) / 2})));
  const body = {version: BODY_VERSION, family, top, piers: [], bulkheads: [], awnings: [], signs: [], lights: [], extra_signs: [], dropped: [], unnamed: []};

  // 1. The piers: the building's own wall, standing a little proud at each end of a tenant.
  const first = Math.min(f.u1, ...ground().map(o => o.u)), last = Math.max(f.u0, ...ground().map(o => o.u + o.w));
  const pierAt = (end) => {
    const room = (end ? f.u1 - last : first - f.u0) - 0.07;
    const next = street?.beside?.(f, end), shared = Boolean(next && next.plan.id === plan.id);
    const edge = end ? f.u1 : f.u0;
    if (readPilasters.some(p => overlap1(p.u0, p.u1, edge - 0.7, edge + 0.7) > 0)) return null;
    const want = read ? FRONT.strip_m : shared ? FRONT.shared_pier_m : FRONT.pier_m;
    const w = Math.min(want, room);
    if (w < (read ? 0.06 : FRONT.pier_min_m)) return null;
    return {u0: end ? f.u1 - w : f.u0, u1: end ? f.u1 : f.u0 + w, v0: 0, v1: top, strip: read, shared};
  };
  for (const end of [0, 1]) {const p = pierAt(end); if (p) body.piers.push({...p, end});}
  const innerL = body.piers.find(p => p.end === 0)?.u1 ?? f.u0, innerR = body.piers.find(p => p.end === 1)?.u0 ?? f.u1;
  body.inner = [innerL, innerR];

  // 2. The lines everything shares: the sill, the head of the glass, the sign band, the cornice.
  const doorHead = Math.max(0, ...entries.filter(o => o.component_kind === 'door').map(o => o.v + o.h));
  const headNow = Math.max(2.2, ...ground().map(o => Math.min(B, o.v + o.h)));
  const corniceH = top >= 3.2 ? FRONT.cornice_m : 0.12;
  const capInBand = top - B < 0.05 ? corniceH : 0;
  let head = headNow, sill = null;
  if (!read) {
    const signH = clampTo(B * 0.19, 0.48, FRONT.sign_max_m);
    head = Math.min(B - capInBand - signH, FRONT.head_max_m);
    head = Math.max(head, doorHead, 2.3);
    head = Math.min(head, B - capInBand - 0.06);
    const low = family === 'glazed' ? [0.1, 0.3] : family === 'framed' ? [0.45, 0.7] : [0.55, 0.9];
    sill = low[0] + (low[1] - low[0]) * house('sill');
    if (f.category === 'bank') sill = Math.max(sill, 0.8);
    if (f.category === 'bar' && family !== 'glazed') sill += 0.25;
    sill = Math.round(sill * 20) / 20;
  }
  body.head = head; body.sill = sill;

  if (!read) {
    const protectedRects = (f.protected_rectangles || []).map(rectOf);
    // A shop window is one that starts low and has nothing above or below it: a light the plan
    // put over a door, or a high window, is left as the plan has it.
    const stacked = o => f.openings.some(q => q !== o && overlap1(q.u, q.u + q.w, o.u, o.u + o.w) > 0.01 && q.v < B);
    const fixed = o => isKeptOpening(o) || o.component_kind !== 'window' || !inBand(o) || o.v + o.h > B + 1e-6 || o.v > 1.5 || stacked(o);
    // 3. Glass in runs: in a framed or glazed front the windows the plan gave side by side are one
    //    run of equal lights between the things that do not move, not separate holes.
    if (family !== 'punched') {
      const order = ground().sort((a, b) => a.u - b.u), max = family === 'framed' ? FRONT.light_framed_m : FRONT.light_glazed_m;
      const mull = family === 'framed' ? 0.1 : 0.05, jamb = 0.1;
      for (let i = 0; i < order.length; i += 1) {
        if (fixed(order[i])) continue;
        let j = i;
        while (j + 1 < order.length && !fixed(order[j + 1]) && order[j + 1].u - (order[j].u + order[j].w) < FRONT.run_gap_m) j += 1;
        const run = order.slice(i, j + 1), a = run[0].u, b = run[run.length - 1].u + run[run.length - 1].w;
        const before = order[i - 1], after = order[j + 1];
        const lo = Math.max(innerL + 0.04, before ? before.u + before.w + jamb : -Infinity);
        const hi = Math.min(innerR - 0.04, after ? after.u - jamb : Infinity);
        const a2 = a - lo < 1.0 ? Math.min(a, lo) : a - 0.5, b2 = hi - b < 1.0 ? Math.max(b, hi) : b + 0.5;
        const n = Math.max(1, Math.ceil((b2 - a2) / max)), w = (b2 - a2 - mull * (n - 1)) / n;
        const next = [];
        for (let k = 0; k < n; k += 1) {
          const o = run[k] || {...run[0], id: `${run[0].id}:light:${k}`};
          o.u = +(a2 + k * (w + mull)).toFixed(3); o.w = +w.toFixed(3);
          next.push(o);
        }
        const gone = new Set(run.slice(n));
        f.openings = f.openings.filter(o => !gone.has(o)).concat(next.filter(o => !f.openings.includes(o)));
        i = j;
      }
    }
    // 4. Every window nobody measured stands on the sill line and stops at the head line, with
    //    its transom bar at the height of the door's head.
    for (const o of ground()) {
      if (fixed(o)) continue;
      const next = {u0: o.u, u1: o.u + o.w, v0: sill, v1: head};
      const others = f.openings.filter(q => q !== o).map(rectOf);
      if ([...others, ...protectedRects].some(r => rectsOverlap(next, r))) continue;
      o.v = sill; o.h = +(head - sill).toFixed(3);
      const bar = doorHead >= 2.0 && head - doorHead >= 0.3 ? (head - doorHead) / o.h : head - sill > 2.5 && family === 'framed' ? 0.22 : 0;
      o.transom_fraction = +Math.min(0.34, bar).toFixed(3);
    }
    // A light over each door, up to the same head.
    for (const d of entries) {
      if (d.component_kind !== 'door' || isKeptOpening(d) || head - (d.v + d.h) < 0.3) continue;
      const light = {id: `${d.id}:transom`, kind: 'window', component_kind: 'window', role: 'transom', u: d.u, w: d.w,
        v: +(d.v + d.h + 0.06).toFixed(3), h: +(head - d.v - d.h - 0.06).toFixed(3), transom_fraction: 0, privacy_fraction: 0, inferred: true};
      const r = rectOf(light);
      if (![...f.openings.map(rectOf), ...protectedRects].some(q => rectsOverlap(r, q))) f.openings.push(light);
    }
  }

  // 5. The cornice over the whole front and the sign band under it, clear of the read signs
  //    where they end up, not where they were read.
  const settled = settledSigns(f, plan, top);
  const reads = [
    ...settled.filter(s => s.kind !== 'window_vinyl').map(s => s.kind === 'blade'
      ? {u0: s.u - 0.1, u1: s.u + 0.1, v0: s.v, v1: s.v + s.h} : rectOf(s)),
    ...(f.observed?.awnings || []).map(a => ({u0: a.u0, u1: a.u1, v0: (a.v ?? B - 0.3) - (a.drop_m ?? 0.3) - (a.valance_h ?? 0.22), v1: (a.v ?? B - 0.3) + 0.05})),
    ...(f.observed?.friezes || []).map(z => ({u0: z.u0, u1: z.u1, v0: z.v, v1: z.v + z.h})),
  ];
  const busy = (rect) => [...f.openings.map(rectOf), ...reads].filter(r => rectsOverlap(rect, r, 0.005));
  const clearRuns = (rect) => {
    let runs = [[rect.u0, rect.u1]];
    for (const r of busy(rect)) runs = runs.flatMap(([a, b]) => [[a, Math.min(b, r.u0 - 0.04)], [Math.max(a, r.u1 + 0.04), b]]).filter(([a, b]) => b - a > 0.2);
    return runs;
  };
  body.cornice = {v0: top - corniceH, v1: top, runs: clearRuns({u0: f.u0, u1: f.u1, v0: top - corniceH, v1: top}), moulded: family === 'framed'};
  const bandTop = Math.min(top - corniceH - 0.04, head + 0.08 + FRONT.sign_max_m + 0.1), bandBottom = head + 0.08;
  body.signband = null;
  if (bandTop - bandBottom >= FRONT.sign_min_m - 0.12 && innerR - innerL > 1.2) {
    const rect = {u0: innerL, u1: innerR, v0: bandBottom, v1: bandTop};
    const runs = read ? [] : clearRuns(rect);
    const whole = runs.length === 1 && runs[0][0] <= innerL + 0.01 && runs[0][1] >= innerR - 0.01;
    if (whole || (!read && runs.length)) body.signband = {...rect, u0: runs[0][0], u1: runs[runs.length - 1][1], runs,
      board: family === 'framed' || Boolean(f.identity_band), colour: f.identity_band?.colour || null};
  }

  // 6. Signs: each kept to its kind and its place along the front, fitted to the body.
  const band = body.signband, taken = [];
  const free = (rect) => !busy(rect).length && !taken.some(r => rectsOverlap(rect, r)) && !body.piers.some(p => rectsOverlap(rect, p));
  const door = (uc) => entries.filter(o => o.component_kind === 'door').sort((a, b) => Math.abs(a.u + a.w / 2 - uc) - Math.abs(b.u + b.w / 2 - uc))[0];
  const shelter = (span, text) => {
    // An awning: under the sign band, over the glass, never lower than a head can pass under.
    const val = 0.24, attach = Math.min(head + 0.04, B - 0.02), drop = Math.min(0.42, attach - val - FRONT.clear_m);
    if (drop < 0.12) return null;
    const kinds = ['shed', 'shed', 'shed', 'box', 'dome', 'retractable'];
    const a = {kind: kinds[Math.floor(house('awning') * kinds.length)], u0: +span[0].toFixed(3), u1: +span[1].toFixed(3), v: +attach.toFixed(3),
      depth_m: +(0.8 + 0.4 * house('awning-depth')).toFixed(2), drop_m: +drop.toFixed(2), valance_h: val, colour: null, role: 'tenant',
      stripe: null, striped: house('awning-stripe') < 0.18, valance_text: text || null, sides: true, inferred: true, id: `${f.id}:awning:${body.awnings.length}`};
    if (a.kind === 'box') {a.drop_m = 0; a.valance_h = 0.3;}
    body.awnings.push(a);
    return a;
  };
  const glassSpans = () => {
    // Where an awning goes: over the whole bay if it is narrow, else over each group of openings.
    if (innerR - innerL <= 6.5) return [[innerL + 0.02, innerR - 0.02]];
    const spans = [];
    for (const o of ground().sort((a, b) => a.u - b.u)) {
      if (o.role === 'transom' || o.component_kind === 'garage') continue;
      const s = [Math.max(innerL, o.u - 0.15), Math.min(innerR, o.u + o.w + 0.15)];
      if (spans.length && s[0] - spans[spans.length - 1][1] < 0.5) spans[spans.length - 1][1] = s[1]; else spans.push(s);
    }
    return spans.filter(s => s[1] - s[0] > 0.9);
  };
  for (const s0 of f.signs || []) {
    const s = {...s0}, uc = s.u + s.w / 2;
    if (!s.asset && !isRealName(s.text)) {body.unnamed.push(s.id); continue;}
    if (s.source_record) {body.signs.push({...s, mount: 'as_read'}); taken.push(rectOf(s)); continue;}
    const onBand = () => {
      if (!band) return false;
      // In one clear stretch of the band: the one the sign's middle is over, else the widest.
      const run = band.runs.find(([a, b]) => uc >= a && uc <= b && b - a >= 1.1) || band.runs.slice().sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))[0];
      const roomH = band.v1 - band.v0 - 0.12, roomW = run[1] - run[0] - 0.3;
      if (roomH < 0.16 || roomW < 0.5) return false;
      // As long as the name needs, on two lines where one will not hold it; a logo keeps its box.
      const fit = s.asset ? {w: Math.min(s.w, roomW), h: Math.min(s.h, roomH), lines: null} : fitName(s.text, roomW, roomH, Math.max(s.h, 0.3));
      const w = fit.w, h = fit.h;
      const u = clampTo(uc - w / 2, run[0] + 0.15, run[1] - 0.15 - w), v = (band.v0 + band.v1) / 2 - h / 2;
      const rect = {u0: u, u1: u + w, v0: v, v1: v + h};
      if (taken.some(r => rectsOverlap(rect, r))) return false;
      taken.push(rect);
      body.signs.push({...s, u: +u.toFixed(3), w: +w.toFixed(3), v: +v.toFixed(3), h: +h.toFixed(3), lines: fit.lines, mount: 'band'});
      return true;
    };
    const onGlass = () => {
      // Lettering on the glass of the door, or of the widest window: where a narrow front has its name.
      const d = door(uc), pane = d && d.w >= 0.7 ? d : ground().filter(o => o.component_kind === 'window' && o.role !== 'transom').sort((a, b) => b.w - a.w)[0];
      if (!pane) return false;
      const w = Math.min(s.w, pane.w - 0.24), h = Math.min(s.h, 0.2), v = Math.min(pane.v + pane.h - h - 0.1, Math.max(pane.v + 0.2, 1.42));
      if (w < 0.3) return false;
      const rect = {u0: pane.u + (pane.w - w) / 2, u1: pane.u + (pane.w + w) / 2, v0: v, v1: v + h};
      if (taken.some(r => rectsOverlap(rect, r))) return false;
      taken.push(rect);
      body.signs.push({...s, u: +rect.u0.toFixed(3), w: +w.toFixed(3), v: +v.toFixed(3), h: +h.toFixed(3), mount: 'glass'});
      return true;
    };
    let placed = false;
    if (s.kind === 'awning_valance') {
      const spans = glassSpans(), span = spans.sort((a, b) => Math.abs((a[0] + a[1]) / 2 - uc) - Math.abs((b[0] + b[1]) / 2 - uc))[0];
      const a = span && !body.awnings.some(q => overlap1(q.u0, q.u1, span[0], span[1]) > 0) ? shelter(span, s.text) : null;
      if (a) {body.signs.push({...s, mount: 'valance', awning: a.id}); placed = true;}
      else placed = onBand() || onGlass();
    } else if (s.kind === 'canopy_letters' || s.canopy) {
      const d = door(uc), attach = Math.min(head + 0.04, B - s.h - 0.05);
      if (d && attach >= FRONT.clear_m + 0.2) {
        const span = [Math.max(innerL, d.u - 0.5), Math.min(innerR, d.u + d.w + 0.5)];
        const a = {kind: 'flat_canopy', u0: +span[0].toFixed(3), u1: +span[1].toFixed(3), v: +attach.toFixed(3), depth_m: 1.0, drop_m: 0, colour: null, role: 'frame', inferred: true, id: `${f.id}:canopy`};
        if (!body.awnings.some(q => overlap1(q.u0, q.u1, span[0], span[1]) > 0)) {
          body.awnings.push(a);
          const w = Math.min(s.w, span[1] - span[0] - 0.1);
          body.signs.push({...s, canopy: null, u: +((span[0] + span[1]) / 2 - w / 2).toFixed(3), w: +w.toFixed(3), v: +(attach + 0.02).toFixed(3), mount: 'canopy', out_m: 1.0, awning: a.id});
          placed = true;
        }
      }
      if (!placed) placed = onBand() || onGlass();
    } else if (s.kind === 'blade') {
      const pier = body.piers.slice().sort((a, b) => Math.abs((a.u0 + a.u1) / 2 - uc) - Math.abs((b.u0 + b.u1) / 2 - uc))[0];
      const u = pier ? (pier.u0 + pier.u1) / 2 : clampTo(uc, f.u0 + 0.2, f.u1 - 0.2), h = Math.min(s.h, 0.8);
      const v = Math.max(FRONT.clear_m + 0.25, Math.min(head - 0.1, top - h - 0.25));
      const near = street?.beside?.(f, pier?.end ?? 0);
      // Two blades at one party line would hang into each other: the front with the smaller id keeps its own.
      const yields = near && (near.f.signs || []).some(q => q.kind === 'blade') && WORDS(near.f.id, f.id) < 0;
      if (v + h <= Math.min(top, plan.height_m) - 0.05 && !yields) {body.signs.push({...s, u: +(u - s.w / 2).toFixed(3), v: +v.toFixed(3), h, mount: 'blade'}); placed = true;}
      else placed = onBand() || onGlass();
    } else if (s.kind === 'door_vinyl') {
      placed = onGlass();
    } else if (s.kind === 'plaque' || s.kind === 'entry_letters') {
      // Over the shop floor's sign band is the next storey, whose windows this plan does not
      // know: a name read up there goes on the band.
      const rect = rectOf(s);
      if (band && rect.v0 >= band.v1 && onBand()) placed = true;
      else if (free(rect) && rect.v1 <= top - corniceH) {taken.push(rect); body.signs.push({...s, mount: 'wall'}); placed = true;}
      else placed = onBand() || onGlass();
    } else {
      placed = onBand();
      if (!placed) {
        // No band to sit in: on the wall over the openings beneath it, if the wall has the room.
        const under = f.openings.map(rectOf).filter(r => overlap1(r.u0, r.u1, s.u, s.u + s.w) > 0 && r.v0 < B);
        const v = Math.max(...under.map(r => r.v1), 2.2) + 0.1, h = Math.min(s.h, top - corniceH - v - 0.05);
        const w = Math.min(s.w, innerR - innerL - 0.2), u = clampTo(s.u, innerL + 0.1, innerR - 0.1 - w);
        const rect = {u0: u, u1: u + w, v0: v, v1: v + h};
        if (h >= 0.18 && w > 0.4 && free(rect)) {taken.push(rect); body.signs.push({...s, u: +u.toFixed(3), w: +w.toFixed(3), v: +v.toFixed(3), h: +h.toFixed(3), mount: 'wall'}); placed = true;}
        else placed = onGlass();
      }
    }
    if (!placed) body.dropped.push(s.id);
  }

  // Whatever its mount, a sign is on its own front: slid back inside its ends (a blade is a
  // board edge-on, a tenth of a metre of wall), narrowed if the front is narrower than it.
  for (const sign of body.signs) {
    if (sign.mount === 'valance') continue;
    if (sign.mount === 'blade') {const c = clampTo(sign.u + sign.w / 2, f.u0 + 0.05, f.u1 - 0.05); sign.u = +(c - 0.05).toFixed(3); sign.w = 0.1; continue;}
    sign.w = +Math.min(sign.w, f.u1 - f.u0).toFixed(3);
    sign.u = +clampTo(sign.u, f.u0, f.u1 - sign.w).toFixed(3);
  }

  // 7. What a reading gave is kept, where settledSigns put it.
  body.extra_signs.push(...settled);
  for (const a of f.observed?.awnings || []) body.awnings.push(a);
  for (const l of f.observed?.lights || []) body.lights.push(l);

  // 8. A trade's awning where the sign is not on one, the same kind all along a building;
  //    lamps over a painted sign band.
  if (!read && !body.awnings.length && head >= 2.6) {
    const odds = {cafe: 0.55, restaurant: 0.5, bakery: 0.6, florist: 0.6, grocery: 0.45, corner_store: 0.4, clothing: 0.3, books: 0.3,
      salon: 0.25, bar: 0.25, shop: 0.25, pizza: 0.5, fast_food: 0.2, diner: 0.4}[f.category] || 0;
    // The sun is in the south and the west: a front facing it is likelier to shade its glass.
    const sunny = f.normal[1] < -0.5 || f.normal[0] < -0.5 ? 1.3 : f.normal[1] > 0.5 ? 0.6 : 1;
    if (rnd('awning?') < odds * sunny) for (const span of glassSpans()) shelter(span, null);
  }
  const main = body.signs.find(s => s.mount === 'band' && ['fascia', 'painted_letters', 'channel_letters'].includes(s.kind));
  if (!read && family !== 'glazed' && main && !body.awnings.length && band && top - band.v1 >= 0.1 && rnd('lamps?') < 0.45) {
    const n = clampTo(Math.round(main.w / 1.5), 1, 5);
    for (let k = 0; k < n; k += 1) body.lights.push({kind: 'gooseneck', u: +(main.u + main.w * (k + 0.5) / n).toFixed(3), v: +(band.v1 - 0.02).toFixed(3), colour: null, role: 'frame', inferred: true});
  }

  // 9. The bulkhead under the glass.
  if (!read) for (const o of ground()) {
    if (o.component_kind !== 'window' || o.role === 'transom' || o.v < 0.25) continue;
    if (family !== 'punched') body.bulkheads.push({u0: o.u, u1: o.u + o.w, v0: 0, v1: o.v, kind: family === 'framed' ? 'panel' : 'kerb'});
  }
  // A wall with openings punched in it has one base course along it, up to just under the sills.
  body.course = !read && family === 'punched' && sill >= 0.45 ? {v0: FRONT.plinth_m, v1: +(sill - 0.1).toFixed(3), tiled: f.material === 'tile' || house('course') < 0.35} : null;
  body.course_runs = body.course ? solidRuns(f, (body.course.v0 + body.course.v1) / 2).map(([a, b]) => [Math.max(a, innerL), Math.min(b, innerR)]).filter(([a, b]) => b - a > 0.05) : [];
  body.base_runs = solidRuns(f, FRONT.plinth_m / 2);
  return body;
}

/** A plan with its body: the same plan (same schema, same doors, same measured openings) whose
 *  unmeasured windows stand on the body's lines and whose every front carries `body`. */
export function composePlan(plan, street = null) {
  if (!plan || plan.body_version === BODY_VERSION) return plan;
  const facades = plan.facades.map(f => ({...f, openings: f.openings.map(o => ({...o}))}));
  // Fronts side by side on one wall share one cornice line: the highest band among them, where
  // their bands are within same_top_m of it.
  const tops = new Map(), byEdge = new Map();
  for (const f of facades) {if (!byEdge.has(f.edge)) byEdge.set(f.edge, []); byEdge.get(f.edge).push(f);}
  for (const list of byEdge.values()) {
    list.sort((a, b) => a.u0 - b.u0);
    let run = [];
    const close = () => {
      const high = Math.max(...run.map(f => f.band_height_m));
      for (const f of run) tops.set(f.id, high - f.band_height_m <= FRONT.same_top_m ? Math.min(high, plan.height_m) : f.band_height_m);
      run = [];
    };
    for (const f of list) {
      if (run.length && f.u0 - run[run.length - 1].u1 > 0.4) close();
      run.push(f);
    }
    if (run.length) close();
  }
  for (const f of facades) f.body = composeFront(f, plan, tops.get(f.id), street);
  // A read awning that runs past its own front stops there if the next front has its sign under it.
  for (const list of byEdge.values()) for (const f of list) f.body.awnings = f.body.awnings.map(a => {
    if (a.inferred) return a;
    const v1 = (a.v ?? f.band_height_m - 0.3) + 0.05, v0 = v1 - 0.05 - (a.drop_m ?? 0.3) - (a.valance_h ?? 0.22);
    let {u0, u1} = a;
    for (const g of list) {
      if (g === f || !g.body.extra_signs.some(s => s.kind !== 'window_vinyl' && s.kind !== 'blade' && overlap1(s.u, s.u + s.w, a.u0, a.u1) > 0 && overlap1(s.v, s.v + s.h, v0, v1) > 0)) continue;
      if (g.u1 <= f.u0 + 0.05) u0 = Math.max(u0, f.u0); else if (g.u0 >= f.u1 - 0.05) u1 = Math.min(u1, f.u1);
    }
    return (u0 === a.u0 && u1 === a.u1) || u1 - u0 < 0.5 ? a : {...a, u0, u1, cut_m: +(a.u1 - a.u0 - (u1 - u0)).toFixed(3)};
  });
  return {...plan, facades, body_version: BODY_VERSION};
}

//: The trades the map names shops by, as the plans' categories.
const TRADE_CATEGORY = {convenience: 'corner_store', supermarket: 'grocery', deli: 'grocery', beauty: 'salon', hairdresser: 'salon', dry_cleaning: 'laundry'};
//: One front laid out by rule: a door and shop windows in the bay from u0 to u1 of the wall a-b,
//: the tenant's mapped name as its sign (none made up). (fallbackPlan, openFronts.)
function ruleFacade({fid, edge, a, b, normal, u0, u1, tenant = null, tenantId = '0', general = 'shop', band}) {
  const t = tenant, rnd = k => hash01(fid, k);
  const raw = t?.category || general, category = TRADE_CATEGORY[raw] || (TRADE_FAMILIES[raw] ? raw : 'shop');
  const W = u1 - u0;
  const pair = W >= 6.5 || (W >= 5 && ['restaurant', 'hotel', 'bank', 'grocery', 'pharmacy', 'office', 'hardware'].includes(category));
  const dw = Math.min(pair ? 1.8 : 0.95, W - 0.9), side = rnd('door');
  const du = side < 0.4 ? u0 + (W - dw) / 2 : side < 0.7 ? u0 + 0.55 : u1 - 0.55 - dw;
  const door = {id: `${fid}:door`, kind: 'door', component_kind: 'door', u: +du.toFixed(3), v: 0, w: +dw.toFixed(3), h: 2.35, operation: 'hinged', leaf_count: pair ? 2 : 1};
  const openings = [door];
  // Shop windows in what is left either side of the door, none wider than 2.4 m.
  for (const [lo, hi] of [[u0 + 0.5, du - 0.2], [du + dw + 0.2, u1 - 0.5]]) {
    if (hi - lo < 0.8) continue;
    const n = Math.ceil((hi - lo) / 2.4), w = (hi - lo - 0.3 * (n - 1)) / n;
    for (let k = 0; k < n; k += 1) openings.push({id: `${fid}:window:${openings.length}`, kind: 'window', component_kind: 'window',
      u: +(lo + k * (w + 0.3)).toFixed(3), v: 0.6, w: +w.toFixed(3), h: Math.min(2.0, band - 0.9), transom_fraction: 0, privacy_fraction: 0});
  }
  const signs = [];
  if (t?.name) {
    const kinds = ['fascia', 'fascia', 'painted_letters', 'channel_letters', 'awning_valance', category === 'bar' ? 'neon' : 'lightbox'];
    const w = Math.min(W - 0.7, Math.max(1.2, t.name.length * 0.3));
    signs.push({id: `${fid}:identity`, kind: W < 3 ? 'door_vinyl' : kinds[Math.floor(rnd('sign') * kinds.length)], text: t.name,
      u: +(du + dw / 2 - w / 2).toFixed(3), w: +w.toFixed(3), v: +(band - 0.8).toFixed(3), h: 0.5, asset: null, icon: null, illumination: 'external', projection_m: 0.08});
  }
  return {id: fid, edge, a, b, normal, u0, u1, tenant_id: tenantId, name: t?.name || 'Storefront', category, brand: null, role: 'public',
    economics: {tier: 'standard'}, band_height_m: band, material: 'stucco',
    palette: {wall: '#e5d6c3', accent: '#713c33', frame: '#34312d', base: '#8b8277', letter: '#f6f1e7', metal: '#a5aaa7', glass: '#a7c2c8', roughness: 0.82},
    protected_rectangles: [], observed_bands: [], door_style: null, glazing_cluster_m: null, opaque_room_zones: [], paired_entries: [], paired_entry_ledger: false,
    openings, signs, source_input: {edge, u0, u1, tenant_id: tenantId, role: 'public'}};
}

/** A plan for a shop building that has none: one front on its street wall, a bay a business, a
 *  door and shop windows in each, the name it is mapped with as its sign (a name is never made
 *  up). It is laid out by rule from the building's id, then given a body like any other plan.
 *  `ring` is the footprint in local metres (x east, y north) round `origin_lon_lat`. */
export function fallbackPlan({id, ring, canonical_points, origin_lon_lat, height_m, edge, tenants = [], archetype = null}) {
  const a = ring[edge], b = ring[edge + 1];
  if (!a || !b || !(height_m >= 2.6)) return null;
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (!(L >= 2.6)) return null;
  let area = 0;
  for (let i = 0; i + 1 < ring.length; i += 1) area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  const tx = (b[0] - a[0]) / L, ty = (b[1] - a[1]) / L, out = area > 0 ? 1 : -1;
  const normal = [+(ty * out).toFixed(6), +(-tx * out).toFixed(6)];
  const band = +(height_m <= 5 ? height_m : clampTo(height_m * 0.45, 3.2, 3.9)).toFixed(2);
  const named = tenants.filter(t => t && t.name);
  const count = named.length ? Math.max(1, Math.min(named.length, Math.floor(L / 5))) : Math.max(1, Math.min(4, Math.round(L / 7.5)));
  const share = L / count, facades = [];
  const general = archetype === 'restaurant' ? 'restaurant' : archetype === 'hotel' ? 'hotel' : archetype === 'office' ? 'office' : 'shop';
  for (let i = 0; i < count; i += 1) {
    facades.push(ruleFacade({fid: `${id}:facade:${i}`, edge, a, b, normal, u0: +(share * i).toFixed(3), u1: +(share * (i + 1)).toFixed(3),
      tenant: named[i] || null, tenantId: String(i), general, band}));
  }
  return {schema: 'kerbside.inferred_exterior/1', id: String(id), fallback: true, canonical_geometry_modified: false, canonical_points, height_m, origin_lon_lat,
    footprint: {type: 'Polygon', coordinates: [ring]}, facades,
    evidence: {measured: false, inferred: true, observed: false, confidence: 0.2, corroboration_count: 0, references: []},
    replica_status: 'rule_layout_without_references', not_an_as_built_survey: true, validation: {passed: true, warnings: [], metrics: {}}, references: []};
}

/** A plan's businesses the map names that have no front in it: each given one by rule (ruleFacade)
 *  on the longest wall still open on the building's street side -- a wall that carries a front, or
 *  one running on from it the same way. The Apple Store on Chestnut Street was one of four shops
 *  mapped in its building and the researched plan had fronts for two; its 11 m of wall on the
 *  street stood bare (2026-12-12). Not where the front was seen (observed) and nothing is opened
 *  narrower than OPEN_FRONT_MIN_M. `tenants`: [{name, category}] as the map has them. */
export const OPEN_FRONT_MIN_M = 4;
export function openFronts(plan, tenants = [], archetype = null) {
  if (!plan?.facades?.length || plan.evidence?.observed === true) return plan;
  const ring = plan.footprint?.coordinates?.[0];
  if (!Array.isArray(ring) || ring.length < 4) return plan;
  const key = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  const have = new Set(plan.facades.map(f => key(f.name)));
  const missing = [];
  for (const t of tenants) if (t?.name && isRealName(t.name) && !have.has(key(t.name)) && !missing.some(m => key(m.name) === key(t.name))) missing.push(t);
  if (!missing.length) return plan;
  const n = ring.length - 1, edgeOf = i => {
    const a = ring[i], b = ring[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return {i, a, b, L, tx: (b[0] - a[0]) / (L || 1), ty: (b[1] - a[1]) / (L || 1)};
  };
  let area = 0;
  for (let i = 0; i < n; i += 1) area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  const out = area > 0 ? 1 : -1;
  const faced = new Map();
  for (const f of plan.facades) { if (!faced.has(f.edge)) faced.set(f.edge, {normal: f.normal, spans: []}); faced.get(f.edge).spans.push([f.u0, f.u1]); }
  // The walls on the street side: those with a front, and their neighbours that run on the same way.
  const walls = new Map();
  for (const [e, info] of faced) {
    walls.set(e, info);
    for (const step of [-1, 1]) {
      for (let j = (e + step + n) % n, k = 0; k < 2 && !faced.has(j); j = (j + step + n) % n, k += 1) {
        const A = edgeOf(e), B = edgeOf(j);
        if (A.tx * B.tx + A.ty * B.ty < Math.cos(Math.PI * 12 / 180) || B.L < 0.5) break;
        // (Its own outward normal: the footprint's winding, as fallbackPlan has it.)
        if (!walls.has(j)) walls.set(j, {normal: [+(B.ty * out).toFixed(6), +(-B.tx * out).toFixed(6)], spans: []});
      }
    }
  }
  const gaps = [];
  for (const [e, info] of walls) {
    const {a, b, L} = edgeOf(e);
    if (!(L > 0)) continue;
    const spans = info.spans.slice().sort((x, y) => x[0] - y[0]);
    let at = 0;
    for (const [u0, u1] of [...spans, [L, L]]) {
      const lo = at + (at > 0 ? 0.3 : 0), hi = u0 - (u0 < L ? 0.3 : 0);
      if (hi - lo >= OPEN_FRONT_MIN_M) gaps.push({edge: e, a, b, normal: info.normal, u0: +lo.toFixed(3), u1: +hi.toFixed(3)});
      at = Math.max(at, u1);
    }
  }
  if (!gaps.length) return plan;
  gaps.sort((x, y) => (y.u1 - y.u0) - (x.u1 - x.u0) || x.edge - y.edge || x.u0 - y.u0);
  const general = archetype === 'restaurant' ? 'restaurant' : archetype === 'hotel' ? 'hotel' : archetype === 'office' ? 'office' : 'shop';
  const H = Number(plan.height_m) || 0, band = +(H <= 5 ? Math.max(2.6, H) : clampTo(H * 0.45, 3.2, 3.9)).toFixed(2);
  const added = missing.slice(0, gaps.length).map((t, k) => ruleFacade({fid: `${plan.id}:open:${k}`, ...gaps[k], tenant: t,
    tenantId: `open:${k}`, general, band}));
  return {...plan, facades: [...plan.facades, ...added], opened_fronts: added.length};
}

/** The colours a front's body is drawn in. `building` is the colour of the wall above it. */
export function frontColours(f, plan, building = null, street = null) {
  const p = f.palette, read = isReadFront(f), family = f.body?.family || frontFamily(f, plan);
  const own = /^#[0-9a-f]{6}$/i.test(building || '') ? building : p.wall;
  const light = hsl(own)[2] > 0.5;
  const trim = shade(own, light ? -0.09 : 0.1);
  if (read) return {building: own, trim, wall: p.wall, frame: p.frame, base: p.base, tenant: p.accent, band: f.identity_band?.colour || p.wall, metal: p.metal, glass: p.glass, letter: p.letter, accent: p.accent};
  const fam = frontColourFamily(f, street), pair = FRONT_COLOURS[fam];
  // Of the family's two, its own by its id, unless that one is too near the building's wall in lightness.
  const pick = hash01(f.id, 'tone') < 0.5 ? 0 : 1, off = k => Math.abs(hsl(pair[k])[2] - hsl(own)[2]);
  let tenant = off(pick) >= 0.15 || off(pick) >= off(1 - pick) ? pair[pick] : pair[1 - pick];
  // A front as dark as the dark wall it is in (or as pale as a pale one) is taken away from it.
  if (Math.abs(hsl(tenant)[2] - hsl(own)[2]) < 0.15) tenant = shade(tenant, hsl(own)[2] < 0.5 ? 0.2 : -0.2);
  const metalFrames = ['#2b2d2e', '#3a352f', '#8d9193', '#1e1f20'];
  const frame = family === 'framed' ? shade(tenant, hsl(tenant)[2] > 0.5 ? -0.06 : 0.05)
    : family === 'glazed' ? metalFrames[Math.floor(hash01(plan.id, 'metal') * metalFrames.length)]
      : hash01(plan.id, 'sash') < 0.5 ? tenant : '#2b2d2e';
  const wall = family === 'framed' ? tenant : own;
  return {building: own, trim, wall, frame, base: shade(family === 'framed' ? tenant : own, -0.16), tenant,
    band: f.identity_band?.colour || (family === 'framed' ? tenant : family === 'glazed' ? shade(own, light ? -0.05 : 0.06) : own),
    metal: p.metal, glass: p.glass, letter: p.letter, accent: tenant, family: fam};
}
/** Ink that reads on a background: the wanted colour if it stands off it, else cream or near-black. */
export function inkOn(background, wanted = null) {
  const l = hsl(background)[2];
  if (wanted && Math.abs(hsl(wanted)[2] - l) >= 0.32) return wanted;
  return l > 0.52 ? '#1f1d1a' : '#f6f1e7';
}

// ---- drawing the body ----
//
// A front's solid parts go into a few meshes a building: every part is painted on its vertices,
// so a pier, a sill and a sign board of different colours are one draw, not one each.
const COLOUR_CACHE = new Map();
function linear(hex) {
  if (!COLOUR_CACHE.has(hex)) {
    const n = parseInt(String(hex).slice(1), 16) || 0;
    COLOUR_CACHE.set(hex, [n >> 16 & 255, n >> 8 & 255, n & 255].map(v => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }));
  }
  return COLOUR_CACHE.get(hex);
}

export class Mesher {
  constructor(THREE) {this.THREE = THREE; this.sets = new Map(); this.e = null; this.flip = false; this.spans = [];}
  /** What ``draw`` lays down is ``leaf``'s, a door's that opens: which vertices of which part noted. */
  leafOf(leaf, draw) {
    const was = new Map([...this.sets].map(([m, set]) => [m, set.p.length / 3]));
    draw();
    for (const [m, set] of this.sets) { const from = was.get(m) || 0, n = set.p.length / 3 - from; if (n) this.spans.push([leaf, m, from, n]); }
  }
  /** The front being drawn: its matrix (u along the wall, v up, n out) and its handedness. */
  face(matrix) {this.e = matrix.elements; this.flip = matrix.determinant() < 0;}
  tri(material, a, b, c, colour, ua, ub, uc) {
    let set = this.sets.get(material);
    if (!set) this.sets.set(material, set = {p: [], n: [], uv: [], c: []});
    const e = this.e, P = [a, this.flip ? c : b, this.flip ? b : c].map(([x, y, z]) =>
      [e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]]);
    const U = [ua, this.flip ? uc : ub, this.flip ? ub : uc];
    const ax = P[1][0] - P[0][0], ay = P[1][1] - P[0][1], az = P[1][2] - P[0][2], bx = P[2][0] - P[0][0], by = P[2][1] - P[0][1], bz = P[2][2] - P[0][2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx; const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    const rgb = linear(colour);
    for (let i = 0; i < 3; i += 1) {set.p.push(P[i][0], P[i][1], P[i][2]); set.n.push(nx, ny, nz); set.uv.push(U[i][0], U[i][1]); set.c.push(rgb[0], rgb[1], rgb[2]);}
  }
  /** Four corners, counter-clockwise seen from outside (u to the right, v up, n towards you). */
  quad(material, a, b, c, d, colour, uv = null) {
    const t = uv || [[a[0], a[1]], [b[0], b[1]], [c[0], c[1]], [d[0], d[1]]];
    this.tri(material, a, b, c, colour, t[0], t[1], t[2]); this.tri(material, a, c, d, colour, t[0], t[2], t[3]);
  }
  /** A box by its centre and size; its texture in metres, so a pattern runs on round a corner. */
  box(material, u, v, n, w, h, d, colour, back = false) {
    const u0 = u - w / 2, u1 = u + w / 2, v0 = v - h / 2, v1 = v + h / 2, n0 = n - d / 2, n1 = n + d / 2;
    this.quad(material, [u0, v0, n1], [u1, v0, n1], [u1, v1, n1], [u0, v1, n1], colour);
    this.quad(material, [u0, v0, n0], [u0, v0, n1], [u0, v1, n1], [u0, v1, n0], colour, [[n0, v0], [n1, v0], [n1, v1], [n0, v1]]);
    this.quad(material, [u1, v0, n1], [u1, v0, n0], [u1, v1, n0], [u1, v1, n1], colour, [[n1, v0], [n0, v0], [n0, v1], [n1, v1]]);
    this.quad(material, [u0, v1, n1], [u1, v1, n1], [u1, v1, n0], [u0, v1, n0], colour, [[u0, n1], [u1, n1], [u1, n0], [u0, n0]]);
    this.quad(material, [u0, v0, n0], [u1, v0, n0], [u1, v0, n1], [u0, v0, n1], colour, [[u0, n0], [u1, n0], [u1, n1], [u0, n1]]);
    if (back) this.quad(material, [u1, v0, n0], [u0, v0, n0], [u0, v1, n0], [u1, v1, n0], colour);
  }
  /** A flat shape in the wall's plane (THREE.Shape in u, v), n out from it. */
  shape(material, shape, n, colour, segments = 12) {
    const g = new this.THREE.ShapeGeometry(shape, segments), p = g.attributes.position, ix = g.index.array;
    for (let i = 0; i < ix.length; i += 3) {
      const [a, b, c] = [ix[i], ix[i + 1], ix[i + 2]].map(k => [p.getX(k), p.getY(k), n]);
      // The shape's triangles wind either way round: turn each to face out.
      const out = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0;
      const [q, r] = out ? [b, c] : [c, b];
      this.tri(material, a, q, r, colour, [a[0], a[1]], [q[0], q[1]], [r[0], r[1]]);
    }
    g.dispose();
  }
  finish(group, userData) {
    const T = this.THREE;
    for (const [material, set] of this.sets) {
      if (!set.p.length) continue;
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(set.p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(set.n, 3));
      g.setAttribute('uv', new T.Float32BufferAttribute(set.uv, 2)); g.setAttribute('color', new T.Float32BufferAttribute(set.c, 3));
      g.computeBoundingSphere();
      const mesh = new T.Mesh(g, material);
      mesh.castShadow = !material.transparent; mesh.receiveShadow = true; mesh.userData = userData;
      group.add(mesh);
      for (const [leaf, m, from, n] of this.spans) if (m === material) leaf.parts.push([mesh, from, n]);
    }
    this.sets.clear(); this.spans.length = 0;
  }
}

//: A wall's joints, as a grey picture laid on in metres and multiplied by the part's own colour:
//: [metres across, metres up, how it is drawn].
export const WALL_PATTERNS = {
  brick: [0.43, 0.15], painted_brick: [0.43, 0.15], tile: [0.3, 0.3], stone: [1.2, 0.6], wood_siding: [1, 0.15], shiplap: [1, 0.18],
  metal_panel: [0.9, 1.2], metal_panels: [0.9, 1.2],
};
function patternCanvas(kind) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const g = c.getContext('2d'); g.fillStyle = '#f4f4f4'; g.fillRect(0, 0, 128, 128);
  const joint = (x, y, w, h, tone = '#cdcdcd') => {g.fillStyle = tone; g.fillRect(x, y, w, h);};
  const tones = ['#ffffff', '#f3f3f3', '#fafafa', '#eeeeee', '#f7f7f7'];
  if (kind === 'brick' || kind === 'painted_brick') {
    for (let row = 0; row < 2; row += 1) for (let k = 0; k < 2; k += 1) {
      g.fillStyle = tones[(row * 2 + k * 3) % tones.length]; g.fillRect(((k + row * 0.5) % 2) * 64, row * 64, 64, 64);
      if (row) {g.fillStyle = tones[(k + 1) % tones.length]; g.fillRect(-32 + k * 128, 64, 64, 64);}
    }
    for (let row = 0; row < 2; row += 1) {joint(0, row * 64, 128, 5); for (let k = 0; k < 2; k += 1) joint(((k + row * 0.5) % 2) * 64, row * 64, 4, 64);}
  } else if (kind === 'tile') {
    for (let i = 0; i < 2; i += 1) for (let j = 0; j < 2; j += 1) {g.fillStyle = tones[(i * 2 + j) % tones.length]; g.fillRect(i * 64, j * 64, 64, 64);}
    for (let i = 0; i < 2; i += 1) {joint(i * 64, 0, 3, 128, '#d6d6d6'); joint(0, i * 64, 128, 3, '#d6d6d6');}
  } else if (kind === 'stone') {
    for (let row = 0; row < 2; row += 1) for (let k = 0; k < 3; k += 1) {
      g.fillStyle = tones[(row + k * 2) % tones.length]; g.fillRect(k * 64 - row * 32, row * 64, 64, 64);
    }
    for (let row = 0; row < 2; row += 1) {joint(0, row * 64, 128, 3); for (let k = 0; k < 3; k += 1) joint(k * 64 - row * 32, row * 64, 3, 64);}
  } else if (kind === 'wood_siding' || kind === 'shiplap') {
    const grad = g.createLinearGradient(0, 0, 0, 128); grad.addColorStop(0, '#d2d2d2'); grad.addColorStop(0.12, '#f6f6f6'); grad.addColorStop(1, '#ffffff');
    g.fillStyle = grad; g.fillRect(0, 0, 128, 128); joint(0, 0, 128, 5, '#9f9f9f');
  } else {
    joint(0, 0, 128, 2, '#c4c4c4'); joint(0, 0, 2, 128, '#c4c4c4');
  }
  return c;
}

function inRing(x, y, ring) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    if ((ring[i][1] > y) !== (ring[j][1] > y) && x < (ring[j][0] - ring[i][0]) * (y - ring[i][1]) / (ring[j][1] - ring[i][1]) + ring[i][0]) hit = !hit;
  }
  return hit;
}
/** What stands behind a front's glass until its real room is there: a plain shop a few metres
 *  deep -- a floor, a back wall with a dado, side walls, a ceiling, a counter and shelves or
 *  tables by its trade -- so that looking through a window gives a room to look into and not
 *  the flat inside face of the building's far wall, which read as a board across half the glass.
 *  It is drawn unlit in indoor tones, laid out by the front's id, and kept inside the footprint. */
export function drawBackdrop(f, plan, mesher, material, col) {
  if (f.role !== 'public' && f.role !== 'secondary') return 0;
  const ring = plan.footprint?.coordinates?.[0], L = Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]);
  if (!ring || !(L > 0)) return 0;
  const tx = (f.b[0] - f.a[0]) / L, ty = (f.b[1] - f.a[1]) / L;
  const world = (u, n) => [f.a[0] + tx * u + f.normal[0] * n, f.a[1] + ty * u + f.normal[1] * n];
  const u0 = f.u0 + 0.12, u1 = f.u1 - 0.12, B = Math.min(f.band_height_m, 4.2);
  if (u1 - u0 < 1.2) return 0;
  // As deep as stays inside the building: tried at 6 m, then shallower.
  let D = 0;
  for (const d of [6, 4.5, 3.2, 2.2, 1.4]) {
    if ([[u0, d], [u1, d], [(u0 + u1) / 2, d], [u0, d / 2], [u1, d / 2]].every(([u, n]) => inRing(...world(u, -n - 0.1), ring))) { D = d; break; }
  }
  if (!D) return 0;
  const rnd = k => hash01(f.id, k), q = (a, b, c, d, colour) => mesher.quad(material, a, b, c, d, colour);
  const box = (u, v, n, w, h, d, colour) => mesher.box(material, u, v, n, w, h, d, colour, true);
  const floors = ['#8d8478', '#9a8f7c', '#7f7a72', '#a39a8a'], walls = ['#b9b1a2', '#c2b8a4', '#aeb3ad', '#bdb0a0'];
  const floor = floors[Math.floor(rnd('floor') * floors.length)], wall = walls[Math.floor(rnd('wall') * walls.length)];
  q([u0, 0.02, -0.06], [u1, 0.02, -0.06], [u1, 0.02, -D], [u0, 0.02, -D], floor);
  q([u0, B - 0.04, -D], [u1, B - 0.04, -D], [u1, B - 0.04, -0.06], [u0, B - 0.04, -0.06], shade(wall, 0.08));
  q([u0, 1.0, -D], [u1, 1.0, -D], [u1, B - 0.04, -D], [u0, B - 0.04, -D], shade(wall, -0.1));
  q([u0, 0.02, -D], [u1, 0.02, -D], [u1, 1.0, -D], [u0, 1.0, -D], shade(col.tenant, hsl(col.tenant)[2] > 0.5 ? -0.25 : 0.12));
  q([u0, 0.02, -0.06], [u0, 0.02, -D], [u0, B - 0.04, -D], [u0, B - 0.04, -0.06], shade(wall, -0.04));
  q([u1, 0.02, -D], [u1, 0.02, -0.06], [u1, B - 0.04, -0.06], [u1, B - 0.04, -D], shade(wall, -0.16));
  const W = u1 - u0, wood = ['#6e5540', '#57493c', '#806a52'][Math.floor(rnd('wood') * 3)];
  const eats = ['restaurant', 'cafe', 'bar', 'pizza', 'bakery', 'diner', 'fast_food'].includes(f.category);
  if (D >= 3 && W >= 2.4) {
    // A counter across part of the back, and what the trade has in front of it.
    const cw = Math.min(W * 0.55, 4.5), cu = rnd('counter') < 0.5 ? u0 + 0.5 + cw / 2 : u1 - 0.5 - cw / 2;
    box(cu, 0.52, -D + 1.0, cw, 1.0, 0.6, wood); box(cu, 1.05, -D + 1.0, cw + 0.06, 0.05, 0.68, shade(wood, 0.25));
    for (let k = 0; k < 3; k += 1) box(cu, 1.5 + k * 0.45, -D + 0.16, cw, 0.04, 0.28, shade(wood, 0.1));
    if (eats) {
      const n = Math.max(1, Math.min(4, Math.floor(W / 1.9)));
      for (let k = 0; k < n; k += 1) {
        const tu = u0 + (W * (k + 0.5)) / n, tn = -1.2 - (k % 2) * 0.9;
        box(tu, 0.74, tn, 0.8, 0.04, 0.8, shade(wood, 0.3)); box(tu, 0.37, tn, 0.08, 0.72, 0.08, '#3d3a37');
        for (const side of [-1, 1]) { box(tu + side * 0.62, 0.45, tn, 0.4, 0.05, 0.4, '#4a4642'); box(tu + side * 0.8, 0.68, tn, 0.04, 0.5, 0.4, '#4a4642'); }
      }
    } else {
      const n = Math.max(1, Math.min(3, Math.floor(W / 2.6)));
      for (let k = 0; k < n; k += 1) {
        const tu = u0 + (W * (k + 0.5)) / n, tn = -1.5 - (k % 2) * 0.8;
        box(tu, 0.45, tn, 1.3, 0.9, 0.55, shade(wall, 0.12));
        for (let j = 0; j < 4; j += 1) box(tu - 0.45 + j * 0.3, 1.02, tn, 0.2, 0.22, 0.3, FRONT_COLOURS[['R', 'B', 'G', 'O'][(k + j) % 4]][1]);
      }
    }
  }
  return D;
}

/** Draw one composed front (f.body) into `mesher`; lettering and read parts go to the caller's own. */
export function drawBody(THREE, f, plan, kit) {
  const {mesher, col, mat, glassFor, text, pattern} = kit;
  const body = f.body, B = f.band_height_m, top = body.top, family = body.family, read = family === 'read';
  const M = mat.matte, S = mat.satin, X = mat.metal;
  const wallM = pattern(f.material) || M;
  const box = (m, u, v, n, w, h, d, c) => {if (w > 0.001 && h > 0.001) mesher.box(m, u, v, n, w, h, d, c);};

  // The wall between the piers, with a hole at every opening.
  const wall = new THREE.Shape();
  wall.moveTo(f.u0, 0); wall.lineTo(f.u1, 0); wall.lineTo(f.u1, B); wall.lineTo(f.u0, B); wall.closePath();
  for (const o of f.openings) if (o.v < B && o.v + o.h > 0) wall.holes.push(holePath(THREE, o, B));
  if (kit.bandedWall) kit.bandedWall(wall); else mesher.shape(wallM, wall, 0, col.wall, 16);

  // The building's piers, its plinth and its cornice.
  const pierM = read ? M : pattern(f.material) || M;
  for (const p of body.piers) {
    const out = p.strip ? 0.045 : FRONT.pier_out_m, w = p.u1 - p.u0, uc = (p.u0 + p.u1) / 2, capTop = body.cornice.v0;
    box(pierM, uc, capTop / 2, out / 2, w, capTop, out, col.building);
    if (!p.strip) {
      box(M, uc, 0.2, out / 2 + 0.015, w + 0.03, 0.4, out + 0.03, col.trim);
      if (body.cornice.moulded) box(M, uc, capTop - 0.09, out / 2 + 0.015, w + 0.03, 0.18, out + 0.03, col.trim);
    }
  }
  for (const [a, b] of body.base_runs) box(M, (a + b) / 2, FRONT.plinth_m / 2, 0.022, b - a, FRONT.plinth_m, 0.045, col.base);
  const cn = body.cornice, ch = cn.v1 - cn.v0;
  for (const [a, b] of cn.runs) {
    box(M, (a + b) / 2, cn.v0 + ch * 0.65, FRONT.cornice_out_m / 2, b - a, ch * 0.7, FRONT.cornice_out_m, col.trim);
    box(M, (a + b) / 2, cn.v0 + ch * 0.15, FRONT.cornice_out_m * 0.3, b - a, ch * 0.3, FRONT.cornice_out_m * 0.6, shade(col.trim, -0.05));
    if (cn.moulded) box(M, (a + b) / 2, cn.v0 - 0.03, 0.035, b - a, 0.06, 0.07, shade(col.trim, 0.04));
  }

  // The sign band: a board on a framed front, a shallow panel on the others' walls.
  const band = body.signband;
  if (band) for (const [a, b] of band.runs) {
    if (band.board) {
      box(S, (a + b) / 2, (band.v0 + band.v1) / 2, 0.035, b - a, band.v1 - band.v0, 0.07, col.band);
      box(S, (a + b) / 2, band.v1 - 0.025, 0.05, b - a, 0.05, 0.1, shade(col.band, hsl(col.band)[2] > 0.5 ? -0.1 : 0.1));
      box(S, (a + b) / 2, band.v0 + 0.02, 0.045, b - a, 0.04, 0.09, shade(col.band, hsl(col.band)[2] > 0.5 ? -0.1 : 0.1));
    } else if (family === 'glazed') box(M, (a + b) / 2, (band.v0 + band.v1) / 2, 0.015, b - a, band.v1 - band.v0, 0.03, col.band);
  }
  if (f.identity_stripes && band) {
    const main = body.signs.find(s => s.mount === 'band'), stripe = (band.v1 - band.v0) * 0.16;
    if (main) for (let i = 0; i < 3; i += 1) for (const [a, b] of [[band.u0 + 0.06, main.u - 0.12], [main.u + main.w + 0.12, band.u1 - 0.06]])
      if (b > a) box(S, (a + b) / 2, (band.v0 + band.v1) / 2 + (1 - i) * (stripe + 0.025), 0.085, b - a, stripe, 0.03, f.identity_stripes[i]);
  }

  // Under the glass.
  for (const k of body.bulkheads) {
    const w = k.u1 - k.u0, uc = (k.u0 + k.u1) / 2, h = k.v1 - FRONT.plinth_m;
    if (h < 0.06) continue;
    if (k.kind === 'panel') {
      const rail = shade(col.wall, hsl(col.wall)[2] > 0.5 ? -0.07 : 0.07), n = Math.max(1, Math.round(w / 0.95)), each = w / n;
      for (let i = 0; i < n; i += 1) {
        const c = k.u0 + each * (i + 0.5), pw = each - 0.14, ph = h - 0.14, pv = FRONT.plinth_m + h / 2;
        if (pw < 0.15 || ph < 0.12) continue;
        box(S, c, pv + ph / 2, 0.016, pw, 0.04, 0.032, rail); box(S, c, pv - ph / 2, 0.016, pw, 0.04, 0.032, rail);
        box(S, c - pw / 2, pv, 0.016, 0.04, ph, 0.032, rail); box(S, c + pw / 2, pv, 0.016, 0.04, ph, 0.032, rail);
        box(S, c, pv, 0.008, pw - 0.1, ph - 0.1, 0.016, shade(col.wall, hsl(col.wall)[2] > 0.5 ? -0.03 : 0.03));
      }
    } else box(X, uc, k.v1 / 2, 0.03, w + 0.04, k.v1, 0.06, col.frame);
  }
  if (body.course) for (const [a, b] of body.course_runs) {
    const c = body.course, tone = c.tiled ? col.tenant : col.trim;
    box(c.tiled ? pattern('tile') || M : M, (a + b) / 2, (c.v0 + c.v1) / 2, 0.02, b - a, c.v1 - c.v0, 0.04, tone);
    box(M, (a + b) / 2, c.v1 + 0.02, 0.03, b - a, 0.04, 0.06, shade(tone, -0.06));
  }

  // Every opening: glass, a frame with depth, and what its kind has.
  // No shop glass stands on the pavement (the user, 2026-12-12): under a window whose glass comes
  // lower than GLASS_BASE_M a timber base runs to the ground and the glass starts on it; a door's
  // bottom rail is that timber too. (Only as drawn: the plan's openings, and the rooms and the
  // wall cut behind them, are as they were.)
  const wood = TIMBER_TONES[Math.floor(hash01(plan.id, 'timber') * TIMBER_TONES.length)];
  for (const raw of f.openings) {
    if (raw.v >= B) continue; // Upper floors remain in Kerbside's original renderer.
    const lowGlass = raw.component_kind !== 'door' && raw.component_kind !== 'garage' && raw.v < GLASS_BASE_M + 0.1 && raw.v + raw.h > GLASS_BASE_M + 0.4;
    const glassFrom = Math.max(raw.v, GLASS_BASE_M), baseFrom = Math.min(raw.v, 0) - GLASS_BASE_SINK_M;
    const o = lowGlass ? {...raw, v: glassFrom, h: raw.h - (glassFrom - raw.v)} : raw;
    if (lowGlass) box(S, o.u + o.w / 2, (baseFrom + glassFrom) / 2, 0.045, o.w + 0.02, glassFrom - baseFrom, 0.09, wood);
    const u = o.u + o.w / 2, v = o.v + o.h / 2;
    const t = clampTo(o.w * 0.05, 0.035, family === 'framed' ? 0.075 : family === 'glazed' ? 0.05 : 0.065);
    const deep = family === 'framed' ? 0.13 : family === 'glazed' ? 0.09 : 0.14, fm = family === 'glazed' ? X : S;
    const arch = o.shape === 'arched' || o.design?.shape === 'arched';
    const rise = arch ? Math.min(o.h * 0.32, o.w / 2, o.arch_rise_m ?? o.h * 0.25) : 0;
    const frameC = o.frame_colour && /^#[0-9a-f]{6}$/i.test(o.frame_colour) ? o.frame_colour : col.frame;
    if (o.component_kind !== 'door') kit.glass(o, arch);
    box(fm, o.u, v - rise / 2, 0.025, t, o.h - rise + t, deep, frameC); box(fm, o.u + o.w, v - rise / 2, 0.025, t, o.h - rise + t, deep, frameC);
    box(fm, u, o.v, 0.03, o.w, t, deep + 0.02, frameC);
    if (arch) kit.archHead(o, rise, t, frameC); else box(fm, u, o.v + o.h, 0.03, o.w, t, deep + 0.02, frameC);
    if (o.component_kind === 'garage') {
      mesher.quad(X, [o.u, o.v, 0.03], [o.u + o.w, o.v, 0.03], [o.u + o.w, o.v + o.h, 0.03], [o.u, o.v + o.h, 0.03], '#8e938f');
      for (let y = o.v + 0.24; y < o.v + o.h; y += 0.24) box(X, u, y, 0.036, o.w - 0.03, 0.012, 0.012, frameC);
    } else if (o.component_kind === 'door') {
      // Each leaf is drawn as its own: all of it that swings when the door is used (doorLeaves).
      const leaves = o.leaf_count || (o.w > 1.6 ? 2 : 1);
      // Every door has a handle you can see, a glass one too: a pull bar standing off each
      // leaf at hand height on its plate, bright on a dark frame and dark on a pale one.
      const pullC = hsl(frameC)[2] > 0.45 ? '#1e1f20' : '#dfe2e2';
      for (let i = 0; i < leaves; i += 1) {
        const a = o.u + (o.w / leaves) * i, b = a + o.w / leaves, first = i === 0, last = i === leaves - 1;
        const x = leaves === 2 ? u + (i ? 0.13 : -0.13) : u + o.w * 0.5 - Math.min(0.16, o.w * 0.18);
        const drawLeaf = () => {
          // (An arched head's pane is one shape: with the first leaf.)
          if (!arch) kit.glass({...o, u: a, w: b - a}, false); else if (first) kit.glass(o, true);
          if (leaves === 2) box(fm, u + (i ? 1 : -1) * t / 4, v, 0.045, t / 2, o.h, 0.08, frameC);
          box(X, x, o.v + 1.05, 0.17, 0.034, 0.56, 0.034, pullC);
          box(X, x, o.v + 0.84, 0.11, 0.028, 0.028, 0.12, pullC); box(X, x, o.v + 1.26, 0.11, 0.028, 0.028, 0.12, pullC);
          box(X, x, o.v + 1.05, 0.052, 0.085, 0.66, 0.012, pullC);
          // The bottom rail (a kick plate on a framed door), and the rails a framed door has.
          const r0 = a + (first ? t : 0), r1 = b - (last ? t : 0);
          box(fm === X ? S : fm, (r0 + r1) / 2, o.v + 0.1, 0.06, r1 - r0, 0.6, 0.035, f.door_style === 'timber_glazed' ? '#76523b' : wood);
          if (family === 'framed' && !f.door_style) {
            const stile = Math.min(0.11, o.w * 0.1);
            box(S, a + stile / 2 + t / 2, v, 0.05, stile, o.h - t, 0.045, frameC); box(S, b - stile / 2 - t / 2, v, 0.05, stile, o.h - t, 0.045, frameC);
            box(S, (a + b) / 2, o.v + o.h - 0.09, 0.05, b - a - t, 0.14, 0.045, frameC); box(S, (a + b) / 2, o.v + 0.55, 0.05, b - a - t, 0.5, 0.045, frameC);
          }
          if (f.door_style === 'timber_glazed') {
            const timber = '#76523b', m = (a + b) / 2;
            if (first) box(S, a + t / 2, v, 0.065, t * 1.6, o.h, 0.055, timber);
            if (last) box(S, b - t / 2, v, 0.065, t * 1.6, o.h, 0.055, timber);
            box(S, (r0 + r1) / 2, o.v + 0.38, 0.065, r1 - r0, 0.4, 0.055, timber); box(S, m, o.v + o.h - 0.04, 0.065, b - a, 0.08, 0.055, timber);
            box(S, m, o.v + o.h * 0.77, 0.06, b - a, 0.035, 0.045, timber);
          }
          if (f.door_style === 'secure_glazed' && first) box(X, o.u + 0.13, o.v + 1.05, 0.09, 0.05, 0.17, 0.04, col.metal);
        };
        if (kit.leaf) kit.leaf(o, i, leaves, x, drawLeaf); else drawLeaf();
      }
      if (f.door_style === 'secure_glazed') box(X, u, o.v + o.h - 0.18, 0.09, 0.15, 0.07, 0.08, col.metal);
      if (f.portal_colour) {
        box(S, o.u - 0.07, v, 0.075, 0.09, o.h + 0.18, 0.17, f.portal_colour); box(S, o.u + o.w + 0.07, v, 0.075, 0.09, o.h + 0.18, 0.17, f.portal_colour);
        box(S, u, o.v + o.h + 0.085, 0.075, o.w + 0.23, 0.09, 0.17, f.portal_colour);
      }
      if (o.operation === 'automatic_sliding') box(fm, u, o.v + o.h + 0.035, 0.10, o.w + 0.07, 0.11, 0.18, frameC);
    } else {
      // Mullions at even spacing, a transom bar, and on a framed front the small lights over it.
      const max = family === 'framed' ? FRONT.light_framed_m : family === 'glazed' ? FRONT.light_glazed_m : 2.4;
      const lights = read ? (o.w > 2.4 && f.category !== 'diner' ? 2 : 1) : Math.max(1, Math.ceil((o.w - 0.01) / max));
      for (let i = 1; i < lights; i += 1) box(fm, o.u + (o.w * i) / lights, v, 0.035, t * 0.7, o.h, 0.08, frameC);
      if (o.transom_fraction) {
        const bar = o.v + o.h * (1 - o.transom_fraction);
        box(fm, u, bar, 0.04, o.w, t, 0.09, frameC);
        if (family === 'framed') {
          const n = Math.max(2, Math.round(o.w / 0.5));
          for (let i = 1; i < n; i += 1) box(S, o.u + (o.w * i) / n, (bar + o.v + o.h) / 2, 0.03, 0.025, o.v + o.h - bar, 0.05, frameC);
        }
      }
      if (o.privacy_fraction) mesher.quad(M, [o.u + t / 2, o.v, 0.028], [o.u + o.w - t / 2, o.v, 0.028], [o.u + o.w - t / 2, o.v + o.h * o.privacy_fraction, 0.028], [o.u + t / 2, o.v + o.h * o.privacy_fraction, 0.028], '#c8d1cd');
      if (o.role !== 'transom') box(M, u, o.v - 0.03, 0.07, o.w + 0.14, 0.07, 0.20, family === 'glazed' ? frameC : read ? col.base : shade(col.wall, hsl(col.wall)[2] > 0.5 ? -0.1 : 0.1));
      // A head over an opening punched in a wall.
      if (family === 'punched' && o.role !== 'transom' && !arch) box(M, u, o.v + o.h + t / 2 + 0.07, 0.015, o.w + 0.24, 0.14, 0.03, col.trim);
    }
  }
  if (f.barber_pole) kit.barberPole(f.barber_pole, col.frame);

  // A wall's courses where its material has them and it has no picture of them.
  if (wallM === M && ['tile', 'brick', 'painted_wood', 'metal_panel'].includes(f.material) && read) {
    const pitch = f.material === 'tile' ? 0.22 : f.material === 'brick' ? 0.12 : 0.32;
    for (let y = 0.28; y < B - 0.1; y += pitch) for (const [a, b] of solidRuns(f, y)) box(M, (a + b) / 2, y, 0.006, b - a, 0.006, 0.012, col.base);
  }

  // The signs, each where the body put it.
  const sbox = (m, u, v, n, w, h, d, c) => {if (w > 0.001 && h > 0.001) kit.signMesher.box(m, u, v, n, w, h, d, c);};
  for (const sign of body.signs) {
    if (sign.mount === 'valance') continue; // drawn on its awning
    const u = sign.u + sign.w / 2, v = sign.v + sign.h / 2;
    const boxed = ['lightbox', 'neon', 'plaque'].includes(sign.kind) || (sign.kind === 'fascia' && !(band?.board && sign.mount === 'band')) || (sign.asset && kit.hasAsset(sign.asset));
    const ground = sign.mount === 'glass' ? '#39424a' : boxed ? (sign.asset && kit.hasAsset(sign.asset) ? '#f4f1e9' : sign.kind === 'lightbox' ? '#f4f1e9' : sign.kind === 'neon' ? '#1b1c1e' : col.tenant)
      : sign.mount === 'band' && band ? col.band : col.wall;
    const ink = sign.ink || (sign.kind === 'neon' ? col.tenant === '#1f2021' ? '#ff5a7a' : shade(col.tenant, 0.3) : inkOn(ground, sign.kind === 'lightbox' ? col.tenant : sign.mount === 'glass' ? '#f6f1e7' : null));
    if (sign.mount === 'blade') {
      sbox(S, sign.u + sign.w / 2, v, 0.2 + 0.33, 0.05, sign.h + 0.1, 0.66, col.tenant);
      sbox(X, u, v + sign.h * 0.5 + 0.08, 0.3, 0.035, 0.035, 0.62, col.frame);
      text({...sign, ink: sign.ink || inkOn(col.tenant)}, 'blade', u, v, 0.53, 0.6, sign.h);
      continue;
    }
    const base = sign.mount === 'canopy' ? (sign.out_m || 1) - 0.03 : sign.mount === 'glass' ? 0.008 : sign.mount === 'band' && band?.board ? 0.07 : family === 'glazed' && sign.mount === 'band' ? 0.03 : 0.004;
    let front = base;
    if (boxed && sign.mount !== 'glass') {
      const d = sign.kind === 'lightbox' ? 0.14 : 0.05;
      sbox(S, u, v, base + d / 2, sign.w + 0.12, sign.h + 0.1, d, ground);
      if (sign.kind === 'lightbox') {
        const rim = shade(col.frame, 0);
        sbox(X, u, v + sign.h / 2 + 0.05, base + d / 2, sign.w + 0.16, 0.03, d + 0.02, rim); sbox(X, u, v - sign.h / 2 - 0.05, base + d / 2, sign.w + 0.16, 0.03, d + 0.02, rim);
      }
      front = base + d;
    }
    text({...sign, ink}, sign.mount, u, v, front + (sign.kind === 'channel_letters' ? 0.05 : 0.012), sign.w, sign.h);
  }
}

export async function createExteriorRenderer(THREE, assetManifest = {}, assetBase = '', options = {}) {
  const materialCache = new Map(), textures = new Map(), letteringCache = new Map(), missingAssets = [];
  const loader = new THREE.TextureLoader();
  await Promise.all(Object.entries(assetManifest.assets || {}).map(async ([key, row]) => {
    try {
      const url=new URL(row.path,assetBase).href;
      let display=url,blob=null;
      // Some official SVG masters omit intrinsic dimensions. Give their existing
      // viewBox a square display viewport; keep the archived artwork bytes intact.
      if(row.display_size_px){
        const raw=await fetch(url,{cache:'no-store'}).then(r=>r.text());
        const dom=new DOMParser().parseFromString(raw,'image/svg+xml');
        dom.documentElement.setAttribute('width',String(row.display_size_px[0]));
        dom.documentElement.setAttribute('height',String(row.display_size_px[1]));
        blob=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(dom)],{type:'image/svg+xml'}));display=blob;
      }
      const texture = await loader.loadAsync(display);
      if(blob)URL.revokeObjectURL(blob);
      if (row.display_box_px) {
        const [x,y,w,h] = row.display_box_px, W=texture.image.width, H=texture.image.height;
        texture.repeat.set(w/W,h/H);texture.offset.set(x/W,(H-y-h)/H);
        texture.userData.displayAspect=w/h;
      }
      texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4; textures.set(key, texture);
    } catch {missingAssets.push(key);}
  }));
  const material = (color, roughness = 0.78, metalness = 0) => {
    const key = [color, roughness, metalness].join('|');
    if (!materialCache.has(key)) materialCache.set(key, new THREE.MeshStandardMaterial({color, roughness, metalness, side: THREE.DoubleSide}));
    return materialCache.get(key);
  };
  // The body's own three: every solid part is painted on its vertices and drawn with one of these.
  const painted = (roughness, metalness = 0) => new THREE.MeshStandardMaterial({vertexColors: true, roughness, metalness, side: THREE.DoubleSide});
  const mat = {matte: painted(0.84), satin: painted(0.5), metal: painted(0.32, 0.7)};
  // (A plain shopfront is painted render too: bumps, rain and dirt, module 02 WALL_RELIEF.)
  const render = globalThis.__kerbsideWallRelief?.patternFor?.({name: 'stucco'}, 4);
  if (render) mat.matte.userData.wallRelief = render;
  // (A room behind the glass before the real one is there: unlit, in its own indoor tones.)
  const backdropMaterial = new THREE.MeshBasicMaterial({vertexColors: true, side: THREE.DoubleSide});
  materialCache.set('body|backdrop', backdropMaterial);
  for (const [k, m] of Object.entries(mat)) materialCache.set(`body|${k}`, m);
  const pattern = kind => {
    if (!WALL_PATTERNS[kind] || typeof document === 'undefined') return null;
    const key = `pattern|${kind}`;
    if (!materialCache.has(key)) {
      const map = new THREE.CanvasTexture(patternCanvas(kind)); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
      map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(1 / WALL_PATTERNS[kind][0], 1 / WALL_PATTERNS[kind][1]);
      const m = painted(0.86); m.map = map; materialCache.set(key, m);
    }
    return materialCache.get(key);
  };
  const signMaterial = (face, sign) => {
    const key = ['sign',face.name,sign.text,sign.kind,sign.asset,sign.illumination,sign.ink,face.palette.accent,face.economics?.tier].join('|');
    if (materialCache.has(key)) return materialCache.get(key);
    let map = textures.get(sign.asset);
    if (!map) {
      const quiet = ['plaque', 'entry_letters', 'door_vinyl'].includes(sign.kind);
      const serif = !face.brand && ['restaurant', 'books', 'bakery', 'hotel'].includes(face.category);
      const onWall=['painted_letters','entry_letters','door_vinyl','channel_letters'].includes(sign.kind);
      const darkBackground=face.identity_band && new THREE.Color(face.identity_band.colour).getHSL({}).l<.4;
      const ink = sign.ink || (onWall && !darkBackground ? face.palette.accent : face.palette.letter);
      const brandFonts={trader_joes:'"Cooper Black",Georgia,serif',peets:'Georgia,serif',
        walgreens:'"Brush Script MT","Apple Chancery",cursive',philz:'Georgia,serif'};
      const weight = quiet ? 500 : 700, font = brandFonts[face.brand] || (serif ? 'Georgia, serif' : 'Arial, sans-serif');
      const glow = sign.kind === 'neon' ? ink : null;
      // The same lettering on two stores is one picture: a chain's name in the same ink and type.
      const lettering = [sign.text, ink, weight, font, glow].join('|');
      map = letteringCache.get(lettering) || signLettering(THREE, sign.text, ink, weight, font, glow);
      letteringCache.set(lettering, map);
    }
    const m = new THREE.MeshStandardMaterial({map, transparent: true, alphaTest: 0.05,
      roughness: 0.45, side: THREE.DoubleSide, depthWrite: false,
      emissive: sign.illumination === 'none' ? '#000000' : '#ffffff',
      emissiveMap: map, emissiveIntensity: sign.illumination === 'none' ? 0 : 0.32});
    materialCache.set(key, m); return m;
  };
  // Read parts (facade.observed): awning cloth, sign art and motif strips, made once per look.
  const observedMaterial = (key, make) => {
    if (!materialCache.has(key)) materialCache.set(key, make());
    return materialCache.get(key);
  };
  // Which fronts stand beside which: from every plan the page holds, so a front's colour and its
  // piers are the same whichever building happens to be drawn first.
  let street = null;
  const setCollections = collections => {street = streetIndex(collections); return street.size;};
  const compose = plan => {if (plan?.fallback) street?.place(plan); return composePlan(plan, street);};
  const mount = (target, source, origin = {x: 0, y: 0, z: 0}, extra = {}) => {
    if (!source.validation?.passed) return null;
    const plan = compose(source), tag = {surface: 'inferred_storefront', evidence: plan.evidence, canonicalGeometryModified: false};
    const group = new THREE.Group(), mesher = new Mesher(THREE), signMesher = new Mesher(THREE), walls = new Batch(THREE), signs = new Batch(THREE);
    const backMesher = new Mesher(THREE), doors = [];
    group.position.set(origin.x, origin.y, origin.z);
    for (const f of plan.facades) {
      const matrix = faceMatrix(THREE, f), flip = matrix.determinant() < 0;
      mesher.face(matrix); signMesher.face(matrix);
      const col = frontColours(f, plan, extra.wallColour, street), p = {...f.palette, glass: col.glass};
      const at = (u, v, n) => matrix.clone().multiply(new THREE.Matrix4().makeTranslation(u, v, n));
      // Lettering reads left to right from the street on either winding of the canonical ring.
      const facing = where => flip ? where.multiply(new THREE.Matrix4().makeScale(-1, 1, 1)) : where;
      const glassFor = o => {
        const glassKey = 'glass|' + p.glass + '|' + (o.privacy_fraction || 0);
        // Plain see-through glass, never three.js's transmission: one transmissive material in
        // view has the renderer draw every opaque thing a second time each frame, into a buffer
        // to refract (measured in City mode, 2026-11-11: 822 of 1,755 draws a frame).
        if (!materialCache.has(glassKey)) {
          const glass = new THREE.MeshStandardMaterial({
            color: p.glass, transparent: true, opacity: options.glassOpacity ?? 0.42,
            roughness: 0.1, metalness: 0.05, side: THREE.DoubleSide, depthWrite: false,
          });
          // Real glass where the page has it (module 02 realGlass): clear straight on, a mirror at a
          // slant; frosted for privacy by its share.
          globalThis.__kerbsideRealGlass?.(glass, { face: 0.05 + 0.6 * (o.privacy_fraction || 0) });
          materialCache.set(glassKey, glass);
        }
        return materialCache.get(glassKey);
      };
      // A sign's letters on a plane their own shape: the board's texture is mapped so the plane
      // holds exactly the letters, as large as the sign's place allows.
      const lettered = (m, w, h) => {
        const map = m.map, board = map?.userData?.board;
        if (!board) return [new THREE.PlaneGeometry(w, h), w, h];
        const aspect = board.w / board.h, W = Math.min(w, h * aspect), H = W / aspect, g = new THREE.PlaneGeometry(W, H), uv = g.attributes.uv;
        for (let i = 0; i < uv.count; i += 1) uv.setXY(i, (uv.getX(i) - map.offset.x) / map.repeat.x, (uv.getY(i) - map.offset.y) / map.repeat.y);
        return [g, W, H];
      };
      const kit = {mesher, signMesher, col, mat, pattern, hasAsset: key => textures.has(key),
        glass(o, arch) {
          const m = glassFor(o);
          if (arch) walls.add(new THREE.ShapeGeometry(new THREE.Shape(holePath(THREE, o, o.v + o.h).getPoints(24))), m, at(0, 0, 0.005));
          else walls.add(new THREE.PlaneGeometry(o.w, o.h), m, at(o.u + o.w / 2, o.v + o.h / 2, 0.005));
        },
        //: Leaf ``i`` of door ``o``: where it is hung and its handle (in the front's own metres), and the
        //: parts of the merged front that are it -- doorLeaves, for whoever opens it (docs/153).
        leaf(o, i, leaves, x, draw) {
          const w = o.w / leaves, hung = leaves === 2 && i === 1 ? o.u + o.w : o.u, e = matrix.elements, way = hung > o.u ? -1 : 1;
          const leaf = {
            hinge: [e[0] * hung + e[4] * o.v + e[12], e[1] * hung + e[5] * o.v + e[13], e[2] * hung + e[6] * o.v + e[14]],
            along: [e[0] * way, e[2] * way], out: [e[8], e[10]], centre: o.u + o.w / 2, w, width: o.w, h: o.h, r: Math.abs(x - hung), handle_y: 1.05,
            sliding: o.operation === 'automatic_sliding', leaves, parts: []};
          doors.push(leaf);
          walls.leaf = leaf; mesher.leafOf(leaf, draw); walls.leaf = null;
        },
        archHead(o, rise, t, colour) {
          const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(o.u, o.v + o.h - rise, .035),
            new THREE.Vector3(o.u + o.w / 2, o.v + o.h + rise, .035), new THREE.Vector3(o.u + o.w, o.v + o.h - rise, .035));
          walls.add(new THREE.TubeGeometry(curve, 24, t / 2, 6, false), material(colour, 0.48, 0.36), matrix);
        },
        barberPole(b, colour) {
          const u = b.u + b.w / 2, v = b.v + b.h / 2;
          mesher.box(mat.satin, u, v, .09, .08, b.h + .12, .12, colour);
          const pole = new THREE.CylinderGeometry(b.w / 2, b.w / 2, b.h, 24, 24), pos = pole.attributes.position, colours = [];
          for (let i = 0; i < pos.count; i++) {
            const angle = Math.atan2(pos.getZ(i), pos.getX(i)), k = ((angle / (Math.PI * 2) + pos.getY(i) * 2.7) % 1 + 1) % 1;
            const c = new THREE.Color(k < .25 ? '#b62d34' : k < .5 ? '#faf4df' : k < .75 ? '#284e91' : '#faf4df'); colours.push(c.r, c.g, c.b);
          }
          pole.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
          if (!materialCache.has('barber-stripes')) materialCache.set('barber-stripes', new THREE.MeshStandardMaterial({vertexColors: true, roughness: .28}));
          walls.add(pole, materialCache.get('barber-stripes'), at(u, v, .24));
          for (const y of [b.v, b.v + b.h]) mesher.box(mat.satin, u, y, .24, b.w + .04, .055, b.w + .04, colour);
        },
        // A wall photographed in bands of colour keeps them: its own material, banded by height.
        bandedWall: f.observed_bands?.length ? shape => {
          const key = JSON.stringify(['bands', col.wall, f.observed_bands]);
          if (!materialCache.has(key)) {
            const m = material(col.wall, p.roughness).clone();
            const bands = f.observed_bands.filter(b => /^#[0-9a-f]{6}$/i.test(b.colour || ''));
            m.onBeforeCompile = shader => { globalThis.__kerbsideProxyLight?.patch?.(shader);
              shader.vertexShader = 'varying float facadeY;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nfacadeY = position.y;');
              shader.fragmentShader = 'varying float facadeY;\n' + shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + bands.map(b => {
                const c = new THREE.Color(b.colour); return `if(facadeY>=${Number(b.bottom_m).toFixed(6)}&&facadeY<${Number(b.top_m).toFixed(6)}) diffuseColor.rgb=vec3(${c.r},${c.g},${c.b});`;
              }).join('\n'));
            };
            m.customProgramCacheKey = () => key; materialCache.set(key, m);
          }
          walls.add(new THREE.ShapeGeometry(shape, 16), materialCache.get(key), matrix);
        } : null,
        text(sign, where, u, v, n, w, h) {
          if (sign.lines?.length > 1) {
            // A name on two lines: each line its own lettering, one over the other.
            const gap = 0.05, each = (h - gap * (sign.lines.length - 1)) / sign.lines.length;
            sign.lines.forEach((line, i) => kit.text({...sign, lines: null, text: line}, where, u, v + h / 2 - each / 2 - i * (each + gap), n, w, each));
            return;
          }
          const m = signMaterial(f, sign), map = m.map;
          if (where === 'blade') {
            for (const side of [-1, 1]) {
              const [g] = lettered(m, w, h);
              signs.add(g, m, facing(at(u + side * 0.028, v, n).multiply(new THREE.Matrix4().makeRotationY(side * Math.PI / 2))));
            }
            return;
          }
          if (textures.has(sign.asset)) {
            // Preserve the supplied logo's aspect. Asset bytes and artwork stay unchanged.
            const aspect = map.userData.displayAspect || map.image.width / map.image.height;
            if (sign.brand_layout === 'icon_and_wordmark') {
              const iconH = Math.min(h, w / 3), extent = Math.min(w, iconH * 8), start = u - extent / 2, iconW = Math.min(iconH * aspect, extent * .3);
              signs.add(new THREE.PlaneGeometry(iconW, Math.min(iconH, iconW / aspect)), m, facing(at(start + iconW / 2, v, n)));
              const word = signMaterial(f, {...sign, asset: null, brand_layout: null, text: sign.wordmark || 'STARBUCKS'}), gap = Math.min(.18, extent * .08);
              const [g] = lettered(word, extent - iconW - gap, iconH);
              signs.add(g, word, facing(at(start + iconW + gap + (extent - iconW - gap) / 2, v, n)));
              return;
            }
            const W = Math.min(w, h * aspect), H = Math.min(h, W / aspect);
            signs.add(new THREE.PlaneGeometry(W, H), m, facing(at(u, v, n)));
            return;
          }
          if (sign.icon === 'arches' && w > h * 4) {
            // Parametric motif from the reference kit, not archived official logo artwork.
            const extent = Math.min(w, h * 12), start = u - extent / 2;
            for (let i = 0; i < 2; i++) {
              const a = start + i * h * .7, b = a + h * .7;
              const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(a, v - h * .5, n), new THREE.Vector3((a + b) / 2, v + h * 1.5, n), new THREE.Vector3(b, v - h * .5, n));
              signs.add(new THREE.TubeGeometry(curve, 24, h * .045, 8, false), material('#ffc72c', .4), matrix);
            }
            const [g] = lettered(m, extent - h * 1.6, h);
            signs.add(g, m, facing(at(start + h * 1.6 + (extent - h * 1.6) / 2, v, n)));
            return;
          }
          const [g] = lettered(m, w, h);
          signs.add(g, m, facing(at(u, v, n)));
        },
      };
      drawBody(THREE, f, plan, kit);
      if (extra.backdrop !== false) { backMesher.face(matrix); drawBackdrop(f, plan, backMesher, backdropMaterial, col); }
      // Awnings, lamps, read boards and blades, read pilasters and friezes: the reading's own
      // drawing, given the body's list (what was read, and what the body added in its colours).
      const body = f.body;
      const parts = {
        awnings: body.awnings.map(a => a.inferred ? {...a, colour: a.role === 'frame' ? col.frame : col.tenant,
          stripe: a.striped ? (hsl(col.tenant)[2] > 0.6 ? shade(col.tenant, -0.3) : '#ece7dc') : null, text_colour: inkOn(col.tenant), font: 'Arial, sans-serif'} : a),
        extra_signs: body.extra_signs, lights: body.lights.map(l => l.inferred ? {...l, colour: col.frame === col.tenant ? '#222222' : col.frame} : l),
        pilasters: (f.observed?.pilasters || []).map(p => ({...p, v1: Math.min(p.v1 ?? f.band_height_m, Math.max(plan.height_m, f.band_height_m))})), friezes: f.observed?.friezes || [],
      };
      if (Object.values(parts).some(list => list.length)) drawObserved(THREE, {...f, observed: parts, palette: {...f.palette, accent: col.accent}}, matrix, signs, material, observedMaterial);
    }
    mesher.finish(group, tag);
    // The stand-in rooms, as one mesh the page hides when a front's real room is shown.
    const backdrop = new THREE.Group();
    backdrop.name = "store-backdrop";
    backMesher.finish(backdrop, {surface: 'storefront_backdrop', canonicalGeometryModified: false});
    for (const mesh of backdrop.children) mesh.castShadow = mesh.receiveShadow = false;
    group.add(backdrop);
    walls.finish(group, plan.evidence);
    const signGroup = new THREE.Group();
    signGroup.name = "mapped-store-signs";
    signMesher.finish(signGroup, tag);
    signs.finish(signGroup, plan.evidence);
    // Lettering on glass is drawn after the glass it is on.
    for (const mesh of signGroup.children) mesh.renderOrder = 2;
    group.add(signGroup);
    group.userData = {doorLeaves: doors, inferredExterior: plan.id, sources: plan.references, missingAssets: [...missingAssets]};
    target.add(group); return group;
  };
  return {mount, compose, setCollections, fallbackPlan, openFronts, missingAssets, brandTexture: key => textures.get(key), cutWallBands: (g, p, o) => cutExteriorWallBands(THREE, g, p, o),
    dispose() {for (const m of materialCache.values()) {if (m.map && ![...textures.values()].includes(m.map)) m.map.dispose(); m.dispose();} for (const t of textures.values()) t.dispose();}};
}

//: Read sign art is drawn at OBSERVED_PX_PER_M, never more than OBSERVED_MAX_PX across: a board
//: is seen from the pavement, and 300 boards at the lab's 260 px/m would be most of a gigabyte.
export const OBSERVED_PX_PER_M = 96, OBSERVED_MAX_PX = 640;

function canvasFor(w, h) {
  const c = document.createElement('canvas'), long = Math.max(w, h);
  const px = Math.max(32, Math.min(OBSERVED_MAX_PX, Math.round(long * OBSERVED_PX_PER_M)));
  c.width = Math.max(8, Math.round(px * w / long)); c.height = Math.max(8, Math.round(px * h / long));
  return c;
}

function canvasMaterial(THREE, canvas, {opaque = false, glow = 0, repeat = null} = {}) {
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  if (repeat) {map.wrapS = THREE.RepeatWrapping; map.repeat.set(repeat, 1);}
  return new THREE.MeshStandardMaterial({map, transparent: !opaque, alphaTest: opaque ? 0 : 0.05, roughness: 0.6,
    side: THREE.DoubleSide, emissive: glow ? '#ffffff' : '#000000', emissiveMap: glow ? map : null, emissiveIntensity: glow});
}

/** One line of lettering, shrunk to fit (the lab's textPlane). */
function letteringMaterial(THREE, text, {ink = '#f6f1e7', font = 'Georgia, serif', weight = 700, italic = false, w = 2, h = 0.3}) {
  const c = canvasFor(w, h), g = c.getContext('2d'), it = italic ? 'italic ' : '';
  let size = c.height * 0.72; g.font = `${it}${weight} ${size}px ${font}`;
  while (g.measureText(text).width > c.width * 0.94 && size > 5) {size -= 1; g.font = `${it}${weight} ${size}px ${font}`;}
  g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, c.width / 2, c.height / 2);
  return canvasMaterial(THREE, c);
}

/** Where a line of lettering is drawn so that no letter runs off its board: where it was read,
 *  moved along by as much as it stood over an edge. */
export function insideBoard(x, width, board, align = 'center') {
  const before = align === 'center' ? width / 2 : align === 'right' || align === 'end' ? width : 0, edge = Math.min(0.03 * board, Math.max(0, (board - width) / 2));
  return clampTo(x, edge + before, board - edge - (width - before));
}

/** A read sign's face from its layers -- rect, roundrect, circle, ring, halfdisc, text -- as
 *  fractions of its box (the lab's signArt). Vectors drawn here, no artwork copied. */
function signArtMaterial(THREE, s, fallback) {
  const w = s.w || 1, h = s.h || 0.4, c = canvasFor(w, h), g = c.getContext('2d'), W = c.width, H = c.height;
  if (s.bg) {g.fillStyle = s.bg; if (s.radius) {g.beginPath(); g.roundRect(0, 0, W, H, s.radius * H); g.fill();} else g.fillRect(0, 0, W, H);}
  const layers = s.layers || [{type: 'text', text: s.text || fallback, x: 0.5, y: 0.5, size: 0.72, fill: s.ink || '#f6f1e7', font: s.font, weight: s.weight, italic: s.italic}];
  for (const L of layers) {
    g.save(); g.fillStyle = L.fill || '#fff'; g.strokeStyle = L.stroke || 'transparent'; g.lineWidth = (L.line || 0) * H;
    const X = (L.x ?? 0) * W, Y = (L.y ?? 0) * H;
    if (L.type === 'rect') {g.fillRect(X, Y, (L.w ?? 1) * W, (L.h ?? 1) * H); if (L.line) g.strokeRect(X, Y, (L.w ?? 1) * W, (L.h ?? 1) * H);}
    else if (L.type === 'roundrect') {g.beginPath(); g.roundRect(X, Y, (L.w ?? 1) * W, (L.h ?? 1) * H, (L.r ?? 0.2) * H); g.fill(); if (L.line) g.stroke();}
    else if (L.type === 'circle' || L.type === 'ring') {g.beginPath(); g.arc(X, Y, (L.r ?? 0.4) * H, 0, Math.PI * 2); if (L.type === 'ring') g.stroke(); else {g.fill(); if (L.line) g.stroke();}}
    else if (L.type === 'halfdisc') {g.beginPath(); g.arc(X, Y, (L.r ?? 0.4) * H, Math.PI, 0); g.closePath(); g.fill();}
    else if (L.type === 'text' && L.text) {
      let size = (L.size ?? 0.5) * H; const font = L.font || 'Georgia, serif', weight = L.weight || 700, it = L.italic ? 'italic ' : '';
      g.font = `${it}${weight} ${size}px ${font}`;
      if (L.spacing) g.letterSpacing = `${L.spacing * size}px`;
      while (g.measureText(L.text).width > (L.maxw ?? 0.94) * W && size > 5) {size -= 1; g.font = `${it}${weight} ${size}px ${font}`;}
      g.textAlign = L.align || 'center'; g.textBaseline = 'middle';
      if (L.glow) {g.shadowColor = L.glow; g.shadowBlur = size * 0.35;}
      const x = insideBoard(X, g.measureText(L.text).width, W, g.textAlign);
      if (L.line) g.strokeText(L.text, x, Y);
      g.fillText(L.text, x, Y);
    }
    g.restore();
  }
  return canvasMaterial(THREE, c, {opaque: !!s.bg && !s.radius, glow: s.illumination && s.illumination !== 'none' ? 0.35 : 0});
}

function stripeMaterial(THREE, a, b, width) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 4;
  const g = c.getContext('2d'); g.fillStyle = a; g.fillRect(0, 0, 64, 4); g.fillStyle = b; g.fillRect(32, 0, 32, 4);
  return canvasMaterial(THREE, c, {opaque: true, repeat: 1 / (2 * width)});
}

function motifMaterial(THREE, bg, fg, kind, spacing) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 64; const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, 128, 64); g.fillStyle = fg; g.strokeStyle = fg; g.lineWidth = 3;
  if (kind === 'fan') for (let k = 0; k < 7; k++) {const a0 = Math.PI + (k / 7) * Math.PI; g.beginPath(); g.moveTo(64, 52); g.arc(64, 52, 35, a0, a0 + Math.PI / 7 * 0.75); g.closePath(); g.fill();}
  else if (kind === 'dentil') for (let x = 4; x < 128; x += 20) g.fillRect(x, 10, 12, 44);
  else if (kind === 'chevron') {g.beginPath(); for (let x = 0; x <= 128; x += 32) {g.moveTo(x, 50); g.lineTo(x + 16, 14); g.lineTo(x + 32, 50);} g.stroke();}
  return canvasMaterial(THREE, c, {opaque: true, repeat: 1 / spacing});
}

function quad(THREE, pts, uvs) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts.flat(), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs.flat(), 2));
  g.setIndex(pts.length === 4 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2]); g.computeVertexNormals();
  return g;
}

/** Where a sign read on the wall goes when an awning hangs in front of it, or null (it is seen
 *  where it is): the awning over most of its width whose cover or valance hides most of its
 *  height, as drawObserved draws them. On the valance (`on: 'valance'`, {u0, u1, v, h, n}) where
 *  that is blank and tall enough to carry it; else on the slope of a shed or dome (`on: 'slope'`,
 *  {u0, u1, top, front, D}); else null. */
export const SIGN_VALANCE_MIN_M = 0.25;
export function awningFront(awnings, s, band) {
  for (const a of awnings || []) {
    if (a.kind === 'flat_canopy') continue;                  // a slab over the door: nothing hangs
    const over = Math.min(a.u1, s.u + s.w) - Math.max(a.u0, s.u);
    if (!(over > 0.5 * s.w)) continue;
    const D = a.depth_m ?? 0.9, drop = a.drop_m ?? 0.3, val = a.valance_h ?? (a.kind === 'box' ? 0.35 : 0.22);
    const top = Math.min(a.v ?? band - 0.3, band + 0.4), frontY = a.kind === 'box' ? top : top - drop;
    if (D < 0.3) continue;
    const hidden = Math.min(s.v + s.h, top) - Math.max(s.v, frontY - val);
    if (!(hidden > 0.5 * s.h)) continue;
    if (!a.valance_text && val >= SIGN_VALANCE_MIN_M)
      return {on: 'valance', u0: a.u0, u1: a.u1, v: frontY - val, h: val, n: D + (a.kind === 'dome' || a.kind === 'quarter_round' ? 0.005 : 0.002)};
    if (a.kind !== 'box' && drop >= 0.3 && !a.text_on_slope) return {on: 'slope', u0: a.u0, u1: a.u1, top, front: frontY, D};
    return null;
  }
  return null;
}
/** Draw a facade's read parts (smc.exteriors.observed): awnings, boards and blades, lights, and
 *  the shop band's pilasters and friezes -- the kerbfront lab's drawing, on the canonical edge. */
export function drawObserved(THREE, f, matrix, batch, material, cached) {
  const o = f.observed, band = f.band_height_m, flip = matrix.determinant() < 0;
  const at = (u, v, n) => matrix.clone().multiply(new THREE.Matrix4().makeTranslation(u, v, n));
  const add = (g, m, where = matrix) => batch.add(g, m, where);
  const box = (u, v, n, W, H, D, m) => add(new THREE.BoxGeometry(W, H, D), m, at(u, v, n));
  // Lettering reads left to right from the street on either winding of the canonical ring.
  const face = (where) => flip ? where.multiply(new THREE.Matrix4().makeScale(-1, 1, 1)) : where;
  const text = (t, opts) => cached(['obs-text', t, opts.ink, opts.font, opts.italic, opts.w.toFixed(2), opts.h.toFixed(2)].join('|'),
    () => letteringMaterial(THREE, t, opts));
  const cloth = a => a.stripe ? cached(['obs-stripe', a.colour, a.stripe, a.stripe_w ?? 0.3].join('|'), () => stripeMaterial(THREE, a.colour || '#264f43', a.stripe, a.stripe_w ?? 0.3))
    : material(a.colour || f.palette.accent, 0.92);
  for (const a of o.awnings || []) {
    const W = a.u1 - a.u0, uc = (a.u0 + a.u1) / 2, D = a.depth_m ?? 0.9, drop = a.drop_m ?? 0.3;
    const val = a.valance_h ?? (a.kind === 'box' ? 0.35 : 0.22), m = cloth(a);
    const top = Math.min(a.v ?? band - 0.3, band + 0.4);
    let frontY = top - drop;
    if (a.kind === 'dome' || a.kind === 'quarter_round') {
      const N = 10, pos = [], uv = [], idx = [];
      for (let k = 0; k <= N; k++) {
        const th = (k / N) * Math.PI / 2, w = D * Math.sin(th), y = top - drop + drop * Math.cos(th);
        pos.push(a.u0, y, w, a.u1, y, w); uv.push(a.u0, k / N, a.u1, k / N);
        if (k) {const q = 2 * k; idx.push(q - 2, q, q - 1, q - 1, q, q + 1);}
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx); g.computeVertexNormals(); add(g, m);
      for (const u of [a.u0, a.u1]) for (let k = 0; k < N; k++) {
        const t0 = (k / N) * Math.PI / 2, t1 = ((k + 1) / N) * Math.PI / 2;
        add(quad(THREE, [[u, top - drop, 0], [u, top - drop + drop * Math.cos(t0), D * Math.sin(t0)], [u, top - drop + drop * Math.cos(t1), D * Math.sin(t1)]], [[0, 0], [0, 1], [1, 1]]), m);
      }
    } else if (a.kind === 'box' || a.kind === 'flat_canopy') {
      const th = a.kind === 'flat_canopy' ? 0.12 : 0.05;
      box(uc, top - th / 2, D / 2, W, th, D, m); frontY = top;
      if (a.kind === 'flat_canopy') for (const u of [a.u0 + 0.2, a.u1 - 0.2]) {
        const rod = new THREE.CylinderGeometry(0.012, 0.012, Math.hypot(D, 0.9), 6); rod.rotateX(Math.atan2(D, 0.9)); rod.translate(u, top + 0.45, D / 2);
        add(rod, material('#333333', 0.4, 0.8));
      }
    } else {
      add(quad(THREE, [[a.u0, top, 0], [a.u1, top, 0], [a.u1, frontY, D], [a.u0, frontY, D]], [[a.u0, 0], [a.u1, 0], [a.u1, 1], [a.u0, 1]]), m);
      if (a.sides !== false && a.kind !== 'retractable') for (const u of [a.u0, a.u1])
        add(quad(THREE, [[u, top, 0], [u, frontY, D], [u, frontY - val, D], [u, top - val * 0.4, 0]], [[0, 0], [1, 0], [1, 1], [0, 1]]), m);
      if (a.kind === 'retractable') for (const u of [a.u0 + 0.15, a.u1 - 0.15]) {
        const arm = new THREE.CylinderGeometry(0.015, 0.015, Math.hypot(D, drop), 6); arm.rotateX(Math.PI / 2 - Math.atan2(drop, D)); arm.translate(u, top - drop / 2 - 0.05, D / 2);
        add(arm, material('#555555', 0.4, 0.7));
      }
    }
    const dome = a.kind === 'dome' || a.kind === 'quarter_round';
    if (a.kind !== 'flat_canopy') {
      const vg = new THREE.PlaneGeometry(W, val); vg.translate(uc, frontY - val / 2, D + (dome ? 0.005 : 0.002));
      add(vg, a.valance_colour ? material(a.valance_colour, 0.9) : m);
      if (a.valance_text) {
        const tw = Math.min(W * 0.9, a.valance_text.length * val * 0.55), th = val * 0.8;
        add(new THREE.PlaneGeometry(tw, th), text(a.valance_text, {ink: a.text_colour || '#f6f1e7', w: tw, h: th, font: a.font || 'Georgia, serif', italic: !!a.italic}),
          face(at(a.text_u ?? uc, frontY - val / 2, D + 0.012)));
      }
    }
    if (a.text_on_slope) {
      const tw = Math.min(W * 0.8, a.text_on_slope.length * 0.22), th = 0.3, ang = Math.atan2(top - frontY, D);
      const where = face(at(uc, (top + frontY) / 2 + 0.02, D / 2 + 0.02)).multiply(new THREE.Matrix4().makeRotationX(-(Math.PI / 2 - ang)));
      add(new THREE.PlaneGeometry(tw, th), text(a.text_on_slope, {ink: a.text_colour || '#f6f1e7', w: tw, h: th, font: a.font || 'Georgia, serif'}), where);
    }
  }
  for (const s of o.extra_signs || []) {
    const art = cached(['obs-sign', JSON.stringify([s.text, s.bg, s.radius, s.layers, s.ink, s.font, s.illumination, s.w, s.h]), f.name].join('|'),
      () => signArtMaterial(THREE, s, f.name));
    if (s.kind === 'blade') {
      const out = s.offset ?? 0.12, thick = s.thick ?? 0.08;
      box(s.u, s.v + s.h / 2, out + s.w / 2, thick, s.h, s.w, material(s.edge_colour || s.bg || '#222222', 0.6));
      for (const side of [-1, 1]) {
        const where = at(s.u + side * (thick / 2 + 0.003), s.v + s.h / 2, out + s.w / 2).multiply(new THREE.Matrix4().makeRotationY(side * Math.PI / 2));
        add(new THREE.PlaneGeometry(s.w, s.h), art, face(where));
      }
      if (s.bracket !== false) box(s.u, s.v + s.h + 0.06, (s.w + out) / 2, 0.04, 0.04, s.w + out, material('#2b2b2b', 0.5, 0.6));
    } else {
      // A name read on the wall where an awning hangs in front of it is the name on the awning's
      // face: drawn on the wall it was hidden behind the valance (Walgreens on Chestnut Street,
      // its script under a 1.6 m box canopy, 2026-12-12). awningFront.
      const front = s.kind === 'window_vinyl' ? null : awningFront(o.awnings, s, band);
      if (front) {
        const room = front.on === 'valance' ? front.h : Math.hypot(front.D, front.top - front.front);
        const k = Math.min(1, (room * 0.85) / s.h, (front.u1 - front.u0) * 0.95 / s.w), w = s.w * k, h = s.h * k;
        const uc = Math.min(front.u1 - w / 2, Math.max(front.u0 + w / 2, s.u + s.w / 2));
        if (front.on === 'valance') add(new THREE.PlaneGeometry(w, h), art, face(at(uc, front.v + front.h / 2, front.n + 0.012)));
        else {
          // Laid on the slope as text_on_slope is: tilted back to the wall by the cover's angle.
          const ang = Math.atan2(front.top - front.front, front.D);
          add(new THREE.PlaneGeometry(w, h), art, face(at(uc, (front.top + front.front) / 2 + 0.02, front.D / 2 + 0.02)).multiply(new THREE.Matrix4().makeRotationX(-(Math.PI / 2 - ang))));
        }
        continue;
      }
      const depth = s.kind === 'window_vinyl' ? -0.13 : s.kind === 'board' ? 0.06 : 0.04;
      if (s.kind === 'board') box(s.u + s.w / 2, s.v + s.h / 2, 0.025, s.w + 0.06, s.h + 0.06, 0.05, material(s.board || s.bg || '#1f2a26', 0.6));
      add(new THREE.PlaneGeometry(s.w, s.h), art, face(at(s.u + s.w / 2, s.v + s.h / 2, depth + 0.005)));
    }
  }
  for (const l of o.lights || []) {
    if (l.kind === 'gooseneck') {
      const m = material(l.colour || '#222222', 0.4, 0.7), shade = new THREE.CylinderGeometry(0.11, 0.06, 0.12, 12);
      add(shade, m, at(l.u, l.v, 0.35)); box(l.u, l.v + 0.05, 0.17, 0.02, 0.02, 0.35, m);
    } else if (l.kind === 'string') {
      const bulbs = cached('obs-string-light', () => new THREE.MeshStandardMaterial({color: '#ffe8a8', roughness: 0.3, emissive: '#ffd27a', emissiveIntensity: 0.6, side: THREE.DoubleSide}));
      box((l.u0 + l.u1) / 2, l.v, l.w ?? 0.5, l.u1 - l.u0, 0.012, 0.012, bulbs);
    }
  }
  for (const pl of o.pilasters || []) {
    const m = material(pl.colour || '#5e8c7b', 0.6), d = pl.depth ?? 0.14, top = pl.v1 ?? band, v0 = pl.v0 ?? 0;
    for (const uc of pl.u) box(uc, (v0 + top) / 2, d / 2, pl.w ?? 0.3, top - v0, d, m);
  }
  for (const fz of o.friezes || []) {
    const u0 = fz.u0, u1 = fz.u1, d = fz.depth ?? 0.05;
    const m = fz.motif && fz.motif !== 'none'
      ? cached(['obs-motif', fz.colour, fz.motif_colour, fz.motif, fz.spacing].join('|'), () => motifMaterial(THREE, fz.colour || '#2f5a4c', fz.motif_colour || '#d8b45c', fz.motif, fz.spacing || 0.8))
      : material(fz.colour || '#2f5a4c', 0.75);
    const g = new THREE.BoxGeometry(u1 - u0, fz.h, d), uv = g.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setX(k, uv.getX(k) * (u1 - u0));  // the motif repeats in metres
    add(g, m, at((u0 + u1) / 2, fz.v + fz.h / 2, d / 2));
  }
}

function solidIntervals(f, y) {
  let result = [[f.u0, f.u1]];
  for (const o of f.openings) if (y >= o.v - 0.06 && y <= o.v + o.h + 0.06) {
    result = result.flatMap(([a, b]) => [[a, Math.min(b, o.u - 0.08)], [Math.max(a, o.u + o.w + 0.08), b]]).filter(([a, b]) => b > a);
  }
  return result;
}

/** Consumer rejects stale shell bindings before suppressing any original renderer work. */
export function boundExterior(feature, collection) {
  const p = collection?.buildings?.[String(feature.osm_id)];
  if (p?.schema !== 'kerbside.inferred_exterior/1' || !p.validation?.passed || p.canonical_geometry_modified !== false
      || JSON.stringify(p.canonical_points) !== JSON.stringify(feature.points) || p.height_m !== Number(feature.height_m)) return null;
  const origin=p.origin_lon_lat;
  if(!Array.isArray(origin)||origin.length!==2||!origin.every(Number.isFinite))return null;
  const ring=p.footprint?.coordinates?.[0];
  if(!Array.isArray(ring)||ring.length!==feature.points.length)return null;
  const scale=111320*Math.cos(origin[1]*Math.PI/180);
  if(!feature.points.every((q,i)=>Math.hypot((q[0]-origin[0])*scale-ring[i][0],(q[1]-origin[1])*111320-ring[i][1])<1e-5))return null;
  if(!Array.isArray(p.facades)||!p.facades.length)return null;
  for(const f of p.facades){
    const a=ring[f.edge],b=ring[f.edge+1];
    if(!a||!b||JSON.stringify(a)!==JSON.stringify(f.a)||JSON.stringify(b)!==JSON.stringify(f.b))return null;
    const L=Math.hypot(b[0]-a[0],b[1]-a[1]);
    if(![f.u0,f.u1,f.band_height_m,...f.normal].every(Number.isFinite)||f.u0<0||f.u1>L+.001||f.u1<=f.u0||f.band_height_m>p.height_m)return null;
    if(Math.abs(Math.hypot(...f.normal)-1)>.001||Math.abs((b[0]-a[0])*f.normal[0]+(b[1]-a[1])*f.normal[1])>.001)return null;
    for(const r of [...f.openings,...f.signs])if(![r.u,r.w,r.v,r.h].every(Number.isFinite)||r.w<=0||r.h<=0)return null;
  }
  return p;
}
