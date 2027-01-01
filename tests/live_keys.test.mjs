// The help card says every key the plugin reads (KerbsideKeys.h; play test, 29 December 2026: "the buttons help list
// gave a cheat code but missed others such as shooting a basketball").
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { KEYS, keyGroups } from "../server/live/keys.mjs";

const AT = new URL("../unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/", import.meta.url), FILES = ["Private", "Public"].flatMap((d) => readdirSync(new URL(`${d}/`, AT)).filter((f) => /\.(cpp|h)$/.test(f) && !/Tests/.test(f)).map((f) => [f, readFileSync(new URL(`${d}/${f}`, AT), "utf8")]));
//: Keys that are read and not said, each with its reason.
const UNSAID = { LeftControl: "down, while flying (a way about for the makers)", RightControl: "the same" };
//: The keys a file reads belong to what you are doing there: they are looked for under these headings.
const WHERE = { "KerbsideBike.cpp": ["On a bicycle"], "KerbsideHoops.cpp": ["Basketball"], "KerbsideTraffic.cpp": ["Driving"], "KerbsideArms.cpp": ["Fighting"], "KerbsideCrime.cpp": ["Fighting"], "KerbsideShopFloor.cpp": ["In a shop"], "KerbsideWork.cpp": ["At work"], "KerbsideKitchen.cpp": ["At work"] };
const said = (heads) => new Set(KEYS.filter((k) => !heads || heads.includes(k.when)).flatMap((k) => k.reads));
//: What is not a key: a type, or the test for one.
const readIn = (text) => new Set([...text.matchAll(/EKeys::(\w+)/g)].map((m) => m[1]).filter((k) => k !== "Invalid"));

test("the list is read whole, sorted by what you are doing, in short plain words", () => {
  const rows = (FILES.find(([f]) => f === "KerbsideKeys.h")[1].match(/^\s*\{ TEXT/gm) || []).length; assert.ok(rows > 25); assert.equal(KEYS.length, rows, "every row is on one line as the reader has it");
  const heads = KEYS.map((k) => k.when).filter((w, i, a) => w !== a[i - 1]); assert.equal(new Set(heads).size, heads.length, "a heading once"); assert.deepEqual(heads, ["On foot", "Driving", "On a bicycle", "In a shop", "At work", "Basketball", "Fighting", "Phone"]);
  for (const k of KEYS) { assert.ok(k.key.length <= 13, k.key); assert.ok(k.does.length <= 56, `${k.does.length} ${k.does}`); } assert.equal(keyGroups().length, heads.length);
});
test("every key read in the plugin is on the card, under what you are doing when it is read", () => {
  let n = 0; for (const [f, text] of FILES) for (const key of readIn(text)) { n += 1; if (UNSAID[key]) continue; assert.ok(said(WHERE[f]).has(key), `${f} reads ${key}: it is not in KerbsideKeys.h${WHERE[f] ? ` under ${WHERE[f]}` : ""}`); } assert.ok(n > 30);
});
test("nothing on the card is a key nobody reads, and no cheat is on it", () => {
  const read = new Set(FILES.flatMap(([, t]) => [...readIn(t)])); for (const k of said()) assert.ok(read.has(k), k); assert.ok(!KEYS.some((k) => /fly|cheat/i.test(`${k.key} ${k.does}`)));
});
