// mc-chickenfall HUD: the vanilla hardcore death screen (DeathScreen): the red gradient fill from 0x60500000 (top) to
// 0xA0803030 (bottom) and the title "Game Over!" in white, double size, with the font shadow. No death message, no score,
// no buttons (the film's no-words rule). The title stamps on (1.5x -> 1x in 4 f, a short shake).
import React from "react";
import { c01, EASES, H, McText, rnd, textWidth, W } from "./common";
import type { DeathSpec } from "./types";

export const DeathScreen: React.FC<{ s: DeathSpec; f: number }> = ({ s, f }) => {
  const t = f - s.f;
  if (t < 0) return null;
  const outK = s.out !== undefined && f > s.out ? 1 - c01((f - s.out) / (s.outLen ?? 12)) : 1;
  if (outK <= 0.005) return null;
  const red = c01(t / 6) * outK;
  const stamp = s.stamp ?? s.f + 6, ts = f - stamp;
  const px = s.size ?? 12, text = "Game Over!", w = textWidth(text) * px, h = 9 * px;
  const cx = ((s.x ?? 50) / 100) * W, cy = ((s.y ?? 24) / 100) * H;
  let sc = 1, dx = 0, dy = 0, flash = 0;
  if (ts >= 0) {
    sc = 1.5 - 0.5 * EASES.in(c01(ts / 4));
    if (ts >= 4) { const a = Math.exp(-(ts - 4) / 3.5); dx = Math.round((rnd(Math.floor(f), 21) - 0.5) * 18 * a); dy = Math.round((rnd(Math.floor(f), 22) - 0.5) * 12 * a); }
    flash = ts >= 4 ? Math.max(0, 1 - (ts - 4) / 5) : 0;
  }
  return (
    <>
      <div style={{ position: "absolute", inset: 0, opacity: red, background: "linear-gradient(to bottom, rgba(80,0,0,0.376), rgba(128,48,48,0.627))" }} />
      {flash > 0 && <div style={{ position: "absolute", inset: 0, background: "#ff9a9a", opacity: 0.25 * flash * outK }} />}
      {ts >= 0 && (
        <div style={{ position: "absolute", left: cx - w / 2 + dx, top: cy - h / 2 + dy, width: w, height: h, opacity: c01(ts / 2 + 0.35) * outK, transform: `scale(${sc})`, transformOrigin: "50% 50%" }}>
          <McText text={text} px={px} color="white" />
        </div>
      )}
    </>
  );
};
