# 86. Surfaces and textures, and what Poly Haven has for them (2026-11-29)

Every surface the city draws, how it is textured today, and whether Poly Haven (CC0) has
something better. Where it did, it is in: nine near-surface photographs and two park models,
tuned in Blender for the street's light. The surface list is the object catalogue's
(`docs/object-catalogue.json` archetypes and their base materials).

## How a surface is textured

- **Painted canvases.** Almost every surface's map is drawn in code on a canvas (module 07
  `noiseTexture`, `roadTexture`; module 09 `sidewalkTexture`; module 16 `grassTexture`, and
  so on). These carry the surface's colour and its pattern units (slabs, courses, shingles).
- **Near photographs** (module 02 `NEAR_SURFACE`). A CC0 colour photo and normal map per *kind*,
  laid in world metres over a canvas as light and dark about the photo's own mean, so the
  surface keeps its colour and gains real grain and relief. Before this change there were four,
  all ambientCG (docs/51): asphalt, concrete (sidewalks, kerbs, aprons, concrete walls), wood,
  painted wood.
- **Photographed wall materials** (`docs/materials/`, 37 Poly Haven diffuse maps). These paint
  a building's facade when the street photos labelled its cladding (module 07
  `loadPhotoMaterialLibrary`).
- **Models.** Cars, people, street trees, shop goods and kitchen things are imported (docs/83,
  `docs/city/objects.json`). Street furniture and park pieces are built from boxes and cylinders
  in code (modules 18–21).

The street is lit matt (module 02 `PLAIN_LIGHT`: no highlight below roughness 0.35), so a
roughness map would change nothing on a street surface. "Damping the reflectiveness" is done in
the picture instead (below).

## The list

| Surface (catalogue) | Drawn today | Poly Haven | Done |
|---|---|---|---|
| Road, parking lot, tunnel (asphalt) | canvas grain + near photo (ambientCG Asphalt031) + shader aggregate | asphalt_02..; no better than what is there | kept |
| Road paint, crossings | canvas + asphalt photo at a third | — | kept |
| Sidewalk, kerb, curb ramp, apron, median (concrete) | grit canvas + near photo (ambientCG Concrete047A) + one world grid of tooled joints, each square its own shade (below) | concrete_floor..; equal | kept; **squares recut and coloured** |
| Tactile warning | canvas domes | — | kept |
| Public stairs | concrete canvas | — | kept |
| **Building walls, stucco** (40% of the stock) | flat or windowed canvas, **no near photo** | white_stucco_02 | **near kind `stucco`** |
| Building walls, concrete / painted / wood | canvas + near photo | — | kept |
| Building walls, brick / stone (facades) | painted courses (or the photo library) | red_brick, stone_wall | kept: a photo's courses would not line up with the painted ones, and the facade library already covers photo-labelled walls |
| **Lawns, yards, park grass** | 512 px blade canvas (+ grass tufts near) | leafy_grass | **near kind `lawn`** |
| **Tree pits, beds, bare soil** | canvas grit | dirt | **near kind `soil`** |
| **Beach** | canvas mineral grains | coast_sand_01 | **near kind `sand`** |
| **Trails** (nature) | vertex colour only | gravel_ground_01 | **near kind `trail`** |
| Forest floor | its own library (docs/forest-floor.mjs) | forest_leaves_02 | not done: it is its own shader |
| **Courts, playground rubber** | canvas noise | rubberized_track | **near kind `court`** |
| **Flat roofs, tar and gravel** | canvas specks and lap lines | tarred_gravel | **near kind `roof-gravel`** |
| Roofs, shingle / tile / membrane / slab | painted courses and seams | grey_roof_01, clay_roof_tiles_02 | kept: painted courses would fight a photo's |
| **Rubble stone walls** (stairways, retaining) | painted coursed blocks (module 13) | stone_wall | **the photo is the wall**: canvas now flat at the photo's mean |
| **Brick garden / retaining walls** | painted running bond (module 13) | red_brick | **the photo is the wall** |
| Fences (board, picket, chain link) | painted canvases / shader | planks | kept: painted boards are spaced to the fence |
| Hedges | own textures | — | kept |
| Tree bark | own bark canvases + foliage motion shader | bark_platanus | not done: its own shader chain; noted for later |
| Water | own shader | — | kept |
| Glass, metal, signs, ads | own materials | — | kept |
| **Park picnic tables** | 5 boxes (module 18 `picnicParts`) | wooden_picnic_table | **model** |
| **Park benches** | 4 boxes (module 18 `benchParts`) | modular_street_seating (wood slats, cast-iron ends, as in Golden Gate Park) | **model** |
| Street benches, bus shelters | code (module 19) | — | kept |
| Street lights | code cobra-heads (module 21) | street_lamp_01/02 are Victorian lanterns | kept: not San Francisco's |
| Fire hydrants | not drawn | fire_hydrant (European) | — |
| Litter bins | code | metal_trash_can (galvanised can) | kept: not the city's green cans |
| Utility cabinets | code | utility_box_01/02 (European signage) | kept |
| Manhole / sewer lids | code | water_manhole_cover ("WATER") | kept: the city's sewer lids say SEWER |
| Jersey barriers | catalogue only, not drawn | concrete_road_barrier | — (nothing to replace) |
| Rocks, stumps, logs | nature library | coast_rocks, tree_stump | kept (nature library) |

## The near photographs

`tools/materials/polyhaven_near.py` lists each kind's texture and fetches its 1k maps (colour,
OpenGL normal, AO/roughness/metal). `tools/materials/tune_near_photos.py` runs in Blender and
writes `docs/textures/near/{kind}-color.jpg` (1024 px) and `-normal.jpg` (512 px), and
`sources.json` with the source, authors, licence and every tuning value:

- **Ambient occlusion multiplied into the colour.** Under matt light a crevice is dark only if
  the picture says so.
- **Shine damped.** Where the roughness map says the surface was glossy, up to a quarter of its
  brightness is taken off. That brightness was the sky it reflected when photographed.
- **Highlights rolled off** above a knee, and the light and dark calmed about the mean (a power
  under 1), so a photo shot in hard sun does not bring its sun into ours.
- **Colour made neutral** (90% grey), except brick (0%) and stone (30%). The surface's colour
  is the city's; the picture adds grain. Brick and stone replace a painted pattern outright,
  and mortar differs from brick in hue, not lightness.

`--preview` renders every tuned kind on a tile under a 40° sun with its normal map at the page's
relief, for a look before shipping.

| Kind | Poly Haven | Authors | Tile | Laid on |
|---|---|---|---|---|
| stucco | white_stucco_02 | Dimitrios Savva | 1.8 m | stucco walls (module 07 `nearWallKind`) |
| lawn | leafy_grass | Charlotte Baglioni | 2.0 m | every grass texture (module 16 `grassTexture`, including the masked park grass) |
| soil | dirt | Charlotte Baglioni | 2.0 m | tree pits and beds (module 16 `soilTexture`) |
| sand | coast_sand_01 | Rob Tuytel | 6 m (spans 15) | beaches (module 09 `SAND`) |
| roof-gravel | tarred_gravel | Dimitrios Savva | 2.2 m | tar and gravel roofs (module 12) |
| court | rubberized_track | Charlotte Baglioni | 2.0 m | play surfaces and courts (module 18 `rubberTexture`) |
| stone | stone_wall | Charlotte Baglioni, Dario Barresi | 2.0 m | rubble walls (module 13 `stoneWallTexture`) |
| brick | red_brick | Rob Tuytel | 1.4 m | brick garden and retaining walls (module 13 `brickWallTexture`) |
| trail | gravel_ground_01 | Rob Tuytel | 3.0 m | park trails (docs/nature-runtime.mjs) |

All are CC0 1.0 (Poly Haven). Together the 18 pictures are 4.8 MB.

## The park models

`tools/materials/polyhaven_models.py` fetches each model's 1k glTF.
`tools/materials/fit_polyhaven_models.py` runs in Blender and writes
`docs/city/models/street/{model}.glb` and `models.json`:

- **The bench is one bench.** It is assembled from the modular kit's pieces: the seat, back,
  supports, arms, end legs and crossbar. The kit's end legs stand 13–15 cm clear of the seat, to
  leave room for a connector, and are brought in to the seat's ends.
- **Fitted along the ground only.** The table is 1.83 × 1.6 m, against Poly Haven's 3 × 2.24 m;
  the bench is 1.8 × 0.62 m. Heights are kept, so the seat stays at 0.45 m and the table top
  at 0.75 m. The long side lies along +x and a bench's back faces −z, as the box parts they
  replace.
- **Cut to the near budget** (`docs/city/objects.json` `near_max_triangles`, 3,500): the table
  from 10,210 triangles to 3,395, the bench from 12,500 to 3,395.
- **Shine damped.** The roughness, metal and occlusion maps are removed (a texture fetch each,
  for nothing under matt light). Wood is set to roughness 0.88–0.9, the cast iron to 0.6, and
  nothing is metal (painted iron is paint: the catalogue's `cast_iron`). Pictures are 512 px for
  colour and 256 px for normals.

On the page (module 18 `placeParkPiece`, `emitParkModels`) each spot still gets its box parts
first. Once the GLB is in, the model is drawn instanced at every spot (one draw per material)
and the boxes are hidden but kept, so whatever reads the park's parts still has them. The
headset keeps the boxes.

| Model | Poly Haven | Authors | Triangles | File |
|---|---|---|---|---|
| picnic-table | wooden_picnic_table | Ulan Cabanilla | 3,395 | 199 KB |
| park-bench | modular_street_seating | Stuart Attenborrow | 3,395 | 325 KB |

## Checked

In Kerbside City (Marina, headless Chrome via `tools/dev/kb_page.mjs`):

- **Kinds in use:** stucco on 109 wall materials, lawn on 231, trail on 36, roof-gravel on 6,
  and stone, sand, soil and court in place.
- **Loading:** every picture loaded (`NEAR_SURFACE.missed` 0); the shader check found no failed
  programs (665 programs).
- **Models:** 24 picnic tables and 126 park benches drawn as the models, with their boxes
  hidden.

## Sidewalk squares (cut once, each its own shade)

Every sidewalk is cut into three-foot squares once (module 02 `NEAR_SURFACE.scoredColor`):

- **One grid over the world.** The joints were each mesh's own UVs, so wherever two walks
  overlapped or met (a walk over its property-line underlay, a corner where two streets' walks
  meet, a front walk beside the public one) two grids crossed: cuts stopping half way across a
  square, rows a few inches off the next piece's. Now the squares are laid from the world's
  origin in metres and turned to the way of the nearest walk (`NEAR_SURFACE.walkGrid`: every
  walk ribbon hands in its spine; each 6 m cell holds the nearest walk's way within 30 m, a
  quarter turn the same, and ways within 2.5° of one of the city's street grids are that
  grid's: the Marina's is 80.9°). Walks, plazas, front walks and corner quads all cut the same
  lines. The canvas no longer draws joints of its own (nor the diagonal it drew in a narrow walk).
- **Each square its own shade** (`NEAR_SURFACE.walkSquares`), from the owner's samples at
  neutral light: 74% grey, from #8B8C8A to #ACADAB with the faintest green cast (the samples
  #8A8D8D–#ADAEA9), and 26% buff about #B8AF99 (toward the sample #C2B79C, brought a little to
  the greys; the cream #DEDBCD left out as an outlier). A square's lightness is the mean of three
  draws, so the middle tones are the common ones, and 55% of it is its neighbourhood's (a slow
  noise over the squares, about three squares across), so a square is near the shade of those
  it touches and the buff ones come in small clusters. The canvas gives the grit about its own
  mean; the material's tint (a park's darker service concrete) still lays over it.
- **Each square its own roughness**, 0.70–0.93, middle-weighted, written to the material's
  roughness and used by the sun's glint and the rough-diffuse term, so squares catch a low sun
  a little differently.

Kerbs and aprons (`scored: "lip"`) are one pour: no joints, the walks' middle grey.

## Making them again

    python tools/materials/polyhaven_near.py <raw>
    ~/Applications/Blender.app/Contents/MacOS/Blender -b --python tools/materials/tune_near_photos.py -- \
        --raw <raw> --out docs/textures/near --preview <png>
    python tools/materials/polyhaven_models.py <raw models>
    ~/Applications/Blender.app/Contents/MacOS/Blender -b --python tools/materials/fit_polyhaven_models.py -- \
        --raw <raw models> --out docs/city/models/street --preview <png>

A kind's `mean`, `relief` and `detail` in module 02 must match `sources.json`
(`tests/test_polyhaven_surfaces.py`).
