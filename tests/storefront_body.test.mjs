// The body of a shop front (docs/114): composed from a plan the same way for every front, with
// what was measured or read left where it is, nothing on top of anything else, and neighbours
// told apart. Run over every published plan of the San Francisco corridor.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as S from "../docs/storefront-renderer.mjs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const collection = JSON.parse(read("docs/storefront-exteriors.json"));
const plans = Object.values(collection.buildings);
const street = S.streetIndex([collection]);
const composed = plans.map((plan) => S.composePlan(plan, street));
const fronts = composed.flatMap((plan, i) => plan.facades.map((f, k) => ({ f, plan, source: plans[i].facades[k] })));
const rect = (o) => ({ u0: o.u, u1: o.u + o.w, v0: o.v, v1: o.v + o.h });
const overlap = (a, b, eps = 0.011) => Math.min(a.u1, b.u1) - Math.max(a.u0, b.u0) > eps && Math.min(a.v1, b.v1) - Math.max(a.v0, b.v0) > eps;
const same = (a, b) => a.u === b.u && a.w === b.w && a.v === b.v && a.h === b.h && a.component_kind === b.component_kind;

test("the source and the served renderer are one file, and the manifest names it", async () => {
  assert.equal(read("src/smc/exteriors/renderer.mjs"), read("docs/storefront-renderer.mjs"));
  const { createHash } = await import("node:crypto");
  const digest = createHash("sha256").update(readFileSync(new URL("../docs/storefront-renderer.mjs", import.meta.url))).digest("hex").slice(0, 16);
  assert.equal(JSON.parse(read("docs/storefront-exteriors.manifest.json")).renderer_sha256, digest);
});

test("every front gets a body, and a plan composed twice is the same plan", () => {
  assert.ok(fronts.length > 5000);
  for (const { f } of fronts) assert.equal(f.body?.version, S.BODY_VERSION, f.id);
  assert.equal(S.composePlan(composed[0], street), composed[0], "a composed plan is returned as it is");
  for (const i of [0, 7, 100, 999, 2500]) assert.deepEqual(S.composePlan(plans[i], street), composed[i]);
  // The plan it was given is not written to.
  const before = JSON.stringify(plans[3]);
  S.composePlan(plans[3], street);
  assert.equal(JSON.stringify(plans[3]), before);
});

test("a door, a garage and every opening with a source stay exactly where the plan has them", () => {
  let kept = 0;
  for (const { f, source } of fronts) {
    for (const o of source.openings) {
      if (o.component_kind === "window" && !S.isKeptOpening(o)) continue;
      kept += 1;
      assert.ok(f.openings.some((q) => same(q, o)), `${f.id} ${o.id}`);
    }
  }
  assert.ok(kept > 6000);
});

test("a front somebody read keeps its openings, its colours and every read part", () => {
  const readFronts = fronts.filter(({ f }) => S.isReadFront(f));
  assert.ok(readFronts.length >= 200);
  let fitted = 0, cut = 0;
  for (const { f, plan, source } of readFronts) {
    assert.equal(f.body.family, "read");
    assert.deepEqual(f.openings, source.openings, f.id);
    const col = S.frontColours(f, plan, "#c0b8a8", street);
    assert.equal(col.wall, source.palette.wall); assert.equal(col.frame, source.palette.frame); assert.equal(col.tenant, source.palette.accent);
    const o = source.observed || {};
    assert.equal(f.body.extra_signs.length, (o.extra_signs || []).length);
    for (const [i, s] of (o.extra_signs || []).entries()) {
      // A read sign keeps its place along the wall and its size; one hanging past the roof is only brought
      // down -- but where that would lay it over glass or a door it is made to fit the wall above them.
      const got = f.body.extra_signs[i];
      if (got.fitted) {assert.ok(got.lowered_m > 0 && got.fitted < 1); fitted += 1;}
      else {assert.equal(got.u, s.u); assert.equal(got.w, s.w); assert.equal(got.h, s.h);}
      assert.ok(got.v + got.h <= Math.max(f.body.top, plan.height_m) + 1e-6 || got.v === 0, `${f.id} sign over the roof`);
    }
    // A read awning is kept as it is, or only cut at its own front's end.
    for (const [i, a] of (o.awnings || []).entries()) {
      const got = f.body.awnings[i];
      if (got === a) continue;
      cut += 1;
      assert.deepEqual({ ...got, u0: a.u0, u1: a.u1, cut_m: undefined }, { ...a, cut_m: undefined }, `${f.id} read awning kept`);
      assert.ok(got.u0 >= a.u0 && got.u1 <= a.u1 && (got.u0 === f.u0 || got.u1 === f.u1));
    }
    assert.ok(!f.body.awnings.some((a) => a.inferred), `${f.id}: no awning added to a read front`);
  }
  assert.ok(fitted <= 8 && cut <= 2, `${fitted} signs fitted, ${cut} awnings cut`);
});

test("nothing is on top of anything else", () => {
  let signs = 0, dropped = 0, madeOverlaps = 0;
  for (const { f, source } of fronts) {
    const b = f.body, B = f.band_height_m, ground = f.openings.filter((o) => o.v < B - 0.05).map(rect);
    // Openings: none the body made overlaps another (a pair that already overlapped in the plan is the plan's).
    const src = source.openings.map(rect);
    const wasOverlapping = (r) => src.some((a) => overlap(a, r) && src.some((c) => c !== a && overlap(a, c)));
    for (let i = 0; i < ground.length; i += 1) for (let j = i + 1; j < ground.length; j += 1) {
      if (overlap(ground[i], ground[j]) && !(wasOverlapping(ground[i]) || wasOverlapping(ground[j]))) madeOverlaps += 1;
    }
    for (const p of b.piers) {
      assert.ok(p.u0 >= f.u0 - 1e-6 && p.u1 <= f.u1 + 1e-6, `${f.id} pier inside its front`);
      for (const o of ground) assert.ok(!overlap(p, o), `${f.id} pier over an opening`);
    }
    if (b.signband) for (const [a, c] of b.signband.runs) for (const o of f.openings.map(rect)) {
      assert.ok(!overlap({ u0: a, u1: c, v0: b.signband.v0, v1: b.signband.v1 }, o), `${f.id} sign band over an opening`);
    }
    const placed = [];
    for (const s of b.signs) {
      if (s.mount === "valance") { assert.ok(b.awnings.some((a) => a.id === s.awning && a.valance_text === s.text), `${f.id} valance sign has its awning`); continue; }
      const r = rect(s);
      signs += 1;
      assert.ok(r.v1 <= Math.max(b.top, f.band_height_m) + 1e-6, `${f.id} ${s.kind} sign above its front`);
      if (s.mount === "band") {
        assert.ok(r.u0 >= b.signband.u0 - 1e-6 && r.u1 <= b.signband.u1 + 1e-6 && r.v0 >= b.signband.v0 - 1e-6 && r.v1 <= b.signband.v1 + 1e-6, `${f.id} band sign in its band`);
        for (const o of ground) assert.ok(!overlap(r, o), `${f.id} band sign over an opening`);
      }
      if (s.mount === "glass") assert.ok(ground.some((o) => r.u0 >= o.u0 - 1e-6 && r.u1 <= o.u1 + 1e-6 && r.v0 >= o.v0 && r.v1 <= o.v1), `${f.id} glass lettering on a pane`);
      if (s.mount === "wall") for (const o of ground) assert.ok(!overlap(r, o), `${f.id} wall sign over an opening`);
      if (s.mount !== "blade" && s.mount !== "canopy") { for (const q of placed) assert.ok(!overlap(r, q), `${f.id} two signs in one place`); placed.push(r); }
    }
    dropped += b.dropped.length;
    for (const a of b.awnings.filter((q) => q.inferred)) {
      assert.ok(a.u0 >= f.u0 - 1e-6 && a.u1 <= f.u1 + 1e-6 && a.u1 - a.u0 > 0.8, `${f.id} awning inside its front`);
      assert.ok(a.v - a.drop_m - (a.kind === "flat_canopy" ? 0.12 : a.valance_h) >= S.FRONT.clear_m - 0.011, `${f.id} awning leaves headroom`);
    }
  }
  assert.equal(madeOverlaps, 0);
  assert.ok(signs > 4500 && dropped <= signs * 0.002, `${dropped} of ${signs} signs found no place`);
});

test("a front nobody read stands on shared lines: one sill, one head, a cornice at the top", () => {
  let checked = 0;
  for (const { f, plan, source } of fronts) {
    const b = f.body;
    if (b.family === "read") continue;
    assert.ok(b.cornice.v1 === b.top && b.top >= f.band_height_m && b.top <= Math.max(plan.height_m, f.band_height_m) + 1e-6, f.id);
    assert.ok(b.head <= f.band_height_m && b.head >= 2.2, `${f.id} head ${b.head}`);
    const moved = f.openings.filter((o) => o.component_kind === "window" && !S.isKeptOpening(o) && o.role !== "transom" && o.v < f.band_height_m - 0.05
      && !source.openings.some((q) => same(q, o)));
    for (const o of moved) {
      assert.equal(o.v, b.sill, `${f.id} window on the sill line`);
      assert.ok(Math.abs(o.v + o.h - b.head) < 2e-3, `${f.id} window to the head line`);
      assert.ok(o.u >= b.inner[0] - 1e-6 && o.u + o.w <= b.inner[1] + 1e-6, `${f.id} window between its piers`);
      checked += 1;
    }
  }
  assert.ok(checked > 15000);
});

test("fronts side by side are told apart, whatever order the plans are read in", () => {
  let pairs = 0;
  for (const { f } of fronts) for (const n of street.neighbours(f)) {
    if (S.isReadFront(f) || S.isReadFront(n)) continue;
    pairs += 1;
    assert.notEqual(S.frontColourFamily(f, street), S.frontColourFamily(n, street), `${f.id} beside ${n.id}`);
  }
  assert.ok(pairs > 4000);
  const reversed = S.streetIndex([{ buildings: Object.fromEntries(Object.entries(collection.buildings).reverse()) }]);
  for (const { f } of fronts.filter((_, i) => i % 7 === 0)) {
    assert.equal(S.frontColourFamily(f, reversed), S.frontColourFamily(f, street), f.id);
    assert.deepEqual(reversed.neighbours(f).map((n) => n.id).sort(), street.neighbours(f).map((n) => n.id).sort());
  }
  // Fronts in one building share its fit-out and its sill: a building is one building.
  for (const plan of composed) {
    const unread = plan.facades.filter((f) => f.body.family !== "read" && f.body.family !== "punched" && f.material === "stucco");
    assert.ok(new Set(unread.map((f) => f.body.family)).size <= 1, plan.id);
  }
});

test("a body's colours: the building's own on its piers, the tenant's inside them, ink that reads", () => {
  const { f, plan } = fronts.find((r) => r.f.body.family === "framed" && r.f.body.piers.length === 2);
  const a = S.frontColours(f, plan, "#d8cdb8", street), b = S.frontColours(f, plan, "#3a3f45", street);
  assert.equal(a.building, "#d8cdb8"); assert.equal(b.building, "#3a3f45");
  assert.equal(a.wall, a.tenant); assert.notEqual(a.trim, a.building);
  assert.equal(S.colourFamily(a.tenant), S.frontColourFamily(f, street));
  assert.equal(S.inkOn("#1f2021"), "#f6f1e7"); assert.equal(S.inkOn("#ece7dc"), "#1f1d1a"); assert.equal(S.inkOn("#ece7dc", "#7f3029"), "#7f3029");
  for (const hex of Object.values(S.FRONT_COLOURS).flat()) assert.match(hex, /^#[0-9a-f]{6}$/);
  for (const [family, pair] of Object.entries(S.FRONT_COLOURS)) for (const hex of pair) assert.equal(S.colourFamily(hex), family, hex);
});

test("the page composes a plan where it binds it and gives the body the building's colour", () => {
  const boot = read("src/smc/renderer/page/module/00-boot.js"), roof = read("src/smc/renderer/page/module/12-what-a-roof-is-made.js");
  assert.match(boot, /renderer\.setCollections\?\.\(collections\)/);
  assert.match(boot, /plan=STORE_EXTERIOR_RUNTIME\.renderer\.compose\(plan\);\s*storeExteriorBound\.set\(feature,plan\)/);
  assert.match(roof, /renderer\.mount\(exteriorGroup,exteriorPlan,exteriorOrigin,\{wallColour:/);
  const renderer = read("docs/storefront-renderer.mjs");
  assert.match(renderer, /const plan = compose\(source\)/);
  assert.match(read("docs/storefront-sheet.html"), /storefront-renderer\.mjs/);
});

test("a shop building with no plan gets one by rule, and the same body", () => {
  const square = [[0, 0], [12, 0], [12, 9], [0, 9], [0, 0]];
  for (const ring of [square, square.slice().reverse()]) {
    // The south wall (y = 0), whichever way round the outline is wound: it faces south.
    const edge = ring.findIndex((p, i) => ring[i + 1] && p[1] === 0 && ring[i + 1][1] === 0);
    const plan = S.fallbackPlan({ id: "77", ring, canonical_points: ring, origin_lon_lat: [-122.43, 37.8], height_m: 8, edge,
      tenants: [{ name: "Lucca Delicatessen", category: "deli" }, { name: null, category: "cafe" }, { name: "Books Inc", category: "books" }] });
    assert.deepEqual(plan.facades[0].normal.map((v) => Math.round(v)), [0, -1]);
    assert.equal(plan.fallback, true); assert.equal(plan.validation.passed, true);
    // A bay a named business, and never a name that was not given.
    assert.deepEqual(plan.facades.map((f) => f.name), ["Lucca Delicatessen", "Books Inc"]);
    assert.deepEqual(plan.facades.map((f) => f.category), ["grocery", "books"]);
    for (const f of plan.facades) for (const s of f.signs) assert.equal(s.text, f.name);
    const made = S.composePlan(plan, null);
    for (const f of made.facades) {
      assert.ok(["framed", "glazed", "punched"].includes(f.body.family));
      const rects = f.openings.map(rect);
      for (let i = 0; i < rects.length; i += 1) for (let j = i + 1; j < rects.length; j += 1) assert.ok(!overlap(rects[i], rects[j]), f.id);
      for (const o of f.openings) assert.ok(o.u >= f.u0 - 1e-6 && o.u + o.w <= f.u1 + 1e-6 && o.v + o.h <= f.band_height_m + 1e-6, f.id);
      assert.equal(f.openings.filter((o) => o.component_kind === "door").length, 1);
    }
    assert.deepEqual(S.composePlan(S.fallbackPlan({ id: "77", ring, canonical_points: ring, origin_lon_lat: [-122.43, 37.8], height_m: 8, edge,
      tenants: [{ name: "Lucca Delicatessen", category: "deli" }, { name: null, category: "cafe" }, { name: "Books Inc", category: "books" }] }), null), made);
  }
  const unnamed = S.fallbackPlan({ id: "78", ring: square, canonical_points: square, origin_lon_lat: [-122.43, 37.8], height_m: 4.2, edge: 0, archetype: "restaurant" });
  assert.ok(unnamed.facades.every((f) => f.signs.length === 0 && f.category === "restaurant" && f.band_height_m === 4.2));
  assert.equal(S.fallbackPlan({ id: "79", ring: square, canonical_points: square, origin_lon_lat: [-122.43, 37.8], height_m: 2, edge: 0 }), null);
  // Its fronts can ask who is beside them without changing any other building's answer.
  const index = S.streetIndex([collection]), probe = fronts.find((r) => !S.isReadFront(r.f) && street.neighbours(r.f).length === 2).f;
  const before = index.neighbours(probe).map((n) => n.id);
  index.place(unnamed);
  assert.deepEqual(index.neighbours(probe).map((n) => n.id), before);
  assert.match(read("src/smc/renderer/page/module/00-boot.js"), /if \(!plan && \(plan=storeFallbackPlan\(feature\)\)\) \{ storeFallbackCount\+=1;/);
});

test("a sign says a real name, as long as the name needs, on the building", () => {
  for (const name of ["1598 Bay Street", "2300 California Street", "7th Avenue", "2080 Chestnut Street, San Francisco, CA, 94123", "Storefront", "Vacant shop", "Shop (left neighbour)", "unknown (neighbour)", ""])
    assert.equal(S.isRealName(name), false, name);
  for (const name of ["Peet's Coffee", "7-Eleven", "24 Hour Fitness", "76", "Five Guys", "The Shop at Union", "Bay Street Bagels", "1 Hour Photo"]) assert.equal(S.isRealName(name), true, name);
  // One line as long as the name needs; two where one will not hold it and they come out larger.
  const short = S.fitName("Isa", 6, 0.6, 0.5), long = S.fitName("Diamond Pain Relief & Wellness Center", 4, 0.7, 0.5);
  assert.equal(short.lines, null); assert.ok(short.w < 1.2 && short.h === 0.5);
  assert.equal(long.lines.length, 2); assert.equal(long.lines.join(" "), "Diamond Pain Relief & Wellness Center");
  assert.ok(long.w <= 4 + 1e-9 && long.h <= 0.7 + 1e-9);
  let twoLine = 0, unnamed = 0;
  for (const { f, plan } of fronts) {
    const L = Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]);
    for (const s of f.body.signs) {
      assert.ok(s.asset || S.isRealName(s.text), `${f.id} "${s.text}"`);
      if (s.lines) { twoLine += 1; assert.equal(s.lines.join(" "), s.text.trim().split(/\s+/).join(" ")); }
      if (s.mount !== "valance") {
        assert.ok(s.u >= f.u0 - 1e-6 && s.u + s.w <= f.u1 + 1e-6, `${f.id} sign past its front`);
        assert.ok(s.v >= 0 && s.v + s.h <= Math.max(f.body.top, plan.height_m) + 1e-6, `${f.id} sign past the roof`);
      }
    }
    for (const s of f.body.extra_signs) if (s.kind !== "blade" && s.w <= L) assert.ok(s.u >= -1e-6 && s.u + s.w <= L + 1e-6, `${f.id} read board off its wall`);
    unnamed += f.body.unnamed.length;
  }
  assert.ok(twoLine > 100, `${twoLine} names on two lines`);
  assert.ok(unnamed > 0 && unnamed < 80);
});

test("every store has a door, and every door a handle; a low shop building is one storey", () => {
  for (const plan of composed) {
    const doors = new Map();
    for (const f of plan.facades) doors.set(f.tenant_id, (doors.get(f.tenant_id) || 0) + f.openings.filter((o) => o.component_kind === "door" && o.v < f.band_height_m).length);
    for (const [tenant, n] of doors) assert.ok(n >= 1, `${plan.id} tenant ${tenant} has no door`);
  }
  const renderer = read("docs/storefront-renderer.mjs");
  assert.match(renderer, /box\(X, x, o\.v \+ 1\.05, 0\.17, 0\.034, 0\.56, 0\.034, pullC\)/);
  const shell = read("src/smc/renderer/page/module/25-one-physical-visual-shell-shared.js");
  const a = shell.indexOf("function singleStoreyShop("), b = shell.indexOf("function regularHomeWindows(");
  // Buildings are built by modules that run before module 25: the rule must not lean on a
  // constant declared at module 25's top level (it stopped the whole world at "Building the streets").
  const fn = shell.slice(a, shell.indexOf("\n}\n", a));
  for (const name of fn.match(/\b[A-Z][A-Z0-9_]{3,}\b/g) || []) assert.ok(fn.includes(`const ${name} =`), `${name} is declared outside singleStoreyShop`);
  const make = new Function("hasStorefront", "frontageFitFor", `const HOME_STOREY_MAX_M = 7.0;\n${shell.slice(a, b)}\nreturn { singleStoreyShop, homeStoreyCount };`);
  const shops = (w) => Boolean(w.shops?.length);
  const { singleStoreyShop, homeStoreyCount } = make(shops, (w) => w.fit || null);
  const peets = { way: { shops: [{ n: "Peet's Coffee" }], tags: { building: "yes" } } };
  assert.equal(homeStoreyCount(peets, 6.2), 1);                       // was 2: a flat drawn over a one-storey cafe
  assert.equal(homeStoreyCount(peets, 7.4), 2);                       // tall enough for a floor above
  assert.equal(homeStoreyCount({ way: { tags: {} } }, 6.2), 2);       // a house is as it was
  assert.equal(homeStoreyCount({ way: { shops: [{ n: "x" }], tags: { "building:levels": "2" } } }, 6.4), 2);   // the map says two
  assert.equal(singleStoreyShop({ shops: [{ n: "x" }], fit: { storey_constraint: { storeys: 2 } } }, 6.4), false); // a photograph says two
  assert.equal(singleStoreyShop({ shops: [{ n: "x" }], inferredShop: true }, 6), false);
  assert.match(shell, /: oneStoreyShop \? \[\] : designedHomeWindows\(/);
  // Nor is a row of windows a storey laid out on it (module 25b): there is no storey above its front.
  assert.match(read("src/smc/renderer/page/module/12-what-a-roof-is-made.js"), /noteWindowWalls\(windowWalls, geom, taken, oneStoreyShop \|\| wallIsSkin\(material\)\)/);
});

test("a room stands behind the glass before the real one, and real rooms come sooner", () => {
  class Recorder { constructor() { this.n = 0; this.out = -Infinity; } face() {} quad(m, a, b, c, d) { this.n += 1; for (const p of [a, b, c, d]) this.out = Math.max(this.out, p[2]); } box() { this.n += 6; } }
  const { f, plan } = fronts.find((r) => r.f.category === "restaurant" && r.f.u1 - r.f.u0 > 5 && r.f.role === "public");
  const rec = new Recorder(), depth = S.drawBackdrop(f, plan, rec, null, S.frontColours(f, plan, "#d8cdb8", street));
  assert.ok(depth >= 1.4 && depth <= 6 && rec.n > 20, `depth ${depth}, ${rec.n} faces`);
  assert.ok(rec.out < 0, "all of it is behind the wall");
  const renderer = read("docs/storefront-renderer.mjs"), view = read("docs/city/view.mjs");
  assert.match(renderer, /backdrop\.name = "store-backdrop"/);
  assert.match(view, /const SHOP_PREVIEW = \{ near_m: 46, keep_m: 62, most: 9, every_ms: 160 \};\s+const SHOP_PREVIEW_AHEAD_M = 16;/);
  assert.match(view, /ctx\.shopBackdrop\?\.\(id, false\)/);
  assert.match(read("src/smc/renderer/page/module/30-the-living-city.js"), /shopBackdrop: \(id, on\) => \{ const g = cityShopGuest\(id\); if \(g\) g\.api\.cityShop\.backdrop\?\.\(id, on\); else kbShopBackdrop\(id, on\); \}/);
});

// The store check of 24 December 2026 (docs/175): six fronts whose signs were cut, covered or run over.
const onFront = (building, k) => S.composePlan(collection.buildings[building], street).facades[k];
const across = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0);

test('trim is cut round a sign where it ends up, not where it was read', () => {
  for (const { f } of fronts) for (const s of f.body.extra_signs) {
    if (s.kind === 'blade' || s.kind === 'window_vinyl' || across(f.body.cornice.v0, f.body.cornice.v1, s.v, s.v + s.h) <= 0.02) continue;
    for (const [a, b] of f.body.cornice.runs) assert.ok(across(a, b, s.u, s.u + s.w) <= 0.02, `${f.id} ${f.name}`);
  }
});

test('letters and the rail they stand on come down together', () => {
  const [rail, letters] = onFront('272632313', 0).body.extra_signs;
  assert.equal(rail.lowered_m, letters.lowered_m);
  assert.ok(letters.v >= rail.v + rail.h - 0.001);
});

test('a sign brought down under the roof is made to fit the wall over the doors', () => {
  const f = onFront('263347510', 1), s = f.body.extra_signs.find(q => q.lowered_m);
  for (const o of f.openings) assert.ok(across(o.u, o.u + o.w, s.u, s.u + s.w) <= 0 || across(o.v, o.v + o.h, s.v, s.v + s.h) <= 0);
  assert.ok(Math.abs(s.w / s.h - 3.199 / 1.5) < 0.01, 'its shape is kept');
});

test("an awning stops at its own front where the next front has its sign", () => {
  const f = onFront('272647155', 1), a = f.body.awnings[0];
  assert.equal(a.u0, f.u0);
});

test('a name is not laid over the next storey\'s windows when there is a band for it', () => {
  for (const k of [0, 1]) assert.equal(onFront('263347523', k).body.signs[0].mount, 'band');
});

test('no letter runs off its board', () => {
  assert.equal(S.insideBoard(60, 90, 100), 52);
  assert.equal(S.insideBoard(50, 40, 100), 50);
  assert.ok(S.insideBoard(60, 74, 100) + 37 <= 97.001);
  assert.equal(S.insideBoard(0, 30, 100, 'left'), 3);
});
