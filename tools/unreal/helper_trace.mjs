// What the live city's helper reads, writes and asks for, found by running it (bundle_helper.mjs, check_helper.mjs):
//
//     KERBSIDE_TRACE=<file> node --import ./tools/unreal/helper_trace.mjs server/live/serve.mjs ...
//
// Every module loaded, every file read or written and every address asked for is a line of <file>:
// "<module|read|write|absent|fetch|run> <path or address>", once each a thread.
import { appendFileSync } from "node:fs";
import childProcess from "node:child_process";
import fs from "node:fs";
import { registerHooks, syncBuiltinESMExports } from "node:module";
import { fileURLToPath } from "node:url";

const OUT = process.env.KERBSIDE_TRACE, seen = new Set(), add = appendFileSync;
const say = (how, what) => {
  const s = what instanceof URL ? (what.protocol === "file:" ? fileURLToPath(what) : what.href) : String(what), line = `${how} ${s}\n`;
  if (!OUT || typeof what === "number" || seen.has(line) || s === OUT) return;
  seen.add(line); add(OUT, line);
};
registerHooks({ load(url, context, next) { if (url.startsWith("file:")) say("module", fileURLToPath(url)); return next(url, context); } });

const isWrite = (flags) => typeof flags === "string" && /[wa+]/.test(flags);
const wrap = (of, name, how) => {
  const was = of[name]; if (typeof was !== "function") return;
  of[name] = function (path, ...rest) { say(typeof how === "function" ? how(path, ...rest) : how, path); return was.call(this, path, ...rest); };
};
for (const name of ["readFileSync", "readFile", "createReadStream", "readdirSync", "readdir"]) wrap(fs, name, (path) => (typeof path === "string" || path instanceof URL ? (fs.existsSync.was?.(path) ?? true ? "read" : "absent") : "read"));
for (const name of ["writeFileSync", "writeFile", "appendFileSync", "createWriteStream", "mkdirSync", "mkdir", "renameSync", "chmodSync", "unlinkSync"]) wrap(fs, name, "write");
for (const name of ["openSync", "open"]) wrap(fs, name, (_, flags) => (isWrite(flags) ? "write" : "read"));
for (const name of ["readFile", "readdir"]) wrap(fs.promises, name, "read");
for (const name of ["writeFile", "mkdir"]) wrap(fs.promises, name, "write");
wrap(fs.promises, "open", (_, flags) => (isWrite(flags) ? "write" : "read"));
{ const was = fs.existsSync; fs.existsSync = (path) => { const there = was(path); if (!there) say("absent", path); return there; }; fs.existsSync.was = was; }
for (const name of ["execFile", "spawn", "exec", "execFileSync", "spawnSync", "fork"]) wrap(childProcess, name, "run");
syncBuiltinESMExports();
{ const was = globalThis.fetch; globalThis.fetch = (what, ...rest) => { const u = new URL(what?.url || what); say("fetch", `${u.origin}${u.pathname}`); return was(what, ...rest); }; }
