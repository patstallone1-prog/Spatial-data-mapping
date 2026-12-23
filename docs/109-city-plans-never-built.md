# 109 · City mode: plans written up and never built (ledger, 2026-12-05)

> **Status, 2026-12-23:** OUT OF DATE IN PARTS. Since 2026-12-05: Cow Hollow, Pacific Heights and Russian Hill are in (docs/124), Unreal has merged far blocks (docs/157), 24 hero buildings stand (docs/162). The rest of the list still holds.

Every plan, "not done" list and "next" step written for Kerbside City (not Explore) since docs/37,
checked against the code on main (fc3af56a9) and the later write-ups. An item is listed only where
the code has none of it, or the part named here is still missing. Where a later round built part of
a plan, the built part is left out and only the rest is listed. Explore-only work (photogrammetry,
glasses, aerial imagery pipelines) is not here.

The number in brackets is the write-up the plan is in.

## 1. Whole plans never started

| Plan | What it is | Where |
|---|---|---|
| Sound | One positional sound graph (Web Audio, a panner per emitter, 24 voices): traffic hiss by speed and wet road, buses kneeling, brakes, gulls, café clatter, the fog horns on fog, footsteps by surface from the object catalogue. Today only the police siren and the court's gavel make a sound. The phone's Settings says so. | [94 A1], [79] |
| All of urban San Francisco | `cityLock` turned into a moving window (the next neighbourhood prepared as you walk to it, people and cars handed over at the border), the simulation split by district (only yours stepped person by person), the server as rows and an event log sharded by district, interiors made by need. Order: Cow Hollow and Pacific Heights first, then North Beach / Chinatown / FiDi, SoMa and the Mission, Richmond and Sunset, the hills, parks and waterfront. Nothing built. | [94 B] |
| Far blocks merged (HLOD) and impostors | Every far block one mesh and one material, impostors past 600 m, so a dense district costs what the Marina does. Also what docs/93 says a steady 40 fps needs. | [94 B4], [93], [49] |
| The simulation in a worker | Traffic and people (fleet.mjs, people.mjs) in a Web Worker with its own heap: takes the largest non-GPU load off the frame and off the 4 GiB heap. | [49] |
| Double parking and kerb conflicts | Delivery vans and ride-hail stopping in the travel or bike lane with hazards on, cars waiting then going round; rates per block from shop and restaurant counts. | [94 A3] |
| City records on a schedule | Street-sweeping schedule by block side (cars moved the night before, tickets, the sweeper on its real day), Recology collection day (bins out the night before, the truck at dawn, bins left on the pavement), street-use and DBI permits (scaffolds, closed lanes, cranes, dumpsters), utility trenches and road plates, 311 cases fixed on the city's median time. Sweepers and a refuse round exist (12-03) but not on the city's own calendars; permits and sweeping by permit were deferred by you. | [94 A2], [95] |
| Fog and wind, wear | Fog by the real pattern, wind; wear and grime on things that get used. | [94 A6, A8] |
| One event layer | Plans that change mid-day: a crash delaying a friend, rain emptying café tables, a closed shop sending someone to the next one. Today only a meeting is added, and only before the day starts. | [95], [94 D1] |
| Needs over the schedule | Each person carries hunger, money, tiredness, mood, errands, social; a scorer picks the next activity when something changes; a failed step is replaced, not dropped (small HTN errands that can fail and be repaired). | [94 D1–2] |
| Perception | Sight cones and hearing (horn, shout, crash, siren); only what someone perceived changes their plan. | [94 D3] |
| Driver variety and parking search | Risk, patience and courtesy as traits; drivers circling near their destination for a space. | [94 D5] |
| Fight code on hit volumes | `fight.mjs` over `hit-volumes.mjs`: cars' 29 parts with per-part damage on the server and drawn, objects by their catalogue `hit` field, counter-punches on the walker by volume, the per-frame broad phase (`createHitWorld` is built and tested, not fed). | [100 §1, §2], [101] |
| Systems grown into patches | One paint plan for the seven modules that draw road paint; one walkable-surface query instead of the 17 sources in `walkerGroundInfo`; one shared spatial hash for the 45 `…Near` functions; page modules renamed and split into `.mjs` by content (ground, walls, paint first); the light patch split into named chunks; one 17-part body; one owner of a house's inside lining; a written hand-over table for the ~10 ways a house is drawn; one camera state for the 5 camera owners. | [100 §3] |
| Mode-aware 3D navigation | A connected route network with heights and stair costs, a route API and the blue route drawn over the world. Plan only. | [3d-navigation-plan] |
| Interiors stack (heroes) | Hero buildings on DeepSeek plus ProcTHOR-style tables, the asset library with licences, one detailed interior drawn at a time. The physics half was built (docs/90); the hero pipeline was not. | [89 Part 1] |
| Photo lanes gate | Benchmark truth on 60 faces, `measure_road_imagery.py` on reviewed masks, `parking_bands.json`, lane paint as a confirmation layer. | [38 §4] |

## 2. Plans partly built: what is left of each

| Plan | Built | Left |
|---|---|---|
| Staff who work [94 C] | Shop-floor staff tasks and shoppers in aisles (`shop-floor.mjs`, 12-03); enterprise counts. | A task board per business from its own state (serve, take order, run food with `kitchen-chef`, check back, bill, bus tables, restock from real shelf counts, receive deliveries, clean, open/close, assist), roles and staffing by hour, detail by distance (walked inside, stepped through a window, numbers beyond), understaffing lines, the manager at the till. Clips: carry box, wipe, sweep, mop, notepad, pour, tray, card terminal. |
| Smarter people [94 D] | npc-mind chats and gossip by hops (12-03); the NPC engine V3 (docs/106–107). | Memory of the player kept on the server for people you dealt with; groups walking in formation, crowds at a performer or a crash; LLM decisions for people you deal with (today only conversation); detail by distance for minds; the realism checks (nobody idle 3 game-minutes without reason, queue lengths against busyness curves, pedestrian counts against SFMTA's, activity shares against ATUS). |
| NPC engine [106, 107] | Engine in the page for stops, standing near, meetings, sides, holds. | Walking back to a pocket, reroute / substitute / abort (no host callbacks), the engine's door queue, its own talk/sit/watch, formation. Stress targets not met at 48 people (84.8–88.3% arrived; crosswalk stops and deadlocks worse at 48). People still stand on the roadway from fleet.mjs's own placement. |
| Feel real [94 A] | Real opening hours and owner-edited hours (docs/95), litter, refuse round, sweepers, weekend events. | Busyness: lines where and when they form (brunch on Chestnut, coffee at 8:15), "for lease" in vacant fronts, sold out / cash only / back-in-10 signs; queues at doors, outdoor seating, bins out on collection day; people being imperfect (crossing mid-block when clear, rolling a stop, drifting on a phone, stopping to read a menu, a parent with a child). |
| Businesses, law, careers [37] | Jobs, experience, reliability, promotions, recruiters, businesses and court (built 11-12 onward). | (Nothing open from the plan's own list that was found missing.) |
| Animals [56, 57] | Pets, walked dogs, stoop cats, birds, rats, injuries and the vet. | Marine animals (fish, sharks, porpoises), coyotes, licences and leash law, neglect, insurance, pets synced between players, a pet drawn on the car seat. |
| Hit reactions, bodies, crashes [80] | The law and most reactions. | A car through a wall stops at it (does not go in); fallen fence panel not drawn; the player's own body hit by a car is knocked back the old way; a shelf sheds packets, not its own products; litter trodden on is neither drawn nor heard; city cars never leave the road; wall cladding taken as stucco; the server prices a crash by speed, not by the change of speed the page works out. |
| Shopping in person [54] | Shopping, baskets, carts, favours. | Shoplifting (walking out with goods unpaid is not theft yet); stockers refilling the exact gaps you made; a lift uses a taxi model. |
| MakeHuman crowd [55] | The crowd, clothing packs (12-03). | Level of detail by distance for fine detail up close; carrying, sitting and sports clips (people doing those use the jointed figure); hoodies, jackets and coats. |
| Animation [82, 85] | Quaternius and Mixamo moves, Kimodo variations. | Four Kimodo takes unused (BusStand, CarryTray, Browse, the walker's Walk/Run); the work clips that staff need (above). |
| Phone [79] | Home screen, apps, swipe to close. | Sound; switching account online/offline in Settings; shipped listings between players (carrier flow is NPC-only); dropping a task from the phone. |
| House detail [100 §5, 101] | Reveals, trim, sashes, muntins, belt courses, downspouts, meters, numbers, mailboxes, lamps, vents, grime, blinds (house-detail.mjs in the near shell). | Wrought-iron gates in recessed entries where the photograph saw none; relief on roofs, fences and paving [105]; offices still use the interior-mapping shader behind glass (you want real rooms everywhere). |
| Frame time [76, 93] | Compile gate, rehearsal, sliced tiles, packed buffers. | Rooms built in one call (`mountGeneratedInterior`, up to ~200 ms); GLB pictures decoded on the main thread (30–70 ms); a program still linked now and then into the light map's picture; traffic's `vehicleAt`/`step` garbage (~20 MB/s); a 0.78 s frame as the loading screen lifts. |
| Heap [52] | Garbage halved, host world let go. | Dropping the CPU copy of canvases drawn once (~430 MB), releasing typed arrays nobody reads after upload, data loaded once for host and guest (~70 MB), spreading the arrival burst. |
| Server [45, 48] | Authoritative server, Realtime push. | A row per player and an event log (today every action rewrites the whole world under one compare-and-swap: ~150 players, 8–10 actions a second for the city); incremental sync. |
| Traffic [40, 49] | Junction clusters, twin one-way lanes, IDM-like following kept as the old gap rule. | Knots inside big junctions (~3.5 a minute, untied out of sight); buses carry few (no transfers); balances too large for real rents; both parents do the school run; drivers swerve round moving things. |
| Cameraman [70] | Built and tuned (docs/70 "As built", 11-25). | The phone close-up shot exists but nothing triggers it (you said later). |
| Cars [97] | Six cars rebuilt. | The fleet pack's cuore, jeep, porsche and truck untouched; far bumpers and tail lamps blur; the Sonata's inner arch, the GLK grille. |

## 3. Data waiting to be applied

| What | State |
|---|---|
| Building height fill (City3D → 3dfier → GBA) | Measured with `--no-apply`; applying it to the payloads is pending [68]. |
| Imagery-truth follow-ups | Detected courts and straightened gutters (311 lines in the journal) recorded, not rendered [50]. |
| Every-home interiors | The stored interiors predate the current window positions; a rerun is needed. |
| Survey islands | 113 unconfirmed survey rings are still left out (no pole, signal or crossing on them) [98]. |
