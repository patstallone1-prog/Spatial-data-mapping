// Finances: what you are worth, over time (the world keeps a day's figure each game day:
// phone-world.mjs p.money_days); the past game month's money in and out by kind; what you owe
// and when the next payment falls, at what rates; your bills and fines, each paid from here; and
// your credit score. Borrowing opens the city's online lender (finance-panels.mjs) in the phone.
//
// The figures are figures.mjs's (tested); this file only lays them out.

import { bars, button, figure, group, h, header, lineChart, note, row, segments, whenText } from "./ui.mjs";
import { billsSummary, dayOf, debtSummary, monthSummary, netWorth, shortMoney, worthSeries } from "./figures.mjs";

const SPANS = [["7", "Week"], ["30", "Month"], ["62", "2 months"]];

export function createApp(phone) {
  const { api } = phone;
  const st = { el: null, span: "30", sig: "", page: "main", scroll: 0 };

  function signature() {
    const p = api.player(), w = api.world();
    if (!p || !w) return "none";
    return [w.ledger.balance(p.account), w.billing.owed(p.account), (p.money_days || []).length, (p.loans || []).length, st.span, st.page].join("|");
  }
  function draw(force = false) {
    if (!st.el) return;
    const sig = signature();
    if (!force && sig === st.sig) return;
    st.sig = sig;
    const scroller = st.el.querySelector(".pscroll");
    const keepAt = scroller ? scroller.scrollTop : 0;
    if (st.page === "borrow") { drawBorrow(); return; }
    const p = api.player(), w = api.world(), R = api.R, fmt = api.fmt;
    const body = h("div", { className: "pscroll" });
    st.el.replaceChildren(header("Finances", { back: () => phone.home() }), body);
    if (!p || !w) { body.append(note("Setting up your place in the city…")); return; }
    const status = api.status(), worth = netWorth(R, status), now = api.now(), today = dayOf(now);
    const days = p.money_days || [];
    const series = worthSeries(days, today, Number(st.span));
    const first = series[0]?.net ?? worth.net, change = worth.net - first;
    // The figure and its graph.
    body.append(h("div", { className: "pcard" },
      figure(fmt(worth.net), "Net worth", worth.net < 0 ? "bad" : ""),
      series.length > 1 ? h("p", { className: "pnote", style: `margin:4px 0 0;color:${change >= 0 ? "#30d158" : "#ff453a"}` }, `${change >= 0 ? "▲" : "▼"} ${fmt(Math.abs(change))} in ${series.length - 1} day${series.length === 2 ? "" : "s"}`) : null,
      segments(SPANS, st.span, (k) => { st.span = k; draw(true); }),
      lineChart([...series.map((d) => ({ label: dayLabel(d.day, today), value: d.net })), ...(series.length && series[series.length - 1].day === today ? [] : [{ label: "now", value: worth.net }])],
        { fmt: (v) => shortMoney(v, R.money(1), currency(R)), colour: change >= 0 ? "#30d158" : "#ff453a", label: "Net worth over time" }),
      series.length < 2 ? note("A point a game day: the graph fills as the days go by.") : null));
    body.append(group("What makes it up",
      row("Cash", fmt(worth.cash), { sub: "your account and FasTrak" }),
      row("What you own", fmt(worth.owned), { sub: "cars, homes, buildings, businesses", onclick: () => phone.show("assets") }),
      row("What you owe", fmt(worth.owing), { tone: worth.owing ? "bad" : "" })));
    // The month.
    const m = monthSummary(days, today, 30);
    const unit = (v) => fmt(v);
    body.append(h("section", { className: "pgroup" }, h("h3", {}, "The past month"),
      h("div", { className: "pcard", style: "margin:0;display:flex;justify-content:space-between;gap:10px" },
        figure(fmt(m.totalIn), "In", "good"), figure(fmt(m.totalOut), "Out", m.totalOut ? "bad" : ""), figure(`${m.net >= 0 ? "+" : "−"}${fmt(Math.abs(m.net))}`, "Left over", m.net < 0 ? "bad" : ""))));
    if (m.in.length) body.append(group("Earned", h("div", {}, bars(m.in.slice(0, 7), { fmt: unit, colour: "#30d158" }))));
    if (m.out.length) body.append(group("Spent", h("div", {}, bars(m.out.slice(0, 9), { fmt: unit, colour: "#ff9f0a" }))));
    if (!m.in.length && !m.out.length) body.append(note("Nothing in or out yet this month (counted from the day you arrived, a game day at a time)."));
    // Debts.
    const rep = w.creditReport ? w.creditReport(p.id) : null;
    const debt = debtSummary(rep, status.businesses || []);
    const debtRows = [row("Total owed", fmt(debt.total), { tone: debt.total ? "bad" : "" })];
    if (debt.next) debtRows.push(row("Next payment", fmt(debt.next.amount), { sub: `${debt.next.what}, ${whenText(debt.next.at, now)}` }));
    if (debt.monthly) debtRows.push(row("Each month", fmt(debt.monthly)));
    for (const l of debt.loans) debtRows.push(row(l.name, fmt(l.owed), { sub: [l.rate !== null ? `${(l.rate * 100).toFixed(1)}% a year` : null, l.monthly ? `${fmt(l.monthly)} a month` : null, l.left ? `${l.left} payments left` : null, l.missed ? `${l.missed} missed` : null].filter(Boolean).join(" · "), tone: l.missed ? "bad" : "" }));
    if (rep) debtRows.push(row("Credit score", `${rep.score}${rep.band ? ` · ${rep.band}` : ""}`, { sub: (rep.reasons || []).slice(0, 2).map((r) => r.text || r).join("; ") || null, tone: rep.score >= 700 ? "good" : rep.score < 580 ? "bad" : "" }));
    debtRows.push(row("Borrow", null, { sub: "the online lender's loans (the banks lend in person, for less)", onclick: () => { st.page = "borrow"; draw(true); } }));
    body.append(group("Debts", ...debtRows));
    // Bills and fines.
    const bills = billsSummary(w.billing.open(p.account), now);
    if (!bills.groups.length) body.append(group("Bills and fines", row("Nothing owed", "✓", { tone: "good" })));
    for (const g of bills.groups) {
      body.append(group(`${g.group} · ${fmt(g.total)}`, ...g.items.map((b) => {
        const pay = button(`Pay ${fmt(b.owed)}`, async (e) => {
          e.stopPropagation(); e.currentTarget.disabled = true;
          const r = await api.send("pay_bill", { bill: b.id });
          api.notify(r.ok ? `Paid: ${b.what}, ${fmt(b.owed)}.` : r.error);
          draw(true);
        }, "pill primary");
        return row(cap(b.what), pay, { sub: `${b.due !== null ? (b.overdue ? `overdue, was due ${whenText(b.due, now)}` : `due ${whenText(b.due, now)}`) : "due now"}${b.stage ? ` · reminder ${b.stage}` : ""}`, tone: b.overdue ? "bad" : "" });
      })));
    }
    if (bills.groups.length) body.append(note("A fine you think wrong can be contested at the court: You › Bills on your profile."));
    requestAnimationFrame(() => { const s = st.el?.querySelector(".pscroll"); if (s) s.scrollTop = keepAt; });
  }
  //: The online lender, drawn by finance-panels.mjs inside the phone.
  function drawBorrow() {
    const host = h("div", { className: "pscroll kb-side" });
    st.el.replaceChildren(header("Borrow", { back: () => { api.sideOut(); st.page = "main"; draw(true); } }), host);
    api.sideInto(host, "online", { cat: "loans" });
  }
  return {
    show(el) { st.el = el; st.sig = ""; draw(true); },
    hide() { if (st.page === "borrow") api.sideOut(); st.page = "main"; st.el = null; },
    draw,
    back() { if (st.page !== "main") { api.sideOut(); st.page = "main"; draw(true); return true; } return false; },
  };
}
const cap = (t) => String(t).charAt(0).toUpperCase() + String(t).slice(1);
const currency = (R) => (R.currency?.symbol || (String(R.fmt?.(100) || "$").match(/^[^\d−-]+/)?.[0] ?? "$"));
function dayLabel(day, today) {
  const ago = today - day;
  return ago === 0 ? "today" : `${ago}d ago`;
}
