# 181. Basketball in the Unreal version

The game of docs/180, on the courts of the Unreal city: walk on, take the ball, play whoever is there.
Asked for on 2026-12-26, with new players and detailed shoes.

## 1. One game, two pictures

The rules, the ball and the captured movement are the page's own files (`docs/city/hoops/`), not a copy.
They run beside the live city, in a thread of their own, and Unreal draws the answer.

| Part | Where | Does |
|---|---|---|
| The courts | `server/live/hoops.mjs` | Reads the map's basketball courts, counts the homes near each, keeps the city's walkers off them. `GET /hoops`, `POST /hoops`. |
| The games | `server/live/hoops-host.mjs`, in `hoops-worker.mjs` | Who comes at what hour, the games, you in them. |
| The picture | `KerbsideHoops.cpp` | Floors, baskets, nets, players, ball, aim, shot bar, keys. |

Unreal asks once a frame, over a socket of this machine's only (UDP on 127.0.0.1): where you are, how you
look, your keys, and how long the frame was. The games go on by exactly that long and answer at once. So
nothing is guessed between two moments: a ball in a hand stays in the hand at any frame rate. The picture
is one frame behind your keys.

An answer has every bone already turned. The game measures each body once (its bones as they came in,
`BodyJson`) and poses it with the page's `wear.mjs`; Unreal only sets the turns. That is why the ball
meets the palm of a tall player and a short one alike. `tests/live_hoops.test.mjs` puts a body together
from its packet as Unreal does and finds every joint within 6 mm.

Times: ten players take about 1 ms of the thread's frame. A full court is under 9,000 bytes.

## 2. Playing

As on the page. Enter on a court with a game on, or walk to a ball nobody has.

| Key | With the ball | Without |
|---|---|---|
| W A S D, mouse | move, aim | the same |
| Q | hold for the bar, let go in the green | |
| Space | shoot as well | jump: block, rebound, arms up by themselves |
| E | pass | ask for the ball |
| X | change hands | steal |
| F | fake | |
| Shift | sprint | sprint |
| Esc | leave; the ball rolls back toward the middle | leave |

A large line over the keys says the one that matters just now (byte 40 of the answer, `game.mjs TIPS`).
Nobody comes or goes while you are on the court.

While you play, the keys are the court's: `AKerbsidePlay::IsHeld` says so to the shops, the work button,
the punch and the phone. If the police or an ambulance take you, you are out of the game first.

## 3. The players

Fourteen, all in Humanoit's bodies (docs/168), Unreal only: eight of the city's own people dressed for
it, and six made for the court (`tools/people/hoops_players.json`), 177 to 194 cm. Ten are men and four
are women, nearly all young. Each has four sets of colours and four or five of shoes, so two who share a body are
not dressed alike. Somebody's body is always the same one, and is drawn at most 4.5% off its own size.

A shot lifts the arms as nothing else in the city does, and skin came through the sleeves: what lies well under the
clothes is left out of a player's body (`hidden`, wear_human.py). You may play as any of the walkers, a MetaHuman too:
she is posed by the mannequin's bones, whose names the game knows (`EPIC`, hoops-host.mjs).

    tailor.py <who>_hoops -> skin_life.py -> wear_human.py -> hoops_setup.py

## 4. The shoes

`tools/people/hoops_shoes.py` builds eight designs of our own, with no maker's mark: a canvas high top, a
leather high top, a mid with an air bag, a woven low, a strapped high, a scaled low, a caged mid and a
gum-soled low. Each is modelled, about 8,000 triangles: midsole and outsole, upper, padded collar, tongue,
eyelets, laces tied in a bow. The pictures (2048) hold the stitching, holes and weave, and how much of
each of three colours is where, so one design is dyed many ways. `hoops_fit.py` puts them on a foot, over
a ribbed sock of the height the outfit asks for.

## 5. The courts

* **Floor.** The page's worn paint (docs/180 section 10) and its lines, worked out in the material
  (`COURT_HLSL`), so a line is as sharp at your feet as across the court. It is painted on the pad that is
  there by a decal: laid over it as a flat sheet, half of Moscone's went under the ground.
* **Slope.** A real pad drains to one side. `Lie` measures the ground at 35 places and finds the plane
  nearest to it; the game is played flat, and everything of it is drawn that much higher or lower.
* **Old baskets.** A city imported before this has the export's plain ones: `hoops_old_baskets.py` takes
  them out once. An export made since leaves them out.
* **Baskets, ball.** The page's meshes (`hoops_models.mjs`), chipped steel and scanned leather.
* **Nets.** 144 cords a net that swing as the ball goes by, and rest when nothing has touched them for 2 s.
* **Sounds.** The page's, written to files (`hoops_sounds.py`).

A court stands within 260 m of you and is taken down past 300 m. The players' bodies are let go of
390 m from any court.

## 6. Bringing it in

    node tools/unreal/hoops_models.mjs <folder>/unreal
    python tools/unreal/hoops_sounds.py <folder>/unreal
    python tools/people/hoops_shoes.py <folder>/shoes
    KERBSIDE_HOOPS=<folder> UnrealEditor-Cmd Kerbside.uproject -run=pythonscript -script=hoops_setup.py

`setup_world.py` calls it too. What is not in the folder is said and left out. `KERBSIDE_HOOPS_CROWD=6`
puts six on every court whatever the hour, for pictures. For pictures with
nobody at the keys, `Kerbside.HoopsKeys wq` holds W and Q, `j` joins the game you stand at. `Kerbside.HoopsScene`
1 to 4 sets a moment up: a team mate has the ball, you have it, somebody shoots in front of you, and the same with you going up
for it (none of these is in a shipped build).
