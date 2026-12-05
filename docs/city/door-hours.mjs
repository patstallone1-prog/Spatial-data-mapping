// A shop's hours on its door (2026-12-04, the owner: "stores should also show their hours through a
// sign on the door"): the vinyl placard most San Francisco shops stick on the door's glass at eye
// height -- the business's name, HOURS, and the week a line a group of days, from the same hours
// the city keeps them by (opening-hours.mjs: the record's real hours, an owner's own, or the
// kind's typical week). Drawn on a small canvas, white on a dark smoked ground, stood a hair in
// front of the door's glass on the latch side.
// ``hoursLines`` is pure (tests/door_hours.test.mjs); ``buildHoursPlacard`` draws it.

import { formatWeek } from "./opening-hours.mjs";

//: The placard's size on the door (m), its middle's height over the step and how far across from
//: the door's middle (latch side), and how far out from the door's face.
export const PLACARD = { w: 0.27, h: 0.36, up_m: 1.42, across_m: 0.24, out_m: 0.035, px: 216 };

//: The lines of a week ("Mon–Fri 9–6", "Sat 10–4", "Sun Closed"), the clock as shop doors write it:
//: whole hours without minutes, minutes where there are some, a 24-hour day as "Open 24 hours".
export function hoursLines(week) {
  const text = formatWeek(week);
  if (!text) return [];
  if (text === "Open 24 hours") return ["Open 24 hours", "7 days"];
  const shorten = (s) => s.replace(/(\d{2}):(\d{2})/g, (_, h, m) => {
    const H = Number(h) % 24, ampm = H < 12 ? "am" : "pm", h12 = H % 12 || 12;
    return m === "00" ? `${h12}${ampm}` : `${h12}:${m}${ampm}`;
  }).replace(/\bclosed\b/, "Closed").replace(/open 24 hours/, "24 hours");
  if (text.startsWith("Every day ")) return ["Every day", shorten(text.slice(10))];
  return text.split(" · ").map(shorten);
}

const textures = new Map();
//: The placard for ``name`` and ``lines``: a plane facing +z, its middle at the origin. One canvas
//: for each different placard (shared), at most a few dozen near you.
export function buildHoursPlacard(THREE, name, lines, { makeCanvas = () => document.createElement("canvas") } = {}) {
  const key = `${name}\n${lines.join("\n")}`;
  let tex = textures.get(key);
  if (!tex) {
    const W = PLACARD.px, H = Math.round(PLACARD.px * PLACARD.h / PLACARD.w), c = makeCanvas();
    c.width = W; c.height = H;
    const g = c.getContext("2d");
    g.fillStyle = "rgba(16,18,20,0.82)"; g.fillRect(0, 0, W, H);
    g.strokeStyle = "rgba(240,236,226,0.85)"; g.lineWidth = 3; g.strokeRect(6, 6, W - 12, H - 12);
    g.fillStyle = "#f2eee4"; g.textAlign = "center"; g.textBaseline = "middle";
    const fit = (t, px, weight = "600") => { let s = px; do { g.font = `${weight} ${s}px Helvetica, Arial, sans-serif`; s -= 1; } while (s > 8 && g.measureText(t).width > W - 26); };
    let y = 30;
    if (name) { fit(name, 20, "700"); g.fillText(name, W / 2, y); y += 28; }
    fit("HOURS", 22, "800"); g.fillText("HOURS", W / 2, y); y += 14;
    g.fillRect(W * 0.3, y, W * 0.4, 2); y += 22;
    const rowH = Math.min(30, (H - y - 16) / Math.max(1, lines.length * 1.6));
    for (const line of lines) {
      // "Mon–Fri 9am–6pm": the days over the times where both will not fit on one line.
      const m = /^(\S+)\s+(.*)$/.exec(line);
      if (m && /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)/.test(m[1])) {
        fit(m[1], Math.round(rowH * 0.8), "700"); g.fillText(m[1], W / 2, y); y += rowH * 0.85;
        fit(m[2], Math.round(rowH * 0.8), "500"); g.fillText(m[2], W / 2, y); y += rowH * 1.1;
      } else { fit(line, Math.round(rowH * 0.85), "600"); g.fillText(line, W / 2, y); y += rowH * 1.2; }
    }
    tex = new THREE.CanvasTexture(c);
    if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    textures.set(key, tex);
    if (textures.size > 96) { const [k, t] = textures.entries().next().value; t.dispose?.(); textures.delete(k); }
  }
  const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.35, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(PLACARD.w, PLACARD.h), mat);
  mesh.name = "door-hours";
  mesh.userData = { surface: "shop:door_hours", lines: lines.slice() };
  return mesh;
}
