// The live city's helper as it is inside the packed Mac game (tools/unreal/bundle_helper.mjs), started by
// AKerbsideLiveCity with the Node that lies beside it:
//
//     KerbsideHelper/bin/node KerbsideHelper/server/live/packed.mjs <port> --parent <pid> [--area marina]
//
// An app is only read from (opened out of a download it lies on a disk nobody can write to), so everything that is
// kept is the player's own, in ~/Library/Application Support/Kerbside: ``state`` (who they are and their city, made on
// the first run: economy.mjs), ``homes`` (house plans read from the public store: seats.mjs), ``helper.log`` (what
// this helper said, this run's alone) and ``helper.pid``. KERBSIDE_KEPT names another folder (the tests).
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync, writeSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { format } from "node:util";

//: So much is written to the log and no more (bytes); so long the helper of the game before this one is waited for (ms).
const LOG_MOST = 2e6, WAIT_MS = 5000;

//: The game's own recorded lines, and no others: never this Mac's (voices.mjs), or what is heard here is not what a stranger hears.
const VOICES = fileURLToPath(new URL("./cache/voices", import.meta.url));
//: Where everything is kept, as serve.mjs's own settings: whatever a terminal had set for another copy is not used.
export function placesIn(kept) {
  return { KERBSIDE_LIVE_STATE: join(kept, "state"), KERBSIDE_LIVE_HOMES: join(kept, "homes"), KERBSIDE_VOICES: VOICES, KERBSIDE_LIVE_CACHE: undefined, KERBSIDE_LIVE_HOST: undefined, KERBSIDE_LIVE_ECONOMY: undefined, KERBSIDE_LIVE_AHEAD_MIN: undefined };
}
export const keptIn = (env = process.env, home = homedir()) => env.KERBSIDE_KEPT || join(home, "Library/Application Support/Kerbside");

//: A new player's city begins at mid-morning (this share of the daylight, about half past nine), not at whatever hour the
//: rules' own beginning makes it: a first game at three in the morning shows nobody anything. When its clock began is kept
//: with the save, so the days go on from there; a save made before there was one keeps the rules' clock.
export const FIRST_MORNING = 0.25;
export function beganAt(kept, clock, now = Date.now()) {
  const path = join(kept, "state", "clock.json");
  try { const had = JSON.parse(readFileSync(path, "utf8")).epoch; if (Number.isFinite(Date.parse(had))) return had; } catch { /* the first run */ }
  if (existsSync(join(kept, "state", "world.json"))) return null;
  const day = clock.day_minutes * 60_000, cycle = day + clock.night_minutes * 60_000, epoch = Date.parse(clock.epoch);
  const began = new Date(epoch + ((((now - epoch) % cycle) + cycle) % cycle) - FIRST_MORNING * day).toISOString();
  try { mkdirSync(join(kept, "state"), { recursive: true, mode: 0o700 }); writeFileSync(path, JSON.stringify({ epoch: began }), { mode: 0o600 }); } catch { return null; }
  return began;
}

//: Everything said goes to the log as well: nobody sees a packed game's helper.
function logTo(path) {
  let file; try { file = openSync(path, "w", 0o600); } catch { return; }
  let left = LOG_MOST;
  for (const how of ["log", "warn", "error"]) {
    const say = console[how].bind(console);
    console[how] = (...all) => { say(...all); if (left <= 0) return; const line = `${new Date().toISOString()} ${format(...all)}\n`; left -= line.length; try { writeSync(file, line); } catch { left = 0; } };
  }
  process.on("exit", () => { try { closeSync(file); } catch { /* gone */ } });
}

//: The helper of a game closed a moment ago still has the save open: it goes with its game (--parent), within three seconds.
async function afterTheLast(path, alive, most = WAIT_MS) {
  const other = () => { try { return Number(readFileSync(path, "utf8")) || 0; } catch { return 0; } };
  const until = Date.now() + most, pid = other();
  while (pid && pid !== process.pid && alive(pid) && Date.now() < until) await new Promise((go) => setTimeout(go, 200));
  try { writeFileSync(path, String(process.pid)); } catch { /* nothing to wait for next time */ }
  process.on("exit", () => { if (other() === process.pid) try { unlinkSync(path); } catch { /* gone */ } });
}

if (import.meta.main) {
  const kept = keptIn();
  mkdirSync(kept, { recursive: true, mode: 0o700 });
  logTo(join(kept, "helper.log"));
  for (const [name, value] of Object.entries(placesIn(kept))) if (value === undefined) delete process.env[name]; else process.env[name] = value;
  // (Before it answers, an error is the end of it, and the game starts another on another port. Once the city goes, one thing
  // that failed outside a step -- a timer of the court's -- is written down and the city goes on; not if it never stops.)
  const began = beganAt(kept, JSON.parse(readFileSync(new URL("../../docs/city/rules.json", import.meta.url), "utf8")).clock);
  if (began) process.env.KERBSIDE_LIVE_EPOCH = began; else delete process.env.KERBSIDE_LIVE_EPOCH;
  let going = false, thrown = 0;
  process.on("uncaughtException", (error) => { thrown += 1; console.error(`kerbside helper${going && thrown < 200 ? "" : " stopped"}: ${error?.stack || error}`); if (!going || thrown >= 200) process.exit(1); });
  for (const how of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(how, () => process.exit(0));
  // (Read only now: the folders are looked up as these files are read.)
  const { main, processAlive } = await import("./serve.mjs");
  await afterTheLast(join(kept, "helper.pid"), processAlive);
  console.log(`kerbside helper: Node ${process.version} from ${fileURLToPath(new URL("../..", import.meta.url))}`);
  await main();
  going = true;
}
