// The game font (name tags, HUD text, the raid bar title). Its pixels are Mojang's, so they are not in this repo:
// tools/mc_extract.py reads textures/font/ascii.png from YOUR jar into mc-assets/font/ascii.json,
// scripts/mc_fx_textures.py stages it as public/mc-preview/_fx/font_ascii.json, and McShort / McPreview load it
// (useMcFont) before their first frame. Without the file, text draws as blank cells and a console warning says why.
import { useEffect, useState } from "react";
import { continueRender, delayRender, staticFile } from "remotion";

export const MC_FONT_URL = "mc-preview/_fx/font_ascii.json";

/** ascii 32..126: "width:rows" (8 rows top to bottom, one hex byte each, bit x = column x); null = not loaded yet */
let GLYPHS: string[] | null = null;
let pending: Promise<void> | null = null;

export const mcFontLoaded = () => GLYPHS !== null;

export const loadMcFont = (): Promise<void> => {
  if (GLYPHS) return Promise.resolve();
  pending ??= fetch(staticFile(MC_FONT_URL))
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
    .then((j: { glyphs?: string[] }) => {
      if (!Array.isArray(j.glyphs) || j.glyphs.length !== 95) throw new Error("not 95 glyphs");
      GLYPHS = j.glyphs;
    })
    .catch((e) => {
      GLYPHS = [];
      console.warn(`Minecraft font not staged (${MC_FONT_URL}: ${e}). Run tools/mc_extract.py, then scripts/mc_fx_textures.py.`);
    });
  return pending;
};

/** true once the font is loaded (or known missing); holds the render (delayRender) until then */
export const useMcFont = (): boolean => {
  const [ready, setReady] = useState(mcFontLoaded());
  useEffect(() => {
    if (ready) return;
    const handle = delayRender("Minecraft font");
    let live = true;
    loadMcFont().then(() => {
      if (live) setReady(true);
      continueRender(handle);
    });
    return () => { live = false; };
  }, [ready]);
  return ready;
};

export type McGlyph = { w: number; rows: number[] };
const BLANK_ROWS = [0, 0, 0, 0, 0, 0, 0, 0];
const parsed = new Map<number, McGlyph>();

/** one character's pixels (unknown characters draw as "?"; a space is 3 px wide, so it advances 4) */
export const mcGlyph = (ch: string): McGlyph => {
  const c = ch.charCodeAt(0);
  const i = c >= 32 && c <= 126 ? c - 32 : 31;
  const raw = GLYPHS?.[i];
  if (!raw) return { w: i === 0 ? 3 : 5, rows: BLANK_ROWS };
  const hit = parsed.get(i);
  if (hit) return hit;
  const [w, hex] = raw.split(":");
  const g = { w: Number(w), rows: Array.from({ length: 8 }, (_, r) => parseInt(hex.slice(r * 2, r * 2 + 2), 16)) };
  parsed.set(i, g);
  return g;
};
