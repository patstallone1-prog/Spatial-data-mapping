// A furniture model as few meshes as its looks need. The models in the room library come as they
// were drawn: a rug whose fringe is 47 meshes, a piano with a mesh a key. Each is a draw of its own
// in every room it stands in, and with the kits laid in every house the page drew thousands
// (2026-12-23). Here a model's parts are joined where they look the same; a part with no picture
// keeps its colour in its corners, so all plain parts of a like finish are one.

const kindOf = (m) => {
  const plain = !m.map && !m.normalMap && !m.roughnessMap && !m.metalnessMap && !m.emissiveMap && !m.alphaMap && !m.aoMap
    && !m.transparent && !(m.alphaTest > 0) && !(m.transmission > 0) && !(m.emissive && (m.emissive.r + m.emissive.g + m.emissive.b) * (m.emissiveIntensity ?? 1) > 0)
    && m.isMeshStandardMaterial === true;
  // (A tenth of roughness is not seen; a colour is.)
  if (plain) return { plain, key: `plain|${Math.round((m.roughness ?? 1) * 10)}|${Math.round((m.metalness ?? 0) * 10)}|${m.side}|${m.flatShading ? 1 : 0}|${m.type}` };
  return { plain, key: `own|${m.uuid}` };
};

/** ``root`` (a loaded model, never animated) with its meshes joined, in a new group in the root's own
 *  frame; ``root`` itself where nothing is to be gained or something in it may not be joined. */
export function joinedModel(THREE, root) {
  const parts = [];
  let whole = true;
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry;
    if (o.isSkinnedMesh || o.isInstancedMesh || o.visible === false || Array.isArray(o.material) || !g?.attributes?.position
        || Object.keys(g.morphAttributes || {}).length) whole = false;
    else parts.push(o);
  });
  if (!whole || parts.length < 2) return root;
  const groups = new Map();
  for (const o of parts) {
    const { key, plain } = kindOf(o.material), uv = !plain && !!o.geometry.attributes.uv;
    const k = `${key}|${uv ? 1 : 0}`;
    if (!groups.has(k)) groups.set(k, { plain, uv, parts: [] });
    groups.get(k).parts.push(o);
  }
  if (groups.size > parts.length * 0.7) return root;
  const out = new THREE.Group(), back = root.matrixWorld.clone().invert(), m = new THREE.Matrix4(), nm = new THREE.Matrix3(), v = new THREE.Vector3(), c = new THREE.Color();
  out.name = root.name;
  for (const { plain, uv, parts: list } of groups.values()) {
    let points = 0, corners = 0;
    for (const { geometry: g } of list) { points += g.attributes.position.count; corners += g.index ? g.index.count : g.attributes.position.count; }
    const position = new Float32Array(points * 3), normal = new Float32Array(points * 3), index = points > 65535 ? new Uint32Array(corners) : new Uint16Array(corners);
    const coloured = plain || list.some((o) => o.geometry.attributes.color && o.material.vertexColors);
    const colour = coloured ? new Float32Array(points * 3) : null, place = uv ? new Float32Array(points * 2) : null;
    let p = 0, q = 0;
    for (const o of list) {
      const g = o.geometry, a = g.attributes, n = a.position.count;
      if (!a.normal) g.computeVertexNormals();
      m.multiplyMatrices(back, o.matrixWorld); nm.getNormalMatrix(m);
      const turned = m.determinant() < 0, own = o.material.vertexColors && a.color;
      for (let i = 0; i < n; i += 1) {
        v.fromBufferAttribute(a.position, i).applyMatrix4(m).toArray(position, (p + i) * 3);
        v.fromBufferAttribute(g.attributes.normal, i).applyMatrix3(nm).normalize().toArray(normal, (p + i) * 3);
        if (place) { place[(p + i) * 2] = a.uv.getX(i); place[(p + i) * 2 + 1] = a.uv.getY(i); }
        if (colour) {
          if (plain) c.copy(o.material.color); else c.setRGB(1, 1, 1);
          if (own) { c.r *= a.color.getX(i); c.g *= a.color.getY(i); c.b *= a.color.getZ(i); }
          colour[(p + i) * 3] = c.r; colour[(p + i) * 3 + 1] = c.g; colour[(p + i) * 3 + 2] = c.b;
        }
      }
      const many = g.index ? g.index.count : n;
      for (let i = 0; i < many; i += 1) {
        // (A mirrored part's faces are wound the other way once its mirror is worked into it.)
        const k = turned ? (i % 3 === 1 ? i + 1 : i % 3 === 2 ? i - 1 : i) : i;
        index[q + i] = p + (g.index ? g.index.getX(k) : k);
      }
      p += n; q += many;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(position, 3)); g.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
    if (place) g.setAttribute("uv", new THREE.BufferAttribute(place, 2));
    if (colour) g.setAttribute("color", new THREE.BufferAttribute(colour, 3));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    let material = list[0].material;
    if (plain) { material = material.clone(); material.color.setRGB(1, 1, 1); material.vertexColors = true; }
    const mesh = new THREE.Mesh(g, material);
    mesh.name = list[0].name; mesh.userData = { ...list[0].userData, joined: list.length };
    out.add(mesh);
  }
  // (The frame the parts were joined in is the root's own: it keeps its place.)
  root.matrix.decompose(out.position, out.quaternion, out.scale);
  out.userData = root.userData;
  for (const o of parts) o.geometry.dispose();
  return out;
}
