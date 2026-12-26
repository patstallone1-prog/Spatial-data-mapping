// What a player can say or do, to whom, and how it goes: the table of docs/179 section 10, counted from the
// lists the game really shows (docs/city/talk-run.mjs, counter-talk.mjs, fence-talk.mjs), not from the sources.
//   node tools/npc-voices/coverage.mjs            the table
//   node tools/npc-voices/coverage.mjs lists      the lists, one line each
import { readFileSync } from "node:fs";
import { CLERK_KINDS } from "../../docs/city/clerk.mjs";
import { CounterTalk } from "../../docs/city/counter-talk.mjs";
import { FaceTalk } from "../../docs/city/fence-talk.mjs";
import * as S from "../../docs/city/npc-script.mjs";
import { Conversation } from "../../docs/city/talk-run.mjs";

const D = new URL("../../docs/city/", import.meta.url), script = JSON.parse(readFileSync(new URL("npc-script.json", D)));
S.setScript(script);
const lists = [], can = (but = []) => (d) => !["rob", ...but].includes(d);
//: Every list seen on the way through a talk: the first choice, then the next, and so on.
function walk(make, n = 40) {
  const seen = [];
  for (let seed = 0; seed < n; seed += 1) {
    const c = make(seed); if (c.__begin !== null) c.begin?.(...(c.__begin || []));
    for (let i = 0; i < 8 && !c.over; i += 1) { const o = c.options(); if (!o.length) break; seen.push(o); if (!c.pick(o[(seed + i) % o.length].id)) break; if (c.over) break; }
  }
  return seen;
}
const talk = (who, more = {}, begin = []) => (seed) => Object.assign(new Conversation({ who: { id: `n${seed}`, age: 24 + seed, sex: seed % 2 ? "f" : "m", role: "resident", ...who }, favours: true, can: can(), ctx: { seed, hour: 14, weather: "sun" }, ...more }), { __begin: begin });
const row = (name, seen) => {
  const tones = [0, 0, 0, 0, 0], ids = new Map(), sizes = seen.map((o) => o.length), holes = [];
  for (const o of seen) { for (const h of o) ids.set(h.id, h); }
  for (const h of ids.values()) tones[h.tone - 1] += 1;
  for (const o of seen) { if (o.length < 3 || o.length > 6) holes.push(`${o.length} long`); if (o.some((h, i) => i && h.tone < o[i - 1].tone)) holes.push("order"); }
  lists.push([name, seen[0]]); return { name, min: Math.min(...sizes), max: Math.max(...sizes), kinds: ids.size, tones, ends: [...new Set(seen.flat().map((h) => h.does).filter((d) => d && !["chat", "go", "help", "how", "counter_chat", "complain"].includes(d)))], holes: [...new Set(holes)] };
};
const rows = [];
for (const temper of S.TEMPERS) rows.push(row(`Somebody in the street, ${{ hothead: "a hothead", joker: "a joker", nervous: "nervous", cold: "cold", chatty: "chatty" }[temper]}`, walk(talk({ temper }), 120)));
rows.push(row("... who asks you for money", walk(talk({}, {}, ["money"]))), row("... whom you bumped into", walk(talk({}, {}, ["bumped"]))), row("A child", walk(talk({ age: 9 }))), row("A friend", walk(talk({ standing: "friend" }))));
const set = (name, id, who = {}, no = []) => rows.push(row(name, walk(talk(who, { set: id, can: can(no) }, null))));
set("Somebody you hit or robbed", "hurt"); set("The driver you ran into", "crash"); set("Bus or cab driver", "driver"); 
rows.push(row("Police on the street", walk(talk({ job: "police" })))); set("... who has stopped you (a crash, a light, a call)", "stopped", { role: "police" }); set("... chasing you", "chased", { role: "police" }); set("... with you in handcuffs", "arrested", { role: "police" });
rows.push(row("Guard", walk(talk({ job: "security_guard" })))); set("Ambulance crew at work", "medic"); set("Doctor, as you are let go", "doctor"); rows.push(row("Bank, a loan officer", walk(talk({ role: "banker" }))));
for (const kind of Object.keys(CLERK_KINDS)) rows.push(row(`Counter: ${kind.replace(/_/g, " ")}`, walk((seed) => new CounterTalk({ who: { id: `c${seed}` }, kind, met: seed % 2 === 0, ctx: { seed }, can: can([CLERK_KINDS[kind].link === "menu" ? "browse" : "menu", ...(seed % 3 ? [] : ["checkout"])]) }), 12)));
for (const face of script.faces) rows.push(row(`A buyer of stolen goods: ${face}`, walk((seed) => new FaceTalk({ who: { id: face, name: face, face, met: true }, ctx: { seed }, goods: () => [{ kind: face === "mateo" ? "cars" : "goods", id: "x", name: "a thing" }], show: String }), 6)));
for (const kind of ["boss", "lawyer"]) rows.push(row(`Telephone: ${kind === "boss" ? "your boss" : "your lawyer"}`, walk((seed) => new Conversation({ who: { id: `call:${kind}`, age: 42 }, call: kind, ctx: { seed } }), 20)));
for (const [kind, list] of Object.entries(script.text)) { const seen = list.filter((t) => t.hints?.length).map((t) => S.byTone(t.hints.map((h) => ({ ...h, id: h.id || h.word })))); if (seen.length) rows.push(row(`Text: ${kind}`, seen)); }
if (process.argv[2] === "lists") for (const [n, o] of lists) console.log(`${n}: ${o.map((h) => `${h.tone} ${h.word}`).join(" | ")}`);
else {
  console.log("| Who, and what is going on | Choices shown | 1 kind | 2 friendly | 3 neutral | 4 rude | 5 violent | What it can start |\n|---|---|---|---|---|---|---|---|");
  for (const r of rows) console.log(`| ${r.name} | ${r.min === r.max ? r.min : `${r.min}–${r.max}`} | ${r.tones.join(" | ")} | ${r.ends.join(", ") || "–"} |${r.holes.length ? ` HOLE ${r.holes}` : ""}`);
}
