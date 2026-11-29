// Small pieces every phone app draws with: elements, rows, buttons, big figures, a line chart and
// bars, money in words. Plain DOM and SVG; the look is the phone's (phone.mjs PHONE_CSS).

const NS = "http://www.w3.org/2000/svg";

//: An element: ``h("div", {className, onclick, "aria-label": ...}, ...children)``.
export function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("aria-") || k.startsWith("data-") || k === "role" || k === "for") e.setAttribute(k, String(v));
    else if (k === "style" && typeof v === "string") e.style.cssText = v;
    else e[k] = v;
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false && c !== "") e.append(c instanceof Node ? c : String(c));
  return e;
}
export function svg(tag, attrs = {}, ...kids) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) { if (k === "text") e.textContent = v; else if (v !== undefined && v !== null) e.setAttribute(k, String(v)); }
  for (const c of kids) if (c) e.append(c);
  return e;
}
//: Keys typed into ``el`` are the field's, not the game's (the arrows do not walk, T does not shut the phone).
export function keep(el) {
  for (const k of ["keydown", "keyup", "keypress"]) el.addEventListener(k, (e) => { if (e.key === "Escape") { el.blur(); return; } e.stopPropagation(); });
  return el;
}
//: A button; ``kind``: "" | "primary" | "ghost" | "danger" | "pill".
export const button = (label, onclick, kind = "", props = {}) => h("button", { type: "button", className: `pb ${kind}`.trim(), onclick, ...props }, label);
//: A list of rows, as Settings draws them: a title over a rounded group.
export const group = (title, ...rows) => h("section", { className: "pgroup" }, title ? h("h3", {}, title) : null, h("div", { className: "prows" }, ...rows));
//: A row: a label on the left, a value or a control on the right; tapping it does ``onclick``.
export function row(label, value = null, { onclick = null, sub = null, icon = null, chevron = Boolean(onclick), tone = "" } = {}) {
  const r = h(onclick ? "button" : "div", { className: `prow ${tone}`.trim(), type: onclick ? "button" : undefined, onclick },
    icon, h("span", { className: "pl" }, h("span", {}, label), sub ? h("small", {}, sub) : null),
    value === null ? null : value instanceof Node ? value : h("span", { className: "pv" }, String(value)),
    chevron ? h("span", { className: "chev", "aria-hidden": "true" }, "›") : null);
  return r;
}
//: A big figure with a word under it ("$12,400" / "Net worth").
export const figure = (value, label, tone = "") => h("div", { className: `pfig ${tone}`.trim() }, h("b", {}, value), h("small", {}, label));
//: A segmented control: [[key, label]], the chosen one pressed.
export function segments(items, chosen, onpick) {
  return h("div", { className: "pseg", role: "tablist" }, ...items.map(([k, label]) => h("button", { type: "button", role: "tab", "aria-pressed": String(k === chosen), onclick: () => onpick(k) }, label)));
}
//: A short note in the phone's quiet grey.
export const note = (text) => h("p", { className: "pnote" }, text);
//: An app's own header: back (or nothing), title, an action at the right.
export function header(title, { back = null, action = null } = {}) {
  return h("header", { className: "phead" }, back ? h("button", { type: "button", className: "pback", onclick: back, "aria-label": "Back" }, "‹") : h("span", { className: "pback" }),
    h("h2", {}, title), action || h("span", { className: "pback" }));
}

//: A line chart: [{x label, value, dashed?}] with the money axis down the left. Width fills its box.
export function lineChart(points, { fmt = String, colour = "#30d158", height = 150, label = "" } = {}) {
  const W = 320, H = height, L = 46, Rr = 8, T = 10, B = 22, n = points.length;
  const box = svg("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": label, class: "pchart" });
  if (!n) return box;
  const vals = points.map((p) => p.value), lo0 = Math.min(...vals), hi0 = Math.max(...vals);
  const pad = (hi0 - lo0) * 0.12 || Math.abs(hi0) * 0.1 || 1, lo = lo0 - pad, hi = hi0 + pad;
  const X = (i) => L + (n > 1 ? i / (n - 1) : 0.5) * (W - L - Rr), Y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  for (const v of [lo0, (lo0 + hi0) / 2, hi0]) {
    box.append(svg("line", { x1: L, x2: W - Rr, y1: Y(v), y2: Y(v), stroke: "rgba(255,255,255,.12)", "stroke-width": 1 }),
      svg("text", { x: L - 6, y: Y(v) + 4, "text-anchor": "end", text: fmt(v), class: "pax" }));
  }
  // The first, the middle and the last: never two crowding.
  const at = new Set(n > 3 ? [0, Math.round((n - 1) / 2), n - 1] : points.map((_, i) => i));
  points.forEach((p, i) => { if (at.has(i)) box.append(svg("text", { x: X(i), y: H - 6, "text-anchor": i === n - 1 ? "end" : i === 0 ? "start" : "middle", text: p.label, class: "pax" })); });
  const d = points.map((p, i) => `${i ? "L" : "M"}${X(i).toFixed(1)} ${Y(p.value).toFixed(1)}`).join(" ");
  const area = `${d} L${X(n - 1).toFixed(1)} ${Y(lo).toFixed(1)} L${X(0).toFixed(1)} ${Y(lo).toFixed(1)} Z`;
  const gid = `g${Math.random().toString(36).slice(2, 8)}`;
  box.append(svg("defs", {}, svg("linearGradient", { id: gid, x1: 0, y1: 0, x2: 0, y2: 1 }, svg("stop", { offset: "0", "stop-color": colour, "stop-opacity": ".35" }), svg("stop", { offset: "1", "stop-color": colour, "stop-opacity": "0" }))),
    svg("path", { d: area, fill: `url(#${gid})` }), svg("path", { d, fill: "none", stroke: colour, "stroke-width": 2.5, "stroke-linejoin": "round", "stroke-linecap": "round" }));
  if (n === 1) box.append(svg("circle", { cx: X(0), cy: Y(vals[0]), r: 4, fill: colour }));
  else box.append(svg("circle", { cx: X(n - 1), cy: Y(vals[n - 1]), r: 4, fill: colour }));
  return box;
}
//: Horizontal bars, one a category: [[label, value]], each as long as its share of the largest.
export function bars(items, { fmt = String, colour = "#0a84ff" } = {}) {
  const most = Math.max(1, ...items.map(([, v]) => v));
  return h("div", { className: "pbars" }, ...items.map(([label, v]) => h("div", { className: "pbar" },
    h("span", {}, label), h("i", { style: `--w:${Math.max(2, Math.round(v / most * 100))}%;--c:${colour}` }), h("b", {}, fmt(v)))));
}
//: "in 3 h", "tomorrow 09:00", "2 days ago": a game time against now (both game ms).
export function whenText(at, now) {
  if (!Number.isFinite(at)) return "—";
  const s = (at - now) / 1000, a = Math.abs(s), past = s < 0;
  const t = a < 3600 ? `${Math.max(1, Math.round(a / 60))} min` : a < 86400 ? `${Math.round(a / 3600)} h` : `${Math.round(a / 86400)} day${Math.round(a / 86400) === 1 ? "" : "s"}`;
  return past ? `${t} ago` : `in ${t}`;
}
//: The first letters of a name, for a round face.
export const initials = (name) => String(name || "?").split(/\s+/).map((s) => s[0]).filter(Boolean).slice(0, 2).join("").toUpperCase();
//: A colour from a name (the same name, the same colour).
export const tintOf = (name) => `hsl(${[...String(name)].reduce((s, c) => (s * 31 + c.charCodeAt(0)) % 360, 7)} 55% 45%)`;
