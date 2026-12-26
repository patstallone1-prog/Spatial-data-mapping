# 182. Invented voices with sliders

Everybody in the city who speaks has the voice of an invented person: a voice a model made up from a description, never a real person's or
an actor's. The model is Qwen3-TTS (Apache 2.0), run on Kaggle's free cards. These voices replace the reading voices of docs/163.

## The table

`docs/city/voice-sliders.json` holds 35 voices and 14 moments.

- **A voice** has six sliders that are always the same for that person: speed (1 is as anybody), clarity, pitch (in semitones), energy, roughness
  and breath, and one sentence of who they are.
- **A moment** (calm, friendly, joking, annoyed, angry, scared, robbed, clipped by a car, hurt, shouting over the street, on the telephone,
  tired or drunk, a police order, behind a counter) *adds* to those. The sum is held within `limits`, so that nobody turns into a cartoon.
- `lines` says which moment each part of the script is recorded in.

To change how somebody talks, change their row. The next recording uses it; the level, and what a moment does as a line is played, change at once.

The sliders work in three places:

1. **In words, to the model** (`sliders.py` `told`): "talks very fast, hoarse and gravelly ... just nearly run over by a car". So it is acted.
2. **On the recording** (`sliders.py` `shaped`): tempo with the pitch kept, a small shift of pitch, presence, compression, grit.
3. **As it is played** (`voice-sliders.mjs` `played`): the level, always; and a little rate and brightness when a line is said in another
   moment than it was recorded for. A man who is afraid of you says his ordinary lines faster, higher and quieter from the same recording.
   The page does it with the sound itself, the live sidecar with the samples it hands to Unreal.

## Who has which voice

A person keeps one voice for good (`npc-script.mjs` `voiceFor`): by sex, by age, by temper, then by their id. Officers have three voices of
their own, doctors and ambulance crews two, children two, each known face one, you two. A line is only given to somebody whose voice has it
(`tools/npc-voices/cast.mjs`); where nobody has recorded it, the words are shown and nobody speaks. No other voice stands in.

## How a voice is kept the same

VoiceDesign makes a new person each time it is asked, even from the same words. So for each voice it is asked several times, and the most
typical answer is kept as that person's *anchor*. For each moment it is asked again, and the answer nearest the anchor, by a
speaker-recognition model, is kept as the moment's *reference*. The Base model then says every line from that reference, many at a time.

## Making them

```
node tools/npc-voices/cast.mjs                                   # who says what, counted
python3 tools/npc-voices/qwen_kaggle.py refs <folder> <name>     # the people
python3 tools/npc-voices/qwen_kaggle.py record <folder> <name> <refs name> 1     # an hour of lines, most heard first
python3 tools/npc-voices/qwen_kaggle.py fetch <folder>           # packs here, and what is done is remembered
python3 tools/npc-voices/qwen_kaggle.py index <folder>           # one index of all parts
KERBSIDE_VOICES=<folder> node server/live/serve.mjs              # heard in Unreal from this machine
python tools/npc-voices/publish.py --packs <folder>/packs s3://<public store>    # to everybody
```

Every clip is heard again by a recogniser before it is kept. Wrong words, a silence inside, a wrong length or somebody else's voice: said once
more, and if it is no better, left out and written in the part's `made.jsonl`. What is left after the last word is cut off.
