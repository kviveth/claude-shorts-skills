// mc-villager R3 (projects/mc-villager/FX.md "## R3"): the trade GUI as ONE DOM panel over the picture (our own layout,
// not a pixel copy of the game's screen) and the difficulty button. Never greyed, fogged or graded (drawn after McPost
// like the mc-raid R4 HUD). Big icons for 9:16; the panel sits in y 10-55 %. No words except counts and the button.
// Icons from the shared fx store (public/mc-preview/_fx, scripts/mc_fx_textures.py). Frames are shot-local.
import React from "react";
import { AbsoluteFill, staticFile, useVideoConfig } from "remotion";
import { McText } from "./chickHud/common";
import type { ShotDirection } from "./direction";

export type TradeItem = { item: string; n?: number; glint?: boolean };
export type TradeRow = {
  give: TradeItem[]; get: TradeItem;
  /** the price chip on the first give slot: `n` (e.g. 38); struck through on `strike` (4 f red line), the new price `to`
   *  pops in green with overshoot; `pulse` frames = a quick scale pulse of the chip */
  price?: { n: number; strike?: number; to?: number; pulse?: number[] };
  /** gold frame round the row from this frame (fades in 5 f) */
  gold?: number;
  /** a white flash over the row (the click) */
  flash?: number[];
};
export type TradeGuiSpec = {
  /** in on f0 (scale-in overshoot, 7 f); out over 6 f ending at f1 */
  f0: number; f1?: number;
  /** panel top in % of the picture height (default 10) */
  top?: number;
  /** header portrait: "villager" or "zombie" librarian; flips to the other face on `flip` (6 f card turn) */
  portrait?: { face?: "villager" | "zombie"; flip?: number };
  /** 1-3 rows */
  rows: TradeRow[];
  /** cursor: glides (eased 8 f) to row `row` (its result slot), or to inventory slot `inv`, arriving on f; `click` = press */
  cursor?: { f: number; row?: number; inv?: number; click?: boolean }[];
  /** the result item of `row` flies (arc + glint, 10 f) into inventory slot `slot` from f */
  fly?: { row: number; f: number; slot: number }[];
  /** the 9 inventory slots: items shown from f (default always); `n` count keys [frame, count] (stepped: the
   *  emerald stack drain); `glint` frames = a star glint on the slot */
  inv?: { slot: number; item: string; f?: number; n?: [number, number][]; glint?: number[]; enchanted?: boolean }[];
  /** a gold line from inventory slot `slot` to row `row`, drawn over 6 f from f */
  link?: { f: number; slot: number; row: number };
  /** green sparkles round row `row`'s price chip from f (the discount) */
  sparkle?: { f: number; row: number };
};
export type DifficultySpec = {
  /** in on f0 (pop), out over 6 f ending at f1; the roll from `from` to `to` over 6 f starting `flip`, a red pulse */
  f0: number; f1?: number; flip: number;
  from?: string; to?: string;
  /** centre in % of the picture (default [50, 30]) */
  at?: [number, number];
  /** centre y in % of the picture (overrides at[1]); kept out of the caption band: 58-82 % is pushed up to 55 */
  y?: number;
};

const url = (key: string) => staticFile(`mc-preview/_fx/${key.replace(/\//g, "__")}.png`);
const c01 = (x: number) => Math.max(0, Math.min(1, x));
const sm = (x: number) => { const t = c01(x); return t * t * (3 - 2 * t); };
const over = (x: number, k = 2.2) => { const t = c01(x) - 1; return 1 + (k + 1) * t * t * t + k * t * t; };
const stepKeys = (keys: [number, number][] | undefined, f: number, fb = 0) => { let v = keys?.[0]?.[1] ?? fb; for (const [kf, kv] of keys ?? []) if (f >= kf) v = kv; return v; };

// laid out 88 % wide, drawn at FIT about its centre so it spans x 6-84 % (the Shorts right margin; R5 review 1)
const PANEL = { x: 1, w: 88 }, FIT = 78 / 88;   // % of width
const SLOT = 118, ROW_H = 150, HEAD_H = 170, INV_H = 150, PAD = 26;   // px at 1080 wide

const bevel = (inset: boolean): React.CSSProperties => ({
  background: inset ? "#8B8B8B" : "#C6C6C6",
  boxShadow: inset ? "inset 5px 5px 0 #373737, inset -5px -5px 0 #FFFFFF" : "inset 6px 6px 0 #FFFFFF, inset -6px -6px 0 #555555",
});
const Icon: React.FC<{ item: string; size: number; glint?: boolean; f: number; style?: React.CSSProperties }> = ({ item, size, glint, f, style }) => (
  <div style={{ position: "absolute", width: size, height: size, ...style }}>
    <img src={url(item)} style={{ width: "100%", height: "100%", imageRendering: "pixelated" }} />
    {glint && <div style={{ position: "absolute", inset: 0, WebkitMaskImage: `url(${url(item)})`, WebkitMaskSize: "100% 100%", maskImage: `url(${url(item)})`, maskSize: "100% 100%",
      background: `linear-gradient(115deg, rgba(160,80,255,0) ${(f * 4) % 160 - 60}%, rgba(190,120,255,0.75) ${(f * 4) % 160 - 40}%, rgba(160,80,255,0) ${(f * 4) % 160 - 20}%)`, mixBlendMode: "screen" }} />}
  </div>
);
const Count: React.FC<{ n: number; u: number; color?: string }> = ({ n, u, color = "white" }) => (
  <div style={{ position: "absolute", right: 6 * u, bottom: 4 * u }}><McText text={String(n)} px={5.5 * u} color={color} /></div>
);
const Star: React.FC<{ x: number; y: number; k: number; u: number; color?: string }> = ({ x, y, k, u, color = "#FFFFFF" }) => k <= 0 ? null : (
  <div style={{ position: "absolute", left: x - 30 * u, top: y - 30 * u, width: 60 * u, height: 60 * u, transform: `scale(${k}) rotate(${45 * k}deg)`, opacity: k }}>
    <div style={{ position: "absolute", left: "45%", top: 0, width: "10%", height: "100%", background: color }} />
    <div style={{ position: "absolute", top: "45%", left: 0, height: "10%", width: "100%", background: color }} />
  </div>
);

/** the librarian's face: head front (u 8-16, v 8-18) of base + plains + librarian, the nose front on top */
const Face: React.FC<{ zombie: boolean; px: number }> = ({ zombie, px }) => {
  const root = zombie ? "entity/zombie_villager" : "entity/villager", base = zombie ? "entity/zombie_villager/zombie_villager" : "entity/villager/villager";
  const layers = [`${root}/profession/librarian`, `${root}/type/plains`, base].map((k) => `url(${url(k)})`).join(", ");
  const crop = (u: number, v: number, w: number, h: number, extra: React.CSSProperties = {}) => (
    <div style={{ position: "absolute", width: w * px, height: h * px, backgroundImage: layers, backgroundSize: `${64 * px}px ${64 * px}px`, backgroundPosition: `${-u * px}px ${-v * px}px`, imageRendering: "pixelated", ...extra }} />
  );
  return (
    <div style={{ position: "relative", width: 8 * px, height: 10 * px }}>
      {crop(8, 8, 8, 10)}
      {crop(26, 2, 2, 4, { left: 3 * px, top: 5 * px, boxShadow: `0 ${px * 0.6}px 0 rgba(0,0,0,0.25)` })}
    </div>
  );
};

const TradeGui: React.FC<{ s: TradeGuiSpec; f: number; u: number; H: number; W: number }> = ({ s, f, u, H, W }) => {
  const out = s.f1 !== undefined ? c01((s.f1 - f) / 6) : 1;
  const inK = over((f - s.f0) / 7);
  if (f < s.f0 || out <= 0) return null;
  const left = (PANEL.x / 100) * W, width = (PANEL.w / 100) * W, top = ((s.top ?? 10) / 100) * H;
  const rows = s.rows.slice(0, 3), height = (PAD * 2 + HEAD_H + rows.length * ROW_H + INV_H) * u;
  // geometry (panel-local px) for the cursor, fly and link
  const rowY = (i: number) => (PAD + HEAD_H + i * ROW_H + ROW_H / 2) * u;
  const getX = width - (PAD + 40 + SLOT / 2) * u;
  const invSlot = (width - 2 * PAD * u) / 9, invY = (PAD + HEAD_H + rows.length * ROW_H + INV_H / 2) * u;
  const invX = (i: number) => PAD * u + invSlot * (i + 0.5);
  const pt = (k: { row?: number; inv?: number }): [number, number] => k.inv !== undefined ? [invX(k.inv), invY] : [getX, rowY(k.row ?? 0)];
  // portrait flip
  const fl = s.portrait?.flip, face0 = s.portrait?.face ?? "villager";
  const ft = fl === undefined ? -1 : (f - fl) / 6;
  const flipped = ft >= 0.5;
  const sx = ft < 0 || ft > 1.6 ? 1 : ft < 0.5 ? Math.cos(ft * Math.PI) : over((ft - 0.5) / 1.1, 3);
  const zombie = (face0 === "zombie") !== flipped;
  // cursor
  let cur: [number, number] | null = null, press = 0;
  const cs = s.cursor ?? [];
  for (let i = 0; i < cs.length; i++) {
    const k = cs[i], prev = cs[i - 1];
    if (f < k.f - 8 && i > 0) break;
    const a = prev ? pt(prev) : [width * 0.5, height + 60 * u] as [number, number], b = pt(k), t = sm((f - (k.f - 8)) / 8);
    cur = [a[0] + (b[0] - a[0]) * t + 30 * u, a[1] + (b[1] - a[1]) * t + 30 * u];
    if (k.click && f >= k.f && f < k.f + 5) press = Math.sin(((f - k.f) / 5) * Math.PI);
  }
  return (
    <div style={{ position: "absolute", left, top, width, height, transform: `scale(${FIT * inK * (0.6 + 0.4 * c01(inK)) * (0.9 + 0.1 * out)})`, transformOrigin: "50% 40%", opacity: c01((f - s.f0) / 3) * out }}>
      <div style={{ position: "absolute", inset: 0, ...bevel(false), border: `${5 * u}px solid #000`, borderRadius: 8 * u }} />
      {/* header: the trader's portrait card + the xp bar */}
      <div style={{ position: "absolute", left: PAD * u, top: PAD * u, width: 150 * u, height: 150 * u, ...bevel(true), display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
        <div style={{ transform: `scaleX(${sx})`, filter: ft > 0.45 && ft < 0.9 ? "brightness(1.8)" : undefined }}><Face zombie={zombie} px={13 * u} /></div>
      </div>
      <div style={{ position: "absolute", left: (PAD + 175) * u, top: (PAD + 62) * u, width: width - (2 * PAD + 175) * u, height: 26 * u, background: "#2b2b2b", border: `${4 * u}px solid #000` }}>
        <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: "62%", background: "linear-gradient(#9cff5c, #3ab01e)" }} />
      </div>
      {rows.map((r, i) => {
        const y = (PAD + HEAD_H + i * ROW_H) * u, gk = r.gold === undefined ? 0 : sm((f - r.gold) / 5);
        const flash = Math.max(0, ...(r.flash ?? []).map((ff) => (f >= ff && f < ff + 6 ? 1 - (f - ff) / 6 : 0)));
        const pr = r.price, pulse = Math.max(0, ...(pr?.pulse ?? []).map((pf) => (f >= pf && f < pf + 8 ? Math.sin(((f - pf) / 8) * Math.PI) : 0)));
        const strike = pr?.strike !== undefined ? c01((f - pr.strike) / 4) : 0, newK = pr?.strike !== undefined && pr.to !== undefined ? over((f - pr.strike - 4) / 7, 3) : 0;
        const sl = (x: number) => ({ left: x, top: y + (ROW_H - SLOT) / 2 * u, width: SLOT * u, height: SLOT * u });
        return (
          <React.Fragment key={i}>
            <div style={{ position: "absolute", left: PAD * u, top: y + 8 * u, width: width - 2 * PAD * u, height: (ROW_H - 16) * u, ...bevel(false), filter: "brightness(1.04)",
              outline: gk > 0 ? `${7 * u}px solid rgba(255,200,40,${gk})` : undefined, boxShadow: gk > 0 ? `0 0 ${24 * u * gk}px rgba(255,190,40,${0.8 * gk}), inset 6px 6px 0 #FFFFFF, inset -6px -6px 0 #555555` : bevel(false).boxShadow }} />
            {r.give.slice(0, 2).map((g, j) => {
              const isPrice = j === 0 && pr;
              return (
                <div key={j} style={{ position: "absolute", ...sl((PAD + 30 + j * (SLOT + 26)) * u), ...bevel(true), transform: isPrice ? `scale(${1 + 0.15 * pulse})` : undefined, zIndex: isPrice ? 3 : undefined }}>
                  <Icon item={g.item} size={92 * u} glint={g.glint} f={f} style={{ left: 13 * u, top: 13 * u }} />
                  {isPrice ? (
                    <>
                      <div style={{ position: "absolute", right: 6 * u, bottom: 4 * u, opacity: 1 - 0.2 * c01(newK) }}><McText text={String(pr!.n)} px={5.5 * u} /></div>
                      {strike > 0 && <div style={{ position: "absolute", right: -8 * u, bottom: 32 * u, width: 92 * u, height: 12 * u, background: "#FF2A2A", border: `${3 * u}px solid #3F0A0A`, transform: `rotate(-18deg) scaleX(${strike})`, transformOrigin: "50% 50%" }} />}
                      {newK > 0 && <div style={{ position: "absolute", left: (SLOT + 12) * u, top: -142 * u, padding: `${8 * u}px ${16 * u}px`, background: "rgba(20,24,20,0.88)", border: `${5 * u}px solid #3BE33B`, borderRadius: 10 * u, boxShadow: `0 0 ${26 * u}px rgba(80,255,80,0.65)`, transform: `scale(${newK})`, transformOrigin: "0% 100%" }}><McText text={String(pr!.to)} px={12 * u} color="green" /></div>}
                    </>
                  ) : g.n && g.n > 1 ? <Count n={g.n} u={u} /> : null}
                </div>
              );
            })}
            {/* the arrow */}
            <div style={{ position: "absolute", left: width / 2 + 10 * u, top: y + (ROW_H / 2 - 18) * u, width: 110 * u, height: 36 * u }}>
              <div style={{ position: "absolute", left: 0, top: 9 * u, width: 74 * u, height: 18 * u, background: "#5a5a5a" }} />
              <div style={{ position: "absolute", left: 70 * u, top: 0, width: 0, height: 0, borderTop: `${18 * u}px solid transparent`, borderBottom: `${18 * u}px solid transparent`, borderLeft: `${34 * u}px solid #5a5a5a` }} />
            </div>
            <div style={{ position: "absolute", ...sl(getX - (SLOT / 2) * u), ...bevel(true) }}>
              <Icon item={r.get.item} size={92 * u} glint={r.get.glint} f={f} style={{ left: 13 * u, top: 13 * u }} />
              {r.get.n && r.get.n > 1 ? <Count n={r.get.n} u={u} /> : null}
            </div>
            {flash > 0 && <div style={{ position: "absolute", left: PAD * u, top: y + 8 * u, width: width - 2 * PAD * u, height: (ROW_H - 16) * u, background: "#fff", opacity: 0.55 * flash }} />}
            {s.sparkle && s.sparkle.row === i && f >= s.sparkle.f && [0, 1, 2, 3, 4].map((q) => {
              const t = (f - s.sparkle!.f - q * 2) / 10;
              return <Star key={q} x={(PAD + 30 + SLOT / 2 + 70 * Math.cos(q * 1.3)) * u} y={y + (ROW_H / 2 + 50 * Math.sin(q * 1.9)) * u} k={t > 0 && t < 1 ? Math.sin(t * Math.PI) : 0} u={u * 0.7} color="#6dff6d" />;
            })}
          </React.Fragment>
        );
      })}
      {/* inventory strip */}
      {Array.from({ length: 9 }, (_, i) => {
        const it = s.inv?.find((x) => x.slot === i && (x.f === undefined || f >= x.f));
        const n = it ? stepKeys(it.n, f, 1) : 0;
        const g = Math.max(0, ...(it?.glint ?? []).map((gf) => (f >= gf && f < gf + 9 ? Math.sin(((f - gf) / 9) * Math.PI) : 0)));
        const sz = invSlot - 8 * u;
        return (
          <div key={i} style={{ position: "absolute", left: invX(i) - sz / 2, top: invY - sz / 2, width: sz, height: sz, ...bevel(true) }}>
            {it && n > 0 && <Icon item={it.item} size={sz * 0.8} glint={it.enchanted} f={f} style={{ left: sz * 0.1, top: sz * 0.1 }} />}
            {it && n > 1 && <Count n={n} u={u * 0.85} />}
            {g > 0 && <Star x={sz * 0.7} y={sz * 0.3} k={g} u={u * 0.8} />}
          </div>
        );
      })}
      {s.link && f >= s.link.f && (() => {
        const [ax, ay] = [invX(s.link.slot), invY - 40 * u], [bx, by] = [getX - 70 * u, rowY(s.link.row) + 40 * u], t = sm((f - s.link.f) / 6);
        const ex = ax + (bx - ax) * t, ey = ay + (by - ay) * t;
        return <svg style={{ position: "absolute", left: 0, top: 0, overflow: "visible" }} width={width} height={height}>
          <line x1={ax} y1={ay} x2={ex} y2={ey} stroke="#FFC828" strokeWidth={9 * u} strokeDasharray={`${18 * u} ${10 * u}`} strokeLinecap="square" />
        </svg>;
      })()}
      {(s.fly ?? []).map((fl2, i) => {
        const t = (f - fl2.f) / 10;
        if (t < 0 || t > 1.4) return null;
        const r = rows[fl2.row];
        if (!r) return null;
        const [ax, ay] = [getX, rowY(fl2.row)], [bx, by] = [invX(fl2.slot), invY], tt = sm(Math.min(1, t));
        const x = ax + (bx - ax) * tt, y = ay + (by - ay) * tt - Math.sin(Math.min(1, t) * Math.PI) * 160 * u, sc = 1 + 0.35 * Math.sin(Math.min(1, t) * Math.PI);
        return <React.Fragment key={i}>
          {t <= 1 && <Icon item={r.get.item} size={92 * u * sc} glint f={f} style={{ left: x - 46 * u * sc, top: y - 46 * u * sc, transform: `rotate(${-25 * Math.sin(t * Math.PI)}deg)` }} />}
          {t > 0.85 && <Star x={bx} y={by} k={Math.sin(c01((t - 0.85) / 0.55) * Math.PI)} u={u} />}
        </React.Fragment>;
      })}
      {cur && (
        <svg style={{ position: "absolute", left: cur[0] - 30 * u, top: cur[1] - 30 * u, transform: `scale(${1 - 0.18 * press})`, transformOrigin: "0 0", overflow: "visible" }} width={64 * u} height={80 * u} viewBox="0 0 16 20" shapeRendering="crispEdges">
          <path d="M0 0 L0 15 L4 11 L7 18 L10 17 L7 10 L12 10 Z" fill="#fff" stroke="#000" strokeWidth={1.2} />
        </svg>
      )}
    </div>
  );
};

const Difficulty: React.FC<{ s: DifficultySpec; f: number; u: number; H: number; W: number }> = ({ s, f, u, H, W }) => {
  const out = s.f1 !== undefined ? c01((s.f1 - f) / 6) : 1;
  if (f < s.f0 || out <= 0) return null;
  const inK = over((f - s.f0) / 6);
  const cx = s.at?.[0] ?? 50, cy0 = s.y ?? s.at?.[1] ?? 30, cy = cy0 > 58 && cy0 < 82 ? 55 : cy0, bw = 820 * u, bh = 130 * u;
  const t = c01((f - s.flip) / 6), roll = over(t, 1.6);
  const red = f >= s.flip ? Math.max(0, 1 - (f - s.flip) / 14) * (0.6 + 0.4 * Math.cos((f - s.flip) * 0.9)) : 0;
  const line = (v: string, col: string) => (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: bh }}>
      <McText text="Difficulty: " px={7 * u} /><McText text={v} px={7 * u} color={col} />
    </div>
  );
  return (
    <div style={{ position: "absolute", left: (cx / 100) * W - bw / 2, top: (cy / 100) * H - bh / 2, width: bw, height: bh, transform: `scale(${Math.max(0.01, inK * out)}) scale(${1 + 0.06 * red})`, opacity: c01((f - s.f0) / 2) * out,
      background: "#6F6F6F", border: `${5 * u}px solid #000`, boxShadow: `inset 0 ${6 * u}px 0 #A8A8A8, inset 0 ${-8 * u}px 0 #444, 0 0 ${40 * u * red}px rgba(255,40,40,${0.9 * red})`, overflow: "hidden" }}>
      <div style={{ position: "absolute", inset: 0, background: "#ff2a2a", opacity: 0.45 * red }} />
      <div style={{ position: "absolute", left: 0, right: 0, top: -roll * bh }}>
        {line(s.from ?? "Normal", "white")}
        {line(s.to ?? "Hard", "red")}
      </div>
    </div>
  );
};

export const hasVillagerHud = (d: ShotDirection | undefined) => !!(d && (d.tradeGui || d.difficulty));
export const VillagerHud: React.FC<{ d: ShotDirection; f: number }> = ({ d, f }) => {
  const { width: W, height: H } = useVideoConfig();
  const u = W / 1080;
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      {d.tradeGui && <TradeGui s={d.tradeGui} f={f} u={u} H={H} W={W} />}
      {d.difficulty && <Difficulty s={d.difficulty} f={f} u={u} H={H} W={W} />}
    </AbsoluteFill>
  );
};
