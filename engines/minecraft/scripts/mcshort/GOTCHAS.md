## Gotchas (hand-kept in scripts/mcshort/GOTCHAS.md; catalog.py appends it; keep it under 30 lines)
Each line cost a redo in a real short. Add a line when a keyer or builder loses time on something; delete one when the code fixes it.
- Figure ids: use hyphens (`kid-1`), never spaces or dots.
- Valid eases only: linear, inOut, cubicOut, expoOut, backOut, expoIn. Anything else fails the gate.
- Kid size goes in `sizes` (or autokey cast `h` / `baby`), not `scale`; the gate measures babies as 1.8 m tall unless `baby` is set.
- A camera left as `_todo` in autokey.json is a placeholder: the shot is not keyed until you replace it.
- One layer of snow raises the ground: feet stand at y + 0.125 there (`mcq ground` gives the real top).
- A `hold` act with `item` hides the held prop for its length; held props are right hand only.
- A POV (first-person) item needs its texture in PLAYER_ITEM_TEX or it renders as a blank hand.
- Cutaway shots (underground, inside walls) need per-shot `atmo {"under":0,"density":0.012}` or the fog washes them out.
- Read FX.md by heading (`grep -n '^#'`, then `sed -n`); never the whole file.
- 2K final renders lose the WebGL context at a set switch: render in chunks that start at shot boundaries
  (`render_final.mjs` does it; never one 2K pass).
- Do not render key stills while captions.py runs: both together run out of memory.
- Acts that hide the face: `fists`, `hold` of an upright long item (sword), `drink` (arm over the mouth). On a line
  where the face must read, use `pose` / `potion` (a shake at the hip) or turn the figure (proof run _sbtest).
- Bolt `flash: 0` drops only the white frames; the flicker light (`glow`, default 6 f) still lifts the scene: add
  `glow: 0` for a dark strike, `flash` 0.3-0.45 for a soft one. Bolt fields: f, to, from, seed, flash, glow, shake.
- Wave `style: "fizz"` leaves the new block glowing orange (lava cooling): for a colour change (copper ageing, paint)
  use "cut" or "pop".
- Camera keys are smoothed between keys: a long move with few keys drifts off its path and misses a mid key. Key
  every 4-6 f where the camera must thread a gap or land on a key exactly.
- FX fields (booms, bolts, waves, chickHud, reach ...): `mcq keys <field>` lists every sub-field with its doc (fixed
  2026-12-02; before, .tsx specs showed none). Frame offsets: `"@hole-4"` = 4 f before "hole".
- Extras that a pull back passes behind walls: tag `occluded:<id>@a-b` (no BLOCKED WARN). The gate already skips
  figures mostly off frame, far specks and extras > 20 m behind blocks; what WARNs is left is worth a look.
