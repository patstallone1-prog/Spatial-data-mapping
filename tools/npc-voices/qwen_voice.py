"""The invented people made to speak with Qwen3-TTS (docs/182); runs on Kaggle's cards (qwen_kaggle.py).

1. VoiceDesign makes a voice from words alone, several times over; the most typical of them is that person's *anchor*.
2. For each moment it makes the same person several times again, in that mood, and the one nearest the anchor (by a
   speaker-recognition model, not by ear) is kept as the moment's *reference*.
3. The Base model says every line from that reference, the features of which are worked out once, many lines at a time.
4. Each clip is heard again by a recogniser: right words, no noise after them, no long silence; done again once if not.
"""
import difflib
import re
import time

import librosa
import numpy as np
import torch

RATE = 24000
ANCHOR = "No, I told you, I was standing right there by the bus stop. He walks up, he looks at me, and he goes, is that yours? And I said, yeah, it's mine. Who's asking?"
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
        self.card, name = card, "distil-whisper/distil-large-v3"
        self.kind = torch.float16 if "cuda" in card else torch.float32
        self.proc = AutoProcessor.from_pretrained(name)
        self.model = WhisperForConditionalGeneration.from_pretrained(name, torch_dtype=self.kind, attn_implementation="sdpa").to(card).eval()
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
    def text(self, low, size=48):
        out = []
        for i in range(0, len(low), size):
            x = self.proc(low[i:i + size], sampling_rate=16000, return_tensors="pt").input_features.to(self.card, self.kind)
            ids = self.model.generate(x, max_new_tokens=100, language="en", task="transcribe", num_beams=1)
            out += [t.strip() for t in self.proc.batch_decode(ids, skip_special_tokens=True)]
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
    f, on, _ = librosa.pyin(np.asarray(a, np.float32), sr=sr, fmin=60, fmax=500, frame_length=1024, hop_length=480)
    f = f[on]
    return float(np.median(f)) if len(f) > 4 else 0.0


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
        self.card, self.spent, self.made = card, 0.0, 0.0

    def _done(self, t, w, sr):
        out = []
        for q in w:
            q = np.asarray(q, np.float32).squeeze()
            out.append(q if sr == RATE else librosa.resample(q, orig_sr=sr, target_sr=RATE))
        self.spent += time.time() - t; self.made += sum(len(q) for q in out) / RATE
        return out

    @staticmethod
    def halved(f, *lists):
        """``f`` of the lists, by halves where the card has no room for all of them at once."""
        try:
            return f(*lists)
        except torch.cuda.OutOfMemoryError:
            torch.cuda.empty_cache()
            n = len(lists[0]) // 2
            if not n:
                raise
        return Maker.halved(f, *[q[:n] for q in lists]) + Maker.halved(f, *[q[n:] for q in lists])

    def design(self, texts, how):
        return self.halved(self._design, texts, how)

    def _design(self, texts, how):
        t = time.time(); w, sr = self.m.generate_voice_design(text=texts, language=["English"] * len(texts), instruct=how, max_new_tokens=300)
        return self._done(t, w, sr)

    def prompt(self, a, text, who=None):
        """A reference worked out once. ``who``: another reference whose voice it is said in (the acting of the one, the person of the other)."""
        p = self.m.create_voice_clone_prompt(ref_audio=(np.asarray(a, np.float32), RATE), ref_text=text, x_vector_only_mode=False)[0]
        if who is not None:
            p.ref_spk_embedding = who.ref_spk_embedding
        return p

    def say(self, texts, prompts, instruct=None, seconds=12):
        return self.halved(lambda x, p, i: self._say(x, p, i if instruct else None, seconds), texts, prompts, instruct or [None] * len(texts))

    def _say(self, texts, prompts, instruct=None, seconds=12):
        kw = {}
        if instruct:
            kw["instruct_ids"] = [self.m._tokenize_texts([self.m._build_instruct_text(i)])[0] for i in instruct]
        t = time.time(); w, sr = self.m.generate_voice_clone(text=texts, language=["English"] * len(texts), voice_clone_prompt=prompts, max_new_tokens=int(12.5 * seconds), **kw)
        return self._done(t, w, sr)
