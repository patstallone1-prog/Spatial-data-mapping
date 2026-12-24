// One file a plant for house-front planters and beds: each variant a node of its own, standing on
// its own foot at the origin, in metres; pictures 512 px (256 the normals).
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {prune, dedup, weld, simplify, clearNodeTransform} from '@gltf-transform/functions';
import {MeshoptSimplifier} from 'meshoptimizer';
import sharp from 'sharp'; import fs from 'node:fs'; import path from 'node:path';
await MeshoptSimplifier.ready;
const out = process.argv[2], io = new NodeIO().registerExtensions(ALL_EXTENSIONS); fs.mkdirSync(out, {recursive: true});
const P = { gazania:['flowers/out/flower_gazania.glb',null], empodium:['flowers/out/flower_empodium.glb',null], ursinia:['flowers/out/flower_ursinia.glb',null], periwinkle:['flowers/prepped/periwinkle_plant/periwinkle_plant.gltf',null], fern:['out/fern_02.glb',900] };
const sheet = {};
for (const [name,[file,target]] of Object.entries(P)) {
  const doc = await io.read(file), root = doc.getRoot(); let n = 0, tris = 0;
  for (const node of root.listNodes()) if (node.getMesh()) { n++; for (const p of node.getMesh().listPrimitives()) tris += p.getIndices().getCount()/3; }
  if (target && tris > target*n) await doc.transform(weld(), simplify({simplifier: MeshoptSimplifier, ratio: target*n/tris, error: .06}));
  for (const m of root.listMaterials()) m.setMetallicRoughnessTexture(null).setOcclusionTexture(null).setMetallicFactor(0).setRoughnessFactor(.85).setDoubleSided(true);
  if (name === 'periwinkle') for (const m of root.listMaterials()) m.setAlphaMode('OPAQUE');
  for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) for (const k of ['COLOR_0','COLOR_1','TEXCOORD_1','TANGENT']) p.setAttribute(k,null);
  if (name === 'periwinkle') for (const node of root.listNodes()) if (/_0[12]_/.test(node.getName())) node.dispose();
  const rows = [];
  for (const node of root.listNodes()) { const mesh = node.getMesh(); if (!mesh) continue;
    clearNodeTransform(node); node.setTranslation([0,0,0]).setRotation([0,0,0,1]).setScale([1,1,1]);
    const lo=[1e9,1e9,1e9], hi=[-1e9,-1e9,-1e9]; let t=0;
    for (const p of mesh.listPrimitives()) { t += p.getIndices().getCount()/3; const a=p.getAttribute('POSITION'), v=[]; for (let i=0;i<a.getCount();i++){a.getElement(i,v); for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],v[k]);hi[k]=Math.max(hi[k],v[k]);}} }
    const c=[(lo[0]+hi[0])/2, lo[1], (lo[2]+hi[2])/2];
    for (const p of mesh.listPrimitives()) { const a=p.getAttribute('POSITION').clone(), v=[]; for (let i=0;i<a.getCount();i++){a.getElement(i,v); a.setElement(i,[v[0]-c[0],v[1]-c[1],v[2]-c[2]]);} p.setAttribute('POSITION',a); }
    rows.push({node, id:node.getName().replace(/_LOD0$/,''), h:hi[1]-lo[1], w:Math.max(hi[0]-lo[0],hi[2]-lo[2]), tris:Math.round(t)}); }
  rows.sort((a,b)=>b.h*b.w-a.h*a.w);
  rows.slice(4).forEach(r=>r.node.dispose()); const keep = rows.slice(0,4); keep.forEach((r,i)=>r.node.setName(`v${i}`));
  for (const t of root.listTextures()) { const isN=/nor/.test(t.getName()||t.getURI()); const b=await sharp(Buffer.from(t.getImage())).resize(isN?256:512).toFormat(t.getMimeType()==='image/png'?'png':'jpeg',t.getMimeType()==='image/png'?{palette:true,quality:88}:{quality:80}).toBuffer(); t.setImage(new Uint8Array(b)); }
  await doc.transform(prune(), dedup()); await io.write(path.join(out,`${name}.glb`), doc);
  sheet[name] = {bytes: fs.statSync(path.join(out,`${name}.glb`)).size, variants: keep.map(r=>({h:+r.h.toFixed(3), w:+r.w.toFixed(3), tris:r.tris}))}; console.log(name, JSON.stringify(sheet[name]));
}
