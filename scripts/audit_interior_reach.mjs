#!/usr/bin/env node
// The reach audit (docs/inferred-interiors/reach-audit.mjs) over the published stored houses, after
// the layout rules: how much of each storey can be walked from its doors, doors blocked, pieces whose
// front cannot be reached, rooms too full. A check, not a pass the page runs (it takes about a
// quarter of a second a house).
//
//   node scripts/audit_interior_reach.mjs [house.json ...]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { auditHouse, REACH } from "../docs/inferred-interiors/reach-audit.mjs";
import { applyLayoutRules } from "../docs/inferred-interiors/layout-rules.mjs";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../docs/inferred-interiors");
const files = process.argv.slice(2).length ? process.argv.slice(2) : fs.readdirSync(dir).filter((f) => /^osm-\d+\.json$/.test(f)).map((f) => path.join(dir, f));
const rows = files.map((file) => {
  const a = auditHouse(applyLayoutRules(JSON.parse(fs.readFileSync(file, "utf8"))));
  return { house: path.basename(file, ".json"), walked: +(a.share * 100).toFixed(1), blocked_doors: a.blockedDoors, no_access: a.noAccess.length, crowded: a.crowded.length };
});
console.table(rows);
const short = rows.filter((r) => r.walked < REACH.reachedShare * 100);
console.log(`${short.length} of ${rows.length} houses walk under ${REACH.reachedShare * 100}% of their floor from the doors.`);
