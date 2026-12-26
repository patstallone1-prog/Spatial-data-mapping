// The walker's own figure in a player's pose (docs/180): whichever figure it is (the creator's, or the
// Soldier, whose bones are in centimetres on their backs), stood in the captures' T-pose once (wear.mjs) and
// each bone then put where the pose has it. What it was is given back on leaving. three.js.

import { Wear } from "./wear.mjs";

const plain = (n) => n.toLowerCase().replace(/^mixamorig[:_]?/, "");
export function avatarWear(THREE, root) {
  const bones = []; let skel = null;
  root.traverse((o) => { if (o.isSkinnedMesh && o.visible !== false && o.skeleton) { if (!skel || o.skeleton.bones.length > skel.bones.length) skel = o.skeleton; } });
  if (!skel) return null;
  for (const b of skel.bones) bones.push(b);
  const at = new Map(bones.map((b, i) => [plain(b.name), i])); for (const n of ["hips", "head", "leftupleg", "rightupleg", "leftfoot", "lefttoebase", "lefthand", "righthand", "leftarm"]) if (!at.has(n)) return null;
  // The bind pose in metres, upright, facing +z.
  const inv = skel.boneInverses.map((m) => m.clone().invert()), pos = (n) => new THREE.Vector3().setFromMatrixPosition(inv[at.get(n)]);
  const up = pos("head").sub(pos("leftfoot").add(pos("rightfoot") || pos("leftfoot")).multiplyScalar(0.5)), left = pos("leftupleg").sub(pos("rightupleg")).normalize(), size = up.length(); up.normalize(); left.addScaledVector(up, -left.dot(up)).normalize();
  const fwd = new THREE.Vector3().crossVectors(left, up), N = new THREE.Matrix4().makeBasis(left, up, fwd).invert(), unit = size > 20 ? 0.01 : 1; N.premultiply(new THREE.Matrix4().makeScale(unit, unit, unit));
  const toes = ["lefttoebase", "righttoebase"].filter((n) => at.has(n)).map((n) => pos(n).applyMatrix4(N)), feet = pos("leftfoot").add(pos("rightfoot")).multiplyScalar(0.5).applyMatrix4(N), ground = Math.min(...toes.map((t) => t.y)) - 0.03; N.premultiply(new THREE.Matrix4().makeTranslation(-feet.x, -ground, -feet.z));
  const bound = inv.map((m) => new THREE.Matrix4().multiplyMatrices(N, m)), wear = new Wear(bones.map((b, i) => ({ name: b.name, parent: bones.indexOf(b.parent), m: [...bound[i].elements] })));
  const kept = bones.map((b) => [b.position.clone(), b.quaternion.clone(), b.scale.clone()]), head = pos("head").applyMatrix4(N).y;
  const W = new THREE.Matrix4(), M = bones.map(() => new THREE.Matrix4()), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), I = new THREE.Matrix4(), L = new THREE.Matrix4();
  return {
    wear, bones,
    //: How tall it stands as it is drawn (m), and how much bigger that is than its bones.
    size() { root.updateMatrixWorld(true); const e = root.matrixWorld.elements; void e; const drawn = bones[at.get("head")].getWorldPosition(new THREE.Vector3()).y - bones[at.get("lefttoebase")].getWorldPosition(new THREE.Vector3()).y + 0.03; return { k: drawn / head, height: (drawn / head) * (head + 0.2) }; },
    //: Put on: body ``B`` at (x, y, z) in the world, turned by ``yaw``, ``k`` times its bones' size.
    put(B, { x, y, z, yaw, k, curl }) {
      wear.pose(B, { x: B.x, z: B.z, yaw: B.yaw, k, curl }); W.makeRotationY(yaw).scale(s.set(k, k, k)).setPosition(x, y, z);
      const Q = wear.wq, P = wear.wp;
      for (const i of wear.order) {
        const [sx, sy, sz] = wear.scale[i]; M[i].compose(p.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]), q.set(Q[i * 4], Q[i * 4 + 1], Q[i * 4 + 2], Q[i * 4 + 3]), s.set(sx, sy, sz)).premultiply(W);
        const b = bones[i], up_ = wear.parent[i]; if (up_ >= 0) I.copy(M[up_]).invert(); else { b.parent?.updateWorldMatrix(true, false); I.copy(b.parent ? b.parent.matrixWorld : L.identity()).invert(); }
        L.multiplyMatrices(I, M[i]).decompose(b.position, b.quaternion, b.scale);
      }
    },
    off() { bones.forEach((b, i) => { b.position.copy(kept[i][0]); b.quaternion.copy(kept[i][1]); b.scale.copy(kept[i][2]); }); },
  };
}
