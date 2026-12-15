"""mcshort.waves: set copies with a cast, block waves (generic version of every project's anim/waves.py).

  world_cells(set_id)            {(x,y,z): block id} of a staged set
  diff(a, b, pred)               cells that differ between two staged sets, [(cell, id_in_a, id_in_b)]
  order(cells, f0, f1, right)    [[x,y,z,f], ...] bottom -> top, then screen-left -> right, frames spread f0..f1
  ripple(cells, start, f0, step) [[x,y,z,f], ...] by distance from a start cell
  cast_set(src, out_id, mobs, props, cameras)   stage a copy of a clean set with figures / props added
A wave in direction.json: {"cells": [[x,y,z,f], ...], "from": "air"|"base"|"<set>", "to": "base"|"<set>"|"air",
  "gap": 2, "style": "pop"|"fizz"|"cut", "motes": 6}
"""
import json
import math
import os
import shutil
import subprocess

from mcshort import core


def world_cells(set_id):
    w = json.loads((core.STAGE / set_id / "world.json").read_text(encoding="utf-8"))
    out = {}
    for b in w["blocks"]:
        p = b["positions"]
        for i in range(0, len(p), 3):
            out[(p[i], p[i + 1], p[i + 2])] = b["id"]
    return out


def diff(a, b, pred=lambda c, ia, ib: True):
    A_, B_ = world_cells(a), world_cells(b)
    return [(c, A_.get(c, "air"), B_.get(c, "air")) for c in sorted(set(A_) | set(B_))
            if A_.get(c, "air") != B_.get(c, "air") and pred(c, A_.get(c, "air"), B_.get(c, "air"))]


def order(cells, f0, f1, right=(-1, 0, 0), key=None):
    cells = [tuple(c) for c in cells]
    k = key or (lambda c: (c[1], c[0] * right[0] + c[2] * right[2], c[2] * (1 if right[0] else 0) + c[0] * (1 if right[2] else 0)))
    cells.sort(key=k)
    n = len(cells)
    return [[c[0], c[1], c[2], round(f0 + (f1 - f0) * i / max(1, n - 1), 2)] for i, c in enumerate(cells)]


def ripple(cells, start, f0, step):
    out = [[c[0], c[1], c[2], round(f0 + math.hypot(c[0] - start[0], c[2] - start[1]) * step, 2)] for c in cells]
    return sorted(out, key=lambda c: c[3])


def set_file(src):
    for c in [core.SETS / f"{src}.voxel.json", *sorted(core.SETS.rglob(f"{src}.voxel.json")), core.STAGE / src / f"{src}.voxel.json"]:
        if c.exists():
            return c
    raise SystemExit(f"no clean set {src}.voxel.json under {core.SETS} (sets/SETS.md lists the set ids)")


def cast_set(src, out_id, mobs=(), props=(), cameras=None):
    """a copy of a clean set with mobs / props added, staged as public/mc-preview/<slug>/<out_id>. FAST=1 re-uses an
    existing staged copy (camera / framing iterations)."""
    out = core.STAGE / out_id
    if os.environ.get("FAST") and (out / "world.json").exists():
        return out_id
    v = json.loads(set_file(src).read_text(encoding="utf-8"))
    v["id"] = out_id
    v["mobs"] = list(v.get("mobs", [])) + list(mobs)
    v["props"] = list(v.get("props", [])) + list(props)
    if cameras:
        v["cameras"] = list(v.get("cameras", [])) + list(cameras)
    d = core.P / "anim/cast"
    d.mkdir(parents=True, exist_ok=True)
    f = d / f"{out_id}.voxel.json"
    f.write_text(json.dumps(v), encoding="utf-8")
    r = subprocess.run(["node", "src/director/mc.ts", "mc-stage", str(f), "--out", str(out)], cwd=core.ROOT, capture_output=True, text=True)
    if r.returncode:
        raise SystemExit(f"mc-stage {out_id} failed:\n{r.stdout}\n{r.stderr}")
    bd = core.STAGE / src / "backdrop.json"
    if bd.exists():
        shutil.copyfile(bd, out / "backdrop.json")
    else:
        (out / "backdrop.json").unlink(missing_ok=True)
    return out_id
