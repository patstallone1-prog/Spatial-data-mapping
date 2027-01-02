#!/usr/bin/env node
// Poly Haven models (CC0) made light at their own size: polyhaven_pieces.mjs RAW_DIR OUT_DIR     (docs/230-homes.md)
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { NodeIO, getBounds } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
const [raw, out] = process.argv.slice(2), HERE = path.dirname(new URL(import.meta.url).pathname), io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const ROLE = { alarm_clock_01: "alarm_clock", book_encyclopedia_set_01: "book_row", boombox: "radio", brass_candleholders: "candle", brass_vase_01: "vase", cardboard_box_01: "box", ceramic_vase_01: "vase", ceramic_vase_02: "vase", ceramic_vase_03: "vase", chess_set: "chess", football: "ball", gamepad: "gamepad", potted_plant_01: "plant", potted_plant_02: "plant", rubber_boots: "boots", rubber_duck_toy: "duck", tea_set_01: "tea_set", throw_pillows_01: "pillows", vintage_grandfather_clock_01: "tall_clock", wicker_basket_01: "wicker", wicker_basket_02: "wicker", wooden_bowl_01: "bowl", wooden_candlestick: "candle" };
const list = {};
for (const [id, kind] of Object.entries(ROLE)) {
  const file = path.join(raw, id, `${id}.gltf`); if (!fs.existsSync(file)) { console.log("not fetched", id); continue; }
  const doc = await io.read(file), b = getBounds(doc.getRoot().getDefaultScene() || doc.getRoot().listScenes()[0]), size = b.max.map((v, i) => v - b.min[i]);
  const r = JSON.parse(execFileSync(process.execPath, [path.join(HERE, "normalize_glb.mjs"), file, path.join(out, `${id}.glb`), "--size", size.join(","), "--tris", kind === "chess" ? "6000" : "2500", "--tex", "512"]).toString().trim().split("\n").pop());
  list[id] = { kind, size: r.size_m, triangles: r.triangles, bytes: r.bytes }; console.log(id, kind, r.size_m.join("x"), r.triangles);
}
fs.writeFileSync(path.join(out, "pieces.json"), JSON.stringify(list, null, 1));
