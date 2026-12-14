#!/usr/bin/env node
// A copy of docs/ to open a published region headless whose payload is only in the store (the
// gap regions: docs/regions/<name>/ holds no street data in the checkout). Everything in this
// checkout's docs/ is linked, not copied (so a rebuilt page is what is opened), and the region's
// own files are fetched from the live site's store by the asset map (docs/asset-map.json).
//
//     node tools/dev/region_mirror.mjs sf-south-gap-p0-2-1 /tmp/kb-docs
//     node tools/dev/kb_page.mjs --mode explore --docs /tmp/kb-docs \
//       --page app-regions/sf-south-gap-p0-2-1/app-model.html --query "at=-122.4070,37.7352&light=1" ...
//
// (docs/129: the Alemany Maze. The payload is about 22 MB; facade pictures are left out.)

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DOCS = path.join(ROOT, "docs");
const LIVE = "https://spatial-data-mapping.vercel.app";

export async function mirrorRegion(region, out, { live = LIVE, fetcher = fetch } = {}) {
  fs.mkdirSync(path.join(out, "regions", region), { recursive: true });
  for (const name of fs.readdirSync(DOCS)) {
    if (name === "regions") continue;
    const link = path.join(out, name);
    if (!fs.existsSync(link)) fs.symlinkSync(path.join(DOCS, name), link);
  }
  for (const name of fs.readdirSync(path.join(DOCS, "regions"))) {
    if (name === region) continue;
    const link = path.join(out, "regions", name);
    if (!fs.existsSync(link)) fs.symlinkSync(path.join(DOCS, "regions", name), link);
  }
  const own = path.join(DOCS, "regions", region);
  for (const name of fs.existsSync(own) ? fs.readdirSync(own) : []) {
    const link = path.join(out, "regions", region, name);
    if (!fs.existsSync(link)) fs.symlinkSync(path.join(own, name), link);
  }
  const map = JSON.parse(fs.readFileSync(path.join(DOCS, "asset-map.json"), "utf8"));
  const prefix = `regions/${region}/`;
  const wanted = Object.entries(map.files).filter(([key]) => key.startsWith(prefix) && !key.includes("/facades/"));
  let bytes = 0;
  for (const [key, object] of wanted) {
    const file = path.join(out, key);
    if (fs.existsSync(file) && !fs.lstatSync(file).isSymbolicLink()) continue;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const response = await fetcher(`${live}${map.base.replace(/\/+$/, "")}/${object}`, { headers: { "user-agent": "kerbside-dev" } });
    if (!response.ok) throw new Error(`${key}: ${response.status}`);
    const body = Buffer.from(await response.arrayBuffer());
    fs.writeFileSync(file, body);
    bytes += body.length;
  }
  return { files: wanted.length, bytes };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [region, out] = process.argv.slice(2);
  if (!region || !out) { console.error("usage: region_mirror.mjs <region> <out-dir>"); process.exit(2); }
  const done = await mirrorRegion(region, path.resolve(out));
  console.log(`${region}: ${done.files} files, ${(done.bytes / 1e6).toFixed(1)} MB into ${out}`);
}
