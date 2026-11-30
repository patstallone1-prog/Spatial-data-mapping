// The phone's home screen and its bar (docs/city/phone.mjs, docs/79-phone.md): taken out it is on
// its home screen with its apps' icons; an app is closed by pressing the bar at its foot and
// dragging up, back into its icon. (Checked in the page with tools/dev/kb_page.mjs; here the rules.)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { APPS, CLOSE_SWIPE, glyph } from "../docs/city/phone.mjs";

const SRC = readFileSync(new URL("../docs/city/phone.mjs", import.meta.url), "utf8");

test("taken out, the phone is on its home screen, every app an icon", () => {
  // No app left open from the last time; an app asked for (a notice, the money pill) is opened.
  assert.match(SRC, /if \(appId\) await phone\.show\(appId, opts\); else home\(true\);/);
  assert.equal(APPS.length, 6);
  for (const a of APPS) assert.match(glyph(a.id), /<svg viewBox="0 0 64 64"[^>]*><(path|g|rect|circle)/, a.id);
  // Each icon is findable (the swipe flies the app back into it) and comes up in turn.
  assert.match(SRC, /"data-app": a\.id/);
  assert.match(SRC, /\.home\.arrive \.app\{animation:kbAppIn/);
});

test("pressing the bar and dragging up closes the app into its icon; a short drag settles back", () => {
  assert.ok(CLOSE_SWIPE > 0.05 && CLOSE_SWIPE < 0.25, "a short swipe, not half the screen");
  for (const ev of ["pointerdown", "pointermove", "pointerup", "pointercancel"]) assert.match(SRC, new RegExp(`homebar\\.addEventListener\\("${ev}"`));
  assert.match(SRC, /const enough = g\.dy > H\(\) \* CLOSE_SWIPE \|\| \(fast && g\.dy > 20\);/);
  assert.match(SRC, /if \(enough && e\.type === "pointerup"\) closeApp\(g\.view, g\.under\);/);
  // On the home screen the same swipe puts the phone away; a tap still works as it did.
  assert.match(SRC, /if \(enough && e\.type === "pointerup"\) phone\.close\(\);/);
  assert.match(SRC, /homebar\.onclick = \(e\) => \{ if \(gesture\.moved\) \{ e\.preventDefault\(\); return; \} if \(ui\.appId\) closeApp\(\); else phone\.close\(\); \};/);
  assert.match(SRC, /touch-action:none/);
});
