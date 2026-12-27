// House detail that does not move anything measured (docs/100 part 5).
//
// A house's footprint, its height, where its doors and windows are and its colour all come from
// the city's data and the photographs, and nothing here changes them. What is added sits on or in
// those measured surfaces, by how San Francisco houses are built:
//   * the depth of a wall at each opening: the reveal (the wall's own thickness, returned into
//     the opening), the glass set back in it, a casing round it, a sill with a nose and an apron;
//   * the sashes of a double-hung window, the upper one standing proud of the lower at the meeting
//     rail, and muntins as thin as they are;
//   * a belt course at each floor line of the street front, and a cap on a flat roof's parapet;
//   * what is fixed to a house: downspouts at the front's ends, the gas and electric meters, the
//     crawlspace vents along a raised floor, the house number and a mailbox by the door, a lamp
//     either side of it;
//   * weathering: grime along the foot of the walls and a streak under each sill.
// Every piece is given in the wall's own frame -- u metres along it from its start, v metres up,
// n metres into the wall (negative: out from it, toward the street) -- as a box
// {kind, u, v, n, w, h, d} (centre and size) or a quad, for the page to lay (module 25).
// Pure: no three.js, no clock, no randomness beyond the house's own seed (tests/house_detail.test.mjs).

//: Sizes (m). From the trades' standard sizes: 1x4 casing (19 x 89 mm), a 1-1/2 in sill nose,
//: a double-hung sash's 2 in stiles and its meeting rail, 7/8 in muntins.
export const DETAIL = Object.freeze({
  glass_back_m: 0.062,          // how far in from the face of the wall the glass stands (a flat wall)
  glass_back_bay_m: 0.03,       // in a bay's thinner wall
  casing_w: 0.089, casing_out: 0.019,
  casing_thin_w: 0.04, casing_thin_out: 0.01,   // a stucco or concrete wall's narrow trim
  head_h: 0.12, head_cap_out: 0.04, head_cap_h: 0.03,
  sill_h: 0.04, sill_out: 0.045, sill_horn: 0.05, apron_h: 0.07, apron_out: 0.019,
  stile_w: 0.05, rail_w: 0.05, meeting_h: 0.045, sash_proud: 0.035, sash_d: 0.03,
  muntin_w: 0.022, muntin_d: 0.02,
  belt_h: 0.09, belt_out: 0.035,
  cap_h: 0.07, cap_out: 0.05,
  downspout_r: 0.04, downspout_off: 0.07,
  inside_w: 0.07, inside_out: 0.028, stool_h: 0.03, stool_out: 0.055,   // a window's trim on the room's side
  vent_w: 0.4, vent_h: 0.15, vent_every: 2.4,
  grime_h: 0.3,
});

//: The house's own way with its details, from its seed: no two neighbours trimmed alike. Picked
//: from what San Francisco's houses show -- plain, wide or beaded casings; flat heads, capped,
//: crowned, keystoned or pedimented; a belt course single, doubled, dentilled or none; a parapet
//: with a plain cap, a deep cornice or one on brackets; quoins on some stucco corners; trim white,
//: cream, a dark accent or a shade of the wall; and at the door, one lamp, two, a lantern, a
//: downlight, a gooseneck or none, and a doorbell camera or one under the eave on some.
const PICK = (r, list) => list[Math.min(list.length - 1, Math.floor(r * list.length))];
function weighted(r, table) { let a = 0; const sum = table.reduce((s, [, w]) => s + w, 0); for (const [k, w] of table) { a += w / sum; if (r < a) return k; } return table.at(-1)[0]; }
export function houseStyle(seed = 1, materialName = "stucco") {
  const r = (k) => { const x = Math.sin((seed + 7) * 91.3458 + k * 47.853) * 24634.6345; return x - Math.floor(x); };
  const stucco = materialName === "stucco" || materialName === "concrete";
  return {
    casing: PICK(r(1), ["plain", "wide", "bead"]),
    casingScale: [0.75, 1.3, 1.0][Math.floor(r(1) * 3) % 3],
    head: stucco ? PICK(r(2), ["flat", "drip", "surround", "keystone"]) : PICK(r(2), ["flat", "cap", "crown", "keystone", "pediment"]),
    sillScale: 0.7 + r(3) * 0.65,
    belt: weighted(r(4), [["none", 3], ["single", 3], ["double", 2], ["dentil", 2]]),
    beltScale: 0.7 + r(5) * 0.8,
    cornice: weighted(r(6), [["cap", 3], ["deep", 2], ["brackets", 2]]),
    quoins: stucco && r(7) < 0.28,
    trimTone: weighted(r(8), [["white", 4], ["cream", 2], ["accent", 2], ["tone", 2]]),
    accent: PICK(r(9), ["#2f3a33", "#2c3442", "#3b2f2a", "#3a3d40", "#5a3030"]),
    downspouts: weighted(r(10), [["both", 4], ["start", 2], ["end", 2], ["none", 1]]),
    lamp: weighted(r(11), [["none", 3], ["single", 3], ["pair", 2], ["lantern", 2], ["downlight", 2], ["gooseneck", 1]]),
    camera: weighted(r(12), [["none", 5], ["doorbell", 3], ["eave", 2], ["both", 1]]),
  };
}

//: What an entry is painted inside: its returns, back and ceiling, where you pass in to the door.
//: Mostly whites and beiges (San Francisco's entries are painted to throw the light in), and on
//: some houses the house's own colour, taken up light.
export const ENTRY_WHITES = ["#f4f1ea", "#efe9dd", "#f2eee6", "#e9e2d3", "#ece4d6", "#e4dbc9", "#efe6d2", "#e7ded0", "#f0ece4", "#ddd3c0"];
export const ENTRY_OWN_SHARE = 0.3, ENTRY_LIGHTEST = 0.86, ENTRY_DARKEST = 0.72;
export function entryPaint(seed = 1, wall = 0xd9d3c7) {
  const r = (k) => { const x = Math.sin((seed + 3) * 78.233 + k * 37.719) * 43758.5453; return x - Math.floor(x); };
  const hex = typeof wall === "string" ? parseInt(wall.slice(1), 16) : wall;
  const [red, green, blue] = [hex >> 16 & 255, hex >> 8 & 255, hex & 255].map((v) => v / 255);
  const top = Math.max(red, green, blue), low = Math.min(red, green, blue), span = top - low;
  const white = ENTRY_WHITES[Math.floor(r(1) * ENTRY_WHITES.length)];
  // (A house of no colour of its own takes one of the whites too.)
  if (r(2) >= ENTRY_OWN_SHARE || span < 0.04) return white;
  const hue = (top === red ? ((green - blue) / span + 6) % 6 : top === green ? (blue - red) / span + 2 : (red - green) / span + 4) * 60;
  const light = (top + low) / 2, sat = Math.min(0.42, span / (1 - Math.abs(2 * light - 1)));
  const l = Math.min(ENTRY_LIGHTEST, Math.max(ENTRY_DARKEST, light + 0.18)), c = sat * Math.min(l, 1 - l);
  const part = (n) => { const k = (n + hue / 30) % 12; return Math.round(255 * (l - c * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0"); };
  return `#${part(0)}${part(8)}${part(4)}`;
}

//: The cladding's kind of trim: full casings on wood, painted siding and brick; a narrow return
//: on stucco and concrete; none on glass and metal.
export function trimKind(materialName = "stucco") {
  if (materialName === "glass" || materialName === "metal") return "none";
  if (materialName === "stucco" || materialName === "concrete") return "thin";
  return "full";
}

//: The reveal of an opening: its outline (a window's own [u, v] points, closed) returned into the
//: wall from its face (n = 0) to ``depth``: one quad per side, [[u, v, n] x 4], facing into the
//: opening.
export function revealQuads(outline, depth) {
  const quads = [];
  for (let i = 0; i < outline.length; i += 1) {
    const [u0, v0] = outline[i], [u1, v1] = outline[(i + 1) % outline.length];
    if (Math.hypot(u1 - u0, v1 - v0) < 1e-4) continue;
    quads.push([[u0, v0, 0], [u1, v1, 0], [u1, v1, depth], [u0, v0, depth]]);
  }
  return quads;
}

//: A rectangular opening's outline (counter-clockwise from its bottom left), in the wall's u, v.
export const rectOutline = (o) => [[o.u, o.v], [o.u + o.w, o.v], [o.u + o.w, o.v + o.h], [o.u, o.v + o.h]];

//: The trim round a window ``o`` ({u, v, w, h, design}) in a wall of ``kind`` (trimKind): casing
//: sides and head, a head cap, the sill and its apron. ``arched``: the casing follows the arch in
//: the page; only the sill is given here.
export function windowTrim(o, kind = "full", { arched = false, frameLeft = true, frameRight = true, style = null } = {}) {
  const D = DETAIL, out = [];
  if (kind === "none") return out;
  const k = style?.casingScale ?? 1, head = style?.head ?? (kind === "full" ? "cap" : "flat");
  const cw = (kind === "full" ? D.casing_w : D.casing_thin_w) * k, co = kind === "full" ? D.casing_out : D.casing_thin_out;
  if (!arched) {
    // A stucco surround: one wide flat band all round, the head as wide as the sides.
    const sw = head === "surround" ? Math.max(cw, 0.11) : cw, so = head === "surround" ? 0.014 : co;
    if (frameLeft) out.push({ kind: "casing", u: o.u - sw / 2, v: o.v + o.h / 2 + sw / 2, n: -so / 2, w: sw, h: o.h + sw, d: so });
    if (frameRight) out.push({ kind: "casing", u: o.u + o.w + sw / 2, v: o.v + o.h / 2 + sw / 2, n: -so / 2, w: sw, h: o.h + sw, d: so });
    // A bead: a thin round standing just inside the casing.
    if (style?.casing === "bead" && kind === "full") for (const u of [o.u - 0.012, o.u + o.w + 0.012]) out.push({ kind: "bead", u, v: o.v + o.h / 2, n: -co - 0.006, w: 0.018, h: o.h, d: 0.012 });
    const headW = o.w + (frameLeft ? sw : 0) + (frameRight ? sw : 0), headU = o.u + o.w / 2 + ((frameRight ? sw : 0) - (frameLeft ? sw : 0)) / 2;
    if (kind === "full" && head !== "flat") {
      out.push({ kind: "casing", u: headU, v: o.v + o.h + D.head_h / 2, n: -co / 2, w: headW, h: D.head_h, d: co });
      const capV = o.v + o.h + D.head_h + D.head_cap_h / 2;
      out.push({ kind: "cap", u: headU, v: capV, n: -D.head_cap_out / 2, w: headW + 2 * D.head_cap_out, h: D.head_cap_h, d: D.head_cap_out });
      if (head === "crown") out.push({ kind: "cap", u: headU, v: capV + D.head_cap_h * 0.9, n: -D.head_cap_out * 0.8, w: headW + 4 * D.head_cap_out, h: D.head_cap_h * 0.8, d: D.head_cap_out * 1.6 });
      if (head === "pediment") for (let i = 1; i <= 4; i += 1) {
        const w = (headW + 2 * D.head_cap_out) * (1 - i * 0.21);
        out.push({ kind: "cap", u: headU, v: capV + i * D.head_cap_h * 0.95, n: -D.head_cap_out / 2, w, h: D.head_cap_h, d: D.head_cap_out });
      }
      if (head === "keystone") out.push({ kind: "key", u: headU, v: o.v + o.h + (D.head_h + 0.06) / 2, n: -co - 0.008, w: 0.13, h: D.head_h + 0.06, d: 0.022 });
    } else if (kind === "full") {
      out.push({ kind: "casing", u: headU, v: o.v + o.h + cw / 2, n: -co / 2, w: headW, h: cw, d: co });
    } else {
      out.push({ kind: "casing", u: headU, v: o.v + o.h + sw / 2, n: -so / 2, w: headW, h: sw, d: so });
      if (head === "drip") out.push({ kind: "cap", u: headU, v: o.v + o.h + sw + 0.02, n: -0.02, w: headW + 0.08, h: 0.04, d: 0.04 });
      if (head === "keystone") out.push({ kind: "key", u: headU, v: o.v + o.h + (sw + 0.1) / 2, n: -so - 0.008, w: 0.12, h: sw + 0.1, d: 0.02 });
    }
  }
  // The sill: a nose out past the wall, horns past the casing, and its apron below.
  const ss = style?.sillScale ?? 1;
  const sillW = o.w + 2 * (kind === "full" ? cw : D.casing_thin_w) + 2 * D.sill_horn * (kind === "full" ? 1 : 0.4);
  out.push({ kind: "sill", u: o.u + o.w / 2, v: o.v - D.sill_h * ss / 2, n: -D.sill_out * ss / 2, w: sillW, h: D.sill_h * ss, d: D.sill_out * ss });
  if (kind === "full") out.push({ kind: "apron", u: o.u + o.w / 2, v: o.v - D.sill_h * ss - D.apron_h / 2, n: -D.apron_out / 2, w: o.w + cw, h: D.apron_h, d: D.apron_out });
  return out;
}

//: The same window's trim in the room: a casing up its sides and over its head on the wall's inner
//: face (``depth`` in from the outer one), a stool along the bottom from the glass (``glassBack``)
//: out into the room, and the apron under it. ``arched``: the casing follows the arch in the page.
export function insideTrim(o, depth, glassBack, { arched = false } = {}) {
  const D = DETAIL, out = [], w = D.inside_w, d = D.inside_out, n = depth + d / 2;
  if (!arched) {
    for (const u of [o.u - w / 2, o.u + o.w + w / 2]) out.push({ kind: "inside_casing", u, v: o.v + o.h / 2, n, w, h: o.h, d });
    out.push({ kind: "inside_casing", u: o.u + o.w / 2, v: o.v + o.h + w / 2, n: n + 0.002, w: o.w + 2 * w, h: w, d });
  }
  const back = Math.min(glassBack + 0.004, depth), front = depth + D.stool_out;
  out.push({ kind: "stool", u: o.u + o.w / 2, v: o.v - D.stool_h / 2 + 0.006, n: (depth + front) / 2, w: o.w + 2 * w + 0.05, h: D.stool_h, d: front - depth });
  if (depth - back > 0.006) out.push({ kind: "stool", u: o.u + o.w / 2, v: o.v - D.stool_h / 2 + 0.006, n: (back + depth) / 2, w: o.w, h: D.stool_h, d: depth - back });
  out.push({ kind: "inside_apron", u: o.u + o.w / 2, v: o.v - D.stool_h - 0.03, n, w: o.w + 2 * w, h: 0.06, d: d * 0.7 });
  return out;
}

//: The sashes in a window ``o`` whose glass stands ``glassBack`` in from the face: the frame's
//: stiles and rails round the glass, and, where the reading saw a bar across near the middle, a
//: double-hung window: the meeting rail there, the upper sash's members standing ``sash_proud``
//: further out than the lower's. Other bars are muntins. All just in front of the glass.
//: ``bars``: {vertical: [t...], horizontal: [t... from the top]} as the reading gives them.
export function sashMembers(o, glassBack, bars = {}, { arched = false } = {}) {
  const D = DETAIL, out = [];
  const front = glassBack - D.sash_d / 2 - 0.002;                 // a member's middle, just in front of the glass
  const horizontal = (bars.horizontal || []).map((t) => o.h * (1 - t)).filter((y) => y > 0.1 && y < o.h - 0.1);
  // The meeting rail: the bar nearest the middle, if it is within the middle third.
  let meet = null;
  for (const y of horizontal) if (Math.abs(y - o.h / 2) < o.h / 6 && (meet === null || Math.abs(y - o.h / 2) < Math.abs(meet - o.h / 2))) meet = y;
  const upperN = meet === null ? front : front - D.sash_proud;
  const top = o.v + o.h, mid = meet === null ? null : o.v + meet;
  if (!arched) {
    // Stiles: the lower sash's up to the meeting rail, the upper sash's from it (or one run).
    for (const u of [o.u + D.stile_w / 2, o.u + o.w - D.stile_w / 2]) {
      if (mid === null) out.push({ kind: "stile", u, v: o.v + o.h / 2, n: front, w: D.stile_w, h: o.h, d: D.sash_d });
      else {
        out.push({ kind: "stile", u, v: (o.v + mid) / 2, n: front, w: D.stile_w, h: mid - o.v, d: D.sash_d });
        out.push({ kind: "stile", u, v: (mid + top) / 2, n: upperN, w: D.stile_w, h: top - mid, d: D.sash_d });
      }
    }
    out.push({ kind: "rail", u: o.u + o.w / 2, v: o.v + D.rail_w / 2, n: front, w: o.w, h: D.rail_w * 1.4, d: D.sash_d });
    out.push({ kind: "rail", u: o.u + o.w / 2, v: top - D.rail_w / 2, n: upperN, w: o.w, h: D.rail_w, d: D.sash_d });
  }
  if (mid !== null) {
    out.push({ kind: "meeting", u: o.u + o.w / 2, v: mid - D.meeting_h / 2, n: front, w: o.w, h: D.meeting_h, d: D.sash_d });
    out.push({ kind: "meeting", u: o.u + o.w / 2, v: mid + D.meeting_h / 2, n: upperN, w: o.w, h: D.meeting_h, d: D.sash_d });
  }
  // Muntins: every other bar, thin, on whichever sash it crosses.
  for (const y of horizontal) {
    if (meet !== null && Math.abs(y - meet) < 1e-6) continue;
    const v = o.v + y, n = mid !== null && v > mid ? upperN : front;
    out.push({ kind: "muntin", u: o.u + o.w / 2, v, n, w: o.w, h: D.muntin_w, d: D.muntin_d });
  }
  for (const t of bars.vertical || []) {
    if (!(t > 0.02 && t < 0.98)) continue;
    const u = o.u + o.w * t;
    if (mid === null) out.push({ kind: "muntin", u, v: o.v + o.h / 2, n: front, w: D.muntin_w, h: o.h, d: D.muntin_d });
    else {
      out.push({ kind: "muntin", u, v: (o.v + mid) / 2, n: front, w: D.muntin_w, h: mid - o.v, d: D.muntin_d });
      out.push({ kind: "muntin", u, v: (mid + top) / 2, n: upperN, w: D.muntin_w, h: top - mid, d: D.muntin_d });
    }
  }
  return out;
}

//: The stretches of ``[from, to]`` along a wall of ``length`` left clear by ``cuts`` ({u, w, v, h})
//: at heights ``lo..hi``: what a band at that height may run along.
export function clearSpans(length, cuts, lo, hi, margin = 0.03) {
  const blocked = cuts.filter((c) => c.v < hi && c.v + c.h > lo).map((c) => [c.u - margin, c.u + c.w + margin]).sort((a, b) => a[0] - b[0]);
  const out = []; let at = 0;
  for (const [a, b] of blocked) { if (a > at + 0.05) out.push([at, Math.min(a, length)]); at = Math.max(at, b); }
  if (length > at + 0.05) out.push([at, length]);
  return out.filter(([a, b]) => b - a > 0.05);
}

//: A street front's bands: a belt course at each floor line above the ground floor (``floors``:
//: their heights), and the parapet's cap at the top of a flat-roofed front, each cut round the
//: openings it would cross.
export function frontBands(length, cuts, { floors = [], top = null, flat = true, style = null, bottom = 0 } = {}) {
  const D = DETAIL, out = [], belt = style?.belt ?? "single", bk = style?.beltScale ?? 1;
  const bh = D.belt_h * bk;
  if (belt !== "none") for (const y of floors) for (const [a, b] of clearSpans(length, cuts, y - bh - (belt === "double" ? 0.1 : belt === "dentil" ? 0.08 : 0), y + 0.01)) {
    out.push({ kind: "belt", u: (a + b) / 2, v: y - bh / 2, n: -D.belt_out / 2, w: b - a, h: bh, d: D.belt_out });
    if (belt === "double") out.push({ kind: "belt", u: (a + b) / 2, v: y - bh - 0.07, n: -D.belt_out / 3, w: b - a, h: 0.035, d: D.belt_out * 0.66 });
    // Dentils: a row of small blocks under the band.
    if (belt === "dentil") for (let u = a + 0.09; u < b - 0.06; u += 0.16) out.push({ kind: "dentil", u, v: y - bh - 0.035, n: -0.012, w: 0.065, h: 0.07, d: 0.024 });
  }
  if (flat && top !== null) {
    const cornice = style?.cornice ?? "cap";
    out.push({ kind: "cap", u: length / 2, v: top - D.cap_h / 2, n: -D.cap_out / 2, w: length + 2 * D.cap_out, h: D.cap_h, d: D.cap_out });
    if (cornice === "deep" || cornice === "brackets") {
      // A frieze below the cap, less proud, and a second moulding under it.
      out.push({ kind: "cap", u: length / 2, v: top - D.cap_h - 0.13, n: -0.012, w: length, h: 0.26, d: 0.024 });
      out.push({ kind: "cap", u: length / 2, v: top - D.cap_h - 0.29, n: -0.025, w: length + 0.04, h: 0.05, d: 0.05 });
    }
    if (cornice === "brackets") for (let u = 0.3; u < length - 0.2; u += Math.max(0.7, (length - 0.6) / Math.max(1, Math.round((length - 0.6) / 0.9)))) {
      out.push({ kind: "bracket", u, v: top - D.cap_h - 0.17, n: -0.05, w: 0.09, h: 0.3, d: 0.1 });
    }
  }
  // Quoins: blocks at the front's two ends, long and short in turn, up the wall.
  if (style?.quoins && top !== null) for (const end of [0, 1]) {
    let k = 0;
    for (let v = bottom + 0.35; v + 0.24 < top - 0.3; v += 0.3, k += 1) {
      const w = k % 2 ? 0.22 : 0.36, u = end ? length - w / 2 : w / 2;
      if (!cuts.some((c) => u + w / 2 > c.u - 0.04 && u - w / 2 < c.u + c.w + 0.04 && v + 0.24 > c.v && v < c.v + c.h)) out.push({ kind: "quoin", u, v: v + 0.12, n: -0.009, w, h: 0.24, d: 0.018 });
    }
  }
  return out;
}

//: What is fixed to a house's street front: {downspouts, meters, vents, number, mailbox, lamps}
//: as boxes (a downspout as a box of its round's width). ``front``: {length, bottom, top, doors:
//: [{u, w, v, h}], garages: [{u, w, v, h}], windows: [...], raised (the ground floor's height over the
//: street, m), units (how many homes), number (the street number)}; ``seed`` the house's.
export function frontFixtures(front, seed = 1, style = null) {
  const D = DETAIL, out = [], { length, bottom, top, doors = [], garages = [], windows = [] } = front;
  const S = style || houseStyle(seed);
  const r = (k) => { const x = Math.sin((seed + 1) * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
  const cuts = [...doors, ...garages.map((g) => ({ ...g, v: Math.min(bottom, g.v ?? bottom), h: Math.max(2.3, (g.v ?? bottom) + (g.h ?? 2.3) - Math.min(bottom, g.v ?? bottom)) })), ...windows];
  const free = (u, w, v, h) => !cuts.some((c) => u + w / 2 > c.u - 0.05 && u - w / 2 < c.u + c.w + 0.05 && v + h / 2 > c.v - 0.05 && v - h / 2 < c.v + c.h + 0.05);
  // Downspouts: down each end of the front, from the gutter to the ground, off the wall on brackets.
  const spouts = S.downspouts === "none" ? [] : S.downspouts === "start" ? [0.12] : S.downspouts === "end" ? [length - 0.12] : [0.12, length - 0.12];
  if (length > 2.5 && top - bottom > 2.5) for (const u of spouts) {
    // (Never down a garage's door: that end of the front has none.)
    if (garages.some((g) => u > g.u - 0.05 && u < g.u + g.w + 0.05)) continue;
    out.push({ kind: "downspout", u, v: (bottom + top) / 2 - 0.05, n: -D.downspout_off, w: D.downspout_r * 2, h: top - bottom - 0.1, d: D.downspout_r * 2 });
    out.push({ kind: "downspout", u, v: bottom + 0.08, n: -D.downspout_off - 0.08, w: D.downspout_r * 2, h: 0.08, d: 0.18 });   // the shoe at the foot
  }
  // The door this front is entered by: the number, the mailbox and the lamps go round it.
  const door = doors.slice().sort((a, b) => (b.h - a.h) || (a.u - b.u))[0] || null;
  if (door) {
    // (On the side with wall to hang them on: the other, where a garage is close on that one.)
    const wallAt = (s) => { const u = s > 0 ? door.u + door.w + 0.22 : door.u - 0.22; return u > 0.2 && u < length - 0.2 && free(u, 0.3, door.v + 1.15, 0.38); };
    const first = door.u + door.w + 0.35 < length - 0.3 ? 1 : -1, side = !wallAt(first) && wallAt(-first) ? -first : first, beside = side > 0 ? door.u + door.w + 0.22 : door.u - 0.22;
    const lampV = door.v + Math.min(door.h + 0.25, 2.25), mid = door.u + door.w / 2, overV = door.v + door.h + 0.3;
    // The lamp the house has at its door -- or none.
    const sconce = (u) => { if (u > 0.15 && u < length - 0.15 && free(u, 0.14, lampV, 0.28)) out.push({ kind: "lamp", u, v: lampV, n: -0.06, w: 0.14, h: 0.26, d: 0.12 }); };
    if (S.lamp === "pair") { sconce(door.u - 0.2); sconce(door.u + door.w + 0.2); }
    else if (S.lamp === "single") sconce(side > 0 ? door.u + door.w + 0.2 : door.u - 0.2);
    else if (S.lamp === "lantern" && free(mid, 0.2, overV, 0.4)) {
      out.push({ kind: "lamp_arm", u: mid, v: overV + 0.16, n: -0.13, w: 0.03, h: 0.03, d: 0.26 });
      out.push({ kind: "lantern", u: mid, v: overV - 0.02, n: -0.24, w: 0.17, h: 0.3, d: 0.17 });
    } else if (S.lamp === "downlight" && free(mid, 0.16, overV - 0.1, 0.1)) {
      out.push({ kind: "downlight", u: mid, v: overV - 0.12, n: -0.05, w: 0.16, h: 0.05, d: 0.1 });
    } else if (S.lamp === "gooseneck" && free(mid, 0.3, overV + 0.1, 0.3)) {
      out.push({ kind: "lamp_arm", u: mid, v: overV + 0.2, n: -0.15, w: 0.025, h: 0.025, d: 0.3 });
      out.push({ kind: "shade", u: mid, v: overV + 0.12, n: -0.3, w: 0.26, h: 0.1, d: 0.2 });
    }
    // A doorbell camera on the latch side; a camera under the eave at the front's far end.
    if ((S.camera === "doorbell" || S.camera === "both")) {
      const u = side > 0 ? door.u + door.w + 0.09 : door.u - 0.09;
      if (u > 0.1 && u < length - 0.1 && free(u, 0.07, door.v + 1.25, 0.14)) out.push({ kind: "doorbell_camera", u, v: door.v + 1.25, n: -0.02, w: 0.065, h: 0.135, d: 0.03 });
    }
    if ((S.camera === "eave" || S.camera === "both") && top - bottom > 3) {
      const u = side > 0 ? Math.min(length - 0.35, door.u + door.w + 0.9) : Math.max(0.35, door.u - 0.9), v = Math.min(top - 0.45, door.v + door.h + 0.9);
      if (free(u, 0.2, v, 0.2)) {
        out.push({ kind: "camera_mount", u, v: v + 0.06, n: -0.03, w: 0.1, h: 0.12, d: 0.06 });
        out.push({ kind: "camera", u, v, n: -0.12, w: 0.09, h: 0.08, d: 0.18 });
      }
    }
    if (front.number && free(beside, 0.3, door.v + 1.62, 0.12)) out.push({ kind: "number", u: beside, v: door.v + 1.62, n: -0.012, w: 0.3, h: 0.12, d: 0.012, text: String(front.number) });
    const boxes = Math.max(1, Math.min(4, front.units || 1));
    for (let i = 0; i < boxes; i += 1) {
      const u = beside + side * i * 0.34, v = door.v + 1.15;
      if (u > 0.2 && u < length - 0.2 && free(u, 0.3, v, 0.38)) out.push({ kind: "mailbox", u, v, n: -0.05, w: 0.3, h: 0.38, d: 0.1 });
    }
  }
  // The meters: gas at the foot of the wall, electric above it with its conduit down, beside a
  // garage if there is one, else at the end away from the door.
  const g = garages[0], mu = g ? (g.u > 0.8 ? g.u - 0.45 : g.u + g.w + 0.45) : door ? (door.u > length / 2 ? 0.6 : length - 0.6) : 0.6 + r(1) * 0.5;
  if (mu > 0.25 && mu < length - 0.25) {
    if (free(mu, 0.35, bottom + 0.3, 0.45)) out.push({ kind: "gas_meter", u: mu, v: bottom + 0.28, n: -0.14, w: 0.32, h: 0.42, d: 0.26 });
    if (free(mu, 0.24, bottom + 1.55, 0.34)) {
      out.push({ kind: "electric_meter", u: mu, v: bottom + 1.55, n: -0.07, w: 0.24, h: 0.34, d: 0.13 });
      out.push({ kind: "conduit", u: mu + 0.08, v: bottom + 0.68, n: -0.03, w: 0.03, h: 1.36, d: 0.03 });
    }
  }
  // Vents along the foot of a raised floor: a grille in each clear stretch every ~2.4 m.
  if ((front.raised ?? 0) >= 0.45) {
    const v = bottom + Math.min(front.raised - 0.15, 0.35);
    for (let u = 0.8; u < length - 0.6; u += D.vent_every) if (free(u, D.vent_w, v, D.vent_h)) out.push({ kind: "vent", u, v, n: -0.008, w: D.vent_w, h: D.vent_h, d: 0.016 });
  }
  return out;
}

//: Weathering on a wall: the grime along its foot (quads over each panel's lowest ``grime_h``),
//: and a streak down from each sill (``windows``), a quad each, fading as it goes: [{kind, u, v,
//: w, h}] in the wall's u, v (the page lays them a hair out from the face).
export function weathering(panels, windows, { bottom = 0, seed = 1 } = {}) {
  const D = DETAIL, out = [];
  for (const [u0, v0, u1, v1] of panels) {
    const lo = Math.max(v0, bottom), hi = Math.min(v1, bottom + D.grime_h);
    if (hi - lo > 0.02 && u1 - u0 > 0.05) out.push({ kind: "grime", u: (u0 + u1) / 2, v: (lo + hi) / 2, w: u1 - u0, h: hi - lo });
  }
  let k = 0;
  for (const o of windows) {
    k += 1;
    const len = Math.min(0.9, Math.max(0.25, (o.v - bottom) * 0.35)) * (0.7 + 0.6 * ((Math.sin(seed * 3.1 + k * 7.7) + 1) / 2));
    if (o.v - bottom < 0.4) continue;
    out.push({ kind: "streak", u: o.u + o.w / 2, v: o.v - 0.05 - len / 2, w: Math.min(o.w * 0.8, 1.2), h: len });
  }
  return out;
}

//: The blinds' and curtains' colours, as the far windows' shader has them (module 02 WINDOW_ROOM).
export const DRESS_COLOURS = Object.freeze({ blinds: [0xf1ede4, 0xe4dccb, 0xc7a77f, 0xd9d7d0], curtains: [0xe8e0d0, 0xcfc4b0, 0x8a3b3b, 0x3d4f6b, 0x6b7a5a, 0xd8cfc2, 0x5a4a6b, 0xb8a27a] });
//: What a pick (0 to 1) hangs: blinds (how far ``down`` they are, a share of the window), curtains (how
//: much of the window each side takes) or nothing, and the colour. The far windows' shader works out the
//: same from the same pick, so a house's windows do not change as you come up to it.
export function dressingOf(pick = 0) {
  const fract = (v) => v - Math.floor(v), x = fract(pick * 91.37 + 0.13), y = fract(pick * 517.3 + 0.71), z = fract(pick * 33.7 + 0.29), w = fract(pick * 7.13 + 0.57);
  if (pick < 0.42) {
    const venetian = 0.3 + 0.41 * (pick / 0.42) * 0.999 < 0.54;
    return { kind: "blinds", down: 0.18 + 0.72 * w, colour: DRESS_COLOURS.blinds[Math.floor(fract(venetian ? x * 4.7 : y * 4.3) * 3.99)] };
  }
  if (pick < 0.82) return { kind: "curtains", side: fract(z * 4.9) < 0.14 ? 0.49 : 0.1 + 0.26 * w, colour: DRESS_COLOURS.curtains[Math.floor(fract(x * 7.7) * 7.99)] };
  return null;
}

//: What hangs inside a window, seen from the street and from the room: blinds (a head rail and the
//: slats let down to ``down``), curtains (two panels drawn to the sides) or nothing, by the
//: ``pick`` (0 to 1) its building gives every window of this shape: one design a shape (the page's
//: dressWindows). In the window's own u, v (n is the page's: just inside the glass).
export function windowDressing(o, pick = 0) {
  if (o.h < 0.5 || o.w < 0.35) return null;
  const D = dressingOf(pick), down = D?.down;
  if (D?.kind === "blinds") {
    return { kind: "blinds", colour: D.colour, head: { u: o.u + o.w / 2, v: o.v + o.h - 0.03, w: o.w, h: 0.05 }, slats: { u: o.u + o.w / 2, v: o.v + o.h - down * o.h / 2, w: o.w - 0.02, h: down * o.h } };
  }
  if (D) {
    const pw = Math.max(0.1, o.w * D.side);
    return { kind: "curtains", colour: D.colour, rod: { u: o.u + o.w / 2, v: o.v + o.h + 0.06, w: o.w + 0.2, h: 0.025 },
      panels: [{ u: o.u + pw / 2 - 0.08, v: o.v + o.h / 2 - 0.02, w: pw, h: o.h + 0.12 }, { u: o.u + o.w - pw / 2 + 0.08, v: o.v + o.h / 2 - 0.02, w: pw, h: o.h + 0.12 }] };
  }
  return null;
}
