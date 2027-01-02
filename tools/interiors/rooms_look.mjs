#!/usr/bin/env node
// What home_rooms.mjs wrote, put together again as the game does it (UKerbsideHomes): to see before Unreal that walls, pieces and
// their turns are right.   KB_LOOK_PIECES=<one folder with all its models> node tools/interiors/rooms_look.mjs <folder> <id> <sheet.jpg> [every nth look]
import fs from "node:fs";
import path from "node:path";

import { openPage, writeJpeg } from "./page_run.mjs";

const [folder, id, out, nth = "1"] = process.argv.slice(2), home = JSON.parse(fs.readFileSync(path.join(folder, "homes", `${id}.json`))), lines = fs.readFileSync(path.join(folder, `home-${id}-with.tour`), "utf8").split("\n");
const stands = lines.flatMap((l, i) => (l.startsWith("!Kerbside.StandIn ") ? [[lines[i + 1].split(",")[0], ...l.split(" ").slice(1).map(Number)]] : [])).filter((q, i) => i % Number(nth) === 0).slice(0, 24);
const { run, close } = await openPage("inferred-interiors/look.html");
try {
  await run(`(async()=>{const T=await import('three'),{GLTFLoader}=await import('/vendor/three-0.160.0/examples/jsm/loaders/GLTFLoader.js'),h=${JSON.stringify(home)},L=new GLTFLoader(),s=new T.Scene(),r=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});r.setSize(960,540);r.toneMapping=T.ACESFilmicToneMapping;s.background=new T.Color('#bcd3e6');s.add(new T.HemisphereLight('#fffdf8','#d9d3c8',1.6));const d=new T.DirectionalLight('#fff1d6',1.2);d.position.set(4,16,-9);s.add(d);const lamp=new T.PointLight('#fff1dc',4,14,1.5);s.add(lamp);
const get=async n=>(await L.loadAsync('/pieces/'+n+'.glb')).scene;s.add(await get(h.shell));const M=await Promise.all(h.models.map(m=>get(m.mesh)));
for(const [m,x,y,z,yaw,mir] of h.pieces){const g=new T.Group();g.add(M[m].clone());g.position.set(x/100,z/100,y/100);g.rotation.y=-yaw*Math.PI/180;g.scale.z=mir?-1:1;s.add(g);}
const c=new T.PerspectiveCamera(66,16/9,.05,80);window.shotAt=(x,y,z,yaw)=>{const p=new T.Vector3(x/100-h.at[0]/100,z/100-h.at[2]/100+1.62,y/100-h.at[1]/100),a=yaw*Math.PI/180;c.position.copy(p);c.lookAt(p.x+Math.cos(a)*2,p.y-.3,p.z+Math.sin(a)*2);lamp.position.set(p.x+Math.cos(a),p.y+.4,p.z+Math.sin(a));r.render(s,c);return r.domElement.toDataURL('image/jpeg',.85);};return true;})()`);
  const cells = []; for (const q of stands) cells.push([q[0], await run(`shotAt(${q.slice(1).join(",")})`)]);
  writeJpeg(out, await run(`(async()=>{const cells=${JSON.stringify(cells)},w=640,h=360,c=document.createElement('canvas');c.width=w*3;c.height=(h+20)*Math.ceil(cells.length/3);const g=c.getContext('2d');g.fillStyle='#222';g.fillRect(0,0,c.width,c.height);g.font='14px sans-serif';for(const [i,[t,j]] of cells.entries()){const m=new Image();m.src=j;await m.decode();const x=i%3*w,y=Math.floor(i/3)*(h+20);g.drawImage(m,x,y+20,w,h);g.fillStyle='#fff';g.fillText(t,x+6,y+15);}return c.toDataURL('image/jpeg',.82);})()`));
} finally { await close(); }
