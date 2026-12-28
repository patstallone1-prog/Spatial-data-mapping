# The street trees from Quixel's Megascans

The owner asked (27 Dec 2026) for the game's trees to be Quixel Megascans trees: always the closest
species to the one that stands there, the real species kept beside the Quixel version used, several
sizes and shapes with some slimmer for narrow sidewalks, the best one for each tree's height, full
detail near and less far off.

| | Where |
|---|---|
| Which tree, which form, the label, loading | `docs/megascans-trees.mjs` |
| Drawing them near and far | module 17 (`megascansReady`, `treeNear`) and module 18 |
| Making them | `tools/quixel_trees/` |
| Tests | `tests/megascans_trees.test.mjs`, `tests/test_quixel_trees.py` |

## What each tree is drawn as

By the survey's own species: the same species where Quixel has it, else its genus or family, else a
tree with the same leaf and habit (`ROWS`, with the reason for each). Leaves are tinted to the species:
an olive is greyer, a purple-leaf plum is purple.

| Drawn from Quixel's | For | How close |
|---|---|---|
| Norway Maple Forest | plane, maples, sweetgum, tulip tree | maples: genus; the rest: the same lobed leaf |
| Japanese Medlar | loquats, magnolia, strawberry tree, citrus, bay | loquats: genus; the rest: large leathery evergreen leaves |
| European Beech | figs, Brisbane box, New Zealand Christmas tree, camphor | small smooth oval leaves, grey bark |
| European Spindle | mayten, Victorian box, privet | mayten: family; the rest: leaf |
| Goat Willow | olive, bottlebrush, gums, water gum, blackwood | narrow leaves |
| Yoshino Cherry | cherries, plums, pears, crab apples | genus or family |
| Rowan Saplings | ash, jacaranda, pepper tree, carob | leaves in leaflets |
| European Aspen | ginkgo, poplars | leaf and upright habit |
| Silver Birch, Black Alder, English Oak | birches and elms; alders, limes and hornbeams; oaks | genus, or the same leaf |
| Aleppo Pine | pines, cypress, juniper, yew | pines: genus; the rest: conifers |
| Chinese Fan Palm, Tropical Palm, Alexandra Palm | fan palms, feather palms, cabbage tree | see below |

**Not Quixel's own arrangement.** The cherry is Quixel's trunk and branches with Quixel's beech leaves:
their cherry is in full blossom and has none. Quixel has no grown palm, so its scanned fronds and palm
bark are set on trunks by `palms.py`. The Megaplants files came without pictures, so the leaves are
Quixel's scanned leaves fitted into each tree's own leaf outlines, and the barks are Megascans barks.

**Closer ones exist** for ginkgo, cypress, juniper, cedar, ash and spruce, but Fab gives those to
Unreal projects only, under terms the owner has not accepted.

`window.kerbsideTreeLabels()` lists every tree with its real species, the Quixel tree, the form and its
height; `kerbsideTreeLabels.near(x, z, metres)` those round a place. A tree drawn in full carries the
same in `userData.label`.

## Sizes and shapes

Each Quixel tree gives two to four shapes, from saplings to grown trees, most of them with a natural
crown and a slim one: 84 forms in all (`trees.json`). A tree takes the shape nearest its own height
(the lidar's, else by its trunk) and is scaled to stand exactly that tall; where two are about as near,
its own number picks, so neighbours are not all one tree. The slim crown is used:

1. on a narrow sidewalk (an opening two feet across or less, or a walk under 2.4 m);
2. for a kind that is narrow by nature;
3. where the lidar measured a narrow crown;
4. where the natural crown would reach into the house beside it.

## Near and far

Far: 108 to 870 triangles, all in one 2 MB file loaded before the ground is built. Near (within 90 m,
at most 90 trees): 540 to 9,970, real limbs and every spray, a kit's file fetched the first time one of
its trees is near. The near shape is shared by every tree of its form; only its place is its own, so a
tree in full costs no memory but the first of its form. A leaf card is lit as its crown from either
side (`crownLit`), or half of every crown is black; one seen along its own plane is left out, or its
picture is squeezed there to a long bright spike.

**Limbs are drawn, not thinned** (`limbs.py`). Simplified as meshes to the few dozen faces each has,
most branches kept a tenth to a half of their volume: they went flat and stood under the crowns as
black blades (seen in game, 2026-12-27). A limb is measured instead, its middle line and thickness,
forks and all, and drawn again as tubes. Only a trunk with 300 faces or more keeps its scan's shape.

## In Unreal

The same 84 shapes, each tree chosen by the page's own code from what the export says of it (`TREE_FIELDS`):

    node tools/unreal/quixel_forms.mjs …                      # the kits as forms.glb and forms.json, once
    KERBSIDE_TREES=shapes KERBSIDE_FORMS=<folder> … -script=tools/unreal/quixel_trees.py
    node tools/unreal/quixel_plan.mjs <trees.json> <exports…>  # which shape stands where: trees/tile_<ix>_<iz>.json
    KERBSIDE_TREES=plant KERBSIDE_LEVEL=… KERBSIDE_TILES=… KERBSIDE_GROVES=<exports> … -script=tools/unreal/quixel_trees.py

One actor holds a 125 m square's trees (`AKerbsideGrove`), one instanced component a shape, so a tree costs its place and its
tint and no model of its own; the distant copies are instances too. A trunk stops a walker (one capsule), a crown nobody.
`NameNear` gives a tree's real species and the Quixel tree it is drawn as. `setup_world.py` plants them the same way in a whole
import where the export has a plan. The baked trees are taken out; the pits and grates stay.

## The files are not in this repository

The Fab Standard License allows them inside the game and forbids handing them out, and this repository
is public. They go to the store under `trees/<hash>/`, the hash named in `MEGASCANS_TREES`. Where the
store has none, the page draws the earlier trees (`street-trees.mjs`). The headset keeps its one tree.

    # in a work folder outside the repository, with the unzipped scans (kept on the HP drive,
    # Kerbside/quixel-trees-1227):
    blender -b -P tools/quixel_trees/flatten.py -- src/<tree> flat/<tree>.npz
    python tools/quixel_trees/leafpaint.py <tree>
    python tools/quixel_trees/kit.py <kit>          # and palms.py
    node tools/quixel_trees/pack.mjs --kit kit --out pack --modules <node_modules' folder>
    python tools/quixel_trees/publish.py pack --into store     # try it: KB_STORE_LOCAL=store kb_page.mjs
    python tools/quixel_trees/publish.py pack --store s3://…   # puts it on the web: the owner's word
