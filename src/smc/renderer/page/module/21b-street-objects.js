// ---------------------------------------------------------------------------------------------
// The small things on the pavement: fire hydrants, post boxes, drinking fountains, bollards, pay
// phones and newspaper boxes, each where OpenStreetMap maps one (scripts/build_street_objects.py:
// street-objects.json), drawn with the owner's Spawn models (docs/city/models/spawn, translated by
// tools/spawn-kit): near models within STREET_OBJECT_SWAP_M of a cell, their far versions out to
// each kind's range. Snapped off the roadway, the crossings and the driveways the way all the
// street's furniture is (furnitureAnchor, furnitureMisplaced), and turned to face the street
// (furnitureBearing: the model's +z to the kerb). Each is a solid in the walker's index under its
// surface (object-catalogue.json), and the living city offers what it is for (view.mjs: a drink,
// a letter posted, a call, a paper bought).
// ---------------------------------------------------------------------------------------------

//: Each kind's model(s), surface and how far out it is drawn.
const STREET_OBJECT_KINDS = {
  hydrant: { models: ["hydrant"], surface: "furniture:hydrant", range: 350 },
  post_box: { models: ["mailbox"], surface: "furniture:post_box", range: 350 },
  drinking_fountain: { models: ["drinking-fountain"], surface: "furniture:drinking_fountain", range: 300 },
  // (One model at every distance: its far file was the same bytes, fetched and instanced twice.)
  bollard: { models: ["bollard"], surface: "furniture:bollard", range: 250, far: false, claim: "bollard" },
  phone_box: { models: ["phone-box"], surface: "furniture:phone_box", range: 400 },
  // (Two papers' boxes; each box keeps its paper by its id.)
  news_rack: { models: ["news-rack", "news-daily"], surface: "furniture:news_rack", range: 300 },
};
//: Where a near model gives way to its far one (m from its cell's batch).
const STREET_OBJECT_SWAP_M = 45;
//: How near two of a kind may stand before the second is the same thing mapped twice.
const STREET_OBJECT_DEDUPE_M = 1.2;
let streetObjectStats = null;
async function addStreetObjects(records) {
  const stats = { mapped: records.length, drawn: 0, off: 0, twice: 0, byKind: {} };
  const byModel = new Map(), kept = new Map();
  records.forEach((item, index) => {
    const kind = STREET_OBJECT_KINDS[item.kind];
    if (!kind) return;
    const anchor = furnitureAnchor(item);
    if (!anchor) return;
    if (furnitureMisplaced(anchor.x, anchor.z)) { stats.off += 1; return; }
    // A thing the reconstruction has already stood there (a fitted bollard) is not drawn twice.
    if (kind.claim && typeof furnitureClaimedAt === "function" && furnitureClaimedAt(anchor.x, anchor.z, kind.claim)) { stats.claimed = (stats.claimed || 0) + 1; return; }
    const near = kept.get(item.kind) || [];
    if (near.some((p) => Math.hypot(p.x - anchor.x, p.z - anchor.z) < STREET_OBJECT_DEDUPE_M)) { stats.twice += 1; return; }
    near.push(anchor); kept.set(item.kind, near);
    const model = kind.models[Math.abs(hashString(String(item.id))) % kind.models.length];
    if (!byModel.has(model)) byModel.set(model, { kind: item.kind, spots: [] });
    byModel.get(model).spots.push({ x: anchor.x, y: anchor.y, z: anchor.z, yaw: furnitureBearing(item, index, anchor), id: item.id });
    stats.byKind[item.kind] = (stats.byKind[item.kind] || 0) + 1;
    stats.drawn += 1;
  });
  for (const [model, { kind, spots }] of byModel) {
    const k = STREET_OBJECT_KINDS[kind];
    if (k.far === false) placeStreetModels(`spawn/${model}`, spots, { group: groups.furniture, surface: k.surface, castShadow: true, extra: { streetObject: kind } });
    else placeStreetModelPair(`spawn/${model}`, spots, { group: groups.furniture, surface: k.surface, castShadow: true, swapM: STREET_OBJECT_SWAP_M,
      extra: { streetObject: kind } });
  }
  streetObjectStats = stats;
  return stats;
}
//: A stable number for a string (which of a kind's models an object is drawn as).
function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
