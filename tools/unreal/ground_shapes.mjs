// The shapes of a city's ground and nothing else, for counting faults in it (tools/dev/corner_audit.py):
//
//   node tools/unreal/export_tiles.mjs --ground-shapes <dir> [--only "-7:-3;..."]
//
// One file a tile: a JSON line { schema, tile, parts: [{ surface, triangles }] }, then every part's
// corners as whole millimetres from the tile's own corner (Int32, nine a triangle), gzipped. Beside
// them corners.json.gz: every street corner's two kerb lines, the crossings' pads and ramps, the
// driveways' drops, the drains as seated and the houses' outlines, in the page's metres.
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";

export const KEPT = /^(road|walk|kerb|curb|crossing|marking|terrain|park|lawn|yard|parking_lot|driveway|median|island|plaza|tree_pit|inferred:|tactile|bus_zone|bike|waterworks|front_walk|service_yard|divider|furniture:(road_legend|bus_zone))/;
const DROPPED = /^waterworks:(stream|water_tank|clarifier|treatment)/;

export function writeGroundShapes({ THREE, roots, dir, tileM, only = null, corners, surfaceOf, sunkenLift = 0.006 }) {
  mkdirSync(dir, { recursive: true });
  const tiles = new Map(), m4 = new THREE.Matrix4(), v = new THREE.Vector3();
  const put = (geometry, world, surface, sunken) => {
    const pos = geometry.getAttribute("position"), index = geometry.getIndex(), sink = sunken ? geometry.getAttribute("kbSink") : null, n = index ? index.count : pos.count;
    const start = geometry.drawRange?.start || 0, end = Math.min(n, start + (Number.isFinite(geometry.drawRange?.count) ? geometry.drawRange.count : n));
    for (let t = start; t + 2 < end; t += 3) {
      const p = new Array(9);
      for (let c = 0; c < 3; c += 1) {
        const i = index ? index.getX(t + c) : t + c;
        v.fromBufferAttribute(pos, i).applyMatrix4(world);
        p[c * 3] = v.x; p[c * 3 + 1] = v.y + (sunken ? (sink ? sink.getX(i) : 0) + sunken.sink + sunkenLift : 0); p[c * 3 + 2] = v.z;
      }
      const ix = Math.floor((p[0] + p[3] + p[6]) / 3 / tileM), iz = Math.floor((p[2] + p[5] + p[8]) / 3 / tileM), key = `${ix}:${iz}`;
      if (only && !only.has(key)) continue;
      let tile = tiles.get(key);
      if (!tile) tiles.set(key, tile = new Map());
      let list = tile.get(surface);
      if (!list) tile.set(surface, list = []);
      for (let c = 0; c < 9; c += 3) list.push(Math.round((p[c] - ix * tileM) * 1000), Math.round(p[c + 1] * 1000), Math.round((p[c + 2] - iz * tileM) * 1000));
    }
  };
  for (const root of roots) {
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      if (!o.isMesh || !o.geometry?.getAttribute("position")) return;
      const surface = String(surfaceOf(o, root) || "").split("|")[0];
      if (!KEPT.test(surface) || DROPPED.test(surface)) return;
      const m = Array.isArray(o.material) ? o.material[0] : o.material, sunken = m?.userData?.sunken ? { sink: m.userData.sink || 0 } : null;
      if (!o.isInstancedMesh) { put(o.geometry, o.matrixWorld, surface, sunken); return; }
      for (let i = 0; i < o.count; i += 1) { o.getMatrixAt(i, m4); put(o.geometry, m4.clone().premultiply(o.matrixWorld), surface, sunken); }
    });
  }
  let bytes = 0;
  for (const [key, parts] of tiles) {
    const rows = [...parts], head = JSON.stringify({ schema: "kerbside.ground_shapes/1", tile: key.split(":").map(Number), tile_m: tileM, parts: rows.map(([surface, l]) => ({ surface, triangles: l.length / 9 })) });
    const out = gzipSync(Buffer.concat([Buffer.from(`${head}\n`), ...rows.map(([, l]) => Buffer.from(Int32Array.from(l).buffer))]), { level: 9 });
    writeFileSync(resolve(dir, `ground_${key.replace(":", "_")}.bin.gz`), out); bytes += out.length;
  }
  const found = corners();
  writeFileSync(resolve(dir, "corners.json.gz"), gzipSync(JSON.stringify(found), { level: 9 }));
  return { tiles: tiles.size, bytes, corners: found.corners.length, ramps: found.ramps.length, drains: found.drains.length };
}
