// The Finances app's figures: what you are worth, day by day; what came in and went out over the
// past game month, by kind; what you owe, the next payment and each loan's rate; the bills, fines,
// tolls and rent still open. Pure: the world fills ``p.money_days`` (phone-world.mjs), the phone
// draws what these return. Money in minor units (cents), as the ledger keeps it.
//
// Tested in tests/city_phone_figures.test.mjs.

const DAY = 86_400_000;

//: What a ledger entry was, as a person reads their bank statement: [category, "in" | "out"
//: hint]. The entry's kind and memo say it (world.mjs, credit.mjs, commerce.mjs, enterprise.mjs
//: post them); the sign of your line says which way it went.
const CATEGORY_RULES = [
  [/^atm_deposit$/, "Card and machine fees"],
  [/^lost_cash$/, "Cash lost"],
  [/^wage$|wages|npc_wage|payroll|juror_fee|gig|tip|public_contract/, "Work"],
  [/^resale$|business_sale|sale$|external_trade/, "Selling"],
  [/owner_draw|owner_funds|business|licence|headhunter/, "Business"],
  [/bank_loan|^loan$|repay|mortgage/, "Loans"],
  [/^rent$|lease|deposit|closing|transfer_tax|home/, "Housing"],
  [/fare|taxi|bus|toll|fastrak|parking|meter|fuel|vehicle/, "Getting about"],
  [/court_fine|^bill:(speed|parking|hov|theft|toll|fine|court)|fine|restitution|expungement|retainer/, "Fines and law"],
  [/^bill:/, "Bills"],
  [/sales_tax|tax/, "Taxes"],
  [/purchase|checkout|online|buy|booking|service/, "Shopping"],
  [/starter_grant|account_grant|gift|transfer/, "Gifts and transfers"],
];
export const CATEGORIES = [...new Set(CATEGORY_RULES.map(([, c]) => c)), "Other"];

//: The category of a ledger entry (its kind, then its memo).
export function categoryOf(kind = "", memo = "") {
  const k = String(kind || "").replace(/^mint:|^burn:/, "");
  for (const [rx, cat] of CATEGORY_RULES) if (rx.test(k)) return cat;
  const m = String(memo || "").toLowerCase();
  if (/rent|mortgage/.test(m)) return "Housing";
  if (/fare|taxi|bus|toll|fuel|parking/.test(m)) return "Getting about";
  if (/food|coffee|meal|grocer|restaurant/.test(m)) return "Shopping";
  return "Other";
}

//: Your lines of journal ``entries`` folded into {in: {category: amount}, out: {category: amount}}
//: (amounts positive). ``account``: yours, or both of yours (the Kerbcard and the cash): an entry
//: between the two is only what it cost.
export function foldEntries(entries, account) {
  const out = { in: {}, out: {} }, mine = new Set(Array.isArray(account) ? account : [account]);
  for (const e of entries || []) {
    let v = 0;
    for (const [a, x] of e.lines || []) if (mine.has(a)) v += x;
    if (!v) continue;
    const cat = categoryOf(e.kind, e.memo), side = v > 0 ? "in" : "out";
    out[side][cat] = (out[side][cat] || 0) + Math.abs(v);
  }
  return out;
}

//: What you are worth from your status (world.mjs cmd_status): the same sums as view.mjs
//: wealthOf (tests/city_phone_figures.test.mjs holds them to it), without its lists' labels.
export function netWorth(R, st, loans = []) {
  let owned = 0, owing = 0;
  for (const v of st.vehicles || []) owned += Math.max(0, Math.round(v.attrs?.value || R.vehicles?.models?.[v.attrs?.model]?.price || 0));
  for (const b of st.properties || []) owned += Math.max(0, Math.round(b.attrs?.assessed || b.attrs?.value || 0));
  for (const hm of st.homes || []) owned += Math.max(0, Math.round(hm.attrs?.assessed || 0));
  for (const b of st.businesses || []) {
    const share = (id) => R.business?.wholesale_share?.[R.items?.[id]?.kind] ?? R.business?.wholesale_share?.default ?? 0.5;
    const stock = Object.entries(b.stock || {}).reduce((t, [id, n]) => t + Math.round((R.items?.[id]?.price || 0) * share(id)) * Math.max(0, n), 0);
    owned += Math.max(0, Math.round((b.balance || 0) + stock));
    if (b.loan?.left > 0) owing += Math.round(b.loan.left * b.loan.monthly);
  }
  for (const [id, n] of Object.entries(st.inventory || {})) owned += Math.max(0, Math.round((R.items?.[id]?.price || 0) * (Number(n) || 0)));
  for (const b of st.bills || []) owing += Math.max(0, Math.round(b.owed || 0));
  for (const m of st.mortgages || []) owing += Math.max(0, Math.round(m.owed || 0));
  // Loans (p.loans: not in the status; the view's wealthOf leaves them out, and counted the loan's
  // cash with nothing against it).
  for (const l of loans || []) if (l.status === "open") owing += Math.max(0, Math.round(l.owed || 0));
  const card = Math.round(st.balance || 0), notes = Math.round(st.cash || 0), tolls = Math.round(st.fastrak?.balance || 0), cash = card + notes + tolls;
  return { cash, card, notes, tolls, owned, owing, net: cash + owned - owing };
}

//: One day's record: {day, cash, owned, owing, net, in, out}. ``prev``: the day's record so far
//: (the same day is added to, a new day starts afresh).
export function dayRecord(day, worth, folded, prev = null) {
  const base = prev && prev.day === day ? prev : { day, in: {}, out: {} };
  const add = (into, from) => { for (const [k, v] of Object.entries(from || {})) into[k] = (into[k] || 0) + v; };
  const rec = { day, cash: worth.cash, owned: worth.owned, owing: worth.owing, net: worth.net, in: { ...base.in }, out: { ...base.out } };
  add(rec.in, folded?.in); add(rec.out, folded?.out);
  return rec;
}

//: ``days`` with ``rec`` in its place (by day), oldest first, at most ``keep``.
export function keepDays(days, rec, keep = 62) {
  const list = (days || []).filter((d) => d.day !== rec.day);
  list.push(rec);
  list.sort((a, b) => a.day - b.day);
  return list.length > keep ? list.slice(list.length - keep) : list;
}

//: Net worth over the last ``span`` days to ``today``: [{day, net, cash, owned, owing, recorded}];
//: a day with no record carries the last known one (recorded false). Starts at the first record.
export function worthSeries(days, today, span = 30) {
  const list = (days || []).slice().sort((a, b) => a.day - b.day);
  if (!list.length) return [];
  const out = [];
  let k = 0, last = null;
  const from = Math.max(list[0].day, today - span + 1);
  while (k < list.length && list[k].day < from) last = list[k++];
  for (let d = from; d <= today; d += 1) {
    let rec = null;
    while (k < list.length && list[k].day <= d) { rec = list[k]; last = rec; k += 1; }
    const use = rec || last;
    if (use) out.push({ day: d, net: use.net, cash: use.cash, owned: use.owned, owing: use.owing, recorded: Boolean(rec) });
  }
  return out;
}

//: Money in and out over the last ``span`` days: {in: [[category, amount]], out: [...], totalIn,
//: totalOut, net, days} -- each list largest first.
export function monthSummary(days, today, span = 30) {
  const sum = { in: {}, out: {} };
  let n = 0;
  for (const d of days || []) {
    if (d.day <= today - span || d.day > today) continue;
    n += 1;
    for (const side of ["in", "out"]) for (const [k, v] of Object.entries(d[side] || {})) sum[side][k] = (sum[side][k] || 0) + v;
  }
  const list = (o) => Object.entries(o).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const totalIn = Object.values(sum.in).reduce((a, b) => a + b, 0), totalOut = Object.values(sum.out).reduce((a, b) => a + b, 0);
  return { in: list(sum.in), out: list(sum.out), totalIn, totalOut, net: totalIn - totalOut, days: n };
}

//: Everything you owe that is paid back over time: {total, monthly, next: {what, amount, at} | null,
//: loans: [{id, name, owed, monthly, rate, next, left, missed, kind}]}. ``rep``: the world's
//: creditReport (loans, mortgages); ``businesses``: from your status (a seller still being paid).
export function debtSummary(rep, businesses = []) {
  const loans = [];
  for (const l of rep?.loans || []) if (l.status === "open" && l.owed > 0) loans.push({ id: l.id, kind: "loan", name: l.name || "Loan", owed: l.owed, monthly: l.monthly, rate: l.rate, next: l.next ?? null, left: l.left ?? null, missed: l.missed || 0 });
  for (const m of rep?.mortgages || []) if (m.owed > 0) loans.push({ id: `mortgage:${m.home}`, kind: "mortgage", name: "Mortgage", owed: m.owed, monthly: m.monthly, rate: m.rate ?? null, next: m.next ?? null, left: null, missed: m.missed || 0 });
  for (const b of businesses || []) if (b.loan?.left > 0) loans.push({ id: `seller:${b.id}`, kind: "seller", name: `Seller of ${b.name}`, owed: Math.round(b.loan.left * b.loan.monthly), monthly: b.loan.monthly, rate: b.loan.rate ?? null, next: b.loan.next ?? null, left: b.loan.left, missed: 0 });
  const total = loans.reduce((a, l) => a + l.owed, 0), monthly = loans.reduce((a, l) => a + (l.monthly || 0), 0);
  const dated = loans.filter((l) => Number.isFinite(l.next)).sort((a, b) => a.next - b.next);
  const next = dated.length ? { what: dated[0].name, amount: dated[0].monthly, at: dated[0].next } : null;
  return { total, monthly, next, loans };
}

//: The open bills, grouped as a person thinks of them: fines (and the court's), tolls, rent, and
//: other bills; each group's total, and the soonest due. ``bills``: billing.open(account).
const BILL_GROUP = [[/speed|parking|hov|theft|toll_evasion|fine|court|restitution|citation/, "Fines"], [/toll|fastrak/, "Tolls"], [/rent|lease|mortgage/, "Rent"]];
export function billsSummary(bills, now = 0) {
  const groups = new Map();
  for (const b of bills || []) {
    if (b.status && b.status !== "open") continue;
    const k = `${b.kind || ""} ${b.memo || ""}`.toLowerCase();
    const g = BILL_GROUP.find(([rx]) => rx.test(k))?.[1] || "Bills";
    if (!groups.has(g)) groups.set(g, { group: g, total: 0, items: [] });
    const e = groups.get(g);
    e.total += b.owed || 0;
    e.items.push({ id: b.id, what: b.memo || String(b.kind || "bill").replace(/_/g, " "), owed: b.owed || 0, due: b.due ?? null, overdue: Number.isFinite(b.due) && b.due < now, stage: b.stage || 0 });
  }
  const list = [...groups.values()];
  for (const g of list) g.items.sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity));
  list.sort((a, b) => b.total - a.total);
  return { total: list.reduce((a, g) => a + g.total, 0), groups: list };
}

//: The game day of ``ms`` (days since the epoch), as the world counts them.
export const dayOf = (ms) => Math.floor(ms / DAY);

//: A short money figure for a chart's axis: "$12.4k", "−$300", "$1.2m". ``unit``: minor units a
//: whole one (R.money(1)).
export function shortMoney(v, unit = 100, symbol = "$") {
  const c = v / unit, a = Math.abs(c), s = c < 0 ? "−" : "";
  return `${s}${symbol}${a >= 1e6 ? `${(a / 1e6).toFixed(1)}m` : a >= 1e4 ? `${Math.round(a / 1e3)}k` : a >= 1e3 ? `${(a / 1e3).toFixed(1)}k` : Math.round(a)}`;
}
