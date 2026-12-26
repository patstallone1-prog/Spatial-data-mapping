// Out of Finances (docs/city/phone.mjs PARTS): what you own and what it is worth (assets-book.mjs: the market value, what you paid,
// the upkeep and tax a year, and how the value moves in a year), each one's page with where it
// is; your job (its pay, shifts, the way there, quitting) with the hours you have worked and the
// next bonus; and Jobs -- who needs people now (careers.mjs jobBoard), the best fits first, each
// with what it pays, how far it is, the hours it asks for and how many you have. Nobody is
// interviewed: you go to the place and start (docs/150).

import { button, figure, group, h, header, note, row, segments } from "./ui.mjs";
import { assetBook } from "./assets-book.mjs";
import { bestRung, familyName, hoursAll, hoursText, jobBoard, nextMilestone, nextRung, rungOf } from "../careers.mjs";
import { metresText } from "./routes.mjs";
import { cashAccount } from "../wallet.mjs";

const TABS = [["owned", "Owned"], ["job", "Your job"], ["jobs", "Jobs"]];
const ICON = { vehicle: ["🚗", "#636366"], home: ["⌂", "#ff9f0a"], building: ["▦", "#5e5ce6"], business: ["€", "#30a14e"], goods: ["◆", "#0a84ff"] };

export function createApp(phone) {
  const { api } = phone;
  const st = { el: null, tab: "owned", open: null, sig: "" };
  const dot = (kind) => { const [g, c] = ICON[kind] || ICON.goods; return h("span", { className: "dot", style: `background:${c}` }, g); };

  function signature() {
    const p = api.player(), w = api.world();
    if (!p || !w) return "none";
    return [st.tab, st.open, w.ledger.balance(p.account) + w.ledger.balance(cashAccount(p.account)), p.job?.role, p.job?.place?.id, p.job?.title, Boolean(p.clocked), Math.floor((p.career?.total || 0) / 360_000), Object.keys(p.inventory || {}).length, st.tab === "jobs" ? Math.floor(api.me().x / 40) + "," + Math.floor(api.me().z / 40) : ""].join("|");
  }
  function draw(force = false) {
    if (!st.el) return;
    const sig = signature();
    if (!force && sig === st.sig) return;
    st.sig = sig;
    const p = api.player(), w = api.world();
    const body = h("div", { className: "pscroll" });
    const back = st.open ? () => { st.open = null; draw(true); } : () => phone.show("finances");
    st.el.replaceChildren(header(st.open ? "What it is" : "Own and work", { back }), body);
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

  const days = (spec) => ({ weekdays: "Monday to Friday", mon_sat: "Monday to Saturday", tue_sat: "Tuesday to Saturday", three_days: "Three days a week" })[spec.days] || "Every day";
  const clockText = (list) => (list || []).map(([a, b]) => `${String(a % 24).padStart(2, "0")}:00–${String(b % 24).padStart(2, "0")}:00`).join(" or ") || "any time";
  const meter = (share) => h("div", { style: "height:6px;border-radius:3px;background:rgba(255,255,255,.14);overflow:hidden;margin-top:6px" }, h("div", { style: `height:100%;border-radius:3px;background:#30d158;width:${Math.round(Math.max(0, Math.min(1, share)) * 100)}%` }));

  //: The hours you have worked: in all and in each line of work, and the bonus they are on the way to.
  function hoursCard(career) {
    const fmt = api.fmt, m = nextMilestone(api.R, career), lines = Object.entries(career?.ms || {}).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    return [h("div", { className: "pcard" }, figure(`${hoursText(hoursAll(career))} h`, "Worked in all"),
      m ? h("div", { style: "margin-top:10px;font-size:14px" }, `Next bonus: ${fmt(m.pay)} at ${m.hours.toLocaleString("en-US")} hour${m.hours === 1 ? "" : "s"}`, meter(m.share)) : h("div", { className: "pnote", style: "margin:8px 0 0" }, "Every bonus earned: a thousand hours worked.")),
      lines.length ? group("Hours by line of work", ...lines.map(([family, v]) => row(familyName(api.R, family).replace(/^./, (c) => c.toUpperCase()), `${hoursText(v / 3_600_000)} h`))) : null].filter(Boolean);
  }

  function job(body, p) {
    const fmt = api.fmt, j = p.job, career = api.status().career;
    if (!j) {
      body.append(note("No job yet. Jobs lists who needs people now; go to one and start."));
      body.append(button("See the jobs", () => { st.tab = "jobs"; draw(true); }, "primary wide"), ...hoursCard(career));
      return;
    }
    const spec = api.R.jobs.roles[j.role] || {}, me = api.me(), d = Math.hypot(j.place.x - me.x, j.place.z - me.z);
    body.append(h("div", { className: "pcard" }, h("b", { style: "font-size:20px" }, j.title), h("div", { className: "pnote", style: "margin:2px 0 10px" }, api.placeName(j.place) || "your workplace"),
      h("div", { style: "display:flex;gap:16px" }, figure(`${fmt(j.pay)}/h`, "Pay"), figure(p.clocked ? "On shift" : "Off", "Now", p.clocked ? "good" : ""))));
    // The next rung in this line: what it pays and how far off it is (one your hours reach already
    // is yours the next time you go in).
    const up = j.business ? null : nextRung(api.R, career, j.role), now = rungOf(api.R, j), best = j.business ? null : bestRung(api.R, career, j.role);
    const rel = api.status().reliability;
    body.append(group("The work", row("Shifts", clockText(spec.shifts)), row("Days", days(spec)), rel ? row("Shifts worked", `${rel.shifts}, ${rel.on_time} on time`) : null, row("Distance", metresText(d)),
      p.clocked?.task ? row("Now", p.clocked.task.label) : null));
    if (best && best.pay > now.pay) body.append(h("div", { className: "pcard" }, h("div", { style: "display:flex;justify-content:space-between;gap:10px" }, h("b", {}, `You have the hours: ${best.title}`), h("b", { style: "color:#30d158" }, `${fmt(Math.max(best.pay, j.pay))}/h`)),
      h("div", { className: "pnote", style: "margin:2px 0 0" }, "Yours the next time you start work here.")));
    if (up && up.rung.pay > now.pay) body.append(h("div", { className: "pcard" }, h("div", { style: "display:flex;justify-content:space-between;gap:10px" }, h("b", {}, `Next: ${up.rung.title}`), h("b", { style: "color:#30d158" }, `${fmt(up.rung.pay)}/h`)),
      h("div", { className: "pnote", style: "margin:2px 0 0" }, `${hoursText(up.unmet.have)} of ${up.unmet.need} hours of ${up.unmet.what}`), meter(up.unmet.have / up.unmet.need)));
    body.append(...hoursCard(career));
    body.append(h("div", { style: "display:flex;flex-direction:column;gap:8px;margin-top:12px" },
      button("Directions to work", () => phone.show("maps", { focus: { x: j.place.x, z: j.place.z, label: `Work: ${j.title}`, kind: "shift" } }), "primary wide"),
      button("Quit the job", async (e) => { e.currentTarget.disabled = true; const r = await api.send("quit_job"); api.notify(r.ok ? `You have left your job as ${j.title.toLowerCase()}.` : r.error); draw(true); }, "danger wide")));
  }

  //: One opening: what it is and pays, where, what it asks for and how you stand, and the way there.
  function opening(o) {
    const fmt = api.fmt, near = o.d <= api.R.jobs.workplace_reach_m;
    const asks = o.need ? `Asks for ${o.need.hours} hours of ${o.need.what}: you have ${hoursText(o.need.have)}` : "No experience asked for";
    const start = near && o.qualifies && !o.yours ? button("Start work", async (e) => {
      e.currentTarget.disabled = true;
      phone.close();
      await api.startWork(o.place, o.opening ? { opening: o.opening } : { role: o.role, rank: o.rank });
    }, "pill primary") : null;
    return h("section", { className: "pcard" },
      h("div", { style: "display:flex;justify-content:space-between;gap:10px;align-items:baseline" }, h("b", { style: "font-size:18px" }, o.title), h("b", { style: `color:${o.qualifies ? "#30d158" : "#8e8e93"};white-space:nowrap` }, `${fmt(o.pay)}/h`)),
      h("div", { className: "pnote", style: "margin:2px 0 6px" }, `${o.label} · ${metresText(o.d)}${o.open > 1 ? ` · ${o.open} places` : ""}`),
      h("div", { style: `font-size:14px;color:${o.qualifies ? "#c7c7cc" : "#ff9f0a"}` }, o.qualifies || o.need ? `${o.qualifies ? "✓ " : ""}${asks}` : "", !o.qualifies && o.need ? meter(o.need.have / o.need.hours) : null),
      !o.qualifies && !o.need ? h("div", { style: "font-size:14px;color:#ff9f0a" }, o.why) : null,
      o.fit.length && o.qualifies ? h("div", { style: "font-size:14px;color:#64d2ff;margin-top:2px" }, o.fit.join(" · ")) : null,
      o.start && o.portal ? h("div", { style: "font-size:14px;color:#c7c7cc;margin-top:4px" }, `${o.qualifies ? "Your hours start you there as" : "You could start there now as"} ${o.start.title.toLowerCase()}, ${fmt(o.start.pay)}/h.`) : null,
      h("div", { className: "pnote", style: "margin:4px 0 8px" }, !o.qualifies && !(o.start && o.portal) ? "" : o.portal ? "Go in at its door as an employee to start." : near ? "You are here: start when you like." : "Go there, and start from here or the door."),
      h("div", { style: "display:flex;gap:8px;align-items:center" }, o.yours ? h("span", { className: "pnote", style: "margin:0" }, "Your job") : start,
        button("Show on the map", () => phone.show("maps", { focus: { x: o.place.x, z: o.place.z, label: `${o.title} at ${o.label}`, kind: "job" } }), start ? "pill" : "pill primary")));
  }
  function jobs(body) {
    const list = jobBoard(api.R, api.status(), api.openings(), { now: api.now() });
    if (!list.length) { body.append(note("Nobody near you needs people just now. The list changes from day to day.")); return; }
    body.append(note("Who needs people now. No interviews: go there and start. Better-paid work asks for hours in its line."));
    const part = (title, group, most) => {
      const of = list.filter((o) => o.group === group);
      if (!of.length) return;
      body.append(h("h3", { style: "margin:16px 4px 6px;font-size:15px;color:#8e8e93" }, title), ...of.slice(0, most).map(opening));
      if (of.length > most) body.append(note(`And ${of.length - most} more.`));
    };
    part("Your job", "yours", 1);
    part("Best for you", "top", 3);
    part("Open to you", "open", 15);
    part("With more hours", "later", 12);
  }

  return {
    show(el, opts = {}) { st.el = el; if (opts.tab) st.tab = opts.tab; st.sig = ""; draw(true); },
    hide() { st.el = null; },
    draw,
    back() { if (st.open) { st.open = null; draw(true); return true; } return false; },
  };
}
