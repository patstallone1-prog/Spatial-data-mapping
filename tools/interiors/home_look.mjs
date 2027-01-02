#!/usr/bin/env node
// Standing in a home's rooms, without the city or Unreal: every room from its way in and back from its far corner, at the eye's
// height, and each floor's plan, on one sheet a floor (docs/230-homes.md).
//
//     node tools/interiors/home_look.mjs --out DIR house.json[.gz] ... [--rooms living,kitchen] [--raw]
//
// --raw: as the file has it, without the page's layout rules. The furniture's models are fetched once and kept in KB_LOOK_STORE.
import fs from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";

import { openPage, writeJpeg as write } from "./page_run.mjs";

const args = process.argv.slice(2), opt = { out: "", rooms: null, raw: false, files: [] };
for (let i = 0; i < args.length; i++) { const a = args[i]; if (a === "--out") opt.out = args[++i]; else if (a === "--rooms") opt.rooms = args[++i].split(","); else if (a === "--raw") opt.raw = true; else opt.files.push(a); }
if (!opt.out || !opt.files.length) { console.error("home_look.mjs --out DIR house.json ..."); process.exit(2); }
fs.mkdirSync(opt.out, { recursive: true });

const { run, close } = await openPage("inferred-interiors/look.html");

//: A floor's plan as a picture (SVG drawn in the page).
const COLOURS = { living: "#f4dfb8", dining: "#f0cfa0", kitchen: "#cfe3c6", hallway: "#e6e6e6", foyer: "#e6e6e6", stair: "#c9b79c", bedroom: "#c9d8ef", primary_bedroom: "#b5c8ea", full_bathroom: "#bfe5ea", toilet: "#bfe5ea", closet: "#ddd0e6", utility: "#d8d8c0", office: "#f0c9c9", garage: "#bbb" };
const svgOf = (h, f) => {
  const c = f.footprint.coordinates[0], xs = c.map((p) => p[0]), zs = c.map((p) => p[1]), x0 = Math.min(...xs) - .5, z0 = Math.min(...zs) - .5, w = Math.max(...xs) - x0 + .5, d = Math.max(...zs) - z0 + .5;
  const P = (g) => g.coordinates.map((r) => "M" + r.map((p) => p.map((v) => v.toFixed(3)).join(",")).join("L") + "Z").join("");
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${z0} ${w} ${d}" width="${Math.round(w * 60)}" height="${Math.round(d * 60)}"><rect x="${x0}" y="${z0}" width="${w}" height="${d}" fill="#fff"/><path d="${P(f.footprint)}" fill="#999"/>`;
  for (const r of f.rooms) s += `<path d="${P(r.polygon)}" fill="${COLOURS[r.kind] || "#eee"}"/>`;
  for (const st of h.stairs) if (st.from_level === f.level) for (const q of st.steps) s += `<path d="${P(q.footprint)}" fill="none" stroke="#765" stroke-width=".02"/>`;
  for (const w2 of f.walls) { const g = w2.segment.coordinates; s += `<path d="M${g.map((p) => p.join(",")).join("L")}" stroke="#222" stroke-width="${w2.thickness_m || .1}" fill="none"/>`; }
  for (const o of f.openings) { const g = o.segment.coordinates; s += `<path d="M${g.map((p) => p.join(",")).join("L")}" stroke="${o.entrance ? "#d00" : o.type === "full_access" ? "#fff8" : "#fff"}" stroke-width=".13" fill="none"/>`; }
  for (const o of (h.envelope?.windows || [])) { if (o.v > f.elevation_m + f.height_m - .2 || o.v + o.h < f.elevation_m + .2) continue; const a = c[o.edge], b = c[o.edge + 1]; if (!a || !b) continue; const L = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; s += `<path d="M${a[0] + u[0] * o.u},${a[1] + u[1] * o.u}L${a[0] + u[0] * (o.u + o.w)},${a[1] + u[1] * (o.u + o.w)}" stroke="#29f" stroke-width=".16"/>`; }
  for (const o of f.objects) { const k = o.support?.kind; if (!o.footprint || o.role === "ceiling_lamp") continue; const t = (o.rotation_deg || 0) * Math.PI / 180, x = o.position_m[0], z = o.position_m[2]; s += `<path d="${P(o.footprint)}" fill="${o.role === "rug" ? "#a5532233" : k === "floor" ? "#8b5e3c99" : "#fff9"}" stroke="#432" stroke-width=".015"/>`; if (k === "floor" && o.role !== "rug") s += `<path d="M${x},${z}l${-Math.sin(t) * o.size_m[2] * .5},${Math.cos(t) * o.size_m[2] * .5}" stroke="#c00" stroke-width=".03"/>`; if (k === "floor" && o.size_m[0] > .4) s += `<text x="${x}" y="${z}" font-size=".16" text-anchor="middle" font-family="sans-serif">${o.role.replaceAll("_", " ")}</text>`; }
  for (const r of f.rooms) { const q = r.polygon.coordinates[0].slice(0, -1), x = q.reduce((t, p) => t + p[0], 0) / q.length, z = q.reduce((t, p) => t + p[1], 0) / q.length; s += `<text x="${x}" y="${z}" font-size=".26" font-weight="bold" text-anchor="middle" fill="#036" font-family="sans-serif">${r.kind} ${r.area_m2.toFixed(1)}</text>`; }
  return s + "</svg>";
};
//: Pictures put together on one sheet, in the page.
const sheet = (cells, across) => run(`(async()=>{const cells=${JSON.stringify(cells)},A=${across},w=640,h=400,c=document.createElement('canvas'),R=Math.ceil(cells.length/A);c.width=w*A;c.height=(h+22)*R;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.font='15px sans-serif';
for(const [i,q] of cells.entries()){const im=new Image();im.src=q.svg?'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(q.svg):q.jpg;await im.decode();const x=(i%A)*w,y=Math.floor(i/A)*(h+22),k=Math.min(w/im.width,h/im.height);g.drawImage(im,x+(w-im.width*k)/2,y+22,im.width*k,h===0?0:im.height*k);g.fillStyle='#000';g.fillText(q.title,x+6,y+16);}
return c.toDataURL('image/jpeg',.82);})()`);

let failed = 0;
try {
  for (const file of opt.files) {
    const raw = fs.readFileSync(file), house = JSON.parse(raw[0] === 0x1f ? gunzipSync(raw) : raw), name = path.basename(file).replace(/\.json(\.gz)?$/, "");
    const made = await run(`look.load(${JSON.stringify(house)},${opt.raw ? "{rules:false,swap:false}" : "{}"})`);
    if (made.errors.length) { console.error(`${name}: ${made.errors.length} models failed: ${made.errors.slice(0, 3).map((e) => e.id + " " + e.message).join("; ")}`); failed++; }
    for (const level of [...new Set(made.rooms.map((r) => r.level))]) {
      const { f, house: shown } = await run(`look.plan(${level})`), cells = [{ svg: svgOf(shown, f), title: `${name} floor ${level}` }];
      for (const r of made.rooms.filter((q) => q.level === level && q.kind !== "stair" && (!opt.rooms || opt.rooms.includes(q.kind)))) {
        const v = await run(`look.views(${level},${JSON.stringify(r.id)})`);
        for (const [i, l] of v.looks.entries()) cells.push({ jpg: await run(`look.shot(${JSON.stringify({ ...l, y: v.y })})`), title: `${r.kind} ${r.area.toFixed(1)} m2 ${i ? "back" : "in"}${v.stuck ? " NO PLACE TO STAND" : ""}` });
      }
      for (let i = 0, n = 0; i < cells.length; i += 24, n += 1) { const f = path.join(opt.out, `${name}-f${level}${n ? `-${n + 1}` : ""}.jpg`); write(f, await sheet(cells.slice(i, i + 24), 3)); console.log(f, Math.min(24, cells.length - i)); }
    }
  }
} finally { await close(); }
process.exit(failed ? 1 : 0);
