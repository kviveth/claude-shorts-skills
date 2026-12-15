"""sets: is every set the keyers will use built, staged and current? Run after Wave A (mc-builder world), before keying.

  python scripts/mccheck/sets.py <slug> [--quiet | --brief]      exit 1 when any FAIL (--brief: one line)

build.py runs it (--brief) on every build and prints the one FAIL line (not the keyer's to fix: report them as NEW).
FAIL rules
  STALE     projects/<slug>/sets/<id>.voxel.json differs from its staged public/<stage>/<id>/world.json (block types or
            bounds): `mcq set/probe/ground` and the set stills read the stale copy (itw-04: every late variant was staged
            before the hill + village were added, so keyers were told "the late sets have no hill").
  UNSTAGED  a set in variants.json / shotSets with a source but no staged world.json
  NOSET     a set named in variants.json / shotSets with no sets/<id>.voxel.json
  NOCAM     a backticked camera name in a SHOTLIST Camera cell (e.g. `NF-W`) that anchors.json cameras lacks
WARN: BACKDROP (staged backdrop.json differs from the variant's backdropFile); NOSHOTSET (a SHOTLIST shot that no
variant lists: fine for an overlay / UI shot, else the set was never planned).
Fix (mc-builder world): re-run the project's sets/render_stills.mjs (stages every variant), or one set:
  node src/director/mc.ts mc-stage projects/<slug>/sets/<id>.voxel.json --out public/<stage>/<id>
Per-shot copies (k101 ...) are rebuilt from the sources by build.py, so a stale clean set does not reach the final.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CAM = re.compile(r"`([A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+|[A-Z]{2,})`")


def src_summary(v):
    pal = v.get("palette") or {}
    ids, lo, hi = set(), [1e9] * 3, [-1e9] * 3
    for o in v.get("ops", []):
        blk = pal.get(o.get("block"), o.get("block")) if isinstance(pal, dict) else o.get("block")
        if not blk or str(blk).split("[")[0].replace("minecraft:", "") in ("air", "cave_air", "void_air"):
            continue
        ids.add(str(blk).split("[")[0].replace("minecraft:", ""))
        a, b = o.get("from", o.get("at")), o.get("to", o.get("from", o.get("at")))
        if a is None:
            continue
        for i in range(3):
            lo[i], hi[i] = min(lo[i], a[i], b[i]), max(hi[i], a[i] + 1, b[i] + 1)
    return ids, lo, hi


def shots_of(x):
    """variants.json "shots": a list, or (older projects) a range string "01-07,10b"."""
    if isinstance(x, list):
        return x
    out = []
    for part in (x or "").replace(" ", "").split(","):
        a, _, b = part.partition("-")
        if b and a.isdigit() and b.isdigit():
            out += [str(n).zfill(len(a)) for n in range(int(a), int(b) + 1)]
        elif part:
            out.append(part)
    return out


def shotlist(p):
    """-> {sid: camera cell text} from the '## Shots' table"""
    rows, col = {}, None
    for line in (p / "SHOTLIST.md").read_text(encoding="utf-8").splitlines() if (p / "SHOTLIST.md").exists() else []:
        if not line.startswith("|"):
            col = None if not line.strip() else col
            continue
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if cells and cells[0] == "Shot":
            col = next((i for i, c in enumerate(cells) if c.startswith("Camera")), None)
            continue
        if col is not None and re.fullmatch(r"\d+[a-z]?", cells[0]) and len(cells) > col:
            rows[cells[0]] = cells[col]
    return rows


def check(slug):
    p = ROOT / "projects" / slug
    cfg = json.loads((p / "anim/project.json").read_text(encoding="utf-8")) if (p / "anim/project.json").exists() else {}
    stage = ROOT / cfg.get("stage", f"public/mc-preview/{slug}")
    sets = p / "sets"
    anchors = json.loads((sets / "anchors.json").read_text(encoding="utf-8")) if (sets / "anchors.json").exists() else {}
    variants = json.loads((sets / "variants.json").read_text(encoding="utf-8")) if (sets / "variants.json").exists() else []
    fails, warns = [], []
    shot_set = dict(anchors.get("shotSets") or {})
    for v in variants:
        for s in shots_of(v.get("shots")):
            shot_set.setdefault(s, v["id"])
    used = sorted(set(shot_set.values()) | {v["id"] for v in variants})
    srcs = {f.name[:-len(".voxel.json")]: f for f in sets.glob("*.voxel.json")}
    for sid in used:
        f, w = srcs.get(sid), stage / sid / "world.json"
        if not f:
            fails.append(f"NOSET    set {sid}: no sets/{sid}.voxel.json")
            continue
        if not w.exists():
            fails.append(f"UNSTAGED {sid}: no {w.relative_to(ROOT).as_posix()}")
            continue
        ids, lo, hi = src_summary(json.loads(f.read_text(encoding="utf-8")))
        st = json.loads(w.read_text(encoding="utf-8"))
        got = {b.get("id", "") for b in st.get("blocks", [])}
        b = st.get("bounds") or {}
        miss = sorted(ids - got)
        off = [i for i in range(3) if b and (abs(b["min"][i] - lo[i]) > 1 or abs(b["max"][i] - hi[i]) > 1)]
        if miss or off:
            why = (f"{len(miss)} block types missing ({', '.join(miss[:5])}{' ...' if len(miss) > 5 else ''})" if miss else "")
            if off:
                why += ("; " if why else "") + f"bounds {b.get('min')}..{b.get('max')} vs source {lo}..{hi}"
            fails.append(f"STALE    {sid}: staged copy is older than the source: {why}")
        v = next((x for x in variants if x["id"] == sid), {})
        bf = sets / v["backdropFile"] if v.get("backdropFile") else None
        if bf and bf.exists() and (stage / sid / "backdrop.json").exists():
            if json.loads(bf.read_text(encoding="utf-8")) != json.loads((stage / sid / "backdrop.json").read_text(encoding="utf-8")):
                warns.append(f"BACKDROP {sid}: staged backdrop.json differs from sets/{v['backdropFile']}")
    rows = shotlist(p)
    cams = set((anchors.get("cameras") or {}).keys())
    nocam = {}
    for sid, cell in rows.items():
        if sid not in shot_set and (shot_set or variants):
            warns.append(f"NOSHOTSET shot {sid}: no set in anchors.json shotSets / variants.json shots (fine for an overlay shot)")
        for name in CAM.findall(cell):
            if cams and name not in cams:
                nocam.setdefault(name, []).append(sid)
    for name, sids in sorted(nocam.items()):
        fails.append(f"NOCAM    `{name}` (shots {', '.join(sids)}): not in sets/anchors.json cameras")
    return fails, warns, len(used), len(rows)


def main():
    av = sys.argv[1:]
    if not av:
        raise SystemExit(__doc__)
    fails, warns, nsets, nrows = check(av[0])
    if "--brief" in av and fails:   # build.py: one line per rule, ids only
        by = {}
        for x in fails:
            rule, rest = x.split(None, 1)
            by.setdefault(rule, []).append(rest.split(":")[0].replace("set ", "").replace("shot ", ""))
        print("SETS FAIL " + "; ".join(f"{r} {', '.join(v)}" for r, v in by.items()) + f" (python scripts/mccheck/sets.py {av[0]})")
        raise SystemExit(1)
    for x in fails:
        print("SETS FAIL " + x)
    if "--quiet" not in av:
        for x in warns:
            print("SETS WARN " + x)
        print(f"sets {av[0]}: {nsets} sets, {nrows} SHOTLIST shots -> {len(fails)} FAIL, {len(warns)} WARN")
    raise SystemExit(1 if fails else 0)


if __name__ == "__main__":
    main()
