// The helper that goes inside the packed Unreal game (tools/unreal/bundle_helper.mjs): which files, what is left out of
// them, how its Node's libraries are found, and that nothing private gets by.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { keptIn, placesIn } from "../server/live/packed.mjs";
import { DATA, LESSENED, ROOT, against, found, hunts, importsOf, linkedTo, loadsOf, meantBy, modulesFrom, newer, planned, treeTiles, voiceIndex } from "../tools/unreal/bundle_helper.mjs";
import { cafOf, packed, packetsOf, samplesIn } from "../tools/unreal/voice_caf.mjs";
import { soundOf } from "../server/live/voices.mjs";

test("modules are followed through every way of naming one, and a stranger's is refused", () => {
  const files = { "a/one.mjs": 'import {\n  x,\n} from "./two.mjs";\nimport "node:fs";\nexport { y } from "../b/three.mjs";\n', "a/two.mjs": 'const later = () => import("./four.mjs");\n', "b/three.mjs": "", "a/four.mjs": 'import "./one.mjs";', "bad.mjs": 'import t from "three";' };
  assert.deepEqual(modulesFrom(["a/one.mjs"], { root: "/r", read: (f) => files[f] }), ["a/four.mjs", "a/one.mjs", "a/two.mjs", "b/three.mjs"]);
  assert.throws(() => modulesFrom(["bad.mjs"], { root: "/r", read: (f) => files[f] }), /three/);
  assert.deepEqual(importsOf('// words from "somewhere"\n'), { still: [], later: [] });
  assert.deepEqual(importsOf('import { a } from "./a.mjs";import { b } from "./b.mjs"; import "./c.mjs";\n').still, ["./a.mjs", "./b.mjs", "./c.mjs"]);
});

test("everything planned is here, and nothing of a player's, of the online server's or of a cache", () => {
  const files = planned();
  for (const f of files) assert.ok(existsSync(join(ROOT, f)), f);
  for (const f of Object.keys(DATA)) assert.ok(files.includes(f), f);
  assert.ok(files.includes("server/live/packed.mjs") && files.includes("server/live/jobs.mjs"));
  for (const f of ["corner-map", "landmarks", "way-words"]) assert.ok(files.includes(`server/live/${f}.mjs`), `the map in the corner needs ${f}`);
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
  const at = placesIn("/k"); assert.equal(at.KERBSIDE_LIVE_STATE, "/k/state"); assert.equal(at.KERBSIDE_LIVE_HOMES, "/k/homes"); assert.match(at.KERBSIDE_VOICES, /server\/live\/cache\/voices$/, "its own voices, never this Mac's"); assert.ok("KERBSIDE_LIVE_CACHE" in at && at.KERBSIDE_LIVE_CACHE === undefined);
});

test("a pack's Opus goes from one box to the other as it is, with where its sound begins and ends", () => {
  // Two pages: a head, a comment, then three packets of 20 ms, one of them longer than a page's piece.
  const page = (at, parts) => { const sizes = parts.flatMap((p) => [...Array(Math.floor(p.length / 255)).fill(255), p.length % 255]), h = Buffer.alloc(27); h.write("OggS"); h.writeBigInt64LE(BigInt(at), 6); h[26] = sizes.length; return Buffer.concat([h, Buffer.from(sizes), ...parts]); };
  const head = Buffer.alloc(19); head.write("OpusHead"); head[8] = 1; head[9] = 1; head.writeUInt16LE(312, 10);
  const sound = [40, 300, 255].map((n, i) => Buffer.concat([Buffer.from([0x08]), Buffer.alloc(n - 1, i + 1)]));
  assert.equal(samplesIn(sound[0]), 960); assert.equal(samplesIn(Buffer.from([0xfc])), 960); assert.deepEqual(packed(300), [0x82, 0x2c]);
  const q = packetsOf(Buffer.concat([page(0, [head]), page(0, [Buffer.from("OpusTags")]), page(2700, sound)])); assert.deepEqual(q.packets.map((p) => p.length), [40, 300, 255]); assert.equal(q.priming, 312); assert.equal(q.frames, 2388);
  const caf = cafOf(q), at = (name) => caf.indexOf(name) + 12; assert.equal(caf.toString("latin1", 0, 4), "caff"); assert.equal(caf.readDoubleBE(at("desc")), 48_000);
  assert.deepEqual([caf.readBigInt64BE(at("pakt")), caf.readBigInt64BE(at("pakt") + 8), caf.readInt32BE(at("pakt") + 16), caf.readInt32BE(at("pakt") + 20)], [3n, 2388n, 312, 180]);
  assert.ok(caf.subarray(at("data") + 4).equals(Buffer.concat(sound)), "not coded again");
});

test("the sound is read past its file's header; the index has where lines are, not how voices were made", () => {
  const chunk = (name, b) => { const h = Buffer.alloc(8); h.write(name); h.writeUInt32LE(b.length, 4); return Buffer.concat([h, b, Buffer.alloc(b.length & 1)]); };
  assert.deepEqual([...soundOf(Buffer.concat([Buffer.from("RIFF0000WAVE"), chunk("fmt ", Buffer.alloc(17)), chunk("data", Buffer.from([1, 2, 3]))]))], [1, 2, 3]);
  const one = { name: "a", voice: "v", ids: ["x"], at: [0, 1], moments: "calm" }, i = voiceIndex({ version: 2, own: true, jaw_fps: 25, voices: { v: { prompt: "p" } }, packs: [{ ...one, script: "s" }, { name: "b" }] }, (n) => n === "a");
  assert.deepEqual(i, { version: 2, own: true, jaw_fps: 25, voices: {}, packs: [one] });
});

test("a new player's city begins at mid-morning, once, and an older save keeps its hour", async () => {
  const { beganAt, FIRST_MORNING } = await import("../server/live/packed.mjs");
  const { makeClock } = await import("../docs/city/clock.mjs");
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os"); const { join } = await import("node:path");
  const spec = JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url), "utf8")).clock;
  const kept = mkdtempSync(join(tmpdir(), "kerbside-morning-"));
  try {
    for (const now of [Date.parse("2026-12-30T18:40:00Z"), Date.parse("2027-07-04T03:11:00Z")]) {
      rmSync(join(kept, "state"), { recursive: true, force: true });
      const epoch = beganAt(kept, spec, now), clock = makeClock({ ...spec, epoch });
      assert.ok(Math.abs(clock.phase(now) - FIRST_MORNING) < 1e-6);
      const hour = Number(new Date(clock.game(now)).toLocaleString("en-US", { timeZone: spec.zone, hour: "numeric", hour12: false }));
      assert.ok(hour >= 8 && hour <= 10, `it is ${hour}`);
      assert.equal(beganAt(kept, spec, now + 5e6), epoch);
    }
    rmSync(join(kept, "state"), { recursive: true }); mkdirSync(join(kept, "state")); writeFileSync(join(kept, "state", "world.json"), "{}");
    assert.equal(beganAt(kept, spec), null);
  } finally { rmSync(kept, { recursive: true, force: true }); }
});

test("the sky is told how much later the packed game's days began", async () => {
  const { clockOf } = await import("../docs/city/clock.mjs");
  const { LiveCity } = await import("../server/live/sim.mjs");
  const { readFileSync } = await import("node:fs");
  const clock = JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url), "utf8")).clock;
  const later = { clock: { ...clock, epoch: new Date(Date.parse(clock.epoch) + 1e6).toISOString(), shift_s: 1000 } }, now = Date.parse("2026-12-30T20:00:00Z");
  const at = (R, ms) => LiveCity.prototype.clockAt.call({ R, CLOCK: clockOf(R) }, ms, { gameMs: clockOf(R).game(ms), label: "", gameMinute: 0, day: 0, weekday: 0 });
  assert.equal(at({ clock }, now).shift_s, 0); assert.equal(at(later, now).shift_s, 1000);
  assert.equal(at(later, now + 1e6).game_ms, at({ clock }, now).game_ms);
});
