# 163. What the people say, and how they sound

Status: built (script, module, tools); wired into the game separately.

Nobody types to a person in the city. The player is shown one-word hints, their own character says a
whole line, and the other answers aloud.

## Parts

| File | What it is |
| --- | --- |
| `tools/npc-voices/src/*.txt` | The writing. Edit here. |
| `tools/npc-voices/build_script.py` | Builds `docs/city/npc-script.json` from the writing. |
| `docs/city/npc-script.mjs` | Pure module: picks what is said, the hints, the voice, the clip. Its head comment is the interface. |
| `tools/npc-voices/voice.py` | Records, packs and checks the clips; writes `docs/city/npc-voices.json`. |
| `tests/npc_script.test.mjs` | Every talk ends, hints are one word, no assistant talk, length spread, voices. |

Audio is not in the repository. Masters (24 kHz wav) and packs (`<group>.<voice>.<n>.webm`, Opus at
24 kbit/s, with a `.json` of jaw and word times beside each) are built under `$KERBSIDE_VOICES` and
published from its `packs/` folder.

## Voices and licences

[Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M), Apache 2.0 (model and its voices), run on
this computer with the `kokoro` package (Apache 2.0). Nothing paid and no account. Thirteen English
voices speak for the people (`VOICES` in `voice.py`: eight main ones a person keeps, five more for
passers-by) and two more, used by nobody else, for the player's own lines. Age is suggested by a
small pitch shift and speed; each sort of person has a pace of their own (`TYPE_VOICE`).

Jaw: one digit 0-9 at 25 a second from the clip's loudness, closed where a word starts with m, b or
p. Word start times are Kokoro's own token times. Loudness is -20 LUFS a clip, silence trimmed.

## Adding lines and recording again

Write the line under its section in `tools/npc-voices/src/` (the format is at the top of
`build_script.py`), then:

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

### Before they are published

`pack` keeps its index beside the packs and does not touch `docs/city/npc-voices.json`, which always
names packs that are in the store. `publish.py` without a store uploads nothing: it makes the packs
Unreal plays and lists in `docs/city/npc-voices-waiting.json` each line that is recorded and not
published, with its voices. The page shows such a line as text.

The live sidecar reads packs on this machine first and the store's only for what is not here
(`server/live/voices.mjs`): from `KERBSIDE_VOICES`, or with that unset from `server/live/cache/voices`
(not in the repository; a folder of packs with their `npc-voices.json`, or a link to one). So Unreal
says a waiting line aloud.

### To publish

The store's upload key must work (`S3_PUBLIC_*` in `cloud/config/controller.env`; on 2026-12-25 the
store answered `InvalidAccessKeyId`, and only the owner can renew it). Then run the last command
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
