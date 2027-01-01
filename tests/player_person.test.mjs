// The nine looks of 1.2.0 as people of the editor: who chose one keeps it (KerbsideLooks.inl), and what Humanoit is asked for is whole.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const at = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url)), read = (p) => readFileSync(at(p), "utf8");
const book = JSON.parse(read("tools/people/player.json"));
const looks = (text) => Object.fromEntries([...text.matchAll(/\{ TEXT\("(\w+)"\), TEXT\("(.*)"\) \},/g)].map(([, n, v]) => [n, JSON.parse(v.replaceAll('\\"', '"'))]));

test("KerbsideLooks.inl is what player_looks.mjs writes", () => {
  const dir = mkdtempSync(join(tmpdir(), "looks-"));
  try {
    // (Humanoit's own faces are not in the repo: without them only the sliders of the face differ.)
    mkdirSync(join(dir, "humanoit/src/src/head"), { recursive: true }); writeFileSync(join(dir, "humanoit/src/src/head/catalog.js"), "");
    execFileSync(process.execPath, [at("tools/people/player_looks.mjs")], { env: { ...process.env, KERBSIDE_PLAYER: dir, KERBSIDE_LOOKS: join(dir, "looks.inl") } });
    const face = (s) => Object.keys(book.shapes[s]).some((id) => id.startsWith("face."));
    const known = (all) => Object.fromEntries(Object.entries(all).map(([n, p]) => [n, { ...p, shape: Object.fromEntries(Object.entries(p.shape).filter(([s]) => !face(s))) }]));
    const now = looks(read("unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Private/KerbsideLooks.inl")), made = looks(readFileSync(join(dir, "looks.inl"), "utf8"));
    assert.equal(Object.keys(now).length, 9);
    assert.deepEqual(known(now), known(made));
    const pieces = { ...book.clothes, ...book.hair };
    for (const [name, p] of Object.entries(now)) {
      assert.equal(p.v, 2); assert.equal(p.look, name); assert.equal(p.sex, name.split("_")[0]);
      for (const k of ["hair", "top", "bottom", "shoes"]) assert.ok(p[k] === undefined || pieces[p[k]], `${name}: ${p[k]}`);
      for (const [s, v] of Object.entries(p.shape)) assert.ok(book.shapes[s] && Math.abs(v) <= 1, `${name}: ${s}`);
    }
  } finally { rmSync(dir, { recursive: true }); }
});

test("each piece is asked for one way, and each slider by controls Humanoit has", () => {
  const pieces = read("tools/people/player_pieces.mjs"), shapes = read("tools/people/player_shapes.mjs"), glb = read("tools/people/player_glb.py");
  const ways = ["wears", "beard", "design"]; for (const w of ways) assert.ok(pieces.includes(`piece.${w}`), w);
  for (const [name, p] of Object.entries({ ...book.clothes, ...book.beards, ...book.brows, ...book.hair })) {
    if (p.of) { assert.ok(book.clothes[p.of]?.wears, name); continue; }
    assert.equal(ways.filter((w) => p[w]).length, 1, name);
  }
  for (const [name, by] of Object.entries(book.shapes)) { assert.ok(Object.keys(by).length, name); for (const [id, v] of Object.entries(by)) assert.ok(/^(body|face|bodyDetail|appearance)\.\w+$/.test(id) && v, `${name}: ${id}`); }
  for (const sex of ["female", "male"]) assert.ok(book.bases[sex].set["body.0"] > 150, sex);
  assert.match(shapes, /-shapes\/\$\{name\}\.\$\{end\}/); assert.match(glb, /-shapes/);      // (the one writes what the other reads)
});
