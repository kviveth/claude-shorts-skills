"""Generic SFX cue builder for the minecraft shorts (2026-12-02). Replaces the per-short sfx_build.py copy: the
sound-designer writes a `## Cues` table in audio/SOUND_PLAN.md, this places every cue from the locked words and the
built short's direction.json. Recorded sounds only (audio/mc_sfx, audio/sfx_raw); nothing is synthesized.

    python scripts/mcsound/cues.py <slug> [--base short] [--check] [--plan FILE] [--out DIR] [--shots 05-09]

--check : resolve every row (frames, events, sources) and print the table + coverage; writes nothing.
Writes <out> (default projects/<slug>/audio/build/out): sfx_main.wav, sfx_boom.wav, sfx_cues.json,
thunder_frames.json (frames of `dip` rows: mix.py dips the music there) - the same files sfx_build.py wrote.

## Cues table (in SOUND_PLAN.md, under a heading `## Cues`)
| at | sound | dB | opts | what |
|---|---|---|---|---|
| 06:bolts[0] | ambient_weather_thunder* | -17 | bus=boom dip fout=.5 sp=.94~1.04 | 06 bolt on the grass |
| 03@everyone, 03@everyone+6, 03@everyone+12 | step_grass* | -33~-31 | p=-.2~.2 | 03 v1 and v2 run |
| 07:waves[max] | dig_wood* | -33 | wave gap=4 cap=9 | 07 planks pop off |
| 01..12:end | ambient_weather_rain* | -34 | bed fin=.6 auto=05=3;07=6;12:end=0 | rain bed |
| 26 | - |  |  | 26 silence: the fuse owns it |

at (one, a comma list, or a bed range a..b), each with an optional +N / -N frame offset:
  f1202            global frame
  06               first frame of shot 06;  06:14 shot-local 14;  06:end, 06:mid
  06@bolt          the word in shot 06 (mcshort F: @bolt+3, @bolt#2, @bolt-4)
  06:bolts[0]      an event of the keyed shot: any list field of {f} (bolts, booms, crosses, bursts, fires ...);
                   [i] index, [*] every one, [max] the biggest wave, [creeper] first with kind/mob/style = creeper;
                   waves = middle frame (kind `wave`: every cell frame); doors = first open key;
                   acts / acts.v1 = act frames ([panicJump] = by kind)
sound: a cache/source name; `fam*` = round robin over fam1..famN (a bed: the whole family); `name_rev` = reversed;
       `-` = a silence row (coverage only).
dB: loudest 50 ms in dBFS RMS (a bed: its RMS); `a~b` = random in range per cue.
opts (kind first, default hit): hit = transient ON the frame | start = sound starts on it | whoosh = loudest point on
  it | bed = loop over the range | wave = one block sound per cell frame. key=val: sp, p (pan), lpf, hpf, d, t0, fin,
  fout, end (an `at`), bus=boom, gap, cap, k, auto (bed gain: at=dB;at=dB). Flags: dip (music dip frame for mix.py).
"""
import argparse, json, os, re, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent / "mcshort"))
import numpy as np
import core
import track as TR

KINDS = ("hit", "start", "whoosh", "bed", "wave")
NUM = {"sp", "p", "lpf", "hpf", "d", "t0", "fin", "fout", "gap", "cap", "k"}
EV_SKIP = {"cam", "shake", "mobs", "cast", "held", "storm", "compose", "autokey", "dof", "gaitSync", "tags", "pov"}


class CueError(Exception):
    pass


# ------------------------------------------------------------------ table
def read_table(path):
    rows, on = [], False
    for n, line in enumerate(Path(path).read_text(encoding="utf-8").splitlines(), 1):
        if line.startswith("#"):
            on = bool(re.match(r"#+\s*Cues\b", line, re.I))
            continue
        if not on or not line.lstrip().startswith("|"):
            continue
        c = [x.strip() for x in line.strip().strip("|").split("|")]
        if len(c) < 2 or c[0].lower() == "at" or set(c[0]) <= set("-: "):
            continue
        c += [""] * (5 - len(c))
        rows.append({"line": n, "at": c[0], "sound": c[1], "db": c[2], "opts": c[3], "what": c[4]})
    if not rows:
        raise SystemExit(f"cues: no `## Cues` table rows in {path}")
    return rows


def parse_opts(s):
    kind, o, flags = "hit", {}, set()
    for i, t in enumerate(s.split()):
        if "=" in t:
            k, v = t.split("=", 1)
            o[k] = v
        elif i == 0 and t in KINDS:
            kind = t
        else:
            flags.add(t)
    return kind, o, flags


def rnd(r, v):
    """'-33' or '-33~-31' or '.9~1.1' -> float (random in range)"""
    v = str(v)
    m = re.fullmatch(r"\s*(-?[\d.]+)\s*~\s*(-?[\d.]+)\s*", v)
    return float(r.uniform(float(m.group(1)), float(m.group(2)))) if m else float(v)


# ------------------------------------------------------------------ frames
class Resolver:
    def __init__(self, D):
        self.D = D                                     # direction shots {sid: dict}

    def shot(self, sid):
        if sid not in core.SHOTS:
            raise CueError(f"no shot {sid!r}")
        return sid

    def one(self, spec, all_cells=False):
        """one `at` -> list of global frames (an event [*] or a wave with all_cells gives several)"""
        spec = spec.strip()
        m = re.fullmatch(r"(.*?)\s*([+-]\s*\d+)?", spec)
        body, off = m.group(1), int(m.group(2).replace(" ", "")) if m.group(2) else 0
        if re.fullmatch(r"f\d+", body):
            return [int(body[1:]) + off]
        m = re.fullmatch(r"(\d\d[A-Za-z]?)(?:(@.+)|:(.+))?", body)
        if not m:
            raise CueError(f"bad at {spec!r}")
        sid = self.shot(m.group(1))
        a = core.SHOTS[sid][0]
        if m.group(2):                                  # a word: core.F reads its own offsets (@hole-4)
            word = m.group(2)
            try:
                return [a + core.F(sid, word + (f"{off:+d}" if off else ""))]
            except (KeyError, ValueError) as e:
                raise CueError(f"{spec}: {e}")
        loc = m.group(3)
        if loc is None:
            return [a + off]
        if re.fullmatch(r"\d+|end|mid", loc):
            return [a + core.F(sid, int(loc) if loc.isdigit() else loc) + off]
        return [a + f + off for f in self.event(sid, loc, all_cells)]

    def event(self, sid, loc, all_cells):
        m = re.fullmatch(r"(\w+)(?:\.(\w+))?(?:\[([^\]]+)\])?", loc)
        if not m:
            raise CueError(f"{sid}: bad event {loc!r}")
        field, fig, sel = m.group(1), m.group(2), (m.group(3) or "0").strip()
        d = self.D.get(sid)
        if d is None:
            raise CueError(f"{sid}: shot not in direction.json (not keyed yet?)")
        v = d.get(field)
        if field == "acts" and isinstance(v, dict):
            v = [e for k, es in v.items() if fig in (None, k) for e in es]
        if not isinstance(v, list) or not v:
            have = sorted(k for k, x in d.items() if k not in EV_SKIP and isinstance(x, (list, dict)) and x)
            raise CueError(f"{sid}: no {field!r} in the keyed shot (has: {', '.join(have)})")
        if sel == "*":
            items = v
        elif sel == "max":
            items = [max(v, key=lambda e: len(e.get("cells") or []))]
        elif re.fullmatch(r"-?\d+", sel):
            try:
                items = [v[int(sel)]]
            except IndexError:
                raise CueError(f"{sid}: {field} has {len(v)}, no [{sel}]")
        else:
            items = [e for e in v if sel in (e.get("kind"), e.get("mob"), e.get("style"), e.get("name"), e.get("id"))][:1]
            if not items:
                raise CueError(f"{sid}: no {field}[{sel}] (kinds: {sorted({str(e.get('kind') or e.get('mob') or e.get('style')) for e in v})})")
        out = []
        for e in items:
            out += self.frames_of(field, e, all_cells)
        if not out:
            raise CueError(f"{sid}: {loc} has no frame")
        return out

    @staticmethod
    def frames_of(field, e, all_cells):
        if field == "waves":
            if e.get("cells") and len(e["cells"][0]) > 3:
                fs = sorted(int(round(c[3])) for c in e["cells"] if len(c) > 3)
            elif isinstance(e.get("f0"), (int, float)):
                f0, f1 = int(e["f0"]), int(e.get("f1", e["f0"]))
                fs = list(range(f0, f1 + 1))
            else:
                fs = [int(e["f"])] if isinstance(e.get("f"), (int, float)) else []
            return sorted(set(fs)) if all_cells else ([fs[len(fs) // 2]] if fs else [])
        if field == "doors":
            f = next((kf for kf, val in e.get("open", []) if val > 0), None)
            return [int(f)] if f is not None else []
        f = e.get("f")
        return [int(round(f))] if isinstance(f, (int, float)) else []

    def at(self, spec, all_cells=False):
        out = []
        for part in [p for p in spec.split(",") if p.strip()]:
            out += self.one(part, all_cells)
        return out


def shot_of(f):
    for s in core.ORDER:
        a, b = core.SHOTS[s]
        if a <= f <= b:
            return s
    return core.ORDER[-1] if f > core.TOTAL - 1 else core.ORDER[0]


# ------------------------------------------------------------------ build
def plan_rows(rows, R, only):
    """resolve every row -> [(row, kind, opts, flags, frames | (fa, fb))]; errors collected, not raised one by one"""
    out, errs = [], []
    for row in rows:
        kind, o, flags = parse_opts(row["opts"])
        try:
            if row["sound"] in ("-", "—", ""):
                fr = R.at(row["at"])
                kind = "silence"
            elif kind == "bed":
                if ".." not in row["at"]:
                    raise CueError("a bed needs a range a..b")
                x, y = row["at"].split("..", 1)
                fr = (R.at(x)[0], R.at(y)[-1])
                if "auto" in o:
                    o["auto"] = [(R.at(p.rsplit("=", 1)[0])[0], float(p.rsplit("=", 1)[1])) for p in o["auto"].split(";") if p]
            else:
                fr = R.at(row["at"], all_cells=(kind == "wave"))
            if "end" in o:
                o["end"] = R.at(o["end"])[0]
            sids = {shot_of(f) for f in (fr if isinstance(fr, list) else list(range(fr[0], fr[1] + 1)))}
            if only and not sids & only:
                continue
            if kind != "silence":
                names = [row["sound"].rstrip("*") + "1" if row["sound"].endswith("*") else row["sound"]]
                if row["sound"].endswith("*") and not TR.has(names[0]) and not TR.has(row["sound"].rstrip("*")):
                    raise CueError(f"no source family {row['sound']!r} (audio/mc_sfx, audio/sfx_raw)")
                if not row["sound"].endswith("*") and not TR.has(names[0]):
                    raise CueError(f"no source {row['sound']!r} (audio/mc_sfx, audio/sfx_raw)")
            out.append((row, kind, o, flags, fr, sids))
        except CueError as e:
            errs.append(f"line {row['line']} | {row['at']} | {row['sound']}: {e}")
    return out, errs


def family(name):
    fam = name.rstrip("*")
    k = [f"{fam}{i}" for i in range(1, 30) if TR.has(f"{fam}{i}")]
    return k or [fam]


def place(S, row, kind, o, flags, fr, TH):
    r = S.r
    nm = row["sound"]
    pick = (lambda: S.pick(nm.rstrip("*"), int(o["k"]) if "k" in o else None)) if nm.endswith("*") else (lambda: nm)
    kw = {k: rnd(r, o[k]) for k in ("sp", "p", "lpf", "hpf", "d", "t0", "fin", "fout") if k in o}
    bus = o.get("bus", "main")
    what = row["what"]
    if kind == "bed":
        kw.pop("p", None)
        S.bed(family(nm) if nm.endswith("*") else nm, fr[0], fr[1], rnd(r, row["db"]), what=what, auto=o.get("auto"), **kw)
        return
    if kind == "wave":
        S.wave(nm.rstrip("*"), int(o["k"]) if "k" in o else None, fr, rnd(r, row["db"]), gap=int(o.get("gap", 2)),
               cap=int(o["cap"]) if "cap" in o else None, what=what, lpf=kw.get("lpf"))
        return
    for j, f in enumerate(fr):
        k2 = dict(kw)
        for k in ("sp", "p"):                       # a range re-rolls per frame of a list
            if k in o:
                k2[k] = rnd(r, o[k])
        w = what if j == 0 else ""
        db = rnd(r, row["db"])
        if kind == "hit":
            S.pk(pick(), f, db, what=w, bus=bus, **{k: v for k, v in k2.items() if k != "fin"})
        elif kind == "start":
            S.at(pick(), f, db, what=w, bus=bus, end=o.get("end"), **k2)
        elif kind == "whoosh":
            S.whoosh(pick(), f, db, what=w, **{k: v for k, v in k2.items()})
        if "dip" in flags:
            TH.append(f)


def coverage(items, only):
    hit = set()
    for row, kind, o, flags, fr, sids in items:
        if kind == "bed":
            continue                                    # a bed alone does not cover a shot
        hit |= sids
    want = [s for s in core.ORDER if not only or s in only]
    return [s for s in want if s not in hit]


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("slug")
    ap.add_argument("--base", default="short")
    ap.add_argument("--plan")
    ap.add_argument("--out")
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--shots", default="", help="only rows that touch these shots (05-09, 05,07)")
    ap.add_argument("--seed", type=int, default=2207)
    a = ap.parse_args()
    core.init(a.slug, a.base)
    P = core.P
    plan = Path(a.plan) if a.plan else P / "audio" / "SOUND_PLAN.md"
    dj = core.OUT / "direction.json"
    D = json.loads(dj.read_text(encoding="utf-8")).get("shots", {}) if dj.exists() else {}
    if not D:
        print(f"cues: no {dj} (events cannot resolve; words and frames still do)")
    TR.configure(str(P / "audio" / "build" / "cache"), [str(P / "audio" / "mc_sfx"), str(P / "audio" / "sfx_raw")],
                 core.TOTAL / core.FPS, core.FPS)
    only = set()
    if a.shots:
        sys.path.insert(0, str(HERE.parent / "mccheck"))
        import gate
        only = set(gate.sid_list([a.shots]))
    items, errs = plan_rows(read_table(plan), Resolver(D), only)
    miss = coverage(items, only)
    n_cue = sum(len(fr) if isinstance(fr, list) else 1 for _, k, _, _, fr, _ in items if k != "silence")
    if a.check:
        for row, kind, o, flags, fr, sids in items:
            frs = f"{fr[0]}..{fr[1]}" if isinstance(fr, tuple) else ",".join(map(str, fr[:6])) + ("..." if len(fr) > 6 else "")
            print(f"{','.join(sorted(sids))[:11]:11} {kind:7} {frs:24} {row['sound'][:30]:30} {row['what'][:50]}")
    print(f"cues: {len(items)} rows, {n_cue} sounds; shots without a cue: {', '.join(miss) or 'none'}")
    if errs:
        print(f"FAIL {len(errs)} row(s):\n  " + "\n  ".join(errs))
        raise SystemExit(1)
    if a.check:
        return
    S, TH = TR.Track(a.seed), []
    for row, kind, o, flags, fr, sids in items:
        if kind != "silence":
            place(S, row, kind, o, flags, fr, TH)
    out = Path(a.out) if a.out else P / "audio" / "build" / "out"
    out.mkdir(parents=True, exist_ok=True)
    n = TR.ns(TR.DUR)
    for name, b in (("sfx_main", S.main), ("sfx_boom", S.boom)):
        x = b[:, :n].copy()
        x[:, -TR.ns(0.004):] *= np.linspace(1, 0, TR.ns(0.004))[None, :]
        TR.write_wav(str(out / f"{name}.wav"), x, 32)
    cues = sorted(S.cues, key=lambda c: c[0])
    json.dump([[float(f), nm, float(db), w, bus, float(sp)] for f, nm, db, w, bus, sp in cues],
              open(out / "sfx_cues.json", "w", encoding="utf-8"), indent=0)
    json.dump(sorted(TH), open(out / "thunder_frames.json", "w"))
    pk = float(np.abs(S.main).max())
    print(f"wrote {out}: {len(cues)} cues, main peak {20 * np.log10(pk + 1e-12):.1f} dBFS, dips {len(TH)}")


if __name__ == "__main__":
    main()
