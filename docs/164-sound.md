# 164. The sound of the city

The owner, 2026-12-23: "work on adding sounds to the game begin by planning it out and use fade in so
the noise is by proximity to you and only goes if above 1 sound volume notch so its audible do not
try to create the sounds yourself find a sound library and import them from there."

## The rules

1. **Recorded, never made.** Every sound is a recording from a library. The two sounds the city used
   to synthesise (the police siren, the court's gavel) are replaced by recordings.
2. **By how near you are.** A thing is as loud as it would be at that distance: 6 dB less each time
   the distance doubles, less again behind a wall or a closed door.
3. **One notch or nothing.** The volume has ten notches. A sound is played only if, where you stand
   and at the volume you chose, it comes to at least one notch. Under that it is not started, and one
   that falls under it fades out and stops, so nothing plays that nobody could hear.
4. **Always faded.** A steady sound comes in and goes out over about a second, and follows your
   distance smoothly. A short one (a door, a step) has only a few milliseconds of fade, or it would
   lose its beginning.
5. **A few at a time.** At most 24 voices, the loudest first, and a limit for each kind (six engines,
   four walkers' steps), so a busy street is not a roar.
6. **The same in Unreal.** Which sounds there are, where, and how loud is worked out by one module
   (`docs/city/soundscape.mjs`). The page plays its list; the live sidecar sends the same list to
   Unreal, which plays the same files.

## The library

FSD50K (Fonseca and others, 2020): 51,197 Freesound clips, labelled by people and published as a
dataset for reuse, each with its own licence. Only clips marked **CC0 (public domain)** are used, so
nothing is owed; the recordists are thanked by name in `docs/city/sounds/CREDITS.md` all the same.

Freesound, OpenGameArt and Kenney ask AI tools not to fetch from their sites, so nothing is taken from them
directly.

`tools/sounds/build_sounds.py` holds the candidates for every sound. It fetches them, measures each
(length, loudness, clipping, hiss, how steady it is), keeps the best few, trims the silence, joins the
ends of the loops without a click, levels them and writes `docs/city/sounds/` and its list
`docs/city/sounds.json`. The full recordings stay on the HP drive for Unreal.

## What is heard

| Where it comes from | Sounds | When |
| --- | --- | --- |
| The street | distant traffic; each car's engine and tyres by its speed, wet tyres in rain; horns when blocked; brakes; motorcycles, trucks, buses (drive, air, doors), trolley, bicycles and bells, skateboards | the cars and buses near you |
| The emergency services | siren (wail, and yelp in a chase), the radio's beep, car doors | patrol cars and ambulances on a call |
| People | their steps, talk in cafés and queues, laughter, coughs, and the recorded voices (docs/163) | who is near |
| You | your steps by what is under them, jumping and landing, doors, your car (start, door, engine, horn), eating, picking up, the till, coins, the phone | what you do |
| Hits | punches, falls, breaking glass, metal, a crash | as they happen |
| The weather | rain by how hard, thunder, wind by its strength and by trees | the city's own weather |
| The bay | waves by the shore, gulls by day, boats, the fog horns in fog | near the water |
| Life | sparrows and crows by day, crickets at night in the parks, dogs, cats, church bells on the hour, a plane now and then, a leaf blower, building work by day | where they belong |
| Indoors | café talk, dishes, the espresso machine, frying, a fridge's hum, the door's bell; the street dulled by the walls | inside |
| Court | the gavel, the room's murmur | in session |

## Order of work

1. The library, chosen and measured (`build_sounds.py`).
2. `docs/city/sound-levels.mjs`: distance, walls, notches, fades, which voices win. Pure, tested.
3. `docs/city/soundscape.mjs`: from the city's state to a list of sounds. Pure, tested.
4. `docs/city/sound-player.mjs`: the page's player (Web Audio), started by the first key or click.
5. Volume in the phone's Settings: a slider of ten notches, and one each for the street, people and
   you. No new key.
6. The recorded voices (docs/163) through the same player, the jaw following them.
7. Unreal: the same files and the same list.
