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
  vent_w: 0.4, vent_h: 0.15, vent_every: 2.4,
  grime_h: 0.3,
});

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
export function windowTrim(o, kind = "full", { arched = false, frameLeft = true, frameRight = true } = {}) {
  const D = DETAIL, out = [];
  if (kind === "none") return out;
  const cw = kind === "full" ? D.casing_w : D.casing_thin_w, co = kind === "full" ? D.casing_out : D.casing_thin_out;
  if (!arched) {
    if (frameLeft) out.push({ kind: "casing", u: o.u - cw / 2, v: o.v + o.h / 2 + cw / 2, n: -co / 2, w: cw, h: o.h + cw, d: co });
    if (frameRight) out.push({ kind: "casing", u: o.u + o.w + cw / 2, v: o.v + o.h / 2 + cw / 2, n: -co / 2, w: cw, h: o.h + cw, d: co });
    const headW = o.w + (frameLeft ? cw : 0) + (frameRight ? cw : 0), headU = o.u + o.w / 2 + ((frameRight ? cw : 0) - (frameLeft ? cw : 0)) / 2;
    if (kind === "full") {
      out.push({ kind: "casing", u: headU, v: o.v + o.h + D.head_h / 2, n: -co / 2, w: headW, h: D.head_h, d: co });
      out.push({ kind: "cap", u: headU, v: o.v + o.h + D.head_h + D.head_cap_h / 2, n: -D.head_cap_out / 2, w: headW + 2 * D.head_cap_out, h: D.head_cap_h, d: D.head_cap_out });
    } else {
      out.push({ kind: "casing", u: headU, v: o.v + o.h + cw / 2, n: -co / 2, w: headW, h: cw, d: co });
    }
  }
  // The sill: a nose out past the wall, horns past the casing, and its apron below.
  const sillW = o.w + 2 * (kind === "full" ? cw : D.casing_thin_w) + 2 * D.sill_horn * (kind === "full" ? 1 : 0.4);
  out.push({ kind: "sill", u: o.u + o.w / 2, v: o.v - D.sill_h / 2, n: -D.sill_out / 2, w: sillW, h: D.sill_h, d: D.sill_out });
  if (kind === "full") out.push({ kind: "apron", u: o.u + o.w / 2, v: o.v - D.sill_h - D.apron_h / 2, n: -D.apron_out / 2, w: o.w + cw, h: D.apron_h, d: D.apron_out });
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
export function frontBands(length, cuts, { floors = [], top = null, flat = true } = {}) {
  const D = DETAIL, out = [];
  for (const y of floors) for (const [a, b] of clearSpans(length, cuts, y - D.belt_h, y + 0.01)) {
    out.push({ kind: "belt", u: (a + b) / 2, v: y - D.belt_h / 2, n: -D.belt_out / 2, w: b - a, h: D.belt_h, d: D.belt_out });
  }
  if (flat && top !== null) out.push({ kind: "cap", u: length / 2, v: top - D.cap_h / 2, n: -D.cap_out / 2, w: length + 2 * D.cap_out, h: D.cap_h, d: D.cap_out });
  return out;
}

//: What is fixed to a house's street front: {downspouts, meters, vents, number, mailbox, lamps}
//: as boxes (a downspout as a box of its round's width). ``front``: {length, bottom, top, doors:
//: [{u, w, v, h}], garages: [{u, w}], windows: [...], raised (the ground floor's height over the
//: street, m), units (how many homes), number (the street number)}; ``seed`` the house's.
export function frontFixtures(front, seed = 1) {
  const D = DETAIL, out = [], { length, bottom, top, doors = [], garages = [], windows = [] } = front;
  const r = (k) => { const x = Math.sin((seed + 1) * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
  const cuts = [...doors, ...garages.map((g) => ({ ...g, v: bottom, h: 2.3 })), ...windows];
  const free = (u, w, v, h) => !cuts.some((c) => u + w / 2 > c.u - 0.05 && u - w / 2 < c.u + c.w + 0.05 && v + h / 2 > c.v - 0.05 && v - h / 2 < c.v + c.h + 0.05);
  // Downspouts: down each end of the front, from the gutter to the ground, off the wall on brackets.
  if (length > 2.5 && top - bottom > 2.5) for (const u of [0.12, length - 0.12]) {
    out.push({ kind: "downspout", u, v: (bottom + top) / 2 - 0.05, n: -D.downspout_off, w: D.downspout_r * 2, h: top - bottom - 0.1, d: D.downspout_r * 2 });
    out.push({ kind: "downspout", u, v: bottom + 0.08, n: -D.downspout_off - 0.08, w: D.downspout_r * 2, h: 0.08, d: 0.18 });   // the shoe at the foot
  }
  // The door this front is entered by: the number, the mailbox and the lamps go round it.
  const door = doors.slice().sort((a, b) => (b.h - a.h) || (a.u - b.u))[0] || null;
  if (door) {
    const side = door.u + door.w + 0.35 < length - 0.3 ? 1 : -1, beside = side > 0 ? door.u + door.w + 0.22 : door.u - 0.22;
    const lampV = door.v + Math.min(door.h + 0.25, 2.25);
    for (const u of [door.u - 0.2, door.u + door.w + 0.2]) if (u > 0.15 && u < length - 0.15 && free(u, 0.14, lampV, 0.28)) out.push({ kind: "lamp", u, v: lampV, n: -0.06, w: 0.14, h: 0.26, d: 0.12 });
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

//: What hangs inside a window, seen from the street and from the room: blinds (a head rail and the
//: slats let down to ``down``), curtains (two panels drawn to the sides) or nothing, by the
//: house's seed and the window's place. In the window's own u, v (n is the page's: just inside
//: the glass).
export function windowDressing(o, seed = 1, index = 0) {
  const x = Math.sin((seed + 3) * 7.13 + index * 3.71) * 43758.5453, r = x - Math.floor(x);
  if (o.h < 0.5 || o.w < 0.35) return null;
  if (r < 0.42) {
    const down = 0.15 + 0.55 * ((r * 7.3) % 1);
    return { kind: "blinds", head: { u: o.u + o.w / 2, v: o.v + o.h - 0.03, w: o.w, h: 0.05 }, slats: { u: o.u + o.w / 2, v: o.v + o.h - down * o.h / 2, w: o.w - 0.02, h: down * o.h } };
  }
  if (r < 0.82) {
    const open = 0.18 + 0.15 * ((r * 11.1) % 1), pw = Math.max(0.12, o.w * open);
    return { kind: "curtains", rod: { u: o.u + o.w / 2, v: o.v + o.h + 0.06, w: o.w + 0.2, h: 0.025 },
      panels: [{ u: o.u + pw / 2 - 0.08, v: o.v + o.h / 2 - 0.02, w: pw, h: o.h + 0.12 }, { u: o.u + o.w - pw / 2 + 0.08, v: o.v + o.h / 2 - 0.02, w: pw, h: o.h + 0.12 }] };
  }
  return null;
}
