import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as THREE from '../docs/vendor/three-0.160.0/three.module.min.js';
import {fleetParts,vehicleLampAnchors} from '../docs/city/vehicles.mjs';

function triangle(reversed,mirror=false){
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute([-1,0,0,1,0,0,0,1,0],3));g.setAttribute('normal',new THREE.Float32BufferAttribute([0,0,1,0,0,1,0,0,1],3));g.setIndex(reversed?[0,2,1]:[0,1,2]);
 const scene=new THREE.Group(),mesh=new THREE.Mesh(g,new THREE.MeshStandardMaterial({name:'body'}));if(mirror)mesh.scale.x=-1;scene.add(mesh);return{scene,g};
}
test('fleet faces opposite all vertex normals become visible without changing source indices',()=>{
 for(const [back,mirror]of[[false,false],[true,false],[false,true]]){const {scene,g}=triangle(back,mirror),before=[...g.index.array],parts=fleetParts(THREE,{scene});const mesh=new THREE.Mesh(parts[0].geometry,new THREE.MeshBasicMaterial());const ray=new THREE.Raycaster(new THREE.Vector3(0,.3,2),new THREE.Vector3(0,0,-1));assert.equal(ray.intersectObject(mesh).length,1);assert.deepEqual([...g.index.array],before);}
});
test('night lamps sit on the sloped body instead of floating at the nose bounding box',()=>{
 const body=new THREE.BoxGeometry(2,1.5,4).rotateX(.15).translate(0,.75,0);
 const lamps=vehicleLampAnchors(THREE,[body],[2,1.5,5]);assert.equal(lamps.length,4);
 const shell=new THREE.Mesh(body,new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));
 for(const lamp of lamps){const p=new THREE.Vector3().setFromMatrixPosition(lamp.matrix),n=new THREE.Vector3(0,0,1).transformDirection(lamp.matrix);const hit=new THREE.Raycaster(p,n.clone().negate(),0,.02).intersectObject(shell)[0];assert.ok(hit);assert.ok(Math.abs(hit.distance-.005)<1e-5);assert.ok(Math.abs(p.z)<2.4);}
 assert.equal(vehicleLampAnchors(THREE,[],[2,2,4]).length,0);
});

test("car parts are drawn from both sides, and a mid level's bodywork is turned to face out", async () => {
  const THREE = await import("../docs/vendor/three-0.160.0/three.module.min.js");
  const V = await import("../docs/city/vehicles.mjs");
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0], 3));
  assert.equal(V.fleetMaterial(THREE, { name: "trim", geometry: g }).side, THREE.DoubleSide);
  // A box with half its faces wound inward and every normal pointing in: all out after.
  const box = new THREE.BoxGeometry(4, 1.5, 2);
  const idx = box.index.array;
  for (let t = 0; t < idx.length; t += 6) [idx[t + 1], idx[t + 2]] = [idx[t + 2], idx[t + 1]];
  const n = box.attributes.normal;
  for (let i = 0; i < n.count; i += 1) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
  const done = V.orientOutward(box);
  assert.ok(done.turned > 0 && done.renormalled === n.count);
  const P = box.attributes.position, I = box.index.array, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < I.length; t += 3) {
    a.fromBufferAttribute(P, I[t]); b.fromBufferAttribute(P, I[t + 1]); c.fromBufferAttribute(P, I[t + 2]);
    const f = new THREE.Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a));
    const m = a.clone().add(b).add(c).divideScalar(3);
    assert.ok(f.dot(m) > 0, `triangle ${t / 3} faces in`);
  }
  for (let i = 0; i < n.count; i += 1) assert.ok(new THREE.Vector3().fromBufferAttribute(n, i).dot(new THREE.Vector3().fromBufferAttribute(P, i)) > 0);
  // The traffic's mid files are read so.
  const view = (await import("node:fs")).readFileSync(new URL("../docs/city/view.mjs", import.meta.url), "utf8");
  assert.ok(view.includes("fleetParts(THREE, gltf, { outward: /-mid\\.glb$/.test(file) })"));
});
