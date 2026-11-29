// You, hurt badly enough to be carried (hit by a car: view.mjs carHit, world.mjs cmd_collision
// ``admitted``): down on your back where you fell, the controls taken from you, one of the crash
// scene's casualties (crash-scene.mjs) -- the ambulance is called, comes with its lamps going,
// its crew kneel to you, lift you onto the stretcher and in -- and then the stay in hospital,
// told (hospital.mjs ``hospital_stay``), and you are let out at the door of the nearest clinic
// (or your home, or where you fell, without one).
//
// Nothing made per frame: the one state object, and the scene's own casualty record.

export const YOU = "you";
//: How long you lie with no ambulance coming (no way in for one) before you are taken anyway (s),
//: and how far off a clinic may be to be the one you are let out of (m).
export const CASUALTY = { wait_s: 75, clinic_m: 900, lying_lift: 0.14 };

//: The door of the nearest clinic in reach of ``at`` (``places``: [{door: {x, z}, ...}], ``isClinic``:
//: (place) -> bool), or null.
export function nearestClinicDoor(places, isClinic, at, reach = CASUALTY.clinic_m) {
  let best = null;
  for (const pl of places || []) {
    if (!pl?.door || !Number.isFinite(pl.door.x) || !isClinic(pl)) continue;
    const d = Math.hypot(pl.door.x - at.x, pl.door.z - at.z);
    if (d <= reach && (!best || d < best.d)) best = { d, x: pl.door.x, z: pl.door.z, name: pl.name || null };
  }
  return best;
}

export function createPlayerCasualty({ scenes, send, notify, me, groundAt, placeAvatar, avatarVisible, avatar, exitAt }) {
  let S = null;
  //: Down: ``r`` the collision's answer (its ``injury`` and ``admitted``), at where you fell.
  function down(r, at) {
    if (S || !r?.admitted) return false;
    S = { t0: performance.now(), x: at.x, z: at.z, yaw: at.yaw || 0, injury: r.injury, going: false, baseY: avatar?.position.y ?? 0, q: { id: YOU, x: at.x, z: at.z, yaw: at.yaw || 0 } };
    notify(`You are down: ${r.injury?.type || "hurt"}. Someone is ringing for an ambulance.`);
    return true;
  }
  //: Each frame: kept on the scene's list, and on the stretcher where the crew have it.
  function step(now) {
    if (!S || S.going) return;
    scenes.casualty(S.q, now);
    const pose = scenes.casualtyPose(YOU);
    if (pose?.hidden) { go(); return; }
    if (pose) { S.carried = true; S.x = pose.x; S.z = pose.z; S.yaw = pose.yaw; placeAvatar(pose.x, groundAt(pose.x, pose.z) + pose.lift, pose.z, pose.yaw); S.baseY = avatar?.position.y ?? S.baseY; }
    else if (!scenes.has(YOU) || (performance.now() - S.t0) / 1000 > CASUALTY.wait_s * 3) go();
    else if (!S.carried && (performance.now() - S.t0) / 1000 > CASUALTY.wait_s && scenes.report().every((s) => !s.ambulance || s.ambulance === "none")) go();
  }
  //: The scene's clearing: the ids the books are to be told of, without yours (yours is the stay).
  function cleared(ids) {
    if (!ids.includes(YOU)) return ids;
    go();
    return ids.filter((id) => id !== YOU);
  }
  async function go() {
    if (!S || S.going) return;
    S.going = true;
    avatarVisible(false);
    const out = exitAt?.({ x: S.x, z: S.z }) || null;
    const r = await send("hospital_stay", { at: out ? { x: out.x, z: out.z } : null });
    const d = r?.discharged;
    const at = out || { x: S.x, z: S.z };
    restore();
    placeAvatar(at.x, groundAt(at.x, at.z), at.z, null);
    avatarVisible(true);
    S = null;
    if (!r?.ok || !d) { notify(r?.error || "Out of hospital."); return; }
    const hours = d.hours >= 48 ? `${Math.round(d.hours / 24)} days` : `${Math.round(d.hours)} hours`;
    const bill = d.bill ? (d.paid_by ? ` The bill, $${d.bill.toLocaleString("en-US")}, goes to ${d.paid_by}.` : ` The bill, $${d.bill.toLocaleString("en-US")}, is in your bills.`) : "";
    notify(`${hours} in hospital (${d.injury}). ${d.story.join(" ")}${bill}${d.mending_h ? ` Mending for ${Math.round(d.mending_h / 24)} days more.` : ""}`);
    send("acknowledge_hospital");
  }
  //: The walker on its back while down (afterPose): true while it has the pose.
  function pose() {
    if (!S || !avatar) return false;
    if (S.going) return true;
    if (avatar.rotation.order !== "YXZ") avatar.rotation.order = "YXZ";
    avatar.rotation.x = -Math.PI / 2;
    avatar.position.y = S.baseY + CASUALTY.lying_lift;
    // (The ring round your feet is the walker's own child: laid down with you it stood on end.)
    teamRing(false);
    return true;
  }
  function restore() {
    if (!avatar) return;
    avatar.rotation.x = 0; avatar.rotation.order = "XYZ"; avatar.position.y = S?.baseY ?? avatar.position.y;
    teamRing(true);
  }
  function teamRing(on) {
    for (const c of avatar?.children || []) if (c.userData?.teamRing) c.visible = on;
  }
  return { down, step, cleared, pose, get locked() { return Boolean(S); }, state: () => (S ? { x: S.x, z: S.z, carried: Boolean(S.carried), going: S.going, since: performance.now() - S.t0 } : null) };
}
