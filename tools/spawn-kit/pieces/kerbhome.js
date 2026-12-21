// Kerbside's own glue: one house furnishing at a time from the owner's Spawn world, so each can be
// written as its own model. It calls the owner's furniture (bedding.js, parlor.js, loom.js,
// domestic.js, ridgefit.js, the ridge houses' suite.js recipes) with the colours and finishes the
// ridge houses give them; nothing of Spawn's library. Staged beside the world's files by export.mjs.
import {build} from 'lib/mesh'
import {box,pole,rod} from './district.js'
import {surfaces,textures,shader} from './outskirts.js'
import {domestic} from './domestic.js'
import {bedding} from './bedding.js'
import {settee,bentwood,pendant,bureau} from './parlor.js'
import {framed,tuft} from './loom.js'
import {furnishings} from './ridgefit.js'
export {surfaces,textures,shader}
export const schema={what:'u8',style:'u8',v:'u8',w:'f32'}
//: The piece's frame, metres: its floor centre at the origin, its back to -z.
export const FRAME=[8,4,8]
export function mesh(m,lod,t){let {what,style=0,v=0,w=0}=t.kerbhome;const fine=lod===0
 build(m,g=>{const [W,H,D]=FRAME;g.scale(1/W,1/H,1/D);g.translate(0,-H/2,0)
 const pi=Math.PI,milk=[.97,.018,83,'plaster'],gold=[.79,.11,75],black=[.24,.011,210],chrome=[.76,.017,230],white=[.965,.008,72],dark=[.74,.04,47,'walnut']
 const hue=[155,27,218,83][style%4],wood=[.86,.048,64,v%2?'walnut':'oak'],accent=[.61,.069,hue,'velvet']
 function dye(c){g.texture(null);g.emissive(null);g.color(c[0],c[1],c[2]);g.surface(c[3]||null,1.2);g.roughness(c===chrome?.21:.52);g.metalness(c===gold||c===chrome?.71:0)}
 function B(c,x,y,z,w,h,d,b=0){dye(c);box(g,x,y,z,w,h,d,fine?b:0)}
 function at(x,z,a,fn){g.save();g.translate(x,0,z);g.rotate(0,a,0);fn();g.restore()}
 function tube(c,a,b,r){dye(c);rod(g,a,b,r,fine?16:8)}
 const kit=domestic(g,lod,style%2===0,true,hue)
 const fit=furnishings({g,B,tube,at,dye,fine,chrome,white,black,wood,dark,accent,style,W:Math.max(w,2.4),D:3.2,kit,gold})
 // The ridge houses' own cabinet and lamp recipes (suite.js), each set against the wall at z=0.
 function cabinet(u,cw,h=.88){B(wood,u,h/2,.34,cw,h,.49,.021);B(dark,u,h,.34,cw+.038,.049,.54,.014);for(let j=0;j<3;j++){let y=.14+(h-.12)*(j+.5)/3;B(wood,u,y,.598,cw-.035,(h-.12)/3-.014,.04,.006);B(gold,u,y,.63,.19,.022,.044,.008)}}
 function lamp(u,y,p){dye(gold);pole(g,u,p,[[y,.125],[y+.027,.116],[y+.035,.021],[y+.33,.018]],14);dye(milk);pole(g,u,p,[[y+.265,.174],[y+.481,.101]],18)}
 switch(what){
 case 0:{ // bed: the four kits' scales
  const s=[.68,.77,.86,.94][v%4];at(0,1.29,0,()=>{g.scale(s,1,.88);bedding(g,lod,hue,false,style%2===1)});break}
 case 1: settee(g,fine,w||2.02,()=>dye(accent),v%2===1);break // sofa
 case 2: at(0,0,0,()=>bentwood(g,()=>dye(accent),fine));break // dining chair
 case 3:{ // dining table: oval in two styles, rectangular in two
  const tw=w||2.08,c=style%2?dark:wood
  if(style===1||style===2){g.save();g.scale(tw/2,1,.507);dye(c);pole(g,0,0,[[.733,.963],[.754,1],[.808,1],[.822,.978]],40);g.restore()}else B(c,0,.778,0,tw,.088,.968,.034)
  for(let k of [-1,1]){let x=k*tw*.302;if(style===0){for(let m of [-1,1])B(dark,x,.37,m*.34,.09,.74,.09,.009)}else{dye(style===2?black:wood);pole(g,x,0,[[0,.306],[.045,.29],[.093,.128],[.65,.087],[.746,.227]],18)}}
  break}
 case 4:{B(wood,0,.44,0,1.19,.08,.52,.033);for(let s of [-1,1])B(dark,s*.43,.21,0,.08,.42,.41);break} // coffee table
 case 5: fit.shelf(0,v%2===1,v===2);break // bookshelf: wood, metal, linen
 case 6: fit.media(w||2.4,v%2===1);break // media wall
 case 7: kit.kitchen(w||1.0);break // a kitchen run of w metres
 case 8: kit.fridge();break
 case 9: kit.desk(w||1.4,.77);break
 case 10: kit.vanity();break
 case 11: cabinet(0,w||.9,v%2?.66:.88);break // dresser / sideboard
 case 12: cabinet(0,.54,.58);break // nightstand
 case 13: lamp(0,.69,0);break // table lamp
 case 14:{B(dark,0,0,0,1.99,1.35,.069,.017);B(gold,0,0,.037,1.87,1.24,.018);framed(g,v%4);break} // picture (centred at y 0)
 case 15: tuft(g,0,0,w||2.2,1.6,v%4,fine);break // rug
 case 16:{ // washing machine (the ridge laundry's)
  const u=0;B(white,u,.47,.51,.742,.93,.76,.037);for(let [p,r,c] of [[.91,.28,chrome],[.94,.244,black],[.96,.19,[.42,.042,215]]])tube(c,[u,.423,p-.04],[u,.423,p],r);B(black,u,.816,.9,.54,.122,.03);break}
 case 17: bureau(g,0,0,style%2===1,fine);break // writing bureau
 case 18: pendant(g,0,0,2.6,style%2===1,fine);break // ceiling pendant
 }
 },surfaces,textures,lod)}
