// Your own stay in hospital, after you are hurt badly enough to be carried there (hit by a car
// above all: world.mjs cmd_collision). Told as the jail is (enterprise.mjs W.jail): the stay
// passes at once and is told as what happened -- seen in the emergency department, scanned, set
// or operated on, nights on the ward -- and you come out of it with your health part mended, the
// bill (paid by the driver's insurer when a car hit you), and the weeks of mending still to go.
//
// The page's side (player-casualty.mjs): down where you fell until the ambulance's crew have you
// on the stretcher and in (crash-scene.mjs), then ``hospital_stay`` with the door you are let
// out of; ``acknowledge_hospital`` when you have read it. Pure: installed on CityWorld's
// prototype, as enterprise.mjs is.

export const HOSPITAL_COMMANDS = ["hospital_stay", "acknowledge_hospital"];

//: What a stay is, by how bad the injury is (rules.json harm.pedestrian severity, 3..5). Health
//: on the way out (of 100; never below what you came in with), stamina, and what happened, in
//: order. ``{injury}`` is the injury's own name.
export const STAY = {
  3: { health: 72, stamina: 55, story: [
    "Seen in the emergency department within the hour.",
    "X-rayed: {injury}.",
    "Set and put in a splint, with something for the pain.",
    "Let go the same day with crutches and a follow-up appointment.",
  ] },
  4: { health: 58, stamina: 45, story: [
    "Brought in under lights and seen straight away.",
    "A CT scan: {injury}.",
    "Into surgery that evening to fix it.",
    "Two nights on the ward; the physiotherapist has you up on the second day.",
    "Let go with a walker, painkillers and a list of exercises.",
  ] },
  5: { health: 46, stamina: 35, story: [
    "Brought in under lights to the trauma bay.",
    "Scanned head to foot: {injury}.",
    "Surgery, and two days in intensive care.",
    "A week on the ward, the drips coming off one by one.",
    "Physical therapy every morning until you can manage the stairs.",
    "Let go into the care of your own doctor, with weeks of mending ahead.",
  ] },
};
//: The least a stay is (h) once your health has run out, whatever the injury.
export const OUT_COLD_H = 48;

//: The story of a stay, for the injury given (``severity``, ``type``, ``hospital_h``).
export function stayOf(injury, healthBefore = 100) {
  const sev = Math.max(3, Math.min(5, Math.round(injury.severity || 3)));
  const S = STAY[sev], hours = Math.max(injury.hospital_h || 0, healthBefore <= 0 ? OUT_COLD_H : 0, 1);
  return { severity: sev, hours, health: Math.max(S.health, Math.min(100, healthBefore)), stamina: S.stamina, story: S.story.map((t) => t.replace("{injury}", injury.type || "hurt")) };
}

export function installHospital(CityWorld, CityError) {
  const W = CityWorld.prototype;
  //: Hurt badly enough to be carried in: the ambulance is on its way. ``paid_by``: who pays the
  //: bill (null: you do). Until the stay is told you are down where you fell, not dead.
  W.admit = function (p, injury, cause, paidBy = null) {
    const before = p.vitals.health;
    if (p.vitals.health <= 0) p.vitals = { ...p.vitals, health: 1 };
    p.admitted = { injury: { type: injury.type, severity: injury.severity, hospital_h: injury.hospital_h, recover_h: injury.recover_h, bill: injury.bill }, cause, paid_by: paidBy, health_before: before, at: this.now };
    if (p.clocked) this.payWork(p, true);
    p.resting = false; p.ride = null;
    this.log("admitted", { player: p.id, cause, injury: injury.type });
    return { hospital_h: stayOf(injury, before).hours, paid_by: paidBy };
  };
  //: The stay, told: you come out at ``at`` (the hospital's door the page found, or where you are).
  W.cmd_hospital_stay = function (pid, { at = null } = {}) {
    const p = this.player(pid), A = p.admitted;
    if (!A) throw new CityError("you are not on your way to hospital");
    const S = stayOf(A.injury, A.health_before);
    const before = { health: p.vitals.health, stamina: p.vitals.stamina };
    p.vitals = { ...p.vitals, health: S.health, stamina: Math.max(p.vitals.stamina, S.stamina), at: this.now };
    if (p.driving) {
      // (Your car is left where it stopped, as when you faint.)
      const a = this.registry.get(p.driving.vehicle);
      if (a) { a.attrs.x = p.x; a.attrs.z = p.z; p.parked[a.id] = { since: this.now, metered: false, offstreet: false, paid_until: this.now, tickets: 0, x: p.x, z: p.z }; }
      p.driving = null;
    }
    const amount = A.injury.bill || 0;
    let bill = null;
    if (amount && !A.paid_by) bill = this.billing.issue({ payer: p.account, payee: "business:hospital", kind: "medical", amount, memo: `Ambulance and hospital care: ${A.injury.type}`, at: this.now, due_days: 30, penalties: [Math.round(amount * 0.1)] });
    if (at && Number.isFinite(+at.x) && Number.isFinite(+at.z)) { p.x = +at.x; p.z = +at.z; }
    const recover = (A.injury.recover_h || 0) * 3_600_000;
    p.mending = recover ? { type: A.injury.type, until: this.now + recover } : null;
    p.discharged = { hours: S.hours, injury: A.injury.type, severity: S.severity, cause: A.cause, story: S.story, bill: amount, paid_by: A.paid_by, bill_id: bill?.id || null,
      before, after: { health: p.vitals.health, stamina: p.vitals.stamina }, mending_h: A.injury.recover_h || 0, at: this.now };
    p.admitted = null;
    this.log("discharged", { player: p.id, hours: S.hours, bill: amount, paid_by: A.paid_by });
    return { discharged: p.discharged, vitals: p.vitals };
  };
  W.cmd_acknowledge_hospital = function (pid) { const p = this.player(pid); p.discharged = null; return {}; };
}
