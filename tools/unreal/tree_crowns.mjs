// A street tree's crown lifted clear of the walk (docs/170). The page's tree models carry leaves down to
// a fifth of their height, and a small tree on a sidewalk had them at a person's waist: 1,096 of the
// Marina's 1,284 kerbside trees hung under the 80 inches of head room a walk must have. The city prunes
// a street tree up over its walk; here each one that hangs lower is drawn so: the trunk under its lowest
// leaves drawn longer, the crown over them drawn in, the tree as tall as it was measured.
//
// Pure (tests/unreal_tree_crowns.test.mjs).

//: 80 in, and two centimetres for the wind. A tree shorter than ``least_m`` has no crown to lift: a
//: sapling between its stakes, left as it is and named by kerbsideTreeLines().
export const CROWN = { head_m: 2.05, least_m: 3.4 };

/** The heights ``y`` of one tree's vertices (its own units) with its crown lifted, or null where nothing is to be done.
 *  ``low``, ``top``: its lowest leaves and its top in those units; ``scale``: metres to a unit. */
export function liftCrown(ys, { low, top }, scale, C = CROWN) {
  if (!(low > 0) || !(top > low) || low * scale >= C.head_m || top * scale < C.least_m) return null;
  const to = C.head_m / scale, trunk = to / low, crown = (top - to) / (top - low);
  return ys.map((y) => (y <= 0 ? y : y < low ? y * trunk : to + (y - low) * crown));
}
