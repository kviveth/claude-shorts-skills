// mc-chickenfall HUD: the vanilla hardcore hearts (Gui.renderHearts): a container per heart, the full / half sprite on
// top; on damage the row blinks for 20 ticks (the containers and the lost part in the pale "blinking" sprites, toggling
// every 3 ticks) and, at 2 hearts or less, the hearts jiggle 1 px at random every tick. Ticks are 20/s, frames 30/s.
import React from "react";
import type { Pose } from "../RaidFx";
import { anchorPx, bump, c01, clampSafe, EASES, H, keysAt, popScale, rnd, Sprite, Crop, W, type ActorAt, type Keys } from "./common";
import type { BigHeartSpec, GhostHeartsSpec, HeartsSpec } from "./types";

const TICK = 1.5;                                    // frames per game tick
const BLINK = 30;                                    // 20 ticks of blinking after a hit
/** health in half hearts at a whole frame */
const hpAt = (keys: Keys | undefined, g: number) => Math.max(0, Math.min(20, Math.ceil(keysAt(keys, g, 20) - 1e-6)));

type RowState = { hp: number; display: number; blink: boolean; drops: { g: number; from: number; to: number }[]; shake: number };
const rowState = (keys: Keys | undefined, f: number): RowState => {
  const fi = Math.floor(f), hp = hpAt(keys, fi);
  let display = hp, lastDrop = -1;
  const drops: RowState["drops"] = [];
  for (let g = fi; g > fi - BLINK; g--) {
    const a = hpAt(keys, g - 1), b = hpAt(keys, g);
    if (a > display) display = a;
    if (b < a) { if (lastDrop < 0) lastDrop = g; if (fi - g < 24) drops.push({ g, from: a, to: b }); }
  }
  const blink = lastDrop >= 0 && Math.floor((lastDrop + BLINK - fi) / (3 * TICK)) % 2 === 1;
  const shake = lastDrop >= 0 ? Math.max(0, 1 - (f - lastDrop) / 6) : 0;
  return { hp, display, blink, drops, shake };
};

/** one row of 10 hardcore hearts, top-left at (0, 0) of its parent; px = screen px per sprite pixel */
const HeartRow: React.FC<{ keys?: Keys; f: number; px: number; pulse?: number[]; drop?: boolean }> = ({ keys, f, px, pulse, drop = true }) => {
  const st = rowState(keys, f);
  const tick = Math.floor(f / TICK);
  // shimmer: one heart per tick hops 2 px (the vanilla regen wave), with a glint on it
  const wave = (i: number) => {
    let hop = 0, glint = 0;
    for (const p of pulse ?? []) {
      const idx = (f - p) / TICK;
      if (idx < -1 || idx > 12) continue;
      const d = Math.abs(idx - i);
      if (d < 1) { hop = Math.max(hop, 2 * (1 - d)); glint = Math.max(glint, 1 - d); }
      else if (d < 2.5) glint = Math.max(glint, 0.35 * (1 - (d - 1) / 1.5));
    }
    return { hop, glint };
  };
  const shakeX = st.shake > 0 ? Math.round((rnd(tick, 7) - 0.5) * 2 * st.shake) : 0;
  return (
    <div style={{ position: "absolute", left: shakeX * px, top: 0 }}>
      {Array.from({ length: 10 }, (_, i) => {
        const { hop, glint } = wave(i);
        const jig = st.hp <= 4 && rnd(tick, i + 1) < 0.5 ? 1 : 0;
        const top = (jig - hop) * px;
        const full = (h: number) => i * 2 + 1 < h;
        return (
          <div key={i} style={{ position: "absolute", left: i * 8 * px, top, filter: glint > 0 ? `brightness(${1 + 0.9 * glint})` : undefined }}>
            <Sprite name={st.blink ? "container_hardcore_blinking" : "container_hardcore"} w={9} h={9} px={px} />
            {st.blink && i * 2 < st.display && <Sprite name={full(st.display) ? "hardcore_full_blinking" : "hardcore_half_blinking"} w={9} h={9} px={px} style={{ position: "absolute", left: 0, top: 0 }} />}
            {i * 2 < st.hp && <Sprite name={full(st.hp) ? "hardcore_full" : "hardcore_half"} w={9} h={9} px={px} style={{ position: "absolute", left: 0, top: 0 }} />}
          </div>
        );
      })}
      {drop && st.drops.flatMap((d) => Array.from({ length: d.from - d.to }, (_, k) => {
        const h = d.to + k, i = Math.floor(h / 2), right = h % 2 === 1, t = f - d.g;
        if (t < 0) return null;
        const dy = 0.9 * t * t * px * 0.12 + t * px * 0.25, dx = (right ? 1 : -1) * t * px * 0.18;
        return (
          <div key={`${d.g}-${h}`} style={{ position: "absolute", left: (i * 8 + (right ? 5 : 0)) * px + dx, top: dy, opacity: 1 - c01((t - 8) / 14), transform: `rotate(${(right ? 1 : -1) * t * 2.2}deg)`, transformOrigin: "50% 50%" }}>
            <Crop name="hardcore_full" texW={9} texH={9} u={right ? 5 : 0} v={0} w={right ? 4 : 5} h={9} px={px} />
          </div>
        );
      }))}
    </div>
  );
};

/** the real row, top-left */
export const RealHearts: React.FC<{ s: HeartsSpec; f: number }> = ({ s, f }) => {
  const px = s.px ?? 4.5;
  return (
    <div style={{ position: "absolute", left: ((s.x ?? 6) / 100) * W, top: ((s.y ?? 9) / 100) * H, width: 81 * px, height: 9 * px }}>
      <HeartRow keys={s.keys} f={f} px={px} pulse={s.pulse} drop={s.drop} />
    </div>
  );
};

/** the ghost's own row over its head */
export const GhostHearts: React.FC<{ s: GhostHeartsSpec; f: number; pose: Pose; actorAt: ActorAt }> = ({ s, f, pose, actorAt }) => {
  const px = s.px ?? 3;
  let sc = popScale(f, s.in, s.out);
  if (sc <= 0.01) return null;
  // hp 0: the row holds empty for 6 f, then puffs away
  const fi = Math.floor(f);
  let op = 1;
  if (hpAt(s.keys, fi) === 0) {
    let z = -1;
    for (let g = fi; g > fi - 60; g--) if (hpAt(s.keys, g - 1) > 0) { z = g; break; }
    if (z < 0) return null;
    const t = f - z - 6;
    if (t > 0) { op = 1 - c01(t / 6); sc *= 1 + 0.25 * EASES.out(c01(t / 6)); }
    if (op <= 0.01) return null;
  }
  const p = anchorPx({ ...s, up: s.up ?? 2.35 }, f, pose, actorAt);
  if (!p) return null;
  const w = 81 * px, h = 9 * px, c = clampSafe(p.x, p.y - h / 2, w, h);
  return (
    <div style={{ position: "absolute", left: c.x - w / 2, top: c.y - h / 2, width: w, height: h, opacity: op, transform: `scale(${sc})`, transformOrigin: "50% 100%" }}>
      <HeartRow keys={s.keys} f={f} px={px} drop={s.drop ?? false} />
    </div>
  );
};

/** ONE big hardcore heart: pops in, glints, beats (lub-dub), a soft red glow behind */
export const BigHeart: React.FC<{ s: BigHeartSpec; f: number; pose: Pose; actorAt: ActorAt }> = ({ s, f, pose, actorAt }) => {
  const t = f - s.f;
  if (t < 0) return null;
  const op = s.out !== undefined ? 1 - c01((f - s.out) / 6) : 1;
  if (op <= 0.01) return null;
  const px = s.px ?? 14, per = s.period ?? 22;
  const p = anchorPx(s, f, pose, actorAt, 50, 31);
  if (!p) return null;
  const pop = popScale(f, s.f, undefined, 8);
  const ph = t > 8 ? (t - 8) % per : -1;
  const beat = ph >= 0 ? 0.13 * bump(ph, 0, 5) + 0.07 * bump(ph, 6, 11) : 0;
  const glint = Math.max(bump(t, 2, 12), ph >= 0 ? 0.3 * bump(ph, 0, 4) : 0);
  const sc = pop * (1 + beat), w = 9 * px;
  return (
    <div style={{ position: "absolute", left: p.x - w / 2, top: p.y - w / 2, width: w, height: w, opacity: op }}>
      <div style={{ position: "absolute", left: -w * 0.6, top: -w * 0.6, width: w * 2.2, height: w * 2.2, borderRadius: "50%", background: "radial-gradient(circle, rgba(255,40,40,0.55) 0%, rgba(255,30,30,0.18) 45%, rgba(255,0,0,0) 70%)", opacity: pop * (0.55 + 2.5 * beat) }} />
      <div style={{ position: "absolute", inset: 0, transform: `scale(${sc})`, filter: "drop-shadow(0 6px 0 rgba(0,0,0,0.35))" }}>
        <Sprite name="hardcore_full" w={9} h={9} px={px} style={{ position: "absolute", left: 0, top: 0 }} />
        {glint > 0.01 && <Sprite name="hardcore_full_blinking" w={9} h={9} px={px} style={{ position: "absolute", left: 0, top: 0, opacity: glint }} />}
      </div>
    </div>
  );
};
