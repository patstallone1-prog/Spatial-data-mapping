// What the map in the corner of Unreal's screen looks like, without Unreal (docs/198-corner-map.md): the city's own rules
// (server/live) asked in three places, and their answer drawn as KerbsideCornerMap.cpp and KerbsideMapPicture.cpp draw it,
// over pictures taken in the game. The numbers of the drawing are read out of those two files, so that they are the same.
//
//     node tools/unreal/corner_map_pictures.mjs --out <folder> [--foot a.png] [--car b.png]
//
// Chrome makes the pictures (headless); nothing is downloaded.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { DEFAULT_CACHE } from "../../server/live/district.mjs";
import { LiveSidecar, mapInUnreal, playInUnreal, yawToUe } from "../../server/live/serve.mjs";

const arg = (k) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : null; };
const OUT = resolve(arg("out") || "corner-map"), PLUGIN = new URL("../../unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Private/", import.meta.url);
const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", FONTS = process.env.KERBSIDE_FONTS || "/Volumes/HP P700 1/UnrealEngine/UE_5.8/Engine/Content/Slate/Fonts";
const icons = Object.fromEntries([...readFileSync(new URL("KerbsideIconList.h", PLUGIN), "utf8").matchAll(/\{ TEXT\("([a-z]+)"\), TEXT\("([^"]+)"\) \}/g)].map((m) => [m[1], m[2]]));
const code = readFileSync(new URL("KerbsideCornerMap.cpp", PLUGIN), "utf8"), head = readFileSync(new URL("KerbsideCornerMap.h", PLUGIN), "utf8");
const num = (name, text = code) => { const m = new RegExp(`\\b${name} = (0x[0-9a-f]+|[\\d.]+)`).exec(text); if (!m) throw new Error(`no ${name}`); return m[1].startsWith("0x") ? `#${m[1].slice(2)}` : Number(m[1]); };
const K = { ...Object.fromEntries(["Edge", "Rim", "BarsHigh", "LineHigh", "PinIn", "PinGap", "GripWide", "Ground", "SmallStreet", "MainStreet", "WayBlue"].map((n) => [n, num(n)])), WideUnits: num("WideUnits", head), HighUnits: num("HighUnits", head) };

// ---- the city, asked -----------------------------------------------------------------------------
let ms = Date.UTC(2026, 11, 17, 21);
const side = new LiveSidecar({ cachePath: DEFAULT_CACHE, state: null, log: () => {}, now: () => ms }); side.state = null; side.load(); side.hoops?.stop?.(); side.hoops = null;
const go = (x, z, yaw, speed) => { side.city.setPlayer({ x, z, y: 0.9, yaw, speed, driving: speed > 5 }); ms += 600; side.step(); };
go(-1700, -330, 0, 0); side.economy.setPosition(-1700, -330); await side.refreshWallet();
const play = side.city.play; play.now = () => ms;
//: A car of yours left on Chestnut Street, for the pictures: the books say what is yours, and there is nothing in them yet.
{ const W = play.world(), p = play.self(), held = W.registry.held; W.registry.held = function (a) { return [...held.call(this, a), { id: "car:1", kind: "vehicle", owner: p.account, custody: "owner", attrs: { model: "sedan", plate: "8KRB234", x: -1560, z: -345 } }]; }; }
async function ask({ x, z, yaw, speed = 0, size = 1, choose = null }) {
  play.guide.stop(); go(x, z, yaw, speed); go(x, z, yaw, speed);
  if (choose) { const id = play.snapshot().map.marks.find((q) => choose.test(q.name))?.id; if (!id) throw new Error(`${choose} is not marked: ${play.snapshot().map.marks.map((q) => q.name)}`); await play.act({ act: "map", press: id }); }
  const told = mapInUnreal((await play.act({ act: "map", size, have: -1 })).map), snap = playInUnreal(play.snapshot());
  return { ...told, ...snap.map, way: snap.way, me: [x * 100, z * 100], yaw: yawToUe(yaw) };
}
const W = -Math.PI / 2, SCENES = [
  ["1-chestnut-on-foot", { x: -1700, z: -330, yaw: W + Math.PI, size: 1 }, [1280, 720], { free: false }],
  ["1-chestnut-on-foot-double-mouse", { x: -1700, z: -330, yaw: W + Math.PI, size: 2 }, [1280, 720], { free: true, over: 1 }],
  ["2-lombard-driving-locked", { x: -1240, z: -262, yaw: W, speed: 12, size: 1, choose: /Moscone|Ghirardelli|Palace|Fort Mason|Marina Green/ }, [1920, 1080], { free: false }],
  ["2-lombard-driving-locked-double", { x: -1240, z: -262, yaw: W, speed: 12, size: 2, choose: /Moscone|Ghirardelli|Palace|Fort Mason|Marina Green/ }, [1920, 1080], { free: true, over: 0 }],
  ["2-lombard-driving-home-small", { x: -1240, z: -262, yaw: W, speed: 12, size: 2, choose: /^Home/ }, [1280, 720], { free: false, foot: true }],
  ["3-aquatic-on-foot-locked", { x: -330, z: -880, yaw: 0.6, size: 1, choose: /Buena|Ghirardelli|Aquatic/ }, [1280, 720], { free: true }],
  ["3-aquatic-on-foot-double", { x: -330, z: -880, yaw: 0.6, size: 2 }, [1920, 1080], { free: false }],
];

// ---- drawn as Unreal draws it: this function goes into the page --------------------------------------
function draw(S) {
  const { K, m, screen: [W, H], icons } = S, c = document.querySelector("canvas"), g = c.getContext("2d"), U = Math.min(2.4, Math.max(0.8, H / 900)), size = S.size;
  const back = document.querySelector("img"); if (back.naturalWidth) g.drawImage(back, 0, 0, W, H); else { g.fillStyle = "#7f8b95"; g.fillRect(0, 0, W, H); }
  const wide = K.WideUnits * size, high = K.HighUnits * size, PW = wide + 2 * K.Rim, PH = high + K.Rim + K.BarsHigh, X0 = Math.round(K.Edge * U), Y0 = Math.round(H - (K.Edge + PH) * U);
  const rgba = (h, a = 1) => `rgba(${parseInt(h.slice(1, 3), 16)},${parseInt(h.slice(3, 5), 16)},${parseInt(h.slice(5, 7), 16)},${a})`;
  const px = (x) => X0 + x * U, py = (y) => Y0 + y * U;
  const round = (x, y, w, h, r, col) => { g.fillStyle = col; g.beginPath(); g.roundRect(px(x), py(y), w * U, h * U, r * U); g.fill(); };
  const box = (x, y, w, h, col) => { g.fillStyle = col; g.fillRect(px(x), py(y), w * U, h * U); };
  const disc = (x, y, r, col) => { g.fillStyle = col; g.beginPath(); g.arc(px(x), py(y), r * U, 0, 7); g.fill(); };
  // (Slate's size is in points of 96 to the inch, times three quarters: the letters' size in pixels again.)
  const font = (s, b) => { g.font = `${b ? 700 : 400} ${s * U}px KbRoboto`; }, width = (t, s, b) => { font(s, b); return g.measureText(t).width / U; };
  const say = (t, x, y, s, col, b) => { font(s, b); g.fillStyle = col; g.textBaseline = "alphabetic"; g.fillText(t, px(x), py(y) + s * U * 1.05); };
  const icon = (n, x, y, s, col) => { const k = s * U / 24, p = new Path2D(icons[n].replace(/O (\S+) (\S+) (\S+)/g, (_, a, b, r) => `M ${+a + +r} ${b} A ${r} ${r} 0 1 0 ${+a - +r} ${b} A ${r} ${r} 0 1 0 ${+a + +r} ${b}`)); g.save(); g.translate(px(x), py(y)); g.scale(k, k); g.strokeStyle = col; g.lineWidth = 2; g.lineCap = g.lineJoin = "round"; g.stroke(p); g.restore(); };
  round(0, 0, PW, PH, 9, rgba("#0b0e12", 0.78));
  const mid = [K.Rim + wide / 2, K.Rim + high / 2], half = [wide / 2, high / 2], scale = K.WideUnits / 2 / m.half, L = mid[0] - half[0], T = mid[1] - half[1], R = L + wide, B = T + high;
  box(L, T, wide, high, rgba(K.Ground, 0.9));
  g.save(); g.beginPath(); g.rect(px(L), py(T), wide * U, high * U); g.clip();
  const put = (x, y) => [mid[0] + (x - m.me[0]) * scale, mid[1] + (y - m.me[1]) * scale];
  const strip = (a, b, w, col) => { g.strokeStyle = col; g.lineWidth = w * U; g.lineCap = "square"; g.beginPath(); g.moveTo(px(a[0]), py(a[1])); g.lineTo(px(b[0]), py(b[1])); g.stroke(); };
  const minor = Math.min(6, Math.max(2, 900 * scale));
  for (const main of [0, 1]) for (let i = 0; i < m.lines.length; i += 5) if (m.lines[i + 4] === main) strip(put(m.x + m.lines[i] * 10, m.y + m.lines[i + 1] * 10), put(m.x + m.lines[i + 2] * 10, m.y + m.lines[i + 3] * 10), main ? minor * 1.6 : minor, main ? K.MainStreet : K.SmallStreet);
  if (m.lock) { let was = mid; for (let i = m.from * 2; i < m.route.length; i += 2) { const p = put(m.route[i] * 10, m.route[i + 1] * 10); strip(was, p, 5.5, K.WayBlue); was = p; } }
  g.restore();
  const free = S.free, LineY = B - K.LineHigh, grey = "#c3cad3";
  box(L, LineY, wide, K.LineHigh, rgba("#0b0e12", 0.82));
  let how = m.lock ? (free ? (wide < 420 ? "Click: stop" : "Click it again to stop") : "Esc: change") : free ? "Click a place for the way there" : "Esc, then click a place";
  if (m.lock) {
    const far = `  ${m.left}`, fw = width(far, 15, true), room = wide - 16 - fw - width(how, 14) - 14; let name = m.marks.find((q) => q.on).name;
    if (width(name, 15, true) > room) { while (name.length > 6 && width(`${name}...`, 15, true) > room) name = name.slice(0, -1); name = `${name.trimEnd()}...`; }
    say(name, L + 8, LineY + 3, 15, "#fff", true); say(far, L + 8 + width(name, 15, true), LineY + 3, 15, "#9cc4ff", true); say(how, R - 8 - width(how, 14), LineY + 4, 14, grey);
  } else say(how, L + 8, LineY + 4, 14, grey);
  // The places.
  const stuck = [{ at: mid }];
  for (const pass of [true, false]) for (const q of m.marks) {
    if (Boolean(q.on) !== pass) continue;
    let off = [(q.x - m.me[0]) * scale, (q.y - m.me[1]) * scale]; const s = [half[0] - K.PinIn, off[1] > 0 ? half[1] - K.PinIn - K.LineHigh : half[1] - K.PinIn], over = Math.max(Math.abs(off[0]) / s[0], Math.abs(off[1]) / s[1]); if (over > 1) off = off.map((v) => v / over);
    const at = [mid[0] + off[0], mid[1] + off[1]]; if (at[0] > R - K.GripWide - 14 && at[1] < T + K.GripWide + 14) at[1] = T + K.GripWide + 14;
    stuck.push({ q, at, off: over > 1 });
  }
  const min = [L + K.PinIn, T + K.PinIn], max = [R - K.PinIn, B - K.PinIn - K.LineHigh], dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), G = K.PinGap;
  for (let i = 1; i < stuck.length; i += 1) for (let t = 0; t < 4; t += 1) {
    const on = stuck.slice(0, i).find((o) => dist(o.at, stuck[i].at) < G - 0.5); if (!on) break;
    let w = [stuck[i].at[0] - on.at[0], stuck[i].at[1] - on.at[1]], l = Math.hypot(...w); if (l < 0.1) { w = [1, 0]; l = 1; }
    let n = [on.at[0] + w[0] / l * G, on.at[1] + w[1] / l * G];
    if (n[0] < min[0] || n[0] > max[0] || n[1] < min[1] || n[1] > max[1]) { const up = n[0] < min[0] || n[0] > max[0], a = up ? 1 : 0, s = (on.at[a] + G <= max[a] && w[a] >= 0) || on.at[a] - G < min[a] ? 1 : -1; n = [...on.at]; n[a] += G * s; }
    stuck[i].at = [Math.min(max[0], Math.max(min[0], n[0])), Math.min(max[1], Math.max(min[1], n[1]))];
  }
  stuck.shift();
  const a = m.yaw * Math.PI / 180, ax = Math.cos(a), ay = Math.sin(a), arrow = (big, col) => { const p = (f, s) => [px(mid[0] + ax * f - ay * s), py(mid[1] + ay * f + ax * s)]; g.fillStyle = col; g.beginPath(); for (const [i, q] of [p(12 + big, 0), p(-9 - big, -8.5 - big), p(-4 - big * 0.4, 0), p(-9 - big, 8.5 + big)].entries()) g[i ? "lineTo" : "moveTo"](...q); g.fill(); };
  arrow(2.6, "#fff"); arrow(0, "#1f6fe5");
  for (let i = stuck.length - 1; i >= 0; i -= 1) {
    const { q, at, off } = stuck[i], over = free && S.over === i;
    if (off) { const d = Math.hypot(q.x - m.me[0], q.y - m.me[1]), t = [(q.x - m.me[0]) / d, (q.y - m.me[1]) / d], p = (f, s) => [px(at[0] + t[0] * f - t[1] * s), py(at[1] + t[1] * f + t[0] * s)]; g.fillStyle = q.on ? K.WayBlue : "#fff"; g.beginPath(); g.moveTo(...p(19.5, 0)); g.lineTo(...p(10, 7.5)); g.lineTo(...p(10, -7.5)); g.fill(); }
    if (q.on) disc(...at, over ? 18 : 16.5, K.WayBlue);
    const s = over ? 15 : 13; disc(...at, s, "#fff"); disc(...at, s - 2, q.tint); icon(q.icon, at[0] - s * 0.54, at[1] - s * 0.54, s * 1.08, "#fff");
    if (over) { g.fillStyle = "#fff"; g.strokeStyle = "#000"; g.lineWidth = 1; g.beginPath(); const [mx, my] = [px(at[0]) + 4, py(at[1]) + 2]; for (const [k, [x, y]] of [[0, 0], [0, 17], [4, 13], [7, 19], [10, 18], [7, 12], [12, 12]].entries()) g[k ? "lineTo" : "moveTo"](mx + x, my + y); g.closePath(); g.fill(); g.stroke(); }
  }
  const written = [], FS = 14, NH = FS * 1.33;
  for (const o of stuck) {
    const w = width(o.q.name, FS, true), [x, y] = o.at;
    for (const [i, t0] of [[x + 19, y - NH / 2], [x - 19 - w, y - NH / 2], [x - w / 2, y + 18], [x - w / 2, y - 18 - NH]].entries()) {
      const t = [...t0]; if (i > 1) t[0] = Math.min(Math.max(x - w, R - 6 - w), Math.max(Math.min(x, L + 6), t[0]));
      const b = [t[0] - 4, t[1] - 1, t[0] + w + 4, t[1] + NH + 1], hit = (p, e) => p[0] > b[0] - e && p[0] < b[2] + e && p[1] > b[1] - e && p[1] < b[3] + e;
      if (b[0] < L + 2 || b[2] > R - 2 || b[1] < T || b[3] > B || hit(mid, 8) || b[3] > LineY || (b[2] > R - K.GripWide && b[1] < T + K.GripWide) || written.some((q) => q[0] < b[2] && q[2] > b[0] && q[1] < b[3] && q[3] > b[1]) || stuck.some((q) => q !== o && hit(q.at, 12))) continue;
      written.push(b); round(b[0], b[1], w + 8, NH + 2, 6, rgba("#0b0e12", 0.8)); say(o.q.name, t[0], t[1], FS, "#fff", true); break;
    }
  }
  for (let i = 0; i < 3; i += 1) { const d = 7 + i * 5; g.strokeStyle = `rgba(255,255,255,${free ? 0.8 : 0.35})`; g.lineWidth = Math.max(1, 1.6 * U); g.lineCap = "butt"; g.beginPath(); g.moveTo(px(R - 4 - d), py(T + 4)); g.lineTo(px(R - 4), py(T + 4 + d)); g.stroke(); }
  // The two bars.
  const y = PH - K.BarsHigh / 2, each = (PW - 2 * K.Rim - 24) / 2; let x = K.Rim + 6;
  for (const [n, share, col] of [["health", 0.92, "rgb(141,220,161)"], ["walk", 0.64, "rgb(247,220,111)"]]) { icon(n, x, y - 8, 16, col); round(x + 22, y - 5, each - 22, 10, 5, "rgba(255,255,255,.35)"); round(x + 22, y - 5, (each - 22) * share, 10, 5, col); x += each + 12; }
  // What is said at the foot stands beside it, and the next turn is over the street.
  const reach = X0 + PW * U, text = (t, yy, s, bg) => { g.font = `400 ${s}px KbRoboto`; const w = g.measureText(t).width + 28, l = Math.max((W - w) / 2, Math.min(reach + 14, W - w - 10)); g.fillStyle = bg; g.fillRect(l, yy - 6, w, s + 14); g.fillStyle = "#fff"; g.fillText(t, l + 14, yy + s); };
  if (S.foot) { text("Hey, watch it! You nearly had my foot off, and I have only the two of them.", H * 0.76, 19, "rgba(0,0,0,.6)"); text("1  Sorry        2  Then look where you walk        3  Are you hurt?", H * 0.86, 19, "rgba(5,13,26,.8)"); }
  if (m.way) { const V = Math.min(1.6, Math.max(0.8, H / 900)), t = m.way.words, l = m.way.left; g.font = `700 ${18 * V}px KbRoboto`; const tw = g.measureText(t).width, lw = g.measureText(l).width, w = (58 + 36) * V + tw + lw, x1 = (W - w) / 2; g.fillStyle = "rgba(20,23,29,.88)"; g.beginPath(); g.roundRect(x1, 18, w, 48 * V, 16 * V); g.fill(); g.fillStyle = m.way.tint; g.beginPath(); g.roundRect(x1 + 7 * V, 18 + 7 * V, 34 * V, 34 * V, 10 * V); g.fill(); { const n = { left: "left", right: "right", back: "around" }[m.way.turn] || "on"; g.save(); g.translate(x1 + 12 * V, 18 + 12 * V); g.scale(V, V); g.strokeStyle = "#fff"; g.lineWidth = 2; g.lineCap = g.lineJoin = "round"; g.stroke(new Path2D(icons[n])); g.restore(); } g.fillStyle = "#fff"; g.fillText(t, x1 + 54 * V, 18 + 30 * V); g.fillStyle = "#aecbff"; g.fillText(l, x1 + 72 * V + tw, 18 + 30 * V); }
  document.title = "drawn";
}

mkdirSync(OUT, { recursive: true });
const only = arg("only");
for (const [name, where, screen, more] of SCENES) {
  if (only && !name.includes(only)) continue;
  const m = await ask(where), back = arg(where.speed ? "car" : "foot"), page = join(OUT, `${name}.html`), data = JSON.stringify({ K, m, screen, icons, size: where.size, ...more });
  writeFileSync(page, `<!doctype html><meta charset="utf-8"><style>@font-face{font-family:KbRoboto;src:url("${pathToFileURL(join(FONTS, "Roboto-Regular.ttf"))}")}@font-face{font-family:KbRoboto;font-weight:700;src:url("${pathToFileURL(join(FONTS, "Roboto-Bold.ttf"))}")}body{margin:0}img{display:none}canvas{display:block}</style><canvas width="${screen[0]}" height="${screen[1]}"></canvas><img src="${back ? pathToFileURL(resolve(back)) : ""}"><script>${draw}\nconst S=${data};addEventListener("load",async()=>{await Promise.all(["400 14px KbRoboto","700 14px KbRoboto"].map((f)=>document.fonts.load(f)));draw(S)});</script>`);
  execFileSync(CHROME, ["--headless=new", "--disable-gpu", "--no-first-run", "--hide-scrollbars", "--allow-file-access-from-files", `--user-data-dir=${join(OUT, ".chrome")}`, `--window-size=${screen.join(",")}`, "--virtual-time-budget=3000", `--screenshot=${join(OUT, `${name}.png`)}`, pathToFileURL(page).href], { stdio: "ignore", timeout: 60_000 });
  rmSync(page); console.log(`${name}: ${m.marks.map((q) => q.name + (q.on ? " (chosen)" : "")).join(", ")}; ${m.lines.length / 5} streets, ${m.route.length / 2} points of way`);
}
rmSync(join(OUT, ".chrome"), { recursive: true, force: true });
process.exit(0);
