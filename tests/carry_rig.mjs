// The walker's own skeletons and walking clips read into three.js in node (docs/city/models/moves), for
// tests of what the arms do: the bones and the takes, no meshes. A skin with no surface is laid on the
// bones, for their bind pose.
import fs from "node:fs";

const FILES = new Map();
function readGlb(THREE, url) {
  if (!FILES.has(url.href)) FILES.set(url.href, fs.readFileSync(url));
  const b = FILES.get(url.href), jl = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + jl)), bin = b.subarray(20 + jl + 8), N = { SCALAR: 1, VEC3: 3, VEC4: 4 };
  const acc = (i) => {
    const a = j.accessors[i], v = j.bufferViews[a.bufferView], n = N[a.type] * a.count, off = bin.byteOffset + (v.byteOffset || 0) + (a.byteOffset || 0);
    if (a.componentType === 5126) return new Float32Array(bin.buffer.slice(off, off + n * 4));
    if (a.componentType === 5122) return Float32Array.from(new Int16Array(bin.buffer.slice(off, off + n * 2)), (x) => Math.max(-1, x / 32767));
    throw new Error(`component ${a.componentType}`);
  };
  const nodes = j.nodes.map((n) => { const o = new THREE.Bone(); o.name = (n.name || "").replace(/[:.[\]/\s]/g, ""); if (n.translation) o.position.fromArray(n.translation); if (n.rotation) o.quaternion.fromArray(n.rotation); if (n.scale) o.scale.fromArray(n.scale); return o; });
  j.nodes.forEach((n, i) => (n.children || []).forEach((c) => nodes[i].add(nodes[c])));
  const root = new THREE.Group(); for (const i of j.scenes[j.scene || 0].nodes) root.add(nodes[i]);
  const clips = (want) => Object.fromEntries((j.animations || []).filter((a) => want.includes(a.name)).map((a) => [a.name, new THREE.AnimationClip(a.name, -1, a.channels.map((c) => {
    const s = a.samplers[c.sampler], name = nodes[c.target.node].name, t = acc(s.input), v = acc(s.output);
    return c.target.path === "rotation" ? new THREE.QuaternionKeyframeTrack(`${name}.quaternion`, t, v) : new THREE.VectorKeyframeTrack(`${name}.${c.target.path === "translation" ? "position" : "scale"}`, t, v);
  }))]));
  return { root, clips };
}

//: ``body``: "male", "female" (the avatar creator's) or "soldier": { avatar (+z ahead, its feet at the
//: origin), fig, mixer, clips: the takes ``want``, by name }.
export function carryRig(THREE, body, want) {
  const at = (p) => new URL(`../docs/city/models/moves/${p}${body}.glb`, import.meta.url);
  const fig = readGlb(THREE, at("")).root, clips = readGlb(THREE, at("variants/")).clips(want), avatar = new THREE.Group();
  fig.name = "imported-realistic-demo-character";
  if (body === "soldier") fig.rotation.y = Math.PI;
  avatar.add(fig); new THREE.Scene().add(avatar); avatar.updateMatrixWorld(true);
  const bones = []; fig.traverse((o) => { if (o.isBone) bones.push(o); });
  const skin = new THREE.SkinnedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial()); fig.add(skin); skin.bind(new THREE.Skeleton(bones));
  return { avatar, fig, mixer: new THREE.AnimationMixer(fig), clips };
}
