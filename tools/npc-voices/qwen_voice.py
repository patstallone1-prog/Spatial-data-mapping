"""The invented people made to speak with Qwen3-TTS (docs/182); runs on Kaggle's cards (qwen_kaggle.py).

1. VoiceDesign makes a voice from words alone, several times over; one of them, pitched as somebody of that sex and age
   is and unlike everybody else, is that person's *anchor* (refs.py).
2. The Base model says a few words in each mood from the anchor, several times; the one that is both like the anchor (by
   a speaker-recognition model, not by ear) and acted is kept as the mood's *reference*.
3. The Base model says every line from the anchor or a reference, their features worked out once, many lines at a time.
4. Each clip is heard again by a recogniser: right words, no noise after them, no long silence; done again once if not.
"""
import difflib
import re
import time

import librosa
import numpy as np
import torch

RATE = 24000
ANCHOR = "I come through here most days, around this time. It's not a bad walk, if you don't mind the hill. You get used to it."
SWAPS = (("god damn", "goddamn"), ("all right", "alright"), ("okay", "ok"), ("\u2019", "'"), ("gonna", "going to"), ("wanna", "want to"), ("gotta", "got to"), ("'em", "them"), ("mister", "mr"), ("yeah", "yeah"))
NUM = {w: str(i) for i, w in enumerate("zero one two three four five six seven eight nine ten eleven twelve".split())}


def norm(s):
    s = s.lower()
    for a, b in SWAPS:
        s = s.replace(a, b)
    return [NUM.get(w, w) for w in re.sub(r"[^a-z0-9 ]", " ", s.replace("'", "")).split()]


def wrong(want, heard):
    """Share of the words that did not come through; a word joined, split or spelt otherwise is not wrong."""
    a, b = norm(want), norm(heard)
    if "".join(a) == "".join(b):
        return 0.0
    d = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        p, d[0] = d[0], i
        for j, y in enumerate(b, 1):
            same = x == y or difflib.SequenceMatcher(None, x, y).ratio() >= .8
            p, d[j] = d[j], min(d[j] + 1, d[j - 1] + 1, p + (not same))
    return round(d[-1] / max(1, len(a)), 3)


class Ears:
    """What is heard in a batch of clips: the words, when each is said, and whose voice it is."""

    def __init__(self, card="cuda", speaker=True):
        from transformers import AutoProcessor, WhisperForConditionalGeneration
        import torchaudio
        self.card = card
        self.kind = torch.float16 if "cuda" in card else torch.float32
        # (A small one hears them all; the large one what the small one did not catch.)
        self.hearers = [(AutoProcessor.from_pretrained(name), WhisperForConditionalGeneration.from_pretrained(name, torch_dtype=self.kind, attn_implementation="sdpa").to(card).eval())
                        for name in ("distil-whisper/distil-small.en", "distil-whisper/distil-large-v3")]
        bundle = torchaudio.pipelines.WAV2VEC2_ASR_BASE_960H
        self.ctc, self.labels, self.F = bundle.get_model().to(card).eval(), bundle.get_labels(), torchaudio.functional
        self.voice = None
        if speaker:
            # (WeSpeaker's ResNet34, CC-BY 4.0: it only measures, nothing of it is in what is recorded.)
            import onnxruntime
            from huggingface_hub import hf_hub_download
            asked = onnxruntime.SessionOptions()
            asked.intra_op_num_threads = 1
            self.voice = onnxruntime.InferenceSession(hf_hub_download("Wespeaker/wespeaker-voxceleb-resnet34-LM", "voxceleb_resnet34_LM.onnx"), asked, providers=["CPUExecutionProvider"])

    @staticmethod
    def low(clips):
        return [librosa.resample(np.asarray(a, np.float32), orig_sr=RATE, target_sr=16000, res_type="soxr_hq") for a in clips]

    @torch.inference_mode()
    def text(self, low, want):
        """What is heard in each, against ``want``."""
        out = self._text(0, low)
        again = [i for i, (w, h) in enumerate(zip(want, out)) if wrong(w, h)]
        for i, h in zip(again, self._text(1, [low[i] for i in again])):
            out[i] = h if wrong(want[i], h) <= wrong(want[i], out[i]) else out[i]
        return out

    def _text(self, which, low, size=32):
        (proc, model), out = self.hearers[which], []
        for i in range(0, len(low), size):
            x = proc(low[i:i + size], sampling_rate=16000, return_tensors="pt").input_features.to(self.card, self.kind)
            ids = model.generate(x, max_new_tokens=100, num_beams=1, **({"language": "en", "task": "transcribe"} if which else {}))
            out += [t.strip() for t in proc.batch_decode(ids, skip_special_tokens=True)]
        return out

    @torch.inference_mode()
    def words(self, a, text):
        """[[word, start, end]] by forced alignment, or [] where it cannot be laid on."""
        said = [w for w in text.split() if re.search(r"[A-Za-z0-9]", w)]
        plain = [re.sub(r"[^A-Z']", "", w.upper()) or "A" for w in said]
        ids, own = [], []
        for n, w in enumerate(plain):
            for c in w:
                ids.append(self.labels.index(c)); own.append(n)
            if n + 1 < len(plain):
                ids.append(self.labels.index("|")); own.append(-1)
        try:
            e, _ = self.ctc(torch.from_numpy(a / (np.abs(a).max() + 1e-6))[None].to(self.card))
            e = torch.log_softmax(e.float(), -1)
            path, score = self.F.forced_align(e, torch.tensor([ids], device=self.card), blank=0)
            spans = self.F.merge_tokens(path[0], score[0].exp())
            step, out = len(a) / 16000 / e.shape[1], {}
            for k, s in zip(own, spans):
                if k >= 0:
                    out[k] = [said[k], out[k][1] if k in out else s.start * step, s.end * step]
            return [[w, round(p, 2), round(q, 2)] for w, p, q in out.values()]
        except Exception:
            return []

    def who(self, low):
        """One unit vector a clip: the same person's lie close together."""
        from torchaudio.compliance import kaldi
        out, name = [], self.voice.get_inputs()[0].name
        for a in low:
            x = np.concatenate([a] * max(1, int(np.ceil(16000 * 1.5 / max(1, len(a))))))           # (a word is too short to know anybody by)
            f = kaldi.fbank(torch.from_numpy(np.asarray(x, np.float32))[None] * 32768, num_mel_bins=80, frame_length=25, frame_shift=10, sample_frequency=16000, window_type="hamming", dither=0.0)
            v = np.asarray(self.voice.run(None, {name: (f - f.mean(0)).numpy()[None]})[0]).reshape(-1)
            out.append(v / np.linalg.norm(v))
        return out


def pitch(a, sr=RATE):
    """The middle pitch of a clip (Hz), by how far each piece of it repeats itself; 0 where nothing does."""
    n, h, top, out = int(sr * .05), int(sr * .02), float(np.sqrt((a * a).mean())), []
    lo, hi, win = sr // 450, sr // 65, np.hanning(n)
    for i in range(0, len(a) - n, h):
        x = a[i:i + n]
        if np.sqrt((x * x).mean()) < top * .5:
            continue
        r = np.fft.irfft(np.abs(np.fft.rfft((x - x.mean()) * win, 2 * n)) ** 2)[:n]
        r = r / (r[0] + 1e-9) / (1 - np.arange(n) / n + 1e-3)
        k = lo + int(np.argmax(r[lo:hi]))
        # (The shortest that is nearly as good: twice as long repeats as well.)
        near = [m for m in range(lo + 1, k) if r[m] > .9 * r[k] and r[m] >= r[m - 1] and r[m] >= r[m + 1]]
        if r[k] > .5:
            out.append(sr / (near[0] if near else k))
    return float(np.median(out)) if len(out) > 5 else 0.0


def tidy(a, words):
    """The clip without what is left after its last word or before its first: (audio, words, seconds cut)."""
    if not words:
        return a, words, 0.0
    hop = RATE // 100
    rms = np.array([np.sqrt(np.mean(a[i:i + hop] ** 2)) for i in range(0, len(a), hop)])
    floor, end = max(.006, rms.max() * .05), words[-1][2]
    k = int(end * 100)
    while k < len(rms) and rms[k] > floor and k < (end + .45) * 100:       # (the word's own tail rings out)
        k += 1
    head, tail = max(0, int((words[0][1] - .12) * RATE)), min(len(a), int((k + 6) * hop))
    cut = head / RATE + (len(a) - tail) / RATE
    return a[head:tail], [[w, round(p - head / RATE, 2), round(q - head / RATE, 2)] for w, p, q in words], round(cut, 2)


def fault(text, a, words, heard, lead=0.0):
    """Why a clip will not do, or None: wrong words, too long or short for them, a hole in it, noise left at the end."""
    n, length = len(text.split()), len(a) / RATE
    if wrong(text, heard) > (.12 if n > 4 else .0 if n < 3 else .26):
        return "words"
    if not words:
        return "not aligned"
    if length < .16 + n * .1 or length > 1.6 + n * .85:
        return "length"
    if any(words[i + 1][1] - words[i][2] > 1.1 for i in range(len(words) - 1)):
        return "silence"
    if np.abs(a).max() < .01 or not np.isfinite(a).all():
        return "no sound"
    return None


class Maker:
    def __init__(self, kind, card="cuda", dtype=torch.float16):
        from qwen_tts import Qwen3TTSModel
        self.m = Qwen3TTSModel.from_pretrained(f"Qwen/Qwen3-TTS-12Hz-1.7B-{kind}", device_map=card, dtype=dtype, attn_implementation="sdpa")
        self.card, self.spent, self.made, self.full = card, 0.0, 0.0, 0
        # (The sound is made of the codes a few at a time: all at once is what the card had no room for.)
        codec = self.m.model.speech_tokenizer
        whole = codec.decode

        def by_parts(codes, *more, **kw):
            if not isinstance(codes, list) or len(codes) <= 6:
                return whole(codes, *more, **kw)
            sounds, rate = [], None
            for i in range(0, len(codes), 6):
                w, rate = whole(codes[i:i + 6], *more, **kw)
                sounds += list(w)
            return sounds, rate

        codec.decode = by_parts

    def _done(self, t, w, sr):
        out = []
        for q in w:
            q = np.asarray(q, np.float32).squeeze()
            out.append(q if sr == RATE else librosa.resample(q, orig_sr=sr, target_sr=RATE))
        self.spent += time.time() - t; self.made += sum(len(q) for q in out) / RATE
        return out

    def halved(self, f, *lists):
        """``f`` of the lists, by halves where the card has no room for all of them at once."""
        try:
            return f(*lists)
        except torch.cuda.OutOfMemoryError:
            torch.cuda.empty_cache()
            self.full += 1
            n = len(lists[0]) // 2
            if not n:
                raise
        return self.halved(f, *[q[:n] for q in lists]) + self.halved(f, *[q[n:] for q in lists])

    def design(self, texts, how):
        return self.halved(self._design, texts, how)

    def _design(self, texts, how):
        t = time.time(); w, sr = self.m.generate_voice_design(text=texts, language=["English"] * len(texts), instruct=how, max_new_tokens=300)
        return self._done(t, w, sr)

    def prompt(self, a, text):
        """A reference worked out once."""
        return self.m.create_voice_clone_prompt(ref_audio=(np.asarray(a, np.float32), RATE), ref_text=text, x_vector_only_mode=False)[0]

    def say(self, texts, prompts, instruct=None, seconds=12, heat=.9):
        return self.halved(lambda x, p, i: self._say(x, p, i if instruct else None, seconds, heat), texts, prompts, instruct or [None] * len(texts))

    def _say(self, texts, prompts, instruct=None, seconds=12, heat=.9):
        kw = {"temperature": heat}
        if instruct:
            kw["instruct_ids"] = [self.m._tokenize_texts([self.m._build_instruct_text(i)])[0] if i else None for i in instruct]
        t = time.time(); w, sr = self.m.generate_voice_clone(text=texts, language=["English"] * len(texts), voice_clone_prompt=prompts, max_new_tokens=int(12.5 * seconds), **kw)
        return self._done(t, w, sr)
