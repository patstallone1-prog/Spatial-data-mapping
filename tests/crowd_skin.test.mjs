// The crowd's skin (12-03, the owner: "too many are just this ghostly pale"). Three causes, each
// held here: the old skin photograph was taken about the young one's average (every older person
// came out paler and greyer); both averages were taken over the whole sheet, mostly its beige
// fill, not where the body takes its colour; and the light tones sat on ACES's shoulder, where
// it washes them to one flat yellow, white and East Asian at the same anchor.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { SKIN_ANCHORS, SKIN_LIGHTEST, luminance, skinTone } from "../docs/city/wardrobe.mjs";

const src = readFileSync(new URL("../docs/city/npc-figures.mjs", import.meta.url), "utf8");
const lin = (hex) => [0, 1, 2].map((i) => { const c = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });

test("each skin photograph is taken about its own average, where the body takes it", () => {
  assert.match(src, /kbOlder\.rgb \/ max\(kbOldMean, vec3\(0\.02\)\)/);
  assert.match(src, /kbYoung\.rgb \/ max\(kbMean, vec3\(0\.02\)\)/);
  assert.match(src, /meanAtUvs\(young, skinUvs\)/);
  assert.match(src, /meanAtUvs\(old, skinUvs\)/);
});

test("no skin is drawn on the tone mapper's shoulder", () => {
  assert.ok(SKIN_LIGHTEST <= 0.3);
  const cap = +src.match(/#define KB_SKIN_LIGHTEST ([\d.]+)/)[1];
  assert.ok(cap <= 0.3 && cap >= SKIN_LIGHTEST, `shader cap ${cap}`);
  for (const k of Object.keys(SKIN_ANCHORS)) for (const t of [0, 0.5, 1]) for (const w of [0, 1]) assert.ok(luminance(skinTone(k, t, w)) <= SKIN_LIGHTEST + 0.005);
});

test("the white and East Asian anchors are apart, and the undertone is a real one", () => {
  const ratio = (hex) => { const [r, g] = lin(hex); return r / g; };
  assert.ok(Math.abs(ratio(SKIN_ANCHORS.white.tone) - ratio(SKIN_ANCHORS.east_asian.tone)) > 0.08, "pinker against more olive");
  // Pink to olive: the same person's red share moves by well over a few per cent.
  const pink = lin(skinTone("white", 0.5, 1)), olive = lin(skinTone("white", 0.5, 0));
  assert.ok(pink[0] / pink[2] > (olive[0] / olive[2]) * 1.4);
  // And a light skin's lightness spreads: its darkest a good way under its lightest.
  for (const k of ["white", "east_asian"]) assert.ok(luminance(skinTone(k, 0)) < luminance(skinTone(k, 1)) * 0.72, k);
});
