// Render-only grass, as it grows in the owner's Spawn world (fescue.js there, 2026-12-23), rewritten
// for Kerbside: curved blades with a rib, each its own height, lean and green, thick at your feet and
// thinning with distance while they widen, until past GRASS_RANGE_M the lawn's own picture -- which is
// always under them -- is all there is. A blade out of view, behind something or far off costs nothing.
//
// Everything is asked of a *sod*, half a metre square: whether grass grows there (sixteen squares of
// 12.5 cm, so a path's edge is kept), how high the ground is, how long the grass is and how much of it.
// The blades are one pattern, the same in the page and in Unreal (tools/unreal/foliage_setup.py takes
// sodBlades and FESCUE from here), moved round in each sod and never seen to repeat, because their
// height, lay and colour come from where they stand in the world. No change to land-cover truth.
function hash(x,z,s){let h=Math.imul(x^s,374761393)^Math.imul(z,668265263);h=Math.imul(h^h>>>13,1274126177);return ((h^h>>>16)>>>0)/4294967296;}
export const SOD_M=.5,SOD_CUTS=4,GRASS_RANGE_M=28;
//: How many of a sod's blades stand at each distance. A level holds the first so many of the same
//: ranked blades, and its last ones have shrunk to nothing by where the next level takes over
//: (bladesAt there is the next level's count), so no swap is ever seen.
export const SOD_LEVELS=[{blades:1024,to:2.8},{blades:448,to:4.5},{blades:192,to:7.15},{blades:80,to:11.4},{blades:32,to:18.7},{blades:12,to:GRASS_RANGE_M}];
export const bladesAt=d=>Math.min(1024,4200/(d*d+1.6));
//: How much of the full sward grows on each kind of ground, and how long it is (1 = a rough meadow).
export const SWARD={lawn:{cover:1,len:.6},meadow:{cover:.8,len:1.25},forest:{cover:.28,len:.95}};
//: Whether a place is under a wood: WOODS_TREES or more of ``trees`` ({x, z}) in the 24 m round it.
export const WOODS_TREES=6;
export function woodsFrom(trees){
  const grid=new Map(),key=(i,j)=>(i+65536)*131072+j+65536;
  for(const t of trees){const k=key(Math.floor(t.x/8),Math.floor(t.z/8));grid.set(k,(grid.get(k)||0)+1);}
  return (x,z)=>{const i=Math.floor(x/8),j=Math.floor(z/8);let n=0;
    for(let a=-1;a<2;a++)for(let b=-1;b<2;b++)n+=grid.get(key(i+a,j+b))||0;
    return n>=WOODS_TREES;};
}
//: The eye as the grass wants it: where it is, which way it looks on the flat, half the angle it sees.
export function eyeOnGrass(camera){
  if(!camera?.isPerspectiveCamera)return null;
  const q=camera.quaternion,dx=-2*(q.x*q.z+q.w*q.y),dz=-1+2*(q.x*q.x+q.y*q.y),flat=Math.hypot(dx,dz)||1;
  // (Looking well down, the ground on every side of the feet is in view.)
  const up=Math.tan(camera.fov*Math.PI/360),half=flat<.75?Math.PI:Math.atan(up*Math.hypot(1,camera.aspect||1));
  return {x:camera.position.x,y:camera.position.y,z:camera.position.z,dx:dx/flat,dz:dz/flat,half};
}
//: The sod's blades in rank order: any first so many of them are spread evenly over the square
//: (a low-discrepancy sequence, jittered; about one in three beside the blade before it, as tillers
//: share a root). ``s`` and ``o`` are eight numbers of its own.
export function sodBlades(count=SOD_LEVELS[0].blades){
  const blades=[];
  for(let k=0;k<count;k++){
    const r=n=>hash(k,n,733);
    let x=(k*.7548776662466927+.31+.06*(r(1)-.5))%1,z=(k*.5698402909980532+.17+.06*(r(2)-.5))%1;
    if(k>12&&r(3)<.34){const near=blades[k-1-Math.floor(r(4)*3)];x=near.x/SOD_M+.05*(r(5)-.5);z=near.z/SOD_M+.05*(r(6)-.5);}
    blades.push({x:Math.min(.999,Math.max(0,x))*SOD_M,z:Math.min(.999,Math.max(0,z))*SOD_M,rank:k,
      s:[r(11),r(12),r(13),r(14)],o:[r(15),r(16),r(17),r(18)]});
  }
  return blades;
}
//: A blade's five points: which side, how far up.
export const BLADE_POINTS=[[-1,0],[1,0],[-1,.5],[1,.5],[0,1]],BLADE_FACES=[0,1,2,1,3,2,2,3,4];
//: The blade's shape and colour, once, in words GLSL and HLSL share (fescueHlsl turns them): from
//: P (where it is rooted, world metres), side, t, rank, s, o, d (metres from the eye), len, cover, hue.
//: Gives rise and foot (m), face (its normal, y up), green (linear), canopy (0 in the shade of the
//: sward, 1 in the sun).
export const FESCUE_HELPERS=`float fesHash(vec2 p){vec3 q=fract(vec3(p.x,p.y,p.x)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float fesNoise(vec2 p){vec2 i=floor(p);vec2 f=p-i;f=f*f*(3.-2.*f);
return mix(mix(fesHash(i),fesHash(i+vec2(1.,0.)),f.x),mix(fesHash(i+vec2(0.,1.)),fesHash(i+vec2(1.,1.)),f.x),f.y);}
`;
export const FESCUE=`float D=min(1024.,4200./(d*d+1.6))*cover;
float weight=smoothstep(0.,max(1.,.46*D),D-rank)*(1.-smoothstep(${(GRASS_RANGE_M*.62).toFixed(2)},${GRASS_RANGE_M.toFixed(1)},d));
float colony=fesNoise(P*.23)-.5;
float shoots=fesNoise(vec2(.673*P.x-.74*P.y,.74*P.x+.673*P.y)*1.13+9.)-.5;
float fine=fesNoise(P*3.1+17.)-.5;
float life=clamp(colony*.93+shoots*.74,-.53,.65);
float straw=clamp((fesNoise(P*.41+71.)-.5)*1.23+fine*.84,-.65,.74);
float turnA=6.2832*o.x;
vec2 lay=normalize(vec2(cos(turnA),sin(turnA))+vec2(shoots*1.52+fine*1.19+.12,fine*1.36-colony*1.19));
float bend=t*t;
float twist=.87*(s.x-.5)+.56*t*(s.w-.5);
vec2 across=vec2(-lay.y,lay.x)*cos(twist)-lay*sin(twist);
float bent=1.-smoothstep(.1,.36,o.z);
float tall=(.092+.162*s.z+.048*o.w)*len*weight*(1.02+.73*life);
vec2 lean=lay*(.36+.55*o.y+.29*bent);
rise=tall*(t+.16*t*(1.-t)-bend*(.13*o.y+.32*bent));
float wide=(.0022+.0025*s.y+.0014*bent)*(1.03-.24*life+.26*fine)*min(9.,1.+.42*max(0.,d-.8))*(1.+.39*t-1.28*t*t)*weight;
foot=tall*lean*(.36*t+.64*bend)+across*side*wide;
float key=clamp(.5+hue+.48*(o.z-.5)+.16*(o.w-.5)+.61*straw-.19*life,0.,1.);
vec3 dye=mix(vec3(.015,.062,.018),vec3(.166,.304,.046),key*key);
dye=mix(dye,vec3(.032,.149,.037),.35*s.y);
dye=mix(dye,vec3(.171,.154,.038),.42*smoothstep(.14,.68,straw));
float dry=s.w+.11*straw-.07*life;
dye=mix(dye,mix(vec3(.12,.074,.026),vec3(.31,.232,.075),smoothstep(.931,.997,dry)),step(.931,dry));
float far=smoothstep(5.,20.,d);
face=normalize(vec3(across.y*(1.-.63*far),.85+.56*t,-across.x*(1.-.63*far)));
canopy=clamp(rise/max(.055,.188*len),0.,1.);
float vitality=(.77+.46*s.x)*(.68+.61*t)*(1.-.21*bent);
green=mix(dye*vitality,vec3(.056,.123,.028)*(.74+.42*t),.55*far)*mix(.3,1.3,smoothstep(.045,.88,canopy));
`;
//: The same for Unreal's Custom node, whose body cannot hold functions: they go in a struct.
export function fescueHlsl(){
  const turn=code=>code.replace(/\bvec([234])\b/g,'float$1').replace(/\bfract\b/g,'frac').replace(/\bmix\b/g,'lerp');
  return {helpers:`struct FesNoise{${turn(FESCUE_HELPERS)}} fes;\n`,body:turn(FESCUE).replace(/\bfesNoise\(/g,'fes.fesNoise(')};
}
// Match the triangles actually drawn, not a differently interpolated height field.
export function triangleGroundSampler(meshes,cell=4){
  // The triangles as nine numbers each in one array, and for each grid cell the list of the
  // triangles over it. It was an object a triangle holding three lists of three numbers, in
  // lists keyed by strings: 120 MB kept for the Marina's ground (measured 2026-11-16), for the
  // same answers. Kept as doubles: the same numbers the meshes hold, whatever they hold them as.
  const grid=new Map(),keyOf=(x,z)=>(x+1048576)*2097152+z+1048576;
  let tri=new Float64Array(9*4096),count3=0;
  for(const mesh of meshes){
    const p=mesh.geometry.getAttribute('position'),index=mesh.geometry.getIndex();
    const count=index?index.count:p.count;
    // Read straight from plain arrays: through getX a value at a time, with lists made for every
    // triangle, this was a tenth of a second of a window's build (2026-11-05). Same numbers.
    const plain=a=>a&&!a.isInterleavedBufferAttribute&&!a.normalized;
    const P=plain(p)&&p.itemSize===3?p.array:null,I=index&&plain(index)?index.array:null;
    for(let i=0;i<count;i+=3){
      if(count3+9>tri.length){const more=new Float64Array(tri.length*2);more.set(tri);tri=more;}
      for(let k=0;k<3;k++){
        const n=index?(I?I[i+k]:index.getX(i+k)):i+k,o=count3+k*3;
        if(P){tri[o]=P[n*3];tri[o+1]=P[n*3+1];tri[o+2]=P[n*3+2];}
        else{tri[o]=p.getX(n);tri[o+1]=p.getY(n);tri[o+2]=p.getZ(n);}
      }
      const ax=tri[count3],az=tri[count3+2],bx=tri[count3+3],bz=tri[count3+5],cx=tri[count3+6],cz=tri[count3+8];
      const den=(bz-cz)*(ax-cx)+(cx-bx)*(az-cz);
      if(Math.abs(den)<1e-10)continue;
      const minX=Math.floor(Math.min(ax,bx,cx)/cell),maxX=Math.floor(Math.max(ax,bx,cx)/cell);
      const minZ=Math.floor(Math.min(az,bz,cz)/cell),maxZ=Math.floor(Math.max(az,bz,cz)/cell);
      for(let z=minZ;z<=maxZ;z++)for(let x=minX;x<=maxX;x++){
        const key=keyOf(x,z);let list=grid.get(key);if(!list)grid.set(key,list=[]);list.push(count3);
      }
      count3+=9;
    }
  }
  tri=tri.slice(0,count3);
  const sample=(x,z)=>{
    let y=null;
    const list=grid.get(keyOf(Math.floor(x/cell),Math.floor(z/cell)));
    if(list)for(let n=0;n<list.length;n++){
      const o=list[n],ax=tri[o],ay=tri[o+1],az=tri[o+2],bx=tri[o+3],by=tri[o+4],bz=tri[o+5],cx=tri[o+6],cy=tri[o+7],cz=tri[o+8];
      const den=(bz-cz)*(ax-cx)+(cx-bx)*(az-cz);
      const u=((bz-cz)*(x-cx)+(cx-bx)*(z-cz))/den;
      const v=((cz-az)*(x-cx)+(ax-cx)*(z-cz))/den,w=1-u-v;
      if(Math.min(u,v,w)<-1e-7)continue;
      const at=ay*u+by*v+cy*w;y=y===null?at:Math.max(y,at);
    }return y;
  };
  // The grid let go with the world it was drawn from: a closure kept anywhere keeps no triangles.
  sample.clear=()=>{grid.clear();tri=new Float64Array(0);};
  return sample;
}
//: What every grass layer has done, for checking from outside (globalThis.__kerbsideGrassStats()):
//: sods looked at and how many had grass, times the drawn list was made, and blades drawn.
const grassLayers=[];
export function grassStats(){return grassLayers.map(l=>({...l.stats,meshes:l.group.children.length,sods:l.counts()}));}
globalThis.__kerbsideGrassStats=grassStats;
//: The sods round a place, nearest first, as steps from the one it stands in.
let ringSteps=null;
function sodRing(){
  if(ringSteps)return ringSteps;
  const n=Math.ceil(GRASS_RANGE_M/SOD_M)+1,all=[];
  for(let j=-n;j<=n;j++)for(let i=-n;i<=n;i++)if(i*i+j*j<=n*n)all.push([i,j]);
  all.sort((a,b)=>a[0]*a[0]+a[1]*a[1]-b[0]*b[0]-b[1]*b[1]);
  return ringSteps=Int16Array.from(all.flat());
}
//: ``sample(x,z)`` is the ground there, or null where no grass grows: {y, cover, len, hue}, the last
//: three a lawn's where it does not say. ``fullness`` thins every sward (a phone's).
export function createGrassStrands(THREE,{sample,parent,onMesh=()=>{},motion=null,fullness=1}={}){
  const group=new THREE.Group();group.name='inferred-grass-strands';parent.add(group);
  const stats={sampled:0,grassy:0,fills:0,invalidations:0,blades:0};
  const material=new THREE.MeshStandardMaterial({color:0xffffff,side:THREE.DoubleSide,roughness:.96,metalness:0});
  material.onBeforeCompile=shader=>{ globalThis.__kerbsideProxyLight?.patch?.(shader);
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>',`#include <common>
attribute vec4 bladeA;attribute vec4 bladeS;attribute vec4 bladeO;attribute vec3 sodA;attribute vec4 sodB;attribute vec2 sodC;
varying vec3 vFesGreen;varying vec3 vFesBlade;
${FESCUE_HELPERS}
void fescue(vec2 P,float side,float t,float rank,vec4 s,vec4 o,float d,float len,float cover,float hue,out float rise,out vec2 foot,out vec3 face,out vec3 green,out float canopy){
${FESCUE}}`)
      .replace('#include <beginnormal_vertex>',`#include <beginnormal_vertex>
// (Each sod's pattern is moved round within it by its own amount, or thin grass stood in rows.)
vec2 fesU=fract(bladeA.zw/${SOD_M.toFixed(2)}+vec2(fesHash(sodA.xz),fesHash(sodA.zx+31.7))),fesR=(fesU-.5)*${SOD_M.toFixed(2)};
ivec2 fesQ=ivec2(clamp(floor(fesU*${SOD_CUTS.toFixed(1)}),0.,${(SOD_CUTS-1).toFixed(1)}));
bool fesGrows=((int(sodB.z)>>(fesQ.x+${SOD_CUTS}*fesQ.y))&1)==1;
vec3 fesRoot=vec3(sodA.x+fesR.x,sodA.y+dot(fesR,sodB.xy)-.012,sodA.z+fesR.y),fesFace,fesGreen;
float fesRise,fesCanopy;vec2 fesFoot;
fescue(fesRoot.xz,bladeA.x,bladeA.y,bladeS.w,vec4(bladeS.xyz,bladeO.w),vec4(bladeO.xyz,fract(bladeS.x*7.31+bladeO.y)),
  length((modelViewMatrix*vec4(fesRoot,1.)).xyz),sodB.w,sodC.x,sodC.y,fesRise,fesFoot,fesFace,fesGreen,fesCanopy);
// (A blade on a path has all its points in one place, so it is no triangle.)
vec3 fesAt=fesGrows?fesRoot+vec3(fesFoot.x,fesRise+dot(fesFoot,sodB.xy),fesFoot.y):fesRoot;
objectNormal=fesFace;vFesGreen=fesGreen;vFesBlade=vec3(bladeA.x,bladeA.y,fesCanopy);
#define position fesAt`);
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>','#include <common>\nvarying vec3 vFesGreen;varying vec3 vFesBlade;')
      .replace('#include <color_fragment>',`#include <color_fragment>
{float fesU=abs(vFesBlade.x),fesW=min(2.,fwidth(vFesBlade.x));
float fesRib=1.+.26*(1.-smoothstep(.013,.14+fesW*.21,fesU))+.147*vFesBlade.x+.13*smoothstep(.76,.98,fesU);
diffuseColor.rgb=vFesGreen*mix(1.05,fesRib,1.-smoothstep(.46,1.67,fesW))*vec3(1.+.15*vFesBlade.y,1.,1.-.15*vFesBlade.y);}`)
      // Lit as a sward is, from above, whichever side of a blade is seen.
      .replace('#include <normal_fragment_begin>','#include <normal_fragment_begin>\nnormal=normalize(vNormal);');
  };material.customProgramCacheKey=()=>'fescue-v1';
  // Wind and a walker's feet bend the blades (foliage-motion.mjs); bladeT is root 0 to tip 1.
  motion?.apply(material,'grass');

  // What each sod is, kept by where it is (a torus: a sod's place is taken by the one 80 m on).
  const N=160,cells=N*N,atI=new Int32Array(cells).fill(0x7fffffff),atJ=new Int32Array(cells),mask=new Uint16Array(cells),land=new Float32Array(cells*6);
  const wrap=v=>((v%N)+N)%N;
  function look(i,j,k){
    atI[k]=i;atJ[k]=j;stats.sampled++;
    let bits=0,n=0,y=0,dx=0,dz=0,cover=1,len=SWARD.lawn.len,hue=0;const q=SOD_M/SOD_CUTS,x0=i*SOD_M,z0=j*SOD_M;
    // Four of the sixteen first: most ground has no grass at all, and is settled by those.
    for(let pass=0;pass<2;pass++){
      for(let b=0;b<16;b++){
        const u=b%4,v=b>>2,first=(u===0||u===2)&&(v===1||v===3);if(first===(pass===1))continue;
        const at=sample(x0+(u+.5)*q,z0+(v+.5)*q);if(!at||!Number.isFinite(at.y))continue;
        bits|=1<<b;n++;y+=at.y;dx+=at.y*(u-1.5);dz+=at.y*(v-1.5);cover=at.cover??1;len=at.len??SWARD.lawn.len;hue=at.hue??0;
      }
      if(!n)break;
    }
    mask[k]=bits;if(!bits)return;
    stats.grassy++;const o=k*6,whole=n===16;
    // (The slope from a whole sod only: a cut one's heights lean to the side that is there.)
    land[o]=y/n;land[o+1]=whole?dx/(20*q):0;land[o+2]=whole?dz/(20*q):0;land[o+3]=len;land[o+4]=cover*fullness;land[o+5]=hue;
  }
  const levels=SOD_LEVELS.map((level,index)=>{
    const inner=index?SOD_LEVELS[index-1].to:0,room=Math.ceil(Math.PI*((level.to+1.5)**2-Math.max(0,inner-1.5)**2)/(SOD_M*SOD_M));
    const g=new THREE.InstancedBufferGeometry(),A=[],S=[],O=[],T=[],I=[];
    sodBlades(level.blades).forEach((b,k)=>{
      for(const [side,t] of BLADE_POINTS){A.push(side,t,b.x,b.z);S.push(b.s[0],b.s[1],b.s[2],b.rank);O.push(b.o[0],b.o[1],b.o[2],b.s[3]);T.push(t);}
      for(const f of BLADE_FACES)I.push(k*BLADE_POINTS.length+f);
    });
    g.setAttribute('position',new THREE.BufferAttribute(new Float32Array(T.length*3),3));
    g.setAttribute('normal',new THREE.BufferAttribute(Float32Array.from({length:T.length*3},(_,k)=>k%3===1?1:0),3));
    for(const [name,list,size] of [['bladeA',A,4],['bladeS',S,4],['bladeO',O,4],['bladeT',T,1]])g.setAttribute(name,new THREE.BufferAttribute(new Float32Array(list),size));
    g.setIndex(I);
    const put=(name,size)=>{const a=new THREE.InstancedBufferAttribute(new Float32Array(room*size),size);a.setUsage?.(THREE.DynamicDrawUsage);g.setAttribute(name,a);return a;};
    const a=put('sodA',3),b=put('sodB',4),c=put('sodC',2);g.instanceCount=0;
    const mesh=new THREE.Mesh(g,material);mesh.frustumCulled=false;mesh.receiveShadow=true;mesh.visible=false;
    mesh.userData={surface:'grass_strands',inferred:true,liftedOntoGround:true};onMesh(mesh);group.add(mesh);
    return {to:level.to,blades:level.blades,room,mesh,a,b,c,n:0};
  });
  grassLayers.push({stats,group,counts:()=>levels.map(l=>l.n)});
  let last=null,pending=true,lastFill=-1e9;
  function fill(x,y,z,view,until){
    const ring=sodRing(),ci=Math.floor(x/SOD_M),cj=Math.floor(z/SOD_M);pending=false;
    const cone=view?Math.cos(Math.min(Math.PI,view.half+.22)):-2;let looked=0;
    for(const l of levels)l.n=0;
    for(let r=0;r<ring.length;r+=2){
      const i=ci+ring[r],j=cj+ring[r+1],px=(i+.5)*SOD_M-x,pz=(j+.5)*SOD_M-z,flat=Math.hypot(px,pz);
      if(flat>GRASS_RANGE_M)break;
      // Behind the eye nothing is drawn: the turf's own picture is there, and is not seen either.
      if(view&&flat>3&&px*view.dx+pz*view.dz<flat*cone-1.2)continue;
      const k=wrap(j)*N+wrap(i);
      if(atI[k]!==i||atJ[k]!==j){
        // The ground is read a little at a time, nearest first, so a frame is never held for it.
        if(pending||((++looked&15)===0&&performance.now()>until)){pending=true;continue;}
        look(i,j,k);
      }
      if(!mask[k])continue;
      const o=k*6,d=Math.hypot(flat,y-land[o]);if(d>GRASS_RANGE_M)continue;
      let l=0;while(l<levels.length-1&&d>levels[l].to+.6)l++;
      const level=levels[l];if(level.n>=level.room)continue;
      const n=level.n++,A=level.a.array,B=level.b.array,C=level.c.array;
      A[n*3]=(i+.5)*SOD_M;A[n*3+1]=land[o];A[n*3+2]=(j+.5)*SOD_M;
      B[n*4]=land[o+1];B[n*4+1]=land[o+2];B[n*4+2]=mask[k];B[n*4+3]=land[o+3];
      C[n*2]=land[o+4];C[n*2+1]=land[o+5];
    }
    stats.fills++;stats.blades=0;
    for(const l of levels){
      l.mesh.visible=l.n>0;l.mesh.geometry.instanceCount=l.n;stats.blades+=l.n*l.blades;if(!l.n)continue;
      for(const a of [l.a,l.b,l.c]){a.clearUpdateRanges?.();a.addUpdateRange?.(0,l.n*a.itemSize);a.needsUpdate=true;}
    }
  }
  //: Each frame, with where the walker is, how high the eye is over that ground and -- where the page
  //: has it in these coordinates -- the eye itself: {x, y, z, dx, dz (the way it looks, on the flat),
  //: half (half the angle it sees)}. Without it the grass is all round the walker.
  return {group,update(x,z,eyeHeight=0,view=null){
    const show=eyeHeight<GRASS_RANGE_M;if(group.visible!==show){group.visible=show;last=null;}if(!show)return;
    const now=performance.now(),px=view?view.x:x,pz=view?view.z:z,py=view?view.y:(sample(x,z)?.y??NaN)+eyeHeight;
    const moved=!last||Math.hypot(px-last.x,pz-last.z)>=.5||Math.abs(py-last.y)>.5||(view&&view.dx*last.dx+view.dz*last.dz<.995);
    if(!moved&&!pending||now-lastFill<33)return;
    last={x:px,y:py,z:pz,dx:view?.dx??0,dz:view?.dz??0};lastFill=now;
    fill(px,Number.isFinite(py)?py:eyeHeight,pz,view,now+1.5);
  },invalidate(){stats.invalidations++;atI.fill(0x7fffffff);last=null;pending=true;for(const l of levels){l.n=0;l.mesh.visible=false;}},
  dispose(){for(const l of levels)l.mesh.geometry.dispose();material.dispose();parent.remove(group);
    const at=grassLayers.findIndex(l=>l.group===group);if(at>=0)grassLayers.splice(at,1);}};
}
