"""mcshort.catalog: writes the skill's ENGINE_API.md from the code itself (run after every renderer change / mc-builder fx).

  python scripts/mcshort/catalog.py [--out <path>]     default ~/.claude/skills/minecraft-story/ENGINE_API.md
Contents: direction.json fields with their one-line docs (src/minecraft types), act kinds, every FX already built in
past projects (FX.md headings -> reuse before building), the mcshort tools and the mcq questions. Agents read this file
instead of grepping src/.
"""
import re
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "mccheck"))
import mcq  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]


def doc_line(s, n=110):
    s = re.sub(r"\s+", " ", s or "").strip()
    return s if len(s) <= n else s[:n - 1] + "…"


def first_doc(mod):
    d = (mod.__doc__ or "").strip().splitlines()
    return d[0] if d else ""


def main():
    av = sys.argv[1:]
    out = Path(av[av.index("--out") + 1]) if "--out" in av else Path.home() / ".claude/skills/minecraft-story/ENGINE_API.md"
    T = mcq.type_blocks()
    top = ["ShotDirection"] + T.get("ShotDirection__extends", [])
    L = [f"# ENGINE_API — Minecraft mode (McShort), generated {date.today()} by scripts/mcshort/catalog.py",
         "Read this, not src/. One field's full type: `python scripts/mccheck/mcq.py keys <field>`; one act kind's fields:",
         "`mcq.py acts <kind>`. A feature that is not here is NEW: ask the director (mc-builder fx builds it once, for every",
         "later short), never patch src/ from a keying agent.", "",
         "## Shot dict (direction.json `shots[sid]`)",
         "`cam` [{f, pos, look, fov, ease, cut?}] · `mobs`/`cast` {id: [PathKey {f, at, facing, look?, hidden?, scale?, ease}]}"
         " · `acts` {id: [Act]} · `dissolve` · `dof` 0 always. Facing yaw: 0 = +z, -90 = +x, 90 = -x, 180 = -z.", ""]
    for t in top:
        fs = T.get(t, [])
        L.append(f"### {t} ({len(fs)})")
        for name, ty, doc in fs:
            ty_ = re.sub(r'import\("[./\w]+"\)\.', "", ty)
            L.append(f"- `{name}` {doc_line(ty_, 40)}" + (f" — {doc_line(doc)}" if doc else ""))
        L.append("")
    txt = re.sub(r"//[^\n]*", "", (mcq.SRC / "mobs/acts.ts").read_text(encoding="utf-8"))
    kinds = list(dict.fromkeys(re.findall(r'"(\w+)"', re.search(r"export type ActKind =(.*?);", txt, re.S).group(1))))
    L += ["## Act kinds (`acts[id]` = [{f, kind, len, target?, ...}])", " ".join(kinds), "",
          "Act fields: " + ", ".join(f[0] for f in T.get("Act", [])), ""]
    L += ["## FX already built (reuse: copy the example from that FX.md section, do not rebuild)"]
    for fx in sorted(ROOT.glob("projects/*/FX.md")):
        lines = fx.read_text(encoding="utf-8").splitlines()
        lv = "### " if any(h.startswith("### ") for h in lines) else "## "
        heads = [h.strip("# ").strip() for h in lines if h.startswith(lv)]
        if heads:
            L.append(f"- **{fx.parent.name}** ({fx.relative_to(ROOT).as_posix()}): " + "; ".join(doc_line(h, 60) for h in heads))
    L += ["", "## mcshort (scripts/mcshort): the project library, never copy it into a project"]
    import importlib
    for m in ("core", "motion", "waves", "autokey", "build", "keys", "check_shotlist", "new_project", "token_report"):
        mod = importlib.import_module(f"mcshort.{m}")
        L.append(f"- `{m}`: {doc_line(first_doc(mod).split(':', 1)[-1], 120)}")
    L += ["- `render_key.mjs`: key stills of any project from one bundle, base by inputProps (no per-key compositions)", "",
          "core (import `from mcshort.core import *` after `core.init(slug)`, or set MC_PROJECT): N(sid), G(word), "
          "F(sid, 5 | \"@word\" | \"@word+3\" | \"@word#2\" | \"mid\" | \"end-6\"), words_in, cam, hold, key, fwd, face, orbit, eye,"
          " PLAYER(id, skin, at, facing), spot(name), named_cam(sid), Short().shot(sid, env, d, figs=)/fill()/write(), check.",
          "motion: still(at, facing, n), ease_keys, route(pts, f0, speed, n_end) (faces its path), mask, look_keys.",
          "waves: world_cells, diff, order, ripple, cast_set(src, out_id, mobs, props) (FAST=1 re-uses a staged copy).", ""]
    L += ["## autokey.json (one entry per shot; build.py keys every shot no section module keyed)",
          '`{"cast": {id: {skin, h, scale, baby}}, "shots": {sid: {"set": id, "cam": {"from": cam|anchor, "move": <move>, "amt", '
          '"start", "end", "ease", "fov", "fov2", "eye": figid, "moves": [{move, amt, start, end, ease}, ...], "shake": [{f, amp, len}]}, "figs": {id: {"at": anchor|'
          '[x,y,z] | "walk": {"via": [...], "start", "speed"}, "facing": "cam"|deg|figid, "look": "cam"|figid|null}}, "acts": {id: '
          '[{kind, f: 5|"@word", len, target: "cam"|figid|[x,y,z]}]}, "frame": [ids], "fit": true, "raw": {extra direction fields}}}}`',
          "fit re-aims at the figures and dollies back (never into a block) when a figure leaves the safe zone.",
          "Camera moves (`amt` default in brackets): hold; drift (0.04 of the distance, slow and alive); push / pull (0.22);"
          " orbit (14 deg about the look point, + = left); arc (30 deg orbit + push in 0.2: a spiral onto the subject);"
          " pan (10 deg, the head turns); whip (70 deg pan in 8 f: a fast swing to the next subject, motion-smoothed);"
          " tilt (12 deg, + = up: a reveal of something tall or a look down); truck (1.5 blocks sideways, + = right);"
          " rise / drop (1 block, the look follows 0.3); crane (1.5 blocks up + push 0.2, looking down at the subject);"
          " reveal (pull 0.35 + up 1.2: the subject shrinks into its world); zoom (fov narrows 0.25, - widens);"
          " crash (fov punch 0.45 in 6 f, expoOut: a shock beat, stays in); punch (fov 0.3 in over `in` 4 f, holds `hold` 6,"
          " springs back past its start over `out` 12 f with backOut and settles: a beat, a joke, a hit; put `start` on the word); dolly_zoom (pull 0.6 while the fov narrows: the subject"
          " stays, the world stretches: dread, realisation); handheld (0.05 block wobble: tension, a POV); track (follows the"
          " framed figures, alone only). `moves` chains them, each from where the last ended (e.g. push to `@word`, whip on"
          " it). Ease: linear | inOut | cubicOut | expoOut | expoIn | backOut. The move never checks blocks: the gate does"
          " (CAM_SOLID / WALL), so a big orbit, arc or pull in a tight set needs `amt` cut down.",
          "Figure motion: new projects get `\"motion\": \"vanilla\", \"gaitSync\": true` in anim/project.json (every shot"
          " gets them; old shorts have neither and keep the old cartoon gait). Vanilla = Minecraft's own player animation:"
          " straight legs and arms (no knee / elbow bends), walk legs ~50 deg, run ~65 deg, no run lean, bob or arm pump;"
          " idle = the arm bob + a head that turns now and then and holds (only with no `look`; a `look` target stares)."
          " A walk `via` starts at its first point (`at` is ignored); speed > 0.17 blocks / f runs.",
          '`"compose": {"see": [{"id": figid, "min": 0.25, "f": ["@word", "end"]}, {"name": "egg", "at": anchor|[x,y,z], "f": [a, b]}], '
          '"count": {"min": 4, "f": [a, b]}, "open": true}` = what the SHOTLIST row says the frame shows; gate.py FAILs SEE / SEE_SMALL / COUNT / OPEN.', ""]
    L += ["## mcq questions (one per call; cheaper than reading JSON or rendering)"]
    L += ["- " + ln.strip() for ln in (mcq.__doc__ or "").splitlines() if ln.strip().startswith("python scripts/mccheck/mcq.py")]
    g = Path(__file__).with_name("GOTCHAS.md")
    if g.exists():
        L += ["", g.read_text(encoding="utf-8").rstrip()]
    out.write_text("\n".join(L) + "\n", encoding="utf-8")
    print(f"wrote {out} ({len(' '.join(L)) // 4} tokens approx)")


if __name__ == "__main__":
    main()
