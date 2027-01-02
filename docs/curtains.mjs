// The curtains of every home (docs/230-homes.md): hanging cloth, never blinds. One rule for the windows near by, the far ones and
// the rooms behind them, worked out from the house's and the window's own ids, so that nothing changes as one comes nearer.
// A house keeps to one way: nearly two in three have all open, one in twelve all drawn, the rest some open and some part open; so
// of ten windows about seven stand open, two part open and one is drawn. Drawn to, they still show a hand's
// breadth less than the whole window: HEM_M of glass stays free at its very foot.
export const CLOTHS = ["linen_white", "linen_sand", "linen_grey", "linen_sage", "linen_rust", "herringbone_grey", "weave_oat", "weave_ochre", "gingham_blue", "stripe_blue", "stripe_sand", "damask_cream", "floral_green", "velvet_green", "velvet_navy"];
//: What each reads as from across the street.
export const CLOTH_COLOURS = { linen_white: 0xeeeae0, linen_sand: 0xd6c8ae, linen_grey: 0xa7aaa6, linen_sage: 0x98a58f, linen_rust: 0xb07f66, herringbone_grey: 0x8b9091, weave_oat: 0xd9ccb0, weave_ochre: 0xbda273, gingham_blue: 0xbccad3, stripe_blue: 0xa8b5be, stripe_sand: 0xd4c6b0, damask_cream: 0xded3bb, floral_green: 0x8b9c86, velvet_green: 0x4b6352, velvet_navy: 0x3a4860 };
//: How far a window's curtains may stand open: a share of its width.
export const STEPS = [0.2, 0.35, 0.5, 0.7];
export const HEM_M = 0.045, TILE_M = 0.62, ROD_UP_M = 0.09, FOLD_M = 0.15;
const hash = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0; h = Math.imul(h ^ (h >>> 13), 3266489917) >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32; };

//: A house's way with its curtains: {habit: "drawn"|"open"|"mixed", cloths: [one or two]}.
export function habitOf(house) {
  const id = String(house).replace(/^osm-/, ""), h = hash(`${id}:habit`), a = Math.floor(hash(`${id}:cloth`) * CLOTHS.length), b = Math.floor(hash(`${id}:cloth2`) * CLOTHS.length);
  const habit = h < 0.08 ? "drawn" : h < 0.7 ? "open" : "mixed";
  return { habit, cloths: habit === "drawn" || hash(`${id}:one`) < 0.55 || a === b ? [CLOTHS[a]] : [CLOTHS[a], CLOTHS[b]] };
}
//: One window's: {cloth, open}: ``open`` 0 drawn, 1 wide open, else one of STEPS. Windows of one shape in a house hang the same
//: cloth; in a house with two, the wide ones have the second.
export const WIDE_M = 1.75, SMALL_M = 0.85;
export function curtainOf(house, w, h, key) {
  if (w < 0.35 || h < 0.5) return null;
  const { habit, cloths } = habitOf(house), cloth = cloths[w >= WIDE_M ? cloths.length - 1 : 0];
  if (habit === "drawn") return { cloth, open: 0 };
  if (habit === "open") return { cloth, open: 1 };
  const k = hash(`${String(house).replace(/^osm-/, "")}:${String(key).replace(/^osm-/, "")}`);
  const n = w < SMALL_M ? 0.1 : 0.3; // (a small window is a bath's or a bedroom's: more often part drawn)
  return { cloth, open: k < n ? 1 : k > 0.94 ? 0 : STEPS[Math.floor(((k - n) / (0.94 - n)) * 3.999)] };
}
//: The same as one number from 0 to 1, in 1024ths, as the page's windows carry it (module 07 dressWindows, the far windows'
//: shader in module 02): the cloth, and sixteen times how far it is open; NOTHING where nothing hangs.
export const OPENS = [0, ...STEPS, 1], NOTHING = 1023 / 1024;
export const pickOf = (c) => (c ? (CLOTHS.indexOf(c.cloth) + 16 * OPENS.indexOf(c.open)) / 1024 : NOTHING);
export function ofPick(pick) { const n = Math.floor(pick * 1024 + 0.5), cloth = CLOTHS[n % 16], open = OPENS[Math.floor(n / 16)]; return cloth && open !== undefined ? { cloth, open } : null; }
//: The two lengths over a window ``w`` wide, in its own u from its left side: [from, to] each.
export function lengths(w, open) {
  // Wide open: two bundles of a sixth of the width each, two thirds of it beside the glass.
  const aside = Math.min(0.3, Math.max(0.12, w * 0.11)), over = Math.min(0.12, Math.max(0.04, w * 0.06));
  if (open >= 1) return [[-aside, over], [w - over, w + aside]];
  const each = (w * (1 - open)) / 2 + (open ? 0 : 0.03);
  return [[-0.09, each], [w - each, w + 0.09]];
}
//: One length's cloth: a grid that runs in folds, as plain arrays (x along, y up, z into the room).
export function foldedLength(x0, x1, high, full, seed = 0) {
  const wide = x1 - x0, folds = Math.max(2, Math.round(full / FOLD_M)), per = 6, pitch = wide / folds, deep = Math.min(0.05, Math.max(0.03, Math.sqrt(Math.max(0.0001, (FOLD_M * 0.95) ** 2 - pitch ** 2)) * 0.42)), rows = [0, 0.06, 0.5, 1], n = folds * per;
  const pos = [], uv = [], idx = [], shade = []; let along = 0;
  for (let i = 0; i <= n; i += 1) {
    const t = i / n, a = (i / per) * 2 * Math.PI, wob = 1 + 0.3 * Math.sin(i * 0.37 + seed * 9) * Math.cos(i * 0.11 + seed);
    for (const r of rows) { const spread = 0.55 + 0.45 * Math.min(1, r * 2.2); const fall = 0.5 * (1 + Math.sin(a)); shade.push(0.5 + 0.5 * fall * (1 - 0.12 * r)); pos.push(x0 + wide * t + pitch * 0.16 * Math.sin(a * 0.5 + seed * 4) * r + (r > 0.1 ? 0.006 * Math.sin(i * 1.3 + seed * 5 + r * 3) : 0), high * (1 - r), Math.sin(a) * deep * spread * wob); uv.push(along / TILE_M, (high * (1 - r)) / TILE_M); }
    along += Math.hypot(wide / n, deep * 0.9);
  }
  for (let i = 0; i < n; i += 1) for (let r = 0; r + 1 < rows.length; r += 1) { const a = i * rows.length + r, b = a + rows.length; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  return { pos, uv, idx, shade };
}
const loaded = new Map();
//: A cloth's material, shared by every window that hangs it.
export function clothMaterial(THREE, name, base) {
  const key = `${name}|${base}`; if (loaded.has(key)) return loaded.get(key);
  const m = new THREE.MeshStandardMaterial({ color: base ? 0xffffff : CLOTH_COLOURS[name], roughness: 0.96, metalness: 0, side: THREE.DoubleSide, vertexColors: true });
  if (base) { const t = new THREE.TextureLoader().load(new URL(`curtains/${name}.jpg`, base).href); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; m.map = t; }
  loaded.set(key, m); return m;
}
//: The curtains of one window as a group: in its own u (right), y (up) and z (into the room), its foot at y = 0.
//: ``shut``: before a room nobody can get to (the plan says so) they are always drawn.
//: ``pick``: what hangs there is known already.
export function curtainGroup(THREE, { w, h, house, key, base, rod = true, shut = false, pick = null }) {
  const c = pick === null ? curtainOf(house, w, h, key) : ofPick(pick); if (!c) return null; if (shut) c.open = 0;
  const group = new THREE.Group(), high = h + ROD_UP_M - HEM_M, mat = clothMaterial(THREE, c.cloth, base), full = (w / 2 + 0.12) * 1.9;
  for (const [i, [a, b]] of lengths(w, c.open).entries()) {
    const f = foldedLength(a, b, high, full, i + w), g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(f.pos, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(f.shade.flatMap((v) => [v, v, v]), 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(f.uv, 2)); g.setIndex(f.idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat); m.position.y = HEM_M; m.castShadow = m.receiveShadow = true; m.name = `curtain:${c.cloth}`; m.userData = { surface: "curtain", cloth: c.cloth, open: c.open }; group.add(m);
  }
  if (rod) { const r = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, w + 0.5, 8), new THREE.MeshStandardMaterial({ color: 0x3a3632, roughness: 0.45, metalness: 0.5 })); r.rotation.z = Math.PI / 2; r.position.set(w / 2, h + ROD_UP_M + 0.005, 0); r.name = "curtain:rod"; r.userData = { surface: "curtain_rod" }; group.add(r); }
  group.userData = { surface: "curtains", ...c }; return group;
}
