import {businessFixture} from '../interior-lab/business-fixtures.mjs';
import {inPolygon} from './tour-world.mjs';
import {retailFixture} from './retail-fixtures.mjs';
import {wallRoom,wallRoomCuts,wallTileColour,wallCapColour} from './finishes.mjs';
import {fruitBowlGeometry,mergeSimple,mugGeometry,placeSetting} from '../city/tableware.mjs';
import {groundStorey} from './grounding.mjs';
import {landingGuards,railingOf,RAILING} from './stair-guards.mjs';
import {stairDress,stairMeshes} from './stairs-build.mjs';
const between=(a,b,apart)=>{const L=Math.hypot(b[0]-a[0],b[1]-a[1]),n=Math.max(1,Math.round(L/apart));return Array.from({length:n+1},(_,i)=>[a[0]+(b[0]-a[0])*i/n,a[1]+(b[1]-a[1])*i/n]);};
import {curtainGroup} from '../curtains.mjs';
import {layFloor,nearestSet} from '../floor-finish.mjs';
import {rugMesh,textileMaterial} from '../textiles.mjs';
import {FILE as PLANTS,housePlant,plantGroup} from './house-plants.mjs';
import {baseHeight,insetRing,trimLook,trimMeshes,trimPlan} from '../room-trim.mjs';
// Shared renderer for the bounded interior lab and Kerbside's generated-house overlay.
// Geometry uses the serialized metre contract. GLTFs fit the exact collision/support box.
//: Ceilings' shades: linen, chalk, oat, alabaster, parchment, ecru, bone, wheat,
//: sandstone, putty, biscuit, mushroom (docs/138, section 7). Walls keep their own colours.
const ROOM_NEUTRALS=['#efe8da','#f3f0e8','#e6dbc6','#f0ece2','#f2ebdd','#e9dfcb','#ece4d4','#e3d1ae','#d9c7a8','#d4c8b4','#dcc9aa','#cdbfae'];
// Ceiling fittings (the owner's Spawn world's room lights): one for each 5.4 m of a room's length,
// set along its long axis; rooms for tasks (study, kitchen, bath, laundry) cooler and brighter
// than rooms to sit in. Fittings glow; they are not lights in the scene (see the room loop).
export const DOWNLIGHTS={spacing_m:5.4,task:['office','kitchen','full_bathroom','toilet','utility'],
  warm:{body:'#e8d5ab',glow:'#efc77b',light:'#ffe0ad',gain:1},
  cool:{body:'#ecebe4',glow:'#f4eee0',light:'#fff6e8',gain:1.25}};
export function downlightSpots(poly){
  const pts=poly.coordinates[0].slice(0,-1);let ux=1,uz=0,best=0;
  for(let i=0;i<pts.length;i++){const a=pts[i],b=pts[(i+1)%pts.length],l=Math.hypot(b[0]-a[0],b[1]-a[1]);if(l>best){best=l;ux=(b[0]-a[0])/l;uz=(b[1]-a[1])/l;}}
  let lo=Infinity,hi=-Infinity,vlo=Infinity,vhi=-Infinity;
  for(const [x,z] of pts){const u=x*ux+z*uz,v=-x*uz+z*ux;lo=Math.min(lo,u);hi=Math.max(hi,u);vlo=Math.min(vlo,v);vhi=Math.max(vhi,v);}
  const mu=(lo+hi)/2,mv=(vlo+vhi)/2,cx=mu*ux-mv*uz,cz=mu*uz+mv*ux;
  let length=hi-lo,au=ux,az=uz;
  if(vhi-vlo>length){length=vhi-vlo;au=-uz;az=ux;}
  const n=Math.max(1,Math.ceil(length/DOWNLIGHTS.spacing_m)),out=[];
  // A spot that falls outside an L or a notch moves to the nearest point of a grid inside the room.
  let inside=null;
  const xs=pts.map(p=>p[0]),zs=pts.map(p=>p[1]),x0=Math.min(...xs),x1=Math.max(...xs),z0=Math.min(...zs),z1=Math.max(...zs);
  for(let j=0;j<n;j++){
    const t=((j+.5)/n-.5)*length;let x=cx+au*t,z=cz+az*t;
    if(!inPolygon(x,z,poly)){
      if(!inside){inside=[];for(let a=0;a<12;a++)for(let b=0;b<12;b++){const gx=x0+(x1-x0)*(a+.5)/12,gz=z0+(z1-z0)*(b+.5)/12;if(inPolygon(gx,gz,poly))inside.push([gx,gz]);}}
      if(!inside.length)continue;
      [x,z]=inside.reduce((m,p)=>Math.hypot(p[0]-x,p[1]-z)<Math.hypot(m[0]-x,m[1]-z)?p:m);
    }
    if(!out.some(p=>Math.hypot(p[0]-x,p[1]-z)<1.2))out.push([x,z]);
  }
  return out;
}
export function buildInferredHouse(THREE, house, options = {}) {
  const {loadAsset, assetBase, wallHeight = 0.95, exterior = true, explode = 0, floor = -1, ceilings = false, editor = false, exteriorThickness = .28, exteriorColor = null, entranceDoors = true, ground = true, keepAll = editor} = options;
  // Every piece's holder by storey and id: set down on what is drawn beneath it once the models are in.
  const holders = new Map();
  const group = new THREE.Group(), floorGroups = [], doors = [], segments = [], pending = [], assetErrors = [];
  const material = (color, extra={}) => new THREE.MeshStandardMaterial({color, roughness:0.72, ...extra});
  const wood = material(house.style.wood), fabric = material(house.style.fabric);
  // Retain diffuse response inside rooms: no HDR reflection map is required by the tour.
  const steel=material('#b6bdc0',{metalness:.35,roughness:.38});
  const restaurant=house.schema==='kerbside.inferred_restaurant/1',economy=restaurant&&house.style.tier==='economy';
  // The service tier (Kerbside City's counter / casual / dining): fine dining lays its tables
  // with linen and upholsters its banquettes in velvet; a counter place seats on laminate.
  const finedining=restaurant&&house.style.service_tier==='dining';
  const linen=material('#f4f1ea',{roughness:.92}),velvet=material(house.style.fabric,{roughness:.95}),laminate=material('#c9c2b4',{roughness:.45});
  const cream = material('#e8e1d3'), dark = material(house.style.metal), ceramic = material('#f0efea');
  function shapeOf(geometry) {
    const rings=geometry.coordinates;
    const result=new THREE.Shape(rings[0].map(([x,y])=>new THREE.Vector2(x,-y)));
    for(const ring of rings.slice(1)) result.holes.push(new THREE.Path(ring.map(([x,y])=>new THREE.Vector2(x,-y))));
    return result;
  }
  const floorMaterials=new Map();
  function floorMaterial(color,finish) {
    if(!finish)return material(color,{side:THREE.DoubleSide});
    const key=color+finish;if(floorMaterials.has(key))return floorMaterials.get(key);
    const canvas=document.createElement('canvas');canvas.width=canvas.height=512;const ctx=canvas.getContext('2d');
    if(finish==='tile') {
      ctx.fillStyle='#b2b6aa';ctx.fillRect(0,0,512,512);
      for(let x=0;x<4;x++)for(let y=0;y<4;y++) {
        ctx.fillStyle='#'+new THREE.Color(color).multiplyScalar(.96+((x*7+y*3)%5)*.012).getHexString();
        ctx.fillRect(x*128+2,y*128+2,124,124);
      }
    } else if(finish==='concrete') {
      ctx.fillStyle=color;ctx.fillRect(0,0,512,512);
      for(let i=0;i<1800;i++){ctx.fillStyle=i%2?'#ffffff10':'#20251d12';ctx.fillRect((i*83)%512,(i*197)%512,1+i%2,1+i%2);}
    } else if(finish==='carpet'){
      ctx.fillStyle=color;ctx.fillRect(0,0,512,512);for(let i=0;i<6500;i++){ctx.fillStyle=i%2?'#ffffff20':'#17201a18';ctx.fillRect((i*79)%512,(i*193)%512,2,2);}
    } else {
      for(let i=0;i<4;i++) {
        ctx.fillStyle='#'+new THREE.Color(color).multiplyScalar(.91+i*.035).getHexString();ctx.fillRect(i*128,0,128,512);
        ctx.strokeStyle='#342b2118';ctx.lineWidth=1;
        for(let j=0;j<45;j++){ctx.beginPath();const x=i*128+j*2.8;ctx.moveTo(x,0);ctx.bezierCurveTo(x+7,150,x-6,350,x+2,512);ctx.stroke();}
        ctx.fillStyle='#342b2125';ctx.fillRect(i*128,0,1.5,512);ctx.fillRect(i*128,(i%2)*256,128,1.5);
      }
    }
    const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
    texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.repeat.set(.7,.7);texture.anisotropy=4;
    const mat=material('#ffffff',{map:texture,side:THREE.DoubleSide});floorMaterials.set(key,mat);return mat;
  }
  // A slab: the outline (a GeoJSON polygon) made solid ``depth`` metres up from ``y``, its holes
  // left open (a stair's well). Ceilings and the sub-floor are slabs, not sheets: seen edge on,
  // from below, or through a crack where two finishes meet, there is something there.
  const TOP_CEILING_M=.01;
  function slab(parent, geometry, color, y, depth, holes=[]) {
    const shape=shapeOf(geometry);
    for(const hole of holes) shape.holes.push(new THREE.Path(hole.coordinates[0].map(([x,y])=>new THREE.Vector2(x,-y))));
    const mesh=new THREE.Mesh(new THREE.ExtrudeGeometry(shape,{depth,bevelEnabled:false}),material(color,{roughness:.9}));
    mesh.rotation.x=-Math.PI/2; mesh.position.y=y; mesh.castShadow=mesh.receiveShadow=true; parent.add(mesh); return mesh;
  }
  // A room's outline grown by ``d`` metres all round (each side moved out square to itself, the
  // corners met): its floor runs half way under the walls round it. (Its sign was the wrong way
  // about until 2026-12-22: every floor stopped five centimetres short of its walls.)
  function grown(geometry, d) {
    const ring=geometry.coordinates[0].slice(0, -1);if(ring.length<3)return geometry;
    let area=0;for(let i=0;i<ring.length;i++){const p=ring[i],q=ring[(i+1)%ring.length];area+=p[0]*q[1]-q[0]*p[1];}
    const s=area>0?1:-1,out=[];
    for(let i=0;i<ring.length;i++){
      const p=ring[(i-1+ring.length)%ring.length],c=ring[i],n=ring[(i+1)%ring.length];
      const l1=Math.hypot(c[0]-p[0],c[1]-p[1])||1,l2=Math.hypot(n[0]-c[0],n[1]-c[1])||1;
      const n1=[s*(c[1]-p[1])/l1,-s*(c[0]-p[0])/l1],n2=[s*(n[1]-c[1])/l2,-s*(n[0]-c[0])/l2];
      let mx=n1[0]+n2[0],mz=n1[1]+n2[1];const ml=Math.hypot(mx,mz);
      if(ml<1e-6){out.push([c[0]+n1[0]*d,c[1]+n1[1]*d]);continue;}
      mx/=ml;mz/=ml;const k=Math.min(3,1/Math.max(.33,mx*n1[0]+mz*n1[1]));
      out.push([c[0]+mx*d*k,c[1]+mz*d*k]);
    }
    out.push(out[0]);
    return {type:'Polygon',coordinates:[out,...geometry.coordinates.slice(1)]};
  }
  // A floor of timber or tile laid in the owner's own surfaces (floor-finish.mjs): boards of the
  // wood nearest the room's colour, tiles of marble, terrazzo or limestone in the wet rooms. (The
  // painted canvas stays for the walls' tiles, concrete, carpet, and where there is no asset base.)
  const laidFloors=new Map();
  function laidFloor(color,finish){
    if(!assetBase||!['timber','tile'].includes(finish))return floorMaterial(color,finish);
    const name=finish==='tile'?house.engine==='kerbside-homes/2'?nearestSet(color,'tiles'):['inlay','salonChip','hallLime'][Math.abs([...String(house.id||'')].reduce((h,c)=>(h*31+c.charCodeAt(0))|0,7))%3]:nearestSet(color,'boards');
    const key=name+color;if(laidFloors.has(key))return laidFloors.get(key);
    const mat=layFloor(THREE,material('#ffffff',{side:THREE.DoubleSide}),name,new URL('floors/',assetBase).href,{tint:finish==='tile'?null:color});
    laidFloors.set(key,mat);return mat;
  }
  function plane(parent, geometry, color, y, holes=[], finish=null) {
    const shape=shapeOf(geometry);
    for(const hole of holes) shape.holes.push(new THREE.Path(hole.coordinates[0].map(([x,y])=>new THREE.Vector2(x,-y))));
    const mesh=new THREE.Mesh(new THREE.ShapeGeometry(shape),laidFloor(color,finish));
    mesh.rotation.x=-Math.PI/2; mesh.position.y=y; mesh.receiveShadow=true; parent.add(mesh);return mesh;
  }
  // The table laid (tableware.mjs, at real sizes): a place on each long side for each 60 cm of it
  // -- plate, fork on its napkin, knife, a water glass (and in fine dining a spoon and a wine glass)
  // -- and a bowl of oranges and lemons in the middle of a house's table. One mesh per material.
  const porcelain=material('#f6f4ee',{roughness:.25}),stemware=material('#e6f1f3',{transparent:true,opacity:.3,roughness:.05,depthWrite:false}),
    cutlery=material('#d9dde0',{metalness:.9,roughness:.25}),napkin=material(finedining?'#f4f1ea':'#d9cdb4',{roughness:.95}),mugGlaze=material('#31475a',{roughness:.35}),
    fruitSkin=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.45});
  let settingGeo=null;const laidTables=new Map();
  // Tables of one size share their laid places, one geometry a kind: laid afresh for each, a
  // restaurant's tables were 90-145 ms of one frame as it came in (2026-12-01).
  function layTable(parent,w,d,h){
    settingGeo||=placeSetting(THREE,{fine:finedining,depth:.2,segments:18});
    const per=Math.max(1,Math.min(3,Math.floor(w/.6))),key=`${per}|${w.toFixed(3)}|${d.toFixed(3)}|${h.toFixed(3)}`;
    let laid=laidTables.get(key);
    if(!laid){
      const parts={porcelain:[],glass:[],steel:[],linen:[]};
      for(const side of [-1,1])for(let i=0;i<per;i+=1){
        const x=(i-(per-1)/2)*(w/per);
        for(const k of Object.keys(parts))if(settingGeo[k]){const g=settingGeo[k].clone();if(side<0)g.rotateY(Math.PI);g.translate(x,h,side*d/2);parts[k].push(g);}
      }
      laid={};for(const [k,list] of Object.entries(parts))if(list.length)laid[k]=mergeSimple(THREE,list);
      laidTables.set(key,laid);
    }
    const mats={porcelain,glass:stemware,steel:cutlery,linen:napkin};
    for(const [k,geo] of Object.entries(laid)){const m=new THREE.Mesh(geo,mats[k]);m.castShadow=k!=='glass';m.receiveShadow=true;m.name=`table-laid:${k}`;parent.add(m);}
    if(!restaurant&&d>=.75){const fb=fruitBowlGeometry(THREE);const b=new THREE.Mesh(fb.bowl,porcelain),f=new THREE.Mesh(fb.fruit,fruitSkin);b.position.y=f.position.y=h;b.castShadow=f.castShadow=true;parent.add(b,f);}
  }
  function box(parent,w,h,d,x,y,z,mat=wood) {
    const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);mesh.position.set(x,y,z);
    mesh.castShadow=mesh.receiveShadow=true;parent.add(mesh);return mesh;
  }
  // A wall is a box ``thick`` deep, and runs on past each of its ends by half its depth
  // (``ext``: [at a, at b]) so walls meeting at a corner or a T overlap there: no seam of light
  // between two walls, nor between a wall and the slabs it stands on and holds up.
  // Where walls meet. A wall runs half its depth past each end, so a corner is closed -- but its
  // end then lay in the same plane as the other wall's face, and two walls in a line overlapped
  // face on face for a wall's depth: the two surfaces fought for the same pixels and flickered
  // (docs/100, part 4). Now a wall that carries straight on past a joint meets it end to end, and
  // an end that closes a corner stops JOINT_INSET_M short of the face it closes against (inside
  // the other wall, never seen; the notch it leaves at the corner is a millimetre and a half).
  const JOINT_INSET_M=.0015,SLAB_INSET_M=.03;
  let jointSegments=null,storeyWays=[],storeyRings=[];
  const carriesOn=(p,ux,uz)=>jointSegments?.some(([q,r])=>{
    for(const [at,to] of [[q,r],[r,q]]){
      if(Math.hypot(at[0]-p[0],at[1]-p[1])>.012)continue;
      const L=Math.hypot(to[0]-at[0],to[1]-at[1]);if(L<.015)continue;
      // The other segment leaves the joint the way this one would carry on.
      if(Math.abs((to[0]-at[0])/L*uz-(to[1]-at[1])/L*ux)<.02&&((to[0]-at[0])*ux+(to[1]-at[1])*uz)>0)return true;
    }
    return false;
  });
  // How far a wall runs on past its end ``p``, going (ux, uz): not at all where another carries on
  // from it or a way through begins (run on, a wall's end stood five centimetres into every
  // doorway); into the outside wall's lining where it comes to one (it stopped two centimetres
  // short, a slit down the corner); else half its depth, to close the corner it makes.
  const WALL_REACH_M=.2;
  function endReach(p,ux,uz,thick) {
    if(!jointSegments)return thick/2;
    if(carriesOn(p,ux,uz))return 0;
    for(const [q,r] of storeyWays)for(const [at,to] of [[q,r],[r,q]]){
      if(Math.hypot(at[0]-p[0],at[1]-p[1])>.03)continue;const L=Math.hypot(to[0]-at[0],to[1]-at[1])||1;
      if(((to[0]-at[0])*ux+(to[1]-at[1])*uz)/L>.98)return 0;
    }
    for(const ring of storeyRings)for(let i=0;i<ring.length;i++){
      const a=ring[i],b=ring[(i+1)%ring.length],ex=b[0]-a[0],ez=b[1]-a[1],den=ux*ez-uz*ex;if(Math.abs(den)<.3*Math.hypot(ex,ez))continue;
      const dx=a[0]-p[0],dz=a[1]-p[1],t=(dx*ez-dz*ex)/den,w=(dx*uz-dz*ux)/den;
      if(w>=0&&w<=1&&t>-.02&&t<WALL_REACH_M)return Math.max(thick/2,t+.012);
    }
    return thick/2;
  }
  // Each stretch of wall once. A layout can give two walls along one line over the same stretch
  // (a room's side and its neighbour's, both kept): drawn as they came, the two lay face on face
  // and fought for the same pixels. A later wall is drawn only where no earlier one on its line
  // stands; each piece keeps its own wall's paint, height and index (the editor's).
  // And none across a way through: where the layout cut a room out of another's space, the old
  // room's wall was often kept whole, straight across the new one's doorway (two thousand of
  // them in the stored houses). It could not be seen behind a shut door, nor be walked through.
  // The other way about, a wide way between two rooms was left on the line a third room's wall
  // came to stand on: the wall is right there, by which rooms the way joins and which stand
  // either side of that stretch.
  function wallPieces(walls,openings=[],rooms=[]) {
    const roomAt=(x,z)=>rooms.find(r=>inPolygon(x,z,r.polygon))?.id;
    const kept=[],out=[],through=openings.filter(o=>!o.entrance)
      .map(o=>({p:o.segment.coordinates[0],q:o.segment.coordinates.at(-1),ids:o.rooms||[],narrow:Boolean(o.leaf_count)||o.type==='doorway'||(o.width_m||9)<1.5}));
    for(const [wallIndex,w] of walls.entries()) {
      const c=w.segment.coordinates;
      for(let i=0;i<c.length-1;i++) {
        const a=c[i],b=c[i+1],L=Math.hypot(b[0]-a[0],b[1]-a[1]);if(L<.015)continue;
        const tx=(b[0]-a[0])/L,tz=(b[1]-a[1])/L,off=p=>Math.abs((p[0]-a[0])*-tz+(p[1]-a[1])*tx);
        let spans=[[0,1]];
        for(const k of kept) {
          if(off(k.a)>.02||off(k.b)>.02)continue;
          const s0=((k.a[0]-a[0])*tx+(k.a[1]-a[1])*tz)/L,s1=((k.b[0]-a[0])*tx+(k.b[1]-a[1])*tz)/L,lo=Math.min(s0,s1),hi=Math.max(s0,s1);
          spans=spans.flatMap(([u,v])=>hi<=u||lo>=v?[[u,v]]:[[u,Math.max(u,lo)],[Math.min(v,hi),v]].filter(([p,q])=>(q-p)*L>.02));
        }
        for(const {p,q,ids,narrow} of through) {
          if(off(p)>.06||off(q)>.06)continue;
          const s0=((p[0]-a[0])*tx+(p[1]-a[1])*tz)/L,s1=((q[0]-a[0])*tx+(q[1]-a[1])*tz)/L,lo=Math.min(s0,s1),hi=Math.max(s0,s1);
          if((Math.min(1,hi)-Math.max(0,lo))*L<.004)continue;
          if(!narrow){
            const m=(Math.min(1,hi)+Math.max(0,lo))/2*L,x=a[0]+tx*m,z=a[1]+tz*m,sides=[roomAt(x-tz*.15,z+tx*.15),roomAt(x+tz*.15,z-tx*.15)];
            if(!sides.every(id=>ids.includes(id)))continue;
          }
          spans=spans.flatMap(([u,v])=>hi<=u||lo>=v?[[u,v]]:[[u,Math.max(u,lo)],[Math.min(v,hi),v]].filter(([p,q])=>(q-p)*L>.02));
        }
        for(const [u,v] of spans){const p=[a[0]+(b[0]-a[0])*u,a[1]+(b[1]-a[1])*u],q=[a[0]+(b[0]-a[0])*v,a[1]+(b[1]-a[1])*v];out.push({w,wallIndex,a:p,b:q});kept.push({a:p,b:q});}
      }
    }
    return out;
  }
  function wall(parent,a,b,y,h,color,thick=.10,interiorColour=null,ext=null,shade=null) {
    const run=Math.hypot(b[0]-a[0],b[1]-a[1]);if(run<.015)return;
    const ux=(b[0]-a[0])/run,uz=(b[1]-a[1])/run;
    let [ea,eb]=ext||[endReach(a,-ux,-uz,thick),endReach(b,ux,uz,thick)];
    if(ea>JOINT_INSET_M)ea-=JOINT_INSET_M;if(eb>JOINT_INSET_M)eb-=JOINT_INSET_M;
    a=[a[0]-ux*ea,a[1]-uz*ea];b=[b[0]+ux*eb,b[1]+uz*eb];
    const length=run+ea+eb;
    let mats;
    if(Array.isArray(color)){const cap=wallCapColour(house,color[0],interiorColour),capMat=cap?.isMaterial?cap:material(cap);
      mats=[capMat,capMat,capMat,capMat,color[0]?.isMaterial?color[0]:material(color[0]),color[1]?.isMaterial?color[1]:material(color[1])];
      // (Only a face of its own paint takes the shade: a tile material is shared.)
      if(shade){const ang=-Math.atan2(b[1]-a[1],b[0]-a[0]),n=[Math.sin(ang),Math.cos(ang)];
        for(const [i,sgn] of [[4,1],[5,-1]])if(!color[i-4]?.isMaterial)shadeWall(mats[i],{...shade,halfLength:length/2,halfHeight:h/2,face:[n[0]*sgn,n[1]*sgn],ends:[shade.ends[0],shade.ends[1]]});}
    }else mats=material(color);
    const mesh=box(parent,length,h,thick,(a[0]+b[0])/2,y+h/2,(a[1]+b[1])/2,mats);
    mesh.rotation.y=-Math.atan2(b[1]-a[1],b[0]-a[0]);const uv=mesh.geometry.attributes.uv;for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*length,uv.getY(i)*h);return mesh;
  }
  // ---- The room's finish: its trim and the shade of its walls (the owner's Spawn rooms) ----
  // Each house its own way with its trim, by its style and its number (room-trim.mjs): baseboard,
  // crown, casings round every doorway and guards on the corners, one mesh a storey.
  const roomTrim=trimLook({id:house.id,style:house.style.style,usage:house.style.usage||(house.schema==='kerbside.inferred_house/1'||house.schema==='kerbside.inferred_residential/1'?null:'shop'),
    tier:house.style.tier,service:house.style.service_tier,wood:house.style.wood});
  const tileFrom=baseHeight(roomTrim)-.006;
  const houseSeed=[...String(house.id||'')].reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,7);
  // Ceilings in tans and not-quite-whites (docs/138), never the walls' own colour: a shade for
  // the house, a step warmer or cooler a storey.
  const neutralMix=Math.imul(houseSeed^0x9e3779b9,2654435761)>>>0;
  const ceilingBase=(neutralMix>>>8)%ROOM_NEUTRALS.length;
  const ceilingShade=(level)=>ROOM_NEUTRALS[(ceilingBase+((level*5+(neutralMix>>>20))%3)-1+ROOM_NEUTRALS.length)%ROOM_NEUTRALS.length];
  // The walls' shade (Spawn's fitted rooms): darker down to the floor and up into the ceiling,
  // into a corner where walls meet, and each way a wall faces lit a little differently -- so two
  // walls of one paint never read as one flat sheet. Laid on a wall face's own material.
  const ROOM_KEY=[-.74,-.67];
  function shadeWall(mat,{halfLength,halfHeight,aboveFloor,belowCeiling,ends,face}){
    if(!mat||mat.userData.kbRoomShade)return mat;
    const side=.88+.12*(.5+.5*(face[0]*ROOM_KEY[0]+face[1]*ROOM_KEY[1]));
    const u={kbRmA:{value:new THREE.Vector4(halfLength,halfHeight,aboveFloor,belowCeiling??9)},kbRmB:{value:new THREE.Vector4(ends[0]?1:0,ends[1]?1:0,belowCeiling===null?0:1,side)}};
    mat.userData.kbRoomShade=true;
    // (On top of the page's own hook, which lights a room as a room: set outright, the walls were
    // the only thing in a house still lit by the open sky and a sun through the roof, and the
    // trim beside them, lit as a room is, read as a dark blue-grey.)
    const page=THREE.Material.prototype.onBeforeCompile,pageKey=THREE.Material.prototype.customProgramCacheKey;
    mat.onBeforeCompile=function(sh,renderer){
      page.call(this,sh,renderer);
      Object.assign(sh.uniforms,u);
      sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nvarying vec2 kbRmL;').replace('#include <begin_vertex>','#include <begin_vertex>\nkbRmL=position.xy;');
      sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\nvarying vec2 kbRmL;uniform vec4 kbRmA;uniform vec4 kbRmB;').replace('#include <color_fragment>',`#include <color_fragment>
{float kbRmY=kbRmL.y+kbRmA.y+kbRmA.z,kbRmTop=kbRmA.w+(kbRmA.y-kbRmL.y);
 float kbRmS=(.76+.24*smoothstep(0.,.55,kbRmY))*mix(1.,.82+.18*smoothstep(0.,.42,kbRmTop),kbRmB.z);
 kbRmS*=mix(1.,.8+.2*smoothstep(0.,.45,kbRmL.x+kbRmA.x),kbRmB.x)*mix(1.,.8+.2*smoothstep(0.,.45,kbRmA.x-kbRmL.x),kbRmB.y);
 diffuseColor.rgb*=kbRmS*kbRmB.w;}`);
    };
    mat.customProgramCacheKey=function(){return 'kbRoomShade|'+pageKey.call(this);};
    return mat;
  }
  // Where walls meet: each joint of the storey's wall pieces (1 cm), the ways the walls leave it.
  function wallJoints(pieces){
    const joints=new Map(),key=p=>`${Math.round(p[0]*100)}:${Math.round(p[1]*100)}`;
    for(const {a,b} of pieces){
      const L=Math.hypot(b[0]-a[0],b[1]-a[1]);if(L<.05)continue;
      for(const [at,to] of [[a,b],[b,a]]){const k=key(at);if(!joints.has(k))joints.set(k,{at,ways:[]});
        joints.get(k).ways.push([(to[0]-at[0])/L,(to[1]-at[1])/L]);}
    }
    // A wall ending part way along another (a T) meets that one too: both its ways.
    for(const j of joints.values())for(const {a,b} of pieces){
      const L=Math.hypot(b[0]-a[0],b[1]-a[1]);if(L<.05)continue;
      const ux=(b[0]-a[0])/L,uz=(b[1]-a[1])/L,t=(j.at[0]-a[0])*ux+(j.at[1]-a[1])*uz;
      if(t<.03||t>L-.03||Math.abs((j.at[0]-a[0])*-uz+(j.at[1]-a[1])*ux)>.02)continue;
      j.ways.push([ux,uz],[-ux,-uz]);
    }
    // A corner: two or more walls, not all along one line.
    for(const j of joints.values())j.corner=j.ways.length>=2&&j.ways.some(u=>j.ways.some(v=>Math.abs(u[0]*v[1]-u[1]*v[0])>.35));
    return {at:p=>joints.get(key(p))};
  }
  function fixture(parent,o) {
    const [w,h,d]=o.size_m,role=o.role;
    if(['wall_art','wall_mirror','wall_shelf','window_display'].includes(role)){
      const frame=material(house.style.wood||'#9a7956');
      if(role==='wall_shelf'){box(parent,w,.055,d,0,.03,0,frame);for(let i=0;i<7;i++){const bh=.12+(i%3)*.045;box(parent,w*.085,bh,d*.55,-w*.38+i*w*.12,.058+bh/2,0,material(['#536f66','#af7d5c','#d5c49e'][i%3]));}}
      else if(role==='window_display'){box(parent,w,h,d,0,h/2,0,material('#ddd4bf'));for(const x of[-.3,.3]){box(parent,w*.22,.12,d*.5,x*w,h+.06,0,material('#896950'));box(parent,w*.12,.23,d*.23,x*w,h+.23,0,material('#758c81'));}}
      // A painting (textiles.mjs: one of the owner's four) in its frame, where the assets are.
      else if(role==='wall_art'&&assetBase){box(parent,w,h,d,0,h/2,0,frame);box(parent,w-.07,h-.07,.008,0,h/2,d/2+.005,textileMaterial(THREE,assetBase,'paintings',Math.abs([...String(o.id)].reduce((a,c)=>(a*31+c.charCodeAt(0))|0,5))));}
      else{box(parent,w,h,d,0,h/2,0,frame);box(parent,w-.07,h-.07,.008,0,h/2,d/2+.005,material(role==='wall_mirror'?'#aac4cb':'#e3d7ba',{metalness:role==='wall_mirror'?.65:0,roughness:.3}));if(role==='wall_art'){box(parent,w*.78,h*.32,.009,0,h*.35,d/2+.012,material('#6f8976'));box(parent,w*.34,h*.15,.01,-w*.2,h*.62,d/2+.014,material('#c79d6a'));}}return;
    }
    if(retailFixture(THREE,parent,o,house.style)||businessFixture(THREE,parent,o,house.style))return;
    if(role==='parked_car') {
      const carColours=[house.style.accent,'#d6d8d4','#596f83','#d7cbb5','#424b4b','#e3e4df','#7b3c3c'],carSeed=String(o.id).split('').reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,0);
      const paint=material(carColours[carSeed%carColours.length],{metalness:.2,roughness:.32}),glass=material('#425b66',{metalness:.3,roughness:.18});
      box(parent,w*.94,h*.42,d*.95,0,h*.39,0,paint);box(parent,w*.84,h*.36,d*.50,0,h*.75,-d*.04,glass);
      box(parent,w*.82,.06,d*.40,0,h*.94,-d*.04,paint);box(parent,w*.94,.12,.08,0,h*.24,d*.48,steel);
      for(const x of [-w*.44,w*.44])for(const z of [-d*.31,d*.31]){
        const wheel=new THREE.Mesh(new THREE.CylinderGeometry(h*.2,h*.2,w*.12,24),material('#252925'));wheel.rotation.z=Math.PI/2;wheel.position.set(x,h*.2,z);parent.add(wheel);
        const hub=new THREE.Mesh(new THREE.CylinderGeometry(h*.115,h*.115,w*.125,16),steel);hub.rotation.z=Math.PI/2;hub.position.copy(wheel.position);parent.add(hub);}
      for(const x of [-w*.32,w*.32]){box(parent,w*.19,.12,.04,x,h*.50,d*.485,material('#e5e3c6'));box(parent,w*.19,.12,.04,x,h*.50,-d*.485,material('#a64436'));}
      return;
    }
    if(role==='structural_column'||role==='structural_beam') {
      const concrete=material('#aeb3aa',{roughness:.92});box(parent,w,h,d,0,h/2,0,concrete);
      if(role==='structural_column'){box(parent,w,.06,d,0,.03,0,steel);box(parent,w,.06,d,0,h-.03,0,steel);}return;
    }
    if(role==='mailboxes') {
      box(parent,w,h,d,0,h/2,0,steel);for(let i=0;i<4;i++){box(parent,w*.85,.015,.025,0,h*(i+1)/5,d/2, dark);box(parent,w*.18,.025,.03,w*.2,h*(i+.55)/5,d/2+.01,dark);}return;
    }
    if(role==='workbench') {
      box(parent,w,.06,d,0,h-.03,0,timber(house.style.wood));for(const x of [-w*.43,w*.43])for(const z of [-d*.4,d*.4])box(parent,.045,h-.06,.045,x,(h-.06)/2,z,steel);return;
    }
    if(['commercial_range','warewash_sink','handwash_sink','prep_table','cutting_board','commercial_fridge','commercial_hood','dishwasher','dry_storage','waste_bin','service_counter','bar_counter','pickup_shelf','payment_terminal','booth','host_stand','computer'].includes(role)) {
      if(role==='commercial_range') {
        box(parent,w,h-.1,d,0,(h-.1)/2,0,steel);box(parent,w,.065,d,0,h-.03,0,dark);
        for(const x of [-w*.30,0,w*.30])for(const z of [-d*.23,d*.23]) {
          const ring=new THREE.Mesh(new THREE.TorusGeometry(.09,.018,8,24),steel);ring.rotation.x=Math.PI/2;ring.position.set(x,h+.006,z);parent.add(ring);
        }
        box(parent,w*.82,h*.45,.025,0,h*.36,d/2+.015,dark);box(parent,w*.65,.028,.045,0,h*.61,d/2+.05,steel);
        for(const x of [-w*.3,-w*.1,w*.1,w*.3]){const knob=new THREE.Mesh(new THREE.CylinderGeometry(.028,.028,.025,12),dark);knob.rotation.x=Math.PI/2;knob.position.set(x,h*.82,d/2+.03);parent.add(knob);}
      }else if(['warewash_sink','handwash_sink'].includes(role)) {
        box(parent,w,.07,d,0,h-.035,0,steel);const n=role==='warewash_sink'?3:1;
        for(let i=0;i<n;i++){const x=(i-(n-1)/2)*w/n;box(parent,w/n*.75,.06,d*.7,x,h-.06,0,dark);box(parent,w/n*.62,.04,d*.56,x,h-.07,0,steel);}
        for(const x of [-w*.42,w*.42])for(const z of [-d*.38,d*.38])box(parent,.035,h-.1,.035,x,(h-.1)/2,z,steel);
        box(parent,.025,.3,.025,0,h+.15,-d*.4,steel);box(parent,.025,.025,.22,0,h+.3,-d*.25,steel);
      }else if(role==='commercial_hood') {
        box(parent,w,h*.7,d,0,h*.65,0,steel);for(let x=-w*.44;x<w*.44;x+=.065)box(parent,.025,.018,d*.78,x,h*.27,0,dark);
        box(parent,w*.3,.35,d*.4,0,h+.175,-d*.15,steel);
      }else if(role==='commercial_fridge') {
        box(parent,w,h,d,0,h/2,0,steel);for(const sign of [-1,1]){box(parent,w*.47,h*.94,.025,sign*w*.245,h/2,d/2+.012,steel);box(parent,.025,.45,.05,sign*w*.08,h*.55,d/2+.05,dark);}
        for(let x=-w*.4;x<w*.4;x+=.055)box(parent,.018,.10,.025,x,.1,d/2+.027,dark);
      }else if(role==='cutting_board') {
        box(parent,w,h,d,0,h/2,0,timber('#b69562'));
      }else if(['prep_table','dry_storage','pickup_shelf'].includes(role)) {
        const mat=role==='prep_table'?steel:wood;
        for(const y of role==='dry_storage'?[.15,h*.4,h*.7,h]:[.15,h])box(parent,w,.045,d,0,y-.022,0,mat);
        for(const x of [-w*.44,w*.44])for(const z of [-d*.40,d*.40])box(parent,.035,h,.035,x,h/2,z,mat);
      }else if(role==='dishwasher') {
        box(parent,w,h,d,0,h/2,0,steel);box(parent,w*.9,.025,.04,0,h*.8,d/2+.025,dark);box(parent,w*.8,.18,.022,0,h*.4,d/2+.015,steel);
      }else if(role==='booth'&&(o.asset.design_id||house.style.booth_design)==='banquette') {
        // One long upholstered bench along the wall: a deep tufted back, a piped seat, a plinth.
        box(parent,w,.16,d,0,.08,0,dark);box(parent,w,.24,d*.96,0,.31,.01,velvet);
        box(parent,w,.035,d*.97,0,.445,.01,velvet);
        box(parent,w,h-.46,.17,0,(h+.46)/2,-d/2+.085,velvet);
        for(let x=-w*.46;x<w*.47;x+=.2)for(const y of [.62,.8,.96]){
          const button=new THREE.Mesh(new THREE.SphereGeometry(.016,8,6),dark);button.position.set(x+((y*10|0)%2)*.1,y,-d/2+.175);parent.add(button);}
      }else if(role==='booth'&&(o.asset.design_id||house.style.booth_design)==='laminate') {
        // A fast-food booth: a moulded laminate seat and back on a steel frame.
        box(parent,w,.40,d*.9,0,.2,0,steel);box(parent,w,.05,d,0,.43,0,laminate);
        box(parent,w,h-.45,.06,0,(h+.45)/2,-d/2+.03,laminate);
      }else if(role==='host_stand') {
        // The host's lectern, its sloped top with the bookings, a lamp.
        box(parent,w,h-.08,d,0,(h-.08)/2,0,wood);const top=box(parent,w*1.04,.04,d*1.1,0,h-.04,0,dark);top.rotation.x=.18;
        box(parent,w*.5,.012,d*.6,0,h-.005,0,cream);box(parent,.03,.22,.03,w*.38,h+.11,-d*.3,dark);
      }else if(role==='computer') {
        // The manager's computer: a screen on its stand and the keyboard before it.
        box(parent,w*.14,h*.25,d*.4,0,h*.125,-d*.2,dark);const screen=box(parent,w,h*.68,.03,0,h*.6,-d*.25,dark);
        box(parent,w*.92,h*.6,.004,0,h*.6,-d*.25+.017,material('#5f7f95',{emissive:'#1c2b36'}));
        box(parent,w*.8,.02,d*.45,0,.01,d*.22,dark);void screen;
      }else if(role==='booth') {
        const design=o.asset.design_id||house.style.booth_design||'channel';
        box(parent,w,.12,d,0,.06,0,wood);box(parent,w,.30,d,0,.27,0,wood);box(parent,w,.16,d*.94,0,.46,.02,fabric);
        box(parent,w,h-.44,.13,0,(h+.44)/2,-d/2+.065,design==='timber'?timber(house.style.wood):fabric);
        if(design==='channel')for(let x=-w*.45;x<w*.46;x+=.18)box(parent,.012,h*.44,.012,x,h*.73,-d/2+.135,cream);
        if(design==='tufted')for(let x=-w*.4;x<w*.42;x+=.24)for(const y of [.66,.87]){
          const button=new THREE.Mesh(new THREE.SphereGeometry(.018,8,6),dark);button.position.set(x,y,-d/2+.14);parent.add(button);}
        if(design==='timber')for(let x=-w*.44;x<w*.45;x+=.18)box(parent,.045,h*.48,.035,x,h*.74,-d/2+.14,timber(house.style.wood));
      }else if(['service_counter','bar_counter'].includes(role)) {
        box(parent,w,h-.07,d,0,(h-.07)/2,0,wood);box(parent,w,.07,d,0,h-.035,0,material(house.style.stone));
        for(let x=-w*.45;x<w*.45;x+=.12)box(parent,.035,h*.83,.018,x,h*.45,d/2+.01,dark);
      }else if(role==='payment_terminal') {
        box(parent,w*.45,h*.4,d*.6,0,h*.2,0,dark);const screen=box(parent,w,h*.65,d*.12,0,h*.68,0,dark);screen.rotation.x=-.35;box(parent,w*.8,h*.42,.006,0,h*.72,d*.1,material('#84a99b'));
      }else {box(parent,w,h,d,0,h/2,0,steel);box(parent,w*1.04,.04,d*1.04,0,h,0,dark);}
      return;
    }
    if(role==='bed') {
      box(parent,w,.22,d,0,.21,0);box(parent,w*.97,.23,d*.95,0,.43,0,cream);
      box(parent,w,h,.09,0,h/2,-d/2+.045);box(parent,w*.94,.035,d*.55,0,.56,d*.17,fabric);
      for(const x of w>1.2?[-w*.23,w*.23]:[0])box(parent,w*.35,.13,.38,x,.61,-d*.3,cream);
    } else if(role==='sofa'||role==='armchair') {
      box(parent,w*.9,.16,d*.85,0,.17,0,dark);box(parent,w,.24,d*.85,0,.36,0,fabric);
      box(parent,w,h*.65,.17,0,h*.65,-d*.4,fabric);
      for(const sign of [-1,1])box(parent,.14,h*.6,d,sign*(w/2-.07),h*.5,0,fabric);
      for(let i=0;i<(w>1.5?3:1);i++)box(parent,w/(w>1.5?3:1)*.8,.09,d*.62,
        w>1.5?(i-1)*w/3:0,.52,.05,cream);
    } else if(['dining_table','coffee_table','desk','nightstand'].includes(role)) {
      box(parent,w,.055,d,0,h-.0275,0,economy?material(house.style.stone):wood);
      for(const x of [-w*.39,w*.39])for(const z of [-d*.36,d*.36])box(parent,.055,h-.055,.055,x,(h-.055)/2,z,economy?steel:wood);
      // A cloth over each fine-dining table, falling a hand's breadth over the edge.
      if(finedining&&role==='dining_table'){box(parent,w+.04,.006,d+.04,0,h+.003,0,linen);
        for(const s of [-1,1]){box(parent,w+.04,.2,.006,0,h-.1,s*(d/2+.02),linen);box(parent,.006,.2,d+.04,s*(w/2+.02),h-.1,0,linen);}}
      if(role==='dining_table'&&w>=.7&&d>=.6)layTable(parent,w,d,h+(finedining?.006:0));
      // A mug left on the coffee table.
      if(role==='coffee_table'&&w>=.5){const m=new THREE.Mesh(mugGeometry(THREE),mugGlaze);m.position.set(w*.22,h,-d*.12);m.rotation.y=.7;m.castShadow=true;parent.add(m);}
    } else if(['dining_chair','office_chair','bar_stool'].includes(role)) {
      const seatY=role==='bar_stool'?.72:.46;box(parent,w,.06,d,0,seatY,0,economy?steel:fabric);if(role!=='bar_stool')box(parent,w,h-.43,.045,0,(h+.43)/2,-d/2,economy?steel:wood);
      for(const x of [-w*.36,w*.36])for(const z of [-d*.36,d*.36])box(parent,.035,role==='bar_stool'?.70:.44,.035,x,role==='bar_stool'?.35:.22,z,economy?steel:wood);
    } else if(role==='toilet') {
      box(parent,w*.62,h*.45,d*.7,0,h*.23,.06,ceramic);box(parent,w*.85,.08,d*.68,0,h*.48,.06,ceramic);
      box(parent,w*.9,h*.63,d*.25,0,h*.67,-d*.36,ceramic);
      const seat=new THREE.Mesh(new THREE.TorusGeometry(w*.31,.045,12,32),ceramic);seat.rotation.x=Math.PI/2;
      seat.scale.y=1.2;seat.position.set(0,h*.55,.08);parent.add(seat);
    } else if(role==='shower'||role==='bath_shower') {
      const H=2.05;
      if(role==='bath_shower'){
        box(parent,w*.86,.12,d*.75,0,.12,0,ceramic);
        box(parent,w,.45,.07,0,.28,-d/2+.035,ceramic);box(parent,w,.45,.07,0,.28,d/2-.035,ceramic);
        for(const x of [-w/2+.035,w/2-.035])box(parent,.07,.45,d,x,.28,0,ceramic);
        box(parent,w-.14,.018,d-.14,0,.19,0,material('#c5dbd5'));
        for(const z of [-d/2+.035,d/2-.035])box(parent,w,.045,.09,0,.51,z,ceramic);
        for(const x of [-w/2+.035,w/2-.035])box(parent,.09,.045,d,x,.51,0,ceramic);
        const drain=new THREE.Mesh(new THREE.CylinderGeometry(.035,.035,.012,20),steel);drain.position.set(-w*.33,.205,0);parent.add(drain);
      }else box(parent,w,.055,d,0,.0275,0,ceramic);
      const glass=material('#a9c7c9',{transparent:true,opacity:.20,depthWrite:false,roughness:.12});
      box(parent,.018,H-.5,d,-w/2+.01,(H+.5)/2,0,glass);
      box(parent,.025,H*.8,.025,-w*.35,H*.55,-d*.45,steel);box(parent,.18,.025,.18,-w*.35,H*.95,-d*.3,steel);
      box(parent,.025,.16,.025,-w*.36,.60,-d*.39,steel);box(parent,.025,.025,.18,-w*.36,.68,-d*.30,steel);
    } else if(['sink_counter','counter','bath_sink','cooker'].includes(role)) {
      box(parent,w*.97,h-.055,d*.98,0,(h-.055)/2,0,wood);
      box(parent,w,.055,d,0,h-.0275,0,material(house.style.stone));
      for(const x of [-w*.22,w*.22])box(parent,.12,.018,.025,x,h*.75,d/2+.01,dark);
      if(role.includes('sink')) {
        box(parent,w*.65,.018,d*.6,0,h+.005,0,dark);box(parent,w*.52,.022,d*.48,0,h+.018,.015,ceramic);
        box(parent,.025,.22,.025,w*.23,h+.11,-d*.33,dark);box(parent,.025,.025,.16,w*.23,h+.21,-d*.24,dark);
      } else if(role==='cooker') {
        for(const x of [-w*.24,w*.24])for(const z of [-d*.23,d*.23]) {
          const burner=new THREE.Mesh(new THREE.CylinderGeometry(.095,.095,.014,24),dark);
          burner.position.set(x,h+.008,z);parent.add(burner);
        }
        box(parent,w*.77,h*.48,.018,0,h*.4,d/2+.01,dark);
      }
    } else if(role==='refrigerator') {
      box(parent,w,h,d,0,h/2,0,material('#c6c7c5',{metalness:.55,roughness:.35}));
      box(parent,w*.96,.018,.025,0,h*.7,d/2+.01,dark);box(parent,.028,h*.35,.035,w*.35,h*.46,d/2+.03,dark);
    } else if(role==='closet_rail') {
      box(parent,w,.04,d,0,h,0);box(parent,w,.035,.035,0,h*.86,0,dark);
      for(let i=0;i<5;i++)box(parent,.06,h*.4,d*.65,(i-2)*w/6,h*.57,0,fabric);
    } else if(role==='washing_machine'||role==='clothes_dryer') {
      box(parent,w,h,d,0,h/2,0,ceramic);
      const drum=new THREE.Mesh(new THREE.CylinderGeometry(w*.32,w*.32,.04,32),dark);drum.rotation.x=Math.PI/2;
      drum.position.set(0,h*.48,d/2+.01);parent.add(drum);
      box(parent,w*.88,.11,.024,0,h-.10,d/2+.014,role==='clothes_dryer'?dark:material('#ccc9bf'));
      const dial=new THREE.Mesh(new THREE.CylinderGeometry(.035,.035,.025,16),steel);dial.rotation.x=Math.PI/2;dial.position.set(w*.25,h-.10,d/2+.035);parent.add(dial);
      box(parent,w*.24,.035,.008,-w*.22,h-.10,d/2+.031,material('#56888c'));
    } else if(dressedFixture(parent,o,w,h,d)) {
      // (drawn: a dressed room's piece, below)
    } else {
      box(parent,w,h,d,0,h/2,0,role.includes('item')?ceramic:wood);
    }
  }
  // A dressed room's pieces (src/smc/interiors/inference/dressing.py) as plain stand-ins, drawn
  // until (or unless) the library's model for them has loaded: their shape and colour, at their size.
  const tint=(id,list)=>list[String(id).split('').reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,0)%list.length];
  const cyl=(parent,rt,rb,h,y,mat,seg=20)=>{const m=new THREE.Mesh(new THREE.CylinderGeometry(rt,rb,h,seg),mat);m.position.y=y;m.castShadow=m.receiveShadow=true;parent.add(m);return m;};
  function dressedFixture(parent,o,w,h,d){
    const role=o.role,accent=material(house.style.accent),cloth=material(tint(o.id,[house.style.fabric,house.style.accent,'#c9b79c','#7d8b99','#a8584a']),{roughness:.95});
    const pot=material(tint(o.id,['#b46a4c','#e8e2d6','#3c3f42']),{roughness:.6});
    // A rug woven (textiles.mjs: one of the owner's four), where the assets are; else the drawn one.
    if(role==='rug'&&assetBase){parent.add(rugMesh(THREE,assetBase,Math.abs([...String(o.id)].reduce((a,c)=>(a*31+c.charCodeAt(0))|0,3)),w,d,Math.max(.008,h)));return true;}
    if(role==='rug'){box(parent,w,h,d,0,h/2,0,cloth);box(parent,w*.8,h+.002,d*.76,0,h/2+.001,0,material(tint(o.id+'f',['#d9cdb4','#3a4a5e','#8c4a3c','#e8e2d6'])),{roughness:1});return true;}
    if(role==='television'||role==='computer_monitor'){box(parent,w,h*.86,Math.min(d,.05),0,h*.57,0,material('#141618',{roughness:.25,metalness:.2}));box(parent,w*.3,h*.06,d*.6,0,h*.03,0,dark);box(parent,.05,h*.14,.03,0,h*.1,-.01,dark);return true;}
    if(role==='mirror'||role==='wall_clock'){if(role==='mirror'){box(parent,w,h,d,0,h/2,0,material(house.style.wood));box(parent,w-.06,h-.06,.006,0,h/2,d/2+.004,material('#aac4cb',{metalness:.65,roughness:.12}));}else{const f=cyl(parent,w/2,w/2,d,h/2,material('#f4f1ea'),32);f.rotation.x=Math.PI/2;const r=cyl(parent,w/2+.01,w/2+.01,d*.8,h/2,dark,32);r.rotation.x=Math.PI/2;r.position.z=-.004;}return true;}
    if(role==='towel'){box(parent,w,h,d*.5,0,h/2,0,cloth);const bar=cyl(parent,.01,.01,w+.08,h-.01,steel,10);bar.rotation.z=Math.PI/2;return true;}
    if(role==='ceiling_lamp'){cyl(parent,.006,.006,h,h/2,dark,6);cyl(parent,Math.min(w,.4)*.25,Math.min(w,.4)*.5,.22,.11,material('#efe6d2',{emissive:'#f3dcae',emissiveIntensity:.35,roughness:.8}),24);return true;}
    if(role==='floor_lamp'||role==='table_lamp'){cyl(parent,w*.3,w*.36,.03,.015,dark);cyl(parent,.012,.012,h*.78,h*.39,steel,8);cyl(parent,w*.3,w*.48,h*.24,h*.86,material('#efe6d2',{emissive:'#f3dcae',emissiveIntensity:.25,roughness:.9}),24);return true;}
    if(role==='plant'||role==='plant_small'){
      // A real plant (house-plants.mjs); until it is in, or where models are not read, a pot of earth and nothing made up in it.
      const bare=[cyl(parent,w*.32,w*.24,h*.32,h*.16,pot),cyl(parent,w*.29,w*.29,.004,h*.32+.002,material('#4a3828',{roughness:1}))];
      if(loadAsset&&assetBase)pending.push(Promise.resolve(loadAsset(new URL(PLANTS,assetBase).href)).then(scene=>{
        if(!scene)return;const plant=plantGroup(THREE,scene,housePlant(o.id,o.size_m));for(const m of bare){parent.remove(m);m.geometry.dispose();}parent.add(plant);
      }).catch(error=>assetErrors.push({id:'house-plants',message:String(error)})));
      return true;}
    if(['book','box','laptop','remote','cutting_board','toy_box','pet_bed','ottoman'].includes(role)){box(parent,w,h,d,0,h/2,0,role==='book'?material(tint(o.id,['#536f66','#af7d5c','#8a3b3b','#2f4a6b','#d5c49e'])):role==='laptop'?material('#9aa0a6',{metalness:.5,roughness:.35}):role==='remote'?dark:role==='cutting_board'||role==='toy_box'?material(house.style.wood):cloth);return true;}
    if(['bowl','plate','mug','vase','bottle','candle','kettle','pan','trash_can','basket','laundry_basket','umbrella_stand','table_clock','globe','fire_extinguisher'].includes(role)){
      const mat=role==='bottle'?material('#3f6b4a',{roughness:.2,transparent:true,opacity:.85}):role==='candle'?material('#f4efe3'):role==='pan'||role==='kettle'||role==='trash_can'?steel:role==='fire_extinguisher'?material('#b3261e',{roughness:.4}):role.includes('basket')?material('#b99569',{roughness:.9}):ceramic;
      const r=Math.min(w,d)/2;cyl(parent,r*(role==='vase'||role==='bottle'?.55:role==='bowl'?1:.92),r*(role==='bowl'?.55:.9),h,h/2,mat,role==='plate'?28:18);return true;}
    if(['wardrobe','tv_stand','sideboard','side_table','filing_cabinet','shoe_rack','dresser','nightstand','bookshelf','piano'].includes(role)){
      const body=role==='piano'?material('#18181a',{roughness:.3}):material(house.style.wood);box(parent,w,h,d,0,h/2,0,body);
      const doors=role==='wardrobe'?2:role==='filing_cabinet'?3:role==='tv_stand'||role==='sideboard'?3:0;
      for(let i=0;i<doors;i++){const vertical=role==='filing_cabinet';box(parent,vertical?w*.9:w/doors-.03,vertical?h/doors-.03:h*.8,.012,vertical?0:-w/2+(i+.5)*w/doors,vertical?(i+.5)*h/doors:h*.48,d/2+.006,material(house.style.wood,{roughness:.6}));box(parent,vertical?.12:.015,vertical?.015:.12,.02,vertical?0:-w/2+(i+.5)*w/doors+(i%2?-1:1)*(w/doors/2-.06),vertical?(i+.5)*h/doors+h/doors*.3:h*.5,d/2+.015,steel);}
      return true;
    }
    if(role==='guitar'){const b=new THREE.Mesh(new THREE.SphereGeometry(.5,16,12),material('#a86a36',{roughness:.4}));b.scale.set(w,h*.42,d*.5);b.position.y=h*.24;parent.add(b);box(parent,.05,h*.55,.03,0,h*.7,0,dark);return true;}
    if(['microwave','toaster','coffee_maker','knife_block','headphones','radio','teddy_bear','cushion','coat_rack','clothes_rack','mannequin'].includes(role)){
      const mat=role==='cushion'||role==='teddy_bear'?cloth:role==='microwave'||role==='toaster'||role==='coffee_maker'||role==='radio'?material('#d8dad6',{roughness:.4}):role==='knife_block'?material(house.style.wood):dark;
      if(role==='coat_rack'||role==='clothes_rack'||role==='mannequin'){cyl(parent,.02,.02,h,h/2,mat,8);cyl(parent,w*.35,w*.4,.03,.015,mat);return true;}
      box(parent,w,h,d,0,h/2,0,mat);if(role==='microwave')box(parent,w*.62,h*.7,.01,-w*.12,h/2,d/2+.006,material('#1d2226',{roughness:.2}));return true;
    }
    return false;
  }
  function furnish(parent,o) {
    const holder=new THREE.Group();holder.position.set(...o.position_m);holder.rotation.y=-o.rotation_deg*Math.PI/180;
    holder.userData={...o,editorTarget:{type:'object',id:o.id}, surface:`furnishing:${o.role}`,fixed:true};parent.add(holder);
    if(!holders.has(parent))holders.set(parent,new Map());holders.get(parent).set(o.id,holder);
    // (Not shown until it has something under it: groundPieces.)
    if(ground&&['object','seat'].includes(o.support?.kind))holder.visible=false;
    // A piece of the new homes stands as it is made: its own size, its front as the plan says, nothing in its place until it is in (docs/230).
    if(o.asset.as_is){
      holder.visible=true;if(!loadAsset||!assetBase)return;
      pending.push(Promise.resolve(loadAsset(new URL(o.asset.model,assetBase).href)).then(scene=>{
        if(!scene)return;const model=scene.clone(true);
        model.traverse(n=>{if(n.isMesh){n.castShadow=n.receiveShadow=true;n.userData.sharedInteriorAsset=true;}});holder.add(model);
      }).catch(error=>assetErrors.push({id:o.asset.id,message:String(error)})));
      return;
    }
    const placeholder=new THREE.Group();fixture(placeholder,o);holder.add(placeholder);
    if(o.asset.procedural||!loadAsset||!assetBase)return;
    const job=Promise.resolve(loadAsset(new URL(o.asset.model,assetBase).href)).then((scene)=>{
      if(!scene)return;const model=scene.clone(true);model.updateMatrixWorld(true);
      if(['bed','sofa','armchair','dining_chair','office_chair'].includes(o.role)) {
        const bounds=new THREE.Box3().setFromObject(model),cut=bounds.min.y+(bounds.max.y-bounds.min.y)*.75;
        let sum=0,n=0;const v=new THREE.Vector3();
        model.traverse(mesh=>{const p=mesh.geometry?.attributes?.position;if(!p)return;
          for(let i=0;i<p.count;i+=Math.max(1,Math.floor(p.count/2000))){v.fromBufferAttribute(p,i).applyMatrix4(mesh.matrixWorld);
            if(v.y>=cut){sum+=v.z-(bounds.min.z+bounds.max.z)/2;n++;}}
        });
        if(n&&sum/n>.02*(bounds.max.z-bounds.min.z))model.rotation.y=Math.PI;
        model.updateMatrixWorld(true);
      }
      const bounds=new THREE.Box3().setFromObject(model),size=bounds.getSize(new THREE.Vector3()),centre=bounds.getCenter(new THREE.Vector3());
      const [w,h,d]=o.size_m;const scale=new THREE.Vector3(w/size.x,h/size.y,d/size.z);
      model.scale.copy(scale);model.position.set(-centre.x*scale.x,-bounds.min.y*scale.y,-centre.z*scale.z);
      model.traverse(n=>{if(n.isMesh){n.castShadow=n.receiveShadow=true;n.userData.sharedInteriorAsset=true;}});
      holder.remove(placeholder);placeholder.traverse(n=>n.geometry?.dispose());holder.add(model);
      // Kerbside's bed-frame assets need bedding to represent a usable bed.
      if(o.role==='bed'&&o.asset.id==='old_bed_frame') {
        box(holder,w*.92,.16,d*.89,0,h*.53,0,cream);
        box(holder,w*.89,.03,d*.5,0,h*.64,d*.18,fabric);
      }
    }).catch(error=>assetErrors.push({id:o.asset.id,message:String(error)}));pending.push(job);
  }
  // A tiled piece of wall: 10 x 20 cm or 30 x 60 cm tiles in a running bond, or small squares, with thin grout.
  const tileLooks=new Map();
  function tiledWall(t,y){
    const look=t.look||{size:[.2,.1],colour:'#f1efe9',grout:'#cfcbc2'},key=JSON.stringify(look);
    if(!tileLooks.has(key)){
      const [tw,th]=look.size,per=Math.max(2,Math.round(.6/tw)),rows=2*Math.max(1,Math.round(.3/th)),c=document.createElement('canvas'),g=c.getContext('2d');c.width=1024;c.height=Math.round(1024*rows*th/(per*tw));
      const px=c.width/per,py=c.height/rows,gap=Math.max(2,.002/tw*px);g.fillStyle=look.grout;g.fillRect(0,0,c.width,c.height);const base=new THREE.Color(look.colour);
      for(let r=0;r<rows;r++)for(let i=-1;i<per;i++){const x=(i+(look.stack?0:(r%2)*.5))*px,k=.985+(((r*5+((i+per)%per)*3)%7)/7)*.03;g.fillStyle='#'+base.clone().multiplyScalar(k).getHexString();g.fillRect(x+gap/2,r*py+gap/2,px-gap,py-gap);g.fillStyle='#ffffff30';g.fillRect(x+gap/2,r*py+gap/2,px-gap,2);}
      const map=new THREE.CanvasTexture(c);map.colorSpace=THREE.SRGBColorSpace;map.wrapS=map.wrapT=THREE.RepeatWrapping;map.anisotropy=8;
      tileLooks.set(key,{mat:material('#ffffff',{map,roughness:.22,side:THREE.DoubleSide}),w:per*tw,h:rows*th});
    }
    const {mat,w,h}=tileLooks.get(key),[a,b]=[t.a,t.b],L=Math.hypot(b[0]-a[0],b[1]-a[1]),p=[a[0],y+t.y0,a[1],b[0],y+t.y0,b[1],b[0],y+t.y1,b[1],a[0],y+t.y1,a[1]],u0=t.u0||0,g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setAttribute('uv',new THREE.Float32BufferAttribute([u0/w,t.y0/h,(u0+L)/w,t.y0/h,(u0+L)/w,t.y1/h,u0/w,t.y1/h],2));
    g.setAttribute('normal',new THREE.Float32BufferAttribute([0,1,2,3].flatMap(()=>[t.n[0],0,t.n[1]]),3));g.setIndex([0,1,2,0,2,3]);
    const m=new THREE.Mesh(g,mat);m.receiveShadow=true;m.userData={surface:'wall_tiles',roomId:t.room_id,look};return m;
  }
  const joinery=new Map();
  function timber(color){if(joinery.has(color))return joinery.get(color);const canvas=document.createElement('canvas');canvas.width=256;canvas.height=512;const ctx=canvas.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,256,512);
    for(let i=0;i<100;i++){const x=(i*71)%256;ctx.strokeStyle=i%3?'#1f100b22':'#ffffff1c';ctx.lineWidth=i%7===0?2:1;ctx.beginPath();ctx.moveTo(x,0);ctx.bezierCurveTo(x+9,160,x-7,340,x+2,512);ctx.stroke();}
    const tex=new THREE.CanvasTexture(canvas);tex.colorSpace=THREE.SRGBColorSpace;tex.wrapS=tex.wrapT=THREE.RepeatWrapping;tex.anisotropy=4;
    const mat=material('#ffffff',{map:tex,roughness:.57});joinery.set(color,mat);return mat;
  }
  // The doors to the street, and only those: inside a building every way through is open, cased
  // in wood (docs/154-room-trim.md).
  function door(fg,f,o){
    const [a,b]=o.segment.coordinates,L=o.width_m,h=Math.min(o.height_m||2.1,wallHeight),finish=o.appearance||{design:'recessed_panels',timber:house.style.wood,frame:house.style.wood,hardware:house.style.metal,panel_count:2};
    const pivot=new THREE.Group();pivot.position.set(a[0],f.elevation_m+(o.threshold_m||0),a[1]);pivot.rotation.y=-Math.atan2(b[1]-a[1],b[0]-a[0]);fg.add(pivot);
    if(o.type==='automatic_sliding') {
      const panes=new THREE.Group();pivot.add(panes);
      const glass=material('#adc9c7',{transparent:true,opacity:.3,roughness:.12,depthWrite:false});
      const leaves=[];
      for(const side of [-1,1]){const leaf=new THREE.Group();leaf.position.x=L/2+side*L/4;panes.add(leaf);leaves.push(leaf);
        box(leaf,L/2-.025,h,.025,0,h/2,0,glass);
        for(const x of [-L/4+.025,L/4-.025])box(leaf,.035,h,.04,x,h/2,0,steel);
        for(const y of [.04,h-.04])box(leaf,L/2,.04,.04,0,y,0,steel);
        box(leaf,L/2,.045,.03,0,Math.min(1.1,h*.6),0,material(house.style.accent));}
      box(pivot,L+.16,.13,.18,L/2,h+.02,0,steel);box(pivot,.16,.07,.12,L/2,h+.11,0,dark);
      const state={x:(a[0]+b[0])/2,z:(a[1]+b[1])/2,level:f.level,segment:[a,b],leaf:panes,open:false,automatic:true,
        setOpen(value){this.open=value;leaves.forEach((leaf,i)=>leaf.position.x=L/2+(i?1:-1)*(L/4+(value?L/2:0)));}};
      doors.push(state);return;
    }
    if(o.type==='garage_door') {
      const leaf=new THREE.Group();pivot.add(leaf);const finish=material(o.source_opening?.colour||'#b5b9b0',{metalness:.25,roughness:.55});
      box(leaf,L,h,.07,L/2,h/2,0,finish);for(let y=.25;y<h;y+=.38)box(leaf,L-.06,.025,.014,L/2,y,.044,steel);
      for(const x of [.04,L-.04])box(pivot,.055,h+.08,.08,x,(h+.08)/2,.10,steel);
      box(pivot,L+.14,.12,.12,L/2,h+.02,0,steel);
      const state={x:(a[0]+b[0])/2,z:(a[1]+b[1])/2,level:f.level,segment:[a,b],leaf,open:false,angle:0,
        setOpen(value){this.open=value;leaf.scale.y=value?.04:1;leaf.position.y=value?h*.96:0;}};
      doors.push(state);return;
    }
    const leaf=new THREE.Group();pivot.add(leaf);const wood=timber(finish.timber),frame=timber(finish.frame),metal=material(finish.hardware,{metalness:.8,roughness:.3});
    const owner=f.rooms.find(r=>r.id===o.rooms[0]),dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz),cx=(a[0]+b[0])/2,cz=(a[1]+b[1])/2;
    const left=owner&&inPolygon(cx-dz/len*.2,cz+dx/len*.2,owner.polygon),angle=(left?-1:1)*Math.PI/2;
    for(const x of [-.035,L+.035])box(pivot,.075,h+.08,.15,x,(h+.08)/2,0,frame);box(pivot,L+.14,.075,.15,L/2,h+.045,0,frame);
    const w=L-.045,glazed=finish.design!=='recessed_panels';
    if(glazed&&h>1.5){
      const bottom=finish.design==='reeded_privacy'?1.22:.92,top=h-.14;
      for(const x of [.065,w-.065])box(leaf,.12,h,.045,x,h/2,0,wood);
      box(leaf,w,bottom,.045,w/2,bottom/2,0,wood);box(leaf,w,.14,.045,w/2,h-.07,0,wood);
      box(leaf,w-.24,.07,.055,w/2,bottom+.035,0,frame);
      const pane=material('#aac6c5',{transparent:true,opacity:finish.glass==='frosted_reeded'?.78:.24,roughness:finish.glass==='frosted_reeded'?.9:.08,depthWrite:false});
      box(leaf,w-.24,Math.max(.12,top-bottom),.015,w/2,(top+bottom)/2,0,pane);
      if(finish.glass==='frosted_reeded')for(let x=.14;x<w-.12;x+=.035)box(leaf,.008,top-bottom,.018,x,(top+bottom)/2,0,material('#d6e5dd',{transparent:true,opacity:.5}));
      else{box(leaf,.035,top-bottom,.045,w/2,(top+bottom)/2,0,frame);box(leaf,w-.24,.035,.045,w/2,(top+bottom)/2,0,frame);}
    }else{
      box(leaf,w,h,.04,w/2,h/2,0,wood);
      const count=finish.panel_count||2,gap=.13,panelH=(h-.25-(count-1)*gap)/count;
      for(let i=0;i<count;i++)for(const sign of [-1,1]){
        const y=.125+panelH/2+i*(panelH+gap);
        box(leaf,w-.22,panelH,.012,w/2,y,sign*.025,timber(finish.timber));
        for(const x of [.10,w-.10])box(leaf,.025,panelH+.04,.016,x,y,sign*.033,frame);
        for(const yy of [y-panelH/2,y+panelH/2])box(leaf,w-.18,.025,.016,w/2,yy,sign*.033,frame);
      }
    }
    for(const side of [-1,1]){
      const rose=new THREE.Mesh(new THREE.CylinderGeometry(.036,.036,.018,20),metal);rose.rotation.x=Math.PI/2;rose.position.set(w-.13,Math.min(1.01,h*.58),side*.047);leaf.add(rose);
      box(leaf,.13,.023,.025,w-.18,Math.min(1.01,h*.58),side*.065,metal);
    }
    for(const y of [.25,h/2,h-.25]){const hinge=new THREE.Mesh(new THREE.CylinderGeometry(.014,.014,.075,12),metal);hinge.position.set(.012,y,.025);leaf.add(hinge);}
    leaf.userData={surface:'detailed_door',design:finish.design,grade:'inferred'};
    doors.push({x:cx,z:cz,level:f.level,segment:[a,b],leaf,open:false,angle,appearance:finish});
  }
  // The inside of a storey's outside walls, for the trim: as the page has them (``lining``, metres
  // from the house's own origin and floor), or as this renderer draws them, its street doors and
  // windows cut out.
  const trims=[];
  function shellOf(f) {
    const base=f.elevation_m,at=(g)=>({...g,y0:g.y0-base,y1:g.y1-base});
    if(options.lining){
      const {rings,bays=[],gaps=[],doors=[]}=options.lining,top=base+f.height_m-.15;
      return {outline:[...rings,...bays.filter(b=>b.y0<base+.12&&b.y1>base+.5).map(b=>b.ring)],outlineTop:[...rings,...bays.filter(b=>b.y0<top-.3&&b.y1>=top-.05).map(b=>b.ring)],
        gaps:gaps.map(at).filter(g=>g.y1>0&&g.y0<f.height_m),doors:doors.filter(d=>Math.abs(d.y0-base)<.9).map(d=>({...d,h:d.y1-base})).filter(d=>d.h>1.2)};
    }
    const face=exterior?exteriorThickness/2:.08,ring=f.footprint.coordinates[0],outline=[insetRing(ring,face)],gaps=[],doors=[];
    if(exterior){
      for(const o of f.openings.filter(o=>o.entrance)){const [p,q]=[o.segment.coordinates[0],o.segment.coordinates.at(-1)];doors.push({p,q,h:(o.threshold_m||0)+Math.min(o.height_m||2.1,wallHeight)});}
      let area=0;for(let i=0;i+1<ring.length;i++)area+=ring[i][0]*ring[i+1][1]-ring[i+1][0]*ring[i][1];const s=area>0?1:-1;
      for(const o of house.envelope?.windows||[]){const a=ring[o.edge],b=ring[o.edge+1];if(!a||!b)continue;const L=Math.hypot(b[0]-a[0],b[1]-a[1])||1,ux=(b[0]-a[0])/L,uz=(b[1]-a[1])/L,to=u=>[a[0]+ux*u-uz*s*face,a[1]+uz*u+ux*s*face];
        gaps.push(at({p:to(o.u),q:to(o.u+o.w),y0:o.v,y1:o.v+o.h}));}
    }
    return {outline,outlineTop:outline,gaps,doors};
  }
  for(const f of house.storeys) {
    const fg=new THREE.Group();fg.name=`storey:${f.level}`;fg.position.y=f.level*explode;fg.visible=floor<0||floor===f.level;
    group.add(fg);floorGroups.push(fg);
    const holes=f.slab_holes||[];
    for(const area of f.outdoor_areas||[])if(area.kind==='pedestrian_path')plane(fg,area.polygon,'#c7c9bd',f.elevation_m+.018,[],'concrete');
    // The sub-floor: the whole storey's footprint, out to the middle of its outer walls, a slab
    // under the finished floors, so no crack between rooms (or at a wall's foot) shows a void.
    const wells=f.level>0?[...house.stairs.filter(s=>s.from_level===f.level-1),...(house.ramps||[]).filter(s=>s.from_level===f.level-1)].map(s=>s.footprint):[];
    // (Three centimetres in from the outline: on it, its edge lay in the house shell's own wall face,
    // and the two fought along every floor line from the street, docs/101. Still inside the walls.)
    // (Its hole for the stairs a centimetre wider than the ceiling's under it: cut on one line, the
    // two edges lay in one plane and fought all round the stairwell.)
    const slabRing=grown(f.footprint,-SLAB_INSET_M);
    const sub=slab(fg,slabRing,house.style.wood||'#8a6d4f',f.elevation_m-.14,.145,wells.map(w=>grown(w,.01)));sub.userData={surface:'subfloor',grade:'inferred'};
    for(const [k,room] of f.rooms.entries()) {
      if(room.kind==='stair'&&!(house.engine==='kerbside-homes/2'&&f.level===0))continue;
      // (Grown by a little over half the thinnest wall's depth: the finish runs in under the
      // baseboard. Two rooms' floors lap in the doorway between them, so each lies a millimetre
      // over the last: level, they fought there.)
      const mesh=plane(fg,grown(room.polygon,.055),room.materials.floor,(room.elevation_m??f.elevation_m)+.01+(k%6)*.0012,[],room.materials.floor_finish);
      mesh.userData={roomId:room.id,kind:room.kind,grade:'inferred',editorTarget:{type:room.kind==='stair'?'stairs':'floor',id:room.id,level:f.level}};
    }
    for(const region of f.finish_regions||[]){const mesh=plane(fg,region.polygon,region.color,f.elevation_m+(region.kind==='carpet'?.024:.018),[],region.finish);mesh.userData={surface:'custom_floor_region',editorTarget:{type:'floor',id:region.room_id,regionId:region.id,level:f.level},grade:'user_edit'};}
    // The ceiling: a slab out to the middle of the outer walls, from its plaster (15 cm down) up
    // to the next storey's floor, past the foot of that storey's sub-floor (14 cm), so the walls
    // run into it and it into the slab above: nothing open between them.
    // (The top storey's is thin: 15 cm thick, its upper face lay in the roof itself and came through it, docs/176.)
    // (``ceiling_m``: a new home's hangs lower where its storeys are far apart, docs/230; the slab is that much thicker, so the stair's hole has sides.)
    const under=f.ceiling_m??f.height_m-.15;
    if(ceilings){const c=slab(fg,slabRing,house.engine==='kerbside-homes/2'?'#f6f4ee':ceilingShade(f.level),f.elevation_m+under,f.level<house.storeys.length-1?f.height_m-under:TOP_CEILING_M,
      f.level<house.storeys.length-1?[...house.stairs.filter(s=>s.from_level===f.level),...(house.ramps||[]).filter(s=>s.from_level===f.level)].map(s=>s.footprint):[]);c.userData={surface:'ceiling',grade:'inferred'};}
    const pieces=wallPieces(f.walls,f.openings,f.rooms);
    jointSegments=pieces.map(p=>[p.a,p.b]);
    // The inside face of the outside walls (the page's own shell, or this one's), and the ways
    // through between the rooms.
    const shell=shellOf(f),kindOf=new Map(f.rooms.map(r=>[r.id,r.kind]));
    storeyRings=shell.outline;
    // (``bare``: two open rooms that are one space, no wall and no casing between them, docs/230.)
    const ways=f.openings.filter(o=>!o.entrance&&!o.bare).map(o=>{const [a,b]=[o.segment.coordinates[0],o.segment.coordinates.at(-1)];
      const beside=pieces.find(p=>[p.a,p.b].some(e=>Math.min(Math.hypot(e[0]-a[0],e[1]-a[1]),Math.hypot(e[0]-b[0],e[1]-b[1]))<.03)&&Math.abs((p.b[0]-p.a[0])*(b[1]-a[1])-(p.b[1]-p.a[1])*(b[0]-a[0]))<.03*Math.hypot(p.b[0]-p.a[0],p.b[1]-p.a[1])*Math.hypot(b[0]-a[0],b[1]-a[1]));
      return {a,b,width:o.width_m??Math.hypot(b[0]-a[0],b[1]-a[1]),height:o.height_m,type:o.type,leaf:o.leaf_count||0,stair:(o.rooms||[]).some(r=>kindOf.get(r)==='stair'),thick:beside?.w.thickness_m||.10,beside,source:o};});
    storeyWays=ways.map(o=>[o.a,o.b]);
    const wallsMeet=wallJoints(pieces),ceilingY=f.elevation_m+under;
    for(const {w,wallIndex,a:pa,b:pb} of pieces) {
      const firstChild=fg.children.length;const coords=[pa,pb];
      const rawPaint=w.side_materials||w.materials,originalPaint=Array.isArray(rawPaint)?rawPaint:[rawPaint,rawPaint];
      const mid=[(coords[0][0]+coords.at(-1)[0])/2,(coords[0][1]+coords.at(-1)[1])/2],dx=coords.at(-1)[0]-coords[0][0],dz=coords.at(-1)[1]-coords[0][1],length=Math.hypot(dx,dz)||1;
      const customPaint=[1,-1].map((side,i)=>{const r=f.rooms.find(r=>r.custom_finish&&inPolygon(mid[0]-dz/length*.04*side,mid[1]+dx/length*.04*side,r.polygon));return r?.materials.wall||originalPaint?.[i]||house.style.walls?.[0]||'#dcded4';});
      const y0=w.elevation_m??f.elevation_m,hw=Math.min(wallHeight,w.height_m),full=wallHeight>1.5;
      const shade={aboveFloor:y0-f.elevation_m,belowCeiling:full?Math.max(0,ceilingY-(y0+hw)):null,ends:[!!wallsMeet.at(pa)?.corner,!!wallsMeet.at(pb)?.corner]};
      for(let i=0;i<coords.length-1;i++)wall(fg,coords[i],coords[i+1],y0,hw,customPaint,w.thickness_m,null,null,shade);
      const a=coords[0],b=coords.at(-1);
      const p=[(a[0]+b[0])/2,(a[1]+b[1])/2],L=Math.hypot(b[0]-a[0],b[1]-a[1]),left=[p[0]-(b[1]-a[1])/L*.12,p[1]+(b[0]-a[0])/L*.12],right=[2*p[0]-left[0],2*p[1]-left[1]];
      const wet=point=>house.engine!=='kerbside-homes/2'&&f.rooms.some(r=>['full_bathroom','toilet','professional_kitchen'].includes(r.kind)&&inPolygon(...point,r.polygon));
      const paint=customPaint,faces=[wet(left)?floorMaterial(wallTileColour(house,paint[0]),'tile'):paint[0],wet(right)?floorMaterial(wallTileColour(house,paint[1]),'tile'):paint[1]];
      if(wet(left)||wet(right))wall(fg,a,b,f.elevation_m+tileFrom,Math.min(1.2,wallHeight)-tileFrom,faces,(w.thickness_m||.10)+.006);
      for(const child of fg.children.slice(firstChild))child.userData.editorTarget={type:'wall',index:wallIndex,level:f.level};
      segments.push({level:f.level,line:[...a,...b]});
    }
    // The woodwork, from the walls as they stand (room-trim.mjs), and the wall over each doorway:
    // the layout's walls stop at it, and it was open up to the ceiling.
    const hw=Math.min(wallHeight,under),cut=wallHeight<=1.5;
    const plan=trimPlan({outline:shell.outline,outlineTop:shell.outlineTop,gaps:shell.gaps,doors:shell.doors,openings:cut?[]:ways,ceiling:hw,cut,
      walls:pieces.map(({w,a,b})=>{const L=Math.hypot(b[0]-a[0],b[1]-a[1])||1,ux=(b[0]-a[0])/L,uz=(b[1]-a[1])/L,t=w.thickness_m||.10,h=(w.elevation_m??f.elevation_m)-f.elevation_m+w.height_m;
        return {a,b,thick:t,ea:endReach(a,-ux,-uz,t),eb:endReach(b,ux,uz,t),top:h<hw-.05?h:null};}),
      wells:f.level>0?wells.map(p=>p.coordinates[0]):[]},roomTrim);
    if(plan&&house.engine==='kerbside-homes/2') {
      // Painted corners, no timber down them; and nobody runs a moulding round the ceiling of a garage.
      plan.corners=[];
      const rough=f.rooms.filter(r=>['garage','storage'].includes(r.kind));
      if(rough.length)for(const run of plan.runs)if(run.kind==='crown') {
        const left=run.pieces.filter(({s,p,q})=>{const m=(p+q)/2;return !rough.some(r=>inPolygon(s.a[0]+s.ux*m+s.nx*.12,s.a[1]+s.uz*m+s.nz*.12,r.polygon));});
        if(left.length<run.pieces.length){run.pieces=left;run.closed=false;}
      }
      plan.runs=plan.runs.filter(run=>run.pieces.length);
    }
    for(const h of plan?.headers||[]) {
      const paint=h.opening.beside?.w,mid=[(h.a[0]+h.b[0])/2,(h.a[1]+h.b[1])/2],L=Math.hypot(h.b[0]-h.a[0],h.b[1]-h.a[1])||1,dx=(h.b[0]-h.a[0])/L,dz=(h.b[1]-h.a[1])/L;
      const sides=[1,-1].map((side,i)=>f.rooms.find(r=>inPolygon(mid[0]-dz*.12*side,mid[1]+dx*.12*side,r.polygon))?.materials.wall||(paint?.side_materials||paint?.materials||[])[i]||house.style.walls?.[0]||'#dcded4');
      const over=wall(fg,h.a,h.b,f.elevation_m+h.y0,hw-h.y0,sides,h.thick,null,[0,0],{aboveFloor:h.y0,belowCeiling:0,ends:[false,false]});
      if(over)over.userData.surface='over_doorway';
    }
    for(const mesh of trimMeshes(THREE,plan,roomTrim,{y:f.elevation_m}))fg.add(mesh);
    if(plan)trims.push(plan);
    jointSegments=null;storeyWays=[];
    if(exterior) {
      const ring=f.footprint.coordinates[0];
      // How far an outside wall runs past a corner of the plan: to where its far face meets the
      // next wall's, by the angle they turn. (Half its depth at every corner: right at a square one;
      // at any other its end stood out of the next wall's face, a strip down the corner of the room.)
      const meets=i=>{
        const n=ring.length-1,p=ring[(i-1+n)%n],c=ring[i%n],q=ring[(i+1)%n],ax=c[0]-p[0],az=c[1]-p[1],bx=q[0]-c[0],bz=q[1]-c[1];
        return exteriorThickness/2*Math.min(2,Math.tan(Math.abs(Math.atan2(ax*bz-az*bx,ax*bx+az*bz))/2));
      };
      for(let i=0;i<ring.length-1;i++) {
        const a=ring[i],b=ring[i+1],dx=b[0]-a[0],dz=b[1]-a[1],length=Math.hypot(dx,dz);if(length<.01)continue;
        const ux=dx/length,uz=dz/length,top=Math.min(wallHeight,f.height_m-.10),bottom=Math.min(0,...f.rooms.map(r=>(r.elevation_m??f.elevation_m)-f.elevation_m)),cuts=[];
        const project=p=>((p[0]-a[0])*dx+(p[1]-a[1])*dz)/length;
        for(const o of f.openings.filter(o=>o.entrance)) {
          const [p,q]=o.segment.coordinates,c=[(p[0]+q[0])/2,(p[1]+q[1])/2];
          if(Math.abs((c[0]-a[0])*dz-(c[1]-a[1])*dx)/length>.22)continue;
          cuts.push({u:project(c)-o.width_m/2,w:o.width_m,v:o.threshold_m||0,h:o.height_m});
        }
        for(const [index,o] of (house.envelope?.windows||[]).entries())if(o.edge===i)cuts.push({...o,index,kind:'window',v:o.v-f.elevation_m});
        const holes=cuts.map(o=>[Math.max(0,o.u),Math.max(bottom,o.v),Math.min(length,o.u+o.w),Math.min(top,o.v+o.h)]).filter(o=>o[2]>o[0]&&o[3]>o[1]);
        const xs=[...new Set([0,length,...holes.flatMap(o=>[o[0],o[2]]),...wallRoomCuts(f,a,b)])].sort((a,b)=>a-b),ys=[...new Set([bottom,top,...holes.flatMap(o=>[o[1],o[3]])])].sort((a,b)=>a-b);
        for(let x=0;x<xs.length-1;x++)for(let y=0;y<ys.length-1;y++) {
          const u=(xs[x]+xs[x+1])/2,v=(ys[y]+ys[y+1])/2;
          if(!holes.some(o=>u>o[0]&&u<o[2]&&v>o[1]&&v<o[3])){
            const room=wallRoom(f,a,b,u),insideLeft=inPolygon(a[0]+ux*u-uz*.2,a[1]+uz*u+ux*.2,f.inside),inner=room?.materials.wall||house.style.walls[0],outer=exteriorColor||house.style.stone;
            const p=[a[0]+ux*xs[x],a[1]+uz*xs[x]],q=[a[0]+ux*xs[x+1],a[1]+uz*xs[x+1]];
            const firstChild=fg.children.length;wall(fg,p,q,f.elevation_m+ys[y],ys[y+1]-ys[y],insideLeft?[inner,outer]:[outer,inner],exteriorThickness,inner,[x===0?meets(i):0,x===xs.length-2?meets(i+1):0]);
            for(const child of fg.children.slice(firstChild))child.userData.editorTarget={type:'exterior',edge:i,level:f.level};
          }
        }
        for(const o of cuts.filter(o=>o.kind==='window')) {
          const lo=Math.max(0,o.v),hi=Math.min(editor?f.height_m-.05:top,o.v+o.h);if(hi<=lo)continue;const firstChild=fg.children.length;
          const p=[a[0]+ux*o.u,a[1]+uz*o.u],q=[p[0]+ux*o.w,p[1]+uz*o.w];
          const glass=wall(fg,p,q,f.elevation_m+lo,hi-lo,'#5c6468',.018);glass.material.transparent=true;glass.material.opacity=.36;glass.material.depthWrite=false;
          glass.userData={surface:'canonical_window',openingId:o.id,grade:o.grade};
          const frame='#faf4e7';for(const u of [0,o.w])wall(fg,[p[0]+ux*u,p[1]+uz*u],[p[0]+ux*(u+.045),p[1]+uz*(u+.045)],f.elevation_m+lo,hi-lo,frame,.10);
          for(const v of [lo,hi-.045])wall(fg,p,q,f.elevation_m+v,.045,frame,.10);
          for(const t of o.design?.horizontal_bars||[])wall(fg,p,q,f.elevation_m+lo+(hi-lo)*t,.025,frame,.07);
          for(const t of o.design?.vertical_bars??[.5])wall(fg,[p[0]+ux*o.w*t,p[1]+uz*o.w*t],[p[0]+ux*(o.w*t+.025),p[1]+uz*(o.w*t+.025)],f.elevation_m+lo,hi-lo,frame,.07);
          for(const t of o.design?.horizontal_bars||[])wall(fg,p,q,f.elevation_m+lo+(hi-lo)*t,.025,frame,.07);
          for(const child of fg.children.slice(firstChild))child.userData.editorTarget={type:'window',index:o.index,edge:i,level:f.level};
        }
      }
      for(const balcony of house.envelope?.balconies||[]) {
        if(balcony.elevation_m<f.elevation_m||balcony.elevation_m>=f.elevation_m+f.height_m)continue;
        if(balcony.parts){for(const p of balcony.parts){const mesh=box(fg,p.w,p.h,p.d,p.position[0],p.bottom_m+p.h/2,p.position[1],material(p.colour,{roughness:p.roughness}));mesh.rotation.y=-p.yaw;mesh.userData={surface:'canonical_balcony',grade:balcony.grade};}continue;}
        const {a,b,normal:n,u,w,depth_m:d,elevation_m:y}=balcony,L=Math.hypot(b[0]-a[0],b[1]-a[1]),tx=(b[0]-a[0])/L,tz=(b[1]-a[1])/L;
        const at=(u,v)=>[a[0]+tx*u+n[0]*v,a[1]+tz*u+n[1]*v];
        const platform=plane(fg,{coordinates:[[at(u,0),at(u+w,0),at(u+w,d),at(u,d),at(u,0)]]},balcony.colour||'#565b58',y);
        platform.userData={surface:'canonical_balcony',grade:balcony.grade};
        wall(fg,at(u,d),at(u+w,d),y+1.02,.045,balcony.colour||'#565b58',.045);
        for(const x of [u,u+w])wall(fg,at(x,0),at(x,d),y+1.02,.045,balcony.colour||'#565b58',.045);
        for(let x=u;x<=u+w;x+=.16){const p=at(x,d);box(fg,.025,1.02,.025,p[0],y+.51,p[1],dark);}
      }
    }
    // The new homes (docs/230): tiles on a bath's walls where its plan lays them, and the curtains of each window.
    for(const t of f.tiles||[])fg.add(tiledWall(t,f.elevation_m));
    if(house.engine==='kerbside-homes/2'&&wallHeight>1.5)for(const o of house.envelope?.windows||[]){
      if(!o.a||o.v<f.elevation_m-.3||o.v>=f.elevation_m+f.height_m-.6)continue;
      const g=curtainGroup(THREE,{w:o.w,h:o.h,house:house.id,key:o.id,base:assetBase,shut:o.shut===true});if(!g)continue;
      const L=Math.hypot(o.b[0]-o.a[0],o.b[1]-o.a[1])||1,ux=(o.b[0]-o.a[0])/L,uz=(o.b[1]-o.a[1])/L,[nx,nz]=o.normal,inward=exteriorThickness/2+.065;
      // (its own right is the wall's way or against it: whichever makes its z look into the room)
      const along=ux*-nz+uz*nx<0?-1:1,s=along>0?o.u:o.u+o.w;
      g.position.set(o.a[0]+ux*s-nx*inward,o.v,o.a[1]+uz*s-nz*inward);g.rotation.y=Math.atan2(-uz*along,ux*along);fg.add(g);
    }
    if(exterior&&entranceDoors)for(const o of f.openings.filter(o=>o.leaf_count&&o.entrance))door(fg,f,o);
    for(const o of f.objects)furnish(fg,o);
    for(const ramp of house.ramps||[])if(ramp.from_level===f.level){
      const [a,b]=[ramp.start_m,ramp.end_m],dx=b[0]-a[0],dz=b[1]-a[1],L=Math.hypot(dx,dz),nx=-dz/L*ramp.width_m/2,nz=dx/L*ramp.width_m/2;
      const vertices=new Float32Array([a[0]-nx,ramp.bottom_m,a[1]-nz,a[0]+nx,ramp.bottom_m,a[1]+nz,b[0]+nx,ramp.top_m,b[1]+nz,b[0]-nx,ramp.top_m,b[1]-nz]);
      const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(vertices,3));g.setIndex([0,1,2,0,2,3]);g.computeVertexNormals();
      const mesh=new THREE.Mesh(g,material('#65776d',{side:THREE.DoubleSide}));mesh.receiveShadow=true;mesh.userData.surface='garage_ramp';fg.add(mesh);
      for(let t=.04;t<.98;t+=.10){const x=a[0]+dx*t,z=a[1]+dz*t,y=ramp.bottom_m+(ramp.top_m-ramp.bottom_m)*t;
        const stripe=box(fg,L*.045,.018,.09,x,y+.02,z,material('#e5c75c'));stripe.rotation.y=-Math.atan2(dz,dx);stripe.rotation.z=Math.atan2(ramp.top_m-ramp.bottom_m,L);}
      for(const side of [-1,1]){const p=[a[0]+side*nx,a[1]+side*nz],q=[b[0]+side*nx,b[1]+side*nz];
        const rail=box(fg,Math.hypot(L,ramp.top_m-ramp.bottom_m),.25,.16,(p[0]+q[0])/2,(ramp.top_m+ramp.bottom_m)/2+.125,(p[1]+q[1])/2,steel);
        rail.rotation.y=-Math.atan2(dz,dx);rail.rotation.z=Math.atan2(ramp.top_m-ramp.bottom_m,L);}
    }
    for(const bay of f.parking_bays||[]){const ring=bay.footprint.coordinates[0];for(let i=0;i<ring.length-1;i++)wall(fg,ring[i],ring[i+1],f.elevation_m+.018,.012,'#eee7cd',.05);}
    for(const lift of house.elevators||[])if(lift.levels.includes(f.level)){
      const ring=lift.footprint.coordinates[0];plane(fg,lift.footprint,'#a2abaa',f.elevation_m+.012);
      // The shaft walls are serialized in the same geometry used for walking.
    }
    // (A room of the new homes with a lamp of its own on the ceiling has no second one.)
    const lamped=new Set(house.engine==='kerbside-homes/2'?f.objects.filter(o=>o.role==='ceiling_lamp').map(o=>o.room_id):[]);
    if(wallHeight>1.5)for(const room of f.rooms.filter(r=>!['stair','closet'].includes(r.kind)&&!lamped.has(r.id))){
      const y=f.elevation_m+under-.03,tone=DOWNLIGHTS.task.includes(room.kind)?DOWNLIGHTS.cool:DOWNLIGHTS.warm;
      for(const [x,z] of downlightSpots(room.polygon)){
      // The fitting glows; it is not a light in the scene. A PointLight a room made the number of
      // lights change as houses came and went near you (1, then 16, then 29), and three.js
      // compiles every lit material again for each new count: about a hundred programs at a time,
      // a freeze of one to twenty seconds, and every pixel of the city shaded against twenty-nine
      // lights (measured in Kerbside.app, 2026-11-22). The room you are in is lit by the page's
      // one indoor light. ``options.roomLights`` keeps them for a page that shows one house alone.
      const light=new THREE.Mesh(new THREE.CylinderGeometry(.20,.23,.065,28),material(tone.body,{emissive:tone.glow,emissiveIntensity:(options.roomLights?.35:.9)*tone.gain}));light.position.set(x,y-.04,z);fg.add(light);
      if(options.roomLights){const glow=new THREE.PointLight(tone.light,.28*tone.gain,7,2);glow.position.set(x,y-.18,z);fg.add(glow);}
      }
    }

    for(const s of house.stairs.filter(s=>s.from_level===f.level&&s.guard_segment&&!s.flights)) {
      const [a,b]=s.guard_segment.coordinates,dx=b[0]-a[0],dz=b[1]-a[1],length=Math.hypot(dx,dz);
      const half=s.rise_m*Math.ceil(s.riser_count/2),height=house.storeys[f.level].height_m;
      const points=[[],[]];
      for(const side of [0,1])for(let i=0;i<=4;i++) {
        const t=i/4,offset=side===0?-.045:.045;
        const x=a[0]+dx*t-dz/length*offset,z=a[1]+dz*t+dx/length*offset;
        const y=f.elevation_m+(side===0?half*t:height-(height-half)*t);
        box(fg,.025,.9,.025,x,y+.45,z,dark);points[side].push(new THREE.Vector3(x,y+.9,z));
      }
      for(const list of points)for(let i=0;i<list.length-1;i++) {
        const a=list[i],b=list[i+1],delta=new THREE.Vector3().subVectors(b,a);
        const mesh=new THREE.Mesh(new THREE.CylinderGeometry(.025,.025,delta.length(),8),wood);
        mesh.position.copy(a).add(b).multiplyScalar(.5);
        mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),delta.normalize());fg.add(mesh);
      }
    }
    // The railing at a stair's head, where the way down is a fall (stair-guards.mjs).
    for(const g of landingGuards(house))if(g.level===f.level) {
      const {posts,from,to}=railingOf(g),y=f.elevation_m,L=Math.hypot(to[0]-from[0],to[1]-from[1]),{post_m,high_m,rail_r_m}=RAILING;
      // (Of the same make as the stair it guards, in the new homes.)
      const joined=house.stairs.some(s=>s.flights),balusters=joined?stairDress(house).iron?dark:material('#f3f0e8',{roughness:.5}):dark;
      for(const [x,z] of joined?between(from,to,.115):posts)box(fg,joined&&!stairDress(house).iron?.03:post_m,high_m,joined&&!stairDress(house).iron?.03:post_m,x,y+high_m/2,z,balusters);
      const rail=new THREE.Mesh(new THREE.CylinderGeometry(rail_r_m,rail_r_m,L,8),wood);
      rail.position.set((from[0]+to[0])/2,y+high_m,(from[1]+to[1])/2);
      rail.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),new THREE.Vector3((to[0]-from[0])/L,0,(to[1]-from[1])/L));fg.add(rail);
    }
    for(const s of house.stairs.filter(s=>s.from_level===f.level&&s.flights))fg.add(stairMeshes(THREE,house,s,{wood:timber(house.style.wood),paint:material('#f3f0e8',{roughness:.5}),iron:material(house.style.metal,{roughness:.5,metalness:.3}),runner:colour=>material(colour,{roughness:.97})}));
    for(const s of [...house.stairs.filter(s=>s.from_level===f.level&&!s.flights),...(f.level_changes||[])])for(const step of s.steps) {
      const outline=shapeOf(step.footprint),height=step.top_m-(s.base_y_m??f.elevation_m);
      const mesh=new THREE.Mesh(new THREE.ExtrudeGeometry(outline,{depth:height,bevelEnabled:false}),wood);
      mesh.rotation.x=-Math.PI/2;mesh.position.y=s.base_y_m??f.elevation_m;mesh.castShadow=mesh.receiveShadow=true;mesh.userData.editorTarget={type:'stairs',level:f.level};fg.add(mesh);
    }
  }
  group.userData={surface:'interior',grade:'inferred',engine:'kerbside-polygon-v1',house:house.id??null};
  // Nothing stands in the air (grounding.mjs, docs/148): run when every model is in, a few
  // milliseconds at a time so a house arriving is not felt.
  const grounded={moved:0,dropped:0,cords:0};
  const trianglesIn=holder=>{
    const out=[],inverse=holder.matrixWorld.clone(),m=holder.matrixWorld.clone(),v=new THREE.Vector3();
    holder.updateWorldMatrix(true,true);inverse.copy(holder.matrixWorld).invert();
    holder.traverse(n=>{const p=n.isMesh&&n.geometry?.attributes?.position;if(!p)return;
      m.multiplyMatrices(inverse,n.matrixWorld);const index=n.geometry.index,count=index?index.count:p.count;
      for(let i=0;i<count;i++){v.fromBufferAttribute(p,index?index.getX(i):i).applyMatrix4(m);out.push(v.x,v.y,v.z);}
    });
    return out;
  };
  async function groundPieces() {
    let t0=performance.now();
    for(const [index,floorGroup] of floorGroups.entries()) {
      const f=floorGroup.userData?.storey??house.storeys[index],mine=holders.get(floorGroup);if(!f||!mine)continue;
      try {
        for(const g of groundStorey(f,id=>mine.has(id)?trianglesIn(mine.get(id)):null,{windows:house.envelope?.windows||[],...(exterior?{outer_m:exteriorThickness/2+.003}:{})})) {
          if(performance.now()-t0>3){await new Promise(r=>setTimeout(r,8));t0=performance.now();}
          const holder=g&&mine.get(g.id);if(!holder)continue;
          if(g.drop){if(keepAll)continue;grounded.dropped++;holder.removeFromParent();mine.delete(g.id);continue;}
          if(g.cord_m){const cord=new THREE.Mesh(new THREE.CylinderGeometry(.006,.006,g.cord_m,6),dark);cord.position.y=holder.userData.size_m[1]+g.cord_m/2;holder.add(cord);grounded.cords++;continue;}
          holder.position.set(...g.at);if(g.rotation_deg!==undefined)holder.rotation.y=-g.rotation_deg*Math.PI/180;
          holder.userData.position_m=g.at;grounded.moved++;
        }
      } catch(error){assetErrors.push({id:`grounding:${f.level}`,message:String(error)});}
      for(const holder of mine.values())holder.visible=true;
    }
    return grounded;
  }
  const ready=Promise.all(pending).then(async done=>{if(ground&&house.engine!=='kerbside-homes/2')await groundPieces();return done;});
  return {group,floorGroups,doors,segments,pending,assetErrors,ready,grounded,trims,trimLook:roomTrim};
}
