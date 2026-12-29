// Render-only grass, set from scanned blades (docs/183): the sheet of a scanned grass is cut into its
// single strands and set again as tufts (tools/materials/grass_tufts.py), and here some hundreds of
// tufts stand to every square metre near you, each two quads, over a thatch of the same strands lying
// flat, so neither the soil nor the lawn's own picture shows between them. Every strand has a colour
// of its own: dark healthy green, a lighter one, yellow, brown. How long the grass is, how even and
// how much it stands in clumps comes from where it grows (SWARD): a mown lawn, a park, a wood.
//
// Everything is asked of a *sod*, half a metre square: whether grass grows there (sixteen squares of
// 12.5 cm, so a path's edge is kept), how high the ground is, how long the grass is and how much of it.
// The tufts are one pattern, the same in the page and in Unreal (tools/unreal/grass_setup.py takes
// sodBlades and FESCUE from here), moved round in each sod and never seen to repeat, because their
// height, lay and colour come from where they stand in the world. No change to land-cover truth.
function hash(x,z,s){let h=Math.imul(x^s,374761393)^Math.imul(z,668265263);h=Math.imul(h^h>>>13,1274126177);return ((h^h>>>16)>>>0)/4294967296;}
export const SOD_M=.5,SOD_CUTS=4,GRASS_RANGE_M=28;
//: How many of a sod's tufts stand at each distance. A level holds the first so many of the same
//: ranked tufts, and its last ones have shrunk to nothing by where the next level takes over
//: (bladesAt there is no more than the next level's count), so no swap is ever seen. The thatch lies
//: under all but the furthest, where the lawn's own picture is as good.
export const SOD_LEVELS=[{blades:160,to:3.2,thatch:true},{blades:104,to:5,thatch:true},{blades:60,to:8,thatch:true},{blades:32,to:12.5,thatch:true},{blades:16,to:19,thatch:true},{blades:8,to:GRASS_RANGE_M,thatch:false}];
export const bladesAt=d=>Math.min(160,2095/(d*d+9.9));
//: What grows on each kind of ground. cover: how much of it; len: how long, 1 = 20 cm; kind: how it
//: stands (the shader's own words for it): 0 mown and even, 1 a park's, let grow a little and uneven,
//: 2 long, 3 a wood's -- tall, in clumps, and falling about.
export const SWARD={lawn:{cover:1,len:.3,kind:0},park:{cover:1,len:.52,kind:1},meadow:{cover:1,len:1.05,kind:2},forest:{cover:.86,len:1.5,kind:3}};
//: How the lawn looks: the owner's sliders (tools/dev/grass_tuner). Set for the mown lawn, and the park's,
//: the meadow's and the wood's follow it, since each is what SWARD makes of the same numbers. Looks only:
//: where grass grows is not here. Page and Unreal take them from this one place.
//:   full, long, even, wide, lean, droop: of what stood there before, 1 = the same (even: how uneven).
//:   contrast: one strand's light against the next's; dry: how many are straw; patch: how much that
//:   changes from place to place; root, tip, floor: the light down among the stems, at the tips, on the
//:   thatch; bright, sat, warm (yellower, or bluer under 0), green (greener, or browner under 0).
export const GRASS_LOOK=Object.freeze({full:.84,long:1.06,even:1.12,wide:1,lean:1.51,droop:1,contrast:.45,dry:.13,patch:1.15,root:.29,tip:1.3,floor:.74,bright:.53,sat:.88,warm:0,green:-.25});
//: The shader's words with the look's numbers in them; or, for the editor, the names of its uniforms.
export const lookIn=(text,look=GRASS_LOOK,live=false)=>text.replace(/@(\w+)@/g,(_,k)=>{if(!(k in GRASS_LOOK))throw new Error(`no grass look ${k}`);return live?`fesLook_${k}`:`(${Number(look[k]??GRASS_LOOK[k]).toFixed(5)})`;});
//: The same change of colour for a flat picture of a lawn, further off than any strand (linear r, g, b).
export function lookColour([r,g,b],look=GRASS_LOOK){
  const l=.2126*r+.7152*g+.0722*b,at=v=>Math.max(0,l+(v-l)*look.sat)*look.bright;
  return [at(r)*(1+.35*look.warm-.25*look.green),at(g)*(1+.2*look.green),at(b)*(1-.45*look.warm-.25*look.green)];
}
//: The sheet the tufts are drawn from, in its pixels (grass_tufts.py ROWS and THATCH): a row a sward
//: [y, height, cells, cell width], and the two thatches [x, y, size], green and dry.
//: The sheet cut from Quixel's Megascans, in the store (tools/materials/grass_tufts.py; its layout is TUFT_SHEET's).
export const QUIXEL_SHEET='textures/grass/8c6de6cd03a6/tufts.png';
export const TUFT_SHEET={size:1024,gap:3,rows:[[0,128,4,256],[128,192,8,128],[320,320,8,128]],thatch:[[0,640,384],[384,640,384]]};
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
//: The sod's tufts in rank order: any first so many of them are spread evenly over the square
//: (a low-discrepancy sequence, jittered). ``s`` and ``o`` are eight numbers of its own.
export function sodBlades(count=SOD_LEVELS[0].blades){
  const blades=[];
  for(let k=0;k<count;k++){
    const r=n=>hash(k,n,733);
    const x=(k*.7548776662466927+.31+.09*(r(1)-.5)+1)%1,z=(k*.5698402909980532+.17+.09*(r(2)-.5)+1)%1;
    blades.push({x:Math.min(.999,x)*SOD_M,z:Math.min(.999,z)*SOD_M,rank:k,s:[r(11),r(12),r(13),r(14)],o:[r(15),r(16),r(17),r(18)]});
  }
  return blades;
}
//: A tuft's six points: which side, how far up; and its four faces (it bends at the middle).
export const BLADE_POINTS=[[-1,0],[1,0],[-1,.5],[1,.5],[-1,1],[1,1]],BLADE_FACES=[0,1,2,1,3,2,2,3,4,3,5,4];
//: The thatch: a square to each of a sod's sixteen, at the end of a level's list with a rank under 0.
export const THATCH_POINTS=[[0,0],[1,0],[0,1],[1,1]],THATCH_FACES=[0,2,1,1,2,3];
export function sodThatch(){
  const q=SOD_M/SOD_CUTS;
  return Array.from({length:SOD_CUTS*SOD_CUTS},(_,k)=>({x:(k%SOD_CUTS)*q,z:Math.floor(k/SOD_CUTS)*q,rank:-1,s:[0,0,0,0],o:[0,0,0,0]}));
}
//: The tuft's shape, once, in words GLSL and HLSL share (fescueHlsl turns them): from P (where it is
//: rooted, world metres), side, t, rank, s, o, d (metres from the eye), len, cover, kind.
//: Gives rise and foot (m), face (its normal, y up), sheet (where in the picture), look (a number of
//: its own; how dry the place is; how far up into the light, 0..1; the kind of sward).
export const FESCUE_HELPERS=`float fesHash(vec2 p){vec3 q=fract(vec3(p.x,p.y,p.x)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float fesNoise(vec2 p){vec2 i=floor(p);vec2 f=p-i;f=f*f*(3.-2.*f);
return mix(mix(fesHash(i),fesHash(i+vec2(1.,0.)),f.x),mix(fesHash(i+vec2(0.,1.)),fesHash(i+vec2(1.,1.)),f.x),f.y);}
`;
const n=v=>Number(v).toFixed(5),row=k=>{const [y,h,cells,w]=TUFT_SHEET.rows[k],S=TUFT_SHEET.size,g=TUFT_SHEET.gap;
  return `vec4(${n(y/S)},${n(h/S)},${n(w/S)},${n(g/S)})`;};
export const FESCUE=`float D=min(160.,2095./(d*d+9.9))*cover*@full@;
float weight=smoothstep(0.,max(1.,.34*D),D-rank)*(1.-smoothstep(${(GRASS_RANGE_M*.62).toFixed(2)},${GRASS_RANGE_M.toFixed(1)},d));
float colony=fesNoise(P*.23)-.5;
float shoots=fesNoise(vec2(.673*P.x-.74*P.y,.74*P.x+.673*P.y)*1.13+9.)-.5;
float fine=fesNoise(P*3.1+17.)-.5;
float hump=smoothstep(.34,.76,fesNoise(P*1.65+23.));
float straw=clamp(((fesNoise(P*.41+71.)-.5)*1.23+fine*.84)*@patch@+@dry@,-.65,.74);
float mown=1.-smoothstep(.2,.8,kind);
float wild=smoothstep(1.2,1.9,kind);
float even=1.+@even@*(.10*shoots+.16*(s.z-.5));
float rough=1.+@even@*(.5*shoots+.3*colony+.6*(s.z-.5));
float clumped=mix(.55,1.38,hump)*(1.+@even@*(.42*colony+.8*(s.z-.5)));
float tall=len*@long@*.2*max(.25,mix(mix(rough,even,mown),clumped,wild))*mix(.35,1.,weight)*step(.002,weight);
float low=step(s.w,wild*(.12+.34*(1.-hump)));
float seedy=step(s.w,.08)*(1.-mown)*(1.-wild);
vec4 band=mown>.5?${row(0)}:(wild>.5?(low>.5?${row(1)}:${row(2)}):(seedy>.5?${row(2)}:${row(1)}));
float turnA=6.2832*o.x;
vec2 lay=normalize(vec2(cos(turnA),sin(turnA))+vec2(shoots*1.1+fine*.8+.1,fine*.9-colony*.9));
float turnB=turnA*7.+2.4*s.x;
vec2 across=vec2(cos(turnB),sin(turnB));
float tilt=@lean@*mix(.5,.42,1.-mown)*(.25+1.1*o.y);
float droop=@droop@*mix(.05,.34,1.-mown)*o.z*(1.+.5*wild);
float wide=@wide@*.5*tall*(band.z/band.y)*mix(1.12,.92,wild)*(.85+.4*s.y)*min(3.6,1.+.13*max(0.,d-2.5))*weight;
rise=tall*(t*(1.-.18*tilt)-t*t*droop*.35);
foot=tall*lay*(tilt*t+droop*t*t)+across*side*wide;
face=normalize(vec3(lay.x*.34*(1.-smoothstep(5.,18.,d)),1.,lay.y*.34*(1.-smoothstep(5.,18.,d))));
float cells=mown>.5?4.:8.;
float cell=floor(clamp(o.w+.42*straw,0.,.999)*cells);
float flip=s.y>.5?1.:-1.;
sheet=vec2(cell*band.z+band.w+(band.z-2.*band.w)*(.5+.5*side*flip),band.x+band.w+(band.y-2.*band.w)*(1.-t));
look=vec4(fract(s.x*3.7+o.x*5.3),straw,clamp(.55*t+.5*rise/max(.03,len*@long@*.2),0.,1.),kind);
`;
//: The thatch under them: from corner (0 or 1, 0 or 1) and at (its square's corner in the sod, m).
export const THATCH=`vec2 lies=(at+corner*${n(SOD_M/SOD_CUTS)})/${n(SOD_M)};
vec4 pad=kind>1.5?vec4(${TUFT_SHEET.thatch[1].map(v=>n(v/TUFT_SHEET.size)).join(',')},0.):vec4(${TUFT_SHEET.thatch[0].map(v=>n(v/TUFT_SHEET.size)).join(',')},0.);
sheet=pad.xy+pad.z*(.004+.992*lies);
look=vec4(.37,clamp((fesNoise(P*.41+71.)-.5)*1.23*@patch@+@dry@,-.65,.74),-1.,kind);
rise=.014+.03*len*@long@;
`;
//: How thick the thatch lies ``d`` metres off, 1 to 0 (it goes over into the lawn's own picture).
export const THATCH_REACH=[11,18.5];
//: The colour there, in the same shared words: from ink (the sheet, its strands already coloured),
//: look and d. Gives dye. Down among the stems it is dark, up in the light it is not; no two tufts
//: are one shade; and far off it goes to a lawn's own mean, which its picture has.
export const STRAND=`float lit=look.z<0.?@floor@:mix(@root@,@tip@,smoothstep(0.,.8,look.z));
dye=ink.rgb*(1.+@contrast@*(look.x-.5))*lit*(look.w>.5?1.22:1.);
dye*=mix(vec3(1.,1.,1.),vec3(1.,1.45,1.6),clamp(4.*(ink.g/max(ink.r,.004)-1.),0.,1.));
dye*=mix(vec3(1.,1.,1.),vec3(1.16,1.,.78),clamp(.4*look.x+look.y*.9-.25,0.,.5));
dye=mix(dye,vec3(.070,.119,.034)*(look.z<0.?.92:.9+.2*look.z),.9*smoothstep(7.,24.,d));
float grey=dot(dye,vec3(.2126,.7152,.0722));
dye=max(vec3(0.,0.,0.),mix(vec3(grey,grey,grey),dye,@sat@))*@bright@*vec3(1.+.35*@warm@-.25*@green@,1.+.2*@green@,1.-.45*@warm@-.25*@green@);
`;
//: The same for Unreal's Custom nodes, whose bodies cannot hold functions: they go in a struct.
export function fescueHlsl(look=GRASS_LOOK){
  const turn=code=>lookIn(code,look).replace(/\bvec([234])\b/g,'float$1').replace(/\bfract\b/g,'frac').replace(/\bmix\b/g,'lerp').replace(/\bfesNoise\(/g,'fes.fesNoise(');
  const helpers=FESCUE_HELPERS.replace(/\bvec([234])\b/g,'float$1').replace(/\bfract\b/g,'frac').replace(/\bmix\b/g,'lerp');
  return {helpers:`struct FesNoise{${helpers}} fes;\n`,body:turn(FESCUE),thatch:turn(THATCH),strand:turn(STRAND)};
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
//: ``sample(x,z)`` is the ground there, or null where no grass grows: {y, cover, len, kind}, the last
//: three a lawn's where it does not say. ``fullness`` thins every sward (a phone's). ``picture``: where
//: the sheet of tufts is; until it is in, the lawn's own picture is all there is.
export function createGrassStrands(THREE,{sample,parent,onMesh=()=>{},motion=null,fullness=1,picture=null,look:chosen=GRASS_LOOK,live=null}={}){
  // (``live``: the editor's uniforms, {full: {value}, ...}, so a slider moved needs no new shader.)
  const said=text=>lookIn(text,chosen,Boolean(live)),asked=live?Object.keys(GRASS_LOOK).map(k=>`uniform float fesLook_${k};`).join(''):'';
  const group=new THREE.Group();group.name='inferred-grass-strands';parent.add(group);
  const stats={sampled:0,grassy:0,fills:0,invalidations:0,blades:0};
  const material=new THREE.MeshStandardMaterial({color:0xffffff,side:THREE.DoubleSide,roughness:.96,metalness:0});
  const ink={value:null};let ready=!picture||!THREE.TextureLoader;
  // (Several places: the first that answers. The store's sheet is cut from Quixel's scans, which may be
  // played but not handed out, so the repository's own is of open ones: docs/183.)
  const places=[].concat(picture||[]);
  const setInk=t=>{t.colorSpace=THREE.SRGBColorSpace;t.flipY=false;t.anisotropy=4;t.wrapS=t.wrapT=THREE.ClampToEdgeWrapping;return t;};
  const tryPlace=k=>new THREE.TextureLoader().load(places[k],()=>{ready=true;},undefined,()=>{
    if(k+1<places.length){ink.value?.dispose?.();ink.value=setInk(tryPlace(k+1));}else console.warn('kerbside: the grass picture did not load; lawns are drawn flat');});
  if(!ready)ink.value=setInk(tryPlace(0));
  // (A hook of its own has to ask for the plain light itself, or the sky's dome lights the grass a second
  // time: sunlit parks stood pale and minty, 2026-12-27.)
  material.onBeforeCompile=shader=>{ globalThis.__kerbsidePlainLight?.patch?.(shader,material);globalThis.__kerbsideProxyLight?.patch?.(shader,material);
    shader.uniforms.fesInk=ink;if(live)for(const k of Object.keys(GRASS_LOOK))shader.uniforms[`fesLook_${k}`]=live[k];
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>',`#include <common>
attribute vec4 bladeA;attribute vec4 bladeS;attribute vec4 bladeO;attribute vec3 sodA;attribute vec4 sodB;attribute vec2 sodC;
varying vec3 vFesSheet;varying vec4 vFesLook;${asked}
${FESCUE_HELPERS}
void fescue(vec2 P,float side,float t,float rank,vec4 s,vec4 o,float d,float len,float cover,float kind,out float rise,out vec2 foot,out vec3 face,out vec2 sheet,out vec4 look){
${said(FESCUE)}}
void thatch(vec2 P,vec2 corner,vec2 at,float len,float kind,out float rise,out vec2 sheet,out vec4 look){
${said(THATCH)}}`)
      .replace('#include <beginnormal_vertex>',`#include <beginnormal_vertex>
bool fesLies=bladeS.w<0.;
// (Each sod's pattern is moved round within it by its own amount, or thin grass stood in rows.)
vec2 fesU=fesLies?(bladeA.zw+${(SOD_M/SOD_CUTS/2).toFixed(4)})/${SOD_M.toFixed(2)}:fract(bladeA.zw/${SOD_M.toFixed(2)}+vec2(fesHash(sodA.xz),fesHash(sodA.zx+31.7))),fesR=(fesU-.5)*${SOD_M.toFixed(2)};
ivec2 fesQ=ivec2(clamp(floor(fesU*${SOD_CUTS.toFixed(1)}),0.,${(SOD_CUTS-1).toFixed(1)}));
bool fesGrows=((int(sodB.z)>>(fesQ.x+${SOD_CUTS}*fesQ.y))&1)==1;
vec3 fesRoot=vec3(sodA.x+fesR.x,sodA.y+dot(fesR,sodB.xy)-.012,sodA.z+fesR.y),fesFace=vec3(0.,1.,0.);
float fesRise=0.,fesD=length((modelViewMatrix*vec4(fesRoot,1.)).xyz);vec2 fesFoot=vec2(0.),fesSheet=vec2(0.);vec4 fesLook=vec4(0.);
if(fesLies){thatch(fesRoot.xz,bladeA.xy,bladeA.zw,sodB.w,sodC.y,fesRise,fesSheet,fesLook);fesFoot=(bladeA.xy-.5)*${(SOD_M/SOD_CUTS).toFixed(4)};}
else fescue(fesRoot.xz,bladeA.x,bladeA.y,bladeS.w,vec4(bladeS.xyz,bladeO.w),vec4(bladeO.xyz,fract(bladeS.x*7.31+bladeO.y)),
  fesD,sodB.w,sodC.x,sodC.y,fesRise,fesFoot,fesFace,fesSheet,fesLook);
// (A tuft on a path has all its points in one place, so it is no triangle.)
vec3 fesAt=fesGrows?fesRoot+vec3(fesFoot.x,fesRise+dot(fesFoot,sodB.xy),fesFoot.y):fesRoot;
objectNormal=fesFace;vFesSheet=vec3(fesSheet,fesD);vFesLook=fesLook;
#define position fesAt`);
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>','#include <common>\nuniform sampler2D fesInk;varying vec3 vFesSheet;varying vec4 vFesLook;'+asked)
      .replace('#include <color_fragment>',`#include <color_fragment>
{vec4 ink=texture2D(fesInk,vFesSheet.xy);vec4 look=vFesLook;float d=vFesSheet.z;
if(look.z<0.){if(fract(dot(floor(gl_FragCoord.xy),vec2(.7548777,.5698403)))<smoothstep(${THATCH_REACH.map(v=>v.toFixed(1)).join(',')},d))discard;}
// (A small picture of a tuft is mostly gaps: what counts as grass is let out as it shrinks.)
else{vec2 px=fwidth(vFesSheet.xy)*${TUFT_SHEET.size.toFixed(1)};if(ink.a*(1.+.3*max(0.,log2(max(max(px.x,px.y),1.))))<.5)discard;}
vec3 dye;
${said(STRAND)}diffuseColor.rgb=dye;}`)
      // Lit as a sward is, from above, whichever side of a tuft is seen.
      .replace('#include <normal_fragment_begin>','#include <normal_fragment_begin>\nnormal=normalize(vNormal);');
  };material.customProgramCacheKey=()=>`tufts-v2${live?'|live':''}${globalThis.__kerbsidePlainLight?.on?.(material)?'|plain-light':''}`;
  // Wind and a walker's feet bend the blades (foliage-motion.mjs); bladeT is root 0 to tip 1.
  motion?.apply(material,'grass');

  // What each sod is, kept by where it is (a torus: a sod's place is taken by the one 80 m on).
  const N=160,cells=N*N,atI=new Int32Array(cells).fill(0x7fffffff),atJ=new Int32Array(cells),mask=new Uint16Array(cells),land=new Float32Array(cells*6);
  const wrap=v=>((v%N)+N)%N;
  function look(i,j,k){
    atI[k]=i;atJ[k]=j;stats.sampled++;
    let bits=0,n=0,y=0,dx=0,dz=0,cover=1,len=SWARD.lawn.len,kind=0;const q=SOD_M/SOD_CUTS,x0=i*SOD_M,z0=j*SOD_M;
    // Four of the sixteen first: most ground has no grass at all, and is settled by those.
    for(let pass=0;pass<2;pass++){
      for(let b=0;b<16;b++){
        const u=b%4,v=b>>2,first=(u===0||u===2)&&(v===1||v===3);if(first===(pass===1))continue;
        const at=sample(x0+(u+.5)*q,z0+(v+.5)*q);if(!at||!Number.isFinite(at.y))continue;
        bits|=1<<b;n++;y+=at.y;dx+=at.y*(u-1.5);dz+=at.y*(v-1.5);cover=at.cover??1;len=at.len??SWARD.lawn.len;kind=at.kind??0;
      }
      if(!n)break;
    }
    mask[k]=bits;if(!bits)return;
    stats.grassy++;const o=k*6,whole=n===16;
    // (The slope from a whole sod only: a cut one's heights lean to the side that is there.)
    land[o]=y/n;land[o+1]=whole?dx/(20*q):0;land[o+2]=whole?dz/(20*q):0;land[o+3]=len;land[o+4]=cover*fullness;land[o+5]=kind;
  }
  const levels=SOD_LEVELS.map((level,index)=>{
    const inner=index?SOD_LEVELS[index-1].to:0,room=Math.ceil(Math.PI*((level.to+1.5)**2-Math.max(0,inner-1.5)**2)/(SOD_M*SOD_M));
    const g=new THREE.InstancedBufferGeometry(),A=[],S=[],O=[],T=[],I=[];
    const stand=(b,points,faces,sways)=>{const from=T.length;
      for(const [side,t] of points){A.push(side,t,b.x,b.z);S.push(b.s[0],b.s[1],b.s[2],b.rank);O.push(b.o[0],b.o[1],b.o[2],b.s[3]);T.push(sways?t:0);}
      for(const f of faces)I.push(from+f);};
    // (The tufts first, nearest to be seen: what they cover of the thatch is not drawn twice.)
    for(const b of sodBlades(level.blades))stand(b,BLADE_POINTS,BLADE_FACES,true);
    if(level.thatch)for(const b of sodThatch())stand(b,THATCH_POINTS,THATCH_FACES,false);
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
    const show=ready&&eyeHeight<GRASS_RANGE_M;if(group.visible!==show){group.visible=show;last=null;}if(!show)return;
    const now=performance.now(),px=view?view.x:x,pz=view?view.z:z,py=view?view.y:(sample(x,z)?.y??NaN)+eyeHeight;
    const moved=!last||Math.hypot(px-last.x,pz-last.z)>=.5||Math.abs(py-last.y)>.5||(view&&view.dx*last.dx+view.dz*last.dz<.995);
    if(!moved&&!pending||now-lastFill<33)return;
    last={x:px,y:py,z:pz,dx:view?.dx??0,dz:view?.dz??0};lastFill=now;
    fill(px,Number.isFinite(py)?py:eyeHeight,pz,view,now+1.5);
  },invalidate(){stats.invalidations++;atI.fill(0x7fffffff);last=null;pending=true;for(const l of levels){l.n=0;l.mesh.visible=false;}},
  dispose(){for(const l of levels)l.mesh.geometry.dispose();ink.value?.dispose?.();material.dispose();parent.remove(group);
    const at=grassLayers.findIndex(l=>l.group===group);if(at>=0)grassLayers.splice(at,1);}};
}
