"""mcshort.token_report: what a short (or a phase) cost, in weighted units and in % of the weekly limit.

  python scripts/mcshort/token_report.py session <id-prefix> [...]       per model + top subagents of these sessions
  python scripts/mcshort/token_report.py since <ISO time> [--top 25]      every session since then (a phase, a short)
  python scripts/mcshort/token_report.py calibrate <weekly %> <week start ISO>
                                                                          stores units per 1 % (read the % from the app)
Units: cache read 0.1, cache write 1.25, input 1, output 5 per token; Sonnet x0.6, Haiku x0.2 (Opus 1). Fable has its
own bucket and is left out. % is an estimate from the last calibration (scripts/mcshort/usage_calib.json).
A measure, not a brake (since 2026-12-01): run `since <start of the short>` after a phase and report the %.
"""
import collections
import glob
import json
import os
import re
import sys
from pathlib import Path

# Claude Code keeps a project's session logs in ~/.claude/projects/<the project path, every non-alphanumeric char as "-">
LOGS = Path(os.environ.get("CLAUDE_PROJECT_LOGS") or Path.home() / ".claude/projects" / re.sub(r"[^A-Za-z0-9]", "-", str(Path.cwd())))
CAL = Path(__file__).with_name("usage_calib.json")
W = {"cache_read_input_tokens": 0.1, "cache_creation_input_tokens": 1.25, "input_tokens": 1, "output_tokens": 5}


def mult(model):
    return 0 if "fable" in model else 0.6 if "sonnet" in model else 0.2 if "haiku" in model else 1


def scan(path, since=""):
    """{model: Counter(calls, units, out)} for one jsonl; one count per message id"""
    t, seen = collections.defaultdict(collections.Counter), set()
    for line in open(path, encoding="utf-8", errors="ignore"):
        try:
            d = json.loads(line)
        except ValueError:
            continue
        if since and d.get("timestamp", "") < since:
            continue
        m = d.get("message") or {}
        u = m.get("usage") if isinstance(m, dict) else None
        if not u or m.get("id") in seen:
            continue
        seen.add(m.get("id"))
        mo = m.get("model", "?")
        t[mo]["calls"] += 1
        t[mo]["units"] += sum(u.get(k, 0) * w for k, w in W.items()) * mult(mo)
        t[mo]["ctx"] += u.get("cache_read_input_tokens", 0) + u.get("cache_creation_input_tokens", 0) + u.get("input_tokens", 0)
    return t


def units(t):
    return sum(c["units"] for c in t.values())


def pct(u):
    if not CAL.exists():
        return ""
    c = json.loads(CAL.read_text(encoding="utf-8"))
    return f"{u / c['units_per_pct']:5.2f} %"


def title(sess):
    for p in (LOGS / sess / "custom-title.json",):
        if p.exists():
            try:
                return json.loads(p.read_text(encoding="utf-8")).get("title", "")
            except ValueError:
                pass
    return ""


def session(prefixes):
    for pre in prefixes:
        for f in glob.glob(str(LOGS / f"{pre}*.jsonl")):
            sid = Path(f).stem
            main = scan(f)
            subs = []
            for sf in glob.glob(str(LOGS / sid / "subagents/*.jsonl")):
                meta = Path(sf[:-6] + ".meta.json")
                desc = ""
                if meta.exists():
                    try:
                        desc = json.loads(meta.read_text(encoding="utf-8")).get("description", "")
                    except ValueError:
                        pass
                subs.append((scan(sf), desc or Path(sf).stem))
            tot = units(main) + sum(units(s) for s, _ in subs)
            print(f"== {sid[:8]} {title(sid)[:60]}  total {tot / 1e6:.2f} Mu {pct(tot)}")
            for mo, c in main.items():
                print(f"  main  {mo:24s} calls {c['calls']:5d}  {c['units'] / 1e6:6.2f} Mu  avg ctx {c['ctx'] / max(1, c['calls']) / 1e3:5.0f}k")
            subs.sort(key=lambda x: -units(x[0]))
            for s, desc in subs[:25]:
                calls = sum(c["calls"] for c in s.values())
                ctx = sum(c["ctx"] for c in s.values()) / max(1, calls)
                mo = ",".join(sorted({m.split("-")[1] if "-" in m else m for m in s}))
                print(f"  sub   {units(s) / 1e6:6.2f} Mu {pct(units(s))} calls {calls:4d} avg ctx {ctx / 1e3:4.0f}k {mo:8s} {desc[:60]}")


def since(ts, top=25):
    per = collections.Counter()
    for f in glob.glob(str(LOGS / "**/*.jsonl"), recursive=True):
        rel = Path(f).relative_to(LOGS).parts
        per[rel[0].replace(".jsonl", "")] += units(scan(f, ts))
    tot = sum(per.values())
    for sid, u in per.most_common(top):
        if u:
            print(f"  {u / 1e6:7.2f} Mu {pct(u)}  {sid[:8]} {title(sid)[:60]}")
    print(f"total since {ts}: {tot / 1e6:.2f} Mu {pct(tot)}")
    return tot


if __name__ == "__main__":
    av = sys.argv[1:]
    if not av:
        print(__doc__)
    elif av[0] == "session":
        session(av[1:])
    elif av[0] == "since":
        since(av[1], int(av[av.index("--top") + 1]) if "--top" in av else 25)
    elif av[0] == "calibrate":
        p, start = float(av[1]), av[2]
        tot = since(start, 0)
        CAL.write_text(json.dumps({"units_per_pct": tot / p, "weekly_pct": p, "week_start": start}, indent=1), encoding="utf-8")
        print(f"calibrated: {tot / p / 1e6:.3f} Mu per 1 % weekly -> {CAL}")
