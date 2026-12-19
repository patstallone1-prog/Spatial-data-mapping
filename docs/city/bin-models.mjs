// The bins as they look: San Francisco's three wheeled carts (landfill black, recycling blue,
// compost green -- the three-cart system every building has) and the public litter cans on the
// pavement (dark green steel, a blue twin where the city keeps a recycling can beside it).
//
// Pure geometry: each part is a non-indexed BufferGeometry with normals and uvs, so callers can
// instance it. The cart's parts are in a unit box (width 1 along x, depth 1 along z, height 1,
// bottom at 0, back -- the wheels and the handle -- at +z, front at -z) and scaled to the cart's
// size (refuse.mjs CART_SIZE); the wheels are in metres. The litter can is in metres.
//
// Measured off the 32, 64 and 96 gallon carts on the kerbs of the Marina and the cans along
// Chestnut and Union (2026-12-19): a cart tapers to its wheels with the back kept upright, a rim
// round the top, a lid over it with a lip to lift it by, a bar across the front the truck's arms
// hook, a handle across the back above the hinge, two wheels on an axle. Labels are printed on the
// front: the stream, in white.

//: The parts' colours (the body and lid are coloured per cart by the caller).
export const BIN_COLOURS = { frame: 0x1b1c1e, tyre: 0x151515, hub: 0x3a3c3f, can: 0x24402f, canRecycle: 0x1f5ba7, canTrim: 0x16231a };
export const STREAM_LABEL = { landfill: "LANDFILL", recycling: "RECYCLING", compost: "COMPOST" };

// ---- small geometry helpers ------------------------------------------------------------------

//: A rounded rectangle's outline (x, z) about its centre, counter-clockwise seen from above.
export function roundedRect(w, d, r, seg = 4) {
  r = Math.max(0, Math.min(r, w / 2 - 1e-4, d / 2 - 1e-4));
  const out = [], cx = w / 2 - r, cz = d / 2 - r;
  for (const [sx, sz, a0] of [[1, 1, 0], [-1, 1, Math.PI / 2], [-1, -1, Math.PI], [1, -1, Math.PI * 1.5]]) {
    for (let k = 0; k <= seg; k += 1) {
      const a = a0 + (k / seg) * (Math.PI / 2);
      out.push([sx * cx + Math.cos(a) * r, sz * cz + Math.sin(a) * r]);
    }
  }
  return out;
}

//: Triangles into flat arrays (non-indexed): positions, normals (per face) and uvs.
function sink() {
  const pos = [], uv = [];
  const tri = (a, b, c, ua = [0, 0], ub = [1, 0], uc = [0, 1]) => { pos.push(...a, ...b, ...c); uv.push(...ua, ...ub, ...uc); };
  const quad = (a, b, c, d, u0 = 0, u1 = 1, v0 = 0, v1 = 1) => { tri(a, b, c, [u0, v0], [u1, v0], [u1, v1]); tri(a, c, d, [u0, v0], [u1, v1], [u0, v1]); };
  return { pos, uv, tri, quad };
}

function geometryOf(THREE, s) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(s.pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(s.uv, 2));
  g.computeVertexNormals();
  return g;
}

//: A solid lofted through ``rings``: [{ y, w, d, r, z }] (z: the ring's centre along z), each a
//: rounded rectangle, joined in order, capped at both ends. Normals face out.
export function loft(THREE, rings, seg = 4) {
  const s = sink(), outl = rings.map((q) => roundedRect(q.w, q.d, q.r, seg).map(([x, z]) => [x, q.y, z + (q.z || 0)]));
  const n = outl[0].length;
  for (let k = 0; k + 1 < outl.length; k += 1) {
    const A = outl[k], B = outl[k + 1];
    for (let i = 0; i < n; i += 1) {
      const j = (i + 1) % n;
      // (Wound so the face looks out: the ring runs clockwise seen from above.)
      s.quad(A[j], A[i], B[i], B[j], (i + 1) / n, i / n, rings[k].y, rings[k + 1].y);
    }
  }
  const cap = (ring, up) => {
    const c = [ring.reduce((a, p) => a + p[0], 0) / n, ring[0][1], ring.reduce((a, p) => a + p[2], 0) / n];
    for (let i = 0; i < n; i += 1) { const j = (i + 1) % n; if (up) s.tri(c, ring[j], ring[i]); else s.tri(c, ring[i], ring[j]); }
  };
  cap(outl[0], false);
  cap(outl[outl.length - 1], true);
  return geometryOf(THREE, s);
}

//: An axis-aligned box from (x0, y0, z0) to (x1, y1, z1), as triangles.
function boxInto(s, x0, y0, z0, x1, y1, z1) {
  const p = (x, y, z) => [x, y, z];
  s.quad(p(x0, y0, z1), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1));   // +z
  s.quad(p(x1, y0, z0), p(x0, y0, z0), p(x0, y1, z0), p(x1, y1, z0));   // -z
  s.quad(p(x1, y0, z1), p(x1, y0, z0), p(x1, y1, z0), p(x1, y1, z1));   // +x
  s.quad(p(x0, y0, z0), p(x0, y0, z1), p(x0, y1, z1), p(x0, y1, z0));   // -x
  s.quad(p(x0, y1, z1), p(x1, y1, z1), p(x1, y1, z0), p(x0, y1, z0));   // +y
  s.quad(p(x0, y0, z0), p(x1, y0, z0), p(x1, y0, z1), p(x0, y0, z1));   // -y
}

//: A cylinder along x from x0 to x1 at (y, z), radius r, as triangles.
function barXInto(s, x0, x1, y, z, r, seg = 8) {
  for (let k = 0; k < seg; k += 1) {
    const a = (k / seg) * Math.PI * 2, b = ((k + 1) / seg) * Math.PI * 2;
    const ya = y + Math.cos(a) * r, za = z + Math.sin(a) * r, yb = y + Math.cos(b) * r, zb = z + Math.sin(b) * r;
    s.quad([x0, ya, za], [x0, yb, zb], [x1, yb, zb], [x1, ya, za]);
  }
}

// ---- the wheeled cart ------------------------------------------------------------------------

//: The cart body's rings (unit box): the back kept upright at +z, the front tapering in to the
//: wheels, a flared rim round the top.
export const CART_RINGS = [
  { y: 0.0, w: 0.82, d: 0.78, r: 0.06 },
  { y: 0.05, w: 0.85, d: 0.81, r: 0.07 },
  { y: 0.86, w: 0.98, d: 0.95, r: 0.09 },
  { y: 0.9, w: 1.03, d: 0.99, r: 0.1 },
  { y: 0.945, w: 1.03, d: 0.99, r: 0.1 },
].map((q) => ({ ...q, z: 0.5 - q.d / 2 }));

//: The parts of a cart: body and lid (coloured per cart), frame (bars, axle, hinge), wheel (one,
//: about its own axle, metres), label (a plane on the front, its uvs the label's texture).
export function cartParts(THREE) {
  const body = loft(THREE, CART_RINGS, 5);
  // The lid: hinged at its back edge (the origin), over the rim and down in a lip at the front
  // to lift it by; slightly domed.
  const lid = (() => {
    const g = loft(THREE, [
      { y: 0.0, w: 1.07, d: 1.05, r: 0.1, z: -0.525 },
      { y: 0.03, w: 1.07, d: 1.05, r: 0.1, z: -0.525 },
      { y: 0.045, w: 1.0, d: 0.98, r: 0.09, z: -0.525 },
    ], 5);
    const s = sink();
    boxInto(s, -0.26, -0.07, -1.06, 0.26, 0.01, -1.03);     // the front lip
    for (const x of [-0.42, -0.14, 0.14, 0.42]) boxInto(s, x - 0.05, -0.02, -0.01, x + 0.05, 0.035, 0.035);   // hinge knuckles
    return mergeParts(THREE, [g, geometryOf(THREE, s)]);
  })();
  const frame = (() => {
    const s = sink();
    barXInto(s, -0.47, 0.47, 0.975, 0.56, 0.022);           // the handle across the back
    for (const x of [-0.44, 0.44]) boxInto(s, x - 0.03, 0.88, 0.47, x + 0.03, 0.99, 0.57);   // its brackets
    barXInto(s, -0.47, 0.47, 0.1, 0.43, 0.016);              // the axle
    for (const x of [-0.4, 0.4]) boxInto(s, x - 0.04, 0.02, 0.33, x + 0.04, 0.2, 0.5);        // the wheel housings
    // The lift bar across the front, under the rim, that the truck's arms hook (on standoffs).
    const zf = 0.5 - 0.95 - 0.035;
    boxInto(s, -0.36, 0.77, zf - 0.02, 0.36, 0.83, zf + 0.01);
    for (const x of [-0.3, 0.3]) boxInto(s, x - 0.025, 0.77, zf, x + 0.025, 0.83, zf + 0.05);
    // Ribs down the sides (a moulded cart's stiffeners).
    for (const sx of [-1, 1]) for (const z of [-0.1, 0.2]) {
      const x = sx * 0.47;
      s.quad([x, 0.12, z - 0.02], [x, 0.12, z + 0.02], [x + sx * 0.015, 0.84, z + 0.02], [x + sx * 0.015, 0.84, z - 0.02]);
    }
    return geometryOf(THREE, s);
  })();
  const wheel = (() => {
    // A tyre with a rounded tread and a hub, about the x axis (metres): radius 0.105, 0.06 wide.
    const prof = [];
    for (let k = 0; k <= 8; k += 1) { const a = -Math.PI / 2 + (k / 8) * Math.PI; prof.push(new THREE.Vector2(0.088 + Math.cos(a) * 0.017, Math.sin(a) * 0.03)); }
    prof.push(new THREE.Vector2(0.045, 0.026), new THREE.Vector2(0.03, 0.02), new THREE.Vector2(0.001, 0.02));
    prof.unshift(new THREE.Vector2(0.001, -0.02), new THREE.Vector2(0.03, -0.02), new THREE.Vector2(0.045, -0.026));
    const g = new THREE.LatheGeometry(prof, 14);
    g.rotateZ(Math.PI / 2);
    return g.toNonIndexed();
  })();
  // The label: on the front face, its upper half, leaning with the taper.
  const label = (() => {
    const s = sink(), y0 = 0.48, y1 = 0.74, frontAt = (y) => { const k = y / 0.86; return 0.5 - (0.81 + (0.95 - 0.81) * k) - 0.004; };
    s.quad([0.3, y0, frontAt(y0)], [-0.3, y0, frontAt(y0)], [-0.3, y1, frontAt(y1)], [0.3, y1, frontAt(y1)]);
    return geometryOf(THREE, s);
  })();
  return { body, lid, frame, wheel, label };
}

//: The label's picture: the stream in white, with its mark (a triangle of arrows, a leaf, a bag).
export function labelCanvas(stream, size = 256) {
  if (typeof document === "undefined" || !document.createElement) return null;
  const c = document.createElement("canvas");
  if (!c || !c.getContext) return null;
  c.width = size; c.height = Math.round(size * 0.44);
  const g = c.getContext("2d");
  if (!g) return null;
  g.clearRect(0, 0, c.width, c.height);
  g.fillStyle = "rgba(255,255,255,0.92)";
  g.strokeStyle = "rgba(255,255,255,0.92)";
  g.lineWidth = size * 0.02;
  const cy = c.height * 0.38, mx = c.width / 2, r = c.height * 0.22;
  if (stream === "recycling") {
    for (let k = 0; k < 3; k += 1) {
      const a = -Math.PI / 2 + (k * 2 * Math.PI) / 3, b = a + (2 * Math.PI) / 3 - 0.45;
      g.beginPath(); g.arc(mx, cy, r, a + 0.2, b); g.stroke();
      const hx = mx + Math.cos(b) * r, hy = cy + Math.sin(b) * r;
      g.beginPath(); g.moveTo(hx + Math.cos(b + 2) * r * 0.35, hy + Math.sin(b + 2) * r * 0.35); g.lineTo(hx, hy); g.lineTo(hx + Math.cos(b - 1.2) * r * 0.35, hy + Math.sin(b - 1.2) * r * 0.35); g.stroke();
    }
  } else if (stream === "compost") {
    g.beginPath(); g.ellipse(mx, cy, r * 0.55, r, Math.PI / 5, 0, Math.PI * 2); g.fill();
  } else {
    g.beginPath(); g.moveTo(mx - r * 0.7, cy - r * 0.6); g.lineTo(mx + r * 0.7, cy - r * 0.6); g.lineTo(mx + r * 0.55, cy + r); g.lineTo(mx - r * 0.55, cy + r); g.closePath(); g.fill();
  }
  g.font = `bold ${Math.round(c.height * 0.3)}px Helvetica, Arial, sans-serif`;
  g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(STREAM_LABEL[stream] || String(stream).toUpperCase(), mx, c.height * 0.82);
  return c;
}

// ---- the public litter can -------------------------------------------------------------------

//: A public litter can (metres, standing at the origin, its opening to -z): a plinth, a body of
//: steel slats round a liner, a hooded top with the slot to throw into. ``parts.body`` takes the
//: can's colour; ``parts.trim`` the dark plinth, hood band and slot.
export function litterCanParts(THREE, { w = 0.56, h = 1.0 } = {}) {
  const s = sink(), half = w / 2;
  // The slats: 7 a side, a little apart, round the liner.
  const n = 7, gap = 0.012, slat = (w - 0.06 - gap * (n - 1)) / n, y0 = 0.08, y1 = h - 0.2;
  for (let i = 0; i < n; i += 1) {
    const a = -half + 0.03 + i * (slat + gap), b = a + slat;
    boxInto(s, a, y0, -half, b, y1, -half + 0.012);
    boxInto(s, a, y0, half - 0.012, b, y1, half);
    boxInto(s, -half, y0, a, -half + 0.012, y1, b);
    boxInto(s, half - 0.012, y0, a, half, y1, b);
  }
  // The liner inside (seen between the slats), and the bands top and bottom that hold them.
  boxInto(s, -half + 0.02, y0, -half + 0.02, half - 0.02, y1, half - 0.02);
  const body = geometryOf(THREE, s);
  const t = sink();
  boxInto(t, -half - 0.01, 0, -half - 0.01, half + 0.01, y0, half + 0.01);                // the plinth
  boxInto(t, -half - 0.015, y1, -half - 0.015, half + 0.015, y1 + 0.04, half + 0.015);    // the band under the hood
  boxInto(t, -half * 0.62, y1 + 0.06, -half - 0.02, half * 0.62, y1 + 0.15, -half + 0.01); // the slot (dark)
  const trim = geometryOf(THREE, t);
  const hood = loft(THREE, [
    { y: y1 + 0.04, w: w + 0.03, d: w + 0.03, r: 0.05 },
    { y: y1 + 0.17, w: w + 0.02, d: w + 0.02, r: 0.06 },
    { y: h - 0.005, w: w - 0.1, d: w - 0.1, r: 0.08 },
    { y: h, w: w - 0.16, d: w - 0.16, r: 0.06 },
  ], 4);
  return { body: mergeParts(THREE, [body, hood]), trim };
}

//: Geometries joined into one (positions, normals, uvs; non-indexed).
export function mergeParts(THREE, parts) {
  const flat = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  for (const g of flat) if (!g.getAttribute("normal")) g.computeVertexNormals();
  const total = flat.reduce((a, g) => a + g.getAttribute("position").count, 0);
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), uv = new Float32Array(total * 2);
  let o = 0;
  for (const g of flat) {
    const p = g.getAttribute("position"), n = g.getAttribute("normal"), u = g.getAttribute("uv");
    pos.set(p.array, o * 3); nor.set(n.array, o * 3);
    if (u) uv.set(u.array, o * 2);
    o += p.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return g;
}
