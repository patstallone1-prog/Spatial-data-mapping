// The crowd's cover in words of 12 bits (docs/98 G): one float of 24 bits was too few for the men's
// 26 parts, so the skin under the last two showed through or vanished. And the community packs'
// garments are chosen by what the wardrobe says a person wears.
import assert from "node:assert/strict";
import { test } from "node:test";
import { COVER_WORDS, COVER_WORD_BITS, coverMask, crowdLook, slotsOf } from "../docs/city/npc-figures.mjs";

test("a part's bit lands in its own word, exact however high", () => {
  const parts = Array.from({ length: 40 }, (_, i) => ({ bit: i }));
  const m = coverMask([{ index: 0 }, { index: 25 }, { index: 39 }, { index: -1 }], parts);
  assert.equal(m.length, COVER_WORDS);
  assert.deepEqual(m, [1, 0, 2, 2 ** (39 - 3 * COVER_WORD_BITS)]);
  for (const w of m) assert.ok(w < 2 ** COVER_WORD_BITS);
});

test("a part with no bit, or past the words, adds nothing", () => {
  const m = coverMask([{ index: 0 }, { index: 1 }], [{ bit: null }, { bit: COVER_WORDS * COVER_WORD_BITS }]);
  assert.deepEqual(m, [0, 0, 0, 0]);
});

const female = slotsOf([
  { id: "head", slot: "head", asset: "basemesh" },
  { id: "top__female_casualsuit01", slot: "top", asset: "female_casualsuit01" },
  { id: "top__toigo_camisole_top", slot: "top", asset: "toigo_camisole_top" },
  { id: "bottom__female_casualsuit01", slot: "bottom", asset: "female_casualsuit01" },
  { id: "bottom__cortu_jeans_shorts", slot: "bottom", asset: "cortu_jeans_shorts" },
  { id: "bottom__toigo_tiered_skirt", slot: "bottom", asset: "toigo_tiered_skirt" },
  { id: "dress__toigo_shift_dress", slot: "dress", asset: "toigo_shift_dress" },
  { id: "shoes__shoes01", slot: "shoes", asset: "shoes01" },
  { id: "shoes__toigo_flats", slot: "shoes", asset: "toigo_flats" },
  { id: "shoes__toigo_ankle_boots_female", slot: "shoes", asset: "toigo_ankle_boots_female" },
]);
const assetOf = (look, slot) => { const p = look.parts.find((q) => q.slot === slot); return p ? female[slot].find((q) => q.index === p.index)?.asset ?? null : null; };

test("a dress is worn whole: no top or bottom with it", () => {
  for (let id = 0; id < 20; id += 1) {
    const L = crowdLook(id, { garment: "tee", legs: "skirt", frock: true, top: "#aa3344" }, female, { female: true });
    assert.equal(assetOf(L, "dress"), "toigo_shift_dress");
    assert.equal(assetOf(L, "top"), null);
    assert.equal(assetOf(L, "bottom"), null);
    assert.ok(/flats|ankle_boots/.test(assetOf(L, "shoes")), "flats or ankle boots with a dress");
  }
});

test("skirts, shorts and trousers each from their own kind", () => {
  for (let id = 0; id < 20; id += 1) {
    assert.equal(assetOf(crowdLook(id, { garment: "tee", legs: "skirt" }, female, { female: true }), "bottom"), "toigo_tiered_skirt");
    assert.equal(assetOf(crowdLook(id, { garment: "tee", legs: "shorts" }, female, { female: true }), "bottom"), "cortu_jeans_shorts");
    const jeans = crowdLook(id, { garment: "tee", legs: "jeans", shoe: "sneaker" }, female, { female: true });
    assert.equal(assetOf(jeans, "bottom"), "female_casualsuit01", "never a skirt or shorts for jeans");
    assert.equal(assetOf(jeans, "shoes"), "shoes01", "no flats or boots unless asked for");
  }
});
