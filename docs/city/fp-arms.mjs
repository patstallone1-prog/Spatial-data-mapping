// Your own arms from your eyes (docs/81): in first person the walker is not drawn (page module 21,
// setFirstPerson), so a meal eaten from the eyes came up under the view with no hand holding it.
// While something wants the arms seen (eating, drinking), the body is drawn with its head shrunk
// to nothing at the neck: the camera is inside the head, and what is left in view is the arms and
// hands reaching the food up to the mouth (eat-play.mjs drives them by IK), and the chest below.
// Nothing is made or freed: one bone's scale and the walker's visibility, put back as they were.

const HEAD_NAMES = ["mixamorigHead", "Head", "head"];
//: How small the head is made (a bone scaled to 0 makes a singular matrix in some skinning paths).
export const HEAD_GONE = 1e-3;

//: The eyes' near plane while the body is drawn: out past the collar and the shoulders round the
//: camera (page run 8: the jacket filled the view), short of the food held up to the mouth.
export const EYE_NEAR_M = 0.24;

//: ``avatar`` the walker (a three.js Object3D); ``firstPerson()`` whether the view is from its
//: eyes; ``wanted()`` whether the arms are to be seen now (eating, and not in a car or on a bike);
//: ``setNear(m | null)`` the eyes' near plane (the page's ctx.setEyeNear).
export function createFpArms({ avatar, firstPerson, wanted, setNear = () => {} }) {
  let head = null, headKey = null, shown = false;
  const was = { x: 1, y: 1, z: 1 };
  function headBone() {
    // The walker's model can be swapped (the avatar creator): found again when it is.
    const key = avatar?.children?.length ?? 0;
    if (head && headKey === key && head.parent) return head;
    head = null; headKey = key;
    for (const n of HEAD_NAMES) { head = avatar?.getObjectByName?.(n) || null; if (head) break; }
    return head;
  }
  function show() {
    const h = headBone();
    if (h) { was.x = h.scale.x; was.y = h.scale.y; was.z = h.scale.z; h.scale.set(HEAD_GONE, HEAD_GONE, HEAD_GONE); }
    avatar.visible = true; shown = true;
    setNear(EYE_NEAR_M);
  }
  function hide() {
    if (head) head.scale.set(was.x, was.y, was.z);
    // Back as setFirstPerson leaves it: not drawn from the eyes, drawn otherwise.
    avatar.visible = !firstPerson();
    shown = false;
    setNear(null);
  }
  //: Each frame (no allocation).
  function step() {
    if (!avatar) return false;
    const want = Boolean(firstPerson() && wanted());
    if (want && !shown) show();
    else if (!want && shown) hide();
    else if (want && !avatar.visible) avatar.visible = true;
    return shown;
  }
  return { step, get shown() { return shown; } };
}
