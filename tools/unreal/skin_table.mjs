// What each of the page's wall and roof patterns is made of, for the looks already in an Unreal
// project (refresh_looks.py): a wall's instance names its pattern's pictures, and from the pattern
// this gives how it takes the light and the weather now (module 02 WALL_RELIEF_SHADER, docs/183).
//
//   node tools/unreal/skin_table.mjs      writes tools/unreal/skin_table.json
//
// ``specs``: a skin (skins.parameters' own ``spec``) by "class/variant". ``of``: the class a pattern
// belongs to, and what a board pattern that has gone became. ``roofs``: the page's painted roof
// pictures, by the hash the exporter names them with (kx_...): the roof each is, and its mean.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = resolve(HERE, "../..");
const page = (name) => readFileSync(resolve(ROOT, "src/smc/renderer/page/module", name), "utf8");
const cut = (s, from, to) => { const a = s.indexOf(from), b = s.indexOf(to, a); if (a < 0 || b < 0) throw new Error(`not found: ${from}`); return s.slice(a, b); };
export const shader = () => new Function(`${cut(page("02-reconstructed-world-objects.js"), "// wall-relief-shader-begin", "// wall-relief-shader-end")}\nreturn WALL_RELIEF_SHADER;`)();
export const CLASSES = ["brick", "painted_brick", "stone", "ceramic_tile", "stucco_render", "wood_siding", "vinyl_siding", "wood_shingle", "board_and_batten", "concrete", "metal_panel"];
//: Board patterns no wall is laid in any more.
export const GONE = { "ph-siding-lap": "wood_siding", "ph-siding-planks": "wood_siding", "lap-narrow": "wood_siding" };

export function table() {
  const S = shader(), specs = {}, of = { ...GONE };
  for (const label of CLASSES) for (let v = 0; v < S.classes[label][0].length; v += 1) {
    const spec = S.patternFor({ name: "wall", photoLabel: label }, v);
    specs[`${label}/${v}`] = spec;
    if (label !== "painted_brick") of[spec.pattern] ||= label;
  }
  for (const surface of ["shingle", "tile", "metal"]) for (let v = 0; v < 3; v += 1) specs[`roof ${surface}/${v}`] = S.roofFor(surface, v);
  // (A landmark's own roofs and slates, by their pattern.)
  specs["hero/clay"] = { ...S.roofFor("tile", 0), finish: S.finishFor("ph-roof-clay") };
  specs["hero/slate"] = { ...S.roofFor("tile", 0), pattern: "ph-roof-slate", finish: S.finishFor("ph-roof-slate") };
  of["ph-roof-clay"] = of["ph-roof-slate"] = "hero";
  return { specs, of };
}

//: The page's painted roofs, drawn as the exporter draws them, and named as it names them.
export async function roofs() {
  const { createCanvas } = await import("@napi-rs/canvas");
  const roof = page("12-what-a-roof-is-made.js"), body = cut(roof, "function roofSurfaceTexture(", "function roofSurfaceTextureFor(");
  const random = cut(page("07-materials.js"), "function random(seed)", "\n}\n") + "\n}\n", tile = /const ROOF_TILE_M = [^;]+;/.exec(roof)?.[0] || /const ROOF_TILE_M = [^;]+;/.exec(page("07-materials.js"))[0];
  const THREE = { CanvasTexture: class { constructor(image) { this.image = image; this.repeat = { set() {} }; } }, RepeatWrapping: 1, SRGBColorSpace: "srgb" };
  const draw = new Function("THREE", "document", `${tile}\n${random}\n${body}\nreturn roofSurfaceTexture;`)(THREE, { createElement: () => createCanvas(1, 1) });
  const out = {}, linear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  for (const surface of ["shingle", "tile"]) for (let v = 0; v < 3; v += 1) {
    const c = draw(surface, v).image, d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data, mean = [0, 0, 0];
    for (let k = 0; k < d.length; k += 4) for (let q = 0; q < 3; q += 1) mean[q] += linear(d[k + q] / 255) / (d.length / 4);
    out[`kx_${createHash("sha1").update(`${c.width}x${c.height}`).update(d).digest("hex").slice(0, 16)}`] = { spec: `roof ${surface}/${v}`, mean: mean.map((m) => +m.toFixed(4)) };
  }
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const made = { schema: "kerbside.skin_table/1", ...table(), roofs: await roofs() };
  writeFileSync(resolve(HERE, "skin_table.json"), `${JSON.stringify(made, null, 1)}\n`);
  console.log(Object.keys(made.specs).length, "skins;", JSON.stringify(made.of), JSON.stringify(made.roofs));
}
