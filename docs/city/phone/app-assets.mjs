// Assets: what you own and what it is worth (assets-book.mjs: the market value, what you paid,
// the upkeep and tax a year, and how the value moves in a year), each one's page with where it
// is; your job (its pay, shifts, the way there, quitting); and Jobs for you -- the openings near
// you that suit you best (recommendJobs: pay, hours, what it needs), each with Apply, which
// starts the interview in Messages.

import { button, figure, group, h, header, note, row, segments } from "./ui.mjs";
import { assetBook, recommendJobs } from "./assets-book.mjs";
import { metresText } from "./routes.mjs";

const TABS = [["owned", "Owned"], ["job", "Your job"], ["jobs", "Jobs for you"]];
const ICON = { vehicle: ["🚗", "#636366"], home: ["⌂", "#ff9f0a"], building: ["▦", "#5e5ce6"], business: ["€", "#30a14e"], goods: ["◆", "#0a84ff"] };

export function createApp(phone) {
  const { api } = phone;
  const st = { el: null, tab: "owned", open: null, sig: "" };
  const dot = (kind) => { const [g, c] = ICON[kind] || ICON.goods; return h("span", { className: "dot", style: `background:${c}` }, g); };

  function signature() {
    const p = api.player(), w = api.world();
    if (!p || !w) return "none";
    return [st.tab, st.open, w.ledger.balance(p.account), p.job?.role, p.job?.place?.id, Boolean(p.clocked), Object.keys(p.inventory || {}).length, (p.applications || []).length].join("|");
  }
  function draw(force = false) {
    if (!st.el) return;
    const sig = signature();
    if (!force && sig === st.sig) return;
    st.sig = sig;
    const p = api.player(), w = api.world();
    const body = h("div", { className: "pscroll" });
    const back = st.open ? () => { st.open = null; draw(true); } : () => phone.home();
    st.el.replaceChildren(header(st.open ? "Asset" : "Assets", { back }), body);
    if (!p || !w) { body.append(note("Setting up your place in the city…")); return; }
    if (!st.open) body.append(segments(TABS, st.tab, (k) => { st.tab = k; draw(true); }));
    if (st.tab === "owned") owned(body, p, w);
    else if (st.tab === "job") job(body, p);
    else jobs(body, p);
  }
  const book = () => assetBook(api.R, api.status(), { chain: api.chain(), year: api.year(), laws: api.world()?.laws || {}, now: api.now() });

  function owned(body, p) {
    const fmt = api.fmt, list = book();
    if (st.open) {
      const a = list.find((x) => x.id === st.open);
      if (!a) { st.open = null; return owned(body, p); }
      body.append(h("div", { className: "pcard" }, h("div", { style: "display:flex;gap:12px;align-items:center" }, dot(a.kind), h("div", {}, h("b", { style: "font-size:19px" }, a.name), a.under ? h("div", { className: "pnote", style: "margin:0" }, a.under) : null)),
        h("div", { style: "display:flex;gap:16px;margin-top:12px" }, figure(fmt(a.value), "Worth now"), figure(`${a.change >= 0 ? "+" : "−"}${fmt(Math.abs(a.change))}`, "In a year", a.change >= 0 ? "good" : "bad"))));
      body.append(group("Money", row("Paid", fmt(a.paid)), row("Upkeep a year", fmt(a.upkeep), { sub: a.upkeepParts.map(([k, v]) => `${k} ${fmt(v)}`).join(" · ") || null }), row("Tax a year", fmt(a.tax)),
        row(a.change >= 0 ? "Appreciation" : "Depreciation", `${(a.changeShare * 100).toFixed(1)}% a year`, { tone: a.change >= 0 ? "good" : "bad" })));
      body.append(group("Details", ...a.details.map(([k, v]) => row(k, typeof v === "number" ? fmt(v) : v ?? "—"))));
      const acts = [];
      if (a.at) acts.push(button("Show on the map", () => phone.show("maps", { focus: { x: a.at.x, z: a.at.z, label: a.name, kind: a.kind === "vehicle" ? "car" : a.kind === "home" ? "home" : "place" } }), "primary wide"));
      if (a.kind === "goods" && a.sku) acts.push(button("Sell it in the Shop", () => phone.show("shop", { sell: a.sku }), "wide"));
      if (a.kind === "home") acts.push(button("Sell this home", async () => { const r = await api.send("sell_home", { home: a.id }); api.notify(r.ok ? "Your home is sold." : r.error); st.open = null; draw(true); }, "danger wide"));
      if (acts.length) body.append(h("div", { style: "display:flex;flex-direction:column;gap:8px;margin-top:12px" }, ...acts));
      return;
    }
    const total = list.reduce((s, a) => s + a.value, 0), upkeep = list.reduce((s, a) => s + a.upkeep, 0);
    body.append(h("div", { className: "pcard" }, figure(fmt(total), "All you own"), h("div", { className: "pnote", style: "margin:6px 0 0" }, `${fmt(upkeep)} a year to keep it all: running costs, fees and tax`)));
    if (!list.length) { body.append(note("Nothing owned yet: a car, a home, a business or a good tool shows here with what it is worth.")); return; }
    const kinds = [["vehicle", "Vehicles"], ["home", "Homes"], ["building", "Buildings"], ["business", "Businesses"], ["goods", "Goods of value"]];
    for (const [k, title] of kinds) {
      const of = list.filter((a) => a.kind === k);
      if (!of.length) continue;
      body.append(group(title, ...of.map((a) => row(a.name, fmt(a.value), { icon: dot(a.kind), sub: `${a.under ? `${a.under} · ` : ""}${a.change >= 0 ? "+" : "−"}${fmt(Math.abs(a.change))} a year`, onclick: () => { st.open = a.id; draw(true); } }))));
    }
  }

  function job(body, p) {
    const fmt = api.fmt, j = p.job;
    if (!j) {
      body.append(note("No job yet. Jobs for you lists the openings near you that suit you best."));
      body.append(button("Jobs for you", () => { st.tab = "jobs"; draw(true); }, "primary wide"));
      return;
    }
    const spec = api.R.jobs.roles[j.role] || {}, me = api.me(), d = Math.hypot(j.place.x - me.x, j.place.z - me.z);
    const shifts = (spec.shifts || []).map(([a, b]) => `${String(a % 24).padStart(2, "0")}:00–${String(b % 24).padStart(2, "0")}:00`).join(" or ") || "any time";
    body.append(h("div", { className: "pcard" }, h("b", { style: "font-size:20px" }, j.title), h("div", { className: "pnote", style: "margin:2px 0 10px" }, api.placeName(j.place) || "your workplace"),
      h("div", { style: "display:flex;gap:16px" }, figure(`${fmt(j.pay)}/h`, "Pay"), figure(p.clocked ? "On shift" : "Off", "Now", p.clocked ? "good" : ""))));
    const exp = api.status().experience?.[j.role] || 0;
    body.append(group("The work", row("Shifts", shifts), row("Days", spec.days || "every day"), row("Shifts worked", String(exp)), row("Distance", metresText(d)),
      p.clocked?.task ? row("Now", p.clocked.task.label) : null));
    body.append(h("div", { style: "display:flex;flex-direction:column;gap:8px;margin-top:12px" },
      button("Directions to work", () => phone.show("maps", { focus: { x: j.place.x, z: j.place.z, label: `Work: ${j.title}`, kind: "shift" } }), "primary wide"),
      button("Quit the job", async (e) => { e.currentTarget.disabled = true; const r = await api.send("quit_job"); api.notify(r.ok ? `You have left your job as ${j.title.toLowerCase()}.` : r.error); draw(true); }, "danger wide")));
  }

  function jobs(body, p) {
    const fmt = api.fmt;
    const list = recommendJobs(api.R, api.status(), api.openings(), { now: api.now() });
    if (!list.length) { body.append(note("No one is hiring near you just now.")); return; }
    body.append(note("Hiring near you, best for you first: pay, distance, what you have done before and what your record allows."));
    for (const o of list.slice(0, 20)) {
      const apply = o.yours ? h("span", { className: "pnote" }, "Your job")
        : button(p.job ? "Switch" : "Apply", async (e) => {
          e.currentTarget.disabled = true;
          const r = await api.send("apply_job", { role: o.role, place: api.placeArg(o.place) });
          api.notify(r.ok ? `Applied: the interviewer at ${o.label} has written to you in Messages.` : r.error);
          if (r.ok) phone.show("messages", { tab: "npc", thread: r.thread });
          else draw(true);
        }, "pill primary");
      body.append(h("section", { className: "pcard" },
        h("div", { style: "display:flex;justify-content:space-between;gap:10px;align-items:baseline" }, h("b", { style: "font-size:18px" }, o.title), h("b", { style: "color:#30d158" }, `${fmt(o.pay)}/h`)),
        h("div", { className: "pnote", style: "margin:2px 0 6px" }, `${o.label} · ${metresText(o.d)} · ${o.hours}`),
        o.fit.length ? h("div", { style: "font-size:14px;color:#64d2ff;margin-bottom:4px" }, o.fit.join(" · ")) : null,
        h("ul", { style: "margin:0 0 8px 18px;padding:0;font-size:14px;color:#c7c7cc" }, ...o.needs.map((n) => h("li", {}, n))),
        h("div", { style: "display:flex;gap:8px" }, apply, button("Map", () => phone.show("maps", { focus: { x: o.place.x, z: o.place.z, label: `${o.title} at ${o.label}`, kind: "interview" } }), "pill"))));
    }
  }

  return {
    show(el, opts = {}) { st.el = el; if (opts.tab) st.tab = opts.tab; st.sig = ""; draw(true); },
    hide() { st.el = null; },
    draw,
    back() { if (st.open) { st.open = null; draw(true); return true; } return false; },
  };
}
