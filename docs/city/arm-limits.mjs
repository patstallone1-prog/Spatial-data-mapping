// What a person's arm can do, and what this figure's arm is doing (docs/149-carrying-in-the-hand.md).
//
// Every angle is read off the bones' places, not off a rig's own axes, so the creator's figures and
// the Soldier are measured the same way: the elbow's bend and which way it bends, the forearm's
// turn (the thumb up is 0, the palm up +90, the palm down -90, from the elbow's own plane), the
// wrist's bend toward the palm (+) or the back of the hand (-), and toward the thumb (+) or the
// little finger (-). grip-play.mjs keeps what it poses inside LIMITS; carry-check.mjs and
// tests/city_carry_limits.test.mjs measure it.

//: The most each joint goes to (degrees), and how far a hand that is only carrying should.
//: (American Academy of Orthopaedic Surgeons' normal ranges, rounded.)
export const LIMITS = Object.freeze({ flex: 80, ext: 70, radial: 20, ulnar: 35, twist: 85, elbow: 150 });
export const DEG = 180 / Math.PI;

//: The joints a rig names: [Mixamo], by side "R" or "L".
const sideName = (side) => (side === "R" ? "Right" : "Left");
export function handBones(fig, side) {
  const S = sideName(side), find = (n) => fig.getObjectByName?.(`mixamorig${S}${n}`) || fig.getObjectByName?.(`${S}${n}`) || null;
  return { upper: find("Arm"), fore: find("ForeArm"), hand: find("Hand"), index: find("HandIndex1"), middle: find("HandMiddle1"), pinky: find("HandPinky1") };
}

//: How the arm is built, in each bone's own frame, from the figure as it was made (its skin's bind
//: pose; a figure with no skin: as it stands now): the way each bone runs, the elbow's hinge, the
//: hand's fingers and thumb side. The hinge is the axis the forearm swings forward and up about.
export function armRest(THREE, B, side) {
  if (!B?.upper || !B.fore || !B.hand || !B.index || !B.middle || !B.pinky) return null;
  // The bones' matrices when the skin was laid on them.
  let skin = null;
  let top = B.upper; while (top.parent) top = top.parent;
  top.traverse((o) => { if (!skin && o.isSkinnedMesh && o.skeleton?.bones.includes(B.hand)) skin = o.skeleton; });
  const bind = (b) => {
    const i = skin ? skin.bones.indexOf(b) : -1;
    if (i >= 0) return new THREE.Matrix4().copy(skin.boneInverses[i]).invert();
    b.updateWorldMatrix(true, false); return b.matrixWorld.clone();
  };
  const M = { upper: bind(B.upper), fore: bind(B.fore), hand: bind(B.hand), index: bind(B.index), middle: bind(B.middle), pinky: bind(B.pinky) };
  const P = (k) => new THREE.Vector3().setFromMatrixPosition(M[k]), V = (a, b) => P(b).sub(P(a)).normalize();
  const u = V("upper", "fore"), w = V("fore", "hand"), f = V("hand", "middle"), a = V("pinky", "index");
  a.addScaledVector(f, -a.dot(f)).normalize();
  const hinge = new THREE.Vector3().crossVectors(u, w);
  if (hinge.length() < Math.sin(8 / DEG)) { const t = a.clone().addScaledVector(w, -a.dot(w)).normalize(); hinge.crossVectors(w, t); }
  hinge.normalize();
  const inFrame = (k, v) => { const q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(); M[k].decompose(p, q, s); return v.clone().applyQuaternion(q.invert()).normalize(); };
  return { side, skinned: Boolean(skin), u: inFrame("upper", u), hU: inFrame("upper", hinge), w: inFrame("fore", w), hF: inFrame("fore", hinge), f: inFrame("hand", f), a: inFrame("hand", a), palm_l_m: P("hand").distanceTo(P("middle")) };
}

//: A meter for arms: ``read(B, rest)`` the angles now (degrees), into ``out`` (nothing is made).
export function createArmMeter(THREE) {
  const S = new THREE.Vector3(), E = new THREE.Vector3(), W = new THREE.Vector3(), u = new THREE.Vector3(), w = new THREE.Vector3(), h = new THREE.Vector3(), hG = new THREE.Vector3(), aN = new THREE.Vector3(), f = new THREE.Vector3(), a = new THREE.Vector3(), n = new THREE.Vector3(), t = new THREE.Vector3(), q = new THREE.Quaternion();
  const at = (v) => Math.max(-1, Math.min(1, v));
  function read(B, rest, out = {}) {
    B.upper.getWorldPosition(S); B.fore.getWorldPosition(E); B.hand.getWorldPosition(W);
    u.copy(E).sub(S).normalize(); w.copy(W).sub(E).normalize();
    // The hinge as the upper arm carries it, and as the bend has it.
    h.copy(rest.hU).applyQuaternion(B.upper.getWorldQuaternion(q));
    hG.crossVectors(u, w);
    const bend = Math.acos(at(u.dot(w))) * DEG;
    const back = hG.dot(h) < 0;
    out.elbow = back ? -bend : bend;
    // (How far the bend is from the elbow's own hinge: a forearm swung sideways out of its joint.)
    out.off_hinge = bend < 8 ? 0 : Math.acos(at(Math.abs(hG.dot(h) / hG.length()))) * DEG;
    if (bend >= 15) h.copy(hG).normalize();
    h.addScaledVector(w, -h.dot(w)).normalize();
    aN.crossVectors(h, w);                       // the thumb's side with the forearm not turned
    B.hand.getWorldQuaternion(q); f.copy(rest.f).applyQuaternion(q); a.copy(rest.a).applyQuaternion(q);
    // The palm's facing: a x f for a right hand, f x a for a left (as grip-play.mjs frameOf).
    if (rest.side === "R") n.crossVectors(a, f); else n.crossVectors(f, a);
    // The turn that brings the fingers' way straight onto the forearm's, taken off the thumb's side
    // first: what is left is the forearm's own turn.
    q.setFromUnitVectors(f, w); t.copy(a).applyQuaternion(q);
    // (Palm up turns a right hand's thumb out to its right, a left's to its left.)
    out.twist = Math.atan2(h.dot(t), aN.dot(t)) * DEG * (rest.side === "R" ? 1 : -1);
    out.flex = Math.asin(at(w.dot(n) * -1)) * DEG;
    out.dev = Math.asin(at(w.dot(a) * -1)) * DEG;
    // (Bent back past a right angle the sines fold over: said as they are.)
    if (w.dot(f) < 0) { const past = 180 - Math.abs(out.flex); if (Math.abs(out.flex) >= Math.abs(out.dev)) out.flex = Math.sign(out.flex || 1) * past; else out.dev = Math.sign(out.dev || 1) * (180 - Math.abs(out.dev)); }
    return out;
  }
  return { read };
}

//: What is wrong with an arm so read: [{joint, deg, limit}], ``slack`` degrees allowed past each.
export function overLimits(A, slack = 0) {
  const bad = [], no = (joint, deg, limit) => bad.push({ joint, deg: Math.round(deg * 10) / 10, limit });
  if (A.flex > LIMITS.flex + slack) no("wrist flexion", A.flex, LIMITS.flex);
  if (A.flex < -LIMITS.ext - slack) no("wrist extension", -A.flex, LIMITS.ext);
  if (A.dev > LIMITS.radial + slack) no("toward the thumb", A.dev, LIMITS.radial);
  if (A.dev < -LIMITS.ulnar - slack) no("toward the little finger", -A.dev, LIMITS.ulnar);
  if (Math.abs(A.twist) > LIMITS.twist + slack) no(A.twist > 0 ? "palm up" : "palm down", Math.abs(A.twist), LIMITS.twist);
  if (A.elbow < -3 - slack) no("elbow bent backwards", -A.elbow, 0);
  if (A.elbow > LIMITS.elbow + slack) no("elbow", A.elbow, LIMITS.elbow);
  return bad;
}
