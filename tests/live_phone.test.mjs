// The phone in Unreal (server/live/phone.mjs): its pages, that whatever looks pressable is, that links lead
// where they say, the map's streets, a message answered, a car bought and stood at the kerb.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { APPS, MAP_REACH_M, messagesOf, numbers, openPhone, phoneOf, press, streetLines, todoOf, typed } from "../server/live/phone.mjs";
import { Guide } from "../server/live/phone-maps.mjs";
import { jobsNear } from "../server/live/jobs.mjs";
import { casesIn, endOf } from "../server/live/legal.mjs";
import { TINT, opens } from "../server/live/phone-parts.mjs";
import { DEFAULT_CACHE } from "../server/live/district.mjs";
import { LiveSidecar, playInUnreal } from "../server/live/serve.mjs";

const O = () => ({ R: { fmt: (c) => `$${(c / 100).toFixed(2)}`, vitals: { stamina: { low: 25 } }, items: { apple: { name: "Apple" } }, stores: { kinds: {} } }, world: null, player: null, streets: { nodes: [], edges: [] }, places: new Map(), at: { x: 0, z: 0 }, now: 0, home: { x: 30, z: 40 }, cases: [], jobs: [], job: null });
//: Everything on a page that can be pressed.
const pressable = (p) => [...p.rows, ...p.chips, ...p.apps, ...p.buttons.filter((b) => !b.off), ...(p.map?.pins || []).map((q) => ({ id: `to|${q.id}` })), ...(p.map ? [{ id: "zoom|1" }, { id: "zoom|-1" }] : []), ...(p.search ? [{ id: "search" }] : []), ...(p.back ? [{ id: "back" }] : []), { id: "home" }].filter((r) => r.id).map((r) => r.id);

test("the phone opens on its ten apps, and each press leads somewhere and back", () => {
  const o = O(); let s = { app: "home" };
  assert.deepEqual(phoneOf(s, o).apps.map((a) => a.name), ["Messages", "Maps", "Jobs", "Shop", "Home & things", "Money", "Legal", "To do", "Health", "Help & sound"]);
  s = press(s, "app|maps", o).s;
  const map = phoneOf(s, o); assert.ok(map.rows.some((r) => r.id === "to|home" && r.value === "50 m")); assert.ok(map.search);
  s = press(s, "to|home", o).s;
  assert.equal(phoneOf(s, { ...o, routes: () => [{ mode: "walk", pts: [[0, 0], [30, 40]], metres: 50, seconds: 40 }] }).map.route.length, 2);
  s = press(s, "back", o).s; assert.equal(s.app, "maps"); assert.ok(!s.to);
  s = press(s, "back", o).s; assert.equal(s.app, "home");
  assert.equal(press(s, "home", o).s, null, "the bar at its foot, on the home screen, puts it away");
  assert.equal(press(s, "app|nothing", o), null); assert.equal(press(s, "rubbish", o), null);
  assert.deepEqual(press({ app: "shop", item: "apple" }, "buy|apple", o).send, ["buy_online", { item: "apple" }]);
});

//: A city's world with a player in it who is late with nothing, in the Marina, without the running game's own state.
async function city() {
  let ms = Date.UTC(2026, 11, 17, 21); const s = new LiveSidecar({ cachePath: DEFAULT_CACHE, state: null, area: "marina", log: () => {}, now: () => ms });
  s.state = null; s.load(); s.hoops?.stop?.(); s.hoops = null; s.city.setPlayer({ x: -1700, z: -330, y: 0.9, yaw: 0, speed: 0, driving: false }); s.economy.setPosition(-1700, -330);
  await s.refreshWallet(); s.city.play.fresh = () => s.refreshWallet(); s.city.play.now = () => ms; for (let i = 0; i < 3; i += 1) { ms += 100; s.step(); }
  return { s, play: s.city.play, on: (n) => { ms += n; s.step(); } };
}
const near = { id: "272647192", placeId: "272647192", place: "Peet's Coffee", kind: "Café", title: "Barista", pay: 2200, x: -1650, z: -330, metres: 50, open: true, can: true, why: null };
const CASE = { id: "k1", what: "Speeding", why: "You drove well over the speed limit.", state: "court", owed: 23800, due: null, court: { name: "Hall of Justice", x: null, z: null, at: 5, when: "Mon, 9:00 AM", enterable: true }, lawyer: null, lawyers: [{ id: "l1", name: "Ada Moss", fee: 0, what: "Public defender" }, { id: "l2", name: "Sol Reyes", fee: 90000, what: "Attorney", off: "You need $900.00" }], can: { pay: true, contest: true, hire: true, go: true } };

test("in the real city: every row and button that looks pressable does something, on every page", async () => {
  const { play } = await city(), told = { jobs: [near, { ...near, id: "x", can: false, why: "Shut: opens at 9" }], job: null, cases: [CASE] }, world = () => Object.assign(play.phoneWorld(), told);
  const seen = new Map(), q = [...APPS.map(([app]) => ({ app })), { app: "home" }, { app: "tired" }, { app: "legal", case: "k1" }], icons = new Set(), sends = new Set(), KNOWN = new Set(["buy_online", "book_service", "rest", "end_lease", "move_home", "sell_home"]);
  // (Lists hold hundreds of a kind: the first few of each are followed, which is each kind of page.)
  const kinds = new Map();
  while (q.length) {
    const s = q.shift(), o = world(), p = phoneOf(s, o), key = `${p.key}#${s.more || ""}${s.way || ""}${s.zoom || ""}`; if (seen.has(key)) continue; seen.set(key, p);
    assert.ok(p.rows.length || p.apps.length || p.card || p.search, `${p.key} has something on it`);
    // (The map of a kilometre round has more streets on it: told for one second, as every page is.)
    if (!s.more) assert.ok(JSON.stringify(p).length < ((p.map?.reach || 0) > 260 ? 24000 : 14000), `${p.key} is small to send: ${JSON.stringify(p).length}`);
    for (const r of [...p.rows, ...p.chips, ...p.apps, ...(p.map?.pins || []), ...(p.card ? [p.card] : [])]) if (r.icon) { icons.add(r.icon); assert.ok(r.tint, `${r.icon} has a colour`); }
    for (const b of p.buttons) assert.ok(b.id && b.word, `${p.key}: a button without a use`);
    for (const id of pressable(p)) {
      const did = press(s, id, o); assert.ok(did, `${p.key}: "${id}" does nothing`); assert.ok(!did.error, `${p.key}: "${id}" only says ${did.error}`);
      const changes = did.s === null || JSON.stringify({ ...did.s, from: 0 }) !== JSON.stringify({ ...s, from: 0 });
      assert.ok(changes || did.send || did.run || did.volume || did.guide !== undefined || /^(way|kind|zoom|search|home|back|app|go|to)\|?/.test(id), `${p.key}: "${id}" changes nothing`);
      if (did.send) sends.add(did.send[0]);
      const kind = `${p.page}${s.cat || ""}>${id.split("|").slice(0, 3).join("|").replace(/\d{3,}.*/, "")}`, n = kinds.get(kind) || 0; kinds.set(kind, n + 1);
      if (did.s && (n < 3 || !/item|home\||shop:/.test(id))) q.push(did.s);
    }
  }
  assert.ok(seen.size > 60, `${seen.size} pages looked at`);
  for (const c of sends) { const W = play.world(); assert.equal(typeof W[`cmd_${c}`], "function", `the city knows ${c}`); assert.ok(KNOWN.has(c), c); }
  // Each picture the pages ask for is drawn in Unreal (somebody without one has the letters of their name).
  const drawn = new Set([...readFileSync(new URL("../unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Private/KerbsideIconList.h", import.meta.url), "utf8").matchAll(/^\s*\{ TEXT\("([a-z]+)"\)/gm)].map((m) => m[1]));
  for (const i of [...icons, ...Object.keys(TINT)].filter((q) => !/^[^a-z]{0,2}$/.test(q))) assert.ok(drawn.has(i), `the picture "${i}" is in KerbsideIconList.h`);
});

test("links lead where they say: a job, a home, a case, what there is to do", async () => {
  const { play } = await city(), o = () => Object.assign(play.phoneWorld(), { jobs: [near], job: null, cases: [CASE] }), go = (s, id) => press(s, id, o()).s, page = (s) => phoneOf(s, o());
  const todo = page({ app: "todo" }), find = (p, re) => p.rows.find((r) => re.test(r.text))?.id;
  assert.equal(page(go({ app: "todo" }, find(todo, /^Court/))).title, "Your case"); assert.equal(page(go({ app: "todo" }, find(todo, /Find a job/))).title, "Jobs");
  const job = page(go({ app: "jobs" }, find(page({ app: "jobs" }), /Barista/))); assert.equal(job.title, "Barista"); assert.deepEqual(job.buttons.map((b) => b.word), ["Show me the way", "Ask for the job"]);
  assert.equal(page(go({ app: "jobs", job: near.id }, job.buttons[0].id)).title, "Peet's Coffee");
  const homes = page({ app: "shop", cat: "homes" }), home = go({ app: "shop", cat: "homes" }, homes.rows.find((r) => r.id).id), at = page(home); assert.match(at.card.big, /\d/);
  assert.equal(page(go(home, at.rows.find((r) => /Show on the map/.test(r.sub || "")).id)).page, "maps");
  const kase = page({ app: "legal", case: "k1" }), hire = go({ app: "legal", case: "k1" }, find(kase, /Hire a lawyer/)); assert.deepEqual(page(hire).rows.map((r) => Boolean(r.id)), [false, true, false], "one you cannot pay for is not pressable");
  assert.ok(!kase.rows.some((r) => /^to\|court/.test(r.id || "")), "the courthouse is off the map: no way there is offered"); assert.equal(kase.buttons[0].word, "Go to court now");
  // Back is the page you came from, not the app's first.
  assert.equal(page(press(hire, "back", o()).s).title, "Your case");
});

test("with the city's own jobs and lawyers: no work where you cannot go in, each job at its own place, the free lawyer by the rule", async () => {
  const { s, play, on } = await city(), page = (q) => phoneOf(q, play.phoneWorld()), jobs = jobsNear(play, 9999); assert.ok(jobs.length > 20);
  for (const j of jobs) {
    assert.ok(opens(play.live.roster.places.get(j.placeId)), `${j.place}: work behind a door that does not open`);
    const p = page({ app: "maps", to: `shop:${j.placeId}` }); assert.ok(!p.rows.some((r) => /cannot go inside/.test(r.text)), j.place);
  }
  for (const j of play.phoneWorld().jobs ?? jobs.slice(0, 40)) for (const r of page({ app: "maps", to: `shop:${j.placeId}` }).rows) if (/^go[|]jobs/.test(r.id || "")) assert.equal(jobs.find((q) => q.id === decodeURIComponent(r.id.split("|")[3])).placeId, j.placeId, `${j.place} lists another place's job`);
  // "You are here" only where asking takes you on: elsewhere the page sends you there first.
  for (const j of jobs.filter((q) => q.can)) assert.equal(page({ app: "jobs", job: j.id }).rows.some((r) => /^You are here/.test(r.text)), j.here, j.place);
  assert.ok(jobs.some((j) => j.can && !j.here && j.metres <= 25), "one across the street, not at its door");
  // Arrested for hitting somebody: a case the public defender takes. What the page says of them is the rule's own number.
  const o = await play.send("strike_person", { npc: { id: "n2", name: "Bo", x: play.at.x + 1, z: play.at.z } }); assert.ok(o.offence, o.error);
  const stop = await play.send("police_stop", { offences: [o.offence.id], outcome: "arrest", officer: { name: "Lee" } }); assert.ok(stop.ok, stop.error); await s.refreshWallet(); on(3000); play.phoneKeep = {};
  const R = play.R, most = R.business.law.roles.public.means_under.balance, [k] = play.phoneWorld().cases ?? casesIn(play.world(), play.self()), free = () => page({ app: "legal", case: k.id, lawyers: 1 }).rows.filter((r) => r.value === "Free"), have = () => play.world().purse(play.self()).total;
  assert.equal(most, R.start.balance, "the rule is in the game's own money, like what you start with");
  assert.ok(have() >= most); assert.ok(free().length); for (const r of free()) { assert.ok(!r.id, "not for you yet"); assert.ok(r.sub.includes(`less than ${R.fmt(most)}`), r.sub); assert.notEqual(r.tone, "bad", "free is no debt"); }
  for (const r of free()) assert.ok(r.sub.startsWith("Only for people"), "said first, where the line is not cut");
  const pay = page({ app: "legal", case: k.id }).rows.find((r) => r.text === "To pay"); assert.match(pay.sub, /^By [A-Z][a-z]{2}, [A-Z][a-z]{2} [0-9]+/, "a bill due in weeks says its date");
  assert.ok((await play.send("buy_online", { item: "donut" })).ok); await s.refreshWallet(); on(3000); play.phoneKeep = {}; assert.ok(have() < most);
  for (const r of free()) { assert.ok(r.id, "for you now"); assert.equal(r.tone, "good"); }
});

test("typing: suggestions as you type, the name or the number and street, and no addresses unless asked for", async () => {
  const { play } = await city(), o = play.phoneWorld(), open = phoneOf({ app: "maps" }, o);
  assert.ok(open.rows.length < 24); assert.ok(open.rows.filter((r) => /^to\|shop:/.test(r.id || "")).every((r) => o.places.get(r.id.slice(8)).shops.length), "only shops are listed unasked");
  let s = press({ app: "maps" }, "search", o).s; assert.equal(phoneOf(s, o).search.on, true);
  s = typed(s, "coff"); const hit = phoneOf(s, o); assert.ok(hit.rows.some((r) => /coffee/i.test(r.text))); assert.ok(hit.rows.length <= 8);
  assert.match(phoneOf(typed(s, "2100 ches"), o).rows[0].sub, /2100 Chestnut/); assert.match(phoneOf(typed(s, "zzzz"), o).rows[0].text, /Nothing/);
  s = press(s, hit.rows[0].id, o).s; assert.ok(s.to); assert.equal(phoneOf(press(s, "back", o).s, o).search.text, "coff", "back to what you searched for");
});

test("bought in the city: food into the bag, a car to the kerb, seen on the map and driven", async () => {
  const { s, play, on } = await city(), act = (id, n) => play.act({ act: "press", id, n });
  await play.act({ act: "phone", open: true, n: 1 }); await act("go|shop|item|donut", 2);
  const r = await act("buy|donut", 3); assert.ok(r.ok, r.error); assert.match(r.said, /in your pockets/); assert.equal(r.phone.n, 3); assert.equal(play.self().inventory.donut, 1);
  // Not enough: refused in words, and the page stays.
  await act("go|shop|car|economy", 4); const no = await act("do|car|economy|0", 5); assert.equal(no.ok, false); assert.ok(no.error.length > 5); assert.equal(no.phone.page, "shop");
  // (Money of the city's own making, written into the books: enough for a car.)
  { const E = s.economy, L = await E.authority.liveWorld(), p = L.world.players.get(play.self().id); L.world.ledger.mint(p.account, 9_000_000, "external_trade", { kind: "test", memo: "test", at: L.world.now, key: "test:car" }); await E.authority.commit(L.version, L.world, L.srv, null); }
  await s.refreshWallet(); on(1100);
  const bought = await act("do|car|economy|5", 6); assert.ok(bought.ok, bought.error); assert.match(bought.said, /at the kerb near you/); assert.equal(bought.phone.page, "things");
  on(1100); const mine = play.cars.street(); assert.equal(mine.length, 1); assert.ok(Math.hypot(mine[0].x - play.focus().x, mine[0].z - play.focus().z) < 60);
  assert.ok(phoneOf({ app: "maps" }, play.phoneWorld()).rows.some((q) => q.id === `to|car:${mine[0].id}`));
  assert.ok((await play.takeCar({ id: mine[0].id })).ok); assert.equal(play.cars.street().length, 0, "drawn by Unreal once you are in it"); assert.equal(play.car.vehicle, mine[0].id);
  // Left somewhere else, it stands there in the books: Maps finds it where you got out.
  play.at.x += 40; const left = { ...play.at }; assert.ok((await play.act({ act: "out" })).ok); await s.refreshWallet(); on(1100); assert.ok(Math.hypot(play.cars.read()[0].x - left.x, play.cars.read()[0].z - left.z) < 1);
  await play.act({ act: "towed", id: mine[0].id }); assert.equal(play.cars.street().length, 1, "yours is never lost: Unreal lets go of its own copy, and it is drawn with the street");
});

test("the page is told whole when it changes, then only that it is the same", async () => {
  const { play, on } = await city(); await play.act({ act: "phone", open: true, n: 1 }); const p = play.phoneTold(); assert.ok(p.rows); assert.equal(p.n, 1);
  on(1500); play.readPhone(); const q = play.phoneTold(); assert.equal(q.same, true); assert.equal(q.v, p.v); assert.ok(JSON.stringify(q).length < 120);
  assert.ok((await play.act({ act: "phone", again: true })).phone.rows, "asked for again, whole");
  assert.deepEqual(openPhone(play, { app: "legal", case: "k1" }), { ok: true, page: "legal" }); assert.equal(play.phone.page, "legal");
});

test("the way there: followed, told as the next turn, done on arriving", () => {
  let at = { x: 0, z: 0 }; const notes = [], play = { live: { streets: { nodes: [], edges: [] } }, focus: () => at, car: { active: false }, now: () => 0, notify: (t) => notes.push(t) }, g = new Guide(play);
  g.start({ id: "home", name: "Home", x: 100, z: 0, kind: "home" }); const w = g.told(); assert.equal(w.tx, 100); assert.equal(w.left, "100 m"); assert.ok(w.words && w.icon);
  at = { x: 96, z: 0 }; assert.equal(g.told(), null); assert.equal(notes.length, 1); assert.equal(g.goal, null);
});

test("a straight street is one line on the map, however many points it has", () => {
  const nodes = Array.from({ length: 9 }, (_, i) => ({ x: i * 10, z: 0 })), edge = (to) => ({ to, cls: "arterial", drive: true });
  nodes.push({ x: 80, z: 30 });
  const edges = nodes.map((_, i) => (i === 9 ? [edge(8)] : [...(i ? [edge(i - 1)] : []), edge(i === 8 ? 9 : i + 1)]));
  assert.deepEqual(streetLines({ nodes, edges }, 0, 0).map((l) => l.join()).sort(), ["0,0,80,0,1", "80,0,80,30,1"]);
});

test("the map has each street driven on once, near you alone", () => {
  const nodes = [{ x: 0, z: 0 }, { x: 80, z: 0 }, { x: 80, z: 60 }, { x: 5000, z: 0 }, { x: 5060, z: 0 }], edge = (to, cls, drive = true) => ({ to, cls, drive });
  const edges = [[edge(1, "arterial")], [edge(0, "arterial"), edge(2, "residential")], [edge(1, "residential", false)], [edge(4, "arterial")], []];
  assert.deepEqual(streetLines({ nodes, edges }, 10, 10), [[0, 0, 80, 0, 1], [80, 0, 80, 60, 0]]);
  assert.ok(MAP_REACH_M >= 200);
});

test("what there is to do: the court first, then the rent, then the work; each has its link", () => {
  const R = { fmt: (c) => `$${(c / 100).toFixed(2)}`, vitals: { stamina: { low: 25 } } }, world = { billing: { bills: new Map([["b", { status: "open", owed: 120000 }]]), owed: () => 120000 } };
  const list = todoOf({ R, world, now: 10, cases: [CASE], player: { id: "me", account: "a", lease: { bill: "b", deadline: 90_000_000 }, vitals: { health: 90, stamina: 80 } } });
  assert.deepEqual(list.map((t) => t.text), ["Court: Speeding", "Pay the rent: $1200", "Find a job"]);
  assert.deepEqual(list.map((t) => t.go), ["go|legal|case|k1", "go|money|bill|b", "go|jobs"]);
});

test("the thread that waits for an answer is first, and opened has its words under it", () => {
  const row = (id, last, data, msgs) => ({ id, name: id, tag: null, last, unread: 1, preview: "x", data, msgs });
  const tabs = { npc: [row("boss", 1, { hints: [{ id: "h1", word: "Sorry" }] }, [{ id: 3, from: "npc", text: "Where are you?" }]), row("mum", 9, {}, [])], players: [], system: [] };
  const o = { world: { inbox: () => ({ tabs, unread: { players: 0, npc: 2, system: 0 } }) }, player: { id: "me" } }, list = messagesOf(o);
  assert.deepEqual(list.rows.map((q) => [q.id, q.value]), [["thread|boss", "Answer"], ["thread|mum", "1"]]); assert.equal(list.unread, 2);
  const m = messagesOf(o, "boss");
  assert.equal(m.thread, "boss"); assert.deepEqual(m.buttons, [{ id: "text|boss|h1", word: "Sorry" }]);
  assert.equal(phoneOf({ app: "messages" }, O()).rows[0].text, "No messages yet");
});

test("in Unreal's centimetres", () => {
  const phone = { page: "map", title: "Map", rows: [], map: { reach: 260, lines: [[1, 2, 3, 4, 1]], pins: [{ x: 1, z: 2, name: "Home", kind: "home" }], route: [[1, 2]] } }, way = { name: "Home", words: "Turn left", left: "90 m", turn: "left", x: 1, z: 2, tx: 3, tz: 4 };
  const u = playInUnreal({ you: {}, boxes: [], sounds: { steady: [], once: [] }, say: [], court: null, phone, way }), p = u.phone.map;
  assert.deepEqual(p.lines, [100, 200, 300, 400, 1]); assert.equal(p.pins[0].y, 200); assert.equal(p.reach, 26000); assert.deepEqual(p.route, [100, 200]);
  assert.deepEqual([u.way.x, u.way.y, u.way.tx, u.way.ty], [100, 200, 300, 400]);
});

test("a row of house numbers is read as a range", () => {
  assert.equal(numbers("2106;2108;2110 Chestnut Street"), "2106–2110 Chestnut Street");
  assert.equal(numbers("131;133 Alhambra Street"), "131–133 Alhambra Street");
  assert.equal(numbers("Starbucks"), "Starbucks");
});

test("a summons that is over says so, and one that is open does not", () => {
  const m = { ui: { court: "k" } }, w = (c, bill) => ({ cases: new Map(c ? [["k", { bill: "b", ...c }]] : []), billing: { bills: new Map([["b", bill || {}]]) } });
  assert.equal(endOf(w({}), m), null); assert.equal(endOf(w({ closed: 5 }, { status: "paid" }), m), "Paid and settled");
  assert.equal(endOf(w({ closed: 5, verdict: { name: "Not guilty" } }), m), "Decided: not guilty"); assert.equal(endOf(w(null), m), "Settled"); assert.equal(endOf(w({}), { text: "hello" }), null);
});
