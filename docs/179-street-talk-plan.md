# 179. Street talk: the plan for rewriting what people say

Status, 26 December 2026: every part is written, read line by line and in the script, and both games choose from it. None of it is recorded yet: until it is, a line is shown as text.
What was reached is beside each aim below; what differs from the plan is said where it differs.

## 1. What is wrong now, counted

`docs/city/npc-script.json` held 1,845 lines; it holds about 15,000 now.

| Measure | Before | Aim | Reached |
| --- | --- | --- | --- |
| Lines with any rough word | 0.3% | 25 to 35% of adults' lines (none from children) | reactions 27%, robbing 25%, street talk 22%, calls 18%, police 16%, overheard 11%, clerks 9%, officials 6%, the faces 3%; children none |
| Lines with sorry, thanks, please, okay, hon, dear | 9.5% | under 2%, and then meant or sarcastic | 0.1 to 1.7%; robbing and officials 2.2%; the faces 5% (Fiona says please and means none of it) |
| Words a line, middle value | 8, with 8% over 20 words | 6, and 2% over 16 | 5 to 7; calls and the faces 8. Over 16 words: calls 2.7%, all else under 1% |
| Phone calls | 25, and only by type of person: none knows what its speaker is doing | 260, chosen by what they are doing | 214, by what they are doing (298 were written; the rest were cut as dull, or as one story too often) |
| Reactions to you | 10 kinds, 7 to 16 lines each | 34 kinds, 40 lines each | 53 kinds, 40 or more each and 30 a child's |
| Clerk moments with only a shared line for every shop | 7 of 9 | none | none |

Fewer rough words than was aimed at, on purpose: people swear where that person would, and a clerk, a bank or a mother on the telephone is not that place.

The deeper fault: people explain themselves to you. They tell a stranger a whole small story, kindly, in full sentences. People in a
street want something, are in the middle of something, and do not owe you a sentence.

## 2. What is taken as an example, and what is not

- **Where to write** comes from the present script: every section, topic and moment in it stays, and is written afresh. Its words are not
  shown to the model as examples.
- **The game text the owner named** is public, but it is another studio's script taken out of its files, and nobody has licensed it. It is
  not downloaded, not quoted and not given to the model. What is kept is the manner, in rules of our own (section 4): short, cut off,
  self-interested, funny by accident, quick to turn.

## 3. The writer

- An open model on Kaggle's free graphics cards: 30 hours a week, none used. Two T4 cards hold a 24-billion model.
- Three are tried on the same 40 scenes, their names hidden, and the best one writes: **Dolphin Mistral 24B Venice** (made without the usual
  politeness and refusals), **Dan's PersonalityEngine 24B 1.3** (made for playing characters) and **Harbinger 24B** (made for gritty
  stories). All three must carry the Apache 2.0 licence on their own page, or they are out.
- The "assistant" is taken out three ways: a model that was not trained to be one; no system prompt about helping, only who you are, what you
  want, where you stand and what just happened; and a list of words and openings the sampler may not produce ("I understand", "I appreciate",
  "Look, I", "Well, well", "buddy" at the end of everything, "you know what", explaining what one feels).
- Nothing is spent. If Kaggle refuses, it is asked again later at growing gaps.

## 4. How they talk (the instruction set)

Every scene is asked for from inside one person's head: a card with **who** (job, age, where from, what they are carrying today), **want**
(the one thing they want this minute), **doing**, **what you just did to them**, **nerve** and **mood**. Then these rules:

1. Say the least that gets what you want. Fragments. Drop the subject. Stop mid-word when interrupted.
2. Never explain a feeling; do something with it: mock, bargain, threaten, change the subject, walk.
3. Never answer the question that was asked if a better answer is an insult, a price or another question.
4. No greeting unless you are selling something.
5. Everyone is the main character of a worse day than yours.
6. Swear as that person would, not as decoration: some never do, and are worse for it.
7. The joke is never told as a joke.
8. This is San Francisco: hills, fog, rent, parking, dogs with better coats than people, tech money and the people it priced out.
9. No two lines in a set begin with the same word or make the same move (threat, brush-off, sarcasm, deal, plea, boast, gossip, warning).

Limits: no slurs, nothing sexual, no real people or companies, nothing hateful about a group, no children in anything but childish trouble,
no instructions for real crimes.

## 5. Everything that is written, and how much

Each "line" below is a different thing to say, not a rewording. The last column is what is in the script.

| Where | Situations | Lines each | Lines | Written |
| --- | --- | --- | --- | --- |
| **You bump, block, stare, follow, honk, cut in, splash, block a car, stand in a doorway, film them** and the rest of today's reactions | 34 | 40 (8 for each of 5 tempers) | 1,360 | 2,444 with the next two |
| **You are dangerous**: a gun out, a shot, a fist, someone down, a car mounted on the pavement, blood on you, a chase going by, police about | 14 | 30 | 420 | - |
| **Robbing somebody or a till**: comply, freeze, run, fight, nothing on them, calls it in, after | 17 | 40 | 680 | 629 |
| **Someone you know by sight**: friend, cool, sore, scared, owes you | 5 | 40 | 200 | - |
| **Street conversations** you start (hint words): today's 30 topics and 30 new | 60 | about 55 (openers, 3 or 4 answers each way, a second step) | 3,300 | 3,704 |
| **Behind a counter**: 22 kinds of shop, 9 moments | 198 | 8 | 1,580 | 1,456 |
| **Police**: noticing, telling you to stop, ticket, search, chase, losing you, arrest, letting go, radio | 22 | 30 | 660 | 741 |
| **Ambulance, hospital, court, bank, lawyer, boss, landlord, driver** | 28 | 14 | 390 | 668 |
| **The four known faces** (fences and buyers) | 4 people, 17 moments | 8 | 540 | 539 |
| **Two people talking** near you, picked by who and where they are | 150 talks | 6 turns | 900 | 149 talks, 1,231 |
| **On the phone to a friend**, by what they are doing | 260 calls | 6 to 9 | 1,950 | 214 calls, 1,922 |
| **Texts** | 40 | 8 | 320 | 38 moments, 499 |
| **Total** | | | **about 12,300** | about 13,800 |

### How the game picks a call

`talk-bar.mjs` asks this about everyone within hearing who has a telephone at their ear (`v.onPhone`), once in 75 seconds each. The page and Unreal's sidecar run the same code.

1. **Has something just happened to them?** Somebody you shoved, bumped twice, punched, soaked or nearly ran over, or who was near a shot, gets their
   phone out 9 to 17 seconds later (half of them do, grown people only) and tells someone about *that*: `doing` is `shaken`, and `event` says which
   (`shoved hit car soaked shots`).
2. **Else, what are they doing?** `doingOf(entry)` in `npc-script.mjs` reads it from what the city already knows, first match wins: watching trouble,
   locking a bicycle, their own job (sweeping, a building site, guarding, delivering, a cab), on a break, closing the shop, a crossing, a queue for food, a
   taxi, a bus stop, a table, a bench, the dog, running, back to the car (a ticket, or cannot find it), the gym, carrying, late for work, heading home (beaten, or
   drunk at night), walking, outside a bar, waiting. No match: no call is heard, only the pose.
3. **Which of those calls?** Only ones written for that doing, for that job or type of person if the call names one (three times as likely as an open
   one), and none whose first line you have heard within the hour. If all have been heard, there is silence and not a call of another kind.
4. **You, listening.** Stand still and look for a while: `stare`. Come right beside them: `close`. Either ends what you hear.

### Phone calls, by what the person is doing

Each has 6 to 8 calls (15 for somebody something has just happened to), written so the doing is in the words, and no story is told in more than two:
walking to work late; walking home beaten; on a smoke break; waiting at a bus stop; on the bus; waiting to cross; queueing for food;
eating alone; carrying shopping; looking for the parked car; sitting in a parked car; getting a ticket; walking a dog; running; at the gym
door; pushing a child; locking a bicycle; standing outside a bar; walking home from one; on a bench; delivering; driving a cab between
fares; sweeping; on a building site; guarding a door; closing up a shop; watching trouble across the street.

A call has a **shape** (being broken up with, lying about where they are, selling something, a brother who owes, gossip, a landlord, a scam
that is working, a scam that is not, bragging, a plan going wrong in real time) so no two calls in one place are alike. You hear one side only;
the gaps are where the other person speaks. A call can be cut off by you: each has two lines for when you stare or come too close.

## 6. How it is made

1. **Scenes** (`tools/npc-voices/scenes.py`): the table above written out as cards, by rule, with a fixed seed. Checked: every section, topic, kind and
   moment the game can ask for has one.
2. **Writing** on Kaggle (`tools/npc-voices/write_kaggle.py`): four times as many lines as are needed. Results are saved every few minutes and fetched to the
   HP drive, so a stop loses nothing.
3. **Sieve** (`tools/npc-voices/sieve.py`): out go lines that are polite, long, explaining, near copies of each other (or of the old script), with banned
   words, or that begin like three others. It keeps the count of moves even.
4. **Second reading** (`tools/npc-voices/guess.py`): a guessing test. The model is shown each survivor alone with six moments, its own, three near it and two
   far, and says where it was said. A line that is not put in its own moment goes, and so does one that hands back words of its card or its scene. For a
   telephone call: what is the caller doing, and what is it about and with whom.
5. **I read** at least 40 lines from every section, and any section with more than one bad line in ten is written again.
   What came of it: the model wrote whole telephone calls best when it wrote both halves and one was kept; it wrote street talk, counters and overheard talk
   well after sorting; it was poor at reactions of three words, at officials and at texts, and those are mostly written by hand. Of the single lines about
   5,600 are the model's and 4,500 ours; of the calls 150 and 64; of the overheard talks 129 and 20; of the texts 41 and 458; the faces are all ours.
6. **In the script's own format** (`tools/npc-voices/src/*.txt`), so the builder, the ids, the voices and the tests go on working.

## 7. What changes in the game's code

- `npc-script.mjs`: a call is chosen by `doing`, then job, then type; reactions take a **temper** (hothead, joker, nervous, cold, chatty) that stays with
  a person; the new reaction kinds; a line is not heard twice within an hour by the same player.
- `talk-bar.mjs`, `server/live/play-talk.mjs`, `play-robbery.mjs`: say which of the new things happened, and what a person is doing.
- Clerks use their own shop's lines for every moment.
- The hint words and the player's own lines stay as short, and get rougher.
- Nobody speaks to you unasked unless you did something to them: that rule stays.

### Who can say what: the page, the Unreal city, nobody

Checked 26 December 2026 by reading what each game tells the talk (`street-manners.mjs`, `talk-bar.mjs`,
`police-words.mjs`, `view.mjs`, `server/live/`). In Unreal everything here is decided in the sidecar; Unreal
draws the person and plays the line, and knows nothing of the words.

| Part | Both | Only the page | Only Unreal | Nobody asks for it yet |
|---|---|---|---|---|
| Said to you in the street | all the rest of the 45 | dog, wet, bike_walk (Unreal has no dog of yours, does not say you are in the water, and has no bicycle); fight | shot, after_shot, window, fist, fall, ran_over | film (no camera is told of), the page's `carry`, known_owes, honk_long |
| Your own horn | - | - | - | honk is said of a city car's horn only: neither game has a horn for you |
| Counters | greet, how, chat, bye, hurry, id | soldout (nobody orders at a counter in Unreal) | - | closing (the shops never shut: `HOURS.roundTheClock`), notmine |
| Robbery, tills, witnesses | - | - | all (the page has no robbery) | - |
| The four faces | - | - | all | - |
| Police | all that `police-words.mjs` picks; found (new: walked to the car with something stolen on you) | - | letting_go as you are let out of custody (new) | clean, warning (no stop ends that way in the rules) |
| Ambulance | patient, bystander | - | - | ride |
| Doctor | - | - | discharge, again (new: heard as you come round) | exam, and reception |
| Cab | greet, drop | - | - | - |
| Judge, bailiff, court window, lawyer | - | - | - | all: the trial has its own written captions (`trial.mjs`) and no voice |
| Bank, boss, landlord | - | - | - | all: these talk by text message or in a panel |
| Phone calls, overheard talk | all | - | - | doings the game never puts anybody in: parked_car, on_bus, pushing_child |
| Texts | all | - | - | - |
| Talk in the street | all | - | - | - |

What nobody asks for stays in the script and is left out of the recording until something asks for it.

## 8. Voices

Not recorded yet, and not with Kokoro: heard side by side on 26 December, its best shout still sounded like a machine. Three free
models are being tried on the same 24 lines, a telephone call and an overheard talk: Dia 1.6B (Apache 2.0), Chatterbox (MIT; every
clip carries an inaudible watermark) and Qwen3-TTS (Apache 2.0), which makes a voice and a mood from a description. The people are
made up by the models; nobody real is copied. Nothing is recorded in full before the choice is made by ear.

What the trial gave (26 December, one T4 card a model; measured, not yet heard). "Hours" is the making alone for the whole script on
two T4 cards, reckoned from 24 lines of the script's own average length; checking each clip with a recogniser comes on top.

| Model | right first time | card seconds a line, retries included | hours, one voice a line (14,333) | hours, two voices (28,141) |
|---|---|---|---|---|
| Dia 1.6B | 16 of 24 | 10.8 | 21.5 | 42 |
| Chatterbox | 21 of 24 | about 3.7 | about 7.5 | about 14.5 |
| Qwen3-TTS, a new voice for each line | 22 of 24 | 1.8 | 3.5 | 7 |
| Qwen3-TTS, one kept voice a person | 23 of 24 | 7.8 (one at a time) | 15.5 | 30.5 |

After retries every line was within the limit (at most 15% of its words wrong). Dia hurries: 7 of 24 lines ran above 4.5 words a second, and one clip carries
eight seconds of noise the word check does not see, so a check of length against words is needed too.

Said once each there are 14,333 lines to record (93,200 words): reactions 2,478, robbing 694, police 820, counters and the faces 1,810,
street talk 3,728, answers to what you do 378, your own words 1,246, overheard 1,231, calls 1,808, officials 140. That is their order too, should the free hours run out.
Until a line is recorded it is shown as text.

## 9. When it is good

- Every situation the game can ask for has its full number of lines (a test counts them).
- The measures in section 1 are met (a test measures them, for each section).
- No line shares five words in a row with the old script or with another line.
- A 10-minute walk in the live city: no line heard twice, every phone call fits what its speaker is doing.

## 10. Order of work

1. Scenes and rules. 2. Three models on 40 scenes; choose. 3. Reactions, danger, robbing, police (what you hear most). 4. Phone calls and overheard talk.
5. Clerks. 6. Street conversations. 7. Faces, officials, texts. 8. Code. 9. Voices. 10. Walk and listen.
Each part is put in the game as it is ready.

## 11. What you can say and do

Every choice is something you do, by name, with a tone from 1 (kind) to 5 (violent); the list is put in order of tone in one place (`npc-script.mjs` `byTone`)
and never shows more than three and a way out (docs/197) or two alike. In all: 318 choices inside talks and calls (828 lines of yours, 3,125 answers), 95 by kind of person
(334 and 370; an insult and a threat in the street are answered by temper), 88 answers to a complaint at a counter, and 52 by text (247 answers).

The table is counted from the lists the game shows, by `node tools/npc-voices/coverage.mjs`. "Choices shown" is how many stand on the screen at once; the five columns
are how many different choices of each tone can come up; the last is what they really start, besides words.

| Who, and what is going on | Choices shown | 1 kind | 2 friendly | 3 neutral | 4 rude | 5 violent | What it can start |
|---|---|---|---|---|---|---|---|
| Somebody in the street (each of the five tempers) | 4–6 | 41 | 84 | 49 | 34 | 2 | attack, insult, threaten, give_11 |
| ... who asks you for money | 5–6 | 9 | 15 | 10 | 8 | 2 | give_11, attack, insult, threaten |
| ... whom you bumped into | 5–6 | 10 | 11 | 10 | 8 | 2 | attack, insult, threaten |
| A child | 4–5 | 2 | 6 | 3 | 0 | 0 | – |
| A friend | 5–6 | 2 | 4 | 3 | 2 | 1 | attack, insult |
| Somebody you hit or robbed | 6 | 2 | 0 | 1 | 1 | 2 | threaten, attack |
| The driver you ran into | 6 | 1 | 2 | 1 | 1 | 1 | give_20, threaten |
| Bus or cab driver | 5 | 1 | 2 | 1 | 1 | 0 | – |
| Police on the street | 6 | 1 | 2 | 1 | 1 | 1 | insult, attack |
| ... who has stopped you (a crash, a light, a call) | 6 | 1 | 2 | 1 | 2 | 0 | – |
| ... chasing you | 4 | 1 | 1 | 1 | 1 | 0 | giveup |
| ... with you in handcuffs | 5 | 1 | 2 | 1 | 1 | 0 | – |
| Guard | 6 | 1 | 1 | 2 | 1 | 1 | insult, attack |
| Ambulance crew at work | 5 | 1 | 1 | 1 | 1 | 1 | – |
| Doctor, as you are let go | 6 | 1 | 2 | 1 | 1 | 1 | – |
| Bank, a loan officer | 6 | 1 | 2 | 2 | 1 | 0 | – |
| At a counter (each of the 21 kinds of shop) | 6 | 1 | 3 | 2 | 1 | 1 | menu or goods, attack, checkout, insult |
| A buyer of stolen goods: jack | 5 | 1 | 2 | 1 | 1 | 0 | – |
| A buyer of stolen goods: valeria | 5 | 1 | 2 | 1 | 1 | 0 | – |
| A buyer of stolen goods: fiona | 5 | 1 | 2 | 1 | 1 | 0 | – |
| A buyer of stolen goods: mateo | 5 | 1 | 2 | 1 | 1 | 0 | – |
| Telephone: your boss | 3–5 | 3 | 1 | 4 | 1 | 1 | – |
| Telephone: your lawyer | 3–5 | 2 | 3 | 2 | 1 | 1 | – |
| Text: lawyer | 3–4 | 3 | 5 | 4 | 3 | 0 | – |
| Text: boss | 3 | 6 | 5 | 3 | 4 | 0 | – |
| Text: driver | 3 | 5 | 4 | 2 | 4 | 0 | – |
| Text: landlord | 4 | 1 | 1 | 1 | 1 | 0 | – |

With a weapon in your hand "Rob" is there too in the Unreal city, in the street and at a till; the page has no robbery. "Check out" is there when something is in
your basket, "Give money" and "Offer cash" when you have the cash.

What an aggressive choice brings: the hothead hits back, the nervous one runs, the cold one walks away or calls the police, the joker and the chatty one
answer back and call the police at a threat; a clerk calls the police at a threat; an officer's patience ends at the ticket; attack is a real punch, with everything a
punch brings (they cry out, hit back or go down, witnesses call it in). Somebody you hit or robbed is not over it for half an hour.

Not in the table because nobody is there to be spoken to: someone robbing you (nobody does), the receptions, the court clerk, judge and bailiff (the court asks through its own
cards; their lines are written and nothing says them), a landlord face to face (he writes). A beggar is whoever asks you for eleven dollars. A guard is a passer-by with that job.

## 12. Who starts on you, and how a line gets to your ear (play test, 29 December 2026)

**Who starts.** All the numbers are one table, `UNASKED` in `docs/city/street-manners.mjs`, a row for the page and one for Unreal.

| | Page | Unreal |
|---|---|---|
| Stood still by somebody before they start | 0.55 s, just after you stop | 6 s |
| Before anybody starts or remarks again | no rule | 4 minutes |
| The same person again | 45 s | 15 minutes |
| Two cries at a weapon in your hand | 3 s | 10 s |
| Talk between others | 62 dB, unrecorded lines written | 58 dB, 25 s apart, never written |

What you did to somebody (`DID`: bumped, hit, shot, nearly run over ...) is always answered. In Unreal nobody starts while the phone, a pop-up, a card
or a summons is up, in a shop, at the wheel or at work (`LivePlay.mayStart`). You start a talk by a choice: `whoIsNear`, `asksOf`, `talkTo` in `play-talk.mjs`.

**How a line gets there.** The helper steps ten times a second and Unreal asks ten times a second, so a line used to be 0.2 to 0.5 s late.

1. What you may say is fetched as soon as it is offered (`hints[].n`, `say`), and played at the press. The press tells the helper the number (`said`), so it is not said twice.
2. Their answer is fetched while you speak, and the first words of whoever you face before you talk to them (`play.ahead`).
3. A line is in the snapshot once its file is open, so words and voice come together. After 0.6 s the words are shown without it.
4. A line is told of for as long as it lasts (`late`: how far on it is). It was 1.5 s, and a longer stop of the game lost it.
5. An answer to you is never dropped for being late, unless everything stood still for 8 s. If you walk off, they still say it.

**A talk holds.** Each answer used to put the other person where their day had got to, often out of reach: the talk ended and the answer was lost. They
now stand where they were when it began, and walk on from there.

## 13. Ends, strangers, and nothing that is not there (1 January 2027)

- No talk needs a thing that is not there: 36 street topics, 39 overheard talks, 2 phone calls and about 55 single lines went (a cigarette,
  a light, a dog, a bag, a hat, the bus, the weather). 23 topics are left, all about the two people themselves. Counts in the sections above are
  from before.
- Only a tie the city knows makes somebody other than a stranger: the same workplace, the officer on you, a friend (`play-talk.mjs` `tieOf`).
- An option is there once. What was used, and every line you have been told, is gone from that talk (`talk-run.mjs`). When nothing is left they
  say so (`@leave` `d:` lines, `script.leave.done`) and it closes; for five minutes there is nothing to ask that person (`talk-bar.mjs`).
- `tests/talk_ends.test.mjs` walks every tree for every kind of person to its end.
