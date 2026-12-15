# Track: the SFX placement engine of the minecraft shorts (pk = transient ON a frame, at = starts on a frame, bed,
# wave, whoosh = loudest point on a frame). Generic copy of projects/<slug>/audio/build/_track.py (mc-raid ... _sbtest),
# made project-free on 2026-12-02 for scripts/mcsound/cues.py: CACHE and the length come from configure(), not from a
# per-short frames.py. Recorded sounds only: every source is a decoded file in CACHE, nothing is synthesized here.
import os, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from scipy import signal
from dsp import SR, ns, rng, lp, hp, fades, pan, st, place, dbg, read_wav, write_wav

FPS, DUR, CACHE, SRC_DIRS = 30, 0.0, "", []
_SMP = {}
T = lambda f: f / FPS


def configure(cache, src_dirs, dur, fps=30):
    """cache = folder of decoded 48 kHz WAVs (one per source, made on first use by ffmpeg, no edits);
    src_dirs = folders searched for <name>.ogg/.wav/.mp3/.flac (audio/mc_sfx, audio/sfx_raw); a name ending in
    _rev is the reversed source"""
    global FPS, DUR, CACHE, SRC_DIRS
    FPS, DUR, CACHE, SRC_DIRS = fps, dur, cache, list(src_dirs)
    os.makedirs(cache, exist_ok=True)


def source(name):
    for d in SRC_DIRS:
        for ext in (".ogg", ".wav", ".mp3", ".flac"):
            p = os.path.join(d, name + ext)
            if os.path.exists(p):
                return p
    return None


def has(name):
    return os.path.exists(os.path.join(CACHE, name + ".wav")) or bool(source(name[:-4] if name.endswith("_rev") else name))


def decode(name):
    dst = os.path.join(CACHE, name + ".wav")
    if os.path.exists(dst):
        return dst
    rev = name.endswith("_rev")
    src = source(name[:-4] if rev else name)
    if not src:
        raise FileNotFoundError(f"no source for {name!r} in {SRC_DIRS} (or {CACHE})")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", src, "-ar", str(SR)] + (["-af", "areverse"] if rev else [])
                   + ["-c:a", "pcm_s24le", dst], check=True)
    return dst


_rms = lambda x: float(np.sqrt(np.mean(np.square(x)))) + 1e-12


def raw(name):
    if name not in _SMP:
        x, sr = read_wav(decode(name))
        assert sr == SR
        _SMP[name] = st(x)[:2]
    return _SMP[name]


def env(m, win=0.002):
    h = max(1, ns(win))
    c = np.concatenate([[0.0], np.cumsum(np.abs(m))])
    i = np.arange(len(m))
    a, b = np.clip(i - h // 2, 0, len(m)), np.clip(i - h // 2 + h, 0, len(m))
    return (c[b] - c[a]) / h


def onset_of(x):
    m = np.asarray(x if np.ndim(x) == 1 else np.mean(x, axis=0))
    e = env(m)
    return int(np.argmax(e >= 0.5 * e.max())) / SR


def loudest(name, d):
    x = raw(name).mean(axis=0)
    e = env(x, 0.02)
    h = ns(d)
    if len(e) <= h:
        return 0.0
    cs = np.concatenate([[0.0], np.cumsum(e)])
    return int(np.argmax(cs[h:] - cs[:-h])) / SR


def speed_of(x, sp):
    """tape-style pitch: sp > 1 higher and shorter (Minecraft plays its sounds at pitch 0.8-1.2 the same way)"""
    if abs(sp - 1) < 1e-3:
        return x
    return signal.resample(x, int(x.shape[-1] / sp), axis=-1)


def hit_db(x, db):
    """loudest 50 ms at db dBFS RMS"""
    m = np.asarray(x if np.ndim(x) == 1 else np.mean(x, axis=0))
    h = ns(0.05)
    m = np.pad(m, (0, (-len(m)) % h))
    top = float(np.sqrt(np.mean(np.square(m.reshape(-1, h)), axis=1)).max()) + 1e-12
    return x * (dbg(db) / top)


def filt(y, lpf=None, hpf=None):
    if lpf:
        y = lp(y, lpf, 2)
    if hpf:
        y = hp(y, hpf, 2)
    return y


class Track:
    def __init__(self, seed=2207):
        self.r = rng(seed)
        n = ns(DUR) + ns(10)
        self.main, self.boom = np.zeros((2, n)), np.zeros((2, n))
        self.cues = []                       # (frame, file, gain dB, what, bus)
        self.rr = {}                         # round-robin state per file family

    def pick(self, fam, k=None):
        """round robin over fam1..famk without repeating the last one (k = how many numbered files exist)"""
        if k is None:
            k = len([1 for i in range(1, 20) if has(f"{fam}{i}")])
            if not k and has(fam):
                return fam                   # a single, unnumbered file (mob/zombie/death)
            assert k, fam
        last = self.rr.get(fam)
        c = [i for i in range(1, k + 1) if i != last]
        i = int(self.r.choice(c))
        self.rr[fam] = i
        return f"{fam}{i}"

    def put(self, x, t, p, bus):
        b = self.boom if bus == "boom" else self.main
        x = st(x) if np.ndim(x) == 2 else pan(x, p)
        if np.ndim(x) == 2 and p:
            x = x * np.array([[min(1.0, 1 - p)], [min(1.0, 1 + p)]])
        place(b, x, max(0.0, t))

    def pk(self, name, f, db, sp=1.0, p=0.0, lpf=None, hpf=None, d=None, what="", bus="main", t0=0.0, fout=0.05, mono=True):
        """one-shot whose transient lands ON frame f"""
        x = raw(name)
        x = x[:, ns(t0):] if d is None else x[:, ns(t0): ns(t0) + ns(d)]
        x = x.mean(axis=0) if mono else x
        x = fades(speed_of(x, sp), 0.001, fout)
        x = filt(x, lpf, hpf)
        x = hit_db(x, db)
        self.put(x, T(f) - onset_of(x), p, bus)
        self.cues.append((f, name, db, what, bus, sp))

    def at(self, name, f, db, sp=1.0, p=0.0, lpf=None, hpf=None, d=None, t0=0.0, fin=0.01, fout=0.1, what="", bus="main", mono=True, end=None):
        """a sound that STARTS on frame f (fuse, pours, sighs); end = a frame where it is cut (short fade)"""
        x = raw(name)
        x = x[:, ns(t0):] if d is None else x[:, ns(t0): ns(t0) + ns(d)]
        x = x.mean(axis=0) if mono else x
        x = speed_of(x, sp)
        if end is not None:
            x = x[..., : max(1, ns(T(end - f)))]
        x = filt(fades(x, fin, fout), lpf, hpf)
        x = hit_db(x, db)
        self.put(x, T(f), p, bus)
        self.cues.append((f, name, db, what, bus, sp))

    def bed(self, names, fa, fb, db, fin=0.5, fout=0.6, lpf=None, hpf=None, p=0.0, t0=None, sp=1.0, what="", xf=0.25, auto=None):
        """a looped bed over frames fa..fb at db dBFS RMS. names = one long file or a family of short ones played in a
        shuffled chain with crossfades (rain 1-8, fire). auto = [(frame, dB)] gain automation inside the bed"""
        n = ns(T(fb - fa) + fin * 0.5 + fout)
        chain, k = [], ns(xf)
        src = names if isinstance(names, list) else [names]
        start = (self.r.uniform(0.5, 20.0) if t0 is None else t0) if len(src) == 1 else 0.0
        out = np.zeros((2, 0))
        last = None
        while out.shape[1] < n + k:
            c = [s for s in src if s != last] or src
            nm = c[int(self.r.integers(len(c)))]
            last = nm
            x = speed_of(raw(nm), sp)
            if out.shape[1] == 0 and len(src) == 1:
                x = x[:, ns(start % (x.shape[1] / SR)):]
            if out.shape[1] == 0:
                out = x
                continue
            w = np.sin(np.linspace(0, np.pi / 2, k))[None, :] ** 2
            kk = min(k, x.shape[1] // 3, out.shape[1])
            w = w[:, :kk] if kk < k else w
            out = np.concatenate([out[:, :-kk], out[:, -kk:] * (1 - w[:, :kk]) + x[:, :kk] * w[:, :kk], x[:, kk:]], axis=1)
        out = out[:, :n]
        out = filt(out, lpf, hpf)
        out = out * (dbg(db) / _rms(out))
        if auto:
            ts = np.arange(n) / SR + T(fa) - fin * 0.5
            out *= dbg(np.interp(ts, [T(a) for a, _ in auto], [g for _, g in auto]))[None, :]
        out = fades(out, fin, fout)
        self.put(out, T(fa) - fin * 0.5, p, "main")
        self.cues.append((fa, (names if isinstance(names, str) else names[0].rstrip("0123456789") + "*"), db,
                          f"{what} (bed to f{fb})", "main", sp))

    def wave(self, fam, k, frames, db, gap=2, sp=(0.9, 1.12), pr=0.5, what="", lpf=None, cap=None):
        """a build wave: one placed-block sound per cell frame, thinned to >= gap frames apart, a touch softer and
        pitch-varied; cap = max sounds"""
        out, lastf = [], -99
        for f in sorted(set(int(round(x)) for x in frames)):
            if f - lastf >= gap:
                out.append(f)
                lastf = f
        if cap and len(out) > cap:
            idx = np.linspace(0, len(out) - 1, cap).round().astype(int)
            out = [out[i] for i in idx]
        for j, f in enumerate(out):
            self.pk(self.pick(fam, k), f, db + self.r.uniform(-2.0, 0.5), sp=self.r.uniform(*sp),
                    p=self.r.uniform(-pr, pr), lpf=lpf, what=f"{what} {j + 1}/{len(out)}" if j == 0 else "")
        return out

    def whoosh(self, name, fpk, db, sp=1.0, p=0.0, lpf=None, hpf=None, t0=0.0, d=None, fin=0.02, fout=0.15, what=""):
        """a camera whoosh whose LOUDEST point (20 ms envelope) lands on fpk, the frame of the move's peak speed"""
        x = raw(name)
        x = x[:, ns(t0):] if d is None else x[:, ns(t0): ns(t0) + ns(d)]
        x = filt(fades(speed_of(x, sp), fin, fout), lpf, hpf)
        x = hit_db(x, db)
        pk = int(np.argmax(env(x.mean(axis=0), 0.02))) / SR
        self.put(x, T(fpk) - pk, p, "main")
        self.cues.append((fpk, name, db, what, "main", sp))
