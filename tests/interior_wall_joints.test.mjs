// Walls meeting at a joint never lie face on face (docs/inferred-interiors/renderer.mjs wall(),
// docs/100 part 4): two surfaces in one plane over the same patch fight for its pixels and
// flicker. A wall carrying on past a joint meets the next end to end; an end closing a corner
// stops just inside the face it closes against.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";
import { buildInferredHouse } from "../docs/inferred-interiors/renderer.mjs";

const rect = (x0, z0, x1, z1) => ({ type: "Polygon", coordinates: [[[x0, z0], [x1, z0], [x1, z1], [x0, z1], [x0, z0]]] });
const line = (...c) => ({ type: "LineString", coordinates: c });

function house() {
  const materials = { floor: "#b9ad96", wall: "#ddd5c4", wood: "#927457" };
  const room = (id, p) => ({ id, kind: "bedroom", polygon: p, materials });
  return {
    schema: "kerbside.inferred_house/1", id: "joints", units: "metres",
    style: { walls: ["#ddd5c4"], wood: "#927457", fabric: "#6b8b7a", metal: "#747d79", stone: "#c6c4b6" },
    stairs: [], ramps: [], envelope: { windows: [] },
    storeys: [{
      level: 0, elevation_m: 0, height_m: 3, footprint: rect(0, 0, 10, 8), inside: rect(0, 0, 10, 8), slab_holes: [],
      rooms: [room("a", rect(0, 0, 5, 4)), room("b", rect(5, 0, 10, 4)), room("c", rect(0, 4, 10, 8))],
      // A partition in two pieces in a line (x = 0..5 and 5..10 at z = 4), and one meeting it in a T.
      walls: [
        { segment: line([0, 4], [5, 4]), thickness_m: 0.1, height_m: 3 },
        { segment: line([5, 4], [10, 4]), thickness_m: 0.1, height_m: 3 },
        { segment: line([5, 0], [5, 4]), thickness_m: 0.1, height_m: 3 },
      ],
      objects: [], openings: [],
    }],
  };
}

const area2 = (p) => { let s = 0; for (let i = 0; i < p.length; i += 1) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length]; s += x1 * y2 - x2 * y1; } return s / 2; };
const ccw = (t) => (area2(t) < 0 ? [...t].reverse() : t);
function overlap(subject, clipper) {
  let out = subject;
  for (let i = 0; i < clipper.length && out.length; i += 1) {
    const [ax, ay] = clipper[i], [bx, by] = clipper[(i + 1) % clipper.length], inp = out; out = [];
    const side = ([x, y]) => (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    for (let j = 0; j < inp.length; j += 1) {
      const P = inp[j], Q = inp[(j + 1) % inp.length], sp = side(P), sq = side(Q);
      if (sp >= -1e-12) out.push(P);
      if ((sp >= -1e-12) !== (sq >= -1e-12)) { const t = sp / (sp - sq); out.push([P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t]); }
    }
  }
  return out.length >= 3 ? Math.abs(area2(out)) : 0;
}

/** Same-facing coplanar overlap, m², between distinct wall meshes of a group, that can be seen.
 *  (``storeysOnly``: only what hangs under a storey group -- the walls, not the furniture.) */
function faceOnFace(group, storeysOnly = false) {
  const tris = [];
  group.updateMatrixWorld(true);
  group.traverse((o) => {
    if (!o.isMesh || o.userData?.surface === "subfloor" || o.userData?.surface === "ceiling" || o.userData?.roomId) return;
    if (storeysOnly && !o.parent?.name?.startsWith("storey:")) return;
    const g = o.geometry, P = g.attributes.position, I = g.index, n = I ? I.count : P.count;
    for (let i = 0; i + 2 < n; i += 3) {
      const v = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(P, I ? I.getX(i + k) : i + k).applyMatrix4(o.matrixWorld));
      const nn = new THREE.Vector3().subVectors(v[1], v[0]).cross(new THREE.Vector3().subVectors(v[2], v[0]));
      if (nn.length() < 1e-6) continue;
      nn.normalize();
      if (Math.abs(nn.y) > 0.9) continue; // tops of walls run into the ceiling
      // An end (the box's own x faces) against another end lies inside the joint the two close.
      const local = nn.clone().applyQuaternion(o.getWorldQuaternion(new THREE.Quaternion()).invert());
      tris.push({ o, v, n: nn, d: nn.dot(v[0]), end: Math.abs(local.x) > 0.9 });
    }
  });
  let total = 0;
  const buckets = new Map();
  for (const t of tris) { const k = `${Math.round(t.n.x * 50)},${Math.round(t.n.z * 50)},${Math.round(t.d / 0.002)}`; (buckets.get(k) || buckets.set(k, []).get(k)).push(t); }
  for (const L of buckets.values()) for (let i = 0; i < L.length; i += 1) for (let j = i + 1; j < L.length; j += 1) {
    const a = L[i], b = L[j];
    if (a.o === b.o || (a.end && b.end) || a.n.dot(b.n) < 0.999 || Math.abs(a.d - b.d) > 5e-4) continue;
    const u = new THREE.Vector3(0, 1, 0).cross(a.n).normalize(), w = a.n.clone().cross(u);
    total += overlap(ccw(a.v.map((p) => [p.dot(u), p.dot(w)])), ccw(b.v.map((p) => [p.dot(u), p.dot(w)])));
  }
  return total;
}

test("the overlap measure finds two walls laid face on face", () => {
  const g = new THREE.Group(), m = new THREE.MeshBasicMaterial();
  const a = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 0.1), m), b = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 0.1), m);
  b.position.x = 1; g.add(a, b);
  assert.ok(faceOnFace(g) > 1.9, "two 2 m boxes overlapping by 1 m share two 1 m² faces");
});

test("partitions in a line, in a T and at the outside corners never lie face on face", () => {
  const built = buildInferredHouse(THREE, house(), { wallHeight: 2.6, exterior: true });
  const group = built.group || built;
  assert.ok(group.isObject3D, "the house comes back as a group");
  // (Before: 8 m², at every joint. Ends meeting ends are left out: those lie inside the joint.)
  const m2 = faceOnFace(group);
  assert.ok(m2 < 0.01, `walls overlapping face on face: ${m2.toFixed(3)} m²`);
});

// The engine's own layouts give two walls along one line over the same stretch (38 such pairs in
// the eight sample houses): drawn as they came, 525 m² of wall lay face on face.
test("the sample houses' walls are each drawn once", () => {
  const stub = new Proxy(function () {}, { get: (t, k) => (k === "measureText" ? () => ({ width: 10 }) : k === "getImageData" ? (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : k === "createLinearGradient" || k === "createRadialGradient" || k === "createPattern" ? () => ({ addColorStop() {} }) : stub), set: () => true, apply: () => stub });
  const had = globalThis.document;
  globalThis.document = { createElement: () => ({ width: 1, height: 1, style: {}, getContext: () => stub, toDataURL: () => "" }) };
  try {
    const dir = new URL("../docs/inferred-interiors/", import.meta.url);
    const files = fs.readdirSync(dir).filter((f) => /^osm-\d+\.json$/.test(f));
    assert.ok(files.length >= 4);
    for (const f of files) {
      const built = buildInferredHouse(THREE, JSON.parse(fs.readFileSync(new URL(f, dir), "utf8")), { wallHeight: 4.5, exterior: false, loadAsset: () => Promise.reject(new Error("none")) });
      const m2 = faceOnFace(built.group || built, true);
      assert.ok(m2 < 4, `${f}: ${m2.toFixed(2)} m² of wall face on face`);
    }
  } finally { globalThis.document = had; }
});
