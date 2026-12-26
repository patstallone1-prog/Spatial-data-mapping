// The plan and its collision bounds share restaurant-local metres, +Z away from the entrance.
import { placeSetting } from "./tableware.mjs";
import { tableParts } from "./restaurant-room.mjs";
import { TRIM_WOODS, insetRing, trimColour, trimLook, trimMeshes, trimPlan } from "../room-trim.mjs";
//: A restaurant's look. Every city-drawn restaurant had the one cream wall (the owner at the
//: Good Life Pizza, 2026-12-02: "walls set to a boring gray"). A place's walls, the panelling
//: under them, its wood, its seats and the pictures on its walls now go together, by what it
//: serves: read from its name and its kind, and among a kind's looks by the place's own number,
//: so two pizzerias on one street are not the same room.
//: Each: wall, wainscot (the lower wall), wood, darkWood, fabric, vinyl, seat, floor (a casual or
//: dining room's boards), and art (the colours of the pictures).
export const RESTAURANT_LOOKS = {
  pizza: [
    { wall: 0xc9684a, wainscot: 0x6b3a2a, wood: 0x8a5a36, darkWood: 0x4b2f1f, fabric: 0x7a2f26, vinyl: 0x8c2f28, seat: 0xb23a2a, floor: "#8a6a4c", art: [0x2f5d3a, 0xf1e6c8, 0xa8322a] },
    { wall: 0xe2c58f, wainscot: 0x7a4a2c, wood: 0x9a6742, darkWood: 0x55361f, fabric: 0x8a3b2b, vinyl: 0x7e2b27, seat: 0xc8452f, floor: "#94734f", art: [0xa8322a, 0x2f5d3a, 0x33312e] },
  ],
  italian: [{ wall: 0xd9b98a, wainscot: 0x5b3a24, wood: 0x80512f, darkWood: 0x43291a, fabric: 0x6b2a2a, vinyl: 0x6e2623, seat: 0x8f3a2c, floor: "#85633f", art: [0x2f5d3a, 0x8a2f28, 0xe9dcc0] }],
  mexican: [{ wall: 0xe0a246, wainscot: 0x1f7a78, wood: 0x9a6038, darkWood: 0x5a3520, fabric: 0xb8472e, vinyl: 0xb8472e, seat: 0x1f7a78, floor: "#9a7450", art: [0xc23b3b, 0x1f7a78, 0xf0d77a] }],
  japanese: [{ wall: 0xd9d3c0, wainscot: 0x3a3f3c, wood: 0xc9a777, darkWood: 0x2f2a25, fabric: 0x39464a, vinyl: 0x2f3a3d, seat: 0x4a5a55, floor: "#b59a72", art: [0x2f2a25, 0xb8443a, 0xe8e0cc] }],
  chinese: [{ wall: 0xb8463a, wainscot: 0x3a2a22, wood: 0x7a4a2c, darkWood: 0x33211a, fabric: 0x9a2f28, vinyl: 0x8a2a24, seat: 0xc8a13a, floor: "#8a6444", art: [0xd4a93a, 0x1f1a17, 0xe9dcc0] }],
  thai: [{ wall: 0xd7b45a, wainscot: 0x5a3a52, wood: 0x8a5a36, darkWood: 0x4a2f22, fabric: 0x6a3a62, vinyl: 0x6a3a62, seat: 0x8a4a7a, floor: "#8c6a48", art: [0x5a3a52, 0x2f6a4a, 0xf0e0b0] }],
  indian: [{ wall: 0xd98a3a, wainscot: 0x7a2a3a, wood: 0x8a5632, darkWood: 0x4a2a1c, fabric: 0x8a2a4a, vinyl: 0x7a2a3a, seat: 0xb8463a, floor: "#8a6242", art: [0x7a2a3a, 0x1f6a6a, 0xf0d28a] }],
  burger: [{ wall: 0xe6dccb, wainscot: 0xb5372d, wood: 0x9a6742, darkWood: 0x4a3324, fabric: 0xb5372d, vinyl: 0xb5372d, seat: 0xb5372d, floor: "#a08a6c", art: [0x1f3a5a, 0xb5372d, 0xf0c53a] }],
  cafe: [
    { wall: 0xe9e1d0, wainscot: 0x4f7a72, wood: 0xb48a5a, darkWood: 0x5a4030, fabric: 0x4f7a72, vinyl: 0x3f6a62, seat: 0x4f7a72, floor: "#a98660", art: [0x4f7a72, 0xc98a4a, 0x33312e] },
    { wall: 0xd8c7ae, wainscot: 0x6a4a36, wood: 0xa67a4c, darkWood: 0x4a3324, fabric: 0x8a5a3a, vinyl: 0x6a4a36, seat: 0xc98a4a, floor: "#9c7a56", art: [0x6a4a36, 0x2f4a3a, 0xe8d8b8] },
  ],
  bakery: [{ wall: 0xf0dfc4, wainscot: 0xc9a06a, wood: 0xb98a55, darkWood: 0x6a4a30, fabric: 0xc98a8a, vinyl: 0xc98a8a, seat: 0xd9a6a0, floor: "#b0906a", art: [0xc98a8a, 0x8a6a45, 0xf7efe0] }],
  bar: [{ wall: 0x2f4a40, wainscot: 0x3a2a1f, wood: 0x6a4428, darkWood: 0x2f1f16, fabric: 0x5a2a2a, vinyl: 0x5a2a2a, seat: 0x6a3a2a, floor: "#6a4c34", art: [0xb3915f, 0xe8dcc0, 0x7a2a2a] }],
  seafood: [{ wall: 0xa9cdd4, wainscot: 0x2f5a78, wood: 0xb99a72, darkWood: 0x4a3a2c, fabric: 0x2f5a78, vinyl: 0x2f5a78, seat: 0x3f7a9a, floor: "#b29a78", art: [0x2f5a78, 0xd98a5a, 0xf2ecdc] }],
  fine: [{ wall: 0x3f4a55, wainscot: 0x2a2f36, wood: 0x6a4a34, darkWood: 0x2f2019, fabric: 0x3d4f5c, vinyl: 0x4a2f2a, seat: 0x5a4a44, floor: "#6f563c", art: [0xb3915f, 0xe8e0cc, 0x7a8a94] }],
  plain: [
    { wall: 0xdcc9a6, wainscot: 0x6a5240, wood: 0x9a6742, darkWood: 0x5b3a24, fabric: 0x705749, vinyl: 0x7e2b27, seat: 0xc8452f, floor: "#997b5b", art: [0x4a6a5a, 0xa8553a, 0x33312e] },
    { wall: 0xb9cfb4, wainscot: 0x4a5a48, wood: 0xa67a4c, darkWood: 0x4a3324, fabric: 0x5a6a52, vinyl: 0x4a5a48, seat: 0x6a8a6a, floor: "#9c8260", art: [0x4a5a48, 0xc98a4a, 0xe8e0cc] },
    { wall: 0xd7b9a6, wainscot: 0x6a3f3a, wood: 0x95603c, darkWood: 0x4f2f22, fabric: 0x7a4a44, vinyl: 0x6a3f3a, seat: 0xa8553a, floor: "#93714f", art: [0x6a3f3a, 0x3a5a6a, 0xf0e4cc] },
  ],
};
const LOOK_WORDS = [
  ["pizza", /pizz|slice|pie\b/], ["mexican", /taqueria|taco|burrito|mexic|cantina|tortill/], ["japanese", /sushi|ramen|izakaya|japan|udon|bento|poke/],
  ["chinese", /china|chinese|dim sum|dumpling|szechuan|sichuan|wok|noodle/], ["thai", /thai|pho|viet|lao/], ["indian", /india|curry|tandoor|masala|biryani/],
  ["burger", /burger|diner|grill|wings|bbq|barbecue|fried chicken|hot dog/], ["seafood", /seafood|oyster|fish|crab|lobster/], ["italian", /ital|trattoria|osteria|pasta|ristorante/],
  ["bakery", /bakery|bake|patisserie|donut|doughnut|crumble|cupcake|bagel/], ["cafe", /caf[eé]|coffee|roast|espresso|tea\b|boba|juice|creamery|ice cream|gelato|yogurt/],
  ["bar", /\bbar\b|pub|tavern|brew|taproom|saloon|lounge|wine/], ["fine", /bistro|brasserie|steakhouse|omakase|chophouse/],
];
//: The look of a place called ``name`` of kind ``kind`` (its service tier's kind, or the map's),
//: at ``tier`` ("counter", "casual", "dining"); ``seed`` picks among a kind's looks.
export function restaurantLook(name, kind = "", tier = "casual", seed = 0) {
  const text = `${name || ""} ${kind || ""}`.toLowerCase();
  let key = (LOOK_WORDS.find(([, re]) => re.test(text)) || [])[0] || (tier === "dining" ? "fine" : "plain");
  const list = RESTAURANT_LOOKS[key];
  const n = Math.abs(Math.trunc(seed)) || 0;
  return { ...list[n % list.length], look: key, seed: n, furniture: furnitureSet(n, tier) };
}
//: The furniture a place is fitted out with: one kind of chair, one kind of table and one kind of
//: booth through the whole room (the owner, 12-06: "restaurants should stay consistent with only
//: one type of chair and one type of table ... one type of booth"), picked by the place's own
//: number, so the next place along the street is likely fitted out differently. Every frame is
//: grained wood and every seat padded.
export const FURNITURE_KINDS = {
  chair: { counter: ["bistro", "ladder", "spindle"], casual: ["ladder", "bentwood", "spindle", "bistro"], dining: ["parsons", "ladder", "bentwood"] },
  table: { counter: ["pedestal", "fourleg"], casual: ["pedestal", "fourleg", "trestle"], dining: ["fourleg", "pedestal", "trestle"] },
  booth: { counter: ["plain", "channel"], casual: ["channel", "plain", "button"], dining: ["button", "channel"] },
};
export function furnitureSet(seed = 0, tier = "casual") {
  const t = tier === "dining" ? "dining" : tier === "counter" ? "counter" : "casual", n = Math.abs(Math.trunc(seed)) >>> 0;
  const pick = (list, salt) => list[(Math.imul(n ^ salt, 2654435761) >>> 0) % list.length];
  return { chair: pick(FURNITURE_KINDS.chair[t], 0x51), table: pick(FURNITURE_KINDS.table[t], 0x7d3), booth: pick(FURNITURE_KINDS.booth[t], 0xb1e) };
}
//: Where pictures hang on a wall ``len`` long with ``openings`` ([from, to, sill, head]) and
//: things standing against it (``against``: [from, to] along it): the middles of the clear
//: stretches at least ART.clear_m long, one picture for each ART.every_m of a stretch, none
//: within ART.end_m of a corner. [[along, width]].
export const ART = { clear_m: 1.5, every_m: 2.4, end_m: 0.45, y: 1.62, h: 0.56, most_w: 0.9, wainscot_m: 0.95 };
export function artSpots(len, openings, against = [], A = ART) {
  const taken = [...openings.filter((o) => o[3] > A.y - A.h / 2 - 0.1 && o[2] < A.y + A.h / 2 + 0.1).map((o) => [o[0] - 0.2, o[1] + 0.2]), ...against.map(([a, b]) => [a - 0.15, b + 0.15])].sort((p, q) => p[0] - q[0]);
  const clear = []; let from = A.end_m;
  for (const [a, b] of taken) { if (a > from) clear.push([from, Math.min(a, len - A.end_m)]); from = Math.max(from, b); }
  if (len - A.end_m > from) clear.push([from, len - A.end_m]);
  const out = [];
  for (const [a, b] of clear) {
    const span = b - a; if (span < A.clear_m) continue;
    const n = Math.max(1, Math.floor(span / A.every_m)), w = Math.min(A.most_w, span / n - 0.5);
    for (let k = 0; k < n; k += 1) out.push([a + span * (k + 0.5) / n, w]);
  }
  return out;
}
// ``deskModels``: the manager's desk keeps its top, legs and chair, and what is on it is left to
// desk-kit.mjs (a laptop, papers, a lamp): its spot is put in ``group.userData.desks``.
//: ``dining``: the tables, what hangs over them, the ledges and the counter's food come as models (dining-kit.mjs),
//: and so does a café's counter; the pass's shelf, lamps and screen, which hung on nothing, are left out.
export function restaurantScene(T,plan,{doc,name,finish={},shellEnabled=true,deskModels=false,lineModels=false,dining=false}) {
  const desks=[];
  // Where the line's modelled appliances go when the caller dresses them (line-kit.mjs): their boxes
  // are left out here.
  const lineSpots=[];
  const lineAt=(kind,x,y,z,w,h,d)=>lineSpots.push({kind,m:frame.clone().multiply(new T.Matrix4().makeTranslation(x,y,z)),w,h,d});
  const group=new T.Group(), surfaces=new Map(), geo=new Map(), batches=new Map();
  const material=(c,extra={})=>{const k=c+JSON.stringify(extra);if(!surfaces.has(k))surfaces.set(k,new T.MeshLambertMaterial({color:c,emissive:new T.Color(c).multiplyScalar(.30),...extra}));return surfaces.get(k);};
  const wood=material(finish.wood||0x9a6742), dark=material(0x30383a), steel=material(0xaab8b7), edge=material(0x647575),
    cloth=material(finish.fabric||0x705749),cream=material(0xece4d1),white=material(0xf7f2df),brass=material(0xb3915f),
    stone=material(0xc2bba8), glass=material(0x799593),ink=material(0x293331), green=material(0x657b4a), red=material(0xa65843);
  // The tier's materials (restaurant-room.mjs SERVICE_TIERS): brushed metal tops and moulded
  // seats at a counter place, oiled wood and cushioned vinyl at a diner, linen and upholstery in
  // fine dining.
  const metalTop=material(0xc9d0d2), chrome=material(0xdfe4e6), plastic=material(finish.seat||0xc8452f),
    vinyl=material(finish.vinyl||0x7e2b27), darkWood=material(finish.darkWood||0x5b3a24), linen=material(0xf4f1e8),
    velvet=material(finish.fabric||0x3d4f5c), screen=material(0x1d3b4a), lamp=material(0xffd27a), boxes=material(0xb08d5e);
  // The place's furniture (restaurantLook's ``furniture``; a room drawn without one takes its
  // name's number).
  const kit=finish.furniture||furnitureSet([...String(name||"")].reduce((h,ch)=>Math.imul(h^ch.charCodeAt(0),16777619)>>>0,2166136261),plan.service?.style);
  // Wood with a grain (a canvas, tinted by each wood's colour), for every frame, leg and top that
  // is wood; and the padding: a soft-edged block for every seat and back.
  let grain=null;
  if(doc?.createElement){
    const c=doc.createElement("canvas");c.width=64;c.height=256;const g=c.getContext("2d");
    if(g){g.fillStyle="#ffffff";g.fillRect(0,0,64,256);
      for(let i=0;i<48;i++){g.fillStyle=`rgba(60,32,12,${(.12+((i*13)%9)/45).toFixed(3)})`;g.fillRect((i*37)%64,0,1+(i%3),256);}
      for(let k=0;k<5;k++){g.fillStyle="rgba(50,26,10,.14)";g.beginPath?.();g.ellipse?.(10+(k*23)%44,(k*61)%256,2.5,12,0,0,Math.PI*2);g.fill?.();}
      grain=new T.CanvasTexture(c);grain.colorSpace=T.SRGBColorSpace;grain.wrapS=grain.wrapT=T.RepeatWrapping;}
  }
  const grained=(c)=>{const k="grain"+c;if(!surfaces.has(k))surfaces.set(k,new T.MeshLambertMaterial({color:c,map:grain,emissive:new T.Color(c).multiplyScalar(.22)}));return surfaces.get(k);};
  const frameWood=grained(finish.darkWood||0x5b3a24), seatWood=grained(finish.wood||0x9a6742);
  const padding=material(finish.vinyl||finish.fabric||0x7e2b27), pad2=material(finish.fabric||finish.vinyl||0x705749);
  function cushionGeometry(){
    // A unit block with its edges rounded over and its faces crowned: one padded seat.
    const S=new T.Shape(),h=.5,r=.2;
    S.moveTo(-h+r,-h);S.lineTo(h-r,-h);S.quadraticCurveTo(h,-h,h,-h+r);S.lineTo(h,h-r);S.quadraticCurveTo(h,h,h-r,h);
    S.lineTo(-h+r,h);S.quadraticCurveTo(-h,h,-h,h-r);S.lineTo(-h,-h+r);S.quadraticCurveTo(-h,-h,-h+r,-h);
    const g=new T.ExtrudeGeometry(S,{depth:.7,bevelEnabled:true,bevelThickness:.15,bevelSize:.14,bevelSegments:3,curveSegments:4});
    g.center();g.scale(1/1.28,1/1.28,1);g.computeVertexNormals();return g;
  }
  const matrix=new T.Matrix4(),rot=new T.Quaternion(),pos=new T.Vector3(),scale=new T.Vector3();
  const identity=new T.Matrix4();let frame=identity;
  // Every place to sit, in the room's own metres: where the seat is and the way a sitter faces
  // (``yaw`` as the walker's: 0 looks along -z), for a click on a chair (view.mjs seatClicked).
  const seats=[];
  function seat(x,z,s,y=.46){
    const at=new T.Vector3(x,y,z).applyMatrix4(frame), ahead=new T.Vector3(x,y,z-s).applyMatrix4(frame);
    seats.push({x:at.x,y:at.y,z:at.z,yaw:Math.atan2(-(ahead.x-at.x),-(ahead.z-at.z))});
  }
  function primitive(kind,x,y,z,w,h,d,m){
    if(!geo.has(kind))geo.set(kind,kind==="box"?new T.BoxGeometry():kind==="cushion"?cushionGeometry():new T.CylinderGeometry(.5,.5,1,20));
    const key=kind+m.uuid;if(!batches.has(key))batches.set(key,{geometry:geo.get(kind),m,instances:[]});
    matrix.compose(pos.set(x,y,z),rot,scale.set(w,h,d)).premultiply(frame);
    batches.get(key).instances.push(matrix.clone());
  }
  const box=(...a)=>primitive("box",...a),round=(...a)=>primitive("round",...a),pad=(...a)=>primitive("cushion",...a);
  //: A whole geometry (a place laid: tableware.mjs) at (x, y, z) turned ``yaw``, instanced with the
  //: rest of its kind.
  const turn=new T.Quaternion(),UP=new T.Vector3(0,1,0);
  function piece(kind,make,x,y,z,yaw,m){
    if(!geo.has(kind))geo.set(kind,make());
    const key=kind+m.uuid;if(!batches.has(key))batches.set(key,{geometry:geo.get(kind),m,instances:[]});
    matrix.compose(pos.set(x,y,z),turn.setFromAxisAngle(UP,yaw),scale.set(1,1,1)).premultiply(frame);
    batches.get(key).instances.push(matrix.clone());
  }
  // A fine-dining place: the dinner plate, fork on its napkin, knife and spoon, water and wine
  // glasses, each at its real size and shape.
  let laid=null;
  const setting=()=>(laid||=placeSetting(T,{fine:true,depth:0,segments:28}));
  const stemware=material(0xe4f0f3,{transparent:true,opacity:.32,depthWrite:false});
  function label(text,x,y,z,w,h){
    const c=doc.createElement("canvas");c.width=384;c.height=80;const g=c.getContext("2d");
    g.fillStyle="#263632";g.fillRect(0,0,384,80);g.fillStyle="#fff3d6";g.font="600 49px system-ui";g.textAlign="center";g.textBaseline="middle";g.fillText(text,192,42,366);
    const tex=new T.CanvasTexture(c);tex.colorSpace=T.SRGBColorSpace;
    const mesh=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map:tex,side:T.DoubleSide}));
    mesh.rotation.y=Math.PI;mesh.position.set(x,y,z);mesh.applyMatrix4(frame);group.add(mesh);return mesh;
  }
  function shell(){
    const path=new T.Shape();plan.ring.forEach(([x,z],i)=>i?path.lineTo(x,-z):path.moveTo(x,-z));
    const surface=new T.ShapeGeometry(path);surface.rotateX(-Math.PI/2);
    const tile=plan.service.style==="counter", c=doc.createElement("canvas");c.width=c.height=128;
    const ctx=c.getContext("2d");ctx.fillStyle=finish.floor || (tile?"#b9b3a4":"#997b5b");ctx.fillRect(0,0,128,128);
    if(tile){ctx.fillStyle="#847f74";ctx.fillRect(0,0,2,128);ctx.fillRect(0,0,128,2);}
    else for(let j=0;j<4;j++){const y=j*32;ctx.fillStyle="#42372655";ctx.fillRect(0,y,128,1);ctx.fillRect((j*43)%128,y,1,32);
      for(let i=0;i<12;i++){ctx.fillStyle=i%3?"#7c674a36":"#ceb59044";ctx.fillRect((i*37+j*13)%128,y+2+(i*7)%28,12+(i*19)%65,1);}}
    const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;map.wrapS=map.wrapT=T.RepeatWrapping;map.repeat.set(tile?1.8:.65,tile?1.8:.65);
    const floor=new T.Mesh(surface,new T.MeshLambertMaterial({map,color:0xffffff,emissive:0x24201a}));floor.position.y=.013;group.add(floor);
    // Behind the counter, the kitchen's quarry tile: red, square, grouted, and non-slip.
    if(Number.isFinite(plan.counterZ)&&plan.depth>plan.counterZ){
      const xs=plan.ring.map(p=>p[0]),k=doc.createElement("canvas");k.width=k.height=64;
      const kc=k.getContext("2d");kc.fillStyle="#9c5a43";kc.fillRect(0,0,64,64);kc.fillStyle="#6f4030";kc.fillRect(0,0,64,2);kc.fillRect(0,0,2,64);
      const km=new T.CanvasTexture(k);km.colorSpace=T.SRGBColorSpace;km.wrapS=km.wrapT=T.RepeatWrapping;
      const kw=Math.max(...xs)-Math.min(...xs),kd=plan.depth-plan.counterZ-.3;km.repeat.set(kw/.3,kd/.3);
      const tile=new T.Mesh(new T.PlaneGeometry(kw,kd).rotateX(-Math.PI/2),new T.MeshLambertMaterial({map:km,emissive:0x1d120d}));
      tile.position.set((Math.max(...xs)+Math.min(...xs))/2,.016,plan.counterZ+.3+kd/2);group.add(tile);
    }
    const ceiling=new T.Mesh(surface,material(finish.ceiling||0xeae4d8,{side:T.BackSide}));ceiling.position.y=3.16;group.add(ceiling);
    for(let i=1;i<plan.ring.length;i++){
      const [x,z]=plan.ring[i-1],[xx,zz]=plan.ring[i],len=Math.hypot(xx-x,zz-z);
      if(!len)continue;
      const ux=(xx-x)/len,uz=(zz-z)/len;
      const project=(px,pz)=>(px-x)*ux+(pz-z)*uz;
      const distance=(px,pz)=>Math.abs((px-x)*uz-(pz-z)*ux);
      const openings=[];
      for(const win of plan.windows) {
        const center=project(win.x,win.z);
        if(distance(win.x,win.z)<.16 && center>=0 && center<=len)
          openings.push([center-win.width/2,center+win.width/2,Math.max(0,win.sill),Math.min(3.16,win.sill+win.height)]);
      }
      if(Math.max(z,zz)<.08){
        const door=project(plan.doorX,0);
        openings.push([door-.65,door+.65,0,2.28]);
        if(!plan.windows.length && len>3){
          // An unmapped shopfront uses low sills to keep the street and awning in view.
          openings.push([.22,len-.22,.62,2.64]);
        }
      }
      const cuts=[0,len,...openings.flatMap(o=>o.slice(0,2)).map(v=>Math.max(0,Math.min(len,v)))].sort((a,b)=>a-b);
      frame=new T.Matrix4().makeRotationY(-Math.atan2(zz-z,xx-x)).setPosition(x,0,z);
      for(let k=1;k<cuts.length;k++){
        const w=cuts[k]-cuts[k-1],cx=(cuts[k]+cuts[k-1])/2;
        if(w<.005)continue;
        const apertures=openings.filter(o=>o[0]<cx && o[1]>cx);
        // (The lower wall panelled in the look's wainscot, where the look has one.)
        const rail=finish.wainscot?ART.wainscot_m:null;
        const ys=[0,3.16,...(rail?[rail]:[]),...apertures.flatMap(o=>o.slice(2)).filter(v=>v>=0 && v<=3.16)].sort((a,b)=>a-b);
        for(let n=1;n<ys.length;n++){
          const h=ys[n]-ys[n-1],cy=(ys[n]+ys[n-1])/2;
          if(h>.005 && !apertures.some(o=>o[2]<cy && o[3]>cy))box(cx,cy,0,w,h,.045,material(rail&&cy<rail?finish.wainscot:finish.wall||0xe4dccc));
        }
        if(rail && !apertures.some(o=>o[2]<rail && o[3]>rail))box(cx,rail,.03,w,.05,.03,material(finish.darkWood||0x5b3a24));
      }
      // Pictures, where the wall is clear: not the shopfront, not behind what stands against it,
      // not in the kitchen.
      if(finish.art && Math.max(z,zz)>=.08){
        const against=(plan.fixtures||[]).filter(f=>distance(f.x,f.z)<Math.max(f.w||0,f.d||0)/2+.35).map(f=>{const c=project(f.x,f.z),r=Math.max(f.w||0,f.d||0)/2;return [c-r,c+r];});
        const kitchen=Number.isFinite(plan.counterZ)?plan.counterZ:Infinity;
        artSpots(len,openings,against).forEach(([u,aw],n)=>{
          if(z+uz*u>kitchen-.3)return;
          const colour=finish.art[(n+i)%finish.art.length], tall=(n+i)%3===1, w0=tall?aw*.62:aw, h0=tall?ART.h*1.25:ART.h;
          box(u,ART.y,.035,w0+.07,h0+.07,.03,material(finish.darkWood||0x5b3a24));
          box(u,ART.y,.052,w0,h0,.012,material(0xf2ecdf));
          box(u,ART.y,.060,w0*.72,h0*.66,.008,material(colour));
          box(u-w0*.12,ART.y-h0*.1,.066,w0*.3,h0*.3,.006,material(finish.art[(n+i+1)%finish.art.length]));
        });
      }
    }
    frame=identity;
    // Its woodwork (room-trim.mjs, docs/154): a base along the walls, a moulding at the ceiling, a
    // casing round the street door, in the look's own dark wood; nothing across the windows.
    const face=.0235,gaps=[],doors=[{p:[plan.doorX-.65,face],q:[plan.doorX+.65,face],h:2.28}];
    let area=0;for(let i=1;i<plan.ring.length;i++)area+=plan.ring[i-1][0]*plan.ring[i][1]-plan.ring[i][0]*plan.ring[i-1][1];const into=area>0?1:-1;
    for(let i=1;i<plan.ring.length;i++){
      const [x,z]=plan.ring[i-1],[xx,zz]=plan.ring[i],len=Math.hypot(xx-x,zz-z);if(!len)continue;const ux=(xx-x)/len,uz=(zz-z)/len;
      const hole=(u0,u1,y0,y1)=>{const at=u=>[x+ux*u-uz*into*face,z+uz*u+ux*into*face];gaps.push({p:at(Math.max(0,u0)),q:at(Math.min(len,u1)),y0,y1});};
      for(const w of plan.windows){const u=(w.x-x)*ux+(w.z-z)*uz;if(Math.abs((w.x-x)*uz-(w.z-z)*ux)<.16&&u>=0&&u<=len)hole(u-w.width/2,u+w.width/2,Math.max(0,w.sill),Math.min(3.16,w.sill+w.height));}
      if(Math.max(z,zz)<.08&&!plan.windows.length&&len>3)hole(.22,len-.22,.62,2.64);
    }
    const look=trimLook({id:name||"",usage:"restaurant",service:plan.service.style,tier:plan.service.tier,wood:finish.darkWood||0x5b3a24});
    const trim=trimPlan({outline:[insetRing(plan.ring,face)],gaps,doors,ceiling:3.16},look);
    for(const mesh of trimMeshes(T,trim,look,{material:tone=>material(tone in TRIM_WOODS?finish.darkWood||0x5b3a24:trimColour(tone))}))group.add(mesh);
  }
  function table(f){
    const tier=f.finish==="dining"?"dining":f.finish==="counter"?"counter":"casual";
    const booth=f.role==="booth"||f.role==="banquette",four=f.places===4,w=four?1.28:f.corner?.7:.74;
    // The top: metal at a counter place, wood elsewhere; in fine dining laid with a cloth that
    // falls a hand's width over the edge.
    const top=tier==="counter"?metalTop:tier==="dining"?darkWood:wood;
    if(four)box(0,.76,0,w,.055,.76,top);else round(0,.76,0,w,.055,w,top);
    if(tier==="dining"){
      if(four){box(0,.792,0,w+.12,.012,.88,linen);for(const s of [-1,1]){box(0,.7,s*.44,w+.12,.17,.012,linen);box(s*(w/2+.06),.7,0,.012,.17,.88,linen);}}
      else{round(0,.792,0,w+.12,.012,w+.12,linen);round(0,.7,0,w+.1,.17,w+.1,linen);}
    }
    // Legs, the place's one kind of table (kit.table): a pedestal and its foot, four square legs
    // under an apron, or a trestle's two ends on a stretcher. Grained wood; a counter place's
    // pedestal stays chrome under its metal top.
    const legWood=tier==="counter"&&kit.table==="pedestal"?chrome:frameWood, reach=four?w/2-.07:w*.33;
    if(kit.table==="fourleg"){
      for(const x of [-reach,reach])for(const z of four?[-.31,.31]:[-reach,reach])box(x,.37,z,.055,.74,.055,legWood);
      box(0,.69,0,reach*2,.07,four?.62:reach*2,legWood);
    }else if(kit.table==="trestle"){
      for(const x of [-reach,reach]){box(x,.37,0,.06,.7,four?.5:.42,legWood);box(x,.03,0,.09,.06,four?.62:.52,legWood);}
      box(0,.2,0,reach*2,.06,.06,legWood);
    }else for(const x of four?[-.42,.42]:[0]){round(x,.36,0,.08,.72,.08,legWood);round(x,.04,0,.38,.045,.38,tier==="counter"?chrome:legWood);}
    // The chairs where the plan has them (restaurant-room.mjs tableParts), each turned to face
    // the table; at a booth its benches. Corner tables have a chair on each open side.
    const parts=tableParts(f).local;
    for(const c of parts.chairs){
      const base=frame;
      frame=base.clone().multiply(new T.Matrix4().makeTranslation(c.x,0,c.z)).multiply(new T.Matrix4().makeRotationY(c.yaw));
      chair(tier,0,0,1);
      frame=base;
    }
    for(const c of f.corner?[]:[...parts.chairs,...parts.bench]){
      const s=c.z>0?1:-1,x=c.x;
      if(tier==="dining"){
        // The sitter on side ``s`` faces the table's middle: the place turned to face them.
        const L=setting(),yaw=s>0?0:Math.PI;
        piece("tw-porcelain",()=>L.porcelain,x,.799,s*.21,yaw,white);piece("tw-steel",()=>L.steel,x,.799,s*.21,yaw,steel);
        piece("tw-linen",()=>L.linen,x,.799,s*.21,yaw,linen);piece("tw-glass",()=>L.glass,x,.799,s*.21,yaw,stemware);
      }
      else if(tier==="casual"){box(x,.8,s*.2,.3,.008,.24,cream);}
    }
    if(booth)for(const s of [-1,1])boothSide(tier,f.role==="banquette",s);
    if(tier==="dining"){round(0,.88,0,.08,.19,.08,brass);round(0,1.02,0,.12,.16,.12,green);}
    else if(tier==="casual"){box(0,.86,0,.12,.16,.075,steel);box(0,.935,0,.095,.055,.025,white);round(.18,.86,0,.05,.15,.05,red);}
    else{box(0,.84,0,.14,.12,.08,dark);box(0,.91,0,.11,.02,.06,white);}
    if(tier!=="counter"){round(0,2.86,0,.02,.56,.02,dark);round(0,2.54,0,.33,.15,.33,tier==="dining"?brass:dark);round(0,2.455,0,.28,.02,.28,cream);}
  }
  //: A chair at a table's side ``s`` (+z or -z): the place's one kind (kit.chair), its frame grained
  //: wood (a bistro chair's, black metal) and its seat padded: a ladder-back's rails, a bentwood's
  //: hoop, a spindle-back's spindles, a parsons chair upholstered whole.
  function chair(tier,x,z,s){
    seat(x,z,s);
    const kind=kit.chair, cover=tier==="dining"?velvet:padding, legs=kind==="bistro"?dark:frameWood, back=z+s*.19;
    for(const dx of [-.17,.17])for(const dz of [-.15,.15])box(x+dx,.23,z+dz,.035,.46,.035,legs);
    box(x,.445,z,.44,.03,.41,legs);
    if(kind==="parsons"){pad(x,.5,z,.47,.1,.45,cover);pad(x,.8,back,.45,.56,.08,cover);return;}
    pad(x,.49,z,.42,.07,.39,cover);
    for(const dx of [-.19,.19])box(x+dx,.72,back,.035,.52,.035,legs);
    if(kind==="ladder"){for(const y of [.66,.79,.92])box(x,y,back,.38,.05,.025,seatWood);}
    else if(kind==="bentwood"){box(x,.95,back,.42,.05,.04,seatWood);round(x,.74,back,.3,.03,.03,seatWood);pad(x,.84,back+s*.01,.32,.16,.05,cover);}
    else if(kind==="spindle"){box(x,.96,back,.42,.06,.045,seatWood);for(const dx of [-.11,-.04,.04,.11])box(x+dx,.75,back,.02,.36,.02,seatWood);}
    else{box(x,.94,back,.4,.04,.03,legs);pad(x,.8,back+s*.01,.38,.2,.05,cover);}
  }
  //: One side of a booth: a grained wood frame, a padded seat, and a padded back to the shoulders
  //: (a banquette's tall): the place's one kind (kit.booth): channel-tufted (upright rolls),
  //: button-tufted, or one plain cushion. Never the red moulded bench with a chrome frame the
  //: counter places had (the owner, 12-06).
  function boothSide(tier,banquette,s){
    for(const dx of [-.4,.4])seat(dx,s*.76,s,.5);
    const cover=banquette?velvet:padding, back=banquette?.86:.62, kind=kit.booth;
    box(0,.22,s*.76,1.56,.42,.5,frameWood);box(0,.43,s*.76,1.6,.03,.54,frameWood);
    pad(0,.5,s*.74,1.5,.13,.48,cover);
    box(0,.52+back/2,s*1.02,1.6,back+.06,.06,frameWood);
    if(kind==="channel"){const n=5;for(let k=0;k<n;k++)pad((k-(n-1)/2)*1.5/n,.53+back/2,s*.96,1.5/n-.01,back,.12,cover);}
    else{pad(0,.53+back/2,s*.96,1.5,back,.12,cover);
      if(kind==="button")for(const dx of [-.5,-.17,.17,.5])for(const dy of [.25,.55])if(.5+dy<.5+back)round(dx,.5+dy,s*.895,.03,.012,.03,dark);}
    box(0,.56+back,s*1.0,1.64,.045,.18,frameWood);
  }
  function appliance(id,x,w){
    const y=.94, z=.02;
    if(["oven","pizza_oven","tandoor","microwave","toaster","steamer","cooler"].includes(id)){
      const cold=id==="cooler";box(x,1.14,z,w*.93,.4,.53,cold?steel:edge);
      box(x,1.14,-.255,w*.72,.26,.018,cold?glass:dark);
      box(x,1.29,-.28,w*.63,.022,.025,steel);
      if(id==="steamer" || id==="tandoor")round(x,1.39,z,w*.68,.15,.34,brass);
    }else if(["stove","wok","grill","fryer"].includes(id)){
      box(x,1.0,z,w*.98,.13,.60,steel);
      // (A range's top: the burners as modelled, where the room is dressed with them.)
      if(lineModels&&(id==="stove"||id==="wok"))lineAt("burners",x,1.065,z,w*.9,.07,.5);else box(x,1.077,z,w*.90,.028,.48,dark);
      if(id==="stove"||id==="wok"){round(x,1.11,z,w*.57,.04,.32,edge);round(x,1.17,z,w*.55,.12,.30,dark);box(x,1.18,-.19,.045,.035,.17,wood);}
      if(id==="grill")for(let k=0;k<6;k++)box(x+((k+.5)/6-.5)*w*.8,1.10,z,.016,.025,.42,edge);
      if(id==="fryer"){box(x,1.13,z,w*.57,.08,.35,brass);box(x,1.18,-.21,.04,.04,.21,dark);}
      box(x,2.13,.02,w,.20,.70,steel);box(x,2.49,.18,w*.48,.53,.32,edge);
    }else if(id==="handsink"){
      box(x,1.0,.12,Math.min(w*.7,.45),.22,.34,steel);box(x,1.14,.25,.03,.16,.03,steel);box(x+.12,1.3,.27,.12,.16,.06,cream);
    }else if(id==="dish"){
      // The dish pit's machine: a hood that comes down over a rack, and the rack beside it.
      box(x,1.3,z,w*.8,.72,.6,steel);box(x,1.72,z,w*.84,.08,.64,edge);box(x-w*.36,1.0,z,w*.12,.04,.5,steel);
    }else if(id==="sink"){
      box(x,y+.01,z,w*.94,.04,.54,steel);box(x,y+.037,z,w*.65,.025,.34,edge);box(x,1.08,.22,.033,.28,.034,steel);box(x,1.21,.14,.034,.034,.18,steel);
    }else if(id==="board"||id==="bowl"){
      if(id==="board"){box(x,.965,z,w*.88,.045,.39,wood);box(x,.998,z,w*.52,.018,.06,steel);}
      else{round(x,1.02,z,w*.55,.16,.26,cream);round(x,1.105,z,w*.47,.01,.22,stone);}
    }else{
      box(x,1.01,z,w*.82,.13,.4,dark);
      if(id==="espresso"||id==="drinks"){box(x,1.24,.13,w*.84,.44,.19,steel);box(x,1.43,-.015,w*.86,.12,.31,edge);round(x,1.14,-.09,.11,.13,.11,white);}
      else{round(x,1.22,z,w*.46,.34,.19,id==="blender"?glass:steel);round(x,1.40,z,w*.5,.025,.21,dark);}
    }
  }
  function bench(f,w){
    if(f.role==="bench"){box(0,.47,0,w,.87,.67,edge);box(0,.922,0,w,.052,.73,steel);}
    if(f.role==="pantry"){
      const cold=f.kept!=="dry";
      // A cold pantry as a commercial fridge, modelled, where the room is dressed with one.
      if(cold&&lineModels){lineAt("fridge",0,0,0,w,2.02,.68);label({fridge:"Refrigerator",freezer:"Freezer"}[f.kept],0,2.13,-.35,Math.min(w*.82,.9),.112);}
      else{
      box(0,1.04,.30,w,2.02,.08,cold?steel:wood);
      for(const x of [-1,1])box(x*(w/2-.025),1.04,0,.05,2.02,.66,cold?steel:wood);
      box(0,.12,0,w,.16,.67,edge);box(0,2.03,0,w,.12,.68,cold?steel:wood);
      if(cold){box(0,1.10,-.28,.027,1.71,.04,steel);box(.055,.97,-.34,.028,.35,.04,dark);}
      label({dry:"Dry pantry",fridge:"Refrigerator",freezer:"Freezer"}[f.kept],0,2.03,-.35,Math.min(w*.82,.9),.112);
      }
    }
    const stations=f.stations||[];
    stations.forEach((id,i)=>{const segment=w/stations.length,x=segment*(i+.5)-w/2;appliance(id,x,segment);label(id.replaceAll("_"," "),x,.85,-.35,Math.min(.48,segment*.91),.092);});
    const bins=f.bins||[];
    if(!bins.length)return;
    // Ingredients sit in shallow labelled overhead racks above the bench. Chilled goods
    // are behind glazed cabinet doors. The ingredient map and availability come from the line.
    const columns=Math.min(bins.length,Math.max(1,Math.floor(w/.21))),rows=Math.ceil(bins.length/columns);
    const shelfY = ["stock","pantry"].includes(f.role) ? .2 : 2.22;
    const rowHeight=Math.min(["stock","pantry"].includes(f.role)?.36:.23, (["stock","pantry"].includes(f.role)?1.46:.88)/rows), cell=w/columns;
    const front = f.role==="stock" ? -.37 : -.045;
    for(let row=0;row<rows;row++)box(0,shelfY+row*rowHeight,.13,w,.026,.44,edge);
    bins.forEach((b,i)=>{
      const x=cell*((i%columns)+.5)-w/2,y=shelfY+.02+Math.floor(i/columns)*rowHeight;
      if(b.stock!==0){const cold=b.kept!=="dry";box(x,y+rowHeight*.42,.13,cell*.88,rowHeight*.82,.31,cold?glass:cream);
        box(x,y+rowHeight*.86,.13,cell*.93,.025,.33,cold?steel:wood);}
      label(b.name,x,y+rowHeight*.38,front,cell*.94,Math.min(.084,rowHeight*.7));
    });
  }
  if(shellEnabled)shell();
  let panel;
  for(const f of plan.fixtures){
    if(dining&&["table","booth","banquette","ledge"].includes(f.role))continue;
    const kitchen=["bench","pantry","equipment","stock"].includes(f.role),side=kitchen || f.role==="ledge"?f.side:0;
    frame=new T.Matrix4().makeRotationY(f.yaw ?? (side?side*Math.PI/2:0)).setPosition(f.x,f.y||0,f.z);
    if(f.role==="stock" || f.role==="equipment"){
      frame.multiply(new T.Matrix4().makeScale(1,Math.max(.4,f.height)/(f.role==="stock"?1.8:.94),f.d/.74));
      bench(f,f.w);continue;
    }
    if(f.role==="ledge"){
      box(0,.96,.28,f.d,.055,.43,wood);
      for(const x of [-.43,.43]){box(x,.60,.40,.045,.66,.05,edge);round(x,.32,-.27,.06,.62,.06,steel);round(x,.64,-.27,.31,.065,.31,f.finish==="dining"?cloth:wood);round(x,.045,-.27,.26,.05,.26,edge);}
      continue;
    }
    if(f.role==="table"||f.role==="booth"||f.role==="banquette"){table(f);continue;}
    if(f.role==="host"){
      // The host stand: a lectern with the book and a lamp.
      box(0,.55,0,.56,1.1,.4,darkWood);box(0,1.12,-.02,.6,.04,.44,darkWood);box(0,1.15,-.04,.34,.02,.24,cream);
      round(.2,1.28,.08,.02,.22,.02,brass);round(.2,1.4,.05,.12,.06,.12,lamp);continue;
    }
    if(f.role==="office"){
      // The manager's corner: a desk, its computer and a chair, a filing cabinet and the rota.
      const sd=f.side||1;frame=frame.clone().multiply(new T.Matrix4().makeRotationY(-sd*Math.PI/2));
      box(0,.72,0,f.w,.04,f.d,wood);for(const x of [-1,1])box(x*(f.w/2-.03),.36,0,.04,.72,f.d-.04,edge);
      // (The manager sits on -z, the chair's side.)
      if(deskModels)desks.push({m:frame.clone(),w:f.w,d:f.d,h:.74,user:-1,seed:Math.floor(f.w*7919+f.d*104729+(f.x||0)*131+(f.z||0)*17)>>>0});
      else{box(-.15,.98,.12,.5,.32,.03,dark);box(-.15,.98,.105,.46,.28,.01,screen);box(-.15,.78,.16,.06,.12,.06,dark);
      box(-.15,.745,-.08,.42,.015,.14,dark);box(.3,.745,-.06,.07,.02,.1,dark);}
      box(f.w/2-.22,.36,0,.38,.7,.5,edge);
      box(0,.47,-.55,.46,.06,.44,dark);box(0,.75,-.76,.44,.5,.05,dark);round(0,.24,-.55,.06,.46,.06,steel);
      label("Rota",0,1.6,.27,.5,.14);continue;
    }
    if(f.role==="shelf"){
      // Wall shelving: wire racks of boxed stock, spare plates and takeaway packaging.
      const sd=f.side||1;frame=frame.clone().multiply(new T.Matrix4().makeRotationY(-sd*Math.PI/2));
      for(const y of [.3,.8,1.3,1.8])box(0,y,0,f.d,.025,f.w,steel);
      for(const x of [-1,1])box(x*(f.d/2-.015),1.0,0,.03,2.0,f.w,steel);
      for(const [i,y] of [.3,.8,1.3,1.8].entries())for(let k=0;k<3;k++){const bw=f.d/3-.06;box((k-1)*(f.d/3),y+.12,0,bw,.2,f.w*.8,i%2?cream:boxes);}
      continue;
    }
    if(kitchen){bench(f,side?f.d:f.w);continue;}
    const w=f.w;
    if(dining==="cafe"&&w>=1.6&&!f.stations?.length)continue;
    // A bakery's or a café's counter as the owner's modelled till (line-kit.mjs), where the caller
    // dresses the room with models; its register and cake stand come with it.
    const tillModel=lineModels&&["bakery","cafe"].includes(finish.look)&&w>=1.6&&!f.stations?.length;
    if(tillModel){const tw=Math.min(w,2.24);lineAt("till",0,0,0,tw,1.66,.78);lineSpots.at(-1).pick=Math.floor((f.x||0)*7+(f.z||0)*13+w*101);}
    else{box(0,.49,0,w,.94,.51,wood);box(0,.98,0,w+.015,.055,.56,stone);}
    if(f.stations?.length)bench(f,w);
    const x=w*.26;if(!tillModel){box(x,1.08,.01,.12,.19,.1,dark);box(x,1.27,0,Math.min(w*.52,.4),.25,.07,dark);}
    panel=label("Checkout",x,1.27,-.041,Math.min(w*.49,.37),.19);
    // More tills along a counter place's counter, a cash drawer under each.
    if(!tillModel)for(let t=1;t<(f.tills||1);t++){const tx=x-t*1.1;if(tx<-w/2+.25)break;box(tx,1.08,.01,.1,.16,.1,dark);box(tx,1.24,0,.34,.22,.06,dark);box(tx,1.24,-.032,.3,.18,.005,screen);box(tx,.9,-.2,.38,.1,.36,edge);}
    // The pass behind the counter: a shelf under heat lamps where plates wait, and the order
    // screen the line reads its tickets from.
    if(f.pass&&!dining){
      box(0,1.32,.24,Math.min(w,2.4),.03,.3,steel);
      for(let k=-1;k<=1;k++){round(k*Math.min(w,2.4)/3,1.72,.24,.16,.08,.16,lamp);round(k*Math.min(w,2.4)/3,2.1,.24,.012,.72,.012,steel);}
      box(-w*.3,1.62,.38,.48,.3,.03,dark);box(-w*.3,1.62,.365,.44,.26,.008,screen);
    }
    if(!tillModel){box(x-.16,1.025,-.12,.15,.045,.11,dark);
    if(w>1.3){box(-.28,1.04,.06,.20,.075,.15,dark);box(-.28,1.085,.04,.12,.025,.08,white);}}
    if(w>1.5)label(name||"Service",0,.71,-.262,Math.min(w*.66,1.85),.22);
  }
  for(const {geometry,m,instances} of batches.values()){
    const mesh=new T.InstancedMesh(geometry,m,instances.length);
    instances.forEach((x,i)=>mesh.setMatrixAt(i,x));group.add(mesh);
  }
  group.name="restaurant-interior";group.userData.panel=panel;group.userData.seats=seats;group.userData.desks=desks;group.userData.lineSpots=lineSpots;
  return group;
}

