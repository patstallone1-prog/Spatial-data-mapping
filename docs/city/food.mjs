// Where bought food goes (2026-11-28, the owner: "only packaged or portable foods such as snacks,
// closed drinks and packaged goods should go to inventory; full meals should be served on a plate
// to a table that you are nearest to"). Each food or drink item in rules.json carries ``serve``:
//   "pack"  sealed or portable: into the inventory (a bag of chips, a can of soda, groceries);
//   "table" a meal: brought on its ``vessel`` ("plate", "bowl", "cup") to the table nearest you, and
//           eaten there, sat down (eat-play.mjs: knife and fork, spoon, hands);
//   "hand"  handed over to hold: a cone, a coffee to go -- in your hand at once.
// An item without ``serve`` is "pack" (the contract with party 4, who fills the data in).
//
// The pure part (tests/city_food.test.mjs) sorts an order and finds the table; createServing is the
// page's: the meals waiting on their tables, drawn on their plates, sat down to and eaten.

export const SERVE_KINDS = ["pack", "table", "hand"];

//: How ``item`` is served: {serve, vessel} ("pack" and its vessel or null where the data has none).
export function serveOf(R, item) {
  const it = R?.items?.[item];
  const serve = SERVE_KINDS.includes(it?.serve) ? it.serve : "pack";
  return { serve, vessel: it?.vessel ?? null };
}

//: An order's lines sorted by how each is served: {pack: [...], table: [...], hand: [...]}, each
//: line as given ({item, qty}).
export function splitOrder(R, lines) {
  const out = { pack: [], table: [], hand: [] };
  for (const l of lines || []) out[serveOf(R, l.item).serve].push(l);
  return out;
}

//: The table a meal is brought to: of ``tables`` ([{x, z, y (its top), w, d}]), the nearest to
//: ``at`` that is free of other meals (``busy``: a count of meals at each table's index), within
//: ``most`` m; else the nearest. Null with none.
export function nearestTable(tables, at, { busy = [], most = 12, per = 4 } = {}) {
  let best = null, bd = Infinity, free = null, fd = Infinity;
  (tables || []).forEach((t, i) => {
    const d = Math.hypot(t.x - at.x, t.z - at.z);
    if (d > most) return;
    if (d < bd) { bd = d; best = i; }
    if ((busy[i] || 0) < per && d < fd) { fd = d; free = i; }
  });
  return free ?? best;
}

//: Where the k-th meal goes on a table ``t`` ({x, z, y, w, d, yaw}): round its edge in front of its
//: places, a hand's width in from the edge, nearest the diner (``from``: where they are) first.
export function placeOnTable(t, k = 0, from = null) {
  const w = Math.max(0.5, t.w || 0.8), d = Math.max(0.5, t.d || 0.8), yaw = t.yaw || 0;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  // The four places (front, back, left, right), each 0.17 m in from its edge.
  const spots = [[0, -(d / 2 - 0.17)], [0, d / 2 - 0.17], [-(w / 2 - 0.17), 0], [w / 2 - 0.17, 0]]
    .map(([lx, lz]) => ({ x: t.x + lx * c + lz * s, z: t.z - lx * s + lz * c, y: t.y }));
  if (from) spots.sort((a, b) => Math.hypot(a.x - from.x, a.z - from.z) - Math.hypot(b.x - from.x, b.z - from.z));
  return spots[k % spots.length];
}

//: The seat a diner takes to eat what is at ``spot``: of ``seats`` ([{x, z, yaw}]) the nearest within
//: ``most`` m; null without one (then eaten standing, the plate in the hand).
export function seatFor(seats, spot, most = 1.2) {
  let best = null, bd = most;
  for (const st of seats || []) { const d = Math.hypot(st.x - spot.x, st.z - spot.z); if (d < bd) { bd = d; best = st; } }
  return best;
}

//: The inventory as the bar shows it: meals waiting on a table are not in your hands' reach.
export function withoutServed(inventory, served) {
  const out = { ...(inventory || {}) };
  for (const m of served || []) if (out[m.item] > 0) { out[m.item] -= 1; if (out[m.item] <= 0) delete out[m.item]; }
  return out;
}

//: The page's half: the meals waiting at their tables. ``makeDish(item)`` builds one on its vessel
//: (dish-models.mjs); ``tables()`` the tables round you; ``seats()`` their seats; ``inventory()``
//: what the city says you carry (a meal eaten or gone from it is cleared off its table).
export function createServing({ THREE, R, add, makeDish, tables, seats, inventory = () => ({}), notify = () => {} }) {
  const meals = [];
  let n = 0;
  //: Bring the ``table`` lines of an order to the nearest table to ``at``. Returns how many found a table.
  function serve(lines, at, place = null) {
    const T = tables() || [];
    let placed = 0;
    for (const l of lines) for (let q = 0; q < (l.qty || 1); q += 1) {
      const busy = T.map((t) => meals.filter((m) => m.table === t.key).length);
      const i = nearestTable(T, at, { busy });
      if (i === null) continue;
      const t = T[i], k = busy[i] || 0, spot = placeOnTable(t, k, at);
      const m = { id: `meal:${(n += 1)}`, item: l.item, x: spot.x, y: spot.y, z: spot.z, table: t.key, place: place?.id ?? null, group: null, eating: false };
      try {
        const dish = makeDish(l.item);
        if (dish?.group) { m.group = dish.group; m.group.position.set(spot.x, spot.y, spot.z); m.group.rotation.y = Math.atan2(t.x - spot.x, t.z - spot.z) + Math.PI; add(m.group); }
      } catch { m.group = null; }
      meals.push(m);
      placed += 1;
    }
    return placed;
  }
  //: Each frame or so: meals gone from the inventory (eaten, dropped) are cleared away; the one being
  //: eaten is drawn by the eating (eat-play.mjs), not here.
  function step(eatingItem = null, at = null) {
    const inv = inventory() || {}, count = {};
    for (let i = meals.length - 1; i >= 0; i -= 1) {
      const m = meals[i];
      count[m.item] = (count[m.item] || 0) + 1;
      if (count[m.item] > (inv[m.item] || 0)) { m.group?.removeFromParent(); meals.splice(i, 1); continue; }
      if (m.group) m.group.visible = !(m.eating && eatingItem === m.item);
      // Walked off from it (more than a few steps): no longer the one in hand; it waits on its table.
      if (m.eating && at && Math.hypot(at.x - m.x, at.z - m.z) > 3.5) m.eating = false;
    }
  }
  //: The meal's seat (the nearest to its plate), or null.
  const seatOf = (m) => seatFor(seats() || [], m);
  //: Clear the meals not at ``place`` (left behind: taken away); with no place, all of them.
  function clear(place = null) {
    for (let i = meals.length - 1; i >= 0; i -= 1) if (place === null || meals[i].place !== place) { meals[i].group?.removeFromParent(); meals.splice(i, 1); }
  }
  return { serve, step, clear, seatOf, list: () => meals, eating: () => meals.find((m) => m.eating) || null, without: (inv) => withoutServed(inv, meals), notify };
}
