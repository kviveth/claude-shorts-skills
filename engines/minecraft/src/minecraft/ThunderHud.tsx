// mc-thunder R11: the crafting grid icon (`craftGrid`): the game's 3x3 crafting-table grid as pixel UI, a screen
// overlay (no world, no words). Slots fill one by one on their frames with item icons (a sprite item flat, a block
// item as the game's GUI shows it: block.json gui rotation 30 / 225, side-lit), the result slot fills last, a white
// flash on `flash`. Textures from the shared fx folder (public/mc-preview/_fx, scripts/mc_fx_textures.py).
import React from "react";
import { AbsoluteFill, Img, staticFile } from "remotion";

export type CraftFill = { slot: number | "out"; item: string; f: number; out?: number };
export type CraftGridSpec = {
  /** shot-local frames: fades in over 5 f from f0, out over 6 f before f1 */
  f0: number; f1?: number;
  /** the grid's centre on the screen in % (default [46, 30]) and one GUI pixel in screen px (default 7) */
  at?: [number, number]; px?: number;
  /** slot 0..8 (row-major, 0 = top left) or "out" (the result); `item` = a texture key (item/copper_ingot,
   *  block/lightning_rod, block/cobblestone); pops in on f (overshoot), gone from `out` */
  fills: CraftFill[];
  /** the craft: a white flash over the arrow and the result slot */
  flash?: number;
};
export type ThunderHudDir = { craftGrid?: CraftGridSpec };

const url = (key: string) => staticFile(`mc-preview/_fx/${key.replace(/\//g, "__")}.png`);
const sm = (x: number) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };
const over = (x: number, k = 2) => { const t = Math.max(0, Math.min(1, x)) - 1; return 1 + (k + 1) * t * t * t + k * t * t; };

// ---- block items in the GUI: the model's boxes, rotated (x 30, y 225), orthographic, side-lit like the game
type Uv = [number, number, number, number];
type Box = { from: number[]; to: number[]; uv: Partial<Record<"up" | "north" | "south" | "east" | "west", Uv>> };
const FULL: Uv = [0, 0, 16, 16];
const BLOCKS: Record<string, { boxes: Box[]; s: number }> = {
  "block/cobblestone": { s: 0.625, boxes: [{ from: [0, 0, 0], to: [16, 16, 16], uv: { up: FULL, north: FULL, south: FULL, east: FULL, west: FULL } }] },
  "block/lightning_rod": { s: 0.9, boxes: [
    { from: [7, 0, 7], to: [9, 12, 9], uv: { north: [0, 4, 2, 16], south: [0, 4, 2, 16], east: [0, 4, 2, 16], west: [0, 4, 2, 16] } },
    { from: [6, 12, 6], to: [10, 16, 10], uv: { up: [4, 4, 0, 0], north: [0, 0, 4, 4], south: [0, 0, 4, 4], east: [0, 0, 4, 4], west: [0, 0, 4, 4] } }] },
};
const A = (30 * Math.PI) / 180, B = (225 * Math.PI) / 180;
const proj = (p: number[], s: number): [number, number, number] => {
  const x = p[0] - 8, y = p[1] - 8, z = p[2] - 8;
  const x1 = x * Math.cos(B) + z * Math.sin(B), z1 = -x * Math.sin(B) + z * Math.cos(B);
  const y2 = y * Math.cos(A) - z1 * Math.sin(A), z2 = y * Math.sin(A) + z1 * Math.cos(A);
  return [8 + x1 * s, 8 - y2 * s, z2];
};
/** a face's corners: top-left, top-right, bottom-left of its texture (as Minecraft maps a face's uv) */
const corners = (b: Box, face: string): number[][] => {
  const [x0, y0, z0] = b.from, [x1, y1, z1] = b.to;
  switch (face) {
    case "up": return [[x0, y1, z0], [x1, y1, z0], [x0, y1, z1]];
    case "north": return [[x1, y1, z0], [x0, y1, z0], [x1, y0, z0]];
    case "south": return [[x0, y1, z1], [x1, y1, z1], [x0, y0, z1]];
    case "east": return [[x1, y1, z1], [x1, y1, z0], [x1, y0, z1]];
    default: return [[x0, y1, z0], [x0, y1, z1], [x0, y0, z0]];
  }
};
const SHADE: Record<string, number> = { up: 1, north: 0.8, south: 0.8, east: 0.6, west: 0.6 };

const BlockIcon: React.FC<{ item: string }> = ({ item }) => {
  const m = BLOCKS[item];
  const faces: { key: string; t: number[]; z: number; uv: Uv; shade: number; pts: string }[] = [];
  m.boxes.forEach((b, bi) => {
    for (const [face, uv] of Object.entries(b.uv) as [string, Uv][]) {
      const [p0, p1, p3] = corners(b, face).map((p) => proj(p, m.s));
      const ex = [p1[0] - p0[0], p1[1] - p0[1]], ey = [p3[0] - p0[0], p3[1] - p0[1]];
      if (ex[0] * ey[1] - ex[1] * ey[0] <= 1e-6) continue;   // back face (screen winding)
      const p2 = [p0[0] + ex[0] + ey[0], p0[1] + ex[1] + ey[1]];
      faces.push({ key: `${bi}${face}`, t: [ex[0], ex[1], ey[0], ey[1], p0[0], p0[1]], z: (p0[2] + p1[2] + p3[2]) / 3 + bi * 100, uv, shade: SHADE[face],
        pts: `${p0[0]},${p0[1]} ${p1[0]},${p1[1]} ${p2[0]},${p2[1]} ${p3[0]},${p3[1]}` });
    }
  });
  faces.sort((a, b) => a.z - b.z);
  return (
    <svg viewBox="0 0 16 16" width="100%" height="100%" style={{ overflow: "visible" }}>
      {faces.map((fc) => {
        const [u0, v0, u1, v1] = fc.uv, uw = u1 - u0, vh = v1 - v0;
        return (
          <g key={fc.key}>
            <g transform={`matrix(${fc.t.join(" ")})`}>
              <svg x={0} y={0} width={1} height={1} viewBox={`${Math.min(u0, u1)} ${Math.min(v0, v1)} ${Math.abs(uw)} ${Math.abs(vh)}`} preserveAspectRatio="none" style={{ overflow: "hidden" }}>
                <g transform={`${uw < 0 ? `translate(${u0 + u1} 0) scale(-1 1)` : ""} ${vh < 0 ? `translate(0 ${v0 + v1}) scale(1 -1)` : ""}`}>
                  <image href={url(item)} width={16} height={16} style={{ imageRendering: "pixelated" }} />
                </g>
              </svg>
            </g>
            {fc.shade < 1 && <polygon points={fc.pts} fill="#000" opacity={1 - fc.shade} />}
          </g>
        );
      })}
    </svg>
  );
};
const ItemIcon: React.FC<{ item: string }> = ({ item }) =>
  BLOCKS[item] ? <BlockIcon item={item} /> : <Img src={url(item)} style={{ width: "100%", height: "100%", imageRendering: "pixelated" }} />;

// ---- the grid (GUI pixels: slot pitch 18, result slot 26, arrow 22 x 15)
const Slot: React.FC<{ x: number; y: number; s: number; big?: boolean }> = ({ x, y, s, big }) => {
  const n = big ? 26 : 18;
  return (
    <g>
      <rect x={x * s} y={y * s} width={n * s} height={n * s} fill="#373737" />
      <rect x={(x + 1) * s} y={(y + 1) * s} width={(n - 1) * s} height={(n - 1) * s} fill="#ffffff" />
      <rect x={(x + 1) * s} y={(y + 1) * s} width={(n - 2) * s} height={(n - 2) * s} fill="#8b8b8b" />
    </g>
  );
};
const ARROW = ["..............#.......", "..............##......", "..............###.....", "#################.....", "##################....",
  "###################...", "####################..", "###################...", "##################....", "#################.....",
  "..............###.....", "..............##......", "..............#......."];

export const ThunderHud: React.FC<{ d: ThunderHudDir; f: number }> = ({ d, f }) => {
  const g = d.craftGrid;
  if (!g || f < g.f0 - 1 || (g.f1 !== undefined && f >= g.f1)) return null;
  const s = g.px ?? 7, [cx, cy] = g.at ?? [46, 30];
  const W = 120, H = 68, GX = 7, GY = 7, RX = 90, RY = 21, AX = 62, AY = 27;
  const op = sm((f - g.f0 + 1) / 5) * (g.f1 !== undefined ? 1 - sm((f - (g.f1 - 6)) / 6) : 1);
  const pop = sm((f - g.f0 + 1) / 5), scale = 0.85 + 0.15 * over((f - g.f0 + 1) / 6, 1.6);
  const fl = g.flash !== undefined ? Math.max(0, 1 - Math.abs(f - g.flash - 1) / 4) * (f >= g.flash - 2 ? 1 : 0) : 0;
  const slotXY = (slot: number | "out"): [number, number, number] => slot === "out" ? [RX + 5, RY + 5, 16] : [GX + (slot % 3) * 18 + 1, GY + Math.floor(slot / 3) * 18 + 1, 16];
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      {/* preload every icon texture (Remotion waits for <Img>) */}
      <div style={{ position: "absolute", width: 1, height: 1, opacity: 0, overflow: "hidden" }}>{[...new Set(g.fills.map((x) => x.item))].map((k) => <Img key={k} src={url(k)} />)}</div>
      <div style={{ position: "absolute", left: `${cx}%`, top: `${cy}%`, width: W * s, height: H * s, opacity: op * pop,
        transform: `translate(-50%, -50%) scale(${scale})`, filter: "drop-shadow(0 6px 10px rgba(0,0,0,0.45))" }}>
        <svg width={W * s} height={H * s} shapeRendering="crispEdges" style={{ position: "absolute", left: 0, top: 0 }}>
          {/* the panel: black outline (cut corners), white top-left bevel, grey bottom-right */}
          <rect x={s} y={0} width={(W - 2) * s} height={H * s} fill="#000" /><rect x={0} y={s} width={W * s} height={(H - 2) * s} fill="#000" />
          <rect x={s} y={s} width={(W - 2) * s} height={(H - 2) * s} fill="#555555" />
          <rect x={s} y={s} width={(W - 3) * s} height={(H - 3) * s} fill="#ffffff" />
          <rect x={2 * s} y={2 * s} width={(W - 4) * s} height={(H - 4) * s} fill="#c6c6c6" />
          {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => <Slot key={i} x={GX + (i % 3) * 18} y={GY + Math.floor(i / 3) * 18} s={s} />)}
          {ARROW.map((row, ry) => [...row].map((c, rx) => c === "#" ? <rect key={`${rx}-${ry}`} x={(AX + rx) * s} y={(AY + ry) * s} width={s} height={s} fill="#8b8b8b" /> : null))}
          <Slot x={RX} y={RY} s={s} big />
        </svg>
        {g.fills.map((x, i) => {
          if (f < x.f - 1 || (x.out !== undefined && f >= x.out + 3)) return null;
          const k = over((f - x.f + 1) / 5, 2.4) * (x.out !== undefined ? 1 - sm((f - x.out) / 3) : 1);
          const [sx, sy, n] = slotXY(x.slot);
          return (
            <div key={i} style={{ position: "absolute", left: sx * s, top: sy * s, width: n * s, height: n * s, transform: `scale(${Math.max(0, k)})` }}>
              <ItemIcon item={x.item} />
            </div>
          );
        })}
        {fl > 0 && <div style={{ position: "absolute", left: (AX - 2) * s, top: (RY - 4) * s, width: (RX - AX + 32) * s, height: 34 * s, background: "radial-gradient(closest-side, rgba(255,255,255,0.95), rgba(255,255,255,0))", opacity: fl }} />}
      </div>
    </AbsoluteFill>
  );
};
