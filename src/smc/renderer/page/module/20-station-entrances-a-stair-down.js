// ---- station entrances: a stair down, and a wall at the bottom ------------------------------
//
// Every station entrance the agencies publish (GTFS entrances: BART's, which Muni Metro shares
// under Market Street) is a stairwell cut into the pavement beside the kerb: a stair of real
// treads and risers down a concrete well, a railing round the three sides you cannot enter by,
// and at the bottom a short landing and a black wall. The walker can go down; there is no
// station to go into.
//
// The pavement over the well is drawn as solid ground like any other, so the well is shown
// through it: the opening is marked in the stencil, the depth in it cleared, the well drawn
// there, and the depth of the pavement's surface put back, so nothing drawn afterwards covers
// the hole and nothing in front of it is lost.
const STATION_STAIR = { width: 2.6, rise: 0.17, tread: 0.29, steps: 24, landing: 1.6, kerbGap: 1.4, wall: 0.2 };
const stationMaterials = {
  concrete: new THREE.MeshStandardMaterial({ color: 0xb8b4ab, roughness: 0.92 }),
  tread: new THREE.MeshStandardMaterial({ color: 0x8f8a80, roughness: 0.85 }),
  nosing: new THREE.MeshStandardMaterial({ color: 0xd9b23a, roughness: 0.6 }),
  rail: new THREE.MeshStandardMaterial({ color: 0xb9bec2, roughness: 0.3, metalness: 0.8 }),
  dark: new THREE.MeshBasicMaterial({ color: 0x000000 }),
};
const STATION_ORDER = { mark: -0.97, clear: -0.96, well: -0.95, seal: -0.94 };
function portalMaterialFor(stage) {
  const m = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
  m.stencilWrite = true;
  m.stencilRef = 1;
  if (stage === "mark") {
    m.depthWrite = false;
    m.stencilFunc = THREE.AlwaysStencilFunc;
    m.stencilZPass = THREE.ReplaceStencilOp;
  } else {
    m.depthTest = true;
    m.depthFunc = THREE.AlwaysDepth;
    m.depthWrite = true;
    m.stencilFunc = THREE.EqualStencilFunc;
    m.stencilZPass = THREE.KeepStencilOp;
    if (stage === "clear") {
      // As far as depth goes: the well behind the opening is drawn whatever the pavement wrote.
      m.onBeforeCompile = (shader) => { globalThis.__kerbsideProxyLight?.patch?.(shader);
        shader.fragmentShader = shader.fragmentShader.replace(/}\s*$/, "  gl_FragDepth = 1.0;\n}");
      };
      m.customProgramCacheKey = () => "station-clear";
    }
  }
  return m;
}
// (var: the walls are asked for by wallSegmentsNear, which can run before this line has.)
var stationWalls = [];
function stationWallsNear(x, z) {
  return stationWalls.filter(([ax, az, bx, bz]) => Math.min(Math.hypot(ax - x, az - z), Math.hypot(bx - x, bz - z)) < 20);
}
function addStationEntrances(entrances) {
  const S = STATION_STAIR;
  const run = S.steps * S.tread, depth = S.steps * S.rise, length = run + S.landing;
  const portals = { mark: portalMaterialFor("mark"), clear: portalMaterialFor("clear"), seal: portalMaterialFor("seal") };
  const wellMaterials = new Map();
  const forWell = (m) => {
    if (!wellMaterials.has(m)) {
      const c = m.clone();
      c.stencilWrite = true; c.stencilRef = 1; c.stencilFunc = THREE.EqualStencilFunc;
      wellMaterials.set(m, c);
    }
    return wellMaterials.get(m);
  };
  let built = 0;
  const seen = [];
  for (const entrance of entrances || []) {
    let [x, y] = xy(entrance.lon, entrance.lat);
    let z = -y;
    // One stair to an entrance point; the feed gives some entrances twice.
    if (seen.some(([sx, sz]) => Math.hypot(sx - x, sz - z) < 6)) continue;
    const kerb = nearestKerbAt(x, z, 30);
    if (!kerb) continue;
    const nx = kerb.nx, nz = kerb.nz, ux = nz, uz = -nx;
    // The well's centre line runs along the pavement, a little in from the kerb; it goes down
    // whichever way along the kerb, and from wherever along it near the entrance, keeps all of
    // it on the pavement.
    let dir = 0, cx0 = 0, cz0 = 0;
    search: for (const gap of [S.kerbGap, 0.9, 2.2]) {
      const off = gap + S.width / 2;
      for (const shift of [0, -3, 3, -6, 6]) {
        for (const sign of [1, -1]) {
          const bx = kerb.x + nx * off + ux * shift, bz = kerb.z + nz * off + uz * shift;
          let clear = true;
          for (let t = 0; t <= length && clear; t += 1) {
            for (const w of [-S.width / 2 - 0.1, 0, S.width / 2 + 0.1]) {
              const px = bx + ux * sign * t + nx * w, pz = bz + uz * sign * t + nz * w;
              if (buildingAt(px, pz) || insideCarriageway(px, pz, 0.05)) { clear = false; break; }
            }
          }
          if (clear) { dir = sign; cx0 = bx; cz0 = bz; break search; }
        }
      }
    }
    if (!dir) { transitStats.entrancesSkipped = (transitStats.entrancesSkipped || 0) + 1; continue; }
    seen.push([x, z]);
    const ax = ux * dir, az = uz * dir;                 // down the stair
    const top = pavementTopAt(cx0, cz0);
    const ground = (top === undefined ? ROAD_TOP_M + KERB_FALLBACK : top) + groundLiftAt(cx0, cz0);
    const group = new THREE.Group();
    group.position.set(cx0, ground, cz0);
    group.rotation.y = Math.atan2(ax, az);              // local +z: down the stair; local x: across
    group.userData = { surface: "furniture:station_entrance", source: `gtfs:${entrance.agency}`, name: entrance.name };
    const box = (w, h, d, px, py, pz, material, order = STATION_ORDER.well) => {
      const mesh = new THREE.Mesh(unitBox, forWell(material));
      mesh.scale.set(w, h, d);
      mesh.position.set(px, py, pz);
      mesh.renderOrder = order;
      group.add(mesh);
      return mesh;
    };
    // The treads, each a block from the one above's level down to its own.
    for (let i = 0; i < S.steps; i += 1) {
      const level = -(i + 1) * S.rise;
      box(S.width, S.rise, S.tread, 0, level + S.rise / 2 - S.rise, (i + 0.5) * S.tread, stationMaterials.tread);
      box(S.width, 0.02, 0.05, 0, level + 0.005, i * S.tread + 0.03, stationMaterials.nosing);
    }
    box(S.width, 0.2, S.landing, 0, -depth - 0.1, run + S.landing / 2, stationMaterials.tread);
    // The well's walls and its end: concrete down the sides, black across the bottom.
    for (const side of [-1, 1]) box(S.wall, depth + 2.6, length, side * (S.width / 2 + S.wall / 2), -(depth + 2.6) / 2 + 0.02, length / 2, stationMaterials.concrete);
    box(S.width, depth + 2.6, S.wall, 0, -(depth + 2.6) / 2 + 0.02, length + S.wall / 2, stationMaterials.dark);
    // The ceiling over the lower part: the pavement's underside, seen from the stair.
    box(S.width, 0.15, length - 2.4, 0, -0.1, 2.4 + (length - 2.4) / 2, stationMaterials.concrete);
    // The opening: marked, cleared, and sealed again at the pavement's surface.
    for (const stage of ["mark", "clear", "seal"]) {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(S.width + 2 * S.wall, length + S.wall).rotateX(-Math.PI / 2), portals[stage]);
      mesh.position.set(0, 0.03, (length + S.wall) / 2);
      mesh.renderOrder = STATION_ORDER[stage];
      group.add(mesh);
    }
    // The railing round the three closed sides, on the pavement.
    const rail = (w, d, px, pz) => {
      const top = new THREE.Mesh(unitBox, stationMaterials.rail);
      top.scale.set(w, 0.05, d); top.position.set(px, 1.05, pz);
      const mid = new THREE.Mesh(unitBox, stationMaterials.rail);
      mid.scale.set(w, 0.03, d); mid.position.set(px, 0.55, pz);
      group.add(top, mid);
    };
    rail(0.05, length, -S.width / 2 - S.wall / 2, length / 2);
    rail(0.05, length, S.width / 2 + S.wall / 2, length / 2);
    rail(S.width + S.wall, 0.05, 0, length + S.wall / 2);
    for (const [px, pz] of [[-1, 0], [1, 0], [-1, 1], [1, 1], [-1, 0.5], [1, 0.5]]) {
      const post = new THREE.Mesh(unitBox, stationMaterials.rail);
      post.scale.set(0.06, 1.08, 0.06);
      post.position.set(px * (S.width / 2 + S.wall / 2), 0.54, pz * length);
      group.add(post);
    }
    groups.furniture.add(group);
    // Walking: the stair's surface, and walls along its sides and across its foot.
    const across = [az, -ax];                            // local +x in the page's frame
    const P = (lx, lz) => [cx0 + across[0] * lx + ax * lz, cz0 + across[1] * lx + az * lz];
    const surface = (wx, wz) => {
      const dx = wx - cx0, dz = wz - cz0;
      const lz = dx * ax + dz * az, lx = dx * across[0] + dz * across[1];
      if (Math.abs(lx) > S.width / 2 || lz < 0 || lz > length) return null;
      if (lz >= run) return ground - depth;
      return ground - Math.min(S.steps, Math.floor(lz / S.tread) + 1) * S.rise;
    };
    surface.priority = 2;
    surface.stairs = true;
    standingSurfaces.add(surface);
    const hw = S.width / 2;
    for (const [a, b] of [[P(-hw, 0), P(-hw, length)], [P(hw, 0), P(hw, length)], [P(-hw, length), P(hw, length)]])
      stationWalls.push([a[0], a[1], b[0], b[1]]);
    built += 1;
    (transitStats.entranceAt = transitStats.entranceAt || []).push([+(midLon + cx0 / metersPerLon).toFixed(6), +(midLat - cz0 / metersPerLat).toFixed(6), entrance.name]);
  }
  transitStats.entrances = built;
  return built;
}

// ---- the signs, saying what they say ----
//
// SFMTA's sign inventory carries the legend of every sign: "SPEED LIMIT 25", "NPRK 2AM-6AM
// TUE THUR STCL", "2 HR PRK 8AM-6PM MON-FRI EXC "G" PERMITS". The plates were blank white
// rectangles and the stop signs plain red octagons. Each legend is now drawn once into a
// shared atlas -- the plate in the colours the city uses for that class of sign, the words
// wrapped onto it -- and every sign is a quad that reads its own tile. A stop sign is a red
// octagon with STOP on it, a warning is a yellow diamond, a street name a green blade; the
// shape is in the tile's alpha, so one material draws them all.
//
// The plate stands in front of its post, not through it: the post is behind the sign, which is
// where a post is, and from the road you see the face and not a pole down the middle of it.
// Several legends at one point are one post with the plates stacked down it.
const PLATE_TILE_PX = 192;
const PLATE_ATLAS_PX = 2048;
const PLATE_PER_ROW = Math.floor(PLATE_ATLAS_PX / PLATE_TILE_PX);
const PLATE_PER_ATLAS = PLATE_PER_ROW * PLATE_PER_ROW;
//: The post's radius plus the bracket: how far the plate stands in front of the post's axis.
const PLATE_STANDOFF_M = 0.05;
//: Plates on one post are this far apart, and the topmost sits at the panel height.
const PLATE_GAP_M = 0.06;
//: Points closer than this are one post. The inventory digitises each plate as its own point,
//: and two plates on one pole come back a metre or so apart; at 0.35 m they stood on two
//: poles side by side, each refusing the other's plate. At 1.2 m a corner still stood three and
//: four poles in a few metres (the owner, 2026-12-05: "like 4 different sign poles at one
//: corner"): the inventory scatters one pole's plates by up to 3 m, and in the Marina 327 posts
//: had two or more others within 6 m. At 3 m, 70 do, and a corner's stop, its parking plates and
//: its street-name blades share the pole they share in the street -- never across a roadway.
const PLATE_SAME_POST_M = 3.0;

const plateAtlases = [];
const PLATE_SLOTS = new Map();

function newPlateAtlas() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = PLATE_ATLAS_PX;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, PLATE_ATLAS_PX, PLATE_ATLAS_PX);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const atlas = { canvas, ctx, texture, used: 0, index: plateAtlases.length, sink: newSink() };
  plateAtlases.push(atlas);
  return atlas;
}

//: What each class of sign looks like: plate colour, lettering colour, shape, and the plate's
//: real size in metres. The colours are the MUTCD's and the city's: red-on-white for parking
//: prohibitions and street cleaning, green-on-white for time-limited parking, white-on-green
//: street blades, black-on-yellow diamonds for warnings, the red octagon.
const PLATE_STYLES = {
  stop:        { bg: "#b52127", fg: "#ffffff", shape: "octagon", w: 0.76, h: 0.76, border: "#ffffff" },
  all_way:     { bg: "#b52127", fg: "#ffffff", shape: "plate", w: 0.46, h: 0.15, border: "#ffffff" },
  yield:       { bg: "#ffffff", fg: "#b52127", shape: "triangle", w: 0.76, h: 0.66, border: "#b52127" },
  warning:     { bg: "#f2c027", fg: "#111111", shape: "diamond", w: 0.76, h: 0.76, border: "#111111" },
  school:      { bg: "#e4ea4d", fg: "#111111", shape: "pentagon", w: 0.76, h: 0.83, border: "#111111" },
  speed_limit: { bg: "#ffffff", fg: "#111111", shape: "plate", w: 0.61, h: 0.76, border: "#111111" },
  no_parking:  { bg: "#ffffff", fg: "#b52127", shape: "plate", w: 0.30, h: 0.46, border: "#b52127" },
  parking:     { bg: "#ffffff", fg: "#1e7a3e", shape: "plate", w: 0.30, h: 0.46, border: "#1e7a3e" },
  street_name: { bg: "#1e7a3e", fg: "#ffffff", shape: "plate", w: 0.90, h: 0.23, border: "#ffffff" },
  one_way:     { bg: "#111111", fg: "#ffffff", shape: "plate", w: 0.90, h: 0.30, border: "#ffffff" },
  guide:       { bg: "#1e7a3e", fg: "#ffffff", shape: "plate", w: 0.60, h: 0.45, border: "#ffffff" },
  bike:        { bg: "#ffffff", fg: "#111111", shape: "plate", w: 0.45, h: 0.60, border: "#111111" },
  regulatory:  { bg: "#ffffff", fg: "#111111", shape: "plate", w: 0.45, h: 0.60, border: "#111111" },
  // MUTCD R5-1: a red disc with a white bar on a white square.
  do_not_enter: { bg: "#ffffff", fg: "#ffffff", shape: "do_not_enter", w: 0.76, h: 0.76, border: "#111111" },
  // MUTCD R3-1/R3-2/R3-4 (and R10-11 with ON RED): the turn arrow under a red circle and slash.
  no_turn:     { bg: "#ffffff", fg: "#111111", shape: "plate", w: 0.61, h: 0.76, border: "#111111", symbol: "no_turn" },
  accessible_parking: { bg: "#ffffff", fg: "#1f4fa3", shape: "plate", w: 0.30, h: 0.46, border: "#1f4fa3" },
  // The Muni stop flag. The inventory lists the flag itself as a sign ("MUNI LOCAL (FLAG)
  // BLUE", "MUNI LANDOR FLAG - TYPE 6"), and its words were set on a green guide plate. It is
  // the stop's flag: white, a blue band (the inventory's colour for local service) with MUNI.
  muni_flag:   { bg: "#ffffff", fg: "#111111", shape: "plate", w: 0.46, h: 0.56, border: "#1f5fae", symbol: "muni" },
  // MUNI W12-1: two arrows down and out, on the nose of an island traffic passes either side of.
  keep_either: { bg: "#f2c027", fg: "#111111", shape: "diamond", w: 0.76, h: 0.76, border: "#111111", symbol: "double_arrow" },
  // MUTCD OM-3: the yellow-and-black striped marker on a post at the end of an island or a
  // kerb -- stripes, no words (its record's name had been printed on a yellow plate).
  object_marker: { bg: "#f2c027", fg: "#111111", shape: "plate", w: 0.30, h: 0.91, border: "#111111", symbol: "stripes" },
  // The tsunami routes, the city's blue parking "P": white on blue (the inventory's own note).
  blue_guide:  { bg: "#1f4fa3", fg: "#ffffff", shape: "plate", w: 0.61, h: 0.61, border: "#ffffff" },
};
//: The inventory's names for the Muni stop flag itself.
const MUNI_FLAG_LABEL = /^MUNI (LOCAL \(FLAG\)|LANDOR FLAG|SOLAR LANDOR SIGN|\([A-Z]\) )/;
//: The stop flags drawn, inventory and transit both: one flag to a stop (addTransitStops, and the
//: living city's own stop poles, which stand aside where one is already up).
const drawnStopFlags = [];

function plateStyleFor(sign) {
  const category = String((sign.tags || {}).SIGN_CATEGORY || "").toUpperCase();
  const klass = String((sign.tags || {}).SIGN_CLASS || "").toUpperCase();
  const label = String(sign.label || "").toUpperCase();
  if (sign.sign_kind === "stop" || label === "STOP") return "stop";
  if (MUNI_FLAG_LABEL.test(label)) return "muni_flag";
  if (/^DOUBLE ARROW-LEFT & RIGHT|^\(45 LA-DN\/45 RA-DN\)/.test(label)) return "keep_either";
  if (sign.sign_kind === "all_way" || category === "ALL WAY") return "all_way";
  if (sign.sign_kind === "yield" || label.startsWith("YIELD")) return "yield";
  if (category === "STREET NAME") return "street_name";
  if (category.startsWith("ONE WAY")) return "one_way";
  if (category.startsWith("SPEED LIMIT")) return "speed_limit";
  if (category.startsWith("SCHOOL")) return "school";
  if (klass === "WARNING" || category.startsWith("PEDESTRIAN")) {
    return "warning";
  }
  if (category === "STREET CLEANING" || category.startsWith("TOW") || category.startsWith("PARKING:NPRK")
      || category.startsWith("PARKING:NO DBL") || label.startsWith("NPRK") || label.startsWith("TANP")) {
    return "no_parking";
  }
  if (/^OBJECT MARKER/.test(label)) return "object_marker";
  if (/TSUNAMI/.test(label) || /^"P" \(WHITE-BLUE\)/.test(label)) return "blue_guide";
  if (/SPEED (BUMP|HUMP)/.test(label)) return "warning";
  if (label.startsWith("DO NOT ENTER")) return "do_not_enter";
  if (/\bNO (RIGHT|LEFT|U) TURN\b/.test(label)) return "no_turn";
  if (label.includes("(H/C SYM)")) return "accessible_parking";
  if (label.startsWith("TANS")) return "no_parking";
  if (category.startsWith("PARKING")) return "parking";
  if (klass === "GUIDE" && !category.startsWith("BIKE")) return "guide";
  if (category.startsWith("BIKE")) return "bike";
  return "regulatory";
}

//: Assets in the sign inventory that are not signs at all, and what they are instead -- or
//: records of signs that are not standing (``"none"``): a sign the shop lists as obsolete or
//: provisional, and the temporary tow-away plates (TANSAT, put up for a move or a film shoot and
//: taken down after) that the inventory keeps for good. Drawn, they were the "signs I have never
//: seen" (the owner, 2026-12-05).
function plateAssetKind(sign) {
  const category = String((sign.tags || {}).SIGN_CATEGORY || "").toUpperCase();
  const label = String(sign.label || "").toUpperCase();
  if (category === "BIKE RACK" || label === "BIKE RACK") return "bike_rack";
  if (category.startsWith("DELINEATOR") || label.includes("DELINEATOR")) return "delineator";
  if (label.includes("LANTERN")) return "lantern";
  // (A literal, not a module constant: module 15 asks this before this piece has run.)
  const notStanding = /\bOBSOLETE\b|^PROVISIONAL$|\bTANSAT\b|\(TANSAT\)/;
  if (notStanding.test(label) || notStanding.test(category)) return "none";
  return "sign";
}
//: Whether a sign record is drawn at all (islands read the posts too: module 15).
function signRecordStands(sign) { return plateAssetKind(sign) !== "none"; }

//: The inventory's arrow codes inside brackets: "(RA)" right, "(LA)" left, "(VA)" ahead, "(45 LA-DN)"
//: down to the left, and runs of them ("(RA-RA-VA)").
const PLATE_ARROWS = { RA: "→", LA: "←", VA: "↑", "45 LA-DN": "↙", "45 RA-DN": "↘", "45 LA-UP": "↖", "45 RA-UP": "↗", "LA-DN": "↙", "RA-DN": "↘", DA: "↓" };
function plateArrows(inner) {
  const code = inner.trim().replace(/\s+/g, " ");
  if (PLATE_ARROWS[code]) return PLATE_ARROWS[code];
  const parts = code.split("-").map((p) => p.trim());
  if (parts.length > 1 && parts.every((p) => p === "RA" || p === "LA" || p === "VA")) return parts.map((p) => PLATE_ARROWS[p]).join("");
  return null;
}
function plateLegend(label) {
  // The inventory's shorthand, read out: "NPRK 2AM-6AM TUE THUR STCL" is NO PARKING 2AM-6AM
  // TUE THUR STREET CLEANING, "(RA)" is a right arrow, "(SYM)" marks a symbol the legend does
  // not spell out and says nothing on the plate. Its notes to the sign shop -- the colours
  // ("(WHITE ON BLUE)"), "ETC", a size -- are not on the plate either.
  return String(label || "")
    .toUpperCase()
    .replace(/[¿?]+$/g, "").replace(/\bETC\.?$/g, "")
    .replace(/\((?:BLACK|WHITE|BLUE|GREEN|RED|YELLOW|BROWN)(?:[ -]ON[ -]|[ -])(?:BLACK|WHITE|BLUE|GREEN|RED|YELLOW|BROWN)\)|\b(?:BLACK|WHITE) ON (?:BLUE|GREEN|BLACK|WHITE)\b/g, "")
    .replace(/^"([A-Z])"/, "$1")
    .replace(/\(([0-9A-Z -]+)\)/g, (whole, inner) => plateArrows(inner) ?? whole)
    .replace(/\bRA\b(?=\s|$)/g, "→").replace(/\bLA\b(?=\s|$)/g, "←").replace(/\bVA\b(?=\s|$)/g, "↑")
    .replace(/\(H\/C SYM\)/g, "♿").replace(/\(SYM\)/g, "").replace(/\s+\/\s*/g, " / ")
    .replace(/\bNPRK\b/g, "NO PARKING").replace(/\bTANP\b/g, "TOW-AWAY NO PARKING")
    .replace(/\bTANS\b/g, "TOW-AWAY NO STOPPING")
    .replace(/\bTANSAT\b/g, "TOW-AWAY NO STOPPING ANY TIME").replace(/\bSTCL\b/g, "STREET CLEANING")
    .replace(/\bPRK\b/g, "PARKING").replace(/\bEXC\b/g, "EXCEPT").replace(/\bPLO\b/g, "PASSENGER LOADING ONLY")
    .replace(/\bTA\b/g, "TOW-AWAY").replace(/\bDBL\b/g, "DOUBLE").replace(/\bPRK\b/g, "PARKING")
    .replace(/\bPASSGRS\b/g, "PASSENGERS").replace(/\bSEAT CAP\b/g, "SEATING").replace(/\bRPTD\b/g, "REPORTED")
    .replace(/^TREE TOP 6FT /, "").replace(/^WARNING-/, "WARNING ").replace(/\s*-\s*IT SHALL\b/, " - IT SHALL")
    .replace(/\bARROW\s+(?=[→←↑↙↘↖↗↓])/g, "").replace(/^([→←↑])\s+TSUNAMI$/, "TSUNAMI EVACUATION ROUTE $1")
    .replace(/\s{2,}/g, " ").replace(/^[\s/]+|[\s/]+$/g, "").trim();
}

function wrapLegend(ctx, text, maxWidth, maxLines) {
  const words = text.split(/\s+|(?<=\/)/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const word of words) {
    const trial = line ? `${line} ${word}` : word;
    if (ctx.measureText(trial).width <= maxWidth || !line) line = trial;
    else { lines.push(line); line = word; }
    if (lines.length >= maxLines) break;
  }
  if (line && lines.length < maxLines) lines.push(line);
  return lines;
}

function plateSilhouetteSlot(style) {
  // The back of a plate: the same outline in plain aluminium grey, one tile per style. The
  // face's own tile would show its legend through the grey, mirrored.
  return plateSlot({ label: "", sign_kind: null, tags: {} }, style, true);
}

function plateSlot(sign, forcedStyle = null, silhouette = false) {
  const style = forcedStyle || plateStyleFor(sign);
  const text = silhouette ? "" : plateLegend(sign.label);
  const key = silhouette ? `back|${style}` : `${style}|${text}${sign.routes?.length ? `|${sign.routes.join(" ")}` : ""}`;
  const cached = PLATE_SLOTS.get(key);
  if (cached) return cached;
  let atlas = plateAtlases[plateAtlases.length - 1];
  if (!atlas || atlas.used >= PLATE_PER_ATLAS) atlas = newPlateAtlas();
  const spec = PLATE_STYLES[style];
  const col = atlas.used % PLATE_PER_ROW;
  const row = Math.floor(atlas.used / PLATE_PER_ROW);
  atlas.used += 1;
  const ox = col * PLATE_TILE_PX;
  const oy = row * PLATE_TILE_PX;
  const ctx = atlas.ctx;
  // The plate drawn at its own aspect inside the square tile; what the tile leaves over is
  // transparent, which is what gives an octagon its corners and a blade its width.
  const scale = Math.min((PLATE_TILE_PX - 6) / spec.w, (PLATE_TILE_PX - 6) / spec.h);
  const pw = spec.w * scale;
  const ph = spec.h * scale;
  const px = ox + (PLATE_TILE_PX - pw) / 2;
  const py = oy + (PLATE_TILE_PX - ph) / 2;
  ctx.save();
  ctx.beginPath();
  if (spec.shape === "octagon") {
    const r = pw / 2;
    for (let i = 0; i < 8; i += 1) {
      const a = Math.PI / 8 + i * Math.PI / 4;
      const x = px + r + Math.cos(a) * r;
      const y = py + r + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
  } else if (spec.shape === "diamond") {
    ctx.moveTo(px + pw / 2, py); ctx.lineTo(px + pw, py + ph / 2);
    ctx.lineTo(px + pw / 2, py + ph); ctx.lineTo(px, py + ph / 2);
  } else if (spec.shape === "triangle") {
    ctx.moveTo(px, py); ctx.lineTo(px + pw, py); ctx.lineTo(px + pw / 2, py + ph);
  } else if (spec.shape === "do_not_enter") {
    ctx.rect(px, py, pw, ph);
  } else if (spec.shape === "pentagon") {
    ctx.moveTo(px + pw / 2, py); ctx.lineTo(px + pw, py + ph * 0.38);
    ctx.lineTo(px + pw * 0.82, py + ph); ctx.lineTo(px + pw * 0.18, py + ph);
    ctx.lineTo(px, py + ph * 0.38);
  } else {
    ctx.rect(px, py, pw, ph);
  }
  ctx.closePath();
  ctx.fillStyle = silhouette ? "#8a9093" : spec.bg;
  ctx.fill();
  ctx.lineWidth = Math.max(2, pw * 0.035);
  ctx.strokeStyle = silhouette ? "#6f7477" : spec.border;
  ctx.stroke();
  ctx.clip();
  let words = text;
  let textTop = py, textH = ph;
  if (!silhouette && spec.shape === "do_not_enter") {
    // The red disc, the white bar, DO NOT above it and ENTER below.
    const r = pw * 0.42;
    ctx.fillStyle = "#b52127";
    ctx.beginPath(); ctx.arc(px + pw / 2, py + ph / 2, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(px + pw / 2 - r * 0.78, py + ph / 2 - r * 0.15, r * 1.56, r * 0.3);
    ctx.font = `bold ${Math.round(r * 0.28)}px Helvetica, Arial, sans-serif`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("DO NOT", px + pw / 2, py + ph / 2 - r * 0.45);
    ctx.fillText("ENTER", px + pw / 2, py + ph / 2 + r * 0.45);
    words = "";
  } else if (!silhouette && spec.symbol === "muni") {
    // The band across the top with MUNI in it, and what the stop is under it.
    ctx.fillStyle = spec.border;
    ctx.fillRect(px, py, pw, ph * 0.36);
    ctx.fillStyle = "#ffffff";
    ctx.font = `bold ${Math.round(ph * 0.2)}px Helvetica, Arial, sans-serif`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("MUNI", px + pw / 2, py + ph * 0.185);
    const label = String(sign.label || "").toUpperCase();
    const line = label.match(/\(([A-Z])\) ([A-Z]+)/) || label.match(/\(FLAG\) ([A-Z])- LINE/);
    const routes = (sign.routes || []).slice(0, 4).join(" ");
    words = line ? (line[2] ? `${line[1]} ${line[2]}` : `${line[1]} LINE`) : routes || "BUS STOP";
    textTop = py + ph * 0.38; textH = ph * 0.6;
  } else if (!silhouette && spec.symbol === "stripes") {
    // OM-3: black stripes at 45 degrees down towards the side traffic passes, on the yellow.
    ctx.save(); ctx.beginPath(); ctx.rect(px + 2, py + 2, pw - 4, ph - 4); ctx.clip();
    ctx.fillStyle = "#111111";
    const band = pw * 0.36;
    for (let y = py - pw; y < py + ph + pw; y += band * 2) {
      ctx.beginPath(); ctx.moveTo(px, y); ctx.lineTo(px + pw, y + pw); ctx.lineTo(px + pw, y + pw + band); ctx.lineTo(px, y + band); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    words = "";
  } else if (!silhouette && spec.symbol === "double_arrow") {
    // Two arrows from the middle, down to the left and down to the right.
    const cx = px + pw / 2, cy = py + ph / 2, r = pw * 0.2;
    ctx.strokeStyle = "#111111"; ctx.fillStyle = "#111111"; ctx.lineWidth = r * 0.28; ctx.lineCap = "butt";
    for (const dir of [-1, 1]) {
      const tx = cx + dir * r * 1.05, ty = cy + r * 1.05;
      ctx.beginPath(); ctx.moveTo(cx + dir * r * 0.1, cy - r * 0.6); ctx.lineTo(cx + dir * r * 0.1, cy - r * 0.1);
      ctx.lineTo(tx - dir * r * 0.32, ty - r * 0.32); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(tx - dir * r * 0.72, ty - r * 0.05);
      ctx.lineTo(tx - dir * r * 0.05, ty - r * 0.72); ctx.closePath(); ctx.fill();
    }
    words = "";
  } else if (!silhouette && spec.symbol === "no_turn") {
    // The arrow, then the red circle and slash over it, in the top of the plate; whatever the
    // legend says beyond the turn itself ("ON RED", "7AM-9AM") is set underneath.
    const label = String(sign.label || "").toUpperCase();
    const which = /NO U TURN/.test(label) && !/NO (LEFT|RIGHT) TURN/.test(label) ? "u"
      : /NO LEFT TURN/.test(label) ? "left" : "right";
    const cx = px + pw / 2, cy = py + ph * 0.36, r = Math.min(pw, ph) * 0.3;
    ctx.strokeStyle = "#111111"; ctx.fillStyle = "#111111";
    ctx.lineWidth = r * 0.22; ctx.lineCap = "butt"; ctx.lineJoin = "miter";
    const dir = which === "left" ? -1 : 1;
    ctx.beginPath();
    if (which === "u") {
      ctx.moveTo(cx + r * 0.35, cy + r * 0.75);
      ctx.lineTo(cx + r * 0.35, cy - r * 0.1);
      ctx.arc(cx, cy - r * 0.1, r * 0.35, 0, Math.PI, true);
      ctx.lineTo(cx - r * 0.35, cy + r * 0.3);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.62, cy + r * 0.25); ctx.lineTo(cx - r * 0.08, cy + r * 0.25);
      ctx.lineTo(cx - r * 0.35, cy + r * 0.65); ctx.closePath(); ctx.fill();
    } else {
      ctx.moveTo(cx - dir * r * 0.3, cy + r * 0.75);
      ctx.lineTo(cx - dir * r * 0.3, cy - r * 0.15);
      ctx.lineTo(cx + dir * r * 0.25, cy - r * 0.15);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx + dir * r * 0.7, cy - r * 0.15); ctx.lineTo(cx + dir * r * 0.22, cy - r * 0.48);
      ctx.lineTo(cx + dir * r * 0.22, cy + r * 0.18); ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = "#b52127"; ctx.lineWidth = r * 0.16;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.7071, cy - r * 0.7071); ctx.lineTo(cx + r * 0.7071, cy + r * 0.7071);
    ctx.stroke();
    words = text.replace(/NO (RIGHT|LEFT|U) TURN/g, "").replace(/^[\s/]+|[\s/]+$/g, "").trim();
    textTop = py + ph * 0.68; textH = ph * 0.3;
  }
  // The words. Set as large as fits: one line for a short legend, up to six for a parking
  // regulation, smaller until the longest line fits the plate.
  ctx.fillStyle = spec.fg;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const inset = spec.shape === "plate" ? 0.08 : 0.24;
  const maxW = pw * (1 - 2 * inset);
  const maxH = textH * (1 - 2 * (spec.shape === "triangle" ? 0.3 : inset));
  let lines = [];
  let size = Math.max(10, Math.min(ph * 0.5, pw * 0.34));
  for (let attempt = 0; attempt < 16; attempt += 1) {
    ctx.font = `bold ${Math.round(size)}px Helvetica, Arial, sans-serif`;
    lines = wrapLegend(ctx, words, maxW, 6);
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width), 1);
    if (lines.length * size * 1.12 <= maxH && widest <= maxW) break;
    size *= 0.88;
  }
  const lineH = size * 1.12;
  const y0 = textTop + textH / 2 - ((lines.length - 1) * lineH) / 2 + (spec.shape === "triangle" ? -ph * 0.14 : 0);
  lines.forEach((line, i) => ctx.fillText(line, px + pw / 2, y0 + i * lineH));
  ctx.restore();
  atlas.texture.needsUpdate = true;
  const slot = {
    atlas, style, w: spec.w, h: spec.h,
    u0: (px - 1) / PLATE_ATLAS_PX, u1: (px + pw + 1) / PLATE_ATLAS_PX,
    v0: 1 - (py + ph + 1) / PLATE_ATLAS_PX, v1: 1 - (py - 1) / PLATE_ATLAS_PX,
  };
  PLATE_SLOTS.set(key, slot);
  return slot;
}

const PLATE_MATERIALS = new Map();
function plateMaterial(atlas) {
  if (!PLATE_MATERIALS.has(atlas.index)) {
    PLATE_MATERIALS.set(atlas.index, new THREE.MeshStandardMaterial({
      map: atlas.texture, transparent: true, alphaTest: 0.5, side: THREE.FrontSide,
      roughness: 0.55, metalness: 0.05,
    }));
  }
  return PLATE_MATERIALS.get(atlas.index);
}

function itemFaceKey(item) {
  const tags = item.tags || {};
  const bearing = Number.isFinite(item.bearing) ? Math.round(item.bearing * 10) / 10 : "?";
  return [item.sign_kind || "", String(item.label || "").trim().toUpperCase(),
    String(tags.SIGN_CODE || "").toUpperCase(), bearing].join("|");
}

// ---- the approaches to a junction: where a sign or a signal stands for each way in ----
//
// OpenStreetMap marks a stop or a signal as one point -- usually the junction node itself --
// and that point was drawn as one sign at the nearest bit of pavement. A four-way stop is
// four signs, one at the right-hand kerb of each approach facing the traffic coming in; a
// signalised crossroads has a head for every approach. So each such point is expanded into
// the junction's approaches: the street legs that meet there, read from the streets
// themselves. On a one-way leg that carries traffic away from the junction there is nothing
// to face. These placements are inferred, and recorded as inferred.
function indexJunctionVertices() {
  junctionVertexGrid = new Map();
  for (const way of DATA.ways || []) {
    if (way.kind !== "street" || !way.points || way.points.length < 2) continue;
    if (isUnmarkedService(way) || isTunnelWay(way)) continue;
    const pts = way.points.map(([lon, lat]) => { const [x, y] = xy(lon, lat); return [x, -y]; });
    pts.forEach(([x, z], i) => {
      const key = `${Math.floor(x / JUNCTION_CELL_M)}:${Math.floor(z / JUNCTION_CELL_M)}`;
      if (!junctionVertexGrid.has(key)) junctionVertexGrid.set(key, []);
      junctionVertexGrid.get(key).push({ way, pts, i, x, z });
    });
  }
}
function onewaySign(way) {
  const v = String(way.osm_oneway ?? way.oneway ?? "").toLowerCase();
  if (["no", "false", "0"].includes(v)) return 0;
  // Explicit OSM direction wins. Otherwise a city record cannot turn mapped
  // opposing lanes into a one-way road (Presidio inherited Pine's WB record).
  if (way.osm_oneway == null && way.lanes_fwd > 0 && way.lanes_back > 0) return 0;
  if (v === "-1" || v === "reverse") return -1;
  if (v === "yes" || v === "true" || v === "1" || way.oneway === true) return 1;
  const cardinal = { nb: [0,1], sb: [0,-1], eb: [1,0], wb: [-1,0] }[v];
  if (cardinal && way.points?.length >= 2) {
    const a = way.points[0], b = way.points[way.points.length - 1];
    const dx = (b[0]-a[0])*Math.cos((a[1]+b[1])*Math.PI/360), dy = b[1]-a[1];
    const dot = dx*cardinal[0]+dy*cardinal[1], length = Math.hypot(dx,dy);
    if (length > 0 && Math.abs(dot)/length >= Math.SQRT1_2) return dot > 0 ? 1 : -1;
  }
  return 0;
}
//: The legs meeting within ``reach`` of a point: each a direction away from the junction.
function approachLegs(x, z, reach = 6) {
  if (!junctionVertexGrid) indexJunctionVertices();
  const legs = [];
  const cx = Math.floor(x / JUNCTION_CELL_M), cz = Math.floor(z / JUNCTION_CELL_M);
  for (let dx = -1; dx <= 1; dx += 1) {
    for (let dz = -1; dz <= 1; dz += 1) {
      for (const v of junctionVertexGrid.get(`${cx + dx}:${cz + dz}`) || []) {
        if (Math.hypot(v.x - x, v.z - z) > reach) continue;
        for (const step of [-1, 1]) {
          let k = v.i + step;
          if (k < 0 || k >= v.pts.length) continue;
          // Read the direction a few metres out, past any kink at the node itself.
          while (k + step >= 0 && k + step < v.pts.length
                 && Math.hypot(v.pts[k][0] - v.x, v.pts[k][1] - v.z) < 6) k += step;
          const ex = v.pts[k][0] - v.x, ez = v.pts[k][1] - v.z;
          const len = Math.hypot(ex, ez);
          if (len < 0.5) continue;
          const ux = ex / len, uz = ez / len;
          const bearing = Math.atan2(ux, uz);
          if (legs.some((l) => {
            let d = Math.abs(l.bearing - bearing) % (2 * Math.PI);
            if (d > Math.PI) d = 2 * Math.PI - d;
            return d < 0.35;
          })) continue;
          // Traffic on this leg comes *in* unless the way is one-way running outward.
          const oneway = onewaySign(v.way);
          const inbound = oneway === 0 || oneway === -step;
          legs.push({ way: v.way, x: v.x, z: v.z, ux, uz, bearing, inbound,
            half: renderedRoadWidth(v.way) / 2, pts: v.pts, i: v.i, step });
        }
      }
    }
  }
  return legs;
}
//: Where a post stands for traffic arriving along ``leg``: on the driver's right, behind the
//: crossing street's kerb, on pavement. Returns {x, z, yaw} with the face toward the traffic.
function approachPlacement(junction, leg, legs, kerbClear = 0.9) {
  const crossing = Math.max(4, ...legs.filter((l) => l !== leg).map((l) => l.half));
  // Arriving traffic travels along -u; its right-hand side is (uz, -ux).
  const rx = leg.uz, rz = -leg.ux;
  // Never on the crossing's paint or its kerb ramp: back along the approach until the post is
  // clear of them, as a stop sign stands behind the crosswalk -- preferred to standing further
  // from the kerb, where a driver looks for it less.
  const tries = [];
  for (let back = 0; back <= 4.01; back += 1.0) {
    for (let extra = 0; extra <= 3.01; extra += 0.5) tries.push([back, extra, back + 1.5 * extra]);
  }
  tries.sort((a, b) => a[2] - b[2]);
  for (const [back, extra] of tries) {
    const setback = crossing + 2.0 + back;
    const off = leg.half + kerbClear + extra;
    const x = junction.x + leg.ux * setback + rx * off;
    const z = junction.z + leg.uz * setback + rz * off;
    if (insideCarriageway(x, z, 0.1) || insideJunctionBox(x, z) || buildingAt(x, z)) continue;
    if (onCrossingGround(x, z)) continue;
    return { x, z, yaw: Math.atan2(leg.ux, leg.uz) };
  }
  return null;
}
//: The junction a point belongs to: the street vertex within ``reach`` with the most legs.
function junctionNear(x, z, reach = 20) {
  if (!junctionVertexGrid) indexJunctionVertices();
  let best = null;
  const cx = Math.floor(x / JUNCTION_CELL_M), cz = Math.floor(z / JUNCTION_CELL_M);
  for (let dx = -1; dx <= 1; dx += 1) {
    for (let dz = -1; dz <= 1; dz += 1) {
      for (const v of junctionVertexGrid.get(`${cx + dx}:${cz + dz}`) || []) {
        const d = Math.hypot(v.x - x, v.z - z);
        if (d > reach) continue;
        const legs = approachLegs(v.x, v.z, 2.5);
        if (legs.length < 3) continue;
        if (!best || legs.length > best.legs.length || (legs.length === best.legs.length && d < best.d)) {
          best = { x: v.x, z: v.z, legs, d };
        }
      }
    }
  }
  return best;
}

//: OpenStreetMap stop and give-way points, as one plate per approach they govern.
function expandApproachSigns(records) {
  const out = [];
  const done = new Set();
  for (const item of records) {
    if (!item || !item.p) continue;
    const kind = item.sign_kind;
    const [x0, y0] = xy(item.p[0], item.p[1]);
    const z0 = -y0;
    const junction = junctionNear(x0, z0, 18);
    if (!junction) { out.push(item); continue; }       // not at a junction: as mapped
    const key = `${kind}:${Math.round(junction.x)}:${Math.round(junction.z)}`;
    if (done.has(key)) continue;                        // one point per junction is enough
    done.add(key);
    const tags = item.tags || {};
    const inbound = junction.legs.filter((l) => l.inbound);
    let governed;
    if (String(tags.stop || "").toLowerCase() === "all") governed = inbound;
    else if (Math.hypot(junction.x - x0, junction.z - z0) > 4) {
      // Mapped on an approach, short of the junction: that approach alone.
      const along = inbound.map((l) => ({ l, d: Math.hypot(junction.x + l.ux * 8 - x0, junction.z + l.uz * 8 - z0) }))
        .sort((a, b) => a.d - b.d);
      governed = along.length ? [along[0].l] : [];
    } else {
      // On the junction node: the minor road's approaches -- the narrower of the streets
      // meeting there -- or every approach where they are all alike (the all-way stop).
      const widest = Math.max(...inbound.map((l) => l.half));
      const narrower = inbound.filter((l) => l.half < widest - 0.6);
      governed = narrower.length ? narrower : inbound;
    }
    // One plate per approach and nothing under it: no ALL WAY plaque is inferred.
    for (const leg of governed) {
      if (kind === "stop") noteLegendApproach(junction, leg, "stop");
      const spot = approachPlacement(junction, leg, junction.legs);
      if (!spot) continue;
      const [lon, lat] = lonLatFromXZ(spot.x, spot.z);
      const base = { ...item, id: `${item.id}:approach:${Math.round(leg.bearing * 100)}`,
        p: [lon, lat], bearing: spot.yaw * 180 / Math.PI,
        geometry_basis: "inferred_junction_approach", label: kind === "yield" ? "YIELD" : "STOP" };
      out.push(base);
    }
  }
  return out;
}

//: Signal records (SFMTA junction points, OpenStreetMap nodes) as one head per approach.
function expandSignalApproaches(records) {
  const heads = [];
  const done = new Set();
  for (const item of records) {
    if (!item || !item.p) continue;
    const [x0, y0] = xy(item.p[0], item.p[1]);
    const junction = junctionNear(x0, -y0, 22);
    if (!junction) continue;
    const key = `${Math.round(junction.x / 4)}:${Math.round(junction.z / 4)}`;
    if (done.has(key)) continue;
    done.add(key);
    for (const leg of junction.legs.filter((l) => l.inbound)) {
      noteLegendApproach(junction, leg, "signal");
      const spot = approachPlacement(junction, leg, junction.legs, 0.7);
      if (!spot) continue;
      const top = pavementTopAt(spot.x, spot.z);
      heads.push({ x: spot.x, z: spot.z, yaw: spot.yaw,
        y: (top === undefined ? ROAD_TOP_M + KERB_FALLBACK : top) + groundLiftAt(spot.x, spot.z),
        source: item.source || "openstreetmap" });
    }
  }
  return heads;
}

// ---- the words and lines on the road at a junction ----
//
// A driver coming to a stop sign meets, in order: STOP written across the lane, the stop bar
// (a wide white line square across it), then the crosswalk. At a signal the bar is the limit
// line and nothing is written. Every approach a stop plate or a signal head was placed for is
// noted here (noteLegendApproach); the paint is laid once the crossings are down, and only
// where a crosswalk crosses that approach -- the bar stands behind the crosswalk, never on it.
// The city's own stop signs (SFMTA's inventory) are found their approach the same way.
const ROAD_LEGEND = {
  barWidth: 0.45,         // MUTCD: 12-24 in; SFMTA paints 18 in
  barBehindCrossing: 1.2, // 4 ft behind the crosswalk's near line
  wordGap: 1.5,           // from the bar to the word's foot
  wordLength: 2.8,        // 8 ft letters, drawn long as a driver sees them foreshortened
  wordWidth: 2.4,
  laneMin: 2.6,
  laneMax: 3.4,
  barClear: 1.2,          // two stop lines closer than this, one behind the other, are one line
  unmarkedSetback: 3.0,   // no crosswalk painted: the line stands behind the pavement's width
  narrowMax: 2.5,         // how far a line's ends are pulled in to reach the drawn kerbs
  barOffCrossing: 0.6,    // a stop line stands at least this far from any crossing's paint
  barPushMax: 9,          // and is moved back along the street up to this far to do so
};
//: Travel lanes arriving on a way, from the lane profile the lane lines are painted from:
//: its total on a one-way street, the larger direction's on a two-way one, else one.
function arrivingLanes(way, oneway) {
  const profile = way ? laneMarkingProfile(way) : null;
  if (!profile) return 1;
  if (oneway) return profile.total || 1;
  return Math.max(profile.forward || 0, profile.backward || 0, Math.floor((profile.total || 0) / 2), 1);
}
const legendApproaches = [];
const legendApproachKeys = new Map();
//: ``city``: the city's own record says this approach is stopped (docs/street-paint.json), so
//: its line and its word are painted whether or not a crosswalk is mapped across it.
function noteLegendApproach(junction, leg, kind, city = false) {
  const key = `${Math.round(junction.x)}:${Math.round(junction.z)}:${Math.round(leg.bearing * 10)}`;
  const noted = legendApproachKeys.get(key);
  if (noted) { if (city) noted.city = true; return; }
  const oneway = onewaySign(leg.way) !== 0;
  // Where the junction is along the way, and which way the way runs from it, for the lanes the
  // way's cross-sections have there (arrivingLaneBands).
  let vertexAlong = null;
  if (Array.isArray(leg.pts) && Number.isInteger(leg.i)) {
    vertexAlong = 0;
    for (let k = 1; k <= leg.i && k < leg.pts.length; k += 1) vertexAlong += Math.hypot(leg.pts[k][0] - leg.pts[k - 1][0], leg.pts[k][1] - leg.pts[k - 1][1]);
  }
  const approach = { jx: junction.x, jz: junction.z, ux: leg.ux, uz: leg.uz, half: leg.half,
    oneway, lanes: arrivingLanes(leg.way, oneway), kind, city, key,
    way: leg.way, vertexAlong, step: leg.step || 0, pts: leg.pts, i: leg.i };
  legendApproachKeys.set(key, approach);
  legendApproaches.push(approach);
}
//: The approach one of the city's stop records governs (docs/street-paint.json: the junction,
//: the street the sign is on, the bearing its traffic travels on), matched to the drawn legs by
//: street name and then by bearing (paintLibrary.matchApproach). Returns whether one was found.
function noteCityStopApproach(record) {
  if (!paintLibrary || !record?.p) return false;
  const [x, y] = xy(record.p[0], record.p[1]);
  const junction = junctionNear(x, -y, 25);
  if (!junction) return false;
  const inbound = junction.legs.filter((l) => l.inbound);
  // Arriving traffic travels against the leg's outward direction; z runs south.
  const legs = inbound.map((l) => ({ heading: ((Math.atan2(-l.ux, l.uz) * 180) / Math.PI + 360) % 360,
    street: paintLibrary.streetKey(l.way?.name) }));
  const i = paintLibrary.matchApproach(record, legs);
  if (i < 0) return false;
  noteLegendApproach(junction, inbound[i], "stop", true);
  return true;
}
//: The approach a city stop sign at (x, z) faces: the inbound leg whose post spot it is nearest.
function noteOfficialStopApproach(x, z) {
  const junction = junctionNear(x, z, 25);
  if (!junction) return false;
  let best = null, bestD = 12;
  for (const leg of junction.legs.filter((l) => l.inbound)) {
    const rx = leg.uz, rz = -leg.ux;
    const along = (x - junction.x) * leg.ux + (z - junction.z) * leg.uz;
    const side = (x - junction.x) * rx + (z - junction.z) * rz;
    if (along < 0 || side < 0) continue;
    const d = Math.abs(side - (leg.half + 1.5));
    if (d < bestD) { best = leg; bestD = d; }
  }
  if (best) noteLegendApproach(junction, best, "stop");
  return Boolean(best);
}
//: The crosswalk across an approach: the nearest drawn crossing square to it, within its road.
function approachCrosswalk(a) {
  const rx = a.uz, rz = -a.ux;
  const legBearing = Math.atan2(a.uz, a.ux);
  let best = null;
  const reach = a.half + 26;
  const c0x = Math.floor((a.jx - reach) / CROSSING_DEDUPE_CELL_M), c1x = Math.floor((a.jx + reach) / CROSSING_DEDUPE_CELL_M);
  const c0z = Math.floor((a.jz - reach) / CROSSING_DEDUPE_CELL_M), c1z = Math.floor((a.jz + reach) / CROSSING_DEDUPE_CELL_M);
  for (let cx = c0x; cx <= c1x; cx += 1) {
    for (let cz = c0z; cz <= c1z; cz += 1) {
      for (const pose of crossingDrawGrid.get(`${cx}:${cz}`) || []) {
        // An unmarked crossing is a place to cross with nothing painted: no bar behind it.
        if (pose.tag === "unmarked") continue;
        // Square to the approach, within 20 degrees: at 35 a leg read askew off a kink by the
        // junction (Post at Powell, 38 degrees out) took the crossing for its own, and its stop
        // bar was laid across the junction on the leg's line -- two long white bars in an X.
        if (crossingBearingDifference(pose.bearing, legBearing) < (70 * Math.PI) / 180) continue;
        const along = (pose.x - a.jx) * a.ux + (pose.z - a.jz) * a.uz;
        const side = (pose.x - a.jx) * rx + (pose.z - a.jz) * rz;
        if (along < 1.5 || along > 24 || Math.abs(side) > a.half + 2.5) continue;
        if (pose.length < a.half) continue;            // a crossing of part of the road only
        // Its slant to the approach: how far along its middle line moves for each metre across
        // (``slope``), so the bar can be laid parallel to it, 4 ft behind it at both ends.
        const cx = Math.cos(pose.bearing), cz = Math.sin(pose.bearing);
        const ca = cx * a.ux + cz * a.uz, cs = cx * rx + cz * rz;
        const slope = Math.abs(cs) > 1e-6 ? Math.max(-0.4, Math.min(0.4, ca / cs)) : 0;
        const steep = Math.abs(cs) > 1e-6 ? Math.max(-3, Math.min(3, ca / cs)) : 0;
        if (!best || along < best.along) best = { along, side, slope, steep, width: pose.width || 3.7, x: pose.x, z: pose.z, bearing: pose.bearing };
      }
    }
  }
  return best;
}
//: An approach's own line: the way's drawn centre line as it runs out of the junction. Paint laid
//: ``along`` it and ``side`` across it (positive to the arriving drivers' right) follows the
//: street where it bends or leaves the junction at a kink. The paint had been laid on a straight
//: ray from the junction, on the direction read at the street's mouth: a few degrees out there
//: put a stop line twelve metres on at a slant to its lanes and a STOP across a lane line.
//: Returns { at(along, side), tangent(along), project(x, z) } or null when the approach carries
//: no way to follow (the callers keep the straight ray then).
const KB_LEG_FRAME = { reach_m: 90, smooth_m: 2.5 };
function kbLegFrame(a) {
  const pts = a?.pts, step = a?.step;
  if (!Array.isArray(pts) || !Number.isInteger(a.i) || !(step === 1 || step === -1)) return null;
  const run = [];
  let d = 0;
  for (let k = a.i; k >= 0 && k < pts.length && d <= KB_LEG_FRAME.reach_m; k += step) {
    const last = run[run.length - 1];
    if (last) {
      const hop = Math.hypot(pts[k][0] - last.x, pts[k][1] - last.z);
      if (hop < 0.05) continue;
      d += hop;
    }
    run.push({ x: pts[k][0], z: pts[k][1], d });
  }
  if (run.length < 2) return null;
  // The way's point ``s`` metres out (carried on straight past either end of what is drawn).
  const point = (s) => {
    let k = 0;
    while (k < run.length - 2 && run[k + 1].d < s) k += 1;
    const p = run[k], q = run[k + 1], t = (s - p.d) / (q.d - p.d);
    return [p.x + (q.x - p.x) * t, p.z + (q.z - p.z) * t];
  };
  // Its direction there, outward, read over a few metres so a vertex is not a sudden turn.
  const tangent = (s) => {
    const s0 = Math.max(0, s - KB_LEG_FRAME.smooth_m), [x0, z0] = point(s0), [x1, z1] = point(s0 + 2 * KB_LEG_FRAME.smooth_m);
    const len = Math.hypot(x1 - x0, z1 - z0) || 1;
    return [(x1 - x0) / len, (z1 - z0) / len];
  };
  const at = (s, side) => { const [x, z] = point(s), [tx, tz] = tangent(s); return [x + tz * side, z - tx * side]; };
  // Where a point is in this frame: the nearest of the run's first forty metres.
  const project = (x, z) => {
    let best = null;
    for (let k = 0; k < run.length - 1 && run[k].d <= 40; k += 1) {
      const p = run[k], q = run[k + 1], len = q.d - p.d;
      const ex = (q.x - p.x) / len, ez = (q.z - p.z) / len;
      const t = Math.max(0, Math.min(len, (x - p.x) * ex + (z - p.z) * ez));
      const gap = Math.hypot(x - (p.x + ex * t), z - (p.z + ez * t));
      if (!best || gap < best.gap) best = { gap, along: p.d + t };
    }
    if (!best) return null;
    const [cx, cz] = point(best.along), [tx, tz] = tangent(best.along);
    return { along: best.along, side: (x - cx) * tz - (z - cz) * tx, tx, tz };
  };
  return { at, tangent, project };
}
//: One word, white, in a tile of its own; cached by word.
const roadWordMaterials = new Map();
function roadWordMaterial(word) {
  if (roadWordMaterials.has(word)) return roadWordMaterials.get(word);
  const canvas = document.createElement("canvas");
  canvas.width = 256; canvas.height = 256;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#f4f4ef";
  ctx.font = "bold 150px system-ui, Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  // As tall as the tile and no wider than it: the word is set, then squeezed across to fit.
  const wide = ctx.measureText(word).width;
  // Capitals are about 0.72 of the font size: stretched 2.2 times they fill the tile's height.
  ctx.save(); ctx.translate(128, 128); ctx.scale(Math.min(0.62, 244 / wide), 2.2); ctx.fillText(word, 0, 0); ctx.restore();
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const material = new THREE.MeshStandardMaterial({ map, transparent: true, alphaTest: 0.35, roughness: 0.75,
    side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12 });
  roadWordMaterials.set(word, material);
  return material;
}
//: The plan every pass claims its paint on (docs/street-paint.mjs). Without the module the
//: claims are simply laid as made, which is what each pass did by itself before.
function newPaintPlan() {
  if (paintLibrary) return new paintLibrary.PaintPlan();
  const claims = [];
  return { claims, claim(c) { const kept = { slides: [], id: `${c.kind}:${claims.length}`, ...c }; claims.push(kept); return kept; },
    overlapping() { return []; }, settle() { return { laid: claims.slice(), refused: [] }; } };
}
//: Where the stop line lies on a stopped approach with no crosswalk painted across it: behind
//: the unmarked crosswalk, which is the pavement carried on across the mouth of the street.
//: ``null`` when the approach never comes clear of the junction.
function unmarkedStopLineAlong(a, at, side, onRoad) {
  const start = Math.max(1.5, junctionReachAt(a.jx, a.jz, Math.atan2(a.uz, a.ux)));
  for (let along = start; along <= start + 10; along += 0.5) {
    if (onRoad([at(along, side), at(along + ROAD_LEGEND.barWidth, side)])) return along + ROAD_LEGEND.unmarkedSetback;
  }
  return null;
}
//: The paint for every noted approach, claimed on the plan (layStreetPaint lays what is
//: settled). Returns counts of what was claimed and what could not be placed.
//: The arriving lanes of an approach ``dist`` metres out from its junction, from its way's
//: cross-section there: [{mid, width}] across the approach (its side coordinate: positive to the
//: arriving drivers' right, from the way's centre line), kerb side last. Null where the way has
//: no section there, so the caller falls back on dividing the arriving half evenly. The lanes
//: are the section's travel and turn bands, after the parking (fitLaneBands): a STOP is in the
//: middle of the lane the driver is in, never across a parking lane or a bike lane.
function arrivingLaneBands(a, dist) {
  if (!a.way || a.vertexAlong === null || !a.step || typeof crossSectionBands !== "function") return null;
  const along = a.vertexAlong + a.step * dist;
  const half = typeof halfWidthAt === "function" ? halfWidthAt(a.way, along) : a.half;
  const bands = crossSectionBands(a.way, along, half);
  if (!bands) return null;
  // The way's offsets are left of the way as it runs; the approach's side is left of the leg's
  // outward direction, which is the way's direction where it runs out of the junction (step +1).
  const arriving = -a.step;   // the arriving traffic's direction along the way
  const lanes = bands.filter((b) => (b.kind === "travel" || b.kind === "turn")
    && (a.oneway || (b.dir ? b.dir === arriving : (b.left + b.right) / 2 * a.step > 0)))
    .map((b) => ({ mid: a.step * (b.left + b.right) / 2, width: Math.abs(b.left - b.right) }))
    .filter((l) => l.width >= 2.2);
  if (!lanes.length) return null;
  return lanes.sort((p, q) => p.mid - q.mid);
}
function paintRoadLegends(plan) {
  const counts = { approaches: legendApproaches.length, bars: 0, words: 0, noCrosswalk: 0, offRoad: 0,
    cityApproaches: 0, cityUnmarked: 0, narrowed: 0 };
  const onRoad = (pts) => pts.every(([x, z]) => insideCarriageway(x, z, 0) && !insideJunctionBox(x, z));
  // A junction with a signal on any approach is signalled: a stop sign recorded there is from
  // before the signal went in, and the lines are limit lines with nothing written behind them.
  const junctionKey = (a) => `${Math.round(a.jx / 4)}:${Math.round(a.jz / 4)}`;
  const signalled = new Set(legendApproaches.filter((a) => a.kind === "signal").map(junctionKey));
  for (const a of legendApproaches) {
    const kind = a.kind === "stop" && signalled.has(junctionKey(a)) ? "signal" : a.kind;
    if (a.city) counts.cityApproaches += 1;
    const rx = a.uz, rz = -a.ux;
    // Along the way itself where it can be followed (kbLegFrame), else the straight ray.
    const frame = typeof kbLegFrame === "function" ? kbLegFrame(a) : null;
    if (frame) counts.followed = (counts.followed || 0) + 1;
    // The lanes arriving: the right half of a two-way street, all of a one-way one.
    let o0 = a.oneway ? -a.half + 0.25 : 0.2, o1 = a.half - 0.25;
    if (o1 - o0 < ROAD_LEGEND.laneMin - 0.6) continue;
    if (o1 - o0 > 4 * ROAD_LEGEND.laneMax) continue;   // wider than four lanes: not a road's arrivals
    // (Laid parallel to its crosswalk, as MUTCD has it: ``skew`` is how far the bar's line moves
    // along for each metre across, at the crosswalk's slant. Square to the lane, a bar behind a
    // skewed crosswalk ran across it at one end -- (-1970, -880), 2026-11-26.)
    let skew = 0, skewAt = 0;
    const at = (along, side) => { const s2 = along + (side - skewAt) * skew; return frame ? frame.at(s2, side) : [a.jx + a.ux * s2 + rx * side, a.jz + a.uz * s2 + rz * side]; };
    const crosswalk = approachCrosswalk(a);
    if (crosswalk && frame && Number.isFinite(crosswalk.x) && Number.isFinite(crosswalk.bearing)) {
      // Read again in the way's own frame: where the crossing is along it, and its slant to it there.
      const seen = frame.project(crosswalk.x, crosswalk.z);
      if (seen) {
        const cx = Math.cos(crosswalk.bearing), cz = Math.sin(crosswalk.bearing);
        const ca = cx * seen.tx + cz * seen.tz, cs = cx * seen.tz - cz * seen.tx;
        crosswalk.along = seen.along; crosswalk.side = seen.side;
        crosswalk.slope = Math.abs(cs) > 1e-6 ? Math.max(-0.4, Math.min(0.4, ca / cs)) : 0;
        crosswalk.steep = Math.abs(cs) > 1e-6 ? Math.max(-3, Math.min(3, ca / cs)) : 3;
      }
    }
    let b0;
    if (crosswalk && Math.abs(crosswalk.steep ?? crosswalk.slope) > 0.4) {
      // A crossing laid far off square to this street (across the wide mouth of a street that
      // meets the junction at a slant): a bar cannot run parallel to it and stay a stop line, so
      // it is square to the lanes, behind the crossing's far end across the arriving lanes. (It
      // had followed the crossing as far as 22 degrees and no further, and lay across its bars
      // with the STOP on top of them: Beach & Mallorca, 2026-11-28.)
      const steep = crosswalk.steep ?? crosswalk.slope;
      b0 = crosswalk.along + Math.max((o0 - crosswalk.side) * steep, (o1 - crosswalk.side) * steep)
        + (crosswalk.width / 2 + ROAD_LEGEND.barBehindCrossing) * Math.hypot(1, steep);
      counts.squareBehindSkew = (counts.squareBehindSkew || 0) + 1;
    }
    else if (crosswalk) {
      skew = crosswalk.slope; skewAt = crosswalk.side;
      // Behind it measured square to its lines (a slanted crossing's band is wider along the lane).
      b0 = crosswalk.along + (crosswalk.width / 2 + ROAD_LEGEND.barBehindCrossing) * Math.hypot(1, skew);
    }
    else if (a.city && kind === "stop") {
      // The city's record is the evidence here, not a mapped crosswalk: half the stop signs in
      // the Marina stood over bare asphalt because nobody had mapped a crossing in front of them.
      b0 = unmarkedStopLineAlong(a, at, (o0 + o1) / 2, onRoad);
      if (b0 === null) { counts.noCrosswalk += 1; continue; }
      counts.cityUnmarked += 1;
    } else { counts.noCrosswalk += 1; continue; }
    // Whatever placed it, a stop line is never on a crossing's paint: back along the street until
    // it is clear of every crossing drawn there (an unmarked approach's line knows of none, and a
    // crossing this approach did not take for its own can lie across it), or not laid.
    if (typeof onCrossingGround === "function") {
      const clearAt = (b) => [[b, o0], [b, o1], [b + ROAD_LEGEND.barWidth, o0], [b + ROAD_LEGEND.barWidth, o1], [b + ROAD_LEGEND.barWidth / 2, (o0 + o1) / 2]]
        .every(([along, side]) => { const [x, z] = at(along, side); return !onCrossingGround(x, z, ROAD_LEGEND.barOffCrossing); });
      let pushed = 0;
      while (pushed < ROAD_LEGEND.barPushMax && !clearAt(b0)) { b0 += 0.5; pushed += 0.5; }
      if (!clearAt(b0)) { counts.onCrossing = (counts.onCrossing || 0) + 1; continue; }
      if (pushed) counts.pushedOffCrossing = (counts.pushedOffCrossing || 0) + 1;
    }
    const b1 = b0 + ROAD_LEGEND.barWidth;
    // Drawn kerb to drawn kerb: where a bulb-out or a measured kerb stands inside the mapped
    // width the line is shortened to it, an end at a time, rather than not painted at all.
    const endOn = (side) => onRoad([at(b0, side), at(b1, side)]);
    let pulled = 0;
    while (pulled < ROAD_LEGEND.narrowMax && (!endOn(o0) || !endOn(o1))) {
      if (!endOn(o1)) o1 -= 0.25;
      if (!endOn(o0)) o0 += 0.25;
      pulled += 0.25;
    }
    if (!endOn(o0) || !endOn(o1) || o1 - o0 < ROAD_LEGEND.laneMin - 0.6) { counts.offRoad += 1; continue; }
    if (pulled) counts.narrowed += 1;
    // Not across an island built (docs/136a): the arriving lanes are measured from the street's
    // line and kerbs, which run where the island used to be drawn, and a bar laid kerb to kerb
    // across a refuge or a median's nose was cut at its kerbs and stood both sides of it. It is
    // the longest stretch of the bar clear of every island, a hand off its kerb -- or none.
    const across = typeof kbStopBarClearOfIslands === "function" ? kbStopBarClearOfIslands(at, b0, b1, o0, o1) : null;
    if (across) {
      if (across.span < ROAD_LEGEND.laneMin - 0.6) { counts.onIsland = (counts.onIsland || 0) + 1; continue; }
      o0 = across.o0; o1 = across.o1;
      counts.offIsland = (counts.offIsland || 0) + 1;
    }
    const group = `approach:${a.key}`, rank = a.city ? 3 : 2;
    const [bx, bz] = at((b0 + b1) / 2, (o0 + o1) / 2);
    // The street's direction where the bar lies and where the word lies (outward).
    const [btx, btz] = frame ? frame.tangent((b0 + b1) / 2) : [a.ux, a.uz];
    // The bar's claim is deeper than the bar: a second line a pace behind the first, from the
    // other node of a junction mapped as two, is the same line painted twice.
    plan.claim({ kind: "bar", id: `bar:${a.key}`, group, rank, x: bx, z: bz, ux: btz, uz: -btx,
      along: (o1 - o0) / 2, across: ROAD_LEGEND.barClear,
      data: { corners: [at(b0, o0), at(b0, o1), at(b1, o1), at(b1, o0)], surface: "furniture:road_legend" } });
    counts.bars += 1;
    if (kind !== "stop") continue;
    // STOP in each travel lane, its foot toward the driver. The lanes are counted from the
    // way's tags (a two-way street without them has one each way) and run out from the
    // centreline; what is left at the kerb is the parking lane.
    // Centred in each lane the way's cross-section has arriving there (arrivingLaneBands), the
    // parking lane and any bike lane left out; where it has none, the arriving half shared out.
    const w0 = b1 + ROAD_LEGEND.wordGap, w1 = w0 + ROAD_LEGEND.wordLength;
    const [wtx, wtz] = frame ? frame.tangent((w0 + w1) / 2) : [a.ux, a.uz];
    if (frame) {
      // How far the old straight ray was from the street here: the turn between the two, and how
      // far to the side a word in the middle of the arriving lanes moved (kerbsideRoadLegends).
      const mid = (o0 + o1) / 2, s0 = (w0 + w1) / 2, [fx, fz] = frame.at(s0, mid);
      const off = Math.hypot(fx - (a.jx + a.ux * s0 + rx * mid), fz - (a.jz + a.uz * s0 + rz * mid));
      const turn = Math.acos(Math.max(-1, Math.min(1, wtx * a.ux + wtz * a.uz))) * 180 / Math.PI;
      if (off > 0.3 || turn > 2) counts.realigned = (counts.realigned || 0) + 1;
      counts.maxOffM = Math.max(counts.maxOffM || 0, +off.toFixed(2));
      counts.maxTurnDeg = Math.max(counts.maxTurnDeg || 0, +turn.toFixed(1));
    }
    let cells = arrivingLaneBands(a, (w0 + w1) / 2);
    if (cells) cells = cells.filter((c) => c.mid - c.width / 2 > o0 - 0.6 && c.mid + c.width / 2 < o1 + 0.6).slice(0, 4);
    if (cells && cells.length) counts.inBands = (counts.inBands || 0) + 1;
    else {
      const lanes = Math.max(1, Math.min(4, a.lanes || 1));
      const lane = Math.min(ROAD_LEGEND.laneMax, (o1 - o0) / lanes);
      const first = a.oneway ? (o0 + o1) / 2 - (lane * lanes) / 2 : o0;
      cells = Array.from({ length: lanes }, (_, i) => ({ mid: first + lane * (i + 0.5), width: lane }));
    }
    for (let i = 0; i < cells.length; i += 1) {
      const mid = cells[i].mid, half = Math.min(ROAD_LEGEND.wordWidth, cells[i].width - 0.5) / 2;
      if (!onRoad([at(w1, mid - half), at(w1, mid + half), at(w0, mid + half), at(w0, mid - half)])) { counts.offRoad += 1; continue; }
      if (typeof onCrossingGround === "function" && [at(w1, mid - half), at(w1, mid + half), at(w0, mid + half), at(w0, mid - half), at((w0 + w1) / 2, mid)]
        .some(([x, z]) => onCrossingGround(x, z, ROAD_LEGEND.barOffCrossing))) { counts.onCrossing = (counts.onCrossing || 0) + 1; continue; }
      const [wx, wz] = at((w0 + w1) / 2, mid);
      // The word reads in the direction of travel (against the leg's outward direction), and
      // may be set back a little further from the line to clear an arrow already in the lane.
      plan.claim({ kind: "word", text: "STOP", id: `stop:${a.key}:${i}`, group, rank, x: wx, z: wz, ux: -wtx, uz: -wtz,
        along: ROAD_LEGEND.wordLength / 2, across: half, slides: [-1.5, -3.0, -4.5],
        data: { surface: "furniture:road_legend" } });
      counts.words += 1;
    }
  }
  kbRoadLegendCounts = counts;
  return counts;
}
//: The stretch of a stop line (``at(along, side)`` its frame, ``b0``..``b1`` along, ``o0``..``o1``
//: across) clear of the islands built, kept ``clear`` metres off their kerbs: { o0, o1, span }, or
//: null where none lies on it. docs/136a.
function kbStopBarClearOfIslands(at, b0, b1, o0, o1, clear = 0.3, step = 0.25) {
  if (globalThis.__kerbsideLanes1217 === false || typeof kbBuiltIslandAt !== "function") return null;
  const near = (x, z) => Boolean(kbBuiltIslandAt(x, z)) || (typeof islandNearPaint === "function" && Boolean(islandNearPaint(x, z, clear)));
  const free = [];
  let any = false;
  for (let s = o0; s <= o1 + 1e-9; s += step) {
    const on = [b0, (b0 + b1) / 2, b1].some((b) => near(...at(b, s)));
    if (on) any = true;
    free.push([s, !on]);
  }
  if (!any) return null;
  let best = null;
  for (let i = 0; i < free.length;) {
    if (!free[i][1]) { i += 1; continue; }
    let j = i;
    while (j + 1 < free.length && free[j + 1][1]) j += 1;
    const span = free[j][0] - free[i][0];
    if (!best || span > best.span) best = { o0: free[i][0], o1: free[j][0], span };
    i = j + 1;
  }
  return best || { o0, o1, span: 0 };
}
//: What the last pass laid, and how many approaches' paint follows the street off the old ray.
var kbRoadLegendCounts = null;
window.kerbsideRoadLegends = () => (kbRoadLegendCounts ? { ...kbRoadLegendCounts } : null);
//: Lay what the plan settled: the stop lines, the words (STOP, BUS STOP) and the white bus
//: boxes. One mesh a material; every vertex carries where its piece of paint stands (clipAt),
//: so a window's edge takes or leaves a word whole (applyBoxClip, wholeClip) and never cuts
//: through it. Returns the settlement's report (paintLibrary.settlementReport).
function layStreetPaint(plan) {
  const settled = plan.settle();
  const lift = 0.034;
  const lists = new Map();
  const listFor = (key, surface, material) => {
    if (!lists.has(key)) lists.set(key, { pos: [], uv: [], at: [], surface, material });
    return lists.get(key);
  };
  // Cut to half a metre and each vertex stood on the ground: one quad across a street ran on
  // its chord, and the road, lifted at its own vertices, rose through the middle of the bar.
  // (A line is not painted across an island built: a stop line or a box's border laid across the
  // street stops at its kerbs, half-metre cell by cell. docs/135a.)
  const onIsland = (x, z) => globalThis.__kerbsideTransfer1216 !== false && typeof kbBuiltIslandAt === "function" && Boolean(kbBuiltIslandAt(x, z));
  const push = (list, corners, cx, cz, clip = false) => {
    const [p0, p1, p2, p3] = corners;
    const n = Math.max(1, Math.ceil(Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) / 0.5));
    const m = Math.max(1, Math.ceil(Math.hypot(p3[0] - p0[0], p3[1] - p0[1]) / 0.5));
    const point = (i, j) => {
      const s = i / n, t = j / m;
      const mix = (k) => (p0[k] * (1 - s) + p1[k] * s) * (1 - t) + (p3[k] * (1 - s) + p2[k] * s) * t;
      const x = mix(0), z = mix(1);
      return [x, groundLiftAt(x, z) + ROAD_TOP_M + lift, z, mix(2), mix(3)];
    };
    for (let i = 0; i < n; i += 1) {
      for (let j = 0; j < m; j += 1) {
        const q = [point(i, j), point(i + 1, j), point(i + 1, j + 1), point(i, j + 1)];
        if (clip && onIsland((q[0][0] + q[2][0]) / 2, (q[0][2] + q[2][2]) / 2)) continue;
        for (const k of [0, 1, 2, 0, 2, 3]) { list.pos.push(q[k][0], q[k][1], q[k][2]); list.uv.push(q[k][3], q[k][4]); list.at.push(cx, cz); }
      }
    }
  };
  const white = () => new THREE.MeshStandardMaterial({ color: 0xf2f5ef, roughness: 0.8, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12 });
  for (const c of settled.laid) {
    if (c.fixed) continue;
    const surface = c.data?.surface || "furniture:road_legend";
    // (A word or a stop's box the photograph shows is not on the road is not laid: module 21,
    // imageryVerdict. A stop line is the city's own record, and is.)
    if (c.kind !== "bar" && imageryVerdict("legends", c.x, c.z, 4)?.verdict === "absent") continue;
    if (c.kind === "bar") {
      push(listFor(`line:${surface}`, surface, white), c.data.corners.map(([x, z]) => [x, z, 0, 0]), c.x, c.z, true);
    } else if (c.kind === "box") {
      // A box's lines move with it if it was slid.
      const sx = c.ux * (c.slid || 0), sz = c.uz * (c.slid || 0);
      for (const quad of c.data.borders) push(listFor(`line:${surface}`, surface, white), quad.map(([x, z]) => [x + sx, z + sz, 0, 0]), c.x, c.z, true);
    } else if (c.kind === "word") {
      // Foot towards the driver (canvas bottom, v 0); the driver's left (u 0) is left of travel.
      const lx = c.uz, lz = -c.ux;
      const corner = (along, across, u, v) => [c.x + c.ux * along * c.along + lx * across * c.across,
        c.z + c.uz * along * c.along + lz * across * c.across, u, v];
      push(listFor(`word:${c.text}`, surface, () => (c.text === "BUS STOP" ? busStopText() : roadWordMaterial(c.text))),
        [corner(-1, 1, 0, 0), corner(-1, -1, 1, 0), corner(1, -1, 1, 1), corner(1, 1, 0, 1)], c.x, c.z);
    }
  }
  for (const list of lists.values()) {
    if (!list.pos.length) continue;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(list.pos, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(list.uv, 2));
    geometry.setAttribute("clipAt", new THREE.Float32BufferAttribute(list.at, 2));
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    const material = list.material();
    material.userData.wholeClip = true;
    if (typeof kbMarkRoadPaint === "function") kbMarkRoadPaint(material, "road-paint-fine");
    const mesh = new THREE.Mesh(geometry, material);
    mesh.userData = { surface: list.surface, liftedOntoGround: true,
      source: list.surface === "furniture:bus_zone" ? "gtfs+sfmta_stop_type" : "junction_control+drawn_crossings+sfmta_stop_signs" };
    groups.furniture.add(mesh);
  }
  const report = paintLibrary ? paintLibrary.settlementReport(settled) : { laid: {}, refused: {} };
  streetPaintStats.settled = report;
  streetPaintStats.refused = settled.refused.map((c) => ({ id: c.id, kind: c.kind, why: c.why, by: c.by, x: c.x, z: c.z }));
  streetPaintStats.laid = settled.laid.filter((c) => !c.fixed).map((c) => ({ id: c.id, kind: c.kind, text: c.text, x: c.x, z: c.z, slid: c.slid || 0,
    ...(c.kind === "bar" ? { corners: c.data?.corners } : {}) }));
  return report;
}
//: What the plan laid and refused on this page, for the console and the headless audit.
const streetPaintStats = { settled: null, laid: [], refused: [], city: null };
window.kerbsideStreetPaint = () => ({ ...streetPaintStats });

// ---- no sign inside another, and none on a crossing ----
//
// A plate is a vertical rectangle: the line it runs along in plan, and its bottom and top.
// Plates on one post are stacked one under another whatever way each faces -- two plates at
// one height on one pole stood inside each other wherever their facings crossed -- and every
// plate is checked against the plates already standing near it before it is drawn.
const SIGN_CELL_M = 3.0;
//: Two plates nearer than this in plan, at heights that overlap, are one inside the other.
const SIGN_PLATE_CLEAR_M = 0.03;
//: A post keeps this far off a crossing's paint and off a kerb ramp and its warning pad.
const SIGN_CROSSING_CLEAR_M = 0.3;
//: The lowest a plate goes on its post: below this a sign is at a pedestrian's knees.
const PLATE_MIN_BOTTOM_M = 0.9;
//: A street-name blade's two faces either side of the post they are fixed to the top of.
const BLADE_FACE_OFFSET_M = 0.03;
//: The bottom of the lowest blade on a signal pole: under the signal head, above a lorry.
const SIGNAL_BLADE_BOTTOM_M = 3.0;
//: The signal head's box on its pole (addTrafficSignalHeads): middle and height, width.
const SIGNAL_HEAD_MID_M = 4.18;
const SIGNAL_HEAD_H_M = 0.98;
const SIGNAL_HEAD_W_M = 0.38;
//: A signal pole's radius (addTrafficSignalHeads draws it 0.075 m, a fifth wider at its foot).
const SIGNAL_POLE_R_M = 0.075;
let signPlateGrid = new Map();
//: Every plate put up: where, which way it faces, what it says (for tools/dev/island_audit).
var SIGN_PLATES_LAID = [];
const signStats = { plates: 0, blades: 0, cornerJunctions: 0, cornerPosts: 0, lowered: 0,
  overflowPosts: 0, dropped: 0, droppedPanels: 0, movedOffCrossing: 0, droppedOnCrossing: 0,
  clashes: 0, onCrossing: 0 };
window.kerbsideSigns = () => ({ ...signStats });

//: The gap between two segments in plan; zero where they cross.
function segmentGap2D(a0x, a0z, a1x, a1z, b0x, b0z, b1x, b1z) {
  const side = (px, pz, qx, qz, rx, rz) => (qx - px) * (rz - pz) - (qz - pz) * (rx - px);
  const d1 = side(a0x, a0z, a1x, a1z, b0x, b0z), d2 = side(a0x, a0z, a1x, a1z, b1x, b1z);
  const d3 = side(b0x, b0z, b1x, b1z, a0x, a0z), d4 = side(b0x, b0z, b1x, b1z, a1x, a1z);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0;
  return Math.sqrt(Math.min(
    distanceToSegmentSquared(a0x, a0z, b0x, b0z, b1x, b1z),
    distanceToSegmentSquared(a1x, a1z, b0x, b0z, b1x, b1z),
    distanceToSegmentSquared(b0x, b0z, a0x, a0z, a1x, a1z),
    distanceToSegmentSquared(b1x, b1z, a0x, a0z, a1x, a1z)));
}
//: A plate of width ``w`` whose middle is at (cx, cz), facing ``yaw``, from bottom to top.
function plateRect(post, cx, cz, yaw, w, bottom, top) {
  const rx = Math.cos(yaw), rz = -Math.sin(yaw), hw = w / 2;
  return { post, cx, cz, x0: cx - rx * hw, z0: cz - rz * hw, x1: cx + rx * hw, z1: cz + rz * hw,
    bottom, top };
}
//: Whether two plates would stand in each other. Two on one post never share a height, so
//: no two of them are ever at the same elevation, whichever ways they face.
function platesMeet(a, b) {
  if (a.bottom >= b.top || b.bottom >= a.top) return false;
  if (a.post !== null && a.post === b.post) return true;
  return segmentGap2D(a.x0, a.z0, a.x1, a.z1, b.x0, b.z0, b.x1, b.z1) < SIGN_PLATE_CLEAR_M;
}
//: The cells a plate's run touches, widened by the clearance so two plates that nearly touch
//: across a cell's edge still share one.
function signCellsOf(rect) {
  const keys = [], m = SIGN_PLATE_CLEAR_M;
  for (let gx = Math.floor((Math.min(rect.x0, rect.x1) - m) / SIGN_CELL_M); gx <= Math.floor((Math.max(rect.x0, rect.x1) + m) / SIGN_CELL_M); gx += 1) {
    for (let gz = Math.floor((Math.min(rect.z0, rect.z1) - m) / SIGN_CELL_M); gz <= Math.floor((Math.max(rect.z0, rect.z1) + m) / SIGN_CELL_M); gz += 1) keys.push(`${gx}:${gz}`);
  }
  return keys;
}
//: The first standing plate this one would meet, or null: every plate on its own post first,
//: wherever its run lies, then every plate near it.
function plateClash(rect) {
  for (const other of rect.post?.plates || []) if (platesMeet(rect, other)) return other;
  for (const key of signCellsOf(rect)) {
    for (const other of signPlateGrid.get(key) || []) if (platesMeet(rect, other)) return other;
  }
  return null;
}
function registerPlate(rect) {
  if (rect.post) (rect.post.plates || (rect.post.plates = [])).push(rect);
  for (const key of signCellsOf(rect)) {
    let bucket = signPlateGrid.get(key);
    if (!bucket) signPlateGrid.set(key, bucket = []);
    bucket.push(rect);
  }
  return rect;
}
//: A plate placed as high as ``top`` allows and lowered under anything it would meet; null
//: when it would have to go below ``floor``.
function placePlate(post, cx, cz, yaw, w, h, top, floor) {
  for (let tries = 0; tries < 12; tries += 1) {
    if (top - h < floor) return null;
    const rect = plateRect(post, cx, cz, yaw, w, top - h, top);
    const other = plateClash(rect);
    if (!other) return registerPlate(rect);
    top = other.bottom - PLATE_GAP_M;
    signStats.lowered += 1;
  }
  return null;
}

//: The top of the highest plate a sign post carries: a corner's post is as tall as what is on it
//: (San Francisco's run to about 4.3 m), before a second post is stood beside it.
const PLATE_MAX_TOP_M = 4.3;
//: A plate that does not fit under the others on its post, above them: from ``bottom`` up, over
//: anything it would meet; null when its top would pass ``ceiling``.
function placePlateAbove(post, cx, cz, yaw, w, h, bottom, ceiling) {
  for (let tries = 0; tries < 12; tries += 1) {
    if (bottom + h > ceiling) return null;
    const rect = plateRect(post, cx, cz, yaw, w, bottom, bottom + h);
    const other = plateClash(rect);
    if (!other) { signStats.raised = (signStats.raised || 0) + 1; return registerPlate(rect); }
    bottom = other.top + PLATE_GAP_M;
  }
  return null;
}
//: Sign posts moved onto the walk, an island or a stop's kerb can come to stand beside each
//: other after the inventory's points were joined: those a shared pole's reach apart on the same
//: ground are one post, holding what both held. A post with the Muni flag keeps its place (the
//: flag is at the kerb); otherwise the earlier one does (a stop sign's, surveyed the best).
function shareSignPosts(posts) {
  const cell = PLATE_SAME_POST_M, grid = new Map(), key = (i, j) => `${i}:${j}`;
  const holds = (post) => post.rows.some((row) => plateStyleFor(row.item) === "muni_flag");
  const gone = new Set();
  for (const post of posts) {
    if (post.kind !== "sign" || post.signal || !post.anchor) continue;
    const i = Math.floor(post.anchor.x / cell), j = Math.floor(post.anchor.z / cell);
    let into = null, best = PLATE_SAME_POST_M;
    for (let a = -1; a <= 1; a += 1) for (let b = -1; b <= 1; b += 1) {
      for (const other of grid.get(key(i + a, j + b)) || []) {
        const d = Math.hypot(other.anchor.x - post.anchor.x, other.anchor.z - post.anchor.z);
        if (d <= best && samePostGround(other.anchor, post.anchor)) { into = other; best = d; }
      }
    }
    if (into) {
      if (holds(post) && !holds(into)) { into.anchor = post.anchor; into.raw = post.raw; }
      into.rows.push(...post.rows);
      gone.add(post);
      continue;
    }
    const k = key(i, j);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(post);
  }
  for (let k = posts.length - 1; k >= 0; k -= 1) if (gone.has(posts[k])) posts.splice(k, 1);
  signStats.shared = (signStats.shared || 0) + gone.size;
  return gone.size;
}

//: A kerb ramp and its warning pad, as one quadrilateral: the pad's street edge, then back
//: across the ramp to its flared footway edge (addTactileWarningPad).
function rampFootprint(c) {
  const [c0, c1, c2, c3] = c;
  const width = Math.hypot(c1[0] - c0[0], c1[1] - c0[1]) || 1;
  const depth = Math.hypot(c3[0] - c0[0], c3[1] - c0[1]) || 1;
  const ax = (c1[0] - c0[0]) / width, az = (c1[1] - c0[1]) / width;
  const ox = (c3[0] - c0[0]) / depth, oz = (c3[1] - c0[1]) / depth;
  const back = Math.max(0, CURB_RAMP_DEPTH_M - depth), flare = CURB_RAMP_FLARE_M;
  return [c0, c1, [c2[0] + ax * flare + ox * back, c2[1] + az * flare + oz * back],
    [c3[0] - ax * flare + ox * back, c3[1] - az * flare + oz * back]];
}
let rampGrid = null;
function rampGridNow() {
  if (rampGrid && rampGrid.count === tactileWarningPads.length) return rampGrid;
  rampGrid = new Map();
  rampGrid.count = tactileWarningPads.length;
  for (const pad of tactileWarningPads) {
    const ring = rampFootprint(pad);
    const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
    for (let gx = Math.floor(Math.min(...xs) / 4); gx <= Math.floor(Math.max(...xs) / 4); gx += 1) {
      for (let gz = Math.floor(Math.min(...zs) / 4); gz <= Math.floor(Math.max(...zs) / 4); gz += 1) {
        const key = `${gx}:${gz}`;
        if (!rampGrid.has(key)) rampGrid.set(key, []);
        rampGrid.get(key).push(ring);
      }
    }
  }
  return rampGrid;
}
//: Whether a post at (x, z) would stand on a crossing's paint or on a kerb ramp's warning
//: pad (or the ramp itself), or within SIGN_CROSSING_CLEAR_M of either.
function onCrossingGround(x, z, clear = SIGN_CROSSING_CLEAR_M) {
  const grid = rampGridNow();
  for (let dx = -1; dx <= 1; dx += 1) {
    for (let dz = -1; dz <= 1; dz += 1) {
      for (const ring of grid.get(`${Math.floor(x / 4) + dx}:${Math.floor(z / 4) + dz}`) || []) {
        if (pointInRing(x, z, ring)) return true;
        for (let i = 0; i < ring.length; i += 1) {
          const a = ring[i], b = ring[(i + 1) % ring.length];
          if (distanceToSegmentSquared(x, z, a[0], a[1], b[0], b[1]) < clear * clear) return true;
        }
      }
    }
  }
  const cx = Math.floor(x / CROSSING_DEDUPE_CELL_M), cz = Math.floor(z / CROSSING_DEDUPE_CELL_M);
  for (let dx = -5; dx <= 5; dx += 1) {
    for (let dz = -5; dz <= 5; dz += 1) {
      for (const pose of crossingDrawGrid.get(`${cx + dx}:${cz + dz}`) || []) {
        const c = Math.cos(pose.bearing), s = Math.sin(pose.bearing);
        const along = (x - pose.x) * c + (z - pose.z) * s;
        const across = -(x - pose.x) * s + (z - pose.z) * c;
        if (Math.abs(along) <= pose.length / 2 + clear && Math.abs(across) <= (pose.width || 3.7) / 2 + clear) return true;
      }
    }
  }
  return false;
}
//: The nearest ground within ``reach`` of (x, z) a post may stand on, or null.
function clearPostSpot(x, z, reach = 3.0) {
  if (!onCrossingGround(x, z)) return { x, z };
  for (let r = 0.5; r <= reach + 1e-6; r += 0.5) {
    for (let k = 0; k < 16; k += 1) {
      const a = k * Math.PI / 8;
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (insideCarriageway(px, pz, 0.1) || insideJunctionBox(px, pz) || buildingAt(px, pz)) continue;
      if (!onCrossingGround(px, pz)) return { x: px, z: pz };
    }
  }
  return null;
}

//: A street's name as its blade says it: "Hyde Street" is HYDE ST.
const BLADE_SUFFIXES = { STREET: "ST", AVENUE: "AVE", BOULEVARD: "BLVD", PLACE: "PL", DRIVE: "DR",
  ROAD: "RD", LANE: "LN", TERRACE: "TER", COURT: "CT", ALLEY: "ALY", HIGHWAY: "HWY", PARKWAY: "PKWY",
  EXPRESSWAY: "EXPY", CIRCLE: "CIR", SQUARE: "SQ" };
function bladeName(way) {
  const name = String(way && way.name || "").trim().toUpperCase();
  if (!name) return "";
  const words = name.split(/\s+/);
  const last = words[words.length - 1];
  if (BLADE_SUFFIXES[last]) words[words.length - 1] = BLADE_SUFFIXES[last];
  return words.join(" ");
}
//: Each junction of two differently named streets: one post on one corner and a blade for
//: each street, each blade running the way its street runs. Inferred from the streets.
function cornerStreetNameSigns() {
  if (!junctionVertexGrid) indexJunctionVertices();
  // Where two differently named streets meet: a vertex of one with a vertex of the other within
  // a few metres. Each street is recentred on its own kerbs, so the node they shared in the map
  // is seldom one point any more.
  const meets = [];
  for (const [key, bucket] of junctionVertexGrid) {
    const [cx, cz] = key.split(":").map(Number);
    for (const v of bucket) {
      const name = bladeName(v.way);
      if (!name) continue;
      let met = false;
      for (let dx = -1; dx <= 1 && !met; dx += 1) {
        for (let dz = -1; dz <= 1 && !met; dz += 1) {
          for (const o of junctionVertexGrid.get(`${cx + dx}:${cz + dz}`) || []) {
            if (o.way === v.way || Math.abs(o.x - v.x) > 3 || Math.abs(o.z - v.z) > 3) continue;
            const other = bladeName(o.way);
            if (other && other !== name) { met = true; break; }
          }
        }
      }
      if (met) meets.push(v);
    }
  }
  const done = new Map();
  const near = (x, z) => {
    for (let dx = -1; dx <= 1; dx += 1) for (let dz = -1; dz <= 1; dz += 1) {
      for (const [px, pz] of done.get(`${Math.floor(x / 20) + dx}:${Math.floor(z / 20) + dz}`) || []) {
        if (Math.hypot(px - x, pz - z) < 20) return true;
      }
    }
    return false;
  };
  const out = [];
  for (const m of meets) {
    if (near(m.x, m.z)) continue;
    const legs = approachLegs(m.x, m.z, 4).filter((l) => bladeName(l.way));
    if (new Set(legs.map((l) => bladeName(l.way))).size < 2) continue;
    const cell = `${Math.floor(m.x / 20)}:${Math.floor(m.z / 20)}`;
    if (!done.has(cell)) done.set(cell, []);
    done.get(cell).push([m.x, m.z]);
    signStats.cornerJunctions += 1;
    const junction = { x: m.x, z: m.z };
    legs.sort((a, b) => a.bearing - b.bearing);
    for (const leg of legs) {
      const other = legs.find((l) => bladeName(l.way) !== bladeName(leg.way));
      const spot = approachPlacement(junction, leg, legs);
      if (!spot || !other) continue;
      const [lon, lat] = lonLatFromXZ(spot.x, spot.z);
      const id = `corner:${Math.round(m.x)}:${Math.round(m.z)}`;
      // A blade runs along its street: its face is square to the street's direction.
      for (const [i, l] of [leg, other].entries()) {
        out.push({ id: `${id}:${i}`, p: [lon, lat], sign_kind: "street_name", label: bladeName(l.way),
          bearing: Math.atan2(l.uz, -l.ux) * 180 / Math.PI, tags: { SIGN_CATEGORY: "STREET NAME" },
          geometry_basis: "inferred_junction_corner", blade: i });
      }
      signStats.cornerPosts += 1;
      break;
    }
  }
  return out;
}

//: One face of a plate: a quad reading ``slot`` from ``sink``, facing ``yaw``.
function plateQuad(sink, slot, cx, cz, yaw, bottom, top, mirrored = false) {
  const rx = Math.cos(yaw), rz = -Math.sin(yaw), hw = slot.w / 2;
  const s = mirrored ? -1 : 1;
  const base = sink.positions.length / 3;
  const corners = [[cx - s * rx * hw, bottom, cz - s * rz * hw], [cx + s * rx * hw, bottom, cz + s * rz * hw],
    [cx + s * rx * hw, top, cz + s * rz * hw], [cx - s * rx * hw, top, cz - s * rz * hw]];
  const uv = mirrored
    ? [[slot.u1, slot.v0], [slot.u0, slot.v0], [slot.u0, slot.v1], [slot.u1, slot.v1]]
    : [[slot.u0, slot.v0], [slot.u1, slot.v0], [slot.u1, slot.v1], [slot.u0, slot.v1]];
  for (let i = 0; i < 4; i += 1) {
    sink.positions.push(corners[i][0], corners[i][1], corners[i][2]);
    sink.uvs.push(uv[i][0], uv[i][1]);
    sink.colours.push(1, 1, 1);
  }
  sink.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

//: One sign to a message, a street and a way of facing. The inventory, OpenStreetMap and the
//: approaches inferred at each junction each put plates up, and the city records a replaced
//: sign beside the old one: two SPEED LIMIT plates, 25 and 20, faced southbound traffic on
//: Fillmore a pole apart (2026-11-26). Two plates with the same legend for the same street,
//: facing the same way (within SIGN_SAME_FACING_DEG), are one within SIGN_SAME_M; speed limits
//: for the same street and way within SPEED_LIMIT_SAME_M are one whatever their numbers, the
//: lower kept. The street is the carriageway the plate faces, SIGN_FACES_ROAD_M in front of it.
//: A pole left holding nothing is not put up.
const SIGN_SAME_M = 15, SPEED_LIMIT_SAME_M = 60, SIGN_SAME_FACING_DEG = 35, SIGN_FACES_ROAD_M = 2.5;
const signDuplicateStats = { plates: 0, speedLimits: 0, poles: 0 };
function plateStreetKey(x, z, yaw) {
  const px = x + Math.sin(yaw) * SIGN_FACES_ROAD_M, pz = z + Math.cos(yaw) * SIGN_FACES_ROAD_M;
  const hit = typeof carriagewaySourceAt === "function" ? carriagewaySourceAt(px, pz, 1.0) : null;
  const way = hit && hit.source;
  if (!way) return null;
  return String(way.name || way.osm_id || "").toUpperCase() || null;
}
function speedLimitValue(label) {
  const m = /SPEED LIMIT\D*(\d{1,2})/i.exec(String(label || ""));
  return m ? Number(m[1]) : null;
}
function dropDuplicatePlates(posts) {
  const seen = [];
  const cosSame = Math.cos(SIGN_SAME_FACING_DEG * Math.PI / 180);
  for (const post of posts) {
    if (post.kind !== "sign") continue;
    for (const row of post.rows) {
      const style = plateStyleFor(row.item);
      if (style === "street_name") continue;
      const yaw = furnitureBearing(row.item, row.index, post.anchor);
      const street = plateStreetKey(post.anchor.x, post.anchor.z, yaw);
      if (!street) continue;
      const speed = style === "speed_limit" ? speedLimitValue(row.item.label) : null;
      seen.push({ post, row, style, legend: plateLegend(row.item.label), yaw, street, speed,
        x: post.anchor.x, z: post.anchor.z });
    }
  }
  // Lower speed limits first, so the lower is the one kept; otherwise in the order put up.
  const order = seen.map((p, i) => [p, i]).sort((a, b) => ((a[0].speed ?? 0) - (b[0].speed ?? 0)) || (a[1] - b[1]));
  const kept = [], drop = new Set();
  for (const [p] of order) {
    const twin = kept.find((q) => q.street === p.street
      && Math.cos(q.yaw - p.yaw) > cosSame
      && (p.speed !== null && q.speed !== null
        ? Math.hypot(q.x - p.x, q.z - p.z) < SPEED_LIMIT_SAME_M
        : q.style === p.style && q.legend === p.legend && Math.hypot(q.x - p.x, q.z - p.z) < SIGN_SAME_M));
    if (twin) {
      drop.add(p.row);
      if (p.speed !== null) signDuplicateStats.speedLimits += 1; else signDuplicateStats.plates += 1;
    } else kept.push(p);
  }
  if (!drop.size) return;
  for (let k = posts.length - 1; k >= 0; k -= 1) {
    const post = posts[k];
    if (post.kind !== "sign") continue;
    const before = post.rows.length;
    post.rows = post.rows.filter((row) => !drop.has(row));
    if (before && !post.rows.length && !post.signal) { posts.splice(k, 1); signDuplicateStats.poles += 1; }
  }
}
window.kerbsideSignDuplicates = () => ({ ...signDuplicateStats });

//: Whether two plates' spots can be one pole: nothing but pavement between them -- no roadway,
//: no building, no junction's box along the line from one to the other.
function samePostGround(a, b) {
  const d = Math.hypot(b.x - a.x, b.z - a.z);
  if (d < 0.6) return true;
  for (const t of [0.25, 0.5, 0.75]) {
    const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
    if (insideCarriageway(x, z, 0) || (typeof buildingAt === "function" && buildingAt(x, z))
      || (typeof insideJunctionBox === "function" && insideJunctionBox(x, z))) return false;
  }
  return true;
}
function addOfficialSignPlates(records, signalHeads = []) {
  // Every sign on its post, the plates stacked where several share one.
  signPlateGrid = new Map();
  drawnStopFlags.length = 0;
  const seenFaces = new Set();
  const anchors = records.map((item, index) => ({ item, index, anchor: furnitureAnchor(item) }))
    .filter((row) => {
      if (!row.anchor) return false;
      if (!signRecordStands(row.item)) { signStats.notStanding = (signStats.notStanding || 0) + 1; return false; }
      const key = `${itemFaceKey(row.item)}:${row.item.p.join(",")}`;
      if (seenFaces.has(key)) return false;
      seenFaces.add(key);
      return true;
    });
  // One post per point: rows within PLATE_SAME_POST_M of an earlier one join it. A signal
  // pole is a post already standing, and a sign beside one is fixed to it. The stop signs are
  // filed first, so a corner's pole stands where its stop sign was surveyed (the inventory of
  // stop signs is the more exact of the two), and the plates round it join that pole.
  anchors.sort((a, b) => (a.item.sign_kind === "stop" ? 0 : 1) - (b.item.sign_kind === "stop" ? 0 : 1) || a.index - b.index);
  const cell = 3.0;
  const grid = new Map();
  const posts = [];
  const file = (post) => {
    const key = `${Math.floor(post.anchor.x / cell)}:${Math.floor(post.anchor.z / cell)}`;
    let bucket = grid.get(key);
    if (!bucket) grid.set(key, bucket = []);
    bucket.push(post);
  };
  for (const head of signalHeads) {
    const post = { anchor: { x: head.x, y: head.y, z: head.z }, raw: { x: head.x, z: head.z },
      rows: [], kind: "sign", signal: head };
    posts.push(post);
    file(post);
    // The head itself stands on the pole: nothing is drawn through it.
    registerPlate(plateRect(post, head.x, head.z, head.yaw, SIGNAL_HEAD_W_M,
      head.y + SIGNAL_HEAD_MID_M - SIGNAL_HEAD_H_M / 2, head.y + SIGNAL_HEAD_MID_M + SIGNAL_HEAD_H_M / 2));
  }
  for (const row of anchors) {
    const kind = plateAssetKind(row.item);
    // Where the inventory put it, as well as where it was carried to: two plates the city
    // recorded a metre apart belong on one pole even when one of them had to be moved off
    // the roadway and the other did not.
    const [rx0, ry0] = xy(row.item.p[0], row.item.p[1]);
    row.raw = { x: rx0, z: -ry0 };
    let post = null;
    if (kind === "sign") {
      for (let dx = -1; dx <= 1 && !post; dx += 1) {
        for (let dz = -1; dz <= 1 && !post; dz += 1) {
          for (const other of grid.get(`${Math.floor(row.anchor.x / cell) + dx}:${Math.floor(row.anchor.z / cell) + dz}`) || []) {
            if (other.kind !== "sign") continue;
            const near = Math.hypot(other.anchor.x - row.anchor.x, other.anchor.z - row.anchor.z) <= PLATE_SAME_POST_M
              || Math.hypot(other.raw.x - row.raw.x, other.raw.z - row.raw.z) <= PLATE_SAME_POST_M;
            if (near && samePostGround(other.anchor, row.anchor)) { post = other; break; }
          }
        }
      }
    }
    if (post) { post.rows.push(row); continue; }
    post = { anchor: row.anchor, raw: row.raw, rows: [row], kind };
    if (kind === "sign") {
      // Not on a crossing's paint, nor on the kerb ramp at its end: the nearest clear ground.
      const clear = clearPostSpot(row.anchor.x, row.anchor.z);
      if (!clear) { signStats.droppedOnCrossing += 1; continue; }
      if (clear.x !== row.anchor.x || clear.z !== row.anchor.z) {
        const top = pavementTopAt(clear.x, clear.z);
        post.anchor = { x: clear.x, z: clear.z,
          y: (top === undefined ? ROAD_TOP_M + KERB_FALLBACK : top) + groundLiftAt(clear.x, clear.z) };
        signStats.movedOffCrossing += 1;
      }
    }
    posts.push(post);
    file(post);
  }
  // A pole with the Muni flag on it stands on a pavement or the stop's island, never in the road
  // (onStopFlagGround, module 19): a sign post is moved there with all it holds; on a signal's
  // pole in the road, the flag goes on a pole of its own there.
  if (typeof stopFlagGroundNear === "function") {
    for (const post of posts.slice()) {
      const flags = post.rows.filter((row) => plateStyleFor(row.item) === "muni_flag");
      if (!flags.length) continue;
      // (To the pavement's edge even from a spot that is pavement already: the flag is at the
      // kerb. A signal's pole on the pavement keeps its flag where it stands.)
      const here = onStopFlagGround(post.anchor.x, post.anchor.z);
      const spot = stopFlagGroundNear(post.anchor.x, post.anchor.z);
      if (here && (post.signal || !spot || Math.hypot(spot.x - post.anchor.x, spot.z - post.anchor.z) < 0.6)) continue;
      if (!post.signal && spot) { post.anchor = spot; stopFlagGroundStats.moved += 1; continue; }
      post.rows = post.rows.filter((row) => !flags.includes(row));
      if (!post.rows.length && !post.signal) posts.splice(posts.indexOf(post), 1);
      if (!spot) { stopFlagGroundStats.dropped += flags.length; continue; }
      posts.push({ anchor: spot, raw: { x: spot.x, z: spot.z }, rows: flags, kind: "sign" });
      stopFlagGroundStats.moved += 1;
    }
  }
  dropDuplicatePlates(posts);
  // Every sign post stands on drawn paving or a drawn island (docs/111): one the inventory put
  // in a gap between them -- a planting strip the walk does not cover, the edge of a yard, a
  // hand's breadth into the road -- is stood on the nearest paving or island within 6 m, off the
  // carriageway, a crossing and any building. One with no paving or island that near is not a
  // street sign where the inventory says (a record placed in a yard, a lot, a park's lawn, or
  // its kerb not drawn): it is not drawn (signStats.droppedOffWalk). (A signal draws its own
  // pole where it stands.)
  for (const post of posts.slice()) {
    if (post.signal || post.kind === "bike_rack" || post.kind === "delineator" || post.kind === "lantern" || !post.anchor) continue;
    const { x, z } = post.anchor;
    if (signGroundHolds(x, z)) continue;
    const best = signWalkNear(x, z, 6.0);
    if (!best) {
      // A street with no pavement drawn (a park's edge, a lot): the post stands off the road where
      // it is, or within 3 m, on a concrete footing of its own (signFootings) -- not in the road.
      const foot = signWalkNear(x, z, 3.0, (px, pz) => !insideCarriageway(px, pz, -0.3) && !buildingAt(px, pz) && !onCrossingGround(px, pz));
      if (foot) {
        signFootings.push(foot);
        post.anchor = { ...post.anchor, x: foot[0], z: foot[1], y: ROAD_TOP_M + SIGN_FOOTING_M + groundLiftAt(foot[0], foot[1]) };
        signStats.onFooting = (signStats.onFooting || 0) + 1;
        continue;
      }
      posts.splice(posts.indexOf(post), 1);
      signStats.droppedOffWalk = (signStats.droppedOffWalk || 0) + 1;
      (signStats.droppedOffWalkAt ||= []).length < 40 && signStats.droppedOffWalkAt.push([+x.toFixed(1), +z.toFixed(1), (post.rows || []).map((r) => r.item?.label || r.item?.kind || "").slice(0, 2).join(" / ")]);
      continue;
    }
    const top = pavementTopAt(best[0], best[1]);
    post.anchor = { ...post.anchor, x: best[0], z: best[1], y: (top === undefined ? ROAD_TOP_M + KERB_FALLBACK : top) + groundLiftAt(best[0], best[1]) };
    signStats.movedOntoWalk = (signStats.movedOntoWalk || 0) + 1;
  }
  // Each post as the islands built leave the street (module 15 kbTransfer, docs/135a): on an
  // island, a hand in from its kerb; on the roadway beside one, or where one was said to be and is
  // not, onto it; on the roadway with none near, onto the nearest walk within 6 m, or not put up.
  if (typeof kbTransfer === "function") for (const post of posts.slice()) {
    if (post.signal || !post.anchor) continue;
    const t = kbTransfer(post.anchor.x, post.anchor.z);
    if (!t || (t.island && !t.moved)) continue;
    let spot = t.island ? [t.x, t.z] : signWalkNear(post.anchor.x, post.anchor.z, 6.0, (px, pz) => signGroundHolds(px, pz) && !kbRoadwayAt(px, pz) && !buildingAt(px, pz) && !onCrossingGround(px, pz));
    if (!spot) { posts.splice(posts.indexOf(post), 1); kbTransferStats.postsDropped += 1; continue; }
    const top = typeof pavementSurfaceAt === "function" ? pavementSurfaceAt(spot[0], spot[1]) : null;
    post.anchor = { ...post.anchor, x: spot[0], z: spot[1], y: (top ?? pavementTopAt(spot[0], spot[1]) ?? ROAD_TOP_M + KERB_FALLBACK) + groundLiftAt(spot[0], spot[1]) };
    kbTransferStats.postsMoved += 1;
  }
  shareSignPosts(posts);
  signStats.footings = drawSignFootings();
  // The backs read the same atlas for their outline and are painted over it in grey, so
  // they are sunk by atlas as the faces are.
  const backSinks = new Map();
  let signs = 0;
  const postsByHeight = new Map();
  const racks = [];
  const delineators = [];
  const lanterns = [];
  const quad = plateQuad;
  // A post holds what fits on it between the panel height and a pedestrian's knee; what does
  // not goes on a second post beside it along the kerb, as the city puts up a second pole.
  const overflowSpot = (post, yaw) => {
    const ax = Math.cos(yaw), az = -Math.sin(yaw);
    for (const d of [1.4, -1.4, 2.0, -2.0, 2.7, -2.7]) {
      const x = post.anchor.x + ax * d, z = post.anchor.z + az * d;
      if (insideCarriageway(x, z, 0.1) || insideJunctionBox(x, z) || buildingAt(x, z) || onCrossingGround(x, z)) continue;
      const top = pavementTopAt(x, z);
      return { x, z, y: (top === undefined ? ROAD_TOP_M + KERB_FALLBACK : top) + groundLiftAt(x, z) };
    }
    return null;
  };
  for (let k = 0; k < posts.length; k += 1) {
    const post = posts[k];
    if (post.kind === "bike_rack") { racks.push(post); continue; }
    if (post.kind === "delineator") { delineators.push(post); continue; }
    if (post.kind === "lantern") { lanterns.push(post); continue; }
    // Stop first, then the rest, top down; the street-name blades go on top of the post.
    const order = { stop: 0 };
    post.rows.sort((a, b) => (order[plateStyleFor(a.item)] ?? 2) - (order[plateStyleFor(b.item)] ?? 2));
    const blades = post.rows.filter((row) => plateStyleFor(row.item) === "street_name")
      .sort((a, b) => (a.item.blade ?? 0) - (b.item.blade ?? 0));
    // The same plate twice on one pole, facing the same way, is one plate recorded twice: the
    // inventory and OpenStreetMap both, or two survey passes. It was drawn twice, stacked.
    const platesHere = new Set();
    let top = post.anchor.y + FURNITURE_PANEL_BOTTOM_M;
    let first = true;
    let highest = post.anchor.y + FURNITURE_PANEL_BOTTOM_M;
    const overflow = [];
    let overflowYaw = 0;
    for (const row of post.rows) {
      if (plateStyleFor(row.item) === "street_name") continue;
      const slot = plateSlot(row.item);
      // (On an island built: turned to the traffic coming at it, module 15 kbIslandPlateYaw.)
      const yaw0 = furnitureBearing(row.item, row.index, post.anchor);
      const yaw = typeof kbIslandPlateYaw === "function" && !post.signal ? kbIslandPlateYaw(post.anchor.x, post.anchor.z, yaw0, slot.style, row.item.label) : yaw0;
      const same = `${slot.style}|${plateLegend(row.item.label)}|${Math.round(yaw * 12 / Math.PI)}`;
      if (platesHere.has(same)) continue;
      platesHere.add(same);
      if (first) top += slot.h;
      first = false;
      const nx = Math.sin(yaw), nz = Math.cos(yaw);
      // On a signal's pole (0.075 m, thicker than a sign post) the plate stands off the pole's
      // own face: at the sign post's 5 cm the pole ran down the middle of it.
      const standoff = post.signal ? SIGNAL_POLE_R_M + PLATE_STANDOFF_M : PLATE_STANDOFF_M;
      const cx = post.anchor.x + nx * standoff;
      const cz = post.anchor.z + nz * standoff;
      const under = placePlate(post, cx, cz, yaw, slot.w, slot.h, top, post.anchor.y + PLATE_MIN_BOTTOM_M);
      // (No room under the others: over them, on a taller post, before a second post.)
      const rect = under || (post.signal ? null
        : placePlateAbove(post, cx, cz, yaw, slot.w, slot.h, highest + PLATE_GAP_M, post.anchor.y + PLATE_MAX_TOP_M));
      if (!rect) {
        if (!overflow.length) overflowYaw = yaw;
        overflow.push(row);
        platesHere.delete(same);
        continue;
      }
      highest = Math.max(highest, rect.top);
      if (slot.style === "muni_flag") drawnStopFlags.push({ x: post.anchor.x, z: post.anchor.z, source: "sfmta_inventory" });
      if (SIGN_PLATES_LAID.length < 60000) SIGN_PLATES_LAID.push({ x: post.anchor.x, z: post.anchor.z, yaw, style: slot.style, label: String(row.item.label || "").slice(0, 40), signal: Boolean(post.signal) });
      quad(slot.atlas.sink, slot, cx, cz, yaw, rect.bottom, rect.top);
      // The back: aluminium, the same outline, a hair behind the face, wound the other way.
      const shadow = plateSilhouetteSlot(slot.style);
      let backSink = backSinks.get(shadow.atlas.index);
      if (!backSink) backSinks.set(shadow.atlas.index, backSink = newSink());
      quad(backSink, shadow, cx - nx * 0.004, cz - nz * 0.004, yaw, rect.bottom, rect.top, true);
      if (under) top = rect.bottom - PLATE_GAP_M;
      signs += 1;
      signStats.plates += 1;
    }
    if (overflow.length) {
      let spot = (post.depth || 0) < 3 ? overflowSpot(post, overflowYaw) : null;
      // (On the walk or an island too, as every post is: stood on the nearest within 1.5 m, or
      // its plates are not drawn.)
      if (spot && !signGroundHolds(spot.x, spot.z)) {
        const near = signWalkNear(spot.x, spot.z, 1.5);
        const top = near ? pavementTopAt(near[0], near[1]) : undefined;
        spot = near ? { ...spot, x: near[0], z: near[1], y: (top === undefined ? ROAD_TOP_M + KERB_FALLBACK : top) + groundLiftAt(near[0], near[1]) } : null;
      }
      if (spot) {
        const sibling = { anchor: spot, raw: { x: spot.x, z: spot.z }, rows: overflow, kind: "sign",
          depth: (post.depth || 0) + 1 };
        posts.push(sibling);
        signStats.overflowPosts += 1;
      } else signStats.dropped += overflow.length;
    }
    // The blades: on top of the post, above every plate on it, one over the other -- or on a
    // signal pole under its head. Each reads the same both sides, as a street blade does.
    let bladeBottom = post.signal ? post.anchor.y + SIGNAL_BLADE_BOTTOM_M
      : Math.max(post.anchor.y + FURNITURE_POST_H_M - 0.3, highest + PLATE_GAP_M);
    const namesHere = new Set();
    for (const row of blades) {
      const name = plateLegend(row.item.label);
      if (namesHere.has(name)) continue;
      namesHere.add(name);
      const slot = plateSlot(row.item);
      const yaw = furnitureBearing(row.item, row.index, post.anchor);
      // Upward only: a blade that would meet something is raised over it, never lowered
      // onto the plates under it.
      let rect = null;
      for (let tries = 0; tries < 6 && !rect; tries += 1) {
        const trial = plateRect(post, post.anchor.x, post.anchor.z, yaw, slot.w, bladeBottom, bladeBottom + slot.h);
        const other = plateClash(trial);
        if (!other) rect = registerPlate(trial);
        else bladeBottom = other.top + PLATE_GAP_M;
      }
      if (!rect) { signStats.dropped += 1; continue; }
      const nx = Math.sin(yaw), nz = Math.cos(yaw);
      // Clamped round a signal's pole, the faces either side of it rather than through it.
      const faceOff = post.signal ? SIGNAL_POLE_R_M * 1.2 + 0.01 : BLADE_FACE_OFFSET_M;
      quad(slot.atlas.sink, slot, post.anchor.x + nx * faceOff, post.anchor.z + nz * faceOff,
        yaw, rect.bottom, rect.top);
      quad(slot.atlas.sink, slot, post.anchor.x - nx * faceOff, post.anchor.z - nz * faceOff,
        yaw + Math.PI, rect.bottom, rect.top);
      bladeBottom = rect.top + PLATE_GAP_M;
      highest = Math.max(highest, rect.top);
      signs += 1;
      signStats.blades += 1;
    }
    if (post.signal) continue;                              // the signal draws its own pole
    // The post reaches the top of whatever is on it.
    const height = Math.max(FURNITURE_POST_H_M, Math.ceil((highest - post.anchor.y + 0.05) * 10) / 10);
    if (!postsByHeight.has(height)) postsByHeight.set(height, []);
    postsByHeight.get(height).push(post.anchor);
  }
  for (const atlas of plateAtlases) {
    const mesh = flushSink(atlas.sink, plateMaterial(atlas), "furniture:sign_plate");
    if (mesh) groups.furniture.add(mesh);
    atlas.sink = newSink();
  }
  for (const [index, backSink] of backSinks) {
    const material = new THREE.MeshStandardMaterial({
      map: plateAtlases[index].texture, transparent: true, alphaTest: 0.5,
      side: THREE.FrontSide, roughness: 0.6, metalness: 0.35,
    });
    const mesh = flushSink(backSink, material, "furniture:sign_back");
    if (mesh) groups.furniture.add(mesh);
  }
  // The posts, at the points, with the plates in front of them.
  let postCount = 0;
  for (const [height, list] of postsByHeight) postCount += addFurniturePostsAt(list, height, 0.026, 0x9aa1a3);
  // (For the check: posts standing with two or more others within 6 m -- a corner of poles.)
  {
    const all = [...postsByHeight.values()].flat(), grid = new Map(), key = (i, j) => i * 100003 + j;
    for (const p of all) { const k = key(Math.floor(p.x / 6), Math.floor(p.z / 6)); (grid.get(k) || grid.set(k, []).get(k)).push(p); }
    signStats.posts = all.length;
    signStats.crowded = all.filter((p) => {
      const i = Math.floor(p.x / 6), j = Math.floor(p.z / 6); let near = 0;
      for (let a = -1; a <= 1; a += 1) for (let b = -1; b <= 1; b += 1)
        for (const q of grid.get(key(i + a, j + b)) || []) if (q !== p && Math.hypot(q.x - p.x, q.z - p.z) < 6) near += 1;
      return near >= 2;
    }).length;
  }
  // (The inventory's racks are drawn with the city's own list of them: renderStreetFurniture.)
  inventoryRackAnchors = racks.map((p) => p.anchor);
  addFurniturePostsAt(delineators.map((p) => p.anchor), 1.1, 0.04, 0xf4f4f0);
  addFurniturePostsAt(lanterns.map((p) => p.anchor), 3.2, 0.05, 0x2f3436);
  return { signs, posts: postCount, racks: racks.length, delineators: delineators.length,
    spots: posts.filter((p) => p.kind === "sign" && !p.signal).map((p) => p.anchor) };
}

//: Points this close to a flag already up are the same stop: its pole holds the one flag.
const STOP_FLAG_SAME_M = 9;
//: Whether a stop's pole would stand by a flag already drawn (the inventory's, or another
//: agency's stop at the same kerb): one pole and one flag to a stop.
function stopFlagNear(x, z, reach = STOP_FLAG_SAME_M) {
  return drawnStopFlags.some((f) => Math.hypot(f.x - x, f.z - z) < reach);
}
//: The flags of the transit stops: on the face of each stop's pole, at the flag's height, in front
//: of the pole and not through it. A Muni stop's is the Muni flag with its routes; another
//: agency's is a plain BUS STOP plate. Each is a plate, placed against the plates standing.
function addStopFlags(records) {
  const sinks = new Map(), backs = new Map();
  let drawn = 0;
  records.forEach((item, index) => {
    // Whoever lists the stop, its flag is at the pavement's edge and never in the road (module
    // 19 stopFlagAnchor fixes the anchor there; a list that has not been through it is now).
    if (!item.fixedAnchor && typeof stopFlagAnchor === "function") {
      const spot = stopFlagAnchor(item);
      if (!spot) return;
      item.fixedAnchor = spot;
    }
    const anchor = furnitureAnchor(item);
    if (!anchor) return;
    const muni = /sfmta|muni/i.test(String(item.source || item.agency || "muni"));
    const sign = muni ? { label: "MUNI LOCAL (FLAG) BLUE", routes: item.routes || [], tags: {} }
      : { label: "BUS STOP", tags: {} };
    const slot = plateSlot(sign, muni ? "muni_flag" : "regulatory");
    const yaw = furnitureBearing(item, index, anchor);
    const nx = Math.sin(yaw), nz = Math.cos(yaw);
    const cx = anchor.x + nx * PLATE_STANDOFF_M, cz = anchor.z + nz * PLATE_STANDOFF_M;
    const rect = placePlate(null, cx, cz, yaw, slot.w, slot.h, anchor.y + FURNITURE_POST_H_M - 0.05,
      anchor.y + PLATE_MIN_BOTTOM_M);
    if (!rect) { signStats.droppedPanels += 1; return; }
    if (!sinks.has(slot.atlas.index)) sinks.set(slot.atlas.index, newSink());
    plateQuad(sinks.get(slot.atlas.index), slot, cx, cz, yaw, rect.bottom, rect.top);
    const shadow = plateSilhouetteSlot(slot.style);
    if (!backs.has(shadow.atlas.index)) backs.set(shadow.atlas.index, newSink());
    plateQuad(backs.get(shadow.atlas.index), shadow, cx - nx * 0.004, cz - nz * 0.004, yaw, rect.bottom, rect.top, true);
    drawnStopFlags.push({ x: anchor.x, z: anchor.z, source: item.source || "transit" });
    drawn += 1;
  });
  for (const [index, sink] of sinks) {
    const mesh = flushSink(sink, plateMaterial(plateAtlases[index]), "furniture:bus_stop");
    if (mesh) groups.furniture.add(mesh);
  }
  for (const [index, sink] of backs) {
    const mesh = flushSink(sink, new THREE.MeshStandardMaterial({ map: plateAtlases[index].texture, transparent: true,
      alphaTest: 0.5, side: THREE.FrontSide, roughness: 0.6, metalness: 0.35 }), "furniture:sign_back");
    if (mesh) groups.furniture.add(mesh);
  }
  return drawn;
}
window.kerbsideStopFlags = () => drawnStopFlags.map((f) => ({ ...f }));

//: The nearest spot within ``most`` m of (x, z) where a post holds (signGroundHolds), off the
//: carriageway, any crossing and any building: [x, z], or null.
function signWalkNear(x, z, most, holds = (px, pz) => signGroundHolds(px, pz) && !insideCarriageway(px, pz, 0.1) && !buildingAt(px, pz) && !onCrossingGround(px, pz)) {
  if (most >= 3.0 && holds(x, z)) return [x, z];
  for (const r of [0.25, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 4.0, 5.0, 6.0]) {
    if (r > most + 1e-6) break;
    for (let a = 0; a < 16; a += 1) {
      const px = x + Math.cos(a * Math.PI / 8) * r, pz = z + Math.sin(a * Math.PI / 8) * r;
      if (holds(px, pz)) return [px, pz];
    }
  }
  return null;
}
//: Posts on a street with no pavement drawn stand on a footing of their own: a 0.5 m square of
//: concrete, this high over the road's top (a kerb's footing poured flush with the verge).
const SIGN_FOOTING_M = 0.03, SIGN_FOOTING_HALF_M = 0.25;
const signFootings = [];
//: The footings as one mesh (each corner on the ground), once the posts are placed.
function drawSignFootings() {
  if (!signFootings.length) return 0;
  const position = [], uv = [], index = [], h = SIGN_FOOTING_HALF_M;
  for (const [x, z] of signFootings) {
    const base = position.length / 3;
    for (const [dx, dz] of [[-h, -h], [h, -h], [h, h], [-h, h]]) {
      position.push(x + dx, ROAD_TOP_M + SIGN_FOOTING_M + groundLiftAt(x + dx, z + dz), z + dz); uv.push((x + dx) / 1.5, (z + dz) / 1.5);
    }
    index.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, surfaceMaterial("walk", 0xffffff, 1.0));
  mesh.userData.surface = "sign_footing";
  mesh.userData.liftedOntoGround = true;
  groups.streets.add(mesh);
  return signFootings.length;
}
//: Whether a sign post at (x, z) stands on something drawn to hold it: paving, or an island.
function signGroundHolds(x, z) {
  // (Not where an island was said to be and is not: the roadway, though paved under it. Docs/135a.)
  if (typeof kbStaleIslandAt === "function" && kbStaleIslandAt(x, z)) return false;
  return pavementTopAt(x, z) !== undefined || (typeof surveyedIslandAt === "function" && Boolean(surveyedIslandAt(x, z)))
    || signFootings.some(([fx, fz]) => Math.abs(fx - x) <= SIGN_FOOTING_HALF_M && Math.abs(fz - z) <= SIGN_FOOTING_HALF_M);
}
//: The audit of what was drawn: any two plates that meet, and any post on a crossing. Both
//: must be zero; window.kerbsideSigns() reports them.
function auditSignPlates(postSpots) {
  let clashes = 0;
  const seen = new Set();
  for (const bucket of signPlateGrid.values()) {
    for (let i = 0; i < bucket.length; i += 1) {
      for (let j = i + 1; j < bucket.length; j += 1) {
        if (!platesMeet(bucket[i], bucket[j])) continue;
        const key = [bucket[i], bucket[j]].map((r) => `${r.cx.toFixed(2)},${r.cz.toFixed(2)},${r.bottom.toFixed(2)}`).sort().join("|");
        if (seen.has(key)) continue;
        seen.add(key);
        clashes += 1;
      }
    }
  }
  signStats.clashes = clashes;
  signStats.onCrossing = postSpots.filter((p) => onCrossingGround(p.x, p.z, 0)).length;
  // A post in the roadway (not on an island, not on paving): the island must hold it (docs/103).
  const inRoad = postSpots.filter((p) => insideCarriageway(p.x, p.z, 0) && !(typeof surveyedIslandAt === "function" && surveyedIslandAt(p.x, p.z))
    && pavementTopAt(p.x, p.z) === undefined);
  signStats.onRoad = inRoad.length;
  // And anywhere, road or not: a post on neither paving nor an island (must be zero, docs/111).
  const offWalk = postSpots.filter((p) => !signGroundHolds(p.x, p.z));
  signStats.offWalk = offWalk.length;
  signStats.offWalkAt = offWalk.slice(0, 40).map((p) => [+p.x.toFixed(1), +p.z.toFixed(1)]);
  signStats.onRoadAt = inRoad.slice(0, 40).map((p) => [+p.x.toFixed(1), +p.z.toFixed(1)]);
  return signStats;
}

function addFurniturePostsAt(anchors, height, radius, colour) {
  if (!anchors.length) return 0;
  const mesh = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(radius, radius * 1.2, 1, 6),
    new THREE.MeshStandardMaterial({ color: colour, roughness: 0.48, metalness: 0.54 }),
    anchors.length);
  const dummy = new THREE.Object3D();
  anchors.forEach((a, i) => {
    dummy.position.set(a.x, a.y + height / 2, a.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, height, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.userData.surface = "furniture:post";
  groups.furniture.add(mesh);
  return anchors.length;
}

//: A signal's three lenses, red, amber and green: unlit, the dark tinted glass of a lamp that is
//: off (so the lit one stands out against it); lit, the lamp's own colour at full brightness,
//: drawn unshaded (MeshBasicMaterial, not tone-mapped) as a light is.
const SIGNAL_LENS_DARK = [0x3b1411, 0x3a2b0b, 0x0e2b1b];
const SIGNAL_LENS_LIT = [0xff2d1f, 0xffb21a, 0x1df08a];
const SIGNAL_LENS_INDEX = { red: 0, amber: 1, green: 2 };
//: The heads drawn here and their lenses, for the living city to light (setSignalLights).
let signalLamps = null;
//: Lights each head's lens: ``stateOf(head)`` says "red", "amber", "green", or null (all dark).
//: Only the lenses that change are written. Returns how many heads are lit.
function setSignalLights(stateOf) {
  if (!signalLamps) return 0;
  const colour = new THREE.Color();
  const touched = new Set();
  let lit = 0;
  signalLamps.heads.forEach((head, i) => {
    const want = SIGNAL_LENS_INDEX[stateOf(head)] ?? -1, was = signalLamps.lit[i];
    if (want >= 0) lit += 1;
    if (want === was) return;
    if (was >= 0) { signalLamps.lamps[was].setColorAt(i, colour.setHex(SIGNAL_LENS_DARK[was])); touched.add(was); }
    if (want >= 0) { signalLamps.lamps[want].setColorAt(i, colour.setHex(SIGNAL_LENS_LIT[want])); touched.add(want); }
    signalLamps.lit[i] = want;
  });
  for (const k of touched) signalLamps.lamps[k].instanceColor.needsUpdate = true;
  return lit;
}

function addTrafficSignalHeads(records) {
  // A head for each approach of each signalised junction (expandSignalApproaches): SFMTA's
  // points in San Francisco, OpenStreetMap's elsewhere. Each locates a junction, not a live
  // phase: every lens is dark until the living city lights the one its phase shows
  // (setSignalLights) -- the phase its cars stop and go by.
  const rows = records.map((head) => ({ item: { bearing: head.yaw * 180 / Math.PI }, index: 0,
    anchor: { x: head.x, y: head.y, z: head.z } }));
  if (!rows.length) return 0;
  addFurniturePostsAt(rows.map((r) => r.anchor), 4.65, SIGNAL_POLE_R_M, 0x4b5051);
  const body = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color: 0x202524, roughness: 0.58, metalness: 0.32 }), rows.length);
  const lamps = SIGNAL_LENS_DARK.map((dark) => {
    const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), rows.length);
    const colour = new THREE.Color(dark);
    for (let i = 0; i < rows.length; i += 1) mesh.setColorAt(i, colour);
    return mesh;
  });
  const heads = [];
  const dummy = new THREE.Object3D();
  rows.forEach((row, index) => {
    const yaw = furnitureBearing(row.item, row.index, row.anchor);
    const nx = Math.sin(yaw), nz = Math.cos(yaw);
    heads.push({ x: row.anchor.x, z: row.anchor.z, yaw });
    dummy.position.set(row.anchor.x, row.anchor.y + 4.18, row.anchor.z);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(0.38, 0.98, 0.26);
    dummy.updateMatrix();
    body.setMatrixAt(index, dummy.matrix);
    [0.31, 0, -0.31].forEach((offset, lamp) => {
      dummy.position.set(row.anchor.x + nx * 0.145,
        row.anchor.y + 4.18 + offset, row.anchor.z + nz * 0.145);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(0.105, 0.105, 0.048);
      dummy.updateMatrix();
      lamps[lamp].setMatrixAt(index, dummy.matrix);
    });
  });
  body.instanceMatrix.needsUpdate = true;
  body.userData = { surface: "furniture:traffic_signal", phase: "unknown",
    placement: "inferred_junction_approach" };
  groups.furniture.add(body);
  lamps.forEach((lamp, index) => {
    lamp.instanceMatrix.needsUpdate = true;
    lamp.userData = { surface: `furniture:signal_lens:${index}`, phase: "unknown" };
    groups.furniture.add(lamp);
  });
  signalLamps = { heads, lamps, lit: heads.map(() => -1) };
  return rows.length;
}

