// make_humans.mjs [names…]: each person of humans.json dressed in Humanoit, pictured, and saved whole
// (<work>/raw/<name>.glb and its hair), for slim_human.py. Humanoit (github.com/azakhary/humanoit, MIT) is a
// checkout beside its character files, which are Epic's (docs/168-people.md): neither they nor what is
// made of them goes in this repository or on the web page. Its editor must be up: serve_humanoit.sh.
import { execSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
const H = process.env.KERBSIDE_HUMANOIT || "/Volumes/HP P700 1/Kerbside/humanoit-1223", t0 = Date.now(), say = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(0) + "s", ...a);
const { chromium } = await import(H + "/src/node_modules/playwright-core/index.mjs"), { unzipSync } = await import(H + "/src/node_modules/fflate/esm/index.mjs");
const only = process.argv.slice(2), people = JSON.parse(readFileSync(new URL(process.env.KERBSIDE_PEOPLE || "humans.json", import.meta.url), "utf8")).filter((p) => !only.length || only.includes(p.name));
mkdirSync(H + "/raw", { recursive: true }); mkdirSync(H + "/shots", { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--enable-gpu", "--use-angle=metal"] });
const guard = setInterval(() => { const free = +execSync("df -m / | tail -1").toString().split(/ +/)[3], f = free < 1300 ? 0 : +/(\d+)%/.exec(execSync("memory_pressure | tail -1") + "")[1]; if (f < 9) { say("memory low", f); browser.close(); process.exit(3); } }, 4000);
try {
  for (const who of people) {
    try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 1000 } }); page.setDefaultTimeout(200000);
    page.on("pageerror", (e) => say("ERR", e.message.slice(0, 300))); page.on("console", (m) => m.type() === "error" && say("con", m.text().slice(0, 200)));
    if (!who.print) await page.addInitScript(() => { globalThis.kerbsidePlain = true; }); // (one band's shirt on everybody would be seen)
    await page.goto("http://127.0.0.1:5848/editor.html?qa=1&preset=asian&motion=off");
    await page.waitForFunction(() => window.humanoit && !humanoit.loading);
    const told = await page.evaluate(async (who) => {
      const c = humanoit, { runEditorCommand } = await import("/src/automation/editor.js"), { controlCatalog } = await import("/src/automation/controls-catalog.js"), notes = [];
      const call = (name, input) => runEditorCommand(c, "control", "humanoit_" + name, input, { files: true });
      const settle = async () => { for (let i = 0; i < 400 && (c.loading || c.busy); i++) await new Promise((r) => setTimeout(r, 50)); await new Promise((r) => setTimeout(r, 250)); };
      const set = async (values) => {
        const all = controlCatalog(c), changes = [];
        for (const [id, v] of Object.entries(values)) { const e = all.get(id); if (!e) { notes.push("no " + id); continue; } if (e.info.readOnly) { notes.push("locked " + id); continue; } changes.push({ id, value: Math.min(e.info.max, Math.max(e.info.min, v)) }); }
        for (let i = 0; i < changes.length; i += 32) { try { await call("set_controls", { changes: changes.slice(i, i + 32) }); } catch (e) { notes.push("set " + e.message.slice(0, 160)); } }
        await settle();
      };
      if (who.face) { const { faceSettings } = await import("/src/head/catalog.js").catch(() => ({})); notes.push("face " + who.face); c.edit((s) => { s.head = { ...s.head, ...(faceSettings ? faceSettings(who.face, s.head) : {}) }; }, "commit", { panel: true }); await settle(); }
      if (who.look) { c.edit((s) => Object.assign(s.look, who.look), "commit", { panel: true }); await settle(); }
      await set(who.set || {});
      try { const { listed } = { listed: await call("list_outfit", {}) }; let v = listed.version;
        for (const layer of listed.layers || listed.items || []) { const r = await call("remove_garment", { id: layer.id, version: v }); v = r.version; }
        for (const [preset, colour, length] of who.wears || []) {
          const had = new Set((c.s.wardrobe?.items || []).map((i) => i.id)); v = (await call("wear_garment", { preset, version: v })).version; await settle();
          // (A piece goes in where it is worn, not at the end of the list.)
          const { id, type } = c.s.wardrobe.items.find((i) => !had.has(i.id));
          // Tops cut to the waist, on men above all, are let down to their longest.
          if (length !== 0 && ["longTee", "tourTee", "hoodie", "checkShirt"].includes(type)) { v = (await call("adjust_garment", { id, version: v, region: "whole", changes: [{ group: "fit", key: "length", value: length || 115 }] })).version; await settle(); }
          if (colour) { await call("set_garment_color", { garment: id, color: colour }); await settle(); v = (await call("list_outfit", {})).version; }
        }
      } catch (e) { notes.push("wear " + e.message.slice(0, 300)); }
      await settle();
      if (who.hair) { try { const { proposal } = await call("design_hair", { design: who.hair }); await call("apply_hair_design", { proposal }); } catch (e) { notes.push("hair " + e.message.slice(0, 300)); } await settle(); }
      return { notes, items: c.s.wardrobe?.items.map((i) => i.type + " " + i.regions.whole.material.color) };
    }, who);
    say(who.name, JSON.stringify(told));
    for (const [shot, focus] of [["body", "full"], ["head", "head"]]) {
      const r = await page.evaluate(async (focus) => { const { runEditorCommand } = await import("/src/automation/editor.js"); try { const r = await runEditorCommand(humanoit, "control", "humanoit_capture", { angle: "triptych", focus, width: 1500, height: focus === "full" ? 900 : 560 }, { files: true, capture: true, captures: true, view: true }); return r.image?.data || JSON.stringify(r).slice(0, 200); } catch (e) { return "!" + e.message; } }, focus);
      if (r.length > 2000) writeFileSync(`${H}/shots/${who.name}-${shot}.png`, Buffer.from(r.replace(/^data:[^,]*,/, ""), "base64")); else say("shot", r);
    }
    const r = await page.evaluate(async (size) => {
      const { exportGame } = await import("/src/rig/local.js"); humanoit.resolution = size;
      const b = await exportGame(humanoit, "person", null, { profile: "mixamoColon" });
      let s = ""; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s);
    }, who.pixels || 2048);
    writeFileSync(`${H}/raw/${who.name}.glb`, Buffer.from(r, "base64")); say(who.name, "saved", (r.length * 0.75 / 1048576).toFixed(1), "MB");
    if (who.hair) {
      const z = await page.evaluate(async () => { const { packageHair } = await import("/src/hair-studio/locks/package.js"); const { bytes } = await packageHair(humanoit, "hair", null, undefined, { target: "mobile", animation: "shake" }); let s = ""; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(s); });
      const files = unzipSync(new Uint8Array(Buffer.from(z, "base64")));
      for (const level of ["near", "mid"]) writeFileSync(`${H}/raw/${who.name}-hair-${level}.glb`, files[level + ".glb"]);
      say("hair", JSON.stringify(JSON.parse(Buffer.from(files["manifest.json"]).toString()).levels.map((l) => [l.id, l.vertices, l.triangles, l.textureSize, l.bytes])));
    }
    await page.close();
    } catch (e) { say(who.name, "FAILED", e.message.slice(0, 300)); for (const p of browser.contexts().flatMap((c) => c.pages())) await p.close(); }
  }
} finally { clearInterval(guard); await browser.close(); }
