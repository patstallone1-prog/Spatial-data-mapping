// Where the drawn houses' windows, floors, doors and garages really are, asked of the page itself: node tools/interiors/home_windows.mjs --out FILE
// (scripts/export_interior_envelopes.mjs reckons them from the survey's ground; the page levels the fronts of the streets first, and a
// house's floor, and the height of its windows over it, came out up to a meter and a half apart from the house that is drawn.)
import fs from "node:fs";
import path from "node:path";
import { openPage, ROOT } from "./page_run.mjs";

const at = process.argv.indexOf("--out"), out = at > 0 ? process.argv[at + 1] : null;
if (!out) { console.error("home_windows.mjs --out FILE"); process.exit(2); }
const ASK = `
globalThis.__homeWindows = () => { const rows = {}; for (const e of footprintById.values()) { const id = String(e.way.osm_id), drawn = HOME_RENDER.get(id), way = e.way; if (way.kind !== "building" || !way.points?.length) continue;
  // (As module 12 draws it: up from its lowest corner, and taller by how far the ground it was measured over lies above that.)
  const base = groundBaseFor(way.points), low = Math.max(3, way.height_m || 10.5), rise = groundRiseFor(way.points, base), home = drawn || { base, height: low + (rise > 0.05 ? rise : 0), seed: Math.round(way.points[0][0] * 1e5 + way.points[0][1] * 1e5 * 7919) };
  let layout = null; try { layout = homeWindowLayout(e, home); } catch (x) { rows[id] = { failed: String(x) }; continue; } if (!layout?.edges) continue;
  const floor = entryFloorY(e), top = home.base + home.height;
  rows[id] = { drawn: Boolean(drawn), reckoned: base + low + (rise > 0.05 ? rise : 0), base: home.base, top, floor, storeys: homeStoreyCount(e, top - floor), edges: layout.edges.map((w) => ({ edge: w.edge, a: w.a, b: w.b, windows: w.windows.map((o) => ({ u: o.u, v: o.v, w: o.w, h: o.h, kind: o.kind, grade: o.grade })) })),
    doors: (e.doors || []).map((d) => [d.cx, d.cz]), garages: (e.way.garages || []).map((g) => ({ a: g.a, b: g.b, t: g.t, w: g.w, h: g.h, id: g.id })) }; } return rows; };
globalThis.__homeWindowsReady = () => { const a = [INTERIORS_SETTLED, HOME_OPENINGS_SETTLED, TERRAIN?.surveyed && HOUSE_FRONTS.size > 0]; return a.every(Boolean) ? true : "interiors " + a[0] + ", openings " + a[1] + ", fronts " + HOUSE_FRONTS.size; };
`;
const html = fs.readFileSync(path.join(ROOT, "docs/app-model.html"), "utf8"), start = html.indexOf('<script type="module">'), end = html.indexOf("</script>", start), copy = path.join(ROOT, "docs/home-windows-ask.html");
fs.writeFileSync(copy, html.slice(0, end) + "\n" + ASK + html.slice(end));
const began = Date.now(), page = await openPage("home-windows-ask.html?full");
try {
  for (let i = 0; i < 180; i += 1) { await new Promise((r) => setTimeout(r, 5000)); let ready = false; try { ready = await page.run("globalThis.__homeWindowsReady ? globalThis.__homeWindowsReady() : 'not loaded'"); } catch (e) { ready = e.message; } if (i % 6 === 0) console.log(`${Math.round((Date.now() - began) / 1000)} s: ${ready}`); if (ready === true) break; if (i === 179) throw new Error("the page never was ready"); }
  const rows = {}; const n = await page.run("(globalThis.__rows = Object.entries(__homeWindows())).length");
  for (let i = 0; i < n; i += 100) Object.assign(rows, Object.fromEntries(await page.run(`globalThis.__rows.slice(${i}, ${i + 100})`)));
  fs.writeFileSync(out, JSON.stringify({ schema: "kerbside.home-windows/1", units: "meters, the page's frame", homes: rows })); console.log(`${n} houses in ${Math.round((Date.now() - began) / 1000)} s`);
} finally { fs.rmSync(copy, { force: true }); await page.close(); process.exit(process.exitCode || 0); }
