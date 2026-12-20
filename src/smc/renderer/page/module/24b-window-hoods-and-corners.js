// ---------------------------------------------------------------------------------------------
// Window hoods and corner posts: the two profiles from the owner's Spawn world ("dripstone"),
// drawn here as three.js geometry.
//
// The hood over a window head: a section swept along the head and returned at both ends to the
// wall. Its bed is recessed into the wall, the face stands out, the drip is folded under, and the
// cap slopes back to the wall. A corner post wraps the outside corner where two walls meet, in one
// section with a bead on the arris. It covers the seam the two wall boxes leave, so a corner reads
// as built, not as two slabs meeting. Both are baked into world space: the shell batches them
// with the rest of the front.
// ---------------------------------------------------------------------------------------------

//: The hood's section, bottom to top: [height (of h), projection (of d, or metres when below 0),
//: extra half-width (m), which finish]. The first ring is at the wall, under the bed.
const HOOD_SECTION = [[0, -0.014, -0.036, null], [0, 0.74, -0.036, "shade"], [0.15, 0.74, -0.036, "shade"],
  [0.21, 0.83, 0, "face"], [0.69, 0.83, 0, "face"], [0.73, 1, 0.027, "shade"], [0.88, 1, 0.027, "cap"],
  [0.94, -1, 0.014, "cap"], [1, -0.014, 0.014, "cap"]];
const TRIM_FINISHES = ["face", "shade", "cap"];
//: A hood ``w`` wide, standing ``d`` out and ``h`` tall: geometry in its own frame (x along the
//: head, y up from the head, z out of the wall), one group per finish.
function hoodGeometry(w, d, h) {
  const R = w / 2, quads = { face: [], shade: [], cap: [] };
  let last = null;
  for (const [vh, pd, e, finish] of HOOD_SECTION) {
    const v = vh * h, p = pd === -1 ? d - 0.014 : pd < 0 ? pd : pd * d, u = R + e, b = -0.014;
    const ring = [[-u, v, b], [-u, v, p], [u, v, p], [u, v, b]];
    if (last) for (let i = 0; i < 3; i += 1) {
      // (The returns only where the section stands out; no end face over one of the same place.)
      if (!((i === 1 || p > 0 || last[1][2] > b) && !(i !== 1 && last[0][1] === ring[0][1] && last[0][0] === ring[0][0]))) continue;
      quads[finish].push([last[i], ring[i], ring[i + 1], last[i + 1]]);
    }
    last = ring;
  }
  return trimGeometry(quads);
}
//: A corner post from ``y0`` to ``y1``: legs ``w`` along each wall, standing ``d`` out. Its frame:
//: the corner's arris at the origin, the two walls' faces the planes x = 0 and z = 0, the house in
//: x < 0, z < 0.
function cornerPostGeometry(y0, y1, w, d) {
  const a = [[-w, -0.021], [-w, d * 0.65], [-w + 0.016, d], [-0.069, d], [-0.053, d - 0.016], [-0.042, d - 0.016], [-0.033, d + 0.012]];
  const path = a.concat(a.slice().reverse().map(([u, v]) => [v, u]));
  const quads = { face: [], shade: [], cap: [] };
  for (let i = 1; i < path.length; i += 1) {
    const n = Math.min(i, path.length - i);
    const finish = n === 1 || n === 4 ? "shade" : n === 6 || n === 7 ? "cap" : "face";
    const p = (k, y) => [path[k][0], y, path[k][1]];
    quads[finish].push([p(i - 1, y0), p(i, y0), p(i, y1), p(i - 1, y1)]);
  }
  // Caps top and bottom, so the post is a solid seen from below a porch or above a parapet.
  for (const y of [y0, y1]) for (let i = 1; i < path.length - 1; i += 1)
    quads.shade.push([[path[0][0], y, path[0][1]], [path[i][0], y, path[i][1]], [path[i + 1][0], y, path[i + 1][1]], [path[i + 1][0], y, path[i + 1][1]]]);
  return trimGeometry(quads);
}
function trimGeometry(quads) {
  const positions = [], groups = [];
  for (const [index, finish] of TRIM_FINISHES.entries()) {
    const start = positions.length / 3;
    for (const [p0, p1, p2, p3] of quads[finish]) positions.push(...p0, ...p1, ...p2, ...p0, ...p2, ...p3);
    if (positions.length / 3 > start) groups.push([start, positions.length / 3 - start, index]);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  for (const [start, count, index] of groups) geometry.addGroup(start, count, index);
  // (Normals are taken once it is in place: flat per face from its winding, which is what a
  // two-sided material lights by, whichever way the frame turned it.)
  return geometry;
}
//: The three finishes of a trim material: the face itself, the shade under the drip (darker) and
//: the weathered cap (lighter). Both sides drawn: a section's faces are wound either way.
const trimFinishMaterials = new WeakMap();
function trimFinishes(material) {
  if (!trimFinishMaterials.has(material)) {
    const [face, shade, cap] = [1, 0.62, 1.12].map((k) => {
      const m = material.clone();
      m.side = THREE.DoubleSide;
      m.color.multiplyScalar(k);
      // (Known by its material once the shell has batched its pieces: batchHomeShell.)
      m.userData = { ...m.userData, houseTrim: true };
      return m;
    });
    trimFinishMaterials.set(material, [face, shade, cap]);
  }
  return trimFinishMaterials.get(material);
}
//: One mesh per finish (the shell batches its pieces by material), each with flat normals taken
//: where it stands.
const TRIM_STATS = { window_hood: 0, corner_post: 0 };
if (typeof window !== "undefined") window.kerbsideTrim = () => ({ ...TRIM_STATS });
function trimMeshes(geometry, material, trim) {
  TRIM_STATS[trim] += 1;
  const finishes = trimFinishes(material), position = geometry.attributes.position.array;
  return geometry.groups.map(({ start, count, materialIndex }) => {
    const part = new THREE.BufferGeometry();
    part.setAttribute("position", new THREE.Float32BufferAttribute(position.slice(start * 3, (start + count) * 3), 3));
    part.computeVertexNormals();
    const mesh = new THREE.Mesh(part, finishes[materialIndex]);
    mesh.userData = { surface: "house_trim", trim };
    return mesh;
  });
}
//: The hood over window ``o`` in a wall from ``a`` along (ux, uz) with its normal (nx, nz) (the
//: wall's outside is -n): the head's width plus its casings, its depth and height by the style.
const WINDOW_HOOD = { overhang: 0.26, d: 0.161, h: 0.24, lift: 0.006 };
function windowHoodMesh(a, ux, uz, nx, nz, o, material, { headTop = o.v + o.h, wider = 0 } = {}) {
  const geometry = hoodGeometry(o.w + WINDOW_HOOD.overhang + wider, WINDOW_HOOD.d, WINDOW_HOOD.h);
  const cu = o.u + o.w / 2;
  // Its frame: x along the wall, y up, z out (-n).
  const basis = new THREE.Matrix4().makeBasis(new THREE.Vector3(ux, 0, uz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-nx, 0, -nz));
  basis.setPosition(a[0] + ux * cu, headTop + WINDOW_HOOD.lift, a[1] + uz * cu);
  geometry.applyMatrix4(basis);
  return trimMeshes(geometry, material, "window_hood");
}
//: The corner post where the wall before (along (px, pz), outside (-pnx, -pnz)) turns into this
//: one at ``a`` (along (ux, uz), outside (-nx, -nz)), from ``y0`` to ``y1``. Only on an outside
//: corner within 10 degrees of square: an inside corner or a splay keeps its plain meeting.
const CORNER_POST = { w: 0.2, d: 0.085 };
//: How a house's outside corners are finished, by its cladding and its own way (the owner's
//: Spawn world varies it house to house: corner boards on timber, a slim bead on some render,
//: dressed quoins on others, nothing on brick, stone, glass or metal). ``board`` is CORNER_POST;
//: ``bead`` a narrow one; null none.
const CORNER_BEAD = { w: 0.09, d: 0.045 };
function cornerTrimKind(materialName, style, seed) {
  if (["glass", "metal", "brick", "stone"].includes(materialName)) return null;
  if (materialName === "stucco" || materialName === "concrete") {
    if (style?.quoins) return null;
    const h = Math.sin((seed + 3) * 12.9898) * 43758.5453;
    return h - Math.floor(h) < 0.45 ? "bead" : null;
  }
  return "board";
}
function cornerPostMesh(a, prev, here, y0, y1, material, size = CORNER_POST) {
  const out = [-here.nx, -here.nz], along = [here.ux, here.uz];
  // This frame's x: this wall's outside; its z: back along this wall. The wall before must arrive
  // along +x (its run ends at the corner going outward of this one), its outside +z.
  const arrives = prev.ux * out[0] + prev.uz * out[1], prevOut = -prev.nx * -along[0] + -prev.nz * -along[1];
  if (arrives < 0.985 || prevOut < 0.985) return null;
  const geometry = cornerPostGeometry(y0, y1, size.w, size.d);
  const basis = new THREE.Matrix4().makeBasis(new THREE.Vector3(out[0], 0, out[1]), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-along[0], 0, -along[1]));
  basis.setPosition(a[0], 0, a[1]);
  geometry.applyMatrix4(basis);
  return trimMeshes(geometry, material, "corner_post");
}
