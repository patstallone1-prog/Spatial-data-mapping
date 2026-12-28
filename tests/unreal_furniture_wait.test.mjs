// The export waits until the page says its street furniture is in: a pause while a file loads is not the end of it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("../tools/unreal/export_tiles.mjs", import.meta.url), "utf8");
const at = source.indexOf("async function settleFurniture");
const body = source.slice(at, source.indexOf("\n}\n", at) + 2);

const run = async ({ objects, inAt, groundOnly = true, limit = 200000 }) => {
  let t = 0;
  const page = { kerbsideReady: { ground: true }, __kerbsideLayerIn: () => t >= inAt };
  const settle = new Function("globalThis", "GROUND_ONLY", "console", `${body}; return settleFurniture;`)(page, groundOnly, { log() {} });
  const k = { groups: { furniture: { visible: true, traverse: (f) => { for (let i = 0; i < objects(t); i += 1) f(); } } } };
  return { got: await settle(k, { LIMIT_MS: limit, wait: async (ms) => { t += ms; } }), t };
};

test("a pause of a minute half way is waited out", async () => {
  const { got, t } = await run({ objects: (now) => (now < 5000 ? 10 : now < 65000 ? 45 : 103), inAt: 70000 });
  assert.equal(got, 103);
  assert.ok(t >= 70000);
});

test("ground without its street paint is not written", async () => {
  await assert.rejects(run({ objects: () => 45, inAt: Infinity }), /never came in/);
  assert.equal((await run({ objects: () => 45, inAt: Infinity, groundOnly: false })).got, 45);
});

test("the page tells the export which of its layers are in", () => {
  assert.match(source, /globalThis\.__kerbsideLayerIn = \(layer\) => lazyLayersSettled\.has\(layer\);/);
});
