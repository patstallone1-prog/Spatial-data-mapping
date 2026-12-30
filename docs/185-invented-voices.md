# 185. Invented voices with sliders

Everybody in the city who speaks has the voice of an invented person: a voice a model made up from a description, never a real person's or
an actor's. The model is Qwen3-TTS (Apache 2.0), run on Kaggle's free cards. These voices replace the reading voices of docs/163.

## The table

`docs/city/voice-sliders.json` holds 34 voices and 14 moments.

- **A voice** has six sliders that are always the same for that person: speed (1 is as anybody), clarity, pitch (in semitones), energy, roughness
  and breath, and one sentence of who they are.
- **A moment** (calm, friendly, joking, annoyed, angry, scared, robbed, clipped by a car, hurt, shouting over the street, on the telephone,
  tired or drunk, a police order, behind a counter) *adds* to those. The sum is held within `limits`, so that nobody turns into a cartoon.
- `lines` says which moment each part of the script is recorded in.

To change how somebody talks, change their row. The next recording uses it; the level, and what a moment does as a line is played, change at once.

The sliders work in three places:

1. **In words, to the model** (`sliders.py` `told`): "talks very fast, hoarse and gravelly ... just nearly run over by a car". So it is acted.
2. **On the recording** (`sliders.py` `shaped`): tempo with the pitch kept, a small shift of pitch, presence, compression, grit. Every clip is
   then brought to -16 LUFS (`after.lufs`). The game's sounds are mixed for speech of -20 (`live.lufs`), so it is turned down by the difference as it plays.
3. **As it is played** (`voice-sliders.mjs` `played`): the level, always; and a little rate and brightness when a line is said in another
   moment than it was recorded for. A man who is afraid of you says his ordinary lines faster, higher and quieter from the same recording.
   The page does it with the sound itself, the live sidecar with the samples it hands to Unreal.

## Who has which voice

A person keeps one voice for good (`npc-script.mjs` `voiceFor`): by sex, by age, by temper, then by their id. Officers have three voices of
their own, doctors and ambulance crews two, children two, each known face one, you two. A line is only given to somebody whose voice has it
(`tools/npc-voices/cast.mjs`); where nobody has recorded it, the words are shown and nobody speaks. No other voice stands in.

Your own lines are recorded in two voices, `player_f` and `player_m`, both of about thirty. In Unreal who you are decides (`server/live/voices.mjs`
`playerSex`, `PLAYERS`): the city's own people by their name (female_03), Epic's by a table (Ada is a woman). No younger or older voice has your lines.

## How a voice is kept the same

VoiceDesign makes a new person each time it is asked, even from the same words, and more so the stronger the mood: a mood asked for that way
was well acted by somebody else. So:

1. For each voice it is asked a dozen times or more for one calm sentence. Kept is one whose measured pitch is where a person of that sex and
   age talks, and which is least like all the other voices. That clip is the person's *anchor*.
2. The Base model says a few words in each mood from the anchor, several times over. The one that is both like the anchor, by a
   speaker-recognition model, and moved in pitch as the mood should be, is kept as the mood's *reference*.
3. The Base model says every line from the anchor or the mood's reference, many at a time. For some moods it is steadier from the anchor with the
   mood told in words; `ways` tries both and keeps the better one for that voice and mood.

Before anything is recorded, a session says three lines in every voice and mood and prints how often a clip is recognised as its own person
among all of them. It also makes a sample to be listened to.
On 27 December 87 of 100 clips were named as their own person among 35 (100 in ordinary talk, 81 to 87 in most moods, 74 angry). After every mood was tried both ways: 93 to 97 annoyed, angry, friendly and shouting, 81 to 87 the others. One voice that
stayed under half was taken out, and its people have the other old woman's voice.

## Making them

```
node tools/npc-voices/cast.mjs                                   # who says what, counted
python3 tools/npc-voices/qwen_kaggle.py people <folder> <name>   # the people, measured, and a sample
python3 tools/npc-voices/qwen_kaggle.py record <folder> <name> <refs name> 1     # an hour of lines, most heard first
python3 tools/npc-voices/qwen_kaggle.py fetch <folder>           # packs here, and what is done is remembered
python3 tools/npc-voices/qwen_kaggle.py better <folder> <name> <refs name> 0.9    # what came out as somebody else, six tries each, the best kept
python3 tools/npc-voices/qwen_kaggle.py index <folder>           # one index of all parts
KERBSIDE_VOICES=<folder> node server/live/serve.mjs              # heard in Unreal from this machine
python tools/npc-voices/publish.py --packs <folder>/packs s3://<public store>    # to everybody
#   --first 1      a pack to try the store with; the index is left alone
#   --page-only    without Unreal's samples; run again without it, only those are sent
```

Every clip is heard again by a recogniser before it is kept. Wrong words, a silence inside, a wrong length or somebody else's voice: said once
more, and if it is no better, left out and written in the part's `made.jsonl`. What is left after the last word is cut off.

## What was recorded on 27 December

The first round: every line once in the voices that need it most. 34,450 clips of the 34,509 wanted, 19.6 hours of speech, in 4,824 packs. 14,325 of the 14,333
lines have a clip. The eight others were refused twice over, and their words are shown.

Of 27,601 clips long enough to tell, 97 of 100 were at first the person they should be. Three moods were mostly somebody else's (the old woman annoyed
or tired, one young woman scared): the mood's own clip had drifted. Those lines, and all others that came out as somebody else, were said six times over,
in half or all of the tries from the calm clip with the mood told in words, and the try most surely that person's was kept. After it 86 clips are still nearer to somebody else (99.7 of 100 are right).
They are kept: the words are right, and most are one of the same two women.

The packs are 296 MB for the page (it fetches the pack it needs, 60 KB or so at a time) and 1.85 GB as plain samples for Unreal (`.ul`, fetched by the line).
A line whose pack is still on its way starts late, while its words are up, or not at all.

The page asks for its packs under the site's own address (`/store/voices/...`), not the store's: there Chrome is refused them (`src/smc/cloud/site.py`).

Only the page's part is in the store so far, and the index says so (`"ul": false`). The live sidecar then hears the packs on its own machine; what is not there
is as if it were not recorded: its words are shown, nobody asks the store, and the log says it once. A pack the store turns out not to have is asked for once.
Where a pack's file cannot be fetched on the page, its words are shown, also when they were not said to you.
