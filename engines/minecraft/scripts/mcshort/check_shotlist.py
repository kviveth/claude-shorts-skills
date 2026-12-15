"""mcshort.check_shotlist: mechanical check of SHOTLIST.md at S3 of minecraft-story (content only, no taste).

  python scripts/mcshort/check_shotlist.py <slug>

Row format (core._parse_shotlist reads columns 1-6; 7-9 are optional):
  | id | beat | a-b (n f) | @word(f) ... | where | trans | picture | cast | build |
Checks:
  - shots start at frame 0, no gaps, no overlaps, the last shot reaches the end of the VO (audio/words.json)
  - every @word(f) cue lands within 1 f of that word in words.json (frame = round(s * fps))
  - every `backticked` name in the where column is declared: a backticked name in the SHOTLIST's W0 / world section,
    or a key of sets/anchors.json (cameras, spots, zones) when that file exists
  - every cast id in the cast column is a row id in CAST.md (ranges like v1..v4 are expanded)
Prints PASS or FAIL + one line per problem; exit 1 on FAIL.
"""
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from mcshort import core  # noqa: E402


def _rows(text):
    out = []
    for line in text.splitlines():
        c = [x.strip() for x in line.split("|")]
        if len(c) >= 8 and re.fullmatch(r"\d\d[A-Za-z]?", c[1]) and re.match(r"\d+-\d+", c[3]):
            out.append(c[1:-1])
    return out


def _header(text):
    """column index (0-based, after the leading |) of 'where' and 'cast' from the table header; None = not present"""
    for line in text.splitlines():
        c = [x.strip().lower() for x in line.split("|")][1:-1]
        if len(c) >= 6 and c[0] in ("id", "shot", "sid") and "beat" in c[1]:
            where = next((i for i, x in enumerate(c) if x in ("where", "camera", "where / camera")), 4)
            cast = next((i for i, x in enumerate(c) if x == "cast"), None)
            return where, cast
    return 4, None


def _cast_ids(text):
    ids = set()
    for line in text.splitlines():
        c = [x.strip() for x in line.split("|")]
        if len(c) < 3 or not c[1] or c[1] in ("id",) or set(c[1]) <= set("-: "):
            continue
        for tok in re.split(r"[,\s/]+", c[1].strip("`")):
            m = re.fullmatch(r"([a-z_]+)(\d+)\.\.(?:[a-z_]+)?(\d+)", tok)
            if m:
                ids.update(f"{m.group(1)}{i}" for i in range(int(m.group(2)), int(m.group(3)) + 1))
            elif tok:
                ids.add(tok)
    return ids


def check(slug):
    P = core.ROOT / "projects" / slug
    bad = []
    sl = P / "SHOTLIST.md"
    if not sl.exists():
        print(f"FAIL  {sl} not found")
        return 1
    text = sl.read_text(encoding="utf-8")
    parsed = core._parse_shotlist(text)
    rows = {r[0]: r for r in _rows(text)}
    if not parsed:
        print("FAIL  no shot rows (| id | beat | a-b (n f) | ... |)")
        return 1

    # timing: start 0, no gap / overlap
    seen = {}
    for r in parsed:
        if r["id"] in seen:
            bad.append(f"shot {r['id']} appears twice")
        seen[r["id"]] = r
        if r["b"] < r["a"]:
            bad.append(f"{r['id']}: end {r['b']} before start {r['a']}")
    order = sorted(seen.values(), key=lambda r: r["a"])
    if order[0]["a"] != 0:
        bad.append(f"first shot {order[0]['id']} starts at {order[0]['a']}, not 0")
    for x, y in zip(order, order[1:]):
        if y["a"] != x["b"] + 1:
            bad.append(f"{'gap' if y['a'] > x['b'] + 1 else 'overlap'} {x['id']} ({x['a']}-{x['b']}) -> {y['id']} ({y['a']}-{y['b']})")
    end = order[-1]["b"]

    # words.json: VO coverage + cues
    cfg = json.loads((P / "anim/project.json").read_text(encoding="utf-8")) if (P / "anim/project.json").exists() else {}
    fps = cfg.get("fps", 30)
    wf = P / "audio/words.json"
    if not wf.exists():
        bad.append("audio/words.json missing (S2 locks the VO before the shotlist)")
        words = []
    else:
        words = [(core.norm(w["w"]), round(w["s"] * fps), round(w.get("e", w["s"]) * fps)) for w in json.loads(wf.read_text(encoding="utf-8"))]
        if words and end < words[-1][2]:
            bad.append(f"last shot ends at f {end}, the VO ends at f {words[-1][2]}")
    for r in order:
        for w, f in r["cues"]:
            hits = [g for t, g, _ in words if t == core.norm(w) and r["a"] - 6 <= g <= r["b"]]
            if words and (not hits or min(abs(h - f) for h in hits) > 1):
                bad.append(f"{r['id']} @{w}({f}): words.json has {hits or 'no such word in the shot'}")

    # where: backticked names declared
    world = ""
    m = re.search(r"^##[^\n]*(W0|[Ww]orld)[^\n]*\n(.*?)(?=^## |\Z)", text, re.S | re.M)
    if m:
        world = m.group(2)
    declared = set(re.findall(r"`([^`\s]+)`", world))
    af = P / "sets/anchors.json"
    if af.exists():
        A = json.loads(af.read_text(encoding="utf-8"))
        for k in ("cameras", "spots", "zones"):
            declared |= set((A.get(k) or {}).keys())
    wcol, ccol = _header(text)
    for sid, c in rows.items():
        for name in re.findall(r"`([^`\s]+)`", c[wcol] if wcol < len(c) else ""):
            if name not in declared:
                bad.append(f"{sid}: where `{name}` is not declared in the W0 section or sets/anchors.json")

    # cast
    cf = P / "CAST.md"
    cast = _cast_ids(cf.read_text(encoding="utf-8")) if cf.exists() else set()
    for sid, c in rows.items():
        if ccol is None or ccol >= len(c):
            continue
        for tok in re.split(r"[,\s/+]+", c[ccol].replace("`", "")):
            if tok and tok not in ("-", "—") and tok not in cast:
                bad.append(f"{sid}: cast id '{tok}' is not in CAST.md" + ("" if cf.exists() else " (CAST.md missing)"))

    n = len(order)
    if bad:
        print(f"FAIL  {slug}: {n} shots, f 0-{end}, {len(bad)} problem(s)")
        for b in bad:
            print("  " + b)
        return 1
    print(f"PASS  {slug}: {n} shots, f 0-{end} ({(end + 1) / fps:.2f} s)")
    return 0


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(2)
    sys.exit(check(sys.argv[1]))
