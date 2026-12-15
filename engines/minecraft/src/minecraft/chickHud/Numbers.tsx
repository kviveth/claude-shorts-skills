// mc-chickenfall HUD: the fall timer (+ its chicken split copy), the rolling counters (Y, damage), stamped labels and
// item icons (the ghost water bucket + red X). Vanilla font + vanilla item sprites; a pure function of the frame.
import React from "react";
import { Img, staticFile } from "remotion";
import type { Pose } from "../RaidFx";
import { anchorPx, backOut, bump, c01, clampSafe, EASES, H, keysAt, McText, MC_COLORS, popScale, rnd, Sprite, textWidth, W, type ActorAt, type Keys } from "./common";
import type { CounterSpec, ItemIconSpec, LabelSpec, SplitTimerSpec, TimerSpec } from "./types";

// ------------------------------------------------------------------ small pixel icons (SVG, vanilla-shaped)
const pixPath = (cells: [number, number][]) => cells.map(([x, y]) => `M${x} ${y}h1v1h-1z`).join("");
/** the inventory's crafting arrow (inventory.png 135,29 16x13), as a white icon */
const ARROW = pixPath([
  ...Array.from({ length: 15 }, (_, x) => [[x, 5], [x, 6], [x, 7]] as [number, number][]).flat(),
  ...Array.from({ length: 13 }, (_, r) => Array.from({ length: 7 - Math.abs(r - 6) }, (_, k) => [9 + k, r] as [number, number])).flat(),
]);
/** a chunky red X (16 x 16) */
const XCELLS: [number, number][] = [];
for (let i = 1; i <= 14; i++) for (let k = -1; k <= 1; k++) {
  const a = i + k;
  if (a >= 1 && a <= 14) { XCELLS.push([i, a]); XCELLS.push([15 - i, a]); }
}
const XPATH = pixPath(XCELLS);

const PixIcon: React.FC<{ d: string; w: number; h: number; px: number; fill: string; shadow: string }> = ({ d, w, h, px, fill, shadow }) => (
  <svg width={w * px} height={h * px} viewBox={`0 0 ${w} ${h}`} shapeRendering="crispEdges" style={{ display: "block", overflow: "visible" }}>
    <path d={d} fill={shadow} transform="translate(1 1)" />
    <path d={d} fill={fill} />
  </svg>
);

/** an icon by name, `h` screen px tall */
const Icon: React.FC<{ kind: NonNullable<LabelSpec["icon"]>; h: number }> = ({ kind, h }) => {
  if (kind === "arrow") return <PixIcon d={ARROW} w={16} h={13} px={h / 13} fill="#FFFFFF" shadow="#3F3F3F" />;
  if (kind === "heart") return <Sprite name="hardcore_full" w={9} h={9} px={h / 9} />;
  const name = kind === "clock" ? "clock_00" : kind === "bucket" ? "water_bucket" : "chicken_spawn_egg";
  return <Sprite name={name} w={16} h={16} px={h / 16} />;
};

// mc-villager: an fx-store sprite (public/mc-preview/_fx, key "item/iron_ingot") with an optional enchant glint
const fxUrl = (key: string) => staticFile(`mc-preview/_fx/${key.replace(/\//g, "__")}.png`);
const FxSprite: React.FC<{ item: string; size: number; f: number; glint?: boolean; style?: React.CSSProperties }> = ({ item, size, f, glint, style }) => (
  <div style={{ position: "relative", width: size, height: size, flex: "none", ...style }}>
    <Img src={fxUrl(item)} style={{ width: "100%", height: "100%", imageRendering: "pixelated", display: "block" }} />
    {glint && <div style={{ position: "absolute", inset: 0, WebkitMaskImage: `url(${fxUrl(item)})`, WebkitMaskSize: "100% 100%", maskImage: `url(${fxUrl(item)})`, maskSize: "100% 100%",
      background: `linear-gradient(115deg, rgba(160,80,255,0) ${(f * 4) % 160 - 60}%, rgba(190,120,255,0.8) ${(f * 4) % 160 - 40}%, rgba(160,80,255,0) ${(f * 4) % 160 - 20}%)`, mixBlendMode: "screen" }} />}
  </div>
);
/** the number of thousands commas a counter shows */
const commaCount = (v: number) => Math.floor((Math.max(1, String(Math.floor(Math.max(0, v) + 1e-6)).length) - 1) / 3);

// ------------------------------------------------------------------ odometer digits
/** a rolling number in the vanilla font: every digit column rolls to the next as the value passes (fractional values
 *  roll smoothly; the ones column spins while the value races) */
const Odometer: React.FC<{ v: number; px: number; color: string; commas?: boolean }> = ({ v, px, color, commas }) => {
  const a = Math.max(0, v), ip = Math.floor(a + 1e-6), n = Math.max(1, String(ip).length);
  // a real odometer: the ones roll with the fraction, each higher column rolls only while every column below shows 9
  const digs = String(ip).split("").reverse().map(Number);
  const ts: number[] = [];
  for (let p = 0; p < n; p++) ts.push(p === 0 ? c01(a - ip) : digs[p - 1] === 9 ? ts[p - 1] : 0);
  const cols: React.ReactNode[] = [];
  for (let p = n - 1; p >= 0; p--) {
    const d = digs[p], t = ts[p] < 1e-4 ? 0 : ts[p];
    cols.push(
      <div key={p} style={{ position: "relative", width: 6 * px, height: 9 * px, overflow: "hidden" }}>
        <McText text={String(d)} px={px} color={color} style={{ position: "absolute", left: 0, top: -t * 10 * px }} />
        {t > 0.001 && <McText text={String((d + 1) % 10)} px={px} color={color} style={{ position: "absolute", left: 0, top: (1 - t) * 10 * px }} />}
      </div>,
    );
    if (commas && p > 0 && p % 3 === 0) cols.push(<McText key={`c${p}`} text="," px={px} color={color} />);
  }
  return <div style={{ display: "flex" }}>{cols}</div>;
};

/** a key-frame "landing" accent: 0..1 for 10 f after every key whose value differs from the previous one */
const landing = (keys: Keys, f: number) => {
  let g = 0;
  for (let i = 1; i < keys.length; i++) if (keys[i][1] !== keys[i - 1][1]) g = Math.max(g, bump(f, keys[i][0] - 1, keys[i][0] + 10));
  return g;
};

// ------------------------------------------------------------------ the Y counter / damage numbers
export const Counter: React.FC<{ s: CounterSpec; f: number; pose: Pose; actorAt: ActorAt; size: number; color: string; cy: number; shrinkUp?: boolean }> = ({ s, f, pose, actorAt, size, color, cy, shrinkUp }) => {
  const sc = popScale(f, s.in, s.out, 7);
  if (sc <= 0.01) return null;
  const p = anchorPx(s, f, pose, actorAt, 50, cy);
  if (!p) return null;
  const v = keysAt(s.keys, f, 0, s.ease ?? "linear");
  const px = s.size ?? size, col = s.color ?? color;
  const land = landing(s.keys, f);
  const nDig = Math.max(1, String(Math.floor(Math.max(0, v) + 1e-6)).length);
  const w = (nDig * 6 + (s.commas ? commaCount(v) * textWidth(",") : 0) + (s.prefix ? textWidth(s.prefix) : 0) + (s.suffix ? textWidth(s.suffix) : 0)) * px, h = 9 * px;
  const c = clampSafe(p.x, p.y, w * 1.15, h * 1.15);
  const out = s.out !== undefined && f > s.out ? EASES.in(c01((f - s.out) / 7)) : 0;
  const k = sc * (1 + 0.16 * land);
  return (
    <div style={{ position: "absolute", left: c.x - w / 2, top: c.y - h / 2 - (shrinkUp ? 60 * out : 0), width: w, height: h, transform: `scale(${k})`, transformOrigin: "50% 50%", filter: land > 0.02 ? `brightness(${1 + 0.7 * land})` : undefined, display: "flex" }}>
      {s.prefix && <McText text={s.prefix} px={px} color={col} />}
      <Odometer v={v} px={px} color={col} commas={s.commas} />
      {s.suffix && <McText text={s.suffix} px={px} color={col} />}
    </div>
  );
};

// ------------------------------------------------------------------ labels
export const Label: React.FC<{ s: LabelSpec; f: number; pose: Pose; actorAt: ActorAt }> = ({ s, f, pose, actorAt }) => {
  const t = f - s.f;
  if (t < 0) return null;
  const outK = s.out !== undefined && f > s.out ? 1 - EASES.in(c01((f - s.out) / 6)) : 1;
  if (outK <= 0.01) return null;
  const p = anchorPx(s, f, pose, actorAt, 50, 50);
  if (!p) return null;
  const hasIcon = !!(s.icon || s.item);
  const px = s.size ?? 8, h = 9 * px, iconH = (s.item ? 9 : 8) * px, gap = hasIcon ? 2 * px : 0;
  const w = textWidth(s.text) * px + (hasIcon ? (s.item ? iconH : iconH * 1.25) + gap : 0);
  const c = clampSafe(p.x, p.y, w * 1.1, h * 1.2);
  let sc: number, dx = 0, dy = 0, op = 1;
  if (s.style === "stamp") {
    const u = c01(t / 5);
    sc = 1.8 - 0.8 * EASES.in(u); op = c01(t / 2 + 0.3);
    if (t >= 5) { const a = Math.exp(-(t - 5) / 3); dx = Math.round((rnd(Math.floor(f), 3) - 0.5) * 14 * a); dy = Math.round((rnd(Math.floor(f), 4) - 0.5) * 10 * a); sc = 1 + 0.05 * a; }
  } else sc = backOut(t / 6);
  const bob = Math.sin((f + s.f * 1.7) / 9) * 3;
  return (
    <div style={{ position: "absolute", left: c.x - w / 2 + dx, top: c.y - h / 2 + dy + bob, width: w, height: h, display: "flex", alignItems: "center", gap, opacity: op * outK, transform: `scale(${sc * (0.9 + 0.1 * outK)})`, transformOrigin: "50% 50%" }}>
      {s.item ? <FxSprite item={s.item} size={iconH} f={f} glint={s.glint} style={{ filter: "drop-shadow(3px 3px 0 rgba(0,0,0,0.45))" }} />
        : s.icon && <Icon kind={s.icon} h={iconH} />}
      <McText text={s.text} px={px} color={s.color ?? "white"} />
      {s.cross !== undefined && f >= s.cross && (() => {
        // mc-joaquin: a red strike (black under-stroke) drawn left to right in 5 f, slightly tilted
        const u = EASES.out(c01((f - s.cross) / 5)), th = Math.max(4, px * 1.4);
        return <div style={{ position: "absolute", left: -px, top: h / 2 - th / 2, width: (w + 2 * px) * u, height: th, background: s.crossColor ?? "#FF5555",
          boxShadow: `${px * 0.6}px ${px * 0.6}px 0 rgba(0,0,0,0.85)`, transform: "rotate(-12deg)", transformOrigin: "0% 50%" }} />;
      })()}
    </div>
  );
};

// ------------------------------------------------------------------ the fall timer
const TIMER_POS: [number, number] = [62, 9.2];
const secs1 = (v: number) => (Math.ceil(Math.max(0, v) * 10 - 1e-6) / 10).toFixed(1);
const mss = (v: number) => { const s = Math.floor(Math.max(0, v) + 1e-6); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
/** a vanilla clock dial frame that steps while the value changes (stands still while frozen) */
const dial = (v: number) => ((Math.floor(v * 6) % 64) + 64) % 64;

const TimerBox: React.FC<{ icon: React.ReactNode; text: string; color: string; fontPx: number; iconPx: number; style?: React.CSSProperties; textStyle?: React.CSSProperties }> = ({ icon, text, color, fontPx, iconPx, style, textStyle }) => (
  <div style={{ position: "absolute", display: "flex", alignItems: "center", gap: 2 * iconPx, ...style }}>
    <div style={{ width: 16 * iconPx, height: 16 * iconPx, position: "relative", filter: "drop-shadow(3px 3px 0 rgba(0,0,0,0.35))" }}>{icon}</div>
    <McText text={text} px={fontPx} color={color} style={textStyle} />
  </div>
);

export const Timer: React.FC<{ s: TimerSpec; f: number }> = ({ s, f }) => {
  const sc = (s.in !== undefined ? popScale(f, s.in, undefined, 7) : 1) * (s.out !== undefined ? 1 - c01((f - s.out) / 7) : 1);
  if (sc <= 0.01) return null;
  const iconPx = s.px ?? 3.75, fontPx = s.fontPx ?? 7.5;
  const stopped = s.stop !== undefined && f >= s.stop;
  const v = keysAt(s.table, stopped ? s.stop! : f, 0);
  const fmtV = (x: number) => (s.format === "m:ss" ? mss(x) : s.format === "s" ? `${Math.abs(x - Math.round(x)) < 0.05 ? String(Math.round(x)) : secs1(x)} s` : secs1(x));
  let text = fmtV(v), color = "white", flipX = 1, glint = s.in !== undefined ? bump(f, s.in, s.in + 10) : 0, pulse = 0;
  const warn = stopped ? 0 : s.warn ?? 3;
  if (warn > 0 && v < warn && v > 0) { color = "red"; const fr = v - Math.floor(v); pulse = 0.14 * Math.pow(fr, 6); }
  if (s.flip !== undefined) {
    if (s.flip <= 0 || f >= s.flip + 8) text = s.flipText ?? "0:15";
    else if (f >= s.flip) {
      const u = c01((f - s.flip) / 8);
      flipX = Math.max(0.04, Math.abs(Math.cos(u * Math.PI)));
      if (u >= 0.5) text = s.flipText ?? "0:15";
      glint = Math.max(glint, bump(f, s.flip + 3, s.flip + 14));
    }
    if (text !== fmtV(v)) color = "white";
  }
  // mc-joaquin: stopped -> scale up with an overshoot (about the box centre) and a glint
  let stopSc = 1;
  if (s.stop !== undefined && stopped) { const u = c01((f - s.stop) / 9); stopSc = 1 + ((s.stopScale ?? 1.6) - 1) * backOut(u); glint = Math.max(glint, bump(f, s.stop, s.stop + 12)); }
  const x = ((s.x ?? TIMER_POS[0]) / 100) * W, y = ((s.y ?? TIMER_POS[1]) / 100) * H;
  return (
    <TimerBox
      icon={<Sprite name={`clock_${String(dial(v)).padStart(2, "0")}`} w={16} h={16} px={iconPx} />}
      text={text} color={color} fontPx={fontPx} iconPx={iconPx}
      style={{ left: x, top: y, transform: `scale(${sc * (1 + pulse) * stopSc}, ${sc * (1 + pulse) * stopSc})`, transformOrigin: stopSc !== 1 ? "50% 50%" : "0% 50%", filter: glint > 0.02 ? `brightness(${1 + 0.8 * glint})` : undefined }}
      textStyle={{ transform: `scaleX(${flipX})`, transformOrigin: "50% 50%" }}
    />
  );
};

export const SplitTimer: React.FC<{ s: SplitTimerSpec; f: number }> = ({ s, f }) => {
  const t = s.f <= 0 ? 99 : f - s.f;
  if (t < 0) return null;
  const iconPx = s.px ?? 3.75, fontPx = s.fontPx ?? 7.5;
  const u = backOut(t / 9, 1.6), x0 = TIMER_POS[0], y0 = TIMER_POS[1], x1 = s.x ?? 62, y1 = s.y ?? 13.4;
  const x = ((x0 + (x1 - x0) * u) / 100) * W, y = ((y0 + (y1 - y0) * u) / 100) * H;
  const v = keysAt(s.table, f, 0);
  const moving = Math.abs(keysAt(s.table, f + 1, 0) - v) > 1e-6;
  const lastK = s.table[s.table.length - 1][0];
  const land = bump(f, lastK - 1, lastK + 12);
  const chick = c01(t / 6);
  const wig = moving ? Math.sin(f * 1.4) * 7 : 0;
  return (
    <TimerBox
      icon={<>
        {chick < 1 && <Sprite name="clock_00" w={16} h={16} px={iconPx} style={{ position: "absolute", left: 0, top: 0, opacity: 1 - chick }} />}
        <Sprite name="chicken_spawn_egg" w={16} h={16} px={iconPx} style={{ position: "absolute", left: 0, top: 0, opacity: chick, transform: `rotate(${wig}deg)` }} />
      </>}
      text={mss(v)} color={land > 0.02 ? "yellow" : "white"} fontPx={fontPx} iconPx={iconPx}
      style={{ left: x, top: y, opacity: c01(t / 3 + 0.4), transform: `scale(${1 + 0.18 * land})`, transformOrigin: "0% 50%", filter: land > 0.02 ? `brightness(${1 + 0.6 * land})` : undefined }}
    />
  );
};

// ------------------------------------------------------------------ item icons (the ghost bucket)
export const ItemIcon: React.FC<{ s: ItemIconSpec; f: number; pose: Pose; actorAt: ActorAt }> = ({ s, f, pose, actorAt }) => {
  const t = f - s.f;
  if (t < 0) return null;
  const px = s.px ?? 6, w = 16 * px;
  let sc = backOut(t / 6), op = 1, ring = -1;
  if (s.out !== undefined && f > s.out) {
    const u = c01((f - s.out) / 6);
    sc *= u < 0.35 ? 1 + 0.6 * u : 1.21 * (1 - EASES.in((u - 0.35) / 0.65));
    op = 1 - EASES.in(u); ring = u;
    if (u >= 1) return null;
  }
  const p = anchorPx(s, f, pose, actorAt, 50, 50);
  if (!p) return null;
  const c = clampSafe(p.x, p.y, w * 1.3, w * 1.3);
  const ghost = s.ghost ?? true;
  const bob = Math.sin(f / 8) * 4;
  // the red X stamps on (1.8x -> 1 in 4 f), the icon shakes
  let xs = 0, shake = 0;
  if (s.xAt !== undefined && f >= s.xAt) {
    const u = c01((f - s.xAt) / 4);
    xs = 1.8 - 0.8 * EASES.in(u);
    shake = f - s.xAt >= 4 ? Math.exp(-(f - s.xAt - 4) / 3) : 0;
  }
  const sx = Math.round((rnd(Math.floor(f), 11) - 0.5) * 16 * shake);
  // mc-villager R9: burn (flames up over 3 f, the icon chars) -> ash (flakes drift down 24 f)
  const ashF = s.burn !== undefined ? s.ash ?? s.burn + 6 : undefined;
  if (ashF !== undefined && f >= ashF + 24) return null;
  const tb = s.burn !== undefined ? f - s.burn : -1, ta = ashF !== undefined ? f - ashF : -1;
  const fx = s.item?.includes("/"), char = tb >= 0 ? c01(tb / Math.max(1, (ashF ?? 0) - s.burn!)) : 0;
  const look: React.CSSProperties = ghost ? { opacity: 0.78, filter: "brightness(1.25) saturate(0.65) drop-shadow(0 0 10px rgba(210,235,255,0.95)) drop-shadow(0 0 3px rgba(255,255,255,0.9))" }
    : { filter: `drop-shadow(4px 4px 0 rgba(0,0,0,0.35))${char > 0 ? ` brightness(${1 - 0.75 * char}) sepia(${char})` : ""}` };
  const flameK = tb < 0 ? 0 : c01((tb + 1) / 3) * (ta < 0 ? 1 : 1 - c01(ta / 4));
  return (
    <div style={{ position: "absolute", left: c.x - w / 2 + sx, top: c.y - w / 2 + bob, width: w, height: w, opacity: op, transform: `scale(${sc})` }}>
      {ring >= 0 && <div style={{ position: "absolute", left: w / 2 - w * (0.5 + ring), top: w / 2 - w * (0.5 + ring), width: w * (1 + 2 * ring), height: w * (1 + 2 * ring), borderRadius: "50%", border: `${8 * (1 - ring) + 1}px solid rgba(255,255,255,${0.7 * (1 - ring)})` }} />}
      {ta < 0 && (fx ? <FxSprite item={s.item!} size={w} f={f} glint={s.glint && char < 0.5} style={look} />
        : <Sprite name={s.item ?? "water_bucket"} w={16} h={16} px={px} style={look} />)}
      {flameK > 0 && <div style={{ position: "absolute", left: -w * 0.1, width: w * 1.2, bottom: w * 0.05, height: w * 1.3 * flameK, overflow: "hidden", opacity: Math.min(1, flameK * 1.4) }}>
        <div style={{ position: "absolute", left: 0, bottom: 0, width: w * 1.2, height: w * 1.3, backgroundImage: `url(${fxUrl("block/fire_0")})`, backgroundSize: "100% 3200%",
          backgroundPosition: `0% ${((Math.floor(f) % 32) / 31) * 100}%`, imageRendering: "pixelated", filter: "drop-shadow(0 0 12px rgba(255,150,40,0.9))" }} />
      </div>}
      {ta >= 0 && Array.from({ length: 16 }, (_, i) => {
        const u = ta / 24, gx = (i % 4 + 0.5) / 4, gy = (Math.floor(i / 4) + 0.5) / 4;
        const x = gx * w + (rnd(i, 21) - 0.5) * w * 0.9 * u, y = gy * w + (0.3 + rnd(i, 22)) * w * 1.4 * u * u + Math.sin(ta / 3 + i) * 3;
        const sz = px * (1.6 + rnd(i, 23) * 1.4) * (1 - 0.4 * u), g = Math.round(70 + rnd(i, 24) * 60);
        return <div key={i} style={{ position: "absolute", left: x - sz / 2, top: y - sz / 2, width: sz, height: sz, background: `rgb(${g},${g},${g})`, opacity: 1 - EASES.in(u), boxShadow: ta < 4 ? `0 0 ${8 * (1 - ta / 4)}px rgba(255,120,30,0.9)` : undefined }} />;
      })}
      {xs > 0 && <div style={{ position: "absolute", inset: 0, transform: `scale(${xs})`, opacity: c01((f - s.xAt!) / 2 + 0.4) }}>
        <PixIcon d={XPATH} w={16} h={16} px={px} fill={MC_COLORS.red[0]} shadow="#5A0000" />
      </div>}
    </div>
  );
};
