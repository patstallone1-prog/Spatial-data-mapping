// One police investigation, one case (the owner, 30 December 2026; docs/201-court.md).
//
// What you did while the police were on one matter is charged together: one case, one hearing, one
// verdict, one sentence. A case is what it was, with more in it:
//
//   charges  [{charge, class, memo, severity, bill, sources, harmed}], the gravest first
//   bill, charge, class, memo    those of the gravest (so whoever reads a case as before still can)
//   inv      the investigation it came of (law.mjs W.offence)
//   was      the ids of the cases joined into it (a message about one of them finds this one)
//
// Every fine stays a bill of its own, with the case's id on it: joining moves no money, and nothing
// is owed twice or forgotten. Pure but for what it is given: a world is read and written the same
// way every time (a world is loaded again for each command, server/city/authority.mjs).
// Tests: tests/city_joined_case.test.mjs.

const DAY = 86_400_000;
//: Charges the police bring together. A camera's fine, a parking ticket, a tow and the rent are matters of their own.
export const APART = new Set(["speed_camera", "parking", "illegal_parking", "tow", "toll_evasion", "hov_violation", "rent", "property_tax", "wages", "loan", "loan_default"]);

//: What each charge is called, in plain words.
export const CHARGE_NAMES = {
  speeding: "Speeding", speed_camera: "Speeding", red_light: "Running a red light", unsafe_driving: "Unsafe driving", hit_and_run: "Hit and run",
  hit_pedestrian: "Hitting someone with your car", vehicular_assault: "Running someone down", evading: "Running from the police", hov_violation: "Carpool lane",
  toll_evasion: "Unpaid toll", parking: "Parking", illegal_parking: "Parking", tow: "Towing", jaywalking: "Jaywalking", theft: "Theft", battery: "Battery", assault: "Assault",
  attempted_murder: "Attempted murder", burglary: "Burglary", robbery: "Robbery", vandalism: "Vandalism", threat: "Threats", trespass: "Trespassing",
};
//: (A name already said is not said again behind it: "battery on Sarah Murphy (Sarah Murphy)", as older saves have it.)
export const plain = (s) => { const t = String(s || "").replace(/_/g, " ").replace(/ \(([^()]+)\)/g, (m, x, i, all) => (all.slice(0, i).includes(x) ? "" : m)); return t ? t[0].toUpperCase() + t.slice(1) : t; };
//: What you were booked for, inside a sentence: each begins small, and the names in it keep their capitals.
export const bookedFor = (fines) => (fines || []).map((f) => plain(f.memo || f.kind)).filter(Boolean).map((t) => (/^[A-Z][A-Z]/.test(t) ? t : t[0].toLowerCase() + t.slice(1))).join(", ");
export const chargeName = (kind) => CHARGE_NAMES[kind] || plain(kind);

//: How grave a charge is (its crime's severity; a traffic charge 1).
export function chargeSeverity(R, charge) {
  for (const c of Object.values(R.law?.crimes || {})) if (c.fine === charge || c.fled === charge) return c.severity;
  return R.business?.law?.charges?.[charge] === "criminal" ? 3 : 1;
}

//: The gravest of what a case charges.
export const gravityOf = (R, c) => Math.max(...chargesOf(c).map((q) => chargeSeverity(R, q.charge)));

//: Everything a case charges you with, the gravest first; of a case from before, its one charge.
export const chargesOf = (c) => (c?.charges?.length ? c.charges : c ? [{ charge: c.charge, class: c.class, memo: c.memo, bill: c.bill ?? null, sources: c.sources || [], harmed: null }] : []);
//: Its fines.
export const billsOf = (w, c) => [...new Set(chargesOf(c).map((q) => q.bill))].map((id) => w.billing?.bills?.get(id)).filter(Boolean);
export const openBillsOf = (w, c, payer = null) => billsOf(w, c).filter((b) => b.status === "open" && (payer === null || b.payer === payer));
export const owedOn = (w, c, payer = null) => openBillsOf(w, c, payer).reduce((s, b) => s + b.owed, 0);
export const chargedWith = (c, kinds) => chargesOf(c).some((q) => kinds.includes(q.charge));
//: The same of a line on the record: every charge a conviction was for.
export const lineCharges = (l) => (l?.charges?.length ? l.charges : [l?.charge]);

//: What kinds of thing are charged, together: "Assault", "Theft, 3 times", "Assault and theft", "Multiple charges".
//: The one place it is worded: the phone, the messages, the map and the court say the same.
export function titleOf(c) {
  const all = chargesOf(c).map((q) => chargeName(q.charge)), kinds = [...new Set(all)];
  if (kinds.length === 1) return all.length > 1 ? `${kinds[0]}, ${all.length} times` : kinds[0] || "Charge";
  return kinds.length === 2 ? `${kinds[0]} and ${kinds[1][0].toLowerCase()}${kinds[1].slice(1)}` : "Multiple charges";
}
//: Each charge with who it was done to, once, and how often: "Charges: Battery on Jack Murphy, 2 times; theft".
const TO = { battery: "on", assault: "on", theft: "from", robbery: "of" };
export function chargesLine(list) {
  const charges = list.map((q) => (/^some(body|one)$/i.test(q.harmed?.name || "") ? { ...q, harmed: { ...q.harmed, name: null } } : q)), groups = new Map();
  for (const q of charges) { const k = `${chargeName(q.charge)}|${q.harmed?.name || ""}`; groups.get(k) ? groups.get(k).n += 1 : groups.set(k, { q, n: 1 }); }
  const all = [...groups.values()], said = all.map(({ q, n }, i) => {
    const what = chargeName(q.charge), who = q.harmed?.name || "", on = TO[q.charge];
    // (Beside somebody named, one nobody has a name for is somebody else.)
    const other = !who && on && q.harmed?.id && all.some((g) => g.q.charge === q.charge && g.q.harmed?.name) ? " on somebody else".replace("on", on) : "";
    return `${i ? what[0].toLowerCase() + what.slice(1) : what}${who ? (on ? ` ${on} ${who}` : ` (${who})`) : other}${n > 1 ? `, ${n} times` : ""}`;
  });
  return `Charge${charges.length > 1 ? "s" : ""}: ${said.join("; ")}`;
}
//: The same in the middle of a sentence.
export const titleIn = (c) => { const t = titleOf(c); return t[0].toLowerCase() + t.slice(1); };
//: Everybody the case says you hurt or robbed, each once.
export function harmedIn(c) {
  const out = new Map();
  for (const q of chargesOf(c)) if (q.harmed?.id && !out.has(String(q.harmed.id))) out.set(String(q.harmed.id), { ...q.harmed, charge: q.charge });
  return [...out.values()];
}

//: The same with whether they can come: "here", "hospital" (or still down where they fell), "dead".
export function canCome(w, c) {
  return harmedIn(c).map((q) => { const h = w.harm?.get(q.id), now = w.now, hurt = h && ((h.hospital_until || 0) > now || (h.down_until || 0) > now || (h.health <= 0 && (h.out_until || 0) > now)); return { ...q, name: q.name || h?.name || null, state: h?.dead ? "dead" : hurt ? "hospital" : "here" }; });
}

//: A case by its id, or by the id of one that was joined into it.
export function caseById(w, id) {
  if (!id) return null;
  const c = w?.cases?.get(id); if (c) return c;
  for (const q of w?.cases?.values?.() || []) if (q.was?.includes(id)) return q;
  return null;
}
//: Still to be heard, so another charge can be put with it.
export const joinable = (c) => Boolean(c && !c.closed && !c.verdict && !c.trial);

//: ``list`` made one case (of one person's, all still to be heard). The one with a lawyer stays, else the
//: oldest: the messages about it go on being about it. Returns it.
export function joinCases(w, list) {
  const all = [...new Set(list)].filter(joinable); if (all.length < 2) return all[0] || null;
  const skill = (c) => c.lawyer?.skill ?? -1;
  all.sort((a, b) => skill(b) - skill(a) || a.opened - b.opened || (String(a.id) < String(b.id) ? -1 : 1));
  const [c, ...rest] = all, seen = new Set(), charges = [];
  if (rest.some((q) => q.pid !== c.pid)) throw new Error("cases of two people are not joined");
  for (const q of all) for (const one of chargesOf(q)) { const key = one.bill || `${q.id}:${one.charge}`; if (!seen.has(key)) { seen.add(key); charges.push({ ...one }); } }
  const grave = (q) => chargeSeverity(w.R, q.charge);
  charges.sort((a, b) => (b.class === "criminal") - (a.class === "criminal") || grave(b) - grave(a));
  const dates = all.map((q) => q.court).filter(Boolean), second = rest.map((q) => q.lawyer).find(Boolean);
  Object.assign(c, { charges, bill: charges[0].bill, charge: charges[0].charge, class: charges[0].class,
    evidence: Math.max(...all.map((q) => q.evidence ?? 0)), sources: [...new Set(all.flatMap((q) => q.sources || []))].slice(0, 6),
    priors: Math.min(...all.map((q) => q.priors ?? 0)), opened: Math.min(...all.map((q) => q.opened)),
    court: c.lawyer && c.court ? c.court : dates.length ? Math.min(...dates) : null, was: [...new Set([...(c.was || []), ...rest.flatMap((q) => [q.id, ...(q.was || [])])])] });
  c.memo = titleOf(c);
  for (const k of ["summons", "arrested", "present"]) if (all.some((q) => q[k])) c[k] = true;
  if (!c.inv) { const inv = all.map((q) => q.inv).find(Boolean); if (inv) c.inv = inv; }
  if (second) c.second = { name: second.name, firm: second.firm };       // (paid for as well: they sit with the one who speaks)
  for (const q of rest) w.cases.delete(q.id);
  for (const b of billsOf(w, c)) { b.case = c.id; if (c.court && b.status === "open") b.due = Math.max(b.due, c.court + DAY); }
  return c;
}

//: Cases from before: those of one person that one stop, one plate read or one search opened stood apart. They
//: opened at the same moment (one command charged them all), a little either side allowed. Done as a world is
//: loaded, so it must hold for any save: whatever is odd about one is left as it was.
export const TOGETHER_MS = 2 * 60_000;
export function joinOld(w) {
  const offences = new Map(), byPid = new Map();
  for (const p of w.players?.values?.() || []) for (const o of p.offences || []) if (o?.bill) offences.set(o.bill, o);
  for (const c of w.cases?.values?.() || []) {
    if (!c || c.inv || c.charges?.length || !joinable(c) || !c.pid || APART.has(c.charge) || !Number.isFinite(c.opened) || !w.billing?.bills?.get(c.bill)) continue;
    const o = offences.get(c.bill);
    if (o?.npc) c.charges = [{ ...chargesOf(c)[0], harmed: { id: o.npc.id, name: o.npc.name || null } }];
    if (!byPid.has(c.pid)) byPid.set(c.pid, []);
    byPid.get(c.pid).push(c);
  }
  let joined = 0;
  for (const list of byPid.values()) {
    list.sort((a, b) => a.opened - b.opened);
    for (let i = 0; i < list.length;) {
      let k = i + 1; while (k < list.length && list[k].opened - list[i].opened <= TOGETHER_MS) k += 1;
      if (k - i > 1) { joinCases(w, list.slice(i, k)); joined += k - i - 1; }
      i = k;
    }
  }
  return joined;
}
