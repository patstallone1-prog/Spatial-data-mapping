// Builds Kerbside's library of the owner's Spawn pieces: each entry exported near (lod 0) and far
// (the piece's own last level of detail), then compressed for the web (meshopt geometry, WebP
// textures; printed lettering kept at up to 2048 px so it stays sharp).
//
//   SPAWN_KIT_MODULES=<node_modules dir> node library.mjs <world dir> <surfaces dir> <repo docs dir> [only]
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const [world, surfaces, docs, only] = process.argv.slice(2);
const modules = process.env.SPAWN_KIT_MODULES || "";
const gltf = path.join(modules, ".bin", "gltf-transform");
const main = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

//: name, piece, thing fields, size (m), where it goes, and how far the far model starts.
export const LIBRARY = [
  // The street (docs/city/models/spawn).
  ["hydrant", "streetlife", { kind: "hydrant" }, [0.79, 1.1, 0.79], "street"],
  ["litter-can", "streetlife", { kind: "bin" }, [0.7, 1, 0.7], "street"],
  ["news-rack", "streetlife", { kind: "news" }, [0.56, 1.24, 0.6], "street"],
  ["news-daily", "streetlife", { kind: "daily" }, [0.56, 1.24, 0.6], "street"],
  ["tree-grate", "streetlife", { kind: "elm", pit: true }, [8, 9, 8], "street", { clipAbove: 0.12 }],
  ["street-tub", "streetlife", { kind: "pot" }, [1.4, 1.4, 1.4], "street"],
  ["phone-box", "civic", { kind: "call" }, [0.84, 2.26, 0.72], "street"],
  ["mailbox", "civic", { kind: "post" }, [0.66, 1.3, 0.72], "street"],
  ["drinking-fountain", "civic", { kind: "spring" }, [0.56, 1.09, 0.56], "street"],
  ["parking-meter", "transit", { kind: "meter" }, [0.32, 1.6, 0.3], "street"],
  ["bollard", "transit", { kind: "guard" }, [0.32, 1, 0.32], "street"],
  ["bus-shelter", "transit", { kind: "stop" }, [4, 2.8, 1.6], "street"],
  ["street-lamp", "streetlight", { type: 0, phase: 0 }, [10, 10, 9], "street"],
  ["signal-mast", "streetlight", { type: 1, phase: 0 }, [10, 10, 9], "street"],
  ["signal-mast-cross", "streetlight", { type: 2, phase: 0 }, [10, 10, 9], "street"],
  ["patio-chair", "patio", { kind: "chair", ink: 1 }, [0.56, 0.92, 0.64], "street"],
  ["patio-table", "patio", { kind: "table", ink: 1 }, [0.8, 1.14, 0.8], "street"],
  ["patio-shade", "patio", { kind: "shade", ink: 1 }, [1.8, 2.65, 1.8], "street"],
  ["a-board", "patio", { kind: "board", ink: 0 }, [0.75, 1.24, 0.65], "street"],
  // Shop fittings (docs/interior-assets/spawn): by trade kind as the owner's world numbers them.
  ...[1, 3, 12].map((k) => [`bakery-case-${k}`, "bakecase", { kind: k, closeup: true }, [1.64, 1.33, 0.56], "interior"]),
  ...[0, 1, 2, 3, 4, 5, 6, 8, 10, 11, 12, 13, 14, 15].map((k) => [`till-${k}`, "till", { kind: k, closeup: true }, [2.24, 1.77, 0.78], "interior"]),
  ...[0, 1, 4, 5, 10, 12].map((k) => [`shelf-${k}`, "stocked", { kind: k, collection: 0, closeup: true }, [1.52, 2.42, 0.47], "interior"]),
  ...[1, 3, 12].map((k) => [`tearoom-${k}`, "tearoom", { kind: k, closeup: true }, [2.04, 1.4, 0.96], "interior"]),
  ...[0, 2, 4, 6, 8, 10, 13, 15].map((k) => [`stall-${k}`, "bazaar", { kind: k, closeup: true }, [1.38, 1.35, 0.72], "interior"]),
  ...[0, 3, 7, 11, 14].map((k) => [`aisle-${k}`, "aisle", { kind: k }, [1.8, 2.22, 1.16], "interior"]),
];

const run = (piece, thing, lod, size, out, opts = {}) => JSON.parse(execFileSync("node", [path.join(here, "export.mjs"), world, piece,
  JSON.stringify(thing), String(lod), size.join(","), out, surfaces, "3", modules],
  { env: { ...process.env, SPAWN_KIT_CLIP_Y: opts.clipAbove ?? "" }, maxBuffer: 1 << 26 }).toString().trim().split("\n").pop());
const lods = (piece) => {
  const src = fs.readFileSync(path.join(world, `${piece}.js`), "utf8");
  const m = src.match(/export const lods=\[([^\]]*)\]/);
  return m ? m[1].split(",").filter(Boolean).length : 0;
};
function web(raw, out, texturePx) {
  execFileSync(gltf, ["optimize", raw, out, "--compress", "meshopt", "--texture-compress", "webp", "--texture-size", String(texturePx),
    "--simplify", "false", "--instance", "false", "--flatten", "false", "--join", "true", "--weld", "true"], { stdio: "pipe" });
}
if (main) {
const index = [];
const tmp = fs.mkdtempSync(path.join(process.env.TMPDIR || "/tmp", "kit-lib-"));
for (const [name, piece, thing, size, where, opts = {}] of LIBRARY) {
  if (only && !name.startsWith(only)) continue;
  const dir = path.join(docs, where === "street" ? "city/models/spawn" : "interior-assets/spawn");
  fs.mkdirSync(dir, { recursive: true });
  try {
    const near = run(piece, thing, 0, size, path.join(tmp, `${name}.glb`), opts);
    const farLod = lods(piece);
    // (A shop fitting's own far drawing is its closeup off: the stock as blocks, the lettering flat.)
    const farThing = "closeup" in thing ? { ...thing, closeup: false } : thing;
    const far = farLod ? run(piece, farThing, "closeup" in thing ? Math.max(1, farLod - 2) : farLod, size, path.join(tmp, `${name}-far.glb`), opts) : null;
    web(path.join(tmp, `${name}.glb`), path.join(dir, `${name}.glb`), 2048);
    if (far) web(path.join(tmp, `${name}-far.glb`), path.join(dir, `${name}-far.glb`), 512);
    index.push({ name, piece, thing, size_m: size, where, triangles: near.triangles, far_triangles: far?.triangles ?? null,
      bytes: fs.statSync(path.join(dir, `${name}.glb`)).size });
    console.log(name, near.triangles, far?.triangles ?? "-");
  } catch (error) {
    console.log(name, "FAILED", String(error.stderr || error.message).split("\n").slice(0, 4).join(" | "));
  }
}
fs.rmSync(tmp, { recursive: true, force: true });
fs.writeFileSync(path.join(tmp + "-index.json"), JSON.stringify(index, null, 1));
console.log("index", tmp + "-index.json");
}
