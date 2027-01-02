#!/usr/bin/env node
// Takes a maker's name off a model's picture (docs/230-homes.md: no names of firms in the homes): the named strip is filled with what is
// beside it.   node tools/interiors/unbranded.mjs --pieces DIR
import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import sharp from "sharp";

//: file: [left, top, wide, high] of the name, as shares of the picture.
const NAMES = { "objaverse_276301d570ec40c1a11890c17bafb2b3.glb": [0.855, 0.938, 0.125, 0.032] };
const dir = process.argv[process.argv.indexOf("--pieces") + 1], io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
for (const [file, [x, y, w, h]] of Object.entries(NAMES)) {
  const doc = await io.read(path.join(dir, file)), t = doc.getRoot().listMaterials().map((m) => m.getBaseColorTexture()).find(Boolean), { width: W, height: H } = await sharp(t.getImage()).metadata(), px = [x * W, y * H, w * W, h * H].map(Math.round);
  const strip = await sharp(t.getImage()).extract({ left: px[0], top: px[1] + px[3], width: px[2], height: 3 }).resize(px[2], px[3], { fit: "fill" }).toBuffer();
  t.setImage(new Uint8Array(await sharp(t.getImage()).composite([{ input: strip, left: px[0], top: px[1] }]).jpeg({ quality: 90 }).toBuffer())).setMimeType("image/jpeg");
  fs.writeFileSync(path.join(dir, file), await io.writeBinary(doc)); fs.writeFileSync(path.join(process.env.TMPDIR || "/tmp", "unbranded.jpg"), t.getImage()); console.log(file, W, H, px.join());
}
