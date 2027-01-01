import { fittedKitchenFixtures } from "../city/restaurant-room.mjs";
import { restaurantScene } from "../city/restaurant-scene.mjs";
import {TourWorld,inPolygon} from './tour-world.mjs';
import {applyLayoutRules} from './layout-rules.mjs';
import {withSpawnFurniture} from './home-kit-swap.mjs';
import {underTheRoof} from './under-the-roof.mjs';
import {landingGuards} from './stair-guards.mjs';
import {dressWindows,liningOf} from '../room-trim.mjs';
export const prepareGeneratedHouse = house => applyLayoutRules(house);
// Adapter keeps generated geometry local, and leaves other addresses on their existing path.
export function mountGeneratedInterior(THREE, house, entry, context, buildInferredHouse) {
  // Every house passes the layout rules as it loads: no wall across a stair's way on or off, and
  // no table that leaves no way past it (layout-rules.mjs).
  house=context.customized?house:applyLayoutRules(house);
  // The owner's Spawn furniture drawn in the pieces it suits (home-kit-swap.mjs); a house someone
  // furnished by hand keeps what they chose.
  if(!context.customized&&!context.foodService)house=withSpawnFurniture(house);
  // Its storeys no higher than its walls, from the floor its door is at.
  if(!context.customized&&!context.foodService)house=underTheRoof(house,context.room_m);
  const {origin, floorY, assetBase, loadAsset, feetY, pointInRing} = context;
  const built=buildInferredHouse(THREE,house,{loadAsset,assetBase,wallHeight:4.5,exterior:Boolean(house.envelope?.windows_customized),exteriorThickness:.08,entranceDoors:false,exteriorColor:context.exteriorColor||null,ceilings:true,keepAll:Boolean(context.customized),
    lining:house.envelope?.windows_customized?null:liningOf(entry,([x,z])=>[x-origin[0],-z-origin[1]],floorY,context.liningGlass||null)});
  // The windows' trim in the rooms (the shell's) in the house's own woodwork (docs/154).
  if(built.trimLook)dressWindows(THREE,entry,built.trimLook.tone);
  if (context.foodService) for (const floor of house.storeys) {
    const fixtures = fittedKitchenFixtures(floor, context.foodService);
    if (!fixtures.length) continue;
    const line = restaurantScene(THREE, { fixtures }, {doc:document, shellEnabled:false, finish:house.style});
    line.position.y = floor.elevation_m;
    built.group.add(line);
  }
  const [east,north]=origin;
  const physics=new TourWorld(house);
  built.group.position.set(east,floorY,-north);built.group.scale.z=-1;
  const world=(p)=>[east+p[0],-north-p[1]], local=(x,z)=>[x-east,-z-north];
  const levelAt=()=>{const y=(feetY()??floorY)-floorY;let best=0;
    for(const f of house.storeys)if(f.elevation_m<=y+.22)best=f.level;return best;};
  const roomSpecs=house.storeys.flatMap(f=>f.rooms.map(r=>{
    const pts=r.polygon.coordinates[0].map(world),c=pts.reduce((a,b)=>[a[0]+b[0]/pts.length,a[1]+b[1]/pts.length],[0,0]);
    return {kind:r.kind,pts,level:f.level,light:[c[0],floorY+f.elevation_m+f.height_m-.2,c[1]]};
  }));
  const floorSurface=(x,z)=>{
    const p=local(x,z),feet=(feetY()??floorY)-floorY;
    let surface=physics.surface(p[0],p[1],feet),onStair=false;
    if(surface!==null)surface+=floorY;
    // (On a step's outline or inside it. Read by index: this is asked for everyone drawn near the
    // house every frame, and a copy of every step's outline each time was garbage that added up.)
    const onStep=ring=>{
      if(pointInRing(p[0],p[1],ring))return true;
      for(let i=0;i+1<ring.length;i++){const a=ring[i],b=ring[i+1],dx=b[0]-a[0],dz=b[1]-a[1],t=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dz)/(dx*dx+dz*dz)));
        if(Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dz)<1e-5)return true;}
      return false;
    };
    // Every step of every stair and level change, listed once (the house does not change once mounted).
    const steps=floorSurface.steps||=[...house.stairs,...house.storeys.flatMap(f=>f.level_changes||[])].flatMap(s=>s.steps);
    for(let k=0;k<steps.length;k++){const step=steps[k];if(step.top_m<=feet+.22&&onStep(step.footprint.coordinates[0])) {
      const y=floorY+step.top_m;if(surface===null||y>=surface-1e-5){surface=y;onStair=true;}
    }}
    floorSurface.stairs=onStair||(house.ramps||[]).some(r=>inPolygon(p[0],p[1],r.footprint));return surface;
  };
  floorSurface.stairs=false;floorSurface.priority=2;
  const result={group:built.group,ready:built.ready,grounded:built.grounded,floorSurface,floorY,height:house.storeys[0].height_m-.15,
    lights:roomSpecs.map(r=>r.light),plan:house.schema==='kerbside.inferred_store/1'||house.schema==='kerbside.inferred_specialty_shop/1'?`Generated ${house.kind.replaceAll('_',' ')} hypothesis · ${house.id}`:context.kind==='restaurant'?`Generated restaurant tenancy hypothesis · ${house.id}`:`Generated ${house.households||1}-home hypothesis · ${house.id}`,generated:true,house};
  Object.defineProperty(result,'rooms',{get:()=>roomSpecs.filter(r=>r.level===levelAt())});
  Object.defineProperty(result,'segments',{get:()=>{
    const level=levelAt(),out=built.segments.filter(s=>s.level===level).map(s=>{
      const a=world(s.line.slice(0,2)),b=world(s.line.slice(2,4));return [...a,...b];
    });
    for(const o of house.storeys[level].objects)if(o.support.kind==='floor'&&o.position_m[1]+o.size_m[1]>(feetY()??floorY)-floorY+.18) {
      for(const shape of o.collision_polygons||[o.footprint]){const r=shape.coordinates[0];for(let i=0;i<r.length-1;i++)out.push([...world(r[i]),...world(r[i+1])]);}
    }
    for(const s of house.stairs.filter(s=>s.from_level===level||s.to_level===level))if(s.guard_segment)out.push([...world(s.guard_segment.coordinates[0]),...world(s.guard_segment.coordinates[1])]);
    for(const g of landingGuards(house))if(g.level===level)out.push([...world(g.a),...world(g.b)]);
    return out;
  }});
  return result;
}
