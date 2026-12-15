// mc-chickenfall HUD (fx-hud): shared bits. The picture is 1080x1920 (the 2K render scales it by 4/3, so the default
// sizes below are chosen to land on whole screen pixels there: 4.5 -> 6, 3 -> 4, 6 -> 8). Sprites are the vanilla GUI
// PNGs staged flat in public/mc-preview/mc-chickenfall/hud/ by anim/build_hudtest.py, drawn with <Img> (Remotion waits
// for them) and pixelated scaling; text is the vanilla font (mcFont.ts, from your own game's textures/font/ascii.png) as crisp SVG.
import React from "react";
import { Img, staticFile } from "remotion";
import { project, type Pose } from "../RaidFx";
import { mcFontLoaded, mcGlyph as glyph } from "../mcFont";

export type V3 = [number, number, number];
export type Keys = [number, number][];
export type ActorAt = (id: string, f: number) => V3 | null;

export const W = 1080, H = 1920;
export const HUD_DIR = "mc-preview/mc-chickenfall/hud";
/** the Shorts safe zone (% of the picture) */
export const SAFE = { x0: 4, x1: 84, y0: 8, y1: 75 };

export const c01 = (v: number) => Math.max(0, Math.min(1, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const backOut = (t: number, s = 2.2) => { const u = c01(t) - 1; return 1 + (s + 1) * u * u * u + s * u * u; };
export const EASES = {
  linear: (t: number) => t,
  inOut: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  out: (t: number) => 1 - Math.pow(1 - t, 3),
  in: (t: number) => t * t * t,
};
export type EaseName = keyof typeof EASES;
/** [frame, value] keys, eased per segment (holds outside the keys) */
export const keysAt = (keys: Keys | undefined, f: number, fallback = 0, ease: EaseName = "linear") => {
  if (!keys?.length) return fallback;
  if (f <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) if (f < keys[i][0]) {
    const [f0, v0] = keys[i - 1], [f1, v1] = keys[i];
    return v0 + (v1 - v0) * EASES[ease]((f - f0) / (f1 - f0));
  }
  return keys[keys.length - 1][1];
};
/** a deterministic 0..1 noise per integer */
export const rnd = (i: number, k = 0) => { const x = Math.sin((i + 1) * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
/** 0 -> 1 -> 0 bump between a and b */
export const bump = (f: number, a: number, b: number) => (f <= a || f >= b ? 0 : Math.sin(((f - a) / (b - a)) * Math.PI));

/** pop in at `a` (backOut over `len`), pop out from `b` (over `len`): scale 0..1 (0 = hidden) */
export const popScale = (f: number, a: number | undefined, b: number | undefined, len = 6) => {
  if (a !== undefined && f < a) return 0;
  const pin = a !== undefined ? backOut((f - a) / len) : 1;
  const pout = b !== undefined && f > b ? 1 - EASES.in(c01((f - b) / len)) : 1;
  return Math.max(0, pin * pout);
};

// ------------------------------------------------------------------ sprites
export const hudSrc = (name: string) => staticFile(`${HUD_DIR}/${name}.png`);
const PIX: React.CSSProperties = { imageRendering: "pixelated", display: "block" };

/** a whole sprite, `px` screen pixels per sprite pixel */
export const Sprite: React.FC<{ name: string; w: number; h: number; px: number; style?: React.CSSProperties }> = ({ name, w, h, px, style }) => (
  <Img src={hudSrc(name)} style={{ ...PIX, width: w * px, height: h * px, ...style }} />
);
/** a crop (u, v, w, h) of a texture of size texW x texH */
export const Crop: React.FC<{ name: string; texW: number; texH: number; u: number; v: number; w: number; h: number; px: number; style?: React.CSSProperties }> = ({ name, texW, texH, u, v, w, h, px, style }) => (
  <div style={{ position: "relative", overflow: "hidden", width: w * px, height: h * px, ...style }}>
    <Img src={hudSrc(name)} style={{ ...PIX, position: "absolute", left: -u * px, top: -v * px, width: texW * px, height: texH * px, maxWidth: "none" }} />
  </div>
);

// ------------------------------------------------------------------ the vanilla font
/** the vanilla chat colours (ChatFormatting) and their text shadows (colour / 4) */
export const MC_COLORS: Record<string, [string, string]> = {
  white: ["#FFFFFF", "#3F3F3F"], red: ["#FF5555", "#3F1515"], gold: ["#FFAA00", "#3F2A00"], yellow: ["#FFFF55", "#3F3F15"],
  green: ["#55FF55", "#153F15"], aqua: ["#55FFFF", "#153F3F"], gray: ["#AAAAAA", "#2A2A2A"], darkRed: ["#AA0000", "#2A0000"],
};
export type McColor = keyof typeof MC_COLORS;

/** the advance of a string in font pixels (each glyph: width + 1) */
export const textWidth = (text: string) => [...text].reduce((s, ch) => s + glyph(ch).w + 1, 0);
const pathCache = new Map<string, string>();
const textPath = (text: string) => {
  const hit = pathCache.get(text);
  if (hit !== undefined) return hit;
  let d = "", x = 0;
  for (const ch of text) {
    const g = glyph(ch);
    g.rows.forEach((row, y) => { for (let b = 0; b < 8; b++) if (row & (1 << b)) d += `M${x + b} ${y}h1v1h-1z`; });
    x += g.w + 1;
  }
  if (mcFontLoaded()) pathCache.set(text, d);
  return d;
};
/** text in the vanilla font with the game's 1 px drop shadow; box = advance x 9 font px (8 rows + the shadow) */
export const McText: React.FC<{ text: string; px: number; color?: string; shadow?: string | null; style?: React.CSSProperties }> = ({ text, px, color = "white", shadow, style }) => {
  const [fg, sh] = MC_COLORS[color] ?? [color, "#3F3F3F"];
  const w = Math.max(1, textWidth(text)), d = textPath(text);
  const shCol = shadow === null ? null : shadow ?? sh;
  return (
    <svg width={w * px} height={9 * px} viewBox={`0 0 ${w} 9`} shapeRendering="crispEdges" style={{ display: "block", overflow: "visible", ...style }}>
      {shCol && <path d={d} fill={shCol} transform="translate(1 1)" />}
      <path d={d} fill={fg} />
    </svg>
  );
};

// ------------------------------------------------------------------ placement
/** where a piece sits: a screen point (% of the picture), an actor's feet + `up` blocks, or a world point + `up` */
export type Anchor = { x?: number; y?: number; actor?: string; at?: V3; up?: number;
  /** mc-villager: a moving world point, [frame, [x, y, z]] keys (linear between; wins over `at`) */
  atKeys?: [number, V3][];
  /** mc-villager: picture-pixel offset [dx, dy] (1080 x 1920 frame) added to a projected anchor */
  offPx?: [number, number] };
const atKeysAt = (k: [number, V3][], f: number): V3 => {
  if (f <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) if (f < k[i][0]) {
    const [f0, a] = k[i - 1], [f1, b] = k[i], t = (f - f0) / (f1 - f0);
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }
  return k[k.length - 1][1];
};
/** the anchor in picture pixels (null: behind the lens / actor missing) */
export const anchorPx = (a: Anchor, f: number, pose: Pose, actorAt: ActorAt, dx = 50, dy = 50): { x: number; y: number } | null => {
  let p: V3 | null = null;
  if (a.actor) p = actorAt(a.actor, f);
  else if (a.atKeys?.length) p = atKeysAt(a.atKeys, f);
  else if (a.at) p = a.at;
  if (p) {
    const pr = project(pose, [p[0], p[1] + (a.up ?? (a.actor ? 2.2 : 0)), p[2]]);
    if (pr.depth < 0.2) return null;
    return { x: pr.x + (a.offPx?.[0] ?? 0), y: pr.y + (a.offPx?.[1] ?? 0) };
  }
  return { x: ((a.x ?? dx) / 100) * W, y: ((a.y ?? dy) / 100) * H };
};
/** keep a box of size w x h centred at (x, y) inside the safe zone */
export const clampSafe = (x: number, y: number, w: number, h: number) => ({
  x: Math.max((SAFE.x0 / 100) * W + w / 2, Math.min((SAFE.x1 / 100) * W - w / 2, x)),
  y: Math.max((SAFE.y0 / 100) * H + h / 2, Math.min((SAFE.y1 / 100) * H - h / 2, y)),
});
