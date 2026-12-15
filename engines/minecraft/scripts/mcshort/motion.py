"""mcshort.motion: figure-key helpers every section used to re-write (still, ease_keys, route, roster masks).

    from mcshort.motion import still, ease_keys, route, mask, look_keys
"""
import math

from mcshort import core
from mcshort.core import face, hold, OFF

T = 12   # every key lives until N + T: the tail under the next shot's dissolve


def still(at, facing, n, look=None, **kw):
    """a figure standing at `at` for the whole shot + tail (it still idles: action "idle" breathes and shifts)"""
    return hold(at, facing, n=n + T, look=look, **kw)


def ease_keys(keys, ease="inOut"):
    for k in keys:
        k.setdefault("ease", ease)
    return keys


def route(pts, f0, speed, n_end, facing0=None, step=2):
    """keys walking a polyline of feet points at `speed` blocks/frame from frame f0 (holds before/after), each key
    FACING ITS PATH (smoothed over corners). Stairs: two points per edge (same x/z, y and y+1). Typical speeds:
    walk 0.10-0.14, hurry 0.18, run 0.22-0.28 blocks/frame."""
    seg = []
    for a, b in zip(pts, pts[1:]):
        d = math.dist((a[0], a[2]), (b[0], b[2]))
        seg.append(max(d, 0.25 if a[1] != b[1] else 0.0))
    tot = sum(seg)

    def at(s):
        s = max(0.0, min(tot, s))
        for (a, b), L_ in zip(zip(pts, pts[1:]), seg):
            if s <= L_:
                u = 0 if L_ == 0 else s / L_
                return [a[i] + (b[i] - a[i]) * u for i in range(3)]
            s -= L_
        return list(pts[-1])

    def heading(s):
        p, q = at(s - 0.45), at(s + 0.45)
        if abs(q[0] - p[0]) + abs(q[2] - p[2]) < 1e-6:
            return None
        return face(p, q)

    keys, last = [], facing0
    f_end = f0 + tot / speed
    for f in list(range(0, n_end + 1, step)) + ([n_end] if n_end % step else []):
        s = (f - f0) * speed
        p = at(s)
        h = heading(min(max(s, 0.5), tot - 0.5)) if f0 <= f <= f_end + 1 else None
        if h is None:
            h = last if last is not None else (heading(0.5) or 0)
        if last is not None:
            while h - last > 180:
                h -= 360
            while h - last < -180:
                h += 360
        last = h
        keys.append({"f": f, "at": [round(v, 3) for v in p], "facing": round(h, 1), "ease": "linear"})
    return keys


def route_end(pts, f0, speed):
    """the frame a route() walk arrives"""
    return f0 + sum(math.dist((a[0], a[2]), (b[0], b[2])) for a, b in zip(pts, pts[1:])) / speed


def mask(roster_ids, **live):
    """direction `mobs`: every roster figure hidden except the ones keyed here"""
    d = {i: OFF for i in roster_ids}
    d.update(live)
    return d


def look_keys(keys, target):
    """adds a head `look` target (a world point) to every key"""
    for k in keys:
        k["look"] = list(target)
    return keys
