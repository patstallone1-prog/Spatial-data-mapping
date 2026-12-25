// Pictures without a graphics card: three.js groups and GLB files drawn with a small depth buffer, to
// look at a store's room or a model before it goes to Unreal. Run from node; needs tools/unreal's packages.
//
//   node tools/dev/raster.mjs out.jpg <px a picture> <yaw> <pitch> model.glb ...
//
// ``modelLoader(root)``: loadModel(path or url) for the page's kits (shelf-kit.mjs, store-kit.mjs) in node.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const need = createRequire(resolve(ROOT, "tools/unreal/package.json"));
const get = (name) => import(pathToFileURL(need.resolve(name)).href);
export const THREE = await import(pathToFileURL(resolve(dirname(need.resolve("three")), "three.module.js")).href);
const { GLTFLoader } = await get("three/examples/jsm/loaders/GLTFLoader.js"), { MeshoptDecoder } = await get("three/examples/jsm/libs/meshopt_decoder.module.js");
const canvasLib = need("@napi-rs/canvas");
globalThis.self ??= globalThis;
globalThis.ProgressEvent ??= class { constructor(type, o) { Object.assign(this, { type }, o); } };

const picture = async (bytes, most = 512) => {
  const im = await canvasLib.loadImage(bytes), k = Math.min(1, most / Math.max(im.width, im.height)), c = canvasLib.createCanvas(Math.max(1, Math.round(im.width * k)), Math.max(1, Math.round(im.height * k)));
  c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
  return c;
};
//: loadModel(path): a model of docs/ (or an absolute path, or one of the public store's kept in build/store-cache).
export function modelLoader(root = resolve(ROOT, "docs")) {
  return async (url) => {
    const file = String(url).startsWith("/") && !String(url).startsWith("/store/") ? String(url) : resolve(root, String(url));
    const bytes = readFileSync(file), folder = dirname(file);
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).register(() => ({ name: "EXT_texture_webp" })).register((parser) => {
      parser.loadTexture = async (index) => {
        const j = parser.json, d = j.textures[index], image = j.images?.[d.source ?? d.extensions?.EXT_texture_webp?.source];
        const t = new THREE.Texture(); t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping;
        try {
          t.image = await picture(image.bufferView !== undefined ? Buffer.from(await parser.getDependency("bufferView", image.bufferView)) : image.uri.startsWith("data:") ? Buffer.from(image.uri.split(",")[1], "base64") : readFileSync(resolve(folder, decodeURIComponent(image.uri))));
        } catch { t.image = { width: 1, height: 1 }; }
        return t;
      };
      return { name: "pictures" };
    });
    const whole = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    if (!file.endsWith(".gltf")) return loader.parseAsync(whole, "");
    const j = JSON.parse(bytes.toString("utf8"));
    for (const b of j.buffers || []) if (!b.uri.startsWith("data:")) b.uri = `data:application/octet-stream;base64,${readFileSync(resolve(folder, decodeURIComponent(b.uri))).toString("base64")}`;
    return loader.parseAsync(JSON.stringify(j), "");
  };
}

const pixels = new WeakMap();
const texels = (t) => {
  const im = t?.image;
  if (!im?.getContext) return null;
  if (!pixels.has(im)) { const g = im.getContext("2d"); pixels.set(im, { w: im.width, h: im.height, d: g.getImageData(0, 0, im.width, im.height).data }); }
  return pixels.get(im).d ? pixels.get(im) : null;
};
const LIN = Float32Array.from({ length: 256 }, (_, i) => Math.pow(i / 255, 2.2));

//: ``root`` drawn from ``eye`` to ``at`` ([x, y, z]) as a canvas; ``wide``: metres across (a flat view), else ``fov`` degrees.
//: ``cut(x, y, z)``: false for what is left out (a triangle by its middle): a ceiling, the wall in the way.
export function draw(root, { eye, at, w = 960, h = 600, wide = 0, fov = 60, cut = null, back = [205, 205, 205] }) {
  const Z = new Float32Array(w * h).fill(Infinity), out = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i += 1) { out[i * 4] = back[0]; out[i * 4 + 1] = back[1]; out[i * 4 + 2] = back[2]; out[i * 4 + 3] = 255; }
  const F = new THREE.Vector3(...at).sub(new THREE.Vector3(...eye)).normalize(), X = new THREE.Vector3().crossVectors(F, new THREE.Vector3(0, 1, 0)).normalize(), U = new THREE.Vector3().crossVectors(X, F);
  const S = wide ? w / wide : w / 2 / Math.tan(fov * Math.PI / 360), near = 0.05;
  const see = (p) => { const x = p.x - eye[0], y = p.y - eye[1], z = p.z - eye[2], d = x * F.x + y * F.y + z * F.z, k = wide ? S : S / Math.max(d, 1e-6); return [w / 2 + (x * X.x + y * X.y + z * X.z) * k, h / 2 - (x * U.x + y * U.y + z * U.z) * k, d]; };
  root.updateMatrixWorld(true);
  const jobs = [];
  root.traverseVisible((o) => { if (o.isMesh && o.geometry?.attributes.position) jobs.push(o); });
  const clear = (o) => { const m = Array.isArray(o.material) ? o.material[0] : o.material; return m?.transparent && m.opacity < 0.95; };
  jobs.sort((a, b) => clear(a) - clear(b));
  const M = new THREE.Matrix4(), I = new THREE.Matrix4(), tint = new THREE.Color(), light = new THREE.Vector3(0.35, 0.8, 0.5).normalize();
  for (const o of jobs) {
    const g = o.geometry, P = g.attributes.position, uv = g.attributes.uv, col = g.attributes.color, ix = g.index, m = Array.isArray(o.material) ? o.material[0] : o.material;
    const tx = texels(m.map), c0 = m.color || { r: 0.7, g: 0.7, b: 0.7 }, alpha = m.transparent ? m.opacity : 1, count = ix ? ix.count : P.count;
    const T = m.map?.matrix && m.map.matrixAutoUpdate !== false && (m.map.repeat.x !== 1 || m.map.repeat.y !== 1) ? [m.map.repeat.x, m.map.repeat.y] : [1, 1];
    for (let n = 0; n < (o.isInstancedMesh ? o.count : 1); n += 1) {
      tint.set(0xffffff); if (o.isInstancedMesh && o.instanceColor) o.getColorAt(n, tint);
      M.copy(o.matrixWorld); if (o.isInstancedMesh) { o.getMatrixAt(n, I); M.multiply(I); }
      const W = Array.from({ length: P.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(P, i).applyMatrix4(M)), V = W.map(see);
      const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), nn = new THREE.Vector3();
      for (let t = 0; t + 2 < count; t += 3) {
        const [i, j, k] = [0, 1, 2].map((q) => (ix ? ix.getX(t + q) : t + q)), a = V[i], b = V[j], c = V[k];
        if (a[2] < near || b[2] < near || c[2] < near) continue;
        if (cut && !cut((W[i].x + W[j].x + W[k].x) / 3, (W[i].y + W[j].y + W[k].y) / 3, (W[i].z + W[j].z + W[k].z) / 3, o)) continue;
        const A = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        if (Math.abs(A) < 1e-7) continue;
        nn.crossVectors(e1.subVectors(W[j], W[i]), e2.subVectors(W[k], W[i])).normalize();
        const facing = nn.dot(F) > 0 ? -1 : 1, sh = 0.5 + 0.5 * Math.max(0, nn.dot(light) * facing);
        const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), x1 = Math.min(w - 1, Math.ceil(Math.max(a[0], b[0], c[0]))), y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), y1 = Math.min(h - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
        const kr = (col ? col.getX(i) * c0.r : c0.r) * tint.r, kg = (col ? col.getY(i) * c0.g : c0.g) * tint.g, kb = (col ? col.getZ(i) * c0.b : c0.b) * tint.b;
        for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) {
          const px = x + 0.5, py = y + 0.5, w1 = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / A, w2 = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / A, w3 = 1 - w1 - w2;
          if (w1 < 0 || w2 < 0 || w3 < 0) continue;
          const d = wide ? w1 * a[2] + w2 * b[2] + w3 * c[2] : 1 / (w1 / a[2] + w2 / b[2] + w3 / c[2]), q = y * w + x;
          if (d >= Z[q]) continue;
          let r = kr, gg = kg, bb = kb, al = alpha;
          if (tx && uv) {
            const p1 = wide ? w1 : w1 * d / a[2], p2 = wide ? w2 : w2 * d / b[2], p3 = wide ? w3 : w3 * d / c[2];
            let u = (p1 * uv.getX(i) + p2 * uv.getX(j) + p3 * uv.getX(k)) * T[0], v = (p1 * uv.getY(i) + p2 * uv.getY(j) + p3 * uv.getY(k)) * T[1];
            if (m.map.flipY) v = 1 - v;
            u -= Math.floor(u); v -= Math.floor(v);
            if (!(u >= 0 && v >= 0)) continue;
            const s = (Math.min(tx.h - 1, Math.floor(v * tx.h)) * tx.w + Math.min(tx.w - 1, Math.floor(u * tx.w))) * 4;
            if (m.alphaTest > 0 && tx.d[s + 3] / 255 < m.alphaTest) continue;
            if (m.transparent) al *= tx.d[s + 3] / 255;
            r *= LIN[tx.d[s]]; gg *= LIN[tx.d[s + 1]]; bb *= LIN[tx.d[s + 2]];
          }
          if (al < 0.03) continue;
          if (al > 0.6) Z[q] = d;
          const put = (f, v0) => { out[q * 4 + f] = out[q * 4 + f] * (1 - al) + al * 255 * Math.pow(Math.min(1, v0 * sh), 1 / 2.2); };
          put(0, r); put(1, gg); put(2, bb);
        }
      }
    }
  }
  const canvas = canvasLib.createCanvas(w, h), g2 = canvas.getContext("2d"), id = g2.createImageData(w, h);
  id.data.set(out); g2.putImageData(id, 0, 0);
  return canvas;
}
//: Canvases side by side with a word on each, as a JPEG's bytes.
export function sheet(pictures, cols = 3) {
  const w = pictures[0][1].width, h = pictures[0][1].height, c = canvasLib.createCanvas(w * Math.min(cols, pictures.length), h * Math.ceil(pictures.length / cols)), g = c.getContext("2d");
  pictures.forEach(([name, p], n) => { const x = (n % cols) * w, y = Math.floor(n / cols) * h; g.drawImage(p, x, y); g.fillStyle = "#c00"; g.font = "15px Helvetica"; g.fillText(name, x + 6, y + 18); });
  return c.toBuffer("image/jpeg", 85);
}
//: A model on its own, seen whole.
export function portrait(object, px, yaw = 25, pitch = 12) {
  const box = new THREE.Box3().setFromObject(object), mid = box.getCenter(new THREE.Vector3()), r = box.getSize(new THREE.Vector3()).length() / 2, y = yaw * Math.PI / 180, p = pitch * Math.PI / 180;
  return draw(object, { eye: [mid.x + Math.sin(y) * Math.cos(p) * r * 4, mid.y + Math.sin(p) * r * 4, mid.z + Math.cos(y) * Math.cos(p) * r * 4], at: mid.toArray(), wide: r * 2.1, w: px, h: Math.round(px * 0.8) });
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [out, px, yaw, pitch, ...files] = process.argv.slice(2), load = modelLoader(), list = [];
  for (const f of files) {
    try { const o = (await load(resolve(f))).scene, s = new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3()); list.push([`${f.split("/").pop().replace(/\.gl(b|tf)$/, "")} ${s.toArray().map((v) => v.toFixed(2)).join("x")}`, portrait(o, +px, +yaw, +pitch)]); } catch (e) { console.warn(f, String(e).slice(0, 160)); }
  }
  writeFileSync(out, sheet(list, 4));
}
