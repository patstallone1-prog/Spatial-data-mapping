#!/usr/bin/env node
// One heavy job at a time on a development machine. A headless page holds up to 4 GiB of heap and
// the full test suite copies region files about; two together have filled the disk and swap more
// than once. Anything heavy takes this lock first, whichever checkout or session it runs from.
//
//     node tools/dev/heavy_lock.mjs -- <command> [args...]     run a command under the lock
//
// The lock is a directory (made atomically) holding the owner's pid; a lock whose owner has died
// is taken over. KERBSIDE_HEAVY_LOCK moves it (the tests use that).

import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const lockPath = () => process.env.KERBSIDE_HEAVY_LOCK || "/tmp/kerbside-heavy.lock";
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (error) { return error.code === "EPERM"; }
}

//: The lock's owner ({ pid, what, since }) or null when it is free or its owner is gone.
export function lockOwner(dir = lockPath()) {
  try {
    const owner = JSON.parse(fs.readFileSync(path.join(dir, "owner.json"), "utf8"));
    return alive(owner.pid) ? owner : null;
  } catch { return null; }
}

//: Whoever has waited longest goes next. Each waiter leaves a ticket (its arrival time and pid)
//: beside the lock and only the oldest ticket whose owner is still alive tries for the lock:
//: taken by whoever polled at the right moment, one job waited 26 minutes while later ones went
//: through (2026-11-28). Returns { first(): whether this ticket is the oldest, done() }.
function queueTicket(dir) {
  const queue = `${dir}.queue`;
  fs.mkdirSync(queue, { recursive: true });
  const mine = `${String(Date.now()).padStart(15, "0")}-${process.pid}`;
  fs.writeFileSync(path.join(queue, mine), "");
  const done = () => fs.rmSync(path.join(queue, mine), { force: true });
  const first = () => {
    for (const name of fs.readdirSync(queue).sort()) {
      if (name === mine) return true;
      if (alive(Number(name.split("-")[1]))) return false;
      fs.rmSync(path.join(queue, name), { force: true });   // its owner is gone
    }
    return true;
  };
  return { first, done };
}

//: Take the lock, waiting up to ``waitS`` for another job to finish. Returns a release function.
//: The Unreal game a photo job left open for the next one (open_game.mjs) is closed first, unless this job is one that
//: can use it (``keepsGame``).
export async function acquireHeavyLock({ what = "heavy job", waitS = 3600, pollMs = 4000, dir = lockPath(), log = console.error, keepsGame = false } = {}) {
  const until = Date.now() + waitS * 1000, ticket = queueTicket(dir);
  let told = 0;
  for (;;) {
    if (ticket.first()) {
      try {
        fs.mkdirSync(dir);
        fs.writeFileSync(path.join(dir, "owner.json"), JSON.stringify({ pid: process.pid, what, since: new Date().toISOString() }));
        ticket.done();
        if (!keepsGame && dir === "/tmp/kerbside-heavy.lock") try { await (await import("./open_game.mjs")).closeGame({ log }); } catch (error) { log(`the open game: ${error.message}`); }
        let released = false;
        return () => { if (!released) { released = true; fs.rmSync(dir, { recursive: true, force: true }); } };
      } catch (error) {
        // (Gone from under us between making it and signing it: another waiter was clearing up. Again.)
        if (error.code === "ENOENT") { await sleep(50); continue; }
        if (error.code !== "EEXIST") { ticket.done(); throw error; }
      }
    }
    const owner = lockOwner(dir);
    if (!owner) {
      // Left behind by a job that died (or still being written: give a new owner a moment first).
      // (No lock at all is nothing to clear: to clear it then took away the one being made that moment.)
      const made = fs.statSync(dir, { throwIfNoEntry: false })?.mtimeMs;
      if (made && Date.now() - made > 3000) fs.rmSync(dir, { recursive: true, force: true });
      await sleep(200);
      continue;
    }
    if (Date.now() > until) { ticket.done(); throw new Error(`heavy lock still held by pid ${owner.pid} (${owner.what}) after ${waitS}s`); }
    if (Date.now() - told > 60000) { told = Date.now(); log(`waiting for the heavy lock: pid ${owner.pid} (${owner.what}, since ${owner.since})`); }
    await sleep(pollMs);
  }
}

//: Free space on the volume holding ``at`` (GiB).
export function freeDiskGiB(at = "/") {
  const line = execFileSync("df", ["-k", at], { encoding: "utf8" }).trim().split("\n").pop().split(/\s+/);
  return Number(line[3]) / 1048576;
}

//: Refuse to start a heavy job with too little disk left for its swap and scratch files.
export function requireDisk(minGiB = 3, at = "/") {
  const free = freeDiskGiB(at);
  if (free < minGiB) throw new Error(`only ${free.toFixed(1)} GiB free on ${at}; a heavy job needs ${minGiB} GiB. Free some space first.`);
  return free;
}

async function main(argv) {
  const cut = argv.indexOf("--");
  const command = cut >= 0 ? argv.slice(cut + 1) : [];
  if (!command.length) { console.error("usage: node tools/dev/heavy_lock.mjs -- <command> [args...]"); return 2; }
  requireDisk(Number(process.env.KERBSIDE_HEAVY_MIN_GIB || 3));
  const release = await acquireHeavyLock({ what: command.slice(0, 4).join(" ") });
  const child = spawn(command[0], command.slice(1), { stdio: "inherit" });
  const stop = (signal) => () => child.kill(signal);
  process.on("SIGINT", stop("SIGINT"));
  process.on("SIGTERM", stop("SIGTERM"));
  return await new Promise((done) => child.on("exit", (code, signal) => { release(); done(signal ? 1 : code ?? 1); }));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (error) => { console.error(String(error.message || error)); process.exit(1); });
}
