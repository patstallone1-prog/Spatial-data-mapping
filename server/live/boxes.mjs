// Just enough of three.js for the city's own scenes to run where nothing is drawn, and what they
// would have drawn as a list of boxes for Unreal (docs/167-unreal-systems.md).
//
// The police (docs/city/police.mjs), the ambulance's crew and the tow trucks (crash-scene.mjs) build
// what they need of the scene themselves -- a door swung open, the stretcher and its legs, the light
// bars, the cuffs -- from boxes, planes and glows. Rather than say all that again for Unreal, they are
// given these classes in three's place, and ``boxesOf(group)`` reads off what stands where.
class Vec {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  setScalar(s) { return this.set(s, s, s); }
  copy(v) { return this.set(v.x, v.y, v.z); }
}
class Colour {
  constructor(hex = 0xffffff) { this.set(hex); }
  set(hex) { this.r = ((hex >> 16) & 255) / 255; this.g = ((hex >> 8) & 255) / 255; this.b = (hex & 255) / 255; return this; }
  setRGB(r, g, b) { this.r = r; this.g = g; this.b = b; return this; }
  get hex() { return `#${[this.r, this.g, this.b].map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0")).join("")}`; }
}
class Object3D {
  constructor() { this.position = new Vec(); this.rotation = new Vec(); this.scale = new Vec(1, 1, 1); this.visible = true; this.children = []; this.parent = null; this.userData = {}; }
  add(...list) { for (const o of list) { o.parent?.remove(o); o.parent = this; this.children.push(o); } return this; }
  remove(...list) { for (const o of list) { const i = this.children.indexOf(o); if (i >= 0) { this.children.splice(i, 1); o.parent = null; } } return this; }
  removeFromParent() { this.parent?.remove(this); return this; }
  traverse(fn) { fn(this); for (const c of [...this.children]) c.traverse(fn); }
  lookAt(x, y, z) { this.rotation.y = Math.atan2(x - this.position.x, z - this.position.z); }
  rotateY(a) { this.rotation.y += a; return this; }
}
class Material { constructor(o = {}) { Object.assign(this, o); this.color = new Colour(o.color ?? 0xffffff); this.opacity = o.opacity ?? 1; } dispose() {} }
class Glow extends Material { constructor(o) { super(o); this.lit = true; } }
class Geometry { constructor(size) { this.size = size; this.at = new Vec(); } translate(x, y, z) { this.at.set(this.at.x + x, this.at.y + y, this.at.z + z); return this; } dispose() {} }
class Mesh extends Object3D { constructor(geometry, material) { super(); this.geometry = geometry; this.material = material; } }

export const THREE = {
  Group: Object3D, Object3D, Mesh, Sprite: class extends Mesh { constructor(m) { super(new Geometry(null), m); } }, Color: Colour, Vector3: Vec,
  BoxGeometry: class extends Geometry { constructor(x, y, z) { super([x, y, z]); } },
  PlaneGeometry: class extends Geometry { constructor(x, y) { super([x, y, 0.01]); } },
  CylinderGeometry: class extends Geometry { constructor(a, b, h) { super([a * 2, h, a * 2]); } },
  TorusGeometry: class extends Geometry { constructor(r, t) { super([r * 2, r * 2, t * 2]); } },
  MeshStandardMaterial: Material, MeshLambertMaterial: Material, MeshPhysicalMaterial: Material, MeshBasicMaterial: Glow, SpriteMaterial: Glow,
  CanvasTexture: class { dispose() {} }, DoubleSide: 2, AdditiveBlending: 2,
};

const r3 = (v) => Math.round(v * 1000) / 1000 + 0;
//: What ``group`` holds, as boxes in the page's metres: {id, x, y, z (the middle), yaw, sx, sy, sz,
//: colour, lit (0: a surface; to 1: a lamp that bright)}. Turned about the upright only, as the scenes
//: turn them. ``y`` is over the ground there (the sidecar's ground is flat: Unreal has the real one).
export function boxesOf(group, most = 160) {
  const out = [];
  const walk = (o, x, y, z, yaw, k) => {
    if (!o.visible || out.length >= most) return;
    const c = Math.cos(yaw), s = Math.sin(yaw), p = o.position;
    const X = x + p.x * c + p.z * s, Y = y + p.y, Z = z - p.x * s + p.z * c, A = yaw + o.rotation.y;
    if (o.geometry?.size) {
      const g = o.geometry, [w, h, d] = g.size, S = o.scale, ca = Math.cos(A), sa = Math.sin(A), gx = g.at.x * S.x, gz = g.at.z * S.z, m = o.material;
      out.push({ id: `${k}`, x: r3(X + gx * ca + gz * sa), y: r3(Y + g.at.y * S.y), z: r3(Z - gx * sa + gz * ca), yaw: r3(A), sx: r3(w * S.x), sy: r3(h * S.y), sz: r3(d * S.z), colour: m.color.hex, lit: m.lit ? r3(m.opacity) : 0 });
    }
    o.children.forEach((q, i) => walk(q, X, Y, Z, A, `${k}.${i}`));
  };
  group.children.forEach((q, i) => walk(q, 0, 0, 0, 0, i));
  return out;
}
