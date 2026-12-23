// The Maps app's picture of the district, made once from the district's own records (view.mjs
// phoneApi.mapData: the streets and paths, the buildings' outlines, the parks, the water, the
// beaches and piers): each layer one Path2D in metres, drawn at any zoom by the canvas's
// transform. The pure parts (the view's fit, metres to the screen and back, where street names go,
// a pin's picture) are tested in tests/city_phone_map.test.mjs.

//: The view: centre (cx, cz) in metres, ``s`` pixels a metre, the canvas ``W`` x ``H`` (css px).
//: North is up: the world's -z.
export const toScreen = (v, x, z) => [(x - v.cx) * v.s + v.W / 2, (z - v.cz) * v.s + v.H / 2];
export const toWorld = (v, px, py) => [(px - v.W / 2) / v.s + v.cx, (py - v.H / 2) / v.s + v.cz];
//: A view that shows the box [x0, z0, x1, z1] whole in W x H.
export function fitView(box, W, H, pad = 0.04) {
  const [x0, z0, x1, z1] = box, w = Math.max(1, x1 - x0), d = Math.max(1, z1 - z0);
  const s = Math.min(W / w, H / d) * (1 - pad * 2);
  return { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, s, W, H };
}
//: Zoomed by ``k`` about the screen point (px, py): what is under it stays under it.
export function zoomAt(v, k, px, py, lo = 0.08, hi = 6) {
  const s = Math.max(lo, Math.min(hi, v.s * k)), [wx, wz] = toWorld(v, px, py);
  return { ...v, s, cx: wx - (px - v.W / 2) / s, cz: wz - (py - v.H / 2) / s };
}
//: The box round every point of ``rings`` (lists of [x, z]).
export function boxOf(lists) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const pts of lists) for (const [x, z] of pts) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
  return Number.isFinite(x0) ? [x0, z0, x1, z1] : [-500, -500, 500, 500];
}

//: Where each street's name is written: at the middle of its longest straight piece, along it
//: (never upside down), once a street however many ways it is drawn as. [{name, x, z, angle, len}].
//: ``all``: every piece long enough instead (the map writes a name where the street is on the
//: screen, not only at its longest piece, which may be out of sight).
export function streetLabels(streets, { minLen = 40, all = false } = {}) {
  const best = new Map(), every = [];
  for (const st of streets || []) {
    if (!st.name) continue;
    const pts = st.pts;
    for (let i = 1; i < pts.length; i += 1) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i], len = Math.hypot(bx - ax, bz - az);
      if (len < minLen) continue;
      let angle = Math.atan2(bz - az, bx - ax);
      if (angle > Math.PI / 2) angle -= Math.PI; else if (angle < -Math.PI / 2) angle += Math.PI;
      const spot = { name: st.name, x: (ax + bx) / 2, z: (az + bz) / 2, angle, len };
      if (all) { every.push(spot); continue; }
      const was = best.get(st.name);
      if (was && was.len >= len) continue;
      best.set(st.name, spot);
    }
  }
  return (all ? every : [...best.values()]).sort((a, b) => b.len - a.len);
}
//: A street name as a street sign shortens it.
export const shortName = (t) => String(t).replace(/\bStreet\b/g, "St").replace(/\bAvenue\b/g, "Ave").replace(/\bBoulevard\b/g, "Blvd").replace(/\bDrive\b/g, "Dr").replace(/\bPlace\b/g, "Pl").replace(/\bTerrace\b/g, "Ter").replace(/\bRoad\b/g, "Rd");

//: The kinds of task spot and their colour and picture (an SVG path on a 24 box) -- what a tap tells.
export const PIN = {
  you_go: { name: "Where you are going", colour: "#0a84ff", path: "M12 3l7 18-7-4-7 4z" },
  courier: { name: "Courier", colour: "#30a14e", path: "M5 8l7-4 7 4v8l-7 4-7-4zM5 8l7 4 7-4M12 12v8" },
  pickup: { name: "Pick up", colour: "#30a14e", path: "M5 8l7-4 7 4v8l-7 4-7-4zM5 8l7 4 7-4M12 12v8" },
  dropoff: { name: "Deliver", colour: "#30a14e", path: "M4 11l8-7 8 7v9H4zM10 20v-5h4v5" },
  errand: { name: "Errand", colour: "#ff9f0a", path: "M6 9h12l-1 11H7zM9 9V7a3 3 0 0 1 6 0v2" },
  job: { name: "Hiring", colour: "#5e5ce6", path: "M4 9h16v10H4zM9 9V6h6v3M4 13h16" },
  shift: { name: "Your shift", colour: "#0a84ff", path: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4l3 2" },
  court: { name: "Court date", colour: "#bf5af2", path: "M5 20h14M7 20v-8M12 20v-8M17 20v-8M4 12h16L12 5z" },
  favour: { name: "A favour", colour: "#ff375f", path: "M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z" },
  booking: { name: "Your booking", colour: "#64d2ff", path: "M5 6h14v14H5zM5 10h14M9 4v4M15 4v4" },
  task: { name: "Task", colour: "#30a14e", path: "M5 12l4 4 10-10" },
  offer: { name: "Work on offer", colour: "#8e8e93", path: "M12 5v14M5 12h14" },
  jury: { name: "Jury service", colour: "#bf5af2", path: "M5 20h14M7 20v-8M12 20v-8M17 20v-8M4 12h16L12 5z" },
  car: { name: "Your car", colour: "#636366", path: "M5 15l1.5-5h11l1.5 5v3H5zM7 18v1M17 18v1M7.5 13.5h.01M16.5 13.5h.01" },
  home: { name: "Home", colour: "#ff9f0a", path: "M4 11l8-7 8 7v9H4z" },
  atm: { name: "Cash machine", colour: "#248a3d", path: "M3 7h18v10H3zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5M6 12h.01M18 12h.01" },
  place: { name: "Place", colour: "#ff453a", path: "M12 3a6 6 0 0 0-6 6c0 4.5 6 12 6 12s6-7.5 6-12a6 6 0 0 0-6-6z" },
};
export const pinOf = (kind) => PIN[kind] || PIN.place;

//: The nearest of ``pins`` ({x, z}) to the screen point (px, py), within ``reach`` css px.
export function pinAt(v, pins, px, py, reach = 22) {
  let best = null, bestD = reach;
  for (const p of pins || []) {
    const [sx, sy] = toScreen(v, p.x, p.z), d = Math.hypot(sx - px, sy - (py + 10));
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
}

//: The district's layers as Path2D in metres: {water, beach, parks, lots, buildings, paths,
//: streets: [[width, Path2D]], piers}. ``data``: phoneApi.mapData().
export function buildLayers(data) {
  const P = (rings, close = true) => {
    const p = new Path2D();
    for (const r of rings || []) {
      if (!r || r.length < 2) continue;
      p.moveTo(r[0][0], r[0][1]);
      for (let i = 1; i < r.length; i += 1) p.lineTo(r[i][0], r[i][1]);
      if (close) p.closePath();
    }
    return p;
  };
  // Streets by width (to 4 m), each width one path.
  const byW = new Map();
  for (const st of data.streets || []) {
    const w = Math.max(5, Math.round((st.w || 10) / 4) * 4);
    if (!byW.has(w)) byW.set(w, []);
    byW.get(w).push(st.pts);
  }
  return {
    water: P(data.water), beach: P(data.beach), parks: P((data.parks || []).map((p) => p.ring || p)), lots: P(data.lots), piers: P(data.piers),
    buildings: P(data.buildings), paths: P(data.paths, false),
    streets: [...byW.entries()].sort((a, b) => a[0] - b[0]).map(([w, list]) => [w, P(list, false)]),
    labels: streetLabels(data.streets, { all: true }),
    parkNames: (data.parks || []).filter((p) => p.name && p.ring?.length > 2).map((p) => { const b = boxOf([p.ring]); return { name: p.name, x: (b[0] + b[2]) / 2, z: (b[1] + b[3]) / 2, size: Math.min(b[2] - b[0], b[3] - b[1]) }; }),
    box: data.box || boxOf([...(data.buildings || []), ...(data.streets || []).map((s) => s.pts)]),
  };
}
