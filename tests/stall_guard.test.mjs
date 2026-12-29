// A heavy job that writes nothing, or whose drive has gone, is told from one that works (tools/dev/stall_guard.mjs).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { judge, lostDrives, treeOf, writtenFiles } from "../tools/dev/stall_guard.mjs";

test("the job's own programs, without the guards", () => {
  const ps = "  10 1 node lock.mjs\n 11 10 bash turn.sh\n 12 11 /Volumes/HP/Editor -run\n 13 10 bash /x/memory_guard.sh 10\n 14 13 sleep 5\n 15 1 other";
  assert.deepEqual(treeOf(ps, 10).map((p) => p.pid), [11, 12]);
});
test("the files open for writing", () => {
  assert.deepEqual(writtenFiles("p12\nfcwd\na \ntDIR\nn/x\nf1\naw\ntREG\nn/a.log\nf2\nar\ntREG\nn/b\nf3\nau\ntREG\nn/c.log\nf4\nau\ntCHR\nn/dev/null"), ["/a.log", "/c.log"]);
});
test("a drive no longer mounted", () => {
  const mounts = "/dev/disk7s1 on /Volumes/HP P700 1 (apfs, local)\n";
  assert.deepEqual(lostDrives(["/Volumes/HP P700 1/UE/Editor -run"], mounts), []);
  assert.deepEqual(lostDrives(["/Volumes/HP P700 1/UE/Editor -run"], "/dev/disk3 on / (apfs)\n"), ["HP P700 1"]);
});
test("quiet for the whole time, not a little less, and not after new output", () => {
  const seen = {}, limits = { quietMs: 900, lostMs: 90 }, at = (now, mark, lost = []) => judge(seen, { job: "a", mark, lost, now }, limits);
  assert.equal(at(0, "x"), null); assert.equal(at(899, "x"), null); assert.equal(at(899, "y"), null);
  assert.equal(at(1700, "y"), null); assert.match(at(1799, "y"), /nothing written/);
  assert.equal(judge(seen, { job: "b", mark: "y", lost: [], now: 1800 }, limits), null, "another job starts anew");
  assert.equal(at(2000, "z", ["HP"]), null); assert.equal(at(2050, "z", []), null, "back again"); assert.equal(at(2060, "z", ["HP"]), null);
  assert.match(at(2150, "z", ["HP"]), /drive HP is gone/);
});
test("a silent job is ended for real, its lock's process left to report it", { timeout: 90000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stall-")), lock = path.join(dir, "lock"), env = { ...process.env, KERBSIDE_HEAVY_LOCK: lock }, node = process.execPath;
  const job = spawn(node, ["tools/dev/heavy_lock.mjs", "--", node, "-e", "for(;;);"], { env, stdio: "ignore" }), ended = new Promise((done) => job.on("exit", done));
  const guard = spawn(node, ["tools/dev/stall_guard.mjs", "--minutes", "0.2", "--log", path.join(dir, "log")], { env, stdio: "ignore" });
  try { assert.equal(await ended, 1); assert.match(fs.readFileSync(path.join(dir, "log"), "utf8"), /STALLED .*nothing written/); assert.equal(fs.existsSync(lock), false); } finally { guard.kill(); job.kill("SIGKILL"); fs.rmSync(dir, { recursive: true, force: true }); }
});
