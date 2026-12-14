// What stands on a store's shelves and how: each shelf of a fitted room (grocery-room.mjs
// ``shelves``) gets the shop's own products for its section (aisles.mjs), faced the way a store
// faces them -- cans and small boxes stacked in columns, bottles and jars in a row, produce
// heaped in a bin -- at their catalogue size (objects.mjs itemScale), as many as fit. The pure
// part; the shop room (view.mjs) draws each product's placements as one instanced mesh.

import { bindingOf, itemScale, naturalLength } from "./objects.mjs";

//: An item's size on a shelf at its catalogue size, [across, up, deep] (m), from its model; null
//: when it has none.
export function itemSize(O, R, sku) {
  const b = bindingOf(O, sku);
  if (!b) return null;
  const k = itemScale(O, R, sku, b);
  if (b.recipe) { const L = naturalLength(O, b) * k; return [L, L * 0.55, L]; }
  return O.assets[b.asset].dims.map((v) => v * k);
}

//: Positions for item ``size`` on ``shelf`` displayed as ``display``, in the shelf's frame (x
//: along it from its centre, z from its front at -deep/2, y up from the shelf top): a facing of
//: columns across ``len``, rows behind the front one up to ``rows``, stacked where it is a stack
//: of small things. ``bin``: heaped, offset rows, a second layer on the first.
export function faceShelf(shelf, size, display = "row", { gap = 0.012, rows = 1, most = 40, from = -0.5, to = 0.5, seed = 1 } = {}) {
  const [w, h, d] = size, len = (to - from) * shelf.len, x0 = (from + 0.5) * shelf.len - shelf.len / 2;
  const out = [];
  if (!(w > 0 && h > 0 && d > 0)) return out;
  let n = seed >>> 0 || 1; const r = () => { n = (n * 1103515245 + 12345) >>> 0; return (n >>> 8) / 16777216; };
  if (display === "bin") {
    // Loose produce: rows across the bin, the next row tucked half a piece along, a lighter
    // second layer in the hollows; each piece a little turned.
    const step = Math.max(w, d) * 0.92, cols = Math.max(1, Math.floor(len / step)), deepRows = Math.max(1, Math.floor(shelf.deep / step));
    for (let j = 0; j < deepRows; j += 1) for (let layer = 0; layer < 2; layer += 1) for (let i = 0; i < cols - layer; i += 1) {
      if (layer && j >= deepRows - 1) continue;
      if (out.length >= most) return out;
      const x = x0 + step / 2 + (i + (j % 2) * 0.5 + layer * 0.5) * step, z = -shelf.deep / 2 + step / 2 + (j + layer * 0.5) * step;
      if (x + step / 2 > x0 + len + 0.01 || z + step / 2 > shelf.deep / 2 + 0.01) continue;
      out.push({ x: x + (r() - 0.5) * step * 0.12, y: layer * h * 0.7, z: z + (r() - 0.5) * step * 0.12, yaw: r() * Math.PI * 2 });
    }
    return out;
  }
  if (display === "peg") {
    // Hung from hooks on the back board (cards of batteries, razors, chargers, totes): a hook every
    // card's width and a little, each card hanging from its hook's tip by its hole -- never stood
    // on the board -- one row under the board above, another under that where the clear height
    // takes two. ``hook`` is the hook in the shelf's frame: from the back {x, y, z} out ``len``.
    const pitch = Math.max(w + 0.035, 0.1), cols = Math.floor(len / pitch);
    if (cols < 1) return out;
    const hookLen = Math.min(shelf.deep - 0.03, Math.max(0.12, d * 3 + 0.04)), backZ = shelf.deep / 2 - 0.01;
    const rowsUp = Math.max(1, Math.min(2, Math.floor((shelf.h - 0.04) / (h + 0.07))));
    for (let r0 = 0; r0 < rowsUp; r0 += 1) for (let i = 0; i < cols; i += 1) {
      if (out.length >= most) return out;
      // The hook's tip a few cm under the board above (or under the row above); the card hangs
      // with its top at the hook.
      const hookY = shelf.h - 0.035 - r0 * (h + 0.07), x = x0 + (i + 0.5) * (len / cols);
      out.push({ x, y: hookY - h - 0.005, z: backZ - hookLen + d / 2 + 0.01, yaw: 0, hook: { x, y: hookY, z: backZ, len: hookLen } });
    }
    return out;
  }
  const cols = Math.floor((len + gap) / (w + gap));
  if (cols < 1) return out;
  const pitch = len / cols;
  // A stack: cans and short boxes, as high as the shelf's clear height lets (three at most).
  const layers = display === "stack" && h <= 0.16 ? Math.max(1, Math.min(3, Math.floor((shelf.h + 0.002) / h))) : 1;
  const depthRows = Math.max(1, Math.min(rows, Math.floor((shelf.deep + gap) / (d + gap))));
  for (let k = 0; k < depthRows; k += 1) for (let i = 0; i < cols; i += 1) for (let L = 0; L < layers; L += 1) {
    if (out.length >= most) return out;
    out.push({ x: x0 + (i + 0.5) * pitch, y: L * h, z: -shelf.deep / 2 + d / 2 + Math.min(0.01, Math.max(0, (shelf.deep - d) / 2)) + k * (d + gap), yaw: 0 });
  }
  return out;
}

//: Whether ``size`` stands on ``shelf``: under the clear height and within its depth -- not a
//: finger over either (a box 3 cm taller than the gap stood in the board above; one 12 cm deeper
//: than the board hung over the aisle, or through the goods on an aisle unit's other face).
export const fits = (shelf, size) => Boolean(size) && size[1] <= shelf.h + 0.002 && size[2] <= shelf.deep + 0.005;
//: The same, the thing turned a quarter where that is how it fits (a saw laid along the board).
export const fitsTurned = (shelf, size) => (fits(shelf, size) ? 0 : size && fits(shelf, [size[2], size[1], size[0]]) && size[2] <= shelf.len ? 1 : -1);

//: ``n`` of ``spots`` kept, whole stacks only: the spots are columns (one place on the board, one
//: or more high), and thinning them one by one left the top of a stack with nothing under it. The
//: columns kept are spread evenly along the shelf; every one keeps all its layers from the board up.
export function wholeStacks(spots, n) {
  if (n >= spots.length) return spots;
  const cols = new Map();
  for (const p of spots) { const k = `${Math.round(p.x * 500)}|${Math.round(p.z * 500)}`; (cols.get(k) || cols.set(k, []).get(k)).push(p); }
  const list = [...cols.values()], each = Math.max(...list.map((c) => c.length)), keep = Math.max(1, Math.floor(n / each));
  if (keep >= list.length) return spots;
  const out = [];
  for (let i = 0; i < keep; i += 1) out.push(...list[Math.floor((i + 0.5) * list.length / keep)].sort((p, q) => p.y - q.y));
  return out;
}

//: Whether a thing ``size`` is stood in stacks on a shelf: a shop's cans (``display`` "stack"), and
//: anything flat and wider than it is high -- a box of plasters, a pizza box, a notebook.
export const stacks = (size, display) => (display === "stack" && size[1] <= 0.16) || (display !== "peg" && display !== "bin" && size[1] <= 0.1 && Math.max(size[0], size[2]) >= size[1] * 1.6);

//: The whole room's stock: for each product, its placements in the room frame {x, y, z, yaw, s}
//: (yaw the way it faces; the model's own front is +z; ``s`` the shelf it is on). ``sections``:
//: product ids by section; ``sizeOf(id)`` and ``displayOf(id)`` as itemSize and aisles.mjs.
//: ``cap``: the most placements in the room (drawn at the models' lowest tier, ~220 triangles),
//: ``per``: the most of one product on one stretch.
//: A room with a short range (store-room.mjs STORE_STOCK, ``plan.stock``) is laid out by
//: rangeShelves: every product it sells that stands on some shelf of it, at least once.
export function stockShelves(plan, sections, sizeOf, displayOf, { cap = plan.stock?.cap ?? 7500, per = 160, seed = 7, trisOf = () => 220 } = {}) {
  if (plan.stock) return rangeShelves(plan, [...new Set(Object.values(sections).flat())], sizeOf, displayOf, { trisOf, seed });
  const index = new Map((plan.shelves || []).map((sh, i) => [sh, i]));
  const bySection = new Map();
  for (const sh of plan.shelves || []) (bySection.get(sh.section) || bySection.set(sh.section, []).get(sh.section)).push(sh);
  // Which product goes on which stretch of which shelf.
  const blocks = [];
  for (const [section, shelves] of bySection) {
    const ids = (sections[section] || []).filter((id) => sizeOf(id));
    if (!ids.length) continue;
    // Each shelf its share of the section's products: one each where there are more shelves
    // than products (round again), several side by side where there are fewer.
    const onShelf = shelves.map(() => []);
    if (ids.length >= shelves.length) ids.forEach((id, j) => onShelf[j % shelves.length].push(id));
    else shelves.forEach((_, i) => onShelf[i].push(ids[i % ids.length]));
    const done = new Set(), left = [], mine = shelves.map((sh, i) => {
      const ok = onShelf[i].filter((id) => fits(sh, sizeOf(id)));
      left.push(...onShelf[i].filter((id) => !ok.includes(id)));
      ok.forEach((id) => done.add(id));
      return ok;
    });
    // Too tall for where they fell: the section's roomiest shelf, beside what is there (a
    // stretch of its own: it used to be laid over the middle of what the shelf already had).
    for (const id of new Set(left)) {
      if (done.has(id)) continue;
      const k = shelves.map((sh, i) => i).filter((i) => fits(shelves[i], sizeOf(id))).sort((x, y) => shelves[y].h - shelves[x].h || mine[x].length - mine[y].length)[0];
      if (k !== undefined) { done.add(id); mine[k].push(id); }
    }
    shelves.forEach((sh, i) => mine[i].forEach((id, j) => blocks.push({ id, sh, from: -0.5 + j / mine[i].length, to: -0.5 + (j + 1) / mine[i].length })));
  }
  // Every stretch faced in full; past the room's cap, each thinned evenly by whole stacks (a few
  // gaps along every shelf rather than bare shelves, and never the top of a stack left in the air).
  const faced = blocks.map(({ id, sh, from, to }, k) => {
    const display = sh.display || displayOf(id) || "row";
    return { id, sh, display, spots: faceShelf(sh, sizeOf(id), display, { from, to, most: per, seed: seed + k, rows: display === "bin" ? 3 : 1 }) };
  });
  const want = faced.reduce((t, f) => t + f.spots.length, 0), keep = want > cap ? cap / want : 1;
  const placed = new Map();
  for (const { id, sh, display, spots } of faced) {
    if (!spots.length) continue;
    const n = Math.max(1, Math.floor(spots.length * keep)), pick = display === "bin" ? spots.slice(0, n) : wholeStacks(spots, n);
    const c = Math.cos(sh.yaw), s = Math.sin(sh.yaw), list = placed.get(id) || placed.set(id, []).get(id);
    for (const p of pick) list.push({ x: sh.x + p.x * c + p.z * s, y: sh.y + p.y, z: sh.z - p.x * s + p.z * c, yaw: sh.yaw + Math.PI + p.yaw, s: index.get(sh), ...(display === "bin" ? { heap: true } : {}),
      ...(p.hook ? { hook: { x: sh.x + p.hook.x * c + p.hook.z * s, y: sh.y + p.hook.y, z: sh.z - p.hook.x * s + p.hook.z * c, len: p.hook.len, yaw: sh.yaw } } : {}) });
  }
  return placed;
}

//: A short range laid out (``plan.stock``: {per, each_triangles, budget}): every product of ``ids``
//: that stands on some shelf of the room gets a stretch of one -- the hardest to place first, a
//: thing too tall or too big for the shelving on the floor bay ("bulk"), the smallest by the till
//: ("counter") -- then a second and a third stretch each, in turn, while shelves and the room's
//: triangle budget last. On its stretch a product stands in a row of columns, flat things and
//: cans in stacks from the board up; a thing deeper than the board is laid along it. The groups
//: on a board are spread along it with even gaps. Nothing overhangs a board, stands in the board
//: above or in its neighbour (auditStock says so for every room the tests plan).
export function rangeShelves(plan, ids, sizeOf, displayOf, { trisOf = () => 220, seed = 7 } = {}) {
  const S = plan.stock || {}, gap = 0.012, shelves = plan.shelves || [];
  const state = shelves.map((sh, i) => ({ sh, i, left: sh.len, groups: [] }));
  const info = new Map();
  for (const id of ids) {
    const size = sizeOf(id);
    if (!size) continue;
    const display = displayOf(id) || "row", where = state.filter((q) => fitsTurned(q.sh, size) >= 0 && (q.sh.section !== "counter" || (Math.max(size[0], size[2]) <= 0.2 && size[1] <= 0.25)));
    if (!where.length) continue;
    const tris = trisOf(id), ordinary = where.filter((q) => q.sh.section !== "bulk" && q.sh.section !== "counter");
    info.set(id, { id, size, display, tris, where: ordinary.length ? [...ordinary, ...where.filter((q) => q.sh.section === "counter")] : where, n: 0, per: Math.max(1, Math.min(S.per ?? 4, Math.floor((S.each_triangles ?? 1000) / Math.max(1, tris)))) });
  }
  let spent = 0, turn = seed >>> 0;
  const give = (it, must, only = null) => {
    // The next shelf with room, starting somewhere of its own (so a range is spread round the room).
    const list = only ? [only] : it.where, start = (turn = (turn * 1103515245 + 12345) >>> 0) % list.length;
    for (let k = 0; k < list.length; k += 1) {
      const q = list[(start + k) % list.length], sh = q.sh, t = fitsTurned(sh, it.size), w = t ? it.size[2] : it.size[0], d = t ? it.size[0] : it.size[2], h = it.size[1];
      const peg = it.display === "peg" && sh.section !== "bulk" && sh.section !== "counter" && sh.h >= h + 0.05 && !t;
      const pitch = peg ? Math.max(w + 0.035, 0.1) : w + gap;
      if (q.left < pitch - gap) continue;
      const layers = !peg && stacks(it.size, it.display) ? Math.max(1, Math.min(3, Math.floor((sh.h + 0.002) / h))) : 1;
      // (One of a thing on the floor bay; a couple on the counter.)
      const per = sh.section === "bulk" ? 1 : sh.section === "counter" ? Math.min(2, it.per) : it.per;
      const cols = Math.max(1, Math.min(Math.ceil(per / layers), Math.floor((q.left + gap) / pitch))), units = Math.min(per, cols * layers);
      if (!must && spent + units * it.tris > (S.budget ?? 120000)) return false;
      q.groups.push({ it, t, w, d, h, peg, pitch, cols, layers, units, len: cols * pitch - (peg ? 0 : gap) });
      q.left -= cols * pitch + 0.03; it.n += 1; spent += units * it.tris;
      return true;
    }
    return false;
  };
  // Each once, the hardest to place first; then round again while anything more is placed.
  const order = [...info.values()].sort((a, b) => a.where.length - b.where.length || b.size[0] - a.size[0]);
  for (const it of order) give(it, true);
  // By the till: the two smallest things the shop sells that sit on a counter.
  for (const q of state) if (q.sh.section === "counter" && !q.groups.length) for (const it of order.filter((x) => x.where.includes(q)).sort((a, b) => a.size[0] * a.size[2] - b.size[0] * b.size[2]).slice(0, 2)) give(it, true, q);
  for (let pass = 1; pass < (S.stretches ?? 3); pass += 1) { let any = false; for (const it of order) if (it.n === pass && give(it, false)) any = true; if (!any) break; }
  const placed = new Map();
  for (const q of state) {
    if (!q.groups.length) continue;
    const sh = q.sh, used = q.groups.reduce((t, g) => t + g.len, 0), space = Math.max(0, (sh.len - used) / (q.groups.length + 1));
    const c = Math.cos(sh.yaw), s = Math.sin(sh.yaw);
    let x = -sh.len / 2 + space;
    for (const g of q.groups) {
      const list = placed.get(g.it.id) || placed.set(g.it.id, []).get(g.it.id);
      const put = (px, py, pz, extra = {}) => list.push({ x: sh.x + px * c + pz * s, y: sh.y + py, z: sh.z - px * s + pz * c, yaw: sh.yaw + Math.PI + (g.t ? Math.PI / 2 : 0), s: q.i, ...(g.t ? { turned: true } : {}), ...extra });
      let n = 0;
      for (let i = 0; i < g.cols && n < g.units; i += 1) {
        const px = x + (g.peg ? (i + 0.5) * g.pitch : g.w / 2 + i * g.pitch);
        if (g.peg) {
          // Hung from a hook on the back, its top just under the board above (faceShelf "peg").
          const hookLen = Math.min(sh.deep - 0.03, Math.max(0.12, g.d * 3 + 0.04)), backZ = sh.deep / 2 - 0.01, hookY = sh.h - 0.035;
          const hook = { x: sh.x + px * c + backZ * s, y: sh.y + hookY, z: sh.z - px * s + backZ * c, len: hookLen, yaw: sh.yaw };
          put(px, hookY - g.h - 0.005, backZ - hookLen + g.d / 2 + 0.01, { hook }); n += 1;
        } else for (let L = 0; L < g.layers && n < g.units; L += 1) { put(px, L * g.h, -sh.deep / 2 + g.d / 2 + Math.min(0.01, Math.max(0, (sh.deep - g.d) / 2)), {}); n += 1; }
      }
      x += g.len + space;
    }
  }
  return placed;
}

//: How many of each product ``placed`` (stockShelves) faces: {id: n}.
export const facedCounts = (placed) => Object.fromEntries([...(placed || [])].map(([id, list]) => [id, list.length]));

//: What is wrong with a room's stock, if anything: [{id, why, at}] -- a thing over the edge of its
//: board or into the board above it, one with nothing under it (not on its board, not on another
//: of its kind, not hung from a hook), two in the same place. A heap in a bin is only held to its
//: bin. The tests plan every trade's room in several sizes and expect this empty.
export function auditStock(plan, placed, sizeOf, { tol = 0.003 } = {}) {
  const out = [], boxes = [];
  for (const [id, list] of placed) {
    const size = sizeOf(id);
    for (const p of list) {
      const sh = plan.shelves[p.s];
      if (!sh || !size) { out.push({ id, why: "no shelf", at: p }); continue; }
      const c = Math.cos(sh.yaw), s = Math.sin(sh.yaw), dx = p.x - sh.x, dz = p.z - sh.z, lx = dx * c - dz * s, lz = dx * s + dz * c;
      const w = p.turned ? size[2] : size[0], d = p.turned ? size[0] : size[2], h = size[1], r = p.heap ? Math.max(w, d) / 2 : 0;
      const hw = p.heap ? r : w / 2, hd = p.heap ? r : d / 2;
      // (A heap in a bin is loose: a piece may lean a little over the rim.)
      const loose = p.heap ? 0.02 + 0.15 * Math.max(w, d) : 0;
      if (Math.abs(lx) + hw > sh.len / 2 + tol + loose || Math.abs(lz) + hd > sh.deep / 2 + tol + (p.heap ? loose : 0.004)) out.push({ id, why: "over the edge of its board", at: p });
      if (!p.heap && p.y + h > sh.y + sh.h + tol) out.push({ id, why: "into the board above", at: p });
      if (p.y < sh.y - tol) out.push({ id, why: "through its board", at: p });
      boxes.push({ id, p, sh, lx, lz, hw, hd, y0: p.y, y1: p.y + h, heap: Boolean(p.heap), hung: Boolean(p.hook), s: p.s });
    }
  }
  const byShelf = new Map();
  for (const b of boxes) (byShelf.get(b.s) || byShelf.set(b.s, []).get(b.s)).push(b);
  for (const list of byShelf.values()) for (let i = 0; i < list.length; i += 1) {
    const a = list[i];
    if (a.heap) continue;
    let held = a.hung || Math.abs(a.y0 - a.sh.y) <= tol;
    for (let j = 0; j < list.length; j += 1) {
      if (i === j) continue;
      const b = list[j];
      if (b.heap) continue;
      const ox = Math.min(a.lx + a.hw, b.lx + b.hw) - Math.max(a.lx - a.hw, b.lx - b.hw), oz = Math.min(a.lz + a.hd, b.lz + b.hd) - Math.max(a.lz - a.hd, b.lz - b.hd), oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
      if (j > i && ox > tol && oz > tol && oy > tol) out.push({ id: a.id, why: `in the same place as ${b.id}`, at: a.p });
      if (!held && b.id === a.id && Math.abs(b.y1 - a.y0) <= tol && ox > a.hw && oz > a.hd) held = true;
    }
    if (!held) out.push({ id: a.id, why: "nothing under it", at: a.p });
  }
  return out;
}

//: The triangles of item ``sku``'s model as a shelf shows it (objects.mjs: its "low" tier, else
//: its far one, else the model itself); Infinity for a composition (several models, several draw
//: calls) and for an item with no model.
export function stockTriangles(O, sku) {
  const b = bindingOf(O, sku);
  if (!b || b.recipe) return Infinity;
  const tiers = O.assets[b.asset].tiers || [], t = tiers.find((x) => x.node === "low") || tiers.find((x) => x.node === "far") || tiers[0];
  return t?.triangles ?? Infinity;
}

//: The range a room with ``plan.stock`` shows: everything the shop sells that has one model (not a
//: composition of several) and stands on some shelf of the room -- the whole of it, so what is on
//: the shelves is what the shop sells -- as the catalogue lists it, ``skus`` at most.
export function shortRange(plan, sells, has = () => true, { objects = null, sizeOf = null } = {}) {
  const S = plan.stock, shelves = plan.shelves || [];
  const ok = (id) => has(id) && (!sizeOf || shelves.some((sh) => fitsTurned(sh, sizeOf(id)) >= 0)) && (!objects || Number.isFinite(stockTriangles(objects, id)));
  return sells.filter((id, i) => sells.indexOf(id) === i && ok(id)).slice(0, S.skus ?? 40);
}

//: Product ids by section for a shop selling ``sells`` (rules item ids): each in its aisle's
//: section (aisles.mjs aisleOf) where the room has shelves for that section; the rest, and
//: sections the room has but nothing of its own for, share out what is left over. A room with a
//: short range (``plan.stock``; ``opts`` as shortRange's) has that range on every section, each
//: starting at its own place in it (``opts.seed`` turns the whole).
export function sectionsFor(plan, sells, aisleOf, has = () => true, opts = {}) {
  if (plan.stock) {
    const ids = shortRange(plan, sells, has, opts), names = [...new Set((plan.shelves || []).map((s) => s.section))], out = {};
    if (ids.length) names.forEach((sec, i) => { const turn = ((opts.seed >>> 0) + Math.floor((i * ids.length) / names.length)) % ids.length; out[sec] = [...ids.slice(turn), ...ids.slice(0, turn)]; });
    return out;
  }
  const present = new Set((plan.shelves || []).map((s) => s.section)), out = {}, spare = [];
  for (const id of sells) {
    if (!has(id)) continue;
    const a = aisleOf[id];
    if (a && present.has(a)) (out[a] ||= []).push(id);
    else spare.push(id);
  }
  const empty = [...present].filter((sec) => !out[sec]?.length && !["produce", "frozen", "dairy", "meat_seafood", "drinks"].includes(sec));
  empty.forEach((sec, i) => { const share = spare.filter((_, j) => j % empty.length === i); if (share.length) out[sec] = share; });
  return out;
}
