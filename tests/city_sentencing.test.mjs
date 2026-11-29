// The sentence follows how grave the charge is and the record (rules.json business.law.sentencing):
// leaving someone for dead is custody on the first conviction, not a fine until the third.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadRules } from "../docs/city/core.mjs";
import { CityWorld } from "../docs/city/world.mjs";
import { chargeSeverity } from "../docs/city/law.mjs";
import { SENTENCING, sentenceFor, termShare } from "../docs/city/trial.mjs";

const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url))));
const S = R.business.law.sentencing;
const AT = { x: 0, z: 0, lon: -122.437, lat: 37.80 };
const world = (seed) => { const w = new CityWorld(R, { now: Date.UTC(2026, 10, 25, 20), seed }); w.submit("me", "join", { name: "Pat", at: AT }); return w; };
const guilty = (charge, priors = 0) => sentenceFor("guilty", { cls: "criminal", priors, severity: chargeSeverity(R, charge), rules: S });

test("the rules' rungs are the ones the code falls back on", () => {
  assert.deepEqual(JSON.parse(JSON.stringify({ ...S, basis: undefined })), JSON.parse(JSON.stringify(SENTENCING)));
});

test("the graver the charge, the heavier the first sentence; the record climbs the same rungs", () => {
  // A first conviction.
  assert.equal(guilty("vandalism"), "record");
  assert.equal(guilty("theft"), "record");
  assert.equal(guilty("battery"), "probation");
  for (const felony of ["assault", "vehicular_assault", "attempted_murder"]) assert.equal(guilty(felony), "jail", felony);
  // With a record.
  assert.equal(guilty("theft", 1), "probation");
  assert.equal(guilty("theft", 2), "jail");
  assert.equal(guilty("battery", 1), "jail");
  assert.equal(guilty("vandalism", 2), "probation");
  assert.equal(guilty("vandalism", 3), "jail");
  assert.equal(guilty("vandalism", 9), "jail");
  // Nothing is ever lighter for a longer record or a graver charge.
  const rank = { record: 1, probation: 2, jail: 3 };
  for (let sev = 1; sev <= 6; sev += 1) for (let n = 0; n < 4; n += 1) {
    const here = rank[sentenceFor("guilty", { cls: "criminal", priors: n, severity: sev, rules: S })];
    assert.ok(here <= rank[sentenceFor("guilty", { cls: "criminal", priors: n + 1, severity: sev, rules: S })], `record ${sev}/${n}`);
    if (sev < 6) assert.ok(here <= rank[sentenceFor("guilty", { cls: "criminal", priors: n, severity: sev + 1, rules: S })], `gravity ${sev}/${n}`);
  }
  // Not guilty is not guilty; a traffic matter is never jail; the lesser offence of the gravest still means custody.
  assert.equal(sentenceFor("not_guilty", { cls: "criminal", priors: 5, severity: 6, rules: S }), "acquitted");
  assert.equal(sentenceFor("guilty", { cls: "traffic", priors: 9, severity: 1, rules: S }), "record");
  assert.equal(sentenceFor("lesser", { cls: "criminal", severity: chargeSeverity(R, "attempted_murder"), rules: S }), "jail");
  assert.equal(sentenceFor("lesser", { cls: "criminal", severity: chargeSeverity(R, "assault"), rules: S }), "probation");
  assert.equal(sentenceFor("lesser", { cls: "criminal", severity: chargeSeverity(R, "theft"), rules: S }), "reduced");
});

test("a term is longer for each earlier conviction, up to three times, and half for the lesser offence", () => {
  assert.equal(termShare(0, false, S), 1);
  assert.equal(termShare(1, false, S), 1.5);
  assert.equal(termShare(9, false, S), 3);
  assert.equal(termShare(0, true, S), 0.5);
});

test("an arrest is not a conviction: it does not count against you at your own trial", () => {
  const w = world("priors"), p = w.players.get("me");
  const off = w.offence(p, "battery", { memo: "battery on a resident" });
  assert.ok(w.submit("me", "police_stop", { offences: [off.id], outcome: "arrest" }).ok);
  assert.ok(p.record.some((l) => l.outcome === "arrested"));
  assert.equal(w.priorsOf(p), 0);
});

test("a grave charge is not settled by paying its fine: it is still tried, and a conviction is custody", () => {
  let jailed = 0, tried = 0;
  for (let i = 0; i < 24; i += 1) {
    const w = world(`grave:${i}`), p = w.players.get("me");
    w.ledger.mint(p.account, R.fines.attempted_murder * 2, "starter_grant", { at: w.now, key: `test:${i}` });
    const off = w.offence(p, "attempted_murder", { memo: "leaving a resident for dead" });
    const stop = w.submit("me", "police_stop", { offences: [off.id], outcome: "arrest" });
    assert.ok(stop.ok, stop.error);
    const c = [...w.cases.values()].find((x) => x.pid === "me");
    assert.ok(w.submit("me", "pay_bill", { bill: c.bill }).ok);
    w.lawStep();
    assert.equal(c.closed, null, "paid, and still to be tried");
    // Decided without a jury (the old way): whatever the chance says of guilt, a conviction is jail.
    const out = w.decide(p, c, false).verdict.outcome;
    tried += 1;
    assert.ok(["dismissed", "acquitted", "reduced", "jail"].includes(out), `${out}: never a fine alone for a conviction`);
    if (out === "jail") { jailed += 1; assert.ok(p.released.days >= R.business.law.jail_days.attempted_murder[0]); }
  }
  assert.ok(tried === 24 && jailed >= 3, `jailed ${jailed} of ${tried}`);
  // A petty one is settled by paying, as before.
  const w = world("petty"), p = w.players.get("me");
  const off = w.offence(p, "vandalism", { memo: "a broken window" });
  w.submit("me", "police_stop", { offences: [off.id], outcome: "arrest" });
  const c = [...w.cases.values()].find((x) => x.pid === "me");
  assert.ok(w.submit("me", "pay_bill", { bill: c.bill }).ok);
  w.lawStep();
  assert.ok(c.closed, "a paid vandalism fine closes its case");
});
