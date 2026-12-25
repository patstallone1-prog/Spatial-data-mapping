# Words, deeds and the known faces

What is said in a robbery, who buys what was stolen, and who may write to you. The rules are
`docs/city/contacts.mjs`, `fence-talk.mjs`, `messages.mjs` and `rules.json` (`contacts`,
`messages.who_writes`); the sidecar's half is `server/live/play-talk.mjs`; the words are
`tools/npc-voices/src/crime.txt`. Written lines and free recorded voices only: nothing is made up at play time.

## Words with their deeds

A `*` before a word in `crime.txt` is its **beat**: what goes with the line happens on that word
(`npc-script.mjs beatAt`: by the recording's own word times, else by how far along the line it is).

| said by | on the beat |
|---|---|
| you, "Hands up. Open the till." | their hands go up as you say it and they turn to you (HandsUp: the take `HandsUp~1`; `~2` and `~3` keep the hands at the waist) |
| the clerk, "It's *open. Just take the money." | the till sounds, HandOver, and the drawer stands open with the money in it |
| you, `R` "Take the money" | the money is yours (`take_till`); 45 s, or 9 m away, and the drawer is shut |
| someone robbed, "Okay, okay. *Here." | HandOver, then the money and the thing |
| a known face, "*Here. Count it later." | HandOver, coins, the money; a car is his and you are out of it |

Those who saw it say so, two at the most. Whoever rings the police is heard doing it.

Where the clerk stands: at the till of a shop with its goods out; behind the counter of a dining room
once you are in it and its lamps say it is the city's own room (`shop-room.mjs` `counterBehind`, from
the plan the room was exported with); elsewhere a step inside the door, as a fitted room's counter is
not known to the sidecar.

## The known faces

Residents already housed near each place, given a part. Nobody is made for it.

| | where | buys | writes |
|---|---|---|---|
| Fiona Kim | the lock-up by the park | goods | yes |
| Mateo Ramirez | the lock-up on the lane | cars | yes |
| Jack O'Brien | the empty pier shed | goods | no |
| Valeria Gonzalez | the long pier shed | goods | no |

`R` near one opens the talk: Sell, then Deal, More or No. The offer opens low in the share a fence pays
(`crime.fences`), goes up once, holds once, and then they walk away from it. Deals done raise it, meetings
missed lower it, dents lower it. Asked about a car, the others send you to Mateo. With a weapon out they
will not deal; with the police after you they go in. Stop a stolen car by Mateo and he comes to its window.
Things change hands in person only: a message settles a price, a place and a time.

A buyer stands 1.1 m out of their door, `beside_m` along the wall where a tree is in front of it
(`rules.json` `crime.fences.places`; the test measures every recorded tree).

## Who writes, when, how often

One message at a time to each player, ten game minutes apart; the rest wait their turn and are dropped when
stale. No row, no message.

| who | when | a day at most |
|---|---|---|
| lawyer, boss, driver, landlord, notices, City Hall, trial | something of yours needs an answer or a time | as `who_writes.rows` |
| car buyer, goods buyer | word of something stolen on you (25 game minutes); an agreed meeting (place, there, missed, lost, the police); something they want, once you have dealt with them | as `who_writes.rows` |

Neither buyer writes while one of their messages waits for an answer, nor while the police are after you.
Gone: neighbours, friends, wrong numbers, the bank, couriers, favours by text, the daily digest, and calls
from anyone but a boss you are late for or your lawyer.

## Not there yet

No free till with a drawer that opens and no banknotes were found among the project's models or its sources,
so the drawer is heard, and said, but not seen to open.
