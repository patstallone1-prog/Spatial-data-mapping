// A fitted plan's rooms (page module 26 buildInterior): solid walls, open doorways cased in wood, no
// door leaf (docs/154-room-trim.md). The page's own functions, run on plans of the library.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";
import * as ROOM_TRIM from "../docs/room-trim.mjs";

const MOD = new URL("../src/smc/renderer/page/module/", import.meta.url);
const SRC = fs.readdirSync(MOD).filter((f) => f.endsWith(".js")).sort().map((f) => fs.readFileSync(new URL(f, MOD), "utf8")).join("\n");
const cut = (name) => { const a = SRC.indexOf(`\nfunction ${name}(`); assert.ok(a >= 0, name); return SRC.slice(a, SRC.indexOf("\n}", a) + 2); };
const line = (name) => { const a = SRC.search(new RegExp(`\\n(const|let) ${name}\\b`)); assert.ok(a >= 0, name); return SRC.slice(a, SRC.indexOf(";\n", a) + 1); };
const buildInterior = (entry, INTERIORS) => new Function("THREE", "ROOM_TRIM", "INTERIORS", "entry", `
  const HEADSET = false, homeEditorBridge = null, HOUSE_DETAIL = null, HOME_RENDER = new Map(), INTERIOR_ORDER = 0, doorsOffBathrooms = null, storeExteriorFor = () => null;
  const entryTunnelConflict = () => false, emptyMarinaLegacy = () => false, commercialInterior = () => false, entryFloorY = () => 0, xy = (e, n) => [e, n], random = (s) => { const x = Math.sin(s) * 1e4; return x - Math.floor(x); };
  const stoopCutRing = () => null, furnishRoom = () => null, roomPaint = (s, i) => i % 7, paints = new Map(), interiorsBuilt = new Set(), standingSurfaces = new Set(), interiorGroup = new THREE.Group();
  const paintMaterial = (p) => { if (!paints.has(p)) paints.set(p, new THREE.MeshStandardMaterial({ color: 0x100000 * (p + 1) })); return paints.get(p); };
  const houseFloorMaterial = () => paintMaterial("floor"), carpetMaterial = houseFloorMaterial, plasterMaterial = paintMaterial("plaster"), ceilingMaterial = paintMaterial("ceiling"), CARPET_COLOURS = [1], CARPET_STYLES = [1], INTERIOR_WALL_PALETTES = [1];
  const batchHomeShell = () => {}, floorShapeWithStairCuts = (ring) => new THREE.Shape(ring.map(([x, z]) => new THREE.Vector2(x, -z))), kbRoomsBackdrop = () => {}, syncPlainRooms = undefined, liningMitre = () => [0.08, 0.08];
  ${["CARPET_SHARE", "OPEN_PLAN", "LINING_PAINT"].map(line).join("\n")}
  const INTERIOR_WALL_INSET_M = 0.08, ROOM_SKIN_INSET_M = 0.004, ROOM_SKIN_REACH_M = 0.45, DOOR_HEIGHT_M = 2.1;
  ${["pointInRing", "insideFootprint", "clipToFootprint", "clipOutsideZones", "entryAccessZones", "wallQuads", "fittedWalls", "liningGlass", "glassOnRing", "liningMaterial", "outsideWallLining", "insetRing", "fittedPlan", "buildInterior"].map(cut).join("\n")}
  buildInterior(entry); return entry.interior;`)(THREE, ROOM_TRIM, INTERIORS, entry);

const file = new URL("../docs/sf-corridor-interiors.json", import.meta.url);
test("a fitted plan has solid walls, cased open doorways and no door", { skip: !fs.existsSync(file) }, () => {
  const I = JSON.parse(fs.readFileSync(file, "utf8")); let built = 0, ways = 0, cased = 0, tris = 0, ms = 0;
  const small = I.library.map((p, i) => [i, p]).filter(([, p]) => p.l < 16 && p.w < 14);
  for (let k = 0; k < small.length && built < 24; k += Math.max(1, Math.floor(small.length / 24))) {
    const [ti, p] = small[k], a = 0.3, L = p.l, W = p.w, ring = [[-L / 2, -W / 2], [L / 2, -W / 2], [L / 2, W / 2], [-L / 2, W / 2], [-L / 2, -W / 2]].map(([u, v]) => [u * Math.cos(a) - v * Math.sin(a), -(u * Math.sin(a) + v * Math.cos(a))]);
    const xs = ring.map((q) => q[0]), zs = ring.map((q) => q[1]);
    const entry = { way: { osm_id: 1000 + k, points: ring, tags: {} }, fit: [ti, false, 1, 1, 0, 0, a * 180 / Math.PI, L, W, 2, 2.9], local: ring, doors: [], minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
    const t0 = performance.now(), interior = buildInterior(entry, I); ms += performance.now() - t0; built += 1;
    assert.ok(interior?.trimPlan, p.id); assert.ok(!("roomDoors" in interior));
    const near = interior.doorSpecs.filter((d) => d.kind !== "open_plan");
    assert.ok(interior.doorSpecs.every((d) => ["doorway", "open_plan"].includes(d.kind)));
    ways += near.length; cased += near.filter((d) => interior.trimPlan.openings.some((o) => Math.hypot(o.c[0] - d.x, o.c[1] - d.z) < 0.7)).length;
    const trim = []; interior.group.traverse((o) => { if (o.userData?.surface === "room_trim") trim.push(o); });
    assert.equal(trim.length, 1);
    for (const v of trim[0].geometry.attributes.position.array) assert.ok(Number.isFinite(v));
    tris += trim[0].geometry.index.count / 3;
  }
  console.log(`${built} plans, ${cased} of ${ways} doorways cased, ${Math.round(tris / built)} triangles of trim each, ${(ms / built).toFixed(1)} ms each`);
  assert.ok(built > 10 && ways > 40); assert.ok(cased >= ways * 0.9, `${cased} of ${ways} doorways cased`);
});
