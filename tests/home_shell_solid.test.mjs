// Nothing see-through in a home's one model (docs/230-homes.md): one pane in the street door made Unreal draw the whole home from its
// thinned stand-in, and the stairs came out torn.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
const source = fs.readFileSync(new URL("../docs/inferred-interiors/home-shell.mjs", import.meta.url), "utf8"), solidLook = new Function(`${source.match(/const solidLook=.*;/)[0]}return solidLook;`)();

test("glass in the walls is frosted, not clear", () => {
  const g = solidLook([0.4, 0.56, 0.56], 0.08, 0.24);
  assert.equal(g.alpha, 1);
  assert.ok(g.rough >= 0.45 && g.colour.every((v) => v > 0.6 && v <= 0.78));
  assert.deepEqual(solidLook([0.1, 0.2, 0.3], 0.5, 1), { colour: [0.1, 0.2, 0.3], rough: 0.5, alpha: 1 });
  assert.match(source, /\.\.\.solidLook\(/);
});
