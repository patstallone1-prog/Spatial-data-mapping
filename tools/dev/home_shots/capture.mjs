#!/usr/bin/env node
// Retakes the home screen's stills (docs/home-shots/*.jpg, HOME_SHOTS in docs/home-lobby.mjs)
// from the world itself: one headless explore-mode page, each place in turn, the canvas only
// (no UI), mid-afternoon light. Build the pages first (tools/build_deploy_pages.py).
//   node tools/dev/home_shots/capture.mjs [name ...]
import { spawnSync } from "node:child_process";
import { writeFileSync, mkdirSync, openSync, closeSync, readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, "..", "..", "..");
// Where each still looks: the place's middle, and the camera's heading (yaw; the camera stands
// at (sin yaw, cos yaw) from it, x east and z south), its elevation (pitch) and distance (m),
// and the region whose detail must be standing (docs/regions/<region>; sf-corridor is the home page's own).
export const SHOTS = [
  { name: "marina", region: "sf-corridor", lat: 37.8003, lon: -122.4363, yaw: -0.785 },
  { name: "financial-district", region: "sf-corridor", lat: 37.7946, lon: -122.3999, yaw: -0.785, dist: 620 },
  { name: "north-beach", region: "sf-corridor", lat: 37.8008, lon: -122.4100, yaw: -0.785 },
  { name: "mission-dolores", region: "sf-mission", lat: 37.7598, lon: -122.4255, yaw: 1.5708, pitch: 0.36, dist: 340 },
  { name: "castro", region: "sf-haight-castro", lat: 37.7626, lon: -122.4350, yaw: -0.785 },
  { name: "sunset", region: "sf-sunset", lat: 37.7580, lon: -122.4900, yaw: Math.PI / 2, pitch: 0.4, dist: 480 },
  { name: "oakland", region: "oakland-downtown", lat: 37.8044, lon: -122.2712, yaw: -0.785, dist: 620 },
  { name: "berkeley", region: "berkeley-downtown", lat: 37.8700, lon: -122.2681, yaw: Math.PI / 2 },
  { name: "palo-alto", region: "palo-alto-downtown", lat: 37.4443, lon: -122.1615, yaw: -0.785 },
  { name: "san-jose", region: "san-jose-downtown", lat: 37.3352, lon: -121.8911, yaw: 0 },
];
const wanted = new Set(process.argv.slice(2));
const list = SHOTS.filter((s) => !wanted.size || wanted.has(s.name));
// One page per place: a page that has attached one region does not take another on a jump (12-09:
// the six after the first stayed in the first's region and came out as its far blocks).
mkdirSync(join(root, "docs/home-shots"), { recursive: true });
let failed = 0;
for (const s of list) {
  const args = [join(root, "tools/dev/kb_page.mjs"), "--mode", "explore", "--timeout", "600", "--settle", "8", "--size", "1920x1080",
    "--eval", `window.__shot=${JSON.stringify(s)}`, "--js", join(here, "shot.js")];
  // (To a file: the page runner exits as soon as it has written, and a pipe is cut at 64 KB.)
  const scratch = mkdtempSync(join(tmpdir(), "home-shots-")), outFile = join(scratch, "out.json"), fd = openSync(outFile, "w");
  spawnSync(process.execPath, args, { stdio: ["ignore", fd, "inherit"] });
  closeSync(fd);
  let out = {};
  try { out = JSON.parse(readFileSync(outFile, "utf8")); } catch (error) { console.error(`${s.name}: no result`, error.message); }
  rmSync(scratch, { recursive: true, force: true });
  const v = (out.steps || []).map((step) => step.value).find((x) => x?.jpg);
  // Kept only when the place's own region stood: anything else would be a picture of somewhere else.
  if (!v || (s.region && v.region !== s.region)) { failed += 1; console.error(`${s.name}: not taken (region ${v?.region ?? "-"}, wanted ${s.region})`, v ? "" : JSON.stringify((out.steps || []).map((x) => x.error || null)).slice(0, 400), out.ready === false ? "(page never ready)" : ""); continue; }
  const file = join(root, "docs/home-shots", `${v.name}.jpg`), bytes = Buffer.from(v.jpg.split(",")[1], "base64");
  writeFileSync(file, bytes);
  console.log(`${v.name}: ${v.w}x${v.h} q${v.quality} ${Math.round(bytes.length / 1024)} KB, region ${v.region} ready ${v.ready} after ${v.waited} s`);
  if (out.exceptions?.length) console.error(`${s.name}: page exceptions:`, out.exceptions.slice(0, 5));
}
process.exitCode = failed ? 1 : 0;
