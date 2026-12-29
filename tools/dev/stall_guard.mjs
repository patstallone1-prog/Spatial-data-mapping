#!/usr/bin/env node
// Ends a heavy job that has stopped getting anywhere, so that the next in line can go and whoever started it is told.
//
//     node tools/dev/stall_guard.mjs [--minutes 15] [--log <file>]      watches the heavy lock (heavy_lock.mjs) until stopped
//
// 28 December 2026: a build hung for 73 minutes and an import for 27, both on an external drive that had dropped out.
// Each used a whole processor and wrote nothing, so being busy says nothing here. A job gets somewhere while a file it
// writes grows, the game's own log grows, or it starts another program (a compiler; not a script's sleep or grep).
// Ended: the job's own programs, never the lock's process, which then lets go of the lock and reports the job as failed.
// Keep it off the drive the jobs run from.

import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { lockOwner } from "./heavy_lock.mjs";

const PASSING = /(^|\/)(sleep|df|ps|pgrep|grep|awk|sed|cut|tail|head|cat|date|pmset|sysctl|vm_stat|ls|stat|lsof|tr|wc)$/;
const GUARDS = /memory_guard\.sh|stall_guard\.mjs/;
// (Answered after ``ms`` whatever becomes of it: a program held by a drive that is gone cannot even be ended.)
const run = (cmd, args, ms = 15000) => new Promise((done) => { const late = setTimeout(done, ms + 1000, ""); execFile(cmd, args, { timeout: ms, killSignal: "SIGKILL", maxBuffer: 3e7 }, (_, out) => { clearTimeout(late); done(out || ""); }); });

//: [{ pid, ppid, command }] of everything under ``root`` in ``ps -axo pid=,ppid=,command=``, the guards and theirs left out.
export function treeOf(text, root) {
  const all = text.split("\n").map((l) => l.match(/^\s*(\d+)\s+(\d+)\s+(.*)$/)).filter(Boolean).map((m) => ({ pid: +m[1], ppid: +m[2], command: m[3] }));
  const out = [], next = [root];
  while (next.length) { const at = next.pop(); for (const p of all) if (p.ppid === at && !GUARDS.test(p.command)) { out.push(p); next.push(p.pid); } }
  return out;
}
//: The files a process list has open for writing, from ``lsof -Fatn``.
export function writtenFiles(text) {
  const out = new Set(); let access = "", type = "";
  for (const l of text.split("\n")) {
    if (l[0] === "f") access = type = ""; else if (l[0] === "a") access = l.slice(1).trim(); else if (l[0] === "t") type = l.slice(1);
    else if (l[0] === "n" && type === "REG" && (access === "w" || access === "u")) out.add(l.slice(1));
  }
  return [...out];
}
//: External drives the commands run from that are no longer mounted.
export function lostDrives(commands, mounts) {
  const lost = new Set();
  for (const c of commands) for (const m of c.matchAll(/\/Volumes\/([^/]+)\//g)) if (!mounts.includes(` on /Volumes/${m[1]} (`)) lost.add(m[1]);
  return [...lost];
}
//: ``seen`` ({ job, mark, at, lostAt }) brought up to ``now``; the reason to end the job, or null.
export function judge(seen, { job, mark, lost, now }, { quietMs, lostMs }) {
  if (seen.job !== job) Object.assign(seen, { job, mark, at: now, lostAt: null });
  if (seen.mark !== mark) { seen.mark = mark; seen.at = now; }
  seen.lostAt = lost.length ? seen.lostAt ?? now : null;
  if (seen.lostAt !== null && now - seen.lostAt >= lostMs) return `the drive ${lost.join(", ")} is gone`;
  if (now - seen.at >= quietMs) return `nothing written for ${Math.round((now - seen.at) / 60000)} minutes`;
  return null;
}

async function look(owner) {
  const [ps, mounts] = await Promise.all([run("ps", ["-axo", "pid=,ppid=,command="]), run("mount", [])]);
  const tree = treeOf(ps, owner.pid), files = tree.length ? writtenFiles(await run("lsof", ["-w", "-n", "-P", "-Fatn", "-p", tree.map((p) => p.pid).join(",")])) : [];
  const logs = path.join(os.homedir(), "Unreal Projects/Kerbside/Saved/Logs");
  try { for (const f of fs.readdirSync(logs)) if (f.endsWith(".log")) files.push(path.join(logs, f)); } catch { /* (no game here) */ }
  // (Asked of another program: a file on a drive that is gone can hold its asker for good.)
  const sizes = files.length ? await run("stat", ["-f", "%z %m %N", ...files]) : "";
  const programs = tree.filter((p) => !PASSING.test(p.command.split(" ")[0])).map((p) => p.pid).sort((a, b) => a - b).join(",");
  return { tree, mark: `${programs}|${sizes}`, lost: mounts ? lostDrives([...tree.map((p) => p.command), ps.split("\n").find((l) => Number(l.trim().split(/\s+/)[0]) === owner.pid) || ""], mounts) : [] };
}

async function main(argv) {
  const after = (name, other) => { const i = argv.indexOf(name); return i < 0 ? other : argv[i + 1]; };
  const limits = { quietMs: Number(after("--minutes", 15)) * 60000, lostMs: 90000 }, file = after("--log", path.join(os.homedir(), "Library/Logs/kerbside-stalls.log")), seen = {};
  const say = (text) => { const line = `${new Date().toLocaleString("sv")} ${text}`; console.log(line); fs.appendFileSync(file, `${line}\n`); };
  say(`watching (ends a job after ${limits.quietMs / 60000} quiet minutes, or with its drive)`);
  for (;;) {
    const owner = lockOwner();
    if (owner) {
      const { tree, mark, lost } = await look(owner), why = judge(seen, { job: `${owner.pid} ${owner.since}`, mark, lost, now: Date.now() }, limits);
      if (why && tree.length) {
        say(`STALLED ${owner.what} (pid ${owner.pid}): ${why}. Ended, the next job goes on.`);
        for (const signal of ["SIGTERM", "SIGKILL"]) {
          for (const p of tree) try { process.kill(p.pid, signal); } catch { /* (gone already) */ }
          await new Promise((done) => setTimeout(done, 10000));
        }
        seen.job = null;
      }
    } else seen.job = null;
    await new Promise((done) => setTimeout(done, 20000));
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main(process.argv.slice(2));
