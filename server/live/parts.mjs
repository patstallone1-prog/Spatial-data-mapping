// A fault in one part of the game does not stop the city (docs/233-helper-faults.md). On 2 January 2027 a step threw every time: the clock
// stood, the streets were empty, /health said ok, and nobody was told, for the helper's words go nowhere when Unreal started it.
//
// The step is made of stages (sim.mjs, serve.mjs). One that throws is noted, and what it had last stands in for it, so that the clock,
// the people and the cars go on: one try around a stage, none around a person. Whose fault it was is read from the error itself (the part
// it names, or the part's file nearest the top of its stack). A part at fault three times in five seconds is put out for the rest of the session: in its
// place stands one that has nothing, does nothing and answers that it has stopped.
import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import { dirname } from "node:path";

export const FAULT = Object.freeze({ times: 3, within_ms: 5000, stuck_ms: 5000, log_bytes: 262_144, kinds: 60 });
//: What can be put out (a field of play.mjs LivePlay): what you are told it is, and the files that are its own.
export const PARTS = Object.freeze({
  race: ["Racing", ["play-race.mjs", "race-try.mjs", "racing.mjs", "racing-world.mjs", "race-places.mjs"]], bikes: ["Bicycles", ["bikes.mjs"]],
  vault: ["Your inventory", ["vault.mjs", "vault-spot.mjs"]], kitchen: ["The kitchen", ["play-kitchen.mjs", "kitchen-cook.mjs", "kitchen-stage.mjs", "kitchen-sample.mjs"]],
  fight: ["Fights", ["play-fight.mjs"]], crime: ["Robberies and tools", ["play-crime.mjs", "play-robbery.mjs", "play-work.mjs", "robbery.mjs"]],
  counter: ["Shop counters", ["play-counter.mjs"]], menus: ["Menus", ["shop-menu.mjs"]], tutorial: ["The tutorial", ["tutorial.mjs"]], asks: ["Questions", ["asks.mjs"]], choices: ["Questions", ["choices.mjs"]],
  talks: ["Messages", ["play-talk.mjs"]], crashes: ["Car damage", ["car-crashes.mjs"]], scenes: ["Ambulances", ["crash-scene.mjs"]], police: ["The police", ["police.mjs", "chase.mjs", "police-senses.mjs"]],
  guide: ["Directions", ["phone-maps.mjs"]], corner: ["The corner map", ["corner-map.mjs"]], bar: ["Talking", ["talk-bar.mjs", "street-manners.mjs", "talk-run.mjs"]], shopping: ["Shopping", ["shop-room.mjs"]],
  legal: ["Court cases", ["legal.mjs"]], cars: ["Your own cars", ["own-cars.mjs"]],
});
const stopped = (word) => `${word} stopped working. Quit and start the game again to bring ${word.endsWith("s") && !/^The/.test(word) ? "them" : "it"} back.`;

//: An error without where on this Mac it was: its words and up to ``deep`` places in the code.
export function plain(error, deep = 6) {
  const clean = (s) => String(s).replace(/(?:file:\/\/)?\/(?:Users|home|Volumes|private|var|tmp|Applications)\/[^():]*?\/(?=(?:server|docs|tools|node_modules)\/)/g, "").replace(/(?:file:\/\/)?\/(?:Users|home|Volumes|private|var|tmp|Applications)\/[^():'"]*\//g, "").slice(0, 300);
  const at = String(error?.stack || "").split("\n").filter((l) => /^\s+at /.test(l)).slice(0, deep).map((l) => clean(l.trim()));
  return { text: clean(error?.message ?? error), at };
}
//: The part whose fault it is; null for the city's own.
export function partOf(error) {
  const text = String(error?.message ?? ""), named = /\.([a-z]+)\??\.[A-Za-z]+ is not a function/.exec(text)?.[1]; if (named && PARTS[named]) return named;
  for (const l of String(error?.stack || "").split("\n")) { const f = /\/([\w-]+\.mjs):\d+/.exec(l)?.[1]; if (f) for (const [name, [, files]] of Object.entries(PARTS)) if (files.includes(f)) return name; }
  return null;
}

const LISTS = new Set(["cars", "street", "mine", "vehicles", "people", "units", "entries", "hints", "stand", "holds", "sold", "lines"]);
//: What stands where ``was`` stood: its fields empty, its methods with nothing to give. ``extra``: methods it was asked for and never had.
export function standIn(was, word, extra = new Set(), deep = 0) {
  const own = { drawn: (v) => v, act: () => ({ ok: false, error: stopped(word) }) }, kept = new Map();
  return new Proxy({}, {
    get(_, k) {
      if (typeof k === "symbol" || k === "then") return undefined;
      if (kept.has(k)) return kept.get(k);
      let v; try { v = was?.[k]; } catch { v = null; }
      const now = Object.hasOwn(own, k) ? own[k] : typeof v === "function" || extra.has(k) ? () => (LISTS.has(k) ? [] : null) : v instanceof Map ? new Map() : v instanceof Set ? new Set() : Array.isArray(v) ? []
        : typeof v === "object" && v && deep < 2 ? standIn(v, word, extra, deep + 1) : v === undefined ? undefined : typeof v === "number" ? 0 : typeof v === "boolean" ? false : null;
      // (An object that is there only while something goes on: a chase, a race, a visit. Nothing goes on.)
      const kept_ = typeof v === "object" && v && Object.getPrototypeOf(v) === Object.prototype && !Object.values(v).some((f) => typeof f === "function") ? null : now;
      kept.set(k, kept_); return kept_;
    },
    set(_, k, v) { kept.set(k, v); return true; }, has: () => true,
  });
}

export class Faults {
  //: ``file``: the helper's own log (null: none, a test's); ``play``: whose parts they are, once there is one.
  constructor({ file = null, log = () => {}, play = () => null, now = () => performance.now() } = {}) {
    Object.assign(this, { file, log, play, now }); this.kinds = new Map(); this.strikes = new Map(); this.off = []; this.failed = false; this.last = null; this.good = null;
    if (file) try { mkdirSync(dirname(file), { recursive: true }); if (statSync(file).size > FAULT.log_bytes) renameSync(file, `${file}.before`); } catch { /* none yet */ }
  }
  //: Said in the log and, where somebody reads it, aloud.
  write(text) { this.log(`kerbside: ${text}`); if (this.file) try { appendFileSync(this.file, `${new Date().toISOString().slice(0, 19).replace("T", " ")} ${text}\n`); } catch { this.file = null; } }
  //: A stage of the step: what it gives, or what ``otherwise`` has for it when it throws.
  stage(name, run, otherwise = null) { try { return run(); } catch (error) { this.failed = true; this.note(error, name, true); return otherwise ? otherwise() : undefined; } }
  //: ``counts``: it held the city up, and a part that goes on doing that is put out.
  note(error, where, counts = false) {
    const { text, at } = plain(error), part = partOf(error), key = `${text}|${at[0]}`, now = this.now(), seen = this.kinds.get(key);
    this.last = { text, where, at: now, ...(part ? { part } : {}) };
    if (seen) seen.n += 1; else if (this.kinds.size < FAULT.kinds) { this.kinds.set(key, { n: 1 }); this.write(`FAULT in ${where}${part ? ` (${part})` : ""}: ${text}${at.map((l) => `\n    ${l}`).join("")}`); }
    if (!counts || !part || this.off.includes(part)) return;
    const s = (this.strikes.get(part) || []).filter((t) => now - t < FAULT.within_ms); s.push(now); this.strikes.set(part, s);
    if (s.length >= FAULT.times) this.putOut(part, /\.([A-Za-z]+) is not a function/.exec(error?.message)?.[1]);
  }
  putOut(part, missing = null) {
    const P = this.play(); if (!P || !P[part] || this.off.includes(part)) return;
    const [word] = PARTS[part]; P[part] = standIn(P[part], word, new Set(missing ? [missing] : [])); this.off.push(part);
    this.write(`PUT OUT for this session: ${part}, after ${FAULT.times} faults in ${FAULT.within_ms / 1000} s`);
    try { P.notify(stopped(word)); } catch { /* then it is not said */ }
  }
  //: A step is over: whole, or with something standing in.
  over() { if (!this.failed) this.good = this.now(); const whole = !this.failed; this.failed = false; return whole; }
  //: Whether the city goes: a whole step in the last five seconds.
  stands(since) { return this.now() - (this.good ?? since) > FAULT.stuck_ms; }
  told() {
    const L = this.last; return { faults: [...this.kinds.values()].reduce((n, k) => n + k.n, 0), off: this.off, last_error: L ? { text: L.text, where: L.where, ...(L.part ? { part: L.part } : {}), ago_s: Math.round((this.now() - L.at) / 100) / 10 } : null };
  }
}
