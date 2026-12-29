#!/usr/bin/env node
// The Unreal game kept open between one photo job and the next (the owner, 2026-12-28: "make sure it just stays open in
// between workers photos"). Starting it costs a minute or two; the second job only needs it sent somewhere else.
//
//     node tools/dev/open_game.mjs shoot --key <what must be the same> --tour <file> --out <dir> --save <dir> -- <launch command>
//     node tools/dev/open_game.mjs close
//
// Always inside the heavy lock. The game open is told about in STATE: owner.json (pid, key, log, how many tours), and the
// files the game itself reads and writes (KerbsideWorldActors.cpp WaitsForNext): next, done, close.
// It is used again only for the same key (map, settings, plugin, content, page's helper), at most MOST_TOURS times, never
// after a tour that leaves something behind (a console command, Enter, a place stood in), and only while others wait.
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { lockPath } from "./heavy_lock.mjs";

export const STATE = process.env.KERBSIDE_OPEN_GAME || "/tmp/kerbside-open-game";
export const MOST_TOURS = 5;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
const at = (name, dir = STATE) => path.join(dir, name);

//: The game open, or null.
export function openGame(dir = STATE) {
  try { const g = JSON.parse(fs.readFileSync(at("owner.json", dir), "utf8")); return alive(g.pid) ? g : null; } catch { return null; }
}
//: A tour that leaves the game as it found it: nothing typed to the console, no Enter, nowhere merely stood in.
export function leavesNothing(text) {
  return text.split("\n").every((line) => {
    if (line.startsWith("!")) return false;
    const p = line.split(","); if (line.startsWith("#") || p.length < 4) return true;
    return p[1].trim() !== "-" && !(p.length > 8 && p[8].trim() !== "" && Number(p[8]) >= 0);
  });
}
//: May this tour be taken by the game that is open?
export function fits(game, key) { return Boolean(game && game.key === key && game.clean && game.tours < MOST_TOURS); }
//: Is anybody else waiting for the lock? (KERBSIDE_STAY=1 or 0: said by whoever runs several in one turn.)
export function othersWait(dir = `${lockPath()}.queue`) {
  if (process.env.KERBSIDE_STAY) return process.env.KERBSIDE_STAY === "1";
  try { return fs.readdirSync(dir).some((n) => alive(Number(n.split("-")[1]))); } catch { return false; }
}
//: A job that is photos alone (look.sh, and nothing that builds, imports or saves): the open game may stay for it.
//: ``cmd``: the command under the lock; the scripts it names are read, one deep.
export function photosOnly(cmd, read = (f) => fs.readFileSync(f, "utf8")) {
  let text = cmd.join("\n");
  for (const part of cmd) if (/\.sh$/.test(part) && !/\/look\.sh$/.test(part)) { try { text += `\n${read(part)}`; } catch { return false; } }
  const lines = text.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
  return /look\.sh/.test(lines) && !/plugin\.sh|open\.sh|UnrealEditor-Cmd|-run=|RunUAT|Build\.sh|export_world|_setup\.py|refresh_looks|import_/.test(lines);
}

//: The open game asked to close, and ended if it will not (only that one, by its own number). True when there was one.
export async function closeGame({ dir = STATE, waitS = 45, log = console.error } = {}) {
  const g = openGame(dir);
  if (g) {
    fs.writeFileSync(at("close", dir), "");
    const until = Date.now() + waitS * 1000;
    while (alive(g.pid) && Date.now() < until) await sleep(500);
    if (alive(g.pid)) { log("the open game did not close by itself: ended"); try { process.kill(g.pid, "SIGTERM"); } catch { /* gone */ } await sleep(5000); if (alive(g.pid)) try { process.kill(g.pid, "SIGKILL"); } catch { /* gone */ } }
    if (g.save) fs.rmSync(g.save, { recursive: true, force: true });
  }
  fs.rmSync(dir, { recursive: true, force: true });
  return Boolean(g);
}

const games = () => { try { return execFileSync("pgrep", ["-x", "UnrealEditor"], { encoding: "utf8" }).split("\n").filter(Boolean).map(Number); } catch { return []; } };

//: One job's pictures. ``launch``: how the game is started when none fits; it gets -KerbsideNext itself.
export async function shoot({ key, tour, out, save = null, launch, dir = STATE, env = process.env, find = games, waits = othersWait, pollMs = 500, startS = 240, log = console.log }) {
  fs.mkdirSync(out, { recursive: true });
  const clean = leavesNothing(fs.readFileSync(tour, "utf8")), logFile = path.join(out, "look.log");
  let g = openGame(dir), from = 0;
  if (fits(g, key)) {
    log(`the open game goes on (tour ${g.tours + 1})`);
    if (save) fs.rmSync(save, { recursive: true, force: true });     // (it plays on the copy it has)
    from = fs.statSync(g.log).size; fs.rmSync(at("done", dir), { force: true });
    g = { ...g, tours: g.tours + 1, clean };
    fs.writeFileSync(at("owner.json", dir), JSON.stringify(g));
    fs.writeFileSync(at("next.part", dir), `${path.resolve(tour)}\n${path.resolve(out)}\n`); fs.renameSync(at("next.part", dir), at("next", dir));
  } else {
    await closeGame({ dir });
    fs.mkdirSync(dir, { recursive: true });
    const before = new Set(find()), own = path.join(dir, "game.out"), fd = fs.openSync(own, "w");
    const p = spawn(launch[0], [...launch.slice(1), `-KerbsideNext=${dir}`], { detached: true, stdio: ["ignore", fd, fd], env }); p.unref();
    let ended = false; p.on("exit", () => { ended = true; });
    let pid = null; const until = Date.now() + startS * 1000;
    while (!pid && !ended && Date.now() < until) { await sleep(pollMs); pid = find().find((n) => !before.has(n)) || null; }
    if (!pid) { log(fs.readFileSync(own, "utf8").slice(-600)); if (save) fs.rmSync(save, { recursive: true, force: true }); fs.rmSync(dir, { recursive: true, force: true }); throw new Error("the game did not start"); }
    g = { pid, key, log: logFile, tours: 1, clean, save };
    fs.writeFileSync(at("owner.json", dir), JSON.stringify(g));
  }
  // (A plugin from before this knows nothing of waiting: it leaves, and may sit in its own shutdown for minutes.)
  let leaving = 0;
  while (!fs.existsSync(at("done", dir)) && alive(g.pid)) {
    await sleep(pollMs);
    if (!leaving) { try { if (fs.readFileSync(g.log, "utf8").includes("LogExit: Preparing to exit")) leaving = Date.now(); } catch { /* no log yet */ } }
    else if (Date.now() - leaving > 45000) break;
  }
  const whole = fs.existsSync(at("done", dir)) || leaving > 0;
  if (g.log !== logFile) { const all = fs.readFileSync(g.log); fs.writeFileSync(logFile, all.subarray(from)); }
  if (whole && !leaving && clean && g.tours < MOST_TOURS && waits()) log("left open for the next in line");
  else await closeGame({ dir });
  return whole;
}

async function main(argv) {
  if (argv[0] === "close") { await closeGame(); return 0; }
  const cut = argv.indexOf("--"), launch = argv.slice(cut + 1), o = {};
  if (argv[0] !== "shoot" || cut < 0 || !launch.length) { console.error("usage: open_game.mjs shoot --key K --tour F --out D [--save D] -- <launch command> | close"); return 2; }
  for (let i = 1; i < cut; i += 2) o[argv[i].replace(/^--/, "")] = argv[i + 1];
  return (await shoot({ ...o, launch })) ? 0 : 1;
}
if (process.argv[1] && fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(path.resolve(process.argv[1]))) {
  main(process.argv.slice(2)).then((c) => process.exit(c), (e) => { console.error(String(e.message || e)); process.exit(1); });
}
