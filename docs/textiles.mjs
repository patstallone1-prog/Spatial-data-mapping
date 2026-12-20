// Rugs and paintings from the owner's own Spawn world (docs/interior-assets/textiles): two sheets
// of four -- the rugs a Persian medallion, a colour-block wool, a floral and a Moroccan diamond
// weave; the paintings a coast in oils, an abstract of arcs, a rainy boulevard at dusk and a still
// life of peaches. Each piece is one quarter of its sheet: a material reads its quarter through
// the texture's offset and repeat, so the four share one image.

export const RUGS = ["persian", "colour_block", "floral", "diamond"];
export const PAINTINGS = ["coast", "arcs", "boulevard", "still_life"];
const SHEETS = { rugs: "textiles/rugs.jpg", paintings: "textiles/paintings.jpg" };

const images = new Map(), materials = new Map();
function sheet(THREE, base, which) {
  const url = new URL(SHEETS[which], base).href;
  if (!images.has(url)) {
    const t = new THREE.TextureLoader().load(url);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    images.set(url, t);
  }
  return images.get(url);
}
//: The material of piece ``index`` (0-3) of ``which`` ("rugs" or "paintings"), read from ``base``
//: (the URL of interior-assets/): the sheet's quarter on a face whose uv runs 0-1.
export function textileMaterial(THREE, base, which, index) {
  const key = `${base}|${which}|${index & 3}`;
  if (!materials.has(key)) {
    const t = sheet(THREE, base, which).clone();
    t.repeat.set(0.5, 0.5);
    // (Quarters: 0 top left, 1 top right, 2 bottom left, 3 bottom right; uv's v runs up.)
    t.offset.set((index & 1) * 0.5, (index & 2) ? 0 : 0.5);
    t.needsUpdate = true;
    materials.set(key, new THREE.MeshStandardMaterial({ map: t, roughness: which === "rugs" ? 0.98 : 0.8 }));
  }
  return materials.get(key);
}
//: A rug: a thin slab ``w`` x ``d`` with the rug's face on top and its edge in the rug's own colour.
export function rugMesh(THREE, base, index, w, d, h = 0.012) {
  const face = textileMaterial(THREE, base, "rugs", index);
  const edge = new THREE.MeshStandardMaterial({ color: [0x6b2a1c, 0xd8cdb6, 0x23304a, 0xe6dfd0][index & 3], roughness: 1 });
  // Box faces: +x, -x, +y (the top), -y, +z, -z.
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [edge, edge, face, edge, edge, edge]);
  mesh.position.y = h / 2;
  mesh.receiveShadow = true;
  return mesh;
}
