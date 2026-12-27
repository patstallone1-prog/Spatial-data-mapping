// A step of the page reads nothing that is declared further down (tools/dev/page_order.mjs): the street corners once did,
// and an hour's build laid none of them (docs/183).
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
const TOOL = resolve(import.meta.dirname, "../tools/dev/page_order.mjs"), run = (code) => JSON.parse(execFileSync(process.execPath, ["--expose-internals", "--input-type=module", "-e", `import { pageOrder, pageSource } from ${JSON.stringify(TOOL)}; console.log(JSON.stringify(${code}))`], { encoding: "utf8" }));

test("a name read too early is found through the functions between", () => {
  const page = "function a() { return b(); }\nconst b = () => LATE + 1;\nconst x = a();\nconst LATE = 2;";
  assert.deepEqual(run(`pageOrder(${JSON.stringify(page)}, ["a"])`).map((q) => q.reads), ["LATE"]);
  assert.deepEqual(run(`pageOrder(${JSON.stringify(page.replace("const x = a();\nconst LATE = 2;", "const LATE = 2;\nconst x = a();"))}, ["a"])`), []);
});
test("the street corners and the strips to the lots read only what is there", () => {
  assert.deepEqual(run(`pageOrder(pageSource(), ["layStreetCornersSteps", "layLotStrips"])`), []);
});
