// What is kept of your home and of how you were shown it, beside the city's own save (<state>/home.json):
//   {v: 1, tutorial: {stage}, homes: {<building>: {t, set: [piece...], gone: [id...]}}, doors: {<building>: {x, z, nx, nz}}, vaults: {<building>: {x, z, nx, nz, rise, wide} | null}}
// A save from before there was one has no file: nobody who has played already is shown round (tutorial.mjs).
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export class HomeSave {
  constructor(state = null, log = () => {}) {
    Object.assign(this, { path: state ? join(state, "home.json") : null, log }); this.all = { v: 1, tutorial: null, homes: {} };
    if (this.path) try { const d = JSON.parse(readFileSync(this.path, "utf8")); if (d?.v === 1) this.all = { v: 1, tutorial: d.tutorial || null, homes: d.homes || {}, ...(d.doors ? { doors: d.doors } : {}), ...(d.vaults ? { vaults: d.vaults } : {}) }; } catch { /* none yet */ }
  }
  //: Kept at once, whole: the file is never half written.
  keep() {
    if (!this.path) return true;
    try { mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 }); const t = `${this.path}.new`; writeFileSync(t, JSON.stringify(this.all), { mode: 0o600 }); renameSync(t, this.path); return true; } catch (e) { this.log(`kerbside home: not kept: ${e.message}`); return false; }
  }
}
