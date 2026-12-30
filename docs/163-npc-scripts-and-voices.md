# 163. What the people say, and how they sound

Status: built and in the game (web page and Unreal's sidecar). Everything said was written afresh on 25 and 26 December 2026: [179](179-street-talk-plan.md). The new lines are not
recorded yet, and are shown as text until they are.

Nobody types to a person in the city. The player is shown up to three things to do and a way out (docs/197), each named in one or two plain words
("Apologize", "Check out", "Attack"), politest first, with its number. Its key or a click does it: the choices are gone at once,
your own character says a whole line, and the other answers aloud.

## Parts

| File | What it is |
| --- | --- |
| `tools/npc-voices/src/*.txt` | The writing. Edit here. |
| `tools/npc-voices/build_script.py` | Builds `docs/city/npc-script.json` from the writing. |
| `docs/city/npc-script.mjs` | Pure module: picks what is said, the hints, the voice, the clip. Its head comment is the interface. |
| `docs/city/talk-bar.mjs` | Speaks the lines and listens in on calls; runs in the page and in the sidecar (`server/live/play.mjs`). |
| `docs/city/talk-run.mjs`, `counter-talk.mjs`, `fence-talk.mjs` | Pure: a conversation in the street or on the telephone, at a counter, with a buyer of stolen goods: what is offered, what is said, what is really done and what comes of it. |
| `docs/city/confront.mjs` | World commands: what an insult, a threat or cash in somebody's hand does. |
| `tools/npc-voices/coverage.mjs` | Prints who can be spoken to and how, counted from the lists the game shows. |
| `docs/city/street-manners.mjs` | Pure: what you just did that people near you would remark on (34 kinds and the dangers). |
| `docs/city/police-words.mjs` | Pure: what the police and an ambulance's crew say as they do it. |
| `tools/npc-voices/scenes.py`, `places.py`, `cards.py`, `topics.py`, `pairs.py` | Every place the game asks for words, as requests for a writing model. |
| `tools/npc-voices/write_kaggle.py`, `sieve.py`, `guess.py`, `compose.py` | The model's session, the sieve, the second reading, and the choice that writes `src/*.txt`. |
| `tools/npc-voices/voice.py` | Records, packs and checks the clips; writes `docs/city/npc-voices.json`. |
| `tests/npc_script.test.mjs` | Every talk ends, every choice has a name and a tone; every place has its full number of lines; how rough, how long and how polite each part is; no five words in a row said twice; voices. |

Audio is not in the repository. Masters (24 kHz wav) and packs (`<group>.<voice>.<n>.webm`, Opus at
24 kbit/s, with a `.json` of jaw and word times beside each) are built under `$KERBSIDE_VOICES` and
published from its `packs/` folder.

## Voices and licences

**The clips in the store are the old script's, by Kokoro. Kokoro is not used for the new lines** (it sounds like a machine: [179](179-street-talk-plan.md), section 8);
what follows describes the old clips and the tool until another voice is chosen.

[Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M), Apache 2.0 (model and its voices), run on
this computer with the `kokoro` package (Apache 2.0). Nothing paid and no account. Thirteen English
voices speak for the people (`VOICES` in `voice.py`: eight main ones a person keeps, five more for
passers-by) and two more, used by nobody else, for the player's own lines. Age is suggested by a
small pitch shift and speed; each sort of person has a pace of their own (`TYPE_VOICE`).

Jaw: one digit 0-9 at 25 a second from the clip's loudness, closed where a word starts with m, b or
p. Word start times are Kokoro's own token times. Loudness is -20 LUFS a clip, silence trimmed.

**Shouts.** Kokoro reads "Run!" as evenly as "Run.": in six voices the two had the same pitch (within a semitone or two), the same
spread and the same brightness. So `voice.py` raises a line that ends in "!" after it is spoken (`raised`): 18% higher with the mouth's own
shape kept, brighter above 1 kHz, pressed, and no longer or shorter, so its word times hold. A line with only some of its sentences
shouted is raised by that share. `KERBSIDE_SHOUT=0` leaves it out. The game plays a line with a "!" 5 dB louder.

## Who says what

- **Temper.** Each person is a hothead, a joker, nervous, cold or chatty (`temperOf`), always the same one. A reaction is said in it.
- **Calls** go by what the speaker is doing (`doingOf`): late for work, at a bus stop, with the shopping. Stand and listen and they
  tell you so (`stare`); step right up and they say it to the telephone (`close`). Either way the call is over.
- **Heard within the hour is not said again** while there is anything else to say. Of telephone calls there is not always: then nobody
  is heard on the telephone there for a while.
- **"He" said of you** is "she" when you are a woman: such lines are made twice by the builder (`who.you`).
- **What just happened beats what is being said.** A blow, a shove, a shot, a crash, a robbery's words, an officer's, or a choice of
  yours stops that person's clip (a fade of 50 ms) and the next line begins in the same step. A line that has waited 1.5 seconds past its moment is
  dropped; what goes with it (money handed over) is still done. The cries of the four people nearest are fetched before they are needed.
- **A choice is a deed.** "Attack" is your own punch thrown at them, "Check out" pays at the till, "Give up" surrenders, "Give money" and "Offer cash" take it
  out of your pocket. What cannot be done just then is not offered. An insult is swung at, laughed off or walked away from by temper;
  a threat makes a hothead swing, a nervous one run, and the rest call the police (offence `threat`).
- **Danger comes first.** A blow, a shove, a shot, a crash or a gun breaks off whatever somebody was saying, a telephone call too, and
  waits for nothing but another cry. If the nearest person has only just spoken, the next one speaks. Anything milder keeps its distance:
  one remark in 4.5 seconds, one from each person in 40 (`street-manners.mjs`; `why()` says who spoke, or why nobody did).
- **No recording of it:** the words are shown for as long as they take to read, from as far off as they would have been heard.
- **Nobody speaks to you unasked** unless you did something. A friend speaks as one when you go up to them; someone you
  hit or robbed says so when you next pass.

## Adding lines and recording again

Write the line under its section in `tools/npc-voices/src/` (the format is at the top of
`build_script.py`). A choice is `> 4 Insult !insult`: its tone (1 kind, 2 friendly, 3 neutral, 4 rude, 5 violent), its name, and what it does if it
does something; the builder refuses one with no tone, a name of three words, a deed it does not know, or two alike in one list. Then:

```sh
python3 tools/npc-voices/build_script.py
node --test tests/npc_script.test.mjs
```

Ids come from the words, so only new or changed lines are recorded. Set up once, with everything on a
disk with room (about 4 GB with the masters):

```sh
export KERBSIDE_VOICES=/path/to/voices HF_HOME=/path/to/voices/hf
uv venv --python 3.12 "$KERBSIDE_VOICES/venv"
uv pip install --python "$KERBSIDE_VOICES/venv/bin/python" "torch==2.8.0" "kokoro==0.9.4" "misaki[en]" soundfile \
  https://github.com/explosion/spacy-models/releases/download/en_core_web_sm-3.8.0/en_core_web_sm-3.8.0-py3-none-any.whl
PY="$KERBSIDE_VOICES/venv/bin/python"
nice -n 15 $PY tools/npc-voices/voice.py synth            # two voices for every line; resumes
nice -n 15 $PY tools/npc-voices/voice.py synth --upto 3   # the main voices for street talk and reactions
$PY tools/npc-voices/voice.py check
$PY tools/npc-voices/voice.py pack
python tools/npc-voices/publish.py --packs "$KERBSIDE_VOICES/packs" --masters "$KERBSIDE_VOICES/wav"      # ready on this machine
python tools/npc-voices/publish.py s3://<public store> --packs "$KERBSIDE_VOICES/packs" --masters "$KERBSIDE_VOICES/wav"
```

On Kaggle's free cards in place of this computer (the same voices, levels and packs):

```sh
python3 tools/npc-voices/voice_kaggle.py start <folder> talk-voices 3
python3 tools/npc-voices/voice_kaggle.py fetch <folder> "$KERBSIDE_VOICES"     # into packs-talk-voices/, beside the old packs
```

### Before they are published

`pack` keeps its index beside the packs and does not touch `docs/city/npc-voices.json`, which always
names packs that are in the store. `publish.py` without a store uploads nothing: it makes the packs
Unreal plays and lists in `docs/city/npc-voices-waiting.json` each line that is recorded and not
published, with its voices. The page shows such a line as text.

The live sidecar reads packs on this machine first and the store's only for what is not here
(`server/live/voices.mjs`): from `KERBSIDE_VOICES`, or with that unset from `server/live/cache/voices`
(not in the repository; a folder of packs with their `npc-voices.json`, or a link to one), or else
`~/Library/Application Support/Kerbside/voices` (the same, for every worktree on this Mac: with none of
them, Unreal showed the words and nobody was heard, 28 December 2026). So Unreal says a waiting line aloud. Words are played
twice as strong there as their loudness beside the street's sounds would give (`SPEECH_OVER`): somebody at your elbow
was at a tenth of the full strength. How far off they are heard is unchanged.

### To publish

The store's upload key (`S3_PUBLIC_*` in `cloud/config/controller.env`) works: tried on the evening of 25 December 2026,
after it had been refused that morning. Then run the last command
above and commit `docs/city/npc-voices.json` and `npc-voices-waiting.json`: it uploads the packs,
writes the index with its new `base`, and empties the list.

`publish.py` also writes each pack as raw mu-law for Unreal, which has no Opus reader the game can
use on a file it has just been sent, and sets `base` in `npc-voices.json`.

(`torch` 2.16 does not load the text front end; 2.8.0 does.) One `synth` at a time: it uses two
threads and waits while the system disk has under 2.5 GB free.

Texts are never voiced, and neither is a line with a `{slot}`: those are read.

## Not checked

The clips were checked by numbers (length against word count, peaks, loudness), not by ear.
Safari's playback of Opus in WebM has not been tried; if it fails there, `pack` can also write m4a.

Robbery's words, the known faces and their sums are in [176](176-words-deeds-known-faces.md). The telephone rings
only for a boss you are late for or a lawyer with your case open.
