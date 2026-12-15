"""mcshort.new_project: the per-project infra in one command (no Wave A agent writes infra any more).

  python scripts/mcshort/new_project.py <slug> [--per 5] [--force]
Needs projects/<slug>/SHOTLIST.md (rows | id | beat | a-b (n f) | @word(f) | where | trans | picture | cast | build |,
checked by check_shotlist.py) or anim/shots.json,
and audio/vo.wav + audio/words.json (per language: vo.<lang>.wav, words.<lang>.json, run with MC_LANG=<lang>).
Writes (never overwrites without --force):
  anim/project.json     slug, stage, comp ids, sections of <= --per shots (one keying agent each), skins {}
  anim/autokey.json     a camera entry per shot (named camera from the shot's camera note)
  anim/hooks.py         on_shot / post stubs (story-wide rules: cutaways, atmo, a cell changed for every later shot)
  anim/KEYING_BRIEF.md  the short brief every keying agent reads (fill the story part, keep it under ~1.5k tokens)
and prints the Root.tsx compositions to paste.
"""
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from mcshort import core  # noqa: E402

HOOKS = '''"""story-wide rules, applied by scripts/mcshort to every shot (S.shot calls on_shot; S.write calls post)."""


def on_shot(sid, d):
    """d = the shot's direction dict, before it is stored. e.g. d.setdefault("atmo", {"density": 0.01})"""


def post(S):
    """S = the whole Short before writing, e.g. a block changed in one shot stays changed in every later shot."""
'''

BRIEF = """# KEYING BRIEF — {slug} (section {{n}}: shots {{a}}-{{b}}, base key-{{n}})
Keyed by agent `mc-keyer` (prompt "{slug} <n>"): its file holds the job, the read list and the user rules.
This brief holds only what is specific to this story. It wins over mc-keyer on story matters.
The picture of each shot is its card in STORYBOARD.md (`### S<sid>`) + its blocking entry in anim/autokey.json
(base `storyboard`, board in out/{slug}/storyboard/). Execute the card; size, angle, subject and purpose stay.

## Story in 5 lines
(who, where, what changes, the one gag, how it ends)

## Cast
(id, skin, height, who they are in one line each; Ruby is he/him)

## Story-specific rules
(anchors that matter, which figure holds what, effects to reuse, things a keyer got wrong before in THIS short)
"""


def comp_id(slug):
    return "".join(p.capitalize() for p in re.split(r"[^a-zA-Z0-9]+", slug) if p)


def main():
    av = sys.argv[1:]
    slug = av[0]
    per = int(av[av.index("--per") + 1]) if "--per" in av else 5
    force = "--force" in av
    core.init(slug)
    a = core.P / "anim"
    a.mkdir(parents=True, exist_ok=True)

    def put(name, text):
        f = a / name
        if f.exists() and not force:
            print("kept", f)
            return
        f.write_text(text, encoding="utf-8")
        print("wrote", f)

    secs, cur = {}, []
    for sid in core.ORDER:
        cur.append(sid)
        if len(cur) >= per:
            secs[str(len(secs) + 1)] = [cur[0], cur[-1]]
            cur = []
    if cur:
        if secs and len(cur) <= 1:
            secs[str(len(secs))][1] = cur[-1]
        else:
            secs[str(len(secs) + 1)] = [cur[0], cur[-1]]
    cid = comp_id(slug)
    cfg = {"slug": slug, "stage": f"public/mc-preview/{slug}", "voice": "audio/vo.wav", "comp": cid, "comp60": f"{cid}-60",
           "sections": secs, "direction": {}, "skins": {}, "motion": "vanilla", "gaitSync": True}
    old = a / "project.json"
    if old.exists() and not force:
        cfg = {**cfg, **json.loads(old.read_text(encoding="utf-8"))}
    put("project.json", json.dumps(cfg, indent=1))
    put("hooks.py", HOOKS)
    put("KEYING_BRIEF.md", BRIEF.format(slug=slug))
    core.CFG.update(cfg)
    if not (a / "autokey.json").exists() or force:
        from mcshort import autokey
        autokey.skeleton()
    else:
        print("kept", a / "autokey.json")
    print(f"\n{len(core.ORDER)} shots, {core.TOTAL} f, {len(secs)} sections:",
          " ".join(f"{n}:{x}-{y}" for n, (x, y) in secs.items()))
    print("\nRoot.tsx (inside the Minecraft folder):")
    for cid_, n, fps, extra in ((cid, core.TOTAL, core.FPS, ""), (f"{cid}-60", core.TOTAL * 2, 60, ", outFps: 60")):
        print(f'  <Composition id="{cid_}" component={{McShort}} durationInFrames={{{n}}} fps={{{fps}}} width={{1080}} '
              f'height={{1920}} defaultProps={{{{ ...McShortDefaults, base: "mc-preview/{slug}/short", tail: 0{extra} }}}} '
              f'calculateMetadata={{mcShortMetadata}} />')


if __name__ == "__main__":
    main()
