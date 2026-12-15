// mc-chickenfall HUD: the vanilla survival inventory (gui/container/inventory.png, 176 x 166 GUI px) over the picture:
// every slot empty (armour + offhand slots show their vanilla silhouettes), the player doll standing in the black box
// (a CSS 3D box model from the skin, orthographic like the game's, idle arm sway), a slot-highlight sweep (the vanilla
// slot_highlight back/front sprites), open/close pops and the darkened picture behind.
import React from "react";
import { Img } from "remotion";
import { backOut, c01, EASES, H, hudSrc, Sprite, W } from "./common";
import type { InventorySpec } from "./types";

// InventoryMenu slot positions (top-left of the 16 x 16 item area, GUI px)
const HOTBAR = Array.from({ length: 9 }, (_, j) => [8 + j * 18, 142]);
const GRID = [2, 1, 0].flatMap((i) => Array.from({ length: 9 }, (_, j) => [8 + j * 18, 84 + i * 18]));
const SWEEP = [...HOTBAR, ...GRID];
const ARMOR: [string, number, number][] = [["slot_helmet", 8, 8], ["slot_chestplate", 8, 26], ["slot_leggings", 8, 44], ["slot_boots", 8, 62], ["slot_shield", 77, 62]];

// ------------------------------------------------------------------ the doll (skin 64 x 64, classic wide arms)
type Box = { uv: [number, number]; size: [number, number, number]; at: [number, number, number]; over: [number, number]; inf: number; pivot?: [number, number, number]; swing?: number };
/** model px, origin at the feet centre, y up; `at` = the box centre */
const PARTS: Box[] = [
  { uv: [0, 16], over: [0, 32], size: [4, 12, 4], at: [-2, 6, 0], inf: 0.25 },                                   // right leg
  { uv: [16, 48], over: [0, 48], size: [4, 12, 4], at: [2, 6, 0], inf: 0.25 },                                   // left leg
  { uv: [16, 16], over: [16, 32], size: [8, 12, 4], at: [0, 18, 0], inf: 0.25 },                                 // body
  { uv: [40, 16], over: [40, 32], size: [4, 12, 4], at: [-6, 18, 0], inf: 0.25, pivot: [-5, 22, 0], swing: 1 },  // right arm
  { uv: [32, 48], over: [48, 48], size: [4, 12, 4], at: [6, 18, 0], inf: 0.25, pivot: [5, 22, 0], swing: -1 },   // left arm
  { uv: [0, 0], over: [32, 0], size: [8, 8, 8], at: [0, 28, 0], inf: 0.5 },                                      // head
];

/** one face: a crop of the skin, shaded like the game's entity light (top bright, sides darker) */
const Face: React.FC<{ skin: string; u: number; v: number; w: number; h: number; k: number; transform: string; shade: number; flipY?: boolean }> = ({ skin, u, v, w, h, k, transform, shade, flipY }) => (
  <div style={{ position: "absolute", left: -(w * k) / 2, top: -(h * k) / 2, width: w * k, height: h * k, overflow: "hidden", transform, backfaceVisibility: "hidden" }}>
    <Img src={hudSrc(`skin_${skin}`)} style={{ position: "absolute", left: -u * k, top: -v * k, width: 64 * k, height: 64 * k, maxWidth: "none", imageRendering: "pixelated", transform: flipY ? "scaleY(-1)" : undefined, transformOrigin: `${(u + w / 2) * k}px ${(v + h / 2) * k}px` }} />
    {shade > 0 && <div style={{ position: "absolute", inset: 0, background: `rgba(0,0,0,${shade})` }} />}
  </div>
);

/** a textured cuboid centred at the origin of its parent (CSS px; k = px per model px; e = inflation in model px) */
const Cuboid: React.FC<{ skin: string; uv: [number, number]; size: [number, number, number]; k: number; e?: number }> = ({ skin, uv: [u, v], size: [w, h, d], k, e = 0 }) => {
  const sx = (w + 2 * e) / w, sy = (h + 2 * e) / h, sz = (d + 2 * e) / d;
  const W2 = (w * k) / 2, H2 = (h * k) / 2, D2 = (d * k) / 2;
  return (
    <div style={{ position: "absolute", left: 0, top: 0, transformStyle: "preserve-3d", transform: e ? `scale3d(${sx}, ${sy}, ${sz})` : undefined }}>
      <Face skin={skin} u={u + d} v={v + d} w={w} h={h} k={k} transform={`translateZ(${D2}px)`} shade={0.04} />
      <Face skin={skin} u={u + 2 * d + w} v={v + d} w={w} h={h} k={k} transform={`rotateY(180deg) translateZ(${D2}px)`} shade={0.4} />
      <Face skin={skin} u={u} v={v + d} w={d} h={h} k={k} transform={`rotateY(-90deg) translateZ(${W2}px)`} shade={0.3} />
      <Face skin={skin} u={u + d + w} v={v + d} w={d} h={h} k={k} transform={`rotateY(90deg) translateZ(${W2}px)`} shade={0.3} />
      <Face skin={skin} u={u + d} v={v} w={w} h={d} k={k} transform={`rotateX(90deg) translateZ(${H2}px)`} shade={0} />
      <Face skin={skin} u={u + d + w} v={v} w={w} h={d} k={k} transform={`rotateX(-90deg) translateZ(${H2}px)`} shade={0.5} flipY />
    </div>
  );
};

const Doll: React.FC<{ skin: string; k: number; f: number; yaw: number }> = ({ skin, k, f, yaw }) => {
  // the vanilla idle: arms sway on z by cos(age * 0.09) * 0.05 + 0.05 rad and on x by sin(age * 0.067) * 0.05 (age in ticks)
  const age = f / 1.5;
  const zr = (Math.cos(age * 0.09) * 0.05 + 0.05) * (180 / Math.PI), xr = Math.sin(age * 0.067) * 0.05 * (180 / Math.PI);
  return (
    <div style={{ position: "absolute", left: 0, top: 0, transformStyle: "preserve-3d", transform: `rotateX(-12deg) rotateY(${yaw}deg)` }}>
      {PARTS.map((p, i) => {
        const [cx, cy, cz] = p.at;
        let t = `translate3d(${cx * k}px, ${-cy * k}px, ${cz * k}px)`;
        if (p.pivot && p.swing) {
          const [px, py] = p.pivot;
          t = `translate3d(${px * k}px, ${-py * k}px, 0px) rotateZ(${p.swing * zr}deg) rotateX(${p.swing * xr}deg) translate3d(${(cx - px) * k}px, ${-(cy - py) * k}px, ${cz * k}px)`;
        }
        return (
          <div key={i} style={{ position: "absolute", left: 0, top: 0, transformStyle: "preserve-3d", transform: t }}>
            <Cuboid skin={skin} uv={p.uv} size={p.size} k={k} />
            <Cuboid skin={skin} uv={p.over} size={p.size} k={k} e={p.inf} />
          </div>
        );
      })}
    </div>
  );
};

export const Inventory: React.FC<{ s: InventorySpec; f: number }> = ({ s, f }) => {
  if (f < s.open) return null;
  const cl = s.close !== undefined && f > s.close ? c01((f - s.close) / 5) : 0;
  if (cl >= 1) return null;
  const tin = f - s.open;
  const sc = (0.9 + 0.1 * backOut(tin / 6, 2.6)) * (1 - 0.06 * EASES.in(cl));
  const op = c01(tin / 3) * (1 - EASES.in(cl));
  const px = s.px ?? 4.5, gw = 176 * px, gh = 166 * px;
  const cx = ((s.x ?? 44) / 100) * W, cy = ((s.y ?? 40) / 100) * H;
  const skin = s.skin ?? "ruby";
  // the highlight sweep: one slot per step, hotbar first
  let hi = -1;
  if (s.sweep && f >= s.sweep[0] && f < s.sweep[1] + 2) hi = Math.min(SWEEP.length - 1, Math.floor(((f - s.sweep[0]) / Math.max(1, s.sweep[1] - s.sweep[0])) * SWEEP.length));
  const k = (30 / 16) * px;                  // model px -> GUI: the game draws the doll at scale 30 (1.875 GUI px / model px)
  return (
    <>
      <div style={{ position: "absolute", inset: 0, background: `rgba(16,16,16,${(s.shade ?? 0.45) * op})` }} />
      <div style={{ position: "absolute", left: cx - gw / 2, top: cy - gh / 2, width: gw, height: gh, opacity: op, transform: `scale(${sc})`, transformOrigin: "50% 50%", filter: "drop-shadow(0 10px 0 rgba(0,0,0,0.3))" }}>
        <div style={{ position: "absolute", left: 0, top: 0, width: gw, height: gh, overflow: "hidden" }}>
          <Img src={hudSrc("inventory")} style={{ position: "absolute", left: 0, top: 0, width: 256 * px, height: 256 * px, maxWidth: "none", imageRendering: "pixelated" }} />
        </div>
        {ARMOR.map(([n, x, y]) => <Sprite key={n} name={n} w={16} h={16} px={px} style={{ position: "absolute", left: x * px, top: y * px }} />)}
        {/* the doll in the black box (26, 8)-(75, 78), feet at y 75 */}
        <div style={{ position: "absolute", left: 26 * px, top: 8 * px, width: 49 * px, height: 70 * px, overflow: "hidden" }}>
          <div style={{ position: "absolute", left: 24.5 * px, top: 66 * px, transformStyle: "preserve-3d" }}>
            <Doll skin={skin} k={k} f={f} yaw={s.yaw ?? 24} />
          </div>
        </div>
        {hi >= 0 && (() => {
          const [x, y] = SWEEP[hi];
          return (
            <>
              <Sprite name="slot_highlight_back" w={24} h={24} px={px} style={{ position: "absolute", left: (x - 4) * px, top: (y - 4) * px }} />
              <Sprite name="slot_highlight_front" w={24} h={24} px={px} style={{ position: "absolute", left: (x - 4) * px, top: (y - 4) * px }} />
            </>
          );
        })()}
      </div>
    </>
  );
};
