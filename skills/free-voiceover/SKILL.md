---
name: free-voiceover
description: Free AI voice-over (no ElevenLabs, no API key, no credits) for shorts - turns a SCRIPT.md into voice.wav (48 kHz mono) + word-timed words.json that the cartoon-3d-short, minecraft-story and captions skills use. Default voice source for every short unless the user records their own voice or explicitly asks for ElevenLabs. Use for "free voice", "AI voice over", "TTS", "narrate this script", or whenever a short needs a VO.
---

# Free voice-over (Kokoro, local; Edge TTS, online)

`FV = python3 -I ~/.claude/skills/free-voiceover/scripts/free_voice.py`

**This is the default voice source for every short.** ElevenLabs is used only when the user asks for it by name;
the user's own recording always wins when they give one.

## Engines (both cost nothing)
| engine | what | when |
|---|---|---|
| `kokoro` (default) | Kokoro-82M open model, runs on this computer, no account, no internet after setup | always works; English US/UK, ES, FR, HI, IT, PT-BR, JA, ZH |
| `edge` | Microsoft Edge neural voices (`edge-tts`), needs internet | more languages (Indonesian: `id-ID-ArdiNeural`, `id-ID-GadisNeural`); does NOT work in Claude's cloud container (proxy blocks its WebSocket), works on the user's PC |

## Steps
1. Once per machine: `$FV setup` (pip packages + ~350 MB Kokoro model into `~/.cache/free-voice/`).
2. Voice choice: use the voice saved in `~/.claude/skills/free-voiceover/PREFS.md` if there is one. Otherwise
   `$FV preview <project>/voice-previews` (8 samples), send them to the user, save their pick to PREFS.md.
3. Generate from the locked script (never change its words):
   - cartoon-3d-short: `$FV make <story>/SCRIPT.md <story>/voice --voice <v>` → `voice/voice.wav` + `voice/words.json`
   - minecraft-story: `$FV make projects/<slug>/SCRIPT.md projects/<slug>/audio --voice <v> --wav-name vo.wav`
     → `audio/vo.wav` + `audio/words.json`
   - anything else: any SCRIPT.md / one-beat-per-line .txt and an out dir.
   Options: `--speed 1.05` (TikTok pace, 1.0–1.15), `--gap 250` (ms between beats; skills want a flowing VO, keep
   it 150–300), `--engine edge --voice en-US-AndrewMultilingualNeural`.
4. Words: `words.json` = `[{w,s,e,beat}]` in the script's own spelling. Kokoro times come from faster-whisper aligned
   to the script (`guess: true` marks interpolated words - spot-check those); Edge times come from the service.
   `beats.json` keeps each beat's start/end and the voice settings for reruns.
5. Listen check: play / send `voice.wav` to the user before the build step that depends on it. To change one line,
   edit the script line and rerun `make` (a full rerun takes seconds).

## Notes
- Free and commercial-use OK: Kokoro weights are Apache-2.0. Edge TTS is a free Microsoft service (no SLA).
- CAPS in the script are read normally; for emphasis use punctuation ("They're... MINED." / "mined!").
- Odd pronunciation of a name: respell it phonetically in a COPY passed to `make`, keep SCRIPT.md unchanged, and
  rename the word in words.json back to the script spelling.
