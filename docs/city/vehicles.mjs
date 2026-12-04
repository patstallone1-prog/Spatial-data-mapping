// The city's vehicles: which body each car is drawn with, at what detail, in what paint. Every
// body is an imported model -- the bought-in cars (docs/city/models/cars, scripts/city_cars.json)
// and the user's Unreal fleet pack (docs/city/models/fleet) -- each at three levels: "full"
// (inside and all: the one you drive or ride), "npc" (the traffic near you) and "mid" (the
// traffic 100 to 200 m off, a tenth as many triangles). Nothing is drawn of a car whose file has
// not loaded: no body is made here of boxes, and the Kenney Car Kit's toy cars were deleted
// (2026-11-28: "delete all handmade car renders so they literally do not exist anymore"). Front is
// -z, right is +x, the ground is y = 0 (the page's convention for its cars). The driver sits on
// the left, as in the United States.

//: The imported fleet (scripts/build_city_fleet.mjs from the user's Unreal fleet pack; the files in
//: docs/city/models/fleet, their record in fleet.json): which kinds it draws, and each model's
//: own size -- width, height (to the top of its aerial or rails) and length, in metres, as
//: measured from the model once turned and set on its wheels. The bus is the pack's 9 m midibus
//: drawn as a Muni 40-footer (12.2 m by 2.59: the build stretches its body, not its wheels).
export const FLEET_FOR = { economy: "cuore", suv: "jeep", sports: "porsche", box_truck: "truck", bus: "bus" };
export const FLEET_DIMS = {
  cuore: [1.854, 1.608, 3.64], jeep: [1.94, 1.93, 4.23], porsche: [1.901, 1.37, 4.52], truck: [2.293, 3.073, 7.101], bus: [2.59, 3.1, 12.2],
};
//: Width, height and length (metres) of each kind: the city's rules on the road, the kerb space
//: a car takes, and what it is drawn as. A kind the fleet draws is that model's own size; the
//: others are a common car of the kind (makers' figures, body without mirrors): a Chevrolet Bolt
//: (compact EV), a Toyota Camry (sedan), a Ford F-150 SuperCrew with the 5.5 ft bed (pickup), a
//: Ram ProMaster 159" high roof (delivery van: the imported model's own), the Sonata (taxi and
//: patrol: the body they are drawn with), and the Ford E-450 type III ambulance (its model's own).
export const VEHICLE_DIMS = {
  economy: FLEET_DIMS.cuore, compact_ev: [1.77, 1.6, 4.15], sedan: [1.84, 1.45, 4.92], suv: FLEET_DIMS.jeep, pickup: [2.03, 1.96, 5.89],
  delivery_van: [2.05, 2.52, 6.363], box_truck: FLEET_DIMS.truck, taxi: [1.865, 1.475, 4.855], bus: FLEET_DIMS.bus, patrol: [1.94, 1.55, 5.15],
  sports: FLEET_DIMS.porsche,
  // What comes to a crash (crash-scene.mjs): the imported type III ambulance (its drawn size,
  // cars.json), and the Frontier as a tow truck.
  ambulance: [2.584, 2.665, 7.0], tow_truck: [2.03, 1.96, 5.89],
  // The rubbish truck on its round (refuse-run.mjs TRUCK: drawn there, not by the fleet).
  refuse_truck: [2.5, 3.5, 9.6],
  street_sweeper: [2.4, 3.0, 6.2],
};
//: The fleet's file for a kind at a tier: "npc" (the traffic nearest you: the pack's LOD1, the
//: Porsche cut to 15,000 triangles from its 200,000), "mid" (the traffic further off: about 1,600
//: triangles, scripts/build_city_cars.mjs --fleet) or "full" (the one you drive or ride:
//: everything, the inside included). Null for a kind the fleet does not draw.
export function fleetFile(kind, tier = "npc") {
  const id = FLEET_FOR[kind];
  if (!id) return null;
  return `city/models/fleet/${id}-${tier === "mid" ? "mid" : tier === "full" || FULL_FOR_TRAFFIC.has(id) ? "full" : "npc"}.glb`;
}
//: Models whose traffic copy is their full one: the pack's LOD1 of these is cracked open along its
//: seams (the Jeep's 26 open edges became 2,125; the truck's 1,472 became 2,404), and in full
//: they are small already (4,734 and 8,695 triangles).
export const FULL_FOR_TRAFFIC = new Set(["jeep", "truck"]);
// ---- the bought-in cars (scripts/city_cars.json; docs/city/models/cars, cars.json) ----------------
//
// Four common cars of California's roads, each from CGTrader under its Royalty Free licence
// (docs/city/models/cars/CREDITS.md), turned, scaled to the maker's length and cut to three
// levels by scripts/blender_city_cars.py and scripts/build_city_cars.mjs: one mesh a part --
// body (painted: ``_paint`` 1), trim, metal, tyre, interior, lamp and glass -- coloured per vertex
// from the model's own materials. The traffic's coarse files merge the small parts into trim.

//: Each model: the kind it is drawn for, its drawn size (width with mirrors, height, length: m),
//: and California's new registrations of it in 2024 (CNCDA California Auto Outlook, Q4 2024;
//: the GLK's are its successor's, the GLC's).
export const CAR_MODELS = {
  civic: { kind: "sedan", dims: [2.129, 1.476, 4.555], registrations: 53049, title: "Honda Civic" },
  sonata: { kind: "sedan", dims: [2.107, 1.464, 4.855], registrations: 6108, title: "Hyundai Sonata" },
  glk: { kind: "suv", dims: [1.99, 1.672, 4.522], registrations: 9527, title: "Mercedes-Benz GLK" },
  frontier: { kind: "pickup", dims: [2.268, 2.07, 5.228], registrations: 5923, title: "Nissan Frontier" },
  // Every delivery van (2026-11-27: "a simple but realistic white truck", for the kit's toy-like
  // vans and trucks): the Opel Movano's body, sold here as the Ram ProMaster high roof.
  promaster: { kind: "delivery_van", dims: [2.493, 2.55, 6.364], registrations: null, title: "Ram ProMaster high roof" },
  // The ambulance (2026-11-28: "import an ambulance"): a Ford E-series cutaway with a type III
  // modular box, as San Francisco's private and fire-department ambulances are.
  e450: { kind: "ambulance", dims: [2.584, 2.665, 7.0], registrations: null, title: "Ford E-450 type III ambulance" },
};
//: California's new light vehicles registered in 2024 (the same report: 482,708 cars and
//: 1,276,492 light trucks), and each private kind's share of the city's cars (fleet.mjs
//: PRIVATE_MIX, kept equal by tests/city_vehicle_fleet.test.mjs).
export const CA_REGISTRATIONS_2024 = 1759200;
export const PRIVATE_KIND_SHARE = { economy: 0.3, sedan: 0.22, suv: 0.2, compact_ev: 0.14, pickup: 0.07, delivery_van: 0.05, sports: 0.02 };
//: How many of a kind's cars each bought-in model is. In California's order (a Civic the
//: commonest car of all, 3.0% of new cars and 13.7% of the city's sedans by registrations), but
//: drawn up well past it (2026-11-26: "increase the imported cars' share"): the Civic and the
//: Sonata stand in for the economy cars and the small electric ones as well. The rest of a kind
//: are the fleet's model (FLEET_FOR). Every kind's shares end in an imported body: none is left
//: over for a toy (tests/city_car_models.test.mjs).
export const BODY_MIX = {
  sedan: [["civic", 0.6], ["sonata", 0.4]],
  economy: [["civic", 0.35]],
  compact_ev: [["civic", 0.58], ["sonata", 0.42]],
  suv: [["glk", 0.45]],
  // The kit's pickup, delivery van and van were taken off the street (2026-11-27): every pickup is
  // the Frontier, the tow truck too (its gear in crash-scene.mjs); every delivery van the ProMaster.
  pickup: [["frontier", 1]],
  tow_truck: [["frontier", 1]],
  delivery_van: [["promaster", 1]],
  // A taxi is the Sonata in a cab company's yellow (TAXI_LIVERY) with its roof sign: no free
  // taxi model of a car San Francisco's cabs are could be used (CGTrader's are Editorial-only or
  // in a format nothing here reads; docs/83-assets.md). The ambulance is its own model.
  taxi: [["sonata", 1]],
  patrol: [["sonata", 1]],
  ambulance: [["e450", 1]],
};
//: The body a car of ``model`` (its kind) whose number is ``shade`` is drawn with, the same at
//: every tier and on every visit: { source: "car" | "fleet", id, kind }. Its own digits, not the
//: paint's (shade x 7919.37). A kind with no body of its own is drawn as a sedan's.
export function bodyOf(model, shade = 0) {
  const kind = VEHICLE_DIMS[model] ? model : "sedan";
  // A patrol car is the nearest body of ours to the Police Interceptor sedan -- the Sonata, a
  // full-size four-door -- in the black-and-white (PATROL_LIVERY).
  if (kind === "patrol" && CAR_MODELS[PATROL_BODY]) return { source: "car", id: PATROL_BODY, kind };
  const u = (((shade ?? 0) * 104729.31) % 1 + 1) % 1;
  let acc = 0;
  const mix = BODY_MIX[kind] || [];
  for (const [id, share] of mix) { acc += share; if (u < acc) return { source: "car", id, kind }; }
  if (FLEET_FOR[kind]) return { source: "fleet", id: FLEET_FOR[kind], kind };
  // (Shares that fall short of the whole and no fleet model: the kind's last bought-in model.)
  if (mix.length) return { source: "car", id: mix[mix.length - 1][0], kind };
  const sedan = bodyOf("sedan", shade);
  return { ...sedan, kind };
}
//: The file of ``body`` at ``tier`` ("full", "npc" or "mid").
export function bodyFile(body, tier = "npc") {
  if (body.source === "car") return `city/models/cars/${body.id}-${tier}.glb`;
  if (body.source === "fleet") return fleetFile(body.kind, tier);
  return null;
}
//: The size ``body`` is drawn at: a bought-in car its own, any other its kind's.
export const bodyDims = (body) => (body.source === "car" ? CAR_MODELS[body.id].dims : VEHICLE_DIMS[body.kind] || VEHICLE_DIMS.sedan);
//: What a part of a body is, for the object catalogue (docs/object-catalogue.json: the reflectance
//: each takes, docs/reflectance.mjs): the paint and the fleet's photographic atlases are bodywork.
export function carSurface(partName) {
  const name = String(partName || "");
  if (/^(trim|metal|tyre|interior|lamp|glass)$/.test(name)) return `car:${name}`;
  return "car:body";
}

// ---- the cars' shade on themselves ----------------------------------------------------------------
//
// Each bought-in car's file carries, per vertex, how shut in from the sky its surface is by the
// car's own shape and the road under it (``_shade``, 0 open to 1 shut in: scripts/car_shade_bake.mjs,
// ambient occlusion by rays, smoothed so a region fades out within a hand's width or two): under
// the sills and bumpers, up in the wheel arches, round the lamps and the mirrors' stalks, where a
// panel curves under. It replaced nothing painted: what was wrong before was panels wound the wrong
// way round and lit as if they faced into the car -- flat bright and dark rectangles on a van's
// side and a car's doors that looked baked on (scripts/car_lod.mjs orientFaces, 2026-12-03).
// The light a vertex gets is taken down by its shade times ``k.x`` (the sky's, and its glint in
// the clear coat) and ``k.y`` of that (the sun's), leaning to ``tint`` (the street's bounced
// colour) as it darkens. How deep, and its colour, follow the day's light (follow): worked out
// every ``every_min`` game minutes and eased from the last value to the new one over the next
// interval, so the change is never seen as a step.
export const CAR_SHADE = {
  //: x: how far a shut-in vertex's sky light is taken down; y: the share of that the sun's is;
  //: z: on (1) or off (0).
  k: { value: [0.72, 0.38, 1, 0] },
  //: The colour the shade leans to (linear): the light that reaches into it, as the sky's colour
  //: goes through the day (bluer by night).
  tint: { value: [0.9, 0.86, 0.8] },
  //: Game minutes between workings-out; the depth by day and by night; the share of the sun's.
  every_min: 5, day: 0.8, night: 0.5, sun_share: 0.38,
  state: null,
  //: What the shade should be under a sun of ``sun`` and a sky of ``sky`` (the page's light
  //: intensities), the light reaching into it the colour ``ground`` ([r, g, b]; view.mjs passes
  //: its sky light's colour; none: a little warm): { x, y, tint }.
  target(sun, sky, ground = null) {
    const day = Math.max(0, Math.min(1, (0.6 * sun) / 2 + (0.4 * sky) / 1.0));
    const g = ground && Math.max(ground[0], ground[1], ground[2]) > 0 ? ground.map((c) => c / Math.max(ground[0], ground[1], ground[2])) : [1, 0.95, 0.88];
    // (The bounce under a car is the street's colour, lit: by day a little warm, by night the
    // ground's own blue-grey; never more than a lean -- the shade is a shade, not a colour.)
    const lean = 0.35 + 0.15 * (1 - day);
    return { x: this.night + (this.day - this.night) * day, y: this.sun_share * day, tint: g.map((c) => 1 - lean + lean * c) };
  },
  //: Each frame: the game's minute now and the page's light. Returns the k in use.
  follow(minute, sun, sky, ground = null) {
    const s = this.state;
    if (!s || !(minute >= s.at) || minute - s.at > 60) {
      // (The first frame, or the clock moved on or back by more than an hour: no easing over it.)
      const t = this.target(sun, sky, ground);
      this.state = { at: minute, from: t, to: t };
    } else if (minute - s.at >= this.every_min) {
      // (From where the last easing has got to -- its end, by now -- so nothing jumps.)
      this.state = { at: minute, from: this.now(minute, s), to: this.target(sun, sky, ground) };
    }
    const now = this.now(minute, this.state);
    this.k.value[0] = now.x; this.k.value[1] = now.y;
    this.tint.value[0] = now.tint[0]; this.tint.value[1] = now.tint[1]; this.tint.value[2] = now.tint[2];
    return this.k.value;
  },
  //: The value ``minute`` along ``s``'s easing (smoothstep over one interval).
  now(minute, s = this.state) {
    const u = Math.max(0, Math.min(1, (minute - s.at) / this.every_min)), e = u * u * (3 - 2 * u);
    const mix = (a, b) => a + (b - a) * e;
    return { x: mix(s.from.x, s.to.x), y: mix(s.from.y, s.to.y), tint: s.from.tint.map((c, i) => mix(c, s.to.tint[i])) };
  },
  //: Into a material's shader (``shader`` as onBeforeCompile is given it): the shade read from
  //: ``_shade`` and laid on the light before it is added up. Before the page's own patches (its
  //: plain light rewrites the occlusion chunk this goes in front of).
  patch(shader) {
    if (shader.uniforms.kbCarShade || !shader.fragmentShader.includes("#include <aomap_fragment>")) return;
    shader.uniforms.kbCarShade = CAR_SHADE.k; shader.uniforms.kbCarShadeTint = CAR_SHADE.tint;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float _shade;\nvarying float vKbShade;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvKbShade = _shade;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vKbShade;\nuniform vec4 kbCarShade;\nuniform vec3 kbCarShadeTint;")
      .replace("#include <aomap_fragment>", [
        "{",
        "  float kbCo = clamp(vKbShade, 0.0, 1.0) * kbCarShade.x * kbCarShade.z;",
        "  vec3 kbCt = mix(vec3(1.0), kbCarShadeTint, clamp(vKbShade * 1.4, 0.0, 1.0) * kbCarShade.z);",
        "  reflectedLight.indirectDiffuse *= (1.0 - kbCo) * kbCt;",
        "  reflectedLight.indirectSpecular *= 1.0 - kbCo;",
        "  reflectedLight.directDiffuse *= (1.0 - kbCo * kbCarShade.y) * kbCt;",
        "  reflectedLight.directSpecular *= 1.0 - kbCo * kbCarShade.y;",
        "}",
        "#include <aomap_fragment>"].join("\n"));
  },
};

//: The shared materials: the paint is per instance (instance colour over white vertices).
const materialCache = new WeakMap();
//: The clear coat's roughness, as the shader takes it (docs/reflectance.mjs CAR_PAINT.gloss).
const GLOSS_PAINT = "0.3";
export function vehicleMaterials(THREE) {
  if (!materialCache.has(THREE)) {
    materialCache.set(THREE, {
      // (KB_GLOSS: a clear coat's glint of the sun over the paint, and the sky mirrored along a
      // glancing panel -- module 02, PROXY_LIGHT.patch; the figures are docs/reflectance.mjs's.)
      // (Paint, not bare metal: no metalness -- the sheen is the clear coat's, 2026-12-01.)
      paint: Object.assign(new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0, roughness: 0.45, vertexColors: true }), { defines: { STANDARD: "", KB_GLOSS: GLOSS_PAINT } }),
      glass: new THREE.MeshStandardMaterial({ color: 0x1d2a33, metalness: 0.6, roughness: 0.08, transparent: true, opacity: 0.42, depthWrite: false }),
      fixed: new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.2, roughness: 0.7, vertexColors: true }),
    });
    // A car's glass is glass (module 02 realGlass), tinted: more of it seen straight on than a window's.
    globalThis.__kerbsideRealGlass?.(materialCache.get(THREE).glass, { face: 0.35 });
  }
  return materialCache.get(THREE);
}

// ---- paint ----------------------------------------------------------------------------------------
//
// What colour each car is: by share, as new cars are bought in North America -- Axalta's 2025
// Global Automotive Color Popularity Report: white 31% (a sixth of it pearl), black 19%, blue
// 10%, red 7%; grey a distant second to white and silver fifth behind blue (taken as 21% and
// 8%: the report gives their order, not their shares), and green, beige and gold the rest.
// Each kind leans its own way (approx., after the same reports' notes by body type and the
// streets): pickups whiter, blacker and redder; sports cars red, yellow and blue; electric
// cars whiter and bluer; vans and box trucks bought by fleets, nearly all white. A car's colour
// is drawn from its kind's shares by its own number (``shade``), so it is the same every time
// and in every browser.

//: The paints (sRGB), named: the whites, the blacks and blue-blacks, four greys and two silvers
//: (a car park is mostly these), and the colours -- reds from candy to maroon, dark greens, dark
//: blues and navies, a lighter blue -- that a street has a few of.
export const PAINTS = {
  white: "#eeeeea", pearl: "#e3dfd3", black: "#141518", blueblack: "#0f1622",
  silver: "#b4b8bc", lightsilver: "#c9ccce", lightgrey: "#8e9398", grey: "#6b7076", graphite: "#3f4348", gunmetal: "#2b2f34",
  red: "#9e1b1f", candy: "#b5121b", maroon: "#5a1418", darkgreen: "#1f3a2c", green: "#2e4a37",
  blue: "#1f3d70", darkblue: "#1a2c52", navy: "#131f3b", skyblue: "#5a86b8",
  beige: "#8b7355", gold: "#c9a227", orange: "#d4661c", yellow: "#e2b51b",
};
//: The city's mix: the real order -- white first, then black, the greys and silver, then blue and
//: red (Axalta's 2025 report for North America: white 31%, black 19%, grey, blue 10%, silver, red
//: 7%) -- with the colours drawn up and the neutrals down a little, so a street reads as a street
//: with some colour in it rather than a grey one (2026-11-26: "a bit more exaggerated towards the
//: colourful cars"). Neutrals 61% here against about 80% sold.
const CITY_MIX = [
  ["white", 16], ["pearl", 4], ["black", 12], ["blueblack", 4],
  ["silver", 5], ["lightsilver", 2], ["lightgrey", 5], ["grey", 6], ["graphite", 5], ["gunmetal", 2],
  ["red", 7], ["candy", 3], ["maroon", 3], ["darkgreen", 5], ["green", 1.5],
  ["blue", 5], ["darkblue", 5], ["navy", 4], ["skyblue", 2.5], ["beige", 1.5], ["gold", 0.5], ["orange", 0.5], ["yellow", 0.5],
];
const NORTH_AMERICA = CITY_MIX;
//: Each kind's shares (percent; the kinds with a livery of their own -- taxi, patrol, bus -- are
//: not in it).
export const PAINT_MIX = {
  economy: CITY_MIX, sedan: CITY_MIX,
  compact_ev: [["white", 22], ["pearl", 5], ["black", 9], ["blueblack", 3], ["silver", 5], ["lightgrey", 6], ["grey", 7], ["graphite", 5], ["red", 6], ["candy", 3], ["darkgreen", 4], ["blue", 9], ["darkblue", 5], ["navy", 3], ["skyblue", 6], ["yellow", 1], ["orange", 1]],
  suv: [["white", 15], ["pearl", 4], ["black", 15], ["blueblack", 5], ["silver", 5], ["lightsilver", 2], ["lightgrey", 4], ["grey", 6], ["graphite", 6], ["gunmetal", 3], ["red", 5], ["maroon", 4], ["darkgreen", 7], ["green", 2], ["blue", 4], ["darkblue", 5], ["navy", 5], ["beige", 2], ["gold", 1]],
  pickup: [["white", 22], ["pearl", 2], ["black", 15], ["blueblack", 3], ["silver", 7], ["lightgrey", 4], ["grey", 6], ["graphite", 5], ["gunmetal", 3], ["red", 9], ["candy", 2], ["maroon", 3], ["darkgreen", 6], ["blue", 4], ["darkblue", 4], ["navy", 3], ["beige", 2]],
  sports: [["white", 11], ["pearl", 3], ["black", 12], ["blueblack", 3], ["silver", 5], ["grey", 5], ["graphite", 5], ["red", 17], ["candy", 6], ["blue", 8], ["darkblue", 4], ["skyblue", 4], ["darkgreen", 4], ["yellow", 7], ["orange", 6]],
  delivery_van: [["white", 82], ["silver", 6], ["lightgrey", 4], ["black", 3], ["blue", 2], ["darkblue", 2], ["red", 1]],
  box_truck: [["white", 70], ["red", 6], ["blue", 6], ["darkblue", 3], ["silver", 5], ["black", 4], ["darkgreen", 3], ["yellow", 2], ["orange", 1]],
};
//: Bicycle frames: brighter than cars (approx., the makers' ranges).
export const BIKE_PAINT_MIX = [["black", 26], ["white", 10], ["grey", 10], ["graphite", 6], ["red", 12], ["blue", 12], ["skyblue", 4], ["green", 7], ["orange", 7], ["yellow", 4], ["silver", 2]];
//: The paint for a car of ``model`` whose number is ``shade`` (0 to 1): a name in PAINTS, by its
//: kind's shares (``mix`` to give others). Its own digits, not the ones that chose its body
//: (bodyOf's are shade x 104729.31), so the two are not tied.
export function paintNameOf(model, shade, mix = null) {
  const list = mix || PAINT_MIX[model] || NORTH_AMERICA;
  const total = list.reduce((a, [, w]) => a + w, 0);
  const u = ((shade ?? 0.5) * 7919.37) % 1;
  let acc = 0;
  for (const [name, w] of list) { acc += w / total; if (u < acc) return name; }
  return list[list.length - 1][0];
}
export const paintOf = (model, shade, mix = null) => PAINTS[paintNameOf(model, shade, mix)];

//: The bus in Muni's livery, painted where the pack's mask says paint: silver with red striping
//: (SFMTA: "silver with red striping", on every bus and train since 1995's revision of the grey
//: and red scheme) -- a deep red band along the sides below the windows, rising over the front
//: under the windscreen, a red pinstripe under the roof, the rest silver. In the model's frame
//: (front -z, 12.2 m long, the floor 0.33 m up).
//: The body a patrol car is drawn with (bodyOf) and its paint: San Francisco's black-and-white
//: (SFPD's patrol scheme since the 1950s: the doors and the roof white, the hood, the boot and the
//: wings black), with the department's gold star on each front door. In the model's frame (front
//: -z, the Sonata's 4.86 m, its floor at 0).
export const PATROL_BODY = "sonata";
export const PATROL_LIVERY = {
  key: "sfpd-black-white-1",
  colour: "#ffffff",
  glsl: [
    "vec3 liveryAt(vec3 p, vec3 paint) {",
    "  vec3 black = vec3(0.018, 0.019, 0.022);",
    "  vec3 white = vec3(0.86, 0.87, 0.88);",
    "  vec3 gold = vec3(0.62, 0.46, 0.12);",
    "  float doors = (1.0 - step(1.12, abs(p.z + 0.12))) * step(0.3, p.y) * (1.0 - step(0.98, p.y));",
    "  float roof = step(1.2, p.y);",
    "  vec3 c = mix(black, white, max(doors, roof));",
    "  float star = (1.0 - step(0.16, length(vec2(p.z + 0.62, p.y - 0.66)))) * doors;",
    "  return mix(c, gold, star);",
    "}",
  ].join("\n"),
};
//: A taxi's paint (TAXI_LIVERY, on the Sonata): a San Francisco cab company's yellow all over,
//: a black band of checks along the doors at the waist, and the company's number in black on the
//: front doors; the roof sign is TAXI_SIGN. In the model's frame (front -z, the Sonata's 4.86 m).
export const TAXI_LIVERY = {
  key: "sf-cab-yellow-1",
  colour: "#f2c018",
  glsl: [
    "vec3 liveryAt(vec3 p, vec3 paint) {",
    "  vec3 yellow = vec3(0.86, 0.6, 0.05);",
    "  vec3 black = vec3(0.02, 0.02, 0.022);",
    "  float doors = (1.0 - step(1.15, abs(p.z + 0.1))) * step(0.62, p.y) * (1.0 - step(0.74, p.y));",
    "  float check = step(0.5, fract(floor(p.z / 0.06) * 0.5 + floor((p.y - 0.62) / 0.06) * 0.5));",
    "  float digits = (1.0 - step(0.22, abs(p.z + 0.62))) * step(0.42, p.y) * (1.0 - step(0.54, p.y)) * step(0.5, fract(p.z / 0.045));",
    "  return mix(yellow, black, max(doors * check, digits));",
    "}",
  ].join("\n"),
};
//: The taxi's roof sign: a lit box across the roof (w, h, d in metres), its middle ``z`` m along
//: the car (the roof's middle on the Sonata), its face reading TAXI to the front and the back.
export const TAXI_SIGN = { w: 0.62, h: 0.2, d: 0.2, z: 0.25, text: "TAXI" };
//: An ambulance's paint (AMBULANCE_LIVERY, on the type III body): white, a red stripe the length
//: of it at the waist and a thinner one along the box's top, and a red cross-and-star panel on
//: each side of the box. In the model's frame (front -z, 6.9 m long, the box from about z -0.7 back).
export const AMBULANCE_LIVERY = {
  key: "sf-ambulance-1",
  colour: "#ffffff",
  glsl: [
    "vec3 liveryAt(vec3 p, vec3 paint) {",
    "  vec3 white = vec3(0.88, 0.89, 0.9);",
    "  vec3 red = vec3(0.6, 0.02, 0.03);",
    "  float waist = step(0.86, p.y) * (1.0 - step(1.06, p.y));",
    "  float box = step(-0.7, p.z);",
    "  float top = box * step(2.42, p.y) * (1.0 - step(2.5, p.y));",
    "  vec2 q = vec2(p.z - 1.55, p.y - 1.72);",
    "  float star = box * step(0.3, abs(p.x)) * (1.0 - step(0.2, max(min(abs(q.x), abs(q.y)), 0.0))) * (1.0 - step(0.38, max(abs(q.x), abs(q.y))));",
    "  return mix(white, red, max(max(waist, top), star));",
    "}",
  ].join("\n"),
};
export const BUS_LIVERY = {
  key: "muni-silver-red-1",
  colour: "#b4b8bc",
  glsl: [
    "vec3 liveryAt(vec3 p, vec3 paint) {",
    "  vec3 silver = vec3(0.46, 0.48, 0.51);",
    "  vec3 red = vec3(0.50, 0.012, 0.022);",
    "  float front = 1.0 - smoothstep(-5.95, -5.55, p.z);",
    "  float band = step(0.5, p.y) * (1.0 - step(1.02 + front * 0.36, p.y));",
    "  float pin = step(2.82, p.y) * (1.0 - step(2.9, p.y));",
    "  return mix(silver, red, max(band, pin));",
    "}",
  ].join("\n"),
};
//: The livery a kind is painted in by place on its body (null: one colour, its paint).
//: The imported ambulance (e450) measured from its model, in its own frame (``ahead`` m from its
//: middle toward its nose, ``side`` m to its right, ``y`` m up): the box's back face and its two
//: barn doors (hinged at ``half_w`` each side, ``door_h`` tall from ``sill``), and its warning
//: lamps -- the light bar on the cab roof and the box's four top corners -- for crash-scene.mjs.
export const AMBULANCE_LAYOUT = {
  back: { face: 3.15, half_w: 0.736, sill: 0.62, door_h: 1.7 },
  lamps: [
    { ahead: 1.18, side: -0.42, y: 2.02, colour: "red" }, { ahead: 1.18, side: 0.42, y: 2.02, colour: "white" },
    { ahead: 0.92, side: -1.13, y: 2.45, colour: "red" }, { ahead: 0.92, side: 1.13, y: 2.45, colour: "red" },
    { ahead: -2.99, side: -1.13, y: 2.45, colour: "red" }, { ahead: -2.99, side: 1.13, y: 2.45, colour: "red" },
  ],
};
export const LIVERY_FOR = { bus: BUS_LIVERY, patrol: PATROL_LIVERY, taxi: TAXI_LIVERY, ambulance: AMBULANCE_LIVERY };
export const liveryOf = (kind) => LIVERY_FOR[kind] || null;

//: The bus's destination sign, over its windscreen: where it stands on the fleet's bus (its frame:
//: front -z; the front's profile measured from bus-npc.glb, upright from 2.6 m up at z -5.70 to
//: -5.75) and how big -- a New Flyer's head sign is about 1.7 m by 0.27. ``coded_z``: on the
//: code-built bus, a box, just off its nose.
export const BUS_SIGN = { y: 2.78, z: -5.79, w: 1.72, h: 0.27, coded_z: 0.03 };
//: The sign's face for ``sign`` ({ route, name, to }) on a 2D canvas context ``g`` of ``w`` x ``h``
//: pixels, as Muni's amber LED signs show it: the route number large at the left, and the line's
//: name above where it is going ("22 | Fillmore / to Bay Street"), each made small enough to fit.
export function drawBusSign(g, sign, w, h) {
  const amber = "#ffb31a", pad = Math.round(h * 0.1);
  g.fillStyle = "#0b0b0c"; g.fillRect(0, 0, w, h);
  g.fillStyle = amber; g.textBaseline = "middle";
  const fit = (text, weight, size, room) => {
    let px = size;
    g.font = `${weight} ${px}px "Arial Narrow", Arial, sans-serif`;
    while (px > 8 && g.measureText(text).width > room) { px -= 2; g.font = `${weight} ${px}px "Arial Narrow", Arial, sans-serif`; }
    return px;
  };
  const number = String(sign.route || "");
  g.textAlign = "left";
  fit(number, 700, Math.round(h * 0.86), w * 0.24);
  const numberW = Math.min(w * 0.24, g.measureText(number).width);
  g.fillText(number, pad, h / 2);
  const x = pad * 3 + numberW, room = w - x - pad;
  fit(sign.name || "", 400, Math.round(h * 0.34), room);
  g.fillText(sign.name || "", x, h * 0.28);
  const to = sign.to ? `to ${sign.to}` : "";
  fit(to, 700, Math.round(h * 0.46), room);
  g.fillText(to, x, h * 0.7);
  return { number, name: sign.name || "", to };
}

// ---- the imported fleet (scripts/build_city_fleet.mjs) ------------------------------------------
//
// Each file is a few meshes, already turned to face -z, centred and on the ground: ``body`` (a
// colour per vertex from each part's own material, and ``_paint`` 1 on the paintable bodywork),
// an atlas per photographic texture -- ``paint-atlas`` carrying the paint mask in its alpha --,
// and ``glass``. Each becomes one instanced part; the paint takes the car's colour, nothing else.

//: Turn round every triangle of an indexed ``geometry`` that faces against its vertices' normals
//: (the shading says out, the winding says in), so front-face drawing shows it. Returns how many
//: were turned. Geometry without normals or an index is left alone.
export function rewindToNormals(geometry) {
  const P = geometry.attributes.position, N = geometry.attributes.normal, I = geometry.index;
  if (!P || !N || !I) return 0;
  const src = I.array, idx = new (src.constructor)(src.length);
  idx.set(src);
  let turned = 0;
  for (let t = 0; t + 2 < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    const ux = P.getX(b) - P.getX(a), uy = P.getY(b) - P.getY(a), uz = P.getZ(b) - P.getZ(a);
    const vx = P.getX(c) - P.getX(a), vy = P.getY(c) - P.getY(a), vz = P.getZ(c) - P.getZ(a);
    const gx = uy * vz - uz * vy, gy = uz * vx - ux * vz, gz = ux * vy - uy * vx;
    const sx = N.getX(a) + N.getX(b) + N.getX(c), sy = N.getY(a) + N.getY(b) + N.getY(c), sz = N.getZ(a) + N.getZ(b) + N.getZ(c);
    if (gx * sx + gy * sy + gz * sz < 0) { idx[t + 1] = c; idx[t + 2] = b; turned += 1; }
  }
  if (turned) geometry.setIndex(new geometry.index.constructor(idx, 1));
  return turned;
}
//: A coarse level's bodywork turned to face out (``fleetParts`` with ``outward``): the mid files
//: are simplified to about 1,600 triangles, and the simplification left their windings and their
//: normals at odds patch by patch -- a car 150 m off drawn in light and dark facets, like crumpled
//: foil (the Sonata's, 2026-11-30). A mid level has no inside, so out is away from the car's
//: middle: each triangle is wound to face away from it (the outward direction of the car's own
//: ellipsoid at the triangle), and a vertex whose normal points against the faces round it takes
//: theirs. Returns { turned, renormalled }.
export function orientOutward(geometry) {
  const P = geometry.attributes.position, N = geometry.attributes.normal, I = geometry.index;
  if (!P || !I) return { turned: 0, renormalled: 0 };
  geometry.computeBoundingBox();
  const bb = geometry.boundingBox, c = [(bb.min.x + bb.max.x) / 2, (bb.min.y + bb.max.y) / 2, (bb.min.z + bb.max.z) / 2];
  const h = [Math.max(0.05, (bb.max.x - bb.min.x) / 2), Math.max(0.05, (bb.max.y - bb.min.y) / 2), Math.max(0.05, (bb.max.z - bb.min.z) / 2)];
  const src = I.array, idx = new (src.constructor)(src.length);
  idx.set(src);
  const acc = new Float32Array(P.count * 3);
  let turned = 0, renormalled = 0;
  for (let t = 0; t + 2 < idx.length; t += 3) {
    let a = idx[t], b = idx[t + 1], cc = idx[t + 2];
    const ux = P.getX(b) - P.getX(a), uy = P.getY(b) - P.getY(a), uz = P.getZ(b) - P.getZ(a);
    const vx = P.getX(cc) - P.getX(a), vy = P.getY(cc) - P.getY(a), vz = P.getZ(cc) - P.getZ(a);
    let gx = uy * vz - uz * vy, gy = uz * vx - ux * vz, gz = ux * vy - uy * vx;
    const mx = (P.getX(a) + P.getX(b) + P.getX(cc)) / 3 - c[0], my = (P.getY(a) + P.getY(b) + P.getY(cc)) / 3 - c[1], mz = (P.getZ(a) + P.getZ(b) + P.getZ(cc)) / 3 - c[2];
    const ox = mx / (h[0] * h[0]), oy = my / (h[1] * h[1]), oz = mz / (h[2] * h[2]);
    if (gx * ox + gy * oy + gz * oz < 0) { idx[t + 1] = cc; idx[t + 2] = b; gx = -gx; gy = -gy; gz = -gz; turned += 1; }
    for (const v of [a, b, cc]) { acc[v * 3] += gx; acc[v * 3 + 1] += gy; acc[v * 3 + 2] += gz; }
  }
  if (turned) geometry.setIndex(new geometry.index.constructor(idx, 1));
  if (N) {
    for (let v = 0; v < P.count; v += 1) {
      const ax = acc[v * 3], ay = acc[v * 3 + 1], az = acc[v * 3 + 2], l = Math.hypot(ax, ay, az);
      if (!l) continue;
      const nx = N.getX(v), ny = N.getY(v), nz = N.getZ(v), nl = Math.hypot(nx, ny, nz) || 1;
      if ((nx * ax + ny * ay + nz * az) / (nl * l) < 0.2) { N.setXYZ(v, ax / l, ay / l, az / l); renormalled += 1; }
    }
    if (renormalled) N.needsUpdate = true;
  }
  return { turned, renormalled };
}
//: Where a driver sits, read from the model's own windscreen: the driver's head is this far
//: behind the windscreen's top edge (where the roof starts) and this far under it. The traffic's
//: driver figure has its head's centre ``head_centre_m`` over its hips. The windscreen is the glass
//: across the middle of the front half (``middle`` of the width) over ``glass_min_h`` of the height:
//: lamps are lower. Its top edge is the most forward of the highest glass there: a cab's back
//: window is as high but behind it, and a lamp's glass (some models' lamps are glass) is low.
export const SEAT = { behind_top_m: 0.42, under_top_m: 0.27, head_centre_m: 0.66, side: 0.23, glass_min_h: 0.45, middle: 0.3 };
//: A model with no glass of its own (its windows painted on): the seat by its kind, as a share of
//: its length forward of the middle and its hips over the ground.
export const SEAT_BY_KIND = { box_truck: { ahead_l: 0.36, up_h: 0.46 }, suv: { ahead_l: 0.02, up_h: 0.3 }, default: { ahead_l: 0.04, up_h: 0.3 } };
//: The driver's seat in a fleet model (``parts`` from fleetParts, ``dims`` [w, h, l]): ``side``
//: (to the left), ``ahead`` (forward of the middle) and ``up`` (the hips over the ground), as
//: view.mjs's driverSeat. A fixed share of the length had sat a box truck's driver in its cargo
//: box and a van's in its windscreen.
export function seatFromGlass(parts, dims, kind = null) {
  const [w, h, l] = dims;
  let top = -Infinity;
  const pts = [];
  for (const p of parts || []) {
    if (!p.glass) continue;
    const pos = p.geometry.attributes.position;
    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (Math.abs(x) < w * SEAT.middle && z < 0 && y > h * SEAT.glass_min_h) pts.push(y, z);
    }
  }
  for (let i = 0; i < pts.length; i += 2) if (pts[i] > top) top = pts[i];
  if (pts.length < 6) {
    const k = SEAT_BY_KIND[kind] || SEAT_BY_KIND.default;
    return { side: w * SEAT.side, ahead: l * k.ahead_l, up: h * k.up_h, guessed: true };
  }
  let z = Infinity;
  for (let i = 0; i < pts.length; i += 2) if (pts[i] > top - 0.06 && pts[i + 1] < z) z = pts[i + 1];
  return { side: w * SEAT.side, ahead: -(z + SEAT.behind_top_m), up: Math.max(0.3, top - SEAT.under_top_m - SEAT.head_centre_m) };
}
//: The parts of a loaded fleet model: [{ name, geometry, tint, glass, map }] (``tint``: takes the
//: car's colour). The geometry is in the model's frame (each node's transform applied: the
//: build's quantisation leaves a scale and an offset on every node).
//: ``outward``: a coarse level with no inside, its bodywork turned to face out (orientOutward).
export function fleetParts(THREE, gltf, { outward = false } = {}) {
  const scene = gltf.scene, out = [];
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    if (!o.isMesh) return;
    // Quantised positions and normals (integers, KHR_mesh_quantization) as floats first: moved
    // in place, they would be clamped to the integers' range.
    const geometry = new THREE.BufferGeometry();
    for (const [key, a] of Object.entries(o.geometry.attributes)) {
      if (key !== "position" && key !== "normal") { geometry.setAttribute(key, a); continue; }
      const f = new Float32Array(a.count * 3);
      for (let i = 0; i < a.count; i += 1) { f[i * 3] = a.getX(i); f[i * 3 + 1] = a.getY(i); f[i * 3 + 2] = a.getZ(i); }
      geometry.setAttribute(key, new THREE.BufferAttribute(f, 3));
    }
    geometry.setIndex(o.geometry.index?.clone() || null);
    geometry.applyMatrix4(o.matrixWorld);
    // A baked mirror or a simplified face can leave its winding opposite every vertex normal.
    // Repair only that unambiguous case; keep the source geometry and its index untouched.
    const pos = geometry.attributes.position, normal = geometry.attributes.normal, index = geometry.index;
    if (index && normal) {
      const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), face = new THREE.Vector3(), n = new THREE.Vector3();
      for (let i = 0; i < index.count; i += 3) {
        const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
        a.fromBufferAttribute(pos, ids[0]); b.fromBufferAttribute(pos, ids[1]); c.fromBufferAttribute(pos, ids[2]);
        face.crossVectors(b.sub(a), c.sub(a)).normalize();
        if (ids.every((id) => face.dot(n.fromBufferAttribute(normal, id)) < -0.5)) {
          index.setX(i + 1, ids[2]); index.setX(i + 2, ids[1]);
        }
      }
    }
    geometry.computeBoundingSphere(); geometry.computeBoundingBox();
    const name = o.material?.name || o.name, glass = name === "glass" || Boolean(o.material?.transparent);
    // Glass is drawn from both sides; the rest from the front only, so a triangle wound
    // against its own normals is a hole seen from outside (a triangle, or two meeting at a point:
    // an hourglass). The pack's LOD1s and the Porsche's simplification left hundreds.
    if (!glass) geometry.userData.rewound = outward ? orientOutward(geometry).turned : rewindToNormals(geometry);
    geometry.computeBoundingSphere(); geometry.computeBoundingBox();
    out.push({ name, node: o.name, geometry, glass, map: o.material?.map || null, colour: o.material?.color?.clone() || null, opacity: o.material?.opacity ?? 1,
      tint: name === "body" ? Boolean(geometry.attributes._paint) : name === "paint-atlas" });
  });
  // Tyres are black rubber (rubberTyres): a model whose download had no picture for them came
  // with every tyre white.
  let tyre = out.find((p) => p.name === "tyre");
  const trim = out.find((p) => p.name === "trim"), paint = tyre ? [tyre] : trim ? [trim] : [];
  // A car that came with wheels and no tyres round them is given tyres (fittedTyres). (Not the far
  // level: its wheels are part of its one shell, rubber already -- scripts/car_lod.mjs shellLevel --
  // and a fitted set is four times the triangles of the whole car.)
  if (!tyre && trim && !outward) {
    const bare = wheelDiscs(trim.geometry.attributes.position.array).filter((d) => tyreCover(trim.geometry.attributes.position.array, d) < TYRE_RUBBER.cover_least);
    const made = bare.length ? fittedTyres(THREE, bare) : null;
    if (made) { tyre = { name: "tyre", node: "tyre", geometry: made, glass: false, map: null, colour: null, opacity: 1, tint: false }; out.push(tyre); paint.push(tyre); }
  }
  for (const part of paint) {
    const col = part.geometry.attributes.color, pos = part.geometry.attributes.position;
    if (!col || !pos) continue;
    // (As fractions: the files keep their colours as whole numbers, 0 to 255 or 65,535.)
    const size = col.itemSize, plain = new Float32Array(col.count * size), get = ["getX", "getY", "getZ", "getW"];
    for (let i = 0; i < col.count; i += 1) for (let c = 0; c < size; c += 1) plain[i * size + c] = col[get[c]](i);
    const fixed = rubberTyres(pos.array, plain, size, { whole: part === tyre });
    if (fixed) { part.geometry.setAttribute("color", new THREE.BufferAttribute(fixed, size)); part.geometry.userData.rubber = true; }
  }
  return out;
}
//: Tyres in black rubber. A bought-in car's parts carry one colour a vertex, baked from the
//: download's materials (scripts/build_city_cars.mjs), and three of the downloads (the Civic, the
//: GLK, the ambulance) had no picture for their tyres: they were baked white, a white ring at
//: every wheel with its tread and sidewall lost in the glare (the owner, 2026-11-29). Here every
//: vertex of a tyre takes rubber's colour by where it is on its wheel -- the tread darkest, the
//: sidewall a shade lighter, a lighter band where a tyre's lettering stands -- so the tread
//: blocks and the sidewall's shape show in the light as rubber's do.
//: ``positions``: x, y, z a vertex (front -z, wheels on the ground, metres); ``colours``: its
//: colours (``size`` a vertex, linear, as fractions). ``whole``: the part is the tyres alone (every
//: vertex is rubber). Else the tyres are found in the part (a car whose tyres are in its trim: the
//: Sonata's came in the colours of the wrong picture, blue and orange; a far copy's are merged
//: in): each wheel from where the part touches the ground (wheelDiscs), its rubber the ring from
//: its rim (TYRE_RUBBER.rim_share of its radius) out to its tread; and any untouched-white vertex
//: at a wheel's height. Returns the new colours, or null where there is nothing to do.
export const TYRE_RUBBER = { tread: 0.012, shoulder: 0.016, wall: 0.021, band: 0.03, white: 0.97, wheel_top_m: 0.85, axle_gap_m: 0.6,
  rim_share: 0.68, ground_m: 0.1, side_share: 0.5, arch_gap_m: 0.045, radius_m: [0.24, 0.6], lowest_m: 0.2, cover_bins: 24, cover_least: 0.7 };
//: The wheels of a part that stands on the ground: [{ cy, cz, radius, x0, x1 }]. Of what lies
//: within ``ground_m`` of its lowest point, each clump along the car and each side of it is the
//: foot of a wheel: a chord of its circle, which gives its radius and its middle.
export function wheelDiscs(positions) {
  const R = TYRE_RUBBER, n = Math.floor(positions.length / 3);
  let floor = Infinity;
  for (let i = 0; i < n; i += 1) floor = Math.min(floor, positions[i * 3 + 1]);
  if (!(floor < R.lowest_m)) return [];
  // (At the car's sides: what hangs lowest under its middle -- an exhaust, a floor pan -- is no wheel.)
  let half = 0;
  for (let i = 0; i < n; i += 1) half = Math.max(half, Math.abs(positions[i * 3]));
  const low = [];
  for (let i = 0; i < n; i += 1) if (positions[i * 3 + 1] < floor + R.ground_m && Math.abs(positions[i * 3]) > half * R.side_share) low.push(i);
  low.sort((a, b) => positions[a * 3 + 2] - positions[b * 3 + 2]);
  const axles = low.length ? [[low[0]]] : [];
  for (let k = 1; k < low.length; k += 1) { if (positions[low[k] * 3 + 2] - positions[low[k - 1] * 3 + 2] > R.axle_gap_m) axles.push([]); axles[axles.length - 1].push(low[k]); }
  const out = [];
  for (const axle of axles) for (const side of [-1, 1]) {
    const list = axle.filter((i) => Math.sign(positions[i * 3]) === side);
    if (list.length < 5) continue;
    let z0 = Infinity, z1 = -Infinity, x0 = Infinity, x1 = -Infinity, top = -Infinity;
    for (const i of list) { const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); top = Math.max(top, y); }
    const c = (z1 - z0) / 2, h = top - floor, cz = (z0 + z1) / 2;
    if (!(c > 0.05) || x1 - x0 > 0.5) continue;
    // Its height, read up the wheel's own middle: the part's vertices there from the ground up
    // to the first clear gap (the space under the wheel arch) are the wheel, top to bottom.
    const column = [];
    for (let i = 0; i < n; i += 1) { const x = positions[i * 3], z = positions[i * 3 + 2]; if (x >= x0 - 0.05 && x <= x1 + 0.05 && Math.abs(z - cz) < 0.07) column.push(positions[i * 3 + 1]); }
    column.sort((p, q) => p - q);
    let crown = null;
    for (let k = 1; k < column.length; k += 1) if (column[k - 1] - floor >= 2 * R.radius_m[0] && column[k] - column[k - 1] > R.arch_gap_m) { crown = column[k - 1]; break; }
    if (crown === null && column.length && column[column.length - 1] - floor <= 2 * R.radius_m[1]) crown = column[column.length - 1];
    // (Else from its foot alone: a chord of its circle.)
    const radius = crown !== null && crown - floor >= 2 * R.radius_m[0] && crown - floor <= 2 * R.radius_m[1] ? (crown - floor) / 2 : h > 0.03 ? (c * c + h * h) / (2 * h) : 0;
    if (radius < R.radius_m[0] || radius > R.radius_m[1]) continue;
    out.push({ cy: floor + radius, cz, radius, x0: x0 - 0.05, x1: x1 + 0.05 });
  }
  return out;
}
//: How much of the way round a wheel there is tyre: the share of TYRE_RUBBER.cover_bins slices
//: of its circle with a vertex out where the tread is.
export function tyreCover(positions, disc) {
  const R = TYRE_RUBBER, seen = new Uint8Array(R.cover_bins), n = Math.floor(positions.length / 3);
  for (let i = 0; i < n; i += 1) {
    const x = positions[i * 3], y = positions[i * 3 + 1] - disc.cy, z = positions[i * 3 + 2] - disc.cz;
    if (x < disc.x0 || x > disc.x1) continue;
    const r = Math.hypot(y, z) / disc.radius;
    if (r < 0.86 || r > 1.06) continue;
    seen[Math.min(R.cover_bins - 1, Math.floor((Math.atan2(y, z) + Math.PI) / (2 * Math.PI) * R.cover_bins))] = 1;
  }
  return seen.reduce((a, b) => a + b, 0) / R.cover_bins;
}
//: Tyres for wheels that came without them (one download's wheels were its alloys and little
//: else: the Sonata stood on its rims, 2026-11-29). For each wheel (wheelDiscs) a tyre is made:
//: from its rim's edge out to the ground it stands on, as wide as the wheel, its shoulders
//: rounded, grooves round its tread. One geometry of them all (white: rubberTyres paints it).
export function fittedTyres(THREE, discs, { sides = 32, grooves = 4 } = {}) {
  const position = [], normal = [], colour = [], index = [];
  for (const w of discs) {
    const hw = Math.min(0.15, Math.max(0.09, (w.x1 - w.x0 - 0.1) / 2 + 0.02)), xm = (w.x0 + w.x1) / 2, rout = w.radius, rin = rout * TYRE_RUBBER.rim_share * 0.97, wall = rout - rin;
    // The tyre's section, from one bead round the tread to the other: [across, radius].
    const section = [[-hw * 0.82, rin], [-hw, rin + wall * 0.35], [-hw, rin + wall * 0.72], [-hw * 0.9, rout - wall * 0.1], [-hw * 0.74, rout]];
    for (let g = 0; g < grooves; g += 1) { const a = -hw * 0.74 + (hw * 1.48) * (g + 0.5) / grooves, gw = hw * 0.07; section.push([a - gw, rout], [a - gw * 0.5, rout - 0.008], [a + gw * 0.5, rout - 0.008], [a + gw, rout]); }
    section.push([hw * 0.74, rout], [hw * 0.9, rout - wall * 0.1], [hw, rin + wall * 0.72], [hw, rin + wall * 0.35], [hw * 0.82, rin]);
    const base = position.length / 3, m = section.length;
    for (let k = 0; k <= sides; k += 1) {
      const a = (k / sides) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      for (let j = 0; j < m; j += 1) {
        const [ax, r] = section[j], p = section[Math.max(0, j - 1)], q = section[Math.min(m - 1, j + 1)];
        // (The section's own normal: across by radius, turned round the axle.)
        let nx = -(q[1] - p[1]), nr = q[0] - p[0]; const nl = Math.hypot(nx, nr) || 1; nx /= nl; nr /= nl;
        position.push(xm + ax, w.cy + sa * r, w.cz + ca * r); normal.push(nx, sa * nr, ca * nr); colour.push(1, 1, 1);
      }
    }
    for (let k = 0; k < sides; k += 1) for (let j = 0; j + 1 < m; j += 1) { const a = base + k * m + j, b = a + m; index.push(a, b, a + 1, a + 1, b, b + 1); }
  }
  if (!position.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(Float32Array.from(position), 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(Float32Array.from(normal), 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(Float32Array.from(colour), 3));
  geometry.setIndex(new THREE.BufferAttribute(Uint32Array.from(index), 1));
  geometry.userData.fitted = discs.length;
  rewindToNormals(geometry);
  geometry.computeBoundingSphere(); geometry.computeBoundingBox();
  return geometry;
}
export function rubberTyres(positions, colours, size = 3, { whole = true } = {}) {
  const n = Math.floor(positions.length / 3), R = TYRE_RUBBER;
  const out = Float32Array.from(colours);
  const paint = (i, r) => { const c = r > 0.93 ? R.tread : r > 0.8 ? R.shoulder : r > R.rim_share ? R.band : R.wall; out[i * size] = c; out[i * size + 1] = c; out[i * size + 2] = c * 1.04; };
  let done = 0;
  const loose = [];
  if (whole) {
    // (Already rubber: a model baked dark is left as it was made.)
    let sum = 0;
    for (let i = 0; i < n; i += 1) { sum += colours[i * size] + colours[i * size + 1] + colours[i * size + 2]; loose.push(i); }
    if (!n || sum / (3 * n) < 0.2) return null;
  } else {
    const discs = wheelDiscs(positions);
    for (let i = 0; i < n; i += 1) {
      const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
      const disc = discs.find((d) => x >= d.x0 && x <= d.x1 && Math.hypot(y - d.cy, z - d.cz) <= d.radius * 1.08);
      const r = disc ? Math.hypot(y - disc.cy, z - disc.cz) / disc.radius : 0;
      if (disc && r >= R.rim_share) { paint(i, r); done += 1; continue; }
      if (!disc && y <= R.wheel_top_m && colours[i * size] >= R.white && colours[i * size + 1] >= R.white && colours[i * size + 2] >= R.white) loose.push(i);
    }
  }
  if (loose.length) {
    // By the wheel each is on: the vertices along the car, in clumps a gap apart.
    loose.sort((a, b) => positions[a * 3 + 2] - positions[b * 3 + 2]);
    const groups = [[loose[0]]];
    for (let k = 1; k < loose.length; k += 1) { if (positions[loose[k] * 3 + 2] - positions[loose[k - 1] * 3 + 2] > R.axle_gap_m) groups.push([]); groups[groups.length - 1].push(loose[k]); }
    for (const group of groups) {
      let y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const i of group) { const y = positions[i * 3 + 1], z = positions[i * 3 + 2]; y0 = Math.min(y0, y); y1 = Math.max(y1, y); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
      const cy = (y0 + y1) / 2, cz = (z0 + z1) / 2, radius = Math.max(y1 - y0, z1 - z0) / 2 || 1;
      for (const i of group) { paint(i, Math.hypot(positions[i * 3 + 1] - cy, positions[i * 3 + 2] - cz) / radius); done += 1; }
    }
  }
  return done ? out : null;
}
//: Night lamps fitted to this tier's body, rather than floating at its bounding-box nose.
//: Computed once per model; a lamp with no body behind it is omitted.
export function vehicleLampAnchors(THREE, geometries, [w, h, l]) {
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const meshes = geometries.map((geometry) => new THREE.Mesh(geometry, material));
  const ray = new THREE.Raycaster(), out = [];
  for (const end of [-1, 1]) for (const side of [-1, 1]) {
    ray.set(new THREE.Vector3(side * w * 0.32, Math.min(1.1, h * 0.48), end * (l / 2 + 1)), new THREE.Vector3(0, 0, -end));
    const hit = ray.intersectObjects(meshes, false)[0];
    if (!hit) continue;
    const normal = hit.face.normal.clone();
    if (normal.dot(ray.ray.direction) > 0) normal.negate();
    const position = hit.point.clone().addScaledVector(normal, 0.005);
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), normal).normalize();
    const up = new THREE.Vector3().crossVectors(normal, right);
    const rotation = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, normal));
    out.push({ head: end < 0, matrix: new THREE.Matrix4().compose(position, rotation, new THREE.Vector3(1, 1, 1)) });
  }
  material.dispose();
  return out;
}

//: A fleet part's material. ``standard``: the lit, shinier one (your own car, near the camera);
//: else Lambert, as the rest of the traffic is. The paint: on ``body`` the instance colour where
//: ``_paint`` is 1; on ``paint-atlas`` the texture's own shading (its brightness) in the instance
//: colour where its alpha says paint -- the pack's recipe, Lerp(atlas, colour x luminance, mask).
//: (The mask is stored from 8/255 up -- WebP keeps no colour under a clear pixel -- and taken off
//: here: scripts/build_city_fleet.mjs ALPHA_FLOOR.) ``livery`` ({ glsl, key }: a GLSL ``vec3 liveryAt(vec3 p, vec3 paint)`` of the place on the
//: body) paints by place instead of in one colour: the bus's.
export function fleetMaterial(THREE, part, { standard = false, livery = null } = {}) {
  if (part.glass) {
    return new THREE.MeshStandardMaterial({ color: part.colour || 0x1d2a33, metalness: 0.6, roughness: 0.08, transparent: true, opacity: Math.min(0.55, part.opacity), depthWrite: false, side: THREE.DoubleSide });
  }
  // Drawn from both sides, as the glass is (2026-11-30). rewindToNormals turns a triangle round
  // only where all three of its normals disagree with it, and the npc and mid levels'
  // simplification left hundreds that it cannot judge: culled, each was a hole -- a pillar
  // missing, a dark slash across a door (the inside seen through it), a see-through line along
  // a sill. Measured on the car sheet (car-inspect): up to 67,000 pixels of a car's silhouette
  // open at its mid level, none once both sides are drawn. A back face is lit by its own facing
  // (the material flips its normal), so a turned-round triangle shades as its neighbours do.
  const opts = { color: 0xffffff, map: part.map || null, vertexColors: Boolean(part.geometry.attributes.color), side: THREE.DoubleSide };
  // Painted parts as paint is -- a coloured base under a clear coat, not metal: with a third of a
  // metal's sheen every white van and truck read as bare, unpainted steel (the owner, 2026-12-01)
  // -- and the sky's reflection in them held down: at full strength it washed the bus's red to
  // pink and its silver to white on the one you ride (seen at noon, 2026-11-13).
  const painted = part.name === "body" || part.tint;
  const m = standard ? new THREE.MeshStandardMaterial({ ...opts, metalness: painted ? 0 : 0.1, roughness: painted ? 0.5 : 0.65, envMapIntensity: painted ? 0.35 : 1 }) : new THREE.MeshLambertMaterial(opts);
  // A clear coat over the paint (KB_GLOSS, as vehicleMaterials): the traffic's plain paint had no
  // highlight at all, and a car in the sun was as matt as the wall behind it.
  if (painted) m.defines = { ...(m.defines || {}), KB_GLOSS: GLOSS_PAINT };
  // Every other part glints as its catalogue material does (docs/object-catalogue.json, by the
  // mesh's surface: carSurface): the sun's one lobe at the material's own roughness and mirrored
  // share (module 02's PROXY_LIGHT.patch, KB_PLAIN; the figures arrive by docs/reflectance.mjs).
  // The standard material is given it by the page's plain light; the traffic's Lambert one asks
  // for it here (its program has no roughness of its own: the lobe's stand-in when none is told).
  else if (!standard) m.defines = { ...(m.defines || {}), KB_PLAIN: "", roughnessFactor: "0.7" };
  // The car's shade on itself, where its file has it (CAR_SHADE).
  const shaded = Boolean(part.geometry.attributes._shade);
  if (!part.tint) {
    if (shaded) {
      const page = THREE.Material.prototype.onBeforeCompile, pageKey = THREE.Material.prototype.customProgramCacheKey;
      m.onBeforeCompile = function (shader, renderer) { CAR_SHADE.patch(shader); page.call(this, shader, renderer); };
      m.customProgramCacheKey = function () { return `${pageKey.call(this)}|car-shade-1`; };
    }
    return m;
  }
  const atlas = part.name === "paint-atlas";
  const plain = "vec3 liveryAt(vec3 p, vec3 paint) { return paint; }";
  m.onBeforeCompile = (shader) => { if (shaded) CAR_SHADE.patch(shader); globalThis.__kerbsideProxyLight?.patch?.(shader);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", ["#include <common>", atlas ? "" : "attribute float _paint;", "varying vec3 vPaint;", "varying float vPaintW;", "varying vec3 vBodyPos;"].join("\n"))
      .replace("#include <color_vertex>", ["#include <color_vertex>", "vPaint = vec3(1.0);", "#ifdef USE_INSTANCING_COLOR", "vPaint = instanceColor.xyz;", "#endif", "vBodyPos = position;",
        ...(atlas ? ["vPaintW = 1.0;", "#if defined(USE_COLOR) || defined(USE_INSTANCING_COLOR)", "vColor = vec3(1.0);", "#endif"] : ["vPaintW = _paint;", "#if defined(USE_COLOR) && defined(USE_INSTANCING_COLOR)", "vColor.xyz = color.xyz;", "#endif"])].join("\n"));
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", ["#include <common>", "varying vec3 vPaint;", "varying float vPaintW;", "varying vec3 vBodyPos;", livery ? livery.glsl : plain].join("\n"))
      .replace(atlas ? "#include <map_fragment>" : "#include <color_fragment>", atlas
        ? ["#include <map_fragment>", "{", `  const float PAINT_ALPHA_FLOOR = ${(8 / 255).toFixed(5)};`,
          "  float w = clamp((sampledDiffuseColor.a - PAINT_ALPHA_FLOOR) / (1.0 - PAINT_ALPHA_FLOOR), 0.0, 1.0);",
          "  float lum = dot(sampledDiffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));",
          // (The atlas's own shading: its shadows kept, its baked highlights -- a photograph's glare,
          // fixed to the panel whichever way the sun is -- pressed down to the paint's own colour.)
          "  float shade = lum / 0.72;",
          "  shade = shade < 1.0 ? max(shade, 0.3) : 1.0 + (shade - 1.0) * 0.15;",
          "  vec3 tinted = liveryAt(vBodyPos, vPaint) * min(shade, 1.04);",
          "  diffuseColor.rgb = mix(sampledDiffuseColor.rgb, tinted, w);",
          "  diffuseColor.a = 1.0;", "}"].join("\n")
        : ["#include <color_fragment>", "diffuseColor.rgb = mix(diffuseColor.rgb, liveryAt(vBodyPos, vPaint) * 0.92, vPaintW);"].join("\n"));
  };
  m.customProgramCacheKey = () => `fleet-paint-v5-${atlas ? "atlas" : "body"}-${livery?.key || "plain"}-${standard ? "std" : "lam"}${shaded ? "-shade1" : ""}`;
  return m;
}

// ---- the bicycle (the Voltage MTB's LOD3, docs/city/models/fleet/bike-npc.glb) --------------------
//
// Six parts, each about its own pivot (the pack's assembly pivots, turned to the fleet's frame:
// front -z, right +x, the wheels on y = 0): the frame (fork, bars and saddle with it), the two
// wheels about their axles, the crank about the bottom bracket, and the two pedals, carried round
// by the crank and kept level. Its rider sits on the saddle, hands on the grips, feet on the
// pedals: hips, knees and feet worked out from where the pedals are (riderPose).

//: The bicycle's measurements, in its frame (fleet.json "bike", from the build).
export const BIKE = {
  file: "city/models/fleet/bike-npc.glb",
  parts: ["frame", "crank", "pedal_left", "pedal_right", "wheel_front", "wheel_rear"],
  pivots: { front_axle: [0.0003, 0.347, -0.595], rear_axle: [0.0003, 0.347, 0.595], crankset: [0.0003, 0.327, 0.18],
    left_pedal: [-0.1397, 0.327, 0.345], right_pedal: [0.1403, 0.327, 0.02] },
  saddle: [0.0001, 0.8797, 0.1777],
  grips: [[-0.3726, 1.0165, -0.2365], [0.3735, 1.0158, -0.2363]],
  wheel_radius: 0.347,
  //: Turns of the wheel to one of the crank: a middling gear (a 32-tooth ring on a 12-tooth sprocket
  //: is 2.7; town riding sits a little lower).
  gear: 2.4,
};
//: How far round (radians) the wheels and the crank have turned over ``odo`` metres ridden. A
//: rotation about +x by a negative angle sends the top of a wheel forward (-z).
export const wheelTurn = (odo) => -odo / BIKE.wheel_radius;
export const crankTurn = (odo) => -odo / BIKE.wheel_radius / BIKE.gear;
//: Where a pedal's pivot is with the crank turned ``crank`` from the pack's rest (the left arm back,
//: the right forward).
export function pedalAt(side, crank) {
  const [cx, cy, cz] = BIKE.pivots.crankset, rest = side === "left" ? BIKE.pivots.left_pedal : BIKE.pivots.right_pedal;
  const dy = rest[1] - cy, dz = rest[2] - cz, c = Math.cos(crank), s = Math.sin(crank);
  return [rest[0], cy + dy * c - dz * s, cz + dy * s + dz * c];
}
//: The rider's frame of proportions: a person 1.75 m tall (view.mjs's figure) -- hips (where the
//: legs hang from) 0.84 up, shoulders 1.34 up and 0.26 out, the hips 0.1 out; thigh and shin
//: 0.43 each (a leg 0.82 to the ankle, the foot under it); an arm 0.6.
export const RIDER = { hip_y: 0.84, hip_x: 0.1, shoulder_y: 1.34, shoulder_x: 0.26, thigh: 0.43, shin: 0.43, arm: 0.6, sole: 0.03, reach: 0.86 };
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len3 = (a) => Math.hypot(a[0], a[1], a[2]);
const leanCache = new Map();
//: The rider of scale ``s`` (height / 1.75) and ``build`` on the bicycle with its crank at
//: ``crank``, in the bicycle's frame: ``root`` (where the figure's feet-origin stands, before the
//: lean), ``lean`` (radians forward from upright, about the hips), and the joints -- hips, knees
//: and feet (on the pedals), shoulders and hands (on the grips). The lean is the one that brings
//: the shoulders ``reach`` of an arm's length from the grips (the elbows a little bent).
export function riderPose(s = 1, crank = 0, build = 1) {
  const R = RIDER;
  const hipC = [0, BIKE.saddle[1] + 0.07 * s, BIKE.saddle[2] + 0.02];
  const root = [0, hipC[1] - R.hip_y * s, hipC[2]];
  const key = `${s.toFixed(3)}:${build.toFixed(3)}`;
  let lean = leanCache.get(key);
  if (lean === undefined) {
    let best = Infinity;
    for (let a = 0.05; a <= 1.4; a += 0.01) {
      const sh = [R.shoulder_x * s * build, hipC[1] + (R.shoulder_y - R.hip_y) * s * Math.cos(a), hipC[2] - (R.shoulder_y - R.hip_y) * s * Math.sin(a)];
      const miss = Math.abs(len3(sub3(BIKE.grips[1], sh)) - R.arm * s * R.reach);
      if (miss < best) { best = miss; lean = a; }
    }
    leanCache.set(key, lean);
  }
  const up = (R.shoulder_y - R.hip_y) * s;
  const shoulders = [-1, 1].map((x) => [x * R.shoulder_x * s * build, hipC[1] + up * Math.cos(lean), hipC[2] - up * Math.sin(lean)]);
  const hands = [BIKE.grips[0], BIKE.grips[1]];
  const hips = [-1, 1].map((x) => [x * R.hip_x * s * build, hipC[1], hipC[2]]);
  const feet = ["left", "right"].map((side) => { const p = pedalAt(side, crank); return [p[0], p[1] + R.sole, p[2]]; });
  // Each knee: two bones from the hip to the foot, bent forward and up (a rider's knee points
  // over the bars, never back).
  const knees = hips.map((h, i) => {
    const f = feet[i], v = sub3(f, h), d0 = len3(v), a = R.thigh * s, b = R.shin * s;
    const d = Math.min(d0, (a + b) * 0.999), u = v.map((x) => x / d0);
    const along = (a * a + d * d - b * b) / (2 * d), out = Math.sqrt(Math.max(0, a * a - along * along));
    // The way the knee goes: forward-and-up, less its part along the leg.
    const want = [0, 0.35, -1], dot = want[0] * u[0] + want[1] * u[1] + want[2] * u[2];
    const perp = [want[0] - dot * u[0], want[1] - dot * u[1], want[2] - dot * u[2]], pl = len3(perp) || 1;
    return [h[0] + u[0] * along + perp[0] / pl * out, h[1] + u[1] * along + perp[1] / pl * out, h[2] + u[2] * along + perp[2] / pl * out];
  });
  return { root, lean, hipC, hips, knees, feet, shoulders, hands };
}
//: The bicycle's parts of a loaded bike-npc.glb: { name: { geometry, tint } } (``tint``: the frame,
//: where the pack's masks say paint), by node -- the six share one material. Each part is already
//: about its pivot.
export function bikeParts(THREE, gltf) {
  const out = {};
  for (const part of fleetParts(THREE, gltf)) out[part.node] = { ...part, name: part.node, tint: Boolean(part.geometry.attributes._paint) };
  return out;
}
