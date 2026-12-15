"""mcshort.core: the shared keying library for Minecraft-mode shorts (Jalur R of the minecraft-story skill).

Before 2026-11-27 every project carried its own copy of this (projects/<slug>/anim/shots_lib.py, ~500 lines, ported
by an infra agent each time). Now a project's shots_lib.py is a thin file:

    import sys, pathlib; sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[3] / "scripts"))
    from mcshort import core; core.init("itw-02")
    from mcshort.core import *          # SHOTS N L C G words_in TRANS LOOK CAMS cam hold key fwd face orbit eye ...
    # story constants below (spots, cells, cast lambdas)

Project config: projects/<slug>/anim/project.json (written by new_project.py):
    {"slug", "stage": "public/mc-preview/<slug>", "voice": "audio/vo.wav", "comp": "<Composition id>",
     "sections": {"1": ["01", "13"], ...}, "direction": {top-level direction.json fields, e.g. "imagineKeep"},
     "skins": {"ruby": "ruby", ...}}
Timing: projects/<slug>/anim/shots.json (MC_LANG=<lang> -> shots.<lang>.json), canonical format
    {"fps": 30, "shots": [{"id": "01", "a": 0, "b": 59, "trans": "sd|xd|cut", "look": "...", "cam": "<named camera>",
                           "cues": [["word", globalFrame], ...]}]}
    made by shotlist_json.py from SHOTLIST.md; without it, SHOTLIST.md rows "| 07 | B03 | 259-291 (33 f) | ... |" are read.
Words: projects/<slug>/audio/words.json (MC_LANG -> audio/words.<lang>.json if present), [{w, s, e}], frame = round(s*fps).
Base: env MC_BASE (default "short") -> public/mc-preview/<slug>/<base>/{plan,direction}.json + voice.wav.
"""
import json
import math
import os
import re
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CFG, P, STAGE, SETS, OUT, BASE, A = {}, None, None, None, None, "short", {}
FPS, TOTAL = 30, 0
SHOTS, WORDS, CUES, TRANS, CAMNOTE, LOOK = {}, [], {}, {}, {}, {}
ORDER, SECTIONS, SECTION_OF, SECTION_MODULE, CAMS, SKINS = [], {}, {}, {}, {}, {}
_TR = {"SD": "sd", "XD": "xd", "HC": "cut", "sd": "sd", "xd": "xd", "cut": "cut", "hc": "cut"}
norm = lambda w: re.sub(r"[^\w-]", "", str(w).lower())


def _lang_file(p, stem, ext):
    lang = os.environ.get("MC_LANG")
    if lang and (p / f"{stem}.{lang}.{ext}").exists():
        return p / f"{stem}.{lang}.{ext}"
    return p / f"{stem}.{ext}"


def _parse_shotlist(text):
    """itw-02 style rows: | sid | beat | a-b (n f) | cues @word(f) | camera | Trans | ..."""
    out = []
    for line in text.splitlines():
        c = [x.strip() for x in line.split("|")]
        if len(c) < 8 or not re.fullmatch(r"\d\d[A-Za-z]?", c[1]):
            continue
        m = re.match(r"(\d+)-(\d+)", c[3])
        if not m:
            continue
        cues = [[w, int(f)] for w, f in re.findall(r"@([\w'\-.]+)\((\d+)\)", c[4])]
        t = c[6].split()[0] if c[6] else "HC"
        out.append({"id": c[1], "a": int(m.group(1)), "b": int(m.group(2)), "trans": _TR.get(t, "cut"), "cam": c[5], "cues": cues})
    return out


def init(slug, base=None):
    """load project <slug>: config, shots, words, anchors. Fills this module's globals (import * after init)."""
    global CFG, P, STAGE, SETS, OUT, BASE, A, FPS, TOTAL, ORDER, SECTIONS, SECTION_OF, SECTION_MODULE, CAMS, SKINS
    P = ROOT / "projects" / slug
    cf = P / "anim/project.json"
    CFG = json.loads(cf.read_text(encoding="utf-8")) if cf.exists() else {"slug": slug}
    CFG.setdefault("slug", slug)
    STAGE = ROOT / CFG.get("stage", f"public/mc-preview/{slug}")
    SETS = P / "sets"
    BASE = base or os.environ.get("MC_BASE") or os.environ.get(CFG.get("baseEnv", "MC_BASE"), "short")
    OUT = STAGE / BASE
    af = SETS / "anchors.json"
    A = json.loads(af.read_text(encoding="utf-8")) if af.exists() else {}
    sj = _lang_file(P / "anim", "shots", "json")
    if sj.exists():
        d = json.loads(sj.read_text(encoding="utf-8"))
        FPS = d.get("fps", 30)
        if "shots" in d:
            rows = d["shots"]
        else:                                        # older timing-only files: {sid: [a, b]} or {lang: {sid: [a, b]}}
            if all(isinstance(v, dict) for v in d.values() if v != FPS):
                d = d.get(os.environ.get("MC_LANG") or next(iter(d)))
            notes = {r["id"]: r for r in _parse_shotlist((P / "SHOTLIST.md").read_text(encoding="utf-8"))}                 if (P / "SHOTLIST.md").exists() else {}
            rows = [{**notes.get(k, {}), "id": k, "a": v[0], "b": v[1]} for k, v in d.items() if isinstance(v, list)]
    else:
        rows = _parse_shotlist((P / "SHOTLIST.md").read_text(encoding="utf-8"))
    for D in (SHOTS, CUES, TRANS, CAMNOTE, LOOK):
        D.clear()
    WORDS.clear()
    for r in rows:
        assert r["id"] not in SHOTS, f"shot {r['id']} twice"
        SHOTS[r["id"]] = (r["a"], r["b"])
        CUES[r["id"]] = [tuple(x) for x in r.get("cues", [])]
        TRANS[r["id"]] = _TR.get(r.get("trans", "cut"), "cut")
        CAMNOTE[r["id"]] = r.get("cam", "")
        LOOK[r["id"]] = r.get("look", "")
    ORDER = sorted(SHOTS, key=lambda s: SHOTS[s][0])
    assert ORDER and SHOTS[ORDER[0]][0] == 0, "shots must start at frame 0"
    for x, y in zip(ORDER, ORDER[1:]):
        assert SHOTS[y][0] == SHOTS[x][1] + 1, f"gap/overlap {x} {SHOTS[x]} -> {y} {SHOTS[y]}"
    TOTAL = SHOTS[ORDER[-1]][1] + 1
    wf = _lang_file(P / "audio", "words", "json")
    if wf.exists():
        for w in json.loads(wf.read_text(encoding="utf-8")):
            WORDS.append((w.get("beat"), w["w"], round(w["s"] * FPS)))
    secs = CFG.get("sections") or {"1": [ORDER[0], ORDER[-1]]}
    SECTIONS = {int(n): [s for s in ORDER if a <= s <= b] for n, (a, b) in secs.items()}
    SECTION_OF = {s: n for n, ss in SECTIONS.items() for s in ss}
    SECTION_MODULE = {int(n): f"sec_{a}_{b}" + os.environ.get("MC_SECTION_SUFFIX", "") for n, (a, b) in secs.items()}  # suffix: A/B re-keys
    CAMS = {k: (v["pos"], v["look"], v.get("fov", 50)) for k, v in (A.get("cameras") or {}).items() if "pos" in v and "look" in v}
    SKINS = CFG.get("skins", {})
    return CFG


# ------------------------------------------------------------------ timing
def N(sid):
    a, b = SHOTS[sid]
    return b - a + 1


def nxt(sid):
    i = ORDER.index(sid)
    return ORDER[i + 1] if i + 1 < len(ORDER) else None


def prv(sid):
    i = ORDER.index(sid)
    return ORDER[i - 1] if i else None


def G(word, after=0):
    for _, t, f in WORDS:
        if norm(t) == norm(word) and f >= after:
            return f
    raise KeyError(word)


def L(sid, word, nth=0):
    """shot-local frame of a word spoken inside the shot (a word starting up to 6 f before the cut counts as 0)"""
    a, b = SHOTS[sid]
    hits = [f for _, t, f in WORDS if norm(t) == norm(word) and a - 6 <= f <= b]
    if len(hits) <= nth:
        raise KeyError(f"{sid}: no {word!r} #{nth} in {a}..{b}: {[t for _, t, f in WORDS if a <= f <= b]}")
    return max(0, hits[nth] - a)


def C(sid, word, nth=0):
    """shot-local frame of a SHOTLIST cue @word(f) of this shot"""
    hits = [f for w, f in CUES[sid] if norm(w) == norm(word)]
    if len(hits) <= nth:
        raise KeyError(f"{sid}: no cue @{word} #{nth}; cues: {CUES[sid]}")
    return hits[nth] - SHOTS[sid][0]


def F(sid, spec, default=0):
    """a shot-local frame from a spec: int, "@word", "@word+3", "@word#2-4" (2nd time), "end", "end-6", "mid"."""
    if spec is None:
        return default
    if isinstance(spec, (int, float)):
        return int(spec)
    s = str(spec).strip()
    m = re.fullmatch(r"(end|mid|@([\w'\-.]+)(?:#(\d+))?)\s*([+-]\s*\d+)?", s)
    if not m:
        raise ValueError(f"{sid}: frame spec {spec!r}")
    off = int(m.group(4).replace(" ", "")) if m.group(4) else 0
    if m.group(1) == "end":
        base = N(sid) - 1
    elif m.group(1) == "mid":
        base = N(sid) // 2
    else:
        word, nth = m.group(2), int(m.group(3) or 1) - 1
        try:
            base = L(sid, word, nth)
        except KeyError:
            # "@hole-4": the word pattern swallows "-4" (hyphenated words are legal), so a word that is not spoken
            # but ends in -<digits> is read as the word minus an offset (the autokey docstring's "@MINED-2")
            t = re.fullmatch(r"(.+?)-(\d+)", word)
            if not t:
                raise
            base, off = L(sid, t.group(1), nth), off - int(t.group(2))
    return max(0, base + off)


def words_in(sid):
    a, b = SHOTS[sid]
    return [(t, f - a) for _, t, f in WORDS if a <= f <= b]


def cue_check(verbose=False):
    """every SHOTLIST cue against words.json; prints mismatches (> 1 f), returns their count"""
    bad = 0
    for sid in ORDER:
        a, b = SHOTS[sid]
        for w, f in CUES[sid]:
            hits = [g for _, t, g in WORDS if norm(t) == norm(w) and a - 6 <= g <= b]
            if not hits or min(abs(h - f) for h in hits) > 1:
                bad += 1
                print(f"  cue {sid} @{w}({f}): words.json has {hits or 'no such word in the shot'}")
    return bad


# ------------------------------------------------------------------ camera / figure keys
def cam(f, pos, look, fov, ease="inOut", focus=None, cut=False):
    k = {"f": f, "pos": [round(v, 3) for v in pos], "look": [round(v, 3) for v in look], "fov": fov, "ease": ease}
    if focus:
        k["focus"] = focus
    if cut:
        k["cut"] = True
    return k


def hold(at, facing, n=400, look=None, hidden=False, **kw):
    k = [{"f": 0, "at": at, "facing": facing, **kw}, {"f": n, "at": at, "facing": facing, **kw}]
    for x in k:
        if look:
            x["look"] = look
        if hidden:
            x["hidden"] = True
    return k


def key(f, at, facing, **kw):
    return {"f": f, "at": at, "facing": facing, **kw}


def fwd(facing, d=1.0):
    """the step a figure facing `facing` takes (Minecraft yaw: 0 = +z, -90 = +x, 90 = -x, 180 = -z)"""
    y = -math.radians(facing)
    return [math.sin(y) * d, 0.0, math.cos(y) * d]


def face(at, tgt):
    """the facing that turns a figure at `at` toward `tgt`"""
    return round(-math.degrees(math.atan2(tgt[0] - at[0], tgt[2] - at[2])), 1)


def orbit(center, radius, deg, y):
    """a point on a circle round `center` (x, z); deg 0 = the -z side, + = toward +x"""
    a = math.radians(deg)
    return [center[0] + math.sin(a) * radius, y, center[1] - math.cos(a) * radius]


def eye(at, h=1.6):
    """eye-level camera point over feet `at` (1.6 adults, 1.2 kids, 0.9 babies)"""
    return [at[0], at[1] + h, at[2]]


HIDE = [0, -60, 0]
OFF = hold(HIDE, 0, hidden=True)
HEIGHT = {"player": 1.8, "kid": 1.35, "baby": 0.9}


def PLAYER(id, skin, at, facing, baby=False):
    """a player figure (set mob or direction `mobs` entry). skin = a project skin id or "wide/steve" | "slim/alex" ..."""
    m = {"id": id, "mob": "player", "variant": SKINS.get(skin, skin), "at": at, "facing": facing, "action": "idle"}
    if baby or str(skin).startswith("baby_"):
        m["baby"] = True
    return m


def set_for(sid, default=None):
    """the clean stage set of a shot (anchors.json shotSets), else `default`"""
    return (A.get("shotSets") or {}).get(sid, default)


def spot(name, fallback=None):
    """a named stand spot from anchors.json: A["spots"][name] or A["stand"][<any shot>][name]"""
    for d in [A.get("spots") or {}, *((A.get("stand") or {}).values())]:
        v = d.get(name) if isinstance(d, dict) else None
        if v is not None:
            return list(v["at"]) if isinstance(v, dict) else list(v)
    if fallback is None:
        raise KeyError(f"no anchor spot {name!r} in sets/anchors.json")
    return list(fallback)


def named_cam(sid_or_name):
    """(pos, look, fov) of anchors camera <sid> or <name>; also finds a named camera mentioned in the shot's camera note"""
    if sid_or_name in CAMS:
        return CAMS[sid_or_name]
    note = CAMNOTE.get(sid_or_name, "")
    names = sorted(CAMS, key=len, reverse=True)
    for n in names:
        if n and not n[:2].isdigit() and re.search(r"(?<![\w-])" + re.escape(n) + r"(?![\w-])", note):
            return CAMS[n]
    return None


# ------------------------------------------------------------------ registry
_HOOKS = {}


def hooks():
    """projects/<slug>/anim/hooks.py, if any: on_shot(sid, d) runs in every S.shot(), post(S) before S.write() saves.
    Story-wide rules live there once (a cutaway on every shot of a camera, fog under ground, a cell changed for every
    later shot) instead of in every section."""
    slug = CFG.get("slug")
    if slug not in _HOOKS:
        f = P / "anim/hooks.py"
        mod = None
        if f.exists():
            import importlib.util
            spec = importlib.util.spec_from_file_location(f"hooks_{slug.replace('-', '_')}", f)
            mod = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(mod)
        _HOOKS[slug] = mod
    return _HOOKS[slug]


class Short:
    """S.shot(sid, env, d) registers one shot; S.write() writes plan.json + direction.json + voice.wav to OUT.
    post: optional fn(S) run in write() before saving (story-wide patches, e.g. a cell changed for every later shot)."""

    def __init__(self, post=None, on_shot=None):
        h = hooks()
        self.D, self.ENV, self.TRANS, self.TEXT, self.figs = {}, {}, {}, {}, {}
        self.post = post or getattr(h, "post", None)
        self.on_shot = on_shot or getattr(h, "on_shot", None)

    def shot(self, sid, env, d, trans=None, figs=None):
        assert sid in SHOTS, sid
        trans = trans or TRANS[sid]
        assert trans in ("xd", "sd", "cut"), trans
        d.setdefault("dof", 0)                       # user rule: no depth of field
        for k in ("motion", "gaitSync"):             # project.json: "motion": "vanilla" (game limb swing + idle),
            if CFG.get(k) is not None:               # "gaitSync": true (legs follow the distance walked)
                d.setdefault(k, CFG[k])
        if self.on_shot:
            self.on_shot(sid, d)                     # story rules for every shot (cutaways, atmo ...): anim/hooks.py
        self.D[sid], self.ENV[sid], self.TRANS[sid] = d, env, trans
        self.TEXT[sid] = " ".join(t for t, _ in words_in(sid))
        self.figs[sid] = figs or {}

    def placeholder(self, sid, env=None, camera=None):
        c = named_cam(camera or sid) or named_cam(sid)
        if not c and CAMS:  # a stand-in for another section's shot: any named camera will do (mc-thunder 2026-11-30)
            c = CAMS[A.get("defaultCamera") or next(iter(CAMS))]
        assert c, f"{sid}: no anchors camera for a placeholder (anchors.json cameras[{sid}] or a named camera in its note)"
        p, l, f = c
        env = env or set_for(sid) or A.get("defaultSet")
        assert env, f"{sid}: no stage set (anchors.json shotSets / defaultSet)"
        n = N(sid) + 12
        self.shot(sid, env, {"cam": [cam(0, p, l, f), cam(n, p, l, f)], "placeholder": True})

    def fill(self):
        """placeholders for every shot nobody keyed; returns their ids"""
        out = [s for s in ORDER if s not in self.D]
        for s in out:
            self.placeholder(s)
        return out

    def write(self, voice=None):
        missing = [s for s in SHOTS if s not in self.D]
        assert not missing, f"shots with no direction: {missing}"
        if self.post:
            self.post(self)
        OUT.mkdir(parents=True, exist_ok=True)
        shots = []
        for sid in ORDER:
            a, b = SHOTS[sid]
            act = "camera.dissolve" if self.TRANS[sid] in ("xd", "sd") and sid != ORDER[0] else "camera.hold"
            if self.TRANS[sid] == "sd":
                self.D[sid].setdefault("dissolve", 6)
            shots.append({"shotId": sid, "take": None, "startSec": a / FPS, "endSec": (b + 1) / FPS, "startFrame": a, "endFrame": b + 1,
                          "environmentId": self.ENV[sid], "charactersPresent": [], "narrationText": self.TEXT[sid],
                          "cameraDirectives": [{"id": f"{sid}-cam", "startFrame": a, "endFrame": b + 1, "action": act, "anchor": None, "params": {}, "sourceRefs": []}],
                          "animationEvents": [], "continuityState": [], "skipped": []})
        plan = {"schemaVersion": "1.0.0", "kind": "AnimationPlan", "script": {"file": f"projects/{CFG['slug']}/SCRIPT.md", "sha256": ""},
                "fps": FPS, "generatedBy": {"backend": "skill", "model": "mcshort"}, "shots": shots}
        (OUT / "plan.json").write_text(json.dumps(plan, indent=1), encoding="utf-8")
        top = {"atmo": {}, **CFG.get("direction", {}), "shots": {s: self.D[s] for s in ORDER}}
        (OUT / "direction.json").write_text(json.dumps(top, indent=1), encoding="utf-8")
        v = voice or (P / CFG.get("voice", "audio/vo.wav"))
        if os.environ.get("MC_LANG") and (P / f"audio/vo.{os.environ['MC_LANG']}.wav").exists() and not voice:
            v = P / f"audio/vo.{os.environ['MC_LANG']}.wav"
        if Path(v).exists():
            shutil.copyfile(v, OUT / "voice.wav")
        return shots


# ------------------------------------------------------------------ framing (pinhole 1080x1920, no smoothing)
EASE = {
    "linear": lambda t: t,
    "inOut": lambda t: 4 * t ** 3 if t < 0.5 else 1 - (-2 * t + 2) ** 3 / 2,
    "cubicOut": lambda t: 1 - (1 - t) ** 3,
    "expoOut": lambda t: 1 if t >= 1 else 1 - 2 ** (-10 * t),
    "expoIn": lambda t: 0 if t <= 0 else 2 ** (10 * t - 10),
    "backOut": lambda t: 1 + 2.9 * (t - 1) ** 3 + 1.9 * (t - 1) ** 2,
}
ZONE = (0.04, 0.84, 0.08, 0.75)      # Shorts safe zone: x 4-84 %, y 8-75 %
CAPTION_Y = 0.715                    # AE captions line


def seg(keys, f):
    if f <= keys[0]["f"]:
        return keys[0], keys[0], 1.0
    for i in range(1, len(keys)):
        if f < keys[i]["f"]:
            raw = (f - keys[i - 1]["f"]) / (keys[i]["f"] - keys[i - 1]["f"])
            return keys[i - 1], keys[i], EASE.get(keys[i].get("ease", "inOut"), EASE["inOut"])(raw)
    return keys[-1], keys[-1], 1.0


def lerp(a, b, k):
    return [x + (y - x) * k for x, y in zip(a, b)]


def at_frame(keys, f, field="at"):
    a, b, k = seg(keys, f)
    return lerp(a[field], b[field], k)


def project(camk, f, p, half=0.0):
    """screen (x, y) 0..1 of world point p at frame f; half > 0 also returns the half-width of a body that wide"""
    a, b, k = seg(camk, f)
    pos, look, fov = lerp(a["pos"], b["pos"], k), lerp(a["look"], b["look"], k), a["fov"] + (b["fov"] - a["fov"]) * k
    fw = [l - q for l, q in zip(look, pos)]
    n = math.sqrt(sum(v * v for v in fw)); fw = [v / n for v in fw]
    rt = [-fw[2], 0.0, fw[0]]
    n = math.sqrt(sum(v * v for v in rt)) or 1e-9; rt = [v / n for v in rt]
    up = [rt[1] * fw[2] - rt[2] * fw[1], rt[2] * fw[0] - rt[0] * fw[2], rt[0] * fw[1] - rt[1] * fw[0]]
    d = [x - q for x, q in zip(p, pos)]
    z = sum(x * y for x, y in zip(d, fw))
    if z <= 0.05:
        return None
    th = math.tan(math.radians(fov) / 2)
    tw = th * 1080 / 1920
    sx = sum(x * y for x, y in zip(d, rt)) / z / tw
    sy = sum(x * y for x, y in zip(d, up)) / z / th
    if half:
        return 0.5 + sx / 2, 0.5 - sy / 2, half / z / tw / 2
    return 0.5 + sx / 2, 0.5 - sy / 2


def fig_box(camk, keys, f, h):
    """(x0, x1, y0, y1) screen box of a figure (feet to head, shoulders 0.32 either side) or None when behind"""
    a, b, k = seg(keys, f)
    if a.get("hidden") or b.get("hidden"):
        return "hidden"
    at = lerp(a["at"], b["at"], k)
    pts = [project(camk, f, [at[0], at[1] + y, at[2]], half=0.32) for y in (0.0, h)]
    if None in pts:
        return None
    xs = [p[0] - p[2] for p in pts] + [p[0] + p[2] for p in pts]
    ys = [p[1] for p in pts]
    return min(xs), max(xs), min(ys), max(ys)


def check(S, sids, step=4):
    """prints frames where a figure leaves the Shorts safe zone; returns the count"""
    bad = 0
    for sid in sids:
        d = S.D[sid]
        if not d.get("cam"):
            continue
        for mid, h in S.figs.get(sid, {}).items():
            keys = d.get("mobs", {}).get(mid) or d.get("cast", {}).get(mid)
            if not keys:
                continue
            nx = nxt(sid)
            tail = S.D[nx].get("dissolve", 12) if nx in S.D and S.TRANS.get(nx) in ("xd", "sd") else 0
            for f in list(range(0, N(sid) + tail, step)) + [N(sid) + tail - 1]:
                bx = fig_box(d["cam"], keys, f, h)
                if bx == "hidden":
                    continue
                if bx is None:
                    print(f"  {sid} f{f:3d} {mid}: behind the camera"); bad += 1; continue
                if bx[0] < ZONE[0] or bx[1] > ZONE[1] or bx[2] < ZONE[2] or bx[3] > ZONE[3]:
                    print(f"  {sid} f{f:3d} {mid}: x {bx[0]:.2f}-{bx[1]:.2f} y {bx[2]:.2f}-{bx[3]:.2f}"); bad += 1
    print("framing check:", "OK" if not bad else f"{bad} out-of-zone samples")
    return bad


def above_captions(camk, f, p):
    s = project(camk, f, p)
    return s is not None and s[1] < CAPTION_Y


if os.environ.get("MC_PROJECT"):
    init(os.environ["MC_PROJECT"])
