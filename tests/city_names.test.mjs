// Every name one city module takes from another is brought in: `standingOf` was called in view.mjs
// and never imported, so going up to anyone in the street threw at every frame (2026-12-23). Unit
// tests of either module could not see it.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

const dir = new URL("../docs/city/", import.meta.url);
const read = (f) => readFileSync(new URL(f, dir), "utf8");
//: The code alone: no comments, and no text (a template's own code is left out with it).
const bare = (s) => s.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[\s;{}(,])\/\/[^\n]*/g, "$1").replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`/g, '""');

test("no city module calls another's function without importing it", () => {
  const files = readdirSync(dir).filter((f) => f.endsWith(".mjs")), gives = new Map();
  for (const f of files) for (const [, name] of read(f).matchAll(/^export (?:async )?(?:function\*?|const|let|class) ([A-Za-z_$][\w$]*)/gm)) {
    if (!gives.has(name)) gives.set(name, new Set());
    gives.get(name).add(f);
  }
  const lost = [];
  for (const f of files) {
    const code = bare(read(f));
    for (const name of new Set([...code.matchAll(/(?<![.\w$])([A-Za-z_$][\w$]*)\(/g)].map((m) => m[1]))) {
      if (!gives.has(name) || gives.get(name).has(f)) continue;
      const n = name.replace(/\$/g, "\\$&");
      const own = new RegExp(`(?:function\\*?|const|let|var|class)\\s+${n}\\b|[{,(\\[]\\s*(?:\\w+\\s*:\\s*|\\.\\.\\.|\\w+ as )?${n}\\s*(?:[,})\\]=]|$)|\\b${n}\\s*=>|\\b${n}\\([^()]*(?:\\([^()]*\\)[^()]*)*\\)\\s*\\{`, "m");
      if (!own.test(code)) lost.push(`${f}: ${name} (from ${[...gives.get(name)].join(", ")})`);
    }
  }
  assert.deepEqual(lost, []);
});
