// compileAsync must settle even when a material is disposed while its program compiles
// (module 00's compileAsyncSafe). three r160's own poll threw "reading 'isReady'" and never settled.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const source = fs.readFileSync(new URL("../src/smc/renderer/page/module/00-boot.js", import.meta.url), "utf8");
const block = source.match(/if \(!ATTACH && renderer\.compileAsync\) \{[\s\S]*?\n\}\n/)?.[0];

const fakeRenderer = (programs) => ({
  compileAsync: () => Promise.reject(new Error("the library's own")),
  compile: () => new Set(programs.keys()),
  properties: { get: (material) => ({ currentProgram: programs.get(material) }) },
});

const install = (renderer) => new Function("renderer", "ATTACH", block)(renderer, null);

test("the boot module replaces compileAsync", () => {
  assert.ok(block, "compileAsyncSafe block not found in module 00");
  assert.match(block, /if \(!program \|\| program\.isReady\(\)\) pending\.delete\(material\)/);
});

test("a material disposed mid-compile does not stop it settling", async () => {
  let ready = false;
  const programs = new Map([["kept", { isReady: () => ready }], ["disposed", { isReady: () => false }]]);
  const renderer = fakeRenderer(programs);
  install(renderer);
  const object = {};
  const done = renderer.compileAsync(object, {}, null);
  programs.set("disposed", undefined); // disposed: its properties have no program any more
  setTimeout(() => { ready = true; }, 30);
  assert.equal(await done, object);
});
