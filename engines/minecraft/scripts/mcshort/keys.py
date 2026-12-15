"""mcshort.keys: which frames to look at; ONE contact sheet per batch, or the story-order storyboard board (S5).

  python scripts/mcshort/keys.py frames <slug> <base> [sid,sid]      out/<slug>/<base>/frames.json: per shot "in", up to
                                                                      3 cue frames (+2) and "end"; a section module's PICK wins
  node   scripts/mcshort/render_key.mjs <slug> <base> [sid,sid]      the stills (scale 0.4, GPU) -> out/<slug>/<base>/<sid>_<label>.png
  python scripts/mcshort/keys.py sheet  <slug> <base> [sid,sid] [--pass P]
                                                                      out/<slug>/<base>/sheet_p<P>_<a>-<b>.png: 6 shots a sheet,
                                                                      tiles 180x320, safe zone magenta, captions line cyan
Storyboard (S5 of minecraft-story; base defaults to "storyboard"):
  python scripts/mcshort/keys.py board      <slug> [base] [sid,sid]   frames.json: "a" (after the dissolve), up to 2
                                                                      "m-<event>" mid frames (bolt, wave, door, boom,
                                                                      named see point) and "z" (2 f before the end)
  node   scripts/mcshort/render_key.mjs <slug> storyboard [sid,sid]
  python scripts/mcshort/keys.py boardsheet <slug> [base] [sid,sid] out/<slug>/<base>/board_<a>-<b>.png: story order,
                                                                      4 shots a row (2 tiles each), labelled with
                                                                      shot id + frames + the VO words of the shot
"""
import importlib
import re
import importlib.util
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from mcshort import core  # noqa: E402


def auto(sid, most=3):
    a = core.SHOTS[sid][0]
    cues = [(w.strip(".,!?\"'").replace("'", ""), f - a) for w, f in core.CUES[sid]]
    if not cues:
        cues = [(w.strip(".,!?\"'").replace("'", ""), f) for w, f in core.words_in(sid) if w[:1].isupper()]
    if len(cues) > most:
        idx = [round(i * (len(cues) - 1) / (most - 1)) for i in range(most)]
        cues = [cues[i] for i in idx]
    f_in = {"xd": 14, "sd": 8}.get(core.TRANS.get(sid), 2)          # after the dissolve, not inside it
    out, seen = {"in": f_in}, {f_in}
    for w, f in cues:
        f = max(f_in, min(core.N(sid) - 1, f + 2))
        if f not in seen:
            out[w if w not in out else f"{w}{f}"] = f
            seen.add(f)
    if core.N(sid) - 2 not in seen:
        out["end"] = core.N(sid) - 2
    return out


def frames(slug, base, only=None):
    core.init(slug, base)
    pick = {}
    sys.path.insert(0, str(core.P / "anim"))
    for n, mod in core.SECTION_MODULE.items():
        if importlib.util.find_spec(mod):
            try:
                pick.update(getattr(importlib.import_module(mod), "PICK", {}))
            except Exception:
                pass
    out = core.ROOT / "out" / slug / base
    out.mkdir(parents=True, exist_ok=True)
    fj = out / "frames.json"
    fr = json.loads(fj.read_text(encoding="utf-8")) if fj.exists() else {}
    for sid in only or core.ORDER:
        d = pick.get(sid) or auto(sid)
        fr[sid] = {lab: core.SHOTS[sid][0] + max(0, min(core.N(sid) - 1, f)) for lab, f in d.items()}
    fj.write_text(json.dumps(dict(sorted(fr.items())), indent=1), encoding="utf-8")
    print(sum(len(fr[s]) for s in (only or core.ORDER)), "frames ->", fj)


EVENT_SKIP = {"cam", "shake", "mobs", "cast", "acts", "held", "storm"}   # not events: motion keys, camera shakes, weather


def events(d, n):
    """shot-local frames of the things a storyboard card counts on in the middle of a shot: bolts, booms, waves,
    doors, bursts, glints ... (any list of {f: ...} in the shot dict) and the first frame of each named `see` point.
    Returns [(frame, kind)] sorted. Waves count at their middle (half the cells changed)."""
    out = []
    for k, v in d.items():
        if k in EVENT_SKIP or not isinstance(v, list):
            continue
        for e in v:
            if not isinstance(e, dict):
                continue
            if k == "waves":
                if isinstance(e.get("f0"), (int, float)):
                    f = (e["f0"] + e.get("f1", e["f0"])) / 2
                else:
                    fs = sorted(c[3] for c in e.get("cells", []) if len(c) > 3)
                    f = fs[len(fs) // 2] if fs else None
            elif k == "doors":
                f = next((kf for kf, val in e.get("open", []) if val > 0), None)
            else:
                f = e.get("f")
            if isinstance(f, (int, float)):
                out.append((int(f), k.rstrip("s")))
    for s in (d.get("compose") or {}).get("see", []):
        fs = s.get("f") or []
        if s.get("name") and fs and isinstance(fs[0], (int, float)) and fs[0] > 0:
            out.append((int(fs[0]), "see-" + re.sub(r"[^\w-]", "", s["name"])))
    return sorted((max(0, min(n - 1, f)), kind) for f, kind in out)


def board(slug, base="storyboard", only=None, most=2, gap=6):
    """frames a shot for the storyboard: a = first readable frame (after a dissolve), z = 2 f before the end, and up
    to `most` mid frames on events in between (a bolt, a wave half done, a door opening, a named `see` point on its
    word), at least `gap` f from a, z and each other. Before 2026-12-02 only a + z: mid-shot events were never seen
    at the storyboard gate and five cards of the _sbtest proof run were only found wrong at keying."""
    core.init(slug, base)
    out = core.ROOT / "out" / slug / base
    out.mkdir(parents=True, exist_ok=True)
    dj = core.OUT / "direction.json"
    D = json.loads(dj.read_text(encoding="utf-8")).get("shots", {}) if dj.exists() else {}
    fj = out / "frames.json"                          # a subset run updates its shots, the rest stay
    fr = json.loads(fj.read_text(encoding="utf-8")) if fj.exists() and only else {}
    nmid = 0
    for sid in only or core.ORDER:
        a, n = core.SHOTS[sid][0], core.N(sid)
        f_in = min(n - 1, {"xd": 14, "sd": 8}.get(core.TRANS.get(sid), 2))
        fa, fz = f_in, max(f_in, n - 3)
        cand, kept = [], [fa, fz]
        for f, kind in events(D.get(sid, {}), n):
            if fa < f < fz and all(abs(f - k) >= gap for k in kept):     # inside the shot, not in the dissolve
                cand.append((f, kind))
                kept.append(f)
        if len(cand) > most:                       # spread the picks over the shot
            cand = [cand[round(i * (len(cand) - 1) / (most - 1))] for i in range(most)] if most > 1 else cand[:1]
        row = {"a": a + fa}
        for f, kind in cand:
            lab = f"m-{kind}"
            row[lab if lab not in row else f"{lab}{f}"] = a + f
        row["z"] = a + fz
        fr[sid] = row
        nmid += len(cand)
    fj.write_text(json.dumps(dict(sorted(fr.items())), indent=1), encoding="utf-8")
    print(sum(len(fr[s]) for s in (only or core.ORDER)), f"frames ({nmid} mid-shot event frames) ->", fj)


def _wrap(text, width):
    lines, cur = [], ""
    for w in text.split():
        if cur and len(cur) + 1 + len(w) > width:
            lines.append(cur)
            cur = w
        else:
            cur = f"{cur} {w}".strip()
    return lines + ([cur] if cur else [])


def boardsheet(slug, base="storyboard", only=None, per_row=4, rows=3, W=180, H=320):
    """story-order board: per shot two tiles (a | z) + id, frames, transition and the VO words spoken in the shot"""
    from PIL import Image, ImageDraw
    core.init(slug, base)
    out = core.ROOT / "out" / slug / base
    fr = json.loads((out / "frames.json").read_text(encoding="utf-8"))
    sids = [s for s in (only or core.ORDER) if s in fr]
    k = max([len(fr[s]) for s in sids] or [2])          # tiles a shot: a, mid event frames, z
    per_row = {2: per_row, 3: 3}.get(k, 2)
    CW, TXT = k * (W + 4) + 4, 62
    per = per_row * rows
    for i in range(0, len(sids), per):
        grp = sids[i:i + per]
        nr = (len(grp) + per_row - 1) // per_row
        img = Image.new("RGB", (CW * min(per_row, len(grp)), (H + 16 + TXT) * nr), (20, 20, 20))
        d = ImageDraw.Draw(img)
        for k, sid in enumerate(grp):
            x0, y0 = (k % per_row) * CW, (k // per_row) * (H + 16 + TXT)
            a, b = core.SHOTS[sid]
            d.rectangle([x0, y0, x0 + CW - 3, y0 + H + 16 + TXT - 3], outline=(70, 70, 70))
            d.text((x0 + 4, y0 + 2), f"{sid}  f{a}-{b} ({b - a + 1} f)  {core.TRANS.get(sid, 'cut').upper()}", fill=(255, 255, 0))
            for c, lab in enumerate(fr[sid]):
                x, y = x0 + c * (W + 4), y0 + 16
                p = out / f"{sid}_{lab}.png"
                if not p.exists():
                    d.text((x + 50, y + H // 2), "(no still)", fill=(160, 160, 160))
                    continue
                img.paste(Image.open(p).convert("RGB").resize((W, H)), (x, y))
                d.rectangle([x + 0.04 * W, y + 0.08 * H, x + 0.84 * W, y + 0.75 * H], outline=(255, 0, 255))
                d.text((x + 3, y + H - 12), f"{lab} f{fr[sid][lab] - a}", fill=(255, 255, 255) if lab in "az" else (0, 255, 255))
            vo = " ".join(w for w, _ in core.words_in(sid)) or "(no VO)"
            for j, line in enumerate(_wrap(vo, 58)[:4]):
                d.text((x0 + 4, y0 + 16 + H + 4 + j * 14), line, fill=(230, 230, 230))
        f = out / f"board_{grp[0]}-{grp[-1]}.png"
        img.save(f)
        print(f)


def sheet(slug, base, only=None, P="1", per=6, W=180, H=320):
    from PIL import Image, ImageDraw
    out = core.ROOT / "out" / slug / base
    fr = json.loads((out / "frames.json").read_text(encoding="utf-8"))
    sids = [s for s in (only or sorted(fr)) if s in fr]
    for i in range(0, len(sids), per):
        grp = sids[i:i + per]
        cols = max(len(fr[s]) for s in grp)
        img = Image.new("RGB", (W * cols, (H + 14) * len(grp)), (24, 24, 24))
        d = ImageDraw.Draw(img)
        for r, sid in enumerate(grp):
            for c, (lab, f) in enumerate(fr[sid].items()):
                p = out / f"{sid}_{lab}.png"
                x, y = c * W, r * (H + 14)
                d.text((x + 3, y + 1), f"{sid} {lab} f{f}", fill=(255, 255, 0))
                if not p.exists():
                    d.text((x + 50, y + H // 2), "(no still)", fill=(160, 160, 160))
                    continue
                img.paste(Image.open(p).convert("RGB").resize((W, H)), (x, y + 14))
                d.rectangle([x + 0.04 * W, y + 14 + 0.08 * H, x + 0.84 * W, y + 14 + 0.75 * H], outline=(255, 0, 255))
                d.line([x, y + 14 + 0.715 * H, x + W, y + 14 + 0.715 * H], fill=(0, 200, 255))
        f = out / f"sheet_p{P}_{grp[0]}-{grp[-1]}.png"
        img.save(f)
        print(f)


if __name__ == "__main__":
    av = sys.argv[1:]
    P = av[av.index("--pass") + 1] if "--pass" in av else "1"
    pos = [a for i, a in enumerate(av) if not a.startswith("--") and (i == 0 or av[i - 1] != "--pass")]
    cmd, slug = pos[0], pos[1]
    if cmd in ("board", "boardsheet"):
        rest = pos[2:]
        base = rest.pop(0) if rest and not re.match(r"\d", rest[0]) else "storyboard"  # shot ids start with a digit
        only = None
        if rest:
            sys.path.insert(0, str(core.ROOT / "scripts/mccheck"))
            from gate import sid_list
            only = sid_list(rest)
        (board if cmd == "board" else boardsheet)(slug, base, only)
        sys.exit(0)
    base = pos[2]
    only = pos[3].split(",") if len(pos) > 3 else None
    m = re.match(r"key-(\d+)", base)
    if only is None and m:  # base key-<n>: default to section n's shots, never all of them
        core.init(slug, base)
        only = core.SECTIONS.get(int(m.group(1)))
    if cmd == "frames":
        frames(slug, base, only)
    else:
        core.init(slug, base)
        sheet(slug, base, only, P)
