#!/usr/bin/env node
// Photographs, walks and measurements of real corners in the real page, with the street grades off or on (docs/199).
//
//     tools/dev/street_grades/guarded.sh node tools/dev/street_grades/look.mjs --places union --out /tmp/off
//     tools/dev/street_grades/guarded.sh node tools/dev/street_grades/look.mjs --places union --out /tmp/on --grades
//
//   --places <name>   a square in places.json: where the page is built (440 m, Explore), what is looked at
//   --grades          the flag on (globalThis.__kerbsideStreetGrades = true)
//   --only a,b        only these of its pictures (by the start of their name)
//   --walks           the walks as well: a picture every few metres along each, at a walker's eye
//   --cuts            the cuts across the street, measured on what is drawn: <out>/cuts.json
//   KB_INIT=<js>      run in the page before anything else (a log to read back with --js, say)
//
// It starts one headless Chrome through tools/dev/kb_page.mjs, on a lock of its own: run it under guarded.sh, which
// ends it before the Mac runs short of memory.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url)), DEV = path.resolve(HERE, "..");
const args = process.argv.slice(2), flag = (n) => args.includes(`--${n}`), value = (n, d) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d);
const all = JSON.parse(fs.readFileSync(path.join(HERE, "places.json"), "utf8")), name = value("places", "union"), P = all[name], out = path.resolve(value("out", `/tmp/street-grades-${name}`));
if (!P) { console.error(`no such place: ${name} (${Object.keys(all).join(", ")})`); process.exit(2); }
fs.mkdirSync(out, { recursive: true });
const only = value("only", "").split(",").filter(Boolean), wanted = (n) => !only.length || only.some((o) => n.startsWith(o));
// The page builds a second square, and lets go of the one looked at, once the streets and the ground are both said to be in
// (module 29 checkDetailExpansion). From before it runs, the ground is said to be in under another name only.
const HOLD = "window.kerbsideReady = { get ground() { return false; }, set ground(v) { this.groundIn = v; } }; "
  // (And round what the view is centred on, a second after it comes near: module 01 kerbsideOpenFullRegionAt.)
  + 'Object.defineProperty(window, "kerbsideOpenFullRegionAt", { get: () => null, set: () => {} }); '
  // And it builds round the walker who has moved and is under 120 m from the square's edge (module 01 checkLightWindow): the
  // walker is stood inside the square, from the first frame, as near to what is looked at as that allows.
  + `window.__mid = [${(P.at[0] + 122.41975) * 87962.735}, ${-(P.at[1] - 37.79775) * 111320}]; window.__stand = [...window.__mid]; `
  // (Held by the position itself, from the moment there is one: moved back every few milliseconds, the page got a look in between.)
  + `{ let k; Object.defineProperty(window, "kerbside", { configurable: true, get: () => k, set: (v) => { k = v; const p = v?.avatar?.position;
      if (p) for (const [i, n] of ["x", "z"].entries()) Object.defineProperty(p, n, { configurable: true, enumerable: true, get: () => window.__stand[i], set: () => {} }); } }); }`;
const steps = ["--js", path.join(HERE, "probe.js")];
//: Places in places.json are in a corner's own frame: a along its first street, b to that street's left, metres.
const at = (f, a, b) => { const [x, z, ux, uz] = P.frames[f]; return [+(x + ux * a + uz * b).toFixed(2), +(z + uz * a - ux * b).toFixed(2)]; };
const shot = (n, a) => { steps.push("--eval", `await window.__look(${a.join(",")})`, "--shot", path.join(out, `${n}.png`)); };
for (const [n, f, a, b, h, ta, tb, th = 0, fov = 55] of P.shots || []) if (wanted(n)) shot(n, [...at(f, a, b), h, ...at(f, ta, tb), th, fov]);
if (flag("walks")) for (const [n, f, a0, b0, a1, b1, every = 6] of P.walks || []) {
  if (!wanted(n)) continue;
  const [x0, z0] = at(f, a0, b0), [x1, z1] = at(f, a1, b1);
  const L = Math.hypot(x1 - x0, z1 - z0), ux = (x1 - x0) / L, uz = (z1 - z0) / L;
  for (let s = 0, i = 0; s <= L; s += every, i += 1) { const x = x0 + ux * s, z = z0 + uz * s; shot(`${n}-${String(i).padStart(2, "0")}`, [x, z, 1.65, x + ux * 9, z + uz * 9, 0.2, 62, 900].map((v) => +(+v).toFixed(2))); }
}
if (flag("cuts")) steps.push("--eval", `(() => { const o = {}; for (const [n, ...a] of ${JSON.stringify((P.cuts || []).map(([n, f, a, b, c, d]) => [n, ...at(f, a, b), ...at(f, c, d)]))}) o[n] = window.__cut(...a); return JSON.stringify(o); })()`);
if (value("js", "")) steps.push("--js", path.resolve(value("js", "")));
steps.push("--eval", "window.__grades()", "--eval", "Math.round(performance.memory.usedJSHeapSize / 1048576)");
const child = spawn(process.execPath, [path.join(DEV, "kb_page.mjs"), "--mode", "explore", "--query", `at=${P.at.join(",")}&light=${P.light ?? 3}&quality=${value("quality", P.quality || "medium")}`, "--size", value("size", "1280x800"),
  "--settle", value("settle", "0"), "--timeout", "420", "--max", "1500", "--init", `globalThis.__kerbsideStreetGrades = ${flag("grades")}; ${HOLD}; ${process.env.KB_INIT || ""}`, "--ready", "window.kerbsideReady?.streets && window.kerbsideReady.groundIn", ...steps],
{ env: { ...process.env, KERBSIDE_HEAVY_LOCK: process.env.KERBSIDE_HEAVY_LOCK || "/tmp/kerbside-street-grades.lock" }, stdio: ["ignore", "pipe", "inherit"] });
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => child.kill(s));
let text = "";
child.stdout.on("data", (d) => { text += d; });
child.on("close", (code) => {
  let result = null;
  try { result = JSON.parse(text); } catch { console.error(text.slice(-800)); process.exit(code || 1); }
  const values = result.steps.filter((s) => s.eval && s.value !== undefined);
  const cuts = values.find((s) => s.eval.includes("__cut("));
  if (cuts) fs.writeFileSync(path.join(out, "cuts.json"), cuts.value);
  const grades = values.find((s) => s.eval === "window.__grades()")?.value ?? null;
  fs.writeFileSync(path.join(out, "grades.json"), JSON.stringify(grades, null, 1));
  console.log(JSON.stringify({ place: name, ready: result.ready, load_s: result.loadS, heap_mb: values.at(-1)?.value, pictures: result.steps.filter((s) => s.shot && !s.error).length, grades,
    js: result.steps.find((s) => s.js && !s.js.endsWith("probe.js"))?.value ?? undefined,
    errors: result.steps.filter((s) => s.error).map((s) => s.error).slice(0, 5), exceptions: result.exceptions.slice(0, 5) }, null, 1));
  process.exit(result.ready ? 0 : 3);
});
