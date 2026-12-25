// Every tool an offered act asks for can be got (docs/177): on a shelf in the city as Unreal has it, sent by the
// phone's shop, or lent on the shift. An act whose tool nobody can come by fails here.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ACT, ACTS, BY_PHONE, howToGet, missing } from "../docs/city/work-acts.mjs";
import { loadCity } from "../server/city/http.mjs";
import { frameOf, loadDistrict } from "../server/live/district.mjs";
import { DEFAULT_GROUND, readGround } from "../server/live/ground.mjs";
import { waresOf } from "../server/live/phone.mjs";
import { LivePlay } from "../server/live/play.mjs";
import { LiveCity } from "../server/live/sim.mjs";
import { soldWhere } from "../server/live/sold-where.mjs";

//: The tiles of the Marina with rooms in Unreal's map (256 m each): x -9 to -6, z -4 to -2.
const IN_MAP = (q) => Math.floor(q.x / 256) >= -9 && Math.floor(q.x / 256) <= -6 && Math.floor(q.z / 256) >= -4 && Math.floor(q.z / 256) <= -2, WALK_M = 400, HOME = { x: -1710, z: -310 };
const { R, canon } = loadCity(), ground = readGround(DEFAULT_GROUND, frameOf(canon.projection)), live = new LiveCity({ R, district: loadDistrict({ R, canon, cachePath: join(mkdtempSync(join(tmpdir(), "kerbside-tools-")), "d.json"), area: [37.7985, -122.4470, 37.8035, -122.4334], ground }), ground, now: () => Date.UTC(2026, 11, 17, 21), transit: false });
const play = (live.play = new LivePlay({ R, live, now: () => 0, self: () => null, world: () => null, home: () => ({ x: 0, z: 0, yaw: 0 }), send: async () => ({}) })), sold = soldWhere(R, live.roster.places.values(), play.shopping), sent = new Set(waresOf(R).map((q) => q.id));
const near = (id) => (sold[id] || []).filter((q) => IN_MAP(q) && Math.hypot(q.x - HOME.x, q.z - HOME.z) < WALK_M);
export const nobodyHas = (acts) => acts.filter((a) => a.built && (a.share > 0 || !a.trades.length)).flatMap((a) => (a.needs || []).filter((any) => !any.some((id) => near(id).length || (BY_PHONE.has(id) && sent.has(id)))).map((any) => `${a.id}: ${any.join(" or ")}`));

test("the tools of what you may do on your own are for sale within a walk", () => { assert.deepEqual(nobodyHas(ACTS), []); });
test("what no shop sells is found out", () => { assert.deepEqual(nobodyHas([{ id: "x", built: true, share: 1, trades: [], needs: [["hammer"], ["broom"]] }]), ["x: broom"]); });
test("an act only a shift gives has a trade to lend its tool", () => { for (const a of ACTS) if (a.built && !(a.share > 0) && a.needs?.length) assert.ok(a.trades.length || a.id === "board", a.id); });
test("a watering can stands on a shelf on Chestnut Street, at ₡18", { skip: !ACT.water.built && "not offered yet" }, () => { assert.ok(near("watering_can").some((q) => q.id === "272647187" && q.n > 3)); assert.equal(R.fmt(R.items.watering_can.price).replace(/\.00$/, ""), "₡18"); });
test("what only the phone sells is said so, and nothing else is", () => {
  const with_ = (...items) => ({ inventory: Object.fromEntries(items.map((i) => [i, 1])) }), says = (p, a) => `needs ${missing(R, p, ACT[a])}${howToGet(p, ACT[a])}`;
  assert.equal(says(with_("hammer", "nails"), "board"), "needs lumber: order it on your phone"); assert.equal(says(with_("nails"), "board"), "needs a hammer and lumber"); assert.equal(says(with_(), "litter"), "needs a trash bag: order it on your phone"); assert.equal(says(with_("sponges"), "wash_car"), "needs a bucket"); assert.equal(howToGet(with_("hammer", "nails", "lumber"), ACT.board), "");
});
