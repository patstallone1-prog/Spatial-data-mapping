// One new home (docs/230-homes.md) as what Unreal draws of it: its walls, floors, ceilings, trim, tiles, stairs and curtains, in one
// list of triangles a material, standing in the city as it will (x east, y up, z south, from the home's own origin). The furniture is
// not in it: that is shared by every home and placed near whoever is there (tools/interiors/home_rooms.mjs).
import * as THREE from 'three';
import {FLOOR_SETS} from '../floor-finish.mjs';

const PICTURED=new Map();
//: A picture as a jpeg (data URL), no wider than ``most``.
function jpegOf(image,most=1024){
  if(image.data&&!image.getContext){const c=document.createElement('canvas'),n=image.width*image.height,four=image.data.length===n*4,q=new ImageData(c.width=image.width,c.height=image.height);
    for(let i=0;i<n;i++)for(let k=0;k<4;k++)q.data[i*4+k]=four?image.data[i*4+k]:k===3?255:image.data[i*(image.data.length/n)+(image.data.length/n>=3?k:0)];c.getContext('2d').putImageData(q,0,0);image=c;}
  const w=image.width||image.naturalWidth,h=image.height||image.naturalHeight,k=Math.min(1,most/Math.max(w,h)),c=document.createElement('canvas');
  c.width=Math.max(1,Math.round(w*k));c.height=Math.max(1,Math.round(h*k));c.getContext('2d').drawImage(image,0,0,c.width,c.height);return c.toDataURL('image/jpeg',.88);
}
const loadImage=src=>new Promise((done,fail)=>{const i=new Image();i.onload=()=>done(i);i.onerror=()=>fail(new Error(src));i.src=src;});
//: A stone floor laid in its tiles, each its own part of the stone with grout round it, as the page lays it per pixel: four by four.
async function tiled(name){
  if(PICTURED.has(name))return PICTURED.get(name);
  const set=FLOOR_SETS[name],image=await loadImage(new URL(`../interior-assets/floors/${set.from||name}/basecolor.jpg`,import.meta.url).href),c=document.createElement('canvas'),g=c.getContext('2d'),n=4,px=256,gap=Math.max(1.5,px*.004/set.tile);
  c.width=c.height=n*px;g.fillStyle=set.grout;g.fillRect(0,0,c.width,c.height);
  for(let i=0;i<n;i++)for(let j=0;j<n;j++){const q=(i*7+j*13)%16,s=image.width*.5,x=(q%4)/4*(image.width-s),y=Math.floor(q/4)/4*(image.height-s);g.save();g.translate((i+.5)*px,(j+.5)*px);g.rotate(((i+j*3)%4)*Math.PI/2);g.drawImage(image,x,y,s,s,-px/2+gap,-px/2+gap,px-2*gap,px-2*gap);g.restore();}
  const made={jpeg:c.toDataURL('image/jpeg',.9),metres:n*set.tile};PICTURED.set(name,made);return made;
}
//: Which floor set a material lays, or null (floor-finish.mjs layFloor names it on the material).
const floorSet=m=>m.userData?.floorSet||null;
const isFurniture=o=>{for(let n=o;n;n=n.parent)if(String(n.userData?.surface||'').startsWith('furnishing:'))return true;return false;};
const marked=(o,test)=>{for(let n=o;n;n=n.parent)if(test(n.userData||{}))return true;return false;};

//: Glass in the shell is frosted, never clear: with one see-through part Unreal draws the whole home from its thinned stand-in, and
//: every stair and every strip of trim came out torn (docs/230-homes.md). The windows' own glass is the city's.
export const solidLook=(colour,rough,alpha)=>alpha<1?{colour:colour.map(v=>v+(.78-v)*(1-alpha)),rough:Math.max(rough,.45),alpha:1}:{colour,rough,alpha:1};

//: ``built`` of ``house`` (buildInferredHouse with its outside walls), as {materials:[{name,colour,rough,metal,picture,pos,nor,uv,col,idx}], pictures}.
export async function shellOf(built,house,{thick=.28,lining=.085}={}){
  built.group.updateMatrixWorld(true);
  const by=new Map(),pictures={},v=new THREE.Vector3(),n=new THREE.Vector3(),nm=new THREE.Matrix3(),inside=house.storeys.map(f=>f.inside.coordinates[0]);
  const within=(x,z,r)=>{let i=false;for(let a=0,b=r.length-1;a<r.length;b=a++){const[p,q]=[r[a],r[b]];if((p[1]>z)!==(q[1]>z)&&x<(q[0]-p[0])*(z-p[1])/(q[1]-p[1])+p[0])i=!i;}return i;};
  // (A picture that is still on its way would leave its cloth or wood plain.)
  const coming=[];built.group.traverse(o=>{if(o.isMesh&&!isFurniture(o))for(const m of Array.isArray(o.material)?o.material:[o.material])if(m?.map&&!floorSet(m))coming.push(m.map);});
  for(let i=0;i<200&&coming.some(t=>!t.image?.width);i++)await new Promise(r=>setTimeout(r,50));
  const meshes=[];built.group.traverse(o=>{if(o.isMesh&&o.visible&&!isFurniture(o)&&!marked(o,u=>u.editorTarget?.type==='window'||['canonical_balcony','canonical_window','curtains'].includes(u.surface)))meshes.push(o);});
  for(const o of meshes){
    const g=o.geometry,P=g.attributes.position,N=g.attributes.normal,U=g.attributes.uv,C=g.attributes.color,mats=Array.isArray(o.material)?o.material:[o.material],count=g.index?g.index.count:P.count;
    const groups=g.groups.length&&Array.isArray(o.material)?g.groups:[{start:0,count,materialIndex:0}],outer=marked(o,u=>u.editorTarget?.type==='exterior');
    // (An outside wall is the city's own; of it the home keeps the painted skin of its inner face, and the returns at each hole.)
    let keepSide=0;
    if(outer){const m=o.matrixWorld,at=s=>v.set(0,0,s*(thick/2+.06)).applyMatrix4(m),k=o.userData.editorTarget?.level??0,r=inside[k]||inside[0],a=at(1),fa=within(a.x,a.z,r),b=at(-1),fb=within(b.x,b.z,r);keepSide=fa&&!fb?1:fb&&!fa?-1:0;if(!keepSide){const c=house.storeys[k].rooms.some(q=>{const w=at(1);return within(w.x,w.z,q.polygon.coordinates[0]);});keepSide=c?1:-1;}}
    nm.getNormalMatrix(o.matrixWorld);
    for(const q of groups){
      const m=mats[q.materialIndex||0];if(!m||m.opacity<.05)continue;
      const set=floorSet(m),colour=m.color.getHexString(),boards=set&&FLOOR_SETS[set].kind==='boards';let picture=null,metres=1;
      if(set){picture=boards?`homefloor_${set}`:`hometiles_${set}`;if(!pictures[picture]){if(boards)pictures[picture]=jpegOf(await loadImage(new URL(`../interior-assets/floors/${set}/basecolor.jpg`,import.meta.url).href));else pictures[picture]=(await tiled(set)).jpeg;}if(!boards)metres=(await tiled(set)).metres;}
      else if(m.map?.image){if(!m.map.userData.kept){const url=jpegOf(m.map.image);let h=7;for(let i=0;i<url.length;i+=7)h=(Math.imul(h,31)+url.charCodeAt(i))>>>0;m.map.userData.kept=`homepic_${h.toString(16)}`;pictures[m.map.userData.kept]=url;}picture=m.map.userData.kept;}
      const tint=colour,key=[picture||'',tint,m.roughness.toFixed(2),m.metalness.toFixed(2),m.transparent?m.opacity.toFixed(2):''].join('|');
      if(!by.has(key))by.set(key,{name:`home_${by.size}`,metal:m.metalness,...solidLook(new THREE.Color(`#${tint}`).toArray(),m.roughness,m.transparent?m.opacity:1),picture,pos:[],nor:[],uv:[],col:[],idx:[]});
      const B=by.get(key),seen=new Map(),lo=q.start,hi=Math.min(count,q.start+q.count),rep=m.map&&!set?m.map.repeat:null;
      const put=i=>{if(seen.has(i))return seen.get(i);const k=B.pos.length/3;seen.set(i,k);
        v.fromBufferAttribute(P,i);if(outer&&Math.sign(v.z)!==keepSide)v.z=keepSide*lining;v.applyMatrix4(o.matrixWorld);B.pos.push(v.x,v.y,-v.z);
        if(N)n.fromBufferAttribute(N,i).applyMatrix3(nm).normalize();else n.set(0,1,0);B.nor.push(n.x,n.y,-n.z);
        const u=U?U.getX(i):0,w=U?U.getY(i):0;B.uv.push(u/metres*(rep?.x??1),1-w/metres*(rep?.y??1));if(C)B.col.push(C.getX(i),C.getY(i),C.getZ(i));else B.col.push(1,1,1);return k;};
      const area=[new THREE.Vector3(),new THREE.Vector3(),new THREE.Vector3()];
      for(let i=lo;i<hi;i+=3){const t=[0,1,2].map(k=>g.index?g.index.getX(i+k):i+k);
        // (The side towards the city's own wall is never seen.)
        if(outer&&N&&t.every(k=>Math.abs(N.getZ(k))>.9&&Math.sign(N.getZ(k))!==keepSide))continue;
        t.forEach((k,j)=>area[j].fromBufferAttribute(P,k));if(area[1].sub(area[0]).cross(area[2].sub(area[0])).lengthSq()<1e-12)continue;
        const flip=o.matrixWorld.determinant()<0,[a,b,c]=t.map(put);if(flip)B.idx.push(a,b,c);else B.idx.push(a,c,b);}
    }
  }
  for(const b of by.values()){if(!b.col.some(v=>v<.999))b.col=[];}
  const used=new Set([...by.values()].filter(b=>b.idx.length).map(b=>b.picture));
  return {materials:[...by.values()].filter(b=>b.idx.length),pictures:Object.fromEntries(Object.entries(pictures).filter(([k])=>used.has(k)))};
}

//: What one walks on and into, plain: floors with their stair holes, walls, steps as they are (flat treads, upright risers, no nosing), the rails.
export function solidOf(house){
  const pos=[],idx=[],tri=(a,b,c)=>{const k=pos.length/3;pos.push(...a,...b,...c);idx.push(k,k+1,k+2);};
  const flat=(rings,y0,y1)=>{const S=new THREE.Shape(rings[0].map(p=>new THREE.Vector2(p[0],p[1])));for(const h of rings.slice(1))S.holes.push(new THREE.Path(h.map(p=>new THREE.Vector2(p[0],p[1]))));const g=new THREE.ShapeGeometry(S),P=g.attributes.position,I=g.index;
    for(let i=0;i<I.count;i+=3){const q=[0,1,2].map(k=>[P.getX(I.getX(i+k)),P.getY(I.getX(i+k))]);tri(...q.map(p=>[p[0],y1,-p[1]]));if(y0!==null)tri(...[q[0],q[2],q[1]].map(p=>[p[0],y0,-p[1]]));}
    if(y0!==null)for(const r of rings)for(let i=0;i+1<r.length;i++){const a=r[i],b=r[i+1],A=[a[0],y0,-a[1]],B=[b[0],y0,-b[1]],C=[b[0],y1,-b[1]],D=[a[0],y1,-a[1]];tri(A,B,C);tri(A,C,D);}};
  const strip=(a,b,t,y0,y1)=>{const L=Math.hypot(b[0]-a[0],b[1]-a[1]);if(L<.01)return;const nx=-(b[1]-a[1])/L*t/2,nz=(b[0]-a[0])/L*t/2;flat([[[a[0]+nx,a[1]+nz],[b[0]+nx,b[1]+nz],[b[0]-nx,b[1]-nz],[a[0]-nx,a[1]-nz],[a[0]+nx,a[1]+nz]]],y0,y1);};
  for(const f of house.storeys){const e=f.elevation_m;
    for(const g of [f.slab||f.inside])for(const r of (g.type==='MultiPolygon'?g.coordinates:[g.coordinates]))flat(r,null,e);
    for(const w of f.walls){const c=w.segment.coordinates;for(let i=0;i+1<c.length;i++)strip(c[i],c[i+1],w.thickness_m||.1,e,e+w.height_m);}
    for(const w of f.openings.filter(o=>!o.entrance)){const c=w.segment.coordinates,top=e+f.height_m-.1;if(w.height_m&&top-(e+w.height_m)>.05)strip(c[0],c.at(-1),.1,e+w.height_m,top);}
  }
  for(const s of house.stairs){for(const q of s.steps)flat(q.footprint.coordinates,q.top_m-Math.min(.3,s.thick_m||.3),q.top_m);
    // (The rail beside a flight climbs with it.)
    const guard=s.guard_segment?.coordinates;
    if(guard){const e=house.storeys[s.to_level].elevation_m;strip(guard[0],guard.at(-1),.05,e,e+1);}
    for(const f of s.flights||[]){const L=Math.hypot(f.b[0]-f.a[0],f.b[1]-f.a[1])||1,nx=-(f.b[1]-f.a[1])/L,nz=(f.b[0]-f.a[0])/L,side=guard?Math.sign(((guard[0][0]+guard.at(-1)[0])/2-f.a[0])*nx+((guard[0][1]+guard.at(-1)[1])/2-f.a[1])*nz)||1:1,o=side*(f.width_m/2-.02);
      const A=[f.a[0]+nx*o,0,-(f.a[1]+nz*o)],B=[f.b[0]+nx*o,0,-(f.b[1]+nz*o)],at=(p,y)=>[p[0],y,p[2]];tri(at(A,f.from_m),at(B,f.to_m-.3),at(B,f.to_m+.9));tri(at(A,f.from_m),at(B,f.to_m+.9),at(A,f.from_m+.9));}
  }
  for(const g of house.walk_guards||[])strip(g.a,g.b,.05,house.storeys[g.level].elevation_m,house.storeys[g.level].elevation_m+1);
  return {pos,idx};
}

//: Numbers as short text, for the way out of the page.
export const packed=(list,whole=false)=>{const b=new Uint8Array((whole?new Uint32Array(list):new Float32Array(list)).buffer);let s='';for(let i=0;i<b.length;i+=32768)s+=String.fromCharCode(...b.subarray(i,i+32768));return btoa(s);};
export const parcel=m=>({...m,...Object.fromEntries(['pos','nor','uv','col'].filter(k=>m[k]).map(k=>[k,packed(m[k])])),idx:packed(m.idx,true)});
