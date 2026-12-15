// mc-chickenfall screen HUD (the fx-hud agent owns this file; see projects/mc-chickenfall/BUILD_PLAN.md).
// Mounted once in McShort over the 3D canvas: <ChickHud d={dir} f={frame} pose={poseAt(frame)} actorAt={...} />.
// Everything here is DOM/SVG over the frame, a pure function of the frame (keys in 30 fps shot-local frames).
// The pieces live in ./chickHud/ (spec types: chickHud/types.ts; README + JSON examples: projects/mc-chickenfall/FX.md
// "## Wave A: fx-hud"). Layers, bottom to top: inventory (darkens the picture) -> the REAL HUD (hearts row, timer,
// split timer: dimmed to 40 % by `dim` / the imagined look) -> counters, labels, item icons, ghost rows, big heart ->
// the death screen.
import React from "react";
import { AbsoluteFill } from "remotion";
import type { Pose } from "./RaidFx";
import { c01, keysAt, type Keys, type V3 } from "./chickHud/common";
import type { ChickHudSpec } from "./chickHud/types";
import { BigHeart, GhostHearts, RealHearts } from "./chickHud/Hearts";
import { Counter, ItemIcon, Label, SplitTimer, Timer } from "./chickHud/Numbers";
import { Inventory } from "./chickHud/Inventory";
import { DeathScreen } from "./chickHud/Death";

export type { ChickHudSpec } from "./chickHud/types";

export const ChickHud: React.FC<{ d: { chickHud?: ChickHudSpec; imagine?: { keys?: Keys } } | null | undefined; f: number; pose: Pose; actorAt: (id: string, f: number) => V3 | null }> = ({ d, f, pose, actorAt }) => {
  const s = d?.chickHud;
  if (!s) return null;
  const dimK = c01(keysAt(s.dim ?? d?.imagine?.keys, f, 0));
  const realOp = 1 - 0.6 * dimK;
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      {s.inventory && <Inventory s={s.inventory} f={f} />}
      <AbsoluteFill style={{ opacity: realOp }}>
        {s.hearts && <RealHearts s={s.hearts} f={f} />}
        {s.timer && <Timer s={s.timer} f={f} />}
        {s.splitTimer && <SplitTimer s={s.splitTimer} f={f} />}
      </AbsoluteFill>
      {s.ghostHearts?.map((g, i) => <GhostHearts key={`gh${i}`} s={g} f={f} pose={pose} actorAt={actorAt} />)}
      {s.yCounter && <Counter s={s.yCounter} f={f} pose={pose} actorAt={actorAt} size={14} color="white" cy={30} shrinkUp />}
      {s.damage?.map((c, i) => <Counter key={`dm${i}`} s={c} f={f} pose={pose} actorAt={actorAt} size={12} color="red" cy={40} />)}
      {s.labels?.map((l, i) => <Label key={`lb${i}`} s={l} f={f} pose={pose} actorAt={actorAt} />)}
      {s.itemIcons?.map((it, i) => <ItemIcon key={`it${i}`} s={it} f={f} pose={pose} actorAt={actorAt} />)}
      {s.bigHeart && <BigHeart s={s.bigHeart} f={f} pose={pose} actorAt={actorAt} />}
      {s.death && <DeathScreen s={s.death} f={f} />}
    </AbsoluteFill>
  );
};
