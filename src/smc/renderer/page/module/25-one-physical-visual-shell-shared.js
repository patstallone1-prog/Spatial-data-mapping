// ---- one physical visual shell, shared by both sides of every opening ---------------------------
// Canonical footprints/heights are untouched. Only nearby residential walls leave the city
// batch; the original indices are restored verbatim when the detailed shell is retired.
const homeShellGroup = new THREE.Group();
homeShellGroup.name = "home-shells";
// A house coming in has its shaders compiled before it is drawn (module 27's compile gate).
homeShellGroup.userData.compileGate = true;
root.add(homeShellGroup);
const homeShells = new Set();
// Glass that reads from the street as the batched facade's windows do -- dark panes with a
// little sky in them -- rather than near-clear panes showing the lit rooms, which turned every
// house's windows pale as its shell came into range. From inside it is still a window.
//: A window seen from the street is dark: the room behind it is lit far less than the street.
//: The room here is lit by the same sun as the street, so a half-clear pane showed its white
//: plaster and every window went white. The pane is two faces: dark glass facing out, and a
//: clear one facing in, so the street can still be seen from inside.
//:
//: The pane is grey and a little worn, not clear: at an opacity of 0.12 and near white it could
//: not be told from an open hole (2026-11-12). Real glass -- three.js's transmission -- draws
//: the scene a second time for every frame it is in view, so the look of it is faked on the
//: one pane: WINDOW_GLASS's grey at its opacity, the sky's reflection, and a fine grain and a
//: few faint smears (paneGlassTexture) that soften whatever is seen through it, from either side.
//: (2026-11-25) The pane is now real glass (realGlass, module 02): nearly clear looking straight in
//: (GLASS.face_opacity) and a mirror of the sky and the street at a slant, its edges grimy.
const WINDOW_GLASS = { tint: 0x5c6468, opacity: GLASS.face_opacity, roughness: GLASS.roughness, envMapIntensity: 0.7 };
let paneGlassMap = null;
//: A pane's own surface, one picture shared by every pane: grey grain at varying alpha (half
//: again as clear in places as in others), and soft lighter smears where a cloth or the rain
//: went. Drawn once, 128 pixels square.
function paneGlassTexture() {
  if (paneGlassMap) return paneGlassMap;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d");
  const image = ctx.createImageData(128, 128);
  for (let i = 0; i < 128 * 128; i += 1) {
    const grain = random(i * 7 + 3), shade = 196 + Math.round((grain - 0.5) * 56);
    image.data[i * 4] = shade; image.data[i * 4 + 1] = shade + 3; image.data[i * 4 + 2] = shade + 5;
    image.data[i * 4 + 3] = 130 + Math.round(random(i * 13 + 5) * 125);
  }
  ctx.putImageData(image, 0, 0);
  for (let k = 0; k < 6; k += 1) {
    const x = random(k * 31 + 1) * 128, y = random(k * 31 + 2) * 128, r = 18 + random(k * 31 + 3) * 34;
    const smear = ctx.createRadialGradient(x, y, 0, x, y, r);
    smear.addColorStop(0, "rgba(246,248,249,0.3)");
    smear.addColorStop(1, "rgba(246,248,249,0)");
    ctx.fillStyle = smear;
    ctx.fillRect(0, 0, 128, 128);
  }
  paneGlassMap = new THREE.CanvasTexture(canvas);
  paneGlassMap.colorSpace = THREE.SRGBColorSpace;
  paneGlassMap.wrapS = paneGlassMap.wrapT = THREE.RepeatWrapping;
  return paneGlassMap;
}
const homeGlassMaterial = new THREE.MeshStandardMaterial({ color: WINDOW_GLASS.tint,
  transparent: true, opacity: WINDOW_GLASS.opacity, depthWrite: false, side: THREE.FrontSide,
  map: paneGlassTexture(), roughness: WINDOW_GLASS.roughness, metalness: 0.0, envMapIntensity: WINDOW_GLASS.envMapIntensity });
// Lit at night from within, some of them (nightWindows, module 02).
if (typeof nightWindows === "function") nightWindows(homeGlassMaterial);
realGlass(homeGlassMaterial, { paneUv: true });
const homeGlassInsideMaterial = new THREE.MeshStandardMaterial({ color: WINDOW_GLASS.tint,
  transparent: true, opacity: WINDOW_GLASS.opacity, depthWrite: false, side: THREE.FrontSide,
  map: paneGlassTexture(), roughness: WINDOW_GLASS.roughness, metalness: 0.0, envMapIntensity: WINDOW_GLASS.envMapIntensity });
realGlass(homeGlassInsideMaterial, { paneUv: true });
//: The frames white where nothing measured them (WINDOW_FRAME_DEFAULT), the same as the window
//: pictures, so a house's frames do not change colour when its shell is built.
const homeFrameMaterial = new THREE.MeshStandardMaterial({ color: WINDOW_FRAME_DEFAULT, roughness: 0.8, envMapIntensity: 0.2 });

function wallPanels(width, bottom, top, openings) {
  // A 2D arrangement handles overlapping evidence without bridges across a hole.
  const holes = openings.map((o) => ({ u: Math.max(0, o.u), v: Math.max(bottom, o.v),
    w: Math.min(width, o.u + o.w), h: Math.min(top, o.v + o.h) }))
    .filter((o) => o.w > o.u && o.h > o.v);
  const xs = [...new Set([0, width, ...holes.flatMap((o) => [o.u, o.w])])].sort((a, b) => a - b);
  const ys = [...new Set([bottom, top, ...holes.flatMap((o) => [o.v, o.h])])].sort((a, b) => a - b);
  const panels = [];
  for (let i = 0; i + 1 < xs.length; i += 1) {
    for (let j = 0; j + 1 < ys.length; j += 1) {
      const x = (xs[i] + xs[i + 1]) / 2, y = (ys[j] + ys[j + 1]) / 2;
      if (!holes.some((o) => x > o.u && x < o.w && y > o.v && y < o.h))
        panels.push([xs[i], ys[j], xs[i + 1], ys[j + 1]]);
    }
  }
  return panels;
}

//: The tallest a house's storey is believed: a one-level record on a nine-metre house is a
//: default, not a nine-metre room.
const HOME_STOREY_MAX_M = 7.0;
//: Where a house's floors divide: the storey height its photograph's fit was held to (or read
//: off its window rows), else its height over its storeys. Its ceilings sit on these lines.
function homeStoreyHeight(entry, height) {
  const storey = frontageFitFor(entry.way)?.storey_constraint;
  const measured = Number(storey?.storey_height_m);
  if (["inferred", "prior_constrained"].includes(storey?.status) && measured >= 2.3
      && measured <= HOME_STOREY_MAX_M && measured <= height) return measured;
  return height / homeStoreyCount(entry, height);
}
//: A building of shops this low, with nothing saying it has a floor above, is one storey: a
//: shop's ceiling and its parapet stand four and a half to six and a half metres, and two storeys
//: over a shop are seven at the least. Counting storeys by height alone drew a flat with windows
//: on top of a one-storey cafe.
//: (The limit is inside the function: buildings are built by modules that run before this one,
//: and a constant declared here is not yet set when they call it.)
function singleStoreyShop(way, height) {
  const SHOP_ONE_STOREY_MAX_M = 7.0;
  if (!(height < SHOP_ONE_STOREY_MAX_M) || typeof hasStorefront !== "function" || !hasStorefront(way) || way.inferredShop) return false;
  const said = [Number(way.tags?.["building:levels"] || way.levels), Number(frontageFitFor(way)?.storey_constraint?.storeys)];
  return !said.some((n) => Number.isInteger(n) && n > 1);
}
function homeStoreyCount(entry, height) {
  const mapped = Number(entry.way.tags?.["building:levels"] || entry.way.levels);
  const fitted = Number(entry.fit?.[9]);
  const photographed = Number(frontageFitFor(entry.way)?.storey_constraint?.storeys);
  const plausible = (n) => Number.isInteger(n) && n > 0 && height / n >= 2.3 && height / n <= HOME_STOREY_MAX_M;
  // The storeys counted on the house's own photograph, then the map's, then the plan's.
  if (plausible(photographed)) return photographed;
  if (plausible(mapped)) return mapped;
  if (typeof singleStoreyShop === "function" && singleStoreyShop(entry.way, height)) return 1;
  // A default one-storey record is not evidence for a thirty-metre loft.
  if (plausible(fitted)) return fitted;
  return Math.max(1, Math.round(height / 3.2));
}

function regularHomeWindows(length, bottom, top, seed, storeys = null) {
  const rows = storeys || Math.max(1, Math.floor((top - bottom) / 2.8));
  const storey = (top - bottom) / rows;
  const bays = Math.floor((length - 0.5) / 2.6);
  if (!bays || storey < 2.3) return [];
  const pitch = length / bays;
  const width = Math.min(1.45, pitch * (random(seed + 7) < 0.5 ? 0.52 : 0.62));
  const height = Math.min(1.65, storey - 1.1);
  const windows = [];
  for (let r = 0; r < rows; r += 1) {
    for (let b = 0; b < bays; b += 1) windows.push({
      u: (b + 0.5) * pitch - width / 2, v: bottom + r * storey + 0.8,
      w: width, h: height, kind: "window", grade: "procedural_not_measured" });
  }
  return windows;
}

//: How clear of a garage door, and of a front door, a window is kept: to the side, and above
//: its head. A window whose frame stood a hand from a garage door's, or sat on its lintel, read
//: as a mistake (the owner, 2026-11-24): none is drawn nearer than this, whatever it came from.
const WINDOW_CLEAR_OF = { garage: { side: 0.55, above: 0.6 }, door: { side: 0.3, above: 0.35 } };
//: Whether window ``o`` (u, v, w, h on a wall) is too near any of the wall's reserved openings.
//: (One that a photograph shows straight over a door is there: it is only kept off the door's own
//: lintel, which is in the reserved height. 1547 Francisco's lower left window stood 27 cm "too near"
//: its door and was left out, between two that were drawn -- the owner, 2026-12-31.)
function windowTooNear(o, reserved) {
  return reserved.some((c) => { let k = WINDOW_CLEAR_OF[c.kind] || WINDOW_CLEAR_OF.door;
    if (c.kind === "door" && ["image_on_prior_geometry", "inferred_from_alignment"].includes(o.grade)) k = { ...k, above: 0.02 };
    return o.u < c.u + c.w + k.side && o.u + o.w > c.u - k.side && o.v < c.v + c.h + k.above && o.v + o.h > c.v - k.above; });
}
//: An inferred house's windows, composed round its door and its garage (``reserved``: what the
//: wall already has, each {u, w, v, h, kind}) instead of laid on a blind grid and thinned out
//: where they hit one. On the storey the door and the garage are on, each stretch of clear wall
//: between and beside them takes its windows in its own middle. On the storeys above, a window
//: stands over the middle of the garage and one over the door -- as San Francisco's houses have
//: them -- and the rest of the wall is shared out evenly between those; every storey above the
//: first has the same windows, one over another.
function designedHomeWindows(length, bottom, top, seed, storeys, reserved) {
  const rows = storeys || Math.max(1, Math.floor((top - bottom) / 2.8));
  const storey = (top - bottom) / rows;
  if (length < 1.6 || storey < 2.3) return [];
  const height = Math.min(1.65, storey - 1.1), wide = random(seed + 7) < 0.5 ? 1.2 : 1.4, END = 0.55, GAP = 0.95;
  const out = [];
  const put = (centre, r, w) => out.push({ u: centre - w / 2, v: bottom + r * storey + 0.8, w, h: height, kind: "window", grade: "procedural_not_measured", designed: true });
  // The clear stretches of a storey: the wall less its ends and whatever stands on that storey.
  const clear = (r) => {
    const v0 = bottom + r * storey, v1 = v0 + storey;
    const taken = reserved.filter((c) => c.v < v1 - 0.05 && c.v + c.h + (WINDOW_CLEAR_OF[c.kind] || WINDOW_CLEAR_OF.door).above > v0 + 0.8)
      .map((c) => { const k = (WINDOW_CLEAR_OF[c.kind] || WINDOW_CLEAR_OF.door).side; return [c.u - k, c.u + c.w + k]; }).sort((a, b) => a[0] - b[0]);
    const spans = [];
    let from = END;
    for (const [a, b] of taken) { if (a > from) spans.push([from, Math.min(a, length - END)]); from = Math.max(from, b); }
    if (length - END > from) spans.push([from, length - END]);
    return spans.filter(([a, b]) => b - a >= 1.0);
  };
  // So many windows in a stretch, evenly: each in the middle of its share of it.
  const fill = (a, b, r, centres = null) => {
    const span = b - a, n = Math.max(0, Math.floor((span + GAP) / (wide + GAP)));
    if (!n) { if (span >= 1.0) { put((a + b) / 2, r, Math.min(wide, span - 0.1)); centres?.push((a + b) / 2); } return; }
    for (let k = 0; k < n; k += 1) { const c = a + span * (k + 0.5) / n; put(c, r, wide); centres?.push(c); }
  };
  for (const [a, b] of clear(0)) fill(a, b, 0);
  if (rows < 2) return out;
  // Above: over the garage and over the door first, then the wall between shared out.
  const anchors = reserved.filter((c) => c.kind === "garage" || c.kind === "door").map((c) => c.u + c.w / 2)
    .filter((c) => c > END + wide / 2 && c < length - END - wide / 2).sort((a, b) => a - b);
  const kept = [];
  for (const c of anchors) if (!kept.length || c - kept[kept.length - 1] >= wide + GAP) kept.push(c);
  const upper = [...kept], pitch = wide + GAP;
  // (Where a window's middle may be, between the fixed ones and the wall's ends.)
  const ranges = [];
  let lo = END + wide / 2;
  for (const c of kept) { ranges.push([lo, c - pitch]); lo = c + pitch; }
  ranges.push([lo, length - END - wide / 2]);
  for (const [a, b] of ranges) {
    if (b < a) continue;
    const n = Math.max(1, Math.floor((b - a) / pitch));
    for (let k = 0; k < n; k += 1) upper.push(a + (b - a) * (k + 0.5) / n);
  }
  for (let r = 1; r < rows; r += 1) for (const c of upper) put(c, r, wide);
  return out;
}
//: A window is in one storey. A window read from a photograph, or laid by a rule, could stand
//: across the line between two floors -- its head in the storey above, through the floor that is
//: there (the owner, 2026-11-29). Each is held to the storey its middle is in: its head cut off
//: WINDOW_STOREY_PAD_M below the floor above (and its sill as far above its own floor), its
//: width as it was. One left shorter than WINDOW_STOREY_MIN_M is not a window, and goes.
//: ``floor``: the ground storey's floor; ``storey``: a storey's height; ``top``: the wall's top.
//: (The pad and the least height are the function's own, so the tools that lift it out of the
//: page -- scripts/export_interior_envelopes.mjs -- cut the same windows the page does.)
function windowInItsStorey(o, floor, storey, top, WINDOW_STOREY_PAD_M = 0.1, WINDOW_STOREY_MIN_M = 0.4) {
  if (!(storey >= 2.3) || !(o.h > 0)) return o;
  const rows = Math.max(1, Math.round((top - floor) / storey));
  const row = Math.min(rows - 1, Math.max(0, Math.floor((o.v + o.h / 2 - floor) / storey)));
  const low = floor + row * storey + WINDOW_STOREY_PAD_M;
  const high = row === rows - 1 ? Math.max(top, o.v + o.h) : floor + (row + 1) * storey - WINDOW_STOREY_PAD_M;
  const v = Math.max(o.v, low), h = Math.min(o.v + o.h, high) - v;
  if (Math.abs(v - o.v) < 1e-6 && Math.abs(h - o.h) < 1e-6) return o;
  if (h < WINDOW_STOREY_MIN_M) return null;
  return { ...o, v, h, storeyCut: true };
}
//: The windows a wall is known to have, from its photograph's fit or its read openings ({u, v,
//: w, h} along the wall and up it), whether or not the wall wears the photograph itself. What a
//: door is kept clear of (module 24 doorClearOfWindows).
function knownWindowsOnEdge(entry, edge) {
  const a = entry.local[edge], b = entry.local[edge + 1];
  if (!a || !b) return [];
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (length < 0.2) return [];
  const id = String(entry.way.osm_id), spec = typeof HOME_RENDER !== "undefined" ? HOME_RENDER.get(id) : null;
  const bottom = spec ? spec.base : entryFloorY(entry);
  const fitted = frontageWindowsOnEdge(entry, a, b, length, bottom);
  if (fitted) return fitted.map((o) => ({ u: o.u, v: o.v, w: o.w, h: o.h }));
  const observed = HOME_OPENINGS.buildings[id]?.walls[String(edge)];
  return observed ? observed.map(([u, v, w, h]) => ({ u, v: bottom + v, w, h })) : [];
}
//: Buildings whose walls are put out of sight just now (something else is drawn in their place).
const BATCH_HIDDEN = new Set();
function setBatchedHomeVisible(id, visible) {
  if (visible) BATCH_HIDDEN.delete(String(id)); else BATCH_HIDDEN.add(String(id));
  for (const { mesh, start, indices } of BUILDING_VISUAL_RANGES.get(String(id)) || []) {
    const index = mesh.geometry.getIndex();
    if (!index) continue;
    index.array.set(visible ? indices : indices.map(() => indices[0]), start);
    index.needsUpdate = true;
  }
  // (Put back whole, it is put back over walls another house's shell had folded away: folded again.)
  if (visible && typeof COINCIDENT_WALLS !== "undefined") for (const list of COINCIDENT_WALLS.values()) for (const f of list) {
    if (f.owner !== String(id)) continue;
    f.index.array[f.at + 1] = f.index.array[f.at + 2] = f.index.array[f.at]; f.index.needsUpdate = true;
  }
}

//: Other buildings' walls lying in a shell's own wall planes, folded away while the shell is
//: drawn: [shell id] -> [{index, at, tri}]. Where two mapped footprints overlap, a neighbour's
//: wall stood exactly where the shell's did, facing the same way, and the two fought for the
//: same pixels (measured, docs/101). Only triangles wholly inside the shell's wall -- its span
//: and its height -- so a taller neighbour's wall above the shell's roof stays.
const COINCIDENT_WALLS = new Map();
const COINCIDENT_M = 0.005;
function setCoincidentWallsHidden(entry, hide) {
  const id = String(entry?.way?.osm_id);
  if (!hide) {
    for (const { index, at, tri, owner } of COINCIDENT_WALLS.get(id) || []) {
      // (A neighbour now drawn as its own shell has its triangles put back by its own removal.)
      if (footprintById.get(owner)?.homeShell) continue;
      index.array[at] = tri[0]; index.array[at + 1] = tri[1]; index.array[at + 2] = tri[2]; index.needsUpdate = true;
    }
    COINCIDENT_WALLS.delete(id);
    return;
  }
  const ring = entry.local, group = entry.homeShell?.group;
  if (!ring || ring.length < 3 || !group || COINCIDENT_WALLS.has(id)) return;
  const box = new THREE.Box3().setFromObject(group), y0 = box.min.y - 0.02, y1 = box.max.y + 0.02;
  const n = ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1] ? ring.length - 1 : ring.length;
  const edges = [];
  for (let i = 0; i < n; i += 1) {
    const a = ring[i], b = ring[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L > 0.2) edges.push({ ax: a[0], az: a[1], tx: (b[0] - a[0]) / L, tz: (b[1] - a[1]) / L, L });
  }
  const hidden = [], v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (const [other, e] of footprintById) {
    if (other === id || !(e.maxX >= box.min.x - 0.1 && e.minX <= box.max.x + 0.1 && e.maxZ >= box.min.z - 0.1 && e.minZ <= box.max.z + 0.1)) continue;
    for (const { mesh, start, indices } of BUILDING_VISUAL_RANGES.get(String(other)) || []) {
      const index = mesh.geometry.getIndex(), P = mesh.geometry.getAttribute("position");
      if (!index || !P) continue;
      let changed = false;
      for (let k = 0; k + 2 < indices.length; k += 3) {
        const at = start + k, A = index.array, tri = [A[at], A[at + 1], A[at + 2]];
        if (tri[0] === tri[1] && tri[1] === tri[2]) continue;
        for (let j = 0; j < 3; j += 1) v[j].fromBufferAttribute(P, tri[j]).applyMatrix4(mesh.matrixWorld);
        if (v.some((p) => p.y < y0 || p.y > y1)) continue;
        const inPlane = edges.some((E) => v.every((p) => {
          const dx = p.x - E.ax, dz = p.z - E.az, along = dx * E.tx + dz * E.tz;
          return Math.abs(dx * -E.tz + dz * E.tx) <= COINCIDENT_M && along >= -0.01 && along <= E.L + 0.01;
        }));
        if (!inPlane) continue;
        hidden.push({ index, at, tri, owner: String(other) });
        A[at + 1] = A[at + 2] = A[at];
        changed = true;
      }
      if (changed) index.needsUpdate = true;
    }
  }
  COINCIDENT_WALLS.set(id, hidden);
}

//: Each panel of a shell wall overlaps its neighbours by this much, inside the wall's own
//: outline: panels that only met edge to edge could leave hairline cracks.
const HOME_PANEL_OVERLAP_M = 0.012;
//: ``trim`` shortens the wall at both ends, or [at its start, at its end]; a negative one runs
//: it on past that end. The lining stands INTERIOR_WALL_INSET_M inside its wall, so at a corner
//: its full length ran out to the neighbouring wall's face and showed through it from the
//: street as a dotted line down the corner (liningMitre gives where it meets the next lining).
//: ``uvMap`` (u along the wall, v height) -> [s, t]; three-metre tiles when there is none.
function homeWallGeometry(a, ux, uz, panels, insetX = 0, insetZ = 0, trim = 0, uvMap = null) {
  const positions = [], uv = [];
  const e = HOME_PANEL_OVERLAP_M;
  const [trimStart, trimEnd] = Array.isArray(trim) ? trim : [trim, trim];
  const lo = Math.min(...panels.map((p) => p[0])), hi = Math.max(...panels.map((p) => p[2]));
  if (trimStart < 0 || trimEnd < 0) panels = panels.map(([p0, q0, p1, q1]) => [
    trimStart < 0 && p0 <= lo + 1e-6 ? lo + trimStart : p0, q0, trimEnd < 0 && p1 >= hi - 1e-6 ? hi - trimEnd : p1, q1]);
  const uMin = lo + trimStart, uMax = hi - trimEnd;
  const vMin = Math.min(...panels.map((p) => p[1])), vMax = Math.max(...panels.map((p) => p[3]));
  for (const [p0, q0, p1, q1] of panels) {
    const u0 = Math.max(uMin, p0 - e), v0 = Math.max(vMin, q0 - e);
    const u1 = Math.min(uMax, p1 + e), v1 = Math.min(vMax, q1 + e);
    if (u1 <= u0 || v1 <= v0) continue;
    for (const [u, v] of [[u0, v0], [u1, v0], [u1, v1], [u0, v0], [u1, v1], [u0, v1]]) {
      positions.push(a[0] + ux * u + insetX, v, a[1] + uz * u + insetZ);
      if (uvMap) uv.push(...uvMap(u, v)); else uv.push(u / 3, v / 3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  return geometry;
}

//: ``casting``: the materials whose meshes cast shadows (a house's walls); null, all but the
//: see-through. A house's trim, its sills, belts, fixtures and lamps cast none: a belt course's
//: shadow lay as a black line under it, and shimmered as the sun's map was redrawn (2026-12-04).
function batchHomeShell(group, casting = null) {
  const buckets = new Map();
  for (const mesh of [...group.children]) {
    if (!mesh.isMesh || !mesh.geometry) continue;
    mesh.updateMatrix();
    mesh.geometry.applyMatrix4(mesh.matrix);
    if (!buckets.has(mesh.material)) buckets.set(mesh.material, []);
    buckets.get(mesh.material).push(mesh.geometry);
    group.remove(mesh);
  }
  for (const [material, pieces] of buckets) {
    const geometry = mergeParts(pieces);
    if (!geometry) continue;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = !material.transparent && (!casting || casting.has(material));
    mesh.receiveShadow = true;
    group.add(mesh);
  }
}

//: Whether a photographed facade hangs on the footprint edge from a to b ([x, z] pairs).
function photographedEdge(a, b) {
  if (!FACADE_PHOTOS) return false;
  const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
  const cx = Math.floor(mx / FACADE_CELL_M), cz = Math.floor(mz / FACADE_CELL_M);
  for (let dx = -1; dx <= 1; dx += 1) {
    for (let dz = -1; dz <= 1; dz += 1) {
      for (const wall of facadeGrid.get(`${cx + dx}:${cz + dz}`) || []) {
        const [ax, ay] = xy(wall.a[0], wall.a[1]), [bx, by] = xy(wall.b[0], wall.b[1]);
        const wl = Math.hypot(bx - ax, by - ay) || 1;
        const parallel = Math.abs(((bx - ax) * ux + (-(by - ay)) * uz) / wl) > 0.95;
        // The photograph's middle lies on this edge's line, within its length.
        const off = Math.abs((wall._x - a[0]) * -uz + (wall._z - a[1]) * ux);
        const along = (wall._x - a[0]) * ux + (wall._z - a[1]) * uz;
        if (parallel && off < 1.0 && along > -0.5 && along < len + 0.5) return true;
      }
    }
  }
  return false;
}
//: A footprint ring (open, [x, z] points) moved ``d`` inward, corner by corner along the two
//: edges' inward normals (mitred, the mitre capped at a sharp corner).
//: Where the lining of edge i of a footprint, set ``inset`` inside it, meets the linings of the
//: walls either side: [metres short of the edge's start, metres short of its end] -- positive at
//: an outside corner, negative at an inside one. Cut at the corner, the linings met at an
//: outside corner but stood apart at an inside one (an L-shaped or stepped house), and left an
//: open shaft down the room's corner to the outer wall and the neighbour's party wall beyond it.
function liningMitre(entry, i, inset) {
  const ring = entry.local, n = ring.length - 1;
  const edge = (k) => {
    for (let step = 0; step < n; step += 1) {
      const m = ((k % n) + n) % n;
      const [ax, az] = ring[m], [bx, bz] = ring[m + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len > 1e-6) {
        const tx = (bx - ax) / len, tz = (bz - az) / len;
        let nx = -tz, nz = tx;
        if (!insideFootprint(entry, (ax + bx) / 2 + nx * 0.05, (az + bz) / 2 + nz * 0.05)) { nx = -nx; nz = -nz; }
        return { ax, az, tx, tz, nx, nz, len };
      }
      k += k < i ? -1 : 1;
    }
    return null;
  };
  const self = edge(i);
  if (!self || n < 3) return [0, 0];
  // Along this edge's inset line, where it crosses the other's: u from this edge's start.
  const meet = (other) => {
    const along = other ? self.tx * other.nx + self.tz * other.nz : 0;
    if (Math.abs(along) < 0.2) return null;
    const px = self.ax + self.nx * inset - other.ax, pz = self.az + self.nz * inset - other.az;
    return (inset - (px * other.nx + pz * other.nz)) / along;
  };
  const start = meet(edge(i - 1)), end = meet(edge(i + 1));
  const limit = Math.min(0.3, self.len / 2);
  const clamp = (v) => Math.max(-0.3, Math.min(limit, v));
  return [start === null ? 0 : clamp(start), end === null ? 0 : clamp(self.len - end)];
}

function insetRing(entry, pts, d) {
  const n = pts.length;
  if (n < 3) return pts;
  const normals = [];
  for (let i = 0; i < n; i += 1) {
    const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % n];
    const len = Math.hypot(bx - ax, bz - az) || 1;
    let nx = -(bz - az) / len, nz = (bx - ax) / len;
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    if (!insideFootprint(entry, mx + nx * 0.05, mz + nz * 0.05)) { nx = -nx; nz = -nz; }
    normals.push([nx, nz]);
  }
  return pts.map(([x, z], i) => {
    const [n1x, n1z] = normals[(i - 1 + n) % n], [n2x, n2z] = normals[i];
    const k = d / Math.max(0.35, 1 + n1x * n2x + n1z * n2z);
    return [x + (n1x + n2x) * k, z + (n1z + n2z) * k];
  });
}
//: A house whose ground rises more than this across its footprint stands into its hill.
const HILLSIDE_RISE_M = 1.2;
//: A window's sill stands at least this far above the ground outside it. No window touches the
//: ground: on a hill the low end of a wall is in the slope, and a guessed window there, or a
//: photographed one carried onto ground the model has higher than the photograph did, was a
//: pane half under the pavement.
const WINDOW_GROUND_CLEAR_M = 0.45;
//: The picture of the front door on the street wall (addGroundFacadeDetail) is this wide.
const FRONT_DOOR_PANEL_W_M = 3.2;
//: The windows of a house, wall by wall. One answer for the house as the street sees it (its
//: window decals, drawn from far off) and for the house the walker is at (its shell, with real
//: glass and the rooms behind it), so the one never changes into the other on screen. It depends
//: only on what is known before anyone walks up: the footprint, the doors (each reserving its
//: opening with room for a stoop), the garages, the photographed openings, the ground.
//: The openings of a front with the windows its photograph's reader passed over put back. The sign
//: of one (the owner, 2026-12-25): a storey with more windows than another, and every window of the
//: other straight under or over one of its own. Where the shorter row does not line up, nothing is
//: added; nor more than the row has already, nor where a door, a garage or another window is.
//: And the fuller row must be the same from left to right as from right to left, with the missed
//: window's twin on the other side read on the shorter one: a stair's small window beside a bay, on
//: one storey only, is how San Francisco's houses are, and was blank wall above it in 5 of 12 photographs.
const MISSED_WINDOW = { off_m: 0.15, off_share: 0.2, width_ratio: 0.7, clear_m: 0.25, twin_m: 0.2, twin_ratio: 0.85 };
function completedFrontOpenings(fit) {
  const all = fit.openings || [], K = MISSED_WINDOW;
  const good = (o) => [o.u, o.v, o.w, o.h].every(Number.isFinite) && o.w > 0 && o.h > 0;
  const windows = all.filter((o) => (o.role || o.kind) === "window" && good(o)).sort((p, q) => p.v + p.h / 2 - q.v - q.h / 2);
  const rows = [];
  for (const o of windows) {
    const row = rows.at(-1), mate = row?.[0];
    if (mate && Math.min(o.v + o.h, mate.v + mate.h) - Math.max(o.v, mate.v) >= 0.5 * Math.min(o.h, mate.h)) row.push(o); else rows.push([o]);
  }
  const over = (o, m) => Math.abs(o.u + o.w / 2 - m.u - m.w / 2) <= Math.max(K.off_m, K.off_share * Math.min(o.w, m.w))
    && Math.min(o.w, m.w) / Math.max(o.w, m.w) >= K.width_ratio;
  // The window as far from the row's other end, and as big.
  const twinOf = (row, m) => row[row.length - 1 - row.indexOf(m)];
  const like = (p, q) => Math.min(p, q) / Math.max(p, q) >= K.twin_ratio;
  const even = (row) => {
    const middle = (row[0].u + row[0].w / 2 + row.at(-1).u + row.at(-1).w / 2) / 2;
    return row.every((o) => { const t = twinOf(row, o);
      return Math.abs(o.u + o.w / 2 + t.u + t.w / 2 - 2 * middle) <= 2 * K.twin_m && like(o.w, t.w) && like(o.h, t.h); });
  };
  const added = [];
  for (const row of rows) row.sort((p, q) => p.u - q.u);
  rows.forEach((few, i) => {
    // The nearest storey that has more, and lines up with all of these.
    const full = rows.map((row, j) => ({ row, far: Math.abs(i - j) })).filter(({ row }) => row.length > few.length
      && row.length <= 2 * few.length && new Set(few.map((o) => row.findIndex((m) => over(o, m)))).size === few.length
      && few.every((o) => row.some((m) => over(o, m)))).sort((p, q) => p.far - q.far)[0]?.row;
    if (!full) return;
    for (const m of full) {
      if (few.some((o) => over(o, m))) continue;
      const twin = even(full) && few.find((o) => over(o, twinOf(full, m)));
      if (!twin) continue;
      const made = { ...twin, id: `${m.id ?? "window"}:missed:${i}`, u: m.u, w: m.w, grade: "inferred_from_alignment", inferredMissed: true };
      if (Number.isFinite(fit.width_m) && (made.u < 0 || made.u + made.w > fit.width_m)) continue;
      if ([...all.filter(good), ...added].some((c) => made.u < c.u + c.w + K.clear_m && made.u + made.w > c.u - K.clear_m
        && made.v < c.v + c.h + K.clear_m && made.v + made.h > c.v - K.clear_m
        && !(few.includes(c) && made.u >= c.u + c.w && made.u - c.u - c.w >= 0.05) && !(few.includes(c) && c.u >= made.u + made.w && c.u - made.u - made.w >= 0.05))) continue;
      added.push(made);
    }
  });
  // A window with one straight over it and one straight under it, and none between: a stair's small window is on one storey only,
  // so this needs no twin (the owner, 2026-12-31). It is as high in the wall as that storey's own windows.
  for (let i = 1; i + 1 < rows.length; i += 1) for (const m of rows[i + 1]) {
    const row = rows[i], under = rows[i - 1].find((o) => over(o, m));
    if (!under || !like(m.w, under.w) || [...row, ...added].some((o) => over(o, m) && Math.abs(o.v - row[0].v) < 0.5 * row[0].h)) continue;
    const mate = row.reduce((p, q) => (Math.abs(q.h - m.h) < Math.abs(p.h - m.h) ? q : p));
    if (!like(mate.h, m.h)) continue;
    const made = { ...m, id: `${m.id ?? "window"}:between:${i}`, u: (m.u + under.u) / 2, w: (m.w + under.w) / 2, v: mate.v, h: mate.h, grade: "inferred_from_alignment", inferredMissed: true };
    if (Number.isFinite(fit.width_m) && (made.u < 0 || made.u + made.w > fit.width_m)) continue;
    if ([...all.filter(good), ...added].some((c) => made.u < c.u + c.w + 0.05 && made.u + made.w > c.u - 0.05
      && made.v < c.v + c.h + K.clear_m && made.v + made.h > c.v - K.clear_m)) continue;
    added.push(made);
  }
  return added.length ? [...all, ...added] : all;
}
//: The faces of a house's front (the flat wall and each side of a bay), along the photograph's own
//: line: ``u0``..``u1`` on it, and how much of the wall a metre of the line is (``scale``). Edges
//: that hardly turn are one face.
function frontFaces(entry, f, tx, tz, out, span) {
  const ring = entry.local, n = ring.length - (Math.hypot(ring[0][0] - ring.at(-1)[0], ring[0][1] - ring.at(-1)[1]) < 1e-6 ? 1 : 0), edges = [];
  const signed = ring.reduce((sum, p, i) => { const q = ring[(i + 1) % ring.length]; return sum + p[0] * q[1] - q[0] * p[1]; }, 0);
  for (let i = 0; i < n; i += 1) {
    const p = ring[i], q = ring[(i + 1) % n], L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (L < 0.03) continue;
    const ex = (q[0] - p[0]) / L, ez = (q[1] - p[1]) / L, normal = signed > 0 ? [ez, -ex] : [-ez, ex];
    const off = Math.max(Math.abs((p[0] - f[0]) * -tz + (p[1] - f[1]) * tx), Math.abs((q[0] - f[0]) * -tz + (q[1] - f[1]) * tx));
    const s = (p[0] - f[0]) * tx + (p[1] - f[1]) * tz, e = (q[0] - f[0]) * tx + (q[1] - f[1]) * tz;
    const facing = normal[0] * out[0] + normal[1] * out[1];
    if (facing < 0.25 || off > 1.3 || Math.max(s, e) < -0.1 || Math.min(s, e) > span + 0.1) { edges.push(null); continue; }
    edges.push({ u0: Math.min(s, e), u1: Math.max(s, e), scale: L / Math.abs(e - s), way: [ex, ez] });
  }
  const faces = [];
  for (const e of edges) {
    const last = faces.at(-1);
    if (e && last && last.live && last.way[0] * e.way[0] + last.way[1] * e.way[1] > 0.995) {
      last.scale = (last.scale * (last.u1 - last.u0) + e.scale * (e.u1 - e.u0)) / (last.u1 - last.u0 + e.u1 - e.u0);
      last.u0 = Math.min(last.u0, e.u0); last.u1 = Math.max(last.u1, e.u1); last.way = e.way;
    } else { if (last) last.live = false; if (e) faces.push({ ...e, live: true }); }
  }
  // (A ring begun in the middle of the front: its last edge and its first are one face.)
  const head = faces[0], tail = faces.at(-1);
  if (faces.length > 1 && edges[0] && edges.at(-1) && head.way[0] * tail.way[0] + head.way[1] * tail.way[1] > 0.995) {
    head.u0 = Math.min(head.u0, tail.u0); head.u1 = Math.max(head.u1, tail.u1); faces.pop();
  }
  return faces;
}
//: Every window of a front whole, on one face of it (the owner, 2026-12-25: windows were folded round
//: the corners of the bays). A window goes to the face it is most on. The windows of a storey that
//: are too near a corner, or over it, are moved along their face to clear it, and made narrower,
//: all alike, only where the face has not the room. A window that clears its corners is not touched.
//: One read as a single window across the most of two faces is a window on each of them.
const BAY_WINDOW = { corner_m: 0.1, gap_m: 0.17, least_m: 0.28, whole: 0.6 };
function windowsOnFaces(windows, faces) {
  const K = BAY_WINDOW, room = faces.map((face) => (face.u1 - face.u0) - 2 * K.corner_m / face.scale), out = [];
  const sets = new Map();
  for (const o of windows) {
    let best = -1, most = 0.02;
    const across = [], put = (i, w) => { if (!sets.has(i)) sets.set(i, []); sets.get(i).push(w); };
    faces.forEach((face, i) => {
      if (room[i] * face.scale < K.least_m) return;
      const from = Math.max(o.u, face.u0), on = Math.min(o.u + o.w, face.u1) - from;
      if (on >= K.whole * (face.u1 - face.u0)) across.push([i, from, on]);
      if (on > most + 1e-6) { most = on; best = i; }
    });
    if (best < 0) continue;
    if (across.length < 2) { put(best, o); continue; }
    for (const [i, u, w] of across) put(i, { ...o, id: `${o.id ?? "window"}:face:${i}`, u, w,
      design: o.design && { ...o.design, vertical_bars: [] } });
  }
  for (const [i, set] of sets) {
    const face = faces[i], lo = face.u0 + K.corner_m / face.scale, hi = face.u1 - K.corner_m / face.scale;
    const rows = [];
    for (const o of [...set].sort((p, q) => p.v - q.v)) {
      const row = rows.find((r) => r.some((m) => Math.min(o.v + o.h, m.v + m.h) - Math.max(o.v, m.v) > 0.05));
      if (row) row.push(o); else rows.push([o]);
    }
    for (const row of rows) {
      row.sort((p, q) => p.u - q.u);
      // One over another within a row (a transom read apart) moves with it: a column of its own.
      const columns = [];
      for (const o of row) {
        const last = columns.at(-1);
        if (last && Math.min(last.u + last.w, o.u + o.w) - Math.max(last.u, o.u) > 0.5 * Math.min(last.w, o.w)) {
          const end = Math.max(last.u + last.w, o.u + o.w); last.w = end - last.u; last.of.push(o);
        } else columns.push({ u: o.u, w: o.w, of: [o] });
      }
      if (columns.every((c, k) => c.u >= lo - 1e-9 && c.u + c.w <= hi + 1e-9)) { out.push(...row); continue; }
      const gaps = columns.slice(1).map((c, k) => Math.max(0.02, Math.min(K.gap_m / face.scale, c.u - columns[k].u - columns[k].w)));
      const free = hi - lo - gaps.reduce((t, g) => t + g, 0), wide = columns.reduce((t, c) => t + c.w, 0), share = Math.min(1, free / wide);
      if (!(share > 0)) continue;
      const at = columns.map((c) => ({ w: c.w * share, u: c.u + c.w * (1 - share) / 2 }));
      for (let k = 0, from = lo; k < at.length; k += 1) { at[k].u = Math.max(at[k].u, from); from = at[k].u + at[k].w + (gaps[k] || 0); }
      for (let k = at.length - 1, to = hi; k >= 0; k -= 1) { at[k].u = Math.min(at[k].u, to - at[k].w); to = at[k].u - (gaps[k - 1] || 0); }
      columns.forEach((c, k) => { for (const o of c.of) out.push({ ...o, u: at[k].u + (o.u - c.u) * share, w: o.w * share, fittedToFace: true }); });
    }
  }
  return out;
}
function frontageWindowsOnEdge(entry, a, b, length, bottom) {
  const fit = frontageFitFor(entry.way);
  if (!fit || !fit.a || !fit.b || ![...fit.a,...fit.b].every(Number.isFinite)) return null;
  const [ax, ay] = xy(...fit.a), [bx, by] = xy(...fit.b);
  const f = [ax, -ay], g = [bx, -by], span = Math.hypot(g[0]-f[0], g[1]-f[1]);
  if (span < .2) return null;
  const tx = (g[0]-f[0])/span, tz = (g[1]-f[1])/span;
  const out=frontageNormalFor(fit);if(!out)return null;
  const ex = (b[0]-a[0])/length, ez = (b[1]-a[1])/length;
  const aligned = ex*tx + ez*tz;
  const normalError = Math.max(Math.abs((a[0]-f[0])*-tz+(a[1]-f[1])*tx),
    Math.abs((b[0]-f[0])*-tz+(b[1]-f[1])*tx));
  // Existing bay returns are real parts of the front, not party walls. Only a
  // footprint-validated outward-facing edge can use the wider return envelope.
  const ring=entry.local;
  const signed=Array.isArray(ring) && ring.length>=4 ? ring.reduce((sum,p,i)=>{
    const q=ring[(i+1)%ring.length];return sum+p[0]*q[1]-q[0]*p[1];
  },0) : 0;
  const canonicalFace=Number.isFinite(signed) && Math.abs(signed)>.01;
  if(canonicalFace) {
    const outward=signed>0 ? [ez,-ex] : [-ez,ex];
    const facing=outward[0]*out[0]+outward[1]*out[1];
    if(facing<.25 || normalError>1.3)return null;
  } else if (Math.abs(aligned) < .96 || normalError > .8) return null;
  const start = (a[0]-f[0])*tx+(a[1]-f[1])*tz;
  const end = start + length*aligned;
  if (Math.max(start,end) < -.1 || Math.min(start,end) > span+.1) return null;
  // Every rectangle the fit called a window, panes read or not (coarse_openings.py): above the
  // ground storey an outline is a window.
  // (Guarded for the tools that lift this rule out of the page alone.)
  const openings = typeof completedFrontOpenings === "function" ? completedFrontOpenings(fit) : fit.openings || [];
  const seen = openings.filter(o=>(o.role || o.kind) === "window" && [o.u,o.v,o.w,o.h].every(Number.isFinite)
    && o.w > 0 && o.h > 0 && o.v>=0
    && (!Number.isFinite(fit.height_m) || o.v+o.h<=fit.height_m-.1));
  const placed = canonicalFace && typeof windowsOnFaces === "function" ? windowsOnFaces(seen, frontFaces(entry, f, tx, tz, out, span)) : seen;
  return placed.map(o => ({ ...o,
    u: aligned > 0 ? (o.u-start)/aligned : (o.u+o.w-start)/aligned,
    design: o.design && { ...o.design, vertical_bars: (o.design.vertical_bars || []).map(t=>aligned > 0 ? t : 1-t) },
    w: o.w/Math.abs(aligned), v: bottom+o.v, grade: o.inferredMissed ? "inferred_from_alignment" : "image_on_prior_geometry" }))
    .flatMap(o=>{
      if(!canonicalFace)return o.u>=.08 && o.u+o.w<=length-.08 ? [o] : [];
      const left=Math.max(0,o.u),right=Math.min(length,o.u+o.w);
      if(right-left<.03)return [];
      const fullLeft=Math.abs(left-o.u)<.001,fullRight=Math.abs(right-o.u-o.w)<.001;
      return [{...o,u:left,w:right-left,frameLeft:fullLeft,frameRight:fullRight,
        sourceOpeningId:o.id,projectionBasis:"photo_on_existing_canonical_front_surface",
        design:o.design && {...o.design,vertical_bars:(o.design.vertical_bars || [])
          .map(t=>(o.u+o.w*t-left)/(right-left)).filter(t=>t>0 && t<1)}}];
    });
}

function homeWindowLayout(entry, spec) {
  if (entry.way.parkFacility || entry.way._structure) return [];
  const id = String(entry.way.osm_id);
  const bottom = spec.base, top = bottom + spec.height, floor = entryFloorY(entry);
  if (top - floor < 2.3) return null;
  // How steep the ground is under the house: the rise across its footprint's corners.
  let lowest = Infinity, highest = -Infinity;
  for (const [px, pz] of entry.local) {
    const g = terrainGroundAt(px, pz);
    lowest = Math.min(lowest, g); highest = Math.max(highest, g);
  }
  const hillside = highest - lowest > HILLSIDE_RISE_M;
  const storeys = homeStoreyCount(entry, top - floor);
  const oneStoreyShop = typeof singleStoreyShop === "function" && singleStoreyShop(entry.way, top - floor);
  const groundStoreyM = (top - floor) / Math.max(1, storeys);
  // (As the floors divide; guarded for the tools that lift this rule out of the page alone.)
  const storeyM = typeof homeStoreyHeight === "function" ? homeStoreyHeight(entry, top - floor) : groundStoreyM;
  const front = entry.way._frontDoor;
  const edges = [];
  for (let edge = 0; edge + 1 < entry.local.length; edge += 1) {
    const a = entry.local[edge], b = entry.local[edge + 1];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 0.2) continue;
    const ux = (b[0] - a[0]) / length, uz = (b[1] - a[1]) / length;
    let nx = -uz, nz = ux;
    const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
    if (!insideFootprint(entry, mx + nx * 0.2, mz + nz * 0.2)) { nx = -nx; nz = -nz; }
    // Every door on this edge reserves its opening from the ground to above the door -- with
    // room either side for a stoop's walls -- and so does every garage the city's kerb cuts put
    // on it, and the front door's picture: a window never overlaps any of them.
    const reserved = [];
    for (const d of (entry.doors || []).filter((d) => d.edge === edge)) {
      const w = Math.max(d.width + 0.9, 1.9);
      reserved.push({ u: (d.t0 + d.t1) / 2 * length - w / 2, w, v: bottom,
        h: floor - bottom + DOOR_HEIGHT_M + 0.3, kind: "door" });
    }
    if (front) {
      const off = (front.x - a[0]) * nx + (front.z - a[1]) * nz;
      const u = (front.x - a[0]) * ux + (front.z - a[1]) * uz;
      if (Math.abs(off) < 0.6 && u > -0.5 && u < length + 0.5) {
        reserved.push({ u: u - FRONT_DOOR_PANEL_W_M / 2, w: FRONT_DOOR_PANEL_W_M, v: bottom,
          h: Math.max(3.35, floor - bottom + DOOR_HEIGHT_M + 0.3), kind: "door" });
      }
    }
    for (const g of entry.way.garages || []) {
      const [gax, gay] = xy(g.a[0], g.a[1]), [gbx, gby] = xy(g.b[0], g.b[1]);
      const gx = gax + (gbx - gax) * g.t, gz = -(gay + (gby - gay) * g.t);
      const off = (gx - a[0]) * nx + (gz - a[1]) * nz;
      const u = (gx - a[0]) * ux + (gz - a[1]) * uz;
      if (Math.abs(off) > 1.0 || u < -0.5 || u > length + 0.5) continue;
      const w = Math.min(g.w || 2.6, length);
      reserved.push({ u: u - w / 2, w, v: bottom, h: (Number.isFinite(g.h) ? g.h : GARAGE_HEIGHT_M) + 0.2, kind: "garage" });
    }
    // A wall a person edited carries their windows (docs/exterior-editor.mjs), drawn over it.
    if (editedEdge(entry.way, a, b)) { edges.push({ edge, a, b, length, ux, uz, nx, nz, windows: [] }); continue; }
    const observed = HOME_OPENINGS.buildings[id]?.walls[String(edge)];
    // A wall that wears its own photograph shows its own windows: none is added there, or its
    // frame stands out through the picture of the real one.
    const photographed = photographedEdge(a, b);
    const fitted = frontageWindowsOnEdge(entry, a, b, length, bottom);
    const candidates = fitted || (observed ? observed.map(([u, v, w, h, confidence]) => ({
      u, v: bottom + v, w, h, confidence, kind: "window", grade: "image_on_prior_geometry" }))
      // (A one-storey shop has its shop front and no made-up windows over it.)
      : oneStoreyShop ? [] : designedHomeWindows(length, floor, top, spec.seed + edge * 59, storeys, reserved));
    const groundOut = (u) => terrainGroundAt(a[0] + ux * u - nx * 0.3, a[1] + uz * u - nz * 0.3);
    const windows = photographed ? [] : candidates.filter((o) => o.v >= floor + 0.15 && o.v + o.h <= top - 0.15
      // Never on a garage door or a door, nor strangely near one: clear of each by its own
      // margin (WINDOW_CLEAR_OF), whichever source the window came from.
      && !windowTooNear(o, reserved)
      // No window touches the ground, at either end of its sill.
      && o.v >= Math.max(groundOut(o.u), groundOut(o.u + o.w)) + WINDOW_GROUND_CLEAR_M
      // A house on a steep hill is partly in the hill on its ground storey: no window is
      // guessed there; only a window measured in a photograph stands on that storey.
      && !(hillside && o.grade !== "image_on_prior_geometry" && o.v < floor + groundStoreyM)
      && [0.2, 0.5, 0.8].every((t) => {
        const neighbour = buildingAt(a[0] + ux * (o.u + o.w * t) - nx * 0.15,
          a[1] + uz * (o.u + o.w * t) - nz * 0.15);
        return !neighbour || String(neighbour.osm_id) === id;
      }))
      // Each in its own storey: none through the floor above it (windowInItsStorey).
      .map((o) => (typeof windowInItsStorey === "function" ? windowInItsStorey(o, floor, storeyM, top) : o)).filter(Boolean);
    edges.push({ edge, a, b, length, ux, uz, nx, nz, windows });
  }
  if (typeof dressWindows === "function") dressWindows(id, edges.flatMap((e) => e.windows));   // (one design a window shape)
  return { bottom, top, floor, edges };
}

// Clear, neutral glazing in both directions. Interior pixels in a photograph are not glass
// colour or permanent architecture: curtains/blinds do not become painted window panes.
function shellGlassOpacity(distance) {
  // The same glass from either side at any distance (its opacity looking straight through: the
  // slant is the shader's); photographed curtains and blinds are not glass.
  return WINDOW_GLASS.opacity;
}

function homeWindowArchSpring(o) {
  const s=o.design?.arch_spring_fraction;
  return o.design?.shape==="arched" && Number.isFinite(s) && s>=.35 && s<=.85
    && o.frameLeft!==false && o.frameRight!==false ? s : null;
}
function homeWindowCrown(o,t) {
  const spring=homeWindowArchSpring(o);
  return spring===null ? o.h : o.h*(spring+(1-spring)*Math.sqrt(Math.max(0,1-(2*t-1)**2)));
}
function homeWindowShape(o,inset=0) {
  const shape=new THREE.Shape(),w=o.w-2*inset,h=o.h-2*inset;
  shape.moveTo(inset,inset);shape.lineTo(o.w-inset,inset);
  const spring=homeWindowArchSpring(o);
  if(spring===null) {shape.lineTo(o.w-inset,o.h-inset);shape.lineTo(inset,o.h-inset);}
  else for(let i=0;i<=32;i++) {
    const t=1-i/32;shape.lineTo(inset+w*t,inset+h*(spring+(1-spring)*Math.sqrt(Math.max(0,1-(2*t-1)**2))));
  }
  shape.closePath();return shape;
}
function homeWindowPaneGeometry(o) {
  if(homeWindowArchSpring(o)===null)return new THREE.PlaneGeometry(o.w,o.h);
  const geometry=new THREE.ShapeGeometry(homeWindowShape(o));
  // Its uv 0 to 1 across the pane, as a plain pane's: the glass finds its edges by them (grime).
  const uv=geometry.getAttribute("uv");
  for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)/o.w,uv.getY(i)/o.h);
  geometry.translate(-o.w/2,-o.h/2,0);return geometry;
}
function homeWindowArchCorners(a,ux,uz,o,uvMap,inset=0) {
  const position=[],uv=[];
  for(let i=0;i<32;i++) {
    const x0=o.u+o.w*i/32,x1=o.u+o.w*(i+1)/32,
      y0=o.v+homeWindowCrown(o,i/32),y1=o.v+homeWindowCrown(o,(i+1)/32),top=o.v+o.h;
    for(const [u,v] of [[x0,y0],[x1,y1],[x1,top],[x0,y0],[x1,top],[x0,top]]) {
      position.push(a[0]+ux*u-uz*inset,v,a[1]+uz*u+ux*inset);uv.push(...uvMap(u,v));
    }
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute("position",new THREE.Float32BufferAttribute(position,3));
  geometry.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));geometry.computeVertexNormals();return geometry;
}
function updateShellGlass() {
  for (const entry of homeShells) {
    const glass = entry.homeShell?.glass;
    if (!glass) continue;
    const d = Math.hypot((entry.minX + entry.maxX) / 2 - camera.position.x,
      (entry.minZ + entry.maxZ) / 2 - camera.position.z);
    for(const material of entry.homeShell.glasses || [glass]) material.opacity = shellGlassOpacity(d);
  }
  // The porch lamps: lit as the street lamps are (the stand-in's lamp strength, 0 by day).
  const night = globalThis.__kerbsideProxyLight?.lamp?.value?.w ?? 0;
  if (HOUSE_LAMP_GLOW.emissiveIntensity !== night * 2.2) HOUSE_LAMP_GLOW.emissiveIntensity = night * 2.2;
}

// ---- house detail (docs/house-detail.mjs, docs/100 part 5) -------------------------------------
//
// What a near house's shell adds on and in its measured walls: the reveal of each opening, the
// glass set back in it, casings, sills, sashes and muntins, belt courses and a parapet cap on the
// street front, its downspouts, meters, vents, number, mailbox and lamps, and curtains
// inside its windows. Nothing measured moves.
// Until the module arrives the shells are built as before, and are built again once it has.
let HOUSE_DETAIL = null;
if (typeof sharedAsset === "function") import(sharedAsset("house-detail.mjs")).then((m) => {
  HOUSE_DETAIL = m;
  for (const e of homeShells) e.shellNeedsRebuild = true;
}).catch((error) => console.warn("kerbside: no house detail", error));
//: The curtains' cloths and folds (docs/curtains.mjs), the same the new homes' rooms have.
let CURTAINS = null;
if (typeof sharedAsset === "function") import(sharedAsset("curtains.mjs")).then((m) => {
  CURTAINS = m;
  for (const e of homeShells) e.shellNeedsRebuild = true;
}).catch((error) => console.warn("kerbside: no curtains", error));
//: The fixtures' own materials, shared by every house.
const HOUSE_FIXTURE_MATERIALS = {
  metal: new THREE.MeshStandardMaterial({ color: 0x8e9396, roughness: 0.55, metalness: 0.6 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x1d1e1f, roughness: 0.6, metalness: 0.3 }),
  vent: new THREE.MeshStandardMaterial({ color: 0x2e2c29, roughness: 0.9, metalness: 0.2 }),
  rod: new THREE.MeshStandardMaterial({ color: 0x3b3a38, roughness: 0.4, metalness: 0.7 }),
  inside: new THREE.MeshStandardMaterial({ color: 0xf0ece2, roughness: 0.6, metalness: 0 }),   // a window's trim in the room
  camera: new THREE.MeshStandardMaterial({ color: 0xe8e8e4, roughness: 0.45, metalness: 0.1 }),
  brass: new THREE.MeshStandardMaterial({ color: 0x9a7b42, roughness: 0.45, metalness: 0.6 }),
  mailGreen: new THREE.MeshStandardMaterial({ color: 0x2f4034, roughness: 0.55, metalness: 0.2 }),
  lens: new THREE.MeshStandardMaterial({ color: 0x0b0d10, roughness: 0.08, metalness: 0.4 }),
};
HOUSE_FIXTURE_MATERIALS.inside.userData.kbIndoor = HOUSE_FIXTURE_MATERIALS.rod.userData.kbIndoor = true;
// (In the house's own woodwork once its rooms are laid out: room-trim.mjs dressWindows, docs/154.)
HOUSE_FIXTURE_MATERIALS.inside.userData.windowTrim = true;
const HOUSE_LAMP_GLOW = new THREE.MeshStandardMaterial({ color: 0xf2e6c8, roughness: 0.3, metalness: 0, emissive: 0xffd9a0, emissiveIntensity: 0 });
const curtainMaterials = new Map();
function curtainMaterial(colour) {
  if (!curtainMaterials.has(colour)) { const m = new THREE.MeshStandardMaterial({ color: colour, roughness: 0.92, metalness: 0, side: THREE.DoubleSide }); m.userData.kbIndoor = true; curtainMaterials.set(colour, m); }
  return curtainMaterials.get(colour);
}
//: Stucco's orange peel and the slow change in its roughness: one normal and one roughness picture
//: for every rendered wall, tiled at about 0.6 m and 4 m (the colour is the wall's own).
let STUCCO_NORMAL = null, WALL_ROUGHNESS = null;
function stuccoMaps() {
  if (STUCCO_NORMAL) return { normal: STUCCO_NORMAL, rough: WALL_ROUGHNESS };
  const n = 128, h = new Float32Array(n * n);
  // A tileable bumpy height: a few octaves of value noise on a wrapped lattice.
  const lat = (g, s) => { const a = new Float32Array(g * g); for (let i = 0; i < a.length; i += 1) a[i] = random(s * 977 + i * 13); return a; };
  for (const [g, amp, s] of [[16, 0.5, 1], [32, 0.3, 2], [64, 0.2, 3]]) {
    const L = lat(g, s);
    for (let y = 0; y < n; y += 1) for (let x = 0; x < n; x += 1) {
      const fx = x / n * g, fy = y / n * g, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
      const v = (i, j) => L[((j + g) % g) * g + ((i + g) % g)];
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      h[y * n + x] += amp * ((v(x0, y0) * (1 - sx) + v(x0 + 1, y0) * sx) * (1 - sy) + (v(x0, y0 + 1) * (1 - sx) + v(x0 + 1, y0 + 1) * sx) * sy);
    }
  }
  const data = new Uint8Array(n * n * 4), rough = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y += 1) for (let x = 0; x < n; x += 1) {
    const H = (i, j) => h[((j + n) % n) * n + ((i + n) % n)];
    const dx = (H(x + 1, y) - H(x - 1, y)) * 2.2, dy = (H(x, y + 1) - H(x, y - 1)) * 2.2, len = Math.hypot(dx, dy, 1), o = (y * n + x) * 4;
    data[o] = Math.round((-dx / len * 0.5 + 0.5) * 255); data[o + 1] = Math.round((-dy / len * 0.5 + 0.5) * 255); data[o + 2] = Math.round((1 / len * 0.5 + 0.5) * 255); data[o + 3] = 255;
    const r = Math.round(255 * (0.86 + 0.14 * h[y * n + x]));
    rough[o] = rough[o + 1] = rough[o + 2] = r; rough[o + 3] = 255;
  }
  STUCCO_NORMAL = new THREE.DataTexture(data, n, n, THREE.RGBAFormat); STUCCO_NORMAL.wrapS = STUCCO_NORMAL.wrapT = THREE.RepeatWrapping;
  STUCCO_NORMAL.generateMipmaps = true; STUCCO_NORMAL.minFilter = THREE.LinearMipmapLinearFilter; STUCCO_NORMAL.needsUpdate = true;
  WALL_ROUGHNESS = new THREE.DataTexture(rough, n, n, THREE.RGBAFormat); WALL_ROUGHNESS.wrapS = WALL_ROUGHNESS.wrapT = THREE.RepeatWrapping;
  WALL_ROUGHNESS.generateMipmaps = true; WALL_ROUGHNESS.minFilter = THREE.LinearMipmapLinearFilter; WALL_ROUGHNESS.needsUpdate = true;
  return { normal: STUCCO_NORMAL, rough: WALL_ROUGHNESS };
}
//: A wall's surface given its bumps: stucco, concrete and painted render take the orange peel;
//: every wall but glass and metal the slow roughness change. ``uScale``/``vScale`` are the metres
//: one unit of its uv spans (the facade's own map, FACADE_UV).
function giveWallSurface(material, cladding, uScale, vScale) {
  if (!material || !cladding || cladding.name === "glass" || cladding.name === "metal") return;
  const maps = stuccoMaps();
  // (A wall drawn with relief has its surface from that, in the world's own metres: module 02 WALL_RELIEF.)
  if (["stucco", "concrete", "painted"].includes(cladding.name) && !(typeof WALL_RELIEF !== "undefined" && WALL_RELIEF.of(material))) {
    material.normalMap = maps.normal.clone(); material.normalMap.repeat.set(uScale / 0.6, vScale / 0.6); material.normalMap.needsUpdate = true;
    material.normalScale = new THREE.Vector2(0.45, 0.45);
  }
  material.roughnessMap = maps.rough.clone(); material.roughnessMap.repeat.set(uScale / 4, vScale / 4); material.roughnessMap.needsUpdate = true;
  material.needsUpdate = true;
}
//: A box in a wall's frame (house-detail.mjs: centre u, v, n; size w, h, d) as a mesh.
//: A box whose back face would lie on the wall's face (a belt course, a quoin, a fixture's plate:
//: centred half its depth out) is sunk this far into the wall instead, its front where it was. The
//: two faces in one plane fought for the depth buffer -- the flickering horizontal lines across
//: houses at their floor lines, 2026-12-12.
const WALL_BOX_SINK_M = 0.015;
function wallBox(a, ux, uz, nx, nz, b, material) {
  let d = Math.max(0.004, b.d), n = b.n;
  if (Math.abs(n + d / 2) < 0.006) { d += WALL_BOX_SINK_M; n += WALL_BOX_SINK_M / 2; }
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.004, b.w), Math.max(0.004, b.h), d), material);
  mesh.position.set(a[0] + ux * b.u + nx * n, b.v, a[1] + uz * b.u + nz * n);
  mesh.rotation.y = Math.atan2(-nx, -nz);
  return mesh;
}
//: A letter box or a meter as made things: each was one plain box, and beside a door read as a
//: black square hung on the wall (the owner, 2026-12-23). ``put`` lays one box or disc on the wall
//: (in the fixture's own frame, metres from its middle; ``out`` from its face to the street).
function houseBoxParts(b, seed) {
  const H = HOUSE_FIXTURE_MATERIALS, parts = [], face = b.n - b.d / 2;
  const put = (u, v, w, h, d, out, material, round = false) => parts.push({ box: { u: b.u + u, v: b.v + v, w, h, d, n: face - out - d / 2 }, material, round });
  if (b.kind === "mailbox") {
    const body = [H.dark, H.metal, H.camera, H.mailGreen][(seed >>> 3) % 4], trim = body === H.dark || body === H.mailGreen ? H.brass : H.dark;
    parts.push({ box: { ...b, h: b.h * 0.8, v: b.v - b.h * 0.1, w: b.w * 0.92 }, material: body });
    put(0, b.h * 0.36, b.w, 0.05, b.d + 0.025, -b.d, body);                 // the lid, over its front
    put(0, b.h * 0.24, b.w * 0.62, 0.012, 0.004, 0, trim);                  // the slot
    put(0, 0, b.w * 0.3, 0.035, 0.004, 0, trim);                            // the name plate
    for (const s of [-1, 1]) put(s * b.w * 0.28, -b.h * 0.54, 0.014, 0.03, 0.06, -0.08, trim);   // the newspaper hooks
  } else if (b.kind === "gas_meter") {
    parts.push({ box: { ...b, h: b.h * 0.6, v: b.v + b.h * 0.14, d: b.d * 0.72, n: b.n + b.d * 0.1 }, material: H.metal });
    put(0, b.h * 0.2, 0.15, 0.09, 0.02, -b.d * 0.24, H.camera);             // the index, white behind its glass
    put(0, b.h * 0.2, 0.12, 0.03, 0.004, -b.d * 0.24 + 0.02, H.lens);
    for (const s of [-1, 1]) put(s * b.w * 0.34, -b.h * 0.33, 0.034, b.h * 0.36, 0.034, -b.d * 0.6, H.vent);     // its pipes, to the ground
    put(b.w * 0.34, -b.h * 0.2, 0.09, 0.09, 0.08, -b.d * 0.7, H.metal, true);                                    // the regulator
  } else {
    parts.push({ box: { ...b, d: b.d * 0.55, n: b.n + b.d * 0.225 }, material: H.metal });
    put(0, b.h * 0.08, 0.17, 0.17, 0.075, -b.d * 0.45, H.lens, true);       // the round glass of the meter
    put(0, b.h * 0.08, 0.186, 0.186, 0.02, -b.d * 0.45, H.camera, true);
    put(0, b.h * 0.08, 0.09, 0.028, 0.004, -b.d * 0.45 + 0.075, H.camera);
  }
  return parts;
}
function wallDisc(a, ux, uz, nx, nz, b, material) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(b.w / 2, b.w / 2, b.d, 14).rotateX(Math.PI / 2), material);
  mesh.position.set(a[0] + ux * b.u + nx * b.n, b.v, a[1] + uz * b.u + nz * b.n);
  mesh.rotation.y = Math.atan2(-nx, -nz);
  return mesh;
}
//: The lamp by a door as it is modelled (Spawn's iron wall lantern, docs/city/models/street): its
//: back plate on the wall, its lantern out from it, its middle at the lamp's height. The model's
//: plate is at its +z and the lantern hangs towards -z; its foot is at y 0 and it is 0.40 m tall.
const WALL_LANTERN_MODEL = "wall-lantern";
function wallLanternAt(a, ux, uz, nx, nz, b) {
  const model = streetModelNow(WALL_LANTERN_MODEL).scene.clone();
  model.traverse((o) => { if (o.isMesh) { o.userData.sharedStreetModel = true; o.userData.surface = "furniture:wall_lantern"; } });
  const back = 0.143;   // the plate's face, from the model's middle
  model.position.set(a[0] + ux * b.u - nx * back, b.v - 0.2, a[1] + uz * b.u - nz * back);
  model.rotation.y = Math.atan2(-nx, -nz) + Math.PI;
  return model;
}
//: A flat quad on a wall, ``out`` metres out from its face, facing the street.
function wallQuad(a, ux, uz, nx, nz, q, out, material) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(q.w, q.h), material);
  mesh.position.set(a[0] + ux * q.u - nx * out, q.v, a[1] + uz * q.u - nz * out);
  mesh.rotation.y = Math.atan2(-nx, -nz);
  return mesh;
}
//: An opening's reveal: its outline returned into the wall, in the wall's own material.
function revealMesh(a, ux, uz, nx, nz, outline, depth, uvMap, material) {
  const position = [], uv = [];
  for (const quad of HOUSE_DETAIL.revealQuads(outline, depth)) {
    const P = quad.map(([u, v, n]) => [a[0] + ux * u + nx * n, v, a[1] + uz * u + nz * n]);
    const T = quad.map(([u, v, n]) => uvMap(u + n, v));
    for (const k of [0, 1, 2, 0, 2, 3]) { position.push(...P[k]); uv.push(...T[k]); }
  }
  if (!position.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return new THREE.Mesh(g, material);
}
//: The house number, painted on a small plate: one picture per house (only the near few have one).
function houseNumberMaterial(text) {
  const c = document.createElement("canvas"); c.width = 160; c.height = 64;
  const x = c.getContext("2d");
  x.fillStyle = "#f2efe6"; x.fillRect(0, 0, 160, 64);
  x.fillStyle = "#1c1c1c"; x.font = "bold 44px Georgia, serif"; x.textAlign = "center"; x.textBaseline = "middle";
  x.fillText(text.slice(0, 6), 80, 35);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, metalness: 0.1 });
}
//: The garage openings on one wall of a house (its footprint edge from ``a``, along ux, uz):
//: wherever its building's wall was cut for one (garageFrameFor, cutGarageOpenings), the same
//: rectangle -- along the wall, from the door's foot to its head.
//: ``every`` with the doors that stand on their wall uncut (a building too shallow for a garage).
function garageCutsOnEdge(entry, a, ux, uz, length, every = false) {
  const out = [];
  for (const g of entry.way.garages || []) {
    const f = typeof garageFrameFor === "function" ? garageFrameFor(g) : null;
    if (!f || !(every || f.depth > 0)) continue;
    const cx = f.cx, cz = -f.cy;
    const u = (cx - a[0]) * ux + (cz - a[1]) * uz, off = (cx - a[0]) * -uz + (cz - a[1]) * ux;
    if (Math.abs(off) > 0.05 || u < 0 || u > length) continue;
    out.push({ u: u - f.width / 2, w: f.width, v: f.base, h: f.height, kind: "garage" });
  }
  return out;
}
//: A shell's garage door leaves, by door (module 31 folds one away while the door is up).
const SHELL_GARAGE_LEAVES = new Map();
//: The garage doors of a house drawn with depth: the jambs and head round each and the rubber seal
//: at its foot (``fixed``, batched with the shell), and each door's leaf -- its panels raised as the
//: door's own picture draws them (garageTexture's grids) -- a group of its own (``leaves``).
function garageDoorDetail(id, frame) {
  const fixed = [], leaves = [];
  if (typeof GARAGE_DOORS === "undefined") return { fixed, leaves };
  for (const g of GARAGE_DOORS.values()) {
    if (g.building !== id) continue;
    const base = Number.isFinite(g.base) ? g.base : 0;
    const leaf = new THREE.Group();
    leaf.name = `garage-leaf:${g.key}`;
    let out = fixed;
    // A plane faces +z turned by yaw: its face's normal, out to the street, and along it.
    const fx = Math.sin(g.yaw), fz = Math.cos(g.yaw), ax = Math.cos(g.yaw), az = -Math.sin(g.yaw);
    const put = (along, up, out_m, w, h, d, material, uvRect = null) => {
      const geo = new THREE.BoxGeometry(w, h, d);
      if (uvRect) { const uv = geo.getAttribute("uv"); for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uvRect[0] + uv.getX(i) * (uvRect[2] - uvRect[0]), uvRect[1] + uv.getY(i) * (uvRect[3] - uvRect[1]));
        // (Its back, corners 20-23, by the same picture as the sheet's back round it: turned about.)
        for (let i = 20; i < 24; i += 1) uv.setX(i, uvRect[0] + uvRect[2] - uv.getX(i)); }
      const m = new THREE.Mesh(geo, material);
      m.position.set(g.x + ax * along + fx * out_m, base + up, g.z + az * along + fz * out_m);
      m.rotation.y = g.yaw;
      if (out === fixed) fixed.push(m); else leaf.add(m);
    };
    const jw = 0.09;
    for (const s of [-1, 1]) put(s * (g.w / 2 + jw / 2), g.h / 2, 0.01, jw, g.h + jw, 0.05, frame);
    put(0, g.h + jw / 2, 0.01, g.w + 2 * jw, jw, 0.05, frame);
    out = leaf;
    put(0, 0.012, 0, g.w, 0.024, 0.054, HOUSE_FIXTURE_MATERIALS.dark);
    // The raised panels: the variant's grid (4 x 6 or 2 x 4), each a shallow box carrying its part
    // of the door's own picture, as proud of its back as of its face: with their backs in the
    // sheet's own plane the two were drawn through each other, from inside, in patches.
    if (g.map) {
      const [cols, rows] = g.variant === 5 ? [2, 4] : g.variant === 4 || g.variant === 0 ? [4, 6] : [0, 0];
      const mat = garagePanelMaterial(g.map);
      for (let r = 0; r < rows; r += 1) for (let c = 0; c < cols; c += 1) {
        const u0 = c / cols + 0.06 / cols, u1 = (c + 1) / cols - 0.06 / cols, v0 = 1 - (r + 1) / rows + 0.06 / rows, v1 = 1 - r / rows - 0.06 / rows;
        put((u0 + u1 - 1) / 2 * g.w, (v0 + v1) / 2 * g.h, 0, (u1 - u0) * g.w, (v1 - v0) * g.h, 0.024, mat, [u0, v0, u1, v1]);
      }
    }
    leaves.push({ key: g.key, leaf });
  }
  return { fixed, leaves };
}
const garagePanelMaterials = new Map();
function garagePanelMaterial(map) {
  if (!garagePanelMaterials.has(map)) garagePanelMaterials.set(map, new THREE.MeshStandardMaterial({ map, roughness: 0.74, metalness: 0 }));
  return garagePanelMaterials.get(map);
}
//: Whether a house's roof is flat (a parapet to cap): unless its data says it is pitched.
function homeRoofFlat(spec) {
  if (spec?.feature?.measuredRoof) return Boolean(spec.feature.measuredRoof.flat);
  const shape = spec?.feature?.roof || spec?.feature?.tags?.["roof:shape"] || spec?.feature?.roof_shape || "flat";
  return !["gabled", "hipped", "half-hipped", "gambrel", "saltbox", "mansard", "round", "pyramidal", "dome"].includes(shape);
}

function frontageOutcropsOnEdge(entry,a,b,length,bottom) {
  const fit=frontageFitFor(entry.way);if(!fit?.a || !fit?.b)return [];
  const [fx,fy]=xy(...fit.a),[gx,gy]=xy(...fit.b),dx=gx-fx,dz=fy-gy,L=Math.hypot(dx,dz);
  if(L<.2)return [];const tx=dx/L,tz=dz/L,ex=(b[0]-a[0])/length,ez=(b[1]-a[1])/length,alignment=ex*tx+ez*tz;
  // A residual is relative to this exact wall, not an already offset bay face.
  if(Math.abs(alignment)<.96 || Math.max(Math.abs((a[0]-fx)*-tz+(a[1]+fy)*tx),Math.abs((b[0]-fx)*-tz+(b[1]+fy)*tx))>.05)return [];
  const start=(a[0]-fx)*tx+(a[1]+fy)*tz;
  return (fit.outcrops || []).filter(o=>o.render && !o.canonical_relief_overlap && o.property_sha256 && o.property_source
    && [o.u,o.v,o.w,o.h,o.depth_m].every(Number.isFinite) && o.depth_m>0 && o.depth_m<=1.2
    && o.v>=0 && o.v+o.h<=fit.height_m-.04 && Array.isArray(o.profile)
    && o.profile.every(p=>p.length===2 && p.every(Number.isFinite) && p[0]>=o.u-.001 && p[0]<=o.u+o.w+.001 && p[1]>=0 && p[1]<=o.depth_m+.001))
    .map(o=>({...o,u:alignment>0 ? (o.u-start)/alignment : (o.u+o.w-start)/alignment,
      w:o.w/Math.abs(alignment),v:bottom+o.v,profile:o.profile.map(p=>[(p[0]-start)/alignment,p[1]]).sort((p,q)=>p[0]-q[0])}))
    .filter(o=>o.u>=0 && o.u+o.w<=length && !(
      Array.isArray(entry.local) && entry.local.some((p,i)=>{
        const q=entry.local[(i+1)%entry.local.length];
        const u0=(p[0]-fx)*tx+(p[1]+fy)*tz,u1=(q[0]-fx)*tx+(q[1]+fy)*tz;
        if(Math.abs(u1-u0)<.03)return false; // perpendicular party-wall edge
        const limits=[start+o.u*alignment,start+(o.u+o.w)*alignment];
        const left=Math.max(Math.min(...limits),Math.min(u0,u1)),right=Math.min(Math.max(...limits),Math.max(u0,u1));
        if(right-left<.03)return false;
        const n0=(p[0]-fx)*-tz+(p[1]+fy)*tx,n1=(q[0]-fx)*-tz+(q[1]+fy)*tx;
        const depths=[left,right].map(u=>n0+(u-u0)/(u1-u0)*(n1-n0));
        return Math.max(...depths)>=-1.3 && Math.min(...depths)<=1.3 && depths.some(n=>Math.abs(n)>.05);
      })
    ));
}

function homeOutcropSurfaces(a,ux,uz,nx,nz,bays,windows) {
  const surfaces=[],caps=[],used=new Set();
  for(const bay of bays) {
    const accepted=windows.filter(o=>o.u>=bay.u-.02 && o.u+o.w<=bay.u+bay.w+.02 && o.v>=bay.v && o.v+o.h<=bay.v+bay.h);
    accepted.forEach(o=>used.add(o));
    const plan=bay.profile.map(([u,n])=>[a[0]+ux*u-nx*n,a[1]+uz*u-nz*n]);
    caps.push({plan,bottom:bay.v,top:bay.v+bay.h,id:bay.id});
    for(let i=0;i+1<plan.length;i++) {
      const u0=bay.profile[i][0],u1=bay.profile[i+1][0],p=plan[i],q=plan[i+1],L=Math.hypot(q[0]-p[0],q[1]-p[1]);
      if(L<.001)continue;const sx=(q[0]-p[0])/L,sz=(q[1]-p[1])/L,sign=(-uz*nx+ux*nz)>=0 ? 1 : -1;
      const openings=accepted.flatMap(o=>{const left=Math.max(o.u,u0),right=Math.min(o.u+o.w,u1);
        if(right<=left || u1-u0<.001)return [];const scale=L/(u1-u0),w=(right-left)*scale;
        return [{...o,u:(left-u0)*scale,w,outcropId:bay.id,frameLeft:Math.abs(left-o.u)<.001,frameRight:Math.abs(right-o.u-o.w)<.001,design:o.design && {...o.design,
          vertical_bars:(o.design.vertical_bars || []).map(t=>(o.u+o.w*t-left)/(right-left)).filter(t=>t>0 && t<1)}}];});
      surfaces.push({a:p,length:L,ux:sx,uz:sz,nx:-sz*sign,nz:sx*sign,windows:openings,
        panels:wallPanels(L,bay.v,bay.v+bay.h,openings)});
    }
  }
  return {surfaces,caps,flatWindows:windows.filter(o=>!used.has(o))};
}

function homeOutcropCapGeometry(plan,y) {
  const shape=new THREE.Shape(plan.map(p=>new THREE.Vector2(p[0],p[1]))),geometry=new THREE.ShapeGeometry(shape);
  const position=geometry.getAttribute("position");
  for(let i=0;i<position.count;i++)position.setXYZ(i,position.getX(i),y,position.getY(i));
  geometry.computeVertexNormals();return geometry;
}

function buildHomeShell(entry) {
  const id = String(entry.way.osm_id), spec = HOME_RENDER.get(id);
  if (!spec || entry.homeShell || !entry.fit || !BUILDING_VISUAL_RANGES.has(id)) return;
  if(entryTunnelConflict(entry))return;
  // The windows the street is already shown, where they are drawn; otherwise worked out now.
  const laidOut = entry.decalLayout || homeWindowLayout(entry, spec);
  if (!laidOut) return;
  // In the headset too: a house with only its door read as a block of colour, and changed to
  // one with its windows each time it was rebuilt from a distance.
  const layout = laidOut;
  const { bottom, top, floor } = layout;
  // The same wall as the batched one it replaces: the same texture, mapped from the same end of
  // each wall at the same scale (FACADE_UV), and the same response to light -- including how
  // much of the sky it reflects. Any of these different and the house visibly changed the
  // moment its shell was built.
  const storeyM = facadeStoreyMetres(spec.height);
  const material = new THREE.MeshStandardMaterial({ map: bareFacadeTextureFor(spec.material, spec.seed),
    color: spec.tint, roughness: spec.material.rough, metalness: spec.material.metal,
    envMapIntensity: spec.material.name === "glass" ? 1.6 : spec.material.name === "metal" ? 1.1 : 0.35,
    side: THREE.DoubleSide });
  if (typeof facadeGlass === "function") facadeGlass(material, spec.material);   // (a metal or glass cladding mirrors the street)
  const group = new THREE.Group();
  group.name = `house-shell:${id}`;
  // This shell's own copies of the shared lining, glass and frame materials, disposed with it.
  const shellPlaster = plasterMaterial.clone();
  // The inside of the outside walls in the house's own paint, not plaster white: one of the plain
  // rooms' four (plainRoomPaint), the walls all one colour. Real rooms paint their own stretches.
  shellPlaster.color.setHex(plainRoomPaint(Math.abs(Number(entry.way.osm_id) || 0)));
  // An entry's walls are out of doors: the house's cladding, painted light (entryWallMaterial).
  const entryWalls = entryWallMaterial(entry.way).clone();
  const shellGlass = homeGlassMaterial.clone();
  if (typeof nightWindows === "function") nightWindows(shellGlass);   // (a clone loses the night's patch)
  realGlass(shellGlass, { paneUv: true });                             // (and the glass's)
  const shellGlassInside = realGlass(homeGlassInsideMaterial.clone(), { paneUv: true });
  const shellFrame = homeFrameMaterial.clone();
  // The inside of the walls and the inside of the glass are a room's (KB_INDOOR).
  shellPlaster.userData.kbIndoor = true; shellGlassInside.userData.kbIndoor = true;
  const bands=spec.appearanceBands || [{material:spec.material,tint:spec.tint,bottom:0,top:spec.height}];
  const bandMaterials=bands.map(b=>b.frontBasis ? new THREE.MeshStandardMaterial({
    map:bareFacadeTextureFor(b.material,spec.seed),color:b.tint,roughness:b.material.rough,metalness:b.material.metal,
    envMapIntensity:b.material.name==="glass" ? 1.6 : b.material.name==="metal" ? 1.1 : .35,side:THREE.DoubleSide}) : material);
  if (typeof facadeGlass === "function") for (let i = 0; i < bands.length; i += 1) if (bandMaterials[i] !== material) facadeGlass(bandMaterials[i], bands[i].material);
  // The wall's surface: orange peel on render, its roughness never quite even (house detail).
  const D = HOUSE_DETAIL;
  if (D) { giveWallSurface(material, spec.material, BAY_M, storeyM); for (let i = 0; i < bands.length; i += 1) if (bandMaterials[i] !== material) giveWallSurface(bandMaterials[i], bands[i].material, BAY_M, storeyM); }
  const seed = Math.abs(Number(entry.way.osm_id) || 0), trimKind = D ? D.trimKind(spec.material?.name) : "full";
  const tags = spec.feature?.tags || entry.way.tags || {};
  const trimMaterials=new Map();
  // The house's own way with its trim (house-detail.mjs houseStyle): its trim's tone where the
  // reading gave none -- white, cream, a dark accent or a shade of the wall.
  const style = D?.houseStyle ? D.houseStyle(seed, spec.material?.name) : null;
  let styleTrim = shellFrame;
  if (style && style.trimTone !== "white") {
    styleTrim = homeFrameMaterial.clone();
    if (style.trimTone === "cream") styleTrim.color.set("#e4d9bf");
    else if (style.trimTone === "accent") styleTrim.color.set(style.accent);
    else styleTrim.color.copy(new THREE.Color(spec.tint)).multiplyScalar(0.72);
    trimMaterials.set(`style:${style.trimTone}`, styleTrim);
  }
  // Quoins dressed a shade lighter than the render they stand out from, so a corner reads.
  let quoinMat = null;
  const quoinMaterial = () => {
    if (!quoinMat) { quoinMat = (bandMaterials[0] || material).clone(); quoinMat.color.multiplyScalar(1.12); }
    return quoinMat;
  };
  // As the decal reads until updateShellGlass sets it for the camera, the next frame.
  shellGlass.opacity = shellGlassOpacity(Infinity);
  const windowRegistry = [];
  // Each outside wall's inner face as laid -- its panels, with the doors and windows cut out --
  // for the rooms to paint (buildInterior).
  const liningFaces = [];
  const cutDoors = new Set();
  // The corner posts (module 24b): one on each outside corner of the house, foot to eaves, in its
  // trim, once the house's detail is in.
  const cornerKind = D ? cornerTrimKind(spec.material?.name, style, seed) : null;
  if (cornerKind) for (let i = 0; i < layout.edges.length; i += 1) {
    const here = layout.edges[i], prev = layout.edges[(i - 1 + layout.edges.length) % layout.edges.length];
    if (layout.edges.length < 3 || here.length < 0.6 || prev.length < 0.6) continue;
    // (None where the next house stands against the corner: a dark board from pavement to roof read as a slot.)
    if (typeof cornerMeetsNeighbour === "function" && (cornerMeetsNeighbour(entry.way, here.a, [prev.ux, prev.uz], [here.ux, here.uz])
      || cornerMeetsNeighbour(entry.way, here.a, [-here.ux, -here.uz], [-prev.ux, -prev.uz]))) continue;
    const post = cornerPostMesh(here.a, prev, here, bottom, top, styleTrim, cornerKind === "bead" ? CORNER_BEAD : CORNER_POST);
    if (post) for (const m of post) group.add(m);
  }
  for (let { edge, a, length, ux, uz, nx, nz, windows } of layout.edges) {
    // Every door shown on this wall has its opening cut right through it, and stands in it
    // (module 24 seatDoor): a street-level door on a hill (atGrade) as much as one at its floor.
    const doors = (entry.doors || []).filter((d) => d.edge === edge && d.mesh);
    const cuts = doors.map((d) => ({ u: (d.t0 + d.t1) / 2 * length - (d.stoopPlan?.width || d.width) / 2,
      w: d.stoopPlan?.width || d.width,
      v: d.stoopPlan ? d.stoopPlan.street : Number.isFinite(d.leafGround) ? d.leafGround : floor,
      h: DOOR_HEIGHT_M + (d.stoopPlan?.rise || 0),
      kind: "door" }));
    for (const d of doors) cutDoors.add(d);
    // No window behind a door: one its door could not be moved off (doorClearOfWindows) gives way
    // here, whatever layout it came from -- no patch of wall is hung over it.
    if (cuts.length) windows = windows.filter((o) => !windowTooNear(o, cuts.map((c) => ({ ...c, v: Math.min(c.v, bottom), h: c.v + c.h + 0.2 - Math.min(c.v, bottom) }))));   // (0.2: the door's lintel)
    const bays=frontageOutcropsOnEdge(entry,a,[a[0]+ux*length,a[1]+uz*length],length,bottom);
    const projected=homeOutcropSurfaces(a,ux,uz,nx,nz,bays,windows);
    const uvMap = (u, v) => [(spec.clockwise ? length - u : u) / BAY_M, (v - bottom) / storeyM];
    // Each garage's opening, cut through the wall and its lining as the batched wall's is: the
    // door stands in it, and through it, open, are the house's own rooms (docs/105).
    const garageCuts = garageCutsOnEdge(entry, a, ux, uz, length);
    const panels = wallPanels(length, bottom, top, [...cuts, ...garageCuts, ...windows, ...bays]);
    // (A garage's reveal runs back to its door, which stands GARAGE_RECESS_M inside the wall's face.)
    if (D) for (const g of [...cuts.filter((c, i) => !doors[i].stoopPlan), ...garageCuts]) {
      const deep = garageCuts.includes(g) ? Math.max(INTERIOR_WALL_INSET_M, GARAGE_RECESS_M) : INTERIOR_WALL_INSET_M;
      const reveal = revealMesh(a, ux, uz, nx, nz, D.rectOutline(g), deep, uvMap, bandMaterials[0] || material);
      if (reveal) group.add(reveal);
    }
    for(let i=0;i<bands.length;i++) {
      const low=bottom+bands[i].bottom, high=bottom+bands[i].top;
      const bandPanels=panels.map(([x0,y0,x1,y1])=>[x0,Math.max(y0,low),x1,Math.min(y1,high)]).filter(p=>p[3]>p[1]);
      if(!bandPanels.length) continue;
      const wall = new THREE.Mesh(homeWallGeometry(a, ux, uz, bandPanels, 0, 0, 0, uvMap), bandMaterials[i]);
      wall.castShadow = wall.receiveShadow = true;
      group.add(wall);
    }
    const lining = new THREE.Mesh(homeWallGeometry(a, ux, uz, panels,
      nx * INTERIOR_WALL_INSET_M, nz * INTERIOR_WALL_INSET_M, liningMitre(entry, edge, INTERIOR_WALL_INSET_M)), shellPlaster);
    group.add(lining);
    liningFaces.push({ edge, a, length, ux, uz, nx, nz, panels });
    for(const surface of projected.surfaces) {
      for(let i=0;i<bands.length;i++) {
        const bandPanels=surface.panels.map(([x0,y0,x1,y1])=>[x0,Math.max(y0,bottom+bands[i].bottom),x1,Math.min(y1,bottom+bands[i].top)]).filter(p=>p[3]>p[1]);
        if(bandPanels.length)group.add(new THREE.Mesh(homeWallGeometry(surface.a,surface.ux,surface.uz,bandPanels),bandMaterials[i]));
      }
      if(surface.panels.length) {
        group.add(new THREE.Mesh(homeWallGeometry(surface.a,surface.ux,surface.uz,surface.panels,surface.nx*.04,surface.nz*.04),shellPlaster));
        liningFaces.push({ edge: null, a: surface.a, length: Math.max(...surface.panels.map((q) => q[2])),
          ux: surface.ux, uz: surface.uz, nx: surface.nx, nz: surface.nz, panels: surface.panels, inset: .04 });
      }
    }
    // A bay's floor and ceiling: the facade underneath and on top, and from inside the bay the
    // lining -- the facade's own paint was what showed, looking down into a bay window.
    for(const cap of projected.caps)for(const [y,inside] of [[cap.bottom,.02],[cap.top,-.02]]) {
      group.add(new THREE.Mesh(homeOutcropCapGeometry(cap.plan,y),material));
      group.add(new THREE.Mesh(homeOutcropCapGeometry(cap.plan,y+inside),shellPlaster));
    }
    for(const surface of [{a,ux,uz,nx,nz,windows:projected.flatWindows},...projected.surfaces]) {
    const {a,ux,uz,nx,nz}=surface;
    // The wall's thickness here (to its lining), and how far in from its face the glass stands.
    const flatWall = surface.windows === projected.flatWindows, depth = flatWall ? INTERIOR_WALL_INSET_M : 0.04;
    const glassBack = D ? (flatWall ? D.DETAIL.glass_back_m : D.DETAIL.glass_back_bay_m) : 0.025;
    const surfaceUv = (u, v) => [(spec.clockwise ? length - u : u) / BAY_M, (v - bottom) / storeyM];
    for (const o of surface.windows) {
      const arch=homeWindowArchSpring(o)!==null;
      if(arch) {
        const uvMap=(u,v)=>[(spec.clockwise ? length-u : u)/BAY_M,(v-bottom)/storeyM];
        const corners=homeWindowArchCorners(a,ux,uz,o,uvMap);
        const indices=Array.from({length:corners.getAttribute("position").count},(_,i)=>i);
        for(let i=0;i<bands.length;i++) {
          const geometry=clipFacadeBand(corners,indices,bottom+bands[i].bottom,bottom+bands[i].top);
          group.add(new THREE.Mesh(geometry,bandMaterials[i]));
        }
        corners.dispose();
        group.add(new THREE.Mesh(homeWindowArchCorners(a,ux,uz,o,uvMap,INTERIOR_WALL_INSET_M+.01),shellPlaster));
      }
      const trimColour=/^#[0-9a-f]{6}$/i.test(o.design?.trim?.colour || "") ? o.design.trim.colour : null;
      if(trimColour && !trimMaterials.has(trimColour)) {
        const m=homeFrameMaterial.clone();m.color.set(trimColour);trimMaterials.set(trimColour,m);
      }
      const frameMaterial=trimColour ? trimMaterials.get(trimColour) : styleTrim;
      const glassPair={outer:shellGlass,inner:shellGlassInside};
      // The outer face looks out of the house (n points in), the inner one in. The glass stands
      // back in the wall's thickness (glassBack), not on its face.
      const pane = new THREE.Mesh(homeWindowPaneGeometry(o), glassPair.outer);
      pane.position.set(a[0] + ux * (o.u + o.w / 2) + nx * glassBack,
        o.v + o.h / 2, a[1] + uz * (o.u + o.w / 2) + nz * glassBack);
      pane.rotation.y = Math.atan2(-nx, -nz);
      pane.userData = { surface: "window", canonicalBuilding: id, edge, ...o };
      group.add(pane);
      // Its own geometry: batchHomeShell bakes each mesh's matrix into its geometry.
      const inner = new THREE.Mesh(pane.geometry.clone(), glassPair.inner);
      inner.position.copy(pane.position);
      inner.rotation.y = pane.rotation.y + Math.PI;
      group.add(inner);
      windowRegistry.push(pane.userData);
      // The band of the facade the window sits in: its reveal is that band's material.
      const mid = o.v + o.h / 2 - bottom, bandAt = Math.max(0, bands.findIndex((b) => mid >= b.bottom && mid <= b.top));
      if (D) {
        // The reveal: the opening's outline returned into the wall to its lining.
        const outline = arch ? homeWindowShape(o).getPoints(24).map((p) => [o.u + p.x, o.v + p.y]) : D.rectOutline(o);
        if (arch && outline.length > 2 && Math.hypot(outline[0][0] - outline.at(-1)[0], outline[0][1] - outline.at(-1)[1]) < 1e-6) outline.pop();
        const reveal = revealMesh(a, ux, uz, nx, nz, outline, depth, surfaceUv, bandMaterials[bandAt] || material);
        if (reveal) group.add(reveal);
        // Casing, head and sill out on the face; on an arch, a casing following the arch.
        // A full head under a cap or a drip is the moulded hood (module 24b) in place of its boxed cap.
        const hooded = !arch && trimKind === "full" && ["cap", "crown", "drip", undefined].includes(style?.head);
        let headTop = o.v + o.h;
        for (const b of D.windowTrim(o, trimKind, { arched: arch, frameLeft: o.frameLeft !== false, frameRight: o.frameRight !== false, style })) {
          if (hooded && b.kind === "cap") continue;
          if (hooded && b.kind === "casing" && b.v > o.v + o.h) headTop = Math.max(headTop, b.v + b.h / 2);
          group.add(wallBox(a, ux, uz, nx, nz, b, frameMaterial));
        }
        if (hooded) for (const m of windowHoodMesh(a, ux, uz, nx, nz, o, frameMaterial, { headTop })) group.add(m);
        if (arch && trimKind !== "none") {
          const cw = trimKind === "full" ? D.DETAIL.casing_w : D.DETAIL.casing_thin_w, co = trimKind === "full" ? D.DETAIL.casing_out : D.DETAIL.casing_thin_out;
          const ring = homeWindowShape(o, -cw); ring.holes.push(homeWindowShape(o));
          const geometry = new THREE.ExtrudeGeometry(ring, { depth: co, bevelEnabled: false }); geometry.translate(-o.w / 2, -o.h / 2, 0);
          const casing = new THREE.Mesh(geometry, frameMaterial);
          casing.position.set(a[0] + ux * (o.u + o.w / 2), o.v + o.h / 2, a[1] + uz * (o.u + o.w / 2)); casing.rotation.y = pane.rotation.y;
          group.add(casing);
        }
        // The sashes: stiles and rails just in front of the glass; a double-hung window's upper
        // sash proud of the lower at the meeting rail; muntins as thin as they are. A window the
        // reading saw no bars in keeps the one upright bar it always had.
        const bars = o.design ? { horizontal: o.design.horizontal_bars || [], vertical: o.design.vertical_bars || [] } : { horizontal: [], vertical: [0.5] };
        for (const b of D.sashMembers(o, glassBack, bars, { arched: arch })) group.add(wallBox(a, ux, uz, nx, nz, b, frameMaterial));
        if (arch) {
          const shape=homeWindowShape(o);shape.holes.push(homeWindowShape(o,.05));
          const geometry=new THREE.ExtrudeGeometry(shape,{depth:.03,bevelEnabled:false});geometry.translate(-o.w/2,-o.h/2,-.032);
          const frame=new THREE.Mesh(geometry,frameMaterial);frame.position.copy(pane.position);frame.rotation.copy(pane.rotation);group.add(frame);
        }
        // Its trim in the room: casing, stool and apron on the lining (the owner, 2026-12-22: every
        // window with its glass and its moulding, from inside as well as from the street).
        for (const b of D.insideTrim(o, depth, glassBack, { arched: arch })) group.add(wallBox(a, ux, uz, nx, nz, b, entry.trimMaterial || HOUSE_FIXTURE_MATERIALS.inside));
        if (arch) {
          const ring = homeWindowShape(o, -D.DETAIL.inside_w); ring.holes.push(homeWindowShape(o));
          const geometry = new THREE.ExtrudeGeometry(ring, { depth: D.DETAIL.inside_out, bevelEnabled: false }); geometry.translate(-o.w / 2, -o.h / 2, 0);
          const casing = new THREE.Mesh(geometry, entry.trimMaterial || HOUSE_FIXTURE_MATERIALS.inside), n = depth + D.DETAIL.inside_out;
          casing.position.set(a[0] + ux * (o.u + o.w / 2) + nx * n, o.v + o.h / 2, a[1] + uz * (o.u + o.w / 2) + nz * n); casing.rotation.y = pane.rotation.y;
          group.add(casing);
        }
        // Its curtains, just behind the lining (seen from the street and the room): the cloth in its folds, or
        // two plain lengths until it has loaded.
        const pick = o.pick ?? random(seed), hang = CURTAINS?.curtainGroup(THREE, { w: o.w, h: o.h, pick, base: sharedAsset("interior-assets/") }), dress = hang ? null : D.windowDressing(o, pick);
        if (hang) {
          // (Its own right is the wall's way or against it: whichever makes its front look into the room.)
          const along = ux * nz - uz * nx < 0 ? -1 : 1, s = along > 0 ? o.u : o.u + o.w, n = depth + 0.085;
          hang.position.set(a[0] + ux * s + nx * n, o.v, a[1] + uz * s + nz * n); hang.rotation.y = Math.atan2(-uz * along, ux * along);
          hang.traverse((m) => { if (m.material) m.material.userData.kbIndoor = true; }); group.add(hang);
        } else if (dress) {
          const n = depth + 0.035, cm = curtainMaterial(dress.colour);
          group.add(wallBox(a, ux, uz, nx, nz, { ...dress.rod, n: n + 0.03, d: 0.025 }, HOUSE_FIXTURE_MATERIALS.rod));
          for (const pnl of dress.panels) group.add(wallBox(a, ux, uz, nx, nz, { ...pnl, n: n + 0.05, d: 0.02 }, cm));
        }
      } else {
        // (Until the house detail has loaded: the shallow frame the shell always had.)
        const divisions = o.design ? [
          ...(o.design.vertical_bars || []).map(t=>{const h=homeWindowCrown(o,t);return [o.u+o.w*t,o.v+h/2,.035,h];}),
          ...(o.design.horizontal_bars || []).map(t=>{
            const spring=homeWindowArchSpring(o),y=o.h*(1-t),half=spring===null || y<=o.h*spring ? o.w/2
              : o.w/2*Math.sqrt(Math.max(0,1-((y-o.h*spring)/(o.h*(1-spring)))**2));
            return [o.u+o.w/2,o.v+y,half*2,.035];})]
          : [[o.u+o.w/2,o.v+o.h/2,.035,o.h]];
        if(arch) {
          const shape=homeWindowShape(o);shape.holes.push(homeWindowShape(o,.06));
          const geometry=new THREE.ExtrudeGeometry(shape,{depth:.05,bevelEnabled:false});geometry.translate(-o.w/2,-o.h/2,-.025);
          const frame=new THREE.Mesh(geometry,frameMaterial);frame.position.copy(pane.position);frame.rotation.copy(pane.rotation);group.add(frame);
        }
        const perimeter=arch ? [] : [...(o.frameLeft===false ? [] : [[o.u, o.v + o.h / 2, 0.06, o.h]]),
          ...(o.frameRight===false ? [] : [[o.u + o.w, o.v + o.h / 2, 0.06, o.h]]), [o.u + o.w / 2, o.v, o.w, 0.06],
          [o.u + o.w / 2, o.v + o.h, o.w, 0.06]];
        for (const [u, v, w, h] of [...perimeter, ...divisions]) {
          const frame = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.05), frameMaterial);
          frame.position.set(a[0] + ux * u, v, a[1] + uz * u);
          frame.rotation.y = pane.rotation.y;
          group.add(frame);
        }
      }
    }
    }
    // The street front: belt courses at the floor lines and a cap on a flat roof's parapet, what
    // is fixed to it, and weathering at its foot and under its sills. A front is a wall with a
    // door in it (where the house is entered from the street).
    if (D && doors.length) {
      const floorLines = [], step = homeStoreyHeight(entry, top - floor);
      for (let y = floor + step; y < top - 1.2; y += step) floorLines.push(y);
      // (Clear of each garage and the surround round it: letter boxes, meters and downspouts were
      // hung across the doors, laid out as if there were none.)
      const garages = garageCutsOnEdge(entry, a, ux, uz, length, true).map((g) => ({ ...g, u: g.u - 0.13, w: g.w + 0.26, h: g.h + 0.18 }));
      const cutsAll = [...cuts, ...windows, ...bays, ...garages];
      for (const b of D.frontBands(length, cutsAll, { floors: floorLines, top, flat: homeRoofFlat(spec), style, bottom }))
        group.add(wallBox(a, ux, uz, nx, nz, b, b.kind === "quoin" ? quoinMaterial() : styleTrim));
      const fixtures = D.frontFixtures({ length, bottom, top, doors: cuts, windows, garages, raised: Math.max(0, floor - bottom),
        units: Number(tags["building:flats"]) || 1, number: tags["addr:housenumber"] || null }, seed, style || undefined);
      for (const b of fixtures) {
        if (b.kind === "number") {
          group.add(wallBox(a, ux, uz, nx, nz, { ...b, d: 0.01, n: -0.005 }, HOUSE_FIXTURE_MATERIALS.dark));
          group.add(wallQuad(a, ux, uz, nx, nz, b, 0.0115, houseNumberMaterial(b.text)));
        } else if (b.kind === "lamp" && streetModelNow(WALL_LANTERN_MODEL)) {
          group.add(wallLanternAt(a, ux, uz, nx, nz, b));
        } else if (b.kind === "lamp") {
          group.add(wallBox(a, ux, uz, nx, nz, { ...b, h: b.h * 0.25, v: b.v + b.h * 0.38 }, HOUSE_FIXTURE_MATERIALS.dark));
          group.add(wallBox(a, ux, uz, nx, nz, { ...b, w: b.w * 0.8, h: b.h * 0.7, d: b.d * 0.8 }, HOUSE_LAMP_GLOW));
        } else if (b.kind === "lantern") {
          // A hanging lantern: a dark roof and base, and the glass lit between them.
          group.add(wallBox(a, ux, uz, nx, nz, { ...b, h: b.h * 0.18, v: b.v + b.h * 0.41, w: b.w * 1.15, d: b.d * 1.15 }, HOUSE_FIXTURE_MATERIALS.dark));
          group.add(wallBox(a, ux, uz, nx, nz, { ...b, h: b.h * 0.1, v: b.v - b.h * 0.45 }, HOUSE_FIXTURE_MATERIALS.dark));
          group.add(wallBox(a, ux, uz, nx, nz, { ...b, h: b.h * 0.7, w: b.w * 0.86, d: b.d * 0.86 }, HOUSE_LAMP_GLOW));
        } else if (b.kind === "downlight") {
          group.add(wallBox(a, ux, uz, nx, nz, b, HOUSE_FIXTURE_MATERIALS.dark));
          group.add(wallBox(a, ux, uz, nx, nz, { ...b, h: 0.012, v: b.v - b.h / 2 - 0.004, w: b.w * 0.7, d: b.d * 0.7 }, HOUSE_LAMP_GLOW));
        } else if (b.kind === "shade") {
          group.add(wallBox(a, ux, uz, nx, nz, b, HOUSE_FIXTURE_MATERIALS.dark));
          group.add(wallBox(a, ux, uz, nx, nz, { ...b, h: 0.012, v: b.v - b.h / 2 - 0.004, w: b.w * 0.75, d: b.d * 0.75 }, HOUSE_LAMP_GLOW));
        } else if (b.kind === "camera" || b.kind === "camera_mount") {
          group.add(wallBox(a, ux, uz, nx, nz, b, HOUSE_FIXTURE_MATERIALS.camera));
          if (b.kind === "camera") group.add(wallBox(a, ux, uz, nx, nz, { ...b, n: b.n - b.d / 2 - 0.004, d: 0.008, w: b.w * 0.55, h: b.h * 0.55 }, HOUSE_FIXTURE_MATERIALS.lens));
        } else if (b.kind === "doorbell_camera") {
          group.add(wallBox(a, ux, uz, nx, nz, b, HOUSE_FIXTURE_MATERIALS.dark));
          group.add(wallBox(a, ux, uz, nx, nz, { ...b, n: b.n - b.d / 2 - 0.003, d: 0.006, w: b.w * 0.5, h: b.w * 0.5, v: b.v + b.h * 0.22 }, HOUSE_FIXTURE_MATERIALS.lens));
        } else if (b.kind === "lamp_arm") {
          group.add(wallBox(a, ux, uz, nx, nz, b, HOUSE_FIXTURE_MATERIALS.dark));
        } else if (["mailbox", "gas_meter", "electric_meter"].includes(b.kind)) {
          for (const part of houseBoxParts(b, seed)) group.add((part.round ? wallDisc : wallBox)(a, ux, uz, nx, nz, part.box, part.material));
        } else {
          const mat = b.kind === "vent" ? HOUSE_FIXTURE_MATERIALS.vent
            : b.kind === "downspout" ? (trimMaterials.values().next().value || shellFrame) : HOUSE_FIXTURE_MATERIALS.metal;
          group.add(wallBox(a, ux, uz, nx, nz, b, mat));
        }
      }
    }
    // No weathering is drawn on the walls (2026-12-04): the grime band read as a black line under
    // every house, and the streaks under the sills as uniform grey stripes, shinier than the wall.
    for (const d of doors.filter((d) => d.stoopPlan)) {
      const half = d.stoopPlan.width / 2, depth = d.stoopPlan.depth;
      const sides = [-1, 1].map((s) => [d.cx + ux * half * s, d.cz + uz * half * s,
        d.cx + ux * half * s + nx * depth, d.cz + uz * half * s + nz * depth]);
      group.add(new THREE.Mesh(wallQuads(sides, d.stoopPlan.street,
        floor + DOOR_HEIGHT_M - d.stoopPlan.street), entryWalls));
      const jambs = [[-half, -d.width / 2], [d.width / 2, half]].map(([a, b]) => [
        d.cx + ux * a + nx * depth, d.cz + uz * a + nz * depth,
        d.cx + ux * b + nx * depth, d.cz + uz * b + nz * depth]);
      group.add(new THREE.Mesh(wallQuads(jambs, floor, DOOR_HEIGHT_M), entryWalls));
      // And its ceiling: looking up into a stairwell or an alcove sees its soffit, not the rooms.
      const top = floor + DOOR_HEIGHT_M;
      const corners = [[-half, 0], [half, 0], [half, depth], [-half, depth]]
        .map(([along, inward]) => [d.cx + ux * along + nx * inward, top, d.cz + uz * along + nz * inward]);
      const soffit = new THREE.BufferGeometry();
      soffit.setAttribute("position", new THREE.Float32BufferAttribute(corners.flat(), 3));
      soffit.setIndex([0, 1, 2, 0, 2, 3]);
      soffit.computeVertexNormals();
      group.add(new THREE.Mesh(soffit, entryWalls));
    }
  }
  const garageDetail = D ? garageDoorDetail(id, shellFrame) : { fixed: [], leaves: [] };
  for (const m of garageDetail.fixed) group.add(m);
  group.userData = { grade: "visual_detail_not_measured", windows: windowRegistry };
  batchHomeShell(group, new Set([material, ...bandMaterials, shellPlaster, entryWalls]));
  // (After the batch: each door's leaf stays its own, to be folded away while its door is up.)
  for (const { key, leaf } of garageDetail.leaves) {
    group.add(leaf);
    SHELL_GARAGE_LEAVES.set(key, leaf);
    if (typeof garageDoors !== "undefined" && garageDoors.isOpen(key)) leaf.visible = false;
  }
  // Until its rooms are built: a wooden floor and a ceiling on every storey (plainRoomsFor).
  const plain = plainRoomsFor(entry);
  if (plain) group.add(PROXY_LIGHT.indoorLight ? PROXY_LIGHT.indoorLight(plain) : plain);
  homeShellGroup.add(group);
  // (The layout it was laid out from, which the decal pass compares against, not the headset's copy.)
  entry.homeShell = { group, material, glass: shellGlass, layout: laidOut, liningFaces, plain, cutDoors,
    glasses: [shellGlass],
    materials: [...new Set([material, shellPlaster, shellGlass, shellGlassInside, shellFrame,...bandMaterials,...trimMaterials.values(),...(quoinMat ? [quoinMat] : [])])] };
  entry.shellNeedsRebuild = false;
  homeShells.add(entry);
  // Its doors into the openings just cut for them (built out of sight, so nothing is seen move).
  if (typeof seatDoor === "function") for (const d of cutDoors) seatDoor(d);
  setBatchedHomeVisible(id, false);
  setCoincidentWallsHidden(entry, true);
  setHomeDecalsVisible(id, false);
  // Its rooms only if it had them, or you are in it or going in: a shell does not bring its
  // rooms with it any more (module 24 interiorsOnStop builds the nearest few when you stop).
  const hadRooms = Boolean(entry.interior);
  if (hadRooms) removeInterior(entry);
  if (hadRooms || (typeof interiorHeld === "function" && interiorHeld(entry))) buildInterior(entry);
  syncPlainRooms(entry);
  for (const d of entry.doors || []) if (d.leaf) d.leaf.renderOrder = 0;
}

// ---- plain rooms: what a house shows through its windows until its own rooms are built ----
//
// A house's rooms are built for the nearest few (module 24 interiorsOnStop); its shell -- its
// walls cut round the real openings, glass in them -- stands for the nearest eight. A shell with
// no rooms behind it showed the far walls' lining and the ground. Every shell now has a plain room
// on each storey: a wooden floor, a white ceiling, and its outside walls' lining in one colour,
// picked for the house from four -- light blue, light green, rose, white. The lining is the walls'
// own inner face with every door and window cut out of it, so a window on the outside is a window
// from inside, on every side. The plain floors stand down when the real rooms are built.
const PLAIN_ROOM_PAINTS = [0xcbdde9, 0xd0e4cb, 0xebcdd1, 0xe6dbc6];   // light blue, light green, rose, oat
function plainRoomPaint(seed) {
  return PLAIN_ROOM_PAINTS[Math.floor(random(seed * 29 + 3) * PLAIN_ROOM_PAINTS.length) % PLAIN_ROOM_PAINTS.length];
}
//: What lies between a house's top ceiling and its roof (m): joists, boards and the roofing.
const ROOF_OVER_CEILING_M = 0.21;
function plainRoomsFor(entry) {
  const ring = entry.local, spec = HOME_RENDER.get(String(entry.way.osm_id));
  if (!ring || ring.length < 4 || !spec || typeof houseFloorMaterial !== "function") return null;
  const floorY = entryFloorY(entry), visible = spec.base + spec.height - floorY;
  if (!(visible > 2.3)) return null;
  const step = homeStoreyHeight(entry, visible);
  // (Inside the lining, as the rooms' own slabs are: run to the footprint, a slab's edge lay in
  // the wall's plane and showed through it as a line.)
  const slab = insetRing(entry, ring.slice(0, -1), INTERIOR_WALL_INSET_M + 0.01);
  const shape = new THREE.Shape(slab.map(([x, z]) => new THREE.Vector2(x, -z)));
  const seed = Math.abs(Number(entry.way.osm_id) || 0), wood = houseFloorMaterial(seed);
  const group = new THREE.Group();
  group.name = "plain-rooms";
  group.userData = { surface: "plain_rooms", grade: "inferred_not_measured" };
  for (let level = 0; level * step + 2.3 <= visible + 1e-6; level += 1) {
    const floor = new THREE.Mesh(new THREE.ShapeGeometry(shape), wood);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = floorY + level * step + 0.01;
    floor.receiveShadow = true;
    floor.userData.surface = "plain_room_floor";
    const ceiling = new THREE.Mesh(new THREE.ShapeGeometry(shape), ceilingMaterialFor(seed + level));
    ceiling.rotation.x = -Math.PI / 2;
    // (The top one well clear of the roof: 6 cm under it, it came through from the air in Unreal, docs/176.)
    ceiling.position.y = floorY + Math.min((level + 1) * step - 0.07, visible - ROOF_OVER_CEILING_M);
    ceiling.userData.surface = "plain_room_ceiling";
    group.add(floor, ceiling);
  }
  return group.children.length ? group : null;
}
//: The plain floors shown only while the house has no rooms of its own built.
function syncPlainRooms(entry) {
  if (entry?.homeShell?.plain) entry.homeShell.plain.visible = !entry.interior || entry.interior.group?.visible === false;
}

function removeHomeShell(entry) {
  if (!entry.homeShell) return;
  setBatchedHomeVisible(entry.way.osm_id, true);
  setCoincidentWallsHidden(entry, false);
  setHomeDecalsVisible(String(entry.way.osm_id), true);
  homeShellGroup.remove(entry.homeShell.group);
  for (const [key, leaf] of SHELL_GARAGE_LEAVES) if (leaf.parent === entry.homeShell.group) SHELL_GARAGE_LEAVES.delete(key);
  entry.homeShell.group.traverse((o) => { if (o.geometry && !o.userData.sharedStreetModel) o.geometry.dispose(); });
  for (const m of entry.homeShell.materials || [entry.homeShell.material]) m.dispose();
  const seated = entry.homeShell.cutDoors || [];
  entry.homeShell = null;
  homeShells.delete(entry);
  // (Its doors back where the batched wall, which has no opening for them, can show them.)
  if (typeof seatDoor === "function") for (const d of seated) seatDoor(d);
  removeInterior(entry);
}

let homeShellTick = 0;
//: A house's shell -- its walls cut round real openings, glass in its windows, its rooms behind
//: them -- stands for the houses near the walker, so the walker passing can see into their
//: windows. It is built on the window decals the street already shows (homeWindowLayout): the
//: same walls, the same windows in the same places, and glass that reads as the decal does from
//: further than SHELL_GLASS_DECAL_M and clears only close to. Nothing about a house changes
//: on screen when its shell is built or taken down.
//: (Built from REACH out while unseen, or seen only past SWAP_SEEN_FAR_M.shell; kept to KEEP;
//: taken down past KEEP, or unseen when more than MAX are wanted. A house never gains or loses
//: its shell while the walker looks at it from nearer than that.)
const HOME_SHELL_REACH_M = 60.0, HOME_SHELL_KEEP_M = 78.0;
const HOME_SHELL_MAX = HEADSET ? 8 : 16;
//: Where a house is seen from: its box, ground to roof.
function entryUnseen(entry) {
  const spec = HOME_RENDER.get(String(entry.way.osm_id)), base = spec?.base ?? 0, top = base + (spec?.height ?? 12);
  return unseenForSwap(entry.minX, base - 1, entry.minZ, entry.maxX, top + 1, entry.maxZ);
}
function entryDistance(entry, x, z) {
  return Math.hypot(Math.max(entry.minX - x, 0, x - entry.maxX), Math.max(entry.minZ - z, 0, z - entry.maxZ));
}
const homeShellStats = { built_unseen: 0, built_far: 0, built_inside: 0, held_seen: 0, removed: 0, pending: 0, passes: 0 };
window.kerbsideHomeShells = () => ({ ...homeShellStats, standing: homeShells.size });
function updateHomeShells(x, z) {
  if (!INTERIORS || ++homeShellTick % 15) return;
  const candidates = [...new Set(doorsNear(x, z, HOME_SHELL_REACH_M).map((d) => d.entry))]
    // Only on decals already drawn: a shell is never the first the street sees of a house.
    .filter((e) => HOME_RENDER.has(String(e.way.osm_id)) && e.decalLayout)
    .sort((a, b) => entryDistance(a, x, z) - entryDistance(b, x, z));
  const inside = buildingAt(x, z);
  const occupied = inside && footprintById.get(String(inside.osm_id));
  if (occupied && !candidates.includes(occupied)) candidates.unshift(occupied);
  const wanted = new Set(candidates.slice(0, HOME_SHELL_MAX));
  if (typeof enteringDoor !== "undefined" && enteringDoor?.door?.entry) wanted.add(enteringDoor.door.entry);
  if (typeof passingDoor !== "undefined" && passingDoor?.entry) wanted.add(passingDoor.entry);
  // A shell is redone when the decals are: a photographed window or a door arrived since. Taken
  // down only out of sight (or far), never while looked at.
  for (const e of [...homeShells]) {
    if (e === occupied || (typeof interiorHeld === "function" && interiorHeld(e))) continue;
    const d = entryDistance(e, x, z), unseen = entryUnseen(e) || d > SWAP_SEEN_FAR_M.shell;
    const stale = e.shellNeedsRebuild || (e.decalLayout && e.homeShell.layout !== e.decalLayout);
    if (d > HOME_SHELL_KEEP_M || ((stale || !wanted.has(e)) && unseen)) { removeHomeShell(e); homeShellStats.removed += 1; }
    else if (stale || !wanted.has(e)) homeShellStats.held_seen += 1;
  }
  let builds = 0;
  for (const e of wanted) {
    if (e.homeShell || homeShells.size >= HOME_SHELL_MAX + 4 || builds >= 2) continue;
    builds += 1;
    const d = entryDistance(e, x, z);
    // Into it, it must stand; otherwise out of sight, or far enough that it is a pixel or two.
    if (e === occupied || (typeof interiorHeld === "function" && interiorHeld(e))) { buildHomeShell(e); homeShellStats.built_inside += 1; }
    else if (entryUnseen(e)) { buildHomeShell(e); homeShellStats.built_unseen += 1; }
    else if (d > SWAP_SEEN_FAR_M.shell) { buildHomeShell(e); homeShellStats.built_far += 1; }
    else builds -= 1;
  }
  // (How many of the houses wanted near are still plain forms: the first view waits for none,
  // module 28 worldLoadWaiting.)
  let pending = 0;
  for (const e of wanted) if (!e.homeShell) pending += 1;
  homeShellStats.pending = pending; homeShellStats.passes += 1;
  // (Rooms come from more than one builder -- fitted, generated, edited -- so asked each tick too.)
  for (const e of homeShells) syncPlainRooms(e);
  // A house's photographs stay on it while its shell stands: hiding them whenever the walker
  // came within a shell's reach made the photograph vanish on approach and pop back on leaving.
  // The panel faces the street and is culled from inside, and the doors stand in front of it.
}

// ---- the windows of every house, as the street sees them ----------------------------------------
//
// One instanced quad per window -- glass and frame drawn in one small picture -- laid out by
// homeWindowLayout for every house, a few hundred houses a frame. They are laid out again (and
// swapped in whole) when what decides them arrives: the doors with the interiors, the
// photographed openings. A house whose shell stands has its decals hidden; the shell has the
// same windows in the same places.
const HOME_DECAL_SLICE = 300;
const HOME_DECAL_OUT_M = 0.02;
//: The decals are drawn in cells of this size, one instanced mesh each, so that the windows of
//: houses beyond DETAIL_RANGE_M.house_window are not drawn at all.
const HOME_DECAL_CELL_M = 500;
let homeDecalMeshes = [];
let homeDecalIndex = new Map();
let homeDecalVersion = null;
let homeDecalJob = null;
const homeDecalHidden = new Set();
const homeDecalStats = { houses: 0, windows: 0, passes: 0 };
window.kerbsideWindows = () => ({ ...homeDecalStats, version: homeDecalVersion, hidden: homeDecalHidden.size });
const HOME_DECAL_ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
function homeDecalInputs() {
  return `${INTERIORS ? "doors" : "no-doors"}:${HOME_OPENINGS_VERSION}`;
}
function setHomeDecalsVisible(id, visible) {
  if (visible) homeDecalHidden.delete(id); else homeDecalHidden.add(id);
  const list = homeDecalIndex.get(id);
  if (!list) return;
  for (let k = 0; k < list.length; k += 2) {
    const mesh = list[k], i = list[k + 1];
    mesh.setMatrixAt(i, visible ? mesh.userData.matrices[i] : HOME_DECAL_ZERO);
    mesh.instanceMatrix.needsUpdate = true;
  }
}
function pumpHomeDecals() {
  if (!homeDecalJob) {
    const inputs = homeDecalInputs();
    if (inputs === homeDecalVersion) return;
    // The first pass waits a little for the doors and the photographed openings, so a house's
    // windows are laid out once as the page opens rather than twice.
    if (homeDecalVersion === null && !(INTERIORS_SETTLED && HOME_OPENINGS_SETTLED)) return;
    homeDecalJob = { inputs, ids: [...HOME_RENDER.keys()], next: 0, cells: new Map(), index: new Map(),
      layouts: new Map(), windows: 0 };
  }
  const job = homeDecalJob;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  for (const end = Math.min(job.ids.length, job.next + HOME_DECAL_SLICE); job.next < end; job.next += 1) {
    const id = job.ids[job.next];
    const entry = footprintById.get(id), spec = HOME_RENDER.get(id);
    if (!entry || !spec || entryTunnelConflict(entry)) continue;
    const layout = homeWindowLayout(entry, spec);
    if (!layout) continue;
    job.layouts.set(id, layout);
    // A house's windows all go in the cell of its first corner, so they come and go together.
    const cellKey = Math.floor(entry.local[0][0] / HOME_DECAL_CELL_M) * 1048576 + Math.floor(entry.local[0][1] / HOME_DECAL_CELL_M);
    // Every house's windows, in the headset as well: one plane drawn for all of them in a cell,
    // a small picture for each design -- little to hold for what it shows.
    for (const { a, ux, uz, nx, nz, windows } of layout.edges) {
      q.setFromAxisAngle(up, Math.atan2(-nx, -nz));
      for (const o of windows) {
        // (One mesh a cell for each design's bars and shape: its trim colour is the window's own
        // instance colour, not a mesh of its own -- docs/108.)
        const designKey = homeDesignKey(o.design);
        const key = `${cellKey}:${designKey}`;
        let cell = job.cells.get(key);
        if (!cell) job.cells.set(key, cell = { matrices: [], owners: [], colours: [], material: homeDesignTintMaterial(o.design) });
        cell.colours.push(o.design ? homeDesignTrim(o.design) : null);
        p.set(a[0] + ux * (o.u + o.w / 2) - nx * HOME_DECAL_OUT_M, o.v + o.h / 2,
          a[1] + uz * (o.u + o.w / 2) - nz * HOME_DECAL_OUT_M);
        // (Its plane has no depth, so the third scale carries what hangs in it to the shader: windowRoom.)
        sc.set(o.w, o.h, 0.5 + 0.5 * (o.pick ?? 0));
        cell.owners.push(id);
        cell.matrices.push(m.compose(p, q, sc).clone());
        job.windows += 1;
      }
    }
  }
  if (job.next < job.ids.length) return;
  // The pass is done: swap it in whole, a mesh a cell.
  const geometry = new THREE.PlaneGeometry(1, 1);
  const meshes = [];
  for (const cell of job.cells.values()) {
    if (!cell.matrices.length) continue;
    const mesh = new THREE.InstancedMesh(geometry, cell.material, cell.matrices.length);
    mesh.userData = { surface: "house_window", matrices: cell.matrices, grade: "procedural_or_photographed_openings" };
    const white = new THREE.Color(1, 1, 1);
    for (let i = 0; i < cell.matrices.length; i += 1) {
      const id = cell.owners[i];
      mesh.setMatrixAt(i, homeDecalHidden.has(id) ? HOME_DECAL_ZERO : cell.matrices[i]);
      if (cell.colours.some(Boolean)) mesh.setColorAt(i, cell.colours[i] || white);
      let list = job.index.get(id);
      if (!list) job.index.set(id, list = []);
      list.push(mesh, i);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    meshes.push(mesh);
  }
  for (const old of homeDecalMeshes) { root.remove(old); old.dispose(); }
  if (homeDecalMeshes.length) homeDecalMeshes[0].geometry.dispose();
  homeDecalMeshes = meshes;
  for (const mesh of meshes) root.add(mesh);
  const usedMaterials = new Set(meshes.map(mesh=>mesh.material));
  for (const [key, material] of homeDesignMaterials) if (!usedMaterials.has(material)) {
    material.map.dispose(); material.dispose(); homeDesignMaterials.delete(key);
  }
  homeDecalIndex = job.index;
  homeDecalVersion = job.inputs;
  for (const [id, layout] of job.layouts) {
    const entry = footprintById.get(id);
    if (entry) entry.decalLayout = layout;
  }
  homeDecalStats.houses = job.index.size;
  homeDecalStats.windows = job.windows;
  homeDecalStats.passes += 1;
  homeDecalJob = null;
}

//: The building a photographed wall belongs to: the footprint just behind the panel.
function facadePanelBuilding(panel) {
  if (panel.userData.buildingId !== undefined) return panel.userData.buildingId;
  const wall = panel.userData.facade;
  const [ax, ay] = xy(...wall.a), [bx, by] = xy(...wall.b);
  const length = Math.hypot(bx - ax, by - ay);
  const mx = (ax + bx) / 2, mz = -(ay + by) / 2;
  const nx = length ? (by - ay) / length * 0.2 : 0;
  const nz = length ? (bx - ax) / length * 0.2 : 0;
  const f = buildingAt(mx + nx, mz + nz) || buildingAt(mx - nx, mz - nz);
  panel.userData.buildingId = f ? String(f.osm_id) : null;
  return panel.userData.buildingId;
}

// ---- interiors ---------------------------------------------------------------------------------
const interiorGroup = new THREE.Group();
interiorGroup.name = "interiors";
// Whatever is laid in here -- by any builder: the inferred rooms, the fitted, the generated, the
// store's -- is a room, lit as one (module 02 PROXY_LIGHT.indoorLight, KB_INDOOR), flagged before
// it is added so its shaders are compiled once, as a room's. (The page's own add is looked up at
// the call: module 27's compile gate wraps it after this runs.)
interiorGroup.add = function (...objects) {
  for (const o of objects) PROXY_LIGHT.indoorLight?.(o);
  return THREE.Object3D.prototype.add.apply(this, objects);
};
// The rooms and what is in them have their shaders compiled before they are drawn (module 27's
// compile gate), as a house's shell has. Drawn at once, a dressed room's lamps, glass and
// cushions each stopped the page for 10-300 ms -- on the street and again in the light map's
// picture -- as you walked past a house whose rooms were coming in (2026-12-01).
interiorGroup.userData.compileGate = true;
root.add(interiorGroup);
const interiorsBuilt = new Set();
const plasterMaterial = new THREE.MeshStandardMaterial({ color: 0xece6dc, roughness: 0.92, side: THREE.DoubleSide });
const ceilingMaterial = new THREE.MeshStandardMaterial({ color: 0xf0ece2, roughness: 0.95, side: THREE.DoubleSide });
//: A house's ceilings in tans and not-quite-whites (docs/138): six shared materials, picked by seed.
const CEILING_NEUTRALS = [0xefe8da, 0xf0ece2, 0xe6dbc6, 0xf2ebdd, 0xe9dfcb, 0xece4d4];
const ceilingMaterials = CEILING_NEUTRALS.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.95, side: THREE.DoubleSide }));
function ceilingMaterialFor(seed) { return ceilingMaterials[Math.floor(random(seed * 13 + 5) * ceilingMaterials.length) % ceilingMaterials.length]; }
const INTERIOR_WALL_PALETTES = [
  [0xf2eee7, 0xe6eadf, 0xeae3dd, 0xe8edf0, 0xe8e5df],
  [0xf0e9df, 0xe8e3d6, 0xe5e9e4, 0xe8e4ed, 0xe9e6e0],
  [0xeeeae4, 0xe0e8e6, 0xe9e2d8, 0xe4e7ec, 0xe8e6df],
  [0xf1eee9, 0xe7e9de, 0xe9e6e4, 0xe0e8eb, 0xe8e4db],
];
const interiorWallMaterials = new Map();
let interiorPlasterTexture = null;
//: Interior paint: real wall colours, not shades of white. Every room in a house its own, and
//: every house its own set (roomPaint).
const WALL_PAINTS = [
  0xc9d6c3, 0xe3b8a0, 0x9db4c8, 0xe8d39a, 0xd9a6a6, 0xa9c4bd, 0xc4b5d9, 0xb7c9a8, 0xf0c9a9, 0x8fa7b8,
  0xd8c3a5, 0xa8b9a0, 0xc98f7a, 0x7f9aa9, 0xe2d6c2, 0xb4a7c9, 0x92b0a0, 0xd6b38f, 0xa7c0d6, 0xc7a6b8,
  0x6f8f86, 0x8a9fc4, 0xd8cf9e, 0xb8b0a5, 0x5f7d95, 0xe6c3c3, 0x9fb28a, 0xcfb08c,
];
function roomPaint(houseSeed, roomIndex, avoid = -1) {
  let i = Math.floor(random(houseSeed * 13 + roomIndex * 101 + 7) * WALL_PAINTS.length) % WALL_PAINTS.length;
  if (i === avoid) i = (i + 5) % WALL_PAINTS.length;
  return i;
}
const paintMaterials = new Map();
function paintMaterial(index) {
  if (!paintMaterials.has(index)) {
    interiorWallMaterial(0, "living");          // makes the shared plaster grain
    paintMaterials.set(index, new THREE.MeshStandardMaterial({ map: interiorPlasterTexture, color: WALL_PAINTS[index],
      roughness: 0.9, side: THREE.DoubleSide }));
  }
  return paintMaterials.get(index);
}
//: Fitted carpet, cut to the room: plush, berber loop, a small geometric, a stripe; in a range of
//: colours. Tiled at its own size in metres (the room floor's UVs are metres), so it is never
//: stretched to a room.
const CARPET_COLOURS = [0xb9ab92, 0x8d8f8c, 0x3f4a63, 0x7a3a3c, 0x8f9f86, 0x4a4b4d, 0xe0d6c4, 0x9a5b3e, 0x3f6d6d, 0xb38b8b, 0x6d5f7a, 0xcab88f];
const CARPET_STYLES = ["plush", "berber", "geometric", "stripe"];
const carpetMaterials = new Map();
function carpetMaterial(style, colourIndex) {
  const key = `${style}:${colourIndex}`;
  if (carpetMaterials.has(key)) return carpetMaterials.get(key);
  const base = new THREE.Color(CARPET_COLOURS[colourIndex]);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = `#${base.getHexString()}`; ctx.fillRect(0, 0, 128, 128);
  const seed = colourIndex * 17 + CARPET_STYLES.indexOf(style) * 5;
  if (style === "plush" || style === "berber") {
    for (let i = 0; i < (style === "plush" ? 5000 : 2200); i += 1) {
      ctx.fillStyle = random(seed + i) < 0.5 ? "rgba(0,0,0,0.10)" : "rgba(255,255,255,0.08)";
      const sz = style === "plush" ? 1 : 2;
      ctx.fillRect(random(seed + i * 3) * 128, random(seed + i * 7) * 128, sz, sz);
    }
    if (style === "berber") {
      ctx.fillStyle = "rgba(0,0,0,0.07)";
      for (let y = 0; y < 128; y += 4) for (let x = (y / 4) % 2 ? 2 : 0; x < 128; x += 4) ctx.fillRect(x, y, 2, 2);
    }
  } else if (style === "geometric") {
    ctx.strokeStyle = "rgba(255,255,255,0.22)"; ctx.lineWidth = 3;
    for (let x = 0; x <= 128; x += 32) for (let y = 0; y <= 128; y += 32) {
      ctx.beginPath(); ctx.moveTo(x, y - 12); ctx.lineTo(x + 12, y); ctx.lineTo(x, y + 12); ctx.lineTo(x - 12, y); ctx.closePath(); ctx.stroke();
    }
  } else {
    for (let y = 0; y < 128; y += 16) { ctx.fillStyle = (y / 16) % 2 ? "rgba(0,0,0,0.10)" : "rgba(255,255,255,0.06)"; ctx.fillRect(0, y, 128, 8); }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  // A tile is 0.6 m of carpet, the floor's UVs being metres.
  map.repeat.set(1 / 0.6, 1 / 0.6);
  const material = new THREE.MeshStandardMaterial({ map, roughness: 1.0,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  carpetMaterials.set(key, material);
  return material;
}
//: How often a room of each kind is carpeted wall to wall.
const CARPET_SHARE = { bedroom: 0.7, living: 0.45, office: 0.55, dining: 0.2, corridor: 0.35 };
//: The rooms that open into each other: no wall between a kitchen, a living room and a dining room.
const OPEN_PLAN = new Set(["living", "dining", "kitchen"]);
function interiorWallMaterial(theme, kind) {
  const family = ["living", "dining", "corridor", "stair"].includes(kind) ? 0
    : kind === "kitchen" ? 1 : kind === "bedroom" ? 2
    : ["bathroom", "storage"].includes(kind) ? 3 : 4;
  const key = `${theme}:${family}`;
  if (!interiorPlasterTexture) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#f4f1eb"; ctx.fillRect(0, 0, 64, 64);
    for (let i = 0; i < 900; i += 1) {
      ctx.fillStyle = i % 2 ? "rgba(255,255,255,.05)" : "rgba(60,48,35,.025)";
      ctx.fillRect(random(i * 7 + 1) * 64, random(i * 13 + 5) * 64, 1, 1);
    }
    interiorPlasterTexture = new THREE.CanvasTexture(canvas);
    interiorPlasterTexture.colorSpace = THREE.SRGBColorSpace;
    interiorPlasterTexture.wrapS = interiorPlasterTexture.wrapT = THREE.RepeatWrapping;
    interiorPlasterTexture.repeat.set(2, 2);
  }
  if (!interiorWallMaterials.has(key)) interiorWallMaterials.set(key,
    new THREE.MeshStandardMaterial({ map: interiorPlasterTexture, color: INTERIOR_WALL_PALETTES[theme][family],
      roughness: 0.92, side: THREE.DoubleSide }));
  return interiorWallMaterials.get(key);
}
const furnishingMaterials = {
  wood: new THREE.MeshStandardMaterial({ color: 0x927558, roughness: 0.81 }),
  fabric: new THREE.MeshStandardMaterial({ color: 0x849089, roughness: 0.94 }),
  linen: new THREE.MeshStandardMaterial({ color: 0xdcd8cf, roughness: 0.98 }),
  cabinet: new THREE.MeshStandardMaterial({ color: 0xc6b7a3, roughness: 0.79 }),
  counter: new THREE.MeshStandardMaterial({ color: 0xddd9d0, roughness: 0.56 }),
  appliance: new THREE.MeshStandardMaterial({ color: 0xd5d8d7, metalness: 0.12, roughness: 0.4 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x393d3e, roughness: 0.46 }),
};

function furnishingPlacement(entry, pts, size, doorsInPlan) {
  const centre = pts.reduce((p, q) => [p[0] + q[0] / pts.length, p[1] + q[1] / pts.length], [0, 0]);
  let longest = -1, direction = [1, 0];
  const candidates = [centre];
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 0.2) continue;
    if (length > longest) { longest = length; direction = [(b[0] - a[0]) / length, (b[1] - a[1]) / length]; }
    const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
    candidates.push([mx * 0.55 + centre[0] * 0.45, mz * 0.55 + centre[1] * 0.45]);
  }
  if (longest < 0.2) return null;
  // A concave room's vertex average can lie outside it; its edge-biased
  // points can also all lie outside the clipped building. Search the remaining
  // intersection instead of declaring such rooms unfurnishable. Both axes
  // matter: a bed fits lengthwise, not sideways, in a narrow bedroom.
  const minX = Math.max(Math.min(...pts.map((p) => p[0])), entry.minX ?? -Infinity);
  const maxX = Math.min(Math.max(...pts.map((p) => p[0])), entry.maxX ?? Infinity);
  const minZ = Math.max(Math.min(...pts.map((p) => p[1])), entry.minZ ?? -Infinity);
  const maxZ = Math.min(Math.max(...pts.map((p) => p[1])), entry.maxZ ?? Infinity);
  for (let z = minZ + 0.25; z < maxZ; z += 0.5)
    for (let x = minX + 0.25; x < maxX; x += 0.5)
      if (pointInRing(x, z, pts) && insideFootprint(entry, x, z)) candidates.push([x, z]);
  for (const yaw of [-Math.atan2(direction[1], direction[0]),
    -Math.atan2(direction[1], direction[0]) + Math.PI / 2]) {
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const samplesX = Math.ceil((size[0] + 0.3) / 0.2), samplesZ = Math.ceil((size[1] + 0.3) / 0.2);
  for (const [cx, cz] of candidates) {
    let fits = true;
    for (let ix = 0; ix <= samplesX && fits; ix += 1) {
      const xx = -size[0] / 2 - 0.15 + (size[0] + 0.3) * ix / samplesX;
      for (let iz = 0; iz <= samplesZ; iz += 1) {
        const zz = -size[1] / 2 - 0.15 + (size[1] + 0.3) * iz / samplesZ;
        const x = cx + cos * xx + sin * zz, z = cz - sin * xx + cos * zz;
        if (!pointInRing(x, z, pts) || !insideFootprint(entry, x, z)
            || (entry.accessZones || []).some((zone) => pointInRing(x, z, zone))
            || doorsInPlan.some(([dx, dz]) => Math.hypot(dx - x, dz - z) < 0.7)) { fits = false; break; }
      }
    }
    if (fits) return { cx, cz, yaw };
  }
  }
  return null;
}

function addRoomFurnishing(group, entry, kind, pts, floorY, doorsInPlan, at = null) {
  const dimensions = { living: [1.7, 0.9], dining: [1.3, 0.8], bedroom: [1.5, 2.0],
    kitchen: [1.8, 0.75], storage: [1.4, 0.75], bathroom: [0.75, 0.65], office: [1.3, 0.7] };
  const size = dimensions[kind];
  if (!size) return;
  const placement = at || furnishingPlacement(entry, pts, size, doorsInPlan);
  if (!placement) return;
  const { cx, cz, yaw } = placement;
  const furniture = new THREE.Group();
  furniture.position.set(cx, floorY, cz);
  furniture.rotation.y = yaw;
  furniture.userData = { surface: `furnishing:${kind}`, grade: "inferred_from_room_type",
    source: "fitted_external_floor_plan", roomRing: pts };
  const box = (w, h, d, x, y, z, material) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    furniture.add(mesh);
  };
  if (kind === "bedroom") {
    box(1.5, 0.32, 1.95, 0, 0.33, 0, furnishingMaterials.wood);
    box(1.42, 0.13, 1.8, 0, 0.56, 0, furnishingMaterials.linen);
    box(1.36, 0.16, 0.14, 0, 0.49, -0.86, furnishingMaterials.fabric);
  } else if (kind === "living") {
    box(1.7, 0.36, 0.8, 0, 0.37, 0, furnishingMaterials.fabric);
    box(1.7, 0.55, 0.16, 0, 0.75, -0.33, furnishingMaterials.fabric);
  } else if (kind === "kitchen") {
    box(1.8, 0.82, 0.65, 0, 0.42, 0, furnishingMaterials.cabinet);
    box(1.84, 0.06, 0.72, 0, 0.86, 0, furnishingMaterials.counter);
    box(0.5, 0.01, 0.35, 0.46, 0.90, 0, furnishingMaterials.dark);
    // Distinct sink, tap, cooktop and oven faces, rather than an anonymous box.
    box(0.44, 0.012, 0.36, -0.48, 0.90, 0, furnishingMaterials.appliance);
    box(0.34, 0.014, 0.26, -0.48, 0.902, 0, furnishingMaterials.dark);
    box(0.035, 0.22, 0.035, -0.48, 1.0, -0.21, furnishingMaterials.appliance);
    box(0.035, 0.035, 0.14, -0.48, 1.1, -0.16, furnishingMaterials.appliance);
    box(0.48, 0.48, 0.025, 0.46, 0.48, 0.337, furnishingMaterials.dark);
    for (const x of [-0.64, -0.27, 0.45])
      box(0.25, 0.025, 0.03, x, 0.72, 0.355, furnishingMaterials.appliance);
  } else if (kind === "storage") {
    for (const x of [-0.36, 0.36]) {
      box(0.67, 0.84, 0.67, x, 0.43, 0, furnishingMaterials.appliance);
      const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.015, 20), furnishingMaterials.dark);
      drum.rotation.x = Math.PI / 2;
      drum.position.set(x, 0.48, 0.34);
      furniture.add(drum);
    }
  } else if (kind === "bathroom") {
    box(0.7, 0.47, 0.55, 0, 0.42, 0, furnishingMaterials.appliance);
  } else {
    box(size[0], 0.08, size[1], 0, 0.74, 0, furnishingMaterials.wood);
    for (const x of [-size[0] * 0.38, size[0] * 0.38])
      for (const z of [-size[1] * 0.36, size[1] * 0.36]) box(0.07, 0.7, 0.07, x, 0.35, z, furnishingMaterials.wood);
  }
  group.add(furniture);
  loadInteriorAsset(kind).then((template) => {
    if (!template || !furniture.parent) return;
    const model = template.clone(true);
    const bounds = new THREE.Box3().setFromObject(model);
    const dimensions = bounds.getSize(new THREE.Vector3());
    const scale = Math.min(1, size[0] / Math.max(dimensions.x, 0.01),
      size[1] / Math.max(dimensions.z, 0.01), 1.8 / Math.max(dimensions.y, 0.01));
    const centre = bounds.getCenter(new THREE.Vector3());
    model.scale.multiplyScalar(scale);
    model.position.set(-centre.x * scale, -bounds.min.y * scale, -centre.z * scale);
    model.traverse((o) => { if (o.isMesh) {
      o.castShadow = o.receiveShadow = true;
      o.userData.sharedInteriorAsset = true;
    } });
    for (const child of [...furniture.children]) {
      furniture.remove(child);
      child.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    }
    furniture.add(model);
    furniture.userData.assetLicense = "CC0-1.0";
    furniture.userData.assetSource = "Poly Haven";
    // The imported bed is a frame, not a mattress.
    if (kind === "bedroom") box(1.35 * scale, 0.18, 1.8 * scale, 0, 0.5 * scale, 0,
      furnishingMaterials.linen);
  });
}
const interiorAssetPromises = new Map();
function loadInteriorAsset(kind) {
  const ids = { living: "sofa_03", dining: "dining_table", bedroom: "old_bed_frame", office: "modern_arm_chair_01" };
  const id = ids[kind];
  if (!id) return Promise.resolve(null);
  if (!interiorAssetPromises.has(id)) {
    const registry = document.querySelector('meta[name="kerbside-regions"]')?.content || "regions.json";
    const url = new URL(`interior-assets/${id}/${id}.gltf`, new URL(registry, location.href));
    interiorAssetPromises.set(id, new GLTFLoader().loadAsync(url.href)
      .then((gltf) => joinedModel(THREE, plainGlass(gltf.scene))).catch(() => null));
  }
  return interiorAssetPromises.get(id);
}
