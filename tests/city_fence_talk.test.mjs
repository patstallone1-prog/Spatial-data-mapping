// Talking to a known face (docs/city/fence-talk.mjs): the words offered, a price said and shown, and the
// money in your hand on the word.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { FaceTalk } from "../docs/city/fence-talk.mjs";
import { setScript } from "../docs/city/npc-script.mjs";

setScript(JSON.parse(readFileSync(new URL("../docs/city/npc-script.json", import.meta.url))));
const watch = { kind: "goods", id: "t1", name: "a watch" }, car = { kind: "cars", id: "v1", name: "a sedan" };
const talk = (face, goods, more = {}) => new FaceTalk({ who: { id: `npc:${face}`, name: face, face, met: false }, ctx: { seed: 3 }, goods: () => goods, show: (n) => `#${n}`, ...more });
// (Politest first; a kind word and a hard one are there whatever the business.)
const words = (t) => t.options().map((o) => o.word).filter((w) => !/^(Flatter|Insult)$/.test(w));

test("nothing to sell: what do you buy, and goodbye", () => {
  const t = talk("fiona", []); assert.ok(t.begin().text); assert.deepEqual(words(t), ["Ask business", "Leave"]); assert.ok(t.pick("who").line.text); const r = t.pick("go"); assert.ok(r.ends && r.line.text); assert.deepEqual(t.options(), []);
});
test("a price, more, the last of it, a deal: each asked of the world, the pay on its word", () => {
  let paid = null; const goods = [watch], t = talk("fiona", goods, { paid: (r) => { paid = r; } }); t.begin(); assert.deepEqual(words(t), ["Sell goods", "Ask business", "Leave"]);
  const s = t.pick("sell"); assert.equal(s.favour.kind, "fence_quote"); assert.equal(s.favour.thing.id, "t1"); assert.deepEqual(t.options(), [], "nothing while it is asked");
  const q = t.decided("fence_quote", { ok: true, does: "quote", kind: "goods", id: "t1", units: 60 }); assert.match(q.text, /#60\.$/); assert.ok(q.then.id); assert.deepEqual(words(t), ["Take deal", "Ask more", "Refuse", "Leave"]);
  assert.equal(t.pick("more").favour.kind, "fence_more"); assert.match(t.decided("fence_more", { ok: true, does: "raise", kind: "goods", id: "t1", units: 80 }).text, /#80\.$/);
  t.pick("more"); assert.ok(t.decided("fence_more", { ok: true, does: "hold", kind: "goods", id: "t1", units: 80 }).text); assert.deepEqual(words(t), ["Take deal", "Refuse", "Leave"], "no further: not asked again");
  const d = t.pick("deal"); assert.equal(d.favour.kind, "fence_sell"); goods.length = 0; const p = t.decided("fence_sell", { ok: true, cash: 8000, sold: "Watch" }); assert.ok(p.beat !== undefined); assert.equal(paid, null, "not before the word"); p.deed(); assert.equal(paid.cash, 8000); assert.deepEqual(words(t), ["Ask business", "Leave"]);
});
test("pushed too far he walks off it; what was agreed by message is only to be taken", () => {
  const t = talk("mateo", [car]); t.begin("sell"); t.pick("sell"); t.decided("fence_quote", { ok: true, does: "quote_damaged", kind: "cars", id: "v1", units: 900 }); t.pick("more"); assert.ok(t.decided("fence_more", { ok: true, does: "walk" }).text); assert.equal(t.over, true); assert.deepEqual(t.options(), []);
  const a = talk("mateo", [car]); assert.deepEqual(a.begin("sell"), { open: "sell" }); a.pick("sell"); a.decided("fence_quote", { ok: true, does: "agreed", kind: "cars", id: "v1", units: 900 }); assert.deepEqual(words(a), ["Take deal", "Refuse", "Leave"]);
});
test("the wrong thing, and a refusal: said, and the talk goes on", () => {
  const t = talk("jack", [car]); t.begin(); t.pick("sell"); assert.ok(t.decided("fence_quote", { ok: true, does: "wrong_kind", other: "mateo" }).text); assert.deepEqual(words(t), ["Ask business", "Leave"], "not his kind of thing: not offered again");
  const u = talk("jack", [car]); u.begin(); u.pick("sell"); assert.equal(u.decided("fence_quote", { ok: false, error: "you have nothing here they want" }).text, "you have nothing here they want"); assert.ok(u.options().length);
});
test("a kind word and an insult are answered, and nothing comes of the business for it", () => {
  const t = talk("jack", [watch]); t.begin(); assert.equal(t.options().length, 4);
  for (const w of ["Insult", "Flatter"]) { const r = t.pick(t.all().find((q) => q.word === w).id); assert.ok(r.said.text && r.line.text && !r.ends && !r.favour); }
  assert.ok(words(t).includes("Sell goods"));
});
