// Pack a tile export (export_tiles.mjs) for the app's downloaded world (docs/world.html): the same
// tiles, the same triangles, compressed with EXT_meshopt_compression after quantising positions to
// 16 bits over each tile (250 m / 65,536: under 4 mm). Unreal keeps reading the uncompressed export;
// this is the copy for the web.
//
//   node tools/unreal/pack_world.mjs <export dir> <out dir> [--title "The Marina"]
//
// Writes <out>/manifest.json (the tiles, their bounds and sizes, the spawn, what was packed from)
// and <out>/tiles/*.glb and <out>/extras/*.json beside it. Checks every packed tile has the
// triangles its source had.
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { EXTMeshoptCompression, KHRMeshQuantization } from "@gltf-transform/extensions";
import { quantize, meshopt } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";

//: Triangles in a document (every primitive's index count / 3, or vertex count / 3 unindexed).
export function trianglesOf(doc) {
  let n = 0;
  for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) {
    const idx = p.getIndices();
    n += (idx ? idx.getCount() : p.getAttribute("POSITION").getCount()) / 3;
  }
  return n;
}

//: ``exportDirs``: one export, or several of one region (a district exported in batches): their
//: tiles packed into one world, each read from the export it came from.
export async function packWorld(exportDirs, outDir, { title = "The Marina", log = console.log } = {}) {
  const dirs = [exportDirs].flat();
  await MeshoptEncoder.ready; await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization])
    .registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });
  const sources = dirs.map((dir) => ({ dir, ...JSON.parse(readFileSync(resolve(dir, "manifest.json"), "utf8")) }));
  const source = sources[0];
  for (const other of sources.slice(1)) if (JSON.stringify(other.frame) !== JSON.stringify(source.frame)) throw new Error(`${other.dir}: another frame than ${source.dir}`);
  // Each tile once (the first export that has it), from its own export.
  const seen = new Set(), allTiles = [];
  for (const src of sources) for (const t of src.tiles) if (!seen.has(t.file)) { seen.add(t.file); allTiles.push({ ...t, dir: src.dir }); }
  // The rooms' counts, summed over the exports.
  const rooms = sources.some((s) => s.rooms) ? {} : null;
  for (const src of sources) for (const [k, v] of Object.entries(src.rooms || {})) if (typeof v === "number") rooms[k] = k === "room_triangles" ? Math.max(rooms[k] || 0, v) : (rooms[k] || 0) + v;  // the budget is a limit, not a count
  mkdirSync(resolve(outDir, "tiles"), { recursive: true });
  mkdirSync(resolve(outDir, "extras"), { recursive: true });
  const tiles = [];
  let before = 0, after = 0;
  //: One glTF packed, every triangle checked after.
  const pack = async (file, exportDir) => {
    const doc = await io.read(resolve(exportDir, file));
    const want = trianglesOf(doc);
    await doc.transform(quantize({ quantizePosition: 16, quantizeNormal: 10, quantizeTexcoord: 12, quantizeColor: 16 }), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
    const glb = await io.writeBinary(doc);
    const got = trianglesOf(await io.readBinary(glb));
    if (got !== want) throw new Error(`${file}: ${got} triangles packed, ${want} exported`);
    mkdirSync(dirname(resolve(outDir, file)), { recursive: true });
    writeFileSync(resolve(outDir, file), glb);
    return { glb, want };
  };
  for (const t of allTiles) {
    const exportDir = t.dir;
    // (Unreal lays the lane lines itself, from the tile's lines file; the downloaded world draws its tiles as they are.)
    if (t.lines) throw new Error(`${t.file}: its lane lines are apart, for Unreal; export with KERBSIDE_STREET_SPLINES=0 for the downloaded world`);
    if (t.doors) throw new Error(`${t.file}: its doors' leaves are apart, for Unreal; export with KERBSIDE_DOORS=0 for the downloaded world`);
    const { glb, want } = await pack(t.file, exportDir);
    // A tile's rooms, a file of their own: the app loads them only round you.
    let rooms = null;
    if (t.rooms) {
      const r = await pack(t.rooms.file, exportDir);
      rooms = { file: t.rooms.file, triangles: r.want, bytes: r.glb.byteLength, sha256: createHash("sha256").update(r.glb).digest("hex") };
      before += t.rooms.bytes; after += r.glb.byteLength;
    }
    let extras = null;
    if (t.extras) { copyFileSync(resolve(exportDir, t.extras.file), resolve(outDir, t.extras.file)); extras = { file: t.extras.file, lamps: t.extras.lamps, trees: t.extras.trees, spots: t.extras.spots }; }
    before += t.bytes; after += glb.byteLength;
    tiles.push({ file: t.file, ix: t.ix, iz: t.iz, x0: t.x0, z0: t.z0, x1: t.x1, z1: t.z1, triangles: want, bytes: glb.byteLength,
                 sha256: createHash("sha256").update(glb).digest("hex"), spawn_gltf_m: t.spawn_gltf_m, extras, rooms });
    log(`  ${t.file}: ${(t.bytes / 1e6).toFixed(1)} MB -> ${(glb.byteLength / 1e6).toFixed(1)} MB, ${want} triangles${rooms ? `; rooms ${(rooms.bytes / 1e6).toFixed(1)} MB` : ""}`);
  }
  const manifest = { schema: "kerbside.downloaded_world/1", title, tile_m: source.tile_m, frame: source.frame,
    exported_at: new Date().toISOString(), packed_from: { renderer_sha256: source.renderer_sha256, region: source.region, rooms, exports: sources.length },
    compression: "EXT_meshopt_compression, positions quantised to 16 bits a tile", bytes: after, bytes_unpacked: before,
    // The ground's order (export_tiles ground_layers): which layer is drawn over which, as the page
    // and Unreal's RVT have it. The app draws them with the page's depth bias in that order.
    ground_order: Object.fromEntries(Object.entries(source.ground_layers?.surfaces || {}).filter(([, r]) => r.layer).map(([s, r]) => [s, { layer: r.layer, priority: r.priority }])),
    spawn_gltf_m: tiles.find((t) => t.spawn_gltf_m)?.spawn_gltf_m || null, tiles };
  writeFileSync(resolve(outDir, "manifest.json"), JSON.stringify(manifest, null, 1));
  log(`packed ${tiles.length} tiles: ${(before / 1e6).toFixed(0)} MB -> ${(after / 1e6).toFixed(0)} MB`);
  return manifest;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const at = process.argv.indexOf("--title");
  const args = process.argv.slice(2).filter((a, i, all) => !a.startsWith("--") && all[i - 1] !== "--title");
  const outDir = args.pop(), exportDirs = args;
  if (!exportDirs.length || !outDir || exportDirs.some((d) => !existsSync(resolve(d, "manifest.json")))) { console.error("usage: pack_world.mjs <export dir>... <out dir> [--title ...]"); process.exit(2); }
  packWorld(exportDirs, outDir, { title: at > 0 ? process.argv[at + 1] : undefined }).catch((e) => { console.error(e); process.exitCode = 1; });
  void dirname;
}
