// Which of the web city's own models each live vehicle is drawn with in Unreal, written out as
// tools/unreal/live_models.json for tools/unreal/live_city_setup.py to import
// (docs/146-unreal-live-city.md). Read off docs/city/vehicles.mjs -- the bodies the page draws
// (bodyOf: the bought-in cars and the user's fleet pack) at their fullest tier: Unreal draws them
// with Nanite, which thins a far one itself, where the page's traffic copies are cut to a seventh and
// crack along their panels -- so the two cannot drift apart: tests/live_city_sidecar.test.mjs checks the file against this.
//
//     node server/live/models.mjs            (writes tools/unreal/live_models.json)
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { BODY_MIX, CAR_MODELS, FLEET_DIMS, FLEET_FOR, VEHICLE_DIMS, bodyFile, fleetFile } from "../../docs/city/vehicles.mjs";
import { ROOT } from "./district.mjs";

export const MANIFEST = resolve(ROOT, "tools/unreal/live_models.json");
//: The page's models: front -z, right +x, wheels on y = 0, metres (vehicles.mjs). In Unreal, after
//: the import's own turn (setup_world.py import_probe), front is -Y: a yaw of 90 more points it
//: along +X, the way a snapshot's yaw (degrees) is measured.
export const FRAME = Object.freeze({ units: "m", forward: "-z", right: "+x", up: "+y", ground: "y=0", scale_to_cm: 100, ue_yaw_offset_deg: 90 });
//: Kinds drawn in a livery of their own, not a paint from the mix (the page's TAXI_LIVERY, PATROL_LIVERY).
export const LIVERY = Object.freeze({ taxi: "#f2c018", patrol: "#ffffff" });

//: {model: {file, kind(s), dims, paint, textured}} for every body a live vehicle can be drawn with.
export function liveModels() {
  const models = {};
  const add = (id, file, kind, dims, source) => {
    const m = models[id] ||= { file: `docs/${file}`, source, kinds: [], dims: dims.map((v) => Math.round(v * 1000) / 1000) };
    if (!m.kinds.includes(kind)) m.kinds.push(kind);
  };
  for (const [id, spec] of Object.entries(CAR_MODELS)) add(id, bodyFile({ source: "car", id }, "full"), spec.kind, spec.dims, "car");
  for (const [kind, mix] of Object.entries(BODY_MIX)) for (const [id] of mix) if (CAR_MODELS[id]) add(id, bodyFile({ source: "car", id }, "full"), kind, CAR_MODELS[id].dims, "car");
  for (const [kind, id] of Object.entries(FLEET_FOR)) add(id, fleetFile(kind, "full"), kind, FLEET_DIMS[id], "fleet");
  add("bike", "city/models/fleet/bike-npc.glb", "bike", [0.65, 1.1, 1.8], "fleet");
  for (const m of Object.values(models)) m.kinds.sort();
  // What each file holds (its glTF header): its materials, whether it is coloured per vertex (the
  // bought-in cars: Unreal needs a material that reads the vertex colour) and its own textures (the
  // fleet pack's photographed atlases, kept as imported). The car's paint goes on "body" (vertex
  // coloured), "paint-atlas" (textured) or a bicycle's "frame" -- the page's own material names.
  for (const m of Object.values(models)) {
    const g = glbInfo(resolve(ROOT, m.file));
    m.materials = g.materials; m.vertex_colour = g.colour; m.textures = g.images;
    m.paint_slot = ["body", "paint-atlas", "frame"].find((name) => g.materials.includes(name)) || null;
  }
  return models;
}

//: A .glb's header: {materials, colour (any COLOR_0), images}.
export function glbInfo(path) {
  const b = readFileSync(path), len = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + len).toString("utf8"));
  let colour = false;
  for (const mesh of j.meshes || []) for (const p of mesh.primitives || []) if (p.attributes?.COLOR_0 !== undefined) colour = true;
  return { materials: (j.materials || []).map((m) => m.name || ""), colour, images: (j.images || []).length };
}

//: The manifest: the models, every kind's fallback, and how the people are dressed.
export function manifest() {
  const models = liveModels();
  const kinds = {};
  for (const kind of Object.keys(VEHICLE_DIMS)) {
    const body = kind === "bus" ? { id: "bus" } : (() => { for (const [id, m] of Object.entries(models)) if (m.kinds.includes(kind)) return { id }; return null; })();
    kinds[kind] = { fallback_model: body?.id || "sonata", dims: VEHICLE_DIMS[kind], livery: LIVERY[kind] || null };
  }
  return {
    schema: "kerbside.live_models/1",
    about: "The web city's vehicle bodies (docs/city/vehicles.mjs bodyOf, full tier) for Unreal's live city (server/live, AKerbsideLiveCity). A snapshot vehicle's `model` names one of `models`; an unknown model falls back by its `kind`. Written by server/live/models.mjs; imported by tools/unreal/live_city_setup.py.",
    frame: FRAME,
    import_folder: "/Game/KerbsideRuntime/Live/Full",
    models: Object.fromEntries(Object.entries(models).sort(([a], [b]) => a.localeCompare(b))),
    kinds: Object.fromEntries(Object.entries(kinds).sort(([a], [b]) => a.localeCompare(b))),
    people: {
      source: "the player characters' roster: [/Script/KerbsideWorld.KerbsideWalker] Roster and Animation (tools/unreal/characters_setup.py), on the UE5 mannequin skeleton",
      web_models: "the page's MakeHuman crowd lives in the asset store (crowd/current.json), not in the repository, on its own skeleton: not imported",
      pick: "roster[look.seed % roster count], preferring Quinn-based entries for look.sex 'f' and Manny-based for 'm' when the roster has both",
      ue_yaw_offset_deg: -90,
      scale_by_height: true,
      reference_height_m: 1.78,
    },
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  writeFileSync(MANIFEST, `${JSON.stringify(manifest(), null, 1)}\n`);
  console.log(`wrote ${MANIFEST}`);
}

