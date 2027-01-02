// The live city's helper (server/live/serve.mjs) as a folder that needs nothing else on the Mac it runs on: the files it
// reads, laid out as they are here, and a Node with the libraries it is linked to. It is put inside the packed game,
// where AKerbsideLiveCity finds and starts it (docs/146-unreal-live-city.md); what it keeps is in the player's own
// folder (server/live/packed.mjs).
//
//     node tools/unreal/bundle_helper.mjs --out <KerbsideHelper> [--node <a node>] [--no-node] [--voices <packs> | --no-voices]
//     node tools/unreal/bundle_helper.mjs --against <trace>     what a played session read (helper_trace.mjs) and this
//                                                               would leave out
//
// The modules are followed from the ones that are started; the rest is DATA below, each file with what reads it.
// Nothing is downloaded. The Node is this Mac's own (Homebrew's, with about twenty libraries: each is copied, told to
// look beside itself, and signed again), or --node: nodejs.org's own is one file and runs on older Macs.
// The people's recorded lines come from --voices (else this Mac's: voices.mjs THIS_MACS), as files every Mac can open
// (voice_caf.mjs; ffmpeg is needed here, not there). Those already in <KerbsideHelper> are kept: only new ones are made.
// What is made is then searched for keys, names and home folders, and thrown away if there are any.
import { execFile, execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { cafOf, packetsOf } from "./voice_caf.mjs";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
//: What is started: by the game, and by the helper itself (a thread).
export const STARTED = ["server/live/packed.mjs", "server/live/serve.mjs", "server/live/hoops-worker.mjs"];
//: What is read while it runs, and by what. ``{a}``: several files.
export const DATA = {
  "docs/city/rules.json": "load.mjs", "server/live/seat-shapes.json": "seats.mjs", "server/live/moves.json": "play-court.mjs, kitchen-cook.mjs: how long each captured move is, and what it holds", "docs/city/npc-script.json": "load.mjs, the talk bar", "docs/city/opening-hours.json": "load.mjs", "docs/city/neighbourhoods.json": "load.mjs", "docs/city/blocks.json": "load.mjs", "docs/city/atms.json": "load.mjs",
  "server/city/canon/marina.json": "load.mjs", "server/city/canon/interiors.json": "load.mjs", "docs/city/area-ways.json": "district.mjs",
  "server/live/ground/marina.json.gz": "ground.mjs", "tools/unreal/city-tiles.json": "squares.mjs", "server/live/panes/marina.json.gz": "panes.mjs", "server/live/shop-doors.json": "jobs.mjs, phone-parts.mjs",
  "server/live/stripes.json.gz": "stripes.mjs: where a street may be crossed", "server/live/block-walks.json.gz": "block-walks.mjs: the sidewalks between the crossings",
  "docs/city/turn-rules.json": "sim.mjs", "docs/city/muni-routes.json": "sim.mjs: the buses", "docs/transit-stops.json": "sim.mjs: the buses", "docs/bike-racks.json": "sim.mjs: the bicycle racks",          // (sim.mjs does without them and says nothing)
  "docs/city/sounds.json": "play.mjs", "docs/city/npc-voices.json": "play.mjs, seats.mjs", "docs/sf-corridor-furniture.json": "play.mjs: the street lamps", "docs/object-catalogue.json": "play-glass.mjs, car-crashes.mjs: how stiff each kind of car is",
  "docs/city/objects.json": "shop-room.mjs", "tools/people/garments.json": "shop-room.mjs", "docs/litter-cans.json": "play-work.mjs", "docs/sf-corridor-parks.json": "hoops.mjs",
  "docs/vendor/polygon-clipping-0.15.7/LICENSE.md": "whoever wants to know",
  "docs/city/models/hoops/motion.json": "hoops-worker.mjs", "docs/city/models/hoops/motion.bin": "hoops-worker.mjs",
  "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Public/KerbsideKeys.h": "keys.mjs",
  "tools/unreal/home-pieces.json": "home-editor.mjs: what a home can be furnished with", "server/live/homes/263401190.json.gz": "seats.mjs: the home a new player is given (economy.mjs FIRST_HOMES)", "server/live/homes/263401187.json.gz": "seats.mjs: the one after it", "server/live/homes/263347488.json.gz": "seats.mjs: the one they were given before",
  "server/live/home-doors.json": "serve.mjs: where each home's own door is", "server/live/homes/cards.bin": "home-editor.mjs: the pictures on its cards", "server/live/homes/things.bin": "vault.mjs: the pictures of what you own",
};
//: City mode's area, a tile of the tree survey (a hundredth of a degree) more on every side: work-aim.mjs reads the nine round you.
const TREES = "docs/sf-tree-survey", TREE_BOX = [37.7869, -122.4478, 37.8095, -122.4104];

// ---- which files ---------------------------------------------------------------------------------

//: The other files a module names in its imports ({still, later}: ``later`` by import("...") while it runs).
//: (Two on one line are both read: the second was not, and 1.3.0's helper lacked server/city/storage.mjs, 1 January 2027.)
export function importsOf(text) {
  const still = [], later = [];
  for (const m of text.matchAll(/(?:^|;)\s*(?:import|export)\s[^;"'`]*?from\s*["']([^"']+)["']|(?:^|;)\s*import\s*["']([^"']+)["']/gm)) still.push(m[1] || m[2]);
  for (const m of text.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g)) later.push(m[1]);
  return { still, later };
}
//: Every module reached from ``starts``, as paths under ``root``. One that is not a file of ours or Node's own is an error.
export function modulesFrom(starts, { root = ROOT, read = (f) => readFileSync(join(root, f), "utf8") } = {}) {
  const all = new Set(), todo = [...starts];
  while (todo.length) {
    const file = todo.pop(); if (all.has(file)) continue; all.add(file);
    const { still, later } = importsOf(read(file));
    for (const name of [...still, ...later]) {
      if (name.startsWith("node:")) continue;
      if (!name.startsWith(".")) throw new Error(`${file} imports ${name}, which is not one of our files`);
      todo.push(relative(root, resolve(root, dirname(file), name)).split(sep).join("/"));
    }
  }
  return [...all].sort();
}
export function treeTiles(names, [s, w, n, e] = TREE_BOX) {
  const F = Math.floor, x0 = F(w * 100) - 1, x1 = F(e * 100) + 1, y0 = F(s * 100) - 1, y1 = F(n * 100) + 1;
  return names.filter((f) => { const m = /^(-?\d+)_(-?\d+)\.json$/.exec(f); return m && m[1] >= x0 && m[1] <= x1 && m[2] >= y0 && m[2] <= y1; }).sort();
}
export function planned(root = ROOT) {
  const parts = JSON.parse(readFileSync(join(root, "docs/city/npc-voices.json"), "utf8")).parts || [];
  return [...new Set([...modulesFrom(STARTED, { root }), ...Object.keys(DATA), ...readdirSync(join(root, "server/live/ground")).filter((f) => f.endsWith(".json.gz")).map((f) => `server/live/ground/${f}`), ...parts.map((f) => `docs/city/${f}`), ...treeTiles(readdirSync(join(root, TREES))).map((f) => `${TREES}/${f}`)])].sort();
}

//: Files that go in without what the helper never reads of them, or may not be passed on.
export const LESSENED = {
  // (Thirty megabytes, of which it reads where the lamps stand. The rest has detections of Mapillary's in it.)
  "docs/sf-corridor-furniture.json": (doc) => ({ schema_version: doc.schema_version, sources: (doc.sources || []).filter((s) => s.id === "sfpuc_streetlights"), geometry_based: { street_lights: (doc.geometry_based?.street_lights || []).map(({ p }) => ({ p })) } }),
  // (Hours from Google Places may be looked up, not handed out: such a business keeps its kind's typical week.)
  "docs/city/opening-hours.json": (doc) => {
    const places = {}; let tenants = 0;
    for (const [id, list] of Object.entries(doc.places || {})) { const kept = list.filter((t) => !/^google/i.test(String(t.src || ""))); if (kept.length) { places[id] = kept; tenants += kept.length; } }
    const { google, ...counts } = doc.counts || {};
    return { ...doc, basis: "Opening hours of the city's businesses: OpenStreetMap opening_hours tags (ODbL, (c) OpenStreetMap contributors) and All the Places (CC0). A business with none keeps its kind's typical week.", counts: { ...counts, matched: tenants }, places };
  },
  // (Where a young tree with a square stands is all that is asked.)
  trees: (list) => list.filter((t) => t.v === "street" && t.d > 0 && t.plot).map(({ p, id, v, d, plot }) => ({ p, id, v, d, plot })),
};

// ---- a Node that needs nothing else --------------------------------------------------------------

const run = (what, ...args) => execFileSync(what, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const SYSTEM = /^(\/usr\/lib\/|\/System\/)/;
//: What ``otool -L`` says a file is linked to.
export const linkedTo = (text) => text.split("\n").slice(1).map((l) => /^\s+(\S.*?) \(compatibility/.exec(l)?.[1]).filter(Boolean);
//: What ``otool -l`` says: where it looks (@rpath), and the oldest macOS it is made for.
export function loadsOf(text) {
  const rpaths = [...text.matchAll(/cmd LC_RPATH\n\s+cmdsize \d+\n\s+path (.+?) \(offset/g)].map((m) => m[1]);
  return { rpaths, minos: /cmd LC_BUILD_VERSION[\s\S]*?minos ([\d.]+)/.exec(text)?.[1] || /cmd LC_VERSION_MIN_MACOSX[\s\S]*?version ([\d.]+)/.exec(text)?.[1] || null };
}
export const newer = (a, b) => { const p = (v) => String(v || "0").split(".").map(Number), x = p(a), y = p(b); for (let i = 0; i < 3; i += 1) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0) ? a : b; return a || b; };
//: The places a library's name may mean, for a file at ``from`` with those ``rpaths`` (real folders).
export function meantBy(name, from, rpaths, exe) {
  const at = (p) => p.replace(/^@loader_path/, from).replace(/^@executable_path/, exe);
  return name.startsWith("@rpath/") ? rpaths.map((r) => resolve(at(r), name.slice(7))) : [resolve(at(name))];
}
function copyNode(node, out) {
  const exe = realpathSync(node), bin = join(out, "bin"), lib = join(out, "lib"), libs = new Map(), files = [];
  mkdirSync(bin, { recursive: true }); mkdirSync(lib, { recursive: true });
  // (Read and written, not copied: a copy brings the marks this Mac put on the file.)
  const put = (from, to, mode) => { writeFileSync(to, readFileSync(from)); chmodSync(to, mode); };
  const take = (from, to, isLib) => {
    const { rpaths, minos } = loadsOf(run("otool", "-l", from)), changes = [];
    put(from, to, 0o755); files.push({ from, to, minos });
    for (const name of linkedTo(run("otool", "-L", from))) {
      if (SYSTEM.test(name)) continue;
      const found = meantBy(name, dirname(from), [...rpaths, "@loader_path/../lib"], dirname(exe)).find((f) => existsSync(f)); if (!found) throw new Error(`${name}, which ${from} needs, is not here`);
      const real = realpathSync(found); if (real === from) continue;           // (its own name)
      if (!libs.has(real)) { const as = basename(name); if ([...libs.values()].includes(as)) throw new Error(`two libraries are called ${as}`); libs.set(real, as); take(real, join(lib, as), true); }
      changes.push("-change", name, `@loader_path/${isLib ? "" : "../lib/"}${libs.get(real)}`);
    }
    for (const r of new Set(rpaths)) changes.push("-delete_rpath", r);
    if (isLib) changes.push("-id", `@loader_path/${basename(to)}`);
    if (changes.length) run("install_name_tool", ...changes, to);
  };
  take(exe, join(bin, "node"), false);
  // Signed again, each changed file, with nobody's name. (Node writes machine code as it runs: said in its signature, so
  // that a signing of the whole game with a hardened runtime can keep it: codesign --preserve-metadata=entitlements.)
  const rights = join(out, "rights.plist");
  writeFileSync(rights, `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>${["allow-jit", "allow-unsigned-executable-memory", "disable-library-validation"].map((k) => `<key>com.apple.security.cs.${k}</key><true/>`).join("")}</dict></plist>\n`);
  for (const f of [...files].reverse()) run("codesign", "--force", "-s", "-", ...(f.to.endsWith("/node") ? ["--identifier", "kerbside-helper-node", "--entitlements", rights] : []), f.to);
  rmSync(rights);
  for (const f of files) { const left = linkedTo(run("otool", "-L", f.to)).filter((n) => !SYSTEM.test(n) && !n.startsWith("@loader_path/")); if (left.length) throw new Error(`${f.to} still needs ${left.join(", ")}`); run("codesign", "--verify", "--strict", f.to); }
  // Whose they are: each one's licence, from where it came.
  const kept = join(out, "licences"); mkdirSync(kept, { recursive: true });
  for (const { from } of files) { const m = /^(.*\/Cellar\/([^/]+)\/[^/]+)\//.exec(from), dir = m?.[1] || dirname(dirname(from)), name = m?.[2] || "node"; for (const f of readdirSync(dir)) if (/^(licen[sc]e|copying|notice)/i.test(f) && statSync(join(dir, f)).isFile()) writeFileSync(join(kept, `${name}-${f.replace(/\.(txt|md)$/i, "")}.txt`), readFileSync(join(dir, f))); }
  return { version: run(join(bin, "node"), "-p", "process.version").trim(), arch: run("lipo", "-archs", join(bin, "node")).trim(), macos: files.map((f) => f.minos).reduce(newer), libraries: libs.size,
    without: [...new Set(files.map(({ from }) => /\/Cellar\/([^/]+)\//.exec(from)?.[1]).filter(Boolean))].filter((n) => n !== "sqlite" && !readdirSync(kept).some((f) => f.startsWith(`${n}-`))) };
}

// ---- the people's voices -------------------------------------------------------------------------

const VOICES = "server/live/cache/voices/packs";
//: The index of the packs with where each line is, and nothing of who the voices are or how they were made (that is published:
//: docs/city/npc-voices.json, laid under it by voices.mjs ``over``).
export const voiceIndex = (index, there = () => true) => ({ version: index.version, own: index.own, jaw_fps: index.jaw_fps, voices: {}, packs: index.packs.filter((p) => there(p.name)).map(({ name, voice, ids, at, moments }) => ({ name, voice, ids, at, moments })) });
//: While somebody measures the game's speed on this Mac (the file is there, and is not an old one), nothing new is begun.
const QUIET = "/tmp/kerbside-quiet";
async function quiet() { for (;;) { try { if (Date.now() - statSync(QUIET).mtimeMs > 45 * 60_000) return; } catch { return; } await new Promise((go) => setTimeout(go, 2000)); } }
//: Every pack's sound in its new box and its lines' times, four at a time; what ``to`` has already, and is not older, stays.
async function copyVoices(from, to) {
  const index = JSON.parse(readFileSync(join(from, "npc-voices.json"), "utf8")), wanted = new Set(["npc-voices.json"]), todo = [], left = []; let made = 0;
  mkdirSync(to, { recursive: true });
  for (const { name } of index.packs) { if (!/^[\w.-]+$/.test(name)) throw new Error(`a pack is called ${name}`); if (existsSync(join(from, `${name}.webm`))) { todo.push(name); wanted.add(`${name}.caf`).add(`${name}.json`); } else left.push(name); }
  for (const f of readdirSync(to)) if (!wanted.has(f)) rmSync(join(to, f), { recursive: true });
  const queue = [...todo], one = async (name) => {
    const webm = join(from, `${name}.webm`), caf = join(to, `${name}.caf`);
    writeFileSync(join(to, `${name}.json`), readFileSync(join(from, `${name}.json`)));
    if (existsSync(caf) && statSync(caf).size && statSync(caf).mtimeMs >= statSync(webm).mtimeMs) return;
    const ogg = await new Promise((done, fail) => execFile("ffmpeg", ["-v", "error", "-i", webm, "-c", "copy", "-f", "ogg", "-"], { encoding: "buffer", maxBuffer: 2e7 }, (error, out) => (error ? fail(error) : done(out))));
    writeFileSync(`${caf}.part`, cafOf(packetsOf(ogg))); renameSync(`${caf}.part`, caf); made += 1;          // (stopped halfway, there is none, not half of one)
  };
  await Promise.all([1, 2, 3, 4].map(async () => { while (queue.length) { await quiet(); if (queue.length) await one(queue.shift()); } }));
  const kept = voiceIndex(index, (n) => wanted.has(`${n}.caf`)); writeFileSync(join(to, "npc-voices.json"), JSON.stringify(kept));
  return { packs: kept.packs.length, made, left: left.length };
}

// ---- nothing private in it -----------------------------------------------------------------------

//: What is looked for in every file. ``never``: it is not handed over with one of these in it.
export function hunts({ home = homedir(), user = userInfo().username } = {}) {
  const plain = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return [
    { what: "this home folder", never: true, find: new RegExp(plain(home), "g") }, { what: "this user's name", never: true, find: new RegExp(plain(user), "gi") },
    { what: "a path of this Mac's", never: true, find: /\/(?:Users|Volumes)\/[A-Za-z][\w .-]*\//g },
    { what: "an AWS key", never: true, find: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g }, { what: "a service's key", never: true, find: /\b(?:sb_(?:publishable|secret)_\w{10,}|gh[pousr]_\w{30,}|github_pat_\w{20,}|hf_[A-Za-z]{30,}|sk-[\w-]{30,}|AIza[\w-]{35}|MLY\|\d+\|\w+|rpa_\w{30,}|xox[bap]-[\w-]{20,}|eyJ[\w-]{15,}\.eyJ[\w-]{15,}\.[\w-]{10,})/g },
    { what: "a private key", never: true, find: /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----\s+[A-Za-z0-9+/=]{40}/g },
    { what: "something set to a long secret", find: /\b(?:api_?key|secret|password|access_?token)["']?\s*[:=]\s*["'][^"'\s]{16,}["']/gi },
    { what: "an e-mail address", find: /\b[\w.+-]+@[a-z\d-]+(?:\.[a-z\d-]+)*\.(?:com|org|net|edu|gov|io|de|uk|jp|dev|me)\b/gi }, { what: "the word token", find: /token/gi },
  ];
}
//: How often each is in a text: [{what, never, n}]. (Never what it was.)
export const found = (text, looks = hunts()) => looks.map(({ what, never = false, find }) => ({ what, never, n: [...text.matchAll(find)].length })).filter((q) => q.n);
const filesIn = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesIn(join(dir, e.name)) : [join(dir, e.name)]));
export function audit(out, looks = hunts()) {
  const all = new Map();
  for (const file of filesIn(out)) {
    if (/(^|\/)(\.env[^/]*|identity\.json|world\.json)$/.test(file)) all.set(`a file that is never handed over|true`, [relative(out, file)]);
    for (const q of found(readFileSync(file).toString("latin1"), looks)) { const k = `${q.what}|${q.never}`; if (!all.has(k)) all.set(k, []); all.get(k).push(`${relative(out, file)} (${q.n})`); }
  }
  return [...all].map(([k, files]) => ({ what: k.split("|")[0], never: k.endsWith("|true"), files }));
}

const SOURCES = `What the city in this folder is made from.

Streets, buildings, businesses, paths, cash machines, litter bins: (c) OpenStreetMap contributors, Open Database Licence 1.0,
  https://www.openstreetmap.org/copyright (docs/city/area-ways.json, atms.json, opening-hours.json, blocks.json, turn-rules.json, docs/litter-cans.json,
  docs/sf-corridor-parks.json, server/city/canon, server/live/cache, server/live/ground). What was made from it here is offered under that same licence, as it asks.
Chains' opening hours: All the Places, CC0. Street trees: City and County of San Francisco (DataSF), PDDL. Street lamps: San Francisco
  Public Utilities Commission, public map layer. Kerbs, parking and turn signs: SFMTA, City and County of San Francisco open data.
Households: United States Census Bureau, American Community Survey 2024. Bus services: the timetables (GTFS) of SFMTA, Golden Gate
  Transit, AC Transit, SamTrans, VTA, BART and Caltrain.
People's movement (fights, falls, climbing, sitting): Open Motion Project by ACCAD, The Ohio State University
  (accad.osu.edu/research/motion-lab/mocap-system-and-data), Creative Commons Attribution 3.0 Unported
  (creativecommons.org/licenses/by/3.0): cut, retimed and fitted to other bodies. CMU Graphics Lab Motion Capture Database
  (mocap.cs.cmu.edu): the database was created with funding from NSF EIA-0196217. NVIDIA Kimodo (outputs).
Basketball movement: CMU Graphics Lab Motion Capture Database (mocap.cs.cmu.edu), funded in part by NSF EIA-0196217; BallPlay-M,
  SkillMimic (github.com/wyhuai/SkillMimic), Apache-2.0, Copyright 2024 Yinhuai Wang; NVIDIA Kimodo (outputs).
polygon-clipping 0.15.7: MIT, Copyright (c) 2018 Mike Fogel (docs/vendor).
How crashed cars bend (docs/city/car-dents.mjs, and the game's own materials): after Open Road's Deformer
  (github.com/daranjacquet/open-road), under the MIT License:
  Copyright (c) 2026 Open Road contributors

  Permission is hereby granted, free of charge, to any person obtaining a copy
  of this software and associated documentation files (the "Software"), to deal
  in the Software without restriction, including without limitation the rights
  to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
  copies of the Software, and to permit persons to whom the Software is
  furnished to do so, subject to the following conditions:

  The above copyright notice and this permission notice shall be included in all
  copies or substantial portions of the Software.

  THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
  IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
  FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
  AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
  LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
  OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
  SOFTWARE.
Node.js and its libraries: the other files here. SQLite is in the public domain.
`;

// ---- made ----------------------------------------------------------------------------------------

async function bundle(out, { node, voices }) {
  if (existsSync(out) && readdirSync(out).length && !existsSync(join(out, "bundle.json"))) throw new Error(`${out} has something else in it`);
  await quiet();
  const packs = join(out, VOICES), aside = `${out}.voices`;
  if (existsSync(packs) && !existsSync(aside)) renameSync(packs, aside);
  rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "bundle.json"), "{}\n");
  const files = planned();
  for (const file of files) {
    const less = LESSENED[file] || (file.startsWith(`${TREES}/`) ? LESSENED.trees : null), to = join(out, file); mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, less ? JSON.stringify(less(JSON.parse(readFileSync(join(ROOT, file), "utf8")))) : readFileSync(join(ROOT, file)));
  }
  // The district ready made, by the copy itself: it is made from the copy's own files, and never written again.
  const from = (f) => import(join(out, f)), { loadCity } = await from("server/city/load.mjs"), { loadDistrict } = await from("server/live/district.mjs");
  loadDistrict({ ...loadCity(), cachePath: join(out, "server/live/cache/district.json"), log: console.log });
  mkdirSync(join(out, "licences"), { recursive: true }); writeFileSync(join(out, "licences/SOURCES.txt"), SOURCES);
  if (voices) {
    mkdirSync(dirname(packs), { recursive: true }); if (existsSync(aside)) renameSync(aside, packs);
    const v = await copyVoices(voices, packs); console.log(`voices: ${v.packs} packs, ${v.made} made now${v.left ? `, ${v.left} have no sound here and are left out` : ""}`);
  } else rmSync(aside, { recursive: true, force: true });
  const made = node ? copyNode(node, out) : null;
  writeFileSync(join(out, "bundle.json"), `${JSON.stringify({ schema: "kerbside.helper/1", made: new Date().toISOString().slice(0, 10), node: made }, null, 1)}\n`);
  const all = filesIn(out), bytes = all.reduce((s, f) => s + statSync(f).size, 0), told = audit(out);
  console.log(`${out}: ${all.length} files, ${(bytes / 1e6).toFixed(1)} MB (${files.length} of the city's)${made ? `; Node ${made.version} ${made.arch} with ${made.libraries} libraries, for macOS ${made.macos} and later${made.without.length ? `; no licence file found for ${made.without.join(", ")}` : ""}` : "; no Node"}`);
  for (const q of told) console.log(`${q.never ? "NEVER" : "look"}  ${q.what}: ${q.files.length > 6 ? `${q.files.slice(0, 6).join(", ")} and ${q.files.length - 6} more` : q.files.join(", ")}`);
  if (told.some((q) => q.never)) { rmSync(out, { recursive: true, force: true }); throw new Error("private things were in it: taken away again"); }
}

//: What a session read of ours and this leaves out, and what goes in and was not read.
export function against(trace, files, root = ROOT) {
  const read = new Set(); for (const l of trace.split("\n")) { const m = /^(module|read) (.*)$/.exec(l); if (m && m[2].startsWith(root + sep)) read.add(relative(root, m[2])); }
  const have = new Set(files); return { missing: [...read].filter((f) => !have.has(f) && !f.startsWith("tools/unreal/check_helper") && !f.startsWith("tools/unreal/helper_trace")).sort(), unread: files.filter((f) => !read.has(f)) };
}

if (import.meta.main) {
  const asked = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
  if (asked("--against")) { const r = against(readFileSync(asked("--against"), "utf8"), planned()); console.log(`read and left out: ${r.missing.join(", ") || "nothing"}\ngoes in and was not read: ${r.unread.join(", ") || "nothing"}`); process.exit(r.missing.length ? 1 : 0); }
  if (!asked("--out")) { console.error("--out <folder>"); process.exit(2); }
  const voices = process.argv.includes("--no-voices") ? null : asked("--voices") || join(homedir(), "Library/Application Support/Kerbside/voices/packs");
  if (voices && !existsSync(join(voices, "npc-voices.json"))) { console.error(`no recorded lines in ${voices}: --voices <packs>, or --no-voices`); process.exit(2); }
  await bundle(resolve(asked("--out")), { voices, node: process.argv.includes("--no-node") ? null : asked("--node") || process.execPath });
}
