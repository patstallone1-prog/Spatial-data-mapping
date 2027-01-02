// Execute Kerbside's actual facade rules, rather than a second window generator.
import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { rendererSource } from '../tools/renderer-source.mjs';
const root=new URL('../',import.meta.url),read=p=>JSON.parse(fs.readFileSync(new URL(p,root),'utf8'));
const source=rendererSource();
const names=['random','xy','pageToTerrain','rawTerrainHeightAt','groundBaseFor','frontFloorY','entryFloorY','insideFootprint','buildingAt','frontageNormalFor','frontageFitFor','homeStoreyCount','homeStoreyHeight','regularHomeWindows','windowTooNear','windowInItsStorey','designedHomeWindows','completedFrontOpenings','frontFaces','windowsOnFaces','frontageWindowsOnEdge','editedEdge','homeWindowLayout','photographedEdge','balconyPart','balconyProposal','inferredBalconies','footprintWalls','bestFacadeWall','wallPoint','garagesOnWall','streetDistanceFacing','partyWall','frontDoorSpot','indexJunctionVertices','isUnmarkedService','isTunnelWay','distanceToSegmentSquared','garageSpansOnEdge','takeDownGarage','moveDoorOffGarages','doorOn','photoEntryDoor','settleDoors','terrainToPage','groundRiseFor','streetFolds'];
const withGarages=process.argv.includes('--with-garages');
if(withGarages)names.push('normaliseGarages','cutOnWall','cutDrawnWidth','drivewayZone','outwardBearing','pointInRing','fitOpeningOnOutline','addPhotoGarages','garageOnItsCut','garageFrontBlocked','openingsClash','fitGaragesToWalls','garageDoorWidth');
const functions=names.map(n=>{const match=source.match(new RegExp(`function ${n}\\([^\n]*?\{[^\n]*?\}[^\n]*$`,'m')) || source.match(new RegExp(`function ${n}\\([^]*?\\n}`));if(!match)throw Error(`missing canonical ${n}`);return match[0];}).join('\n');
// The ground as the page stands its houses on it: the fronts of the streets made level (module 1). Without it a house's floor, and its
// windows over that floor, came out up to a meter and a half away from the house that is drawn (found in the first look in Unreal, 2 January 2027).
const levels=(source.match(/function\* levelStreetFronts\([^]*?\n}/)||[])[0];if(!levels)throw Error('missing canonical levelStreetFronts');
const NUMBERS=[/const STREET_FRONTS = [^;]+;/,/var BUILDING_FOOT_PAD_M = [^;]+;/,/const FRONT_FLOOR_REACH_M = [^;]+;/].map(q=>{const m=source.match(q);if(!m)throw Error(`missing canonical ${q}`);return m[0];}).join('\n');
// Which region's shells: KERBSIDE_REGION names one under docs/regions/; unset, the corridor beside the page.
const REGION=process.env.KERBSIDE_REGION||'sf-corridor',BASE=REGION==='sf-corridor'?'docs/':`docs/regions/${REGION}/`;
const DATA=read(BASE+'sf-corridor-3d.json'),meta=read(BASE+'sf-corridor-terrain.json'),bytes=fs.readFileSync(new URL(BASE+'sf-corridor-terrain.bin',root));
const FRONTAGE_FITS={schema:'kerbside.facade_fits/1',buildings:{}};
for(const tile of read('docs/sf-corridor-frontage-fits.manifest.json').tiles)if(tile.region===REGION)Object.assign(FRONTAGE_FITS.buildings,read('docs/'+tile.path).buildings);
const context=vm.createContext({RESIDENTIAL_MODE:withGarages,DATA,FRONTAGE_FITS,HOME_OPENINGS:read('docs/sf-corridor-home-openings.json'),TERRAIN:{meta,data:new Int16Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/2)},console});
vm.runInContext(`const bbox=DATA.bbox,midLon=(bbox.west+bbox.east)/2,midLat=(bbox.south+bbox.north)/2,metersPerLat=111320,metersPerLon=metersPerLat*Math.cos(midLat*Math.PI/180);
const TERRAIN_FRAME=TERRAIN.meta.frame,OPEN_WATER_GROUND_M=-.14,HOME_STOREY_MAX_M=7,HILLSIDE_RISE_M=1.2,WINDOW_GROUND_CLEAR_M=.45,FRONT_DOOR_PANEL_W_M=3.2,DOOR_HEIGHT_M=2.1,GARAGE_HEIGHT_M=2.7,WINDOW_CLEAR_OF={garage:{side:.55,above:.6},door:{side:.3,above:.35}},DOOR_LEAF_M=1.05,DOOR_CLEAR_M=.35,GARAGE_ALIGN_SLACK_M=.3,GARAGE_MIN_W_M=2.2,FOOTPRINT_CELL=40,JUNCTION_CELL_M=20,FACADE_PHOTOS=false;
const garageDoorStats={moved:0,measuredMoved:0,dropped:0,stuck:0,takenDown:0},GARAGE_DOORS=new Map(),scene={traverse(){}};let garageMergedMeshes=null;
const GARAGE_REACH_PAGE_M=22,GARAGE_SINGLE_M=[2.44,2.74],GARAGE_DOUBLE_M=4.88,GARAGE_CUT_MARGIN_M=.15,GARAGE_DOOR_ROOM_M=1.75,DRIVEWAY_ZONES=[],PHOTO_GARAGE_CERTAINTY=new Set(['medium','high']);
const INFERRED_BALCONY_DEPTH_M=.9,INFERRED_BALCONY_COLOUR='#2b2d30',BALCONY_MIN_BOX_M=1,BALCONY_MIN_FLOOR_M=2.4;
${['MISSED_WINDOW','BAY_WINDOW'].map(n=>source.match(new RegExp(`const ${n} = [^;]+;`))[0]).join('\n')}
let junctionVertexGrid=null;const footprintGrid=new Map(),UNMARKED_SERVICE=new Set(['driveway','drive-through','parking_aisle','access']);
${functions}
${NUMBERS}
${levels}
function rotatedBoxPart(group,x,y,z,w,h,d,colour,roughness,yaw){group.push({x,y,z,w,h,d,colour,roughness,yaw});}
function terrainHeightAt(x,z){return rawTerrainHeightAt(x,z);}function terrainGroundAt(x,z){return terrainHeightAt(x,z);}
function surveyedHeightAt(x,z){return TERRAIN.surveyed?rawTerrainHeightAt(x,z,null,TERRAIN.surveyed):terrainHeightAt(x,z);}
const HOUSE_FRONTS=new Map();{const f=TERRAIN_FRAME,cell=([lon,lat])=>{const [x,y]=xy(lon,lat),[east,north]=pageToTerrain(x,-y,f);return [(east-f.x0)/f.step_m-.5,(north-f.y0)/f.step_m-.5];};
const streets=DATA.ways.filter(w=>w.kind==='street'&&w.road_m>0&&w.points?.length>1&&!w.tunnel&&!w.tunnel_kind&&!w.tunnel_approach&&!w.bridge&&!w.layer).map(w=>({points:w.points.map(cell),half:w.road_m/2,walk:w.walk_m||w.walk_fallback_m,lane:Boolean(w.service)}));
const homes=DATA.ways.filter(w=>w.kind==='building'&&w.points?.length>3),pass=levelStreetFronts({heights:TERRAIN.data,cols:f.cols,rows:f.rows,step:f.step_m,nodata:f.nodata,streets,houses:homes.map(w=>w.points.map(cell)),skip:()=>false});
let got;while(!(got=pass.next()).done);TERRAIN.surveyed=TERRAIN.data;TERRAIN.visualData=got.value.heights;
for(const [h,list] of got.value.fronts)HOUSE_FRONTS.set(homes[h],list.map(([c,r,cm])=>{const [x,z]=terrainToPage(f.x0+(c+.5)*f.step_m,f.y0+(r+.5)*f.step_m,f);return [x,z,f.base_m+cm/100];}));}
// A house is drawn up from its lowest corner, and taller by how far the ground it was measured over lies above that (module 12).
function drawnHeight(way,base){const rise=groundRiseFor(way.points,base);return Math.max(3,way.height_m||10.5)+(rise>.05?rise:0);}
const entries=new Map();for(const way of DATA.ways){if(way.kind!=='building'||!way.points?.length)continue;
const local=way.points.map(p=>{const [x,y]=xy(...p);return [x,-y];}),xs=local.map(p=>p[0]),zs=local.map(p=>p[1]);
const e={way,local,minX:Math.min(...xs),maxX:Math.max(...xs),minZ:Math.min(...zs),maxZ:Math.max(...zs)};entries.set(String(way.osm_id),e);
for(let x=Math.floor(e.minX/FOOTPRINT_CELL);x<=Math.floor(e.maxX/FOOTPRINT_CELL);x++)for(let z=Math.floor(e.minZ/FOOTPRINT_CELL);z<=Math.floor(e.maxZ/FOOTPRINT_CELL);z++){const k=x+':'+z;if(!footprintGrid.has(k))footprintGrid.set(k,[]);footprintGrid.get(k).push(e);}}
if(RESIDENTIAL_MODE){normaliseGarages(DATA.ways);addPhotoGarages(DATA.ways);fitGaragesToWalls(DATA.ways);}
`,context);
context.fits=read(BASE+'sf-corridor-interiors.json').buildings;
context.inputs=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
// A shell the rules cannot make a home of is reported, not the batch's end.
const result=vm.runInContext(`inputs.map(row=>{try{
if(!row.osm_id)return null;const entry=entries.get(row.osm_id);if(!entry)throw Error('missing mapped shell');entry.fit=fits[row.osm_id];
const way=entry.way,seed=Math.round(way.points[0][0]*1e5+way.points[0][1]*1e5*7919),base=groundBaseFor(way.points);
if(!frontageFitFor(way)){const spot=frontDoorSpot(way);if(spot){const anchor=wallPoint(spot.wall,spot.along);way._frontDoor={x:anchor.x,z:anchor.z};}}
entry.doors=(entry.fit?.[13]||[]).map(([edge,t,width,source])=>doorOn(entry,edge,t,width,source)).filter(Boolean);settleDoors(entry);
const layout=homeWindowLayout(entry,{base,height:drawnHeight(way,base),seed});if(!layout)throw Error('no habitable shell');
const [ox,oy]=xy(...row.origin_lon_lat),local=p=>[p[0]-ox,-p[1]-oy];
const count=homeStoreyCount(entry,layout.top-layout.floor),height=(layout.top-layout.floor)/count;
const windows=layout.edges.flatMap(e=>e.windows.map((o,i)=>({...o,id:row.id+':window:'+e.edge+':'+i,edge:e.edge,a:local(e.a),b:local(e.b),v:o.v-layout.floor,normal:[-e.nx,e.nz]})));
// Party walls: the spans of each wall whose outside, 0.15 m out (the probe the window rule
// keeps windows off with), is another building. Each house of a touching pair records the
// same wall from its own side, so both are solid there and neither opens a door onto it.
const party_walls=[];for(const e of layout.edges){const n=Math.max(3,Math.ceil(e.length/.25));let run=null;
for(let i=0;i<=n;i++){const u=e.length*i/n,nb=buildingAt(e.a[0]+e.ux*u-e.nx*.15,e.a[1]+e.uz*u-e.nz*.15),id=nb&&String(nb.osm_id)!==String(way.osm_id)?String(nb.osm_id):null;
if(run&&run.neighbour!==id){if(run.u1-run.u0>=.5)party_walls.push(run);run=null;}
if(id&&!run)run={edge:e.edge,a:local(e.a),b:local(e.b),u0:u,u1:u,neighbour:id};else if(run)run.u1=u;}
if(run&&run.u1-run.u0>=.5)party_walls.push(run);}
const fit=frontageFitFor(way),balconies=[];
if(fit){const [ax,ay]=xy(...fit.a),[bx,by]=xy(...fit.b),L=Math.hypot(bx-ax,by-ay),out=frontageNormalFor(fit);const reviewed=(fit.details||[]).filter(d=>d.render&&['balcony','fire_escape'].includes(d.kind));
for(const d of reviewed.length?fit.details||[]:inferredBalconies(fit,L)){if(!out||(!d.inferred&&(!d.render||!d.visible||!d.reviewer||d.image_sha256!==fit.image_sha256))||!['balcony','fire_escape'].includes(d.kind)||![d.u,d.w,d.depth_m].every(Number.isFinite)||d.depth_m<=0||d.depth_m>2.5)continue;
for(const y of d.platform_heights_m||[])if(y>0&&y<=fit.height_m-1.2)balconies.push({...d,a:local([ax,-ay]),b:local([bx,-by]),normal:[out[0],-out[1]],elevation_m:base+y-layout.floor,grade:d.inferred?'image_proposal_not_measured':'reviewed_image_on_prior_geometry'});}}
if(!fit&&way.height_m>7.5&&random(seed+701)<.34){const wall=footprintWalls(way.points).filter(w=>w.nz>.38&&w.span>5.5).sort((a,b)=>b.span-a.span)[0];if(wall){const parts=[];balconyPart(parts,wall,base+Math.min(way.height_m-1.1,3.2*1.2),seed);const width=Math.min(3.4,Math.max(2,wall.span*.24)),along=(random(seed+19)-.5)*wall.span*.28,c=wallPoint(wall,along,0),tx=Math.cos(wall.yaw),tz=-Math.sin(wall.yaw);balconies.push({kind:'balcony',a:local([c.x-tx*width/2,c.z-tz*width/2]),b:local([c.x+tx*width/2,c.z+tz*width/2]),u:0,w:width,depth_m:.72,normal:[wall.nx,-wall.nz],elevation_m:base+Math.min(way.height_m-1.1,3.2*1.2)-layout.floor,colour:'#d4d0c2',grade:'procedural_not_measured',parts:parts.map(p=>({...p,position:[...local([p.x,p.z])],bottom_m:p.y-layout.floor}))});}}
// The entrance is the first door that is not on a party wall: the plan's doors, then the
// page's own street-door rule (which never picks a wall against the next building), then the caller's.
const onParty=q=>party_walls.some(w=>{const L=Math.hypot(w.b[0]-w.a[0],w.b[1]-w.a[1]),ux=(w.b[0]-w.a[0])/L,uy=(w.b[1]-w.a[1])/L,t=(q[0]-w.a[0])*ux+(q[1]-w.a[1])*uy;
return t>=w.u0-.3&&t<=w.u1+.3&&Math.abs((q[0]-w.a[0])*uy-(q[1]-w.a[1])*ux)<.3;});
const spot=frontDoorSpot(way),spotAt=spot?(p=>local([p.x,p.z]))(wallPoint(spot.wall,spot.along)):null;
const entrance=[...entry.doors.map(d=>local([d.cx,d.cz])),spotAt,row.entrance].find(q=>q&&!onParty(q))||null;
const garages=RESIDENTIAL_MODE?(way.garages||[]).map((g,i)=>{const [gx,gy]=xy(...g.a),[hx,hy]=xy(...g.b),L=Math.hypot(hx-gx,hy-gy),w=Math.min(g.w,L*.9),u=Math.max(w/2,Math.min(L-w/2,g.t*L));
 const ground=rawTerrainHeightAt(gx+(hx-gx)*u/L,-gy-(hy-gy)*u/L);
 return {id:g.id||row.id+':garage:'+i,a:local([gx,-gy]),b:local([hx,-hy]),u:u-w/2,w,h:Number.isFinite(g.h)?g.h:GARAGE_HEIGHT_M,v:ground-layout.floor,
 source_id:g.id||'kerb-cut:'+g.s,basis:g.photo?'photographed_on_prior_geometry':'kerb_cut_projection',grade:g.photo?'image_on_prior_geometry':'inferred_from_measured_kerb',measured:false,confidence:g.photo?.55:.25,freshness:null,corroboration_count:g.photo?1:0};}):[];
return {id:row.id,windows,balconies,party_walls,entrance,...(RESIDENTIAL_MODE?{garages}:{}),storeys:Array.from({length:count},()=>({height_m:height})),floor_y_m:layout.floor,shell_base_y_m:base,shell_top_y_m:layout.top,footprint:{type:'Polygon',coordinates:[entry.local.map(local)]},source:'Kerbside homeWindowLayout / photoDetailParts / addSouthFacadeDetail',measured:false,confidence:.25,freshness:null,corroboration_count:0};
}catch(error){return {id:row.id,rejected:error.message};}})`,context);
const rejected=Object.fromEntries(result.filter(r=>r?.rejected).map(r=>[r.id,r.rejected])),built=result.filter(r=>r&&!r.rejected);
for(const row of built)for(const element of [...row.windows,...row.balconies]){element.confidence??=.25;element.measured=false;element.freshness=null;element.corroboration_count=0;}
const hash=crypto.createHash('sha256').update(functions).digest('hex');
console.log(JSON.stringify({schema:'kerbside.interior_envelopes/1',canonical_rules_sha256:hash,canonical_source_sha256:crypto.createHash('sha256').update(source).digest('hex'),buildings:Object.fromEntries(built.map(r=>[r.id,r])),...(Object.keys(rejected).length?{rejected}:{})}));
