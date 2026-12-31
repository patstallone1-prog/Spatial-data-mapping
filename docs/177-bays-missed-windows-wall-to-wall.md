# 177. Windows on bays, missed windows, houses wall to wall, and the ground at landmarks

The owner's list of 25 December 2026, from photographs of the city in Unreal. All of it is worked out by rule when the page
is built; no photograph was read again.

**Windows whole on one side of a bay** (module 25 `frontFaces`, `windowsOnFaces`). A photograph's window is placed along the
front as a flat line; where it lay over a bay's corner it was cut in two and folded round it, on 874 of 2,461 photographed
houses. Now a window stands on the side it is most on. If it is too near a corner it is moved along, and the windows of
that side are made narrower, all alike, only where there is not the room. One read as a single window across most of two
sides is a window on each. Windows clear of their corners are not touched.

**Missed windows** (module 25 `completedFrontOpenings`). Where a storey has fewer windows than the next and every one of them
lines up, the missing one is put back: 82 windows on 69 houses. The fuller row must read the same from left to right as from
right to left, and the missed window's twin on the other side must be there. Without that rule about half were wrong: a
stair's small window beside a bay is on one storey only. Checked against the 14 photographs there are: 13 right (most
behind a tree), one wrong (building 272807653). Marked `inferred_from_alignment`.

Since 31 December 2026 (1547 Francisco Street) also: a window read in a photograph right over a door stays (`windowTooNear`
kept 35 cm over the door's reserved height free and dropped it by 27 cm, so the rule above never saw a gap: the reading was
whole). And one missing between a window straight over it and one straight under it is put back without a twin: a stair's
window is on one storey only. In the squares exported by then that is 76 windows on 55 houses, counted against the glass in the models.

**Wall to wall** (module 8 `partyGapsBetween`, module 12 `partyGapMesh`). Two outlines side by side nearer than 1.2 m have the
slot between them closed with wall, up to the lower roof: 5,813 stretches between 6,838 buildings. No outline is changed.
Not where a path is mapped, nor for car ports, garages and sheds; light wells and wider passages stay open. A closed slot is in the footprint
index, so no window, door, tree or walker goes into it. A corner another house stands against is left square (rounded, it
was a dark groove) and has no corner board.

**The ground at landmarks** (`tools/spawn-kit/hero_ground.mjs` `evenGround`; `even` in `docs/heroes.json`). In the landmark's
own outline the old hill stood up in spikes wherever its model has nothing: it now lies just under the floors beside it. In
Ghirardelli Square the hill lay over 5,683 m2 of floor, 448 after the first repair, 31 now. Within 14 m outside, bumps
under 0.9 m are taken off to the slope round them. Streets, pavements, mapped steps and other buildings' ground stay as measured.

**Flying** (Unreal, `AKerbsideWalker::Fly`): up up down down left right left right on the arrows, and the same to come down.
W A S D go the way you look, Space up, Ctrl down, Shift faster. A picture stop's tenth value is a height to look from.

Tests: `tests/house_fronts_fit.test.mjs`, `tests/hero_buildings.test.mjs`.
