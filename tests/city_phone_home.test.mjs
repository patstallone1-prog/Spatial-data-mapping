// The phone's home screen and its bar (docs/city/phone.mjs, docs/79-phone.md): taken out it is on
// its home screen with its apps' icons; an app is closed by pressing the bar at its foot and
// dragging up, back into its icon. (Checked in the page with tools/dev/kb_page.mjs; here the rules.)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { APPS, PARTS, CLOSE_SWIPE, CLOSE_SWIPE_PX, glyph } from "../docs/city/phone.mjs";

const SRC = readFileSync(new URL("../docs/city/phone.mjs", import.meta.url), "utf8");

test("taken out, the phone is on its home screen, every app an icon", () => {
  // No app left open from the last time; an app asked for (a notice, the money pill) is opened.
  assert.match(SRC, /if \(appId\) await phone\.show\(appId, opts\); else home\(true\);/);
  assert.equal(APPS.length, 5);
  assert.ok(PARTS.every((q) => APPS.some((a) => a.id === q.of)), "a page with no icon belongs to an app that has one");
  for (const a of APPS) assert.match(glyph(a.id), /<svg viewBox="0 0 64 64"[^>]*><(path|g|rect|circle)/, a.id);
  // Each icon is findable (the swipe flies the app back into it) and comes up in turn.
  assert.match(SRC, /"data-app": a\.id/);
  assert.match(SRC, /\.home\.arrive \.app\{animation:kbAppIn/);
});

test("pressing the bar and sliding up a little closes the app into its icon, without letting go", () => {
  assert.ok(CLOSE_SWIPE > 0.02 && CLOSE_SWIPE <= 0.05, "a little way up, not a long swipe");
  assert.ok(CLOSE_SWIPE_PX >= 12 && CLOSE_SWIPE_PX <= 30);
  for (const ev of ["pointerdown", "pointermove", "pointerup", "pointercancel"]) assert.match(SRC, new RegExp(`homebar\\.addEventListener\\("${ev}"`));
  // Closed as the finger passes the little way up (pointermove), or let go past it or flicked.
  assert.match(SRC, /if \(g\.moved && g\.dy > reach\(\)\) \{ g\.id = null; homebar\.classList\.remove\("held"\); commit\(\);/);
  assert.match(SRC, /const reach = \(\) => Math\.max\(CLOSE_SWIPE_PX, H\(\) \* CLOSE_SWIPE\);/);
  assert.match(SRC, /const enough = g\.dy > reach\(\) \|\| \(fast && g\.dy > 12\);/);
  // The app into its icon; on the home screen the same slide puts the phone away.
  assert.match(SRC, /const commit = \(\) => \{ if \(g\.view\) closeApp\(g\.view, g\.under\); else \{ el\.style\.transform = ""; phone\.close\(\); \} \};/);
  // A taller bar to take hold of.
  assert.match(SRC, /\.homebar\{flex:none;height:40px;/);
  assert.match(SRC, /homebar\.onclick = \(e\) => \{ if \(gesture\.moved\) \{ e\.preventDefault\(\); return; \} if \(ui\.appId\) closeApp\(\); else phone\.close\(\); \};/);
  assert.match(SRC, /touch-action:none/);
});
