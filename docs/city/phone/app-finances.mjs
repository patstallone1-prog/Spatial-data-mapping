// Finances: all of your money in one place (docs/155). At the top, the figures that matter: your
// Kerbcard, the cash on you, your credit score, what you owe, what you are worth. Under them what you
// own that is worth something, your debts and their next payments, your bills and fines (paid or
// contested from here), the month's money in and out, and the last of it line by line. Its other
// pages: borrowing, every cash machine in the city on a map (atm-map.mjs), your taxes, and a fine
// contested.
//
// The figures are figures.mjs's (tested); this file only lays them out. The world keeps a day's
// figure each game day (phone-world.mjs p.money_days) for the graph and the month.

import { bars, button, group, h, header, lineChart, note, row, segments, whenText } from "./ui.mjs";
import { billsSummary, dayOf, debtSummary, monthSummary, netWorth, shortMoney, worthSeries } from "./figures.mjs";
import { chargesOf } from "../joined-case.mjs";
import { cashAccount, entryOf, purseOf } from "../wallet.mjs";
import { assetBook } from "./assets-book.mjs";
import { atmMap } from "./atm-map.mjs";

const SPANS = [["7", "Week"], ["30", "Month"], ["62", "2 months"]];
const CSS = `
#kb-phone .fcard{position:relative;display:flex;flex-direction:column;justify-content:space-between;min-height:132px;padding:16px 18px;border-radius:18px;background:linear-gradient(135deg,#1f6feb,#0b2f6b 70%);box-shadow:0 8px 22px rgba(0,0,0,.35)}
#kb-phone .fcard small{font-size:14px;opacity:.85}#kb-phone .fcard b{display:block;margin-top:2px;font:700 32px/1.1 -apple-system,system-ui,sans-serif;font-variant-numeric:tabular-nums}
#kb-phone .fcard .who{display:flex;justify-content:space-between;align-items:end;font-size:14px;opacity:.9}#kb-phone .fcard .who i{font:800 18px/1 -apple-system,system-ui,sans-serif;font-style:normal}
#kb-phone .fstats{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:10px 0 4px}
#kb-phone .fstat{display:block;min-width:0;padding:12px 14px;border:0;border-radius:14px;background:#1c1c1e;color:inherit;font:inherit;text-align:left}
#kb-phone button.fstat{cursor:pointer}
#kb-phone .fstat small{display:block;color:#a1a1a8;font-size:13px}#kb-phone .fstat b{display:block;margin:2px 0;font:700 21px/1.2 -apple-system,system-ui,sans-serif;font-variant-numeric:tabular-nums}
#kb-phone .fstat span{display:block;color:#8e8e93;font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#kb-phone .fstat.wide{grid-column:1/-1}#kb-phone .fstat .good{color:#30d158}#kb-phone .fstat .bad{color:#ff6961}#kb-phone .fstat .go{color:#4da3ff}`;

export function createApp(phone) {
  const { api } = phone, doc = globalThis.document;
  if (!doc.getElementById("kb-phone-finances-css")) doc.head.append(h("style", { id: "kb-phone-finances-css", textContent: CSS }));
  const st = { el: null, span: "30", sig: "", page: "main", bill: null, map: null };

  function signature() {
    const p = api.player(), w = api.world();
    if (!p || !w) return "none";
    return [w.ledger.balance(p.account), w.ledger.balance(cashAccount(p.account)), w.billing.owed(p.account), (p.money_days || []).length, (p.loans || []).length, p.job?.title, w.ledger.seq, st.span, st.page].join("|");
  }
  const go = (page, more = {}) => { leave(); Object.assign(st, { page }, more); draw(true); };
  //: The page now up let go: the city's side panel given back, the map's drawing stopped.
  function leave() { if (st.page === "borrow" || st.page === "contest") api.sideOut(); st.map?.stop(); st.map = null; }

  function draw(force = false) {
    if (!st.el) return;
    if (st.page === "atms") { if (force) drawAtms(); else st.map?.tick(); return; }
    const sig = signature();
    if (!force && sig === st.sig) return;
    st.sig = sig;
    if (st.page === "borrow") { if (force) drawSide("Borrow", "online", { cat: "loans" }); return; }
    if (st.page === "contest") { if (force) drawSide("Contest it", "contest", { bill: st.bill }); return; }
    const scroller = st.el.querySelector(".pscroll"), keepAt = scroller && !force ? scroller.scrollTop : 0;
    const p = api.player(), w = api.world(), body = h("div", { className: "pscroll" });
    if (st.page === "credit") { st.el.replaceChildren(header("Credit score", { back: () => go("main") }), body); if (p && w) credit(body, w, p); return; }
    if (st.page === "taxes") { st.el.replaceChildren(header("Taxes", { back: () => go("main") }), body); if (p && w) taxes(body, w, p); return; }
    st.el.replaceChildren(header("Finances", { back: () => phone.home() }), body);
    if (!p || !w) { body.append(note("Setting up your place in the city…")); return; }
    main(body, w, p);
    requestAnimationFrame(() => { const s = st.el?.querySelector(".pscroll"); if (s) s.scrollTop = keepAt; });
  }

  const stat = (label, value, sub, { tone = "", onclick = null, wide = false } = {}) => h(onclick ? "button" : "div", { type: onclick ? "button" : undefined, className: `fstat${wide ? " wide" : ""}`, onclick },
    h("small", {}, label), h("b", { className: tone }, value), sub ? h("span", { className: onclick ? "go" : "" }, sub) : null);

  function main(body, w, p) {
    const R = api.R, fmt = api.fmt, status = api.status(), worth = netWorth(R, status, p.loans), now = api.now(), today = dayOf(now);
    const purse = purseOf(w.ledger, p.account), rep = w.creditReport ? w.creditReport(p.id) : null;
    const debt = debtSummary(rep, status.businesses || []), bills = billsSummary(w.billing.open(p.account), now);
    const days = p.money_days || [], series = worthSeries(days, today, Number(st.span));
    const first = series[0]?.net ?? worth.net, change = worth.net - first;

    // ---- the figures that matter
    body.append(h("div", { className: "fcard" }, h("div", {}, h("small", {}, "Kerbcard balance"), h("b", {}, fmt(purse.card))),
      h("div", { className: "who" }, h("span", {}, p.name || "You"), h("i", {}, "Kerbcard"))));
    body.append(h("div", { className: "fstats" },
      stat("Cash on you", fmt(purse.cash), "Pay it in at a machine", { onclick: () => go("atms") }),
      stat("Credit score", rep ? String(rep.score) : "—", rep?.band || null, { onclick: () => go("credit"), tone: !rep ? "" : rep.score >= 700 ? "good" : rep.score < 580 ? "bad" : "" }),
      stat("Total debt", fmt(worth.owing), debt.next ? `Next: ${fmt(debt.next.amount)} ${whenText(debt.next.at, now)}` : worth.owing ? "Bills to pay, below" : "Nothing owed", { tone: worth.owing ? "bad" : "" }),
      stat("Net worth", fmt(worth.net), series.length > 1 ? `${change >= 0 ? "+" : "−"}${fmt(Math.abs(change))} in ${series.length - 1} day${series.length === 2 ? "" : "s"}` : "what you have and own, less what you owe", { tone: worth.net < 0 ? "bad" : "" })));
    body.append(note(`Shops take cash first, at no charge. If the cash does not cover it all, your Kerbcard pays, with a ${pct(R.wallet.card_fee)} fee. Wasted or arrested, you lose the cash on you and never the card.`));

    // ---- what you own
    const book = assetBook(R, status, { chain: api.chain(), year: api.year(), laws: w.laws || {}, now }).sort((a, b) => b.value - a.value);
    body.append(group("Significant assets", ...(book.length ? book.slice(0, 5).map((a) => row(a.name, fmt(a.value), { sub: a.under || null, onclick: () => phone.show("assets", { tab: "owned" }) })) : [row("No car, home or business of your own yet", null)]),
      ...(book.length > 5 ? [row(`All ${book.length}`, null, { onclick: () => phone.show("assets", { tab: "owned" }) })] : []), ...(worth.tolls ? [row("FasTrak, prepaid", fmt(worth.tolls))] : [])));

    const j = p.job;
    body.append(group("Your work", row(j ? j.title : "No job yet", j ? `${fmt(j.pay)}/h` : null, { sub: j ? api.placeName(j.place) || "your workplace" : "Who needs people now is under Jobs", onclick: () => phone.show("assets", { tab: j ? "job" : "jobs" }) }), row("Jobs", null, { sub: "who needs people now", onclick: () => phone.show("assets", { tab: "jobs" }) })));

    // ---- bills and fines, then debts
    const pay = (b) => button(`Pay ${fmt(b.owed)}`, async (e) => {
      e.stopPropagation(); e.currentTarget.disabled = true;
      const r = await api.send("pay_bill", { bill: b.id });
      api.notify(r.ok ? `Paid from your Kerbcard: ${b.what}, ${fmt(b.owed)}.` : r.error);
      draw(true);
    }, "pill primary");
    const contests = new Set([...(w.cases?.values() || [])].filter((c) => !c.closed && !c.verdict).flatMap((c) => chargesOf(c).map((q) => q.bill)));
    for (const g of bills.groups) body.append(group(`${g.group} · ${fmt(g.total)}`, ...g.items.flatMap((b) => [
      row(cap(b.what), pay(b), { sub: `${b.due !== null ? (b.overdue ? `overdue, was due ${whenText(b.due, now)}` : `due ${whenText(b.due, now)}`) : "due now"}${b.stage ? ` · reminder ${b.stage}` : ""}`, tone: b.overdue ? "bad" : "" }),
      ...(contests.has(b.id) ? [row("Think it is wrong? Contest it", null, { onclick: () => go("contest", { bill: b.id }) })] : [])])));
    if (!bills.groups.length) body.append(group("Bills and fines", row("Nothing to pay", "✓", { tone: "good" })));
    const payOff = (l) => button(`Pay off ${fmt(l.owed)}`, async (e) => {
      e.currentTarget.disabled = true;
      const r = await api.send("repay_loan", { loan: l.id });
      api.notify(r.ok ? `${l.name} paid off, from your Kerbcard.` : r.error);
      draw(true);
    }, "pill");
    const debtRows = debt.loans.map((l) => row(l.name, l.kind === "loan" ? payOff(l) : fmt(l.owed), { sub: [l.rate !== null ? `${(l.rate * 100).toFixed(1)}% a year` : null, l.monthly ? `${fmt(l.monthly)} a month` : null, l.left ? `${l.left} payments left` : null, l.next ? `next ${whenText(l.next, now)}` : null].filter(Boolean).join(" · ") || null }));
    debtRows.push(row("Borrow", null, { sub: "the online lender's loans (the banks lend in person, for less)", onclick: () => go("borrow") }));
    body.append(group(debt.total ? `Loans · ${fmt(debt.total)}` : "Loans and credit", ...debtRows));

    // ---- worth over time, the month, the last of it
    body.append(h("section", { className: "pgroup" }, h("h3", {}, "Net worth over time"), h("div", { className: "pcard" }, segments(SPANS, st.span, (k) => { st.span = k; draw(true); }),
      lineChart([...series.map((d) => ({ label: dayLabel(d.day, today), value: d.net })), ...(series.length && series[series.length - 1].day === today ? [] : [{ label: "now", value: worth.net }])],
        { fmt: (v) => shortMoney(v, R.money(1), currency(R)), colour: change >= 0 ? "#30d158" : "#ff453a", label: "Net worth over time" }),
      series.length < 2 ? note("A point a game day: the graph fills as the days go by.") : null)));
    const m = monthSummary(days, today, 30);
    body.append(group("The past month", row("Money in", fmt(m.totalIn), { tone: m.totalIn ? "good" : "" }), row("Money out", fmt(m.totalOut), { tone: m.totalOut ? "bad" : "" }),
      row("Left over", `${m.net >= 0 ? "+" : "−"}${fmt(Math.abs(m.net))}`, { tone: m.net < 0 ? "bad" : "good", sub: m.days ? `over ${m.days} game day${m.days === 1 ? "" : "s"}` : null })));
    if (m.in.length) body.append(group("Earned", h("div", {}, bars(m.in.slice(0, 7), { fmt, colour: "#30d158" }))));
    if (m.out.length) body.append(group("Spent", h("div", {}, bars(m.out.slice(0, 9), { fmt, colour: "#ff9f0a" }))));
    const recent = [];
    for (let i = w.ledger.journal.length - 1; i >= 0 && recent.length < 12; i -= 1) { const x = entryOf(w.ledger.journal[i], p.account); if (x) recent.push([w.ledger.journal[i], x]); }
    if (recent.length) body.append(group("Lately", ...recent.map(([e, x]) => row(cap(String(e.memo || e.kind).replace(/^(mint|burn|bill):/, "").replace(/_/g, " ")).slice(0, 60), `${x.amount >= 0 ? "+" : "−"}${fmt(Math.abs(x.amount))}`,
      { tone: x.amount > 0 ? "good" : "", sub: [x.how === "cash" ? "Cash" : x.how === "card" ? "Kerbcard" : "Cash to Kerbcard", x.fee ? `${fmt(x.fee)} fee` : null, whenText(e.at, now)].filter(Boolean).join(" · ") }))));
    body.append(group("More", row("Cash machines", null, { sub: "every one in San Francisco, on a map", onclick: () => go("atms") }), row("Taxes", null, { sub: `earned this year ${fmt(status.ytd?.wages || 0)}, held back ${fmt(status.ytd?.withheld || 0)}`, onclick: () => go("taxes") })));
  }

  //: The score, what it is made of, and what is on file against you.
  function credit(body, w, p) {
    const rep = w.creditReport(p.id);
    body.append(h("div", { className: "fstats" }, stat("Your score, of 850", String(rep.score), rep.band, { wide: true, tone: rep.score >= 700 ? "good" : rep.score < 580 ? "bad" : "" })),
      group("What it is made of", ...rep.factors.map((f) => row(f.label, `${Math.round(f.value * 100)}%`, { sub: f.text, tone: f.value >= 0.8 ? "good" : f.value < 0.5 ? "bad" : "" }))),
      rep.marks.length ? group("On file", ...rep.marks.map((m) => row(cap(m.kind), m.what))) : note("Nothing on file against you."),
      note("Pay bills and loans on time and owe little of what you could, and it climbs. A better score borrows for less."));
  }
  function taxes(body, w, p) {
    const s = w.taxSummary(p.id), fmt = api.fmt;
    body.append(group(`This year, ${s.year}`, row("Wages", fmt(s.wages)), row("Held back so far", fmt(s.withheld))),
      group("Owed on the year", row("Federal income tax", fmt(s.income.federal)), row("California income tax", fmt(s.income.state)), row("Social Security", fmt(s.payroll.social)), row("Medicare", fmt(s.payroll.medicare)), row("State disability insurance", fmt(s.payroll.disability))),
      note("Taken from your wages before they reach your Kerbcard. Sales tax is on the till's total. The rates where you stand, and the city's votes on them, are on your profile."));
  }
  //: Every cash machine in the city.
  function drawAtms() {
    const host = h("div", { style: "display:flex;flex-direction:column;flex:1;min-height:0" });
    st.el.replaceChildren(header("Cash machines", { back: () => go("main") }), host);
    st.map = atmMap(phone, host);
  }
  //: One of the city's own side panels (the online lender, a fine contested) inside the phone.
  function drawSide(title, kind, props) {
    const host = h("div", { className: "pscroll kb-side" });
    st.el.replaceChildren(header(title, { back: () => go("main") }), host);
    api.sideInto(host, kind, props);
  }
  return {
    show(el, opts = {}) { st.el = el; st.sig = ""; st.page = ["atms", "taxes", "borrow", "credit"].includes(opts?.page) ? opts.page : "main"; draw(true); },
    hide() { leave(); st.page = "main"; st.el = null; },
    draw,
    back() { if (st.page !== "main") { go("main"); return true; } return false; },
  };
}
const pct = (x) => `${Math.round(x * 1000) / 10}%`;
const cap = (t) => String(t).charAt(0).toUpperCase() + String(t).slice(1);
const currency = (R) => (R.currency?.symbol || (String(R.fmt?.(100) || "$").match(/^[^\d−-]+/)?.[0] ?? "$"));
function dayLabel(day, today) {
  const ago = today - day;
  return ago === 0 ? "today" : `${ago}d ago`;
}
