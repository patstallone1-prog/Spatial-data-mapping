# 197. Short words in passing, three answers

Asked for on 30 December 2026: "the trend is short annoyed phrases rather than full lines for momentary actions", and "a limit of 3 on each
interaction plus of course the choice to just abandon not say anything".

## Why people said witty lines as you ran by

The owner suspected the test for when a line may pass. That was it, in three places:

1. **The writing.** `tools/npc-voices/guess.py` keeps a line only if a blind reader can tell from the line alone which moment it belongs to.
   "Seriously?" fits every moment, so it always failed. `sieve.py` threw out lines that begin like another. What survived were sentences that
   name the occasion, which are the witty ones.
2. **The choosing.** What you did to somebody in passing drew from the same lines (`react`) as a talk about it. Nothing knew how bad it was. And
   no line came again within the hour, so the few short ones were soon used up.
3. **The rationing.** Running past somebody always got an answer, and in Unreal one such remark in four minutes was let through. So the one you
   heard was a whole line.

## In passing

- **Words.** `tools/npc-voices/src/short.txt` (its own list, not put through the guessing test) becomes `short` in `npc-script.json`: 364
  phrases of one to four words for 52 moments. `npc-script.mjs` `passing()` picks one. `react()` is now for talks only.
- **How bad.** `street-manners.mjs` gives each moment a grade: 0 hardly anything (you brush by), 1 a nuisance (walked into), 2 bad (ran into, a near
  miss), 3 dreadful (hit, knocked down). A shoulder brushed gets "Easy." or nothing, a hard bump "Idiot."
- **Who.** `speaksUp()`: at grade 0 about one in five says something, at grade 1 about six in ten, from grade 2 everybody. Hotheads more, cold ones less.
  Whoever lets it pass does not think it over again for 12 s.
- **Not again.** The same phrase is not heard near you for 150 s, nor from the same person for half an hour.
- **New moments:** `brush` (close by at a walk), `drive_by` (a car close by), jumping *at* somebody, and `knocked` (whoever you run over cries out
  first, then somebody who saw it).
- Remarks on being passed have their own ration (`UNASKED.passing_s`: 14 s in Unreal, 6 s on the page) and do not use up the four minutes.
- Witnesses who run and officers who notice you use their short lines too.

Whole lines are left to talks somebody chose to have, to people on the telephone and to two who talk with each other.

## Three answers

`docs/city/three.mjs` chooses: at most three, and one way out ("Leave", "Say nothing" where you are held, "Hang up" on the telephone).

- Each answer is weighed by whose list it is, what has been said, the hour, their mood, whether you were rude, whether a weapon is out. A little
  chance, fixed for the meeting, makes two meetings differ.
- Never two kind words, two excuses or two insults at once. Nobody threatens or hits out of nothing: that comes once there are hard words.
- What was shown and not picked gives way to what was not shown. So every answer comes up.
- Never left out: give up, check out, sell, take the deal, rob with a weapon in hand; in messages "Buy time", "Ask odds", "Promise rent".
- "Small talk" now says what about: "Talk rent", "Talk buses".
- "Say nothing" puts the answers away for 15 s; while an officer holds you they then come back.

| Pop-up | Before | Now |
|---|---|---|
| People, friends, officers, guards, those you hurt | up to 6 | 3 and Leave |
| Stopped, chased, arrested, crash, doctor, ambulance, driver | up to 6, often no way out | 3 and Say nothing |
| Asking a favour | 5 | 2 and "Something else", then 3; Never mind |
| Clerks, talked to; known faces | up to 6 | 3 and Leave |
| At the till (`asks.mjs`) | up to 5 | menu, seat, "Something else" (job, talk, rob); start work or rob first when you came for it |
| Which lawyer | 5 | 3: the cheapest, the best record, one between |
| Text messages, calls | up to 6 | 3; calls also Hang up |
| Door, car, paying, a fine, where to eat, a ringing telephone, the jury's vote | 1 to 3 | as they were |

`choices.mjs` holds every other pop-up to it: of more than three, the rest go behind "Something else".

**Still lists**, because you choose a thing out of them: the menu or goods over a counter, what goes back out of your bag, the pages of the
telephone. The lists are marked `menu: true`.

## Voices

199 of the 364 phrases are already recorded in the same words by some of our voices (679 clips); those are used now. In the commonest moments about
six in ten are heard. The others are shown as text.

The rest is ready and **not started**: `/Volumes/HP P700 1/Kerbside/short-talk-1230/` (`HOW-TO-START.txt`, `batch.txt`, `recorded-already.txt`).
362 phrases, 6,123 clips, 23 voices, about 45 GPU minutes, at most 60. The commonest 2,150 clips come first. `qwen_kaggle.py prepare` writes such a
batch, `send` starts it. `heard.py` now takes "Oh" for "Ow!", or cries would be thrown away.

## Tests

`tests/short_talk.test.mjs` makes every kind of pop-up for many people, moments and turns (three and a way out, needed answers there, every answer
reachable), checks every phrase for four words, and walks, runs and pushes through a crowd. In six minutes: 1 word walking by, 17 running past close.
In three minutes of running into people: 21. No talk was started and no phrase came twice in a minute.

Not tested: how it looks and sounds in Unreal. No C++ is needed: it draws whatever answers it is given.
The help line for the keys (`KerbsideKeys.h`) still says "1 to 6", which is right for a menu.
