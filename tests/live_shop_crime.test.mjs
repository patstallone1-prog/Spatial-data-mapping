// Where shopping and crime meet, as the sidecar runs them: leaving without paying is one offence, one
// report and one notice; the till is for paying or for robbing, by what is in your hand; and led out in
// cuffs, what was not paid for goes back to the shop.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { placeOf } from "../docs/city/clothes.mjs";
import { HOURS } from "../docs/city/opening-hours.mjs";
import { CityWorld } from "../docs/city/world.mjs";
import { loadCity } from "../server/city/http.mjs";
import { frameOf, loadDistrict } from "../server/live/district.mjs";
import { LivePlay } from "../server/live/play.mjs";
import { LiveCity } from "../server/live/sim.mjs";

const { R, canon } = loadCity(), T0 = Date.UTC(2026, 11, 17, 21, 0), F = frameOf(canon.projection);
const SHOP = { id: "272647187", door: { x: -1710.449, y: 6.696, z: -310.189, nx: -0.152, nz: -0.988 } };
const [LON, LAT] = F.toLonLat(SHOP.door.x, SHOP.door.z), CACHE = join(mkdtempSync(join(tmpdir(), "kerbside-shop-crime-")), "district.json");
function city() {
  const at = { ms: T0 }, w = new CityWorld(R, { now: T0 }), sent = []; w.submit("me", "join", { name: "Sam" }); const p = w.player("me");
  const live = new LiveCity({ R, district: loadDistrict({ R, canon, cachePath: CACHE, area: [LAT - 0.0016, LON - 0.0025, LAT + 0.0016, LON + 0.0025] }), now: () => at.ms, transit: false });
  const play = (live.play = new LivePlay({ R, live, now: () => at.ms, random: () => 0.4, self: () => p, world: () => w, home: () => null, send: async (c, a) => { p.x = play.at.x; p.z = play.at.z; w.now = at.ms; const r = w.submit("me", c, a?.place?.id && canon.places.has(String(a.place.id)) ? { ...a, place: { ...canon.places.get(String(a.place.id)), ...a.place } } : a); sent.push([c, r]); return r; } }));
  const to = (x, z, yaw = 0) => { Object.assign(play.at, { x, z, yaw }); Object.assign(live.player, { x, z, yaw }); };
  const step = async (n = 1) => { for (let i = 0; i < n; i += 1) { live.step(at.ms); at.ms += 100; await null; } };
  return { at, w, p, live, play, sent, to, step, count: (cmd) => sent.filter(([c]) => c === cmd).length };
}
//: In at the shop, with one thing off its shelves in the bag.
async function inside() {
  const c = city(); c.to(SHOP.door.x + SHOP.door.nx * 1.5, SHOP.door.z + SHOP.door.nz * 1.5); await c.step(2);
  const r = await c.play.act({ act: "shop_in", ...SHOP }); assert.ok(r.ok, r.error);
  const k = c.play.shopping.now.goods.findIndex((g) => !placeOf(g.sku)); assert.ok((await c.play.act({ act: "shop_take", good: k })).ok);
  return { ...c, sku: c.play.shopping.now.goods[k].sku };
}

test("out of the door without paying: one theft, one report, and one notice once the police are told", async () => {
  const c = await inside(), out = await c.play.act({ act: "shop_out" }); assert.equal(out.stolen.length, 1);
  assert.equal(c.p.offences.filter((o) => o.crime === "theft").length, 1);
  assert.match(c.play.shopping.snapshot().warn, /You left without paying for/);
  c.to(SHOP.door.x - SHOP.door.nx * 14, SHOP.door.z - SHOP.door.nz * 14);
  for (let k = 0; k < 900 && !c.play.police.chase?.on; k += 1) await c.step(1);
  assert.equal(c.play.police.chase?.on, true, "somebody rang"); assert.equal(c.count("report_crime"), 1);
  assert.equal(c.play.shopping.snapshot().warn, null, "the shop's own words are gone");
  assert.equal(c.play.notes.filter((n) => /reported to the police/.test(n.text)).length <= 1, true);
  assert.equal(c.play.crime.robbery.hot().length, 1, "what you took is stolen goods, as anything else is");
});
test("at the till: the bill with empty hands, the drawer with a weapon in them, and never both", async () => {
  const c = await inside(), b = c.play.shopping.behindTill(); assert.ok(b, "it has a till");
  const f = { x: b.x - Math.sin(b.yaw) * 1.6, z: b.z - Math.cos(b.yaw) * 1.6 }; c.to(f.x, f.z);
  assert.ok(c.play.shopping.snapshot().shop.checkout, "asked to pay"); assert.notEqual(c.play.snapshot().crime.prompt?.id, "till");
  // (In so small a piece of the city nobody works here: one of its own is given the shift.)
  const q = [...c.live.roster.people.values()].find((v) => v.age > 25 && v.age < 60 && !c.play.entries.has(v.id)); q.work = SHOP.id; c.play.crime.robbery.staffs = null; c.play.crime.robbery.clerks.clear();
  c.p.inventory.crowbar = 1; c.p.hands = "crowbar"; await c.step(1);
  assert.equal(c.play.shopping.snapshot().shop.checkout, null, "nobody asks you to pay now"); assert.equal(c.play.snapshot().crime.prompt?.id, "till");
  const clerk = c.play.crime.robbery.people()[0]; assert.ok(Math.hypot(clerk.x - b.x, clerk.z - b.z) < 0.05, "behind the till that is there");
  const r = await c.play.act({ act: "r" }); assert.ok(r.ok, r.error); assert.equal(r.emitted[0].kind, "robbery");
  c.p.hands = null; await c.step(1); assert.ok(c.play.shopping.snapshot().shop.checkout, "put away, there is the bill again");
});
test("led out in cuffs: not a second theft, and what was not paid for is back on the shelf", async () => {
  const c = await inside(), n = (c.p.offences || []).length; c.play.hold = "arrest";
  const r = await c.play.act({ act: "shop_out" }); assert.ok(r.ok, r.error); assert.equal((c.p.offences || []).length, n); assert.equal(c.p.inventory[c.sku] || 0, 0); assert.equal(c.p.trolley, null);
  const d = await inside(); d.w.loseAll(d.p, "arrested"); assert.equal(d.p.trolley, null); d.play.hold = null;
  await d.play.act({ act: "shop_out" }); assert.equal((d.p.offences || []).length, 0, "nor when they have it off you first");
});
test("shut for the night (once the hours are kept): the door says when it opens, and the bar or the glass is the way in, with nobody at the till", async () => {
  const was = HOURS.roundTheClock; HOURS.roundTheClock = false;
  try {
    const c = city(); c.w.workShut = () => "opens 10:00"; c.to(SHOP.door.x + SHOP.door.nx * 1.5, SHOP.door.z + SHOP.door.nz * 1.5); await c.step(2);
    assert.ok(c.play.shopping.snapshot().shut.some((q) => q.id === SHOP.id && q.text === "opens 10:00")); const no = await c.play.act({ act: "shop_in", ...SHOP }); assert.equal(no.ok, false); assert.match(no.error, /opens 10:00/);
    c.play.crime.glass.openedAt = (id) => id === SHOP.id; assert.ok((await c.play.act({ act: "shop_in", ...SHOP })).ok, "through its glass"); await c.play.act({ act: "shop_out" }); c.play.crime.glass.openedAt = () => false;
    c.play.crime.unlocked.add(`door:${SHOP.id}:-17104:-3102`); assert.ok((await c.play.act({ act: "shop_in", ...SHOP })).ok, "its bar won"); const k = c.play.shopping.now.goods.findIndex((g) => !placeOf(g.sku)); await c.play.act({ act: "shop_take", good: k });
    const b = c.play.shopping.behindTill(); c.to(b.x - Math.sin(b.yaw) * 1.6, b.z - Math.cos(b.yaw) * 1.6); assert.equal(c.play.shopping.snapshot().shop.checkout, null, "nobody to pay"); c.p.inventory.crowbar = 1; c.p.hands = "crowbar"; assert.notEqual(c.play.snapshot().crime.prompt?.id, "till");
  } finally { HOURS.roundTheClock = was; }
});
test("a plain bag with nothing written in it (``bag: true``, as the page's books have it) is no fault", () => {
  const c = city(); c.p.bag = true; const s = c.play.shopping.snapshot(); assert.ok(s.bag === null || s.bag.n === 0); assert.ok(c.play.snapshot());
});
