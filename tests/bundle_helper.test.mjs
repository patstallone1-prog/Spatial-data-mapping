// The helper that goes inside the packed Unreal game (tools/unreal/bundle_helper.mjs): which files, what is left out of
// them, how its Node's libraries are found, and that nothing private gets by.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { keptIn, placesIn } from "../server/live/packed.mjs";
import { DATA, LESSENED, ROOT, against, found, hunts, importsOf, linkedTo, loadsOf, meantBy, modulesFrom, newer, planned, treeTiles } from "../tools/unreal/bundle_helper.mjs";

test("modules are followed through every way of naming one, and a stranger's is refused", () => {
  const files = { "a/one.mjs": 'import {\n  x,\n} from "./two.mjs";\nimport "node:fs";\nexport { y } from "../b/three.mjs";\n', "a/two.mjs": 'const later = () => import("./four.mjs");\n', "b/three.mjs": "", "a/four.mjs": 'import "./one.mjs";', "bad.mjs": 'import t from "three";' };
  assert.deepEqual(modulesFrom(["a/one.mjs"], { root: "/r", read: (f) => files[f] }), ["a/four.mjs", "a/one.mjs", "a/two.mjs", "b/three.mjs"]);
  assert.throws(() => modulesFrom(["bad.mjs"], { root: "/r", read: (f) => files[f] }), /three/);
  assert.deepEqual(importsOf('// words from "somewhere"\n'), { still: [], later: [] });
});

test("everything planned is here, and nothing of a player's, of the online server's or of a cache", () => {
  const files = planned();
  for (const f of files) assert.ok(existsSync(join(ROOT, f)), f);
  for (const f of Object.keys(DATA)) assert.ok(files.includes(f), f);
  assert.ok(files.includes("server/live/packed.mjs") && files.includes("server/live/jobs.mjs"));
  assert.deepEqual(files.filter((f) => /server\/live\/(state|cache)\/|\.env|server\/city\/(http|announce)\.mjs|kerbside-account/.test(f)), []);
  assert.deepEqual(treeTiles(["manifest.json", "-12245_3780.json", "-12237_3772.json"]), ["-12245_3780.json"]);
});

test("what may not be handed on, and what is never read, is left out", () => {
  const hours = LESSENED["docs/city/opening-hours.json"]({ schema: "s", basis: "Google", counts: { tenants: 3, matched: 3, google: 1 }, places: { 1: [{ n: "A", src: "n1" }, { n: "B", src: "google:x" }], 2: [{ n: "C", src: "google:y" }] } });
  assert.deepEqual(hours.places, { 1: [{ n: "A", src: "n1" }] }); assert.deepEqual(hours.counts, { tenants: 3, matched: 1 }); assert.doesNotMatch(JSON.stringify(hours), /google/i);
  const lamps = LESSENED["docs/sf-corridor-furniture.json"]({ schema_version: 2, sources: [{ id: "mapillary_map_features" }, { id: "sfpuc_streetlights" }], inferred: { benches: [1] }, geometry_based: { street_lights: [{ id: "x", p: [1, 2] }], street_signs: [1] } });
  assert.deepEqual(lamps, { schema_version: 2, sources: [{ id: "sfpuc_streetlights" }], geometry_based: { street_lights: [{ p: [1, 2] }] } });
});

test("a Node's libraries are read off and found where their names mean", () => {
  assert.deepEqual(linkedTo("/x/node:\n\t@rpath/libnode.141.dylib (compatibility version 0.0.0, current version 0.0.0)\n\t/usr/lib/libz.1.dylib (compatibility version 1.0.0)\n"), ["@rpath/libnode.141.dylib", "/usr/lib/libz.1.dylib"]);
  const l = loadsOf("      cmd LC_BUILD_VERSION\n  cmdsize 32\n platform 1\n    minos 15.0\n      sdk 15.4\n          cmd LC_RPATH\n      cmdsize 32\n         path @loader_path/../lib (offset 12)\n");
  assert.deepEqual(l, { rpaths: ["@loader_path/../lib"], minos: "15.0" });
  assert.deepEqual(meantBy("@rpath/libnode.dylib", "/c/bin", l.rpaths, "/c/bin"), ["/c/lib/libnode.dylib"]); assert.deepEqual(meantBy("@loader_path/libb.dylib", "/c/lib", [], "/c/bin"), ["/c/lib/libb.dylib"]);
  assert.equal(["13.5", "15.0", "9.9"].reduce(newer), "15.0");
});

test("keys, names and home folders are found, and only counted", () => {
  const looks = hunts({ home: "/Users/somebody", user: "somebody" }), what = (t) => found(t, looks).filter((q) => q.never).map((q) => q.what);
  assert.deepEqual(what("a city of streets, a token for the bus"), []);
  assert.deepEqual(what("/Users/somebody/x"), ["this home folder", "this user's name", "a path of this Mac's"]);
  assert.deepEqual(what(`AKIA${"A".repeat(16)}`), ["an AWS key"]); assert.deepEqual(what(`sb_publishable_${"a".repeat(20)}`), ["a service's key"]);
  assert.ok(!JSON.stringify(found(`AKIA${"B".repeat(16)}`, looks)).includes("BBBB"));
});

test("what a session read is held against what goes in", () => {
  assert.deepEqual(against("module /r/a.mjs\nread /r/data/b.json\nread /elsewhere/c\nabsent /r/d\n", ["a.mjs", "e.json"], "/r"), { missing: ["data/b.json"], unread: ["e.json"] });
});

test("the packed game's save is the player's own, whatever this terminal had set", () => {
  assert.equal(keptIn({}, "/Users/p"), "/Users/p/Library/Application Support/Kerbside");
  const at = placesIn("/k"); assert.equal(at.KERBSIDE_LIVE_STATE, "/k/state"); assert.equal(at.KERBSIDE_LIVE_HOMES, "/k/homes"); assert.ok("KERBSIDE_LIVE_CACHE" in at && at.KERBSIDE_LIVE_CACHE === undefined);
});
