# 187. The intro film on Enter world

Enter world plays a 20-second silent film, *Kerbside: building the world brick by brick*, when
less than 80% of the world is loaded. When it ends you are in the game if the world is ready by
then, else on the usual "Entering the world" page with its bar. The world loads behind the film
all the while.

- Code: `INTRO`, `introWanted`, `playFilm` and `enter` in `docs/home-lobby.mjs`.
- Files: `docs/intro/kerbside-intro.av1.mp4` (2.7 MB, tried first) and `kerbside-intro.mp4`
  (H.264, 6.0 MB, for what cannot play AV1). 1920×1080, 769 frames at 38.45 a second, no sound,
  index first so that it starts at once.
- It is fetched while the home screen is up, unless the device asks to save data; then only on
  the press.
- **Skip** or Esc ends it early. Missing, refused, or standing still for 3 s, it is over and
  you go on in as before: it can never hold anyone up.
- It is not played for someone whose device asks for less motion (the camera turns right over).

The film's own source (frames, scripts, full-quality copy) is not in the repository.
