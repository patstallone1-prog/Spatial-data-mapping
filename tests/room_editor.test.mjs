import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createDraft, dispatch, validateDraft } from "../docs/interior-lab/model.mjs";
import { designs, keepDesign, roomEditor } from "../tools/dev/room_editor.mjs";

const ROOMS = new URL("../docs/interior-lab/rooms/", import.meta.url), read = (f) => JSON.parse(readFileSync(new URL(f, ROOMS), "utf8"));
test("every room module opens in the studio with nothing to complain of", () => {
  const rows = read("manifest.json").houses;
  assert.equal(rows.length, 36);
  for (const row of rows) { const r = validateDraft(createDraft(read(row.file))); assert.deepEqual(r.issues.map((i) => `${row.id}: ${i.message}`), []); }
});
test("a sofa takes its cushions along, moved or removed", () => {
  const draft = createDraft(read("room-living-suite.json")), on = (d) => d.house.storeys[0].objects.filter((o) => o.support.kind === "seat");
  const sofa = draft.house.storeys[0].objects.find((o) => o.role === "sofa"), before = on(draft);
  assert.ok(before.length > 0);
  const [x, y, z] = sofa.position_m, moved = dispatch(draft, { type: "move-object", level: 0, id: sofa.id, position_m: [x - 0.1, y, z] });
  on(moved).forEach((o, i) => assert.ok(Math.abs(before[i].position_m[0] - 0.1 - o.position_m[0]) < 1e-9));
  assert.throws(() => dispatch(draft, { type: "remove-object", level: 0, id: sofa.id }));
  assert.equal(on(dispatch(draft, { type: "remove-object", level: 0, id: sofa.id, withItems: true })).length, 0);
});
test("a design is kept as a file, what it was before too, and only from the studio's own page", async () => {
  const out = mkdtempSync(join(tmpdir(), "rooms-")), house = read("room-office-deep.json"), design = { schema: "kerbside.room_design/1", house, valid: true, changes: ["Moved or updated Desk"] };
  keepDesign(out, house.id, design, 1e12); keepDesign(out, house.id, design, 1e12 + 6e5);
  assert.equal(designs(out)[0].id, house.id); assert.equal(readdirSync(join(out, "history")).length, 1);
  assert.throws(() => keepDesign(out, "../x", design));
  const server = roomEditor({ out }); await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`, put = (origin) => fetch(`${base}/room-designs/${house.id}`, { method: "PUT", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(design) });
  try { assert.equal((await put("http://elsewhere.example")).status, 403); assert.equal((await put(base)).status, 200); assert.equal((await fetch(`${base}/..%2f..%2fpackage.json`)).status, 403); }
  finally { server.close(); }
});
