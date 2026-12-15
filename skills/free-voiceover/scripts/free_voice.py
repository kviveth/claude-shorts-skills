#!/usr/bin/env python3
"""Free AI voice-over for the shorts skills: voice.wav + words.json with no paid service and no API key.

usage: python free_voice.py <command> ...
  setup                                   install the Python packages and download the Kokoro model (~350 MB, once)
  voices [--engine kokoro|edge] [--lang en]   list voices
  preview OUT_DIR [--voices a,b,c] [--text T] [--engine E]
                                          one short sample per voice so the user can pick (writes <voice>.wav)
  make SCRIPT OUT_DIR [--voice V] [--speed X] [--engine kokoro|edge] [--gap MS] [--lang CODE]
                      [--wav-name voice.wav] [--words-name words.json] [--no-whisper]
                                          the whole narration -> OUT_DIR/voice.wav (48 kHz mono 16-bit)
                                          + OUT_DIR/words.json  [{"w","s","e","beat"}]  + OUT_DIR/beats.json

Engines (both free):
  kokoro  (default) Kokoro-82M, open model (Apache-2.0), runs fully on this computer, no account, no internet
          after setup. English (US/UK), Spanish, French, Hindi, Italian, Portuguese, Japanese, Chinese.
          Word times: faster-whisper aligned to the script's own words (falls back to an even split per beat).
  edge    Microsoft Edge online neural voices via the edge-tts package. Free, no key, needs internet; more
          languages (incl. Indonesian id-ID-ArdiNeural / id-ID-GadisNeural). Word times come from the service.

SCRIPT can be:
  minecraft-story SCRIPT.md   lines "B01 | text" (inside ## VOICEOVER if that heading exists)
  cartoon-3d-short SCRIPT.md  table rows "| 1 | Beat | Narration | ..." (the third column is spoken)
  plain .txt                  one beat per non-empty line
"""
import argparse, json, os, re, shutil, subprocess, sys, tempfile, urllib.request
from pathlib import Path

RATE = 48000
CACHE = Path(os.environ.get("FREE_VOICE_HOME", Path.home() / ".cache" / "free-voice"))
KOKORO_URL = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/"
KOKORO_FILES = ["kokoro-v1.0.onnx", "voices-v1.0.bin"]
DEFAULT_VOICE = {"kokoro": "am_adam", "edge": "en-US-AndrewMultilingualNeural"}
# kokoro voice prefix -> its language code (first letter = language, second = f/m gender)
KOKORO_LANG = {"a": "en-us", "b": "en-gb", "e": "es", "f": "fr-fr", "h": "hi", "i": "it", "p": "pt-br",
               "j": "ja", "z": "cmn"}
WHISPER_LANG = {"en-us": "en", "en-gb": "en", "es": "es", "fr-fr": "fr", "hi": "hi", "it": "it", "pt-br": "pt",
                "ja": "ja", "cmn": "zh"}
PIP = ["kokoro-onnx", "soundfile", "faster-whisper", "edge-tts"]


# ---------------------------------------------------------------- script
def read_beats(path):
    text = Path(path).read_text(encoding="utf-8")
    lines = text.splitlines()
    # minecraft-story: "B01 | ..." lines, limited to the ## VOICEOVER section when present
    if any(re.match(r"^\s*##\s*VOICEOVER", l, re.I) for l in lines):
        sec, keep = [], False
        for l in lines:
            if re.match(r"^\s*##\s", l):
                keep = bool(re.match(r"^\s*##\s*VOICEOVER", l, re.I))
                continue
            if keep:
                sec.append(l)
        lines = sec
    bx = [m for l in lines if (m := re.match(r"^\s*B?(\d+)\s*\|\s*(.+?)\s*$", l)) and not l.lstrip().startswith("|")]
    if bx:
        return [{"beat": int(m.group(1)), "text": m.group(2)} for m in bx]
    # cartoon-3d-short: | n | Beat | Narration | Picture |
    rows = [m for l in lines if (m := re.match(r"^\|\s*(\d+)\s*\|[^|]*\|([^|]*)\|", l))]
    if rows:
        return [{"beat": int(m.group(1)), "text": m.group(2).strip()} for m in rows if m.group(2).strip()]
    plain = [l.strip() for l in lines if l.strip() and not l.lstrip().startswith(("#", "|", "---"))]
    return [{"beat": i + 1, "text": t} for i, t in enumerate(plain)]


# ---------------------------------------------------------------- audio helpers
def ffmpeg_to_pcm(src_args, rate=RATE):
    """anything ffmpeg reads -> mono int16 bytes at `rate`"""
    r = subprocess.run(["ffmpeg", "-v", "error", *src_args, "-ac", "1", "-ar", str(rate), "-f", "s16le", "-"],
                       capture_output=True)
    if r.returncode:
        sys.exit("ffmpeg failed: " + r.stderr.decode(errors="replace"))
    return r.stdout


def write_wav(path, pcm, rate=RATE):
    import wave
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate); w.writeframes(pcm)


def silence(ms):
    return b"\x00\x00" * int(RATE * ms / 1000)


# ---------------------------------------------------------------- kokoro
def kokoro_files():
    CACHE.mkdir(parents=True, exist_ok=True)
    for f in KOKORO_FILES:
        p = CACHE / f
        if not p.exists() or p.stat().st_size < 1_000_000:
            print(f"downloading {f} -> {p} (once)")
            tmp = p.with_suffix(".part")
            urllib.request.urlretrieve(KOKORO_URL + f, tmp)
            tmp.rename(p)
    return [str(CACHE / f) for f in KOKORO_FILES]


_kokoro = None
def kokoro():
    global _kokoro
    if _kokoro is None:
        try:
            from kokoro_onnx import Kokoro
        except ImportError:
            sys.exit("kokoro-onnx is not installed: run  python free_voice.py setup")
        _kokoro = Kokoro(*kokoro_files())
    return _kokoro


def kokoro_say(text, voice, speed, lang):
    import numpy as np
    lang = lang or KOKORO_LANG.get(voice[0], "en-us")
    samples, sr = kokoro().create(text, voice=voice, speed=speed, lang=lang)
    raw = (np.clip(samples, -1, 1) * 32767).astype("<i2").tobytes()
    return subprocess.run(["ffmpeg", "-v", "error", "-f", "s16le", "-ar", str(sr), "-ac", "1", "-i", "pipe:0",
                        "-ar", str(RATE), "-f", "s16le", "-"], input=raw, capture_output=True, check=True).stdout


# ---------------------------------------------------------------- edge
def edge_say(text, voice, speed):
    """-> (pcm, [{"w","s","e"}] relative to the clip)"""
    try:
        import edge_tts, asyncio
    except ImportError:
        sys.exit("edge-tts is not installed: run  python free_voice.py setup")
    rate = f"{round((speed - 1) * 100):+d}%"

    async def run():
        kw = {"rate": rate}
        try:
            c = edge_tts.Communicate(text, voice, boundary="WordBoundary", **kw)
        except TypeError:  # older edge-tts: word boundaries are the default
            c = edge_tts.Communicate(text, voice, **kw)
        audio, words = bytearray(), []
        async for ch in c.stream():
            if ch["type"] == "audio":
                audio += ch["data"]
            elif ch["type"] == "WordBoundary":
                s = ch["offset"] / 1e7
                words.append({"w": ch["text"], "s": round(s, 3), "e": round(s + ch["duration"] / 1e7, 3)})
        return bytes(audio), words

    mp3, words = asyncio.run(run())
    if not mp3:
        sys.exit("edge-tts returned no audio (no internet, or the voice name is wrong: see  voices --engine edge)")
    with tempfile.NamedTemporaryFile(suffix=".mp3", delete=False) as f:
        f.write(mp3)
    try:
        pcm = ffmpeg_to_pcm(["-i", f.name])
    finally:
        os.unlink(f.name)
    return pcm, words


# ---------------------------------------------------------------- word timing
norm = lambda w: re.sub(r"[^0-9a-zÀ-￿]", "", w.lower())


def whisper_words(wav, lang):
    try:
        import numpy as np
        from faster_whisper import WhisperModel
    except ImportError:
        return None
    audio = np.frombuffer(ffmpeg_to_pcm(["-i", str(wav)], 16000), dtype="<i2").astype("float32") / 32768
    model = WhisperModel(os.environ.get("FREE_VOICE_WHISPER", "small"), device="cpu", compute_type="int8")
    segs, _ = model.transcribe(audio, language=lang, word_timestamps=True, vad_filter=False,
                               condition_on_previous_text=False)
    return [{"w": x.word.strip(), "s": round(float(x.start), 3), "e": round(float(x.end), 3)}
            for s in segs for x in s.words]


def align(words, rec, beats):
    """give every script word a time: matched recognised word, else even split of the gap inside its beat"""
    import difflib
    if rec:
        sm = difflib.SequenceMatcher(a=[norm(w["w"]) for w in words], b=[norm(r["w"]) for r in rec], autojunk=False)
        for i, j, n in sm.get_matching_blocks():
            for k in range(n):
                words[i + k].update(s=rec[j + k]["s"], e=rec[j + k]["e"])
    span = {b["beat"]: (b["s"], b["e"]) for b in beats}
    i = 0
    while i < len(words):
        if "s" in words[i]:
            i += 1; continue
        j = i
        while j < len(words) and "s" not in words[j] and words[j]["beat"] == words[i]["beat"]:
            j += 1
        b0, b1 = span[words[i]["beat"]]
        t0 = words[i - 1]["e"] if i and words[i - 1]["beat"] == words[i]["beat"] else b0
        t1 = words[j]["s"] if j < len(words) and "s" in words[j] and words[j]["beat"] == words[i]["beat"] else b1
        # split by character length so long words get more time
        lens = [max(1, len(norm(w["w"]))) for w in words[i:j]]
        tot, acc = sum(lens), t0
        for k, L in zip(range(i, j), lens):
            d = (t1 - t0) * L / tot
            words[k].update(s=round(acc, 3), e=round(acc + d, 3), guess=True)
            acc += d
        i = j
    return words


# ---------------------------------------------------------------- commands
def cmd_setup(a):
    subprocess.run([sys.executable, "-m", "pip", "install", "-q", *PIP], check=False)
    kokoro_files()
    print("ok: kokoro + faster-whisper + edge-tts ready. Model files in", CACHE)


def cmd_voices(a):
    if a.engine == "edge":
        import edge_tts, asyncio
        vs = asyncio.run(edge_tts.list_voices())
        for v in vs:
            if not a.lang or v["Locale"].lower().startswith(a.lang.lower()):
                print(f'{v["ShortName"]:40} {v["Gender"]:7} {", ".join(v.get("VoiceTag", {}).get("VoicePersonalities", []))}')
        return
    names = sorted(kokoro().get_voices())
    for n in names:
        lang = KOKORO_LANG.get(n[0], "?")
        if not a.lang or lang.startswith(a.lang.lower()):
            print(f"{n:16} {lang:6} {'female' if n[1] == 'f' else 'male'}")


def say(text, voice, speed, engine, lang=None):
    if engine == "edge":
        return edge_say(text, voice, speed)
    return kokoro_say(text, voice, speed, lang), None


def cmd_preview(a):
    out = Path(a.out_dir); out.mkdir(parents=True, exist_ok=True)
    voices = a.voices.split(",") if a.voices else (
        ["am_michael", "am_adam", "am_onyx", "am_fenrir", "af_heart", "af_bella", "bm_george", "bf_emma"]
        if a.engine == "kokoro" else
        ["en-US-AndrewMultilingualNeural", "en-US-BrianNeural", "en-US-ChristopherNeural", "en-US-AvaNeural",
         "en-US-EmmaNeural", "en-GB-RyanNeural"])
    for v in voices:
        pcm, _ = say(a.text, v, a.speed, a.engine)
        write_wav(out / f"{v}.wav", pcm)
        print("wrote", out / f"{v}.wav")


def cmd_make(a):
    beats = read_beats(a.script)
    if not beats:
        sys.exit(f"no narration found in {a.script}")
    out = Path(a.out_dir); out.mkdir(parents=True, exist_ok=True)
    voice = a.voice or DEFAULT_VOICE[a.engine]
    pcm, t, svc_words, beat_rows = bytearray(), 0.0, [], []
    print(f"{a.engine} voice {voice} speed {a.speed}: {len(beats)} beats")
    for n, b in enumerate(beats):
        clip, words = say(b["text"], voice, a.speed, a.engine, a.lang)
        dur = len(clip) / 2 / RATE
        beat_rows.append({"beat": b["beat"], "text": b["text"], "s": round(t, 3), "e": round(t + dur, 3)})
        if words:
            svc_words += [dict(w, s=round(w["s"] + t, 3), e=round(w["e"] + t, 3), beat=b["beat"]) for w in words]
        pcm += clip
        t += dur
        if n < len(beats) - 1:
            pcm += silence(a.gap); t += a.gap / 1000
        print(f"  B{b['beat']:02} {beat_rows[-1]['s']:6.2f}-{beat_rows[-1]['e']:6.2f}  {b['text'][:70]}")
    wav = out / a.wav_name
    write_wav(wav, bytes(pcm))

    script_words = [{"w": w, "beat": b["beat"]} for b in beats for w in b["text"].split()]
    if svc_words:
        rec, how = svc_words, "edge word boundaries"
    elif a.no_whisper:
        rec, how = None, "even split per beat (--no-whisper)"
    else:
        lang = WHISPER_LANG.get(a.lang or KOKORO_LANG.get(voice[0], "en-us"), "en")
        rec = whisper_words(wav, lang)
        how = "faster-whisper aligned to the script" if rec else "even split per beat (faster-whisper not installed)"
    words = align(script_words, rec, beat_rows)
    (out / a.words_name).write_text(json.dumps(words, ensure_ascii=False, indent=1), encoding="utf-8")
    (out / "beats.json").write_text(json.dumps({"engine": a.engine, "voice": voice, "speed": a.speed,
                                                "gap_ms": a.gap, "beats": beat_rows}, ensure_ascii=False, indent=1),
                                    encoding="utf-8")
    guessed = sum(1 for w in words if w.get("guess"))
    print(f"wrote {wav} ({t:.2f} s), {out / a.words_name} ({len(words)} words, {guessed} interpolated; {how}), "
          f"{out / 'beats.json'}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sp = ap.add_subparsers(dest="cmd", required=True)
    sp.add_parser("setup").set_defaults(f=cmd_setup)
    p = sp.add_parser("voices"); p.add_argument("--engine", default="kokoro", choices=["kokoro", "edge"])
    p.add_argument("--lang"); p.set_defaults(f=cmd_voices)
    p = sp.add_parser("preview"); p.add_argument("out_dir"); p.add_argument("--voices")
    p.add_argument("--engine", default="kokoro", choices=["kokoro", "edge"]); p.add_argument("--speed", type=float, default=1.0)
    p.add_argument("--text", default="In this town, nobody is born. Babies are mined. And one day, someone dug too deep.")
    p.set_defaults(f=cmd_preview)
    p = sp.add_parser("make"); p.add_argument("script"); p.add_argument("out_dir")
    p.add_argument("--voice"); p.add_argument("--speed", type=float, default=1.0)
    p.add_argument("--engine", default="kokoro", choices=["kokoro", "edge"])
    p.add_argument("--gap", type=int, default=250, help="silence between beats in ms (default 250)")
    p.add_argument("--lang", help="kokoro language code (default: from the voice name)")
    p.add_argument("--wav-name", default="voice.wav"); p.add_argument("--words-name", default="words.json")
    p.add_argument("--no-whisper", action="store_true"); p.set_defaults(f=cmd_make)
    a = ap.parse_args()
    a.f(a)


if __name__ == "__main__":
    main()
