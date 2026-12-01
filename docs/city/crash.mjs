// A crash, as it leaves things: what an impact does to a car's body (a scratch, a dent, the front
// pushed in), what it does to someone on foot (knocked down and gone over, folded onto the bonnet
// and carried, thrown), and how the street is cleared afterwards -- an ambulance for the hurt, a
// tow truck for the car, each arriving, working and leaving in its own time (the owner,
// 2026-11-23: "a realistic way to get from injured on road to hospital, for cars to mechanic").
//
// Pure: the numbers and the shapes. Drawing and driving are crash-scene.mjs (the page's), the
// books are world.mjs (harm, bills, repair). tests/city_crash.test.mjs.

//: Speeds are metres a second at the moment of contact (closing speed for two cars).
export const CRASH = {
  // Below ``scratch_ms`` nothing shows; to ``dent_ms`` the paint is scraped; to ``crumple_ms``
  // the panel is dented; over it the end that took it is pushed in, all the way at ``full_ms``.
  scratch_ms: 0.8, dent_ms: 3.5, crumple_ms: 7, full_ms: 20,
  // How far a crumpled end is pushed back at the worst (m, and never more than this share of
  // the car's length), how far along the car the buckling reaches for each metre pushed in,
  // and how deep a dent in a side goes.
  crush_m: 0.95, crush_share: 0.2, reach: 2.2, dent_m: 0.26,
  // Someone on foot, by the speed they are hit at: slowly, knocked down in front of the car,
  // which goes over them before it stops; faster, folded over the bonnet and carried until it
  // has stopped, then off the front; faster still, thrown clear.
  run_over_ms: 4.5, fold_ms: 11,
  // The scene: someone rings (``call_s``); the ambulance and the tow truck come from a few
  // blocks off; a casualty takes ``load_s`` to be put on the stretcher and into the ambulance, a
  // wreck ``hook_s`` to be hooked and lifted. With nobody there to see (you ``leave_m`` off and
  // it out of sight ``unseen_s``) it is cleared at once: the hurt in hospital, the car at the
  // nearest mechanic's, as new.
  // (``down_s``, ``stale_s``: the longest someone lies, and a wreck stands, if nothing comes: real seconds.)
  call_s: 5, ambulance_from_m: [220, 420], tow_from_m: [260, 480], load_s: 13, hook_s: 15, leave_m: 150, unseen_s: 12, down_s: 240, stale_s: 600,
  // The block the crash is on is known shut to drivers who have not turned into it for as long
  // as a wreck stands in it (looked at every ``shut_every_s``): they take another way.
  shut_every_s: 2, shut_for_s: 8,
};

//: Each zone 0 (as new) to 1 (as far in as it goes); ``scratch``: how scraped it is, and
//: ``scrapes``: where (front, rear, left, right).
//: ``glass``: each pane 0 whole, 1 gone -- the windscreen (laminated: cracked, and it holds), the
//: rear, the left and the right (tempered: broken out). ``wide``: how much of an end's width took
//: the blow (1 all of it, a wall; 0.15 a pole), front and rear.
export const newDamage = () => ({ front: 0, rear: 0, left: 0, right: 0, bias: 0, at: 0, scratch: 0, scrapes: [0, 0, 0, 0], glass: [0, 0, 0, 0], wide: [1, 1] });
export const PANES = ["windscreen", "rear", "left", "right"];
const ZONES = ["front", "rear", "left", "right"];
const clamp01 = (x) => Math.max(0, Math.min(1, x));

//: Which part of a car a blow lands on: (lx, lz) is the point of contact in the car's own frame
//: (x to its right, z to its rear, metres from its middle), ``dims`` [width, height, length].
//: {zone: front | rear | left | right, bias (-1 its left .. 1 its right, for an end), at (-1 its
//: front .. 1 its rear, for a side)}.
export function impactZone(lx, lz, dims) {
  const [w, , l] = dims;
  const ex = Math.abs(lx) / (w / 2), ez = Math.abs(lz) / (l / 2);
  if (ez >= ex) return { zone: lz < 0 ? "front" : "rear", bias: Math.max(-1, Math.min(1, lx / (w / 2))), at: 0 };
  return { zone: lx < 0 ? "left" : "right", bias: 0, at: Math.max(-1, Math.min(1, lz / (l / 2))) };
}

//: A car's damage after one more blow of ``speed`` on ``zone``: scraped, dented or pushed in
//: (CRASH), never less than it was. Each zone is 0 (as new) to 1 (as far in as it goes).
export function impactOn(damage, { zone = "front", speed = 0, bias = 0, at = 0, level = null, glass = null, wide = null, scratched = null } = {}) {
  const d = { ...newDamage(), ...(damage || {}) };
  d.scrapes = [...(damage?.scrapes || [0, 0, 0, 0])]; d.glass = [...(damage?.glass || [0, 0, 0, 0])]; d.wide = [...(damage?.wide || [1, 1])];
  const z = Math.max(0, ZONES.indexOf(zone));
  // What the two bodies' meeting worked out (bodies.mjs meet: ``level`` the crush as a share of
  // the most that end gives, ``glass`` the panes that went, ``wide`` the width engaged) is taken
  // as it is; with only a speed (the books' own crashes between the city's cars) the old bands
  // stand in for it.
  let sev;
  if (level !== null && level !== undefined) {
    sev = clamp01(level);
    if (scratched || sev > 0) { d.scrapes[z] = clamp01(d.scrapes[z] + (sev < 0.04 ? 0.3 : 0.45)); d.scratch = Math.max(...d.scrapes); }
    if (sev < 0.01) { markGlass(d, glass); return d; }
  } else {
    if (!(speed >= CRASH.scratch_ms)) return d;
    d.scrapes[z] = clamp01(d.scrapes[z] + (speed < CRASH.dent_ms ? 0.3 : 0.45));
    d.scratch = Math.max(...d.scrapes);
    if (speed < CRASH.dent_ms) return d;
    sev = speed < CRASH.crumple_ms
      ? 0.08 + 0.2 * (speed - CRASH.dent_ms) / (CRASH.crumple_ms - CRASH.dent_ms)
      : 0.3 + 0.7 * clamp01((speed - CRASH.crumple_ms) / (CRASH.full_ms - CRASH.crumple_ms));
    // (By speed alone: a side pushed well in has folded on its pane; a front right in has reached the screen.)
    if (!glass) glass = zone === "front" ? (sev >= 0.8 ? ["windscreen"] : []) : zone === "rear" ? (sev >= 0.45 ? ["rear"] : []) : sev >= 0.25 ? [zone] : [];
  }
  const was = d[zone] || 0;
  // (A second blow on a panel already in adds to it, less than it would to a whole one.)
  d[zone] = clamp01(Math.max(was, sev) + Math.min(was, sev) * 0.35);
  if (zone === "front" || zone === "rear") { if (sev >= was) { d.bias = bias; if (wide !== null && wide !== undefined) d.wide[zone === "front" ? 0 : 1] = Math.max(0.08, Math.min(1, wide)); } }
  else if (sev >= was) d.at = at;
  markGlass(d, glass);
  return d;
}
function markGlass(d, glass) {
  for (const g of glass || []) { const i = PANES.indexOf(typeof g === "string" ? g : g?.pane); if (i >= 0) d.glass[i] = 1; }
}
//: Whether any of a damaged car's glass has gone.
export const glassBroken = (d) => Boolean(d?.glass?.some((x) => x > 0));
//: What a damaged car is, in a word: "new", "scratched", "dented" or "crumpled".
export function damageLevel(damage) {
  if (!damage) return "new";
  const worst = Math.max(damage.front || 0, damage.rear || 0, damage.left || 0, damage.right || 0);
  return worst >= 0.3 ? "crumpled" : worst >= 0.06 ? "dented" : damage.scratch > 0 || glassBroken(damage) || worst > 0 ? "scratched" : "new";
}
//: The damage as one short string (the same damage, the same string): what a body made for it is kept by.
export const damageKey = (d) => (d ? [...["front", "rear", "left", "right", "bias", "at"].map((k) => d[k] || 0), ...(d.scrapes || [0, 0, 0, 0])].map((x) => Math.round(x * 20)).join(".")
  + (glassBroken(d) ? `|g${d.glass.join("")}` : "") + (d.wide && (d.wide[0] < 1 || d.wide[1] < 1) ? `|w${d.wide.map((x) => Math.round(x * 10)).join(".")}` : "") : "");
//: How much of its top speed a car with this damage still makes (a front pushed right in limps).
export const damagePace = (d) => (d ? 1 - 0.55 * clamp01(((d.front || 0) - 0.3) / 0.7) - 0.15 * clamp01(d.rear || 0) : 1);

// A number 0..1 from a place on the body: the same for every corner that sits at it, whichever
// part or triangle the corner belongs to -- so a crumple opens no cracks between them.
function grain(x, y, z, k) {
  let h = (Math.round(x * 40) * 73856093) ^ (Math.round(y * 40) * 19349663) ^ (Math.round(z * 40) * 83492791) ^ (k * 2654435761);
  h = Math.imul(h ^ (h >>> 15), 2246822519); h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
// Smooth lumps a hand across: the buckling of a panel, not its grain.
function lump(x, y, z, k) {
  return 0.5 + 0.5 * Math.sin(x * 9.1 + k * 1.7) * Math.sin(y * 11.3 + k * 2.9) * Math.sin(z * 7.7 + k * 0.6);
}

//: How far one end is pushed in (m) for its zone's damage, by the car's length.
export const crushDepth = (level, dims) => clamp01(level) * Math.min(CRASH.crush_m, CRASH.crush_share * dims[2]);

//: A body's corners (``pos``: x, y, z each, in the car's own frame -- x to its right, y up from
//: the road, z to its rear) as the damage leaves them: an end pushed in is shortened towards the
//: car's middle (more on the side that took it), its bonnet or boot kinked up along the fold and
//: every panel of it buckled; a side is dented in round where it was struck. The same array
//: back when there is nothing to do; else a new one (or ``out``).
export function crumple(pos, dims, damage, out = null) {
  if (!damage || damageLevel(damage) === "new" || (damageLevel(damage) === "scratched" && Math.max(damage.front || 0, damage.rear || 0, damage.left || 0, damage.right || 0) < 0.01)) return pos;
  const [w, h, l] = dims, n = pos.length / 3, to = out || new Float32Array(pos.length);
  const ends = [["front", -1, 0], ["rear", 1, 1]].map(([zone, sign, k]) => ({ sign, depth: crushDepth(damage[zone] || 0, dims), level: damage[zone] || 0, wide: damage.wide?.[k] ?? 1 })).filter((e) => e.depth > 0.005);
  const sides = [["left", -1], ["right", 1]].map(([zone, sign]) => ({ sign, level: damage[zone] || 0 })).filter((s) => s.level > 0.02);
  for (let i = 0; i < n; i += 1) {
    let x = pos[3 * i], y = pos[3 * i + 1], z = pos[3 * i + 2];
    const x0 = x, y0 = y, z0 = z;
    for (const e of ends) {
      // (``t``: 0 where the buckling stops, 1 at the bumper.)
      const reach = Math.min(l * 0.45, e.depth * CRASH.reach + 0.25), t = clamp01((z0 * e.sign - (l / 2 - reach)) / reach);
      if (t <= 0) continue;
      // More on the side the blow came in on.
      const skew = 1 + 0.55 * (damage.bias || 0) * (x0 / (w / 2));
      // A pole or a trunk goes in as a notch its own width (and what it drags in beside it); the
      // rest of the end is pulled back a little round it. A wall takes the whole width.
      const off = (x0 - (damage.bias || 0) * (w / 2) * 0.8) / Math.max(0.12, e.wide * w * 0.5);
      const notch = e.wide >= 0.95 ? 1 : 0.22 + 0.78 * Math.exp(-off * off);
      const push = e.depth * (e.wide >= 0.95 ? Math.max(0.25, skew) : notch) * Math.pow(t, 1.25);
      z -= e.sign * push;
      // The fold: a ridge across the bonnet a third of the way back from the bumper, and the
      // panels each side of it at odds with each other.
      const high = clamp01((y0 / h - 0.25) / 0.3), fold = Math.sin(Math.PI * clamp01(t * 1.15)) * e.depth * 0.34;
      y += fold * high * (0.6 + 0.8 * lump(x0, y0, z0, 1));
      const rough = e.depth * 0.16 * t;
      x += (lump(x0, y0, z0, 2) - 0.5) * rough * 1.4 + (grain(x0, y0, z0, 3) - 0.5) * rough * 0.5;
      y += (grain(x0, y0, z0, 4) - 0.5) * rough * 0.6;
      // (Nothing is pushed under the road.)
      y = Math.max(y, Math.min(y0, 0.02));
    }
    for (const s of sides) {
      const face = clamp01((x0 * s.sign - (w / 2 - 0.45)) / 0.45);
      if (face <= 0) continue;
      const zc = (damage.at || 0) * l * 0.32, r = l * 0.2 + s.level * l * 0.16, away = Math.abs(z0 - zc) / r;
      if (away >= 1) continue;
      const bowl = (1 - away * away) * clamp01(1 - Math.abs(y0 / h - 0.42) / 0.5);
      x -= s.sign * CRASH.dent_m * (0.25 + 0.75 * s.level) * bowl * face * (0.75 + 0.5 * lump(x0, y0, z0, 5));
    }
    to[3 * i] = x; to[3 * i + 1] = y; to[3 * i + 2] = z;
  }
  return to;
}

//: The marks the damage leaves on the paint: for each corner of the body, r, g, b and how much
//: of it shows (0 none .. 1) -- bare, darkened metal where it is pushed in and along the creases,
//: pale scrapes along the flanks and the corners where it has only rubbed. Null when it is as new.
export function scuff(pos, dims, damage) {
  if (!damage || damageLevel(damage) === "new") return null;
  const [w, h, l] = dims, n = pos.length / 3, out = new Float32Array(n * 4);
  let any = false;
  for (let i = 0; i < n; i += 1) {
    const x = pos[3 * i], y = pos[3 * i + 1], z = pos[3 * i + 2];
    let dark = 0;
    for (const [zone, sign] of [["front", -1], ["rear", 1]]) {
      const depth = crushDepth(damage[zone] || 0, dims);
      if (depth <= 0.005) continue;
      const reach = Math.min(l * 0.45, depth * CRASH.reach + 0.25), t = clamp01((z * sign - (l / 2 - reach)) / reach);
      dark = Math.max(dark, t * (0.35 + 0.65 * (damage[zone] || 0)) * (0.45 + 0.55 * lump(x, y, z, 6)));
    }
    for (const [zone, sign] of [["left", -1], ["right", 1]]) {
      const level = damage[zone] || 0;
      if (level <= 0.02) continue;
      const face = clamp01((x * sign - (w / 2 - 0.45)) / 0.45), zc = (damage.at || 0) * l * 0.32, r = l * 0.2 + level * l * 0.16;
      dark = Math.max(dark, face * clamp01(1 - Math.abs(z - zc) / r) * (0.3 + 0.6 * level));
    }
    // Scrapes: long thin marks at bumper height, on the end or the flank that was rubbed.
    const S = damage.scrapes || [0, 0, 0, 0];
    const where = Math.max(S[0] * clamp01((-z - (l / 2 - 0.9)) / 0.9), S[1] * clamp01((z - (l / 2 - 0.9)) / 0.9), S[2] * clamp01((-x - (w / 2 - 0.3)) / 0.3), S[3] * clamp01((x - (w / 2 - 0.3)) / 0.3));
    const band = clamp01(1 - Math.abs(y / h - 0.36) / 0.22), line = grain(0, Math.round(y * 30) / 30, 0, 7) > 0.55 ? 1 : 0.25;
    const pale = where * band * line * (0.4 + 0.6 * lump(x, y, z, 8));
    const a = Math.max(clamp01(dark * 0.8), clamp01(pale * 0.75));
    if (a > 0.02) any = true;
    // (Dark where it is pushed in; the grey of primer where it is only scraped.)
    const tone = dark * 0.8 >= pale * 0.75 ? 0.07 : 0.62;
    out[4 * i] = tone; out[4 * i + 1] = tone; out[4 * i + 2] = tone * 1.04; out[4 * i + 3] = a;
  }
  return any ? out : null;
}

// ---- the glass -----------------------------------------------------------------------------------

//: Which pane each triangle of a car's glass is, from where it is and which way it faces: 0 the
//: windscreen, 1 the rear, 2 the left, 3 the right, 4 none of them (a roof light). ``pos``: the
//: glass part's corners in the car's own frame; ``index``: its triangles (or null: every three).
export function glassPanes(pos, index, dims) {
  const n = index ? index.length / 3 : pos.length / 9, out = new Uint8Array(n);
  for (let t = 0; t < n; t += 1) {
    const a = (index ? index[3 * t] : 3 * t) * 3, b = (index ? index[3 * t + 1] : 3 * t + 1) * 3, c = (index ? index[3 * t + 2] : 3 * t + 2) * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1; nx /= len; ny /= len; nz /= len;
    const cx = (pos[a] + pos[b] + pos[c]) / 3, cz = (pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3;
    if (Math.abs(ny) > 0.93) out[t] = 4;
    else if (Math.abs(nx) > 0.6 && Math.abs(cx) > dims[0] * 0.25) out[t] = cx < 0 ? 2 : 3;
    else out[t] = cz < 0 ? 0 : 1;
  }
  return out;
}
//: A car's glass as the damage leaves it. Tempered panes that went are gone from it (``index``:
//: the triangles kept; null when none went); a cracked windscreen stays and is crazed white
//: (``crazed``: r, g, b and how much shows at each corner, heaviest where it was struck; null when
//: it is whole); ``shards``: points on the panes that went, for the dice that fall from them.
export function glassOf(pos, index, dims, damage) {
  if (!glassBroken(damage)) return { index: null, crazed: null, shards: [] };
  const panes = glassPanes(pos, index, dims), nt = panes.length, G = damage.glass;
  const keep = [], shards = [];
  let went = false;
  for (let t = 0; t < nt; t += 1) {
    const pane = panes[t], i0 = index ? index[3 * t] : 3 * t, i1 = index ? index[3 * t + 1] : 3 * t + 1, i2 = index ? index[3 * t + 2] : 3 * t + 2;
    if (pane >= 1 && pane <= 3 && G[pane]) {
      went = true;
      if (shards.length < 120) shards.push((pos[3 * i0] + pos[3 * i1] + pos[3 * i2]) / 3, (pos[3 * i0 + 1] + pos[3 * i1 + 1] + pos[3 * i2 + 1]) / 3, (pos[3 * i0 + 2] + pos[3 * i1 + 2] + pos[3 * i2 + 2]) / 3);
      continue;
    }
    keep.push(i0, i1, i2);
  }
  let crazed = null;
  if (G[0]) {
    const n = pos.length / 3; crazed = new Float32Array(n * 4);
    const seen = new Uint8Array(n);
    for (let t = 0; t < nt; t += 1) if (panes[t] === 0) for (let k = 0; k < 3; k += 1) seen[index ? index[3 * t + k] : 3 * t + k] = 1;
    const sx = (damage.bias || 0) * dims[0] * 0.3;
    for (let i = 0; i < n; i += 1) {
      if (!seen[i]) continue;
      const x = pos[3 * i], y = pos[3 * i + 1], z = pos[3 * i + 2];
      // (Crazed all over, densest round where it was struck, uneven as the cracks run.)
      const near = Math.exp(-((x - sx) ** 2) / 0.18), web = 0.5 + 0.5 * Math.sin(x * 23 + z * 17) * Math.sin(y * 29 - x * 11);
      crazed[4 * i] = 0.9; crazed[4 * i + 1] = 0.93; crazed[4 * i + 2] = 0.94; crazed[4 * i + 3] = clamp01(0.3 + 0.35 * near + 0.25 * web);
    }
  }
  return { index: went ? (pos.length / 3 > 65535 ? Uint32Array.from(keep) : Uint16Array.from(keep)) : null, crazed, shards };
}

// ---- someone on foot, as a body (pedestrian_kinematics, throw_distance) ------------------------------
//
// What the old three bands by speed left out: where the car's front meets the body. A low bonnet
// takes the legs from under someone and they fold onto it, their head meeting the bonnet or the
// windscreen a wrap-around distance back (about their own height, more the faster), ride it while
// the car brakes, and are thrown off its front. A front as tall as their centre of mass -- a van,
// a bus, or any car against a child -- throws them straight ahead. Caught by a corner they go off
// over the wing. Fast and unbraked, over the roof. How far they land and slide is Searle's
// throw: the projection speed (about 0.8 of the car's in a wrap, nearly all of it thrown ahead)
// against a road's friction on a tumbling body, 0.66.

export const STRUCK = Object.freeze({
  g: 9.81, road_mu: 0.66, brake_g: 0.7,
  //: The share of the car's speed the body leaves it with (wrap, thrown ahead, off a corner, over the roof, knocked).
  share: { wrap: 0.8, forward: 0.97, fender_vault: 0.6, roof_vault: 0.55, run_under: 0.9, knock: 0.5 },
  //: Under this a touch only knocks someone off balance (m/s); under ``wrap_ms`` a low front sits
  //: them on the bonnet and drops them; from ``roof_ms`` unbraked they go over the roof.
  nudge_ms: 1.2, wrap_ms: 4, roof_ms: 15.5, under_ms: 5,
  //: Struck this far out from the middle of the front (share of its half width): off over the wing.
  corner: 0.7,
  //: The wrap-around distance as a share of the height, and what it gains for each km/h.
  wad: 0.92, wad_per_kmh: 0.008, wad_most: 1.35,
  //: The centre of mass and the pelvis as shares of the height; how high the pelvis lies when they are down (m).
  com: 0.55, pelvis: 0.53, lying_m: 0.13,
  //: A head on a windscreen cracks it from this speed (m/s: glazing).
  screen_ms: 5.5,
});
//: The part of each struck clip each phase takes (0..1): onto the car, carried, in the air, sliding, lying.
export const STRUCK_PHASES = Object.freeze({ a: 0.2, b: 0.35, air: 0.65, slide: 0.9 });

//: What a car does to someone it hits. ``speed``: m/s at contact; ``vehicle``: its class's figures
//: (bodies.mjs body("vehicle:...").vehicle: bonnet_edge_m, bonnet_m, kg), or none: taken from
//: ``car`` [width, height, length]; ``person``: { height_m, kg }; ``offset``: where across the
//: front, -1 its left corner .. 1 its right; ``braking``: whether the driver brakes.
//: Returns the plan struckPose plays: { kind, clip, speed, v_proj, thrown_m, wad_m, head_on,
//: cracks_windscreen, lying, side, t: { a, b, air, slide, end }, d: { carried, air, slide } }.
export function struckBy({ speed = 6, vehicle = null, car = [1.84, 1.45, 4.9], person = {}, offset = 0, braking = true, seed = 0 } = {}) {
  const S = STRUCK, H = person.height_m ?? 1.75, mp = person.kg ?? 75, mc = vehicle?.kg ?? 1500;
  const edge = vehicle?.bonnet_edge_m ?? Math.min(1.1, car[1] * 0.52), bonnet = vehicle?.bonnet_m ?? 1.1;
  const hcom = S.com * H, v = Math.max(0, speed);
  let kind;
  if (v < S.nudge_ms) kind = "nudge";
  else if (edge >= hcom) kind = v < S.under_ms ? "run_under" : "forward";
  else if (v < S.wrap_ms) kind = "knock";
  else if (Math.abs(offset) >= S.corner) kind = "fender_vault";
  else if (v >= S.roof_ms && !braking) kind = "roof_vault";
  else kind = "wrap";
  const side = Math.sign(offset) || (seed % 2 ? 1 : -1);
  const share = (S.share[kind] ?? 0.3) * (kind === "forward" || kind === "run_under" ? mc / (mc + mp) : 1);
  const vp = share * v;
  const wad = Math.min(S.wad_most, S.wad + S.wad_per_kmh * v * 3.6) * H;
  const reach = wad - edge;   // how far back from the leading edge the head lands
  const head_on = kind === "wrap" ? (reach < bonnet ? "bonnet" : "windscreen") : kind === "roof_vault" ? "roof" : kind === "fender_vault" ? "wing" : null;
  // The times: onto the car, carried on it while it brakes, in the air, sliding.
  const a = kind === "wrap" || kind === "roof_vault" ? Math.max(0.12, Math.min(0.35, 1.4 * wad / Math.max(v, 3))) : kind === "fender_vault" ? 0.2 : kind === "nudge" ? 0.25 : kind === "knock" ? 0.3 : 0.12;
  const stopS = v / (S.brake_g * S.g);
  const b = kind === "wrap" ? (braking ? Math.min(0.9, 0.5 * stopS) : 0.25) : kind === "roof_vault" ? 0.2 : 0;
  const onCar = a + b;
  const carried = kind === "wrap" || kind === "roof_vault" ? (braking ? v * onCar - 0.5 * S.brake_g * S.g * Math.min(onCar, stopS) ** 2 : v * onCar) : kind === "nudge" ? 0 : vp * a * 0.5;
  const h0 = kind === "wrap" ? edge + 0.25 : kind === "roof_vault" ? car[1] + 0.2 : kind === "fender_vault" ? edge + 0.2 : hcom, up = kind === "roof_vault" ? 0.3 : kind === "wrap" ? 0.14 : 0.05;
  // (Carried on a braking car they leave it at the speed it has come down to, not the speed it struck at.)
  const vl = kind === "nudge" ? 0 : kind === "wrap" && braking ? Math.max(0.3 * v, Math.min(vp, v - S.brake_g * S.g * onCar)) : vp, vy = vl * Math.sin(up), vx = vl * Math.cos(up);
  const drop = Math.max(0, h0 - S.lying_m), air = kind === "nudge" ? 0 : (vy + Math.sqrt(vy * vy + 2 * S.g * drop)) / S.g;
  const vs = vx * 0.85, slide = vs / (S.road_mu * S.g);
  const d = { carried, air: vx * air, slide: (vs * vs) / (2 * S.road_mu * S.g) };
  // (A knock at walking pace: a couple of steps and down, or kept on their feet.)
  if (kind === "nudge") { d.air = 0; d.slide = 0.3; }
  const t = { a, b, air, slide: kind === "nudge" ? 0.4 : slide, end: 0 };
  t.end = t.a + t.b + t.air + t.slide + 0.5;
  return { kind, clip: kind === "wrap" || kind === "roof_vault" || kind === "knock" ? "StruckWrap" : kind === "fender_vault" ? "StruckVault" : "StruckForward",
    speed: v, v_proj: vp, braking, on_car_s: onCar, thrown_m: d.carried + d.air + d.slide, searle_m: (vp * vp * (1 + S.road_mu ** 2)) / (2 * S.road_mu * S.g), wad_m: wad, head_on,
    cracks_windscreen: head_on === "windscreen" && v >= S.screen_ms, dents_bonnet: kind === "wrap" && v >= S.wrap_ms,
    lying: kind === "wrap" || kind === "knock" || kind === "roof_vault" ? "supine" : kind === "fender_vault" ? "side" : "prone", side, under: kind === "run_under",
    stands: kind === "nudge", h0, edge, height_m: H, half_w: car[0] / 2, t, d,
    // Off to the side the blow landed on, and turned about by it (2026-12-01: "reactive to how the
    // car strikes"): struck square in the middle of the front they go straight on; struck off
    // centre, the front pushes them out that side at up to a fifth of a radian of the way (more
    // the further out) and the blow turns the body round as it goes -- harder the faster. Off a
    // corner, over the wing well clear of it (the vault's own clip turns them about).
    lateral_m: kind === "fender_vault" ? side * (0.9 + 0.12 * v) : kind === "roof_vault" ? side * Math.abs(offset) * 0.6 : kind === "nudge" ? 0 : side * (0.25 + Math.abs(offset) * 0.2 * (d.carried + d.air + d.slide)),
    // (The side of them nearer the middle of the front is driven on and the far side lags: struck
    // on the car's right they turn to the right, yaw falling; on its left, to the left.)
    spin: kind === "fender_vault" || kind === "nudge" ? 0 : -side * Math.min(2.2, Math.abs(offset) * (0.5 + 0.07 * v)) };
}

const smooth = (x) => { const k = clamp01(x); return k * k * (3 - 2 * k); };
//: Where the body is ``age`` seconds after the blow: ``along`` (m ahead of where they stood, the
//: way the car was going) and ``across`` (m to the car's right), ``pelvis`` (m: how high the
//: pelvis is over the road) and ``lift`` (that less its standing height: what a figure drawn
//: standing is raised by), ``u`` (0..1: where in the struck clip), ``carried`` (on the car: the
//: page keeps them on its bonnet, ``back_m`` behind its leading edge), ``under``, ``done``.
export function struckPose(plan, age) {
  const S = STRUCK, P = STRUCK_PHASES, t = plan.t, H = plan.height_m, stand = S.pelvis * H;
  const t1 = t.a, t2 = t1 + t.b, t3 = t2 + t.air, t4 = t3 + t.slide;
  let along, pelvis, u, carried = false, back = 0;
  const onCar = plan.kind === "wrap" || plan.kind === "roof_vault";
  // (On the car they go where it goes: on at its speed, slowing as it brakes.)
  const carAt = (x) => (onCar ? (plan.braking ? plan.speed * x - 0.5 * S.brake_g * S.g * Math.min(x, plan.speed / (S.brake_g * S.g)) ** 2 : plan.speed * x) : plan.d.carried * smooth(x / Math.max(t1, 1e-3)));
  if (age < t1) {
    const k = age / t1; u = P.a * k; along = carAt(age); carried = onCar;
    pelvis = plan.stands ? stand : onCar ? stand + (plan.edge + 0.22 - stand) * smooth(k) : stand + (plan.h0 - stand) * smooth(k);
    back = onCar ? 0.25 + (plan.wad_m - plan.edge - S.pelvis * H * 0.75) * smooth(k) * 0.6 : 0;
  } else if (age < t2) {
    const k = (age - t1) / Math.max(t.b, 1e-3); u = P.a + (P.b - P.a) * k; along = carAt(age); carried = true;
    pelvis = plan.edge + 0.22; back = 0.25 + (plan.wad_m - plan.edge - S.pelvis * H * 0.75) * 0.6 * (1 - 0.6 * smooth(k));
  } else if (age < t3) {
    const k = (age - t2) / Math.max(t.air, 1e-3), x = age - t2; u = P.b + (P.air - P.b) * k;
    along = plan.d.carried + plan.d.air * k;
    const h0 = onCar ? plan.edge + 0.22 : plan.h0, vy = (S.lying_m - h0 + 0.5 * S.g * t.air * t.air) / Math.max(t.air, 1e-3);
    pelvis = plan.stands ? stand : Math.max(S.lying_m, h0 + vy * x - 0.5 * S.g * x * x);
  } else if (age < t4) {
    const k = (age - t3) / Math.max(t.slide, 1e-3); u = P.air + (P.slide - P.air) * k;
    along = plan.d.carried + plan.d.air + plan.d.slide * (1 - (1 - k) ** 2);
    pelvis = plan.stands ? stand : S.lying_m;
  } else {
    u = P.slide + (1 - P.slide) * clamp01((age - t4) / 0.5); along = plan.thrown_m; pelvis = plan.stands ? stand : S.lying_m;
  }
  if (plan.stands) u = 0;
  const done = age >= t.end;
  // (Across: on the car no further than its bonnet reaches -- it carries them -- the rest as they
  // fly and slide off it.)
  const lat = plan.lateral_m || 0, keep = onCar ? Math.sign(lat) * Math.min(Math.abs(lat), Math.max(0, (plan.half_w ?? 0.92) - 0.35)) : lat;
  const across = !onCar ? lat * smooth(age / Math.max(t3, 0.2))
    : age < t2 ? keep * smooth(age / Math.max(t2, 0.2)) : keep + (lat - keep) * smooth((age - t2) / Math.max(t4 - t2, 0.2));
  // (``turn``: how far round about the upright the blow has turned them, rad, + to the left.)
  const turn = (plan.spin || 0) * smooth(age / Math.max(t4, 0.3));
  return { along, across, pelvis, lift: pelvis - stand, u, carried, back_m: back, under: plan.under && age > t1, done, lying: plan.lying, clip: plan.clip, turn };
}

// The struck clips: how the trunk turns and what the limbs do through one, by ``u`` (0..1, the
// phases of STRUCK_PHASES). The trunk's turns are set at the phase's ends; the limbs are not
// set: each is a damped pendulum hung on the trunk, thrown by the trunk's own turning and
// pulled toward where that phase leaves it lying -- so an arm is flung back as the body is
// taken forward, overshoots, and comes to rest late, as a limb does. Angles in radians:
// pitch + forward (face down at +pi/2), roll + onto the right side, yaw + to the left.
const D2R = Math.PI / 180;
const CLIP_KEYS = {
  //                u,   pitch, roll, yaw
  StruckWrap: [[0, 0, 0, 0], [0.07, -22, 4, 0], [0.2, -96, 8, 6], [0.35, -100, 10, 8], [0.5, -62, -12, 20], [0.65, -88, 6, 30], [0.9, -90, 0, 34], [1, -90, 0, 34]],
  StruckForward: [[0, 0, 0, 0], [0.08, -12, 0, 0], [0.2, 22, 4, 0], [0.35, 38, 6, -4], [0.5, 66, -6, -8], [0.65, 88, 4, -12], [0.9, 90, 0, -14], [1, 90, 0, -14]],
  StruckVault: [[0, 0, 0, 0], [0.08, -10, 14, 20], [0.2, -24, 38, 70], [0.35, -30, 60, 120], [0.5, -20, 100, 190], [0.65, -6, 90, 230], [0.9, 0, 90, 240], [1, 0, 90, 240]],
};
//: Where each limb comes to lie, by phase end (same u's as STRUCK_PHASES plus the last): [arm
//: swing (+ forward), arm out, elbow, leg swing (+ forward: the hip bent), leg out, knee], left then right.
const LIMB_REST = {
  StruckWrap: { 0: [0, 6, 8, 0, 3, 2, 0, 6, 8, 0, 3, 2], 0.2: [120, 55, 25, 70, 14, 30, 95, 70, 40, 52, 20, 55], 0.35: [140, 60, 35, 40, 18, 40, 110, 75, 20, 62, 22, 25], 0.65: [60, 70, 50, 30, 20, 70, 150, 40, 30, 12, 16, 35], 0.9: [150, 62, 55, 8, 14, 12, 40, 55, 75, 26, 24, 62], 1: [150, 62, 55, 8, 14, 12, 40, 55, 75, 26, 24, 62] },
  StruckForward: { 0: [0, 6, 8, 0, 3, 2, 0, 6, 8, 0, 3, 2], 0.2: [-50, 30, 20, -30, 8, 35, -70, 40, 30, -22, 10, 50], 0.35: [40, 45, 40, -20, 10, 45, 10, 55, 30, -34, 12, 30], 0.65: [130, 40, 50, 10, 12, 30, 150, 30, 35, -6, 16, 55], 0.9: [160, 34, 60, 4, 12, 10, 100, 60, 85, -4, 20, 42], 1: [160, 34, 60, 4, 12, 10, 100, 60, 85, -4, 20, 42] },
  StruckVault: { 0: [0, 6, 8, 0, 3, 2, 0, 6, 8, 0, 3, 2], 0.2: [70, 80, 20, 40, 30, 30, -30, 60, 40, -20, 12, 45], 0.35: [100, 85, 30, 60, 34, 50, 40, 70, 30, 20, 20, 30], 0.65: [60, 50, 60, 40, 18, 70, 110, 60, 40, 10, 12, 30], 0.9: [70, 30, 80, 46, 8, 78, 120, 40, 50, 14, 6, 34], 1: [70, 30, 80, 46, 8, 78, 120, 40, 50, 14, 6, 34] },
};
const LIMBS = ["armL_swing", "armL_out", "armL_elbow", "legL_swing", "legL_out", "legL_knee", "armR_swing", "armR_out", "armR_elbow", "legR_swing", "legR_out", "legR_knee"];
const LIMB_RANGE = { swing: [-70, 175], out: [0, 100], elbow: [0, 140], knee: [0, 140], leg_swing: [-40, 115], leg_out: [0, 50] };
function keyed(keys, u, col) {
  for (let i = 1; i < keys.length; i += 1) if (u <= keys[i][0]) { const k = smooth((u - keys[i - 1][0]) / Math.max(1e-6, keys[i][0] - keys[i - 1][0])); return keys[i - 1][col] + (keys[i][col] - keys[i - 1][col]) * k; }
  return keys[keys.length - 1][col];
}
function restAt(rest, u, i) {
  const us = Object.keys(rest).map(Number).sort((a, b) => a - b);
  for (let k = 1; k < us.length; k += 1) if (u <= us[k]) { const w = smooth((u - us[k - 1]) / (us[k] - us[k - 1])); return rest[us[k - 1]][i] + (rest[us[k]][i] - rest[us[k - 1]][i]) * w; }
  return rest[us[us.length - 1]][i];
}
//: The clips as sampled frames: { frames, duration (s, at its nominal pace), at(u) -> { pitch,
//: roll, yaw, neck, spine, armL_swing, ... legR_knee } }. Made once.
export const STRUCK_CLIPS = Object.freeze(Object.fromEntries(Object.keys(CLIP_KEYS).map((name) => {
  const N = 32, duration = 2.6, dt = duration / (N * 6), keys = CLIP_KEYS[name], rest = LIMB_REST[name];
  const frames = [], q = LIMBS.map((_, i) => rest[0][i] * D2R), w = LIMBS.map(() => 0);
  let neck = 0, neckW = 0, lastPitch = 0, lastRate = 0;
  for (let s = 0; s <= N * 6; s += 1) {
    const u = s / (N * 6), pitch = keyed(keys, u, 1) * D2R, roll = keyed(keys, u, 2) * D2R, yaw = keyed(keys, u, 3) * D2R;
    const rate = (pitch - lastPitch) / dt, acc = (rate - lastRate) / dt; lastPitch = pitch; lastRate = rate;
    // Each limb: pulled toward where the phase leaves it (loosely: 2.2 Hz, half damped) and
    // thrown the other way by the trunk's own turning (what makes it trail and whip).
    for (let i = 0; i < LIMBS.length; i += 1) {
      const kind = LIMBS[i].includes("leg") ? (LIMBS[i].endsWith("swing") ? "leg_swing" : LIMBS[i].endsWith("out") ? "leg_out" : "knee") : LIMBS[i].split("_")[1];
      const om = 2 * Math.PI * (kind === "knee" || kind === "elbow" ? 3 : 2.2), zeta = 0.45;
      const drive = LIMBS[i].endsWith("swing") ? -3 * acc * (i % 6 < 3 ? 1 : 0.8) : 0;
      w[i] += (om * om * (restAt(rest, u, i) * D2R - q[i]) - 2 * zeta * om * w[i] + drive) * dt;
      q[i] += w[i] * dt;
      const [lo, hi] = LIMB_RANGE[kind];
      if (q[i] < lo * D2R) { q[i] = lo * D2R; w[i] = Math.max(0, w[i]) * 0.3; } else if (q[i] > hi * D2R) { q[i] = hi * D2R; w[i] = Math.min(0, w[i]) * 0.3; }
    }
    // The head on its neck trails the trunk the same way, within what a neck allows.
    neckW += ((2 * Math.PI * 2.5) ** 2 * (0 - neck) - 2 * 0.5 * 2 * Math.PI * 2.5 * neckW - 8 * acc) * dt; neck += neckW * dt;
    neck = Math.max(-0.9, Math.min(0.8, neck));
    if (s % 6 === 0) frames.push({ pitch, roll, yaw, neck, spine: -0.25 * neck, ...Object.fromEntries(LIMBS.map((l, i) => [l, q[i]])) });
  }
  const at = (u) => { const x = clamp01(u) * N, i = Math.min(N - 1, Math.floor(x)), k = x - i, a = frames[i], b = frames[i + 1], out = {}; for (const key of Object.keys(a)) out[key] = a[key] + (b[key] - a[key]) * k; return out; };
  return [name, Object.freeze({ frames: N + 1, duration, at })];
})));

//: What a car does to someone it hits at ``speed`` (the old three words, kept for what still asks
//: by speed alone): "run_over", "fold" or "thrown".
export const personImpact = (speed) => (speed < CRASH.run_over_ms ? "run_over" : speed < CRASH.fold_ms ? "fold" : "thrown");

//: Where the body is ``age`` seconds after the blow, for the page to draw: ``along`` (m ahead of
//: where they stood, the way the car was going), ``lift`` (m off the road), ``fall`` (0 upright ..
//: 1 flat), ``carried`` (on the car: the page keeps them at its front as it stops) and ``done``.
//: ``car``: its [width, height, length]; ``stop``: how far the car went on before it stood (m).
export function personPose(kind, age, { speed = 6, car = [1.84, 1.45, 4.9], stop = 6 } = {}) {
  const bonnet = Math.min(1.05, car[1] * 0.58);
  if (kind === "run_over") {
    // Knocked off their feet in front of the bumper in a third of a second, and the car goes
    // over where they lie (it stops a length on: the page draws it there).
    const k = clamp01(age / 0.35);
    return { along: 0.5 * k, lift: Math.sin(k * Math.PI) * 0.12, fall: k, carried: false, under: true, done: age > 0.35 };
  }
  if (kind === "fold") {
    // Legs taken from under them: folded onto the bonnet (bent double over its edge) by 0.25 s,
    // carried there while the car brakes, and off its front onto the road when it stands.
    const braking = Math.max(0.6, Math.min(2.6, (2 * stop) / Math.max(1, speed)));
    if (age < 0.25) { const k = age / 0.25; return { along: 0, lift: bonnet * k, fall: 0.45 * k, carried: true, under: false, done: false }; }
    if (age < 0.25 + braking) return { along: 0, lift: bonnet, fall: 0.45 + 0.2 * Math.sin((age - 0.25) * 5), carried: true, under: false, done: false };
    const k = clamp01((age - 0.25 - braking) / 0.6);
    return { along: 1.4 * k, lift: bonnet * (1 - k * k), fall: 0.6 + 0.4 * k, carried: false, slid: true, under: false, done: k >= 1 };
  }
  // Thrown: up and on ahead, and down on the road.
  const far = Math.min(14, 1.5 + speed * 0.75), k = clamp01(age / Math.max(0.7, far / Math.max(4, speed * 0.8)));
  return { along: far * Math.sin(k * Math.PI / 2), lift: Math.sin(k * Math.PI) * Math.min(1.9, speed * 0.13), fall: clamp01(k * 1.6), carried: false, under: false, done: k >= 1 };
}

// ---- clearing it up ----------------------------------------------------------------------------

//: A response vehicle's part in a scene at ``t`` seconds after it pulled up, with ``n`` to deal
//: with (casualties for the ambulance, wrecks for the tow truck: one at a time for a truck) and
//: ``each`` seconds for each: { i (which one), k (0..1 through it), phase, done }.
//: An ambulance's ``k``: the crew out to the casualty with the stretcher (0-0.3), down and the
//: casualty lifted on (0.3-0.55), back to the doors (0.55-0.85), in (0.85-1). A tow truck's: the
//: boom lowered and the cable run out (0-0.3), hooked (0.3-0.4), the car's end lifted and drawn
//: up to the truck (0.4-1).
export function workAt(t, n, each) {
  if (!(n > 0)) return { i: 0, k: 1, phase: "done", done: true };
  const i = Math.floor(Math.max(0, t) / each);
  if (i >= n) return { i: n - 1, k: 1, phase: "done", done: true };
  return { i, k: clamp01((t - i * each) / each), phase: "working", done: false };
}
//: The stretcher party at ``k`` of a casualty's loading (workAt): how far along the way from the
//: ambulance's doors to the casualty they are (``reach`` 0..1), whether the casualty is on the
//: stretcher (``carried``), how high it is (``lift`` m) and whether they are inside (``in``).
export function stretcherAt(k) {
  if (k < 0.3) return { reach: k / 0.3, carried: false, lift: 0.75, in: false };
  if (k < 0.55) { const u = (k - 0.3) / 0.25; return { reach: 1, carried: u > 0.5, lift: 0.75 - 0.6 * Math.sin(u * Math.PI), in: false }; }
  if (k < 0.85) return { reach: 1 - (k - 0.55) / 0.3, carried: true, lift: 0.75, in: false };
  // (In at the back: raised to the floor's height and run in on its wheels, the legs folding
  // under it as it goes -- ``slide`` 0 at the doors, 1 all the way in.)
  const u = clamp01((k - 0.85) / 0.1);
  return { reach: 0, carried: true, lift: 0.75 + 0.25 * clamp01((k - 0.85) / 0.04), slide: u * u * (3 - 2 * u), in: k > 0.95 };
}
//: The tow at ``k`` of a wreck's hooking (workAt): the boom's drop (``boom`` 0 stowed .. 1 down),
//: the cable out to the car (``cable`` 0..1), whether it is hooked, and how far the car's near
//: end is lifted (``lift`` 0..1) and drawn up to the truck (``draw`` 0..1).
export function towAt(k) {
  if (k < 0.3) return { boom: k / 0.3, cable: k / 0.3, hooked: false, lift: 0, draw: 0 };
  if (k < 0.4) return { boom: 1, cable: 1, hooked: true, lift: 0, draw: 0 };
  const u = (k - 0.4) / 0.6, e = u * u * (3 - 2 * u);
  return { boom: 1 - 0.6 * e, cable: 1 - 0.75 * e, hooked: true, lift: e, draw: e };
}
//: Whether a scene nobody is watching is cleared out of hand: you ``far`` metres off, it out of
//: your sight for ``unseen`` seconds -- or stale (nothing has come of it in ten minutes).
export const clearedUnseen = ({ far = 0, unseen = 0, age = 0 } = {}) => (far > CRASH.leave_m && unseen > CRASH.unseen_s) || age > CRASH.stale_s;
