// The shop you are in, for Unreal (server/live/shop-room.mjs): the exported room made again behind
// its own door, stocked, and a whole visit through the sidecar's own economy.
import assert from "node:assert/strict";
import { bagCarried } from "../server/live/street-bags.mjs";
import { test } from "node:test";

import { loadCity } from "../server/city/http.mjs";
import { frameOf, readArea } from "../server/live/district.mjs";
import { LiveEconomy } from "../server/live/economy.mjs";
import { actFrom, shopInUnreal } from "../server/live/serve.mjs";
import { ShopRoom, counterBehind, modelled, effectText, into, lampsOf, outOf, roomBehind } from "../server/live/shop-room.mjs";
import { UNPAID_LINE, placeOf } from "../docs/city/clothes.mjs";
import { HOURS } from "../docs/city/opening-hours.mjs";
import { readFileSync } from "node:fs";

const { R, canon } = loadCity();
const area = JSON.parse(readFileSync(new URL("../docs/city/area-ways.json", import.meta.url), "utf8"));
const buildings = new Map(readArea(area, frameOf(canon.projection), { R }).buildings.map((b) => [String(b.id), b]));
//: Real doors of the exported map, as its door files have them, and where each room's lamps were put.
const GAP = { id: "272604449", door: { x: -1678.299, y: 7.438, z: -295.492, nx: 0.161, nz: 0.987 } };
const GNC = { id: "272647187", door: { x: -1710.449, y: 6.696, z: -310.189, nx: -0.152, nz: -0.988 } };
const placeAt = (id) => { const p = canon.places.get(id), b = buildings.get(id); return p && b ? { ...p, ring: b.ring } : null; };

function visit(shop) {
  let now = Date.UTC(2026, 11, 17, 19, 0);
  const economy = new LiveEconomy({ R, canon, state: null, now: () => now }), notes = [];
  const c = placeAt(shop.id), play = { at: { x: c.x, z: c.z }, notes, notify: (t) => notes.push(t), record: null, books: null, self: () => play.record, world: () => play.books,
    send: async (command, args) => { now += 1500; const out = await economy.command(command, args), r = out.result || {}; return { ...r, ok: Boolean(out.ok) && r.ok !== false, error: r.error || out.error }; },
    fresh: async () => { const { world, player } = await economy.read(); play.record = player; play.books = world; } };
  economy.setPosition(c.x, c.z);
  play.shopping = new ShopRoom({ R, play, place: placeAt });
  return { play, shop: play.shopping, act: async (act, more = {}) => { const r = await play.shopping.act({ act, ...more }); assert.ok(r.ok, `${act}: ${r.error}`); return r; } };
}

test("a room and its frame: in and out again is where you were", () => {
  const { F, plan } = roomBehind(R, placeAt(GAP.id), GAP.door);
  const p = into(F, ...Object.values(outOf(F, 1.5, 4)));
  assert.ok(Math.abs(p.x - 1.5) < 1e-3 && Math.abs(p.z - 4) < 1e-3);
  assert.ok(plan.fixtures.some((f) => f.role === "rail"));
});

test("in at a grocer's: the bag on your arm, a thing off the shelf, two presses at the till", async () => {
  const { play, shop, act } = visit(GNC);
  await act("shop_in", GNC);
  let s = shop.snapshot();
  assert.ok(s.bag && s.bag.unpaid === 0);
  const told = shop.told();
  assert.ok(told.goods.length > 100, `${told.goods.length} goods`);
  const k = told.goods.findIndex((g) => !placeOf(g.sku)), sku = told.goods[k].sku;
  assert.ok(told.items[sku].price.startsWith(R.currency.symbol), told.items[sku].price);
  assert.ok(told.items[sku].model);
  await act("shop_take", { good: k });
  s = shop.snapshot();
  assert.deepEqual(s.shop.gone, [k]);
  assert.equal(s.bag.unpaid, 1);
  assert.equal((await shop.act({ act: "shop_take", good: k })).ok, false, "it is gone");
  assert.equal((await shop.act({ act: "shop_confirm" })).ok, false, "not without the button");
  await act("shop_pay");
  s = shop.snapshot();
  assert.match(s.shop.checkout.pay.replace(R.currency.symbol, "#"), /^Purchase bag, #\d+\.\d\d$/);
  assert.equal(s.shop.checkout.confirm, true);
  const asked = s.shop.checkout.pay;
  await act("shop_confirm");
  s = shop.snapshot();
  assert.equal(s.shop.checkout, null);
  assert.equal(s.bag.unpaid, 0);
  assert.equal(s.receipt.lines[0].text, R.items[sku].name);
  assert.equal(`Purchase bag, ${s.receipt.total}`, asked, "the receipt is for what the button said");
  assert.equal(s.receipt.left, R.fmt(play.books.ledger.balance(play.record.account)), "and says what is left");
  assert.deepEqual((await act("shop_out")).stolen, []);
  assert.equal(shop.snapshot().shop, null);
});

test("at a clothes shop: a card, tried on, the line while it is unpaid, your own back on, and out in it is theft", async () => {
  const { play, shop, act } = visit(GAP);
  await act("shop_in", GAP);
  const goods = shop.told().goods, k = goods.findIndex((g) => placeOf(g.sku) === "top");
  assert.ok(k >= 0);
  await act("shop_take", { good: k });
  let s = shop.snapshot();
  assert.equal(s.shop.card.sku, goods[k].sku);
  assert.equal(s.bag.unpaid, 0, "looking at it takes nothing");
  await act("shop_never");
  assert.equal(shop.snapshot().shop.card, null);
  await act("shop_take", { good: k }); await act("shop_try");
  s = shop.snapshot();
  assert.deepEqual(s.worn.top, { id: goods[k].sku, paid: false });
  assert.equal(s.warn, UNPAID_LINE);
  assert.deepEqual(s.shop.gone, [k]);
  assert.equal(s.closet[0].id, "own");
  await act("wear", { id: "own" });
  assert.equal(shop.snapshot().warn, null);
  await act("shop_back", { id: goods[k].sku });
  assert.deepEqual(shop.snapshot().shop.gone, []);
  await act("shop_take", { good: k }); await act("shop_try");
  const seen = []; play.police = { crime: (...a) => seen.push(a) };
  const r = await act("shop_out");
  assert.equal(r.stolen.length, 1);
  assert.equal(seen.length, 1, "the law hears of it once");
  assert.equal(seen[0][0].crime, "theft");
  assert.equal(seen[0][2].victim.id, `shop:${GAP.id}`);
  assert.match(shop.snapshot().warn, /^You left without paying for: .+ The shop saw you\.$/, "and you are told, in a line that stays");
  assert.equal(play.record.outfit.top.paid, false);
});

test("a shop that is shut says when it opens, and lets nobody in", async () => {
  const { shop, play } = visit(GAP);
  await play.fresh();
  play.books.workShut = () => "opens 10:00";
  assert.deepEqual(shop.shut(), [], "all are open round the clock, while that is on");
  HOURS.roundTheClock = false;
  try {
    shop.near = () => [placeAt(GAP.id)];
    assert.deepEqual(shop.snapshot().shut, [{ id: GAP.id, text: "opens 10:00" }]);
    assert.equal((await shop.act({ act: "shop_in", ...GAP })).error, "Shut: opens 10:00");
  } finally { HOURS.roundTheClock = true; }
});

test("nothing of a shop's stands in a wall, and it is told in Unreal's frame", async () => {
  const { shop, act } = visit(GAP);
  await act("shop_in", GAP);
  const t = shop.told(), { F, floor, plan } = shop.now.room;
  for (const g of t.goods) {
    const p = into(F, g.x, g.z);
    assert.ok(Math.abs(p.x) <= plan.width / 2 && p.z >= 0 && p.z <= plan.depth, `${g.sku} at ${p.x.toFixed(2)}, ${p.z.toFixed(2)}`);
    assert.ok(g.y >= floor && g.y < floor + 2.6);
  }
  const u = shopInUnreal(t);
  assert.equal(u.goods.length, t.goods.length * 5);
  assert.ok(Math.abs(u.goods[1] - t.goods[0].x * 100) < 0.06 && Math.abs(u.goods[2] - t.goods[0].z * 100) < 0.06 && Math.abs(u.goods[3] - t.goods[0].y * 100) < 0.06);
  const d = actFrom({ act: "shop_in", id: "1", doorUe: { x: 100, y: 200, z: 300, nx: 0, ny: 1 } }).door;
  assert.deepEqual(d, { x: 1, y: 3, z: 2, nx: 0, nz: 1 });
});

test("a dining room is not stocked, nor a room that is not the one that was exported", () => {
  const p = placeAt(GAP.id), lamp = lampsOf(roomBehind(R, p, GAP.door).F)[0];
  assert.ok(roomBehind(R, p, { ...GAP.door, lamps: [lamp], me: outOf(roomBehind(R, p, GAP.door).F, 1, 5) }));
  assert.equal(roomBehind(R, p, { ...GAP.door, lamps: [{ x: lamp.x + 7, z: lamp.z }] }), null);
  assert.equal(roomBehind(R, p, { ...GAP.door, me: outOf(roomBehind(R, p, GAP.door).F, 30, 5) }), null, "the shop next door");
  assert.equal(roomBehind(R, { ...p, shops: ["clothing", "restaurant"] }, GAP.door), null);
});

//: (Hung side on, the thickest garment is 16 cm through.)
test("no two things stand in one place", async () => {
  for (const shop of [GAP, GNC]) {
    const v = visit(shop);
    await v.act("shop_in", shop);
    const by = v.shop.told().goods, worn = by.filter((g) => g.how !== "shelf");
    for (const a of worn) for (const b of by) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > (a.how === "hung" && b.how === "hung" ? 0.165 : 0.2) || Math.abs(a.y - b.y) > 0.35, `${a.sku} in ${b.sku}`);
  }
});

test("what a thing does, in words", () => {
  assert.equal(effectText(R.items.coffee), "+8 stamina");
  assert.equal(effectText(R.items.razor), "");
});

test("people in the street carry a bag from the shop to their door, and no further", () => {
  const seg = (kind, t0, t1, place, act) => ({ kind, t0, t1, place, act });
  const segs = [seg("stay", 0, 5, "h"), seg("go", 5, 8), seg("stay", 8, 10, "s", { kind: "errand", task: "groceries", list: new Array(9).fill("milk") }), seg("go", 10, 13), seg("stay", 13, 20, "h"),
    seg("stay", 21, 24, "s", { kind: "errand", task: "haircut" }), seg("go", 24, 26)];
  const places = new Map([["s", { id: "s", shops: ["grocery"] }], ["h", { id: "h", shops: [] }]]);
  const city = { planOf: () => ({ segs }), roster: { places } }, p = { id: "a", home: "h", role: "teacher", uniform: "#a04000" }, at = (minute, q = p) => bagCarried(R, city, q, { day: 1, minute });
  assert.equal(at(6), null, "on the way there");
  assert.equal(at(8.2), null, "just in at the door");
  assert.ok(at(11) >= 0.7 && at(11) <= 1, "on the way home");
  assert.equal(at(14), null, "home");
  assert.equal(at(25), null, "a haircut is not carried");
  assert.equal(at(11, { ...p, role: "police" }), null);
});

test("only clothes there is a real piece of are hung up, and a clothes shop has every place of them", () => {
  const has = modelled(), sold = ["clothing", "shoes"].flatMap((k) => R.stores.kinds[k].items).filter((id) => has.has(id));
  for (const place of ["top", "bottom", "dress", "feet"]) assert.ok(sold.some((id) => placeOf(id) === place), place);
  for (const id of ["plain_shirt", "plain_shorts"]) assert.ok(has.has(id) && !R.items[id], `${id} is worn and not sold`);
});

test("a dining room's till: behind its counter, facing the door, and only where the lamps say it is that room", () => {
  const door = { x: -1485.4, y: 7, z: -326.1, nx: 0.1553, nz: 0.98787 }, place = placeAt("272610346"), F = { x: -1486.21, z: -325.97 };
  const lamps = [{ x: -1485.56, z: -321.84 }, { x: -1484.27, z: -313.58 }], k = counterBehind(R, place, { ...door, lamps });
  assert.ok(k, "no counter"); const in_ = (k.x - F.x) * door.nx + (k.z - F.z) * door.nz; assert.ok(in_ > 9 && in_ < 12, `${in_} m in`);
  assert.ok(-Math.sin(k.yaw) * -door.nx + -Math.cos(k.yaw) * -door.nz > 0.99, "to the door");
  assert.equal(counterBehind(R, place, { ...door, lamps: [{ x: -1480, z: -315 }] }), null); assert.equal(counterBehind(R, place, door), null);
  assert.equal(counterBehind(R, placeAt(GAP.id), { ...GAP.door, lamps }), null, "a clothes shop has its own till");
});
