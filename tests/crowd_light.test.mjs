// The crowd is lit as the street round it is (docs/180 section 10): its material's own shader hook asks for the
// page's plain light, before the stand-in's shade, and its program is kept apart when it has it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../docs/city/npc-figures.mjs", import.meta.url), "utf8");
const at = src.indexOf("  function material(kind, u, maps, extra = []) {"), end = src.indexOf("\n  }\n", at) + 4;
const make = () => new Function("THREE", "VERTEX_HEAD", "VERTEX_NORMAL", "VERTEX_POSITION", "FRAGMENT_HEAD", "FRAGMENT_MAP", "FRAGMENT_CREASE", `${src.slice(at, end)}; return material;`)(
  { MeshStandardMaterial: class { constructor(o) { Object.assign(this, o); this.userData = {}; } }, DoubleSide: 2, FrontSide: 0 }, "", "", "", "", "", "");

test("the crowd takes the page's plain light, then the stand-in's shade", () => {
  const was = [globalThis.__kerbsidePlainLight, globalThis.__kerbsideProxyLight], asked = []; let on = true;
  try {
    globalThis.__kerbsidePlainLight = { on: () => on, patch: (s, m) => asked.push(["plain", m]) };
    globalThis.__kerbsideProxyLight = { patch: (s, m) => asked.push(["proxy", m]) };
    for (const kind of ["skin", "cloth", "tint", "phone", "plain"]) {
      const m = make()(kind, {}, {}); asked.length = 0; m.onBeforeCompile({ uniforms: {}, vertexShader: "", fragmentShader: "" });
      assert.deepEqual(asked, [["plain", m], ["proxy", m]]); on = true; const lit = m.customProgramCacheKey(); on = false;
      assert.notEqual(lit, m.customProgramCacheKey()); on = true; assert.ok(m.envMapIntensity <= 0.35, "what keeps its highlights does not glow");
    }
  } finally { [globalThis.__kerbsidePlainLight, globalThis.__kerbsideProxyLight] = was; }
});
