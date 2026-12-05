// A shop's hours on its door (docs/city/door-hours.mjs).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";
import { PLACARD, buildHoursPlacard, hoursLines } from "../docs/city/door-hours.mjs";
import { everyDay, parseHours } from "../docs/city/opening-hours.mjs";

test("the week as a door writes it: grouped days, short clock, closed days", () => {
  const week = parseHours("Mo-Fr 09:00-18:00; Sa 10:00-16:30; Su off");
  const lines = hoursLines(week);
  assert.deepEqual(lines, ["Mon–Fri 9am–6pm", "Sat 10am–4:30pm", "Sun Closed"]);
  assert.deepEqual(hoursLines(everyDay(0, 24)), ["Open 24 hours", "7 days"]);
  assert.deepEqual(hoursLines(everyDay(7, 22)), ["Every day", "7am–10pm"]);
  assert.deepEqual(hoursLines(null), []);
});

test("the placard is a small plane at eye height on the door, drawn once for each different sign", () => {
  const ctx = new Proxy({}, { get: (t, k) => (k === "measureText" ? () => ({ width: 40 }) : () => {}), set: () => true });
  const makeCanvas = () => ({ width: 1, height: 1, getContext: () => ctx });
  const a = buildHoursPlacard(THREE, "Blue Bottle", ["Every day", "7am–6pm"], { makeCanvas });
  const b = buildHoursPlacard(THREE, "Blue Bottle", ["Every day", "7am–6pm"], { makeCanvas });
  assert.equal(a.material.map, b.material.map, "one canvas for the same sign");
  a.geometry.computeBoundingBox();
  const s = a.geometry.boundingBox.getSize(new THREE.Vector3());
  assert.ok(Math.abs(s.x - PLACARD.w) < 1e-6 && Math.abs(s.y - PLACARD.h) < 1e-6);
  assert.ok(PLACARD.up_m > 1.2 && PLACARD.up_m < 1.7, "at eye height");
  // On the door of every shop front the city draws, the designed ones too.
  const VIEW = readFileSync(new URL("../docs/city/view.mjs", import.meta.url), "utf8");
  assert.match(VIEW, /import \{ PLACARD, buildHoursPlacard, hoursLines \} from "\.\/door-hours\.mjs";/);
  assert.match(VIEW, /function doorHours\(pl, kind\)/);
  assert.ok(VIEW.indexOf("addDoorHours(g, pl, kind, name, door, anchor, offset)") > 0);
});
