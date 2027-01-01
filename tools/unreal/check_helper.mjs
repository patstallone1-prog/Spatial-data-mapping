// A session of the live city's helper, played through its own door (bundle_helper.mjs): walk, phone, shop, talk, a
// break-in, a punch, court, basketball, a house's chairs, night.
//
//     node tools/unreal/check_helper.mjs [--root <repository or KerbsideHelper>] --state <a new folder>
//
// With helper_trace.mjs loaded before it, that is what says which files the helper reads; out of a finished bundle
// (``bin/node check_helper.mjs --root .``) it says whether they are all there. The port is any free one, the save is
// in --state and nowhere else. Leaves with 1 when something did not work.
import { mkdirSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const asked = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const root = resolve(asked("--root") || join(dirname(fileURLToPath(import.meta.url)), "../..")), state = asked("--state");
if (!state) { console.error("--state <a new folder>: the save is never the player's"); process.exit(2); }
mkdirSync(state, { recursive: true });
if (readdirSync(state).length) { console.error("--state must be empty"); process.exit(2); }
process.env.KERBSIDE_LIVE_HOMES = join(state, "homes");
// (A bundle's own recordings, as packed.mjs has it.)
if (asked("--root")) process.env.KERBSIDE_VOICES = join(root, "server/live/cache/voices");
const from = (file) => import(pathToFileURL(join(root, file)));
const { start } = await from("server/live/serve.mjs"), { casesOf, lawAct } = await from("server/live/legal.mjs"), { APPS } = await from("server/live/phone.mjs");

let ahead = 0, bad = 0, hurried = false;
const thrown = []; process.on("uncaughtException", (error) => thrown.push(String(error?.stack || error).split("\n").slice(0, 2).join(" ")));
const wait = (ms) => new Promise((go) => setTimeout(go, ms));
const done = (what, ok, more = "") => { if (!ok) bad += 1; console.log(`${ok ? "ok  " : "FAIL"} ${what}${more ? `: ${more}` : ""}`); };
const said = [];
const { sidecar, port, close } = await start({ port: 0, state: join(state, "state"), area: "built", now: () => Date.now() + ahead, log: (...a) => said.push(a.join(" ")) });
const at = `http://127.0.0.1:${port}`, get = async (path) => { const r = await fetch(at + path); return r.headers.get("content-type")?.includes("json") ? r.json() : r; };
const post = async (body, path = "/command") => (await fetch(at + path, { method: "POST", body: JSON.stringify(body) })).json();
const act = (what, more = {}) => post({ act: what, ...more });
const stand = async (x, z, y = 7.9, more = {}) => { await post({ op: "player", x, z, y, yaw: 0, speed: 0, ...more }); await wait(350); };
const live = () => get("/live");
const loud = (b) => { let sum = 0; for (const c of b) { const u = ~c & 0xff, v = ((((u & 15) << 3) + 0x84) << ((u >> 4) & 7)) - 0x84; sum += v * v; } return 10 * Math.log10(sum / b.length / 32768 ** 2 + 1e-12); };

for (let i = 0; i < 600 && !(await get("/health")).ready && !sidecar.error; i += 1) await wait(100);
{ const h = await get("/health"); done("the city loads", h.ready, h.error || `${h.district?.places} places from the ${h.district?.from} in ${h.district?.ms} ms, ${h.rss_mb} MB, up in ${h.up_s} s`); if (!h.ready) process.exit(1); }
const P = sidecar.city.play;
for (let i = 0; i < 60 && !sidecar.wallet?.joined; i += 1) await wait(200);
for (let i = 0; i < 30; i += 1) { const h = (await live()).clock.hour; if (h >= 11 && h < 13) break; ahead += 3 * 60_000; await wait(250); }          // (when the shops are open)
done("a new player joins with a home and money", sidecar.wallet?.joined && sidecar.wallet.home && sidecar.wallet.balance > 0);

// Walking all over the built part.
let people = 0, cars = 0;
for (let i = 0; i < 14; i += 1) { await stand(-2350 + 110 * i, -300 + 80 * Math.sin(i), 7.9, { speed: 1.4, vx: 1.4 }); const s = await live(); people = Math.max(people, s.people.length); cars = Math.max(cars, s.vehicles.length); }
done("a walk", people > 0 && cars > 0, `${people} people and ${cars} vehicles at most`);
done("the same in Unreal's frame", (await get("/live?frame=ue")).frame.units === "cm");

// The phone, every page of its home screen, and a page deeper.
{ let n = 1, r = await act("phone", { open: true, n }); const names = ["home"], broken = [];
  for (const [app] of APPS) { r = await act("press", { id: `app|${app}`, n: (n += 1) }); if (r.ok !== false && r.phone) names.push(app); else broken.push(`${app}: ${r.error}`); }
  r = await act("press", { id: "go|shop|item|donut", n: (n += 1) }); done("the phone", !broken.length && r.phone, broken.join("; ") || `${names.length} pages`); await act("phone", { open: false, n: (n += 1) }); }

// A shop and its goods, a diner and its waiter.
const GNC = { id: "272647187", door: { x: -1710.449, y: 6.696, z: -310.189, nx: -0.152, nz: -0.988 } };
const DINER = { id: "272610346", door: { x: -1485.4, y: 7, z: -326.1, nx: 0.1553, nz: 0.98787, lamps: [{ x: -1485.56, z: -321.84 }, { x: -1484.27, z: -313.58 }] } };
const visit = async (S) => { await stand(S.door.x + S.door.nx, S.door.z + S.door.nz); return act("shop_in", S); };
{ const r = await visit(GNC), t = await get("/shop?frame=ue"); let took = null; for (let i = 0; i < 30 && !took?.ok; i += 1) took = await act("shop_take", { good: i }); await wait(1300);
  done("a shop and its goods", r.ok && t.goods?.length > 0, r.ok ? `${t.goods?.length / 5} goods, one ${took?.ok ? "taken" : `not taken (${took?.error})`}` : r.error); await act("shop_pay"); await act("shop_out"); }
{ const r = await visit(DINER); await act("ask_clerk"); await wait(300); const c = P.choices.snapshot(), chairs = P.asks.rooms.get(DINER.id)?.length || 0; done("a diner", chairs > 3 && P.shopping.counters.get(DINER.id), `${chairs} chairs, ${c ? c.options.length : 0} things to say to who serves`); await act("choose", { id: "leave", n: c?.n }); await act("shop_out"); }

// Talk, and whether anybody is heard.
{ let ok = false, words = null; await stand(-1455, -339);
  for (let i = 0; i < 25 && !ok; i += 1) { await wait(300); const q = P.people.find((e) => e.person && !e.down && !e.extra && !e.clerk); if (!q) continue; await stand(q.x + 1.2, q.z, 7.9); const r = await act("talk", { id: q.id }); ok = r.ok; words = P.talk.line?.text; }
  // (With recordings, somebody must be heard, and loud enough: mu-law as numbers, its mean against full scale. With none, the words.)
  let heard = null, took = 0; const has = sidecar.voices?.packs?.length || 0;
  for (let i = 0; i < 40 && has && !heard; i += 1) { await wait(100); for (const s of [...P.says].reverse()) { const t = performance.now(), v = await fetch(`${at}/voice?n=${s.n}`); if (!v.ok) continue; const b = Buffer.from(await v.arrayBuffer()); took = performance.now() - t; if (b.length > 2400) { heard = { s: b.length / 24_000, asked: s.length / (s.rate || 1), db: loud(b) }; break; } } }
  done("somebody answers", ok && (!has || heard?.db > -40), `${words ? "words shown" : "no words yet"}; ${heard ? `heard for ${heard.s.toFixed(2)} s (${heard.asked.toFixed(2)} s asked for) at ${heard.db.toFixed(1)} dB, in ${took.toFixed(0)} ms, of ${has} packs in ${sidecar.voices.root}` : has ? "NOT heard" : "no recordings"}`); await stand(-1500, -339); }

// A car broken into, a punch, an arrest, and the hearing to its end.
{ let a = null; for (const v of (await live()).vehicles.filter((q) => !q.speed).slice(0, 12)) { await stand(v.x + 1, v.z); a = await act("ask_car", { id: v.id }); if (a.ok !== false) break; }
  await act("choose", { id: "break", n: P.choices.snapshot()?.n }); await wait(300); const bar = P.crime.bar; await act("bar_off"); done("a parked car, and its lock", bar, a?.error || ""); }
{ const r = await act("punch"); done("a punch", r && typeof r === "object" && r.error !== "no such act"); await wait(1300);
  const o = await P.send("strike_person", { npc: { id: "n2", name: "Bo", x: P.at.x + 1, z: P.at.z } }); await wait(1300);
  const k = o.offence && await P.send("police_stop", { offences: [o.offence.id], outcome: "arrest", officer: { name: "Lee" } }); await sidecar.refreshWallet(); await wait(1300);
  done("a crime is written down and brings a summons", o.offence && k?.court, o.error || k?.error || "");
  const [c] = casesOf(P); const went = c && await lawAct(P, "go", c.id); done("court sits", went?.ok && P.courtroom.active, went?.error || "");
  // (It waits until you sit in your chair.)
  for (let i = 0; i < 60 && !P.courtroom.started; i += 1) { if ((await act("court_sit")).ok && P.courtroom.started) break; await wait(250); } done("you sit down and it begins", P.courtroom.started);
  for (let i = 0; i < 1200 && P.courtroom.active; i += 1) { await act("pick", { id: "next" }); if (!P.caption || !/^We(, the jury| say )/.test(P.caption.text)) { await wait(100); continue; } hurried = true; const t0 = Date.now(); while (P.courtroom.active && Date.now() - t0 < 3500) { await act("pick", { id: "next" }); await wait(40); } hurried = !P.courtroom.active && Date.now() - t0; }
  done("and is over", !P.courtroom.active); await wait(4500); done("Next to the end right after the verdict", hurried && !thrown.length, thrown[0] || `over ${hurried} ms after it, and nothing thrown`); }

// Basketball (a thread of its own), a house's chairs (the public store), the street lamps at night, a job.
{ const h = await get("/hoops"), t = await get("/hoops?state=1"); done("basketball", h.ok && h.courts.length > 0 && t, `${h.courts?.length} courts`); }
{ const F = sidecar.city.F, [x, z] = F.fromLonLat(-122.4361, 37.8004), home = [...sidecar.city.roster.places.values()].find((p) => p.use === "residential" && Math.hypot(p.x - x, p.z - z) < 200);
  const r = home && await act("home_in", { id: String(home.id), door: { x: home.x, y: 5, z: home.z, nx: 0, nz: 1 } }); await wait(2500); done("a house's chairs are asked for", Boolean(r), said.filter((l) => /seats/.test(l)).at(-1) || "no trouble"); }
{ for (let i = 0; i < 9 && !(await live()).clock.night; i += 1) { ahead += 8 * 60_000; await wait(600); } await stand(-1500, -330); await wait(1500); done("night comes", (await live()).clock.night); }
{ const W = P.crime.work; let ok = true, why = ""; try { W.snapshot(); for (const pl of [...sidecar.city.roster.places.values()].filter((p) => p.shops?.length && p.door).slice(0, 5)) await stand(pl.door.x + pl.door.nx, pl.door.z + pl.door.nz); } catch (error) { ok = false; why = error.message; } done("work", ok, why); }

done("nothing was thrown", !thrown.length, thrown.join(" | "));
const skipped = said.filter((l) => /skipped a step|could not load|ENOENT|EPERM|EROFS|Cannot find/.test(l)); done("no step was skipped", !skipped.length, [...new Set(skipped)].slice(0, 3).join(" | "));
{ const h = await get("/health"); console.log(`     ${h.step_ms} ms a step, the worst ${h.worst_step_ms} ms, ${h.rss_mb} MB`); }
close(); process.exit(bad ? 1 : 0);
