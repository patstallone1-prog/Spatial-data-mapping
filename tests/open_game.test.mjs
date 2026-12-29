// The Unreal game kept open between photo jobs (tools/dev/open_game.mjs), against a small stand-in for the game.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { closeGame, fits, leavesNothing, MOST_TOURS, openGame, photosOnly, shoot } from "../tools/dev/open_game.mjs";

test("which jobs may use the game that is open", () => {
  assert.ok(leavesNothing("# a\na,1,2,3,-8,300,60,0\nb,1,2,3,-8,300,60,0,,500\n"));
  for (const t of ["!stat unit\na,1,2,3", "a,-,0,0", "a,1,2,3,-8,300,60,0,3"]) assert.ok(!leavesNothing(t), t);
  assert.ok(fits({ key: "k", clean: true, tours: 1 }, "k"));
  for (const g of [null, { key: "j", clean: true, tours: 1 }, { key: "k", clean: false, tours: 1 }, { key: "k", clean: true, tours: MOST_TOURS }]) assert.ok(!fits(g, "k"));
  assert.ok(photosOnly(["bash", "/d/look.sh", "M"]));
  assert.ok(photosOnly(["bash", "/x/see.sh"], () => "# plugin.sh was run before\nbash look.sh M"));
  assert.ok(!photosOnly(["bash", "/x/turn.sh"], () => "bash plugin.sh\nbash look.sh M"));
  assert.ok(!photosOnly(["bash", "/x/turn.sh"], () => "UnrealEditor-Cmd x -run=pythonscript\nbash look.sh M"));
  assert.ok(!photosOnly(["node", "tests.mjs"])); assert.ok(!photosOnly(["bash", "/gone.sh"], () => { throw new Error("gone"); }));
});

const GAME = `import fs from "node:fs"; const [log, ...rest] = process.argv.slice(2), dir = rest.at(-1).split("=")[1];
const say = (t) => fs.appendFileSync(log, t + "\\n"); say("first"); fs.writeFileSync(dir + "/done", "");
setInterval(() => { if (fs.existsSync(dir + "/close")) process.exit(0);
  if (fs.existsSync(dir + "/next")) { const [t, o] = fs.readFileSync(dir + "/next", "utf8").split("\\n"); fs.rmSync(dir + "/next"); say("then " + t); fs.writeFileSync(o + "/a.png", ""); fs.writeFileSync(dir + "/done", ""); } }, 20);`;
test("the second job goes to the open game, and the last closes it", async () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), "open-game-")), dir = path.join(T, "state"), game = path.join(T, "game.mjs"), tour = path.join(T, "tour.txt");
  fs.writeFileSync(game, GAME); fs.writeFileSync(tour, "a,1,2,3\n");
  const save = (n) => { const d = path.join(T, `save${n}`); fs.mkdirSync(d); return d; };
  let pid = null; const { execFileSync } = await import("node:child_process");
  const find = () => { try { return execFileSync("pgrep", ["-f", game], { encoding: "utf8" }).split("\n").filter(Boolean).map(Number); } catch { return []; } };
  const go = (n, key, waits) => { const out = path.join(T, `out${n}`); return shoot({ key, tour, out, save: save(n), dir, find, waits: () => waits, pollMs: 20, startS: 20, log: () => {}, launch: [process.execPath, game, path.join(out, "look.log")] }); };
  try {
    assert.ok(await go(1, "k", true)); pid = openGame(dir).pid; assert.ok(fs.existsSync(path.join(T, "save1")));
    assert.ok(await go(2, "k", true)); assert.equal(openGame(dir).pid, pid, "the same game"); assert.equal(openGame(dir).tours, 2);
    assert.match(fs.readFileSync(path.join(T, "out2/look.log"), "utf8"), /^then /, "its own part of the log"); assert.ok(fs.existsSync(path.join(T, "out2/a.png"))); assert.ok(!fs.existsSync(path.join(T, "save2")));
    assert.ok(await go(3, "other", true)); assert.notEqual(openGame(dir).pid, pid, "another plugin or setting: a new one"); assert.ok(!fs.existsSync(path.join(T, "save1")), "its copy of the save goes with it");
    assert.ok(await go(4, "other", false)); assert.equal(openGame(dir), null, "nobody waits: closed"); assert.deepEqual(find(), []);
  } finally { await closeGame({ dir, waitS: 2 }); fs.rmSync(T, { recursive: true, force: true }); }
});
